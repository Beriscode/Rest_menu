import React, { useEffect, useMemo, useState } from 'react';
import { Role } from '../types';
import { APP_CONTACT_EMAIL } from './AppFooter';
import { useLanguage } from '../contexts/LanguageContext';
import type { TranslationSchema } from '../src/locales/types';

interface HelpGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  userRole?: Role | string | null;
  contactEmail?: string;
}

type GuideRole = 'system_admin' | 'owner' | 'manager' | 'supervisor' | 'cashier' | 'waiter' | 'kitchen' | 'guest';

type FaqSectionId = 'system_admin' | 'owner' | 'staff' | 'guest' | 'general';

type GuideSectionKey = keyof TranslationSchema['help']['sections'];
type GuideItemKey = keyof TranslationSchema['help']['guides'];
type FaqItemKey = keyof TranslationSchema['help']['faqs'];

interface GuideItem {
  id: string;
  key: GuideItemKey;
  sectionKey: GuideSectionKey;
  icon: string;
  roles: GuideRole[];
  comingSoon?: boolean;
}

interface GeneralFaqItem {
  id: string;
  key: FaqItemKey;
  keywords: string[];
}

interface RoleFaqItem {
  id: string;
  section: FaqSectionId;
  question: string;
  answer: string[];
  keywords: string[];
}

interface FaqSectionMeta {
  id: FaqSectionId;
  label: string;
  icon: string;
  badgeClass: string;
}

const ALL_STAFF_ROLES: GuideRole[] = ['system_admin', 'owner', 'manager', 'supervisor', 'cashier', 'waiter', 'kitchen'];
const ALL_ROLES: GuideRole[] = [...ALL_STAFF_ROLES, 'guest'];

const ROLE_BADGE_STYLES: Record<GuideRole, string> = {
  system_admin: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-800',
  owner: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800',
  manager: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800',
  supervisor: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800',
  cashier: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  waiter: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800',
  kitchen: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-800',
  guest: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
};

const FAQ_SECTIONS: FaqSectionMeta[] = [
  {
    id: 'system_admin',
    label: 'System Admin',
    icon: 'fa-user-shield',
    badgeClass: ROLE_BADGE_STYLES.system_admin,
  },
  {
    id: 'owner',
    label: 'Owner',
    icon: 'fa-crown',
    badgeClass: ROLE_BADGE_STYLES.owner,
  },
  {
    id: 'staff',
    label: 'Staff (Waiter / Kitchen / Manager)',
    icon: 'fa-id-badge',
    badgeClass: ROLE_BADGE_STYLES.waiter,
  },
  {
    id: 'guest',
    label: 'Guest',
    icon: 'fa-qrcode',
    badgeClass: ROLE_BADGE_STYLES.guest,
  },
  {
    id: 'general',
    label: 'General & Troubleshooting',
    icon: 'fa-screwdriver-wrench',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
  },
];

