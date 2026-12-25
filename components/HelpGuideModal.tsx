import React, { useEffect, useMemo, useState } from 'react';
import { Role } from '../types';
import { APP_CONTACT_EMAIL } from './AppFooter';

interface HelpGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  userRole?: Role | string | null;
  contactEmail?: string;
}

type GuideRole = 'owner' | 'manager' | 'supervisor' | 'cashier' | 'waiter' | 'kitchen' | 'guest';

interface GuideItem {
  id: string;
  section: 'Operations' | 'Governance' | 'Inventory & Procurement' | 'Utilities & Account';
  label: string;
  icon: string;
  summary: string;
  actions: string[];
  roles: GuideRole[];
  comingSoon?: boolean;
}

interface FaqItem {
  id: string;
  question: string;
  answer: string[];
  keywords: string[];
}

const ALL_STAFF_ROLES: GuideRole[] = ['owner', 'manager', 'supervisor', 'cashier', 'waiter', 'kitchen'];
const ALL_ROLES: GuideRole[] = [...ALL_STAFF_ROLES, 'guest'];

const ROLE_BADGE_STYLES: Record<GuideRole, string> = {
  owner: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800',
  manager: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800',
  supervisor: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800',
  cashier: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  waiter: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800',
  kitchen: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-800',
  guest: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
};

