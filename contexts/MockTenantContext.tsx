import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  AuditLog,
  ActionOutcome,
  Ingredient,
  MenuCategory,
  MenuItem,
  MenuItemStatus,
  Order,
  OrganizationProfile,
  Role,
  Table,
  Task,
  UserProfile,
  UserStatus,
} from '../types';
import {
  ENABLE_MOCK_TENANT_SWITCHER,
  getMockTierEntitlements,
  MOCK_TENANT_STORAGE_KEY,
  MockSubscriptionTier,
  MockTierEntitlements,
  TENANT_STORAGE_KEYS_TO_CLEAR,
  TENANT_STORAGE_PREFIXES_TO_CLEAR,
} from '../lib/mockTenantConfig';
import {
  answerMockAiQuestion,
  buildMockOrgProfile,
  cloneTenantSeed,
  generateMockAiSummary,
  MOCK_TENANT_SEEDS,
  MockAiInsightSummary,
  MockTenantSeed,
} from '../data/mockTenants';

export interface MockAiQaEntry {
  id: string;
  question: string;
  answer: string;
  timestamp: number;
}

interface MockTenantContextValue {
  enabled: boolean;
  isMockModeActive: boolean;
  tenants: MockTenantSeed[];
  activeTenantId: string;
  activeTenant: MockTenantSeed;
  activeRole: Role;
  activeTier: MockSubscriptionTier;
  activeBranch: string;
  entitlements: MockTierEntitlements;
  mockUser: UserProfile | null;
  mockOrgProfile: OrganizationProfile;
  records: MenuItem[];
  categories: MenuCategory[];
  users: UserProfile[];
  tables: Table[];
  ingredients: Ingredient[];
  orders: Order[];
  auditLogs: AuditLog[];
  tasks: Task[];
  aiSummary: MockAiInsightSummary | null;
  aiHistory: MockAiQaEntry[];
  resetCounter: number;
  lastSwitchNotice: string | null;
  enterMockMode: (tenantId?: string, role?: Role) => void;
  exitMockMode: () => void;
  switchTenant: (tenantId: string) => void;
  switchRole: (role: Role) => void;
  switchTier: (tier: MockSubscriptionTier) => void;
  switchBranch: (branch: string) => void;
  resetActiveTenantSeed: () => void;
  addMockRecord: (partial?: Partial<MenuItem>) => { ok: boolean; error?: string };
  updateMockRecord: (item: MenuItem) => boolean;
  deleteMockRecord: (id: string) => boolean;
  saveMockCategory: (cat: { id?: string; name: string; description?: string; sortOrder?: number; icon?: string }) => { ok: boolean; error?: string };
  deleteMockCategory: (id: string) => { ok: boolean; error?: string };
  toggleMockRecordAvailability: (id: string) => void;
  toggleMockRecordGuestVisibility: (id: string) => void;
  inviteMockUser: (name: string, email: string, role: Role) => { ok: boolean; error?: string };
  createMockTable: (table: Omit<Table, 'id'>) => { ok: boolean; error?: string };
  updateMockTable: (table: Table) => boolean;
  deleteMockTable: (id: string) => boolean;
  updateMockOrder: (orderId: string, patch: Partial<Order>) => boolean;
  addMockAuditLog: (action: string, targetType: string, targetId: string, notes?: string) => void;
  askMockAi: (question: string) => void;
  clearAiOutputs: () => void;
  dismissSwitchNotice: () => void;
}

const MockTenantContext = createContext<MockTenantContextValue | undefined>(undefined);

/**
 * Strictly clears all tenant-scoped localStorage/sessionStorage keys so no
 * stale tenantId, role, cart, view, or subscription state can leak across switches.
 */
function purgeTenantBrowserStorage() {
  if (typeof window === 'undefined') return;
  try {
    TENANT_STORAGE_KEYS_TO_CLEAR.forEach((key) => {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    });
    const clearByPrefix = (storage: Storage) => {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && TENANT_STORAGE_PREFIXES_TO_CLEAR.some((p) => k.startsWith(p))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => storage.removeItem(k));
    };
    clearByPrefix(localStorage);
    clearByPrefix(sessionStorage);
  } catch (err) {
    console.warn('[MockTenantMode] Failed to purge tenant storage:', err);
  }
}