const GUIDE_ITEMS: GuideItem[] = [
  { id: 'guest-menu', key: 'guestMenu', sectionKey: 'operations', icon: 'fa-utensils', roles: ALL_ROLES },
  { id: 'pos-terminal', key: 'posTerminal', sectionKey: 'operations', icon: 'fa-desktop', roles: ['owner', 'manager', 'supervisor', 'cashier', 'waiter'] },
  { id: 'kds', key: 'kds', sectionKey: 'operations', icon: 'fa-fire', roles: ['owner', 'manager', 'supervisor', 'kitchen'] },
  { id: 'floor-map', key: 'floorMap', sectionKey: 'governance', icon: 'fa-layer-group', roles: ['system_admin', 'owner', 'manager', 'supervisor', 'waiter'] },
  { id: 'reservations', key: 'reservations', sectionKey: 'governance', icon: 'fa-calendar-check', roles: ['system_admin', 'owner', 'manager', 'supervisor'] },
  { id: 'catalogue', key: 'catalogue', sectionKey: 'governance', icon: 'fa-book-open', roles: ['system_admin', 'owner', 'manager'] },
  { id: 'qr-tools', key: 'qrTools', sectionKey: 'utilitiesAccount', icon: 'fa-qrcode', roles: ALL_ROLES },
  { id: 'inventory', key: 'inventory', sectionKey: 'inventoryProcurement', icon: 'fa-boxes-stacked', roles: ['system_admin', 'owner', 'manager', 'supervisor'] },
  { id: 'reconciliation', key: 'reconciliation', sectionKey: 'inventoryProcurement', icon: 'fa-scale-balanced', roles: ['system_admin', 'owner', 'manager'] },
  { id: 'procurement-intel', key: 'procurementIntel', sectionKey: 'inventoryProcurement', icon: 'fa-chart-line', roles: ['owner', 'manager'] },
  { id: 'goods-receiving', key: 'goodsReceiving', sectionKey: 'inventoryProcurement', icon: 'fa-truck-loading', roles: ['owner', 'manager'] },
  { id: 'suppliers', key: 'suppliers', sectionKey: 'inventoryProcurement', icon: 'fa-building-user', roles: ['owner', 'manager'] },
  { id: 'purchase-orders', key: 'purchaseOrders', sectionKey: 'inventoryProcurement', icon: 'fa-file-invoice', roles: ['owner', 'manager'] },
  { id: 'accounts-payable', key: 'accountsPayable', sectionKey: 'inventoryProcurement', icon: 'fa-file-invoice-dollar', roles: ['owner', 'manager'] },
  { id: 'task-board', key: 'taskBoard', sectionKey: 'governance', icon: 'fa-list-check', roles: ['owner', 'manager', 'supervisor'] },
  { id: 'staff-settings', key: 'staffSettings', sectionKey: 'governance', icon: 'fa-users-gear', roles: ['system_admin', 'owner', 'manager'] },
  { id: 'account-utils', key: 'accountUtils', sectionKey: 'utilitiesAccount', icon: 'fa-user-gear', roles: ALL_ROLES },
];