const GUIDE_ITEMS: GuideItem[] = [
  {
    id: 'guest-menu',
    section: 'Operations',
    label: 'Menu (Guest Menu)',
    icon: 'fa-utensils',
    summary: 'Browse visible dishes, customize options and notes, link a table, build an order basket, and track order status.',
    actions: ['Filter by category or search dishes', 'Add items with options and notes', 'Place Order & track active status', 'Open QR scanner or payment checkout'],
    roles: ALL_ROLES,
  },
  {
    id: 'pos-terminal',
    section: 'Operations',
    label: 'Terminal (POS)',
    icon: 'fa-desktop',
    summary: 'Create staff dine-in or reservation orders, approve guest orders, settle payments, and mark ready tickets as served.',
    actions: ['Basket: build and submit orders (sent straight to Kitchen)', 'Approve: accept or reject incoming guest orders', 'Settle: confirm cash or submitted digital payments', 'Serve: mark ready orders as delivered'],
    roles: ['owner', 'manager', 'supervisor', 'cashier', 'waiter'],
  },
  {
    id: 'kds',
    section: 'Operations',
    label: 'Kitchen (KDS)',
    icon: 'fa-fire',
    summary: 'Live ticket queue for kitchen staff showing pending, preparing, and ready orders with timers and reservation tags.',
    actions: ['Review station load alerts', 'Start preparing incoming Pending tickets', 'Mark dishes Ready to notify floor staff', 'Spot reservation guest name and party size on linked tickets'],
    roles: ['owner', 'manager', 'supervisor', 'kitchen'],
  },
  {
    id: 'floor-map',
    section: 'Governance',
    label: 'Floor Map / Tables',
    icon: 'fa-layer-group',
    summary: 'View live table occupancy, seat guests, link orders to tables, and inspect floor status across the dining area.',
    actions: ['Monitor Available, Occupied, Reserved, and Pending Cleaning states', 'Select tables for orders or reservations', 'Managers/Owners can arrange or update table layouts'],
    roles: ['owner', 'manager', 'supervisor', 'waiter'],
  },
  {
    id: 'reservations',
    section: 'Governance',
    label: 'Reservations & Place Order',
    icon: 'fa-calendar-check',
    summary: 'Schedule guest bookings with overlap checks, sync table states automatically, and launch linked POS orders.',
    actions: ['Create, Edit, or Reschedule bookings with party size & duration', 'Confirm, Seat Guests, Complete, No-Show, or Cancel', 'Place Order / Add Order: opens POS pre-linked to the reservation & table', 'Delete (Owner/Manager only) with confirmation'],
    roles: ['owner', 'manager', 'supervisor'],
  },
  {
    id: 'catalogue',
    section: 'Governance',
    label: 'Catalogue / Menu Management',
    icon: 'fa-book-open',
    summary: 'Manage categories, dishes, pricing, stock availability, and whether each dish appears on the Guest Menu.',
    actions: ['Add or edit categories and menu items', 'Toggle item availability (out of stock)', 'Toggle guest visibility (visible_to_guest)', 'Generate printable QR codes for menu items or tables'],
    roles: ['owner', 'manager'],
  },
  {
    id: 'qr-tools',
    section: 'Utilities & Account',
    label: 'QR Code Generator & Scanner',
    icon: 'fa-qrcode',
    summary: 'Generate table or item QR codes for dining tables and scan them using your device camera or an uploaded image.',
    actions: ['Generate QR: create & print QR codes from Catalogue / Menu Management', 'Scan QR Code: scan table QR codes from POS or Guest Menu', 'Upload PNG/JPG fallback if camera access is blocked'],
    roles: ALL_ROLES,
  },
  {
    id: 'inventory',
    section: 'Inventory & Procurement',
    label: 'Inventory & Stock Control',
    icon: 'fa-boxes-stacked',
    summary: 'Track ingredient quantities, low-stock alerts, units, and quick or manual restocking/destocking adjustments.',
    actions: ['Quick Restock buttons (+10 / +50 unit)', 'Manual stock recount or adjustment with audit trail', 'Add / Edit / Delete ingredient records (Owner & Manager)', 'Search items and monitor low-stock badge count'],
    roles: ['owner', 'manager', 'supervisor'],
  },
  {
    id: 'reconciliation',
    section: 'Inventory & Procurement',
    label: 'Posting Reconciliation',
    icon: 'fa-scale-balanced',
    summary: 'Check ledger integrity score, review discrepancies between orders and stock deductions, and inspect postings.',
    actions: ['Run / refresh reconciliation scan', 'Sort findings by date, severity, or type', 'Inspect individual ledger postings', 'Execute Recovery (Owner & Manager only)'],
    roles: ['owner', 'manager'],
  },
  {
    id: 'procurement-intel',
    section: 'Inventory & Procurement',
    label: 'Procurement Intelligence',
    icon: 'fa-chart-line',
    summary: 'Analyze consumption velocity and estimated restocking needs based on current inventory and order history.',
    actions: ['Refresh procurement intelligence model', 'Review consumption metrics and reorder guidance'],
    roles: ['owner', 'manager'],
  },
  {
    id: 'goods-receiving',
    section: 'Inventory & Procurement',
    label: 'Goods Receiving',
    icon: 'fa-truck-loading',
    summary: 'Receive approved purchase orders in full, automatically update inventory stock, edit posted receipts with stock deltas, print GRNs, and export CSV.',
    actions: ['Receive approved POs in full into stock', 'Edit posted receipts with automatic stock adjustments', 'Print Goods Received Notes', 'Export receipt history to CSV'],
    roles: ['owner', 'manager'],
  },
  {
    id: 'suppliers',
    section: 'Inventory & Procurement',
    label: 'Suppliers',
    icon: 'fa-building-user',
    summary: 'Manage your vendor directory, contacts, lead times, payment terms, and preferred suppliers in real time.',
    actions: ['Add and edit vendor profiles', 'Filter by status (Active, Inactive, Blocked, Archived)', 'Archive or restore vendors without losing PO history'],
    roles: ['owner', 'manager'],
  },
  {
    id: 'purchase-orders',
    section: 'Inventory & Procurement',
    label: 'Purchase Orders',
    icon: 'fa-file-invoice',
    summary: 'Draft, submit, approve, reject, and track purchase orders linked to active suppliers and inventory items.',
    actions: ['Create draft POs with ingredient or custom line items', 'Submit for approval, approve, reject, or reopen drafts', 'Inspect line items and totals in ETB'],
    roles: ['owner', 'manager'],
  },
  {
    id: 'accounts-payable',
    section: 'Inventory & Procurement',
    label: 'Accounts Payable',
    icon: 'fa-file-invoice-dollar',
    summary: 'Log supplier invoices, enforce strict 3-way matching (PO + GRN + Invoice) before approval, track aging buckets, post partial or full payments, print vouchers, and export CSV.',
    actions: ['Create and edit supplier invoices linked to POs and GRNs', 'Run strict 3-way match (blocks approval until matched)', 'Filter overdue aging buckets and export CSV', 'Record or reverse partial/full payments (Owner & Admin)'],
    roles: ['owner', 'manager'],
  },
  {
    id: 'task-board',
    section: 'Governance',
    label: 'Task Board & Analytics',
    icon: 'fa-list-check',
    summary: 'Assign operational tasks to staff and monitor sales, margins, and performance analytics.',
    actions: ['Task Board: create, assign, and complete shift tasks', 'Analytics: review sales reports and operational alerts'],
    roles: ['owner', 'manager', 'supervisor'],
  },
  {
    id: 'staff-settings',
    section: 'Governance',
    label: 'Staff, Authority, Audit & Billing',
    icon: 'fa-users-gear',
    summary: 'Manage personnel records, pending sign-ups, role permissions, security audit logs, and subscription billing.',
    actions: ['Personnel: register, edit, or archive staff profiles', 'Approvals: approve or reject pending staff accounts', 'Authority: manage role permissions', 'Audit Trail: inspect immutable action logs', 'Billing: manage workspace subscription plan (Owner only)'],
    roles: ['owner', 'manager'],
  },
  {
    id: 'account-utils',
    section: 'Utilities & Account',
    label: 'Profile, Shift Drawer, Theme & Sign Out',
    icon: 'fa-user-gear',
    summary: 'Quick controls located in the sidebar footer and top bar for managing your session and workspace preferences.',
    actions: ['Profile: view your account details and recent shifts', 'Clock icon (Check In / On Break / Check Out): open shift drawer', 'Sun/Moon icon: switch between Light and Dark theme', 'Sign Out / Exit: safely end your staff or guest session'],
    roles: ALL_ROLES,
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'qr-guest-browse',
    question: 'How do guests scan a table QR code and browse visible menu items without logging in?',
    answer: [
      'Each table QR code contains a direct link to the restaurant workspace and table number (for example, ?org=...&table=...). Guests can scan it with their phone camera or use the Scan QR Code button inside the app.',
      'On the welcome screen, choose the Guest option, enter an optional display name, and pick an avatar — no email or password is required.',
      'Once inside, guests only see menu categories and dishes marked visible to guests (visible_to_guest enabled in Catalogue). Submitting an order sends it to staff for approval before it enters the kitchen queue.',
    ],
    keywords: ['qr', 'scan', 'guest', 'menu', 'visible', 'login', 'anonymous', 'table', 'visible_to_guest'],
  },
  {
    id: 'reservation-to-kds',
    question: 'How do staff place an order from a reservation and send it straight to KDS?',
    answer: [
      'Open Reservations from the sidebar (available to Supervisor, Manager, and Owner roles).',
      'On any Confirmed or Seated reservation card, click Place Order (or Add Order if an order is already linked). This opens the POS Terminal pre-linked to that reservation and its assigned table.',
      'Verify the green reservation banner at the top of the POS header, add the guest’s dishes to the basket, and click Send Reservation Order.',
      'Staff orders are submitted with Pending status so they appear immediately on the Kitchen Display (KDS) tagged with the guest name and party size. The created order ID is automatically linked back to the reservation card.',
    ],
    keywords: ['reservation', 'place order', 'add order', 'pos', 'kds', 'kitchen', 'send', 'linked', 'party size', 'table'],
  },
  {
    id: 'role-visibility',
    question: 'Why are certain buttons (Add/Edit/Delete inventory, Delete reservation, Execute Recovery) hidden or disabled for Cashier, Waiter, or Supervisor?',
    answer: [
      'Access to screens and destructive actions is enforced by role-based permissions in both the user interface and backend security rules to protect financial, inventory, and booking records.',
      'Waiters and Cashiers focus on POS orders, approvals, payments, and serving, so admin governance modules like Reservations, Inventory setup, and Audit Trail are hidden.',
      'Supervisors can view Reservations, sync table statuses (Reserved, Occupied, Available), and adjust stock counts on shift, while destructive or master-data actions — such as deleting reservations, creating/editing/deleting inventory items, and running Execute Recovery — are restricted to Owner, Manager, or System Administrator roles.',
    ],
    keywords: ['hidden', 'disabled', 'role', 'permission', 'cashier', 'waiter', 'supervisor', 'owner', 'manager', 'delete', 'inventory', 'reservation', 'execute recovery', 'rbac'],
  },
  {
    id: 'stock-audit',
    question: 'How are stock adjustments (+10 / +50 / manual edit) logged with audit trails?',
    answer: [
      'When you tap a quick restock button (+10 / +50) or submit a manual stock recount/adjustment in Inventory, the app updates the ingredient’s current stock quantity and writes a record to its stock adjustment history.',
      'Each adjustment entry is append-only (it cannot be edited or deleted later) and captures the adjustment context, quantity change, timestamp, and user who performed it.',
      'Key operational actions across the app are also recorded in the Audit Trail view so Owners and Managers can verify changes over time.',
    ],
    keywords: ['stock', 'adjustment', '+10', '+50', 'manual', 'edit', 'audit', 'trail', 'inventory', 'restock', 'destock', 'log', 'immutable'],
  },
  {
    id: 'cache-refresh',
    question: 'What should I do if the site doesn’t show the latest updates?',
    answer: [
      'Static hosting and browsers cache JavaScript, CSS, and icon assets to load faster, which can occasionally display an older version right after a deployment.',
      'Perform a hard refresh: press Ctrl + Shift + R on Windows/Linux (or Cmd + Shift + R on Mac).',
      'If the old screen still appears, open the site in an Incognito / Private window or clear cached images and files for this site in your browser settings, then reload.',
    ],
    keywords: ['update', 'old', 'cache', 'stale', 'refresh', 'hard refresh', 'incognito', 'deploy', 'version', 'reload'],
  },
  {
    id: 'camera-qr-troubleshoot',
    question: 'How do I troubleshoot camera permissions when scanning a QR code (and use file upload as a fallback)?',
    answer: [
      'Click the lock or site-settings icon next to the browser address bar, set Camera to Allow, and reload the page (or tap Retry inside the scanner modal).',
      'Ensure you are opening the app over HTTPS (required by browsers for camera access) and close any other app or tab currently using the webcam.',
      'If your device has no camera or access remains blocked, use the upload/drop area at the bottom of the QR Scanner modal to select a saved PNG or JPG photo of the QR code — it decodes locally right in your browser.',
    ],
    keywords: ['camera', 'permission', 'blocked', 'denied', 'qr', 'scanner', 'upload', 'file', 'png', 'jpg', 'fallback', 'https', 'retry'],
  },
];

