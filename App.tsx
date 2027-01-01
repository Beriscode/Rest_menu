
import React, { useState, useMemo, Suspense, useCallback, useEffect, useRef } from 'react';
import { ROLE_PERMISSIONS } from './shared/permissions';
import { 
  Role, 
  Order, 
  OrderStatus, 
  MenuItem, 
  MenuCategory, 
  CartItem,
  PaymentStatus,
  AuditLog,
  ActionOutcome,
  EntityType,
  UserStatus,
  UserProfile,
  Permission,
  RoleDefinition,
  Table,
  SystemConfig,
  Task,
  TaskPriority,
  TaskStatus,
  STAFF_ROLES,
  MenuItemStatus,
  TableStatus,
  Ingredient,
  ShiftRecord,
  ShiftStatus,
  CashDrawerAdjustment,
  OrganizationProfile,
  OrganizationStatus,
  SubscriptionRecord,
  Reservation,
  ReservationStatus
} from './types';
import type { ReservationFormPayload } from './components/ReservationsPanel';
import {
  doc as firestoreDoc,
  getDoc as firestoreGetDoc,
  onSnapshot as firestoreOnSnapshot,
  updateDoc as firestoreUpdateDoc,
  where as firestoreWhere,
  writeBatch as firestoreWriteBatch,
  increment as firestoreIncrement,
  arrayUnion as firestoreArrayUnion
} from 'firebase/firestore';
import { db as firestoreDb } from './lib/firebase';
import { isOrganizationSuspended, normalizePlan } from './lib/planEntitlements';
import { resolveEffectiveSubscription } from './config/subscriptionPlans';
import { isServerApiEnabled, SERVER_API_UNAVAILABLE_MESSAGE } from './lib/hostingCapabilities';
import {
  CHAPA_ENABLED,
  DEFAULT_BRANCH_ID,
  resolveActiveBranchId,
  matchesActiveBranch,
  isPayNowUnpaidOrder,
  isReadOnlySystemAdminRole,
  generateIdempotencyKey
} from './lib/featureFlags';
import { ensureOpenGuestSession, clearGuestSession } from './services/guestSessionService';
import { DisplayScaleControl } from './contexts/DisplayScaleContext';
import {
  SupportAccessModal,
  getStoredSupportSession,
  clearStoredSupportSession,
  type ActiveSupportSession
} from './components/SupportAccessModal';
import { verifyChapaPayment, verifySubscriptionPayment } from './services/paymentService';
import { RESTAURANT_NAME } from './constants';
import { useAuth } from './contexts/AuthContext';
import { useMockTenant } from './contexts/MockTenantContext';
import { MockTenantSwitcher } from './components/MockTenantSwitcher';
import { useRole } from './hooks/useRole';
import { useTranslation } from './hooks/useTranslation';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { SettingsHubView } from './components/SettingsHubView';
import { ProtectedRoute } from './components/ProtectedRoute';
import { InitializationBlocker } from './components/InitializationBlocker';
import { LoginScreen } from './components/LoginScreen';
import { logoutUser } from './utils/auth';
import { db } from './services/databaseService';
import { canManageSystem } from './roleUtils';
import { firestore } from './services/firestoreService';
import { auth, functions } from './lib/firebase';
import { httpsCallable } from 'firebase/functions';
import { captureOrderItemSnapshot } from './services/orderSnapshotService';
import { InventoryPostingEngine } from './services/inventoryPostingEngine';
import { 
    ClearCartConfirmationModal,
    AssistantModal, 
    OptionSelectionModal,
    TableSelectionModal,
    ReceiptModal,
    CustomerHistoryModal,
    LogoutConfirmationModal,
    ChapaCheckoutModal,
    ChapaPaymentCompletionPayload
} from './components/Modals';
import { QRScannerModal } from './components/QRScannerModal';
import { ShiftDrawerModal, computeExpectedCash } from './components/ShiftDrawerModal';
import { SplashScreen } from './components/RestMenuLogo';
import { AppFooter } from './components/AppFooter';
import { HelpGuideModal } from './components/HelpGuideModal';
import { LocationMapModal } from './components/LocationMapModal';
import { GuestReservationModal } from './components/GuestReservationModal';
import { sanitizeOrganizationId } from './services/authService';
import type { PublicBusinessLocationDoc } from './types/firestoreSchema';
import { StaffProfileFormValues } from './components/PersonnelFormModal';
import { uploadStaffPhoto, deleteStaffPhoto } from './services/fileService';
import {
  generateStaffDocumentId,
  getStaffDisplayName,
  mapEmploymentStatusToUserStatus,
} from './shared/personnelConstants';

const POSView = React.lazy(() => import('./views/POSView'));
const KDSView = React.lazy(() => import('./views/KDSView'));
const AdminView = React.lazy(() => import('./views/AdminView'));
const ProfileView = React.lazy(() => import('./views/ProfileView').then(module => ({ default: module.ProfileView })));
const MapOverlayView = React.lazy(() => import('./views/MapOverlayView').then(m => ({ default: m.MapOverlayView })));

const POS_ACCESS: Role[] = ['waiter', 'cashier', 'manager', 'supervisor', 'owner', 'system_admin'];
const KDS_ACCESS: Role[] = ['kitchen', 'manager', 'supervisor', 'owner', 'system_admin'];
const ADMIN_ACCESS: Role[] = ['manager', 'owner', 'system_admin'];
const RESERVATIONS_ACCESS: Role[] = ['supervisor', 'manager', 'owner', 'system_admin'];
const STAFF_VIEW_ACCESS: Role[] = ['waiter', 'cashier', 'kitchen', 'viewer', 'supervisor', 'manager', 'owner', 'system_admin'];

const SECTION_PERMISSION_MAP: Record<string, Permission> = {
  POS: Permission.VIEW_POS,
  KDS: Permission.VIEW_KDS,
  CUSTOMER: Permission.VIEW_CUSTOMER_MENU,
  ADMIN_FLOOR: Permission.VIEW_FLOOR_PLAN,
  ADMIN_RESERVATIONS: Permission.VIEW_RESERVATIONS,
  ADMIN_TASKS: Permission.VIEW_TASKS,
  ADMIN_SALES: Permission.VIEW_SALES_REPORTS,
  ADMIN_INVENTORY: Permission.VIEW_INVENTORY,
  ADMIN_MENU: Permission.VIEW_MENU_CATALOGUE,
  ADMIN_STAFF: Permission.MANAGE_PERSONNEL,
  ADMIN_APPROVALS: Permission.MANAGE_PERSONNEL,
  ADMIN_ROLES: Permission.MANAGE_ROLES,
  ADMIN_AUDIT: Permission.VIEW_AUDIT_TRAIL,
  ADMIN_BILLING: Permission.MANAGE_BILLING,
  MAP_OVERLAY: Permission.VIEW_FLOOR_PLAN,
};

const getDefaultViewForRole = (role?: Role | null): string => {
  switch (role) {
    case 'guest':
      return 'CUSTOMER';
    case 'kitchen':
      return 'KDS';
    case 'viewer':
      return 'CUSTOMER';
    case 'manager':
    case 'owner':
    case 'system_admin':
      return 'ADMIN_SALES';
    case 'waiter':
    case 'cashier':
    case 'supervisor':
    default:
      return 'POS';
  }
};

const DEFAULT_ROLES: RoleDefinition[] = [
  { id: 'system_admin', name: 'System Administrator', isSystem: true, permissions: [...ROLE_PERMISSIONS.system_admin] as Permission[] },
  { id: 'owner', name: 'Restaurant Owner', isSystem: true, permissions: [...ROLE_PERMISSIONS.owner] as Permission[] },
  { id: 'manager', name: 'Manager', isSystem: true, permissions: [...ROLE_PERMISSIONS.manager] as Permission[] },
  { id: 'supervisor', name: 'Supervisor', isSystem: true, permissions: [...ROLE_PERMISSIONS.supervisor] as Permission[] },
  { id: 'waiter', name: 'Service Staff', isSystem: true, permissions: [...ROLE_PERMISSIONS.waiter] as Permission[] },
  { id: 'cashier', name: 'Cashier', isSystem: true, permissions: [...ROLE_PERMISSIONS.cashier] as Permission[] },
  { id: 'kitchen', name: 'Kitchen Staff', isSystem: true, permissions: [...ROLE_PERMISSIONS.kitchen] as Permission[] },
  { id: 'viewer', name: 'Viewer', isSystem: true, permissions: [...ROLE_PERMISSIONS.viewer] as Permission[] },
  { id: 'guest', name: 'Guest Client', isSystem: true, permissions: [...ROLE_PERMISSIONS.guest] as Permission[] }
];

const CART_STORAGE_KEY = 'irsw_active_cart';
const PREFS_VIEW_KEY = 'irsw_active_view';
const PREFS_SIDEBAR_KEY = 'irsw_sidebar_collapsed';
const PREFS_THEME_KEY = 'irsw_theme';
const GUEST_ORDERS_STORAGE_PREFIX = 'irsw_guest_orders_';
const SESSION_SHIFTS_PREFIX = 'irsw_staff_shifts_';