const ROLE_FAQ_ITEMS: RoleFaqItem[] = [
  // System Admin
  {
    id: 'sysadmin-phase1-onboarding',
    section: 'system_admin',
    question: 'How does Phase 1 onboarding work without Cloud Functions?',
    answer: [
      'Live workspaces start completely clean with zero automatic demo seeding. Tenant, branch, and staff records are created directly against Firestore without requiring Cloud Functions.',
      'To test features safely with sample restaurants, use the in-memory Demo Simulator instead — it never writes to live Firestore collections (organizations, users, memberships, staff, branches, orders, inventory).',
    ],
    keywords: ['system admin', 'phase 1', 'onboarding', 'cloud functions', 'zero seed', 'firestore'],
  },
  {
    id: 'sysadmin-local-session-support',
    section: 'system_admin',
    question: 'How does Read-Only Support Access work when logSupportAccess is not deployed?',
    answer: [
      'When the logSupportAccess Cloud Function or server logging route is unavailable in Phase 1, Read-Only Support Access automatically falls back to LOCAL_SESSION logging so platform admins are not hard-blocked from inspecting a tenant.',
      'Support access remains strictly read-only on tenant operational records, and explicit authentication, permission, or validation failures still block entry.',
    ],
    keywords: ['support access', 'read-only', 'local_session', 'logsupportaccess', 'cloud functions', 'fallback'],
  },
  {
    id: 'sysadmin-approve-tenants',
    section: 'system_admin',
    question: 'How do I approve and activate real tenants in Firestore?',
    answer: [
      'Verify the tenant record exists at organizations/{orgId} with ACTIVE status, the owner profile exists at users/{uid}, and their active membership document exists at memberships/{orgId}_{uid} with role "owner" and status "ACTIVE".',
      'Owners manage their own branches, staff records, and menu catalog once activated; System Admins remain read-only inside tenant operational screens.',
    ],
    keywords: ['approve', 'activate', 'tenant', 'organizations', 'users', 'memberships', 'owner'],
  },

  // Owner
  {
    id: 'owner-zero-seed-start',
    section: 'owner',
    question: 'Why is my new live workspace empty, and where do I start?',
    answer: [
      'Phase 1 live mode disables automatic demo seeding so your business never starts with fake restaurants, orders, staff, or inventory.',
      'When your catalog is empty, open Menu Catalog (to create categories and dishes) and Workspace Settings (to configure branches, tables, and roles). Use the Demo Simulator button if you want to practice first with isolated in-memory sample data.',
    ],
    keywords: ['empty', 'zero seed', 'clean', 'menu catalog', 'workspace settings', 'start', 'demo'],
  },
  {
    id: 'owner-branches-before-staff',
    section: 'owner',
    question: 'Why should I create branches before assigning staff?',
    answer: [
      'Staff access is scoped using assignedBranchIds on each staff profile. Creating your branches first ensures every invited Waiter, Kitchen, Cashier, Supervisor, or Manager can be linked to the right branch right away.',
      'Owners can view and manage records across all branches in their organization.',
    ],
    keywords: ['branch', 'branches', 'assignedbranchids', 'staff', 'assign', 'scope'],
  },
  {
    id: 'owner-guest-visibility',
    section: 'owner',
    question: 'How do I make menu items appear live on the Guest Menu?',
    answer: [
      'In Menu Catalog, make sure each dish you want diners to see has BOTH visible_to_guest enabled AND status set to AVAILABLE.',
      'Items marked unavailable or hidden remain visible to staff in POS/Catalog for management, while guests only see available, guest-visible items.',
    ],
    keywords: ['visible_to_guest', 'available', 'guest menu', 'hidden', 'missing', 'publish', 'live'],
  },
  {
    id: 'owner-preview-guest-incognito',
    section: 'owner',
    question: 'How do I preview the Guest Menu safely without signing out?',
    answer: [
      'Open an Incognito / Private browser window and visit your app URL with ?org=<yourOrgId> (for example, ?org=YourOrgId) so your owner session stays signed in.',
      'Choose Guest on the welcome screen to see exactly what diners see, including the vertical menu cards and automatic selection of the first category with available guest items.',
    ],
    keywords: ['preview', 'incognito', 'private', 'sign out', 'org', 'guest mode', 'url'],
  },

  // Staff (Waiter / Kitchen / Manager)
  {
    id: 'staff-branch-signin',
    section: 'staff',
    question: 'How do I sign in to my assigned branch?',
    answer: [
      'Sign in with the account registered under your organization. Your active role and branch assignment (assignedBranchIds) load automatically from your workspace profile.',
      'If your assigned branch is missing or you see no branch data, ask your Owner to verify your branch assignment in Personnel / Workspace Settings.',
    ],
    keywords: ['staff', 'sign in', 'branch', 'assigned', 'waiter', 'kitchen', 'manager'],
  },
  {
    id: 'staff-tabs-navigation',
    section: 'staff',
    question: 'Which tabs do Waiter, Kitchen, and Manager roles use?',
    answer: [
      'Waiters & Cashiers use the POS Terminal tab (Basket, Approve guest orders, Settle payments, Serve ready items) and Floor Map for tables.',
      'Kitchen staff use the Kitchen (KDS) tab to monitor Pending, Preparing, and Ready tickets in real time.',
      'Managers & Supervisors additionally access Inventory, Reservations, Task Board, and operational reports based on their role permissions.',
    ],
    keywords: ['pos', 'kds', 'inventory', 'tabs', 'waiter', 'kitchen', 'manager', 'navigate'],
  },
  {
    id: 'staff-branch-permissions',
    section: 'staff',
    question: 'Why are certain buttons hidden or scoped to my branch?',
    answer: [
      'Permissions are enforced by both role and branch scope (assignedBranchIds) so staff only see orders, tables, and stock actions relevant to their assigned duty station.',
      'Master-data and destructive actions — such as deleting reservations, editing inventory master records, or managing billing — are restricted to Owner or Manager roles.',
    ],
    keywords: ['permission', 'branch scoped', 'hidden', 'disabled', 'rbac', 'restricted', 'role'],
  },

  // Guest
  {
    id: 'guest-qr-code-entry',
    section: 'guest',
    question: 'How do dining guests open the menu (do they need to type a URL)?',
    answer: [
      'No — dining guests simply scan the QR code printed on their table (?org=<orgId>&table=<tableId>) using their phone camera or the in-app QR Scanner.',
      'The QR link opens the restaurant’s menu already linked to their table without needing to type URLs manually or create an email/password account.',
    ],
    keywords: ['qr', 'scan', 'table', 'url', 'guest', 'org', 'login', 'camera'],
  },
  {
    id: 'guest-category-autoselect',
    section: 'guest',
    question: 'Why did the menu automatically jump to a specific category when it opened?',
    answer: [
      'On initial Guest Menu load, if the first category (for example, Starters) has zero available guest items, the menu automatically selects the first category that does have available dishes (for example, Mains).',
      'You can tap any category pill at the top or use the search bar to browse other categories at any time.',
    ],
    keywords: ['category', 'auto-select', 'starters', 'mains', 'empty', 'available', 'guest menu'],
  },
  {
    id: 'guest-basket-place-order',
    section: 'guest',
    question: 'How do I add dishes to my basket and place an order?',
    answer: [
      'Tap the + Add button on any dish card to choose options/notes and add it to your basket. Tap the dish card itself to expand its full description.',
      'Open My Order (or the basket rail on desktop), review quantities and notes, and tap Place Order (Pay After). Your order goes to staff for approval and then straight to the Kitchen queue, while the Status tab shows live progress.',
    ],
    keywords: ['add', 'basket', 'cart', 'place order', 'status', 'pay after', 'guest'],
  },
];

