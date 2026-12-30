import React, { useState, useEffect, useMemo } from 'react';
import { ShiftRecord, ShiftStatus, UserProfile } from '../types';
import { Button } from './Button';

interface ShiftDrawerModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  activeShift: ShiftRecord | null;
  recentShifts: ShiftRecord[];
  onCheckIn: (params: {
    stationName: string;
    drawerEnabled: boolean;
    openingFloat: number;
    notes: string;
  }) => Promise<void> | void;
  onToggleBreak: (shift: ShiftRecord) => Promise<void> | void;
  onAddAdjustment: (
    shift: ShiftRecord,
    adjustment: { type: 'CASH_IN' | 'CASH_OUT' | 'SAFE_DROP'; amount: number; reason: string }
  ) => Promise<void> | void;
  onCheckOut: (
    shift: ShiftRecord,
    params: { closingCash?: number; notes: string }
  ) => Promise<void> | void;
}

const GEOFENCED_CHECK_IN_BASE_URL =
  'https://script.google.com/macros/s/AKfycbzxMZjbXJnOQanqPRWdPK-_MN2_k677xNsKv3u_9v_e0jS_3tWNpH0CI7GrSkgUnNKjQA/exec';

export const buildGeofencedCheckInUrl = (orgId?: string | null): string => {
  const trimmed = typeof orgId === 'string' ? orgId.trim() : '';
  if (!trimmed) return GEOFENCED_CHECK_IN_BASE_URL;
  return `${GEOFENCED_CHECK_IN_BASE_URL}?org=${encodeURIComponent(trimmed)}`;
};

