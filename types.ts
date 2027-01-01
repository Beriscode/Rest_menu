import type { OrganizationSubscription } from './config/subscriptionPlans';
export type { OrganizationSubscription };

// =======================
// AUTHORITATIVE ROLE MODEL & HIERARCHY
// =======================
// 
// Role Hierarchy:
// 1. SUPER_ADMIN: Unlimited cross-organization access (System only)
// 2. OWNER: Full organization control, billing, destructive actions
// 3. MANAGER: Operational oversight, personnel, reporting, inventory
// 4. SUPERVISOR: Shift lead, KDS/POS management, basic inventory limits
// 5. CASHIER: Order processing, payments, drawer control
// 6. WAITER: Order entry, table management
// 7. KITCHEN: KDS view, order preparation
// 8. VIEWER: Read-only access to menus and floor plans
// 9. guest: Customer access (Mobile ordering)
//
export type Role =
  | 'system_admin'
  | 'owner'
  | 'manager'
  | 'supervisor'
  | 'cashier'
  | 'waiter'
  | 'kitchen'
  | 'viewer'
  | 'guest'
  | (string & {}); // Allows custom role IDs while keeping standard ones

export const STAFF_ROLES: readonly Role[] = [
  'system_admin',
  'owner',
  'manager',
  'supervisor',
  'cashier',
  'waiter',
  'kitchen',
  'viewer',
];

export const GUEST_ROLE: Role = 'guest';

// =======================
// PERMISSIONS
// =======================

export enum Permission {
  VIEW_POS = 'VIEW_POS',
  VIEW_KDS = 'VIEW_KDS',
  VIEW_CUSTOMER_MENU = 'VIEW_CUSTOMER_MENU',
  VIEW_FLOOR_PLAN = 'VIEW_FLOOR_PLAN',
  VIEW_RESERVATIONS = 'VIEW_RESERVATIONS',
  VIEW_SALES_REPORTS = 'VIEW_SALES_REPORTS',
  VIEW_INVENTORY = 'VIEW_INVENTORY',
  VIEW_MENU_CATALOGUE = 'VIEW_MENU_CATALOGUE',
  VIEW_AUDIT_TRAIL = 'VIEW_AUDIT_TRAIL',
  VIEW_FEEDBACK = 'VIEW_FEEDBACK',
  VIEW_TASKS = 'VIEW_TASKS',

  MANAGE_ORDERS = 'MANAGE_ORDERS',
  PROCESS_PAYMENTS = 'PROCESS_PAYMENTS',
  PREPARE_ORDERS = 'PREPARE_ORDERS',
  MANAGE_MENU = 'MANAGE_MENU',
  MANAGE_FLOOR = 'MANAGE_FLOOR',
  MANAGE_TASKS = 'MANAGE_TASKS',

  MANAGE_PERSONNEL = 'MANAGE_PERSONNEL',
  MANAGE_ROLES = 'MANAGE_ROLES',
  MANAGE_BILLING = 'MANAGE_BILLING',
  MANAGE_SYSTEM = 'MANAGE_SYSTEM',
}

// =======================
// CORE ENUMS
// =======================

export enum UserStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ACTIVE = 'ACTIVE',
  REJECTED = 'REJECTED',
  SUSPENDED = 'SUSPENDED',
}

import { OrderStatus, PaymentStatus } from './types/firestoreSchema';

export { OrderStatus, PaymentStatus };

export enum MenuItemStatus {
  AVAILABLE = 'AVAILABLE',
  UNAVAILABLE = 'UNAVAILABLE',
}

export enum TableStatus {
  AVAILABLE = 'AVAILABLE',
  OCCUPIED = 'OCCUPIED',
  RESERVED = 'RESERVED',
  PENDING_CLEANING = 'PENDING_CLEANING',
  MAINTENANCE = 'MAINTENANCE',
}

// =======================
// CORE MODELS
// =======================

export interface StaffAddress {
  country?: string;
  region?: string;
  city?: string;
  subCityWoreda?: string;
  kebele?: string;
  specificAddress?: string;
}

