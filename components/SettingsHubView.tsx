import React, { useState } from 'react';
import { MenuItem, Order, OrganizationProfile, Permission, Role, RoleDefinition, UserProfile } from '../types';
import { exportTenantRecordsCsv } from './SubscriptionGateViews';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsHubViewProps {
  user: UserProfile;
  organizationProfile?: OrganizationProfile | null;
  roleDefinitions: RoleDefinition[];
  menu: MenuItem[];
  orders: Order[];
  onNavigate: (view: string, options?: { inventorySubTab?: 'ACCOUNTS_PAYABLE' | 'STOCK' }) => void;
  onOpenLocation: () => void;
  onOpenHelp: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  demoSimulator?: {
    isActive: boolean;
    onEnter: () => void;
    onExit: () => void;
    onReset: () => void;
  };
}

type LocalModal = 'COMPANY' | 'PRINTER' | 'LANGUAGE' | 'PAYMENTS' | null;

const RECEIPT_PREFS_KEY = 'irsw_receipt_prefs';
const LANGUAGE_PREF_KEY = 'irsw_app_language';

function loadReceiptPrefs(): { paperWidth: '58mm' | '80mm'; showLogo: boolean; footerNote: string } {
  try {
    const raw = localStorage.getItem(RECEIPT_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        paperWidth: parsed.paperWidth === '58mm' ? '58mm' : '80mm',
        showLogo: parsed.showLogo !== false,
        footerNote: typeof parsed.footerNote === 'string' ? parsed.footerNote : 'Thank you for dining with us!',
      };
    }
  } catch {}
  return { paperWidth: '80mm', showLogo: true, footerNote: 'Thank you for dining with us!' };
}

