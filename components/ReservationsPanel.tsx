import React, { useMemo, useState } from 'react';
import { Order, OrderStatus, Reservation, ReservationStatus, Role, Table, TableStatus } from '../types';

export interface ReservationFormPayload {
  id?: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  tableId: string;
  tableNumber?: string;
  timestamp: number;
  durationMinutes: number;
  guests: number;
  specialRequests?: string;
  status: ReservationStatus;
}

interface ReservationsPanelProps {
  reservations: Reservation[];
  tables: Table[];
  orders: Order[];
  loading?: boolean;
  error?: string | null;
  currentUserRole?: Role;
  onSaveReservation?: (payload: ReservationFormPayload) => Promise<boolean>;
  onTransitionStatus?: (reservation: Reservation, nextStatus: ReservationStatus) => Promise<boolean>;
  onDeleteReservation?: (reservation: Reservation) => Promise<boolean>;
  onPlaceOrder?: (reservation: Reservation) => void;
}

const DEFAULT_DURATION_MINS = 90;
const FINAL_STATUSES: ReservationStatus[] = [
  ReservationStatus.COMPLETED,
  ReservationStatus.CANCELLED,
  ReservationStatus.NO_SHOW,
];

const STATUS_BADGE_MAP: Record<ReservationStatus, string> = {
  [ReservationStatus.PENDING]: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-600/60',
  [ReservationStatus.CONFIRMED]: 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 border-sky-300 dark:border-sky-600/60',
  [ReservationStatus.SEATED]: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-600/60',
  [ReservationStatus.COMPLETED]: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600',
  [ReservationStatus.CANCELLED]: 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-600/60',
  [ReservationStatus.NO_SHOW]: 'bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-200 border-purple-300 dark:border-purple-600/60',
};