export interface StaffPermanentAddress {
  country?: string;
  region?: string;
  city?: string;
  specificAddress?: string;
}

export interface StaffEmergencyContact {
  name?: string;
  relationship?: string;
  phone?: string;
}

export type EmploymentType = 'Permanent' | 'Contract' | 'Temporary' | 'Part-time' | 'Casual';
export type EmploymentStatus = 'Active' | 'On Leave' | 'Suspended' | 'Terminated' | 'Resigned';

export interface UserProfile {
  id?: string;
  uid?: string;
  displayName?: string;
  organizationId?: string | null;
  branchId?: string;
  assignedBranchIds?: string[];
  name: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  phone: string;
  alternativePhone?: string;
  email?: string;
  photoFileName?: string;
  photoStoragePath?: string;
  role: Role;
  status: UserStatus;
  staffCode?: string;
  employeeId?: string;
  gender?: 'Male' | 'Female' | 'Other' | 'Prefer not to say' | '';
  dateOfBirth?: string;
  nationality?: string;
  maritalStatus?: string;
  currentAddress?: StaffAddress;
  permanentAddress?: StaffPermanentAddress;
  permanentSameAsCurrent?: boolean;
  emergencyContact?: StaffEmergencyContact;
  position?: string;
  department?: string;
  dutyStation?: string;
  workAssignment?: string;
  employmentType?: EmploymentType;
  employmentStatus?: EmploymentStatus;
  dateOfJoining?: string;
  employmentEndDate?: string;
  supervisorId?: string;
  supervisorName?: string;
  workSchedule?: string;
  nationalIdOrPassport?: string;
  educationQualification?: string;
  skills?: string;
  certifications?: string;
  previousExperience?: string;
  notes?: string;
  hasLoginAccount?: boolean;
  linkedUserId?: string | null;
  archived?: boolean;
  archivedAt?: number | null;
  archivedBy?: string;
  createdBy?: string;
  createdAt?: number;
  updatedAt?: number;
  sessionId?: string;
  guestAvatar?: string;
  guestColor?: string;
}

export interface SystemConfig {
  initialized: boolean;
  initializedAt: number | null;
  version: string;
  lastMaintenance: number;
}

export type OrganizationPlan = 'BASIC' | 'PRO' | 'ENTERPRISE';
export type OrganizationStatus = 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';

export interface OrganizationSettings {
  currency?: string;
  timezone?: string;
  taxRate?: number;
  customDepartments?: string[];
  customPositions?: string[];
  branches?: string[];
}

export interface OrganizationProfile {
  id: string;
  name: string;
  status: OrganizationStatus;
  plan: OrganizationPlan;
  contactEmail?: string;
  billingProviderId?: string | null;
  trialEndsAt?: number | null;
  subscription?: OrganizationSubscription;
  updatedAt?: number | null;
  settings?: OrganizationSettings;
}

export interface SubscriptionRecord {
  id: string;
  organizationId: string;
  planId: OrganizationPlan;
  status: 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'PENDING';
  currentPeriodStart: number;
  currentPeriodEnd: number;
  cancelAtPeriodEnd: boolean;
  amount?: number;
  currency?: 'ETB';
  txRef?: string;
  processorTransactionId?: string | null;
  channel?: string | null;
  createdAt?: number;
  updatedAt?: number;
}

export interface MenuItemOption {
  name: string;
  priceModifier: number;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  image: string;
  status: MenuItemStatus;
  available: boolean;
  visible_to_guest: boolean;
  options?: MenuItemOption[];
}

export interface MenuCategory {
  id: string;
  name: string;
  icon: string;
  description?: string;
  sortOrder?: number;
  status?: 'ACTIVE' | 'INACTIVE';
}

export interface Ingredient {
  id: string;
  name: string;
  stock: number;
  unit: string;
}

export interface Review {
  id: string;
  orderId: string;
  rating: number;
  comment: string;
  timestamp: number;
}

