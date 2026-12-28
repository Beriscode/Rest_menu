import React, { useState } from 'react';
import { MenuItem, Order, OrganizationProfile, Permission, Role, RoleDefinition, UserProfile } from '../types';
import { exportTenantRecordsCsv } from './SubscriptionGateViews';
import { PWAInstallButton } from './PWAInstallButton';
import { useLanguage } from '../contexts/LanguageContext';
import { SupportedLanguage, TRANSLATIONS } from '../src/locales';
import { CHAPA_ENABLED } from '../lib/featureFlags';
import { DisplayScaleControl, useDisplayScale } from '../contexts/DisplayScaleContext';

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
  const { language, setLanguage, languages, t } = useLanguage();
  const { scale } = useDisplayScale();
  const [activeModal, setActiveModal] = useState<LocalModal>(null);
  const [receiptPrefs, setReceiptPrefs] = useState(loadReceiptPrefs);

  const activeLangMeta = languages.find((l) => l.code === language) || languages[0];
  const userRoleDef = roleDefinitions.find((r) => r.id === user.role);
  const hasPerm = (p: Permission) => userRoleDef?.permissions.includes(p) || false;
  const isManager = ['owner', 'manager', 'system_admin'].includes(user.role as Role);
  const isOwner = user.role === 'owner';
  const isSystemAdmin = user.role === 'system_admin';

  const handleSaveReceiptPrefs = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem(RECEIPT_PREFS_KEY, JSON.stringify(receiptPrefs));
      onNotify(t('settings.receiptPrefsSaved'), 'success');
      setActiveModal(null);
    } catch {
      onNotify(t('settings.receiptPrefsError'), 'error');
    }
  };

  const handleSaveLanguage = (lang: SupportedLanguage) => {
    setLanguage(lang);
    const nextToast = TRANSLATIONS[lang]?.settings.languageUpdatedToast || t('settings.languageUpdatedToast');
    onNotify(nextToast, 'success');
    setActiveModal(null);
  };

  const handleExportBackup = () => {
    if (!isManager) {
      onNotify(t('settings.backupManagerOnly'), 'error');
      return;
    }
    exportTenantRecordsCsv(organizationProfile?.name || 'RestMenu', menu, orders);
    onNotify(t('settings.backupDownloaded'), 'success');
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
      title: t('settings.company'),
      subtitle: `${organizationProfile?.name || 'Restaurant Workspace'} · ${(organizationProfile?.plan || 'BASIC').toUpperCase()} ${t('settings.plan')}`,
      icon: 'fa-building',
      onClick: () => setActiveModal('COMPANY'),
    },
    {
      id: 'printer',
      title: t('settings.printer'),
      subtitle: `${receiptPrefs.paperWidth} ${t('settings.thermalSuffix')} · ${receiptPrefs.showLogo ? t('settings.logoOn') : t('settings.logoOff')}`,
      icon: 'fa-print',
      onClick: () => setActiveModal('PRINTER'),
    },
    {
      id: 'language',
      title: t('settings.language'),
      subtitle: `${activeLangMeta.name} (${activeLangMeta.nativeName})${activeLangMeta.dir === 'rtl' ? ' · RTL' : ''}`,
      icon: 'fa-language',
      onClick: () => setActiveModal('LANGUAGE'),
    },
    {
      id: 'payments',
      title: t('settings.payments'),
      subtitle: t('settings.paymentsSubtitle'),
      icon: 'fa-wallet',
      onClick: () => setActiveModal('PAYMENTS'),
    },
    {
      id: 'subscription-bundles',
      title: 'Subscription & Bundles',
      subtitle: 'Current plan, usage limits, trial countdown & manual upgrade request',
      icon: 'fa-layer-group',
      onClick: () => onNavigate('ADMIN_BILLING'),
      visible: isOwner,
    },
    {
      id: 'subscriber-approvals',
      title: 'Subscriber Approvals',
      subtitle: 'Review pending manual upgrade requests & activate tenant bundles',
      icon: 'fa-badge-check',
      onClick: () => onNavigate('ADMIN_SUBSCRIBER_APPROVALS'),
      visible: isSystemAdmin,
    },
    {
      id: 'tables',
      title: t('settings.tables'),
      subtitle: t('settings.tablesSubtitle'),
      icon: 'fa-chair',
      onClick: () => onNavigate('ADMIN_FLOOR'),
      visible: hasPerm(Permission.VIEW_FLOOR_PLAN),
    },
    {
      id: 'location',
      title: t('settings.location'),
      subtitle: t('settings.locationSubtitle'),
      icon: 'fa-location-dot',
      onClick: onOpenLocation,
    },
    {
      id: 'roles',
      title: t('settings.roles'),
      subtitle: t('settings.rolesSubtitle'),
      icon: 'fa-user-shield',
      onClick: () => onNavigate(hasPerm(Permission.MANAGE_ROLES) ? 'ADMIN_ROLES' : 'ADMIN_STAFF'),
      visible: hasPerm(Permission.MANAGE_PERSONNEL) || hasPerm(Permission.MANAGE_ROLES),
    },
    {
      id: 'customers',
      title: t('settings.customers'),
      subtitle: t('settings.customersSubtitle'),
      icon: 'fa-address-book',
      onClick: () => onNavigate('ADMIN_RESERVATIONS'),
      visible: hasPerm(Permission.VIEW_RESERVATIONS),
    },
    {
      id: 'expenses',
      title: t('settings.expenses'),
      subtitle: t('settings.expensesSubtitle'),
      icon: 'fa-file-invoice-dollar',
      onClick: () => onNavigate('ADMIN_INVENTORY', { inventorySubTab: 'ACCOUNTS_PAYABLE' }),
      visible: isManager && hasPerm(Permission.VIEW_INVENTORY),
    },
    {
      id: 'backup',
      title: t('settings.backup'),
      subtitle: t('settings.backupSubtitle'),
      icon: 'fa-cloud-arrow-down',
      onClick: handleExportBackup,
      visible: isManager,
    },
    {
      id: 'help',
      title: t('settings.help'),
      subtitle: t('settings.helpSubtitle'),
      icon: 'fa-circle-question',
      onClick: onOpenHelp,
    },
    {
      id: 'demo-simulator',
      title: demoSimulator?.isActive ? t('simulator.exitSimulatorFull') : t('simulator.tryDemoSimulator'),
      subtitle: demoSimulator?.isActive ? t('settings.demoSubActive') : t('settings.demoSubInactive'),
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
            {t('settings.title')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t('settings.subtitle')}
          </p>
        </div>
        <PWAInstallButton />
      </header>

      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
            <i className="fas fa-text-height text-sm" aria-hidden="true"></i>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Display Zoom / Text Size</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current: {scale}% · Native pinch-to-zoom is enabled on all screens.
            </p>
          </div>
        </div>
        <DisplayScaleControl />
      </div>

      <div className="space-y-2.5">
        {rows.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={row.onClick}
            className="w-full min-h-[64px] px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50/30 dark:hover:bg-slate-800/80 transition-colors flex items-center gap-3.5 text-start cursor-pointer group"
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
              className="fas fa-chevron-right text-xs text-slate-400 group-hover:text-blue-700 dark:group-hover:text-blue-400 shrink-0 transition-colors rtl:rotate-180"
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
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t('settings.company')}</h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label={t('common.close')}
              >
                <i className="fas fa-times text-xs"></i>
              </button>
            </header>
            <div className="p-5 space-y-3 text-sm">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
                <div className="flex justify-between gap-3">
                  <span className="text-xs text-slate-500">{t('settings.workspace')}</span>
                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {organizationProfile?.name || 'Rest_Menu Branch'}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-xs text-slate-500">{t('settings.plan')}</span>
                  <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                    {(organizationProfile?.plan || 'BASIC').toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-xs text-slate-500">{t('common.currency')}</span>
                  <span className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">ETB</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-xs text-slate-500">{t('settings.signedInAs')}</span>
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
                  {t('settings.openProfile')}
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
                    {t('settings.manageSubscription')}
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
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t('settings.printer')}</h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label={t('common.close')}
              >
                <i className="fas fa-times text-xs"></i>
              </button>
            </header>
            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('settings.paperWidth')}</label>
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
                      {size} {t('settings.thermalSuffix')}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">{t('settings.showLogoOnReceipt')}</span>
                <input
                  type="checkbox"
                  checked={receiptPrefs.showLogo}
                  onChange={(e) => setReceiptPrefs((p) => ({ ...p, showLogo: e.target.checked }))}
                  className="w-4 h-4 accent-blue-700"
                />
              </label>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('settings.receiptFooterMessage')}</label>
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
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {t('common.save')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Language Sheet (7 Languages + RTL support) */}
      {activeModal === 'LANGUAGE' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setActiveModal(null)}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-sm max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <header className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{t('settings.language')}</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  {t('settings.selectLanguageDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
                aria-label={t('common.close')}
              >
                <i className="fas fa-times text-xs"></i>
              </button>
            </header>
            <div className="p-4 space-y-2 flex-1 min-h-0 overflow-y-auto">
              {languages.map((lang) => {
                const isSelected = language === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => handleSaveLanguage(lang.code)}
                    aria-pressed={isSelected}
                    className={`w-full min-h-[52px] px-4 py-2.5 rounded-xl border text-start flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold flex items-center gap-2">
                        <span>{lang.nativeName}</span>
                        {lang.nativeName !== lang.name && (
                          <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                            {lang.name}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {lang.note}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {lang.dir === 'rtl' && (
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                          RTL
                        </span>
                      )}
                      {isSelected && <i className="fas fa-check text-xs"></i>}
                    </div>
                  </button>
                );
              })}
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
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t('settings.payments')}</h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label={t('common.close')}
              >
                <i className="fas fa-times text-xs"></i>
              </button>
            </header>
            <div className="p-5 space-y-2.5">
              {[
                { name: t('settings.chapaTitle'), desc: CHAPA_ENABLED ? t('settings.chapaDesc') : 'Online checkout disabled (Coming soon)', icon: 'fa-bolt', status: CHAPA_ENABLED ? t('common.active') : 'Coming soon', active: CHAPA_ENABLED },
                { name: t('settings.cashTitle'), desc: t('settings.cashDesc'), icon: 'fa-money-bill-wave', status: t('common.active'), active: true },
                { name: t('settings.cardTitle'), desc: t('settings.cardDesc'), icon: 'fa-credit-card', status: t('common.active'), active: true },
                { name: t('settings.telebirrTitle'), desc: CHAPA_ENABLED ? t('settings.telebirrDesc') : 'Online wallet disabled (Coming soon)', icon: 'fa-mobile-screen-button', status: CHAPA_ENABLED ? t('common.active') : 'Coming soon', active: CHAPA_ENABLED },
              ].map((m) => (
                <div
                  key={m.name}
                  className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 flex items-center justify-between flex-wrap gap-3"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                      <i className={`fas ${m.icon} text-xs`}></i>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{m.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{m.desc}</p>
                    </div>
                  </div>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                    m.active
                      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60'
                      : 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60'
                  }`}>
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
                  {t('settings.openSubscriptionBilling')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