const loadSessionShifts = (orgId?: string | null, uid?: string | null): ShiftRecord[] => {
  if (!orgId || !uid || typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(`${SESSION_SHIFTS_PREFIX}${orgId}_${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveSessionShifts = (orgId: string | undefined | null, uid: string | undefined | null, records: ShiftRecord[]): void => {
  if (!orgId || !uid || typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(`${SESSION_SHIFTS_PREFIX}${orgId}_${uid}`, JSON.stringify(records.slice(0, 60)));
  } catch {}
};

const ALLOWED_SHIFT_ROLES = new Set([
  'system_admin',
  'owner',
  'manager',
  'supervisor',
  'cashier',
  'waiter',
  'kitchen',
  'viewer'
]);

const normalizeShiftRole = (role?: Role | string | null): string => {
  const normalized = String(role || '').toLowerCase();
  return ALLOWED_SHIFT_ROLES.has(normalized) ? normalized : 'waiter';
};

const canUseShiftControls = (role?: Role | string | null): boolean => {
  const normalized = String(role || '').toLowerCase();
  return Boolean(normalized && normalized !== 'guest' && normalized !== 'viewer');
};

const canForceCloseShiftRole = (role?: Role | string | null): boolean => {
  const normalized = String(role || '').toLowerCase();
  return ['owner', 'manager', 'system_admin'].includes(normalized);
};

const isPermissionDeniedError = (err: any): boolean =>
  (err as any)?.code === 'permission-denied' ||
  String(err?.message || '').includes('Missing or insufficient permissions');

const mapShiftDoc = (doc: any): ShiftRecord => {
  const openingFloat = Number(doc.openingFloat || 0);
  const cashSalesTotal = Number(doc.cashSalesTotal || 0);
  const adjustments: CashDrawerAdjustment[] = Array.isArray(doc.adjustments) ? doc.adjustments : [];
  const expectedCash =
    typeof doc.expectedCash === 'number'
      ? Math.max(0, Math.round(doc.expectedCash * 100) / 100)
      : computeExpectedCash(openingFloat, cashSalesTotal, adjustments);
  return {
    id: doc.id,
    organizationId: doc.organizationId,
    staffId: doc.staffId,
    staffName: doc.staffName || 'Staff Member',
    staffCode: doc.staffCode,
    role: (doc.role as Role) || 'waiter',
    stationName: doc.stationName || 'Main Terminal',
    drawerEnabled: Boolean(doc.drawerEnabled),
    status: (doc.status as ShiftStatus) || ShiftStatus.ACTIVE,
    checkInAt: Number(doc.checkInAt || doc.createdAt || Date.now()),
    checkOutAt: typeof doc.checkOutAt === 'number' ? doc.checkOutAt : undefined,
    breakStartedAt: doc.breakStartedAt ?? null,
    totalBreakMs: Number(doc.totalBreakMs || 0),
    openingFloat,
    cashSalesTotal,
    adjustments,
    expectedCash,
    closingCash: typeof doc.closingCash === 'number' ? doc.closingCash : undefined,
    cashVariance: typeof doc.cashVariance === 'number' ? doc.cashVariance : undefined,
    notes: doc.notes,
    closedBy: doc.closedBy,
    closedByName: doc.closedByName
  };
};

const loadGuestSessionOrders = (uid?: string | null): Order[] => {
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(`${GUEST_ORDERS_STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveGuestSessionOrders = (uid: string | undefined | null, orders: Order[]): void => {
  if (!uid || typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(`${GUEST_ORDERS_STORAGE_PREFIX}${uid}`, JSON.stringify(orders.slice(0, 50)));
  } catch {}
};

const App = () => {
  const { t } = useTranslation();
  const mock = useMockTenant();
  const { user: authUser, updateUser: setUser, loading: rawAuthLoading, authError: rawAuthError, guestNotice, clearGuestNotice, retryInit, bootstrapSystemAdmin, logout: authLogout } = useAuth();
  const user = mock.isMockModeActive ? mock.mockUser : authUser;
  const isAuthLoading = mock.isMockModeActive ? false : rawAuthLoading;
  const authError = mock.isMockModeActive ? null : rawAuthError;
  const isLiveManagerOrAdmin = Boolean(
    authUser && ['owner', 'manager', 'system_admin'].includes(String(authUser.role || '').toLowerCase())
  );
  const canShowDemoSimulator = mock.isMockModeActive || !authUser || isLiveManagerOrAdmin;
  const isReadOnlyAdmin = !mock.isMockModeActive && isReadOnlySystemAdminRole(user?.role);
  const activeBranchId = resolveActiveBranchId(
    user?.branchId,
    mock.isMockModeActive ? mock.activeBranch : null,
    user?.assignedBranchIds
  );
  const assignedBranchIdsKey = Array.isArray(user?.assignedBranchIds)
    ? `list:${[...new Set(user.assignedBranchIds.map(b => (typeof b === 'string' ? b.trim() : '')).filter(Boolean))].sort().join('|')}`
    : 'absent';
  const [activeGuestSessionId, setActiveGuestSessionId] = useState<string | null>(null);
  const [supportSession, setSupportSession] = useState<ActiveSupportSession | null>(null);
  const orderIdempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isReadOnlyAdmin || !user?.organizationId) {
      setSupportSession(null);
      return;
    }
    setSupportSession(getStoredSupportSession(user.organizationId));
  }, [isReadOnlyAdmin, user?.organizationId]);

  useEffect(() => {
    if (mock.isMockModeActive || !user || user.role !== 'guest' || !user.organizationId || !user.uid) {
      setActiveGuestSessionId(null);
      return;
    }
    let cancelled = false;
    void ensureOpenGuestSession({
      organizationId: user.organizationId,
      branchId: activeBranchId,
      tableId: pendingDeepLinkRef.current.table || undefined,
      guestUid: user.uid,
      guestName: user.name,
    }).then((meta) => {
      if (!cancelled) {
        setActiveGuestSessionId(meta.sessionId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mock.isMockModeActive, user?.role, user?.organizationId, user?.uid, user?.name, activeBranchId]);
  
  const pendingDeepLinkRef = useRef<{ item: string | null; table: string | null; category: string | null }>(
    (() => {
      try {
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          return {
            item: params.get('item'),
            table: params.get('table'),
            category: params.get('category'),
          };
        }
      } catch (e) {}
      return { item: null, table: null, category: null };
    })()
  );
  const [deepLinkCategoryParam, setDeepLinkCategoryParam] = useState<string | null>(() => pendingDeepLinkRef.current.category);

  const [activeView, setActiveView] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.has('item') || urlParams.has('category') || urlParams.has('table') || urlParams.get('view') === 'CUSTOMER') {
          return 'CUSTOMER';
        }
      }
      return localStorage.getItem(PREFS_VIEW_KEY) || 'LANDING';
    }
    catch { return 'LANDING'; }
  });
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [historicalOrders, setHistoricalOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const savedCart = localStorage.getItem(CART_STORAGE_KEY);
      return savedCart ? JSON.parse(savedCart) : [];
    } catch (err) {
      console.error("[IRSW Core] Cart restoration failed:", err);
      return [];
    }
  });

  const [tables, setTables] = useState<Table[]>([]);
  const [tablesLoading, setTablesLoading] = useState(true);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [roleDefinitions, setRoleDefinitions] = useState<RoleDefinition[]>(DEFAULT_ROLES);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [reservationsLoading, setReservationsLoading] = useState(false);
  const [reservationsError, setReservationsError] = useState<string | null>(null);
  const [activeReservationContext, setActiveReservationContext] = useState<{
    reservationId: string;
    tableId?: string;
    tableNumber?: string;
    guestName: string;
    partySize: number;
  } | null>(null);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const isSubmittingOrderRef = useRef(false);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [systemConfig, setSystemConfig] = useState<SystemConfig | null>(null);
  const [staffList, setStaffList] = useState<UserProfile[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [shifts, setShifts] = useState<ShiftRecord[]>([]);
  const [orgProfile, setOrgProfile] = useState<OrganizationProfile | null>(null);
  const [subscriptionRecords, setSubscriptionRecords] = useState<SubscriptionRecord[]>([]);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [isBannerMinimized, setIsBannerMinimized] = useState(false);
  const [networkLatency, setNetworkLatency] = useState(24);
  const [bootstrapOrgName, setBootstrapOrgName] = useState('Rest_Menu Main Branch');
  const [isBootstrappingAdmin, setIsBootstrappingAdmin] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const auditWriteBlockedRef = useRef(false);
  const shiftWriteBlockedRef = useRef(false);

  useEffect(() => {
    auditWriteBlockedRef.current = false;
    shiftWriteBlockedRef.current = false;
  }, [user?.uid, user?.organizationId]);

  useEffect(() => {
    if (!mock.isMockModeActive) {
      setIsBannerMinimized(false);
    }
  }, [mock.isMockModeActive]);

  const activeUserShift = useMemo(() => {
    if (!user?.uid || !canUseShiftControls(user.role)) return null;
    return (
      shifts.find(
        s =>
          s.staffId === user.uid &&
          (s.status === ShiftStatus.ACTIVE || s.status === ShiftStatus.ON_BREAK)
      ) || null
    );
  }, [shifts, user?.uid, user?.role]);

  const logAction = useCallback((action: string, entityType: EntityType, entityId: string, outcome: ActionOutcome, notes?: string) => {
    const newLog: AuditLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      timestamp: Date.now(),
      userRole: user?.role || 'guest',
      userIdentifier: user?.name || 'Anonymous',
      action,
      targetEntityType: entityType,
      targetEntityId: entityId,
      outcome,
      notes
    };
    setAuditLogs(prev => [newLog, ...prev].slice(0, 200));

    if (mock.isMockModeActive) {
      mock.addMockAuditLog(action, entityType, entityId, notes);
      return;
    }

    if (user?.organizationId && user?.uid && user.role !== 'guest' && auth?.currentUser && !auditWriteBlockedRef.current) {
      firestore.auditLogs.create(
        user.organizationId,
        {
          action,
          entityType,
          entityId: entityId || 'N/A',
          timestamp: newLog.timestamp,
          userRole: String(newLog.userRole),
          userIdentifier: newLog.userIdentifier,
          targetEntityType: entityType,
          targetEntityId: entityId || 'N/A',
          outcome: outcome === ActionOutcome.SUCCESS ? 'SUCCESS' : 'FAILURE',
          notes: notes || ''
        },
        user.uid,
        { silentOnPermissionDenied: true }
      ).catch(err => {
        if ((err as any)?.code === 'permission-denied' || String(err?.message || '').includes('Missing or insufficient permissions')) {
          auditWriteBlockedRef.current = true;
        }
        console.warn('[Audit] Firestore audit log write skipped:', err?.message || err);
      });
    }
  }, [user, mock.isMockModeActive, mock.addMockAuditLog]);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem(PREFS_SIDEBAR_KEY) === 'true'; }
    catch { return false; }
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try { return (localStorage.getItem(PREFS_THEME_KEY) as 'light' | 'dark') || 'light'; }
    catch { return 'light'; }
  });

  const [initTimeout, setInitTimeout] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!systemConfig) setInitTimeout(true);
    }, 20000);
    return () => clearTimeout(timer);
  }, [systemConfig]);

  // Persistence Effects (skipped during Mock Test Mode to avoid tenant cross-talk in localStorage)
  useEffect(() => {
    if (mock.isMockModeActive) return;
    try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart)); } catch (e) {}
  }, [cart, mock.isMockModeActive]);

  useEffect(() => {
    if (mock.isMockModeActive) return;
    try { localStorage.setItem(PREFS_VIEW_KEY, activeView); } catch (e) {}
  }, [activeView, mock.isMockModeActive]);

  useEffect(() => {
    try { localStorage.setItem(PREFS_SIDEBAR_KEY, String(isSidebarCollapsed)); } catch (e) {}
  }, [isSidebarCollapsed]);

  useEffect(() => {
    try { localStorage.setItem(PREFS_THEME_KEY, theme); } catch (e) {}
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // Simulated Network Pulse
  useEffect(() => {
    const interval = setInterval(() => {
      setNetworkLatency(prev => {
        const delta = Math.floor(Math.random() * 5) - 2;
        return Math.max(12, Math.min(60, prev + delta));
      });
    }, 4000);
    return () => clearInterval(interval);
  }, []);

  const badges = useMemo(() => ({
    lowStock: ingredients.filter(i => i.stock < 10).length,
    pendingApprovals: activeOrders.filter(o => o.status === OrderStatus.AWAITING_APPROVAL).length,
    pendingPayments: activeOrders.filter(o => o.paymentStatus === PaymentStatus.SUBMITTED).length,
    readyToServe: activeOrders.filter(o => o.status === OrderStatus.READY).length,
    occupiedTables: tables.filter(t => t.status === TableStatus.OCCUPIED).length,
    feedbackCount: 0,
    pendingReservations: reservations.filter(r => r.status === ReservationStatus.PENDING).length,
    pendingStaff: staffList.filter(s => !s.archived && s.status === UserStatus.PENDING_APPROVAL).length,
    activeTasks: tasks.filter(t => t.status !== TaskStatus.COMPLETED && t.status !== TaskStatus.CANCELLED).length,
  }), [activeOrders, tables, staffList, tasks, ingredients, reservations]);

  useEffect(() => {
    if (user && canManageSystem(user.role)) {
      db.getSystemConfig(user.role)
        .then(setSystemConfig)
        .catch(() => {
          setSystemConfig({ initialized: true, initializedAt: Date.now(), version: 'v5.3.0', lastMaintenance: Date.now() });
        });
    } else {
      setSystemConfig({ initialized: true, initializedAt: Date.now(), version: 'v5.3.0', lastMaintenance: Date.now() });
    }
  }, [user]);

  // Dedicated per-slice sync effects for Demo Simulator Mode (zero Firestore listeners)
  // Decoupled so appending an audit log never overwrites orders, shifts, ingredients, tasks, staff, or role edits.
  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setMenu(mock.records);
    setMenuError(null);
    setMenuLoading(false);
  }, [mock.isMockModeActive, mock.records]);

  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setCategories(mock.categories);
    setCategoriesError(null);
    setCategoriesLoading(false);
  }, [mock.isMockModeActive, mock.categories]);

  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setTables(mock.tables);
    setTablesError(null);
    setTablesLoading(false);
  }, [mock.isMockModeActive, mock.tables]);

  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setIngredients(mock.ingredients);
    setInventoryError(null);
    setInventoryLoading(false);
  }, [mock.isMockModeActive, mock.ingredients]);

  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setActiveOrders(mock.orders);
    setHistoricalOrders([]);
    setOrdersError(null);
    setOrdersLoading(false);
  }, [mock.isMockModeActive, mock.orders]);

  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setStaffList(mock.users);
    setStaffError(null);
    setStaffLoading(false);
  }, [mock.isMockModeActive, mock.users]);

  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setAuditLogs(mock.auditLogs);
  }, [mock.isMockModeActive, mock.auditLogs]);

  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setTasks(mock.tasks);
  }, [mock.isMockModeActive, mock.tasks]);

  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setOrgProfile(mock.mockOrgProfile);
  }, [mock.isMockModeActive, mock.mockOrgProfile]);

  // Reset simulator-only shifts, role definitions, and subscriptions only on tenant, role, mode, or seed reset
  useEffect(() => {
    if (!mock.isMockModeActive) return;
    setShifts([]);
    setRoleDefinitions(DEFAULT_ROLES);
    setSubscriptionRecords([]);
  }, [mock.isMockModeActive, mock.activeTenantId, mock.activeRole, mock.resetCounter]);

  useEffect(() => {
    if (mock.isMockModeActive) return;
    if (!user || !user.uid || !user.organizationId) {
      setCategories([]);
      setCategoriesError('Organization not assigned');
      setCategoriesLoading(false);
      return;
    }

    // Unauthenticated QR guests stay empty in live mode until signed in or using explicit Demo Simulation
    if (user.role === 'guest' && !auth?.currentUser) {
      setCategories([]);
      setCategoriesError(null);
      setCategoriesLoading(false);
      setTables([]);
      setTablesError(null);
      setTablesLoading(false);
      setMenu([]);
      setMenuError(null);
      setMenuLoading(false);
      setIngredients([]);
      setInventoryError(null);
      setInventoryLoading(false);
      setActiveOrders([]);
      setOrdersError(null);
      setOrdersLoading(false);
      setStaffList([]);
      setStaffError(null);
      setStaffLoading(false);
      setAuditLogs([]);
      setTasks([]);
      setRoleDefinitions(DEFAULT_ROLES);
      setShifts([]);
      setOrgProfile(null);
      setSubscriptionRecords([]);
      return;
    }

    const isReadOnlyViewer = user.role === 'viewer';
    const isRestrictedNonStaff = user.role === 'guest' || isReadOnlyViewer;

    setCategoriesLoading(true);
    setCategoriesError(null);
    setMenuError(null);
    setInventoryError(null);
    setOrdersError(null);
    const unsubscribeCategories = firestore.categories.subscribe(
      user.organizationId,
      async (data) => {
        if (data.length === 0) {
          setCategories([]);
          setCategoriesLoading(false);
          setCategoriesError(null);
        } else {
          const sorted = [...data].sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          setCategories(sorted.map((cat: any) => ({
            id: cat.id,
            name: cat.name,
            icon: cat.icon || 'fa-utensils',
            description: cat.description || '',
            sortOrder: Number.isFinite(Number(cat.sortOrder)) ? Number(cat.sortOrder) : 0,
            status: cat.status || 'ACTIVE',
          })) as MenuCategory[]);
          setCategoriesLoading(false);
          setCategoriesError(null);
        }
      },
      (err: any) => {
        console.error('Categories subscription error:', {
          path: `organizations/${user.organizationId}/categories`,
          organizationId: user.organizationId,
          role: user.role,
          uid: user.uid,
          branchId: activeBranchId,
          code: err?.code,
          message: err?.message || String(err),
        });
        if (user.role === 'guest') {
          setCategories([]);
          setCategoriesError(null);
          setCategoriesLoading(false);
        } else {
          setCategoriesError(`[categories${err?.code ? ` / ${err.code}` : ''}] ${err.message || 'Failed to load categories'}`);
          setCategoriesLoading(false);
        }
      }
    );

    setTablesLoading(true);
    const unsubscribeTables = firestore.tables.subscribe(
      user.organizationId,
      async (data) => {
        if (data.length === 0) {
          setTables([]);
          setTablesLoading(false);
          setTablesError(null);
        } else {
          const mappedTables: Table[] = data
            .filter(doc => matchesActiveBranch(doc.branchId, activeBranchId))
            .map(doc => ({
              id: doc.id,
              number: doc.name.replace(/^Table\s+/i, ''),
              x: doc.positionX,
              y: doc.positionY,
              capacity: doc.capacity,
              status: doc.status as TableStatus,
              shape: doc.shape as any,
              ...(doc.zoneId ? { zoneId: doc.zoneId } : {}),
            }));
          const sorted = mappedTables.sort((a,b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
          setTables(sorted);
          setTablesLoading(false);
          setTablesError(null);
        }
      },
      (err: any) => {
        console.error('Tables subscription error:', err);
        if (user.role === 'guest') {
          setTables([]);
          setTablesError(null);
          setTablesLoading(false);
        } else {
          setTablesError(err.message || 'Failed to sync tables');
          setTablesLoading(false);
        }
      }
    );

    setMenuLoading(true);
    const handleMenuData = async (data: any[]) => {
      if (data.length === 0) {
        setMenu([]);
        setMenuLoading(false);
        setMenuError(null);
      } else {
        const mappedMenu: MenuItem[] = data.map(doc => ({
          id: doc.id,
          categoryId: doc.categoryId,
          name: doc.name,
          description: doc.description || '',
          price: doc.price,
          image: doc.imageUrl || 'https://picsum.photos/200/200?random=' + Math.floor(Math.random() * 10),
          status: doc.status === 'AVAILABLE' ? MenuItemStatus.AVAILABLE : MenuItemStatus.UNAVAILABLE,
          available: doc.status !== 'UNAVAILABLE' && doc.status !== 'ARCHIVED',
          visible_to_guest: (doc as any).visible_to_guest ?? true,
          options: Array.isArray(doc.options)
            ? doc.options
                .filter((o: any) => o && typeof o === 'object')
                .map((o: any) => {
                  const rawMod = Number(o.priceModifier ?? o.price ?? 0);
                  return {
                    name: String(o.name || 'Option'),
                    priceModifier: Number.isFinite(rawMod) ? rawMod : 0
                  };
                })
            : []
        }));
        const sorted = mappedMenu.sort((a,b) => a.categoryId.localeCompare(b.categoryId) || a.name.localeCompare(b.name));
        setMenu(sorted);
        setMenuLoading(false);
        setMenuError(null);
      }
    };
    const handleMenuError = (err: any) => {
      console.error('MenuItems subscription error:', {
        path: `organizations/${user.organizationId}/menuItems`,
        organizationId: user.organizationId,
        role: user.role,
        uid: user.uid,
        branchId: activeBranchId,
        code: err?.code,
        message: err?.message || String(err),
      });
      if (user.role === 'guest') {
        setMenu([]);
        setMenuError(null);
        setMenuLoading(false);
      } else {
        setMenuError(`[menuItems${err?.code ? ` / ${err.code}` : ''}] ${err.message || 'Failed to sync menu items'}`);
        setMenuLoading(false);
      }
    };
    const unsubscribeMenu = user.role === 'guest'
      ? firestore.menuItems.subscribeQuery(
          user.organizationId,
          { where: [{ field: 'visible_to_guest', operator: '==', value: true }] },
          handleMenuData,
          handleMenuError
        )
      : firestore.menuItems.subscribe(
          user.organizationId,
          handleMenuData,
          handleMenuError
        );

    const isOrgWideRole = ['owner', 'tenant_admin', 'system_admin'].includes(String(user.role || '').toLowerCase());
    const hasExplicitAssignedBranches = Array.isArray(user.assignedBranchIds);
    const staffBranchIds: string[] = isOrgWideRole
      ? []
      : hasExplicitAssignedBranches
        ? Array.from(
            new Set(
              (user.assignedBranchIds || [])
                .map(b => (typeof b === 'string' ? b.trim() : ''))
                .filter(Boolean)
            )
          )
        : Array.from(
            new Set(
              [user.branchId, activeBranchId]
                .map(b => (typeof b === 'string' ? b.trim() : ''))
                .filter(Boolean)
            )
          ).slice(0, 1);

    setInventoryLoading(!isRestrictedNonStaff);
    if (isRestrictedNonStaff) {
      setIngredients([]);
      setInventoryError(null);
    }
    const handleInventoryData = (data: any[]) => {
      if (data.length === 0) {
        setIngredients([]);
        setInventoryLoading(false);
        setInventoryError(null);
      } else {
        const mappedIngredients: Ingredient[] = data
          .filter(doc => matchesActiveBranch(doc.branchId, activeBranchId))
          .map(doc => ({
            id: doc.id,
            name: doc.name,
            stock: doc.currentStock,
            unit: doc.unitOfMeasure
          }));
        const sorted = mappedIngredients.sort((a, b) => a.name.localeCompare(b.name));
        setIngredients(sorted);
        setInventoryLoading(false);
        setInventoryError(null);
      }
    };
    const handleInventoryError = (err: any) => {
      console.error('Inventory subscription error:', {
        path: `organizations/${user.organizationId}/inventory`,
        organizationId: user.organizationId,
        role: user.role,
        uid: user.uid,
        branchId: activeBranchId,
        staffBranchIds,
        code: err?.code,
        message: err?.message || String(err),
      });
      setInventoryError(err.message || 'Failed to sync inventory');
      setInventoryLoading(false);
    };

    let unsubscribeInventory: () => void = () => {};
    if (!isRestrictedNonStaff) {
      if (isOrgWideRole) {
        unsubscribeInventory = firestore.inventory.subscribe(
          user.organizationId,
          handleInventoryData,
          handleInventoryError
        );
      } else if (staffBranchIds.length === 0) {
        setIngredients([]);
        setInventoryLoading(false);
        setInventoryError(null);
      } else if (staffBranchIds.length === 1) {
        unsubscribeInventory = firestore.inventory.subscribe(
          user.organizationId,
          handleInventoryData,
          handleInventoryError,
          [firestoreWhere('branchId', '==', staffBranchIds[0])]
        );
      } else {
        const docsByBranch = new Map<string, any[]>();
        const flushInventory = () => {
          const byId = new Map<string, any>();
          docsByBranch.forEach(branchDocs => {
            branchDocs.forEach(d => byId.set(d.id, d));
          });
          handleInventoryData(Array.from(byId.values()));
        };
        const unsubs = staffBranchIds.map(branchId =>
          firestore.inventory.subscribe(
            user.organizationId!,
            (branchDocs) => {
              docsByBranch.set(branchId, branchDocs);
              flushInventory();
            },
            handleInventoryError,
            [firestoreWhere('branchId', '==', branchId)]
          )
        );
        unsubscribeInventory = () => {
          unsubs.forEach(unsub => unsub());
        };
      }
    }

    setOrdersLoading(!isReadOnlyViewer);
    if (isReadOnlyViewer) {
      setActiveOrders([]);
      setOrdersError(null);
    }
    const activeOrderStatuses = ['AWAITING_APPROVAL', 'PENDING', 'PREPARING', 'READY', 'SERVED'];
    const mapOrderDoc = (doc: any): Order => ({
      id: doc.id,
      tableId: doc.tableId,
      branchId: doc.branchId,
      paymentTiming: doc.paymentTiming,
      idempotencyKey: doc.idempotencyKey,
      sessionId: doc.sessionId || doc.guestSessionId,
      statusHistory: Array.isArray(doc.statusHistory) ? doc.statusHistory : undefined,
      reservationId: doc.reservationId,
      partySize: typeof doc.partySize === 'number' ? doc.partySize : undefined,
      customerId: doc.customerId,
      customerName: doc.customerName,
      status: doc.status as OrderStatus,
      paymentStatus: doc.paymentStatus as PaymentStatus,
      paymentMethod: doc.paymentMethod,
      txRef: doc.txRef,
      processorTransactionId: doc.processorTransactionId,
      paymentChannel: doc.paymentChannel,
      currency: doc.currency,
      total: doc.grandTotal,
      timestamp: doc.createdAt || Date.now(),
      updatedAt: doc.updatedAt,
      preparingStartedAt: doc.preparingStartedAt,
      createdBy: (doc.orderSource as Role) || 'cashier',
      guestAvatar: doc.guestAvatar,
      guestColor: doc.guestColor,
      items: (doc.items || []).map((item: any) => ({
        id: item.menuItemId,
        categoryId: item.legacyCartItem?.categoryId || 'cat_1', // legacy filler
        name: item.name,
        description: item.legacyCartItem?.description || '', // legacy filler
        price: item.unitPrice,
        image: item.legacyCartItem?.image || '', // legacy filler
        status: MenuItemStatus.AVAILABLE,
        available: true,
        visible_to_guest: true,
        cartId: item.id,
        quantity: item.quantity,
        selectedOptions: (item.optionsSelected || []).map((opt: any) => {
          const rawMod = Number(opt?.price ?? opt?.priceModifier ?? 0);
          return {
            id: opt.optionId,
            name: opt.name,
            priceModifier: Number.isFinite(rawMod) ? rawMod : 0,
            isAvailable: true
          };
        }),
        notes: item.notes,
        groupId: item.legacyCartItem?.groupId,
        groupName: item.legacyCartItem?.groupName
      }))
    });

    const handleOrdersError = (err: any) => {
      if (user.role === 'guest') {
        console.warn('Guest orders listener fallback active:', err?.code || err?.message || err);
        const cached = loadGuestSessionOrders(user.uid);
        if (cached.length > 0) {
          setActiveOrders(prev => {
            const byId = new Map<string, Order>();
            [...prev, ...cached].forEach(o => byId.set(o.id, o));
            return Array.from(byId.values()).sort((a, b) => b.timestamp - a.timestamp);
          });
        }
        setOrdersLoading(false);
        setOrdersError(null);
      } else {
        console.error('Orders subscription error:', {
          path: `organizations/${user.organizationId}/orders`,
          organizationId: user.organizationId,
          role: user.role,
          uid: user.uid,
          branchId: activeBranchId,
          staffBranchIds,
          isOrgWideRole,
          hasExplicitAssignedBranches,
          userBranchId: user.branchId,
          userAssignedBranchIds: user.assignedBranchIds,
          code: err?.code,
          message: err?.message || String(err),
        });
        const branchLabel = isOrgWideRole ? 'org-wide' : `branch=${staffBranchIds.join(',') || 'none'}`;
        setOrdersError(`[orders (${branchLabel})${err?.code ? ` / ${err.code}` : ''}] ${err.message || 'Failed to sync active orders'}`);
        setOrdersLoading(false);
      }
    };

    let unsubscribeOrders: () => void = () => {};
    if (!isReadOnlyViewer) {
      if (user.role === 'guest') {
        unsubscribeOrders = firestore.orders.subscribeQuery(
          user.organizationId,
          {
            where: [{
              field: 'customerId',
              operator: '==' as const,
              value: user.uid
            }],
            limit: 50
          },
          (data) => {
            const mappedOrders: Order[] = data
              .filter(doc => matchesActiveBranch(doc.branchId, activeBranchId))
              .map(mapOrderDoc);
            mappedOrders.sort((a, b) => b.timestamp - a.timestamp);
            setActiveOrders(mappedOrders);
            saveGuestSessionOrders(user.uid, mappedOrders);
            setOrdersLoading(false);
            setOrdersError(null);
          },
          handleOrdersError
        );
      } else if (isOrgWideRole) {
        unsubscribeOrders = firestore.orders.subscribeQuery(
          user.organizationId,
          {
            where: [{
              field: 'status',
              operator: 'in' as const,
              value: activeOrderStatuses
            }],
            limit: 100
          },
          (data) => {
            const mappedOrders: Order[] = data
              .filter(doc => matchesActiveBranch(doc.branchId, activeBranchId))
              .map(mapOrderDoc);
            mappedOrders.sort((a, b) => b.timestamp - a.timestamp);
            setActiveOrders(mappedOrders);
            setOrdersLoading(false);
            setOrdersError(null);
          },
          handleOrdersError
        );
      } else if (staffBranchIds.length === 0) {
        setActiveOrders([]);
        setOrdersLoading(false);
        setOrdersError(null);
      } else if (user.role === 'kitchen') {
        // Static rules compliance for kitchen role: branch-scoped and only PAY_AFTER or PAID orders.
        const payAfterByBranch = new Map<string, any[]>();
        const paidByBranch = new Map<string, any[]>();
        const flushKitchenOrders = () => {
          const byId = new Map<string, Order>();
          const combined: any[] = [];
          payAfterByBranch.forEach(list => combined.push(...list));
          paidByBranch.forEach(list => combined.push(...list));
          combined
            .filter(doc => matchesActiveBranch(doc.branchId, activeBranchId))
            .filter(doc => activeOrderStatuses.includes(doc.status))
            .filter(doc => !isPayNowUnpaidOrder(doc))
            .forEach(doc => byId.set(doc.id, mapOrderDoc(doc)));
          const merged = Array.from(byId.values()).sort((a, b) => b.timestamp - a.timestamp);
          setActiveOrders(merged);
          setOrdersLoading(false);
          setOrdersError(null);
        };
        const unsubs: Array<() => void> = [];
        staffBranchIds.forEach(branchId => {
          unsubs.push(
            firestore.orders.subscribeQuery(
              user.organizationId!,
              {
                where: [
                  { field: 'branchId', operator: '==' as const, value: branchId },
                  { field: 'paymentTiming', operator: '==' as const, value: 'PAY_AFTER' }
                ],
                limit: 100
              },
              (data) => { payAfterByBranch.set(branchId, data); flushKitchenOrders(); },
              handleOrdersError
            )
          );
          unsubs.push(
            firestore.orders.subscribeQuery(
              user.organizationId!,
              {
                where: [
                  { field: 'branchId', operator: '==' as const, value: branchId },
                  { field: 'paymentStatus', operator: '==' as const, value: 'PAID' }
                ],
                limit: 50
              },
              (data) => { paidByBranch.set(branchId, data); flushKitchenOrders(); },
              handleOrdersError
            )
          );
        });
        unsubscribeOrders = () => {
          unsubs.forEach(unsub => unsub());
        };
      } else {
        // Non-owner, non-kitchen staff: query per assigned branch with == to avoid combining two `in` clauses.
        const ordersByBranch = new Map<string, any[]>();
        const flushStaffOrders = () => {
          const byId = new Map<string, Order>();
          ordersByBranch.forEach(branchDocs => {
            branchDocs
              .filter(doc => matchesActiveBranch(doc.branchId, activeBranchId))
              .forEach(doc => byId.set(doc.id, mapOrderDoc(doc)));
          });
          const mappedOrders = Array.from(byId.values()).sort((a, b) => b.timestamp - a.timestamp);
          setActiveOrders(mappedOrders);
          setOrdersLoading(false);
          setOrdersError(null);
        };
        const unsubs = staffBranchIds.map(branchId =>
          firestore.orders.subscribeQuery(
            user.organizationId!,
            {
              where: [
                { field: 'branchId', operator: '==' as const, value: branchId },
                { field: 'status', operator: 'in' as const, value: activeOrderStatuses }
              ],
              limit: 100
            },
            (data) => {
              ordersByBranch.set(branchId, data);
              flushStaffOrders();
            },
            handleOrdersError
          )
        );
        unsubscribeOrders = () => {
          unsubs.forEach(unsub => unsub());
        };
      }
    }

    setStaffLoading(!isRestrictedNonStaff);
    if (isRestrictedNonStaff) {
      setStaffList([]);
      setStaffError(null);
    }
    const unsubscribeStaff = !isRestrictedNonStaff ? firestore.staff.subscribe(
      user.organizationId,
      (data) => {
        const mappedStaff: UserProfile[] = data.map(doc => {
          const isLinked =
            typeof doc.hasLoginAccount === 'boolean'
              ? doc.hasLoginAccount
              : Boolean(doc.uid && !doc.id.startsWith('emp_'));
          return {
            id: doc.id,
            uid: doc.uid || (isLinked ? doc.id : undefined),
            organizationId: doc.organizationId,
            branchId: doc.branchId,
            name: doc.displayName || `${doc.firstName || ''} ${doc.lastName || ''}`.trim() || 'Unnamed Staff',
            displayName: doc.displayName,
            firstName: doc.firstName,
            middleName: doc.middleName,
            lastName: doc.lastName,
            email: doc.email,
            phone: doc.phone || '',
            alternativePhone: doc.alternativePhone,
            role: doc.role as any,
            status: doc.status as any,
            staffCode: doc.staffCode,
            employeeId: doc.employeeId,
            gender: doc.gender,
            dateOfBirth: doc.dateOfBirth,
            nationality: doc.nationality,
            maritalStatus: doc.maritalStatus,
            photoFileName: doc.avatarUrl,
            photoStoragePath: doc.photoStoragePath,
            currentAddress: doc.currentAddress,
            permanentAddress: doc.permanentAddress,
            permanentSameAsCurrent: doc.permanentSameAsCurrent,
            emergencyContact: doc.emergencyContact,
            position: doc.position,
            department: doc.department,
            dutyStation: doc.dutyStation,
            workAssignment: doc.workAssignment,
            employmentType: doc.employmentType,
            employmentStatus: doc.employmentStatus,
            dateOfJoining: doc.dateOfJoining,
            employmentEndDate: doc.employmentEndDate,
            supervisorId: doc.supervisorId,
            supervisorName: doc.supervisorName,
            workSchedule: doc.workSchedule,
            nationalIdOrPassport: doc.nationalIdOrPassport,
            educationQualification: doc.educationQualification,
            skills: doc.skills,
            certifications: doc.certifications,
            previousExperience: doc.previousExperience,
            notes: doc.notes,
            hasLoginAccount: isLinked,
            linkedUserId: doc.linkedUserId ?? (isLinked ? doc.uid || doc.id : null),
            archived: Boolean(doc.archived),
            archivedAt: doc.archivedAt ?? null,
            archivedBy: doc.archivedBy,
            createdBy: doc.createdBy,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };
        });
        setStaffList(mappedStaff);
        setStaffLoading(false);
        setStaffError(null);
      },
      (err: any) => {
        console.error('Staff subscription error:', {
          path: `organizations/${user.organizationId}/staff`,
          organizationId: user.organizationId,
          role: user.role,
          uid: user.uid,
          code: err?.code,
          message: err?.message || String(err),
        });
        setStaffError(err.message || 'Failed to sync staff');
        setStaffLoading(false);
      }
    ) : () => {};

    const unsubscribeRoleDefinitions = user.role !== 'guest' ? firestore.roleDefinitions.subscribe(
      user.organizationId,
      async (data) => {
        if (data.length === 0) {
          // Use in-memory default RBAC definitions without auto-seeding Firestore on startup/login
          setRoleDefinitions(DEFAULT_ROLES);
          return;
        }
        const mappedRoles: RoleDefinition[] = data.map(doc => {
          const basePerms = (doc.permissions || []) as Permission[];
          if ((doc.id === 'owner' || doc.id === 'system_admin') && !basePerms.includes(Permission.MANAGE_BILLING)) {
            return {
              id: doc.id as Role,
              name: doc.name,
              isSystem: Boolean(doc.isSystem),
              permissions: [...basePerms, Permission.MANAGE_BILLING]
            };
          }
          return {
            id: doc.id as Role,
            name: doc.name,
            isSystem: Boolean(doc.isSystem),
            permissions: basePerms
          };
        });
        const missingDefaults = DEFAULT_ROLES.filter(def => !mappedRoles.some(r => r.id === def.id));
        const mergedRoles = [...mappedRoles, ...missingDefaults];
        const defaultOrder = DEFAULT_ROLES.map(r => r.id);
        mergedRoles.sort((a, b) => {
          const ia = defaultOrder.indexOf(a.id);
          const ib = defaultOrder.indexOf(b.id);
          if (ia !== -1 && ib !== -1) return ia - ib;
          if (ia !== -1) return -1;
          if (ib !== -1) return 1;
          return a.name.localeCompare(b.name);
        });
        setRoleDefinitions(mergedRoles);
      },
      (err: any) => {
        console.warn('Role definitions subscription fallback active:', err?.message || err);
        setRoleDefinitions(DEFAULT_ROLES);
      }
    ) : () => {};

    const unsubscribeTasks = !isRestrictedNonStaff ? firestore.tasks.subscribe(
      user.organizationId,
      (data) => {
        const mappedTasks: Task[] = data.map(doc => ({
          id: doc.id,
          title: doc.title,
          description: doc.description || '',
          priority: (doc.priority as TaskPriority) || TaskPriority.MEDIUM,
          status: (doc.status as TaskStatus) || TaskStatus.PENDING,
          assignedToCode: doc.assignedToCode || '',
          assignedToName: doc.assignedToName || '',
          createdAt: doc.createdAt || Date.now(),
          updatedAt: doc.updatedAt || Date.now(),
          createdByCode: doc.createdByCode || doc.createdBy || 'SYSTEM',
          dueDate: typeof doc.dueDate === 'number' ? doc.dueDate : undefined
        }));
        mappedTasks.sort((a, b) => b.createdAt - a.createdAt);
        setTasks(mappedTasks);
      },
      (err: any) => {
        console.warn('Tasks subscription fallback active:', err?.message || err);
      }
    ) : () => {};

    const canSubscribeReservations = !isRestrictedNonStaff && user.role !== 'guest';
    if (canSubscribeReservations) {
      setReservationsLoading(true);
      setReservationsError(null);
    } else {
      setReservations([]);
      setReservationsLoading(false);
      setReservationsError(null);
    }
    const unsubscribeReservations = canSubscribeReservations
      ? firestore.reservations.subscribe(
          user.organizationId,
          (data) => {
            const validStatuses = Object.values(ReservationStatus) as string[];
            const mapped: Reservation[] = data.map((doc: any) => {
              const rawStatus = String(doc.status || 'PENDING').toUpperCase();
              const normalizedStatus = validStatuses.includes(rawStatus)
                ? (rawStatus as ReservationStatus)
                : ReservationStatus.PENDING;
              return {
                id: doc.id,
                organizationId: doc.organizationId || user.organizationId || undefined,
                customerId: doc.customerId,
                customerName: String(doc.customerName || 'Guest').trim(),
                customerPhone: doc.customerPhone || undefined,
                customerEmail: doc.customerEmail || undefined,
                tableId: doc.tableId || '',
                tableNumber: doc.tableNumber || undefined,
                timestamp: Number(doc.reservationTime || doc.timestamp || doc.createdAt || Date.now()),
                durationMinutes: typeof doc.durationMinutes === 'number' ? doc.durationMinutes : 90,
                status: normalizedStatus,
                guests: Math.max(1, Math.round(Number(doc.partySize || doc.guests || 1))),
                specialRequests: doc.specialRequests || undefined,
                orderId: doc.orderId || undefined,
                orderIds: Array.isArray(doc.orderIds) ? doc.orderIds : undefined,
                seatedAt: typeof doc.seatedAt === 'number' ? doc.seatedAt : undefined,
                completedAt: typeof doc.completedAt === 'number' ? doc.completedAt : undefined,
                updatedAt: typeof doc.updatedAt === 'number' ? doc.updatedAt : undefined,
              };
            });
            mapped.sort((a, b) => a.timestamp - b.timestamp);
            setReservations(mapped);
            setReservationsError(null);
            setReservationsLoading(false);
          },
          (err: any) => {
            console.warn('Reservations subscription error:', err?.message || err);
            setReservationsError(err?.message || 'Unable to load reservations.');
            setReservationsLoading(false);
          }
        )
      : () => {};

    const canSubscribeAudit = user.role !== 'guest' && ['owner', 'manager', 'system_admin'].includes(user.role);
    const unsubscribeAuditLogs = canSubscribeAudit ? firestore.auditLogs.subscribe(
      user.organizationId,
      (data) => {
        const mappedLogs: AuditLog[] = data.map(doc => ({
          id: doc.id,
          timestamp: doc.timestamp || doc.createdAt || Date.now(),
          userRole: (doc.userRole as Role) || 'system_admin',
          userIdentifier: doc.userIdentifier || doc.createdBy || 'System',
          action: doc.action,
          targetEntityType: doc.targetEntityType || doc.entityType || 'User',
          targetEntityId: doc.targetEntityId || doc.entityId || 'N/A',
          outcome: doc.outcome === 'FAILURE' ? ActionOutcome.FAILURE : ActionOutcome.SUCCESS,
          notes: doc.notes
        }));
        mappedLogs.sort((a, b) => b.timestamp - a.timestamp);
        setAuditLogs(mappedLogs.slice(0, 150));
      },
      (err: any) => {
        console.warn('Audit logs subscription fallback active:', err?.message || err);
      }
    ) : () => {};

    const canSubscribeAllShifts = user.role !== 'guest' && ['owner', 'manager', 'system_admin'].includes(user.role);
    const handleShiftsData = (data: any[]) => {
      const mapped = data.map(mapShiftDoc).sort((a, b) => b.checkInAt - a.checkInAt);
      setShifts(mapped);
      saveSessionShifts(user.organizationId, user.uid, mapped);
    };
    const handleShiftsError = (err: any) => {
      console.warn('Shifts subscription fallback active:', err?.message || err);
      const cached = loadSessionShifts(user.organizationId, user.uid);
      if (cached.length > 0) {
        setShifts(cached);
      }
    };
    const unsubscribeShifts =
      isRestrictedNonStaff
        ? (() => {
            setShifts([]);
            return () => {};
          })()
        : canSubscribeAllShifts
        ? firestore.shifts.subscribe(user.organizationId, handleShiftsData, handleShiftsError)
        : firestore.shifts.subscribeQuery(
            user.organizationId,
            { where: [{ field: 'staffId', operator: '==', value: user.uid }], limit: 50 },
            handleShiftsData,
            handleShiftsError
          );

    const canSubscribeOrg = !isRestrictedNonStaff && Boolean(firestoreDb && auth?.currentUser);
    const unsubscribeOrgProfile = canSubscribeOrg && firestoreDb
      ? firestoreOnSnapshot(
          firestoreDoc(firestoreDb, 'organizations', user.organizationId),
          (snap) => {
            if (snap.exists()) {
              const d: any = snap.data() || {};
              const rawStatus = String(d.status || 'ACTIVE').toUpperCase();
              const normalizedStatus: OrganizationStatus =
                rawStatus === 'SUSPENDED' || rawStatus === 'CANCELLED' ? rawStatus : 'ACTIVE';
              setOrgProfile({
                id: snap.id,
                name: d.name || snap.id,
                status: normalizedStatus,
                plan: normalizePlan(d.plan),
                contactEmail: d.contactEmail,
                billingProviderId: d.billingProviderId || null,
                trialEndsAt: typeof d.trialEndsAt === 'number' ? d.trialEndsAt : null,
                subscription: d.subscription && typeof d.subscription === 'object' ? d.subscription : undefined,
                updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : null,
                settings: d.settings && typeof d.settings === 'object' ? d.settings : undefined,
              });
            } else {
              setOrgProfile(null);
            }
          },
          (err: any) => {
            console.warn('[Billing] Organization profile listener skipped:', err?.message || err);
          }
        )
      : (() => {
          setOrgProfile(null);
          return () => {};
        })();

    const canSubscribeBilling = user.role === 'owner' || user.role === 'system_admin';
    const unsubscribeSubscriptions = canSubscribeBilling
      ? firestore.subscriptions.subscribe(
          user.organizationId,
          (data) => {
            const mapped: SubscriptionRecord[] = data
              .map((d: any) => ({
                id: d.id,
                organizationId: d.organizationId || user.organizationId || '',
                planId: normalizePlan(d.planId),
                status: (d.status || 'ACTIVE') as SubscriptionRecord['status'],
                currentPeriodStart: Number(d.currentPeriodStart || d.createdAt || Date.now()),
                currentPeriodEnd: Number(d.currentPeriodEnd || Date.now()),
                cancelAtPeriodEnd: Boolean(d.cancelAtPeriodEnd),
                amount: typeof d.amount === 'number' ? d.amount : undefined,
                currency: d.currency === 'ETB' ? ('ETB' as const) : undefined,
                txRef: d.txRef || d.id,
                processorTransactionId: d.processorTransactionId || null,
                channel: d.channel || null,
                createdAt: d.createdAt,
                updatedAt: d.updatedAt
              }))
              .sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));
            setSubscriptionRecords(mapped);
          },
          (err: any) => {
            console.warn('[Billing] Subscriptions listener skipped:', err?.message || err);
          }
        )
      : (() => {
          setSubscriptionRecords([]);
          return () => {};
        })();

    return () => {
      unsubscribeCategories();
      unsubscribeTables();
      unsubscribeMenu();
      unsubscribeInventory();
      unsubscribeOrders();
      unsubscribeStaff();
      unsubscribeRoleDefinitions();
      unsubscribeTasks();
      unsubscribeReservations();
      unsubscribeAuditLogs();
      unsubscribeShifts();
      unsubscribeOrgProfile();
      unsubscribeSubscriptions();
    };
  }, [user?.organizationId, user?.uid, user?.role, activeBranchId, assignedBranchIdsKey, mock.isMockModeActive]);

  const cleanDeepLinkUrlIfResolved = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && window.location.search) {
        const pending = pendingDeepLinkRef.current;
        if (!pending.item && !pending.table && !pending.category) {
          window.history.replaceState({}, '', window.location.pathname);
        }
      }
    } catch (e) {}
  }, []);

  const handleConsumeCategoryParam = useCallback(() => {
    pendingDeepLinkRef.current.category = null;
    setDeepLinkCategoryParam(null);
    cleanDeepLinkUrlIfResolved();
  }, [cleanDeepLinkUrlIfResolved]);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [qrNotification, setQrNotification] = useState<{ message: string, type: 'success' | 'info' | 'warning' | 'error' } | null>(null);
  const qrToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showQRToast = useCallback((message: string, type: 'success' | 'info' | 'warning' | 'error' = 'success') => {
    setQrNotification({ message, type });
    if (qrToastTimerRef.current) {
      clearTimeout(qrToastTimerRef.current);
    }
    qrToastTimerRef.current = setTimeout(() => {
      setQrNotification(null);
      qrToastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (qrToastTimerRef.current) {
        clearTimeout(qrToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    try {
      const itemParam = pendingDeepLinkRef.current.item;
      if (itemParam && !menuLoading) {
        const matchedItem = menu.find(i => 
          i.id.toLowerCase() === itemParam.toLowerCase() ||
          i.name.toLowerCase() === itemParam.toLowerCase() ||
          i.name.toLowerCase().replace(/\s+/g, '_') === itemParam.toLowerCase() ||
          i.name.toLowerCase().replace(/\s+/g, '-') === itemParam.toLowerCase()
        );
        pendingDeepLinkRef.current.item = null;
        if (matchedItem) {
          setPendingSelectionItem(matchedItem);
        } else {
          showQRToast('The scanned menu item is unavailable or no longer exists.', 'error');
        }
        cleanDeepLinkUrlIfResolved();
      }
    } catch (e) {
      console.error("[IRSW] Item deep link error:", e);
    }
  }, [menu, menuLoading, cleanDeepLinkUrlIfResolved, showQRToast]);

  useEffect(() => {
    try {
      const tableParam = pendingDeepLinkRef.current.table;
      if (tableParam && !tablesLoading) {
        const normalizedParam = tableParam.toLowerCase().replace(/[^a-z0-9]/g, '');
        const numericParam = normalizedParam.replace(/^t/, '').replace(/^0+/, '');
        const matchedTable = tables.find(t =>
          t.id.toLowerCase() === tableParam.toLowerCase() ||
          t.number.toLowerCase() === tableParam.toLowerCase() ||
          t.id.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedParam ||
          (numericParam && t.number.replace(/^0+/, '').toLowerCase() === numericParam)
        );
        pendingDeepLinkRef.current.table = null;
        if (matchedTable) {
          setSelectedTableId(matchedTable.id);
          logAction('TABLE_SAMPLED', 'Table', matchedTable.id, ActionOutcome.SUCCESS, `Guest paired to Station ${matchedTable.number} via QR code scan.`);
        } else {
          showQRToast('The scanned table code could not be found. Please ask staff for assistance.', 'error');
        }
        cleanDeepLinkUrlIfResolved();
      }
    } catch (e) {
      console.error("[IRSW] Table deep link error:", e);
    }
  }, [tables, tablesLoading, logAction, cleanDeepLinkUrlIfResolved, showQRToast]);
  
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isLocationOpen, setIsLocationOpen] = useState(false);
  const [isGuestReservationOpen, setIsGuestReservationOpen] = useState(false);
  const [requestedInventorySubTab, setRequestedInventorySubTab] = useState<'STOCK' | 'ACCOUNTS_PAYABLE' | null>(null);
  const [mockLocations, setMockLocations] = useState<Record<string, PublicBusinessLocationDoc>>({});
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [isTableModalOpen, setIsTableModalOpen] = useState(false);
  const [pendingSelectionItem, setPendingSelectionItem] = useState<MenuItem | null>(null);
  const [lastConfirmedOrder, setLastConfirmedOrder] = useState<Order | null>(null);
  const [chapaTargetOrder, setChapaTargetOrder] = useState<Order | null>(null);
  const [isClearCartModalOpen, setIsClearCartModalOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [isTerminating, setIsTerminating] = useState(false);
  const [isMapTestOpen, setIsMapTestOpen] = useState(false);

  // Strict state reset whenever switching mock tenant, role, tier, or exiting mock mode
  const prevResetCounterRef = useRef(mock.resetCounter);
  useEffect(() => {
    if (prevResetCounterRef.current === mock.resetCounter) return;
    prevResetCounterRef.current = mock.resetCounter;
    setCart([]);
    setShifts([]);
    setHistoricalOrders([]);
    setRequestedInventorySubTab(null);
    setSelectedTableId(null);
    setActiveReservationContext(null);
    setReservations([]);
    setReservationsLoading(false);
    setReservationsError(null);
    setPendingSelectionItem(null);
    setLastConfirmedOrder(null);
    setChapaTargetOrder(null);
    setSecurityError(null);
    setDeepLinkCategoryParam(null);
    setIsTableModalOpen(false);
    setIsAssistantOpen(false);
    setIsHelpOpen(false);
    setIsLocationOpen(false);
    setIsHistoryModalOpen(false);
    setIsScannerOpen(false);
    setIsShiftModalOpen(false);
    setIsClearCartModalOpen(false);
    if (mock.isMockModeActive && mock.mockUser) {
      setActiveView((curr) => {
        if (mock.mockUser?.role === 'viewer') return 'CUSTOMER';
        if (curr === 'LANDING' || curr === 'PROFILE') return getDefaultViewForRole(mock.mockUser?.role);
        return curr;
      });
    } else if (authUser) {
      setActiveView(getDefaultViewForRole(authUser.role));
    } else {
      setMenu([]);
      setCategories([]);
      setTables([]);
      setIngredients([]);
      setActiveOrders([]);
      setStaffList([]);
      setAuditLogs([]);
      setTasks([]);
      setOrgProfile(null);
      setSubscriptionRecords([]);
      setActiveView('LANDING');
    }
  }, [mock.resetCounter, mock.isMockModeActive, mock.mockUser, authUser]);

  // Reset all org-scoped state cleanly when a multi-org staff user switches organizations
  const prevRealOrgIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (mock.isMockModeActive) {
      prevRealOrgIdRef.current = null;
      return;
    }
    const nextOrgId = authUser && authUser.role !== 'guest' ? (authUser.organizationId || null) : null;
    const prevOrgId = prevRealOrgIdRef.current;
    prevRealOrgIdRef.current = nextOrgId;

    if (!prevOrgId || !nextOrgId || prevOrgId === nextOrgId) return;

    setCart([]);
    setSelectedTableId(null);
    setActiveReservationContext(null);
    setReservations([]);
    setReservationsLoading(false);
    setReservationsError(null);
    setMenu([]);
    setMenuLoading(true);
    setMenuError(null);
    setCategories([]);
    setCategoriesLoading(true);
    setCategoriesError(null);
    setTables([]);
    setTablesLoading(true);
    setTablesError(null);
    setIngredients([]);
    setActiveOrders([]);
    setHistoricalOrders([]);
    setStaffList([]);
    setAuditLogs([]);
    setTasks([]);
    setRoleDefinitions(DEFAULT_ROLES);
    setShifts([]);
    setOrgProfile(null);
    setSubscriptionRecords([]);
    setPendingSelectionItem(null);
    setLastConfirmedOrder(null);
    setChapaTargetOrder(null);
    setSecurityError(null);
    setDeepLinkCategoryParam(null);
    setIsTableModalOpen(false);
    setIsAssistantOpen(false);
    setIsHelpOpen(false);
    setIsLocationOpen(false);
    setIsHistoryModalOpen(false);
    setIsScannerOpen(false);
    setIsShiftModalOpen(false);
    setIsClearCartModalOpen(false);
    try {
      localStorage.removeItem(CART_STORAGE_KEY);
      localStorage.removeItem(PREFS_VIEW_KEY);
      if (typeof sessionStorage !== 'undefined') {
        Object.keys(sessionStorage)
          .filter(k => k.startsWith(GUEST_ORDERS_STORAGE_PREFIX) || k.startsWith(SESSION_SHIFTS_PREFIX))
          .forEach(k => sessionStorage.removeItem(k));
      }
    } catch (e) {}
    setActiveView(getDefaultViewForRole(authUser?.role));
  }, [authUser?.organizationId, authUser?.role, mock.isMockModeActive]);

  const handleQRScan = useCallback((scannedText: string) => {
    setIsScannerOpen(false);
    try {
      let url: URL;
      try {
        url = new URL(scannedText);
      } catch (_) {
        url = new URL(`https://dummy.com/?${scannedText.includes('=') ? scannedText : 'table=' + scannedText}`);
      }
      const params = new URLSearchParams(url.search);
      const scannedOrgParam = params.get('org');
      if (scannedOrgParam && user?.organizationId && scannedOrgParam.trim() !== user.organizationId) {
        showQRToast('This QR code belongs to a different restaurant organization.', 'error');
        return;
      }
      const itemParam = params.get('item');
      const tableParam = params.get('table');
      const categoryParam = params.get('category');
      let matchedAny = false;

      if (tableParam) {
        const normalizedParam = tableParam.toLowerCase().replace(/[^a-z0-9]/g, '');
        const numericParam = normalizedParam.replace(/^t/, '').replace(/^0+/, '');
        const matchedTable = tables.find(t => 
          t.id.toLowerCase() === tableParam.toLowerCase() ||
          t.number.toLowerCase() === tableParam.toLowerCase() ||
          t.id.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedParam ||
          (numericParam && t.number.replace(/^0+/, '').toLowerCase() === numericParam)
        );
        if (matchedTable) {
          setSelectedTableId(matchedTable.id);
          logAction('TABLE_SAMPLED', 'Table', matchedTable.id, ActionOutcome.SUCCESS, `Terminal paired to Station ${matchedTable.number} via QR code scan.`);
          showQRToast(`Paired successfully to Station ${matchedTable.number}!`, 'success');
          matchedAny = true;
        }
      }

      if (categoryParam) {
        setDeepLinkCategoryParam(categoryParam);
        showQRToast(`Filtered menu to category: ${categoryParam}`, 'info');
        matchedAny = true;
      }

      if (itemParam) {
        const matchedItem = menu.find(i => 
          i.id.toLowerCase() === itemParam.toLowerCase() ||
          i.name.toLowerCase() === itemParam.toLowerCase() ||
          i.name.toLowerCase().replace(/\s+/g, '_') === itemParam.toLowerCase() ||
          i.name.toLowerCase().replace(/\s+/g, '-') === itemParam.toLowerCase()
        );
        if (matchedItem) {
          setPendingSelectionItem(matchedItem);
          logAction('QR_SCANNED', 'MenuItem', matchedItem.id, ActionOutcome.SUCCESS, `Selected menu item via QR scan: ${matchedItem.name}`);
          showQRToast(`Found menu item: ${matchedItem.name}`, 'success');
          matchedAny = true;
        }
      }

      if (matchedAny) return;

      const directTable = tables.find(t => 
        t.id.toLowerCase() === scannedText.toLowerCase() ||
        t.number.toLowerCase() === scannedText.toLowerCase()
      );
      if (directTable) {
        setSelectedTableId(directTable.id);
        logAction('TABLE_SAMPLED', 'Table', directTable.id, ActionOutcome.SUCCESS, `Terminal locked to Station ${directTable.number} via numeric scans.`);
        showQRToast(`Paired successfully to Station ${directTable.number}!`, 'success');
        return;
      }

      const directItem = menu.find(i => 
        i.id.toLowerCase() === scannedText.toLowerCase() ||
        i.name.toLowerCase() === scannedText.toLowerCase()
      );
      if (directItem) {
        setPendingSelectionItem(directItem);
        logAction('QR_SCANNED', 'MenuItem', directItem.id, ActionOutcome.SUCCESS, `Found item: ${directItem.name}`);
        showQRToast(`Selecting item: ${directItem.name}`, 'success');
        return;
      }

      showQRToast(`Scanned raw data: "${scannedText}"`, 'info');
    } catch (e: any) {
      showQRToast(`Could not decode scanned text`, 'error');
    }
  }, [tables, menu, user?.organizationId, logAction, showQRToast]);

  const guestActiveOrders = useMemo(() => {
    if (!user || user.role !== 'guest') return [];
    return activeOrders.filter(o =>
      (o.customerId === user.uid || (!o.customerId && o.customerName === user.name)) &&
      o.status !== OrderStatus.PAID &&
      o.status !== OrderStatus.CANCELLED
    );
  }, [user, activeOrders]);

  useEffect(() => {
    if (isHistoryModalOpen && user?.organizationId) {
      if (mock.isMockModeActive || (user.role === 'guest' && !auth?.currentUser) || !auth?.currentUser) {
        let localHistory = activeOrders;
        if (user.role === 'guest') {
          localHistory = activeOrders.filter(o => o.customerId === user.uid || (!o.customerId && o.customerName === user.name));
        } else {
          const currentTable = tables.find(t => t.id === selectedTableId);
          if (currentTable) {
            localHistory = activeOrders.filter(o => o.tableId === currentTable.number);
          } else {
            localHistory = activeOrders.filter(o => o.status === OrderStatus.PAID || o.status === OrderStatus.CANCELLED);
          }
        }
        setHistoricalOrders([...localHistory].sort((a, b) => b.timestamp - a.timestamp));
        return;
      }

      const fetchHistory = async () => {
        try {
          const queryOptions: any = {
            limit: 50
          };
          
          if (user.role === 'guest') {
             queryOptions.where = [{ field: 'customerId', operator: '==', value: user.uid }];
          } else {
             const currentTable = tables.find(t => t.id === selectedTableId);
             if (currentTable) {
               queryOptions.where = [{ field: 'tableId', operator: '==', value: currentTable.number }];
             } else {
               queryOptions.where = [{ field: 'status', operator: 'in', value: ['PAID', 'CANCELLED'] }];
             }
          }

          if (!user?.organizationId) return;
          const rawData = await firestore.orders.executeQuery(user.organizationId, queryOptions);
          const mappedOrders: Order[] = rawData.map((doc: any) => ({
            id: doc.id,
            tableId: doc.tableId,
            customerId: doc.customerId,
            customerName: doc.customerName,
            status: doc.status as OrderStatus,
            paymentStatus: doc.paymentStatus as PaymentStatus,
            paymentMethod: doc.paymentMethod,
            txRef: doc.txRef,
            processorTransactionId: doc.processorTransactionId,
            paymentChannel: doc.paymentChannel,
            currency: doc.currency,
            total: doc.grandTotal,
            timestamp: doc.createdAt || Date.now(),
            createdBy: (doc.orderSource as Role) || 'cashier',
            guestAvatar: doc.guestAvatar,
            guestColor: doc.guestColor,
            items: doc.items.map((item: any) => ({
              id: item.menuItemId,
              categoryId: item.legacyCartItem?.categoryId || 'cat_1',
              name: item.name,
              description: item.legacyCartItem?.description || '',
              price: item.unitPrice,
              image: item.legacyCartItem?.image || '',
              status: MenuItemStatus.AVAILABLE,
              available: true,
              visible_to_guest: true,
              cartId: item.id,
              quantity: item.quantity,
              selectedOptions: (item.optionsSelected || []).map((opt: any) => {
                const rawMod = Number(opt?.price ?? opt?.priceModifier ?? 0);
                return {
                  id: opt.optionId,
                  name: opt.name,
                  priceModifier: Number.isFinite(rawMod) ? rawMod : 0,
                  isAvailable: true
                };
              }),
              notes: item.notes,
              groupId: item.legacyCartItem?.groupId,
              groupName: item.legacyCartItem?.groupName
            }))
          }));
          
          // Sort in memory by timestamp descending to avoid requiring composite indexes on Firestore
          mappedOrders.sort((a, b) => b.timestamp - a.timestamp);
          
          setHistoricalOrders(mappedOrders);
        } catch (error: any) {
          if (user?.role === 'guest') {
            console.warn('Guest historical orders fallback active:', error?.code || error?.message);
            const cached = loadGuestSessionOrders(user.uid);
            const mergedMap = new Map<string, Order>();
            [...cached, ...activeOrders].forEach(o => {
              if (o.customerId === user.uid || (!o.customerId && o.customerName === user.name)) {
                mergedMap.set(o.id, o);
              }
            });
            setHistoricalOrders(Array.from(mergedMap.values()).sort((a, b) => b.timestamp - a.timestamp));
          } else {
            console.error("Failed to load historical orders", error);
          }
        }
      };
      
      fetchHistory();
    }
  }, [isHistoryModalOpen, user, selectedTableId, tables, activeOrders, mock.isMockModeActive]);

  const historyOrders = historicalOrders;

  const clearSessionState = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    setActiveView('LANDING');
    setCart([]);
    setSelectedTableId(null);
    setMenu([]);
    setCategories([]);
    setIngredients([]);
    setTables([]);
    setActiveOrders([]);
    setHistoricalOrders([]);
    setReservations([]);
    setReservationsLoading(false);
    setReservationsError(null);
    setActiveReservationContext(null);
    setStaffList([]);
    setAuditLogs([]);
    setTasks([]);
    setRoleDefinitions(DEFAULT_ROLES);
    setShifts([]);
    setOrgProfile(null);
    setSubscriptionRecords([]);
    setPendingSelectionItem(null);
    setLastConfirmedOrder(null);
    setChapaTargetOrder(null);
    setQrNotification(null);
    setIsShiftModalOpen(false);
    setIsLogoutModalOpen(false);
    setSecurityError(null);
    try {
      localStorage.removeItem(CART_STORAGE_KEY);
      localStorage.removeItem(PREFS_VIEW_KEY);
      if (typeof sessionStorage !== 'undefined') {
        Object.keys(sessionStorage)
          .filter(k => k.startsWith(GUEST_ORDERS_STORAGE_PREFIX) || k.startsWith(SESSION_SHIFTS_PREFIX))
          .forEach(k => sessionStorage.removeItem(k));
      }
    } catch (e) {}
  }, []);

  const handleLogout = useCallback(async () => {
    if (mock.isMockModeActive) {
      clearSessionState();
      mock.exitMockMode();
      return;
    }
    setIsTerminating(true);
    try {
      if (auth?.currentUser) {
        logAction('SESSION_TERMINATION', 'User', user?.staffCode || user?.sessionId || 'Unknown', ActionOutcome.SUCCESS);
      }
      clearStoredSupportSession();
      clearSessionState();
      await authLogout();
    } catch (err) {
      console.error('Logout failed:', err);
    } finally {
      clearStoredSupportSession();
      clearSessionState();
      setIsTerminating(false);
    }
  }, [user, logAction, authLogout, clearSessionState, mock.isMockModeActive, mock.exitMockMode]);

  const handleResetSession = useCallback(async () => {
    if (mock.isMockModeActive) {
      clearSessionState();
      mock.exitMockMode();
      return;
    }
    setIsTerminating(true);
    try {
      if (user?.role === 'guest') {
        await clearGuestSession({
          organizationId: user.organizationId,
          sessionId: activeGuestSessionId,
          guestUid: user.uid,
          isStaff: false,
        });
        setActiveGuestSessionId(null);
      }
      if (user?.role === 'guest' && guestActiveOrders.length > 0) {
        logAction('GUEST_EXIT_ACTIVE', 'User', user?.sessionId || 'Unknown', ActionOutcome.SUCCESS, 'Guest exited UI while orders are pending.');
      } else {
        logAction('GUEST_RESET', 'User', user?.sessionId || 'Unknown', ActionOutcome.SUCCESS);
      }
      clearSessionState();
      await authLogout();
    } catch (err) {
      console.error('Session reset failed:', err);
    } finally {
      clearSessionState();
      setIsTerminating(false);
    }
  }, [user, activeGuestSessionId, guestActiveOrders, logAction, authLogout, clearSessionState, mock.isMockModeActive, mock.exitMockMode]);

  const handleUnauthorizedRoute = useCallback(() => {
    if (!user || user.role === 'guest') {
      void handleLogout();
      return;
    }
    setActiveView(getDefaultViewForRole(user.role));
  }, [user, handleLogout]);

  const hasPermission = useCallback((perm: Permission): boolean => {
    if (!user) return false;
    const roleDef = roleDefinitions.find(r => r.id === user.role);
    return roleDef?.permissions.includes(perm) || false;
  }, [user, roleDefinitions]);

  const subscriptionLock = useMemo(
    () => isOrganizationSuspended(orgProfile, subscriptionRecords),
    [orgProfile, subscriptionRecords]
  );

  const effectiveSubscription = useMemo(
    () => resolveEffectiveSubscription(orgProfile),
    [orgProfile]
  );

  const activeStaffCountForLimits = useMemo(
    () =>
      staffList.filter(
        (s) =>
          !s.archived &&
          s.status !== UserStatus.REJECTED &&
          s.status !== UserStatus.SUSPENDED
      ).length,
    [staffList]
  );

  const branchesCountForLimits = useMemo(
    () =>
      Math.max(
        1,
        (orgProfile?.settings?.branches || []).filter((b) => Boolean(b && b.trim())).length
      ),
    [orgProfile?.settings?.branches]
  );

  const canAccessView = useCallback((view: string, targetUser: UserProfile | null = user): boolean => {
    if (!targetUser) return false;
    if (view === 'ADMIN_SUBSCRIBER_APPROVALS') {
      return targetUser.role === 'system_admin';
    }
    if (subscriptionLock.locked && targetUser.role !== 'guest') {
      const canRecoverBilling = targetUser.role === 'owner' || targetUser.role === 'system_admin';
      if (canRecoverBilling) {
        return view === 'ADMIN_BILLING' || view === 'ADMIN_SUBSCRIBER_APPROVALS' || view === 'PROFILE';
      }
      return false;
    }
    if (view === 'PROFILE' || view === 'ADMIN_SETTINGS') return STAFF_VIEW_ACCESS.includes(targetUser.role);
    if (view === 'CUSTOMER') {
      if (targetUser.role === 'guest' || targetUser.role === 'viewer') return true;
      const roleDef = roleDefinitions.find(r => r.id === targetUser.role);
      return roleDef?.permissions.includes(Permission.VIEW_CUSTOMER_MENU) || false;
    }
    if (view === 'POS') return POS_ACCESS.includes(targetUser.role);
    if (view === 'KDS') return KDS_ACCESS.includes(targetUser.role);
    if (view === 'ADMIN_BILLING') {
      return targetUser.role === 'owner';
    }
    if (view === 'ADMIN_RESERVATIONS') {
      if (!RESERVATIONS_ACCESS.includes(targetUser.role)) return false;
      const roleDef = roleDefinitions.find(r => r.id === targetUser.role);
      return roleDef?.permissions.includes(Permission.VIEW_RESERVATIONS) || false;
    }
    if (view === 'ADMIN_TASKS') {
      if (!STAFF_VIEW_ACCESS.includes(targetUser.role)) return false;
      const roleDef = roleDefinitions.find(r => r.id === targetUser.role);
      return roleDef?.permissions.includes(Permission.VIEW_TASKS) || false;
    }
    if (view.startsWith('ADMIN') || view === 'MAP_OVERLAY') {
      if (!ADMIN_ACCESS.includes(targetUser.role)) return false;
      const reqPerm = SECTION_PERMISSION_MAP[view];
      if (!reqPerm) return true;
      const roleDef = roleDefinitions.find(r => r.id === targetUser.role);
      return roleDef?.permissions.includes(reqPerm) || false;
    }
    return false;
  }, [user, roleDefinitions, subscriptionLock.locked]);

  useEffect(() => {
    if (user) {
      setSecurityError(null);
      if (subscriptionLock.locked && (user.role === 'owner' || user.role === 'system_admin')) {
        setActiveView('ADMIN_BILLING');
      } else if (user.role === 'guest') {
        setActiveView('CUSTOMER');
      } else {
        const hasPendingDeepLink = Boolean(
          pendingDeepLinkRef.current.item ||
          pendingDeepLinkRef.current.table ||
          pendingDeepLinkRef.current.category
        );
        if (hasPendingDeepLink) {
          if (canAccessView('CUSTOMER', user)) {
            setActiveView('CUSTOMER');
          } else if (canAccessView('POS', user)) {
            setActiveView('POS');
          } else {
            setActiveView(getDefaultViewForRole(user.role));
          }
        } else {
          let savedView = 'LANDING';
          try { savedView = localStorage.getItem(PREFS_VIEW_KEY) || 'LANDING'; } catch(e) {}
          if (!savedView || savedView === 'LANDING' || savedView === 'CUSTOMER' || !canAccessView(savedView, user)) {
            setActiveView(getDefaultViewForRole(user.role));
          }
        }
      }
      logAction('SESSION_ESTABLISHED', 'User', user.staffCode || user.sessionId || 'N/A', ActionOutcome.SUCCESS);
    }
  }, [user?.uid, user?.role, user?.organizationId, subscriptionLock.locked]);

  useEffect(() => {
    if (user && activeView !== 'LANDING' && !canAccessView(activeView, user)) {
      setActiveView(
        subscriptionLock.locked && (user.role === 'owner' || user.role === 'system_admin')
          ? 'ADMIN_BILLING'
          : getDefaultViewForRole(user.role)
      );
    }
  }, [user, activeView, canAccessView, subscriptionLock.locked]);

  // Verify subscription checkout redirect (?sub_tx_ref=...) when Owner/System Admin returns from Chapa
  useEffect(() => {
    if (!user || (user.role !== 'owner' && user.role !== 'system_admin')) return;
    if (typeof window === 'undefined' || !window.location.search) return;
    const params = new URLSearchParams(window.location.search);
    const subTxRef = params.get('sub_tx_ref');
    if (!subTxRef) return;
    setActiveView('ADMIN_BILLING');
    if (!isServerApiEnabled()) {
      showQRToast(`Subscription verification is ${SERVER_API_UNAVAILABLE_MESSAGE.toLowerCase()}`, 'info');
      try {
        params.delete('sub_tx_ref');
        const cleanSearch = params.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`);
      } catch {}
      return;
    }
    verifySubscriptionPayment(subTxRef)
      .then((res) => {
        if (res.success && res.status === 'PAID') {
          showQRToast(`Subscription activated (${res.planId || 'PRO'}).`, 'success');
        } else {
          showQRToast(res.message || 'Subscription checkout pending verification.', 'info');
        }
      })
      .catch((err: any) => {
        showQRToast(err?.message || 'Unable to verify returned subscription checkout.', 'error');
      })
      .finally(() => {
        try {
          params.delete('sub_tx_ref');
          const cleanSearch = params.toString();
          window.history.replaceState({}, '', `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`);
        } catch {}
      });
  }, [user?.uid, user?.role]);

  const syncTableStatusSafe = useCallback(async (tableId: string, nextStatus: TableStatus): Promise<void> => {
    if (!user?.organizationId || !tableId || mock.isMockModeActive) return;
    if (!['owner', 'manager', 'supervisor', 'system_admin'].includes(user.role)) return;
    try {
      await firestore.tables.update(
        user.organizationId,
        tableId,
        { status: nextStatus as any },
        user.uid || 'SYSTEM',
        { silentOnPermissionDenied: true }
      );
    } catch (err: any) {
      console.warn('[Reservations] Table status sync skipped:', err?.message || err);
      showQRToast(`Reservation updated, but table status could not sync (${err?.message || 'permission denied'}).`, 'info');
    }
  }, [user, mock.isMockModeActive, showQRToast]);

  const isTableSafeToRelease = useCallback((tableId: string, tableNumber: string | undefined, excludeResId: string): boolean => {
    const hasActiveOrderOnTable = activeOrders.some(
      (o) =>
        o.tableId &&
        (o.tableId === tableId || (tableNumber && o.tableId === tableNumber)) &&
        o.status !== OrderStatus.CANCELLED &&
        o.status !== OrderStatus.CLOSED &&
        o.paymentStatus !== PaymentStatus.PAID
    );
    if (hasActiveOrderOnTable) return false;
    const hasOtherActiveRes = reservations.some(
      (r) =>
        r.id !== excludeResId &&
        r.tableId === tableId &&
        (r.status === ReservationStatus.SEATED || r.status === ReservationStatus.CONFIRMED)
    );
    return !hasOtherActiveRes;
  }, [activeOrders, reservations]);

  const handleSaveReservation = useCallback(async (payload: ReservationFormPayload): Promise<boolean> => {
    if (!user?.organizationId) {
      showQRToast('Organization context missing.', 'error');
      return false;
    }
    const cleanData: Record<string, any> = {
      organizationId: user.organizationId,
      customerId: user.uid || 'STAFF_BOOKING',
      customerName: payload.customerName.trim(),
      partySize: Math.max(1, Math.round(Number(payload.guests))),
      reservationTime: payload.timestamp,
      durationMinutes: Math.max(15, Math.round(Number(payload.durationMinutes || 90))),
      status: payload.status || ReservationStatus.PENDING,
    };
    if (payload.customerPhone) cleanData.customerPhone = payload.customerPhone;
    if (payload.customerEmail) cleanData.customerEmail = payload.customerEmail;
    if (payload.tableId) cleanData.tableId = payload.tableId;
    if (payload.tableNumber) cleanData.tableNumber = payload.tableNumber;
    if (payload.specialRequests) cleanData.specialRequests = payload.specialRequests;

    if (mock.isMockModeActive) {
      const nextId = payload.id || `mock_res_${Date.now()}`;
      setReservations((prev) => {
        const mapped: Reservation = {
          id: nextId,
          organizationId: user.organizationId || undefined,
          customerName: cleanData.customerName,
          customerPhone: payload.customerPhone,
          customerEmail: payload.customerEmail,
          tableId: payload.tableId || '',
          tableNumber: payload.tableNumber,
          timestamp: payload.timestamp,
          durationMinutes: cleanData.durationMinutes,
          status: cleanData.status as ReservationStatus,
          guests: cleanData.partySize,
          specialRequests: payload.specialRequests,
          updatedAt: Date.now(),
        };
        return payload.id ? prev.map((r) => (r.id === payload.id ? { ...r, ...mapped } : r)) : [...prev, mapped];
      });
      showQRToast(payload.id ? 'Reservation updated (mock).' : 'Reservation created (mock).', 'success');
      return true;
    }

    try {
      const existing = payload.id ? reservations.find((r) => r.id === payload.id) : undefined;
      if (payload.id) {
        await firestore.reservations.update(user.organizationId, payload.id, cleanData as any, user.uid || 'SYSTEM');
        if (existing?.tableId && existing.tableId !== payload.tableId) {
          const oldTbl = tables.find((t) => t.id === existing.tableId);
          if (oldTbl && oldTbl.status === TableStatus.RESERVED && isTableSafeToRelease(existing.tableId, oldTbl.number, payload.id)) {
            await syncTableStatusSafe(existing.tableId, TableStatus.AVAILABLE);
          }
        }
        logAction('RESERVATION_UPDATED', 'Order', payload.id, ActionOutcome.SUCCESS, `Updated booking for ${cleanData.customerName}.`);
        showQRToast('Reservation updated.', 'success');
      } else {
        const created = await firestore.reservations.create(user.organizationId, cleanData as any, user.uid || 'SYSTEM');
        if (payload.tableId) {
          const tbl = tables.find((t) => t.id === payload.tableId);
          if (tbl && tbl.status === TableStatus.AVAILABLE) {
            await syncTableStatusSafe(payload.tableId, TableStatus.RESERVED);
          }
        }
        logAction('RESERVATION_CREATED', 'Order', created.id || 'NEW', ActionOutcome.SUCCESS, `Booked ${cleanData.partySize}p for ${cleanData.customerName}.`);
        showQRToast('Reservation created.', 'success');
      }
      return true;
    } catch (err: any) {
      console.error('Failed to save reservation:', err);
      showQRToast(err?.message || 'Unable to save reservation.', 'error');
      return false;
    }
  }, [user, mock.isMockModeActive, reservations, tables, isTableSafeToRelease, syncTableStatusSafe, logAction, showQRToast]);

  const handleTransitionReservationStatus = useCallback(async (res: Reservation, nextStatus: ReservationStatus): Promise<boolean> => {
    if (!user?.organizationId) return false;
    const assignedTable = res.tableId ? tables.find((t) => t.id === res.tableId) : undefined;

    if (nextStatus === ReservationStatus.SEATED && assignedTable) {
      const occupiedByOtherOrder = activeOrders.some(
        (o) =>
          o.tableId &&
          (o.tableId === assignedTable.id || o.tableId === assignedTable.number) &&
          o.reservationId !== res.id &&
          o.status !== OrderStatus.CANCELLED &&
          o.status !== OrderStatus.CLOSED &&
          o.paymentStatus !== PaymentStatus.PAID
      );
      if (assignedTable.status === TableStatus.OCCUPIED && occupiedByOtherOrder) {
        showQRToast(`Table ${assignedTable.number} is currently occupied by an active order.`, 'error');
        return false;
      }
      if (String(assignedTable.status) === 'MAINTENANCE') {
        showQRToast(`Table ${assignedTable.number} is under maintenance.`, 'error');
        return false;
      }
    }

    const updates: Record<string, any> = { status: nextStatus };
    if (nextStatus === ReservationStatus.SEATED) updates.seatedAt = Date.now();
    if (nextStatus === ReservationStatus.COMPLETED) updates.completedAt = Date.now();

    if (mock.isMockModeActive) {
      setReservations((prev) => prev.map((r) => (r.id === res.id ? { ...r, ...updates, updatedAt: Date.now() } : r)));
      showQRToast(`${res.customerName} marked ${nextStatus.replace(/_/g, ' ')} (mock).`, 'success');
      return true;
    }

    try {
      await firestore.reservations.update(user.organizationId, res.id, updates as any, user.uid || 'SYSTEM');
      if (assignedTable) {
        if (nextStatus === ReservationStatus.CONFIRMED && assignedTable.status === TableStatus.AVAILABLE) {
          await syncTableStatusSafe(assignedTable.id, TableStatus.RESERVED);
        } else if (nextStatus === ReservationStatus.SEATED) {
          await syncTableStatusSafe(assignedTable.id, TableStatus.OCCUPIED);
        } else if (
          nextStatus === ReservationStatus.COMPLETED ||
          nextStatus === ReservationStatus.CANCELLED ||
          nextStatus === ReservationStatus.NO_SHOW
        ) {
          if (isTableSafeToRelease(assignedTable.id, assignedTable.number, res.id)) {
            await syncTableStatusSafe(assignedTable.id, TableStatus.AVAILABLE);
          }
        }
      }
      logAction('RESERVATION_STATUS_UPDATED', 'Order', res.id, ActionOutcome.SUCCESS, `${res.customerName} -> ${nextStatus}`);
      showQRToast(`${res.customerName} marked ${nextStatus.replace(/_/g, ' ')}.`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to transition reservation status:', err);
      showQRToast(err?.message || 'Unable to update reservation status.', 'error');
      return false;
    }
  }, [user, tables, activeOrders, mock.isMockModeActive, syncTableStatusSafe, isTableSafeToRelease, logAction, showQRToast]);

  const handleDeleteReservation = useCallback(async (res: Reservation): Promise<boolean> => {
    if (!user?.organizationId) return false;
    if (!['owner', 'manager', 'system_admin'].includes(user.role)) {
      showQRToast('Only Owner or Manager can delete reservations.', 'error');
      return false;
    }
    if (mock.isMockModeActive) {
      setReservations((prev) => prev.filter((r) => r.id !== res.id));
      showQRToast('Reservation deleted (mock).', 'success');
      return true;
    }
    try {
      await firestore.reservations.hardDelete(user.organizationId, res.id);
      if (res.tableId) {
        const tbl = tables.find((t) => t.id === res.tableId);
        if (tbl && tbl.status === TableStatus.RESERVED && isTableSafeToRelease(res.tableId, tbl.number, res.id)) {
          await syncTableStatusSafe(res.tableId, TableStatus.AVAILABLE);
        }
      }
      logAction('RESERVATION_DELETED', 'Order', res.id, ActionOutcome.SUCCESS, `Deleted booking for ${res.customerName}.`);
      showQRToast('Reservation deleted.', 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to delete reservation:', err);
      showQRToast(err?.message || 'Unable to delete reservation.', 'error');
      return false;
    }
  }, [user, mock.isMockModeActive, tables, isTableSafeToRelease, syncTableStatusSafe, logAction, showQRToast]);

  const handlePlaceOrderFromReservation = useCallback((res: Reservation) => {
    if (
      res.status === ReservationStatus.COMPLETED ||
      res.status === ReservationStatus.CANCELLED ||
      res.status === ReservationStatus.NO_SHOW
    ) {
      showQRToast('Cannot place an order on a completed, cancelled, or no-show reservation.', 'error');
      return;
    }
    const assignedTable = res.tableId ? tables.find((t) => t.id === res.tableId) : undefined;
    setActiveReservationContext({
      reservationId: res.id,
      tableId: assignedTable?.id || res.tableId || undefined,
      tableNumber: assignedTable?.number || res.tableNumber || undefined,
      guestName: res.customerName,
      partySize: res.guests,
    });
    if (assignedTable?.id) {
      setSelectedTableId(assignedTable.id);
    } else {
      setSelectedTableId(null);
    }
    setActiveView('POS');
    showQRToast(
      `Ready to place order for ${res.customerName}${assignedTable ? ` (Table ${assignedTable.number})` : ''}.`,
      'info'
    );
  }, [tables, showQRToast]);

  useEffect(() => {
    orderIdempotencyKeyRef.current = null;
  }, [cart]);

  const executeSubmitOrder = useCallback(async () => {
    if (!user || !user.organizationId || cart.length === 0) return;
    if (isReadOnlyAdmin) {
      showQRToast('System Administrator is read-only on tenant orders.', 'error');
      return;
    }
    if (!mock.isMockModeActive && effectiveSubscription.isReadOnlyExpired) {
      showQRToast('Subscription expired (grace window ended). Workspace is read-only for new orders — please submit an upgrade request.', 'error');
      return;
    }
    if (isSubmittingOrderRef.current) return;

    // Validate finite non-negative prices and positive integer quantities
    for (const item of cart) {
      const price = Number(item.price);
      const qty = Number(item.quantity);
      if (!Number.isFinite(price) || price < 0 || !Number.isFinite(qty) || qty <= 0) {
        showQRToast(`Invalid price or quantity for "${item.name}".`, 'error');
        return;
      }
    }

    isSubmittingOrderRef.current = true;
    setIsSubmittingOrder(true);
    const currentTable = tables.find(t => t.id === selectedTableId);
    const rawSubtotal = cart.reduce((acc, i) => acc + (Number(i.price) * Number(i.quantity)), 0);
    const totalAmount = Math.round(rawSubtotal * 100) / 100;
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      showQRToast('Order total must be greater than zero.', 'error');
      isSubmittingOrderRef.current = false;
      setIsSubmittingOrder(false);
      return;
    }

    const resCtx = activeReservationContext;
    const isGuestOrder = user.role === 'guest';
    const initialOrderStatus = isGuestOrder ? OrderStatus.AWAITING_APPROVAL : OrderStatus.PENDING;
    const effectiveCustomerName = (!isGuestOrder && resCtx?.guestName) ? resCtx.guestName : user.name;
    const effectiveTableNumber = currentTable?.number || resCtx?.tableNumber;

    try {
      const preparedItems = await Promise.all(cart.map(async item => {
        const baseItem: any = {
          id: item.cartId || `cart_${Date.now()}_${Math.random().toString(36).substring(2)}`,
          menuItemId: item.id,
          name: item.name,
          quantity: Math.max(1, Math.round(Number(item.quantity))),
          unitPrice: Math.round(Number(item.price) * 100) / 100,
          optionsSelected: (item.selectedOptions || []).map(o => {
            const rawMod = Number((o as any).priceModifier ?? (o as any).price ?? 0);
            return {
              optionId: o.name,
              name: o.name,
              price: Number.isFinite(rawMod) ? Math.round(rawMod * 100) / 100 : 0
            };
          }),
          fulfilled: false,
          legacyCartItem: item
        };
        if (item.notes) {
          baseItem.notes = item.notes;
        }

        // Only staff roles have read access to recipes/inventory for cost snapshot capture
        if (!isGuestOrder && !mock.isMockModeActive) {
          try {
            const snapshot = await captureOrderItemSnapshot(user.organizationId!, baseItem);
            if (snapshot) {
              return {
                ...baseItem,
                recipeId: snapshot.recipeId,
                recipeVersion: snapshot.recipeVersion,
                snapshotCapturedAt: snapshot.snapshotCapturedAt,
                resourceSnapshot: snapshot.resourceSnapshot,
                estimatedFoodCost: snapshot.estimatedFoodCost
              };
            }
          } catch (snapError) {
            console.error('Failed to capture snapshot for item', item.id, snapError);
          }
        }

        return baseItem;
      }));

      const idempotencyKey = orderIdempotencyKeyRef.current || generateIdempotencyKey('ord');
      orderIdempotencyKeyRef.current = idempotencyKey;
      const nowMs = Date.now();
      const initialHistoryEntry = {
        status: initialOrderStatus,
        at: nowMs,
        by: user.uid || 'SYSTEM',
        role: user.role,
        note: isGuestOrder ? 'Guest QR order placed (PAY_AFTER)' : 'Staff order submitted'
      };

      // Offline/local fallback if Firebase Anonymous Auth is disabled in Console OR in Mock Test Mode
      if ((isGuestOrder && !auth?.currentUser) || mock.isMockModeActive) {
        const localOrder: Order = {
          id: `local_${idempotencyKey}`,
          branchId: activeBranchId,
          paymentTiming: 'PAY_AFTER',
          idempotencyKey,
          sessionId: isGuestOrder ? (activeGuestSessionId || undefined) : undefined,
          statusHistory: [initialHistoryEntry],
          tableId: effectiveTableNumber,
          reservationId: resCtx?.reservationId,
          partySize: resCtx?.partySize,
          customerId: user.uid,
          customerName: effectiveCustomerName,
          status: initialOrderStatus,
          paymentStatus: PaymentStatus.PENDING,
          total: totalAmount,
          timestamp: nowMs,
          createdBy: user.role,
          guestAvatar: user.guestAvatar,
          guestColor: user.guestColor,
          items: cart
        };
        setActiveOrders(prev => prev.some(o => o.idempotencyKey === idempotencyKey) ? prev : [localOrder, ...prev]);
        orderIdempotencyKeyRef.current = null;
        if (resCtx?.reservationId) {
          setReservations(prev =>
            prev.map(r =>
              r.id === resCtx.reservationId
                ? { ...r, orderId: localOrder.id, orderIds: [...(r.orderIds || []), localOrder.id] }
                : r
            )
          );
          setActiveReservationContext(null);
          setSelectedTableId(null);
        }
        setCart([]);
        setSecurityError(null);
        logAction('ORDER_SUBMITTED', 'Order', localOrder.id, ActionOutcome.SUCCESS, resCtx ? `Linked to reservation ${resCtx.reservationId}` : 'Local demo order.');
        showQRToast(resCtx ? `Order sent to kitchen for ${resCtx.guestName}!` : 'Order submitted!', 'success');
        return;
      }

      const orderDoc: Record<string, any> = {
        branchId: activeBranchId,
        paymentTiming: 'PAY_AFTER',
        idempotencyKey,
        statusHistory: [initialHistoryEntry],
        customerName: effectiveCustomerName,
        customerId: user.uid,
        orderType: effectiveTableNumber ? 'DINE_IN' : 'TAKEAWAY',
        status: initialOrderStatus,
        paymentStatus: 'PENDING',
        subtotal: totalAmount,
        taxTotal: 0,
        discountTotal: 0,
        grandTotal: totalAmount,
        orderSource: user.role,
        kitchenStatus: 'PENDING',
        items: preparedItems
      };
      if (effectiveTableNumber) orderDoc.tableId = effectiveTableNumber;
      if (isGuestOrder && activeGuestSessionId) orderDoc.sessionId = activeGuestSessionId;
      if (!isGuestOrder && resCtx?.reservationId) orderDoc.reservationId = resCtx.reservationId;
      if (!isGuestOrder && typeof resCtx?.partySize === 'number') orderDoc.partySize = resCtx.partySize;
      if (user.guestAvatar) orderDoc.guestAvatar = user.guestAvatar;
      if (user.guestColor) orderDoc.guestColor = user.guestColor;

      const created = await firestore.orders.set(user.organizationId, idempotencyKey, orderDoc as any, user.uid || 'SYSTEM');
      orderIdempotencyKeyRef.current = null;

      // Link order back to the originating reservation without dropping existing linked orderIds
      if (!isGuestOrder && resCtx?.reservationId) {
        const existingRes = reservations.find(r => r.id === resCtx.reservationId);
        const nextOrderIds = Array.from(new Set([...(existingRes?.orderIds || []), created.id]));
        try {
          await firestore.reservations.update(
            user.organizationId,
            resCtx.reservationId,
            { orderId: created.id, orderIds: nextOrderIds } as any,
            user.uid || 'SYSTEM'
          );
        } catch (linkErr: any) {
          console.warn('[Reservations] Failed to link orderId on reservation:', linkErr?.message || linkErr);
        }
      }

      const submittedOrder: Order = {
        id: created.id,
        branchId: activeBranchId,
        paymentTiming: 'PAY_AFTER',
        idempotencyKey,
        sessionId: isGuestOrder ? (activeGuestSessionId || undefined) : undefined,
        statusHistory: [initialHistoryEntry],
        tableId: effectiveTableNumber,
        reservationId: !isGuestOrder ? resCtx?.reservationId : undefined,
        partySize: !isGuestOrder ? resCtx?.partySize : undefined,
        customerId: user.uid,
        customerName: effectiveCustomerName,
        status: initialOrderStatus,
        paymentStatus: PaymentStatus.PENDING,
        total: totalAmount,
        timestamp: created.createdAt || Date.now(),
        updatedAt: created.updatedAt || Date.now(),
        createdBy: user.role,
        guestAvatar: user.guestAvatar,
        guestColor: user.guestColor,
        items: cart
      };
      setActiveOrders(prev => {
        const next = prev.some(o => o.id === submittedOrder.id) ? prev : [submittedOrder, ...prev];
        if (isGuestOrder) {
          saveGuestSessionOrders(user.uid, next);
        }
        return next;
      });
      setCart([]);
      if (resCtx?.reservationId) {
        setActiveReservationContext(null);
        setSelectedTableId(null);
      }
      setSecurityError(null);
      logAction('ORDER_SUBMITTED', 'Order', created.id || 'NEW', ActionOutcome.SUCCESS, resCtx ? `From reservation ${resCtx.reservationId}` : undefined);
      showQRToast(
        isGuestOrder
          ? 'Order sent for approval!'
          : resCtx
            ? `Order #${created.id.slice(-4)} sent to kitchen for ${resCtx.guestName}!`
            : 'Order sent to kitchen!',
        'success'
      );
    } catch (err: any) {
      setSecurityError(err.message);
      logAction('ORDER_COMMIT_FAILURE', 'Order', 'NEW', ActionOutcome.FAILURE, err.message);
      showQRToast(err?.message || 'Unable to place order.', 'error');
    } finally {
      isSubmittingOrderRef.current = false;
      setIsSubmittingOrder(false);
    }
  }, [user, isReadOnlyAdmin, activeBranchId, activeGuestSessionId, cart, logAction, tables, selectedTableId, showQRToast, activeReservationContext, reservations, mock.isMockModeActive]);

  const handleApproveGuestOrder = useCallback(async (o: Order) => {
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_ORDERS)) {
      showQRToast(isReadOnlyAdmin ? 'System Administrator is read-only.' : 'Insufficient permissions to approve orders.', 'error');
      return;
    }
    const historyEntry = { status: OrderStatus.PENDING, at: Date.now(), by: user.uid || 'SYSTEM', role: user.role, note: 'Guest order approved' };
    if (mock.isMockModeActive || o.id.startsWith('local_')) {
      setActiveOrders(prev => prev.map(ord => ord.id === o.id ? { ...ord, status: OrderStatus.PENDING, updatedAt: Date.now(), statusHistory: [...(ord.statusHistory || []), historyEntry] } : ord));
      if (mock.isMockModeActive) {
        mock.updateMockOrder(o.id, { status: OrderStatus.PENDING });
      }
      logAction('ORDER_APPROVED', 'Order', o.id, ActionOutcome.SUCCESS, `Staff ${user?.name} approved guest request (local/mock).`);
      showQRToast(`Order #${o.id.slice(-4)} approved.`, 'success');
      return;
    }
    try {
      await firestore.orders.update(user.organizationId, o.id, { status: OrderStatus.PENDING, statusHistory: firestoreArrayUnion(historyEntry) } as any, user.uid || 'SYSTEM');
      logAction('ORDER_APPROVED', 'Order', o.id, ActionOutcome.SUCCESS, `Staff ${user?.name} approved guest request.`);
    } catch (err: any) {
      showQRToast(err?.message || 'Unable to approve order. Check your role permissions.', 'error');
      logAction('ORDER_APPROVED', 'Order', o.id, ActionOutcome.FAILURE, err?.message);
    }
  }, [user, isReadOnlyAdmin, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.updateMockOrder]);

  const handleRejectGuestOrder = useCallback(async (o: Order) => {
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_ORDERS)) {
      showQRToast(isReadOnlyAdmin ? 'System Administrator is read-only.' : 'Insufficient permissions to reject orders.', 'error');
      return;
    }
    const historyEntry = { status: OrderStatus.CANCELLED, at: Date.now(), by: user.uid || 'SYSTEM', role: user.role, note: 'Guest order rejected' };
    if (mock.isMockModeActive || o.id.startsWith('local_')) {
      setActiveOrders(prev => prev.map(ord => ord.id === o.id ? { ...ord, status: OrderStatus.CANCELLED, updatedAt: Date.now(), statusHistory: [...(ord.statusHistory || []), historyEntry] } : ord));
      if (mock.isMockModeActive) {
        mock.updateMockOrder(o.id, { status: OrderStatus.CANCELLED });
      }
      logAction('ORDER_REJECTED', 'Order', o.id, ActionOutcome.SUCCESS, `Staff ${user?.name} rejected guest request (local/mock).`);
      showQRToast(`Order #${o.id.slice(-4)} rejected.`, 'info');
      return;
    }
    try {
      await firestore.orders.update(user.organizationId, o.id, { status: OrderStatus.CANCELLED, statusHistory: firestoreArrayUnion(historyEntry) } as any, user.uid || 'SYSTEM');
      logAction('ORDER_REJECTED', 'Order', o.id, ActionOutcome.SUCCESS, `Staff ${user?.name} rejected guest request.`);
    } catch (err: any) {
      showQRToast(err?.message || 'Unable to reject order. Check your role permissions.', 'error');
      logAction('ORDER_REJECTED', 'Order', o.id, ActionOutcome.FAILURE, err?.message);
    }
  }, [user, isReadOnlyAdmin, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.updateMockOrder]);

  const handleCashierConfirmPayment = useCallback(async (
    o: Order,
    method: 'CASH' | 'CARD' | 'TELEBIRR' | 'CHAPA' = (o.paymentMethod as any) || 'CASH',
    meta?: {
      txRef?: string;
      processorTransactionId?: string;
      channel?: string;
      gateway?: 'CHAPA_API' | 'SANDBOX_SIMULATOR' | 'MANUAL';
      currency?: string;
    }
  ) => {
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.PROCESS_PAYMENTS)) {
      showQRToast(isReadOnlyAdmin ? 'System Administrator is read-only.' : 'Insufficient permissions to process payments.', 'error');
      return;
    }
    const historyEntry = { status: OrderStatus.PAID, at: Date.now(), by: user.uid || 'SYSTEM', role: user.role, note: `Payment confirmed (${method})` };
    const settledPatch: Partial<Order> = {
      status: OrderStatus.PAID,
      paymentStatus: PaymentStatus.PAID,
      paymentMethod: method,
      txRef: meta?.txRef || o.txRef,
      processorTransactionId: meta?.processorTransactionId || o.processorTransactionId,
      paymentChannel: meta?.channel || o.paymentChannel,
      currency: meta?.currency || o.currency || (method === 'CHAPA' ? 'ETB' : 'USD'),
      updatedAt: Date.now(),
      statusHistory: [...(o.statusHistory || []), historyEntry]
    };
    if (mock.isMockModeActive || o.id.startsWith('local_')) {
      setActiveOrders(prev => prev.map(ord => ord.id === o.id ? { ...ord, ...settledPatch } : ord));
      if (mock.isMockModeActive) {
        mock.updateMockOrder(o.id, settledPatch);
      }
      setLastConfirmedOrder({ ...o, ...settledPatch });
      if (method === 'CASH' && activeUserShift && activeUserShift.drawerEnabled) {
        const saleAmount = Math.round(Math.max(0, Number(o.total || 0)) * 100) / 100;
        if (saleAmount > 0) {
          setShifts(prev => {
            const next = prev.map(s => {
              if (s.id !== activeUserShift.id) return s;
              const nextCashSales = Math.round((Number(s.cashSalesTotal || 0) + saleAmount) * 100) / 100;
              const nextExpected = computeExpectedCash(
                s.openingFloat,
                nextCashSales,
                s.adjustments || []
              );
              return { ...s, cashSalesTotal: nextCashSales, expectedCash: nextExpected };
            });
            saveSessionShifts(user.organizationId, user.uid, next);
            return next;
          });
        }
      }
      logAction('PAYMENT_CONFIRMED', 'Order', o.id, ActionOutcome.SUCCESS, `Settled locally via ${method}${meta?.txRef ? ` (${meta.txRef})` : ''}.`);
      showQRToast(`Payment settled via ${method}!`, 'success');
      return;
    }
    if (!auth?.currentUser) {
      showQRToast('Your staff session has expired. Please sign in again to settle payments.', 'error');
      return;
    }
    try {
      await InventoryPostingEngine.completeOrderPaymentAndInventoryPosting(
        user.organizationId,
        o.id,
        user.uid || 'SYSTEM',
        {
          paymentMethod: method,
          txRef: meta?.txRef || o.txRef,
          processorTransactionId: meta?.processorTransactionId || o.processorTransactionId,
          channel: meta?.channel || o.paymentChannel,
          gateway: meta?.gateway || (method === 'CHAPA' ? 'SANDBOX_SIMULATOR' : 'MANUAL'),
          currency: meta?.currency || o.currency || (method === 'CHAPA' ? 'ETB' : 'USD'),
          statusHistoryEntry: historyEntry
        }
      );
      setLastConfirmedOrder({
        ...o,
        status: OrderStatus.PAID,
        paymentStatus: PaymentStatus.PAID,
        paymentMethod: method,
        txRef: meta?.txRef || o.txRef,
        processorTransactionId: meta?.processorTransactionId || o.processorTransactionId,
        paymentChannel: meta?.channel || o.paymentChannel,
        currency: meta?.currency || o.currency || (method === 'CHAPA' ? 'ETB' : 'USD')
      });
      if (method === 'CASH' && activeUserShift && activeUserShift.drawerEnabled) {
        const saleAmount = Math.round(Math.max(0, Number(o.total || 0)) * 100) / 100;
        if (saleAmount > 0) {
          setShifts(prev => {
            const next = prev.map(s => {
              if (s.id !== activeUserShift.id) return s;
              const nextCashSales = Math.round((Number(s.cashSalesTotal || 0) + saleAmount) * 100) / 100;
              const nextExpected = computeExpectedCash(
                s.openingFloat,
                nextCashSales,
                s.adjustments || []
              );
              return { ...s, cashSalesTotal: nextCashSales, expectedCash: nextExpected };
            });
            saveSessionShifts(user.organizationId, user.uid, next);
            return next;
          });
          if (!mock.isMockModeActive && !activeUserShift.id.startsWith('local_') && firestoreDb && auth?.currentUser) {
            const shiftRef = firestoreDoc(
              firestoreDb,
              'organizations',
              user.organizationId,
              'shifts',
              activeUserShift.id
            );
            firestoreUpdateDoc(shiftRef, {
              cashSalesTotal: firestoreIncrement(saleAmount),
              expectedCash: firestoreIncrement(saleAmount),
              updatedBy: user.uid || 'SYSTEM',
              updatedAt: Date.now()
            }).catch(shiftErr => {
              console.warn('[Shift] Cash sale sync failed:', shiftErr?.message || shiftErr);
              showQRToast('Payment settled, but shift cash drawer sync failed.', 'warning');
            });
          }
        }
      }
      logAction('PAYMENT_CONFIRMED', 'Order', o.id, ActionOutcome.SUCCESS, `Settled via ${method}${meta?.txRef ? ` (${meta.txRef})` : ''}.`);
      showQRToast(`Payment settled via ${method}!`, 'success');
    } catch (error: any) {
      console.error('Payment and inventory posting failed:', error);
      logAction('PAYMENT_CONFIRMED', 'Order', o.id, ActionOutcome.FAILURE, error?.message);
      const friendlyMessage =
        error?.code === 'permission-denied' || String(error?.message || '').includes('Missing or insufficient permissions')
          ? `Permission denied while settling order. Verify your account (${user.role}) is an active Owner, Manager, or Cashier in this organization.`
          : error?.message || 'Payment settlement failed.';
      showQRToast(friendlyMessage, 'error');
    }
  }, [user, isReadOnlyAdmin, hasPermission, activeUserShift, logAction, showQRToast, mock.isMockModeActive, mock.updateMockOrder]);

  const handleChapaCompletion = useCallback(async (payload: ChapaPaymentCompletionPayload) => {
    if (!CHAPA_ENABLED) {
      showQRToast('Online Chapa checkout is currently disabled. Pay via Cash or Card at the cashier.', 'info');
      setChapaTargetOrder(null);
      return;
    }
    if (!user?.organizationId) return;
    const isStaffCashier = user.role !== 'guest' && hasPermission(Permission.PROCESS_PAYMENTS);
    const expectedAmount = Number((payload.order as any).grandTotal ?? payload.order.total ?? 0);

    try {
      if (String(payload.currency || '').toUpperCase() !== 'ETB') {
        showQRToast('Invalid payment currency. Expected ETB.', 'error');
        setChapaTargetOrder(null);
        return;
      }

      let verifiedTxRef = payload.txRef;
      let verifiedProcessorId = payload.processorTransactionId;
      let verifiedChannel = payload.channel;
      let verifiedMode = payload.mode;

      if (mock.isMockModeActive || payload.order.id.startsWith('local_')) {
        if (expectedAmount > 0 && Math.abs(Number(payload.amount || 0) - expectedAmount) > 0.01) {
          showQRToast('Payment amount does not match the order total.', 'error');
          setChapaTargetOrder(null);
          return;
        }
        if (isStaffCashier) {
          await handleCashierConfirmPayment(payload.order, 'CHAPA', {
            txRef: verifiedTxRef,
            processorTransactionId: verifiedProcessorId,
            channel: verifiedChannel,
            gateway: verifiedMode,
            currency: 'ETB'
          });
        } else {
          const mockSubmitPatch: Partial<Order> = {
            paymentStatus: PaymentStatus.SUBMITTED,
            paymentMethod: 'CHAPA',
            txRef: verifiedTxRef,
            processorTransactionId: verifiedProcessorId,
            paymentChannel: verifiedChannel,
            currency: 'ETB'
          };
          setActiveOrders(prev => prev.map(ord => ord.id === payload.order.id ? { ...ord, ...mockSubmitPatch } : ord));
          if (mock.isMockModeActive) {
            mock.updateMockOrder(payload.order.id, mockSubmitPatch);
          }
          showQRToast(`Chapa Sandbox verified (${verifiedTxRef}) in local demo mode.`, 'info');
        }
        setChapaTargetOrder(null);
        return;
      }

      if (auth?.currentUser) {
        if (!isServerApiEnabled()) {
          showQRToast(`Chapa verification is ${SERVER_API_UNAVAILABLE_MESSAGE.toLowerCase()}`, 'error');
          setChapaTargetOrder(null);
          return;
        }
        const serverCheck = await verifyChapaPayment(payload.txRef);
        const verifiedAmount = Number(serverCheck.amount || 0);
        if (
          !serverCheck.success ||
          serverCheck.status !== 'PAID' ||
          serverCheck.txRef !== payload.txRef ||
          String(serverCheck.currency || '').toUpperCase() !== 'ETB' ||
          (serverCheck.orderId && serverCheck.orderId !== payload.order.id) ||
          (expectedAmount > 0 && Math.abs(verifiedAmount - expectedAmount) > 0.01)
        ) {
          logAction(
            'PAYMENT_VERIFICATION_REJECTED',
            'Order',
            payload.order.id,
            ActionOutcome.FAILURE,
            `Chapa verification mismatch for ${payload.txRef}`
          );
          showQRToast('Payment verification mismatch detected. Order was not settled.', 'error');
          setChapaTargetOrder(null);
          return;
        }
        verifiedTxRef = serverCheck.txRef;
        verifiedProcessorId = serverCheck.processorTransactionId || payload.processorTransactionId;
        verifiedChannel = serverCheck.channel || payload.channel;
        verifiedMode = serverCheck.mode || payload.mode;
      } else if (expectedAmount > 0 && Math.abs(Number(payload.amount || 0) - expectedAmount) > 0.01) {
        showQRToast('Payment amount does not match the order total.', 'error');
        setChapaTargetOrder(null);
        return;
      }

      if (isStaffCashier) {
        await handleCashierConfirmPayment(payload.order, 'CHAPA', {
          txRef: verifiedTxRef,
          processorTransactionId: verifiedProcessorId,
          channel: verifiedChannel,
          gateway: verifiedMode,
          currency: 'ETB'
        });
        setChapaTargetOrder(null);
        return;
      }

      if (mock.isMockModeActive || (user.role === 'guest' && !auth?.currentUser)) {
        setActiveOrders(prev => prev.map(ord => ord.id === payload.order.id ? {
          ...ord,
          paymentStatus: PaymentStatus.SUBMITTED,
          paymentMethod: 'CHAPA',
          txRef: verifiedTxRef,
          processorTransactionId: verifiedProcessorId,
          paymentChannel: verifiedChannel,
          currency: 'ETB'
        } : ord));
        showQRToast(`Chapa Sandbox verified (${verifiedTxRef}) in local demo mode.`, 'info');
        setChapaTargetOrder(null);
        return;
      }

      await firestore.orders.update(
        user.organizationId,
        payload.order.id,
        {
          paymentStatus: PaymentStatus.SUBMITTED,
          paymentMethod: 'CHAPA',
          txRef: verifiedTxRef,
          processorTransactionId: verifiedProcessorId,
          paymentChannel: verifiedChannel,
          currency: 'ETB'
        } as any,
        user.uid || 'GUEST'
      );
      setActiveOrders(prev => {
        const next = prev.map(ord => ord.id === payload.order.id ? {
          ...ord,
          paymentStatus: PaymentStatus.SUBMITTED,
          paymentMethod: 'CHAPA' as const,
          txRef: verifiedTxRef,
          processorTransactionId: verifiedProcessorId,
          paymentChannel: verifiedChannel,
          currency: 'ETB'
        } : ord);
        if (user.role === 'guest') {
          saveGuestSessionOrders(user.uid, next);
        }
        return next;
      });
      logAction('PAYMENT_SUBMITTED', 'Order', payload.order.id, ActionOutcome.SUCCESS, `Chapa verified (${verifiedTxRef}).`);
      showQRToast(`Chapa payment verified (${verifiedTxRef}). Sent to cashier!`, 'success');
    } catch (err: any) {
      console.error('Chapa order verification/update failed:', err);
      showQRToast(err?.message || 'Unable to verify or record Chapa order payment.', 'error');
    } finally {
      setChapaTargetOrder(null);
    }
  }, [user, hasPermission, handleCashierConfirmPayment, logAction, showQRToast, mock.isMockModeActive, mock.updateMockOrder]);

  const handleCreateTable = useCallback(async (newTable: Omit<Table, 'id'>): Promise<boolean> => {
    const trimmedNumber = String(newTable.number || '').trim();
    if (!trimmedNumber) {
      showQRToast('Table number or label is required.', 'error');
      return false;
    }
    const capacity = Math.round(Number(newTable.capacity));
    if (!Number.isFinite(capacity) || !Number.isInteger(Number(newTable.capacity)) || capacity <= 0) {
      showQRToast('Table capacity must be a positive whole number.', 'error');
      return false;
    }
    if (!Object.values(TableStatus).includes(newTable.status)) {
      showQRToast('Invalid table status selected.', 'error');
      return false;
    }
    const normalizedZone = String(newTable.zoneId || '').trim();
    if (mock.isMockModeActive) {
      const res = mock.createMockTable({
        ...newTable,
        number: trimmedNumber,
        capacity,
        ...(normalizedZone ? { zoneId: normalizedZone } : {}),
      });
      if (res.ok) showQRToast(`Created Table ${trimmedNumber} (mock).`, 'success');
      else showQRToast(res.error || 'Failed to create table.', 'error');
      return res.ok;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_FLOOR) || !['owner', 'manager'].includes(user.role)) {
      showQRToast(isReadOnlyAdmin ? 'System Administrator is read-only.' : 'Insufficient permissions to create floor tables.', 'error');
      return false;
    }
    if (tables.some(t => t.number.trim().toLowerCase() === trimmedNumber.toLowerCase())) {
      showQRToast(`Table "${trimmedNumber}" already exists in this branch.`, 'error');
      return false;
    }
    const x = Number.isFinite(Number(newTable.x)) ? Math.round(Math.max(0, Math.min(100, Number(newTable.x)))) : 20;
    const y = Number.isFinite(Number(newTable.y)) ? Math.round(Math.max(0, Math.min(100, Number(newTable.y)))) : 20;
    const tableId = `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await firestore.tables.set(user.organizationId, tableId, {
        branchId: activeBranchId,
        name: `Table ${trimmedNumber}`,
        positionX: x,
        positionY: y,
        capacity,
        status: newTable.status as any,
        shape: newTable.shape as any,
        ...(normalizedZone ? { zoneId: normalizedZone } : {}),
      }, user.uid || 'SYSTEM');
      logAction('TABLE_CREATED', 'Table', tableId, ActionOutcome.SUCCESS, `Created Station ${trimmedNumber}.`);
      showQRToast(`Created Table ${trimmedNumber}.`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to create table:', err);
      showQRToast(err?.message || 'Failed to create table.', 'error');
      return false;
    }
  }, [user, tables, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.createMockTable]);

  const handleUpdateTable = useCallback(async (updatedTable: Table): Promise<boolean> => {
    const trimmedNumber = String(updatedTable.number || '').trim();
    if (!trimmedNumber) {
      showQRToast('Table number or label is required.', 'error');
      return false;
    }
    const capacity = Math.round(Number(updatedTable.capacity));
    if (!Number.isFinite(capacity) || capacity <= 0) {
      showQRToast('Table capacity must be a positive whole number.', 'error');
      return false;
    }
    if (!Object.values(TableStatus).includes(updatedTable.status)) {
      showQRToast('Invalid table status selected.', 'error');
      return false;
    }
    const normalizedZone = String(updatedTable.zoneId || '').trim();
    if (mock.isMockModeActive) {
      const ok = mock.updateMockTable({
        ...updatedTable,
        number: trimmedNumber,
        capacity,
        ...(normalizedZone ? { zoneId: normalizedZone } : { zoneId: undefined }),
      });
      if (ok) showQRToast(`Updated Table ${trimmedNumber} (mock).`, 'success');
      return ok;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_FLOOR) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to modify floor tables.', 'error');
      return false;
    }
    const duplicate = tables.some(
      t => t.id !== updatedTable.id && t.number.trim().toLowerCase() === trimmedNumber.toLowerCase()
    );
    if (duplicate) {
      showQRToast(`Table "${trimmedNumber}" already exists in this branch.`, 'error');
      return false;
    }
    const x = Number(updatedTable.x);
    const y = Number(updatedTable.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      showQRToast('Invalid table coordinates.', 'error');
      return false;
    }
    try {
      await firestore.tables.update(user.organizationId, updatedTable.id, {
        name: `Table ${trimmedNumber}`,
        positionX: Math.round(Math.max(0, Math.min(100, x))),
        positionY: Math.round(Math.max(0, Math.min(100, y))),
        capacity,
        status: updatedTable.status as any,
        shape: updatedTable.shape as any,
        zoneId: normalizedZone || '',
      }, user.uid || 'SYSTEM');
      logAction('TABLE_UPDATED', 'Table', updatedTable.id, ActionOutcome.SUCCESS, `Station ${trimmedNumber} reconfigured.`);
      showQRToast(`Updated Table ${trimmedNumber}.`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to update table:', err);
      showQRToast(err?.message || 'Failed to update table.', 'error');
      return false;
    }
  }, [user, tables, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.updateMockTable]);

  const handleDeleteTable = useCallback(async (tableId: string): Promise<boolean> => {
    const target = tables.find(t => t.id === tableId);
    if (!target) {
      showQRToast('Table not found.', 'error');
      return false;
    }
    if (tables.length <= 1) {
      showQRToast('At least one table must remain on the floor plan.', 'error');
      return false;
    }
    const hasActiveOrder = activeOrders.some(
      o => o.tableId === tableId && !['COMPLETED', 'CANCELLED', 'PAID'].includes(String(o.status))
    );
    if (hasActiveOrder) {
      showQRToast(`Cannot delete Table ${target.number} while an active order is open on it.`, 'error');
      return false;
    }
    const hasActiveReservation = reservations.some(
      r => r.tableId === tableId && ![ReservationStatus.COMPLETED, ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW].includes(r.status)
    );
    if (hasActiveReservation) {
      showQRToast(`Cannot delete Table ${target.number} while an active reservation is assigned to it.`, 'error');
      return false;
    }
    if (mock.isMockModeActive) {
      const ok = mock.deleteMockTable(tableId);
      if (ok) showQRToast(`Deleted Table ${target.number} (mock).`, 'success');
      return ok;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_FLOOR) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to delete floor tables.', 'error');
      return false;
    }
    try {
      await firestore.tables.softDelete(user.organizationId, tableId, user.uid || 'SYSTEM');
      logAction('TABLE_DELETED', 'Table', tableId, ActionOutcome.SUCCESS, `Deleted Station ${target.number}.`);
      showQRToast(`Deleted Table ${target.number}.`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to delete table:', err);
      showQRToast(err?.message || 'Failed to delete table.', 'error');
      return false;
    }
  }, [user, tables, activeOrders, reservations, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.deleteMockTable]);

  const handleCreateIngredient = useCallback(async (ing: Partial<Ingredient>): Promise<boolean> => {
    if (isReadOnlyAdmin || !user?.organizationId || !['owner', 'manager'].includes(user.role)) {
      showQRToast(isReadOnlyAdmin ? 'System Administrator is read-only.' : 'Insufficient permissions to create inventory items.', 'error');
      return false;
    }
    try {
      if (!ing.unit) throw new Error("Unit of measure is required for inventory.");
      const rawStock = Number(ing.stock ?? 0);
      if (!Number.isFinite(rawStock) || rawStock < 0) {
        throw new Error("Stock level must be a finite non-negative number.");
      }
      const roundedStock = Math.round(rawStock * 10000) / 10000;
      const payload = {
        branchId: activeBranchId,
        name: (ing.name || 'New Ingredient').trim(),
        description: '',
        unitOfMeasure: ing.unit,
        currentStock: roundedStock,
        minimumStockLevel: 10,
        status: roundedStock <= 0 ? 'OUT_OF_STOCK' : roundedStock < 10 ? 'LOW_STOCK' : 'IN_STOCK' as any,
        costPerUnit: 0
      };
      if (mock.isMockModeActive) {
        const localId = ing.id || `sim_ing_${Date.now()}`;
        const localIngredient: Ingredient = {
          id: localId,
          name: payload.name,
          unit: ing.unit,
          stock: roundedStock
        };
        setIngredients(prev =>
          ing.id ? prev.map(i => (i.id === ing.id ? localIngredient : i)) : [...prev, localIngredient]
        );
        logAction('INVENTORY_CREATED', 'InventoryItem', localId, ActionOutcome.SUCCESS, `Added ${payload.name} (simulator).`);
        showQRToast(`Added ${payload.name} (simulator only).`, 'success');
        return true;
      }
      if (ing.id) {
        await firestore.inventory.set(user.organizationId, ing.id, payload, user.uid || 'SYSTEM');
      } else {
        await firestore.inventory.create(user.organizationId, payload, user.uid || 'SYSTEM');
      }
      logAction('INVENTORY_CREATED', 'InventoryItem', ing.id || 'NEW', ActionOutcome.SUCCESS, `Added ${payload.name} to inventory.`);
      showQRToast(`Added ${payload.name} to inventory.`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to create ingredient:', err);
      showQRToast(err?.message || 'Failed to create inventory item.', 'error');
      return false;
    }
  }, [user, mock.isMockModeActive, logAction, showQRToast]);

  const handleUpdateIngredient = useCallback(async (id: string, updates: Partial<Ingredient>): Promise<boolean> => {
    const canManageInventory = !isReadOnlyAdmin && ['owner', 'manager'].includes(user?.role || '');
    const canAdjustStockOnly = ['supervisor', 'cashier'].includes(user?.role || '');
    if (!user?.organizationId || (!canManageInventory && !canAdjustStockOnly)) {
      showQRToast('Insufficient permissions to update inventory.', 'error');
      return false;
    }
    try {
      const existingIngredient = ingredients.find(i => i.id === id);
      if (!existingIngredient) return false;

      if (mock.isMockModeActive) {
        if ((updates.name !== undefined || updates.unit !== undefined) && !canManageInventory) {
          showQRToast('Only Owner or Manager can edit item name or unit.', 'error');
          return false;
        }
        const nextStock =
          updates.stock !== undefined
            ? Math.round(Number(updates.stock) * 10000) / 10000
            : existingIngredient.stock;
        if (!Number.isFinite(nextStock) || nextStock < 0) {
          throw new Error('Stock level must be a finite non-negative number.');
        }
        setIngredients(prev =>
          prev.map(i =>
            i.id === id
              ? {
                  ...i,
                  ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
                  ...(updates.unit !== undefined ? { unit: updates.unit } : {}),
                  ...(updates.stock !== undefined ? { stock: nextStock } : {}),
                }
              : i
          )
        );
        return true;
      }

      const docUpdates: any = {};
      let hasMetadataUpdates = false;

      if (updates.name !== undefined || updates.unit !== undefined) {
        if (!canManageInventory) {
          showQRToast('Only Owner or Manager can edit item name or unit.', 'error');
          return false;
        }
        if (updates.name !== undefined) {
          docUpdates.name = updates.name.trim();
          hasMetadataUpdates = true;
        }
        if (updates.unit !== undefined) {
          docUpdates.unitOfMeasure = updates.unit;
          hasMetadataUpdates = true;
        }
      }

      if (updates.stock !== undefined) {
        const previousStock = Number(existingIngredient.stock ?? 0);
        const requestedStock = Number(updates.stock);
        if (!Number.isFinite(requestedStock) || requestedStock < 0) {
          throw new Error('Stock level must be a finite non-negative number.');
        }
        const roundedRequested = Math.round(requestedStock * 10000) / 10000;
        const delta = Math.round((roundedRequested - previousStock) * 10000) / 10000;
        
        if (delta !== 0) {
          await firestore.inventory.adjustStock(
            user.organizationId,
            id,
            delta,
            'Manual Adjustment',
            user.uid || 'SYSTEM'
          );
        }
        
        // Only owner/manager/system_admin may update non-stock fields like `status` per firestore.rules
        if (canManageInventory) {
          const newStatus = roundedRequested <= 0 ? 'OUT_OF_STOCK' : roundedRequested < 10 ? 'LOW_STOCK' : 'IN_STOCK';
          docUpdates.status = newStatus;
          hasMetadataUpdates = true;
        }
      }

      if (hasMetadataUpdates && canManageInventory) {
        await firestore.inventory.update(user.organizationId, id, docUpdates, user.uid || 'SYSTEM');
      }
      return true;
    } catch (err: any) {
      console.error('Failed to update ingredient:', err);
      showQRToast(err?.message || 'Failed to update inventory item.', 'error');
      return false;
    }
  }, [user, ingredients, mock.isMockModeActive, showQRToast]);

  const handleDeleteIngredient = useCallback(async (id: string): Promise<boolean> => {
    if (isReadOnlyAdmin || !user?.organizationId || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to delete inventory items.', 'error');
      return false;
    }
    if (mock.isMockModeActive) {
      setIngredients(prev => prev.filter(i => i.id !== id));
      logAction('INVENTORY_DELETED', 'InventoryItem', id, ActionOutcome.SUCCESS, 'Removed ingredient (simulator).');
      showQRToast('Inventory item removed (simulator only).', 'success');
      return true;
    }
    try {
      await firestore.inventory.softDelete(user.organizationId, id, user.uid || 'SYSTEM');
      logAction('INVENTORY_DELETED', 'InventoryItem', id, ActionOutcome.SUCCESS, 'Removed ingredient.');
      showQRToast('Inventory item removed.', 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to delete ingredient:', err);
      showQRToast(err?.message || 'Failed to delete inventory item.', 'error');
      return false;
    }
  }, [user, mock.isMockModeActive, logAction, showQRToast]);

  const handleUpdateRole = useCallback(async (newRole: RoleDefinition) => {
    if (!user?.organizationId || !user?.uid) return;
    if (!hasPermission(Permission.MANAGE_ROLES) || (user.role !== 'owner' && user.role !== 'system_admin')) {
      showQRToast('Only Owner or System Administrator can modify authority protocols.', 'error');
      return;
    }
    if ((String(newRole.id) === 'system_admin' || String(newRole.id) === 'super_admin') && user.role !== 'system_admin') {
      showQRToast('Only System Administrator can modify the system_admin protocol.', 'error');
      return;
    }
    setRoleDefinitions(prev => {
        const index = prev.findIndex(r => r.id === newRole.id);
        if (index !== -1) {
            const updated = [...prev];
            updated[index] = newRole;
            return updated;
        }
        return [...prev, newRole];
    });
    if (mock.isMockModeActive) {
      logAction('ROLE_DEFINITION_MODIFIED', 'RoleDefinition', String(newRole.id), ActionOutcome.SUCCESS, `Authority protocol '${newRole.name}' adjusted (simulator).`);
      showQRToast(`Authority protocol '${newRole.name}' updated (simulator only).`, 'success');
      return;
    }
    try {
      await firestore.roleDefinitions.set(
        user.organizationId,
        String(newRole.id),
        {
          name: newRole.name,
          permissions: newRole.permissions.map(p => String(p)),
          isSystem: Boolean(newRole.isSystem)
        },
        user.uid
      );
      logAction('ROLE_DEFINITION_MODIFIED', 'RoleDefinition', String(newRole.id), ActionOutcome.SUCCESS, `Authority protocol '${newRole.name}' adjusted.`);
      showQRToast(`Authority protocol '${newRole.name}' saved.`, 'success');
    } catch (err: any) {
      console.error('Failed to persist role definition:', err);
      showQRToast(err?.message || 'Failed to save authority protocol.', 'error');
    }
  }, [user, mock.isMockModeActive, hasPermission, logAction, showQRToast]);

  const handleDeleteRole = useCallback(async (roleId: string) => {
    if (!user?.organizationId || !user?.uid) return;
    if (!hasPermission(Permission.MANAGE_ROLES) || (user.role !== 'owner' && user.role !== 'system_admin')) {
      showQRToast('Only Owner or System Administrator can remove authority protocols.', 'error');
      return;
    }
    if ((String(roleId) === 'system_admin' || String(roleId) === 'super_admin') && user.role !== 'system_admin') {
      showQRToast('Only System Administrator can remove the system_admin protocol.', 'error');
      return;
    }
    setRoleDefinitions(prev => prev.filter(r => r.id !== roleId));
    if (mock.isMockModeActive) {
      logAction('ROLE_DEFINITION_REMOVED', 'RoleDefinition', roleId, ActionOutcome.SUCCESS, 'Authority protocol removed (simulator).');
      showQRToast('Authority protocol removed (simulator only).', 'info');
      return;
    }
    try {
      await firestore.roleDefinitions.softDelete(user.organizationId, roleId, user.uid);
      logAction('ROLE_DEFINITION_REMOVED', 'RoleDefinition', roleId, ActionOutcome.SUCCESS, 'Authority protocol decommissioned.');
      showQRToast('Authority protocol removed.', 'info');
    } catch (err: any) {
      console.error('Failed to delete role definition:', err);
      showQRToast(err?.message || 'Failed to delete authority protocol.', 'error');
    }
  }, [user, mock.isMockModeActive, hasPermission, logAction, showQRToast]);

  const handleAddTask = useCallback(async (taskInput: Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'createdByCode'>) => {
    if (!user?.organizationId || !user?.uid) return;
    const tempId = `task_${Date.now()}`;
    const now = Date.now();
    const createdByCode = user.staffCode || user.name || 'SYSTEM';
    setTasks(prev => [{ ...taskInput, id: tempId, createdAt: now, updatedAt: now, createdByCode }, ...prev]);
    if (mock.isMockModeActive) {
      logAction('TASK_CREATED', 'Task', tempId, ActionOutcome.SUCCESS, `Created task: ${taskInput.title} (simulator)`);
      return;
    }
    try {
      await firestore.tasks.create(
        user.organizationId,
        {
          title: taskInput.title,
          description: taskInput.description,
          priority: taskInput.priority,
          status: taskInput.status,
          assignedToCode: taskInput.assignedToCode || '',
          assignedToName: taskInput.assignedToName || '',
          createdByCode,
          ...(typeof taskInput.dueDate === 'number' ? { dueDate: taskInput.dueDate } : {})
        },
        user.uid
      );
      logAction('TASK_CREATED', 'Task', tempId, ActionOutcome.SUCCESS, `Created task: ${taskInput.title}`);
    } catch (err: any) {
      console.error('Failed to create task:', err);
      showQRToast(err?.message || 'Failed to save task.', 'error');
    }
  }, [user, mock.isMockModeActive, logAction, showQRToast]);

  const handleUpdateTask = useCallback(async (updatedTask: Task) => {
    if (!user?.organizationId || !user?.uid) return;
    setTasks(prev => prev.map(task => task.id === updatedTask.id ? { ...updatedTask, updatedAt: Date.now() } : task));
    if (mock.isMockModeActive) {
      logAction('TASK_UPDATED', 'Task', updatedTask.id, ActionOutcome.SUCCESS, `Updated task: ${updatedTask.title} (simulator)`);
      return;
    }
    try {
      await firestore.tasks.update(
        user.organizationId,
        updatedTask.id,
        {
          title: updatedTask.title,
          description: updatedTask.description,
          priority: updatedTask.priority,
          status: updatedTask.status,
          assignedToCode: updatedTask.assignedToCode || '',
          assignedToName: updatedTask.assignedToName || '',
          dueDate: typeof updatedTask.dueDate === 'number' ? updatedTask.dueDate : null
        },
        user.uid
      );
      logAction('TASK_UPDATED', 'Task', updatedTask.id, ActionOutcome.SUCCESS, `Updated task: ${updatedTask.title} (${updatedTask.status})`);
    } catch (err: any) {
      console.error('Failed to update task:', err);
      showQRToast(err?.message || 'Failed to update task.', 'error');
    }
  }, [user, mock.isMockModeActive, logAction, showQRToast]);

  const handleDeleteTask = useCallback(async (taskId: string) => {
    if (!user?.organizationId || !user?.uid) return;
    setTasks(prev => prev.filter(t => t.id !== taskId));
    if (mock.isMockModeActive) {
      logAction('TASK_DELETED', 'Task', taskId, ActionOutcome.SUCCESS, 'Task removed (simulator).');
      return;
    }
    try {
      await firestore.tasks.softDelete(user.organizationId, taskId, user.uid);
      logAction('TASK_DELETED', 'Task', taskId, ActionOutcome.SUCCESS, 'Task removed.');
    } catch (err: any) {
      console.error('Failed to delete task:', err);
      showQRToast(err?.message || 'Failed to delete task.', 'error');
    }
  }, [user, mock.isMockModeActive, logAction, showQRToast]);

  const handleAddMenuItems = useCallback(async (items: Partial<MenuItem>[]): Promise<boolean> => {
    if (mock.isMockModeActive) {
      let addedCount = 0;
      for (const item of items) {
        const res = mock.addMockRecord(item);
        if (!res.ok) {
          showQRToast(res.error || 'Record limit reached.', 'error');
          return addedCount > 0;
        }
        addedCount++;
      }
      showQRToast(`Added ${addedCount} mock record${addedCount === 1 ? '' : 's'}.`, 'success');
      return true;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_MENU) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to add menu items.', 'error');
      return false;
    }
    if (!Array.isArray(items) || items.length === 0) {
      showQRToast('No menu items provided to save.', 'error');
      return false;
    }
    try {
      const defaultCategoryId = categories[0]?.id || 'cat_1';
      const newDocs = items.map((item, idx) => {
        const trimmedName = String(item.name || '').trim();
        if (!trimmedName) {
          throw new Error(`Item #${idx + 1} is missing a name.`);
        }
        const parsedPrice = Number(item.price);
        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
          throw new Error(`"${trimmedName}" has an invalid price. Price must be 0 or greater.`);
        }
        const roundedPrice = Math.round(parsedPrice * 100) / 100;
        const validCategoryId =
          item.categoryId && categories.some(c => c.id === item.categoryId)
            ? item.categoryId
            : defaultCategoryId;
        return {
          id: `item_digitized_${Date.now()}_${idx}`,
          categoryId: validCategoryId,
          name: trimmedName,
          description: String(item.description || '').trim(),
          price: roundedPrice,
          imageUrl: item.image || '',
          status: 'AVAILABLE' as const,
          options: (item.options || []).map((o, i) => {
            const rawMod = Number((o as any).priceModifier ?? (o as any).price ?? 0);
            const safeMod = Number.isFinite(rawMod) ? Math.round(rawMod * 100) / 100 : 0;
            return {
              id: `opt_${Date.now()}_${i}`,
              name: String(o.name || 'Option').trim(),
              priceModifier: safeMod,
              isAvailable: true
            };
          }),
          sortOrder: 0,
          visible_to_guest: item.visible_to_guest ?? true
        };
      });
      await firestore.menuItems.batchSet(user.organizationId, newDocs as any, user.uid || 'SYSTEM');
      logAction('MENU_DIGITIZED', 'MenuItem', 'MULTIPLE', ActionOutcome.SUCCESS, `Successfully ingested ${items.length} digitized entries.`);
      showQRToast(`Added ${items.length} menu item${items.length === 1 ? '' : 's'} to catalogue.`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to ingest digitized menu:', err);
      showQRToast(err?.message || 'Failed to add menu items.', 'error');
      return false;
    }
  }, [user, categories, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.addMockRecord]);

  const handleUpdateMenuItem = useCallback(async (updatedItem: MenuItem): Promise<boolean> => {
    if (mock.isMockModeActive) {
      const ok = mock.updateMockRecord(updatedItem);
      if (ok) showQRToast(`Updated "${updatedItem.name}" (mock).`, 'success');
      return ok;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_MENU) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to edit menu items.', 'error');
      return false;
    }
    const trimmedName = String(updatedItem.name || '').trim();
    if (!trimmedName) {
      showQRToast('Menu item name cannot be empty.', 'error');
      return false;
    }
    const parsedPrice = Number(updatedItem.price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      showQRToast('Price must be a valid non-negative number.', 'error');
      return false;
    }
    const roundedPrice = Math.round(parsedPrice * 100) / 100;
    const validCategoryId =
      updatedItem.categoryId && categories.some(c => c.id === updatedItem.categoryId)
        ? updatedItem.categoryId
        : (categories[0]?.id || updatedItem.categoryId);
    try {
      await firestore.menuItems.update(user.organizationId, updatedItem.id, {
        name: trimmedName,
        description: String(updatedItem.description || '').trim(),
        categoryId: validCategoryId,
        price: roundedPrice,
        imageUrl: String(updatedItem.image || '').trim(),
        status: updatedItem.status === MenuItemStatus.AVAILABLE ? 'AVAILABLE' : 'UNAVAILABLE',
        visible_to_guest: Boolean(updatedItem.visible_to_guest),
      }, user.uid || 'SYSTEM');
      logAction('MENU_ITEM_UPDATED', 'MenuItem', updatedItem.id, ActionOutcome.SUCCESS, `Updated menu item: ${trimmedName}`);
      showQRToast(`Updated "${trimmedName}".`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to update menu item:', err);
      showQRToast(err?.message || 'Failed to update menu item.', 'error');
      return false;
    }
  }, [user, categories, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.updateMockRecord]);

  const handleSaveCategory = useCallback(async (payload: { id?: string; name: string; description?: string; sortOrder?: number; icon?: string }): Promise<boolean> => {
    const trimmedName = String(payload.name || '').trim();
    if (!trimmedName) {
      showQRToast('Category name is required.', 'error');
      return false;
    }
    const sortOrder = Number.isFinite(Number(payload.sortOrder)) ? Math.round(Math.max(0, Number(payload.sortOrder))) : categories.length + 1;
    const icon = String(payload.icon || 'fa-utensils').trim() || 'fa-utensils';
    const description = String(payload.description || '').trim();
    if (mock.isMockModeActive) {
      const res = mock.saveMockCategory({ id: payload.id, name: trimmedName, description, sortOrder, icon });
      if (res.ok) showQRToast(`${payload.id ? 'Updated' : 'Created'} category "${trimmedName}" (mock).`, 'success');
      else showQRToast(res.error || 'Failed to save category.', 'error');
      return res.ok;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_MENU) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to manage menu categories.', 'error');
      return false;
    }
    try {
      if (payload.id) {
        await firestore.categories.update(user.organizationId, payload.id, {
          name: trimmedName,
          description,
          sortOrder,
          icon,
          status: 'ACTIVE',
        }, user.uid || 'SYSTEM');
        logAction('CATEGORY_UPDATED', 'Category', payload.id, ActionOutcome.SUCCESS, `Updated category: ${trimmedName}`);
        showQRToast(`Updated category "${trimmedName}".`, 'success');
      } else {
        const catId = `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await firestore.categories.set(user.organizationId, catId, {
          name: trimmedName,
          description,
          sortOrder,
          icon,
          status: 'ACTIVE',
        }, user.uid || 'SYSTEM');
        logAction('CATEGORY_CREATED', 'Category', catId, ActionOutcome.SUCCESS, `Created category: ${trimmedName}`);
        showQRToast(`Created category "${trimmedName}".`, 'success');
      }
      return true;
    } catch (err: any) {
      console.error('Failed to save category:', err);
      showQRToast(err?.message || 'Failed to save category.', 'error');
      return false;
    }
  }, [user, categories.length, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.saveMockCategory]);

  const handleDeleteCategory = useCallback(async (id: string): Promise<boolean> => {
    if (categories.length <= 1) {
      showQRToast('At least one category must remain in the catalogue.', 'error');
      return false;
    }
    if (mock.isMockModeActive) {
      const res = mock.deleteMockCategory(id);
      if (res.ok) showQRToast('Category removed (mock).', 'success');
      else showQRToast(res.error || 'Failed to delete category.', 'error');
      return res.ok;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_MENU) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to delete menu categories.', 'error');
      return false;
    }
    const target = categories.find(c => c.id === id);
    try {
      await firestore.categories.softDelete(user.organizationId, id, user.uid || 'SYSTEM');
      logAction('CATEGORY_DELETED', 'Category', id, ActionOutcome.SUCCESS, `Deleted category: ${target?.name || id}`);
      showQRToast(`Deleted category "${target?.name || 'Category'}".`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to delete category:', err);
      showQRToast(err?.message || 'Failed to delete category.', 'error');
      return false;
    }
  }, [user, categories, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.deleteMockCategory]);

  const handleCreateMenuItem = useCallback(async (payload: {
    name: string;
    description?: string;
    categoryId: string;
    price: number;
    image?: string;
    available: boolean;
    visible_to_guest: boolean;
  }): Promise<boolean> => {
    const trimmedName = String(payload.name || '').trim();
    if (!trimmedName) {
      showQRToast('Menu item name is required.', 'error');
      return false;
    }
    const parsedPrice = Number(payload.price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      showQRToast('Price must be a valid non-negative number.', 'error');
      return false;
    }
    const roundedPrice = Math.round(parsedPrice * 100) / 100;
    const validCategoryId =
      payload.categoryId && categories.some(c => c.id === payload.categoryId)
        ? payload.categoryId
        : (categories[0]?.id || 'cat_1');
    if (mock.isMockModeActive) {
      const res = mock.addMockRecord({
        name: trimmedName,
        description: String(payload.description || '').trim(),
        categoryId: validCategoryId,
        price: roundedPrice,
        image: String(payload.image || '').trim(),
        status: payload.available ? MenuItemStatus.AVAILABLE : MenuItemStatus.UNAVAILABLE,
        available: payload.available,
        visible_to_guest: Boolean(payload.visible_to_guest),
      });
      if (res.ok) showQRToast(`Created "${trimmedName}" (mock).`, 'success');
      else showQRToast(res.error || 'Failed to create menu item.', 'error');
      return res.ok;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_MENU) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to create menu items.', 'error');
      return false;
    }
    const itemId = `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await firestore.menuItems.set(user.organizationId, itemId, {
        categoryId: validCategoryId,
        name: trimmedName,
        description: String(payload.description || '').trim(),
        price: roundedPrice,
        imageUrl: String(payload.image || '').trim(),
        status: payload.available ? 'AVAILABLE' : 'UNAVAILABLE',
        options: [],
        visible_to_guest: Boolean(payload.visible_to_guest),
      }, user.uid || 'SYSTEM');
      logAction('MENU_ITEM_CREATED', 'MenuItem', itemId, ActionOutcome.SUCCESS, `Created menu item: ${trimmedName}`);
      showQRToast(`Added "${trimmedName}" to catalogue.`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to create menu item:', err);
      showQRToast(err?.message || 'Failed to create menu item.', 'error');
      return false;
    }
  }, [user, categories, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.addMockRecord]);

  const handleDeleteMenuItem = useCallback(async (id: string): Promise<boolean> => {
    const target = menu.find(m => m.id === id);
    if (mock.isMockModeActive) {
      const ok = mock.deleteMockRecord(id);
      if (ok) showQRToast(`Deleted "${target?.name || 'item'}" (mock).`, 'success');
      return ok;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_MENU) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to delete menu items.', 'error');
      return false;
    }
    try {
      await firestore.menuItems.softDelete(user.organizationId, id, user.uid || 'SYSTEM');
      logAction('MENU_ITEM_DELETED', 'MenuItem', id, ActionOutcome.SUCCESS, `Deleted menu item: ${target?.name || id}`);
      showQRToast(`Deleted "${target?.name || 'item'}".`, 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to delete menu item:', err);
      showQRToast(err?.message || 'Failed to delete menu item.', 'error');
      return false;
    }
  }, [user, menu, hasPermission, logAction, showQRToast, mock.isMockModeActive, mock.deleteMockRecord]);

  const handleToggleAvailability = useCallback(async (id: string) => {
    if (mock.isMockModeActive) {
      mock.toggleMockRecordAvailability(id);
      return;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_MENU) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to modify menu availability.', 'error');
      return;
    }
    const item = menu.find(m => m.id === id);
    if (!item) return;
    try {
      const newStatus = item.status === MenuItemStatus.AVAILABLE ? 'UNAVAILABLE' : 'AVAILABLE';
      await firestore.menuItems.update(user.organizationId, id, { status: newStatus }, user.uid || 'SYSTEM');
    } catch (err: any) {
      console.error('Failed to toggle availability:', err);
      showQRToast(err?.message || 'Failed to update item availability.', 'error');
    }
  }, [menu, user, hasPermission, showQRToast, mock.isMockModeActive, mock.toggleMockRecordAvailability]);

  const handleToggleGuestVisibility = useCallback(async (id: string) => {
    if (mock.isMockModeActive) {
      mock.toggleMockRecordGuestVisibility(id);
      return;
    }
    if (isReadOnlyAdmin || !user?.organizationId || !hasPermission(Permission.MANAGE_MENU) || !['owner', 'manager'].includes(user.role)) {
      showQRToast('Insufficient permissions to modify guest visibility.', 'error');
      return;
    }
    const item = menu.find(m => m.id === id);
    if (!item) return;
    try {
      await firestore.menuItems.update(user.organizationId, id, { visible_to_guest: !item.visible_to_guest }, user.uid || 'SYSTEM');
    } catch (err: any) {
      console.error('Failed to toggle guest visibility:', err);
      showQRToast(err?.message || 'Failed to update guest visibility.', 'error');
    }
  }, [menu, user, hasPermission, showQRToast, mock.isMockModeActive, mock.toggleMockRecordGuestVisibility]);

  const handleUpdateStaffStatus = useCallback(async (staffId: string, status: UserStatus) => {
    if (!user?.organizationId || !staffId) return;
    if (!hasPermission(Permission.MANAGE_PERSONNEL) || (user.role !== 'owner' && user.role !== 'system_admin')) {
      showQRToast('Only Owner or System Administrator can modify staff status.', 'error');
      return;
    }
    if (staffId === user.uid) {
      showQRToast('Cannot modify status of your own active session.', 'error');
      return;
    }
    if (mock.isMockModeActive) {
      setStaffList(prev => prev.map(s => (s.id === staffId || s.uid === staffId ? { ...s, status } : s)));
      logAction('STAFF_STATUS_UPDATED', 'User', staffId, ActionOutcome.SUCCESS, `Account status shifted to ${status} (simulator).`);
      showQRToast(`Staff status updated to ${status.replace(/_/g, ' ')} (simulator only).`, 'success');
      return;
    }

    const performedBy = user.uid || 'SYSTEM';
    const targetRecord = staffList.find(s => s.id === staffId || s.uid === staffId);
    const hasLinkedAccount = targetRecord
      ? (typeof targetRecord.hasLoginAccount === 'boolean'
          ? targetRecord.hasLoginAccount
          : Boolean(targetRecord.uid && !targetRecord.id?.startsWith('emp_')))
      : !staffId.startsWith('emp_');
    let updatedViaFunction = false;

    if (functions && hasLinkedAccount) {
      try {
        const callUpdateStatus = httpsCallable(functions, 'updateStaffStatus');
        await callUpdateStatus({
          organizationId: user.organizationId,
          staffId,
          status
        });
        updatedViaFunction = true;
      } catch (fnErr: any) {
        const errCode = String(fnErr?.code || '');
        const errMessage = String(fnErr?.message || '');
        const isNotDeployed =
          errCode === 'functions/not-found' ||
          errCode === 'functions/unimplemented' ||
          errCode === 'functions/unavailable' ||
          (errCode === 'functions/internal' && (!errMessage || errMessage === 'internal') && fnErr?.details === undefined);
        if (!isNotDeployed) {
          console.error('updateStaffStatus Cloud Function rejected:', fnErr);
          showQRToast(fnErr?.message || 'Permission denied updating staff status.', 'error');
          return;
        }
        console.warn('[Staff] updateStaffStatus Cloud Function unavailable (not deployed or unreachable), falling back to Firestore:', errCode);
      }
    }

    if (!updatedViaFunction) {
      try {
        await firestore.staff.update(user.organizationId, staffId, { status: status as any }, performedBy);

        const membershipId = `${user.organizationId}_${staffId}`;
        try {
          const existingMembership = await firestore.memberships.getById(membershipId);
          if (existingMembership) {
            await firestore.memberships.update(membershipId, { status }, performedBy);
          }
        } catch (memErr) {
          console.warn('Failed to sync membership status:', memErr);
        }

        if (user.role === 'system_admin') {
          try {
            await firestore.users.update(staffId, { status } as any, performedBy);
          } catch (userErr) {
            console.warn('Failed to sync global user status:', userErr);
          }
        }

        logAction('STAFF_STATUS_UPDATED', 'User', staffId, ActionOutcome.SUCCESS, `Account status shifted to ${status}.`);
      } catch (err: any) {
        console.error('Failed to update staff status:', err);
        showQRToast(err?.message || 'Failed to update staff status.', 'error');
        return;
      }
    }

    showQRToast(`Staff status updated to ${status.replace(/_/g, ' ')}.`, 'success');
  }, [user, staffList, hasPermission, logAction, showQRToast]);

  const handleUpdateStaffRole = useCallback(async (staffId: string, newRole: Role) => {
    if (!user?.organizationId || !staffId || !newRole) return;
    if (!hasPermission(Permission.MANAGE_PERSONNEL) || (user.role !== 'owner' && user.role !== 'system_admin')) {
      showQRToast('Only Owner or System Administrator can update staff roles.', 'error');
      return;
    }
    if (staffId === user.uid) {
      showQRToast('Cannot modify role of your own active session.', 'error');
      return;
    }

    const normalizedRole = String(newRole).toLowerCase() as Role;
    if (user.role !== 'system_admin') {
      if (normalizedRole === 'system_admin') {
        showQRToast('Only a System Administrator can assign system_admin.', 'error');
        return;
      }
      if (user.role === 'manager' && normalizedRole === 'owner') {
        showQRToast('Managers cannot elevate staff to Owner.', 'error');
        return;
      }
    }
    if (mock.isMockModeActive) {
      setStaffList(prev => prev.map(s => (s.id === staffId || s.uid === staffId ? { ...s, role: normalizedRole } : s)));
      logAction('STAFF_ROLE_UPDATED', 'User', staffId, ActionOutcome.SUCCESS, `Assigned role updated to ${normalizedRole} (simulator).`);
      showQRToast(`Staff role updated to ${normalizedRole} (simulator only).`, 'success');
      return;
    }

    const performedBy = user.uid || 'SYSTEM';
    const targetRecord = staffList.find(s => s.id === staffId || s.uid === staffId);
    const hasLinkedAccount = targetRecord
      ? (typeof targetRecord.hasLoginAccount === 'boolean'
          ? targetRecord.hasLoginAccount
          : Boolean(targetRecord.uid && !targetRecord.id?.startsWith('emp_')))
      : !staffId.startsWith('emp_');
    let updatedViaFunction = false;

    if (functions && hasLinkedAccount) {
      try {
        const callUpdateRole = httpsCallable(functions, 'updateStaffRole');
        await callUpdateRole({
          organizationId: user.organizationId,
          staffId,
          role: normalizedRole
        });
        updatedViaFunction = true;
      } catch (fnErr: any) {
        const errCode = String(fnErr?.code || '');
        const errMessage = String(fnErr?.message || '');
        const isNotDeployed =
          errCode === 'functions/not-found' ||
          errCode === 'functions/unimplemented' ||
          errCode === 'functions/unavailable' ||
          (errCode === 'functions/internal' && (!errMessage || errMessage === 'internal') && fnErr?.details === undefined);
        if (!isNotDeployed) {
          console.error('updateStaffRole Cloud Function rejected:', fnErr);
          showQRToast(fnErr?.message || 'Permission denied updating staff role.', 'error');
          return;
        }
        console.warn('[Staff] updateStaffRole Cloud Function unavailable (not deployed or unreachable), falling back to Firestore:', errCode);
      }
    }

    if (!updatedViaFunction) {
      try {
        if (!firestoreDb) {
          throw new Error('Firestore is not initialized.');
        }
        const nowMs = Date.now();
        const staffRef = firestoreDoc(firestoreDb, 'organizations', user.organizationId, 'staff', staffId);
        const membershipId = `${user.organizationId}_${staffId}`;
        const membershipRef = firestoreDoc(firestoreDb, 'memberships', membershipId);
        const existingMembership = await firestoreGetDoc(membershipRef);

        const batch = firestoreWriteBatch(firestoreDb);
        batch.update(staffRef, {
          role: normalizedRole,
          updatedAt: nowMs,
          updatedBy: performedBy,
        });

        if (existingMembership.exists()) {
          batch.update(membershipRef, {
            role: normalizedRole,
            updatedAt: nowMs,
            updatedBy: performedBy,
          });
        }

        if (user.role === 'system_admin') {
          const userRef = firestoreDoc(firestoreDb, 'users', staffId);
          const existingUser = await firestoreGetDoc(userRef);
          if (existingUser.exists()) {
            batch.update(userRef, {
              role: normalizedRole,
              globalRole: normalizedRole === 'system_admin' ? 'system_admin' : 'USER',
              updatedAt: nowMs,
              updatedBy: performedBy,
            });
          }
        }

        await batch.commit();
        logAction('STAFF_ROLE_UPDATED', 'User', staffId, ActionOutcome.SUCCESS, `Assigned role updated to ${normalizedRole}.`);
      } catch (err: any) {
        console.error('Failed to update staff role:', err);
        showQRToast(err?.message || 'Failed to update staff role.', 'error');
        return;
      }
    }

    showQRToast(`Staff role updated to ${normalizedRole}.`, 'success');
  }, [user, staffList, hasPermission, logAction, showQRToast]);

  const handleSaveStaffProfile = useCallback(async (values: StaffProfileFormValues) => {
    if (!user?.organizationId) {
      throw new Error('Organization context is missing. Please sign in again.');
    }
    if (!hasPermission(Permission.MANAGE_PERSONNEL) || (user.role !== 'owner' && user.role !== 'system_admin')) {
      throw new Error('Only Owner or System Administrator can manage staff profiles.');
    }
    if (!mock.isMockModeActive && !values.isEdit) {
      if (effectiveSubscription.isReadOnlyExpired) {
        throw new Error('Subscription expired. Renew or upgrade your bundle under Settings -> Subscription & Bundles before adding new staff.');
      }
      if (activeStaffCountForLimits >= effectiveSubscription.maxStaff) {
        throw new Error(`Staff limit reached (${activeStaffCountForLimits}/${effectiveSubscription.maxStaff}) for the ${effectiveSubscription.planName} bundle. Upgrade your plan to add more staff.`);
      }
    }
    if (mock.isMockModeActive) {
      const fullName = getStaffDisplayName({
        firstName: values.firstName,
        middleName: values.middleName,
        lastName: values.lastName,
      });
      const simId = values.id || `sim_staff_${Date.now()}`;
      const simRecord: UserProfile = {
        id: simId,
        uid: values.linkedUserId || simId,
        organizationId: user.organizationId,
        name: fullName,
        displayName: fullName,
        email: values.email.trim(),
        phone: values.phone.trim(),
        role: (String(values.role || 'waiter').toLowerCase() as Role),
        status: mapEmploymentStatusToUserStatus(values.employmentStatus),
        position: values.position.trim(),
        department: values.department.trim(),
        dutyStation: values.dutyStation.trim(),
        staffCode: values.staffCode.trim(),
        hasLoginAccount: Boolean(values.createLoginAccount || values.hasLoginAccount),
      };
      setStaffList(prev =>
        values.isEdit ? prev.map(s => (s.id === simId || s.uid === simId ? { ...s, ...simRecord } : s)) : [...prev, simRecord]
      );
      logAction(values.isEdit ? 'STAFF_PROFILE_UPDATED' : 'STAFF_REGISTERED', 'User', simId, ActionOutcome.SUCCESS, `Saved ${fullName} (simulator).`);
      showQRToast(`${values.isEdit ? 'Updated' : 'Added'} ${fullName} (simulator only).`, 'success');
      return;
    }

    const orgId = user.organizationId;
    const performedBy = user.uid || 'SYSTEM';
    const fullName = getStaffDisplayName({
      firstName: values.firstName,
      middleName: values.middleName,
      lastName: values.lastName,
    });

    const existingTarget = values.isEdit
      ? staffList.find(s => s.id === values.id || s.uid === values.id)
      : undefined;

    let targetDocId = values.id || '';
    let linkedUid: string | null = values.linkedUserId || null;
    let hasLoginAccount = values.hasLoginAccount;
    let supersededProfileDocId: string | null = null;

    // Create optional Firebase Auth login account ONLY when explicitly toggled
    if (values.createLoginAccount && !hasLoginAccount) {
      if (!functions) {
        throw new Error('Firebase Functions not initialized. Uncheck "Create application login account" to save an HR profile only.');
      }
      const normalizedRole = String(values.role || 'viewer').toLowerCase();
      if (normalizedRole === 'system_admin' && user.role !== 'system_admin') {
        throw new Error('Only a System Administrator can assign system_admin.');
      }

      try {
        const createStaffUser = httpsCallable(functions, 'createStaffUser');
        const result = await createStaffUser({
          name: fullName,
          email: values.email.trim(),
          role: normalizedRole,
          password: values.password,
          organizationId: orgId,
        });
        const data = result.data as any;
        if (!data?.success || !data?.uid) {
          throw new Error(data?.message || 'Unable to provision staff login account.');
        }
        linkedUid = data.uid;
        hasLoginAccount = true;
        if (values.isEdit && targetDocId && targetDocId !== data.uid) {
          supersededProfileDocId = targetDocId;
        }
        targetDocId = data.uid;
      } catch (callError: any) {
        const code = String(callError?.code || '');
        const msg = String(callError?.message || '');
        const isUnavailable =
          code === 'functions/not-found' ||
          code === 'functions/unimplemented' ||
          code === 'functions/unavailable' ||
          (code === 'functions/internal' && (!msg || msg === 'internal') && callError?.details === undefined);
        if (isUnavailable) {
          throw new Error('Staff provisioning Cloud Function (createStaffUser) is not deployed or unreachable. Save as a profile-only employee or deploy Functions first.');
        }
        throw new Error(callError?.message || String(callError));
      }
    }

    if (!targetDocId) {
      targetDocId = generateStaffDocumentId();
    }

    // Handle photo upload / change / removal (non-blocking so core profile & Auth record are never lost)
    let avatarUrl = values.existingPhotoUrl || '';
    let photoStoragePath = values.existingPhotoStoragePath || '';
    const previousStoragePath = values.existingPhotoStoragePath || '';
    let storagePathToDeleteAfterSave = '';
    let photoUploadWarning = '';

    if (values.photoFile) {
      try {
        const uploaded = await uploadStaffPhoto(orgId, targetDocId, values.photoFile);
        avatarUrl = uploaded.url;
        photoStoragePath = uploaded.storagePath;
        if (previousStoragePath && previousStoragePath !== uploaded.storagePath) {
          storagePathToDeleteAfterSave = previousStoragePath;
        }
      } catch (photoErr: any) {
        const detail = photoErr?.message || 'Unable to upload profile photo.';
        console.warn('[Staff] Profile photo upload failed; proceeding with core profile save:', photoErr);
        photoUploadWarning = `Staff profile saved, but photo upload failed: ${detail} Edit this profile to retry uploading the photo.`;
      }
    } else if (values.removePhoto) {
      if (previousStoragePath) {
        storagePathToDeleteAfterSave = previousStoragePath;
      }
      avatarUrl = '';
      photoStoragePath = '';
    }

    const mappedUserStatus = mapEmploymentStatusToUserStatus(
      values.employmentStatus,
      existingTarget?.status
    );
    const safeRole = hasLoginAccount
      ? (String(values.role || existingTarget?.role || 'viewer').toLowerCase())
      : (existingTarget?.role && !existingTarget.hasLoginAccount ? existingTarget.role : 'viewer');

    if (safeRole === 'system_admin' && user.role !== 'system_admin') {
      throw new Error('Only a System Administrator can assign system_admin.');
    }

    const permanentAddress = values.permanentSameAsCurrent
      ? {
          country: values.currentAddress.country || '',
          region: values.currentAddress.region || '',
          city: values.currentAddress.city || '',
          specificAddress: values.currentAddress.specificAddress || '',
        }
      : values.permanentAddress;

    const profilePayload: Record<string, any> = {
      firstName: values.firstName.trim(),
      middleName: values.middleName.trim(),
      lastName: values.lastName.trim(),
      displayName: fullName,
      email: values.email.trim(),
      staffCode: values.staffCode.trim(),
      role: safeRole,
      status: mappedUserStatus,
      gender: values.gender,
      dateOfBirth: values.dateOfBirth,
      nationality: values.nationality.trim(),
      maritalStatus: values.maritalStatus,
      avatarUrl,
      photoStoragePath,
      phone: values.phone.trim(),
      alternativePhone: values.alternativePhone.trim(),
      currentAddress: values.currentAddress,
      permanentAddress,
      permanentSameAsCurrent: values.permanentSameAsCurrent,
      emergencyContact: values.emergencyContact,
      employeeId: values.employeeId.trim(),
      position: values.position.trim(),
      department: values.department.trim(),
      dutyStation: values.dutyStation.trim(),
      workAssignment: values.workAssignment.trim(),
      employmentType: values.employmentType,
      employmentStatus: values.employmentStatus,
      dateOfJoining: values.dateOfJoining,
      employmentEndDate: values.employmentEndDate,
      supervisorId: values.supervisorId,
      supervisorName: values.supervisorName,
      workSchedule: values.workSchedule,
      nationalIdOrPassport: values.nationalIdOrPassport.trim(),
      educationQualification: values.educationQualification.trim(),
      skills: values.skills.trim(),
      certifications: values.certifications.trim(),
      previousExperience: values.previousExperience.trim(),
      notes: values.notes.trim(),
      hasLoginAccount,
      linkedUserId: linkedUid,
      ...(hasLoginAccount && linkedUid ? { uid: linkedUid } : {}),
    };

    if (values.isEdit && existingTarget) {
      await firestore.staff.update(orgId, targetDocId, profilePayload as any, performedBy);
      if (supersededProfileDocId) {
        try {
          await firestore.staff.softDelete(orgId, supersededProfileDocId, performedBy);
        } catch (cleanupErr) {
          console.warn('[Staff] Superseded HR record cleanup skipped:', cleanupErr);
        }
      } else if (hasLoginAccount && linkedUid && safeRole !== existingTarget.role) {
        await handleUpdateStaffRole(targetDocId, safeRole as Role);
      }
      logAction(
        'STAFF_PROFILE_UPDATED',
        'User',
        targetDocId,
        ActionOutcome.SUCCESS,
        supersededProfileDocId
          ? `Linked login account and migrated profile for ${fullName} (${values.staffCode}).`
          : `Updated profile for ${fullName} (${values.staffCode}).`
      );
      if (photoUploadWarning) {
        showQRToast(photoUploadWarning, 'warning');
      } else {
        showQRToast(
          supersededProfileDocId
            ? `Login account created and linked to ${fullName}.`
            : `Updated staff profile for ${fullName}.`,
          'success'
        );
      }
    } else if (hasLoginAccount && linkedUid && targetDocId === linkedUid) {
      // Cloud function already created the base staff document; enrich it with full HR profile fields
      await firestore.staff.update(orgId, targetDocId, profilePayload as any, performedBy);
      logAction(
        'STAFF_REGISTERED',
        'User',
        targetDocId,
        ActionOutcome.SUCCESS,
        `Registered ${fullName} (${values.staffCode}) with login account (${safeRole}).`
      );
      if (photoUploadWarning) {
        showQRToast(photoUploadWarning, 'warning');
      } else {
        showQRToast(`Registered ${fullName} with login account.`, 'success');
      }
    } else {
      await firestore.staff.set(
        orgId,
        targetDocId,
        {
          ...profilePayload,
          archived: false,
          archivedAt: null,
        } as any,
        performedBy
      );
      logAction(
        'STAFF_REGISTERED',
        'User',
        targetDocId,
        ActionOutcome.SUCCESS,
        `Registered employee profile for ${fullName} (${values.staffCode}).`
      );
      if (photoUploadWarning) {
        showQRToast(photoUploadWarning, 'warning');
      } else {
        showQRToast(`Registered employee profile for ${fullName}.`, 'success');
      }
    }

    if (storagePathToDeleteAfterSave) {
      await deleteStaffPhoto(storagePathToDeleteAfterSave);
    }

    if (photoUploadWarning) {
      return { photoWarning: photoUploadWarning };
    }
  }, [user, staffList, hasPermission, handleUpdateStaffRole, logAction, showQRToast]);

  const handleArchiveStaffProfile = useCallback(async (staff: UserProfile, archived: boolean) => {
    if (!user?.organizationId) {
      throw new Error('Organization context is missing.');
    }
    if (!hasPermission(Permission.MANAGE_PERSONNEL) || (user.role !== 'owner' && user.role !== 'system_admin')) {
      throw new Error('Only Owner or System Administrator can archive or restore staff profiles.');
    }
    const targetId = staff.id || staff.uid || '';
    if (!targetId) {
      throw new Error('Staff record ID is missing.');
    }
    if (staff.uid === user.uid || staff.id === user.uid) {
      throw new Error('You cannot archive your own active profile.');
    }
    if (mock.isMockModeActive) {
      const nextStatus = archived ? UserStatus.REJECTED : UserStatus.ACTIVE;
      setStaffList(prev =>
        prev.map(s =>
          s.id === targetId || s.uid === targetId
            ? { ...s, archived, status: nextStatus }
            : s
        )
      );
      logAction(archived ? 'STAFF_ARCHIVED' : 'STAFF_RESTORED', 'User', targetId, ActionOutcome.SUCCESS, `${archived ? 'Archived' : 'Restored'} ${getStaffDisplayName(staff)} (simulator).`);
      showQRToast(`${archived ? 'Archived' : 'Restored'} ${getStaffDisplayName(staff)} (simulator only).`, 'success');
      return;
    }

    const performedBy = user.uid || 'SYSTEM';
    const nextUserStatus = archived ? UserStatus.REJECTED : UserStatus.ACTIVE;
    const nextEmploymentStatus = archived
      ? (staff.employmentStatus === 'Resigned' ? 'Resigned' : 'Terminated')
      : 'Active';

    await firestore.staff.update(
      user.organizationId,
      targetId,
      {
        archived,
        archivedAt: archived ? Date.now() : null,
        archivedBy: archived ? performedBy : '',
        status: nextUserStatus as any,
        employmentStatus: nextEmploymentStatus,
      } as any,
      performedBy
    );

    logAction(
      archived ? 'STAFF_ARCHIVED' : 'STAFF_RESTORED',
      'User',
      targetId,
      ActionOutcome.SUCCESS,
      `${archived ? 'Archived' : 'Restored'} staff profile ${getStaffDisplayName(staff)}.`
    );
    showQRToast(
      archived
        ? `Archived ${getStaffDisplayName(staff)}.`
        : `Restored ${getStaffDisplayName(staff)}.`,
      'success'
    );
  }, [user, hasPermission, logAction, showQRToast]);

  const handleSavePersonnelSettings = useCallback(async (next: {
    customDepartments: string[];
    customPositions: string[];
    branches: string[];
  }) => {
    if (!user?.organizationId || !firestoreDb) {
      throw new Error('Organization context or database is unavailable.');
    }
    if (user.role !== 'owner' && user.role !== 'system_admin') {
      throw new Error('Only Owner or System Administrator can manage departments, positions, and branches.');
    }
    const nextBranchCount = next.branches.filter((b) => Boolean(b && b.trim())).length;
    if (!mock.isMockModeActive && nextBranchCount > Math.max(branchesCountForLimits, effectiveSubscription.maxBranches)) {
      throw new Error(`Branch limit reached (${branchesCountForLimits}/${effectiveSubscription.maxBranches}) for the ${effectiveSubscription.planName} bundle. Upgrade your plan to add more branches.`);
    }
    const mergedSettings = {
      ...(orgProfile?.settings || {}),
      customDepartments: next.customDepartments,
      customPositions: next.customPositions,
      branches: next.branches,
    };
    if (mock.isMockModeActive) {
      setOrgProfile((prev) =>
        prev ? { ...prev, settings: mergedSettings, updatedAt: Date.now() } : prev
      );
      showQRToast('Workspace settings updated (simulator only).', 'success');
      return;
    }
    await firestoreUpdateDoc(firestoreDoc(firestoreDb, 'organizations', user.organizationId), {
      settings: mergedSettings,
      updatedAt: Date.now(),
      updatedBy: user.uid || 'SYSTEM',
    });
    setOrgProfile((prev) =>
      prev
        ? { ...prev, settings: mergedSettings, updatedAt: Date.now() }
        : prev
    );
    logAction(
      'PERSONNEL_SETTINGS_UPDATED',
      'User',
      user.organizationId,
      ActionOutcome.SUCCESS,
      `Updated custom departments (${next.customDepartments.length}), positions (${next.customPositions.length}), and branches (${next.branches.length}).`
    );
    showQRToast('Personnel configuration saved.', 'success');
  }, [user, orgProfile?.settings, logAction, showQRToast]);

  const handleCheckInShift = useCallback(async (params: {
    stationName: string;
    drawerEnabled: boolean;
    openingFloat: number;
    notes: string;
  }) => {
    if (!user?.organizationId || !user?.uid || !canUseShiftControls(user.role)) {
      throw new Error('Active staff permissions are required to check in.');
    }
    if (activeUserShift) {
      throw new Error('You already have an active shift open.');
    }

    const now = Date.now();
    const cleanFloat = params.drawerEnabled
      ? Math.max(0, Math.round(Number(params.openingFloat || 0) * 100) / 100)
      : 0;
    const cleanStation = params.stationName.trim() || 'Main Terminal';
    const cleanNotes = params.notes.trim();
    const normalizedRole = normalizeShiftRole(user.role);

    const docPayload: Record<string, any> = {
      staffId: user.uid,
      staffName: user.name || 'Staff Member',
      role: normalizedRole,
      stationName: cleanStation,
      drawerEnabled: Boolean(params.drawerEnabled),
      status: 'ACTIVE',
      checkInAt: now,
      totalBreakMs: 0,
      openingFloat: cleanFloat,
      cashSalesTotal: 0,
      adjustments: [],
      expectedCash: cleanFloat
    };
    if (user.staffCode) docPayload.staffCode = user.staffCode;
    if (cleanNotes) docPayload.notes = cleanNotes;

    let createdId = `local_shift_${now}`;
    let savedLocallyOnly = false;
    let syncErrorMessage: string | null = null;

    if (!mock.isMockModeActive && auth?.currentUser) {
      try {
        const created = await firestore.shifts.create(
          user.organizationId,
          docPayload as any,
          user.uid,
          { silentOnPermissionDenied: true }
        );
        if (created?.id) createdId = created.id;
      } catch (err: any) {
        if (isPermissionDeniedError(err)) {
          savedLocallyOnly = true;
          syncErrorMessage = err?.message || 'Permission denied';
          console.warn('[Shift] Firestore write denied, using local session fallback:', syncErrorMessage);
        } else {
          logAction(
            'STAFF_CHECK_IN',
            'Shift',
            createdId,
            ActionOutcome.FAILURE,
            `Cloud check-in failed: ${err?.message || 'Network or server error'}.`
          );
          showQRToast(err?.message || 'Failed to check in. Please try again.', 'error');
          throw err;
        }
      }
    }

    const newRecord: ShiftRecord = {
      id: createdId,
      organizationId: user.organizationId,
      staffId: user.uid,
      staffName: user.name || 'Staff Member',
      staffCode: user.staffCode,
      role: normalizedRole as Role,
      stationName: cleanStation,
      drawerEnabled: Boolean(params.drawerEnabled),
      status: ShiftStatus.ACTIVE,
      checkInAt: now,
      breakStartedAt: null,
      totalBreakMs: 0,
      openingFloat: cleanFloat,
      cashSalesTotal: 0,
      adjustments: [],
      expectedCash: cleanFloat,
      notes: cleanNotes || undefined
    };

    setShifts(prev => {
      const next = prev.some(s => s.id === createdId)
        ? prev.map(s => (s.id === createdId ? newRecord : s))
        : [newRecord, ...prev];
      saveSessionShifts(user.organizationId, user.uid, next);
      return next;
    });

    if (savedLocallyOnly) {
      logAction(
        'STAFF_CHECK_IN',
        'Shift',
        createdId,
        ActionOutcome.FAILURE,
        `Saved locally only at ${cleanStation} (${syncErrorMessage}).`
      );
      showQRToast('Checked in locally only — not synced to cloud.', 'warning');
      return;
    }

    logAction(
      'STAFF_CHECK_IN',
      'Shift',
      createdId,
      ActionOutcome.SUCCESS,
      `Checked in at ${cleanStation}${params.drawerEnabled ? ` (Float ETB ${cleanFloat.toFixed(2)})` : ''}${mock.isMockModeActive ? ' (mock)' : ''}.`
    );
    showQRToast(
      mock.isMockModeActive
        ? `Checked in at ${cleanStation} (mock session).`
        : `Checked in at ${cleanStation}.`,
      'success'
    );
  }, [user, activeUserShift, mock.isMockModeActive, logAction, showQRToast]);

  const handleToggleShiftBreak = useCallback(async (shift: ShiftRecord) => {
    if (!user?.organizationId || !user?.uid || !canUseShiftControls(user.role)) return;
    const now = Date.now();
    const isResuming = shift.status === ShiftStatus.ON_BREAK;
    const addedBreakMs = isResuming && shift.breakStartedAt ? Math.max(0, now - shift.breakStartedAt) : 0;
    const nextTotalBreakMs = Number(shift.totalBreakMs || 0) + addedBreakMs;
    const nextStatus = isResuming ? ShiftStatus.ACTIVE : ShiftStatus.ON_BREAK;
    const nextBreakStartedAt = isResuming ? null : now;

    const previousShifts = shifts;
    setShifts(prev => {
      const next = prev.map(s =>
        s.id === shift.id
          ? { ...s, status: nextStatus, totalBreakMs: nextTotalBreakMs, breakStartedAt: nextBreakStartedAt }
          : s
      );
      saveSessionShifts(user.organizationId, user.uid, next);
      return next;
    });

    let savedLocallyOnly = false;
    if (!mock.isMockModeActive && !shift.id.startsWith('local_') && auth?.currentUser) {
      try {
        await firestore.shifts.update(
          user.organizationId,
          shift.id,
          { status: nextStatus, totalBreakMs: nextTotalBreakMs, breakStartedAt: nextBreakStartedAt },
          user.uid,
          { silentOnPermissionDenied: true }
        );
      } catch (err: any) {
        if (isPermissionDeniedError(err)) {
          savedLocallyOnly = true;
          console.warn('[Shift] Break status denied, saved locally only:', err?.message || err);
        } else {
          setShifts(previousShifts);
          saveSessionShifts(user.organizationId, user.uid, previousShifts);
          logAction(
            'STAFF_BREAK_TOGGLED',
            'Shift',
            shift.id,
            ActionOutcome.FAILURE,
            `Failed to sync break toggle: ${err?.message || 'Unknown error'}.`
          );
          showQRToast(err?.message || 'Unable to update break status.', 'error');
          throw err;
        }
      }
    }

    if (savedLocallyOnly) {
      logAction(
        'STAFF_BREAK_TOGGLED',
        'Shift',
        shift.id,
        ActionOutcome.FAILURE,
        'Break status saved locally only — permission denied.'
      );
      showQRToast('Saved locally only — not synced to cloud.', 'warning');
      return;
    }

    logAction(
      'STAFF_BREAK_TOGGLED',
      'Shift',
      shift.id,
      ActionOutcome.SUCCESS,
      `${isResuming ? 'Resumed shift from break' : 'Started shift break'}${mock.isMockModeActive ? ' (mock)' : ''}.`
    );
    showQRToast(isResuming ? 'Shift resumed.' : 'Break started.', 'info');
  }, [user, shifts, mock.isMockModeActive, logAction, showQRToast]);

  const handleAddDrawerAdjustment = useCallback(async (
    shift: ShiftRecord,
    adjustment: { type: 'CASH_IN' | 'CASH_OUT' | 'SAFE_DROP'; amount: number; reason: string }
  ) => {
    if (!user?.organizationId || !user?.uid || !canUseShiftControls(user.role)) return;
    const now = Date.now();
    const cleanAmount = Math.round(Number(adjustment.amount) * 100) / 100;
    const newAdj: CashDrawerAdjustment = {
      id: `adj_${now}_${Math.random().toString(36).slice(2, 7)}`,
      type: adjustment.type,
      amount: cleanAmount,
      reason: adjustment.reason.trim(),
      timestamp: now,
      recordedBy: user.name || user.uid
    };
    const nextAdjustments = [newAdj, ...(shift.adjustments || [])].slice(0, 100);
    const nextExpectedCash = computeExpectedCash(
      shift.openingFloat,
      shift.cashSalesTotal,
      nextAdjustments
    );

    const previousShifts = shifts;
    setShifts(prev => {
      const next = prev.map(s =>
        s.id === shift.id
          ? { ...s, adjustments: nextAdjustments, expectedCash: nextExpectedCash }
          : s
      );
      saveSessionShifts(user.organizationId, user.uid, next);
      return next;
    });

    let savedLocallyOnly = false;
    if (!mock.isMockModeActive && !shift.id.startsWith('local_') && auth?.currentUser) {
      try {
        await firestore.shifts.update(
          user.organizationId,
          shift.id,
          { adjustments: nextAdjustments, expectedCash: nextExpectedCash },
          user.uid,
          { silentOnPermissionDenied: true }
        );
      } catch (err: any) {
        if (isPermissionDeniedError(err)) {
          savedLocallyOnly = true;
          console.warn('[Shift] Drawer adjustment denied, saved locally only:', err?.message || err);
        } else {
          setShifts(previousShifts);
          saveSessionShifts(user.organizationId, user.uid, previousShifts);
          logAction(
            'DRAWER_ADJUSTED',
            'Shift',
            shift.id,
            ActionOutcome.FAILURE,
            `Failed to sync drawer adjustment: ${err?.message || 'Unknown error'}.`
          );
          showQRToast(err?.message || 'Unable to record cash drawer entry.', 'error');
          throw err;
        }
      }
    }

    if (savedLocallyOnly) {
      logAction(
        'DRAWER_ADJUSTED',
        'Shift',
        shift.id,
        ActionOutcome.FAILURE,
        `${adjustment.type} ETB ${cleanAmount.toFixed(2)} saved locally only — permission denied.`
      );
      showQRToast('Saved locally only — not synced to cloud.', 'warning');
      return;
    }

    logAction(
      'DRAWER_ADJUSTED',
      'Shift',
      shift.id,
      ActionOutcome.SUCCESS,
      `${adjustment.type} ETB ${cleanAmount.toFixed(2)} (${adjustment.reason.trim()})${mock.isMockModeActive ? ' (mock)' : ''}.`
    );
    showQRToast('Cash drawer entry recorded.', 'success');
  }, [user, shifts, mock.isMockModeActive, logAction, showQRToast]);

  const closeShiftInternal = useCallback(async (
    shift: ShiftRecord,
    targetStatus: ShiftStatus.COMPLETED | ShiftStatus.FORCE_CLOSED,
    params: { closingCash?: number; notes?: string }
  ) => {
    if (!user?.organizationId || !user?.uid || !canUseShiftControls(user.role)) {
      throw new Error('Active staff permissions are required to close a shift.');
    }
    const now = Date.now();
    const ongoingBreakMs =
      shift.status === ShiftStatus.ON_BREAK && shift.breakStartedAt
        ? Math.max(0, now - shift.breakStartedAt)
        : 0;
    const finalTotalBreakMs = Number(shift.totalBreakMs || 0) + ongoingBreakMs;
    const finalExpectedCash = computeExpectedCash(
      shift.openingFloat,
      shift.cashSalesTotal,
      shift.adjustments || []
    );

    const updates: Record<string, any> = {
      status: targetStatus,
      checkOutAt: now,
      breakStartedAt: null,
      totalBreakMs: finalTotalBreakMs,
      expectedCash: finalExpectedCash,
      closedBy: user.uid,
      closedByName: user.name || 'Staff Member'
    };

    if (shift.drawerEnabled) {
      const counted = Math.round(
        Math.max(
          0,
          typeof params.closingCash === 'number' ? params.closingCash : finalExpectedCash
        ) * 100
      ) / 100;
      updates.closingCash = counted;
      updates.cashVariance = Math.round((counted - finalExpectedCash) * 100) / 100;
    }

    const mergedNotes = params.notes?.trim()
      ? shift.notes
        ? `${shift.notes} | Close: ${params.notes.trim()}`
        : params.notes.trim()
      : shift.notes;
    if (mergedNotes) {
      updates.notes = mergedNotes.slice(0, 500);
    }

    const previousShifts = shifts;
    setShifts(prev => {
      const next = prev.map(s => (s.id === shift.id ? { ...s, ...updates } : s));
      saveSessionShifts(user.organizationId, user.uid, next);
      return next;
    });

    let savedLocallyOnly = false;
    if (!mock.isMockModeActive && !shift.id.startsWith('local_') && auth?.currentUser) {
      try {
        await firestore.shifts.update(
          user.organizationId,
          shift.id,
          updates as any,
          user.uid,
          { silentOnPermissionDenied: true }
        );
      } catch (err: any) {
        if (isPermissionDeniedError(err)) {
          savedLocallyOnly = true;
          console.warn('[Shift] Check-out denied, saved locally only:', err?.message || err);
        } else {
          setShifts(previousShifts);
          saveSessionShifts(user.organizationId, user.uid, previousShifts);
          logAction(
            targetStatus === ShiftStatus.FORCE_CLOSED ? 'SHIFT_FORCE_CLOSED' : 'STAFF_CHECK_OUT',
            'Shift',
            shift.id,
            ActionOutcome.FAILURE,
            `Failed to sync shift close: ${err?.message || 'Unknown error'}.`
          );
          showQRToast(err?.message || 'Unable to close shift. Please try again.', 'error');
          throw err;
        }
      }
    }

    if (savedLocallyOnly) {
      logAction(
        targetStatus === ShiftStatus.FORCE_CLOSED ? 'SHIFT_FORCE_CLOSED' : 'STAFF_CHECK_OUT',
        'Shift',
        shift.id,
        ActionOutcome.FAILURE,
        `${shift.staffName} shift closed locally only — permission denied.`
      );
      showQRToast('Saved locally only — not synced to cloud.', 'warning');
      return;
    }

    logAction(
      targetStatus === ShiftStatus.FORCE_CLOSED ? 'SHIFT_FORCE_CLOSED' : 'STAFF_CHECK_OUT',
      'Shift',
      shift.id,
      ActionOutcome.SUCCESS,
      `${shift.staffName} shift closed${
        shift.drawerEnabled && typeof updates.cashVariance === 'number'
          ? ` (Variance ETB ${updates.cashVariance.toFixed(2)})`
          : ''
      }${mock.isMockModeActive ? ' (mock)' : ''}.`
    );
    showQRToast(
      targetStatus === ShiftStatus.FORCE_CLOSED
        ? `Force-closed shift for ${shift.staffName}.`
        : 'Checked out and finalized shift.',
      'success'
    );
  }, [user, shifts, mock.isMockModeActive, logAction, showQRToast]);

  const handleCheckOutShift = useCallback(async (
    shift: ShiftRecord,
    params: { closingCash?: number; notes: string }
  ) => {
    await closeShiftInternal(shift, ShiftStatus.COMPLETED, params);
    setIsShiftModalOpen(false);
  }, [closeShiftInternal]);

  const handleForceCloseShift = useCallback(async (
    shift: ShiftRecord,
    closingCash?: number,
    notes?: string
  ) => {
    if (!canForceCloseShiftRole(user?.role)) {
      const msg = 'Only owners, managers, or system admins can force-close shifts.';
      showQRToast(msg, 'error');
      throw new Error(msg);
    }
    await closeShiftInternal(shift, ShiftStatus.FORCE_CLOSED, {
      closingCash,
      notes: notes || `Force-closed by ${user?.name || 'Manager'}`
    });
  }, [closeShiftInternal, user?.role, user?.name, showQRToast]);

  const toggleTheme = () => setTheme(prev => prev === 'light' ? 'dark' : 'light');

  const { isSuperAdmin } = useRole(user?.role);

  const resolvedLocationOrgId = useMemo(() => {
    if (mock.isMockModeActive) return mock.activeTenantId;
    if (user?.organizationId) return user.organizationId;
    if (typeof window !== 'undefined') {
      return sanitizeOrganizationId(new URLSearchParams(window.location.search).get('org'));
    }
    return 'org_main';
  }, [mock.isMockModeActive, mock.activeTenantId, user?.organizationId]);

  const activeMockLocation = mock.isMockModeActive
    ? (mockLocations[mock.activeTenantId] || mock.activeTenant.location)
    : null;

  const explicitOrgParam = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const raw = (new URLSearchParams(window.location.search).get('org') || '').trim();
    return /^[a-zA-Z0-9_-]{1,128}$/.test(raw) ? raw : null;
  }, []);

  const guestReservationModalElement = explicitOrgParam ? (
    <GuestReservationModal
      isOpen={isGuestReservationOpen}
      onClose={() => setIsGuestReservationOpen(false)}
      organizationId={mock.isMockModeActive ? mock.activeTenantId : explicitOrgParam}
      organizationName={mock.isMockModeActive ? mock.activeTenant.name : (orgProfile?.name || RESTAURANT_NAME)}
      userId={user?.uid || null}
      defaultTableId={selectedTableId || undefined}
      defaultTableNumber={tables.find((t) => t.id === selectedTableId)?.number || undefined}
      mockMode={mock.isMockModeActive}
    />
  ) : null;

  const locationModalElement = (
    <LocationMapModal
      isOpen={isLocationOpen}
      onClose={() => setIsLocationOpen(false)}
      organizationId={resolvedLocationOrgId}
      organizationName={mock.isMockModeActive ? mock.activeTenant.name : (orgProfile?.name || RESTAURANT_NAME)}
      userRole={user?.role || null}
      userId={user?.uid || null}
      mockMode={mock.isMockModeActive}
      mockLocation={activeMockLocation}
      onSaveMockLocation={(next) => {
        setMockLocations((prev) => ({ ...prev, [mock.activeTenantId]: next }));
      }}
    />
  );

    if (!systemConfig) {
      if (initTimeout) {
         return (
           <div className="flex flex-col min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white">
             <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6">
               <i className="fas fa-exclamation-triangle text-amber-500 text-5xl mb-4"></i>
               <h2 className="text-2xl font-bold mb-2">System Load Timeout</h2>
               <p className="text-slate-500 mb-6 max-w-md text-center">The application took too long to load configuration. This may be due to network issues.</p>
               <div className="flex flex-wrap justify-center gap-3">
                   <button onClick={() => setInitTimeout(false)} className="h-10 px-4 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-bold whitespace-nowrap shrink-0">Continue Waiting</button>
                   <button onClick={() => window.location.reload()} className="h-10 px-4 bg-brand-600 text-white rounded-xl font-bold whitespace-nowrap shrink-0">Reload System</button>
                   <button onClick={authLogout} className="h-10 px-4 bg-rose-600 text-white rounded-xl font-bold whitespace-nowrap shrink-0">Sign Out</button>
               </div>
             </div>
             <AppFooter onOpenLocation={() => setIsLocationOpen(true)} onOpenHelp={() => setIsHelpOpen(true)} />
             <HelpGuideModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} userRole={user?.role || null} />
             {locationModalElement}
           </div>
         );
      }
      return (
        <div className="min-h-[100dvh] flex flex-col bg-[#0b1120]">
          <div className="flex-1 flex flex-col">
            <SplashScreen message="Initializing workspace..." fullScreen={false} />
          </div>
          <AppFooter variant="dark" onOpenLocation={() => setIsLocationOpen(true)} onOpenHelp={() => setIsHelpOpen(true)} />
          <HelpGuideModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} userRole={user?.role || null} />
          {locationModalElement}
        </div>
      );
    }

    if (!systemConfig.initialized) {
      return (
        <div className="min-h-[100dvh] flex flex-col">
          <div className="flex-1 flex flex-col">
            <InitializationBlocker isSuperAdmin={isSuperAdmin} />
          </div>
          <AppFooter onOpenLocation={() => setIsLocationOpen(true)} onOpenHelp={() => setIsHelpOpen(true)} />
          <HelpGuideModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} userRole={user?.role || null} />
          {locationModalElement}
        </div>
      );
    }

  if (isTerminating) {
    return (
      <div className="fixed inset-0 z-[5000] bg-slate-950 flex flex-col items-center justify-center animate-in fade-in duration-500">
        <div className="w-16 h-16 border-4 border-brand-500 border-t-transparent rounded-full animate-spin mb-8 shadow-glow"></div>
        <h2 className="text-white font-black uppercase tracking-[0.4em] text-xs">Purging Protocol State</h2>
      </div>
    );
  }

  return (
    <div className={`min-h-[100dvh] w-full flex flex-col font-sans ${theme === 'dark' ? 'dark bg-[#0b1120] text-slate-100' : 'bg-[#f4f6f9] text-slate-900'}`}>
      {isReadOnlyAdmin && supportSession && (
        <div
          role="status"
          className="shrink-0 bg-slate-900 text-amber-200 border-b border-amber-500/40 px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs z-[145]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <i className="fas fa-eye text-[11px] shrink-0" aria-hidden="true"></i>
            <span className="font-semibold">Read-Only Support Mode</span>
            <span className="text-slate-300 truncate max-w-[40ch]" title={supportSession.reason}>
              — {supportSession.reason}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {supportSession.delivery === 'LOCAL_SESSION' && (
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                Local Session Log
              </span>
            )}
            {supportSession.ticketRef && (
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-amber-400/15 text-amber-200 shrink-0">
                {supportSession.ticketRef}
              </span>
            )}
          </div>
        </div>
      )}
      {mock.isMockModeActive && (
        isBannerMinimized ? (
          <div
            role="status"
            aria-live="polite"
            className="shrink-0 bg-amber-400 text-slate-950 border-b border-amber-500/70 px-3 sm:px-5 py-1 flex items-center justify-between gap-2 z-[150] text-[11px]"
          >
            <button
              type="button"
              onClick={() => setIsBannerMinimized(false)}
              className="inline-flex items-center gap-1.5 h-6 px-2 rounded-full bg-slate-950/10 hover:bg-slate-950/20 font-bold tracking-wide whitespace-nowrap cursor-pointer transition-colors"
              aria-label={t('simulator.expandBanner')}
              aria-expanded={false}
            >
              <i className="fas fa-flask text-[10px]" aria-hidden="true"></i>
              <span>{t('simulator.minimizedExpand')}</span>
              <i className="fas fa-chevron-down text-[9px]" aria-hidden="true"></i>
            </button>
            <button
              type="button"
              onClick={() => mock.exitMockMode()}
              className="h-6 px-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-amber-300 text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors shrink-0"
            >
              {t('simulator.exitSimulator')}
            </button>
          </div>
        ) : (
          <div
            role="status"
            aria-live="polite"
            className="shrink-0 bg-amber-400 text-slate-950 border-b border-amber-500/70 px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 z-[150] text-xs"
          >
            <div className="flex items-center gap-2 min-w-0 font-bold flex-1">
              <i className="fas fa-flask text-[11px] shrink-0" aria-hidden="true"></i>
              <span className="truncate">
                {t('simulator.bannerShort')}
                <span className="hidden sm:inline">{t('simulator.bannerDetail')}</span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => mock.resetActiveTenantSeed()}
                className="h-7 px-2.5 rounded-lg bg-slate-950/10 hover:bg-slate-950/20 border border-slate-950/20 text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors"
              >
                <i className="fas fa-rotate-left me-1 text-[10px]" aria-hidden="true"></i>
                {t('simulator.resetDemo')}
              </button>
              <button
                type="button"
                onClick={() => mock.exitMockMode()}
                className="h-7 px-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-amber-300 text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors"
              >
                {t('simulator.exitSimulator')}
              </button>
              <button
                type="button"
                onClick={() => setIsBannerMinimized(true)}
                className="w-7 h-7 rounded-lg bg-slate-950/10 hover:bg-slate-950/20 border border-slate-950/20 flex items-center justify-center text-slate-950 cursor-pointer transition-colors"
                aria-label={t('simulator.minimizeBanner')}
                aria-expanded={true}
                title={t('simulator.minimizeBanner')}
              >
                <i className="fas fa-chevron-up text-[10px]" aria-hidden="true"></i>
              </button>
            </div>
          </div>
        )
      )}
      <div className="flex-1 min-h-0 w-full flex">
      {user && (
        <Sidebar 
          user={user} activeView={activeView} onChangeView={setActiveView} 
          onLogout={() => setIsLogoutModalOpen(true)} onResetSession={() => setIsLogoutModalOpen(true)}
          isCollapsed={isSidebarCollapsed} onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          isMobileOpen={isMobileSidebarOpen} onMobileClose={() => setIsMobileSidebarOpen(false)}
          roleDefinitions={roleDefinitions}
          badges={badges}
          theme={theme}
          onToggleTheme={toggleTheme}
          activeShift={activeUserShift}
          onOpenShiftModal={canUseShiftControls(user.role) ? () => setIsShiftModalOpen(true) : undefined}
          organizationPlan={orgProfile?.plan || 'PRO'}
          mockModeActive={mock.isMockModeActive}
          mockTier={mock.activeTier}
          onOpenHelp={() => setIsHelpOpen(true)}
          onOrgSwitched={(result) => {
            if (result.ok) {
              showQRToast(`Switched to ${result.orgName || 'organization'}.`, 'success');
            } else {
              showQRToast(result.error || 'Unable to switch organization.', 'error');
            }
          }}
        />
      )}

      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
      {/* Compact 52px Top Header Bar */}
      {user && (
        <header className="h-[52px] shrink-0 px-3 md:px-5 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden h-10 w-10 sm:h-9 sm:w-9 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-900 dark:text-slate-100 shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              <i className="fas fa-bars text-xs"></i>
            </button>
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {activeView === 'POS' && 'Open POS'}
              {activeView === 'KDS' && 'Kitchen'}
              {activeView === 'CUSTOMER' && RESTAURANT_NAME}
              {activeView === 'PROFILE' && 'User Profile'}
              {activeView === 'MAP_OVERLAY' && 'Floor Map'}
              {activeView === 'ADMIN_FLOOR' && 'Tables'}
              {activeView === 'ADMIN_SALES' && 'Sales Reports'}
              {activeView === 'ADMIN_INVENTORY' && 'Inventory'}
              {activeView === 'ADMIN_MENU' && 'Items & Menu'}
              {activeView === 'ADMIN_SETTINGS' && 'Settings'}
              {activeView === 'ADMIN_AUDIT' && 'Audit Trail'}
              {activeView === 'ADMIN_FEEDBACK' && 'Guest Insights'}
              {activeView === 'ADMIN_RESERVATIONS' && 'Reservations'}
              {activeView === 'ADMIN_STAFF' && 'Staff'}
              {activeView === 'ADMIN_APPROVALS' && 'Approvals'}
              {activeView === 'ADMIN_ROLES' && 'Roles'}
              {activeView === 'ADMIN_TASKS' && 'Tasks'}
              {activeView === 'ADMIN_BILLING' && 'Subscription & Bundles'}
              {activeView === 'ADMIN_SUBSCRIBER_APPROVALS' && 'Subscriber Approvals'}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canAccessView('POS', user) && (
              <button
                type="button"
                onClick={() => setActiveView('POS')}
                aria-label="Open POS"
                title="Open POS"
                className={`min-h-[40px] sm:min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  activeView === 'POS'
                    ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40'
                    : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-blue-600'
                }`}
              >
                <i className="fas fa-cash-register text-xs"></i>
                <span className="hidden sm:inline">Open POS</span>
                {(badges.pendingApprovals + badges.pendingPayments) > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums leading-none ${
                    activeView === 'POS' ? 'bg-amber-900 text-white dark:bg-amber-300 dark:text-slate-950' : 'bg-rose-600 text-white'
                  }`}>
                    {badges.pendingApprovals + badges.pendingPayments}
                  </span>
                )}
              </button>
            )}

            {canAccessView('ADMIN_APPROVALS', user) && (
              <button
                type="button"
                onClick={() => setActiveView('ADMIN_APPROVALS')}
                aria-label="Approvals"
                title="Approvals"
                className={`min-h-[40px] sm:min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  activeView === 'ADMIN_APPROVALS'
                    ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40'
                    : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-blue-600'
                }`}
              >
                <i className="fas fa-user-check text-xs"></i>
                <span className="hidden sm:inline">Approvals</span>
                {badges.pendingStaff > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums leading-none bg-rose-600 text-white">
                    {badges.pendingStaff}
                  </span>
                )}
              </button>
            )}

            {activeView !== 'KDS' && (
              <button
                type="button"
                onClick={() => setIsAssistantOpen(true)}
                aria-label="Open menu assistant"
                title="Menu Assistant"
                className="min-h-[40px] w-10 sm:min-h-[36px] sm:w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 hover:border-blue-600 inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <i className="fas fa-wand-magic-sparkles text-xs"></i>
              </button>
            )}

            <DisplayScaleControl compact />

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="hidden sm:inline-flex min-h-[36px] w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 hover:border-blue-600 items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <i className={`fas ${theme === 'dark' ? 'fa-sun text-amber-300' : 'fa-moon text-blue-700'} text-xs`}></i>
            </button>
          </div>
        </header>
      )}

      {user && user.role !== 'guest' && !mock.isMockModeActive && (effectiveSubscription.isTrial || effectiveSubscription.isGrace || effectiveSubscription.isExpired) && (
        <div
          className={`shrink-0 px-3 md:px-5 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
            effectiveSubscription.isExpired
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
              : effectiveSubscription.isGrace
                ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                : 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
          }`}
        >
          <span className="font-semibold">
            {effectiveSubscription.isExpired
              ? 'Trial / subscription expired — workspace is read-only for new orders and staff. Sales Reports and Upgrade Request remain available.'
              : effectiveSubscription.isGrace
                ? `Grace window active: ${effectiveSubscription.graceDaysRemaining ?? 0} day${effectiveSubscription.graceDaysRemaining === 1 ? '' : 's'} remaining before read-only mode.`
                : `Free trial active: ${effectiveSubscription.daysRemaining ?? 0} day${effectiveSubscription.daysRemaining === 1 ? '' : 's'} remaining (${effectiveSubscription.maxBranches} branch, ${effectiveSubscription.maxStaff} staff).`}
          </span>
          {user.role === 'owner' && activeView !== 'ADMIN_BILLING' && (
            <button
              type="button"
              onClick={() => setActiveView('ADMIN_BILLING')}
              className="px-3 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold uppercase tracking-wider cursor-pointer shrink-0"
            >
              {effectiveSubscription.isExpired ? 'Upgrade Now' : 'View Bundles'}
            </button>
          )}
        </div>
      )}

      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto flex flex-col">
        <div className={user ? 'flex-1 min-w-0 p-2.5 sm:p-3 md:p-4 flex flex-col' : 'flex-1 min-w-0 flex flex-col'}>
         {isAuthLoading ? (
            <SplashScreen message="Verifying access..." fullScreen={false} />
         ) : authError ? (
           <div className="flex min-h-full items-center justify-center text-center p-4 sm:p-8 overflow-y-auto">
             <div className="bg-rose-50 dark:bg-rose-950/80 p-5 sm:p-8 rounded-2xl border border-rose-200 dark:border-rose-900 max-w-lg w-full shadow-2xl">
               <i className="fas fa-shield-halved text-4xl text-rose-500 mb-4"></i>
               <h3 className="text-xl font-bold text-rose-700 dark:text-rose-400 mb-2">Authorization Failure</h3>
               <p className="text-slate-600 dark:text-slate-300 text-sm mx-auto mb-4">
                 {authError.message}
               </p>
               {authError.code && (
                 <p className="text-[11px] font-mono text-rose-600 dark:text-rose-300 mb-2">
                   Code: {authError.code}
                 </p>
               )}
               {(authError.email || authError.uid) && (
                 <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mb-6 space-y-0.5 break-all">
                   {authError.email && <p>Signed in as: {authError.email}</p>}
                   {authError.uid && <p>UID: {authError.uid}</p>}
                 </div>
               )}

               {authError.type === 'profile' && (
                 <div className="mb-6 p-5 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-left space-y-3">
                   <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                     <i className="fas fa-crown text-amber-500"></i>
                     <span>First-Time System Admin Setup</span>
                   </div>
                   <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                     Setting up a fresh workspace? If no System Administrator has been initialized yet, you can claim initial root access for this account.
                   </p>
                   {bootstrapError && (
                     <div className="p-3 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                       {bootstrapError}
                     </div>
                   )}
                   <div className="space-y-1.5">
                     <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                       Organization / Restaurant Name
                     </label>
                     <input
                       type="text"
                       value={bootstrapOrgName}
                       onChange={(e) => setBootstrapOrgName(e.target.value)}
                       placeholder="e.g. Rest_Menu Main Branch"
                       className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white outline-none focus:border-brand-500"
                     />
                   </div>
                   <button
                     type="button"
                     disabled={isBootstrappingAdmin}
                     onClick={async () => {
                       setBootstrapError(null);
                       setIsBootstrappingAdmin(true);
                       try {
                         await bootstrapSystemAdmin(bootstrapOrgName, authError.displayName || undefined);
                         showQRToast('System Administrator initialized.', 'success');
                       } catch (err: any) {
                         const msg = err?.message || 'Unable to initialize System Administrator.';
                         setBootstrapError(msg);
                       } finally {
                         setIsBootstrappingAdmin(false);
                       }
                     }}
                     className="w-full py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-brand-600 text-white text-xs font-bold uppercase tracking-wider hover:opacity-90 transition-all disabled:opacity-50"
                   >
                     {isBootstrappingAdmin ? 'Initializing System Admin...' : 'Initialize as System Admin'}
                   </button>
                 </div>
               )}

               <div className="flex flex-wrap gap-3 justify-center">
                 <button onClick={retryInit} className="h-10 px-5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-bold whitespace-nowrap shrink-0 transition-all hover:bg-slate-300 dark:hover:bg-slate-700 active:scale-95">Retry</button>
                 <button onClick={authLogout} className="h-10 px-5 bg-rose-600 text-white rounded-xl font-bold whitespace-nowrap shrink-0 transition-all hover:bg-rose-700 border border-transparent active:scale-95">Sign Out</button>
               </div>
             </div>
           </div>
         ) : user === undefined ? (
           <div className="flex min-h-full items-center justify-center text-center p-4 sm:p-8">
             <div className="bg-rose-50 dark:bg-rose-950 p-6 sm:p-8 rounded-2xl border border-rose-200 dark:border-rose-900 max-w-md w-full">
               <i className="fas fa-ghost text-4xl text-rose-500 mb-4"></i>
               <h3 className="text-xl font-bold text-rose-700 dark:text-rose-400 mb-2">Session Error</h3>
               <p className="text-slate-600 dark:text-slate-400 text-sm max-w-sm mx-auto">
                 User state has become corrupted or undefined. Please restart the sequence.
               </p>
               <button onClick={() => window.location.reload()} className="mt-6 h-10 px-5 bg-rose-600 text-white rounded-xl font-bold whitespace-nowrap">Restart</button>
             </div>
           </div>
         ) : !user ? (
           <LoginScreen />
         ) : (categoriesLoading || menuLoading || ordersLoading) ? (
            <SplashScreen message="Syncing restaurant data..." fullScreen={false} />
         ) : (categoriesError || menuError || ordersError) ? (
            <div className="flex bg-slate-950 min-h-full items-center justify-center text-center p-4 sm:p-8">
              <div className="bg-rose-950 p-6 sm:p-8 rounded-2xl border border-rose-900 max-w-lg w-full shadow-2xl">
                <i className="fas fa-exclamation-triangle text-4xl text-rose-500 mb-4"></i>
                <h3 className="text-xl font-bold text-rose-400 mb-2">Sync Error</h3>
                <p className="text-slate-400 text-sm mx-auto mb-6">
                  {categoriesError || menuError || ordersError}
                </p>
                <button onClick={() => window.location.reload()} className="h-10 px-5 bg-slate-800 text-slate-300 rounded-xl font-bold whitespace-nowrap transition-all hover:bg-slate-700 active:scale-95">Retry Sync</button>
              </div>
            </div>
         ) : categories.length === 0 && !activeView.startsWith('ADMIN') && activeView !== 'PROFILE' ? (
            <div className="flex bg-slate-950 min-h-full items-center justify-center text-center p-4 sm:p-8">
              <div className="bg-slate-900 p-6 sm:p-8 rounded-2xl border border-slate-800 max-w-lg w-full shadow-2xl">
                <i className="fas fa-box-open text-4xl text-slate-500 mb-4"></i>
                <h3 className="text-xl font-bold text-slate-300 mb-2">Empty Catalog</h3>
                <p className="text-slate-400 text-sm mx-auto mb-6">
                  {canAccessView('ADMIN_MENU', user)
                    ? "Your organization's live menu catalog is empty. Open Menu Catalog to add categories and dishes, or configure branches and staff in Workspace Settings."
                    : 'This organization catalog does not have active menu categories yet. Please contact a manager or owner.'}
                </p>
                {canAccessView('ADMIN_MENU', user) ? (
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button onClick={() => setActiveView('ADMIN_MENU')} className="h-10 px-5 bg-brand-600 text-white rounded-xl font-bold whitespace-nowrap transition-all hover:bg-brand-500 active:scale-95">Open Menu Catalog</button>
                    {canAccessView('ADMIN_SETTINGS', user) && (
                      <button onClick={() => setActiveView('ADMIN_SETTINGS')} className="h-10 px-5 bg-slate-800 text-slate-200 rounded-xl font-bold whitespace-nowrap transition-all hover:bg-slate-700 active:scale-95">Workspace Settings</button>
                    )}
                  </div>
                ) : (
                  <button onClick={user.role === 'guest' ? handleResetSession : handleLogout} className="h-10 px-5 bg-slate-800 text-slate-200 rounded-xl font-bold whitespace-nowrap transition-all hover:bg-slate-700 active:scale-95">
                    {user.role === 'guest' ? 'Exit Guest Session' : 'Sign Out'}
                  </button>
                )}
              </div>
            </div>
         ) : subscriptionLock.locked && user.role !== 'owner' && user.role !== 'system_admin' ? (
            <div className="flex bg-slate-950 min-h-full items-center justify-center text-center p-4 sm:p-8">
              <div className="bg-slate-900 p-6 sm:p-10 rounded-2xl border border-amber-500/30 max-w-lg w-full shadow-2xl space-y-5">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center text-2xl">
                  <i className="fas fa-lock"></i>
                </div>
                <h3 className="text-2xl font-black uppercase tracking-tight text-white">Workspace Subscription Paused</h3>
                <p className="text-slate-300 text-sm leading-relaxed">
                  {subscriptionLock.reason || 'This organization workspace is currently suspended. Please contact your Organization Owner to renew billing.'}
                </p>
                <div className="pt-2 flex justify-center gap-3">
                  <button
                    onClick={user.role === 'guest' ? handleResetSession : handleLogout}
                    className="px-6 py-3 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black uppercase tracking-widest transition-all"
                  >
                    {user.role === 'guest' ? 'Exit Guest Session' : 'Sign Out'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
           <Suspense fallback={<div className="flex items-center justify-center h-full"><i className="fas fa-spinner fa-spin text-3xl text-brand-500"></i></div>}>
              {activeView === 'POS' && (
                <ProtectedRoute user={user} allowedRoles={POS_ACCESS} onUnauthorized={handleUnauthorizedRoute}>
                  <POSView 
                    menu={menu} categories={categories} cart={cart} onItemClick={setPendingSelectionItem}
                    removeFromCart={(id: string) => setCart(prev => prev.filter(i => i.cartId !== id))}
                    updateCartQuantity={(id: string, q: number) => setCart(prev => prev.map(i => i.cartId === id ? { ...i, quantity: q } : i))}
                    updateCartNote={(id: string, n: string) => setCart(prev => prev.map(i => i.cartId === id ? { ...i, notes: n } : i))}
                    onAddVoiceItems={(items: any[]) => {
                      const newCartItems = items.map(item => {
                        const menuItem = menu.find(m => m.id === item.id);
                        if (!menuItem) return null;
                        return {
                          ...menuItem,
                          cartId: `cart_${Date.now()}_${Math.random()}`,
                          selectedOptions: [],
                          quantity: item.quantity || 1,
                          notes: item.notes || '',
                          price: menuItem.price
                        };
                      }).filter(Boolean) as CartItem[];
                      if (newCartItems.length > 0) {
                        setCart(prev => [...prev, ...newCartItems]);
                      }
                    }}
                    submitOrder={executeSubmitOrder} 
                    onClearCart={() => setIsClearCartModalOpen(true)}
                    onOpenAssistant={() => setIsAssistantOpen(true)} user={user}
                    onOpenHistory={() => setIsHistoryModalOpen(true)}
                    onOpenLogout={() => setIsLogoutModalOpen(true)}
                    selectedTable={tables.find(t => t.id === selectedTableId)}
                    onOpenTableMap={() => setIsTableModalOpen(true)}
                    pendingGuestOrders={activeOrders.filter(o => o.status === OrderStatus.AWAITING_APPROVAL)}
                    onApproveGuestOrder={handleApproveGuestOrder}
                    onRejectGuestOrder={handleRejectGuestOrder}
                    customerActiveOrders={guestActiveOrders}
                    submittedPayments={activeOrders.filter(o => o.paymentStatus === PaymentStatus.SUBMITTED)}
                    unpaidOrders={activeOrders.filter(o => o.paymentStatus !== PaymentStatus.PAID && o.paymentStatus !== PaymentStatus.SUBMITTED && o.status !== OrderStatus.CANCELLED && o.status !== OrderStatus.AWAITING_APPROVAL)}
                    onCashierConfirmPayment={handleCashierConfirmPayment}
                    onGuestSubmitPayment={(o: Order) => {
                      if (!CHAPA_ENABLED) {
                        showQRToast('Online Chapa checkout is disabled. Pay via Cash or Card at the cashier.', 'info');
                        return;
                      }
                      setChapaTargetOrder(o);
                    }}
                    readyOrders={activeOrders.filter(o => o.status === OrderStatus.READY)}
                    onServeOrder={async (o: Order) => {
                        if (isReadOnlyAdmin) {
                           showQRToast('System Administrator is read-only.', 'error');
                           return;
                        }
                        if (user?.organizationId) {
                           const historyEntry = { status: OrderStatus.SERVED, at: Date.now(), by: user.uid || 'SYSTEM', role: user.role, note: 'Order served' };
                           if (mock.isMockModeActive || o.id.startsWith('local_')) {
                              setActiveOrders(prev => prev.map(ord => ord.id === o.id ? { ...ord, status: OrderStatus.SERVED, updatedAt: Date.now(), statusHistory: [...(ord.statusHistory || []), historyEntry] } : ord));
                              if (mock.isMockModeActive) {
                                 mock.updateMockOrder(o.id, { status: OrderStatus.SERVED });
                              }
                              logAction('ORDER_SERVED', 'Order', o.id, ActionOutcome.SUCCESS, 'Served locally (mock/local).');
                              return;
                           }
                           await firestore.orders.update(user.organizationId, o.id, { status: OrderStatus.SERVED, statusHistory: firestoreArrayUnion(historyEntry) } as any, user.uid || 'SYSTEM');
                           logAction('ORDER_SERVED', 'Order', o.id, ActionOutcome.SUCCESS);
                        }
                    }}
                    onOpenScanner={() => setIsScannerOpen(true)}
                    initialCategoryParam={deepLinkCategoryParam}
                    onConsumeCategoryParam={handleConsumeCategoryParam}
                    hasPermission={hasPermission}
                    securityError={securityError}
                    clearSecurityError={() => setSecurityError(null)}
                    activeShift={activeUserShift}
                    onOpenShiftModal={canUseShiftControls(user.role) ? () => setIsShiftModalOpen(true) : undefined}
                    organizationPlan={orgProfile?.plan || 'PRO'}
                    activeReservationContext={activeReservationContext}
                    onClearReservationContext={() => setActiveReservationContext(null)}
                    isSubmittingOrder={isSubmittingOrder}
                  />
                </ProtectedRoute>
              )}

              {activeView === 'KDS' && (
                <ProtectedRoute user={user} allowedRoles={KDS_ACCESS} onUnauthorized={handleUnauthorizedRoute}>
                  <KDSView categories={categories} orders={activeOrders.filter(o => !isPayNowUnpaidOrder(o))} updateOrderStatus={async (id, s) => {
                      if (isReadOnlyAdmin) {
                          showQRToast('System Administrator is read-only.', 'error');
                          return;
                      }
                      if (user?.organizationId) {
                          const nowMs = Date.now();
                          const historyEntry = { status: s, at: nowMs, by: user.uid || 'SYSTEM', role: user.role, note: 'Kitchen status updated' };
                          const updates: any = { status: s, updatedAt: nowMs, statusHistory: firestoreArrayUnion(historyEntry) };
                          if (s === OrderStatus.PREPARING) {
                              updates.preparingStartedAt = nowMs;
                          }
                          if (mock.isMockModeActive || id.startsWith('local_')) {
                              setActiveOrders(prev => prev.map(ord => ord.id === id ? { ...ord, status: s, updatedAt: nowMs, ...(s === OrderStatus.PREPARING ? { preparingStartedAt: nowMs } : {}), statusHistory: [...(ord.statusHistory || []), historyEntry] } : ord));
                              if (mock.isMockModeActive) {
                                  mock.updateMockOrder(id, { status: s, updatedAt: nowMs, ...(s === OrderStatus.PREPARING ? { preparingStartedAt: nowMs } : {}) });
                              }
                              return;
                          }
                          await firestore.orders.update(user.organizationId, id, updates, user.uid || 'SYSTEM');
                      }
                  }} userRole={user.role} hasPermission={hasPermission} />
                </ProtectedRoute>
              )}

              {activeView === 'ADMIN_SETTINGS' && (
                <ProtectedRoute user={user} allowedRoles={STAFF_VIEW_ACCESS} onUnauthorized={handleUnauthorizedRoute}>
                  <SettingsHubView
                    user={user}
                    organizationProfile={orgProfile}
                    roleDefinitions={roleDefinitions}
                    menu={menu}
                    orders={activeOrders}
                    onNavigate={(targetView, options) => {
                      if (options?.inventorySubTab) {
                        setRequestedInventorySubTab(options.inventorySubTab);
                      }
                      setActiveView(targetView);
                    }}
                    onOpenLocation={() => setIsLocationOpen(true)}
                    onOpenHelp={() => setIsHelpOpen(true)}
                    onNotify={(message, tone) => showQRToast(message, tone === 'error' ? 'error' : 'success')}
                    demoSimulator={
                      canShowDemoSimulator
                        ? {
                            isActive: mock.isMockModeActive,
                            onEnter: () => mock.enterMockMode(),
                            onExit: () => mock.exitMockMode(),
                            onReset: () => mock.resetActiveTenantSeed(),
                          }
                        : undefined
                    }
                  />
                </ProtectedRoute>
              )}

              {activeView.startsWith('ADMIN') && activeView !== 'ADMIN_SETTINGS' && (
                <ProtectedRoute
                  user={user}
                  allowedRoles={
                    activeView === 'ADMIN_RESERVATIONS'
                      ? RESERVATIONS_ACCESS
                      : activeView === 'ADMIN_TASKS'
                        ? STAFF_VIEW_ACCESS
                        : ADMIN_ACCESS
                  }
                  onUnauthorized={handleUnauthorizedRoute}
                >
                  {canAccessView(activeView, user) ? (
                  <AdminView 
                    activeSection={activeView} orders={activeOrders} menu={menu} categories={categories}
                    initialInventorySubTab={requestedInventorySubTab}
                    onConsumeInventorySubTab={() => setRequestedInventorySubTab(null)}
                    ingredients={ingredients} tables={tables} reviews={[]} auditLogs={auditLogs} 
                    reservations={reservations}
                    reservationsLoading={reservationsLoading}
                    reservationsError={reservationsError}
                    onSaveReservation={handleSaveReservation}
                    onTransitionReservationStatus={handleTransitionReservationStatus}
                    onDeleteReservation={handleDeleteReservation}
                    onPlaceOrderFromReservation={handlePlaceOrderFromReservation}
                    staffDirectory={staffList} roleDefinitions={roleDefinitions}
                    tasks={tasks} 
                    currentUserRole={user.role}
                    organizationId={user.organizationId || undefined}
                    userId={user.uid || undefined}
                    onCreateIngredient={handleCreateIngredient}
                    onUpdateIngredient={handleUpdateIngredient}
                    onDeleteIngredient={handleDeleteIngredient}
                    onAddTask={handleAddTask}
                    onUpdateTask={handleUpdateTask}
                    onDeleteTask={handleDeleteTask}
                    onUpdateRole={handleUpdateRole}
                    onDeleteRole={handleDeleteRole}
                    onCreateTable={handleCreateTable}
                    onUpdateTable={handleUpdateTable}
                    onDeleteTable={handleDeleteTable}
                    onSaveCategory={handleSaveCategory}
                    onDeleteCategory={handleDeleteCategory}
                    onAddMenuItems={handleAddMenuItems}
                    onCreateMenuItem={handleCreateMenuItem}
                    onUpdateMenuItem={handleUpdateMenuItem}
                    onDeleteMenuItem={handleDeleteMenuItem}
                    onToggleAvailability={handleToggleAvailability}
                    onToggleGuestVisibility={handleToggleGuestVisibility}
                    onUpdateStaffStatus={handleUpdateStaffStatus}
                    onUpdateStaffRole={handleUpdateStaffRole}
                    onSaveStaffProfile={handleSaveStaffProfile}
                    onArchiveStaffProfile={handleArchiveStaffProfile}
                    onSavePersonnelSettings={handleSavePersonnelSettings}
                    shifts={shifts}
                    onForceCloseShift={handleForceCloseShift}
                    onOpenSelfShiftModal={() => setIsShiftModalOpen(true)}
                    organizationProfile={orgProfile}
                    subscriptions={subscriptionRecords}
                    subscriptionLock={subscriptionLock}
                    effectiveSubscription={effectiveSubscription}
                    onNavigateToBilling={() => setActiveView('ADMIN_BILLING')}
                    onNotify={(message, tone) => showQRToast(message, tone === 'error' ? 'error' : 'success')}
                    currentUserEmail={user.email}
                    currentUserName={user.name}
                    currentUserPhone={user.phone}
                    mockMode={
                      mock.isMockModeActive
                        ? {
                            tenantId: mock.activeTenantId,
                            tenantName: mock.activeTenant.name,
                            activeTier: mock.activeTier,
                            activeBranch: mock.activeBranch,
                            branches: mock.activeTenant.branches,
                            entitlements: mock.entitlements,
                            activeUserCount: mock.users.filter((u) => !u.archived).length,
                            aiSummary: mock.aiSummary,
                            aiHistory: mock.aiHistory,
                            onAskAi: mock.askMockAi,
                            onClearAi: mock.clearAiOutputs,
                            onSwitchTier: mock.switchTier,
                            onSwitchBranch: mock.switchBranch,
                            onAddMockRecord: () => {
                              const res = mock.addMockRecord();
                              if (res.ok) showQRToast('Added mock tenant record.', 'success');
                              else showQRToast(res.error || 'Record limit reached.', 'error');
                              return res;
                            },
                            onInviteMockUser: (name, email, role) => {
                              const res = mock.inviteMockUser(name, email, role);
                              if (res.ok) showQRToast(`Invited ${name} (mock).`, 'success');
                              else showQRToast(res.error || 'User limit reached.', 'error');
                              return res;
                            },
                          }
                        : undefined
                    }
                    onBillingActivated={(plan, status) => {
                      setOrgProfile(prev => prev ? { ...prev, plan, status, updatedAt: Date.now() } : {
                        id: user.organizationId || '',
                        name: user.organizationId || 'Organization',
                        plan,
                        status,
                        updatedAt: Date.now()
                      });
                      showQRToast(`Subscription ${plan} activated cleanly.`, 'success');
                    }}
                    onRegisterStaff={async (name, email, role, password) => {
                        if (!user?.organizationId) {
                            console.error('[onRegisterStaff ERROR] Precondition failed: User organizationId is missing', { user });
                            throw new Error('Organization context is missing. Please sign in again.');
                        }
                        if (mock.isMockModeActive) {
                            const res = mock.inviteMockUser(name, email, role as Role);
                            if (!res.ok) throw new Error(res.error || 'Unable to add simulator staff user.');
                            showQRToast(`Added ${name} (${role}) in simulator mode.`, 'success');
                            return;
                        }

                        try {
                            if (!functions) throw new Error("Firebase Functions not initialized");

                            const createStaffUser = httpsCallable(functions, 'createStaffUser');
                            const result = await createStaffUser({
                                name,
                                email,
                                role,
                                password,
                                organizationId: user.organizationId
                            });

                            const data = result.data as any;
                            if (!data?.success) {
                                throw new Error(data?.message || 'Unknown error occurred during staff creation');
                            }
                        } catch (callError: any) {
                            const code = String(callError?.code || '');
                            const msg = String(callError?.message || '');
                            const isUnavailable =
                              code === 'functions/not-found' ||
                              code === 'functions/unimplemented' ||
                              code === 'functions/unavailable' ||
                              (code === 'functions/internal' && (!msg || msg === 'internal') && callError?.details === undefined);
                            if (isUnavailable) {
                              throw new Error('Staff provisioning Cloud Function (createStaffUser) is not deployed or unreachable on this Firebase project yet.');
                            }
                            throw new Error(callError?.message || String(callError));
                        }

                        try {
                            logAction('STAFF_REGISTERED', 'User', email, ActionOutcome.SUCCESS, `Registered ${name} as ${role}.`);
                        } catch (logErr) {
                            console.warn('[onRegisterStaff WARNING] logAction skipped:', logErr);
                        }
                        showQRToast(`Staff account provisioned for ${name} (${role}).`, 'success');
                    }}
                  />
                  ) : (
                    <div className="h-full flex items-center justify-center p-8 text-center">
                      <div className="max-w-md bg-white dark:bg-slate-900 rounded-[2.5rem] p-10 border border-slate-100 dark:border-slate-800 shadow-premium space-y-4">
                        <i className="fas fa-shield-halved text-4xl text-rose-500"></i>
                        <h3 className="text-xl font-black uppercase tracking-tight text-slate-900 dark:text-white">Section Restricted</h3>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Your current role does not hold authority for this governance module.</p>
                        <button onClick={handleUnauthorizedRoute} className="px-6 py-3 bg-brand-600 text-white rounded-xl text-xs font-black uppercase tracking-widest">Return to Authorized View</button>
                      </div>
                    </div>
                  )}
                </ProtectedRoute>
              )}

              {activeView === 'PROFILE' && (
                <ProtectedRoute user={user} allowedRoles={STAFF_VIEW_ACCESS} onUnauthorized={handleUnauthorizedRoute}>
                  <ProfileView 
                    user={user} 
                    onLogout={handleLogout} 
                    onProfileUpdate={(updated) => setUser(updated)}
                    activeShift={activeUserShift}
                    recentShifts={shifts}
                    onOpenShiftModal={canUseShiftControls(user.role) ? () => setIsShiftModalOpen(true) : undefined}
                    mockMode={mock.isMockModeActive}
                  />
                </ProtectedRoute>
              )}
              
              {activeView === 'CUSTOMER' && (
                <POSView 
                  menu={menu} categories={categories} cart={cart} onItemClick={setPendingSelectionItem}
                  removeFromCart={(id: string) => setCart(prev => prev.filter(i => i.cartId !== id))}
                  updateCartQuantity={(id: string, q: number) => setCart(prev => prev.map(i => i.cartId === id ? { ...i, quantity: q } : i))}
                  updateCartNote={(id: string, n: string) => setCart(prev => prev.map(i => i.cartId === id ? { ...i, notes: n } : i))}
                  onAddVoiceItems={(items: any[]) => {
                    const newCartItems = items.map(item => {
                      const menuItem = menu.find(m => m.id === item.id);
                      if (!menuItem) return null;
                      return {
                        ...menuItem,
                        cartId: `cart_${Date.now()}_${Math.random()}`,
                        selectedOptions: [],
                        quantity: item.quantity || 1,
                        notes: item.notes || '',
                        price: menuItem.price
                      };
                    }).filter(Boolean) as CartItem[];
                    if (newCartItems.length > 0) {
                      setCart(prev => [...prev, ...newCartItems]);
                    }
                  }}
                  submitOrder={executeSubmitOrder}
                  onClearCart={() => setIsClearCartModalOpen(true)}
                  onOpenAssistant={() => setIsAssistantOpen(true)} user={user}
                  onOpenHistory={() => setIsHistoryModalOpen(true)}
                  onOpenLogout={() => setIsLogoutModalOpen(true)}
                  customerActiveOrders={guestActiveOrders}
                  onGuestSubmitPayment={(o: Order) => {
                    if (!CHAPA_ENABLED) {
                      showQRToast('Online Chapa checkout is disabled. Pay after your meal with Cash or Card.', 'info');
                      return;
                    }
                    setChapaTargetOrder(o);
                  }}
                  onOpenScanner={() => setIsScannerOpen(true)}
                  selectedTable={tables.find(t => t.id === selectedTableId)}
                  onOpenTableMap={() => setIsTableModalOpen(true)}
                  initialCategoryParam={deepLinkCategoryParam}
                  onConsumeCategoryParam={handleConsumeCategoryParam}
                  hasPermission={hasPermission}
                  securityError={securityError}
                  clearSecurityError={() => setSecurityError(null)}
                  onOpenLocation={() => setIsLocationOpen(true)}
                  onOpenGuestReservation={explicitOrgParam ? () => setIsGuestReservationOpen(true) : undefined}
                />
              )}
              {activeView === 'MAP_OVERLAY' && (
                <ProtectedRoute user={user} allowedRoles={ADMIN_ACCESS} onUnauthorized={handleUnauthorizedRoute}>
                  {canAccessView('MAP_OVERLAY', user) ? (
                    <Suspense fallback={
                      <div className="flex justify-center items-center h-full bg-slate-50 border-2 overflow-hidden">
                         <i className="fas fa-spinner fa-spin text-3xl text-brand-500"></i>
                      </div>
                    }>
                      <MapOverlayView
                        tables={tables}
                        orders={activeOrders}
                        onUpdateTable={handleUpdateTable}
                        canManageFloor={!isReadOnlyAdmin && hasPermission(Permission.MANAGE_FLOOR) && ['owner', 'manager'].includes(user.role)}
                      />
                    </Suspense>
                  ) : (
                    <div className="h-full flex items-center justify-center p-8 text-center">
                      <div className="max-w-md bg-white dark:bg-slate-900 rounded-[2.5rem] p-10 border border-slate-100 dark:border-slate-800 shadow-premium space-y-4">
                        <i className="fas fa-shield-halved text-4xl text-rose-500"></i>
                        <h3 className="text-xl font-black uppercase tracking-tight text-slate-900 dark:text-white">Section Restricted</h3>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Your current role does not hold authority to view the floor station overlay.</p>
                        <button onClick={handleUnauthorizedRoute} className="px-6 py-3 bg-brand-600 text-white rounded-xl text-xs font-black uppercase tracking-widest">Return to Authorized View</button>
                      </div>
                    </div>
                  )}
                </ProtectedRoute>
              )}
           </Suspense>
         )}
        </div>
        <AppFooter
          onOpenLocation={() => setIsLocationOpen(true)}
          onOpenHelp={() => setIsHelpOpen(true)}
          className={user && user.role !== 'guest' ? 'pb-20 md:pb-2.5' : (user && activeView === 'CUSTOMER' ? 'pb-16 lg:pb-2.5' : '')}
        />
      </main>
      </div>

      {user && user.role !== 'guest' && (
        <MobileBottomNav
          activeView={activeView}
          userRole={user.role}
          roleDefinitions={roleDefinitions}
          onChangeView={setActiveView}
          badges={badges}
        />
      )}

      <Suspense fallback={
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xl flex items-center gap-4">
             <i className="fas fa-spinner fa-spin text-2xl text-brand-500"></i>
             <span className="font-bold">Loading component...</span>
          </div>
        </div>
      }>
        {user && (
            <>
                <AssistantModal isOpen={isAssistantOpen} onClose={() => setIsAssistantOpen(false)} menuContext={menu} cartContext={cart} role={user.role} auditContext={auditLogs} organizationId={user.organizationId} />
                <OptionSelectionModal 
                    isOpen={!!pendingSelectionItem} onClose={() => setPendingSelectionItem(null)} 
                    item={pendingSelectionItem} onConfirm={(item, opts, qty, note) => {
                      const basePrice = Number.isFinite(Number(item.price)) ? Number(item.price) : 0;
                      const optsTotal = opts.reduce((a, o) => {
                        const rawMod = Number((o as any).priceModifier ?? (o as any).price ?? 0);
                        return a + (Number.isFinite(rawMod) ? rawMod : 0);
                      }, 0);
                      setCart(prev => [...prev, {...item, cartId: `cart_${Date.now()}`, selectedOptions: opts, quantity: qty, notes: note, price: basePrice + optsTotal}]);
                      setPendingSelectionItem(null);
                    }} 
                />
                <TableSelectionModal isOpen={isTableModalOpen} onClose={() => setIsTableModalOpen(false)} tables={tables} selectedTableId={selectedTableId} onSelectTable={(id) => { setSelectedTableId(id); setIsTableModalOpen(false); }} />
                <ClearCartConfirmationModal isOpen={isClearCartModalOpen} onClose={() => setIsClearCartModalOpen(false)} onConfirm={() => { setCart([]); setActiveReservationContext(null); setIsClearCartModalOpen(false); }} itemCount={cart.length} totalAmount={cart.reduce((acc, i) => acc + (i.price * i.quantity), 0)} />
                <ReceiptModal isOpen={!!lastConfirmedOrder} onClose={() => setLastConfirmedOrder(null)} order={lastConfirmedOrder} />
                <LogoutConfirmationModal 
                    isOpen={isLogoutModalOpen} 
                    onClose={() => setIsLogoutModalOpen(false)} 
                    onConfirm={user.role === 'guest' ? handleResetSession : handleLogout} 
                    userRole={user.role}
                    hasActiveOrders={guestActiveOrders.length > 0}
                    activeShift={canUseShiftControls(user.role) ? activeUserShift : null}
                    onOpenShiftModal={canUseShiftControls(user.role) ? () => {
                      setIsLogoutModalOpen(false);
                      setIsShiftModalOpen(true);
                    } : undefined}
                />
                <CustomerHistoryModal isOpen={isHistoryModalOpen} onClose={() => setIsHistoryModalOpen(false)} orders={historyOrders} />
                <QRScannerModal isOpen={isScannerOpen} onClose={() => setIsScannerOpen(false)} onScan={handleQRScan} />
                {CHAPA_ENABLED && (
                  <ChapaCheckoutModal
                      isOpen={!!chapaTargetOrder}
                      onClose={() => setChapaTargetOrder(null)}
                      order={chapaTargetOrder}
                      user={user}
                      organizationId={user.organizationId}
                      onSuccess={handleChapaCompletion}
                  />
                )}
                {isReadOnlyAdmin && user.organizationId && !supportSession && (
                  <SupportAccessModal
                    isOpen={true}
                    organizationId={user.organizationId}
                    organizationName={orgProfile?.name}
                    onAuthorized={(session) => setSupportSession(session)}
                    onSignOut={() => void handleLogout()}
                  />
                )}
                {canUseShiftControls(user.role) && (
                  <ShiftDrawerModal
                    isOpen={isShiftModalOpen}
                    onClose={() => setIsShiftModalOpen(false)}
                    user={user}
                    activeShift={activeUserShift}
                    recentShifts={shifts}
                    onCheckIn={handleCheckInShift}
                    onToggleBreak={handleToggleShiftBreak}
                    onAddAdjustment={handleAddDrawerAdjustment}
                    onCheckOut={handleCheckOutShift}
                  />
                )}
            </>
        )}
        <HelpGuideModal
          isOpen={isHelpOpen}
          onClose={() => setIsHelpOpen(false)}
          userRole={user?.role || null}
        />
        {locationModalElement}
        {guestReservationModalElement}
      </Suspense>

      {/* Guest Offline/Console Provider Notice */}
      {guestNotice && user?.role === 'guest' && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[750] max-w-lg w-[calc(100%-2rem)]">
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/90 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 shadow-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs font-bold">
              <i className="fas fa-circle-info text-amber-600 dark:text-amber-400 shrink-0"></i>
              <span>{guestNotice}</span>
            </div>
            <button
              onClick={clearGuestNotice}
              className="w-7 h-7 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-800/60 flex items-center justify-center shrink-0"
              aria-label="Dismiss notice"
            >
              <i className="fas fa-times text-xs"></i>
            </button>
          </div>
        </div>
      )}

      {/* Toast Notification Alert Banner */}
      {qrNotification && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[800] max-w-sm w-full px-4 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className={`p-4 rounded-2xl shadow-2xl border flex items-center gap-3 ${
            qrNotification.type === 'success' 
              ? 'bg-emerald-500 text-white border-emerald-400' 
              : qrNotification.type === 'warning'
              ? 'bg-amber-500 text-slate-950 border-amber-400'
              : qrNotification.type === 'error' 
              ? 'bg-rose-500 text-white border-rose-450' 
              : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-700'
          }`}>
            <i className={`fas ${
              qrNotification.type === 'success' 
                ? 'fa-circle-check' 
                : qrNotification.type === 'warning' || qrNotification.type === 'error'
                ? 'fa-triangle-exclamation' 
                : 'fa-circle-info'
            } text-lg`}></i>
            <span className="text-[11px] font-black uppercase tracking-wider">{qrNotification.message}</span>
          </div>
        </div>
      )}

      </div>

      {/* Floating Demo Simulator Switcher */}
      <MockTenantSwitcher canShowEntry={canShowDemoSimulator} />
    </div>
  );
};

export default App;