export enum ReservationStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  SEATED = 'SEATED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  NO_SHOW = 'NO_SHOW',
}

export interface Reservation {
  id: string;
  organizationId?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  tableId: string;
  tableNumber?: string;
  timestamp: number;
  durationMinutes?: number;
  status: ReservationStatus;
  guests: number;
  specialRequests?: string;
  orderId?: string;
  orderIds?: string[];
  seatedAt?: number;
  completedAt?: number;
  updatedAt?: number;
}

export interface CartItem extends MenuItem {
  cartId: string;
  quantity: number;
  selectedOptions: MenuItemOption[];
  notes?: string;
  groupId?: string;
  groupName?: string;
  recipeId?: string;
  recipeVersion?: number;
  resourceSnapshot?: any;
  snapshotCapturedAt?: number;
}

export interface Order {
  id: string;
  tableId?: string;
  reservationId?: string;
  partySize?: number;
  customerId?: string;
  customerName?: string;
  items: CartItem[];
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: 'CASH' | 'CARD' | 'TELEBIRR' | 'CHAPA' | string;
  txRef?: string;
  processorTransactionId?: string;
  paymentChannel?: string;
  currency?: string;
  total: number;
  timestamp: number;
  updatedAt?: number;
  preparingStartedAt?: number;
  createdBy: Role;
  guestAvatar?: string;
  guestColor?: string;
  branchId?: string;
  paymentTiming?: 'PAY_NOW' | 'PAY_AFTER';
  idempotencyKey?: string;
  sessionId?: string;
  statusHistory?: Array<{
    status: OrderStatus | string;
    at: number;
    by: string;
    role?: string;
    note?: string;
  }>;
  inventoryPostingStatus?: string;
  grandTotal?: number;
}

export interface RoleDefinition {
  id: Role;
  name: string;
  isSystem: boolean;
  permissions: Permission[];
}

export interface Table {
  id: string;
  number: string;
  x: number;
  y: number;
  capacity: number;
  status: TableStatus;
  shape: 'CIRCLE' | 'SQUARE' | 'RECTANGLE';
  zoneId?: string;
  assignedStaffId?: string;
  assignedStaffName?: string;
}

export interface AuditLog {
  id: string;
  timestamp: number;
  userRole: Role;
  userIdentifier: string;
  action: string;
  targetEntityType: string;
  targetEntityId: string;
  outcome: ActionOutcome;
  notes?: string;
}

export enum ActionOutcome {
  SUCCESS = 'SUCCESS',
  FAILURE = 'FAILURE',
  WARNING = 'WARNING',
}

export type EntityType = 'Order' | 'User' | 'Table' | 'MenuItem' | 'Category' | 'RoleDefinition' | 'Task' | 'InventoryItem' | 'Shift';

export enum ShiftStatus {
  ACTIVE = 'ACTIVE',
  ON_BREAK = 'ON_BREAK',
  COMPLETED = 'COMPLETED',
  FORCE_CLOSED = 'FORCE_CLOSED',
}

export interface CashDrawerAdjustment {
  id: string;
  type: 'CASH_IN' | 'CASH_OUT' | 'SAFE_DROP';
  amount: number;
  reason: string;
  timestamp: number;
  recordedBy: string;
}

export interface ShiftRecord {
  id: string;
  organizationId: string;
  staffId: string;
  staffName: string;
  staffCode?: string;
  role: Role;
  stationName?: string;
  drawerEnabled: boolean;
  status: ShiftStatus;
  checkInAt: number;
  checkOutAt?: number;
  breakStartedAt?: number | null;
  totalBreakMs: number;
  openingFloat: number;
  cashSalesTotal: number;
  adjustments: CashDrawerAdjustment[];
  expectedCash: number;
  closingCash?: number;
  cashVariance?: number;
  notes?: string;
  closedBy?: string;
  closedByName?: string;
}

export enum TaskPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
}

export enum TaskStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  assignedToCode?: string;
  assignedToName?: string;
  createdAt: number;
  updatedAt: number;
  dueDate?: number;
  createdByCode: string;
}
