import React, { useEffect, useMemo, useState } from 'react';
import { Ingredient, Role } from '../types';
import {
  PurchaseOrderDoc,
  PurchaseOrderLineItem,
  PurchaseOrderStatus,
  SupplierDoc,
} from '../types/firestoreSchema';
import { firestore } from '../services/firestoreService';

interface PurchaseOrdersPanelProps {
  organizationId?: string;
  userId?: string;
  currentUserRole?: Role;
  ingredients: Ingredient[];
  mockMode?: boolean;
}

const MANAGER_ROLES = ['system_admin', 'owner', 'manager'];

const STATUS_BADGE_MAP: Record<PurchaseOrderStatus, string> = {
  DRAFT: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600',
  PENDING_APPROVAL: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-600/60',
  APPROVED: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-600/60',
  REJECTED: 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-600/60',
  PARTIALLY_RECEIVED: 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 border-sky-300 dark:border-sky-600/60',
  RECEIVED: 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200 border-teal-300 dark:border-teal-600/60',
  CANCELLED: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-700/50',
};

const STATUS_FILTERS: Array<'ALL' | PurchaseOrderStatus> = [
  'ALL',
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
];

interface DraftLineItem {
  key: string;
  inventoryItemId: string;
  inventoryItemName: string;
  unit: string;
  quantity: string;
  unitCost: string;
}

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

