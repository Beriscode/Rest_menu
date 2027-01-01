import { runTransaction, doc, collection, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { firestore } from './firestoreService';
import { FirestoreCollections } from './repository';
import { 
  PurchaseOrderDoc, 
  InventoryReceiptDoc, 
  InventoryReceiptLineItem, 
  InventoryItemDoc 
} from '../types/firestoreSchema';

export interface ReceiveLineItemInput {
  inventoryItemId: string;
  receivedQuantity: number;
}

export interface ReceiveGoodsOptions {
  organizationId: string;
  purchaseOrderId: string;
  userId: string;
  receiptNumber: string;
  lineItems: ReceiveLineItemInput[];
  notes?: string;
  idempotencyKey?: string;
}

export class GoodsReceivingService {
  /**
   * Processes an inventory receipt against a Purchase Order, strictly 
   * managed within a single atomic Firestore transaction.
   */
  static async receiveGoods({
    organizationId,
    purchaseOrderId,
    userId,
    receiptNumber,
    lineItems,
    notes,
    idempotencyKey
  }: ReceiveGoodsOptions): Promise<string> {
    if (!lineItems || lineItems.length === 0) {
      throw new Error("Cannot receive zero line items.");
    }

    const roundQty = (n: number) => Math.round(n * 10000) / 10000;
    const roundCurrency = (n: number) => Math.round(n * 100) / 100;

    // Aggregate duplicate inventoryItemId lines and validate quantities up front
    const aggregatedLinesMap = new Map<string, number>();
    let totalIncomingQty = 0;
    for (const line of lineItems) {
      const qty = Number(line.receivedQuantity);
      if (!Number.isFinite(qty) || qty < 0) {
        throw new Error(`Invalid received quantity for item ${line.inventoryItemId}.`);
      }
      if (!line.inventoryItemId) {
        throw new Error("Inventory item ID is required for every receipt line.");
      }
      const next = roundQty((aggregatedLinesMap.get(line.inventoryItemId) || 0) + qty);
      aggregatedLinesMap.set(line.inventoryItemId, next);
      totalIncomingQty = roundQty(totalIncomingQty + qty);
    }

    if (totalIncomingQty <= 0) {
      throw new Error("At least one receipt line must have a quantity greater than zero.");
    }

    const normalizedLines: ReceiveLineItemInput[] = Array.from(aggregatedLinesMap.entries())
      .filter(([, qty]) => qty > 0)
      .map(([inventoryItemId, receivedQuantity]) => ({ inventoryItemId, receivedQuantity }));

    // Fetch prior receipts for this PO so partial deliveries accumulate accurately
    const priorReceipts = await firestore.inventoryReceipts.executeQuery(organizationId, {
      where: [{ field: 'purchaseOrderId', operator: '==', value: purchaseOrderId }]
    });
    const previouslyReceivedByItem = new Map<string, number>();
    for (const r of priorReceipts) {
      if (r.status === 'CANCELLED') continue;
      for (const rLine of r.lineItems || []) {
        const prevQty = Number(rLine.receivedQuantity);
        if (Number.isFinite(prevQty) && prevQty > 0) {
          previouslyReceivedByItem.set(
            rLine.inventoryItemId,
            roundQty((previouslyReceivedByItem.get(rLine.inventoryItemId) || 0) + prevQty)
          );
        }
      }
    }

    const receiptsColPath = `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY_RECEIPTS}`;
    const newReceiptId = idempotencyKey && idempotencyKey.trim().length > 0
      ? idempotencyKey.trim()
      : doc(collection(db!, receiptsColPath)).id;
    const timestamp = Date.now();

    await runTransaction(db!, async (transaction) => {
      // Idempotency guard inside transaction
      const receiptRef = doc(db!, receiptsColPath, newReceiptId);
      const existingReceiptSnap = await transaction.get(receiptRef);
      if (existingReceiptSnap.exists()) {
        throw new Error(`Receipt ${newReceiptId} has already been recorded.`);
      }

      // STEP 1: Read PO
      const poRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.PURCHASE_ORDERS}`, purchaseOrderId);
      const poSnap = await transaction.get(poRef);
      if (!poSnap.exists() || (poSnap.data() as any).isDeleted) {
        throw new Error(`Purchase order ${purchaseOrderId} not found.`);
      }
      const poDoc = poSnap.data() as PurchaseOrderDoc;

      // STEP 2: Validate status — only allow receiving approved or partially received POs
      if (poDoc.status !== 'APPROVED' && poDoc.status !== 'PARTIALLY_RECEIVED') {
        throw new Error(`Cannot receive against PO ${purchaseOrderId} in status ${poDoc.status}. Only APPROVED or PARTIALLY_RECEIVED POs can be received.`);
      }

      // STEP 3: Read inventory items (skip stock lookup for custom non-inventory PO lines)
      const inventoryRefs = new Map<string, any>();
      const inventoryDocs = new Map<string, InventoryItemDoc>();

      for (const inputLine of normalizedLines) {
        if (inputLine.inventoryItemId.startsWith('custom_')) continue;
        const invRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY}`, inputLine.inventoryItemId);
        inventoryRefs.set(inputLine.inventoryItemId, invRef);
      }

      for (const [id, ref] of inventoryRefs.entries()) {
        const invSnap = await transaction.get(ref);
        if (invSnap.exists() && !(invSnap.data() as any).isDeleted) {
          inventoryDocs.set(id, invSnap.data() as InventoryItemDoc);
        }
      }

      // STEP 4: Calculate new stock and build receipt line items
      const receiptLineItems: InventoryReceiptLineItem[] = [];
      let totalReceivedCost = 0;

      for (const inputLine of normalizedLines) {
        const poLine = poDoc.lineItems.find(li => li.inventoryItemId === inputLine.inventoryItemId);
        if (!poLine) {
          throw new Error(`Item ${inputLine.inventoryItemId} is not on purchase order ${purchaseOrderId}.`);
        }

        const alreadyReceived = previouslyReceivedByItem.get(inputLine.inventoryItemId) || 0;
        const cumulativeReceived = roundQty(alreadyReceived + inputLine.receivedQuantity);
        if (cumulativeReceived > poLine.quantity + 0.0001) {
          throw new Error(
            `Cannot receive ${inputLine.receivedQuantity} ${poLine.unit} of ${poLine.inventoryItemName}: only ${roundQty(poLine.quantity - alreadyReceived)} ${poLine.unit} remaining on PO.`
          );
        }

        const invDoc = inventoryDocs.get(inputLine.inventoryItemId);
        const isTrackedInventory = Boolean(invDoc);
        const rawPrev = isTrackedInventory ? Number(invDoc!.currentStock ?? 0) : 0;
        const previousStock = Number.isFinite(rawPrev) ? rawPrev : 0;
        const newStock = isTrackedInventory ? roundQty(previousStock + inputLine.receivedQuantity) : 0;
        const varianceQuantity = roundQty(cumulativeReceived - poLine.quantity);
        const unitCost = Number.isFinite(Number(poLine.unitCost)) ? Number(poLine.unitCost) : 0;
        const lineCost = roundCurrency(inputLine.receivedQuantity * unitCost);

        totalReceivedCost = roundCurrency(totalReceivedCost + lineCost);

        receiptLineItems.push({
          inventoryItemId: poLine.inventoryItemId,
          inventoryItemName: poLine.inventoryItemName,
          unit: poLine.unit,
          orderedQuantity: poLine.quantity,
          receivedQuantity: inputLine.receivedQuantity,
          unitCost,
          lineCost,
          previousStock,
          newStock,
          varianceQuantity
        });

        if (isTrackedInventory) {
          // Update inventory stock
          transaction.update(inventoryRefs.get(inputLine.inventoryItemId), {
            currentStock: newStock,
            updatedAt: timestamp,
            updatedBy: userId
          });

          // Write immutable stockAdjustments audit entry
          const auditRef = doc(collection(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY}/${inputLine.inventoryItemId}/${FirestoreCollections.STOCK_ADJUSTMENTS}`));
          transaction.set(auditRef, {
            organizationId,
            previousStock,
            newStock,
            adjustmentAmount: inputLine.receivedQuantity,
            adjustmentReason: `Goods Receipt ${receiptNumber} (PO ${poDoc.poNumber || purchaseOrderId})`,
            adjustedBy: userId,
            adjustedAt: timestamp
          });
        }
      }

      // Check cumulative completion across ALL PO lines
      let allItemsFullyReceived = true;
      for (const poLine of poDoc.lineItems) {
        const prior = previouslyReceivedByItem.get(poLine.inventoryItemId) || 0;
        const current = aggregatedLinesMap.get(poLine.inventoryItemId) || 0;
        if (roundQty(prior + current) < poLine.quantity - 0.0001) {
          allItemsFullyReceived = false;
          break;
        }
      }

      // STEP 5: Create InventoryReceiptDoc
      const newReceipt: InventoryReceiptDoc = {
        id: newReceiptId,
        organizationId,
        receiptNumber,
        purchaseOrderId,
        supplierId: poDoc.supplierId,
        supplierName: poDoc.supplierName,
        status: 'POSTED',
        receivedAt: timestamp,
        receivedBy: userId,
        postedAt: timestamp,
        postedBy: userId,
        totalReceivedCost,
        ...(notes !== undefined && notes !== '' ? { notes } : {}),
        lineItems: receiptLineItems,
        createdAt: timestamp,
        createdBy: userId,
        updatedAt: timestamp,
        updatedBy: userId
      };

      transaction.set(receiptRef, newReceipt);

      // STEP 7: Update PO status
      const newPoStatus = allItemsFullyReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';

      transaction.update(poRef, {
        status: newPoStatus,
        updatedAt: timestamp,
        updatedBy: userId
      });
    });

    return newReceiptId;
  }

  /**
   * Allows managers to edit a POSTED receipt atomically, adjusting tracked
   * ingredient stock by the exact quantity delta and logging audit entries.
   */
  static async updatePostedReceipt({
    organizationId,
    receiptId,
    userId,
    notes,
    lineItems,
  }: {
    organizationId: string;
    receiptId: string;
    userId: string;
    notes?: string;
    lineItems: Array<{
      inventoryItemId: string;
      receivedQuantity: number;
      unitCost: number;
    }>;
  }): Promise<void> {
    if (!lineItems || lineItems.length === 0) {
      throw new Error('Receipt must contain at least one line item.');
    }

    const roundQty = (n: number) => Math.round(n * 10000) / 10000;
    const roundCurrency = (n: number) => Math.round(n * 100) / 100;

    for (const li of lineItems) {
      if (!Number.isFinite(li.receivedQuantity) || li.receivedQuantity < 0) {
        throw new Error(`Invalid quantity for item ${li.inventoryItemId}.`);
      }
      if (!Number.isFinite(li.unitCost) || li.unitCost < 0) {
        throw new Error(`Invalid unit cost for item ${li.inventoryItemId}.`);
      }
    }

    const receiptRef = doc(
      db!,
      `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY_RECEIPTS}`,
      receiptId
    );
    const timestamp = Date.now();

    await runTransaction(db!, async (transaction) => {
      const receiptSnap = await transaction.get(receiptRef);
      if (!receiptSnap.exists() || (receiptSnap.data() as any).isDeleted) {
        throw new Error('Inventory receipt not found.');
      }
      const existing = receiptSnap.data() as InventoryReceiptDoc;

      const updatesByItemId = new Map(
        lineItems.map((li) => [li.inventoryItemId, li])
      );

      // Read all tracked inventory docs BEFORE performing any writes
      const invRefs = new Map<string, any>();
      const invDocs = new Map<string, InventoryItemDoc>();

      for (const oldLine of existing.lineItems || []) {
        if (oldLine.inventoryItemId.startsWith('custom_')) continue;
        const edited = updatesByItemId.get(oldLine.inventoryItemId);
        if (!edited) continue;
        const delta = roundQty(edited.receivedQuantity - oldLine.receivedQuantity);
        if (delta === 0) continue;

        const invRef = doc(
          db!,
          `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY}`,
          oldLine.inventoryItemId
        );
        invRefs.set(oldLine.inventoryItemId, invRef);
      }

      for (const [itemId, ref] of invRefs.entries()) {
        const invSnap = await transaction.get(ref);
        if (invSnap.exists() && !(invSnap.data() as any).isDeleted) {
          invDocs.set(itemId, invSnap.data() as InventoryItemDoc);
        }
      }

      // Compute updated lines and apply stock deltas
      let totalReceivedCost = 0;
      const updatedLineItems: InventoryReceiptLineItem[] = (existing.lineItems || []).map((oldLine) => {
        const edited = updatesByItemId.get(oldLine.inventoryItemId);
        const nextQty = edited ? roundQty(edited.receivedQuantity) : oldLine.receivedQuantity;
        const nextUnitCost = edited ? roundCurrency(edited.unitCost) : oldLine.unitCost;
        const delta = roundQty(nextQty - oldLine.receivedQuantity);
        const lineCost = roundCurrency(nextQty * nextUnitCost);
        totalReceivedCost = roundCurrency(totalReceivedCost + lineCost);

        let nextLinePrevStock = oldLine.previousStock;
        let nextLineNewStock = oldLine.newStock;

        if (delta !== 0 && invDocs.has(oldLine.inventoryItemId)) {
          const invDoc = invDocs.get(oldLine.inventoryItemId)!;
          const currentStockRaw = Number(invDoc.currentStock ?? 0);
          const currentStock = Number.isFinite(currentStockRaw) ? currentStockRaw : 0;
          const adjustedStock = roundQty(currentStock + delta);
          if (!Number.isFinite(adjustedStock) || adjustedStock < 0) {
            throw new Error(
              `Cannot reduce ${oldLine.inventoryItemName} by ${Math.abs(delta)} ${oldLine.unit}: current stock is only ${currentStock}.`
            );
          }

          transaction.update(invRefs.get(oldLine.inventoryItemId), {
            currentStock: adjustedStock,
            updatedAt: timestamp,
            updatedBy: userId,
          });

          const auditRef = doc(
            collection(
              db!,
              `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY}/${oldLine.inventoryItemId}/${FirestoreCollections.STOCK_ADJUSTMENTS}`
            )
          );
          transaction.set(auditRef, {
            organizationId,
            previousStock: currentStock,
            newStock: adjustedStock,
            adjustmentAmount: delta,
            adjustmentReason: `Posted Receipt Edit ${existing.receiptNumber}`,
            adjustedBy: userId,
            adjustedAt: timestamp,
          });

          nextLinePrevStock = currentStock;
          nextLineNewStock = adjustedStock;
        }

        return {
          ...oldLine,
          receivedQuantity: nextQty,
          unitCost: nextUnitCost,
          lineCost,
          previousStock: nextLinePrevStock,
          newStock: nextLineNewStock,
          varianceQuantity: roundQty(nextQty - oldLine.orderedQuantity),
        };
      });

      const receiptUpdate: Record<string, any> = {
        lineItems: updatedLineItems,
        totalReceivedCost,
        updatedAt: timestamp,
        updatedBy: userId,
      };
      if (notes !== undefined && notes.trim() !== '') {
        receiptUpdate.notes = notes.trim();
      } else if (notes === '') {
        receiptUpdate.notes = '';
      }

      transaction.update(receiptRef, receiptUpdate);
    });
  }
}
