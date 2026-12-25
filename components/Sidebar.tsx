import React from 'react';
import { Role, Permission, RoleDefinition, ShiftRecord, ShiftStatus } from '../types';
import { RESTAURANT_NAME } from '../constants';
import { RestMenuLogo } from './RestMenuLogo';
import { useRole } from '../hooks/useRole';
import { OrgSwitcher } from './OrgSwitcher';

interface UserProfile {
    name: string;
    phone: string;
    staffCode?: string;
    role: Role | string;
    guestAvatar?: string;
    guestColor?: string;
}

interface NavItemProps {
  item: any;
  isActive: boolean;
  isCollapsed: boolean;
  isMobileOpen?: boolean;
  onChangeView: (v: string) => void;
  onMobileClose?: () => void;
}

const NavItem: React.FC<NavItemProps> = ({ item, isActive, isCollapsed, isMobileOpen, onChangeView, onMobileClose }) => (
  <button
    type="button"
    onClick={() => {
      onChangeView(item.id);
      if (onMobileClose) onMobileClose();
    }}
    title={isCollapsed && !isMobileOpen ? item.label : undefined}
    className={`w-full flex items-center rounded-lg transition-colors duration-150 relative group h-9 focus-visible:ring-2 focus-visible:ring-[#84cc16] cursor-pointer ${
      isActive 
        ? 'bg-[#84cc16] text-[#0a140d] font-semibold' 
        : 'text-slate-200 hover:bg-white/10 hover:text-white font-medium'
    } ${isCollapsed && !isMobileOpen ? 'justify-center px-0' : 'gap-2.5 px-2.5'}`}
  >
    <div className="relative shrink-0 w-4 flex items-center justify-center">
      <i className={`fas ${item.icon} text-[13px]`}></i>
      {isCollapsed && !isMobileOpen && item.badge ? (
        <span className="absolute -top-1.5 -right-1.5 w-2 h-2 bg-red-500 rounded-full border border-[#0b1611]"></span>
      ) : null}
    </div>

    {(!isCollapsed || isMobileOpen) && (
      <div className="flex-1 min-w-0 flex justify-between items-center gap-1.5">
        <span className="text-[13px] leading-none truncate">{item.label}</span>
        {item.proBadge ? (
          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 leading-none ${
            isActive ? 'bg-[#0a140d] text-amber-300' : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
          }`}>
            {item.proBadge}
          </span>
        ) : item.badge ? (
          <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded tabular-nums shrink-0 leading-none ${
            isActive ? 'bg-[#0a140d] text-[#84cc16]' : 'bg-red-600 text-white'
          }`}>
            {item.badge}
          </span>
        ) : null}
      </div>
    )}
  </button>
);