function toDateTimeLocalValue(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toDateOnlyValue(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatReservationSlot(ts: number, durationMins = DEFAULT_DURATION_MINS): string {
  const start = new Date(ts);
  const end = new Date(ts + durationMins * 60 * 1000);
  const dateStr = start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const startTime = start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const endTime = end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${dateStr} · ${startTime}–${endTime}`;
}

function hasOverlap(
  aStart: number,
  aDurMins: number,
  bStart: number,
  bDurMins: number
): boolean {
  const aEnd = aStart + Math.max(15, aDurMins) * 60 * 1000;
  const bEnd = bStart + Math.max(15, bDurMins) * 60 * 1000;
  return aStart < bEnd && bStart < aEnd;
}

export const ReservationsPanel: React.FC<ReservationsPanelProps> = ({
  reservations,
  tables,
  orders,
  loading = false,
  error = null,
  currentUserRole,
  onSaveReservation,
  onTransitionStatus,
  onDeleteReservation,
  onPlaceOrder,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ReservationStatus>('ALL');
  const [dateFilterMode, setDateFilterMode] = useState<'ALL' | 'TODAY' | 'UPCOMING' | 'CUSTOM'>('ALL');
  const [customDate, setCustomDate] = useState(() => toDateOnlyValue(Date.now()));

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRes, setEditingRes] = useState<Reservation | null>(null);
  const [formGuestName, setFormGuestName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formGuests, setFormGuests] = useState('2');
  const [formDateTime, setFormDateTime] = useState(() => toDateTimeLocalValue(Date.now() + 60 * 60 * 1000));
  const [formDuration, setFormDuration] = useState(String(DEFAULT_DURATION_MINS));
  const [formTableId, setFormTableId] = useState('');
  const [formRequests, setFormRequests] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [busyResId, setBusyResId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Reservation | null>(null);

  const isReadOnlyAdmin = String(currentUserRole || '').toLowerCase() === 'system_admin' || String(currentUserRole || '').toLowerCase() === 'super_admin';
  const canDelete = !isReadOnlyAdmin && (currentUserRole === 'owner' || currentUserRole === 'manager');
  const canPlaceOrder = !isReadOnlyAdmin && ['owner', 'manager', 'supervisor', 'waiter', 'cashier'].includes(
    String(currentUserRole || '')
  );

  const todayStr = toDateOnlyValue(Date.now());

  const stats = useMemo(() => {
    const counts = {
      total: reservations.length,
      pending: 0,
      confirmed: 0,
      seated: 0,
      completed: 0,
      cancelled: 0,
      noShow: 0,
    };
    reservations.forEach((r) => {
      if (r.status === ReservationStatus.PENDING) counts.pending++;
      else if (r.status === ReservationStatus.CONFIRMED) counts.confirmed++;
      else if (r.status === ReservationStatus.SEATED) counts.seated++;
      else if (r.status === ReservationStatus.COMPLETED) counts.completed++;
      else if (r.status === ReservationStatus.CANCELLED) counts.cancelled++;
      else if (r.status === ReservationStatus.NO_SHOW) counts.noShow++;
    });
    return counts;
  }, [reservations]);

  const filteredReservations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const nowStartOfToday = new Date();
    nowStartOfToday.setHours(0, 0, 0, 0);

    return reservations
      .filter((r) => {
        if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
        const rDateStr = toDateOnlyValue(r.timestamp);
        if (dateFilterMode === 'TODAY' && rDateStr !== todayStr) return false;
        if (dateFilterMode === 'UPCOMING' && r.timestamp < nowStartOfToday.getTime()) return false;
        if (dateFilterMode === 'CUSTOM' && customDate && rDateStr !== customDate) return false;

        if (q) {
          const tableObj = tables.find((t) => t.id === r.tableId);
          const haystack = [
            r.id,
            r.customerName,
            r.customerPhone,
            r.customerEmail,
            r.tableNumber,
            tableObj?.number,
            r.specialRequests,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [reservations, statusFilter, dateFilterMode, customDate, todayStr, searchQuery, tables]);

  const openCreateModal = () => {
    setEditingRes(null);
    setFormGuestName('');
    setFormPhone('');
    setFormEmail('');
    setFormGuests('2');
    setFormDateTime(toDateTimeLocalValue(Date.now() + 60 * 60 * 1000));
    setFormDuration(String(DEFAULT_DURATION_MINS));
    setFormTableId('');
    setFormRequests('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (res: Reservation) => {
    setEditingRes(res);
    setFormGuestName(res.customerName || '');
    setFormPhone(res.customerPhone || '');
    setFormEmail(res.customerEmail || '');
    setFormGuests(String(res.guests || 1));
    setFormDateTime(toDateTimeLocalValue(res.timestamp || Date.now()));
    setFormDuration(String(res.durationMinutes || DEFAULT_DURATION_MINS));
    setFormTableId(res.tableId || '');
    setFormRequests(res.specialRequests || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveReservation || isSaving) return;
    setFormError(null);

    const guestName = formGuestName.trim();
    if (!guestName) {
      setFormError('Guest name is required.');
      return;
    }

    const parsedGuests = Number(formGuests);
    if (!Number.isFinite(parsedGuests) || !Number.isInteger(parsedGuests) || parsedGuests < 1 || parsedGuests > 50) {
      setFormError('Party size must be a whole number between 1 and 50.');
      return;
    }

    const parsedTime = new Date(formDateTime).getTime();
    if (!Number.isFinite(parsedTime)) {
      setFormError('Please select a valid reservation date and time.');
      return;
    }

    // Reject past timestamps on new bookings or when rescheduling to a new time (5-min grace)
    const timeChanged = !editingRes || Math.abs(editingRes.timestamp - parsedTime) > 60_000;
    if (timeChanged && parsedTime < Date.now() - 5 * 60 * 1000) {
      setFormError('Reservation date and time cannot be in the past.');
      return;
    }

    const parsedDuration = Math.round(Number(formDuration));
    if (!Number.isFinite(parsedDuration) || parsedDuration < 15 || parsedDuration > 360) {
      setFormError('Duration must be between 15 and 360 minutes.');
      return;
    }

    const trimmedEmail = formEmail.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Please enter a valid email address or leave it blank.');
      return;
    }

    const selectedTable = formTableId ? tables.find((t) => t.id === formTableId) : undefined;
    if (selectedTable) {
      if (String(selectedTable.status) === 'MAINTENANCE') {
        setFormError(`Table ${selectedTable.number} is currently under maintenance.`);
        return;
      }

      const conflicting = reservations.find((other) => {
        if (editingRes && other.id === editingRes.id) return false;
        if (FINAL_STATUSES.includes(other.status)) return false;
        if (!other.tableId || other.tableId !== selectedTable.id) return false;
        return hasOverlap(
          parsedTime,
          parsedDuration,
          other.timestamp,
          other.durationMinutes || DEFAULT_DURATION_MINS
        );
      });

      if (conflicting) {
        setFormError(
          `Table ${selectedTable.number} is already booked for ${conflicting.customerName} (${formatReservationSlot(conflicting.timestamp, conflicting.durationMinutes)}).`
        );
        return;
      }
    }

    setIsSaving(true);
    try {
      const payload: ReservationFormPayload = {
        id: editingRes?.id,
        customerName: guestName,
        customerPhone: formPhone.trim() || undefined,
        customerEmail: trimmedEmail || undefined,
        tableId: selectedTable?.id || '',
        tableNumber: selectedTable?.number || undefined,
        timestamp: parsedTime,
        durationMinutes: parsedDuration,
        guests: parsedGuests,
        specialRequests: formRequests.trim() || undefined,
        status: editingRes?.status || ReservationStatus.PENDING,
      };
      const ok = await onSaveReservation(payload);
      if (ok) {
        setIsModalOpen(false);
        setEditingRes(null);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Unable to save reservation.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTransition = async (res: Reservation, nextStatus: ReservationStatus) => {
    if (!onTransitionStatus || busyResId) return;
    setBusyResId(res.id);
    try {
      await onTransitionStatus(res, nextStatus);
    } finally {
      setBusyResId(null);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget || !onDeleteReservation || busyResId) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setBusyResId(target.id);
    try {
      await onDeleteReservation(target);
    } finally {
      setBusyResId(null);
    }
  };

  const selectedFormTable = formTableId ? tables.find((t) => t.id === formTableId) : undefined;
  const capacityWarning =
    selectedFormTable && Number(formGuests) > selectedFormTable.capacity
      ? `Party size (${formGuests}) exceeds Table ${selectedFormTable.number} capacity (${selectedFormTable.capacity} seats).`
      : null;

  return (
    <div className="w-full space-y-4 pb-6">
      {/* Header & KPI Strip */}
      <div className="bg-white dark:bg-[#0e1b14] p-5 rounded-2xl border border-border space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <i className="fas fa-calendar-check text-brand-600 dark:text-[#84cc16]"></i>
              Reservations & Seating
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Manage bookings, prevent double-booking, sync floor tables, and launch POS orders directly from reservations.
            </p>
          </div>
          {onSaveReservation && (
            <button
              type="button"
              onClick={openCreateModal}
              className="h-9 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 dark:bg-[#84cc16] dark:hover:bg-[#a3e635] text-white dark:text-[#0a140d] text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <i className="fas fa-plus"></i>
              New Reservation
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {[
            { label: 'Total', value: stats.total, cls: 'text-slate-900 dark:text-white' },
            { label: 'Pending', value: stats.pending, cls: 'text-amber-600 dark:text-amber-300' },
            { label: 'Confirmed', value: stats.confirmed, cls: 'text-sky-600 dark:text-sky-300' },
            { label: 'Seated', value: stats.seated, cls: 'text-emerald-600 dark:text-emerald-300' },
            { label: 'Completed', value: stats.completed, cls: 'text-slate-600 dark:text-slate-300' },
            { label: 'Cancelled / NS', value: stats.cancelled + stats.noShow, cls: 'text-rose-600 dark:text-rose-300' },
          ].map((k) => (
            <div key={k.label} className="p-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{k.label}</p>
              <p className={`text-xl font-mono font-black mt-0.5 tabular-nums ${k.cls}`}>{k.value}</p>
            </div>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-2">
            <i className="fas fa-triangle-exclamation shrink-0"></i>
            <span>{error}</span>
          </div>
        )}

        {/* Search & Filters */}
        <div className="space-y-2.5">
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1">
              <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search guest name, phone, email, table, or notes..."
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs font-medium text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 items-center">
              {(['ALL', 'TODAY', 'UPCOMING', 'CUSTOM'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDateFilterMode(mode)}
                  className={`h-9 px-3 rounded-xl text-[11px] font-bold uppercase tracking-wider border cursor-pointer transition-colors ${
                    dateFilterMode === mode
                      ? 'bg-slate-900 dark:bg-[#84cc16] text-white dark:text-[#0a140d] border-slate-900 dark:border-[#84cc16]'
                      : 'bg-slate-50 dark:bg-[#13211a] text-slate-600 dark:text-slate-300 border-border hover:bg-slate-100 dark:hover:bg-[#1a2c23]'
                  }`}
                >
                  {mode}
                </button>
              ))}
              {dateFilterMode === 'CUSTOM' && (
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs font-semibold text-slate-900 dark:text-white"
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['ALL', ...Object.values(ReservationStatus)] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`h-7 px-2.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border cursor-pointer transition-colors ${
                  statusFilter === st
                    ? 'bg-brand-600 text-white border-brand-600'
                    : 'bg-white dark:bg-[#13211a] text-slate-600 dark:text-slate-300 border-border hover:border-brand-600/50'
                }`}
              >
                {st.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Reservations List */}
      {loading ? (
        <div className="p-14 text-center rounded-2xl bg-white dark:bg-[#0e1b14] border border-border text-slate-500">
          <i className="fas fa-spinner fa-spin text-2xl mb-2 text-brand-600"></i>
          <p className="text-xs font-bold uppercase tracking-wider">Loading reservations...</p>
        </div>
      ) : filteredReservations.length === 0 ? (
        <div className="p-14 text-center rounded-2xl bg-white dark:bg-[#0e1b14] border border-dashed border-border space-y-2">
          <i className="fas fa-calendar-xmark text-3xl text-slate-300 dark:text-slate-700"></i>
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No reservations match your view</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create a new reservation or adjust the status and date filters.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filteredReservations.map((res) => {
            const tableObj = tables.find((t) => t.id === res.tableId);
            const tableLabel = res.tableNumber || tableObj?.number || null;
            const isFinal = FINAL_STATUSES.includes(res.status);
            const isBusy = busyResId === res.id;
            const linkedOrders = orders.filter(
              (o) =>
                o.reservationId === res.id ||
                res.orderId === o.id ||
                (res.orderIds && res.orderIds.includes(o.id))
            );
            const activeLinkedCount = linkedOrders.filter(
              (o) => o.status !== OrderStatus.CANCELLED && o.status !== OrderStatus.CLOSED
            ).length;

            return (
              <div
                key={res.id}
                className="p-4 rounded-2xl bg-white dark:bg-[#0e1b14] border border-border flex flex-col gap-3 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                        {res.customerName}
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                          STATUS_BADGE_MAP[res.status] || STATUS_BADGE_MAP[ReservationStatus.PENDING]
                        }`}
                      >
                        {res.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 flex items-center gap-2 flex-wrap">
                      <span>
                        <i className="fas fa-clock mr-1 text-brand-600 dark:text-[#84cc16]"></i>
                        {formatReservationSlot(res.timestamp, res.durationMinutes)}
                      </span>
                      <span className="font-semibold">
                        <i className="fas fa-users mr-1 text-slate-400"></i>
                        {res.guests} guest{res.guests === 1 ? '' : 's'}
                      </span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#13211a] border border-border text-xs font-bold text-slate-800 dark:text-slate-100">
                      <i className="fas fa-chair text-[10px] text-brand-600 dark:text-[#84cc16]"></i>
                      {tableLabel ? `Table ${tableLabel}` : 'Unassigned'}
                    </span>
                    {tableObj && (
                      <p className="text-[10px] font-semibold uppercase text-slate-500 mt-0.5">
                        {tableObj.status.replace(/_/g, ' ')} · {tableObj.capacity}p
                      </p>
                    )}
                  </div>
                </div>

                {(res.customerPhone || res.customerEmail || res.specialRequests || linkedOrders.length > 0) && (
                  <div className="text-xs space-y-1 p-2.5 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border">
                    {(res.customerPhone || res.customerEmail) && (
                      <p className="text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-0.5">
                        {res.customerPhone && (
                          <span className="font-mono">
                            <i className="fas fa-phone mr-1 text-slate-400"></i>
                            {res.customerPhone}
                          </span>
                        )}
                        {res.customerEmail && (
                          <span className="truncate">
                            <i className="fas fa-envelope mr-1 text-slate-400"></i>
                            {res.customerEmail}
                          </span>
                        )}
                      </p>
                    )}
                    {res.specialRequests && (
                      <p className="text-amber-800 dark:text-amber-200">
                        <i className="fas fa-sticky-note mr-1"></i>
                        {res.specialRequests}
                      </p>
                    )}
                    {(linkedOrders.length > 0 || res.orderId) && (
                      <p className="text-emerald-700 dark:text-emerald-300 font-semibold">
                        <i className="fas fa-receipt mr-1"></i>
                        {activeLinkedCount > 0
                          ? `${activeLinkedCount} active linked order${activeLinkedCount === 1 ? '' : 's'}`
                          : `Order linked (#${String(linkedOrders[0]?.id || res.orderId || '').slice(-5)})`}
                      </p>
                    )}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border mt-auto">
                  {onPlaceOrder && canPlaceOrder && !isFinal && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onPlaceOrder(res)}
                      className="h-8 px-3 rounded-lg bg-[#0e1a13] hover:bg-brand-700 dark:bg-[#84cc16] dark:hover:bg-[#a3e635] text-white dark:text-[#0a140d] text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <i className="fas fa-utensils text-[10px]"></i>
                      {linkedOrders.length > 0 ? 'Add Order' : 'Place Order'}
                    </button>
                  )}

                  {onTransitionStatus && res.status === ReservationStatus.PENDING && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleTransition(res, ReservationStatus.CONFIRMED)}
                      className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                    >
                      Confirm
                    </button>
                  )}

                  {onTransitionStatus &&
                    (res.status === ReservationStatus.PENDING || res.status === ReservationStatus.CONFIRMED) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTransition(res, ReservationStatus.SEATED)}
                        className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                      >
                        Seat Guests
                      </button>
                    )}

                  {onTransitionStatus &&
                    (res.status === ReservationStatus.SEATED || res.status === ReservationStatus.CONFIRMED) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTransition(res, ReservationStatus.COMPLETED)}
                        className="h-8 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                      >
                        Complete
                      </button>
                    )}

                  {onSaveReservation && !isFinal && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditModal(res)}
                      className="h-8 px-2.5 rounded-lg border border-border bg-slate-50 dark:bg-[#13211a] hover:bg-slate-100 dark:hover:bg-[#1a2c23] text-slate-700 dark:text-slate-200 text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                    >
                      Edit
                    </button>
                  )}

                  {onTransitionStatus &&
                    (res.status === ReservationStatus.PENDING || res.status === ReservationStatus.CONFIRMED) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTransition(res, ReservationStatus.NO_SHOW)}
                        className="h-8 px-2.5 rounded-lg border border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-200 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                      >
                        No-Show
                      </button>
                    )}

                  {onTransitionStatus && !isFinal && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleTransition(res, ReservationStatus.CANCELLED)}
                      className="h-8 px-2.5 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  )}

                  {onDeleteReservation && canDelete && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setDeleteTarget(res)}
                      title="Delete reservation"
                      className="h-8 w-8 ml-auto rounded-lg border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                    >
                      <i className="fas fa-trash-can text-xs"></i>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0e1b14] border border-border shadow-2xl overflow-hidden">
            <header className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h4 className="text-base font-black uppercase tracking-tight text-slate-900 dark:text-white">
                {editingRes ? 'Edit / Reschedule Reservation' : 'New Reservation'}
              </h4>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                aria-label="Close reservation modal"
              >
                <i className="fas fa-times"></i>
              </button>
            </header>

            <form onSubmit={handleSubmitForm} className="p-5 space-y-3.5 max-h-[80vh] overflow-y-auto text-xs">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-semibold">
                  {formError}
                </div>
              )}
              {capacityWarning && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-600/60 text-amber-800 dark:text-amber-200 font-semibold">
                  <i className="fas fa-circle-info mr-1.5"></i>
                  {capacityWarning}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Guest Name *
                </label>
                <input
                  type="text"
                  required
                  value={formGuestName}
                  onChange={(e) => setFormGuestName(e.target.value)}
                  placeholder="e.g. Abebe Kebede"
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white font-medium"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+2519..."
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="guest@example.com"
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Party Size *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={50}
                    step={1}
                    value={formGuests}
                    onChange={(e) => setFormGuests(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Duration (min)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={360}
                    step={15}
                    value={formDuration}
                    onChange={(e) => setFormDuration(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Assign Table
                  </label>
                  <select
                    value={formTableId}
                    onChange={(e) => setFormTableId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white font-semibold"
                  >
                    <option value="">Unassigned</option>
                    {tables.map((t) => (
                      <option key={t.id} value={t.id} disabled={String(t.status) === 'MAINTENANCE'}>
                        Table {t.number} ({t.capacity}p · {t.status})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Date & Time *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={formDateTime}
                  onChange={(e) => setFormDateTime(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Special Requests / Notes
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={formRequests}
                  onChange={(e) => setFormRequests(e.target.value)}
                  placeholder="Allergies, window seat, birthday setup..."
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsModalOpen(false)}
                  className="h-9 px-4 rounded-xl border border-border text-slate-700 dark:text-slate-200 font-bold uppercase tracking-wider cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="h-9 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 dark:bg-[#84cc16] dark:hover:bg-[#a3e635] text-white dark:text-[#0a140d] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? 'Saving...' : editingRes ? 'Update Booking' : 'Create Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0e1b14] border border-border shadow-2xl p-6 space-y-4">
            <h4 className="text-base font-black uppercase tracking-tight text-slate-900 dark:text-white">
              Delete Reservation?
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Permanently delete the reservation for <strong>{deleteTarget.customerName}</strong>? Prefer cancelling instead to preserve history.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl border border-border text-xs font-bold uppercase text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Keep
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirmed}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold uppercase cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
