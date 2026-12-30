import React, { useEffect, useState } from 'react';
import { ENABLE_MOCK_TENANT_SWITCHER } from '../lib/mockTenantConfig';
import { useMockTenant } from '../contexts/MockTenantContext';
import { useTranslation } from '../hooks/useTranslation';

interface MockTenantSwitcherProps {
  /** Whether the user is allowed to see the "Try Demo Simulator" entry button while in Live mode or pre-login. */
  canShowEntry?: boolean;
}

export const MockTenantSwitcher: React.FC<MockTenantSwitcherProps> = ({ canShowEntry = true }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const {
    enabled,
    isMockModeActive,
    tenants,
    activeTenantId,
    activeTenant,
    activeRole,
    activeTier,
    activeBranch,
    entitlements,
    records,
    users,
    lastSwitchNotice,
    enterMockMode,
    exitMockMode,
    switchTenant,
    switchRole,
    switchTier,
    switchBranch,
    resetActiveTenantSeed,
    dismissSwitchNotice,
  } = useMockTenant();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  if (!ENABLE_MOCK_TENANT_SWITCHER || !enabled) return null;
  if (!isMockModeActive && !canShowEntry) return null;

  const activeUserCount = users.filter((u) => !u.archived).length;
  const maxRecLabel = Number.isFinite(entitlements.maxRecords) ? entitlements.maxRecords : '∞';
  const maxUserLabel = Number.isFinite(entitlements.maxUsers) ? entitlements.maxUsers : '∞';

  return (
    <>
      {isOpen && (
        <div
          aria-hidden="true"
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/25 sm:bg-transparent"
        />
      )}
      <div className="fixed bottom-20 end-4 z-40 flex flex-col items-end gap-2 font-sans">
        {isOpen && (
          <div
            role="dialog"
            aria-label={t('simulator.demoSimulator')}
            className="w-[310px] sm:w-[340px] max-w-[calc(100vw-24px)] max-h-[70vh] flex flex-col rounded-2xl bg-slate-900 text-white border border-slate-700 shadow-2xl overflow-hidden"
          >
            <header className="shrink-0 px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300 truncate">
                  {isMockModeActive ? t('simulator.simulatorActive') : t('simulator.demoSimulator')}
                </p>
                <p className="text-xs text-slate-300 truncate">
                  {isMockModeActive
                    ? `${activeTenant.name} · ${activeTier.toUpperCase()}`
                    : t('simulator.practiceSubtitle')}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded whitespace-nowrap ${
                    isMockModeActive
                      ? 'bg-amber-400/20 text-amber-300'
                      : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {isMockModeActive ? t('simulator.practiceData') : t('simulator.live')}
                </span>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-100 cursor-pointer transition-colors shrink-0"
                  aria-label={t('simulator.closePanel')}
                  title={t('simulator.closePanel')}
                >
                  <i className="fas fa-times text-xs" aria-hidden="true"></i>
                </button>
              </div>
            </header>

            <div className="p-4 space-y-3.5 flex-1 min-h-0 overflow-y-auto overscroll-contain text-xs">
              {lastSwitchNotice && (
                <div className="px-2.5 py-2 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 flex items-start justify-between gap-2 text-[11px]">
                  <span>{lastSwitchNotice}</span>
                  <button
                    type="button"
                    onClick={dismissSwitchNotice}
                    className="text-amber-200 hover:text-white cursor-pointer"
                    aria-label={t('simulator.dismissNotice')}
                  >
                    <i className="fas fa-times" aria-hidden="true"></i>
                  </button>
                </div>
              )}

              {/* In-Memory Isolation Notice */}
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/35 text-amber-100 space-y-1 text-[11px] leading-relaxed">
                <p className="font-bold text-amber-300 flex items-center gap-1.5">
                  <i className="fas fa-shield-halved text-[10px]" aria-hidden="true"></i>
                  <span>In-Memory Practice Sandbox</span>
                </p>
                <p className="text-slate-200">
                  Demo Simulation runs strictly in-memory for practice with zero Cloud Functions required. It <span className="font-semibold text-white">never writes</span> to live Firestore collections (<span className="font-mono text-[10px] text-amber-200">organizations, users, memberships, staff, branches, orders, inventory</span>).
                </p>
              </div>

              {/* Mode Toggle */}
              <div className="flex flex-col gap-2 pb-2.5 border-b border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    if (isMockModeActive) {
                      exitMockMode();
                      setIsOpen(false);
                    } else {
                      enterMockMode();
                    }
                  }}
                  className={`w-full h-9 px-3 rounded-lg text-[11px] font-bold tracking-wide cursor-pointer transition-colors ${
                    isMockModeActive
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                  }`}
                >
                  {isMockModeActive ? t('simulator.exitSimulatorFull') : t('simulator.tryDemoSimulator')}
                </button>
              </div>

            {/* Tenant Picker */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {t('simulator.sampleRestaurant')}
              </label>
              <div className="space-y-1">
                {tenants.map((tItem) => {
                  const selected = isMockModeActive && tItem.tenantId === activeTenantId;
                  return (
                    <button
                      key={tItem.tenantId}
                      type="button"
                      onClick={() => switchTenant(tItem.tenantId)}
                      className={`w-full text-start px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-amber-500/15 border-amber-400 text-white'
                          : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold truncate">{tItem.name}</span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            tItem.defaultTier === 'pro'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {tItem.defaultTier}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5">{tItem.scenarioBadge}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {isMockModeActive && (
              <>
                {/* Role Switcher */}
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {t('simulator.activeRolePersona')}
                  </label>
                  <select
                    value={activeRole}
                    onChange={(e) => switchRole(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-slate-800 border border-white/15 text-xs font-semibold text-white focus:outline-none focus:border-amber-400"
                  >
                    {activeTenant.personas.map((p) => (
                      <option key={p.uid} value={p.role}>
                        {p.label} — {p.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    Try System Admin, Owner, Staff (Waiter / Kitchen / Manager), or Guest. Guest mode previews the vertical menu cards and auto-selects the first category with available guest items.
                  </p>
                </div>

                {/* Live Subscription Tier Toggle */}
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {t('simulator.subscriptionPlanPreview')}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-800 p-1 rounded-xl border border-white/10">
                    {(['basic', 'pro'] as const).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => switchTier(tier)}
                        className={`h-8 rounded-lg text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                          activeTier === tier
                            ? tier === 'pro'
                              ? 'bg-blue-600 text-white'
                              : 'bg-amber-400 text-slate-950'
                            : 'text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {tier === 'basic' ? t('simulator.basic') : t('simulator.pro')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Multi-Branch Selector (Locked on Basic) */}
                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <span>{t('simulator.branchLocation')}</span>
                    {!entitlements.allowMultiBranch && (
                      <span className="text-amber-300">
                        <i className="fas fa-lock me-1"></i>{t('simulator.proOnly')}
                      </span>
                    )}
                  </label>
                  <select
                    value={activeBranch}
                    disabled={!entitlements.allowMultiBranch}
                    onChange={(e) => switchBranch(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-slate-800 border border-white/15 text-xs font-semibold text-white focus:outline-none focus:border-amber-400 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {activeTenant.branches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Usage Meter */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="p-2.5 rounded-xl bg-slate-800 border border-white/10">
                    <p className="text-[10px] text-slate-400 uppercase font-bold">{t('simulator.records')}</p>
                    <p
                      className={`text-sm font-mono font-bold tabular-nums mt-0.5 ${
                        records.length >= entitlements.maxRecords ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {records.length} / {maxRecLabel}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-800 border border-white/10">
                    <p className="text-[10px] text-slate-400 uppercase font-bold">{t('simulator.users')}</p>
                    <p
                      className={`text-sm font-mono font-bold tabular-nums mt-0.5 ${
                        activeUserCount >= entitlements.maxUsers ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {activeUserCount} / {maxUserLabel}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={resetActiveTenantSeed}
                  className="w-full h-8 rounded-lg border border-white/15 hover:bg-white/10 text-[11px] font-semibold text-slate-200 cursor-pointer transition-colors"
                >
                  <i className="fas fa-rotate-left me-1.5"></i>
                  {t('simulator.resetDemo')}
                </button>
              </>
            )}
          </div>
        </div>
      )}

        {/* Compact Floating Badge Trigger */}
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={isOpen}
          className={`h-9 px-3 rounded-xl border shadow-lg flex items-center gap-2 text-xs font-bold cursor-pointer transition-colors max-w-[calc(100vw-32px)] ${
            isMockModeActive
              ? 'bg-slate-900 text-amber-300 border-amber-400 hover:bg-slate-800'
              : 'bg-slate-900 text-slate-100 border-slate-700 hover:border-amber-400'
          }`}
        >
          <i className={`fas ${isMockModeActive ? 'fa-flask' : 'fa-play-circle'} text-[11px] shrink-0`} aria-hidden="true"></i>
          <span className="truncate whitespace-nowrap">
            {isMockModeActive
              ? `${t('simulator.simulatorPillPrefix')}: ${activeTenant.name} (${String(activeRole)})`
              : t('simulator.tryDemoSimulator')}
          </span>
        </button>
      </div>
    </>
  );
};