function generatePoNumber(existing: PurchaseOrderDoc[]): string {
  const year = new Date().getFullYear();
  const prefix = `PO-${year}-`;
  const maxSeq = existing.reduce((max, po) => {
    if (!po.poNumber?.startsWith(prefix)) return max;
    const seq = Number.parseInt(po.poNumber.slice(prefix.length), 10);
    return Number.isFinite(seq) && seq > max ? seq : max;
  }, 0);
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function createEmptyLine(ingredients: Ingredient[]): DraftLineItem {
  const key = `li_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const first = ingredients[0];
  return {
    key,
    inventoryItemId: first ? first.id : '',
    inventoryItemName: first ? first.name : '',
    unit: first ? first.unit : 'kg',
    quantity: '1',
    unitCost: '0',
  };
}

export const PurchaseOrdersPanel: React.FC<PurchaseOrdersPanelProps> = ({
  organizationId,
  userId,
  currentUserRole,
  ingredients,
  mockMode = false,
}) => {
  const canManage = MANAGER_ROLES.includes(currentUserRole || '');

  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderDoc[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PurchaseOrderStatus>('ALL');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPo, setEditingPo] = useState<PurchaseOrderDoc | null>(null);
  const [formPoNumber, setFormPoNumber] = useState('');
  const [formSupplierId, setFormSupplierId] = useState('');
  const [formExpectedDate, setFormExpectedDate] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formLines, setFormLines] = useState<DraftLineItem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // View details modal
  const [inspectPo, setInspectPo] = useState<PurchaseOrderDoc | null>(null);

  // Confirm modal for cancel / delete
  const [confirmTarget, setConfirmTarget] = useState<{
    po: PurchaseOrderDoc;
    action: 'CANCEL' | 'DELETE';
  } | null>(null);
  const [isActionBusy, setIsActionBusy] = useState(false);

  useEffect(() => {
    if (mockMode || !organizationId) {
      setPurchaseOrders([]);
      setSuppliers([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const unsubOrders = firestore.purchaseOrders.subscribe(
      organizationId,
      (docs) => {
        const sorted = [...docs].sort((a, b) => (b.orderDate || b.createdAt || 0) - (a.orderDate || a.createdAt || 0));
        setPurchaseOrders(sorted);
        setLoading(false);
        setLoadError(null);
      },
      (err) => {
        console.error('Failed to subscribe to purchase orders:', err);
        setLoadError(err?.message || 'Unable to load purchase orders from Firestore.');
        setLoading(false);
      }
    );

    const unsubSuppliers = firestore.suppliers.subscribe(
      organizationId,
      (docs) => {
        setSuppliers(docs.filter((s) => s.status !== 'ARCHIVED'));
      },
      (err) => {
        console.error('Failed to subscribe to suppliers for PO panel:', err);
      }
    );

    return () => {
      unsubOrders();
      unsubSuppliers();
    };
  }, [organizationId, mockMode]);

  useEffect(() => {
    if (!isModalOpen && !inspectPo && !confirmTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmTarget && !isActionBusy) setConfirmTarget(null);
        else if (isModalOpen && !isSaving) setIsModalOpen(false);
        else if (inspectPo) setInspectPo(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, inspectPo, confirmTarget, isSaving, isActionBusy]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const activeSuppliers = useMemo(
    () =>
      suppliers
        .filter((s) => s.status === 'ACTIVE')
        .sort((a, b) => (a.supplierName || '').localeCompare(b.supplierName || '')),
    [suppliers]
  );

  const stats = useMemo(() => {
    const total = purchaseOrders.length;
    const pending = purchaseOrders.filter(
      (po) => po.status === 'DRAFT' || po.status === 'PENDING_APPROVAL'
    ).length;
    const approvedValue = purchaseOrders
      .filter((po) => po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED')
      .reduce((sum, po) => sum + (Number.isFinite(po.totalAmount) ? po.totalAmount : 0), 0);
    return { total, pending, approvedValue: roundMoney(approvedValue), activeSuppliers: activeSuppliers.length };
  }, [purchaseOrders, activeSuppliers]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return purchaseOrders.filter((po) => {
      if (statusFilter !== 'ALL' && po.status !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        po.poNumber,
        po.supplierName,
        po.notes,
        ...(po.lineItems || []).map((li) => li.inventoryItemName),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [purchaseOrders, searchQuery, statusFilter]);

  const draftTotal = useMemo(() => {
    return roundMoney(
      formLines.reduce((sum, line) => {
        const qty = Number(line.quantity);
        const cost = Number(line.unitCost);
        if (!Number.isFinite(qty) || !Number.isFinite(cost) || qty < 0 || cost < 0) return sum;
        return sum + qty * cost;
      }, 0)
    );
  }, [formLines]);

  const openCreateModal = () => {
    if (!canManage) return;
    setEditingPo(null);
    setFormPoNumber(generatePoNumber(purchaseOrders));
    setFormSupplierId(activeSuppliers[0]?.id || '');
    setFormExpectedDate('');
    setFormNotes('');
    setFormLines([createEmptyLine(ingredients)]);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (po: PurchaseOrderDoc) => {
    if (!canManage) return;
    setEditingPo(po);
    setFormPoNumber(po.poNumber);
    setFormSupplierId(po.supplierId);
    setFormExpectedDate(toDateInputValue(po.expectedDeliveryDate));
    setFormNotes(po.notes || '');
    setFormLines(
      (po.lineItems || []).length > 0
        ? po.lineItems.map((li, idx) => ({
            key: `li_edit_${idx}_${li.inventoryItemId}`,
            inventoryItemId: li.inventoryItemId,
            inventoryItemName: li.inventoryItemName,
            unit: li.unit,
            quantity: String(li.quantity),
            unitCost: String(li.unitCost),
          }))
        : [createEmptyLine(ingredients)]
    );
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleLineIngredientChange = (key: string, value: string) => {
    const matched = ingredients.find((ing) => ing.id === value);
    setFormLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        if (matched) {
          return {
            ...line,
            inventoryItemId: matched.id,
            inventoryItemName: matched.name,
            unit: matched.unit || line.unit,
          };
        }
        return {
          ...line,
          inventoryItemId: '__custom__',
          inventoryItemName: '',
        };
      })
    );
  };

  const updateLineField = (key: string, field: keyof DraftLineItem, value: string) => {
    setFormLines((prev) => prev.map((line) => (line.key === key ? { ...line, [field]: value } : line)));
  };

  const removeLine = (key: string) => {
    setFormLines((prev) => (prev.length > 1 ? prev.filter((line) => line.key !== key) : prev));
  };

  const handleSavePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || isSaving) return;

    const trimmedPoNumber = formPoNumber.trim().toUpperCase();
    if (!trimmedPoNumber) {
      setFormError('Purchase Order number is required.');
      return;
    }

    const selectedSupplier =
      suppliers.find((s) => s.id === formSupplierId) ||
      (editingPo && editingPo.supplierId === formSupplierId
        ? { id: editingPo.supplierId, supplierName: editingPo.supplierName }
        : null);

    if (!selectedSupplier) {
      setFormError('Please select a supplier. Create an active supplier first if the list is empty.');
      return;
    }

    if (formLines.length === 0) {
      setFormError('Add at least one line item.');
      return;
    }

    const normalizedLines: PurchaseOrderLineItem[] = [];
    for (let i = 0; i < formLines.length; i += 1) {
      const line = formLines[i];
      const itemName = line.inventoryItemName.trim();
      const unit = line.unit.trim();
      const qty = Number(line.quantity);
      const unitCost = Number(line.unitCost);

      if (!itemName) {
        setFormError(`Line ${i + 1}: Item name is required.`);
        return;
      }
      if (!unit) {
        setFormError(`Line ${i + 1}: Unit is required.`);
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        setFormError(`Line ${i + 1}: Quantity must be greater than 0.`);
        return;
      }
      if (!Number.isFinite(unitCost) || unitCost < 0) {
        setFormError(`Line ${i + 1}: Unit cost must be 0 or greater.`);
        return;
      }

      normalizedLines.push({
        inventoryItemId:
          line.inventoryItemId && line.inventoryItemId !== '__custom__'
            ? line.inventoryItemId
            : `custom_${Date.now()}_${i}`,
        inventoryItemName: itemName,
        unit,
        quantity: roundMoney(qty),
        unitCost: roundMoney(unitCost),
        totalCost: roundMoney(qty * unitCost),
      });
    }

    let expectedDeliveryDate: number | undefined;
    if (formExpectedDate) {
      const parsed = new Date(`${formExpectedDate}T12:00:00`).getTime();
      if (!Number.isFinite(parsed)) {
        setFormError('Expected delivery date is invalid.');
        return;
      }
      expectedDeliveryDate = parsed;
    }

    const totalAmount = roundMoney(normalizedLines.reduce((sum, li) => sum + li.totalCost, 0));
    const now = Date.now();

    const payload: Omit<PurchaseOrderDoc, 'id' | 'createdAt' | 'updatedAt' | 'organizationId' | 'createdBy'> = {
      poNumber: trimmedPoNumber,
      supplierId: selectedSupplier.id,
      supplierName: selectedSupplier.supplierName,
      status: editingPo ? editingPo.status : 'DRAFT',
      orderDate: editingPo ? editingPo.orderDate : now,
      totalAmount,
      lineItems: normalizedLines,
    };
    if (expectedDeliveryDate !== undefined) payload.expectedDeliveryDate = expectedDeliveryDate;
    if (formNotes.trim()) payload.notes = formNotes.trim();

    setIsSaving(true);
    setFormError(null);

    try {
      const actorId = userId || 'system';
      if (mockMode) {
        if (editingPo) {
          setPurchaseOrders((prev) =>
            prev.map((po) =>
              po.id === editingPo.id
                ? {
                    id: po.id,
                    organizationId: po.organizationId,
                    createdAt: po.createdAt,
                    createdBy: po.createdBy,
                    updatedAt: now,
                    updatedBy: actorId,
                    ...payload,
                  }
                : po
            )
          );
          setFeedback({ type: 'success', message: `Updated ${trimmedPoNumber} (mock session).` });
        } else {
          const mockDoc: PurchaseOrderDoc = {
            id: `mock_po_${now}`,
            organizationId: organizationId || 'mock',
            createdAt: now,
            updatedAt: now,
            createdBy: actorId,
            ...payload,
          };
          setPurchaseOrders((prev) => [mockDoc, ...prev]);
          setFeedback({ type: 'success', message: `Created draft ${trimmedPoNumber} (mock session).` });
        }
        setIsModalOpen(false);
        return;
      }

      if (!organizationId) {
        setFormError('No active organization selected.');
        return;
      }

      if (editingPo) {
        await firestore.purchaseOrders.update(organizationId, editingPo.id, payload, actorId);
        setFeedback({ type: 'success', message: `Purchase order ${trimmedPoNumber} updated.` });
      } else {
        await firestore.purchaseOrders.create(organizationId, payload, actorId);
        setFeedback({ type: 'success', message: `Draft purchase order ${trimmedPoNumber} created.` });
      }
      setIsModalOpen(false);
    } catch (err: any) {
      console.error('Failed to save purchase order:', err);
      setFormError(err?.message || 'Failed to save purchase order. Check permissions and try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTransitionStatus = async (po: PurchaseOrderDoc, nextStatus: PurchaseOrderStatus) => {
    if (!canManage || isActionBusy) return;
    setIsActionBusy(true);
    try {
      const actorId = userId || 'system';
      if (mockMode) {
        setPurchaseOrders((prev) =>
          prev.map((p) => (p.id === po.id ? { ...p, status: nextStatus, updatedAt: Date.now() } : p))
        );
        if (inspectPo?.id === po.id) setInspectPo({ ...inspectPo, status: nextStatus });
        setFeedback({ type: 'success', message: `${po.poNumber} marked ${nextStatus}.` });
        return;
      }

      if (!organizationId) return;
      await firestore.purchaseOrders.update(organizationId, po.id, { status: nextStatus }, actorId);
      if (inspectPo?.id === po.id) setInspectPo({ ...inspectPo, status: nextStatus });
      setFeedback({ type: 'success', message: `${po.poNumber} marked ${nextStatus}.` });
    } catch (err: any) {
      console.error('Failed to transition PO status:', err);
      setFeedback({ type: 'error', message: err?.message || 'Failed to update purchase order status.' });
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget || !canManage || isActionBusy) return;
    const { po, action } = confirmTarget;
    setIsActionBusy(true);
    try {
      const actorId = userId || 'system';
      if (mockMode) {
        if (action === 'CANCEL') {
          setPurchaseOrders((prev) =>
            prev.map((p) => (p.id === po.id ? { ...p, status: 'CANCELLED', updatedAt: Date.now() } : p))
          );
          setFeedback({ type: 'success', message: `${po.poNumber} cancelled (mock session).` });
        } else {
          setPurchaseOrders((prev) => prev.filter((p) => p.id !== po.id));
          setFeedback({ type: 'success', message: `${po.poNumber} deleted (mock session).` });
        }
        setConfirmTarget(null);
        return;
      }

      if (!organizationId) return;
      if (action === 'CANCEL') {
        await firestore.purchaseOrders.update(organizationId, po.id, { status: 'CANCELLED' }, actorId);
        setFeedback({ type: 'success', message: `${po.poNumber} cancelled.` });
      } else {
        await firestore.purchaseOrders.hardDelete(organizationId, po.id);
        setFeedback({ type: 'success', message: `${po.poNumber} deleted.` });
      }
      if (inspectPo?.id === po.id) setInspectPo(null);
      setConfirmTarget(null);
    } catch (err: any) {
      console.error(`Failed to ${action.toLowerCase()} PO:`, err);
      setFeedback({ type: 'error', message: err?.message || `Failed to ${action.toLowerCase()} purchase order.` });
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredOrders.length === 0) return;
    const escapeCsvCell = (value: unknown): string => {
      const str = String(value ?? '');
      return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };

    const headers = [
      'PO Number',
      'Supplier',
      'Status',
      'Order Date',
      'Expected Delivery',
      'Item',
      'Unit',
      'Quantity',
      'Unit Cost (ETB)',
      'Line Total (ETB)',
      'PO Total (ETB)',
      'Notes',
    ];
    const rows: string[] = [headers.map(escapeCsvCell).join(',')];

    for (const po of filteredOrders) {
      const lines = po.lineItems || [];
      if (lines.length === 0) {
        rows.push(
          [
            po.poNumber,
            po.supplierName,
            po.status,
            formatDate(po.orderDate),
            formatDate(po.expectedDeliveryDate),
            '',
            '',
            '',
            '',
            '',
            po.totalAmount,
            po.notes || '',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      } else {
        for (const li of lines) {
          rows.push(
            [
              po.poNumber,
              po.supplierName,
              po.status,
              formatDate(po.orderDate),
              formatDate(po.expectedDeliveryDate),
              li.inventoryItemName,
              li.unit,
              li.quantity,
              li.unitCost,
              li.totalCost,
              po.totalAmount,
              po.notes || '',
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
      }
    }

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute('download', `purchase-orders-${dateStamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setFeedback({ type: 'success', message: `Exported ${filteredOrders.length} purchase order(s) to CSV.` });
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
      <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-[3rem] shadow-premium border border-slate-100 dark:border-slate-800 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tighter uppercase mb-1 flex items-center gap-3">
              <i className="fas fa-file-invoice text-brand-500"></i>
              Purchase Order Lifecycle
            </h3>
            <p className="text-[10px] uppercase font-bold tracking-widest text-slate-400">
              Draft, Submit, Approve &amp; Track Vendor Orders
              {mockMode ? ' · Mock Mode (Local Session Only)' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!canManage && (
              <span className="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                <i className="fas fa-eye mr-1.5"></i>Read-Only
              </span>
            )}
            <button
              type="button"
              disabled={filteredOrders.length === 0}
              onClick={handleExportCsv}
              className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center gap-2"
            >
              <i className="fas fa-file-csv text-emerald-600 dark:text-emerald-400"></i>
              Export CSV
            </button>
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="px-5 py-3 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 transition-opacity flex items-center gap-2 shadow-sm"
              >
                <i className="fas fa-plus"></i>
                New Purchase Order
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
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="opacity-70 hover:opacity-100"
              aria-label="Dismiss notification"
            >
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
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Total POs</p>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{stats.total}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Draft / Pending</p>
            <p className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">{stats.pending}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Approved Commitment</p>
            <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
              {formatEtb(stats.approvedValue)}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Active Suppliers</p>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{stats.activeSuppliers}</p>
          </div>
        </div>

        {/* Search & status filters */}
        <div className="flex flex-col gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="relative max-w-md">
            <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search PO number, supplier, or item..."
              className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
            />
          </div>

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
        </div>

        {/* Content */}
        {loading ? (
          <div className="py-16 text-center text-slate-400">
            <i className="fas fa-spinner fa-spin text-2xl mb-3"></i>
            <p className="text-[10px] font-black uppercase tracking-widest">Loading purchase orders...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-3xl">
            <i className="fas fa-clipboard-list text-6xl mb-5 text-slate-300 dark:text-slate-700"></i>
            <p className="text-base font-black uppercase tracking-[0.25em] text-slate-700 dark:text-slate-300">
              {purchaseOrders.length === 0 ? 'No Purchase Orders' : 'No Matching Purchase Orders'}
            </p>
            <p className="mt-2 text-xs text-slate-400 max-w-sm">
              {purchaseOrders.length === 0
                ? activeSuppliers.length === 0
                  ? 'Register at least one active supplier in the Suppliers tab before creating a purchase order.'
                  : 'Create a draft purchase order to plan restocking and run manager approvals.'
                : 'Try adjusting your search term or status filter.'}
            </p>
            {purchaseOrders.length === 0 && canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-5 px-5 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90"
              >
                <i className="fas fa-plus mr-2"></i>Create First PO
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-black uppercase tracking-widest text-slate-400">
                  <th className="py-3 px-4">PO #</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Order / Expected</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Total</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredOrders.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="py-4 px-4 align-top font-black text-slate-900 dark:text-white whitespace-nowrap">
                      {po.poNumber}
                    </td>
                    <td className="py-4 px-4 align-top font-semibold text-slate-700 dark:text-slate-300">
                      {po.supplierName}
                    </td>
                    <td className="py-4 px-4 align-top whitespace-nowrap">
                      <div className="font-semibold text-slate-900 dark:text-white">{formatDate(po.orderDate)}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        ETA: {formatDate(po.expectedDeliveryDate)}
                      </div>
                    </td>
                    <td className="py-4 px-4 align-top text-slate-600 dark:text-slate-300">
                      {(po.lineItems || []).length} line{(po.lineItems || []).length === 1 ? '' : 's'}
                    </td>
                    <td className="py-4 px-4 align-top font-black text-slate-900 dark:text-white whitespace-nowrap">
                      {formatEtb(po.totalAmount)}
                    </td>
                    <td className="py-4 px-4 align-top">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-xl border text-[10px] font-black uppercase tracking-widest whitespace-nowrap ${
                          STATUS_BADGE_MAP[po.status] || STATUS_BADGE_MAP.DRAFT
                        }`}
                      >
                        {po.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-4 px-4 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectPo(po)}
                          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Inspect PO"
                        >
                          <i className="fas fa-eye text-[11px]"></i>
                        </button>

                        {canManage && po.status === 'DRAFT' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(po)}
                              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="Edit draft"
                            >
                              <i className="fas fa-pen text-[11px]"></i>
                            </button>
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => handleTransitionStatus(po, 'PENDING_APPROVAL')}
                              className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/50 text-amber-800 dark:text-amber-200 text-[10px] font-black uppercase tracking-wider hover:bg-amber-500/25 disabled:opacity-50"
                              title="Submit for approval"
                            >
                              Submit
                            </button>
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => setConfirmTarget({ po, action: 'DELETE' })}
                              className="p-2 rounded-xl border border-rose-200 dark:border-rose-700/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                              title="Delete draft"
                            >
                              <i className="fas fa-trash text-[11px]"></i>
                            </button>
                          </>
                        )}

                        {canManage && po.status === 'PENDING_APPROVAL' && (
                          <>
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => handleTransitionStatus(po, 'APPROVED')}
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-800 dark:text-emerald-200 text-[10px] font-black uppercase tracking-wider hover:bg-emerald-500/25 disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => handleTransitionStatus(po, 'REJECTED')}
                              className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/50 text-rose-700 dark:text-rose-300 text-[10px] font-black uppercase tracking-wider hover:bg-rose-500/25 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </>
                        )}

                        {canManage && po.status === 'APPROVED' && (
                          <button
                            type="button"
                            disabled={isActionBusy}
                            onClick={() => setConfirmTarget({ po, action: 'CANCEL' })}
                            className="px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-700/60 text-rose-600 dark:text-rose-400 text-[10px] font-black uppercase tracking-wider hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        )}

                        {canManage && po.status === 'REJECTED' && (
                          <>
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => handleTransitionStatus(po, 'DRAFT')}
                              className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-black uppercase tracking-wider hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              Reopen
                            </button>
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => setConfirmTarget({ po, action: 'DELETE' })}
                              className="p-2 rounded-xl border border-rose-200 dark:border-rose-700/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                              title="Delete rejected PO"
                            >
                              <i className="fas fa-trash text-[11px]"></i>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Draft PO Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSaving) setIsModalOpen(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                  {editingPo ? `Edit ${editingPo.poNumber}` : 'New Purchase Order'}
                </h4>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-0.5">
                  Line items calculate totals in ETB
                </p>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setIsModalOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                aria-label="Close modal"
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handleSavePo} className="p-6 space-y-5">
              {formError && (
                <div className="px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                  <i className="fas fa-circle-exclamation mr-2"></i>
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    PO Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={formPoNumber}
                    onChange={(e) => setFormPoNumber(e.target.value)}
                    placeholder="PO-2026-0001"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Supplier *
                  </label>
                  <select
                    required
                    value={formSupplierId}
                    onChange={(e) => setFormSupplierId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  >
                    <option value="">Select supplier...</option>
                    {activeSuppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.supplierName} ({sup.supplierCode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Expected Delivery
                  </label>
                  <input
                    type="date"
                    value={formExpectedDate}
                    onChange={(e) => setFormExpectedDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
              </div>

              {/* Line items */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                    Line Items *
                  </label>
                  <button
                    type="button"
                    onClick={() => setFormLines((prev) => [...prev, createEmptyLine(ingredients)])}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-[10px] font-black uppercase tracking-widest text-slate-700 dark:text-slate-200 hover:opacity-85"
                  >
                    <i className="fas fa-plus mr-1.5"></i>Add Line
                  </button>
                </div>

                <div className="space-y-2.5">
                  {formLines.map((line, index) => {
                    const isCustom = !ingredients.some((i) => i.id === line.inventoryItemId);
                    const qty = Number(line.quantity);
                    const cost = Number(line.unitCost);
                    const lineTotal =
                      Number.isFinite(qty) && Number.isFinite(cost) && qty >= 0 && cost >= 0
                        ? roundMoney(qty * cost)
                        : 0;

                    return (
                      <div
                        key={line.key}
                        className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-2"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                          <div className="md:col-span-4">
                            <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                              Item #{index + 1}
                            </label>
                            <select
                              value={isCustom ? '__custom__' : line.inventoryItemId}
                              onChange={(e) => handleLineIngredientChange(line.key, e.target.value)}
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                            >
                              {ingredients.map((ing) => (
                                <option key={ing.id} value={ing.id}>
                                  {ing.name} ({ing.unit})
                                </option>
                              ))}
                              <option value="__custom__">Custom item...</option>
                            </select>
                          </div>

                          <div className="md:col-span-2">
                            <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                              Unit
                            </label>
                            <input
                              type="text"
                              value={line.unit}
                              onChange={(e) => updateLineField(line.key, 'unit', e.target.value)}
                              placeholder="kg"
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                            />
                          </div>

                          <div className="md:col-span-2">
                            <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                              Qty
                            </label>
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              value={line.quantity}
                              onChange={(e) => updateLineField(line.key, 'quantity', e.target.value)}
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                            />
                          </div>

                          <div className="md:col-span-2">
                            <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                              Unit Cost
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={line.unitCost}
                              onChange={(e) => updateLineField(line.key, 'unitCost', e.target.value)}
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                            />
                          </div>

                          <div className="md:col-span-2 flex items-center justify-between gap-2 pb-1">
                            <span className="text-[11px] font-black text-slate-900 dark:text-white truncate">
                              {formatEtb(lineTotal)}
                            </span>
                            {formLines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeLine(line.key)}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                title="Remove line"
                              >
                                <i className="fas fa-trash text-[11px]"></i>
                              </button>
                            )}
                          </div>
                        </div>

                        {isCustom && (
                          <input
                            type="text"
                            value={line.inventoryItemName}
                            onChange={(e) => updateLineField(line.key, 'inventoryItemName', e.target.value)}
                            placeholder="Enter custom item description..."
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Delivery instructions, quote reference, etc."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Order Total
                  </span>
                  <div className="text-xl font-black text-slate-900 dark:text-white">
                    {formatEtb(draftTotal)}
                  </div>
                </div>
                <div className="flex items-center justify-end gap-3">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-6 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
                  >
                    {isSaving && <i className="fas fa-spinner fa-spin"></i>}
                    {editingPo ? 'Save Changes' : 'Save Draft PO'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect PO Modal */}
      {inspectPo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectPo(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-3">
                  <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                    {inspectPo.poNumber}
                  </h4>
                  <span
                    className={`px-2.5 py-0.5 rounded-xl border text-[10px] font-black uppercase tracking-widest ${
                      STATUS_BADGE_MAP[inspectPo.status] || STATUS_BADGE_MAP.DRAFT
                    }`}
                  >
                    {inspectPo.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">
                  Supplier: {inspectPo.supplierName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectPo(null)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                aria-label="Close modal"
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                    Order Date
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">{formatDate(inspectPo.orderDate)}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                    Expected Delivery
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatDate(inspectPo.expectedDeliveryDate)}
                  </span>
                </div>
              </div>

              <div className="border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] font-black uppercase tracking-widest text-slate-400">
                    <tr>
                      <th className="py-2.5 px-4">Item</th>
                      <th className="py-2.5 px-4 text-right">Qty</th>
                      <th className="py-2.5 px-4 text-right">Unit Cost</th>
                      <th className="py-2.5 px-4 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(inspectPo.lineItems || []).map((li, idx) => (
                      <tr key={`${li.inventoryItemId}_${idx}`}>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                          {li.inventoryItemName}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-600 dark:text-slate-300">
                          {li.quantity} {li.unit}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-600 dark:text-slate-300">
                          {formatEtb(li.unitCost)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-white">
                          {formatEtb(li.totalCost)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800">
                    <tr>
                      <td colSpan={3} className="py-3 px-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-500">
                        Total Amount
                      </td>
                      <td className="py-3 px-4 text-right font-black text-slate-900 dark:text-white">
                        {formatEtb(inspectPo.totalAmount)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {inspectPo.notes && (
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                    Notes
                  </span>
                  {inspectPo.notes}
                </div>
              )}

              {inspectPo.status === 'APPROVED' && (
                <div className="px-4 py-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
                  <i className="fas fa-circle-info mr-2"></i>
                  Approved and ready for intake once Goods Receiving is enabled.
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInspectPo(null)}
                  className="px-5 py-2.5 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cancel / Delete Confirm Modal */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isActionBusy) setConfirmTarget(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-md p-6 shadow-2xl space-y-5">
            <div>
              <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                {confirmTarget.action === 'CANCEL' ? 'Cancel Purchase Order?' : 'Delete Purchase Order?'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                {confirmTarget.action === 'CANCEL'
                  ? `Mark ${confirmTarget.po.poNumber} as CANCELLED? It will remain visible for audit history.`
                  : `Permanently delete ${confirmTarget.po.poNumber}? This action cannot be undone.`}
              </p>
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => setConfirmTarget(null)}
                className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300"
              >
                Keep PO
              </button>
              <button
                type="button"
                disabled={isActionBusy}
                onClick={handleConfirmAction}
                className="px-5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
              >
                {isActionBusy
                  ? 'Working...'
                  : confirmTarget.action === 'CANCEL'
                    ? 'Cancel PO'
                    : 'Delete PO'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
