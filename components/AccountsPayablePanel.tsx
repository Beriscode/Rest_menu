import React, { useEffect, useMemo, useState } from 'react';
import { Role } from '../types';
import {
  InventoryReceiptDoc,
  InvoiceMatchResultDoc,
  PurchaseOrderDoc,
  SupplierDoc,
  SupplierInvoiceDoc,
  SupplierInvoiceStatus,
  SupplierPaymentDoc,
} from '../types/firestoreSchema';
import { firestore } from '../services/firestoreService';
import { AccountsPayableService } from '../services/accountsPayableService';
import { PaymentProcessingService } from '../services/paymentProcessingService';

interface AccountsPayablePanelProps {
  organizationId?: string;
  organizationName?: string;
  userId?: string;
  currentUserRole?: Role;
  mockMode?: boolean;
}

const MANAGER_ROLES = ['system_admin', 'owner', 'manager'];
const OWNER_ROLES = ['system_admin', 'owner'];

const INVOICE_BADGE_MAP: Record<SupplierInvoiceStatus, string> = {
  DRAFT: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600',
  PENDING_MATCH: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-600/60',
  MATCHED: 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 border-sky-300 dark:border-sky-600/60',
  DISPUTED: 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-600/60',
  APPROVED: 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 border-indigo-300 dark:border-indigo-600/60',
  PARTIALLY_PAID: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-600/60',
  PAID: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-600/60',
  VOID: 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700',
};

const STATUS_FILTERS: Array<'ALL' | SupplierInvoiceStatus> = [
  'ALL',
  'DRAFT',
  'MATCHED',
  'DISPUTED',
  'APPROVED',
  'PARTIALLY_PAID',
  'PAID',
  'VOID',
];

type AgingBucket = 'ALL' | 'CURRENT' | 'OVERDUE_1_30' | 'OVERDUE_31_60' | 'OVERDUE_61_PLUS';

