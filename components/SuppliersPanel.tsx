import React, { useEffect, useMemo, useState } from 'react';
import { Role } from '../types';
import { SupplierDoc, SupplierStatus } from '../types/firestoreSchema';
import { firestore } from '../services/firestoreService';

interface SuppliersPanelProps {
  organizationId?: string;
  userId?: string;
  currentUserRole?: Role;
  mockMode?: boolean;
}

const MANAGER_ROLES = ['system_admin', 'owner', 'manager'];

const STATUS_BADGE_MAP: Record<SupplierStatus, string> = {
  ACTIVE: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-600/60',
  INACTIVE: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-600/60',
  BLOCKED: 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-600/60',
  ARCHIVED: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600',
};

const STATUS_FILTER_OPTIONS: Array<'ALL' | SupplierStatus> = [
  'ALL',
  'ACTIVE',
  'INACTIVE',
  'BLOCKED',
  'ARCHIVED',
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generateSupplierCode(existing: SupplierDoc[]): string {
  const maxNum = existing.reduce((max, sup) => {
    const match = sup.supplierCode?.match(/^SUP-(\d+)$/i);
    if (!match) return max;
    const parsed = Number.parseInt(match[1], 10);
    return Number.isFinite(parsed) && parsed > max ? parsed : max;
  }, 1000);
  return `SUP-${maxNum + 1}`;
}

export const SuppliersPanel: React.FC<SuppliersPanelProps> = ({
  organizationId,
  userId,
  currentUserRole,
  mockMode = false,
}) => {
  const canManage = MANAGER_ROLES.includes(currentUserRole || '');

  const [suppliers, setSuppliers] = useState<SupplierDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | SupplierStatus>('ALL');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Add / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierDoc | null>(null);
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formContactPerson, setFormContactPerson] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formTaxNumber, setFormTaxNumber] = useState('');
  const [formLeadTimeDays, setFormLeadTimeDays] = useState('3');
  const [formPaymentTerms, setFormPaymentTerms] = useState('Net 30');
  const [formStatus, setFormStatus] = useState<SupplierStatus>('ACTIVE');
  const [formPreferred, setFormPreferred] = useState(false);
  const [formCategories, setFormCategories] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Confirm modal state (archive or hard delete)
  const [confirmTarget, setConfirmTarget] = useState<{
    supplier: SupplierDoc;
    action: 'ARCHIVE' | 'DELETE';
  } | null>(null);
  const [isActionBusy, setIsActionBusy] = useState(false);

  useEffect(() => {
    if (mockMode || !organizationId) {
      setSuppliers([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const unsubscribe = firestore.suppliers.subscribe(
      organizationId,
      (docs) => {
        const sorted = [...docs].sort((a, b) => {
          if (a.preferredSupplier !== b.preferredSupplier) {
            return a.preferredSupplier ? -1 : 1;
          }
          return (a.supplierName || '').localeCompare(b.supplierName || '');
        });
        setSuppliers(sorted);
        setLoading(false);
        setLoadError(null);
      },
      (err) => {
        console.error('Failed to subscribe to suppliers:', err);
        setLoadError(err?.message || 'Unable to load suppliers from Firestore.');
        setLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [organizationId, mockMode]);

  useEffect(() => {
    if (!isModalOpen && !confirmTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmTarget && !isActionBusy) setConfirmTarget(null);
        else if (isModalOpen && !isSaving) setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, confirmTarget, isSaving, isActionBusy]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const stats = useMemo(() => {
    const total = suppliers.length;
    const active = suppliers.filter((s) => s.status === 'ACTIVE').length;
    const preferred = suppliers.filter((s) => s.preferredSupplier && s.status !== 'ARCHIVED').length;
    const activeWithLead = suppliers.filter((s) => s.status === 'ACTIVE' && Number.isFinite(s.leadTimeDays));
    const avgLeadTime =
      activeWithLead.length > 0
        ? Math.round(
            (activeWithLead.reduce((sum, s) => sum + s.leadTimeDays, 0) / activeWithLead.length) * 10
          ) / 10
        : 0;
    return { total, active, preferred, avgLeadTime };
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return suppliers.filter((sup) => {
      if (statusFilter !== 'ALL' && sup.status !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        sup.supplierName,
        sup.supplierCode,
        sup.contactPerson,
        sup.email,
        sup.phone,
        ...(sup.categories || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [suppliers, searchQuery, statusFilter]);

  const openCreateModal = () => {
    if (!canManage) return;
    setEditingSupplier(null);
    setFormCode(generateSupplierCode(suppliers));
    setFormName('');
    setFormContactPerson('');
    setFormPhone('');
    setFormEmail('');
    setFormAddress('');
    setFormTaxNumber('');
    setFormLeadTimeDays('3');
    setFormPaymentTerms('Net 30');
    setFormStatus('ACTIVE');
    setFormPreferred(false);
    setFormCategories('');
    setFormNotes('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (supplier: SupplierDoc) => {
    if (!canManage) return;
    setEditingSupplier(supplier);
    setFormCode(supplier.supplierCode || '');
    setFormName(supplier.supplierName || '');
    setFormContactPerson(supplier.contactPerson || '');
    setFormPhone(supplier.phone || '');
    setFormEmail(supplier.email || '');
    setFormAddress(supplier.address || '');
    setFormTaxNumber(supplier.taxNumber || '');
    setFormLeadTimeDays(String(Number.isFinite(supplier.leadTimeDays) ? supplier.leadTimeDays : 0));
    setFormPaymentTerms(supplier.paymentTerms || '');
    setFormStatus(supplier.status || 'ACTIVE');
    setFormPreferred(Boolean(supplier.preferredSupplier));
    setFormCategories((supplier.categories || []).join(', '));
    setFormNotes(supplier.notes || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || isSaving) return;

    const trimmedName = formName.trim();
    const trimmedCode = formCode.trim().toUpperCase();
    const trimmedEmail = formEmail.trim();
    const parsedLeadTime = Number(formLeadTimeDays);

    if (!trimmedName) {
      setFormError('Supplier name is required.');
      return;
    }
    if (!trimmedCode) {
      setFormError('Supplier code is required.');
      return;
    }
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (!Number.isInteger(parsedLeadTime) || parsedLeadTime < 0 || parsedLeadTime > 365) {
      setFormError('Lead time must be a whole number between 0 and 365 days.');
      return;
    }

    const categories = formCategories
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    const payload: Omit<SupplierDoc, 'id' | 'createdAt' | 'updatedAt' | 'organizationId' | 'createdBy'> = {
      supplierCode: trimmedCode,
      supplierName: trimmedName,
      leadTimeDays: parsedLeadTime,
      status: formStatus,
      preferredSupplier: formPreferred,
      categories,
    };

    if (formContactPerson.trim()) payload.contactPerson = formContactPerson.trim();
    if (formPhone.trim()) payload.phone = formPhone.trim();
    if (trimmedEmail) payload.email = trimmedEmail;
    if (formAddress.trim()) payload.address = formAddress.trim();
    if (formTaxNumber.trim()) payload.taxNumber = formTaxNumber.trim();
    if (formPaymentTerms.trim()) payload.paymentTerms = formPaymentTerms.trim();
    if (formNotes.trim()) payload.notes = formNotes.trim();

    setIsSaving(true);
    setFormError(null);

    try {
      const actorId = userId || 'system';
      if (mockMode) {
        const now = Date.now();
        if (editingSupplier) {
          setSuppliers((prev) =>
            prev.map((s) =>
              s.id === editingSupplier.id
                ? {
                    id: s.id,
                    organizationId: s.organizationId,
                    createdAt: s.createdAt,
                    createdBy: s.createdBy,
                    updatedAt: now,
                    updatedBy: actorId,
                    ...payload,
                  }
                : s
            )
          );
          setFeedback({ type: 'success', message: `Updated ${trimmedName} (mock session).` });
        } else {
          const mockDoc: SupplierDoc = {
            id: `mock_sup_${now}`,
            organizationId: organizationId || 'mock',
            createdAt: now,
            updatedAt: now,
            createdBy: actorId,
            ...payload,
          };
          setSuppliers((prev) => [mockDoc, ...prev]);
          setFeedback({ type: 'success', message: `Added ${trimmedName} (mock session).` });
        }
        setIsModalOpen(false);
        return;
      }

      if (!organizationId) {
        setFormError('No active organization selected.');
        return;
      }

      if (editingSupplier) {
        await firestore.suppliers.update(organizationId, editingSupplier.id, payload, actorId);
        setFeedback({ type: 'success', message: `Supplier "${trimmedName}" updated.` });
      } else {
        await firestore.suppliers.create(organizationId, payload, actorId);
        setFeedback({ type: 'success', message: `Supplier "${trimmedName}" registered.` });
      }
      setIsModalOpen(false);
    } catch (err: any) {
      console.error('Failed to save supplier:', err);
      setFormError(err?.message || 'Failed to save supplier. Please check your permissions and try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickStatusChange = async (supplier: SupplierDoc, nextStatus: SupplierStatus) => {
    if (!canManage || isActionBusy) return;
    setIsActionBusy(true);
    try {
      const actorId = userId || 'system';
      if (mockMode) {
        setSuppliers((prev) =>
          prev.map((s) => (s.id === supplier.id ? { ...s, status: nextStatus, updatedAt: Date.now() } : s))
        );
        setFeedback({ type: 'success', message: `${supplier.supplierName} set to ${nextStatus}.` });
        return;
      }
      if (!organizationId) return;
      await firestore.suppliers.update(organizationId, supplier.id, { status: nextStatus }, actorId);
      setFeedback({ type: 'success', message: `${supplier.supplierName} set to ${nextStatus}.` });
    } catch (err: any) {
      console.error('Failed to update supplier status:', err);
      setFeedback({ type: 'error', message: err?.message || 'Failed to update supplier status.' });
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget || !canManage || isActionBusy) return;
    const { supplier, action } = confirmTarget;
    setIsActionBusy(true);
    try {
      const actorId = userId || 'system';
      if (mockMode) {
        if (action === 'ARCHIVE') {
          setSuppliers((prev) =>
            prev.map((s) => (s.id === supplier.id ? { ...s, status: 'ARCHIVED', updatedAt: Date.now() } : s))
          );
          setFeedback({ type: 'success', message: `Archived ${supplier.supplierName} (mock session).` });
        } else {
          setSuppliers((prev) => prev.filter((s) => s.id !== supplier.id));
          setFeedback({ type: 'success', message: `Deleted ${supplier.supplierName} (mock session).` });
        }
        setConfirmTarget(null);
        return;
      }

      if (!organizationId) return;
      if (action === 'ARCHIVE') {
        await firestore.suppliers.update(organizationId, supplier.id, { status: 'ARCHIVED' }, actorId);
        setFeedback({ type: 'success', message: `Supplier "${supplier.supplierName}" archived.` });
      } else {
        await firestore.suppliers.hardDelete(organizationId, supplier.id);
        setFeedback({ type: 'success', message: `Supplier "${supplier.supplierName}" deleted.` });
      }
      setConfirmTarget(null);
    } catch (err: any) {
      console.error(`Failed to ${action.toLowerCase()} supplier:`, err);
      setFeedback({ type: 'error', message: err?.message || `Failed to ${action.toLowerCase()} supplier.` });
    } finally {
      setIsActionBusy(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
      <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-[3rem] shadow-premium border border-slate-100 dark:border-slate-800 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tighter uppercase mb-1 flex items-center gap-3">
              <i className="fas fa-building-user text-brand-500"></i>
              Supplier Management
            </h3>
            <p className="text-[10px] uppercase font-bold tracking-widest text-slate-400">
              Manage Vendors, Lead Times &amp; Payment Terms
              {mockMode ? ' · Mock Mode (Local Session Only)' : ''}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {!canManage && (
              <span className="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                <i className="fas fa-eye mr-1.5"></i>Read-Only
              </span>
            )}
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="px-5 py-3 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 transition-opacity flex items-center gap-2 shadow-sm"
              >
                <i className="fas fa-plus"></i>
                Add Supplier
              </button>
            )}
          </div>
        </div>

        {/* Feedback banner */}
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

        {/* Load error */}
        {loadError && (
          <div className="px-4 py-3 rounded-2xl border bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
            <i className="fas fa-triangle-exclamation mr-2"></i>
            {loadError}
          </div>
        )}

        {/* KPI strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Total Suppliers</p>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{stats.total}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Active</p>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{stats.active}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Preferred</p>
            <p className="text-2xl font-black text-brand-600 dark:text-brand-400 mt-1">{stats.preferred}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Avg Lead Time</p>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {stats.avgLeadTime} <span className="text-xs font-bold text-slate-400">days</span>
            </p>
          </div>
        </div>

        {/* Search & status filters */}
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="relative flex-1 max-w-md">
            <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, code, contact, or category..."
              className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setStatusFilter(opt)}
                className={`px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-colors ${
                  statusFilter === opt
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-950 dark:border-white'
                    : 'bg-white dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        {loading ? (
          <div className="py-16 text-center text-slate-400">
            <i className="fas fa-spinner fa-spin text-2xl mb-3"></i>
            <p className="text-[10px] font-black uppercase tracking-widest">Loading suppliers...</p>
          </div>
        ) : filteredSuppliers.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-3xl">
            <i className="fas fa-handshake-angle text-6xl mb-5 text-slate-300 dark:text-slate-700"></i>
            <p className="text-base font-black uppercase tracking-[0.25em] text-slate-700 dark:text-slate-300">
              {suppliers.length === 0 ? 'No Suppliers Registered' : 'No Matching Suppliers'}
            </p>
            <p className="mt-2 text-xs text-slate-400 max-w-sm">
              {suppliers.length === 0
                ? 'Add your first vendor to manage lead times, contact details, and create purchase orders.'
                : 'Try clearing your search term or selecting a different status filter.'}
            </p>
            {suppliers.length === 0 && canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-5 px-5 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90"
              >
                <i className="fas fa-plus mr-2"></i>Add First Supplier
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-black uppercase tracking-widest text-slate-400">
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Lead Time / Terms</th>
                  <th className="py-3 px-4">Categories</th>
                  <th className="py-3 px-4">Status</th>
                  {canManage && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredSuppliers.map((sup) => (
                  <tr key={sup.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="py-4 px-4 align-top">
                      <div className="flex items-start gap-2.5">
                        <div>
                          <div className="font-black text-slate-900 dark:text-white flex items-center gap-2">
                            {sup.supplierName}
                            {sup.preferredSupplier && (
                              <span
                                className="inline-flex items-center px-2 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider bg-brand-500/15 text-brand-700 dark:text-brand-300 border border-brand-500/30"
                                title="Preferred supplier"
                              >
                                <i className="fas fa-star mr-1"></i>Preferred
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-bold text-slate-400 mt-0.5 uppercase tracking-wider">
                            {sup.supplierCode}
                            {sup.taxNumber ? ` · TIN ${sup.taxNumber}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-4 align-top text-slate-600 dark:text-slate-300">
                      <div className="font-semibold">{sup.contactPerson || '—'}</div>
                      {sup.phone && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          <i className="fas fa-phone mr-1.5 text-[9px]"></i>
                          {sup.phone}
                        </div>
                      )}
                      {sup.email && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          <i className="fas fa-envelope mr-1.5 text-[9px]"></i>
                          {sup.email}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-4 align-top">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {sup.leadTimeDays} {sup.leadTimeDays === 1 ? 'day' : 'days'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {sup.paymentTerms || 'Standard'}
                      </div>
                    </td>
                    <td className="py-4 px-4 align-top">
                      {sup.categories && sup.categories.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 max-w-[200px]">
                          {sup.categories.map((cat) => (
                            <span
                              key={cat}
                              className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold"
                            >
                              {cat}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-4 px-4 align-top">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-xl border text-[10px] font-black uppercase tracking-widest ${
                          STATUS_BADGE_MAP[sup.status] || STATUS_BADGE_MAP.ACTIVE
                        }`}
                      >
                        {sup.status}
                      </span>
                    </td>
                    {canManage && (
                      <td className="py-4 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(sup)}
                            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Edit supplier"
                          >
                            <i className="fas fa-pen text-[11px]"></i>
                          </button>
                          {sup.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => handleQuickStatusChange(sup, 'INACTIVE')}
                              className="p-2 rounded-xl border border-amber-200 dark:border-amber-700/60 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50"
                              title="Mark inactive"
                            >
                              <i className="fas fa-pause text-[11px]"></i>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => handleQuickStatusChange(sup, 'ACTIVE')}
                              className="p-2 rounded-xl border border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-50"
                              title="Set active"
                            >
                              <i className="fas fa-play text-[11px]"></i>
                            </button>
                          )}
                          {sup.status !== 'ARCHIVED' ? (
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => setConfirmTarget({ supplier: sup, action: 'ARCHIVE' })}
                              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                              title="Archive supplier"
                            >
                              <i className="fas fa-box-archive text-[11px]"></i>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => setConfirmTarget({ supplier: sup, action: 'DELETE' })}
                              className="p-2 rounded-xl border border-rose-200 dark:border-rose-700/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                              title="Delete archived supplier"
                            >
                              <i className="fas fa-trash text-[11px]"></i>
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSaving) setIsModalOpen(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                  {editingSupplier ? 'Edit Supplier' : 'Add Supplier'}
                </h4>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-0.5">
                  Vendor Profile &amp; Ordering Terms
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

            <form onSubmit={handleSaveSupplier} className="p-6 space-y-4">
              {formError && (
                <div className="px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                  <i className="fas fa-circle-exclamation mr-2"></i>
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="SUP-1001"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Supplier Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g., Fresh Highland Produce"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    value={formContactPerson}
                    onChange={(e) => setFormContactPerson(e.target.value)}
                    placeholder="Account manager"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+251 9..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="orders@vendor.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Lead Time (Days) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    step={1}
                    required
                    value={formLeadTimeDays}
                    onChange={(e) => setFormLeadTimeDays(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Payment Terms
                  </label>
                  <input
                    type="text"
                    value={formPaymentTerms}
                    onChange={(e) => setFormPaymentTerms(e.target.value)}
                    placeholder="e.g., Net 30, COD"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as SupplierStatus)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                    <option value="BLOCKED">BLOCKED</option>
                    <option value="ARCHIVED">ARCHIVED</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Address
                  </label>
                  <input
                    type="text"
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    placeholder="Street, city"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                    Tax Number (TIN)
                  </label>
                  <input
                    type="text"
                    value={formTaxNumber}
                    onChange={(e) => setFormTaxNumber(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Categories (Comma-Separated)
                </label>
                <input
                  type="text"
                  value={formCategories}
                  onChange={(e) => setFormCategories(e.target.value)}
                  placeholder="Produce, Dairy, Beverages"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Delivery schedule, minimum order quantity, etc."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </div>

              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={formPreferred}
                  onChange={(e) => setFormPreferred(e.target.checked)}
                  className="w-4 h-4 rounded accent-brand-500"
                />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Mark as Preferred Supplier
                </span>
              </label>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
                >
                  {isSaving && <i className="fas fa-spinner fa-spin"></i>}
                  {editingSupplier ? 'Save Changes' : 'Create Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive / Delete Confirm Modal */}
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
                {confirmTarget.action === 'ARCHIVE' ? 'Archive Supplier?' : 'Delete Supplier?'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                {confirmTarget.action === 'ARCHIVE'
                  ? `"${confirmTarget.supplier.supplierName}" will be marked ARCHIVED to preserve historical purchase order records. You can reactivate it anytime.`
                  : `Permanently remove "${confirmTarget.supplier.supplierName}" from Firestore? This cannot be undone.`}
              </p>
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => setConfirmTarget(null)}
                className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isActionBusy}
                onClick={handleConfirmAction}
                className={`px-5 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50 ${
                  confirmTarget.action === 'ARCHIVE'
                    ? 'bg-slate-900 dark:bg-amber-600'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {isActionBusy
                  ? 'Working...'
                  : confirmTarget.action === 'ARCHIVE'
                    ? 'Archive Supplier'
                    : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
