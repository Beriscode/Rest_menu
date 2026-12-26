import React from 'react';
import { Permission, Role, RoleDefinition } from '../types';
import { useTranslation } from '../hooks/useTranslation';

export type MobileNavGroup = 'BILLING' | 'REPORTS' | 'INVENTORY' | 'SETTINGS';

interface MobileBottomNavProps {
  activeView: string;
  userRole: Role;
  roleDefinitions: RoleDefinition[];
  onChangeView: (view: string) => void;
  badges?: {
    pendingApprovals?: number;
    pendingPayments?: number;
    lowStock?: number;
    pendingReservations?: number;
  };
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeView,
  userRole,
  roleDefinitions,
  onChangeView,
  badges,
}) => {
  const { t } = useTranslation();
  if (userRole === 'guest') return null;

  const userRoleDef = roleDefinitions.find((r) => r.id === userRole);
  const hasPerm = (p: Permission) => userRoleDef?.permissions.includes(p) || false;

  const canBilling =
    hasPerm(Permission.VIEW_POS) ||
    hasPerm(Permission.VIEW_KDS) ||
    hasPerm(Permission.VIEW_FLOOR_PLAN) ||
    hasPerm(Permission.VIEW_RESERVATIONS);
  const canReports = hasPerm(Permission.VIEW_SALES_REPORTS);
  const canInventory =
    hasPerm(Permission.VIEW_INVENTORY) || hasPerm(Permission.VIEW_MENU_CATALOGUE);

  const billingView = hasPerm(Permission.VIEW_POS)
    ? 'POS'
    : hasPerm(Permission.VIEW_KDS)
    ? 'KDS'
    : hasPerm(Permission.VIEW_FLOOR_PLAN)
    ? 'ADMIN_FLOOR'
    : 'ADMIN_RESERVATIONS';

  const inventoryView = hasPerm(Permission.VIEW_MENU_CATALOGUE)
    ? 'ADMIN_MENU'
    : 'ADMIN_INVENTORY';

  const getActiveGroup = (): MobileNavGroup => {
    if (activeView === 'ADMIN_SALES') return 'REPORTS';
    if (activeView === 'ADMIN_INVENTORY' || activeView === 'ADMIN_MENU') return 'INVENTORY';
    if (
      activeView === 'ADMIN_SETTINGS' ||
      activeView === 'ADMIN_STAFF' ||
      activeView === 'ADMIN_APPROVALS' ||
      activeView === 'ADMIN_ROLES' ||
      activeView === 'ADMIN_AUDIT' ||
      activeView === 'ADMIN_BILLING' ||
      activeView === 'PROFILE'
    ) {
      return 'SETTINGS';
    }
    return 'BILLING';
  };

  const activeGroup = getActiveGroup();

  const allTabs: Array<{
    id: MobileNavGroup;
    label: string;
    icon: string;
    targetView: string;
    visible: boolean;
    badge?: number;
  }> = [
    {
      id: 'BILLING',
      label: t('nav.billing'),
      icon: 'fa-receipt',
      targetView: billingView,
      visible: canBilling,
      badge: (badges?.pendingApprovals || 0) + (badges?.pendingPayments || 0) + (badges?.pendingReservations || 0),
    },
    {
      id: 'REPORTS',
      label: t('nav.reports'),
      icon: 'fa-chart-column',
      targetView: 'ADMIN_SALES',
      visible: canReports,
    },
    {
      id: 'INVENTORY',
      label: t('nav.inventory'),
      icon: 'fa-boxes-stacked',
      targetView: inventoryView,
      visible: canInventory,
      badge: badges?.lowStock || 0,
    },
    {
      id: 'SETTINGS',
      label: t('nav.settings'),
      icon: 'fa-gear',
      targetView: 'ADMIN_SETTINGS',
      visible: true,
    },
  ];
  const tabs = allTabs.filter((tItem) => tItem.visible);

  if (tabs.length < 2) return null;

  return (
    <nav
      aria-label={t('nav.mobileNavigation')}
      className="fixed bottom-0 left-0 right-0 z-30 md:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
    >
      <div
        className="grid items-center h-16 px-2"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      >
        {tabs.map((tab) => {
          const isActive = activeGroup === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeView(tab.targetView)}
              aria-current={isActive ? 'page' : undefined}
              className="flex flex-col items-center justify-center min-h-[48px] gap-1 cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-xl"
            >
              <span
                className={`relative px-4 py-1 rounded-full transition-colors duration-150 inline-flex items-center justify-center ${
                  isActive
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300'
                    : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white'
                }`}
              >
                <i className={`fas ${tab.icon} text-[15px]`} aria-hidden="true"></i>
                {tab.badge && tab.badge > 0 ? (
                  <span className="absolute -top-1 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                ) : null}
              </span>
              <span
                className={`text-[11px] leading-none whitespace-nowrap ${
                  isActive
                    ? 'font-bold text-amber-900 dark:text-amber-300'
                    : 'font-medium text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