export const formatDurationMs = (ms: number): string => {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

export const computeNetAdjustments = (adjustments: ShiftRecord['adjustments'] = []): number => {
  return adjustments.reduce((acc, adj) => {
    if (adj.type === 'CASH_IN') return acc + Number(adj.amount || 0);
    return acc - Number(adj.amount || 0);
  }, 0);
};

export const computeExpectedCash = (
  openingFloat: number,
  cashSalesTotal: number,
  adjustments: ShiftRecord['adjustments'] = []
): number => {
  const raw =
    Number(openingFloat || 0) +
    Number(cashSalesTotal || 0) +
    computeNetAdjustments(adjustments);
  return Math.max(0, Math.round(raw * 100) / 100);
};

export const ShiftDrawerModal: React.FC<ShiftDrawerModalProps> = ({
  isOpen,
  onClose,
  user,
  activeShift,
  recentShifts,
  onCheckIn,
  onToggleBreak,
  onAddAdjustment,
  onCheckOut,
}) => {
  const defaultDrawerRoles = ['cashier', 'supervisor', 'manager', 'owner'];
  const [tab, setTab] = useState<'CURRENT' | 'HISTORY'>('CURRENT');
  const [now, setNow] = useState(() => Date.now());

  // Check-in form states
  const [stationName, setStationName] = useState('');
  const [drawerEnabled, setDrawerEnabled] = useState(() => defaultDrawerRoles.includes(String(user.role)));
  const [openingFloatInput, setOpeningFloatInput] = useState('0');
  const [checkInNotes, setCheckInNotes] = useState('');

  // Drawer adjustment form states
  const [showAdjForm, setShowAdjForm] = useState(false);
  const [adjType, setAdjType] = useState<'CASH_IN' | 'CASH_OUT' | 'SAFE_DROP'>('SAFE_DROP');
  const [adjAmountInput, setAdjAmountInput] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Check-out form states
  const [closingCashInput, setClosingCashInput] = useState('');
  const [closingCashDirty, setClosingCashDirty] = useState(false);
  const [checkOutNotes, setCheckOutNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stationPresets = useMemo(() => {
    switch (user.role) {
      case 'cashier':
        return ['Front Register 1', 'Counter POS 2', 'Takeaway Desk'];
      case 'waiter':
        return ['Main Dining', 'Patio Section', 'VIP Lounge'];
      case 'kitchen':
        return ['Hot Line', 'Prep Station', 'Expedite Pass'];
      default:
        return ['Floor Lead Desk', 'Main Terminal', 'Back Office'];
    }
  }, [user.role]);

  useEffect(() => {
    if (!isOpen) return;
    setTab('CURRENT');
    setErrorMsg(null);
    setShowAdjForm(false);
    setAdjAmountInput('');
    setAdjReason('');
    setCheckOutNotes('');
    setClosingCashDirty(false);
    if (!activeShift) {
      setStationName(stationPresets[0] || 'Main Terminal');
      const enableByDefault = defaultDrawerRoles.includes(String(user.role));
      setDrawerEnabled(enableByDefault);
      setOpeningFloatInput(enableByDefault ? '2000' : '0');
      setCheckInNotes('');
      setClosingCashInput('');
    } else {
      const expected = computeExpectedCash(
        activeShift.openingFloat,
        activeShift.cashSalesTotal,
        activeShift.adjustments
      );
      setClosingCashInput(activeShift.drawerEnabled ? expected.toFixed(2) : '');
    }
  }, [isOpen, activeShift?.id, user.role]);

  useEffect(() => {
    if (!isOpen || !activeShift?.drawerEnabled || closingCashDirty) return;
    const expected = computeExpectedCash(
      activeShift.openingFloat,
      activeShift.cashSalesTotal,
      activeShift.adjustments
    );
    setClosingCashInput(expected.toFixed(2));
  }, [isOpen, closingCashDirty, activeShift?.drawerEnabled, activeShift?.openingFloat, activeShift?.cashSalesTotal, activeShift?.adjustments]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (!isOpen || !activeShift) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isOpen, activeShift]);

  if (!isOpen) return null;

  const netAdjustments = activeShift ? computeNetAdjustments(activeShift.adjustments) : 0;
  const expectedCash = activeShift
    ? computeExpectedCash(
        activeShift.openingFloat,
        activeShift.cashSalesTotal,
        activeShift.adjustments
      )
    : 0;

  const currentBreakMs = activeShift
    ? Number(activeShift.totalBreakMs || 0) +
      (activeShift.status === ShiftStatus.ON_BREAK && activeShift.breakStartedAt
        ? Math.max(0, now - activeShift.breakStartedAt)
        : 0)
    : 0;
  const activeWorkMs = activeShift
    ? Math.max(0, now - activeShift.checkInAt - currentBreakMs)
    : 0;

  const isClosingCashBlank = closingCashInput.trim() === '';
  const parsedClosingCash = isClosingCashBlank ? NaN : Number(closingCashInput);
  const isClosingCashValid = !isClosingCashBlank && Number.isFinite(parsedClosingCash) && parsedClosingCash >= 0;
  const closingVariance = isClosingCashValid
    ? Math.round((parsedClosingCash - expectedCash) * 100) / 100
    : 0;
  const activeOrgId = typeof user.organizationId === 'string' ? user.organizationId.trim() : '';
  const geofencedCheckInUrl = buildGeofencedCheckInUrl(activeOrgId);

  const handleCheckInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsedFloat = drawerEnabled ? Number(openingFloatInput || 0) : 0;
    if (!Number.isFinite(parsedFloat) || parsedFloat < 0) {
      setErrorMsg('Opening float must be 0 or greater.');
      return;
    }
    setIsSubmitting(true);
    try {
      await onCheckIn({
        stationName: stationName.trim() || 'Main Terminal',
        drawerEnabled,
        openingFloat: parsedFloat,
        notes: checkInNotes.trim(),
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to start shift.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdjustmentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    setErrorMsg(null);
    const amount = Number(adjAmountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      setErrorMsg('Adjustment amount must be greater than zero.');
      return;
    }
    if (!adjReason.trim()) {
      setErrorMsg('Please enter a short reason for this drawer movement.');
      return;
    }
    setIsSubmitting(true);
    try {
      await onAddAdjustment(activeShift, {
        type: adjType,
        amount,
        reason: adjReason.trim(),
      });
      if (activeShift.drawerEnabled && !closingCashDirty) {
        const nextExpected = computeExpectedCash(
          activeShift.openingFloat,
          activeShift.cashSalesTotal,
          [
            {
              id: 'pending',
              type: adjType,
              amount,
              reason: adjReason.trim(),
              timestamp: Date.now(),
              recordedBy: user.name || user.uid || 'Staff',
            },
            ...(activeShift.adjustments || []),
          ]
        );
        setClosingCashInput(nextExpected.toFixed(2));
      }
      setAdjAmountInput('');
      setAdjReason('');
      setShowAdjForm(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to record drawer adjustment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleBreakClick = async () => {
    if (!activeShift || isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await onToggleBreak(activeShift);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update break status.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckOutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    setErrorMsg(null);

    let closingCash: number | undefined;
    if (activeShift.drawerEnabled) {
      if (closingCashInput.trim() === '') {
        setErrorMsg('Enter counted closing cash before checking out.');
        return;
      }
      const val = Number(closingCashInput);
      if (!Number.isFinite(val) || val < 0) {
        setErrorMsg('Enter a valid non-negative counted cash amount.');
        return;
      }
      closingCash = Math.round(val * 100) / 100;
    }

    setIsSubmitting(true);
    try {
      await onCheckOut(activeShift, {
        closingCash,
        notes: checkOutNotes.trim(),
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to close shift.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const closedHistory = recentShifts
    .filter(s => s.staffId === user.uid && (s.status === ShiftStatus.COMPLETED || s.status === ShiftStatus.FORCE_CLOSED))
    .slice(0, 10);

  return (
    <div className="fixed inset-0 z-[1020] flex items-center justify-center p-4 sm:p-6">
      <div
        className="absolute inset-0 bg-slate-950/90 backdrop-blur-md"
        onClick={() => {
          if (!isSubmitting) onClose();
        }}
      ></div>
      <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] w-full max-w-2xl relative z-[1030] shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 flex flex-col max-h-[90vh]">
        <header className="px-7 py-6 bg-slate-950 text-white flex justify-between items-center shrink-0">
          <div>
            <div className="flex items-center gap-2.5">
              <span
                className={`px-2.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-widest border ${
                  activeShift
                    ? activeShift.status === ShiftStatus.ON_BREAK
                      ? 'bg-amber-500/20 border-amber-400/30 text-amber-300'
                      : 'bg-emerald-500/20 border-emerald-400/30 text-emerald-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                {activeShift
                  ? activeShift.status === ShiftStatus.ON_BREAK
                    ? 'On Break'
                    : 'On Shift'
                  : 'Off Shift'}
              </span>
              <span className="text-[10px] font-mono text-slate-400 uppercase">{user.role}</span>
            </div>
            <h3 className="text-xl font-black uppercase tracking-tight mt-2">
              {activeShift ? 'Active Shift & Cash Drawer' : 'Staff Shift Check-In'}
            </h3>
          </div>
          <button
            onClick={() => {
              if (!isSubmitting) onClose();
            }}
            disabled={isSubmitting}
            className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center text-white transition-all"
            aria-label="Close shift modal"
          >
            <i className="fas fa-times"></i>
          </button>
        </header>

        <div className="px-7 pt-4 border-b border-slate-100 dark:border-slate-800 flex gap-2 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
          <button
            type="button"
            onClick={() => setTab('CURRENT')}
            className={`px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border-b-2 transition-all ${
              tab === 'CURRENT'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400'
                : 'border-transparent text-slate-400 hover:text-slate-600'
            }`}
          >
            {activeShift ? 'Live Shift Controls' : 'Clock In'}
          </button>
          <button
            type="button"
            onClick={() => setTab('HISTORY')}
            className={`px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border-b-2 transition-all ${
              tab === 'HISTORY'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400'
                : 'border-transparent text-slate-400 hover:text-slate-600'
            }`}
          >
            My Shift History ({closedHistory.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 sm:p-7 space-y-6 custom-scrollbar">
          {errorMsg && (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-3">
              <i className="fas fa-circle-exclamation shrink-0"></i>
              <span>{errorMsg}</span>
            </div>
          )}

          {tab === 'HISTORY' ? (
            closedHistory.length === 0 ? (
              <div className="py-16 text-center opacity-40">
                <i className="fas fa-clock-rotate-left text-5xl mb-4 dark:text-white"></i>
                <p className="text-xs font-black uppercase tracking-widest dark:text-white">No completed shifts recorded yet</p>
              </div>
            ) : (
              <div className="space-y-3">
                {closedHistory.map(s => {
                  const duration = Math.max(0, (s.checkOutAt || Date.now()) - s.checkInAt - Number(s.totalBreakMs || 0));
                  const variance = Number(s.cashVariance || 0);
                  return (
                    <div
                      key={s.id}
                      className="p-5 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-slate-900 dark:text-white uppercase">
                            {s.stationName || 'Main Terminal'}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-[9px] font-black uppercase text-slate-600 dark:text-slate-300">
                            {s.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1">
                          {new Date(s.checkInAt).toLocaleDateString()} •{' '}
                          {new Date(s.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
                          {s.checkOutAt
                            ? new Date(s.checkOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : 'Open'}{' '}
                          • Worked {formatDurationMs(duration)}
                        </p>
                      </div>
                      {s.drawerEnabled && (
                        <div className="text-left sm:text-right">
                          <p className="text-xs font-mono font-black text-slate-900 dark:text-white">
                            ETB {Number(s.closingCash ?? s.expectedCash ?? 0).toFixed(2)}
                          </p>
                          <p
                            className={`text-[10px] font-black uppercase ${
                              Math.abs(variance) < 0.01
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : variance > 0
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {Math.abs(variance) < 0.01
                              ? 'Drawer Balanced'
                              : `${variance > 0 ? '+' : ''}${variance.toFixed(2)} Variance`}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-6">
              <div className="p-4 rounded-2xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-black uppercase tracking-wider text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                    <i className="fas fa-location-dot text-xs text-blue-600 dark:text-blue-400" aria-hidden="true"></i>
                    <span>Geofenced Check-In</span>
                  </p>
                  <p className="text-[11px] font-medium text-blue-800/80 dark:text-blue-300/80 mt-0.5 truncate">
                    {activeOrgId
                      ? `Opens attendance verification for tenant ${activeOrgId}.`
                      : 'Opens the external geofenced attendance check-in page.'}
                  </p>
                </div>
                <a
                  href={geofencedCheckInUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <span>Open Check-In</span>
                  <i className="fas fa-arrow-up-right-from-square text-[10px]" aria-hidden="true"></i>
                </a>
              </div>

              {!activeShift ? (
            <form onSubmit={handleCheckInSubmit} className="space-y-5">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Operator</p>
                  <p className="text-sm font-black text-slate-900 dark:text-white mt-0.5">{user.name}</p>
                </div>
                {user.staffCode && (
                  <span className="px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-mono font-black text-brand-600 dark:text-brand-400">
                    {user.staffCode}
                  </span>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 px-1">
                  Assigned Station / Terminal
                </label>
                <input
                  type="text"
                  value={stationName}
                  onChange={e => setStationName(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. Front Register 1"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-brand-500"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  {stationPresets.map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setStationName(preset)}
                      className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-all ${
                        stationName === preset
                          ? 'bg-brand-600 text-white border-brand-600'
                          : 'bg-white dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700 hover:border-brand-400'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-black uppercase text-slate-900 dark:text-white">Open Cash Drawer</p>
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Track opening float, cash sales, drops, and closing variance in ETB.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawerEnabled(prev => !prev)}
                    className={`w-12 h-7 rounded-full transition-all p-1 flex items-center ${
                      drawerEnabled ? 'bg-emerald-500 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                    }`}
                    aria-label="Toggle cash drawer tracking"
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow"></span>
                  </button>
                </div>

                {drawerEnabled && (
                  <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                      Opening Cash Float (ETB)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={openingFloatInput}
                      onChange={e => setOpeningFloatInput(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-base font-mono font-black text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                    />
                    <div className="flex flex-wrap gap-2">
                      {[0, 1000, 2500, 5000].map(preset => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setOpeningFloatInput(String(preset))}
                          className="px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300 hover:border-emerald-500"
                        >
                          ETB {preset.toLocaleString()}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 px-1">
                  Opening Handoff Note (Optional)
                </label>
                <textarea
                  value={checkInNotes}
                  onChange={e => setCheckInNotes(e.target.value)}
                  maxLength={500}
                  rows={2}
                  placeholder="Any register condition or prep notes..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-brand-500"
                />
              </div>

              <Button
                type="submit"
                isLoading={isSubmitting}
                className="w-full h-14 rounded-2xl bg-emerald-600 hover:bg-emerald-500 font-black uppercase text-xs tracking-widest shadow-glow"
              >
                <i className="fas fa-play mr-2"></i> Clock In & Start Shift
              </Button>
            </form>
          ) : (
            <div className="space-y-6">
              {/* Live Timer & Break Banner */}
              <div className="p-5 rounded-3xl bg-slate-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.25em] text-slate-400">
                    {activeShift.stationName || 'Main Terminal'} • Checked in{' '}
                    {new Date(activeShift.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                  <p className="text-3xl font-mono font-black tracking-tight mt-1 text-emerald-400">
                    {formatDurationMs(activeWorkMs)}
                  </p>
                  {currentBreakMs > 0 && (
                    <p className="text-[10px] font-bold text-amber-300 mt-1">
                      Break time: {formatDurationMs(currentBreakMs)}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant={activeShift.status === ShiftStatus.ON_BREAK ? 'primary' : 'secondary'}
                  disabled={isSubmitting}
                  onClick={() => void handleToggleBreakClick()}
                  className="h-11 px-5 rounded-xl font-black uppercase text-[10px] tracking-widest shrink-0"
                >
                  <i
                    className={`fas ${
                      activeShift.status === ShiftStatus.ON_BREAK ? 'fa-play' : 'fa-mug-hot'
                    } mr-2`}
                  ></i>
                  {activeShift.status === ShiftStatus.ON_BREAK ? 'Resume Shift' : 'Start Break'}
                </Button>
              </div>

              {/* Cash Drawer Overview */}
              {activeShift.drawerEnabled && (
                <div className="p-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-900 dark:text-white">
                      Cash Drawer Ledger (ETB)
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowAdjForm(prev => !prev)}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-brand-600 text-white text-[9px] font-black uppercase tracking-wider"
                    >
                      <i className="fas fa-plus mr-1.5"></i>
                      {showAdjForm ? 'Hide Form' : 'Cash Drop / Paid Out'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                      <span className="text-[8px] font-black uppercase text-slate-400 block">Opening Float</span>
                      <span className="text-sm font-mono font-black text-slate-900 dark:text-white">
                        {Number(activeShift.openingFloat || 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                      <span className="text-[8px] font-black uppercase text-slate-400 block">Cash Sales</span>
                      <span className="text-sm font-mono font-black text-emerald-600 dark:text-emerald-400">
                        +{Number(activeShift.cashSalesTotal || 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                      <span className="text-[8px] font-black uppercase text-slate-400 block">Net Drops/Adj</span>
                      <span className="text-sm font-mono font-black text-slate-700 dark:text-slate-300">
                        {netAdjustments >= 0 ? '+' : ''}
                        {netAdjustments.toFixed(2)}
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-emerald-600 text-white">
                      <span className="text-[8px] font-black uppercase text-emerald-100 block">Expected Cash</span>
                      <span className="text-sm font-mono font-black">{expectedCash.toFixed(2)}</span>
                    </div>
                  </div>

                  {showAdjForm && (
                    <form
                      onSubmit={handleAdjustmentSubmit}
                      className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <select
                          value={adjType}
                          onChange={e => setAdjType(e.target.value as any)}
                          className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-xs font-black uppercase text-slate-900 dark:text-white outline-none"
                        >
                          <option value="SAFE_DROP">Safe Drop (-)</option>
                          <option value="CASH_OUT">Paid Out (-)</option>
                          <option value="CASH_IN">Cash In (+)</option>
                        </select>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          required
                          placeholder="Amount (ETB)"
                          value={adjAmountInput}
                          onChange={e => setAdjAmountInput(e.target.value)}
                          className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none"
                        />
                        <input
                          type="text"
                          required
                          maxLength={120}
                          placeholder="Reason (e.g. Mid-shift safe drop)"
                          value={adjReason}
                          onChange={e => setAdjReason(e.target.value)}
                          className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                        />
                      </div>
                      <Button
                        type="submit"
                        isLoading={isSubmitting}
                        className="w-full h-10 rounded-xl text-[10px] font-black uppercase tracking-widest"
                      >
                        Record Drawer Entry
                      </Button>
                    </form>
                  )}

                  {activeShift.adjustments.length > 0 && (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto custom-scrollbar">
                      {activeShift.adjustments.map(adj => (
                        <div
                          key={adj.id}
                          className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]"
                        >
                          <div>
                            <span className="font-black uppercase text-slate-700 dark:text-slate-200 mr-2">
                              {adj.type.replace(/_/g, ' ')}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">{adj.reason}</span>
                          </div>
                          <span
                            className={`font-mono font-black ${
                              adj.type === 'CASH_IN' ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {adj.type === 'CASH_IN' ? '+' : '-'}ETB {Number(adj.amount).toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Check-Out Form */}
              <form
                onSubmit={handleCheckOutSubmit}
                className="p-5 rounded-3xl border border-rose-200/70 dark:border-rose-900/40 bg-rose-50/30 dark:bg-rose-950/10 space-y-4"
              >
                <h4 className="text-xs font-black uppercase tracking-widest text-rose-700 dark:text-rose-400">
                  Close Shift & Check Out
                </h4>

                {activeShift.drawerEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                        Counted Closing Cash (ETB)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        placeholder="0.00"
                        value={closingCashInput}
                        onChange={e => {
                          setClosingCashDirty(true);
                          setClosingCashInput(e.target.value);
                        }}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-base font-mono font-black text-slate-900 dark:text-white outline-none focus:border-rose-500"
                      />
                    </div>
                    <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                      <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                        Closing Variance vs Expected ({expectedCash.toFixed(2)})
                      </span>
                      {!isClosingCashValid ? (
                        <span className="text-sm font-bold text-amber-600 dark:text-amber-400">
                          {isClosingCashBlank ? 'Enter counted cash' : 'Invalid amount'}
                        </span>
                      ) : (
                        <span
                          className={`text-sm font-mono font-black ${
                            Math.abs(closingVariance) < 0.01
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : closingVariance > 0
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {Math.abs(closingVariance) < 0.01
                            ? 'ETB 0.00 (Balanced)'
                            : `${closingVariance > 0 ? '+' : ''}ETB ${closingVariance.toFixed(2)} (${
                                closingVariance > 0 ? 'Over' : 'Short'
                              })`}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                    Closing / Handoff Notes (Optional)
                  </label>
                  <textarea
                    value={checkOutNotes}
                    onChange={e => setCheckOutNotes(e.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="End-of-shift handoff remarks..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-rose-500"
                  />
                </div>

                <Button
                  type="submit"
                  variant="danger"
                  isLoading={isSubmitting}
                  className="w-full h-14 rounded-2xl font-black uppercase text-xs tracking-widest shadow-glow"
                >
                  <i className="fas fa-stop mr-2"></i> Clock Out & Finalize Shift
                </Button>
              </form>
            </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
