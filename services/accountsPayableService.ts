import { firestore } from './firestoreService';

export class AccountsPayableService {

  static async submitInvoice(organizationId: string, invoiceId: string, userId: string, userRole: string): Promise<void> {
    if (!['system_admin', 'owner', 'manager'].includes(String(userRole || '').toLowerCase())) {
      throw new Error(`Role ${userRole} is not authorized to submit invoices.`);
    }

    const invoice = await firestore.supplierInvoices.getById(organizationId, invoiceId);
    if (!invoice || (invoice as any).isDeleted) throw new Error('Invoice not found');
    if (invoice.status !== 'DRAFT' && invoice.status !== 'PENDING_MATCH') {
      throw new Error('Only DRAFT or PENDING_MATCH invoices can be submitted');
    }
    if (!Number.isFinite(invoice.totalAmount) || invoice.totalAmount <= 0) {
      throw new Error('Invoice total amount must be greater than zero.');
    }

    if (invoice.status === 'DRAFT') {
      await firestore.supplierInvoices.update(organizationId, invoiceId, { status: 'PENDING_MATCH' }, userId);
    }

    // Auto-trigger atomic three-way matching
    const { InvoiceMatchingService } = await import('./invoiceMatchingService');
    await InvoiceMatchingService.performThreeWayMatch(organizationId, invoiceId, userId);
  }

  static async approveInvoice(organizationId: string, invoiceId: string, userId: string, userRole: string): Promise<void> {
    if (!['system_admin', 'owner'].includes(String(userRole || '').toLowerCase())) {
      throw new Error(`Role ${userRole} is not authorized to approve invoices.`);
    }

    const invoice = await firestore.supplierInvoices.getById(organizationId, invoiceId);
    if (!invoice || (invoice as any).isDeleted) throw new Error('Invoice not found');
    if (invoice.status !== 'MATCHED' && invoice.status !== 'DISPUTED') {
      throw new Error('Only MATCHED or DISPUTED invoices can be approved');
    }

    await firestore.supplierInvoices.update(organizationId, invoiceId, { status: 'APPROVED' }, userId);
  }
}