const GENERAL_FAQ_ITEMS: GeneralFaqItem[] = [
  { id: 'stock-audit', key: 'stockAudit', keywords: ['stock', 'adjustment', '+10', '+50', 'manual', 'edit', 'audit', 'trail', 'inventory', 'restock', 'destock', 'log', 'immutable'] },
  { id: 'cache-refresh', key: 'cacheRefresh', keywords: ['update', 'old', 'cache', 'stale', 'refresh', 'hard refresh', 'incognito', 'deploy', 'version', 'reload'] },
  { id: 'camera-qr-troubleshoot', key: 'cameraQrTroubleshoot', keywords: ['camera', 'permission', 'blocked', 'denied', 'qr', 'scanner', 'upload', 'file', 'png', 'jpg', 'fallback', 'https', 'retry'] },
];

function normalizeRole(role?: Role | string | null): GuideRole {
  const value = String(role || '').toLowerCase();
  if (value === 'system_admin' || value === 'super_admin') return 'system_admin';
  if (value === 'owner' || value === 'tenant_admin') return 'owner';
  if (value === 'manager') return 'manager';
  if (value === 'supervisor') return 'supervisor';
  if (value === 'cashier') return 'cashier';
  if (value === 'waiter') return 'waiter';
  if (value === 'kitchen') return 'kitchen';
  return 'guest';
}