export const SettingsHubView: React.FC<SettingsHubViewProps> = ({
  user,
  organizationProfile,
  roleDefinitions,
  menu,
  orders,
  onNavigate,
  onOpenLocation,
  onOpenHelp,
  onNotify,
  demoSimulator,
}) => {
  const [activeModal, setActiveModal] = useState<LocalModal>(null);
  const [receiptPrefs, setReceiptPrefs] = useState(loadReceiptPrefs);
  const [appLanguage, setAppLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem(LANGUAGE_PREF_KEY) || 'en';
    } catch {
      return 'en';
    }
  });

  const userRoleDef = roleDefinitions.find((r) => r.id === user.role);
  const hasPerm = (p: Permission) => userRoleDef?.permissions.includes(p) || false;
  const isManager = ['owner', 'manager', 'system_admin'].includes(user.role as Role);
  const isOwner = user.role === 'owner' || user.role === 'system_admin';

  const handleSaveReceiptPrefs = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem(RECEIPT_PREFS_KEY, JSON.stringify(receiptPrefs));
      onNotify('Receipt preferences saved.', 'success');
      setActiveModal(null);
    } catch {
      onNotify('Unable to save receipt preferences on this device.', 'error');
    }
  };

  const handleSaveLanguage = (lang: string) => {
    setAppLanguage(lang);
    try {
      localStorage.setItem(LANGUAGE_PREF_KEY, lang);
    } catch {}
    onNotify(lang === 'am' ? 'Language preference set to Amharic (display labels updating gradually).' : 'Language preference set to English.', 'success');
    setActiveModal(null);
  };

  const handleExportBackup = () => {
    if (!isManager) {
      onNotify('Only managers or owners can export workspace data.', 'error');
      return;
    }
    exportTenantRecordsCsv(organizationProfile?.name || 'RestMenu', menu, orders);
    onNotify('CSV backup downloaded.', 'success');
  };

  const rows: Array<{
    id: string;
    title: string;
    subtitle: string;
    icon: string;
    onClick: () => void;
    visible?: boolean;
  }> = [
    {
      id: 'company',
      title: 'Company Settings',
      subtitle: `${organizationProfile?.name || 'Restaurant Workspace'} · ${(organizationProfile?.plan || 'BASIC').toUpperCase()} Plan`,
      icon: 'fa-building',
      onClick: () => setActiveModal('COMPANY'),
    },
    {
      id: 'printer',
      title: 'Printer & Receipt',
      subtitle: `${receiptPrefs.paperWidth} thermal receipt · ${receiptPrefs.showLogo ? 'Logo on' : 'Logo off'}`,
      icon: 'fa-print',
      onClick: () => setActiveModal('PRINTER'),
    },
    {
      id: 'language',
      title: 'App Language',
      subtitle: appLanguage === 'am' ? 'Amharic (አማርኛ)' : 'English',
      icon: 'fa-language',
      onClick: () => setActiveModal('LANGUAGE'),
    },
    {
      id: 'payments',
      title: 'Payment Methods',
      subtitle: 'Chapa · Cash · Telebirr · Card',
      icon: 'fa-wallet',
      onClick: () => setActiveModal('PAYMENTS'),
    },
    {
      id: 'tables',
      title: 'Table Management',
      subtitle: 'Add, edit, and assign dining stations & QR codes',
      icon: 'fa-chair',
      onClick: () => onNavigate('ADMIN_FLOOR'),
      visible: hasPerm(Permission.VIEW_FLOOR_PLAN),
    },
    {
      id: 'location',
      title: 'Location & Map ("Find Us")',
      subtitle: 'Branch coordinates, address & Google Maps link',
      icon: 'fa-location-dot',
      onClick: onOpenLocation,
    },
    {
      id: 'roles',
      title: 'Administration / Roles',
      subtitle: 'Staff accounts, approvals, and access permissions',
      icon: 'fa-user-shield',
      onClick: () => onNavigate(hasPerm(Permission.MANAGE_ROLES) ? 'ADMIN_ROLES' : 'ADMIN_STAFF'),
      visible: hasPerm(Permission.MANAGE_PERSONNEL) || hasPerm(Permission.MANAGE_ROLES),
    },
    {
      id: 'customers',
      title: 'Customer Database',
      subtitle: 'Guest reservations, contact details, and booking history',
      icon: 'fa-address-book',
      onClick: () => onNavigate('ADMIN_RESERVATIONS'),
      visible: hasPerm(Permission.VIEW_RESERVATIONS),
    },
    {
      id: 'expenses',
      title: 'Expense Ledger / AP',
      subtitle: 'Supplier invoices, 3-way matching, and payables',
      icon: 'fa-file-invoice-dollar',
      onClick: () => onNavigate('ADMIN_INVENTORY', { inventorySubTab: 'ACCOUNTS_PAYABLE' }),
      visible: isManager && hasPerm(Permission.VIEW_INVENTORY),
    },
    {
      id: 'backup',
      title: 'Data Backup / Export',
      subtitle: 'Download menu catalogue and order records as CSV',
      icon: 'fa-cloud-arrow-down',
      onClick: handleExportBackup,
      visible: isManager,
    },
    {
      id: 'help',
      title: 'Help & Guide',
      subtitle: 'Workflow guides and quick shortcuts',
      icon: 'fa-circle-question',
      onClick: onOpenHelp,
    },
    {
      id: 'demo-simulator',
      title: demoSimulator?.isActive ? 'Exit Simulator (Back to Live)' : 'Try Demo Simulator',
      subtitle: demoSimulator?.isActive
        ? 'Practice data active — return to your live business session'
        : 'Test workflows safely with sample restaurant data',
      icon: demoSimulator?.isActive ? 'fa-right-from-bracket' : 'fa-flask',
      onClick: () => {
        if (!demoSimulator) return;
        if (demoSimulator.isActive) {
          demoSimulator.onExit();
        } else {
          demoSimulator.onEnter();
        }
      },
      visible: Boolean(demoSimulator),
    },
  ].filter((row) => row.visible !== false);

  return (
    <div className="max-w-3xl mx-auto w-full space-y-5 pb-24 md:pb-8">
      <header className="px-1 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Settings
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage your restaurant workspace, hardware, payments, and team access
          </p>
        </div>
        <PWAInstallButton />
      </header>

      <div className="space-y-2.5">
        {rows.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={row.onClick}
            className="w-full min-h-[64px] px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50/30 dark:hover:bg-slate-800/80 transition-colors flex items-center gap-3.5 text-left cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
              <i className={`fas ${row.icon} text-sm`} aria-hidden="true"></i>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {row.title}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {row.subtitle}
              </p>
            </div>
            <i
              className="fas fa-chevron-right text-xs text-slate-400 group-hover:text-blue-700 dark:group-hover:text-blue-400 shrink-0 transition-colors"
              aria-hidden="true"
            ></i>
          </button>
        ))}
      </div>

      {/* Company Settings Sheet */}
      {activeModal === 'COMPANY' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setActiveModal(null)}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Company Settings</h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <i className="fas fa-times text-xs"></i>
              </button>
            </header>
            <div className="p-5 space-y-3 text-sm">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
                <div className="flex justify-between gap-3">
                  <span className="text-xs text-slate-500">Workspace</span>
                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {organizationProfile?.name || 'Rest_Menu Branch'}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-xs text-slate-500">Plan</span>
                  <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                    {(organizationProfile?.plan || 'BASIC').toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-xs text-slate-500">Currency</span>
                  <span className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">ETB</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-xs text-slate-500">Signed in as</span>
                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {user.name} ({String(user.role).replace(/_/g, ' ')})
                  </span>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal(null);
                    onNavigate('PROFILE');
                  }}
                  className="flex-1 min-h-[40px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Open Profile
                </button>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal(null);
                      onNavigate('ADMIN_BILLING');
                    }}
                    className="flex-1 min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    Manage Subscription
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Printer & Receipt Sheet */}
      {activeModal === 'PRINTER' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setActiveModal(null)}
        >
          <form
            onSubmit={handleSaveReceiptPrefs}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
          >
            <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Printer &amp; Receipt</h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <i className="fas fa-times text-xs"></i>
              </button>
            </header>
            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Paper Width</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['58mm', '80mm'] as const).map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setReceiptPrefs((p) => ({ ...p, paperWidth: size }))}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold border cursor-pointer ${
                        receiptPrefs.paperWidth === size
                          ? 'bg-amber-100 border-amber-300 text-amber-900 dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {size} Thermal
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">Show restaurant logo on receipt</span>
                <input
                  type="checkbox"
                  checked={receiptPrefs.showLogo}
                  onChange={(e) => setReceiptPrefs((p) => ({ ...p, showLogo: e.target.checked }))}
                  className="w-4 h-4 accent-blue-700"
                />
              </label>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Receipt Footer Message</label>
                <input
                  type="text"
                  maxLength={120}
                  value={receiptPrefs.footerNote}
                  onChange={(e) => setReceiptPrefs((p) => ({ ...p, footerNote: e.target.value }))}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex gap-2 justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Language Sheet */}
      {activeModal === 'LANGUAGE' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setActiveModal(null)}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">App Language</h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <i className="fas fa-times text-xs"></i>
              </button>
            </header>
            <div className="p-4 space-y-2">
              {[
                { code: 'en', label: 'English', note: 'Default interface language' },
                { code: 'am', label: 'Amharic (አማርኛ)', note: 'Saved locally on this device' },
              ].map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => handleSaveLanguage(lang.code)}
                  className={`w-full min-h-[52px] px-4 py-2.5 rounded-xl border text-left flex items-center justify-between cursor-pointer ${
                    appLanguage === lang.code
                      ? 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold">{lang.label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{lang.note}</p>
                  </div>
                  {appLanguage === lang.code && <i className="fas fa-check text-xs"></i>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Payment Methods Sheet */}
      {activeModal === 'PAYMENTS' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setActiveModal(null)}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Payment Methods</h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <i className="fas fa-times text-xs"></i>
              </button>
            </header>
            <div className="p-5 space-y-2.5">
              {[
                { name: 'Chapa Online Checkout', desc: 'Telebirr, CBE Birr, cards (ETB)', icon: 'fa-bolt', status: 'Active' },
                { name: 'Cash Drawer Settlement', desc: 'Tracked per shift check-in / out', icon: 'fa-money-bill-wave', status: 'Active' },
                { name: 'Card / Terminal', desc: 'In-person POS card settlement', icon: 'fa-credit-card', status: 'Active' },
                { name: 'Telebirr Direct', desc: 'Reference verified by cashier', icon: 'fa-mobile-screen-button', status: 'Active' },
              ].map((m) => (
                <div
                  key={m.name}
                  className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 flex items-center gap-3"
                >
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                    <i className={`fas ${m.icon} text-xs`}></i>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{m.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{m.desc}</p>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full">
                    {m.status}
                  </span>
                </div>
              ))}
              {isOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal(null);
                    onNavigate('ADMIN_BILLING');
                  }}
                  className="w-full min-h-[40px] mt-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Open Subscription Billing
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
