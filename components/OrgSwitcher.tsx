import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';

export interface OrgSwitcherProps {
  isCollapsed?: boolean;
  mockModeActive?: boolean;
  onMobileClose?: () => void;
  onSwitched?: (result: { ok: boolean; orgName?: string; error?: string }) => void;
}

export const OrgSwitcher: React.FC<OrgSwitcherProps> = ({
  isCollapsed = false,
  mockModeActive = false,
  onMobileClose,
  onSwitched,
}) => {
  const {
    user,
    availableMemberships,
    activeOrganizationId,
    isSwitchingOrg,
    switchOrganization,
  } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  // Only render for authenticated non-guest staff holding 2+ ACTIVE memberships outside Mock Mode
  if (!user || user.role === 'guest' || mockModeActive || availableMemberships.length < 2) {
    return null;
  }

  const activeEntry = availableMemberships.find((m) => m.organizationId === activeOrganizationId) || availableMemberships[0];
  const activeLabel = activeEntry?.displayName || activeEntry?.organizationId || 'Organization';
  const activeRoleLabel = String(activeEntry?.role || user.role).replace(/_/g, ' ');

  const handleSelect = async (targetOrgId: string, label: string) => {
    if (isSwitchingOrg) return;
    setIsOpen(false);
    if (targetOrgId === activeOrganizationId) return;

    const result = await switchOrganization(targetOrgId);
    if (result.ok) {
      if (onMobileClose) onMobileClose();
      onSwitched?.({ ok: true, orgName: label });
    } else {
      onSwitched?.({ ok: false, error: result.error });
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      {isCollapsed ? (
        <button
          type="button"
          disabled={isSwitchingOrg}
          onClick={() => setIsOpen((v) => !v)}
          title={`Switch organization (${activeLabel})`}
          aria-label="Switch organization"
          aria-expanded={isOpen}
          className="w-9 h-8 mx-auto rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[#bef264] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
        >
          <i className={`fas ${isSwitchingOrg ? 'fa-spinner fa-spin' : 'fa-building'} text-xs`} aria-hidden="true"></i>
        </button>
      ) : (
        <button
          type="button"
          disabled={isSwitchingOrg}
          onClick={() => setIsOpen((v) => !v)}
          aria-label="Switch organization"
          aria-expanded={isOpen}
          className="w-full h-9 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
        >
          <span className="w-5 h-5 rounded bg-[#84cc16]/15 border border-[#84cc16]/30 text-[#bef264] flex items-center justify-center shrink-0">
            <i className={`fas ${isSwitchingOrg ? 'fa-spinner fa-spin' : 'fa-building'} text-[10px]`} aria-hidden="true"></i>
          </span>
          <div className="flex-1 min-w-0 text-left leading-tight">
            <p className="text-[11px] font-semibold truncate">{activeLabel}</p>
            <p className="text-[9px] text-slate-300 capitalize truncate">{activeRoleLabel}</p>
          </div>
          <i
            className={`fas fa-chevron-down text-[9px] text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          ></i>
        </button>
      )}

      {isOpen && (
        <div
          role="menu"
          aria-label="Active organizations"
          className={`absolute z-[220] rounded-xl bg-[#0d1a14] border border-white/15 shadow-2xl p-1.5 space-y-0.5 ${
            isCollapsed
              ? 'left-full bottom-0 ml-2 w-56'
              : 'left-0 right-0 bottom-full mb-1.5'
          }`}
        >
          <p className="px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">
            Switch Organization
          </p>
          {availableMemberships.map((m) => {
            const isCurrent = m.organizationId === activeOrganizationId;
            const label = m.displayName || m.organizationId;
            return (
              <button
                key={m.organizationId}
                type="button"
                role="menuitem"
                disabled={isSwitchingOrg}
                onClick={() => void handleSelect(m.organizationId, label)}
                className={`w-full px-2 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
                  isCurrent
                    ? 'bg-[#84cc16]/20 text-[#bef264]'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold truncate">{label}</p>
                  <p className="text-[9px] text-slate-400 capitalize truncate">
                    {String(m.role).replace(/_/g, ' ')}
                    {m.displayName && m.displayName !== m.organizationId ? ` · ${m.organizationId}` : ''}
                  </p>
                </div>
                {isCurrent && (
                  <i className="fas fa-check text-[10px] text-[#84cc16] shrink-0" aria-hidden="true"></i>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
