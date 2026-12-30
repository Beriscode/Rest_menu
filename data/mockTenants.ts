import {
  ActionOutcome,
  AuditLog,
  Ingredient,
  MenuCategory,
  MenuItem,
  MenuItemStatus,
  Order,
  OrderStatus,
  OrganizationProfile,
  PaymentStatus,
  Role,
  Table,
  TableStatus,
  Task,
  TaskPriority,
  TaskStatus,
  UserProfile,
  UserStatus,
} from '../types';
import { PublicBusinessLocationDoc } from '../types/firestoreSchema';
import { MockSubscriptionTier } from '../lib/mockTenantConfig';

// Re-export note: uses existing app Role/Permission types & constants without modifying them.
export interface MockPersonaOption {
  role: Role;
  label: string;
  name: string;
  email: string;
  phone: string;
  uid: string;
}

export interface MockTenantSeed {
  tenantId: string;
  name: string;
  tagline: string;
  defaultTier: MockSubscriptionTier;
  scenarioBadge: string;
  branches: string[];
  accentColor: string;
  categories: MenuCategory[];
  records: MenuItem[];
  users: UserProfile[];
  personas: MockPersonaOption[];
  tables: Table[];
  ingredients: Ingredient[];
  orders: Order[];
  auditLogs: AuditLog[];
  tasks: Task[];
  location: PublicBusinessLocationDoc;
}

export interface MockAiInsightSummary {
  tenantId: string;
  headline: string;
  trends: string[];
  anomalies: string[];
  forecast: string;
  generatedAt: number;
}

const now = Date.now();
const mins = (m: number) => now - m * 60 * 1000;
const hours = (h: number) => now - h * 3600 * 1000;

export function buildMockOrgProfile(
  tenant: MockTenantSeed,
  tier: MockSubscriptionTier
): OrganizationProfile {
  return {
    id: tenant.tenantId,
    name: tenant.name,
    status: 'ACTIVE',
    plan: tier === 'pro' ? 'PRO' : 'BASIC',
    contactEmail: tenant.personas[0]?.email || `admin@${tenant.tenantId}.local`,
    updatedAt: Date.now(),
    settings: {
      currency: 'USD',
      timezone: 'Africa/Addis_Ababa',
      taxRate: 0.15,
      branches: [...tenant.branches],
      customDepartments: ['Operations', 'Kitchen', 'Service'],
      customPositions: ['Owner', 'Manager', 'Cashier', 'Viewer'],
    },
  };
}

export function cloneTenantSeed(seed: MockTenantSeed): MockTenantSeed {
  return {
    ...seed,
    branches: [...seed.branches],
    categories: seed.categories.map((c) => ({ ...c })),
    records: seed.records.map((r) => ({
      ...r,
      options: r.options ? r.options.map((o) => ({ ...o })) : undefined,
    })),
    users: seed.users.map((u) => ({ ...u })),
    personas: seed.personas.map((p) => ({ ...p })),
    tables: seed.tables.map((t) => ({ ...t })),
    ingredients: seed.ingredients.map((i) => ({ ...i })),
    orders: seed.orders.map((o) => ({
      ...o,
      items: o.items.map((it) => ({ ...it })),
    })),
    auditLogs: seed.auditLogs.map((a) => ({ ...a })),
    tasks: seed.tasks.map((t) => ({ ...t })),
    location: { ...seed.location },
  };
}

