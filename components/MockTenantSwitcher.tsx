import React, { useState } from 'react';
import { ENABLE_MOCK_TENANT_SWITCHER } from '../lib/mockTenantConfig';
import { useMockTenant } from '../contexts/MockTenantContext';

interface MockTenantSwitcherProps {
  /** Whether the user is allowed to see the "Try Demo Simulator" entry button while in Live mode or pre-login. */
  canShowEntry?: boolean;
}

export const MockTenantSwitcher: React.FC<MockTenantSwitcherProps> = ({ canShowEntry = true }) => {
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

  if (!ENABLE_MOCK_TENANT_SWITCHER || !enabled) return null;
  if (!isMockModeActive && !canShowEntry) return null;

  const activeUserCount = users.filter((u) => !u.archived).length;
  const maxRecLabel = Number.isFinite(entitlements.maxRecords) ? entitlements.maxRecords : '∞';
  const maxUserLabel = Number.isFinite(entitlements.maxUsers) ? entitlements.maxUsers : '∞';

  return (
    <div className="fixed bottom-20 right-4 z-40 flex flex-col items-end gap-2 font-sans">
      {isOpen && (
        <div className="w-[310px] sm:w-[340px] max-w-[calc(100vw-24px)] rounded-2xl bg-slate-900 text-white border border-slate-700 shadow-2xl overflow-hidden">
          <header className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                Demo Simulator
              </p>
              <p className="text-xs text-slate-300 truncate">
                {isMockModeActive
                  ? `${activeTenant.name} · ${activeTier.toUpperCase()}`
                  : 'Practice risk-free with sample data'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer"
              aria-label="Close Demo Simulator"
            >
              <i className="fas fa-times text-xs"></i>
            </button>
          </header>

          <div className="p-4 space-y-3.5 max-h-[70vh] overflow-y-auto text-xs">
            {lastSwitchNotice && (
              <div className="px-2.5 py-2 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 flex items-start justify-between gap-2 text-[11px]">
                <span>{lastSwitchNotice}</span>
                <button
                  type="button"
                  onClick={dismissSwitchNotice}
                  className="text-amber-200 hover:text-white cursor-pointer"
                  aria-label="Dismiss notice"
                >
                  <i className="fas fa-times"></i>
                </button>
              </div>
            )}

            {/* Mode Toggle */}
            <div className="flex flex-col gap-2 pb-2.5 border-b border-white/10">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">
                  {isMockModeActive ? 'Simulator Active' : 'Simulator Mode'}
                </span>
                <span
                  className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                    isMockModeActive
                      ? 'bg-amber-400/20 text-amber-300'
                      : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {isMockModeActive ? 'Practice Data' : 'Live'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isMockModeActive) {
                    exitMockMode();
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
                {isMockModeActive ? 'Exit Simulator (Back to Live)' : 'Try Demo Simulator'}
              </button>
            </div>

            {/* Tenant Picker */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                1. Sample Restaurant
              </label>
              <div className="space-y-1">
                {tenants.map((t) => {
                  const selected = isMockModeActive && t.tenantId === activeTenantId;
                  return (
                    <button
                      key={t.tenantId}
                      type="button"
                      onClick={() => switchTenant(t.tenantId)}
                      className={`w-full text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-amber-500/15 border-amber-400 text-white'
                          : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold truncate">{t.name}</span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            t.defaultTier === 'pro'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {t.defaultTier}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5">{t.scenarioBadge}</p>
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
                    2. Active Role Persona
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
                </div>

                {/* Live Subscription Tier Toggle */}
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    3. Subscription Plan Preview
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
                        {tier === 'basic' ? 'Basic' : 'Pro'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Multi-Branch Selector (Locked on Basic) */}
                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <span>4. Branch / Location</span>
                    {!entitlements.allowMultiBranch && (
                      <span className="text-amber-300">
                        <i className="fas fa-lock mr-1"></i>Pro Only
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
                    <p className="text-[10px] text-slate-400 uppercase font-bold">Records</p>
                    <p
                      className={`text-sm font-mono font-bold tabular-nums mt-0.5 ${
                        records.length >= entitlements.maxRecords ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {records.length} / {maxRecLabel}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-800 border border-white/10">
                    <p className="text-[10px] text-slate-400 uppercase font-bold">Users</p>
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
                  <i className="fas fa-rotate-left mr-1.5"></i>
                  Reset Demo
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
        className={`h-9 px-3 rounded-xl border shadow-lg flex items-center gap-2 text-xs font-bold cursor-pointer transition-colors ${
          isMockModeActive
            ? 'bg-slate-900 text-amber-300 border-amber-400 hover:bg-slate-800'
            : 'bg-slate-900 text-slate-100 border-slate-700 hover:border-amber-400'
        }`}
      >
        <i className={`fas ${isMockModeActive ? 'fa-flask' : 'fa-play-circle'} text-[11px]`}></i>
        <span className="whitespace-nowrap">
          {isMockModeActive
            ? `Simulator: ${activeTenant.name} (${String(activeRole)})`
            : 'Try Demo Simulator'}
        </span>
      </button>
    </div>
  );
};