const PAYMENT_METHODS = ['Bank Transfer', 'Cash', 'Check', 'Telebirr', 'Chapa', 'Other'];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatEtb(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `ETB ${safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function toDateInputValue(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDate(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function getAgingBucket(invoice: SupplierInvoiceDoc, nowMs: number): Exclude<AgingBucket, 'ALL'> | null {
  if (invoice.status === 'PAID' || invoice.status === 'VOID') return null;
  if (!Number.isFinite(invoice.balanceDue) || invoice.balanceDue <= 0.005) return null;
  const dueMs = Number.isFinite(invoice.dueDate) ? invoice.dueDate : nowMs;
  const daysOverdue = Math.floor((nowMs - dueMs) / MS_PER_DAY);
  if (daysOverdue <= 0) return 'CURRENT';
  if (daysOverdue <= 30) return 'OVERDUE_1_30';
  if (daysOverdue <= 60) return 'OVERDUE_31_60';
  return 'OVERDUE_61_PLUS';
}

function generateInvoiceNumber(existing: SupplierInvoiceDoc[]): string {
  const year = new Date().getFullYear();
  const prefix = `INV-${year}-`;
  const maxSeq = existing.reduce((max, inv) => {
    if (!inv.invoiceNumber?.startsWith(prefix)) return max;
    const seq = Number.parseInt(inv.invoiceNumber.slice(prefix.length), 10);
    return Number.isFinite(seq) && seq > max ? seq : max;
  }, 0);
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export const AccountsPayablePanel: React.FC<AccountsPayablePanelProps> = ({
  organizationId,
  organizationName,
  userId,
  currentUserRole,
  mockMode = false,
}) => {
  const roleStr = String(currentUserRole || '');
  const canManage = MANAGER_ROLES.includes(roleStr);
  const canApproveAndPay = OWNER_ROLES.includes(roleStr);

  const [invoices, setInvoices] = useState<SupplierInvoiceDoc[]>([]);
  const [matchResults, setMatchResults] = useState<InvoiceMatchResultDoc[]>([]);
  const [payments, setPayments] = useState<SupplierPaymentDoc[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDoc[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderDoc[]>([]);
  const [receipts, setReceipts] = useState<InventoryReceiptDoc[]>([]);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [subView, setSubView] = useState<'INVOICES' | 'PAYMENTS'>('INVOICES');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | SupplierInvoiceStatus>('ALL');
  const [agingFilter, setAgingFilter] = useState<AgingBucket>('ALL');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Create / Edit Invoice Modal
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<SupplierInvoiceDoc | null>(null);
  const [formInvoiceNumber, setFormInvoiceNumber] = useState('');
  const [formSupplierId, setFormSupplierId] = useState('');
  const [formPoId, setFormPoId] = useState('');
  const [formReceiptId, setFormReceiptId] = useState('');
  const [formInvoiceDate, setFormInvoiceDate] = useState(() => toDateInputValue(Date.now()));
  const [formDueDate, setFormDueDate] = useState(() => toDateInputValue(Date.now() + 30 * MS_PER_DAY));
  const [formSubtotal, setFormSubtotal] = useState('0');
  const [formTax, setFormTax] = useState('0');
  const [formDiscount, setFormDiscount] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingInvoice, setIsSavingInvoice] = useState(false);

  // Record Payment Modal
  const [payInvoice, setPayInvoice] = useState<SupplierInvoiceDoc | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState(PAYMENT_METHODS[0]);
  const [payRef, setPayRef] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [isPostingPayment, setIsPostingPayment] = useState(false);

  // Printable Invoice / Voucher Modal
  const [printInvoice, setPrintInvoice] = useState<SupplierInvoiceDoc | null>(null);

  // Confirm modal for Void / Reverse
  const [confirmTarget, setConfirmTarget] = useState<
    | { type: 'VOID_INVOICE'; invoice: SupplierInvoiceDoc }
    | { type: 'REVERSE_PAYMENT'; payment: SupplierPaymentDoc }
    | null
  >(null);

  useEffect(() => {
    if (mockMode || !organizationId) {
      setInvoices([]);
      setMatchResults([]);
      setPayments([]);
      setSuppliers([]);
      setPurchaseOrders([]);
      setReceipts([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const unsubs: Array<() => void> = [];

    unsubs.push(
      firestore.supplierInvoices.subscribe(
        organizationId,
        (docs) => {
          const sorted = [...docs].sort((a, b) => (b.invoiceDate || b.createdAt || 0) - (a.invoiceDate || a.createdAt || 0));
          setInvoices(sorted);
          setLoading(false);
          setLoadError(null);
        },
        (err) => {
          console.error('Failed to subscribe to supplier invoices:', err);
          setLoadError(err?.message || 'Unable to load supplier invoices.');
          setLoading(false);
        }
      )
    );

    unsubs.push(
      firestore.invoiceMatchResults.subscribe(
        organizationId,
        (docs) => {
          const sorted = [...docs].sort((a, b) => (b.matchedAt || 0) - (a.matchedAt || 0));
          setMatchResults(sorted);
        },
        (err) => console.error('Failed to subscribe to invoice match results:', err)
      )
    );

    if (canManage) {
      unsubs.push(
        firestore.supplierPayments.subscribe(
          organizationId,
          (docs) => {
            const sorted = [...docs].sort((a, b) => (b.paymentDate || b.createdAt || 0) - (a.paymentDate || a.createdAt || 0));
            setPayments(sorted);
          },
          (err) => console.error('Failed to subscribe to supplier payments:', err)
        )
      );
    }

    unsubs.push(
      firestore.suppliers.subscribe(
        organizationId,
        (docs) => setSuppliers(docs),
        (err) => console.error('Failed to subscribe to suppliers for AP:', err)
      )
    );

    unsubs.push(
      firestore.purchaseOrders.subscribe(
        organizationId,
        (docs) => setPurchaseOrders(docs),
        (err) => console.error('Failed to subscribe to POs for AP:', err)
      )
    );

    unsubs.push(
      firestore.inventoryReceipts.subscribe(
        organizationId,
        (docs) => setReceipts(docs),
        (err) => console.error('Failed to subscribe to receipts for AP:', err)
      )
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [organizationId, mockMode, canManage]);

  useEffect(() => {
    if (!isInvoiceModalOpen && !payInvoice && !printInvoice && !confirmTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmTarget && !isBusy) setConfirmTarget(null);
        else if (payInvoice && !isPostingPayment) setPayInvoice(null);
        else if (isInvoiceModalOpen && !isSavingInvoice) setIsInvoiceModalOpen(false);
        else if (printInvoice) setPrintInvoice(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isInvoiceModalOpen, payInvoice, printInvoice, confirmTarget, isBusy, isPostingPayment, isSavingInvoice]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const supplierById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const poById = useMemo(() => new Map(purchaseOrders.map((p) => [p.id, p])), [purchaseOrders]);
  const receiptById = useMemo(() => new Map(receipts.map((r) => [r.id, r])), [receipts]);
  const invoiceById = useMemo(() => new Map(invoices.map((i) => [i.id, i])), [invoices]);

  const latestMatchByInvoiceId = useMemo(() => {
    const map = new Map<string, InvoiceMatchResultDoc>();
    for (const m of matchResults) {
      if (!map.has(m.invoiceId)) {
        map.set(m.invoiceId, m);
      }
    }
    return map;
  }, [matchResults]);

  const paymentsByInvoiceId = useMemo(() => {
    const map = new Map<string, SupplierPaymentDoc[]>();
    for (const p of payments) {
      const list = map.get(p.invoiceId) || [];
      list.push(p);
      map.set(p.invoiceId, list);
    }
    return map;
  }, [payments]);

  const nowMs = Date.now();

  const aging = useMemo(() => {
    const buckets = {
      CURRENT: { count: 0, amount: 0 },
      OVERDUE_1_30: { count: 0, amount: 0 },
      OVERDUE_31_60: { count: 0, amount: 0 },
      OVERDUE_61_PLUS: { count: 0, amount: 0 },
    };
    let openBalance = 0;
    let overdueBalance = 0;
    let disputedCount = 0;
    let totalPaid = 0;

    for (const inv of invoices) {
      if (inv.status === 'DISPUTED') disputedCount += 1;
      if (inv.status !== 'VOID') {
        totalPaid = roundMoney(totalPaid + (Number.isFinite(inv.amountPaid) ? inv.amountPaid : 0));
      }
      const bucket = getAgingBucket(inv, nowMs);
      if (!bucket) continue;
      buckets[bucket].count += 1;
      buckets[bucket].amount = roundMoney(buckets[bucket].amount + inv.balanceDue);
      openBalance = roundMoney(openBalance + inv.balanceDue);
      if (bucket !== 'CURRENT') {
        overdueBalance = roundMoney(overdueBalance + inv.balanceDue);
      }
    }

    return { buckets, openBalance, overdueBalance, disputedCount, totalPaid };
  }, [invoices, nowMs]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (agingFilter !== 'ALL') {
        const b = getAgingBucket(inv, nowMs);
        if (b !== agingFilter) return false;
      }
      if (!q) return true;
      const supName = supplierById.get(inv.supplierId)?.supplierName || '';
      const poNum = inv.purchaseOrderId ? poById.get(inv.purchaseOrderId)?.poNumber || '' : '';
      const recNum = inv.receiptId ? receiptById.get(inv.receiptId)?.receiptNumber || '' : '';
      return [inv.invoiceNumber, supName, poNum, recNum, inv.status]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [invoices, statusFilter, agingFilter, searchQuery, supplierById, poById, receiptById, nowMs]);

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter((p) => {
      const supName = supplierById.get(p.supplierId)?.supplierName || '';
      const invNum = invoiceById.get(p.invoiceId)?.invoiceNumber || '';
      return [invNum, supName, p.paymentMethod, p.referenceNumber || '', p.status]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [payments, searchQuery, supplierById, invoiceById]);

  const availablePosForForm = useMemo(
    () =>
      purchaseOrders.filter(
        (po) => (!formSupplierId || po.supplierId === formSupplierId) && po.status !== 'CANCELLED' && po.status !== 'REJECTED'
      ),
    [purchaseOrders, formSupplierId]
  );

  const availableReceiptsForForm = useMemo(
    () =>
      receipts.filter((rec) => {
        if (rec.status === 'CANCELLED') return false;
        if (formPoId) return rec.purchaseOrderId === formPoId;
        if (formSupplierId) return rec.supplierId === formSupplierId;
        return true;
      }),
    [receipts, formPoId, formSupplierId]
  );

  const computedFormTotal = useMemo(() => {
    const sub = Number(formSubtotal);
    const tax = Number(formTax);
    const disc = Number(formDiscount);
    const s = Number.isFinite(sub) ? sub : 0;
    const t = Number.isFinite(tax) ? tax : 0;
    const d = Number.isFinite(disc) ? disc : 0;
    return roundMoney(Math.max(0, s + t - d));
  }, [formSubtotal, formTax, formDiscount]);

  const openCreateInvoiceModal = () => {
    if (!canManage) return;
    setEditingInvoice(null);
    setFormInvoiceNumber(generateInvoiceNumber(invoices));
    const firstActiveSup = suppliers.find((s) => s.status === 'ACTIVE') || suppliers[0];
    setFormSupplierId(firstActiveSup?.id || '');
    setFormPoId('');
    setFormReceiptId('');
    setFormInvoiceDate(toDateInputValue(Date.now()));
    setFormDueDate(toDateInputValue(Date.now() + 30 * MS_PER_DAY));
    setFormSubtotal('0');
    setFormTax('0');
    setFormDiscount('0');
    setFormError(null);
    setIsInvoiceModalOpen(true);
  };

  const openEditInvoiceModal = (inv: SupplierInvoiceDoc) => {
    if (!canManage) return;
    setEditingInvoice(inv);
    setFormInvoiceNumber(inv.invoiceNumber);
    setFormSupplierId(inv.supplierId);
    setFormPoId(inv.purchaseOrderId || '');
    setFormReceiptId(inv.receiptId || '');
    setFormInvoiceDate(toDateInputValue(inv.invoiceDate));
    setFormDueDate(toDateInputValue(inv.dueDate));
    setFormSubtotal(String(inv.subtotal ?? 0));
    setFormTax(String(inv.taxAmount ?? 0));
    setFormDiscount(String(inv.discountAmount ?? 0));
    setFormError(null);
    setIsInvoiceModalOpen(true);
  };

  const handleFormReceiptChange = (receiptId: string) => {
    setFormReceiptId(receiptId);
    const matched = receiptById.get(receiptId);
    if (matched) {
      if (!formPoId) setFormPoId(matched.purchaseOrderId);
      if (!formSupplierId) setFormSupplierId(matched.supplierId);
      setFormSubtotal(String(roundMoney(matched.totalReceivedCost || 0)));
    }
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || isSavingInvoice) return;

    const trimmedNum = formInvoiceNumber.trim().toUpperCase();
    const sub = Number(formSubtotal);
    const tax = Number(formTax);
    const disc = Number(formDiscount);
    const invDateMs = new Date(`${formInvoiceDate}T12:00:00`).getTime();
    const dueDateMs = new Date(`${formDueDate}T12:00:00`).getTime();

    if (!trimmedNum) {
      setFormError('Invoice number is required.');
      return;
    }
    if (!formSupplierId) {
      setFormError('Please select a supplier.');
      return;
    }
    if (!Number.isFinite(invDateMs) || !Number.isFinite(dueDateMs)) {
      setFormError('Please enter valid invoice and due dates.');
      return;
    }
    if (!Number.isFinite(sub) || sub <= 0) {
      setFormError('Subtotal must be greater than 0.');
      return;
    }
    if (!Number.isFinite(tax) || tax < 0 || !Number.isFinite(disc) || disc < 0) {
      setFormError('Tax and discount amounts must be 0 or greater.');
      return;
    }

    const totalAmount = roundMoney(sub + tax - disc);
    if (totalAmount <= 0) {
      setFormError('Total invoice amount must be greater than 0.');
      return;
    }

    const payload: Omit<SupplierInvoiceDoc, 'id' | 'createdAt' | 'updatedAt' | 'organizationId' | 'createdBy'> = {
      supplierId: formSupplierId,
      invoiceNumber: trimmedNum,
      invoiceDate: invDateMs,
      dueDate: dueDateMs,
      currency: 'ETB',
      subtotal: roundMoney(sub),
      taxAmount: roundMoney(tax),
      discountAmount: roundMoney(disc),
      totalAmount,
      amountPaid: editingInvoice ? editingInvoice.amountPaid : 0,
      balanceDue: editingInvoice ? roundMoney(Math.max(0, totalAmount - editingInvoice.amountPaid)) : totalAmount,
      status: editingInvoice ? 'DRAFT' : 'DRAFT',
    };
    if (formPoId) payload.purchaseOrderId = formPoId;
    if (formReceiptId) payload.receiptId = formReceiptId;

    setIsSavingInvoice(true);
    setFormError(null);

    try {
      const actorId = userId || 'system';
      if (mockMode) {
        const now = Date.now();
        if (editingInvoice) {
          setInvoices((prev) =>
            prev.map((inv) =>
              inv.id === editingInvoice.id
                ? { ...inv, ...payload, updatedAt: now, updatedBy: actorId }
                : inv
            )
          );
          setFeedback({ type: 'success', message: `Updated ${trimmedNum} (mock session).` });
        } else {
          setInvoices((prev) => [
            {
              id: `mock_inv_${now}`,
              organizationId: organizationId || 'mock',
              createdAt: now,
              createdBy: actorId,
              updatedAt: now,
              updatedBy: actorId,
              ...payload,
            },
            ...prev,
          ]);
          setFeedback({ type: 'success', message: `Created draft ${trimmedNum} (mock session).` });
        }
        setIsInvoiceModalOpen(false);
        return;
      }

      if (!organizationId) {
        setFormError('No active organization selected.');
        return;
      }

      if (editingInvoice) {
        await firestore.supplierInvoices.update(organizationId, editingInvoice.id, payload, actorId);
        setFeedback({ type: 'success', message: `Invoice ${trimmedNum} updated. Re-run 3-way match to verify.` });
      } else {
        await firestore.supplierInvoices.create(organizationId, payload, actorId);
        setFeedback({ type: 'success', message: `Draft invoice ${trimmedNum} created.` });
      }
      setIsInvoiceModalOpen(false);
    } catch (err: any) {
      console.error('Failed to save supplier invoice:', err);
      setFormError(err?.message || 'Failed to save invoice. Check permissions and try again.');
    } finally {
      setIsSavingInvoice(false);
    }
  };

  const handleSubmitAndMatch = async (inv: SupplierInvoiceDoc) => {
    if (!canManage || isBusy) return;
    setIsBusy(true);
    try {
      if (mockMode) {
        const matched = Boolean(inv.purchaseOrderId && inv.receiptId);
        const discrepancies = [
          ...(!inv.purchaseOrderId ? ['MISSING_PO'] : []),
          ...(!inv.receiptId ? ['MISSING_RECEIPT'] : []),
        ];
        setInvoices((prev) =>
          prev.map((i) => (i.id === inv.id ? { ...i, status: matched ? 'MATCHED' : 'DISPUTED' } : i))
        );
        setMatchResults((prev) => [
          {
            id: `mock_match_${Date.now()}`,
            organizationId: organizationId || 'mock',
            invoiceId: inv.id,
            status: matched ? 'MATCHED' : 'MISSING_PO',
            discrepancies,
            matchedAt: Date.now(),
            matchedBy: userId || 'system',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            createdBy: userId || 'system',
          },
          ...prev,
        ]);
        setFeedback({
          type: matched ? 'success' : 'error',
          message: matched
            ? `${inv.invoiceNumber} matched PO & GRN (mock session).`
            : `${inv.invoiceNumber} disputed: ${discrepancies.join(', ')}.`,
        });
        return;
      }

      if (!organizationId || !userId) return;
      await AccountsPayableService.submitInvoice(organizationId, inv.id, userId, roleStr);
      setFeedback({ type: 'success', message: `Three-way match completed for ${inv.invoiceNumber}.` });
    } catch (err: any) {
      console.error('Three-way match failed:', err);
      setFeedback({ type: 'error', message: err?.message || 'Failed to run three-way match.' });
    } finally {
      setIsBusy(false);
    }
  };

  const handleApproveInvoice = async (inv: SupplierInvoiceDoc) => {
    if (!canApproveAndPay || isBusy) return;
    if (inv.status !== 'MATCHED') {
      setFeedback({
        type: 'error',
        message: 'Approval blocked: Invoice must be MATCHED against a PO and Goods Receipt first.',
      });
      return;
    }

    setIsBusy(true);
    try {
      if (mockMode) {
        setInvoices((prev) =>
          prev.map((i) => (i.id === inv.id ? { ...i, status: 'APPROVED' } : i))
        );
        setFeedback({ type: 'success', message: `${inv.invoiceNumber} approved (mock session).` });
        return;
      }

      if (!organizationId || !userId) return;
      await AccountsPayableService.approveInvoice(organizationId, inv.id, userId, roleStr);
      setFeedback({ type: 'success', message: `${inv.invoiceNumber} approved for payment.` });
    } catch (err: any) {
      console.error('Failed to approve invoice:', err);
      setFeedback({ type: 'error', message: err?.message || 'Failed to approve invoice.' });
    } finally {
      setIsBusy(false);
    }
  };

  const openPaymentModal = (inv: SupplierInvoiceDoc) => {
    if (!canApproveAndPay) return;
    setPayInvoice(inv);
    setPayAmount(String(roundMoney(inv.balanceDue)));
    setPayMethod(PAYMENT_METHODS[0]);
    setPayRef('');
    setPayError(null);
  };

  const handlePostPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoice || !canApproveAndPay || isPostingPayment) return;

    const amount = roundMoney(Number(payAmount));
    if (!Number.isFinite(amount) || amount <= 0) {
      setPayError('Payment amount must be greater than 0.');
      return;
    }
    if (amount > payInvoice.balanceDue + 0.01) {
      setPayError(`Payment exceeds remaining balance of ${formatEtb(payInvoice.balanceDue)}.`);
      return;
    }

    setIsPostingPayment(true);
    setPayError(null);

    try {
      const actorId = userId || 'system';
      if (mockMode) {
        const now = Date.now();
        const newPaid = roundMoney(payInvoice.amountPaid + amount);
        const newBalance = roundMoney(Math.max(0, payInvoice.totalAmount - newPaid));
        const nextStatus: SupplierInvoiceStatus = newBalance <= 0.005 ? 'PAID' : 'PARTIALLY_PAID';
        setInvoices((prev) =>
          prev.map((i) =>
            i.id === payInvoice.id
              ? { ...i, amountPaid: newPaid, balanceDue: newBalance, status: nextStatus }
              : i
          )
        );
        setPayments((prev) => [
          {
            id: `mock_pay_${now}`,
            organizationId: organizationId || 'mock',
            invoiceId: payInvoice.id,
            supplierId: payInvoice.supplierId,
            amount,
            paymentDate: now,
            paymentMethod: payMethod,
            ...(payRef.trim() ? { referenceNumber: payRef.trim() } : {}),
            status: 'POSTED',
            postedBy: actorId,
            createdAt: now,
            updatedAt: now,
            createdBy: actorId,
          },
          ...prev,
        ]);
        setFeedback({ type: 'success', message: `Recorded ${formatEtb(amount)} payment (mock session).` });
        setPayInvoice(null);
        return;
      }

      if (!organizationId || !userId) {
        setPayError('Session context missing.');
        return;
      }

      await PaymentProcessingService.postPayment(
        organizationId,
        payInvoice.id,
        amount,
        payMethod,
        userId,
        roleStr,
        payRef.trim() || undefined
      );
      setFeedback({ type: 'success', message: `Payment of ${formatEtb(amount)} posted to ${payInvoice.invoiceNumber}.` });
      setPayInvoice(null);
    } catch (err: any) {
      console.error('Failed to post payment:', err);
      setPayError(err?.message || 'Failed to post payment. Verify Owner/Admin permissions.');
    } finally {
      setIsPostingPayment(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget || isBusy) return;
    setIsBusy(true);
    try {
      const actorId = userId || 'system';
      if (confirmTarget.type === 'VOID_INVOICE') {
        const inv = confirmTarget.invoice;
        if (mockMode) {
          setInvoices((prev) => prev.map((i) => (i.id === inv.id ? { ...i, status: 'VOID' } : i)));
        } else if (organizationId) {
          await firestore.supplierInvoices.update(organizationId, inv.id, { status: 'VOID' }, actorId);
        }
        setFeedback({ type: 'success', message: `Invoice ${inv.invoiceNumber} voided.` });
      } else {
        const pay = confirmTarget.payment;
        if (mockMode) {
          setPayments((prev) => prev.map((p) => (p.id === pay.id ? { ...p, status: 'REVERSED' } : p)));
          setInvoices((prev) =>
            prev.map((inv) => {
              if (inv.id !== pay.invoiceId) return inv;
              const newPaid = roundMoney(Math.max(0, inv.amountPaid - pay.amount));
              const newBal = roundMoney(Math.max(0, inv.totalAmount - newPaid));
              return {
                ...inv,
                amountPaid: newPaid,
                balanceDue: newBal,
                status: newPaid <= 0.005 ? 'APPROVED' : 'PARTIALLY_PAID',
              };
            })
          );
        } else if (organizationId && userId) {
          await PaymentProcessingService.reversePayment(organizationId, pay.id, userId, roleStr);
        }
        setFeedback({ type: 'success', message: `Payment of ${formatEtb(pay.amount)} reversed.` });
      }
      setConfirmTarget(null);
    } catch (err: any) {
      console.error('AP confirm action failed:', err);
      setFeedback({ type: 'error', message: err?.message || 'Action failed. Check permissions.' });
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (subView === 'PAYMENTS') {
      if (filteredPayments.length === 0) return;
      const headers = ['Payment Date', 'Invoice Number', 'Supplier', 'Method', 'Reference', 'Amount (ETB)', 'Status'];
      const rows = [
        headers.map(escapeCsvCell).join(','),
        ...filteredPayments.map((p) =>
          [
            formatDate(p.paymentDate),
            invoiceById.get(p.invoiceId)?.invoiceNumber || p.invoiceId,
            supplierById.get(p.supplierId)?.supplierName || p.supplierId,
            p.paymentMethod,
            p.referenceNumber || '',
            p.amount,
            p.status,
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];
      downloadCsv(rows.join('\n'), `supplier-payments-${dateStamp}.csv`);
      setFeedback({ type: 'success', message: `Exported ${filteredPayments.length} payment(s) to CSV.` });
      return;
    }

    if (filteredInvoices.length === 0) return;
    const headers = [
      'Invoice Number',
      'Supplier',
      'PO Number',
      'GRN Number',
      'Invoice Date',
      'Due Date',
      'Subtotal (ETB)',
      'Tax (ETB)',
      'Discount (ETB)',
      'Total (ETB)',
      'Paid (ETB)',
      'Balance Due (ETB)',
      'Status',
      'Aging Bucket',
    ];
    const rows = [
      headers.map(escapeCsvCell).join(','),
      ...filteredInvoices.map((inv) =>
        [
          inv.invoiceNumber,
          supplierById.get(inv.supplierId)?.supplierName || inv.supplierId,
          inv.purchaseOrderId ? poById.get(inv.purchaseOrderId)?.poNumber || inv.purchaseOrderId : '',
          inv.receiptId ? receiptById.get(inv.receiptId)?.receiptNumber || inv.receiptId : '',
          formatDate(inv.invoiceDate),
          formatDate(inv.dueDate),
          inv.subtotal,
          inv.taxAmount,
          inv.discountAmount,
          inv.totalAmount,
          inv.amountPaid,
          inv.balanceDue,
          inv.status,
          getAgingBucket(inv, nowMs) || 'SETTLED',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    downloadCsv(rows.join('\n'), `supplier-invoices-${dateStamp}.csv`);
    setFeedback({ type: 'success', message: `Exported ${filteredInvoices.length} invoice(s) to CSV.` });
  };

  const downloadCsv = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
      <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-[3rem] shadow-premium border border-slate-100 dark:border-slate-800 space-y-6 print:hidden">
        {/* Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tighter uppercase mb-1 flex items-center gap-3">
              <i className="fas fa-file-invoice-dollar text-brand-500"></i>
              Accounts Payable &amp; Settlement
            </h3>
            <p className="text-[10px] uppercase font-bold tracking-widest text-slate-400">
              Strict Three-Way Matching, Aging &amp; Partial / Full Payments
              {mockMode ? ' · Mock Mode (Local Session Only)' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={subView === 'INVOICES' ? filteredInvoices.length === 0 : filteredPayments.length === 0}
              onClick={handleExportCsv}
              className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center gap-2"
            >
              <i className="fas fa-file-csv text-emerald-600 dark:text-emerald-400"></i>
              Export CSV
            </button>
            {canManage && (
              <button
                type="button"
                onClick={openCreateInvoiceModal}
                className="px-5 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 flex items-center gap-2 shadow-sm"
              >
                <i className="fas fa-plus"></i>
                New Invoice
              </button>
            )}
          </div>
        </div>

        {/* Feedback */}
        {feedback && (
          <div
            className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
            }`}
          >
            <span>
              <i className={`fas ${feedback.type === 'success' ? 'fa-check-circle' : 'fa-circle-exclamation'} mr-2`}></i>
              {feedback.message}
            </span>
            <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100" aria-label="Dismiss">
              <i className="fas fa-times"></i>
            </button>
          </div>
        )}

        {loadError && (
          <div className="px-4 py-3 rounded-2xl border bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
            <i className="fas fa-triangle-exclamation mr-2"></i>
            {loadError}
          </div>
        )}

        {/* KPI strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Open Balance</p>
            <p className="text-xl font-black text-slate-900 dark:text-white mt-1">{formatEtb(aging.openBalance)}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Overdue</p>
            <p className="text-xl font-black text-rose-600 dark:text-rose-400 mt-1">{formatEtb(aging.overdueBalance)}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Disputed (Blocked)</p>
            <p className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">{aging.disputedCount}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Total Paid</p>
            <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{formatEtb(aging.totalPaid)}</p>
          </div>
        </div>

        {/* Interactive Aging Buckets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              Aging Buckets (Click to filter)
            </span>
            {agingFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setAgingFilter('ALL')}
                className="text-[10px] font-black uppercase tracking-widest text-brand-600 dark:text-brand-400 hover:underline"
              >
                Clear Aging Filter
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {(
              [
                { key: 'CURRENT', label: 'Current (Not Due)', tone: 'text-emerald-600 dark:text-emerald-400' },
                { key: 'OVERDUE_1_30', label: '1–30 Days Overdue', tone: 'text-amber-600 dark:text-amber-400' },
                { key: 'OVERDUE_31_60', label: '31–60 Days Overdue', tone: 'text-orange-600 dark:text-orange-400' },
                { key: 'OVERDUE_61_PLUS', label: '61+ Days Overdue', tone: 'text-rose-600 dark:text-rose-400' },
              ] as const
            ).map((item) => {
              const data = aging.buckets[item.key];
              const isSelected = agingFilter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setSubView('INVOICES');
                    setAgingFilter(isSelected ? 'ALL' : item.key);
                  }}
                  className={`p-3.5 rounded-2xl border text-left transition-colors ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-950 dark:border-white'
                      : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="text-[9px] font-black uppercase tracking-widest opacity-70">{item.label}</div>
                  <div className={`text-sm font-black mt-1 ${isSelected ? '' : item.tone}`}>
                    {formatEtb(data.amount)}
                  </div>
                  <div className="text-[10px] opacity-60 mt-0.5">
                    {data.count} invoice{data.count === 1 ? '' : 's'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sub-view switcher & search */}
        <div className="flex flex-col gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex rounded-2xl bg-slate-100 dark:bg-slate-950 p-1 border border-slate-200 dark:border-slate-800 self-start">
              <button
                type="button"
                onClick={() => setSubView('INVOICES')}
                className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors ${
                  subView === 'INVOICES'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Invoices ({invoices.length})
              </button>
              <button
                type="button"
                onClick={() => setSubView('PAYMENTS')}
                className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors ${
                  subView === 'PAYMENTS'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Payments Ledger ({payments.length})
              </button>
            </div>

            <div className="relative flex-1 max-w-sm">
              <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={subView === 'INVOICES' ? 'Search invoice, supplier, PO, or GRN...' : 'Search payment, invoice, ref...'}
                className="w-full pl-10 pr-4 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
              />
            </div>
          </div>

          {subView === 'INVOICES' && (
            <div className="flex flex-wrap gap-2">
              {STATUS_FILTERS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setStatusFilter(opt)}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-colors ${
                    statusFilter === opt
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-950 dark:border-white'
                      : 'bg-white dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  {opt.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Table Content */}
        {loading ? (
          <div className="py-16 text-center text-slate-400">
            <i className="fas fa-spinner fa-spin text-2xl mb-3"></i>
            <p className="text-[10px] font-black uppercase tracking-widest">Loading accounts payable...</p>
          </div>
        ) : subView === 'INVOICES' ? (
          filteredInvoices.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-3xl">
              <i className="fas fa-receipt text-6xl mb-5 text-slate-300 dark:text-slate-700"></i>
              <p className="text-base font-black uppercase tracking-[0.25em] text-slate-700 dark:text-slate-300">
                {invoices.length === 0 ? 'No Invoices Logged' : 'No Matching Invoices'}
              </p>
              <p className="mt-2 text-xs text-slate-400 max-w-sm">
                {invoices.length === 0
                  ? 'Create a supplier invoice linked to a Purchase Order and Goods Receipt to run strict three-way matching.'
                  : 'Try clearing your search, status, or aging filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-black uppercase tracking-widest text-slate-400">
                    <th className="py-3 px-4">Invoice</th>
                    <th className="py-3 px-4">PO / GRN</th>
                    <th className="py-3 px-4">Due Date</th>
                    <th className="py-3 px-4 text-right">Total / Balance</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredInvoices.map((inv) => {
                    const supplierName = supplierById.get(inv.supplierId)?.supplierName || inv.supplierId;
                    const poNum = inv.purchaseOrderId ? poById.get(inv.purchaseOrderId)?.poNumber || inv.purchaseOrderId.slice(0, 8) : '—';
                    const recNum = inv.receiptId ? receiptById.get(inv.receiptId)?.receiptNumber || inv.receiptId.slice(0, 8) : '—';
                    const match = latestMatchByInvoiceId.get(inv.id);
                    const bucket = getAgingBucket(inv, nowMs);
                    const isOverdue = bucket && bucket !== 'CURRENT';

                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                        <td className="py-4 px-4 align-top">
                          <div className="font-black text-slate-900 dark:text-white">{inv.invoiceNumber}</div>
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                            {supplierName}
                          </div>
                        </td>
                        <td className="py-4 px-4 align-top text-[11px] text-slate-600 dark:text-slate-300">
                          <div>PO: <span className="font-bold">{poNum}</span></div>
                          <div className="mt-0.5">GRN: <span className="font-bold">{recNum}</span></div>
                        </td>
                        <td className="py-4 px-4 align-top whitespace-nowrap">
                          <div className={`font-semibold ${isOverdue ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}`}>
                            {formatDate(inv.dueDate)}
                          </div>
                          {isOverdue && (
                            <span className="text-[9px] font-black uppercase tracking-wider text-rose-500">
                              Overdue
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-4 align-top text-right whitespace-nowrap">
                          <div className="font-black text-slate-900 dark:text-white">{formatEtb(inv.totalAmount)}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Bal: <span className="font-bold">{formatEtb(inv.balanceDue)}</span>
                          </div>
                        </td>
                        <td className="py-4 px-4 align-top">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-xl border text-[10px] font-black uppercase tracking-widest whitespace-nowrap ${
                              INVOICE_BADGE_MAP[inv.status] || INVOICE_BADGE_MAP.DRAFT
                            }`}
                          >
                            {inv.status.replace(/_/g, ' ')}
                          </span>
                          {inv.status === 'DISPUTED' && match?.discrepancies && match.discrepancies.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5 max-w-[190px]">
                              {match.discrepancies.map((d) => (
                                <span
                                  key={d}
                                  className="px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[9px] font-bold uppercase"
                                >
                                  {d.replace(/_/g, ' ')}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-4 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPrintInvoice(inv)}
                              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="View / Print voucher"
                            >
                              <i className="fas fa-print text-[11px]"></i>
                            </button>

                            {canManage && ['DRAFT', 'PENDING_MATCH', 'DISPUTED'].includes(inv.status) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditInvoiceModal(inv)}
                                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title="Edit invoice"
                                >
                                  <i className="fas fa-pen text-[11px]"></i>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSubmitAndMatch(inv)}
                                  className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/50 text-amber-800 dark:text-amber-200 text-[10px] font-black uppercase tracking-wider hover:bg-amber-500/25 disabled:opacity-50"
                                  title="Run strict three-way match"
                                >
                                  Match
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmTarget({ type: 'VOID_INVOICE', invoice: inv })}
                                  className="p-2 rounded-xl border border-rose-200 dark:border-rose-700/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                                  title="Void invoice"
                                >
                                  <i className="fas fa-ban text-[11px]"></i>
                                </button>
                              </>
                            )}

                            {canApproveAndPay && inv.status === 'MATCHED' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApproveInvoice(inv)}
                                className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-800 dark:text-emerald-200 text-[10px] font-black uppercase tracking-wider hover:bg-emerald-500/25 disabled:opacity-50"
                              >
                                Approve
                              </button>
                            )}

                            {!canApproveAndPay && inv.status === 'MATCHED' && (
                              <span
                                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[9px] font-bold uppercase text-slate-400"
                                title="Only Owner or Admin can approve and post payments"
                              >
                                Owner Approval
                              </span>
                            )}

                            {canApproveAndPay && (inv.status === 'APPROVED' || inv.status === 'PARTIALLY_PAID') && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openPaymentModal(inv)}
                                className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-wider hover:opacity-90 disabled:opacity-50"
                              >
                                Pay
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : filteredPayments.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-3xl text-slate-400">
            <p className="text-xs font-black uppercase tracking-widest">No Supplier Payments Recorded</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-black uppercase tracking-widest text-slate-400">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Invoice</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Method / Ref</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  {canApproveAndPay && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredPayments.map((pay) => (
                  <tr key={pay.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="py-4 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatDate(pay.paymentDate)}
                    </td>
                    <td className="py-4 px-4 font-black text-slate-900 dark:text-white whitespace-nowrap">
                      {invoiceById.get(pay.invoiceId)?.invoiceNumber || pay.invoiceId.slice(0, 8)}
                    </td>
                    <td className="py-4 px-4 text-slate-700 dark:text-slate-300">
                      {supplierById.get(pay.supplierId)?.supplierName || pay.supplierId}
                    </td>
                    <td className="py-4 px-4 text-slate-600 dark:text-slate-300">
                      <div className="font-semibold">{pay.paymentMethod}</div>
                      {pay.referenceNumber && <div className="text-[10px] text-slate-400">Ref: {pay.referenceNumber}</div>}
                    </td>
                    <td className="py-4 px-4 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                      {formatEtb(pay.amount)}
                    </td>
                    <td className="py-4 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-xl border text-[10px] font-black uppercase tracking-widest ${
                          pay.status === 'POSTED'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-600/60'
                            : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-600/60'
                        }`}
                      >
                        {pay.status}
                      </span>
                    </td>
                    {canApproveAndPay && (
                      <td className="py-4 px-4 text-right">
                        {pay.status === 'POSTED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmTarget({ type: 'REVERSE_PAYMENT', payment: pay })}
                            className="px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-700/60 text-rose-600 dark:text-rose-400 text-[10px] font-black uppercase tracking-wider hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                          >
                            Reverse
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Invoice Modal */}
      {isInvoiceModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm print:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSavingInvoice) setIsInvoiceModalOpen(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                  {editingInvoice ? `Edit ${editingInvoice.invoiceNumber}` : 'New Supplier Invoice'}
                </h4>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-0.5">
                  Link PO &amp; Goods Receipt to pass strict 3-way matching
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingInvoice}
                onClick={() => setIsInvoiceModalOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500"
                aria-label="Close modal"
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handleSaveInvoice} className="p-6 space-y-4">
              {formError && (
                <div className="px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                  <i className="fas fa-circle-exclamation mr-2"></i>
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Invoice Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={formInvoiceNumber}
                    onChange={(e) => setFormInvoiceNumber(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Supplier *
                  </label>
                  <select
                    required
                    value={formSupplierId}
                    onChange={(e) => {
                      setFormSupplierId(e.target.value);
                      setFormPoId('');
                      setFormReceiptId('');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    <option value="">Select supplier...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.supplierName} ({s.supplierCode})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Linked Purchase Order
                  </label>
                  <select
                    value={formPoId}
                    onChange={(e) => {
                      setFormPoId(e.target.value);
                      setFormReceiptId('');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    <option value="">None linked</option>
                    {availablePosForForm.map((po) => (
                      <option key={po.id} value={po.id}>
                        {po.poNumber} · {formatEtb(po.totalAmount)} ({po.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Linked Goods Receipt (GRN)
                  </label>
                  <select
                    value={formReceiptId}
                    onChange={(e) => handleFormReceiptChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    <option value="">None linked</option>
                    {availableReceiptsForForm.map((rec) => (
                      <option key={rec.id} value={rec.id}>
                        {rec.receiptNumber} · {formatEtb(rec.totalReceivedCost)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Invoice Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={formInvoiceDate}
                    onChange={(e) => setFormInvoiceDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Due Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Subtotal (ETB) *
                  </label>
                  <input
                    type="number"
                    min={0.01}
                    step="0.01"
                    required
                    value={formSubtotal}
                    onChange={(e) => setFormSubtotal(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Tax (ETB)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={formTax}
                    onChange={(e) => setFormTax(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Discount (ETB)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={formDiscount}
                    onChange={(e) => setFormDiscount(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Invoice Total</span>
                  <div className="text-xl font-black text-slate-900 dark:text-white">{formatEtb(computedFormTotal)}</div>
                </div>
                <div className="flex items-center justify-end gap-3">
                  <button
                    type="button"
                    disabled={isSavingInvoice}
                    onClick={() => setIsInvoiceModalOpen(false)}
                    className="px-5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingInvoice}
                    className="px-6 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 disabled:opacity-50"
                  >
                    {isSavingInvoice ? 'Saving...' : editingInvoice ? 'Save Changes' : 'Save Draft'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm print:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isPostingPayment) setPayInvoice(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                  Record Payment
                </h4>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-0.5">
                  {payInvoice.invoiceNumber} · Balance {formatEtb(payInvoice.balanceDue)}
                </p>
              </div>
              <button
                type="button"
                disabled={isPostingPayment}
                onClick={() => setPayInvoice(null)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500"
                aria-label="Close modal"
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handlePostPayment} className="p-6 space-y-4">
              {payError && (
                <div className="px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                  {payError}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Amount (ETB) *
                </label>
                <input
                  type="number"
                  min={0.01}
                  max={payInvoice.balanceDue}
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                />
                <div className="text-[10px] text-slate-400 mt-1">
                  Remaining after payment:{' '}
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    {formatEtb(Math.max(0, roundMoney(payInvoice.balanceDue - (Number(payAmount) || 0))))}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Payment Method *
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Reference Number
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Bank txn ID, check #, or Telebirr ref"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={isPostingPayment}
                  onClick={() => setPayInvoice(null)}
                  className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPostingPayment}
                  className="px-5 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
                >
                  {isPostingPayment ? 'Posting...' : 'Post Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable AP Voucher Modal */}
      {printInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm print:static print:inset-auto print:bg-white print:p-0 print:block print:backdrop-blur-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPrintInvoice(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl print:max-w-none print:max-h-none print:overflow-visible print:rounded-none print:shadow-none print:border-0 print:bg-white print:text-black">
            <div className="flex items-start justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800 print:border-slate-300">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-brand-600 dark:text-brand-400 print:text-slate-500">
                  {organizationName || 'Rest_Menu'} · Accounts Payable Voucher
                </p>
                <h4 className="text-2xl font-black uppercase tracking-tight text-slate-900 dark:text-white print:text-black mt-0.5">
                  {printInvoice.invoiceNumber}
                </h4>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest flex items-center gap-2"
                >
                  <i className="fas fa-print"></i>Print
                </button>
                <button
                  type="button"
                  onClick={() => setPrintInvoice(null)}
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500"
                  aria-label="Close modal"
                >
                  <i className="fas fa-times"></i>
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Supplier</span>
                  <span className="font-bold text-slate-900 dark:text-white print:text-black">
                    {supplierById.get(printInvoice.supplierId)?.supplierName || printInvoice.supplierId}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Status</span>
                  <span className="font-bold text-slate-900 dark:text-white print:text-black">{printInvoice.status}</span>
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Invoice Date</span>
                  <span className="font-bold text-slate-900 dark:text-white print:text-black">
                    {formatDate(printInvoice.invoiceDate)}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Due Date</span>
                  <span className="font-bold text-slate-900 dark:text-white print:text-black">
                    {formatDate(printInvoice.dueDate)}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 print:bg-white print:border-slate-300 grid grid-cols-2 gap-4">
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Linked PO</span>
                  <span className="font-bold">
                    {printInvoice.purchaseOrderId
                      ? poById.get(printInvoice.purchaseOrderId)?.poNumber || printInvoice.purchaseOrderId
                      : 'None'}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Linked GRN</span>
                  <span className="font-bold">
                    {printInvoice.receiptId
                      ? receiptById.get(printInvoice.receiptId)?.receiptNumber || printInvoice.receiptId
                      : 'None'}
                  </span>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden print:border-slate-300 print:rounded-none">
                <table className="w-full text-left">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-slate-200">
                    <tr>
                      <td className="py-2.5 px-4 text-slate-500">Subtotal</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{formatEtb(printInvoice.subtotal)}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 text-slate-500">Tax</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{formatEtb(printInvoice.taxAmount)}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 text-slate-500">Discount</td>
                      <td className="py-2.5 px-4 text-right font-semibold">-{formatEtb(printInvoice.discountAmount)}</td>
                    </tr>
                    <tr className="bg-slate-50 dark:bg-slate-950 print:bg-slate-100 font-black">
                      <td className="py-3 px-4 uppercase tracking-wider text-[10px]">Total Invoice</td>
                      <td className="py-3 px-4 text-right">{formatEtb(printInvoice.totalAmount)}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 text-emerald-700 dark:text-emerald-400 print:text-black">Amount Paid</td>
                      <td className="py-2.5 px-4 text-right font-bold">{formatEtb(printInvoice.amountPaid)}</td>
                    </tr>
                    <tr className="bg-slate-50 dark:bg-slate-950 print:bg-slate-100 font-black">
                      <td className="py-3 px-4 uppercase tracking-wider text-[10px]">Balance Due</td>
                      <td className="py-3 px-4 text-right">{formatEtb(printInvoice.balanceDue)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {(paymentsByInvoiceId.get(printInvoice.id) || []).length > 0 && (
                <div className="space-y-2">
                  <h5 className="text-[10px] font-black uppercase tracking-widest text-slate-400">Payment History</h5>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden print:border-slate-300 print:rounded-none">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-[9px] font-black uppercase tracking-widest text-slate-400">
                        <tr>
                          <th className="py-2 px-4">Date</th>
                          <th className="py-2 px-4">Method</th>
                          <th className="py-2 px-4">Ref</th>
                          <th className="py-2 px-4 text-right">Amount</th>
                          <th className="py-2 px-4">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(paymentsByInvoiceId.get(printInvoice.id) || []).map((p) => (
                          <tr key={p.id}>
                            <td className="py-2 px-4">{formatDate(p.paymentDate)}</td>
                            <td className="py-2 px-4">{p.paymentMethod}</td>
                            <td className="py-2 px-4">{p.referenceNumber || '—'}</td>
                            <td className="py-2 px-4 text-right font-bold">{formatEtb(p.amount)}</td>
                            <td className="py-2 px-4">{p.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-8 pt-8 text-[10px] font-black uppercase tracking-widest text-slate-400">
                <div className="border-t border-slate-300 dark:border-slate-700 pt-2">Prepared By</div>
                <div className="border-t border-slate-300 dark:border-slate-700 pt-2">Approved By (Owner)</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Void / Reverse Confirm Modal */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm print:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isBusy) setConfirmTarget(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-md p-6 shadow-2xl space-y-5">
            <div>
              <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                {confirmTarget.type === 'VOID_INVOICE' ? 'Void Invoice?' : 'Reverse Payment?'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                {confirmTarget.type === 'VOID_INVOICE'
                  ? `Mark ${confirmTarget.invoice.invoiceNumber} as VOID? It will be excluded from aging balances.`
                  : `Reverse payment of ${formatEtb(confirmTarget.payment.amount)}? The invoice balance due will be restored atomically.`}
              </p>
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setConfirmTarget(null)}
                className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleConfirmAction}
                className="px-5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
              >
                {isBusy ? 'Working...' : confirmTarget.type === 'VOID_INVOICE' ? 'Void Invoice' : 'Reverse Payment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