interface SidebarProps {
  user: UserProfile;
  activeView: string;
  onChangeView: (v: string) => void;
  onLogout: () => void;
  onResetSession: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  roleDefinitions: RoleDefinition[];
  isMobileOpen?: boolean;
  onMobileClose?: () => void;
  badges?: {
    lowStock?: number;
    pendingApprovals?: number;
    pendingPayments?: number;
    readyToServe?: number;
    occupiedTables?: number;
    feedbackCount?: number;
    pendingReservations?: number;
    pendingStaff?: number;
    activeTasks?: number;
  };
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  activeShift?: ShiftRecord | null;
  onOpenShiftModal?: () => void;
  organizationPlan?: string | null;
  mockModeActive?: boolean;
  mockTier?: 'basic' | 'pro';
  onOpenHelp?: () => void;
  onOrgSwitched?: (result: { ok: boolean; orgName?: string; error?: string }) => void;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({ 
  user, 
  activeView, 
  onChangeView, 
  onLogout,
  onResetSession,
  isCollapsed,
  onToggleCollapse,
  roleDefinitions,
  isMobileOpen,
  onMobileClose,
  badges,
  theme,
  onToggleTheme,
  activeShift,
  onOpenShiftModal,
  organizationPlan,
  mockModeActive,
  mockTier,
  onOpenHelp,
  onOrgSwitched
}) => {
  const userRoleDef = roleDefinitions.find(r => r.id === user.role);
  const hasPerm = (p: Permission) => userRoleDef?.permissions.includes(p) || false;
  const { isGuest } = useRole(user.role as Role);
  const isBillingAuthorized = user.role === 'owner' || user.role === 'system_admin';
  const showExpanded = !isCollapsed || Boolean(isMobileOpen);

  const sections = [
    {
      title: 'Operations',
      items: [
        { id: 'POS', label: 'Terminal', icon: 'fa-desktop', permission: Permission.VIEW_POS, badge: (hasPerm(Permission.MANAGE_ORDERS) ? badges?.pendingApprovals : (hasPerm(Permission.PROCESS_PAYMENTS) ? badges?.pendingPayments : null)) },
        { id: 'KDS', label: 'Kitchen', icon: 'fa-fire', permission: Permission.VIEW_KDS, badge: badges?.readyToServe },
        { id: 'CUSTOMER', label: 'Menu', icon: 'fa-utensils', permission: Permission.VIEW_CUSTOMER_MENU },
      ]
    },
    {
      title: 'Governance',
      items: [
        { id: 'ADMIN_FLOOR', label: 'Floor Map', icon: 'fa-layer-group', permission: Permission.VIEW_FLOOR_PLAN, badge: badges?.occupiedTables },
        { id: 'ADMIN_RESERVATIONS', label: 'Reservations', icon: 'fa-calendar-check', permission: Permission.VIEW_RESERVATIONS, badge: badges?.pendingReservations },
        { id: 'ADMIN_TASKS', label: 'Task Board', icon: 'fa-list-check', permission: Permission.VIEW_TASKS, badge: badges?.activeTasks },
        { id: 'ADMIN_SALES', label: 'Analytics', icon: 'fa-chart-simple', permission: Permission.VIEW_SALES_REPORTS, proBadge: mockModeActive && mockTier === 'basic' ? 'PRO+' : null },
        { id: 'ADMIN_INVENTORY', label: 'Inventory', icon: 'fa-boxes-stacked', permission: Permission.VIEW_INVENTORY, badge: badges?.lowStock },
        { id: 'ADMIN_MENU', label: 'Catalogue', icon: 'fa-book-open', permission: Permission.VIEW_MENU_CATALOGUE },
        { id: 'ADMIN_STAFF', label: 'Personnel', icon: 'fa-users-gear', permission: Permission.MANAGE_PERSONNEL },
        { id: 'ADMIN_APPROVALS', label: 'Approvals', icon: 'fa-user-check', permission: Permission.MANAGE_PERSONNEL, badge: badges?.pendingStaff },
        { id: 'ADMIN_ROLES', label: 'Authority', icon: 'fa-user-lock', permission: Permission.MANAGE_ROLES, proBadge: mockModeActive && mockTier === 'basic' ? 'PRO' : null },
        { id: 'ADMIN_AUDIT', label: 'Audit Trail', icon: 'fa-fingerprint', permission: Permission.VIEW_AUDIT_TRAIL, proBadge: mockModeActive && mockTier === 'basic' ? 'PRO' : null },
        { id: 'ADMIN_BILLING', label: 'Billing', icon: 'fa-credit-card', permission: Permission.MANAGE_BILLING, ownerOnly: true },
      ]
    }
  ];

  const canOpenAdmin = !isGuest && hasPerm(Permission.MANAGE_PERSONNEL);
  const shiftLabel = activeShift
    ? activeShift.status === ShiftStatus.ON_BREAK
      ? 'On Break'
      : 'Check Out'
    : 'Check In';

  const sidebarClasses = `
    bg-[#0b1611] text-white h-[100dvh] lg:h-full flex flex-col shrink-0 z-[130] transition-all duration-200 ease-out border-r border-white/15
    fixed top-0 left-0 lg:static lg:translate-x-0
    ${isCollapsed ? 'lg:w-16' : 'lg:w-52'}
    ${isMobileOpen ? 'translate-x-0 w-60 max-w-[82vw] shadow-2xl' : '-translate-x-full lg:translate-x-0'}
  `;

  return (
    <>
      {isMobileOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[120] lg:hidden" 
          onClick={onMobileClose}
        />
      )}

      <aside className={sidebarClasses} aria-label="Workspace navigation">
        <div className={`h-12 px-3 border-b border-white/10 flex items-center shrink-0 ${showExpanded ? 'justify-between gap-2' : 'justify-center'}`}>
          {showExpanded ? (
            <div className="flex items-center gap-2 min-w-0">
              <RestMenuLogo size={28} className="rounded-lg" />
              <h1 className="font-bold text-sm tracking-tight text-white truncate">
                {RESTAURANT_NAME}
              </h1>
            </div>
          ) : null}

          <button 
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex h-7 w-7 rounded-md bg-white/10 hover:bg-[#84cc16] text-slate-200 hover:text-[#0a140d] items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <i className={`fas ${isCollapsed ? 'fa-angles-right' : 'fa-angles-left'} text-[11px]`}></i>
          </button>

          {isMobileOpen && (
            <button
              type="button"
              onClick={onMobileClose}
              aria-label="Close navigation menu"
              className="lg:hidden h-8 w-8 rounded-md bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <i className="fas fa-times text-xs"></i>
            </button>
          )}
        </div>
        
        <nav className="flex-1 min-h-0 px-2 py-2.5 space-y-4 overflow-y-auto no-scrollbar">
          {sections.map((section, sIdx) => {
            const visibleItems = section.items.filter((item: any) =>
              item.ownerOnly ? isBillingAuthorized : hasPerm(item.permission)
            );
            if (visibleItems.length === 0) return null;

            return (
              <div key={sIdx} className="space-y-1">
                {showExpanded && (
                  <p className="px-2.5 text-[10px] font-semibold text-slate-300/90 uppercase tracking-wider mb-1">
                    {section.title}
                  </p>
                )}
                <div className="space-y-0.5">
                  {visibleItems.map(item => {
                    const isActive = activeView === item.id;
                    return (
                      <NavItem 
                        key={item.id} 
                        item={item} 
                        isActive={isActive} 
                        isCollapsed={isCollapsed} 
                        isMobileOpen={isMobileOpen}
                        onChangeView={onChangeView}
                        onMobileClose={onMobileClose}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Integrated Profile / Admin / Shift / Auth / Theme Footer Cluster */}
        <div className="shrink-0 border-t border-white/10 p-2 space-y-1.5 bg-[#08120e]">
          {showExpanded ? (
            <>
              {!isGuest ? (
                <button
                  type="button"
                  onClick={() => {
                    onChangeView('PROFILE');
                    if (onMobileClose) onMobileClose();
                  }}
                  title="User Profile"
                  className={`w-full h-9 px-2 rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${
                    activeView === 'PROFILE'
                      ? 'bg-[#84cc16] text-[#0a140d] font-semibold'
                      : 'bg-white/5 hover:bg-white/10 text-white'
                  }`}
                >
                  <span className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold uppercase shrink-0 ${
                    activeView === 'PROFILE' ? 'bg-[#0a140d] text-[#84cc16]' : 'bg-[#84cc16] text-[#0a140d]'
                  }`}>
                    {user.name.charAt(0)}
                  </span>
                  <div className="flex-1 min-w-0 text-left leading-tight">
                    <p className="text-xs font-semibold truncate">{user.name}</p>
                    <p className={`text-[10px] truncate capitalize ${activeView === 'PROFILE' ? 'text-[#0a140d]/80' : 'text-slate-300'}`}>
                      {String(user.role).replace(/_/g, ' ')}
                    </p>
                  </div>
                </button>
              ) : (
                <div className="w-full h-9 px-2 rounded-lg flex items-center gap-2 bg-white/5 text-white">
                  <span className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] text-white shrink-0 ${user.guestColor || 'bg-brand-600'}`}>
                    <i className={`fas ${user.guestAvatar || 'fa-user'}`}></i>
                  </span>
                  <span className="text-xs font-medium truncate">{user.name}</span>
                </div>
              )}

              <OrgSwitcher
                mockModeActive={mockModeActive}
                onMobileClose={onMobileClose}
                onSwitched={onOrgSwitched}
              />

              <div className="flex items-center gap-1">
                {canOpenAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeView('ADMIN_STAFF');
                      if (onMobileClose) onMobileClose();
                    }}
                    title="Admin Controls"
                    aria-label="Admin Controls"
                    className={`flex-1 h-8 rounded-lg flex items-center justify-center transition-colors border cursor-pointer ${
                      activeView.startsWith('ADMIN')
                        ? 'bg-[#84cc16]/20 border-[#84cc16]/60 text-[#bef264]'
                        : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <i className="fas fa-shield-halved text-xs"></i>
                  </button>
                )}

                {!isGuest && onOpenShiftModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenShiftModal();
                      if (onMobileClose) onMobileClose();
                    }}
                    title={shiftLabel}
                    aria-label={shiftLabel}
                    className={`flex-1 h-8 rounded-lg flex items-center justify-center transition-colors border cursor-pointer ${
                      activeShift
                        ? activeShift.status === ShiftStatus.ON_BREAK
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                          : 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                        : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <i className="fas fa-clock text-xs"></i>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleTheme}
                  title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
                  aria-label="Toggle theme"
                  className="flex-1 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <i className={`fas ${theme === 'dark' ? 'fa-sun text-amber-300' : 'fa-moon text-[#bef264]'} text-xs`}></i>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (onMobileClose) onMobileClose();
                    onLogout();
                  }}
                  title={isGuest ? 'Exit Guest / Sign Out' : 'Sign Out'}
                  aria-label={isGuest ? 'Exit Guest / Sign Out' : 'Sign Out'}
                  className="flex-1 h-8 rounded-lg flex items-center justify-center gap-1.5 px-2 transition-colors border cursor-pointer bg-red-950/60 border-red-500/40 text-red-200 hover:bg-red-900/70"
                >
                  <i className="fas fa-right-from-bracket text-xs"></i>
                  {isGuest && <span className="text-[11px] font-medium whitespace-nowrap">Exit</span>}
                </button>
              </div>

              {onOpenHelp && (
                <button
                  type="button"
                  onClick={() => {
                    if (onMobileClose) onMobileClose();
                    onOpenHelp();
                  }}
                  title="Help & Guide"
                  aria-label="Open Help and Navigation Guide"
                  className="w-full h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 hover:text-[#bef264] flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer"
                >
                  <i className="fas fa-circle-question text-xs text-[#84cc16]"></i>
                  <span className="truncate">Help &amp; Guide</span>
                </button>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center gap-1">
              {!isGuest && (
                <button
                  type="button"
                  onClick={() => onChangeView('PROFILE')}
                  title={`Profile (${user.name})`}
                  aria-label="User Profile"
                  className={`w-9 h-8 rounded-lg flex items-center justify-center text-xs font-bold uppercase transition-colors cursor-pointer ${
                    activeView === 'PROFILE' ? 'bg-[#84cc16] text-[#0a140d]' : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {user.name.charAt(0)}
                </button>
              )}
              <OrgSwitcher
                isCollapsed
                mockModeActive={mockModeActive}
                onSwitched={onOrgSwitched}
              />
              {canOpenAdmin && (
                <button
                  type="button"
                  onClick={() => onChangeView('ADMIN_STAFF')}
                  title="Admin Controls"
                  aria-label="Admin Controls"
                  className={`w-9 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    activeView.startsWith('ADMIN') ? 'bg-[#84cc16]/25 text-[#bef264]' : 'bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <i className="fas fa-shield-halved text-xs"></i>
                </button>
              )}
              {!isGuest && onOpenShiftModal && (
                <button
                  type="button"
                  onClick={onOpenShiftModal}
                  title={shiftLabel}
                  aria-label={shiftLabel}
                  className={`w-9 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    activeShift
                      ? activeShift.status === ShiftStatus.ON_BREAK
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'bg-emerald-500/25 text-emerald-200'
                      : 'bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <i className="fas fa-clock text-xs"></i>
                </button>
              )}
              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
                aria-label="Toggle theme"
                className="w-9 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
              >
                <i className={`fas ${theme === 'dark' ? 'fa-sun text-amber-300' : 'fa-moon text-[#bef264]'} text-xs`}></i>
              </button>
              {onOpenHelp && (
                <button
                  type="button"
                  onClick={onOpenHelp}
                  title="Help & Guide"
                  aria-label="Open Help and Navigation Guide"
                  className="w-9 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-[#84cc16] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <i className="fas fa-circle-question text-xs"></i>
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                title={isGuest ? 'Exit Guest / Sign Out' : 'Sign Out'}
                aria-label={isGuest ? 'Exit Guest / Sign Out' : 'Sign Out'}
                className="w-9 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer bg-red-950/60 text-red-200 hover:bg-red-900/70"
              >
                <i className="fas fa-right-from-bracket text-xs"></i>
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
});