function getDefaultFaqSection(role: GuideRole): FaqSectionId | 'ALL' {
  if (role === 'system_admin') return 'system_admin';
  if (role === 'owner') return 'owner';
  if (role === 'guest') return 'guest';
  return 'staff';
}

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({
  isOpen,
  onClose,
  userRole,
  contactEmail = APP_CONTACT_EMAIL,
}) => {
  const { dict, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'GUIDE' | 'FAQ'>('GUIDE');
  const [roleFilter, setRoleFilter] = useState<'MY_ROLE' | 'ALL'>('MY_ROLE');
  const [faqSectionFilter, setFaqSectionFilter] = useState<FaqSectionId | 'ALL'>('ALL');
  const [guideSearch, setGuideSearch] = useState('');
  const [faqSearch, setFaqSearch] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(ROLE_FAQ_ITEMS[0].id);

  const normalizedRole = useMemo(() => normalizeRole(userRole), [userRole]);
  const rawRoleLabel = userRole ? String(userRole).replace(/_/g, ' ') : 'guest';

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const localizedGuideItems = useMemo(() => {
    return GUIDE_ITEMS.map((item) => {
      const tr = dict.help.guides[item.key];
      const sectionLabel = dict.help.sections[item.sectionKey];
      return {
        ...item,
        section: sectionLabel,
        label: tr.label,
        summary: tr.summary,
        actions: tr.actions,
      };
    });
  }, [dict]);

  const allFaqs = useMemo<RoleFaqItem[]>(() => {
    const generalItems: RoleFaqItem[] = GENERAL_FAQ_ITEMS.map((faq) => {
      const tr = dict.help.faqs[faq.key];
      return {
        id: faq.id,
        section: 'general',
        question: tr.question,
        answer: tr.answer,
        keywords: faq.keywords,
      };
    });
    return [...ROLE_FAQ_ITEMS, ...generalItems];
  }, [dict]);

  const filteredGuideItems = useMemo(() => {
    const q = guideSearch.trim().toLowerCase();
    return localizedGuideItems.filter((item) => {
      const matchesRole = roleFilter === 'ALL' || item.roles.includes(normalizedRole);
      if (!matchesRole) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.actions.some((a) => a.toLowerCase().includes(q)) ||
        (item.comingSoon && dict.help.previewComingSoon.toLowerCase().includes(q))
      );
    });
  }, [localizedGuideItems, roleFilter, normalizedRole, guideSearch, dict.help.previewComingSoon]);

  const groupedGuideItems = useMemo(() => {
    const order: GuideSectionKey[] = [
      'operations',
      'governance',
      'inventoryProcurement',
      'utilitiesAccount',
    ];
    const groups: Array<{ sectionKey: GuideSectionKey; section: string; items: typeof localizedGuideItems }> = [];
    for (const sectionKey of order) {
      const items = filteredGuideItems.filter((item) => item.sectionKey === sectionKey);
      if (items.length > 0) {
        groups.push({ sectionKey, section: dict.help.sections[sectionKey], items });
      }
    }
    return groups;
  }, [filteredGuideItems, dict.help.sections]);

  const filteredFaqSections = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return FAQ_SECTIONS
      .filter((sec) => faqSectionFilter === 'ALL' || sec.id === faqSectionFilter)
      .map((sec) => {
        const items = allFaqs.filter((faq) => {
          if (faq.section !== sec.id) return false;
          if (!q) return true;
          return (
            sec.label.toLowerCase().includes(q) ||
            faq.question.toLowerCase().includes(q) ||
            faq.answer.some((p) => p.toLowerCase().includes(q)) ||
            faq.keywords.some((k) => k.toLowerCase().includes(q))
          );
        });
        return { ...sec, items };
      })
      .filter((sec) => sec.items.length > 0);
  }, [allFaqs, faqSearch, faqSectionFilter]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[700] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-guide-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88dvh] flex flex-col rounded-2xl bg-white dark:bg-[#0f1b15] border border-border shadow-2xl overflow-hidden text-slate-900 dark:text-[#f0f5f1]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-border bg-slate-50/80 dark:bg-[#0b1611] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-600/10 dark:bg-[#84cc16]/15 border border-brand-600/20 dark:border-[#84cc16]/30 text-brand-700 dark:text-[#bef264] flex items-center justify-center shrink-0">
              <i className="fas fa-circle-question text-base" aria-hidden="true"></i>
            </div>
            <div className="min-w-0">
              <h2 id="help-guide-modal-title" className="text-sm sm:text-base font-bold tracking-tight truncate">
                {dict.help.title}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{dict.help.roleLabel}</span>
                <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase leading-none ${ROLE_BADGE_STYLES[normalizedRole]}`}>
                  {rawRoleLabel}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={dict.help.closeGuide}
            className="h-8 w-8 rounded-lg border border-border bg-white dark:bg-[#16251d] hover:bg-slate-100 dark:hover:bg-[#1f3328] text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <i className="fas fa-times text-xs" aria-hidden="true"></i>
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-2 border-b border-border bg-white dark:bg-[#0f1b15] flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-[#16251d] border border-border">
            <button
              type="button"
              onClick={() => setActiveTab('GUIDE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'GUIDE'
                  ? 'bg-brand-600 text-white dark:bg-[#84cc16] dark:text-[#0a140d] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <i className="fas fa-compass text-[11px]" aria-hidden="true"></i>
              <span>{dict.help.tabGuide}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('FAQ')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'FAQ'
                  ? 'bg-brand-600 text-white dark:bg-[#84cc16] dark:text-[#0a140d] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <i className="fas fa-magnifying-glass text-[11px]" aria-hidden="true"></i>
              <span>{dict.help.tabFaq}</span>
            </button>
          </div>

          {activeTab === 'GUIDE' && (
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#16251d] p-0.5 border border-border text-[11px]">
              <button
                type="button"
                onClick={() => setRoleFilter('MY_ROLE')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  roleFilter === 'MY_ROLE'
                    ? 'bg-white dark:bg-[#233a2e] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {dict.help.myRole}
              </button>
              <button
                type="button"
                onClick={() => setRoleFilter('ALL')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  roleFilter === 'ALL'
                    ? 'bg-white dark:bg-[#233a2e] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {dict.help.allRoles}
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scrollbar">
          {activeTab === 'GUIDE' ? (
            <>
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50 text-[11px] text-amber-950 dark:text-amber-100 flex items-start gap-2.5 leading-relaxed">
                <i className="fas fa-circle-info text-amber-600 dark:text-amber-300 mt-0.5 shrink-0" aria-hidden="true"></i>
                <span>
                  <span className="font-bold">Phase 1 Live Mode:</span> Real workspaces start clean with zero auto-seeding and no Cloud Functions required. Use the isolated, in-memory <span className="font-semibold">Demo Simulator</span> whenever you want to practice without writing to live Firestore.
                </span>
              </div>

              <div className="relative">
                <i className="fas fa-search text-xs text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"></i>
                <input
                  type="text"
                  value={guideSearch}
                  onChange={(e) => setGuideSearch(e.target.value)}
                  placeholder={dict.help.filterPlaceholder}
                  className="w-full h-9 ps-9 pe-8 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                />
                {guideSearch && (
                  <button
                    type="button"
                    onClick={() => setGuideSearch('')}
                    aria-label={dict.help.clearFilter}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <i className="fas fa-times text-xs"></i>
                  </button>
                )}
              </div>

              {groupedGuideItems.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-border bg-slate-50/50 dark:bg-[#13211a]/40 space-y-2">
                  <i className="fas fa-compass text-2xl text-slate-400" aria-hidden="true"></i>
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{dict.help.noMatchTitle}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{dict.help.noMatchDesc}</p>
                </div>
              ) : (
                groupedGuideItems.map((group) => (
                  <section key={group.sectionKey} className="space-y-2.5">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-0.5">
                      {group.section}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {group.items.map((item) => (
                        <article
                          key={item.id}
                          className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                            item.comingSoon
                              ? 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50/40 dark:bg-amber-950/15'
                              : 'border-border bg-slate-50/60 dark:bg-[#13211a]/70'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-7 h-7 rounded-lg bg-white dark:bg-[#1a2c23] border border-border flex items-center justify-center text-brand-700 dark:text-[#bef264] shrink-0">
                                <i className={`fas ${item.icon} text-xs`} aria-hidden="true"></i>
                              </span>
                              <h4 className="text-[13px] font-bold text-slate-900 dark:text-white leading-tight truncate">
                                {item.label}
                              </h4>
                            </div>
                            {item.comingSoon && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700 text-[9px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0">
                                {dict.help.previewComingSoon}
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {item.summary}
                          </p>

                          <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                            {item.actions.map((action, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <i className="fas fa-angle-right rtl:rotate-180 text-[10px] mt-0.5 text-brand-600 dark:text-[#84cc16] shrink-0" aria-hidden="true"></i>
                                <span>{action}</span>
                              </li>
                            ))}
                          </ul>

                          <div className="pt-1 flex flex-wrap gap-1">
                            {item.roles.map((r) => (
                              <span
                                key={r}
                                className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase leading-none ${
                                  r === normalizedRole
                                    ? ROLE_BADGE_STYLES[r]
                                    : 'bg-white/70 text-slate-500 border-slate-200 dark:bg-[#0f1b15] dark:text-slate-400 dark:border-slate-700'
                                }`}
                              >
                                {r}
                              </span>
                            ))}
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                ))
              )}
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFaqSectionFilter('ALL')}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors cursor-pointer ${
                    faqSectionFilter === 'ALL'
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-[#84cc16] dark:text-[#0a140d] dark:border-[#84cc16]'
                      : 'bg-white dark:bg-[#16251d] text-slate-600 dark:text-slate-300 border-border hover:border-slate-400'
                  }`}
                >
                  All Sections
                </button>
                {FAQ_SECTIONS.map((sec) => {
                  const isActive = faqSectionFilter === sec.id;
                  const isUsersSection = sec.id === getDefaultFaqSection(normalizedRole);
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setFaqSectionFilter(sec.id)}
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isActive
                          ? sec.badgeClass
                          : 'bg-white dark:bg-[#16251d] text-slate-600 dark:text-slate-300 border-border hover:border-slate-400'
                      }`}
                    >
                      <i className={`fas ${sec.icon} text-[10px]`} aria-hidden="true"></i>
                      <span>{sec.id === 'staff' ? 'Staff' : sec.id === 'general' ? 'General' : sec.label}</span>
                      {isUsersSection && !isActive && (
                        <span className="w-1.5 h-1.5 rounded-full bg-brand-600 dark:bg-[#84cc16]" aria-hidden="true"></span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <i className="fas fa-search text-xs text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"></i>
                <input
                  type="text"
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  placeholder={dict.help.faqSearchPlaceholder}
                  className="w-full h-10 ps-9 pe-8 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                />
                {faqSearch && (
                  <button
                    type="button"
                    onClick={() => setFaqSearch('')}
                    aria-label={dict.help.clearFilter}
                    className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <i className="fas fa-times text-xs"></i>
                  </button>
                )}
              </div>

              {filteredFaqSections.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-border bg-slate-50/50 dark:bg-[#13211a]/40 space-y-2">
                  <i className="fas fa-circle-question text-2xl text-slate-400" aria-hidden="true"></i>
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{dict.help.noFaqTitle} “{faqSearch}”</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{dict.help.noFaqDesc}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredFaqSections.map((section) => (
                    <section key={section.id} className="space-y-2">
                      <div className="flex items-center gap-2 px-0.5">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 ${section.badgeClass}`}>
                          <i className={`fas ${section.icon} text-[10px]`} aria-hidden="true"></i>
                          <span>{section.label}</span>
                        </span>
                      </div>
                      <div className="space-y-2">
                        {section.items.map((faq) => {
                          const isExpanded = openFaqId === faq.id || faqSearch.trim().length > 0;
                          return (
                            <div
                              key={faq.id}
                              className="rounded-xl border border-border bg-slate-50/60 dark:bg-[#13211a]/70 overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => setOpenFaqId(openFaqId === faq.id ? null : faq.id)}
                                aria-expanded={isExpanded}
                                className="w-full px-4 py-3 text-start flex items-center justify-between gap-3 hover:bg-slate-100/80 dark:hover:bg-[#192b22] transition-colors cursor-pointer"
                              >
                                <span className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white leading-snug">
                                  {faq.question}
                                </span>
                                <i
                                  className={`fas fa-chevron-down text-[11px] text-slate-400 shrink-0 transition-transform duration-150 ${
                                    isExpanded ? 'rotate-180 text-brand-600 dark:text-[#84cc16]' : ''
                                  }`}
                                  aria-hidden="true"
                                ></i>
                              </button>
                              {isExpanded && (
                                <div className="px-4 pb-3.5 pt-1 border-t border-border/70 bg-white/70 dark:bg-[#0f1b15]/60 space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                  {faq.answer.map((paragraph, idx) => (
                                    <p key={idx}>{paragraph}</p>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="shrink-0 px-4 sm:px-5 py-2.5 border-t border-border bg-slate-50/80 dark:bg-[#0b1611] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {dict.help.needMoreHelp}{' '}
            <a
              href={`mailto:${contactEmail}`}
              className="font-semibold text-brand-700 dark:text-[#bef264] hover:underline"
            >
              {contactEmail}
            </a>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-lg bg-slate-900 dark:bg-[#84cc16] text-white dark:text-[#0a140d] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
          >
            {t('common.done')}
          </button>
        </div>
      </div>
    </div>
  );
};
