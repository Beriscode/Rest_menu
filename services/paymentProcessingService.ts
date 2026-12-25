import { runTransaction, doc, collection } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { FirestoreCollections } from './repository';
import { SupplierPaymentDoc, SupplierInvoiceDoc, SupplierInvoiceStatus } from '../types/firestoreSchema';

export class PaymentProcessingService {
  /**
   * Posts a payment against an approved invoice
   */
  static async postPayment(
    organizationId: string, 
    invoiceId: string, 
    amount: number, 
    paymentMethod: string, 
    userId: string, 
    userRole: string,
    referenceNumber?: string,
    idempotencyKey?: string
  ): Promise<string> {
    if (!['system_admin', 'owner'].includes(String(userRole || '').toLowerCase())) {
      throw new Error(`Role ${userRole} is not authorized to post payments.`);
    }

    const roundCurrency = (n: number) => Math.round(n * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Payment amount must be a finite number greater than zero.');
    }
    const roundedAmount = roundCurrency(amount);
    if (roundedAmount <= 0) {
      throw new Error('Payment amount must be at least 0.01.');
    }

    let paymentIdToReturn = '';

    await runTransaction(db!, async (transaction) => {
        const paymentColRef = collection(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.SUPPLIER_PAYMENTS}`);
        const paymentRef = idempotencyKey && idempotencyKey.trim().length > 0
          ? doc(paymentColRef, idempotencyKey.trim())
          : doc(paymentColRef);
        paymentIdToReturn = paymentRef.id;

        if (idempotencyKey && idempotencyKey.trim().length > 0) {
          const existingPaySnap = await transaction.get(paymentRef);
          if (existingPaySnap.exists()) {
            throw new Error(`Payment ${paymentRef.id} has already been posted.`);
          }
        }

        const invoiceRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.SUPPLIER_INVOICES}`, invoiceId);
        const invoiceSnap = await transaction.get(invoiceRef);

        if (!invoiceSnap.exists() || (invoiceSnap.data() as any).isDeleted) {
            throw new Error(`Invoice ${invoiceId} not found.`);
        }

        const invoiceDoc = invoiceSnap.data() as SupplierInvoiceDoc;

        if (invoiceDoc.status !== 'APPROVED' && invoiceDoc.status !== 'PARTIALLY_PAID') {
            throw new Error(`Cannot post payment against invoice in ${invoiceDoc.status} state. Only APPROVED or PARTIALLY_PAID.`);
        }

        const currentBalance = roundCurrency(Number(invoiceDoc.balanceDue ?? 0));
        if (roundedAmount > currentBalance + 0.01) {
             throw new Error(`Payment amount ${roundedAmount} exceeds balance due ${currentBalance}.`);
        }

        const totalAmount = roundCurrency(Number(invoiceDoc.totalAmount ?? 0));
        const newAmountPaid = roundCurrency(Number(invoiceDoc.amountPaid ?? 0) + roundedAmount);
        let newBalanceDue = roundCurrency(Math.max(0, totalAmount - newAmountPaid));
        
        let newStatus: SupplierInvoiceStatus = invoiceDoc.status;
        if (newBalanceDue <= 0.005) {
            newBalanceDue = 0;
            newStatus = 'PAID';
        } else {
            newStatus = 'PARTIALLY_PAID';
        }
        
        const timestamp = Date.now();

        const paymentDoc: Omit<SupplierPaymentDoc, 'id'> = {
           organizationId,
           invoiceId,
           supplierId: invoiceDoc.supplierId,
           amount: roundedAmount,
           paymentDate: timestamp,
           paymentMethod,
           ...(referenceNumber !== undefined && referenceNumber !== '' ? { referenceNumber } : {}),
           status: 'POSTED',
           postedBy: userId,
           createdAt: timestamp,
           updatedAt: timestamp,
           createdBy: userId,
           updatedBy: userId
        };

        transaction.set(paymentRef, paymentDoc);
        
        transaction.update(invoiceRef, {
            amountPaid: newAmountPaid,
            balanceDue: newBalanceDue,
            status: newStatus,
            updatedAt: timestamp,
            updatedBy: userId
        });
    });

    return paymentIdToReturn;
  }

  /**
   * Reverses a posted payment
   */
  static async reversePayment(
    organizationId: string,
    paymentId: string,
    userId: string,
    userRole: string
  ): Promise<void> {
    if (!['system_admin', 'owner'].includes(String(userRole || '').toLowerCase())) {
      throw new Error(`Role ${userRole} is not authorized to reverse payments.`);
    }

    const roundCurrency = (n: number) => Math.round(n * 100) / 100;

    await runTransaction(db!, async (transaction) => {
        const paymentRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.SUPPLIER_PAYMENTS}`, paymentId);
        const paymentSnap = await transaction.get(paymentRef);

        if (!paymentSnap.exists() || (paymentSnap.data() as any).isDeleted) {
            throw new Error(`Payment ${paymentId} not found.`);
        }

        const paymentDoc = paymentSnap.data() as SupplierPaymentDoc;

        if (paymentDoc.status !== 'POSTED') {
            throw new Error(`Cannot reverse payment in ${paymentDoc.status} state. Only POSTED payments can be reversed.`);
        }

        const invoiceRef = doc(db!, `${FirestoreCollections.ORGANIZATIONS}/${organizationId}/${FirestoreCollections.SUPPLIER_INVOICES}`, paymentDoc.invoiceId);
        const invoiceSnap = await transaction.get(invoiceRef);

        if (!invoiceSnap.exists() || (invoiceSnap.data() as any).isDeleted) {
            throw new Error(`Related Invoice ${paymentDoc.invoiceId} not found.`);
        }

        const invoiceDoc = invoiceSnap.data() as SupplierInvoiceDoc;

        const totalAmount = roundCurrency(Number(invoiceDoc.totalAmount ?? 0));
        let newAmountPaid = roundCurrency(Math.max(0, Number(invoiceDoc.amountPaid ?? 0) - Number(paymentDoc.amount ?? 0)));
        if (newAmountPaid <= 0.005) {
            newAmountPaid = 0;
        }
        const newBalanceDue = roundCurrency(Math.max(0, totalAmount - newAmountPaid));

        let newStatus: SupplierInvoiceStatus = invoiceDoc.status;
        if (newAmountPaid === 0) {
             newStatus = 'APPROVED';
        } else if (newBalanceDue > 0) {
             newStatus = 'PARTIALLY_PAID';
        }

        const timestamp = Date.now();

        transaction.update(paymentRef, {
            status: 'REVERSED',
            updatedAt: timestamp,
            updatedBy: userId
        });

        transaction.update(invoiceRef, {
            amountPaid: newAmountPaid,
            balanceDue: newBalanceDue,
            status: newStatus,
            updatedAt: timestamp,
            updatedBy: userId
        });
    });
  }
}