function normalizeRole(role?: Role | string | null): GuideRole {
  const value = String(role || '').toLowerCase();
  if (value === 'system_admin' || value === 'owner') return 'owner';
  if (value === 'manager') return 'manager';
  if (value === 'supervisor') return 'supervisor';
  if (value === 'cashier') return 'cashier';
  if (value === 'waiter') return 'waiter';
  if (value === 'kitchen') return 'kitchen';
  return 'guest';
}

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({
  isOpen,
  onClose,
  userRole,
  contactEmail = APP_CONTACT_EMAIL,
}) => {
  const [activeTab, setActiveTab] = useState<'GUIDE' | 'FAQ'>('GUIDE');
  const [roleFilter, setRoleFilter] = useState<'MY_ROLE' | 'ALL'>('MY_ROLE');
  const [guideSearch, setGuideSearch] = useState('');
  const [faqSearch, setFaqSearch] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(FAQ_ITEMS[0].id);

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

  const filteredGuideItems = useMemo(() => {
    const q = guideSearch.trim().toLowerCase();
    return GUIDE_ITEMS.filter((item) => {
      const matchesRole = roleFilter === 'ALL' || item.roles.includes(normalizedRole);
      if (!matchesRole) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.actions.some((a) => a.toLowerCase().includes(q)) ||
        (item.comingSoon && 'preview coming soon placeholder'.includes(q))
      );
    });
  }, [roleFilter, normalizedRole, guideSearch]);

  const groupedGuideItems = useMemo(() => {
    const groups: Array<{ section: GuideItem['section']; items: GuideItem[] }> = [];
    const order: GuideItem['section'][] = [
      'Operations',
      'Governance',
      'Inventory & Procurement',
      'Utilities & Account',
    ];
    for (const section of order) {
      const items = filteredGuideItems.filter((item) => item.section === section);
      if (items.length > 0) {
        groups.push({ section, items });
      }
    }
    return groups;
  }, [filteredGuideItems]);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    if (!q) return FAQ_ITEMS;
    return FAQ_ITEMS.filter(
      (faq) =>
        faq.question.toLowerCase().includes(q) ||
        faq.answer.some((p) => p.toLowerCase().includes(q)) ||
        faq.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [faqSearch]);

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
                Help &amp; Navigation Guide
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Role:</span>
                <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase leading-none ${ROLE_BADGE_STYLES[normalizedRole]}`}>
                  {rawRoleLabel}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close help guide"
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
              <span>Button &amp; Navigation Guide</span>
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
              <span>FAQ</span>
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
                My Role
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
                All Roles
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scrollbar">
          {activeTab === 'GUIDE' ? (
            <>
              <div className="relative">
                <i className="fas fa-search text-xs text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"></i>
                <input
                  type="text"
                  value={guideSearch}
                  onChange={(e) => setGuideSearch(e.target.value)}
                  placeholder="Filter buttons, modules, or actions..."
                  className="w-full h-9 pl-9 pr-8 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                />
                {guideSearch && (
                  <button
                    type="button"
                    onClick={() => setGuideSearch('')}
                    aria-label="Clear filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <i className="fas fa-times text-xs"></i>
                  </button>
                )}
              </div>

              {groupedGuideItems.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-border bg-slate-50/50 dark:bg-[#13211a]/40 space-y-2">
                  <i className="fas fa-compass text-2xl text-slate-400" aria-hidden="true"></i>
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No matching buttons found</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Try clearing your search or switching to “All Roles”.</p>
                </div>
              ) : (
                groupedGuideItems.map((group) => (
                  <section key={group.section} className="space-y-2.5">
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
                                Preview / Coming Soon
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {item.summary}
                          </p>

                          <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                            {item.actions.map((action, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <i className="fas fa-angle-right text-[10px] mt-0.5 text-brand-600 dark:text-[#84cc16] shrink-0" aria-hidden="true"></i>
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
            <div className="space-y-3">
              <div className="relative">
                <i className="fas fa-search text-xs text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"></i>
                <input
                  type="text"
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  placeholder="Search FAQs (e.g. QR, reservation, KDS, camera, stock, refresh)..."
                  className="w-full h-10 pl-9 pr-8 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                />
                {faqSearch && (
                  <button
                    type="button"
                    onClick={() => setFaqSearch('')}
                    aria-label="Clear FAQ search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <i className="fas fa-times text-xs"></i>
                  </button>
                )}
              </div>

              {filteredFaqs.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-border bg-slate-50/50 dark:bg-[#13211a]/40 space-y-2">
                  <i className="fas fa-circle-question text-2xl text-slate-400" aria-hidden="true"></i>
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No FAQ answers match “{faqSearch}”</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Try searching for QR, reservation, KDS, role, stock, refresh, or camera.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredFaqs.map((faq) => {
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
                          className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-100/80 dark:hover:bg-[#192b22] transition-colors cursor-pointer"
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
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="shrink-0 px-4 sm:px-5 py-2.5 border-t border-border bg-slate-50/80 dark:bg-[#0b1611] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            Need more help? Contact{' '}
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
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