export const MOCK_TENANT_SEEDS: MockTenantSeed[] = [
  // =========================================================================
  // TENANT 1: BASIC TIER — ALREADY AT 10/10 RECORDS & 2/2 USERS
  // =========================================================================
  {
    tenantId: 'tenant_addis_bistro',
    name: 'Addis Bistro',
    tagline: 'Traditional Ethiopian Kitchen · At Basic Limits',
    defaultTier: 'basic',
    scenarioBadge: 'Basic · 10/10 Rec · 2/2 Users',
    branches: ['Bole Flagship'],
    accentColor: '#d97706',
    categories: [
      { id: 'ab_cat_1', name: 'Heritage Plates', icon: 'fa-bowl-food' },
      { id: 'ab_cat_2', name: 'Quick Bites', icon: 'fa-bread-slice' },
      { id: 'ab_cat_3', name: 'Beverages', icon: 'fa-mug-hot' },
    ],
    records: [
      { id: 'ab_rec_1', categoryId: 'ab_cat_1', name: 'Doro Wat', description: 'Slow-simmered spiced chicken stew with egg.', price: 18.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'ab_rec_2', categoryId: 'ab_cat_1', name: 'Special Kitfo', description: 'Seasoned minced beef with mitmita & ayib.', price: 19.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'ab_rec_3', categoryId: 'ab_cat_1', name: 'Shiro Tegabino', description: 'Rich clay-pot chickpea stew served bubbling.', price: 11.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'ab_rec_4', categoryId: 'ab_cat_1', name: 'Derek Tibs', description: 'Crispy rosemary pan-seared beef bites.', price: 17.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'ab_rec_5', categoryId: 'ab_cat_2', name: 'Quanta Firfir', description: 'Shredded injera tossed in berbere sauce.', price: 12.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'ab_rec_6', categoryId: 'ab_cat_2', name: 'Chechebsa', description: 'Flaky spiced flatbread with honey drizzle.', price: 9.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'ab_rec_7', categoryId: 'ab_cat_2', name: 'Beef Sambusa', description: 'Golden crisp pastry filled with lentil or beef.', price: 6.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'ab_rec_8', categoryId: 'ab_cat_1', name: 'Kik Alicha', description: 'Mild turmeric split pea stew.', price: 10.0, image: '', status: MenuItemStatus.UNAVAILABLE, available: false, visible_to_guest: false },
      { id: 'ab_rec_9', categoryId: 'ab_cat_3', name: 'Honey Tej', description: 'House-brewed golden honey wine.', price: 7.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'ab_rec_10', categoryId: 'ab_cat_3', name: 'Ceremonial Bunna', description: 'Fresh-roasted Ethiopian coffee service.', price: 4.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
    ],
    personas: [
      { role: 'owner', label: 'Owner', name: 'Abebe Kebede', email: 'abebe@addisbistro.test', phone: '+251911100001', uid: 'mock_ab_owner' },
      { role: 'system_admin', label: 'System Admin (Read-Only)', name: 'Platform Support', email: 'support@addisbistro.test', phone: '+251911100000', uid: 'mock_ab_sysadmin' },
      { role: 'waiter', label: 'Staff — Waiter', name: 'Dawit Hailu', email: 'dawit@addisbistro.test', phone: '+251911100003', uid: 'mock_ab_waiter' },
      { role: 'kitchen', label: 'Staff — Kitchen', name: 'Tigist Alemu', email: 'tigist@addisbistro.test', phone: '+251911100004', uid: 'mock_ab_kitchen' },
      { role: 'guest', label: 'Guest (QR Menu)', name: 'Dine-In Guest', email: 'guest@addisbistro.test', phone: '', uid: 'mock_ab_guest' },
      { role: 'viewer', label: 'Viewer (Read-Only)', name: 'Sara Tadesse', email: 'sara@addisbistro.test', phone: '+251911100002', uid: 'mock_ab_viewer' },
    ],
    users: [
      {
        id: 'mock_ab_owner', uid: 'mock_ab_owner', organizationId: 'tenant_addis_bistro',
        name: 'Abebe Kebede', displayName: 'Abebe Kebede', email: 'abebe@addisbistro.test',
        phone: '+251911100001', role: 'owner', status: UserStatus.ACTIVE,
        position: 'Owner', department: 'Operations', dutyStation: 'Bole Flagship',
        staffCode: 'AB-001', hasLoginAccount: true,
      },
      {
        id: 'mock_ab_viewer', uid: 'mock_ab_viewer', organizationId: 'tenant_addis_bistro',
        name: 'Sara Tadesse', displayName: 'Sara Tadesse', email: 'sara@addisbistro.test',
        phone: '+251911100002', role: 'viewer', status: UserStatus.ACTIVE,
        position: 'Auditor Viewer', department: 'Operations', dutyStation: 'Bole Flagship',
        staffCode: 'AB-002', hasLoginAccount: true,
      },
    ],
    tables: [
      { id: 'ab_t1', number: '01', x: 20, y: 25, capacity: 4, status: TableStatus.OCCUPIED, shape: 'SQUARE' },
      { id: 'ab_t2', number: '02', x: 50, y: 25, capacity: 6, status: TableStatus.AVAILABLE, shape: 'RECTANGLE' },
      { id: 'ab_t3', number: '03', x: 80, y: 25, capacity: 2, status: TableStatus.RESERVED, shape: 'CIRCLE' },
    ],
    ingredients: [
      { id: 'ab_ing_1', name: 'Teff Flour', stock: 18, unit: 'kg' },
      { id: 'ab_ing_2', name: 'Berbere Spice', stock: 3, unit: 'kg' },
      { id: 'ab_ing_3', name: 'Green Coffee Beans', stock: 7, unit: 'kg' },
    ],
    orders: [
      {
        id: 'AB-ORD-101', tableId: 'ab_t1', customerName: 'Dawit M.',
        status: OrderStatus.PAID, paymentStatus: PaymentStatus.PAID, paymentMethod: 'CHAPA',
        total: 37.0, timestamp: hours(3), createdBy: 'owner',
        items: [
          { id: 'ab_rec_1', categoryId: 'ab_cat_1', name: 'Doro Wat', description: '', price: 18.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'ab_c1', quantity: 2, selectedOptions: [] },
        ],
      },
      {
        id: 'AB-ORD-102', tableId: 'ab_t2', customerName: 'Hanna G.',
        status: OrderStatus.PAID, paymentStatus: PaymentStatus.PAID, paymentMethod: 'CASH',
        total: 30.5, timestamp: hours(1), createdBy: 'owner',
        items: [
          { id: 'ab_rec_2', categoryId: 'ab_cat_1', name: 'Special Kitfo', description: '', price: 19.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'ab_c2', quantity: 1, selectedOptions: [] },
          { id: 'ab_rec_3', categoryId: 'ab_cat_1', name: 'Shiro Tegabino', description: '', price: 11.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'ab_c3', quantity: 1, selectedOptions: [] },
        ],
      },
      {
        id: 'AB-ORD-103', tableId: 'ab_t3', customerName: 'Yonas T.',
        status: OrderStatus.PREPARING, paymentStatus: PaymentStatus.PENDING,
        total: 22.0, timestamp: mins(18), createdBy: 'owner',
        items: [
          { id: 'ab_rec_4', categoryId: 'ab_cat_1', name: 'Derek Tibs', description: '', price: 17.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'ab_c4', quantity: 1, selectedOptions: [] },
          { id: 'ab_rec_10', categoryId: 'ab_cat_3', name: 'Ceremonial Bunna', description: '', price: 4.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'ab_c5', quantity: 1, selectedOptions: [] },
        ],
      },
    ],
    auditLogs: [
      { id: 'ab_aud_1', timestamp: hours(4), userRole: 'owner', userIdentifier: 'AB-001', action: 'MENU_ITEM_UPDATED', targetEntityType: 'MenuItem', targetEntityId: 'ab_rec_8', outcome: ActionOutcome.SUCCESS, notes: 'Marked Kik Alicha temporarily unavailable.' },
      { id: 'ab_aud_2', timestamp: hours(2), userRole: 'owner', userIdentifier: 'AB-001', action: 'PAYMENT_CONFIRMED', targetEntityType: 'Order', targetEntityId: 'AB-ORD-101', outcome: ActionOutcome.SUCCESS, notes: 'Settled $37.00 via Chapa.' },
    ],
    tasks: [
      { id: 'ab_tsk_1', title: 'Roast afternoon Bunna batch', description: 'Prep 3kg fresh beans before 4pm rush.', priority: TaskPriority.HIGH, status: TaskStatus.IN_PROGRESS, createdAt: hours(2), updatedAt: mins(20), createdByCode: 'AB-001' },
    ],
    location: {
      organizationId: 'tenant_addis_bistro',
      locationPublic: true,
      displayName: 'Addis Bistro — Bole Flagship',
      address: 'Cameroon St, Bole Sub-City',
      city: 'Addis Ababa',
      country: 'Ethiopia',
      latitude: 8.9972,
      longitude: 38.7867,
      directionsNote: 'Ground floor beside Edna Mall plaza entrance.',
      openingHours: 'Daily 08:00 – 22:30',
      contactPhone: '+251 11 661 0001',
      updatedAt: now,
      updatedBy: 'mock_ab_owner',
    },
  },

  // =========================================================================
  // TENANT 2: PRO TIER — MULTI-BRANCH, FULL ANALYTICS, AI & AUDIT ENABLED
  // =========================================================================
  {
    tenantId: 'tenant_skyline_rooftop',
    name: 'Skyline Rooftop',
    tagline: 'Modern Dining & Cocktail Lounge · Pro Multi-Branch',
    defaultTier: 'pro',
    scenarioBadge: 'Pro · Multi-Branch · 4 Users',
    branches: ['Downtown Tower', 'Kazanchis Terrace', 'Airport Lounge'],
    accentColor: '#65a30d',
    categories: [
      { id: 'sr_cat_0', name: 'Chef Specials', icon: 'fa-star' },
      { id: 'sr_cat_1', name: 'Signature Mains', icon: 'fa-utensils' },
      { id: 'sr_cat_2', name: 'Small Plates', icon: 'fa-cheese' },
      { id: 'sr_cat_3', name: 'Craft Cocktails', icon: 'fa-martini-glass-citrus' },
    ],
    records: [
      { id: 'sr_rec_1', categoryId: 'sr_cat_1', name: 'Lobster Risotto', description: 'Saffron arborio rice with butter-poached lobster.', price: 38.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'sr_rec_2', categoryId: 'sr_cat_1', name: 'Wagyu Sliders', description: 'Trio of prime sliders with black garlic aioli.', price: 29.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'sr_rec_3', categoryId: 'sr_cat_2', name: 'Truffle Burrata', description: 'Creamy burrata, heirloom tomato, truffle honey.', price: 18.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'sr_rec_4', categoryId: 'sr_cat_2', name: 'Crispy Calamari', description: 'Yuzu kosho glaze and pickled chili.', price: 15.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'sr_rec_5', categoryId: 'sr_cat_3', name: 'Smoked Old Fashioned', description: 'Cedar-smoked bourbon with orange peel.', price: 16.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'sr_rec_6', categoryId: 'sr_cat_3', name: 'Matcha Yuzu Spritz', description: 'Ceremonial matcha tonic over crushed ice.', price: 12.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
    ],
    personas: [
      { role: 'owner', label: 'Owner', name: 'Daniel Alemu', email: 'daniel@skylinerooftop.test', phone: '+251922200001', uid: 'mock_sr_owner' },
      { role: 'system_admin', label: 'System Admin (Read-Only)', name: 'Platform Support', email: 'support@skylinerooftop.test', phone: '+251922200000', uid: 'mock_sr_sysadmin' },
      { role: 'manager', label: 'Staff — Manager', name: 'Meron Girma', email: 'meron@skylinerooftop.test', phone: '+251922200002', uid: 'mock_sr_manager' },
      { role: 'waiter', label: 'Staff — Waiter', name: 'Samuel Bekele', email: 'samuel@skylinerooftop.test', phone: '+251922200005', uid: 'mock_sr_waiter' },
      { role: 'kitchen', label: 'Staff — Kitchen', name: 'Rahel Desta', email: 'rahel@skylinerooftop.test', phone: '+251922200006', uid: 'mock_sr_kitchen' },
      { role: 'guest', label: 'Guest (QR Menu)', name: 'Rooftop Guest', email: 'guest@skylinerooftop.test', phone: '', uid: 'mock_sr_guest' },
      { role: 'viewer', label: 'Viewer (Read-Only)', name: 'Biniam Tesfaye', email: 'biniam@skylinerooftop.test', phone: '+251922200004', uid: 'mock_sr_viewer' },
    ],
    users: [
      {
        id: 'mock_sr_owner', uid: 'mock_sr_owner', organizationId: 'tenant_skyline_rooftop',
        name: 'Daniel Alemu', displayName: 'Daniel Alemu', email: 'daniel@skylinerooftop.test',
        phone: '+251922200001', role: 'owner', status: UserStatus.ACTIVE,
        position: 'Managing Director', department: 'Operations', dutyStation: 'Downtown Tower',
        staffCode: 'SR-001', hasLoginAccount: true,
      },
      {
        id: 'mock_sr_manager', uid: 'mock_sr_manager', organizationId: 'tenant_skyline_rooftop',
        name: 'Meron Girma', displayName: 'Meron Girma', email: 'meron@skylinerooftop.test',
        phone: '+251922200002', role: 'manager', status: UserStatus.ACTIVE,
        position: 'Branch Manager', department: 'Service', dutyStation: 'Kazanchis Terrace',
        staffCode: 'SR-002', hasLoginAccount: true,
      },
      {
        id: 'mock_sr_cashier', uid: 'mock_sr_cashier', organizationId: 'tenant_skyline_rooftop',
        name: 'Lia Mekonnen', displayName: 'Lia Mekonnen', email: 'lia@skylinerooftop.test',
        phone: '+251922200003', role: 'cashier', status: UserStatus.ACTIVE,
        position: 'Lead Cashier', department: 'Service', dutyStation: 'Airport Lounge',
        staffCode: 'SR-003', hasLoginAccount: true,
      },
      {
        id: 'mock_sr_viewer', uid: 'mock_sr_viewer', organizationId: 'tenant_skyline_rooftop',
        name: 'Biniam Tesfaye', displayName: 'Biniam Tesfaye', email: 'biniam@skylinerooftop.test',
        phone: '+251922200004', role: 'viewer', status: UserStatus.ACTIVE,
        position: 'Financial Analyst', department: 'Operations', dutyStation: 'Downtown Tower',
        staffCode: 'SR-004', hasLoginAccount: true,
      },
    ],
    tables: [
      { id: 'sr_t1', number: 'R1', x: 25, y: 30, capacity: 4, status: TableStatus.OCCUPIED, shape: 'CIRCLE' },
      { id: 'sr_t2', number: 'R2', x: 55, y: 30, capacity: 6, status: TableStatus.OCCUPIED, shape: 'RECTANGLE' },
      { id: 'sr_t3', number: 'R3', x: 80, y: 55, capacity: 2, status: TableStatus.AVAILABLE, shape: 'SQUARE' },
      { id: 'sr_t4', number: 'VIP', x: 35, y: 72, capacity: 8, status: TableStatus.RESERVED, shape: 'RECTANGLE' },
    ],
    ingredients: [
      { id: 'sr_ing_1', name: 'Maine Lobster Tail', stock: 4, unit: 'piece' },
      { id: 'sr_ing_2', name: 'Wagyu Beef Patties', stock: 26, unit: 'piece' },
      { id: 'sr_ing_3', name: 'Arborio Rice', stock: 14, unit: 'kg' },
      { id: 'sr_ing_4', name: 'Smoked Bourbon', stock: 9, unit: 'litre' },
    ],
    orders: [
      {
        id: 'SR-ORD-501', tableId: 'sr_t1', customerName: 'VIP Booth 1',
        status: OrderStatus.PAID, paymentStatus: PaymentStatus.PAID, paymentMethod: 'CARD',
        total: 105.0, timestamp: hours(5), createdBy: 'owner',
        items: [
          { id: 'sr_rec_1', categoryId: 'sr_cat_1', name: 'Lobster Risotto', description: '', price: 38.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'sr_c1', quantity: 2, selectedOptions: [] },
          { id: 'sr_rec_2', categoryId: 'sr_cat_1', name: 'Wagyu Sliders', description: '', price: 29.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'sr_c2', quantity: 1, selectedOptions: [] },
        ],
      },
      {
        id: 'SR-ORD-502', tableId: 'sr_t2', customerName: 'Kazanchis Party',
        status: OrderStatus.PAID, paymentStatus: PaymentStatus.PAID, paymentMethod: 'CHAPA',
        total: 82.0, timestamp: hours(2), createdBy: 'manager',
        items: [
          { id: 'sr_rec_5', categoryId: 'sr_cat_3', name: 'Smoked Old Fashioned', description: '', price: 16.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'sr_c3', quantity: 4, selectedOptions: [] },
          { id: 'sr_rec_3', categoryId: 'sr_cat_2', name: 'Truffle Burrata', description: '', price: 18.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'sr_c4', quantity: 1, selectedOptions: [] },
        ],
      },
      {
        id: 'SR-ORD-503', tableId: 'sr_t4', customerName: 'Lounge Guest',
        status: OrderStatus.PAID, paymentStatus: PaymentStatus.PAID, paymentMethod: 'CARD',
        total: 63.0, timestamp: mins(42), createdBy: 'owner',
        items: [
          { id: 'sr_rec_1', categoryId: 'sr_cat_1', name: 'Lobster Risotto', description: '', price: 38.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'sr_c5', quantity: 1, selectedOptions: [] },
          { id: 'sr_rec_6', categoryId: 'sr_cat_3', name: 'Matcha Yuzu Spritz', description: '', price: 12.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'sr_c6', quantity: 2, selectedOptions: [] },
        ],
      },
    ],
    auditLogs: [
      { id: 'sr_aud_1', timestamp: hours(6), userRole: 'owner', userIdentifier: 'SR-001', action: 'ROLE_UPDATED', targetEntityType: 'RoleDefinition', targetEntityId: 'manager', outcome: ActionOutcome.SUCCESS, notes: 'Granted multi-branch oversight across Downtown Tower & Kazanchis Terrace.' },
      { id: 'sr_aud_2', timestamp: hours(3), userRole: 'manager', userIdentifier: 'SR-002', action: 'DATA_EXPORTED', targetEntityType: 'Order', targetEntityId: 'Q4_REPORT', outcome: ActionOutcome.SUCCESS, notes: 'Exported sales CSV for Downtown Tower.' },
      { id: 'sr_aud_3', timestamp: hours(1), userRole: 'owner', userIdentifier: 'SR-001', action: 'PAYMENT_CONFIRMED', targetEntityType: 'Order', targetEntityId: 'SR-ORD-502', outcome: ActionOutcome.SUCCESS, notes: 'Settled $82.00 via Chapa.' },
    ],
    tasks: [
      { id: 'sr_tsk_1', title: 'Restock Maine Lobster Tail', description: 'Critical stock: 4 portions left before dinner peak.', priority: TaskPriority.HIGH, status: TaskStatus.PENDING, createdAt: hours(1), updatedAt: mins(10), createdByCode: 'SR-001' },
    ],
    location: {
      organizationId: 'tenant_skyline_rooftop',
      locationPublic: true,
      displayName: 'Skyline Rooftop — Downtown Tower',
      address: 'Tito St, Kazanchis Business District',
      city: 'Addis Ababa',
      country: 'Ethiopia',
      latitude: 9.0176,
      longitude: 38.7695,
      directionsNote: 'Take express elevator to 14th floor terrace.',
      openingHours: 'Tue–Sun 12:00 – 00:00',
      contactPhone: '+251 11 552 0002',
      updatedAt: now,
      updatedBy: 'mock_sr_owner',
    },
  },

  // =========================================================================
  // TENANT 3: BASIC TIER — UNDER LIMIT (4/10 RECORDS, 1/2 USERS) FOR LIVE TESTING
  // =========================================================================
  {
    tenantId: 'tenant_harbor_cafe',
    name: 'Harbor Espresso',
    tagline: 'Lakeside Coffee & Bakery · Under Basic Limits',
    defaultTier: 'basic',
    scenarioBadge: 'Basic · 4/10 Rec · 1/2 Users',
    branches: ['Lakeside Pier'],
    accentColor: '#0284c7',
    categories: [
      { id: 'hc_cat_1', name: 'Espresso Bar', icon: 'fa-coffee' },
      { id: 'hc_cat_2', name: 'Bakery', icon: 'fa-croissant' },
    ],
    records: [
      { id: 'hc_rec_1', categoryId: 'hc_cat_1', name: 'Oat Flat White', description: 'Velvety double ristretto with steamed oat milk.', price: 5.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'hc_rec_2', categoryId: 'hc_cat_1', name: 'Nitro Cold Brew', description: '18-hour cold steep poured smooth on tap.', price: 6.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'hc_rec_3', categoryId: 'hc_cat_2', name: 'Almond Croissant', description: 'Twice-baked butter croissant with frangipane.', price: 4.75, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
      { id: 'hc_rec_4', categoryId: 'hc_cat_2', name: 'Avocado Toast', description: 'Sourdough, poached egg, chili flakes.', price: 11.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true },
    ],
    personas: [
      { role: 'owner', label: 'Owner', name: 'Helen Bekele', email: 'helen@harboresp.test', phone: '+251933300001', uid: 'mock_hc_owner' },
      { role: 'system_admin', label: 'System Admin (Read-Only)', name: 'Platform Support', email: 'support@harboresp.test', phone: '+251933300000', uid: 'mock_hc_sysadmin' },
      { role: 'waiter', label: 'Staff — Waiter', name: 'Yonatan Kebede', email: 'yonatan@harboresp.test', phone: '+251933300003', uid: 'mock_hc_waiter' },
      { role: 'kitchen', label: 'Staff — Kitchen', name: 'Selam Tadesse', email: 'selam@harboresp.test', phone: '+251933300004', uid: 'mock_hc_kitchen' },
      { role: 'guest', label: 'Guest (QR Menu)', name: 'Cafe Guest', email: 'guest@harboresp.test', phone: '', uid: 'mock_hc_guest' },
      { role: 'viewer', label: 'Viewer (Read-Only)', name: 'Noah Assefa', email: 'noah@harboresp.test', phone: '+251933300002', uid: 'mock_hc_viewer' },
    ],
    users: [
      {
        id: 'mock_hc_owner', uid: 'mock_hc_owner', organizationId: 'tenant_harbor_cafe',
        name: 'Helen Bekele', displayName: 'Helen Bekele', email: 'helen@harboresp.test',
        phone: '+251933300001', role: 'owner', status: UserStatus.ACTIVE,
        position: 'Cafe Owner', department: 'Operations', dutyStation: 'Lakeside Pier',
        staffCode: 'HC-001', hasLoginAccount: true,
      },
    ],
    tables: [
      { id: 'hc_t1', number: 'P1', x: 30, y: 40, capacity: 2, status: TableStatus.AVAILABLE, shape: 'CIRCLE' },
      { id: 'hc_t2', number: 'P2', x: 70, y: 40, capacity: 4, status: TableStatus.OCCUPIED, shape: 'SQUARE' },
    ],
    ingredients: [
      { id: 'hc_ing_1', name: 'Oat Milk', stock: 6, unit: 'litre' },
      { id: 'hc_ing_2', name: 'Single-Origin Espresso', stock: 11, unit: 'kg' },
    ],
    orders: [
      {
        id: 'HC-ORD-201', tableId: 'hc_t2', customerName: 'Morning Regular',
        status: OrderStatus.PAID, paymentStatus: PaymentStatus.PAID, paymentMethod: 'CARD',
        total: 16.5, timestamp: hours(2), createdBy: 'owner',
        items: [
          { id: 'hc_rec_1', categoryId: 'hc_cat_1', name: 'Oat Flat White', description: '', price: 5.5, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'hc_c1', quantity: 1, selectedOptions: [] },
          { id: 'hc_rec_4', categoryId: 'hc_cat_2', name: 'Avocado Toast', description: '', price: 11.0, image: '', status: MenuItemStatus.AVAILABLE, available: true, visible_to_guest: true, cartId: 'hc_c2', quantity: 1, selectedOptions: [] },
        ],
      },
    ],
    auditLogs: [
      { id: 'hc_aud_1', timestamp: hours(5), userRole: 'owner', userIdentifier: 'HC-001', action: 'TENANT_INITIALIZED', targetEntityType: 'MenuItem', targetEntityId: 'hc_rec_1', outcome: ActionOutcome.SUCCESS, notes: 'Harbor Espresso initial menu loaded.' },
    ],
    tasks: [
      { id: 'hc_tsk_1', title: 'Bake second croissant tray', description: 'Refill pastry counter before 10am.', priority: TaskPriority.MEDIUM, status: TaskStatus.PENDING, createdAt: mins(50), updatedAt: mins(15), createdByCode: 'HC-001' },
    ],
    location: {
      organizationId: 'tenant_harbor_cafe',
      locationPublic: true,
      displayName: 'Harbor Espresso — Lakeside Pier',
      address: 'Lake Awassa Promenade, Pier 2',
      city: 'Hawassa',
      country: 'Ethiopia',
      latitude: 7.0504,
      longitude: 38.4955,
      directionsNote: 'Waterfront patio directly opposite the boat dock.',
      openingHours: 'Daily 07:00 – 20:00',
      contactPhone: '+251 46 220 0003',
      updatedAt: now,
      updatedBy: 'mock_hc_owner',
    },
  },
];

// =========================================================================
// DETERMINISTIC MOCKED AI-ASSISTED ANALYTICS (STRICTLY TENANT-SCOPED)
// Works 100% offline / static Firebase Hosting with zero backend calls.
// =========================================================================

export function generateMockAiSummary(
  tenantName: string,
  tenantId: string,
  records: MenuItem[],
  orders: Order[],
  ingredients: Ingredient[]
): MockAiInsightSummary {
  const paidOrders = orders.filter((o) => o.paymentStatus === PaymentStatus.PAID);
  const totalRevenue = paidOrders.reduce((sum, o) => sum + o.total, 0);
  const avgOrder = paidOrders.length > 0 ? totalRevenue / paidOrders.length : 0;

  const itemTotals = new Map<string, { name: string; qty: number; rev: number }>();
  for (const order of paidOrders) {
    for (const item of order.items) {
      const curr = itemTotals.get(item.id) || { name: item.name, qty: 0, rev: 0 };
      curr.qty += item.quantity;
      curr.rev += item.price * item.quantity;
      itemTotals.set(item.id, curr);
    }
  }
  const topItem = Array.from(itemTotals.values()).sort((a, b) => b.rev - a.rev)[0];
  const lowStock = ingredients.filter((i) => i.stock <= 5);
  const unavailableCount = records.filter((r) => !r.available || r.status !== MenuItemStatus.AVAILABLE).length;

  const anomalies: string[] = [];
  if (lowStock.length > 0) {
    anomalies.push(`Low stock detected on ${lowStock.map((i) => `${i.name} (${i.stock} ${i.unit})`).join(', ')}.`);
  }
  if (unavailableCount > 0) {
    anomalies.push(`${unavailableCount} menu item${unavailableCount === 1 ? ' is' : 's are'} currently marked unavailable.`);
  }
  if (anomalies.length === 0) {
    anomalies.push('No stockouts or revenue anomalies detected in the active tenant snapshot.');
  }

  return {
    tenantId,
    headline: `${tenantName} captured $${totalRevenue.toFixed(2)} across ${paidOrders.length} settled order${paidOrders.length === 1 ? '' : 's'} (avg $${avgOrder.toFixed(2)}).`,
    trends: [
      topItem
        ? `Top performer: ${topItem.name} (${topItem.qty} sold, $${topItem.rev.toFixed(2)} revenue).`
        : 'Waiting for more settled orders to rank top-performing items.',
      `Active catalogue holds ${records.length} tenant-scoped item${records.length === 1 ? '' : 's'} (${records.length - unavailableCount} live).`,
    ],
    anomalies,
    forecast: `Projected next-7-day gross revenue for ${tenantName}: $${(Math.max(totalRevenue, 15) * 7.4).toFixed(2)} (+12% vs baseline, simulated).`,
    generatedAt: Date.now(),
  };
}

export function answerMockAiQuestion(
  question: string,
  tenantName: string,
  records: MenuItem[],
  orders: Order[],
  ingredients: Ingredient[]
): string {
  const q = question.toLowerCase();
  const paidOrders = orders.filter((o) => o.paymentStatus === PaymentStatus.PAID);
  const totalRevenue = paidOrders.reduce((sum, o) => sum + o.total, 0);

  const itemStats = new Map<string, { name: string; qty: number; rev: number }>();
  for (const order of paidOrders) {
    for (const item of order.items) {
      const curr = itemStats.get(item.id) || { name: item.name, qty: 0, rev: 0 };
      curr.qty += item.quantity;
      curr.rev += item.price * item.quantity;
      itemStats.set(item.id, curr);
    }
  }
  const ranked = Array.from(itemStats.values()).sort((a, b) => b.rev - a.rev);

  if (q.includes('top') || q.includes('best') || q.includes('popular') || q.includes('sell')) {
    if (ranked.length === 0) {
      return `[${tenantName}] No settled order items are available yet to rank top sellers.`;
    }
    return `[${tenantName}] Top selling item is "${ranked[0].name}" with ${ranked[0].qty} sold ($${ranked[0].rev.toFixed(2)} revenue).`;
  }

  if (q.includes('stock') || q.includes('low') || q.includes('anomal') || q.includes('inventory')) {
    const low = ingredients.filter((i) => i.stock <= 5);
    if (low.length === 0) {
      return `[${tenantName}] All ${ingredients.length} tracked ingredients are above the low-stock threshold (>5 units).`;
    }
    return `[${tenantName}] Low-stock alert: ${low.map((i) => `${i.name} (${i.stock} ${i.unit})`).join(', ')}. Recommend immediate restock.`;
  }

  if (q.includes('forecast') || q.includes('predict') || q.includes('next')) {
    return `[${tenantName}] Based on $${totalRevenue.toFixed(2)} settled across ${paidOrders.length} order(s), simulated 7-day forecast is $${(Math.max(totalRevenue, 15) * 7.4).toFixed(2)}.`;
  }

  if (q.includes('revenue') || q.includes('sales') || q.includes('total') || q.includes('money')) {
    return `[${tenantName}] Total settled revenue: $${totalRevenue.toFixed(2)} across ${paidOrders.length} paid order(s) (out of ${orders.length} total orders).`;
  }

  if (q.includes('menu') || q.includes('item') || q.includes('record') || q.includes('count')) {
    return `[${tenantName}] Active tenant currently holds ${records.length} menu record(s): ${records.slice(0, 4).map((r) => r.name).join(', ')}${records.length > 4 ? '...' : ''}.`;
  }

  return `[${tenantName}] Summary: ${records.length} menu records, ${orders.length} orders ($${totalRevenue.toFixed(2)} settled). Try asking about "top seller", "revenue", "low stock", or "forecast".`;
}
