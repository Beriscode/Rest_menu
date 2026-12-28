import React from 'react';
import { Role, Permission, RoleDefinition, ShiftRecord, ShiftStatus } from '../types';
import { RESTAURANT_NAME } from '../constants';
import { RestMenuLogo } from './RestMenuLogo';
import { useRole } from '../hooks/useRole';
import { OrgSwitcher } from './OrgSwitcher';
import { useTranslation } from '../hooks/useTranslation';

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
    className={`w-full flex items-center rounded-xl transition-colors duration-150 relative group h-10 focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer ${
      isActive 
        ? 'bg-amber-100 text-amber-900 font-bold shadow-xs' 
        : 'text-slate-200 hover:bg-white/10 hover:text-white font-medium'
    } ${isCollapsed && !isMobileOpen ? 'justify-center px-0' : 'gap-2.5 px-3'}`}
  >
    <div className="relative shrink-0 w-4 flex items-center justify-center">
      <i className={`fas ${item.icon} text-[13px]`}></i>
      {isCollapsed && !isMobileOpen && item.badge ? (
        <span className="absolute -top-1.5 -right-1.5 w-2 h-2 bg-rose-500 rounded-full border border-slate-900"></span>
      ) : null}
    </div>

    {(!isCollapsed || isMobileOpen) && (
      <div className="flex-1 min-w-0 flex justify-between items-center gap-1.5">
        <span className="text-[13px] leading-none truncate">{item.label}</span>
        {item.proBadge ? (
          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 leading-none ${
            isActive ? 'bg-amber-900 text-amber-100' : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
          }`}>
            {item.proBadge}
          </span>
        ) : item.badge ? (
          <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0 leading-none ${
            isActive ? 'bg-amber-900 text-amber-100' : 'bg-rose-600 text-white'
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
  const { t, isRTL } = useTranslation();
  const userRoleDef = roleDefinitions.find(r => r.id === user.role);
  const hasPerm = (p: Permission) => userRoleDef?.permissions.includes(p) || false;
  const { isGuest } = useRole(user.role as Role);
  const isOwnerOnly = user.role === 'owner';
  const isSystemAdminOnly = user.role === 'system_admin';
  const showExpanded = !isCollapsed || Boolean(isMobileOpen);

  const sections = [
    {
      title: t('nav.billing'),
      items: [
        { id: 'POS', label: t('nav.openPos'), icon: 'fa-cash-register', permission: Permission.VIEW_POS, badge: (hasPerm(Permission.MANAGE_ORDERS) ? badges?.pendingApprovals : (hasPerm(Permission.PROCESS_PAYMENTS) ? badges?.pendingPayments : null)) },
        { id: 'KDS', label: t('nav.kitchen'), icon: 'fa-fire', permission: Permission.VIEW_KDS, badge: badges?.readyToServe },
        { id: 'CUSTOMER', label: t('nav.guestMenu'), icon: 'fa-utensils', permission: Permission.VIEW_CUSTOMER_MENU },
        { id: 'ADMIN_FLOOR', label: t('nav.tables'), icon: 'fa-layer-group', permission: Permission.VIEW_FLOOR_PLAN, badge: badges?.occupiedTables },
        { id: 'ADMIN_RESERVATIONS', label: t('nav.reservations'), icon: 'fa-calendar-check', permission: Permission.VIEW_RESERVATIONS, badge: badges?.pendingReservations },
        { id: 'ADMIN_TASKS', label: t('nav.tasks'), icon: 'fa-list-check', permission: Permission.VIEW_TASKS, badge: badges?.activeTasks },
      ]
    },
    {
      title: t('nav.reports'),
      items: [
        { id: 'ADMIN_SALES', label: t('nav.salesReports'), icon: 'fa-chart-column', permission: Permission.VIEW_SALES_REPORTS, proBadge: mockModeActive && mockTier === 'basic' ? 'PRO+' : null },
      ]
    },
    {
      title: t('nav.inventoryProcurement'),
      items: [
        { id: 'ADMIN_MENU', label: t('nav.itemsMenu'), icon: 'fa-book-open', permission: Permission.VIEW_MENU_CATALOGUE },
        { id: 'ADMIN_INVENTORY', label: t('nav.inventory'), icon: 'fa-boxes-stacked', permission: Permission.VIEW_INVENTORY, badge: badges?.lowStock },
      ]
    },
    {
      title: t('nav.settingsAdmin'),
      items: [
        { id: 'ADMIN_SETTINGS', label: t('nav.settings'), icon: 'fa-gear', alwaysShow: !isGuest },
        { id: 'ADMIN_STAFF', label: t('nav.staff'), icon: 'fa-users-gear', permission: Permission.MANAGE_PERSONNEL },
        { id: 'ADMIN_APPROVALS', label: t('nav.approvals'), icon: 'fa-user-check', permission: Permission.MANAGE_PERSONNEL, badge: badges?.pendingStaff },
        { id: 'ADMIN_ROLES', label: t('nav.roles'), icon: 'fa-user-lock', permission: Permission.MANAGE_ROLES, proBadge: mockModeActive && mockTier === 'basic' ? 'PRO' : null },
        { id: 'ADMIN_AUDIT', label: t('nav.auditTrail'), icon: 'fa-fingerprint', permission: Permission.VIEW_AUDIT_TRAIL, proBadge: mockModeActive && mockTier === 'basic' ? 'PRO' : null },
        { id: 'ADMIN_BILLING', label: t('nav.subscription'), icon: 'fa-credit-card', permission: Permission.MANAGE_BILLING, ownerOnly: true },
        { id: 'ADMIN_SUBSCRIBER_APPROVALS', label: 'Subscriber Approvals', icon: 'fa-badge-check', systemAdminOnly: true },
      ]
    }
  ];

  const canOpenAdmin = !isGuest && hasPerm(Permission.MANAGE_PERSONNEL);
  const canUseShift = !isGuest && user.role !== 'viewer' && Boolean(onOpenShiftModal);
  const shiftLabel = activeShift
    ? activeShift.status === ShiftStatus.ON_BREAK
      ? t('nav.onBreak')
      : t('nav.checkOut')
    : t('nav.checkIn');
  const shiftShortLabel = activeShift
    ? activeShift.status === ShiftStatus.ON_BREAK
      ? t('nav.shiftBreakShort')
      : t('nav.shiftOutShort')
    : t('nav.shiftInShort');

  const sidebarClasses = `
    bg-slate-900 text-white h-[100dvh] lg:h-full flex flex-col shrink-0 z-[130] transition-all duration-200 ease-out border-slate-800
    ${isRTL ? 'border-l right-0' : 'border-r left-0'}
    fixed top-0 lg:static lg:translate-x-0
    ${isCollapsed ? 'lg:w-16' : 'lg:w-56'}
    ${isMobileOpen ? 'translate-x-0 w-64 max-w-[82vw] shadow-2xl' : isRTL ? 'translate-x-full lg:translate-x-0' : '-translate-x-full lg:translate-x-0'}
  `;

  return (
    <>
      {isMobileOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[120] lg:hidden" 
          onClick={onMobileClose}
        />
      )}

      <aside className={sidebarClasses} aria-label={t('nav.workspaceNavigation')}>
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
            aria-label={isCollapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
            title={isCollapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
            className="hidden lg:flex h-7 w-7 rounded-lg bg-white/10 hover:bg-blue-700 text-slate-200 hover:text-white items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <i className={`fas ${isCollapsed ? 'fa-angles-right' : 'fa-angles-left'} text-[11px] rtl:rotate-180`}></i>
          </button>

          {isMobileOpen && (
            <button
              type="button"
              onClick={onMobileClose}
              aria-label={t('nav.closeMenu')}
              className="lg:hidden h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <i className="fas fa-times text-xs"></i>
            </button>
          )}
        </div>
        
        <nav className="flex-1 min-h-0 px-2.5 py-3 space-y-4 overflow-y-auto no-scrollbar">
          {sections.map((section, sIdx) => {
            const visibleItems = section.items.filter((item: any) =>
              item.alwaysShow
                ? true
                : item.ownerOnly
                  ? isOwnerOnly
                  : item.systemAdminOnly
                    ? isSystemAdminOnly
                    : hasPerm(item.permission)
            );
            if (visibleItems.length === 0) return null;

            return (
              <div key={sIdx} className="space-y-1">
                {showExpanded && (
                  <p className="px-3 text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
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
        <div className="shrink-0 border-t border-slate-800 p-2.5 space-y-1.5 bg-slate-950/60">
          {showExpanded ? (
            <>
              {!isGuest ? (
                <button
                  type="button"
                  onClick={() => {
                    onChangeView('PROFILE');
                    if (onMobileClose) onMobileClose();
                  }}
                  title={t('nav.userProfile')}
                  className={`w-full h-9 px-2 rounded-xl flex items-center gap-2 transition-colors cursor-pointer ${
                    activeView === 'PROFILE'
                      ? 'bg-amber-100 text-amber-900 font-semibold'
                      : 'bg-white/5 hover:bg-white/10 text-white'
                  }`}
                >
                  <span className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold uppercase shrink-0 ${
                    activeView === 'PROFILE' ? 'bg-amber-900 text-amber-100' : 'bg-blue-700 text-white'
                  }`}>
                    {user.name.charAt(0)}
                  </span>
                  <div className="flex-1 min-w-0 text-left leading-tight">
                    <p className="text-xs font-semibold truncate">{user.name}</p>
                    <p className={`text-[10px] truncate capitalize ${activeView === 'PROFILE' ? 'text-amber-900/80' : 'text-slate-300'}`}>
                      {String(user.role).replace(/_/g, ' ')}
                    </p>
                  </div>
                </button>
              ) : (
                <div className="w-full h-9 px-2 rounded-xl flex items-center gap-2 bg-white/5 text-white">
                  <span className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] text-white shrink-0 ${user.guestColor || 'bg-blue-700'}`}>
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
                    title={t('nav.adminControls')}
                    aria-label={t('nav.adminControls')}
                    className={`flex-1 h-8 rounded-lg flex items-center justify-center transition-colors border cursor-pointer ${
                      activeView.startsWith('ADMIN')
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <i className="fas fa-shield-halved text-xs"></i>
                  </button>
                )}

                {canUseShift && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenShiftModal?.();
                      if (onMobileClose) onMobileClose();
                    }}
                    title={shiftLabel}
                    aria-label={shiftLabel}
                    className={`flex-[1.5] min-w-0 h-8 px-1.5 rounded-lg flex items-center justify-center gap-1 transition-colors border cursor-pointer ${
                      activeShift
                        ? activeShift.status === ShiftStatus.ON_BREAK
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                          : 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                        : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        activeShift
                          ? activeShift.status === ShiftStatus.ON_BREAK
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                          : 'bg-slate-400'
                      }`}
                    />
                    <i className="fas fa-clock text-[10px] shrink-0"></i>
                    <span className="text-[10px] font-semibold truncate">{shiftShortLabel}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleTheme}
                  title={theme === 'dark' ? t('nav.lightTheme') : t('nav.darkTheme')}
                  aria-label={t('nav.toggleTheme')}
                  className="flex-1 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <i className={`fas ${theme === 'dark' ? 'fa-sun text-amber-300' : 'fa-moon text-blue-300'} text-xs`}></i>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (onMobileClose) onMobileClose();
                    onLogout();
                  }}
                  title={isGuest ? t('nav.exitGuestSignOut') : t('nav.signOut')}
                  aria-label={isGuest ? t('nav.exitGuestSignOut') : t('nav.signOut')}
                  className="flex-1 h-8 rounded-lg flex items-center justify-center gap-1.5 px-2 transition-colors border cursor-pointer bg-red-950/60 border-red-500/40 text-red-200 hover:bg-red-900/70"
                >
                  <i className="fas fa-right-from-bracket text-xs rtl:rotate-180"></i>
                  {isGuest && <span className="text-[11px] font-medium whitespace-nowrap">{t('nav.exit')}</span>}
                </button>
              </div>

              {onOpenHelp && (
                <button
                  type="button"
                  onClick={() => {
                    if (onMobileClose) onMobileClose();
                    onOpenHelp();
                  }}
                  title={t('nav.helpGuide')}
                  aria-label={t('nav.helpGuide')}
                  className="w-full h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 hover:text-amber-200 flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer"
                >
                  <i className="fas fa-circle-question text-xs text-amber-300"></i>
                  <span className="truncate">{t('nav.helpGuide')}</span>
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
                    activeView === 'PROFILE' ? 'bg-amber-100 text-amber-900' : 'bg-white/10 text-white hover:bg-white/20'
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
                  title={t('nav.adminControls')}
                  aria-label={t('nav.adminControls')}
                  className={`w-9 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    activeView.startsWith('ADMIN') ? 'bg-amber-500/25 text-amber-200' : 'bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <i className="fas fa-shield-halved text-xs"></i>
                </button>
              )}
              {canUseShift && (
                <button
                  type="button"
                  onClick={() => onOpenShiftModal?.()}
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
                title={theme === 'dark' ? t('nav.lightTheme') : t('nav.darkTheme')}
                aria-label={t('nav.toggleTheme')}
                className="w-9 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
              >
                <i className={`fas ${theme === 'dark' ? 'fa-sun text-amber-300' : 'fa-moon text-blue-300'} text-xs`}></i>
              </button>
              {onOpenHelp && (
                <button
                  type="button"
                  onClick={onOpenHelp}
                  title={t('nav.helpGuide')}
                  aria-label={t('nav.helpGuide')}
                  className="w-9 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-amber-300 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <i className="fas fa-circle-question text-xs"></i>
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                title={isGuest ? t('nav.exitGuestSignOut') : t('nav.signOut')}
                aria-label={isGuest ? t('nav.exitGuestSignOut') : t('nav.signOut')}
                className="w-9 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer bg-red-950/60 text-red-200 hover:bg-red-900/70"
              >
                <i className="fas fa-right-from-bracket text-xs rtl:rotate-180"></i>
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
});