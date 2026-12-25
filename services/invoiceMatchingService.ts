import { runTransaction, doc, collection } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { FirestoreCollections } from './repository';
import {
  InvoiceMatchResultDoc,
  InvoiceMatchResultStatus,
  InventoryReceiptDoc,
  PurchaseOrderDoc,
  SupplierInvoiceDoc,
  SupplierInvoiceStatus
} from '../types/firestoreSchema';

export class InvoiceMatchingService {
  static async performThreeWayMatch(organizationId: string, invoiceId: string, userId: string): Promise<InvoiceMatchResultDoc> {
    const roundCurrency = (n: number) => Math.round(n * 100) / 100;
    const roundQty = (n: number) => Math.round(n * 10000) / 10000;

    let resultDoc!: InvoiceMatchResultDoc;

    await runTransaction(db!, async (transaction) => {
      const invoiceRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.SUPPLIER_INVOICES}`, invoiceId);
      const invoiceSnap = await transaction.get(invoiceRef);
      if (!invoiceSnap.exists() || (invoiceSnap.data() as any).isDeleted) {
        throw new Error(`Invoice ${invoiceId} not found`);
      }

      const invoice = { id: invoiceSnap.id, ...invoiceSnap.data() } as SupplierInvoiceDoc;
      if (['APPROVED', 'PARTIALLY_PAID', 'PAID', 'VOID'].includes(invoice.status)) {
        throw new Error(`Cannot re-match invoice in ${invoice.status} status.`);
      }

      const discrepancies: string[] = [];
      let stateMatched = true;

      if (!invoice.purchaseOrderId) {
        discrepancies.push('MISSING_PO');
        stateMatched = false;
      }

      if (!invoice.receiptId) {
        discrepancies.push('MISSING_RECEIPT');
        stateMatched = false;
      }

      if (invoice.purchaseOrderId && invoice.receiptId) {
        const poRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.PURCHASE_ORDERS}`, invoice.purchaseOrderId);
        const receiptRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVENTORY_RECEIPTS}`, invoice.receiptId);
        const [poSnap, receiptSnap] = await Promise.all([
          transaction.get(poRef),
          transaction.get(receiptRef)
        ]);

        const po = poSnap.exists() && !(poSnap.data() as any).isDeleted
          ? ({ id: poSnap.id, ...poSnap.data() } as PurchaseOrderDoc)
          : null;
        const receipt = receiptSnap.exists() && !(receiptSnap.data() as any).isDeleted
          ? ({ id: receiptSnap.id, ...receiptSnap.data() } as InventoryReceiptDoc)
          : null;

        if (!po) {
          discrepancies.push('MISSING_PO');
          stateMatched = false;
        } else if (po.supplierId !== invoice.supplierId) {
          discrepancies.push('SUPPLIER_MISMATCH');
          stateMatched = false;
        }

        if (!receipt) {
          discrepancies.push('MISSING_RECEIPT');
          stateMatched = false;
        } else if (receipt.supplierId !== invoice.supplierId) {
          discrepancies.push('SUPPLIER_MISMATCH');
          stateMatched = false;
        } else if (po && receipt.purchaseOrderId !== po.id) {
          discrepancies.push('MISSING_PO');
          stateMatched = false;
        }

        if (po && receipt) {
          const receiptCost = Number(receipt.totalReceivedCost ?? 0);
          const invoiceSubtotal = Number(invoice.subtotal ?? 0);
          if (!Number.isFinite(receiptCost) || !Number.isFinite(invoiceSubtotal)) {
            discrepancies.push('OVER_BILLED');
            stateMatched = false;
          } else {
            const costDiff = roundCurrency(receiptCost - invoiceSubtotal);
            if (costDiff > 0.01) {
              discrepancies.push('UNDER_BILLED');
              stateMatched = false;
            } else if (costDiff < -0.01) {
              discrepancies.push('OVER_BILLED');
              stateMatched = false;
            }
          }

          // Compare quantities per inventoryItemId instead of aggregate sums
          const orderedByItem = new Map<string, number>();
          for (const poLine of po.lineItems || []) {
            orderedByItem.set(
              poLine.inventoryItemId,
              roundQty((orderedByItem.get(poLine.inventoryItemId) || 0) + Number(poLine.quantity || 0))
            );
          }

          const receivedByItem = new Map<string, number>();
          for (const rLine of receipt.lineItems || []) {
            receivedByItem.set(
              rLine.inventoryItemId,
              roundQty((receivedByItem.get(rLine.inventoryItemId) || 0) + Number(rLine.receivedQuantity || 0))
            );
          }

          const allItemIds = new Set<string>([...orderedByItem.keys(), ...receivedByItem.keys()]);
          for (const itemId of allItemIds) {
            const ord = orderedByItem.get(itemId) || 0;
            const rec = receivedByItem.get(itemId) || 0;
            if (Math.abs(rec - ord) > 0.0001) {
              if (!discrepancies.includes('QUANTITY_MISMATCH')) {
                discrepancies.push('QUANTITY_MISMATCH');
              }
              stateMatched = false;
            }
          }
        }
      }

      let resultStatus: InvoiceMatchResultStatus = 'MATCHED';
      if (!stateMatched) {
        if (discrepancies.includes('MISSING_PO')) resultStatus = 'MISSING_PO';
        else if (discrepancies.includes('MISSING_RECEIPT')) resultStatus = 'MISSING_RECEIPT';
        else if (discrepancies.includes('SUPPLIER_MISMATCH')) resultStatus = 'SUPPLIER_MISMATCH';
        else if (discrepancies.includes('QUANTITY_MISMATCH')) resultStatus = 'QUANTITY_MISMATCH';
        else if (discrepancies.includes('OVER_BILLED')) resultStatus = 'OVER_BILLED';
        else if (discrepancies.includes('UNDER_BILLED')) resultStatus = 'UNDER_BILLED';
      }

      const timestamp = Date.now();
      const matchRef = doc(collection(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.INVOICE_MATCH_RESULTS}`));
      const docPayload: Omit<InvoiceMatchResultDoc, 'id'> = {
        organizationId,
        invoiceId,
        status: resultStatus,
        discrepancies,
        matchedAt: timestamp,
        matchedBy: userId,
        createdAt: timestamp,
        updatedAt: timestamp,
        createdBy: userId,
        updatedBy: userId
      };

      const nextInvoiceStatus: SupplierInvoiceStatus = resultStatus === 'MATCHED' ? 'MATCHED' : 'DISPUTED';

      transaction.set(matchRef, docPayload);
      transaction.update(invoiceRef, {
        status: nextInvoiceStatus,
        updatedAt: timestamp,
        updatedBy: userId
      });

      resultDoc = { id: matchRef.id, ...docPayload };
    });

    return resultDoc;
  }
}
