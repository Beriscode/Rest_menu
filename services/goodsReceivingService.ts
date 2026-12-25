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

      // STEP 3: Read inventory items
      const inventoryRefs = new Map<string, any>();
      const inventoryDocs = new Map<string, InventoryItemDoc>();
      
      for (const inputLine of normalizedLines) {
        const invRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY}`, inputLine.inventoryItemId);
        inventoryRefs.set(inputLine.inventoryItemId, invRef);
      }

      for (const [id, ref] of inventoryRefs.entries()) {
        const invSnap = await transaction.get(ref);
        if (!invSnap.exists() || (invSnap.data() as any).isDeleted) {
          throw new Error(`Inventory item ${id} not found.`);
        }
        inventoryDocs.set(id, invSnap.data() as InventoryItemDoc);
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
        if (!invDoc) {
          throw new Error(`Missing inventory doc for ${inputLine.inventoryItemId}`);
        }

        const rawPrev = Number(invDoc.currentStock ?? 0);
        const previousStock = Number.isFinite(rawPrev) ? rawPrev : 0;
        const newStock = roundQty(previousStock + inputLine.receivedQuantity);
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
        
        // Update inventory stock
        transaction.update(inventoryRefs.get(inputLine.inventoryItemId), {
          currentStock: newStock,
          updatedAt: timestamp,
          updatedBy: userId
        });

        // Write immutable stockAdjustments audit entry
        const auditRef = doc(collection(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY}/${inputLine.inventoryItemId}/stockAdjustments`));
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
}