function getSeedById(tenantId: string): MockTenantSeed {
  return MOCK_TENANT_SEEDS.find((t) => t.tenantId === tenantId) || MOCK_TENANT_SEEDS[0];
}

export const MockTenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialSeed = useMemo(() => cloneTenantSeed(MOCK_TENANT_SEEDS[0]), []);

  const [isMockModeActive, setIsMockModeActive] = useState(false);
  const [activeTenantId, setActiveTenantId] = useState(initialSeed.tenantId);
  const [activeTier, setActiveTier] = useState<MockSubscriptionTier>(initialSeed.defaultTier);
  const [activeRole, setActiveRole] = useState<Role>(initialSeed.personas[0]?.role || 'owner');
  const [activeBranch, setActiveBranch] = useState<string>(initialSeed.branches[0] || '');
  const [tenantState, setTenantState] = useState<MockTenantSeed>(initialSeed);
  const [aiHistory, setAiHistory] = useState<MockAiQaEntry[]>([]);
  const [resetCounter, setResetCounter] = useState(0);
  const [lastSwitchNotice, setLastSwitchNotice] = useState<string | null>(null);

  const entitlements = useMemo(() => getMockTierEntitlements(activeTier), [activeTier]);

  const loadTenantState = useCallback(
    (tenantId: string, nextRole?: Role, nextTier?: MockSubscriptionTier, notice?: string) => {
      purgeTenantBrowserStorage();
      const freshSeed = cloneTenantSeed(getSeedById(tenantId));
      const resolvedTier = nextTier ?? freshSeed.defaultTier;
      const resolvedRole =
        nextRole && freshSeed.personas.some((p) => p.role === nextRole)
          ? nextRole
          : freshSeed.personas[0]?.role || 'owner';

      setActiveTenantId(freshSeed.tenantId);
      setActiveTier(resolvedTier);
      setActiveRole(resolvedRole);
      setActiveBranch(freshSeed.branches[0] || '');
      setTenantState(freshSeed);
      setAiHistory([]);
      setResetCounter((c) => c + 1);
      setLastSwitchNotice(
        notice || `Simulator switched to ${freshSeed.name} (${resolvedTier.toUpperCase()} · ${String(resolvedRole).toUpperCase()})`
      );
      try {
        sessionStorage.setItem(
          MOCK_TENANT_STORAGE_KEY,
          JSON.stringify({ tenantId: freshSeed.tenantId, role: resolvedRole, tier: resolvedTier })
        );
      } catch {}
    },
    []
  );

  const enterMockMode = useCallback(
    (tenantId?: string, role?: Role) => {
      if (!ENABLE_MOCK_TENANT_SWITCHER) return;
      const targetId = tenantId || activeTenantId || MOCK_TENANT_SEEDS[0].tenantId;
      loadTenantState(targetId, role);
      setIsMockModeActive(true);
    },
    [activeTenantId, loadTenantState]
  );

  const exitMockMode = useCallback(() => {
    purgeTenantBrowserStorage();
    const freshDefault = cloneTenantSeed(MOCK_TENANT_SEEDS[0]);
    setTenantState(freshDefault);
    setActiveTenantId(freshDefault.tenantId);
    setActiveTier(freshDefault.defaultTier);
    setActiveRole(freshDefault.personas[0]?.role || 'owner');
    setActiveBranch(freshDefault.branches[0] || '');
    setAiHistory([]);
    setIsMockModeActive(false);
    setResetCounter((c) => c + 1);
    setLastSwitchNotice('Exited Simulator Mode. Practice data cleared.');
  }, []);

  const switchTenant = useCallback(
    (tenantId: string) => {
      if (!ENABLE_MOCK_TENANT_SWITCHER) return;
      loadTenantState(tenantId);
      if (!isMockModeActive) setIsMockModeActive(true);
    },
    [isMockModeActive, loadTenantState]
  );

  const switchRole = useCallback(
    (role: Role) => {
      if (!ENABLE_MOCK_TENANT_SWITCHER) return;
      purgeTenantBrowserStorage();
      setActiveRole(role);
      setAiHistory([]);
      setResetCounter((c) => c + 1);
      setLastSwitchNotice(`Role switched to ${String(role).toUpperCase()} in ${tenantState.name}.`);
      try {
        sessionStorage.setItem(
          MOCK_TENANT_STORAGE_KEY,
          JSON.stringify({ tenantId: activeTenantId, role, tier: activeTier })
        );
      } catch {}
    },
    [activeTenantId, activeTier, tenantState.name]
  );

  const switchTier = useCallback(
    (tier: MockSubscriptionTier) => {
      if (!ENABLE_MOCK_TENANT_SWITCHER) return;
      purgeTenantBrowserStorage();
      setActiveTier(tier);
      setAiHistory([]);
      if (tier === 'basic' && tenantState.branches.length > 0) {
        setActiveBranch(tenantState.branches[0]);
      }
      setResetCounter((c) => c + 1);
      setLastSwitchNotice(`Subscription tier switched to ${tier.toUpperCase()} on ${tenantState.name}.`);
      try {
        sessionStorage.setItem(
          MOCK_TENANT_STORAGE_KEY,
          JSON.stringify({ tenantId: activeTenantId, role: activeRole, tier })
        );
      } catch {}
    },
    [activeTenantId, activeRole, tenantState.branches, tenantState.name]
  );

  const switchBranch = useCallback(
    (branch: string) => {
      if (!entitlements.allowMultiBranch) return;
      if (!tenantState.branches.includes(branch)) return;
      setActiveBranch(branch);
      setAiHistory([]);
      setLastSwitchNotice(`Active branch set to ${branch}.`);
    },
    [entitlements.allowMultiBranch, tenantState.branches]
  );

  const resetActiveTenantSeed = useCallback(() => {
    loadTenantState(activeTenantId, activeRole, activeTier, `Demo data reset for ${tenantState.name}.`);
  }, [activeRole, activeTenantId, activeTier, loadTenantState, tenantState.name]);

  const mockOrgProfile = useMemo(
    () => buildMockOrgProfile(tenantState, activeTier),
    [tenantState, activeTier]
  );

  const mockUser: UserProfile | null = useMemo(() => {
    if (!isMockModeActive) return null;
    const persona =
      tenantState.personas.find((p) => p.role === activeRole) ||
      tenantState.personas[0];
    return {
      id: persona.uid,
      uid: persona.uid,
      organizationId: tenantState.tenantId,
      branchId: activeBranch || tenantState.branches[0],
      name: persona.name,
      displayName: persona.name,
      email: persona.email,
      phone: persona.phone,
      role: activeRole,
      status: UserStatus.ACTIVE,
      staffCode: `${tenantState.tenantId.slice(7, 9).toUpperCase()}-${String(activeRole).slice(0, 3).toUpperCase()}`,
      sessionId: `MOCK-${activeTenantId}-${activeRole}`,
    };
  }, [activeBranch, activeRole, activeTenantId, isMockModeActive, tenantState]);

  const addMockAuditLog = useCallback(
    (action: string, targetType: string, targetId: string, notes?: string) => {
      setTenantState((prev) => ({
        ...prev,
        auditLogs: [
          {
            id: `mock_aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            userRole: activeRole,
            userIdentifier: mockUser?.staffCode || 'MOCK',
            action,
            targetEntityType: targetType,
            targetEntityId: targetId,
            outcome: ActionOutcome.SUCCESS,
            notes,
          },
          ...prev.auditLogs,
        ],
      }));
    },
    [activeRole, mockUser?.staffCode]
  );

  const addMockRecord = useCallback(
    (partial?: Partial<MenuItem>): { ok: boolean; error?: string } => {
      if (tenantState.records.length >= entitlements.maxRecords) {
        return {
          ok: false,
          error: `Basic plan limit reached (${tenantState.records.length}/${entitlements.maxRecords} records). Upgrade to Pro to add more records.`,
        };
      }
      const nextNum = tenantState.records.length + 1;
      const newItem: MenuItem = {
        id: `${tenantState.tenantId}_rec_${Date.now()}`,
        categoryId: partial?.categoryId || tenantState.categories[0]?.id || 'cat_1',
        name: String(partial?.name || `${tenantState.name} Sample Item #${nextNum}`).trim(),
        description: String(partial?.description || 'Sample menu record created in Demo Simulator Mode.').trim(),
        price:
          partial?.price !== undefined && Number.isFinite(Number(partial.price)) && Number(partial.price) >= 0
            ? Math.round(Number(partial.price) * 100) / 100
            : 12.0,
        image: partial?.image || '',
        status: MenuItemStatus.AVAILABLE,
        available: true,
        visible_to_guest: partial?.visible_to_guest ?? true,
      };
      setTenantState((prev) => ({
        ...prev,
        records: [...prev.records, newItem],
        auditLogs: [
          {
            id: `mock_aud_${Date.now()}`,
            timestamp: Date.now(),
            userRole: activeRole,
            userIdentifier: mockUser?.staffCode || 'MOCK',
            action: 'MENU_ITEM_CREATED',
            targetEntityType: 'MenuItem',
            targetEntityId: newItem.id,
            outcome: ActionOutcome.SUCCESS,
            notes: `Created "${newItem.name}" ($${newItem.price.toFixed(2)}).`,
          },
          ...prev.auditLogs,
        ],
      }));
      return { ok: true };
    },
    [activeRole, entitlements.maxRecords, mockUser?.staffCode, tenantState]
  );

  const updateMockRecord = useCallback(
    (item: MenuItem): boolean => {
      setTenantState((prev) => ({
        ...prev,
        records: prev.records.map((r) => (r.id === item.id ? { ...item } : r)),
      }));
      addMockAuditLog('MENU_ITEM_UPDATED', 'MenuItem', item.id, `Updated "${item.name}".`);
      return true;
    },
    [addMockAuditLog]
  );

  const deleteMockRecord = useCallback(
    (id: string): boolean => {
      const target = tenantState.records.find((r) => r.id === id);
      if (!target) return false;
      setTenantState((prev) => ({
        ...prev,
        records: prev.records.filter((r) => r.id !== id),
      }));
      addMockAuditLog('MENU_ITEM_DELETED', 'MenuItem', id, `Deleted "${target.name}".`);
      return true;
    },
    [addMockAuditLog, tenantState.records]
  );

  const saveMockCategory = useCallback(
    (cat: { id?: string; name: string; description?: string; sortOrder?: number; icon?: string }): { ok: boolean; error?: string } => {
      const trimmedName = String(cat.name || '').trim();
      if (!trimmedName) return { ok: false, error: 'Category name is required.' };
      const sortOrder = Number.isFinite(Number(cat.sortOrder)) ? Math.round(Number(cat.sortOrder)) : tenantState.categories.length + 1;
      const icon = String(cat.icon || 'fa-utensils').trim() || 'fa-utensils';
      const description = String(cat.description || '').trim();

      if (cat.id) {
        setTenantState((prev) => ({
          ...prev,
          categories: prev.categories
            .map((c) => (c.id === cat.id ? { ...c, name: trimmedName, description, sortOrder, icon } : c))
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
        }));
        addMockAuditLog('CATEGORY_UPDATED', 'Category', cat.id, `Updated category "${trimmedName}".`);
        return { ok: true };
      }

      const newId = `${tenantState.tenantId}_cat_${Date.now()}`;
      const nextCat: MenuCategory = {
        id: newId,
        name: trimmedName,
        description,
        sortOrder,
        icon,
        status: 'ACTIVE',
      };
      setTenantState((prev) => ({
        ...prev,
        categories: [...prev.categories, nextCat].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      }));
      addMockAuditLog('CATEGORY_CREATED', 'Category', newId, `Created category "${trimmedName}".`);
      return { ok: true };
    },
    [addMockAuditLog, tenantState.categories.length, tenantState.tenantId]
  );

  const deleteMockCategory = useCallback(
    (id: string): { ok: boolean; error?: string } => {
      if (tenantState.categories.length <= 1) {
        return { ok: false, error: 'At least one category must remain in the catalogue.' };
      }
      const target = tenantState.categories.find((c) => c.id === id);
      if (!target) return { ok: false, error: 'Category not found.' };
      setTenantState((prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== id),
      }));
      addMockAuditLog('CATEGORY_DELETED', 'Category', id, `Deleted category "${target.name}".`);
      return { ok: true };
    },
    [addMockAuditLog, tenantState.categories]
  );

  const toggleMockRecordAvailability = useCallback(
    (id: string) => {
      setTenantState((prev) => ({
        ...prev,
        records: prev.records.map((r) =>
          r.id === id
            ? {
                ...r,
                status:
                  r.status === MenuItemStatus.AVAILABLE
                    ? MenuItemStatus.UNAVAILABLE
                    : MenuItemStatus.AVAILABLE,
                available: r.status !== MenuItemStatus.AVAILABLE,
              }
            : r
        ),
      }));
    },
    []
  );

  const toggleMockRecordGuestVisibility = useCallback((id: string) => {
    setTenantState((prev) => ({
      ...prev,
      records: prev.records.map((r) =>
        r.id === id ? { ...r, visible_to_guest: !r.visible_to_guest } : r
      ),
    }));
  }, []);

  const inviteMockUser = useCallback(
    (name: string, email: string, role: Role): { ok: boolean; error?: string } => {
      const activeUserCount = tenantState.users.filter((u) => !u.archived).length;
      if (activeUserCount >= entitlements.maxUsers) {
        return {
          ok: false,
          error: `Basic plan limit reached (${activeUserCount}/${entitlements.maxUsers} users). Upgrade to Pro to invite more team members.`,
        };
      }
      const trimmedName = name.trim();
      const trimmedEmail = email.trim();
      if (!trimmedName || !trimmedEmail) {
        return { ok: false, error: 'Name and email are required to invite a user.' };
      }
      const newUser: UserProfile = {
        id: `${tenantState.tenantId}_usr_${Date.now()}`,
        uid: `${tenantState.tenantId}_usr_${Date.now()}`,
        organizationId: tenantState.tenantId,
        name: trimmedName,
        displayName: trimmedName,
        email: trimmedEmail,
        phone: '+251900000000',
        role,
        status: UserStatus.ACTIVE,
        position: String(role).toUpperCase(),
        department: 'Operations',
        dutyStation: activeBranch || tenantState.branches[0],
        staffCode: `USR-${activeUserCount + 1}`,
        hasLoginAccount: true,
      };
      setTenantState((prev) => ({
        ...prev,
        users: [...prev.users, newUser],
        auditLogs: [
          {
            id: `mock_aud_${Date.now()}`,
            timestamp: Date.now(),
            userRole: activeRole,
            userIdentifier: mockUser?.staffCode || 'MOCK',
            action: 'USER_INVITED',
            targetEntityType: 'User',
            targetEntityId: newUser.uid || '',
            outcome: ActionOutcome.SUCCESS,
            notes: `Invited ${trimmedName} (${trimmedEmail}) as ${role}.`,
          },
          ...prev.auditLogs,
        ],
      }));
      return { ok: true };
    },
    [activeBranch, activeRole, entitlements.maxUsers, mockUser?.staffCode, tenantState]
  );

  const createMockTable = useCallback(
    (table: Omit<Table, 'id'>): { ok: boolean; error?: string } => {
      const normalizedNumber = String(table.number || '').trim();
      if (!normalizedNumber) return { ok: false, error: 'Table number or label is required.' };
      if (tenantState.tables.some((t) => t.number.trim().toLowerCase() === normalizedNumber.toLowerCase())) {
        return { ok: false, error: `Table "${normalizedNumber}" already exists.` };
      }
      const newTable: Table = {
        ...table,
        id: `${tenantState.tenantId}_tbl_${Date.now()}`,
        number: normalizedNumber,
      };
      setTenantState((prev) => ({
        ...prev,
        tables: [...prev.tables, newTable].sort((a, b) => a.number.localeCompare(b.number)),
      }));
      addMockAuditLog('TABLE_CREATED', 'Table', newTable.id, `Created Table ${normalizedNumber}.`);
      return { ok: true };
    },
    [addMockAuditLog, tenantState.tables, tenantState.tenantId]
  );

  const updateMockTable = useCallback((table: Table): boolean => {
    setTenantState((prev) => ({
      ...prev,
      tables: prev.tables.map((t) => (t.id === table.id ? { ...table } : t)),
    }));
    addMockAuditLog('TABLE_UPDATED', 'Table', table.id, `Updated Table ${table.number}.`);
    return true;
  }, [addMockAuditLog]);

  const deleteMockTable = useCallback(
    (id: string): boolean => {
      const target = tenantState.tables.find((t) => t.id === id);
      if (!target) return false;
      setTenantState((prev) => ({
        ...prev,
        tables: prev.tables.filter((t) => t.id !== id),
      }));
      addMockAuditLog('TABLE_DELETED', 'Table', id, `Deleted Table ${target.number}.`);
      return true;
    },
    [addMockAuditLog, tenantState.tables]
  );

  const updateMockOrder = useCallback((orderId: string, patch: Partial<Order>): boolean => {
    let found = false;
    setTenantState((prev) => ({
      ...prev,
      orders: prev.orders.map((order) => {
        if (order.id !== orderId) return order;
        found = true;
        return { ...order, ...patch, updatedAt: Date.now() };
      }),
    }));
    return found;
  }, []);

  const aiSummary = useMemo(() => {
    if (!isMockModeActive || !entitlements.allowAiAnalytics) return null;
    return generateMockAiSummary(
      tenantState.name,
      tenantState.tenantId,
      tenantState.records,
      tenantState.orders,
      tenantState.ingredients
    );
  }, [entitlements.allowAiAnalytics, isMockModeActive, tenantState]);

  const askMockAi = useCallback(
    (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || !entitlements.allowAiAnalytics) return;
      const answer = answerMockAiQuestion(
        trimmed,
        tenantState.name,
        tenantState.records,
        tenantState.orders,
        tenantState.ingredients
      );
      setAiHistory((prev) => [
        { id: `qa_${Date.now()}`, question: trimmed, answer, timestamp: Date.now() },
        ...prev.slice(0, 9),
      ]);
    },
    [entitlements.allowAiAnalytics, tenantState]
  );

  const clearAiOutputs = useCallback(() => {
    setAiHistory([]);
  }, []);

  const dismissSwitchNotice = useCallback(() => {
    setLastSwitchNotice(null);
  }, []);

  const value: MockTenantContextValue = {
    enabled: ENABLE_MOCK_TENANT_SWITCHER,
    isMockModeActive: ENABLE_MOCK_TENANT_SWITCHER && isMockModeActive,
    tenants: MOCK_TENANT_SEEDS,
    activeTenantId,
    activeTenant: tenantState,
    activeRole,
    activeTier,
    activeBranch,
    entitlements,
    mockUser,
    mockOrgProfile,
    records: tenantState.records,
    categories: tenantState.categories,
    users: tenantState.users,
    tables: tenantState.tables,
    ingredients: tenantState.ingredients,
    orders: tenantState.orders,
    auditLogs: tenantState.auditLogs,
    tasks: tenantState.tasks,
    aiSummary,
    aiHistory,
    resetCounter,
    lastSwitchNotice,
    enterMockMode,
    exitMockMode,
    switchTenant,
    switchRole,
    switchTier,
    switchBranch,
    resetActiveTenantSeed,
    addMockRecord,
    updateMockRecord,
    deleteMockRecord,
    saveMockCategory,
    deleteMockCategory,
    toggleMockRecordAvailability,
    toggleMockRecordGuestVisibility,
    inviteMockUser,
    createMockTable,
    updateMockTable,
    deleteMockTable,
    updateMockOrder,
    addMockAuditLog,
    askMockAi,
    clearAiOutputs,
    dismissSwitchNotice,
  };

  return <MockTenantContext.Provider value={value}>{children}</MockTenantContext.Provider>;
};

export function useMockTenant() {
  const ctx = useContext(MockTenantContext);
  if (!ctx) {
    throw new Error('useMockTenant must be used within a MockTenantProvider');
  }
  return ctx;
}
