import React, { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react';
import { auth, db, functions } from '../lib/firebase';
import { onIdTokenChanged, User as FirebaseUser } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { doc as firestoreDoc, getDoc as firestoreGetDoc, onSnapshot as firestoreOnSnapshot } from 'firebase/firestore';
import { firestore } from '../services/firestoreService';
import {
  clearGuestPersona,
  completeGoogleRedirectSignIn,
  getGuestPersona,
  GuestPersona,
  isGoogleSignInInProgress,
  sanitizeOrganizationId,
  saveGuestPersona,
  signInAsGuest
} from '../services/authService';
import { UserProfile, Role, UserStatus } from '../types';
import { logoutUser } from '../utils/auth';

export const ACTIVE_ORG_STORAGE_KEY = 'irsw_active_org_id';

export interface MembershipOption {
  organizationId: string;
  role: Role;
  displayName?: string;
}

const getStoredActiveOrgId = (): string | null => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const val = window.sessionStorage.getItem(ACTIVE_ORG_STORAGE_KEY);
      return val && val.trim() ? val.trim() : null;
    }
  } catch {}
  return null;
};

const setStoredActiveOrgId = (orgId: string): void => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(ACTIVE_ORG_STORAGE_KEY, orgId);
    }
  } catch {}
};

export const clearStoredActiveOrgId = (): void => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);
    }
  } catch {}
};

interface AuthError {
  type: 'auth' | 'profile' | 'organization' | 'role';
  code?: string;
  message: string;
  email?: string | null;
  uid?: string | null;
  displayName?: string | null;
}

interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  authError: AuthError | null;
  guestNotice: string | null;
  availableMemberships: MembershipOption[];
  activeOrganizationId: string | null;
  isSwitchingOrg: boolean;
  switchOrganization: (targetOrgId: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  updateUser: (data: Partial<UserProfile>) => void;
  retryInit: () => Promise<void>;
  refreshToken: (force?: boolean) => Promise<void>;
  bootstrapSystemAdmin: (organizationName?: string, displayName?: string) => Promise<void>;
  enterFallbackGuest: (persona: GuestPersona, notice?: string) => void;
  clearGuestNotice: () => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

const buildGuestProfile = (uid: string, persona: GuestPersona, sessionPrefix: string = 'GST'): UserProfile => ({
  uid,
  name: persona.name,
  displayName: persona.name,
  phone: '',
  role: 'guest',
  status: UserStatus.ACTIVE,
  guestAvatar: persona.avatar,
  guestColor: persona.color,
  organizationId: sanitizeOrganizationId(persona.organizationId),
  sessionId: `${sessionPrefix}-${uid.slice(0, 8).toUpperCase()}`
});

const extractBranchAssignment = (
  staffData: any
): { branchId?: string; assignedBranchIds?: string[] } => {
  const rawBranch = typeof staffData?.branchId === 'string' ? staffData.branchId.trim() : '';
  const hasAssignedList = Array.isArray(staffData?.assignedBranchIds);
  const normalizedAssigned = hasAssignedList
    ? Array.from(
        new Set<string>(
          staffData.assignedBranchIds
            .map((b: unknown) => (typeof b === 'string' ? b.trim() : ''))
            .filter(Boolean)
        )
      )
    : undefined;
  const branchId = rawBranch || (normalizedAssigned && normalizedAssigned.length > 0 ? normalizedAssigned[0] : undefined);
  return {
    branchId,
    assignedBranchIds: normalizedAssigned,
  };
};

const areStringArraysEqual = (a?: string[], b?: string[]): boolean => {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  if (a.length !== b.length) return false;
  return a.every((v, idx) => v === b[idx]);
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<AuthError | null>(null);
  const [guestNotice, setGuestNotice] = useState<string | null>(null);
  const [fireUser, setFireUser] = useState<FirebaseUser | null>(null);
  const [availableMemberships, setAvailableMemberships] = useState<MembershipOption[]>([]);
  const [isSwitchingOrg, setIsSwitchingOrg] = useState(false);
  const userRef = useRef<UserProfile | null>(null);
  const availableMembershipsRef = useRef<MembershipOption[]>([]);
  const isGlobalSystemAdminRef = useRef(false);
  const hasLiveFirestoreRoleRef = useRef(false);
  const switchingOrgRef = useRef(false);
  const qrAutoSignInAttemptedRef = useRef(false);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    availableMembershipsRef.current = availableMemberships;
  }, [availableMemberships]);

  const enterFallbackGuest = useCallback((persona: GuestPersona, notice?: string) => {
    saveGuestPersona(persona);
    const guestUser = buildGuestProfile('guest_user', persona, 'GST-LOCAL');
    userRef.current = guestUser;
    setUser(guestUser);
    setAuthError(null);
    setGuestNotice(notice || null);
    setLoading(false);
  }, []);

  const clearGuestNotice = useCallback(() => {
    setGuestNotice(null);
  }, []);

  const initUser = async (firebaseUser: FirebaseUser) => {
    try {
      setAuthError(null);

      // Anonymous guests do not have /users/{uid} or /staff/{uid} records
      if (firebaseUser.isAnonymous) {
        const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
        const storedPersona = getGuestPersona();
        const urlGuest = (urlParams.get('guest') || '').trim().slice(0, 50);
        const urlOrg = urlParams.get('org');
        const resolvedPersona: GuestPersona = {
          name: urlGuest || storedPersona?.name || 'Guest Client',
          avatar: storedPersona?.avatar || 'fa-cat',
          color: storedPersona?.color || 'bg-indigo-500',
          organizationId: sanitizeOrganizationId(urlOrg || storedPersona?.organizationId || 'org_main'),
        };
        saveGuestPersona(resolvedPersona);
        const guestSessionUser = buildGuestProfile(firebaseUser.uid, resolvedPersona, 'GST');
        availableMembershipsRef.current = [];
        setAvailableMemberships([]);
        isGlobalSystemAdminRef.current = false;
        hasLiveFirestoreRoleRef.current = false;
        userRef.current = guestSessionUser;
        setUser(guestSessionUser);
        setGuestNotice(null);
        return;
      }

      console.log('Firebase UID:', firebaseUser.uid);

      const tokenResult = await firebaseUser.getIdTokenResult(true);
      const claimRole = tokenResult.claims.role ? (String(tokenResult.claims.role).trim().toLowerCase() as Role) : null;
      const claimOrgId = ((tokenResult.claims.organizationId || tokenResult.claims.orgId) as string) || null;

      let userDocData: any = null;
      let userDocError: any = null;
      try {
        userDocData = await firestore.users.getById(firebaseUser.uid);
      } catch (uErr: any) {
        userDocError = uErr;
        console.error('[Auth Context] Reading /users/{uid} failed:', uErr);
      }

      if (!userDocData && !(claimRole && claimOrgId)) {
        // Also check whether the user has an active membership even if /users/{uid} is missing
        let fallbackMembership: any = null;
        try {
          const ms = await firestore.memberships.executeQuery({
            where: [
              { field: 'userId', operator: '==', value: firebaseUser.uid }
            ]
          });
          fallbackMembership = (ms || []).find((m: any) => {
            const st = m?.status;
            return st == null || String(st).trim().toUpperCase() === 'ACTIVE';
          }) || null;
        } catch (mErr: any) {
          console.warn('[Auth Context] Fallback membership lookup failed:', mErr);
        }

        if (!fallbackMembership) {
          setUser(null);
          const errDetail = userDocError
            ? ` (Firestore read error: ${userDocError?.code || ''} ${userDocError?.message || userDocError})`
            : '';
          setAuthError({
            type: 'profile',
            code: userDocError?.code || 'PROFILE_MISSING',
            message: `No active staff profile found at /users/${firebaseUser.uid}, no custom role claim, and no active membership for this account.${errDetail}`,
            email: firebaseUser.email,
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName
          });
          setLoading(false);
          return;
        }

        userDocData = {
          id: firebaseUser.uid,
          email: firebaseUser.email,
          displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
          role: fallbackMembership.role,
          organizationId: fallbackMembership.organizationId,
          status: fallbackMembership.status || UserStatus.ACTIVE,
        };
      } else if (!userDocData && claimRole && claimOrgId) {
        userDocData = {
          id: firebaseUser.uid,
          email: firebaseUser.email,
          displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
          role: claimRole,
          organizationId: claimOrgId,
          status: UserStatus.ACTIVE,
        };
      }

      const data = userDocData as any;
      const actualUserId = data.id || firebaseUser.uid;

      let name = data.name || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User';
      let displayName = data.displayName || name;
      const defaultOrganizationId = data.defaultOrganizationId || null;
      let phone = data.phone || '';
      let photoFileName = data.photoFileName || '';
      let staffCode: string | undefined = undefined;
      let branchId: string | undefined = undefined;
      let assignedBranchIds: string[] | undefined = undefined;
      let status: UserStatus = (data.status as UserStatus) || UserStatus.ACTIVE;

      const isGlobalSystemAdmin =
        (data.globalRole && ['system_admin', 'super_admin'].includes(String(data.globalRole).toLowerCase())) ||
        (data.role && ['system_admin', 'super_admin'].includes(String(data.role).toLowerCase())) ||
        claimRole === 'system_admin' ||
        String(claimRole || '').toLowerCase() === 'super_admin';

      isGlobalSystemAdminRef.current = Boolean(isGlobalSystemAdmin);

      let role: Role | null = isGlobalSystemAdmin
        ? 'system_admin'
        : claimRole || (data.role ? (String(data.role).toLowerCase() as Role) : null);

      let organizationId: string | null =
        claimOrgId || data.organizationId || defaultOrganizationId || null;

      // Query authenticated user's own ACTIVE memberships (allowed by firestore.rules)
      let loadedMemberships: MembershipOption[] = [];
      try {
        const memberships = await firestore.memberships.executeQuery({
          where: [
            { field: 'userId', operator: '==', value: actualUserId }
          ]
        });

        const byOrg = new Map<string, MembershipOption>();
        for (const docItem of memberships as any[]) {
          const st = docItem?.status;
          if (st != null && String(st).trim().toUpperCase() !== 'ACTIVE') continue;
          const mOrgId = typeof docItem?.organizationId === 'string' ? docItem.organizationId.trim() : '';
          if (!mOrgId || byOrg.has(mOrgId)) continue;
          const mRole = (docItem?.role ? String(docItem.role).trim().toLowerCase() : (role || 'viewer')) as Role;
          byOrg.set(mOrgId, {
            organizationId: mOrgId,
            role: isGlobalSystemAdmin ? 'system_admin' : mRole,
          });
        }
        loadedMemberships = Array.from(byOrg.values());
      } catch (err) {
        console.warn('Membership query failed:', err);
      }

      // Verify which active memberships can actually read their org document (avoiding handleFirestoreError console.error spam)
      // and prefer an accessible org over a stale/case-mismatched orgId (e.g. demo-Id vs Lumina).
      if (loadedMemberships.length >= 1 && db) {
        const activeDb = db;
        const probeTargets =
          loadedMemberships.length >= 2 ||
          (organizationId && loadedMemberships[0].organizationId !== organizationId);

        if (probeTargets) {
          const enriched = await Promise.all(
            loadedMemberships.map(async (m) => {
              try {
                const orgSnap = await firestoreGetDoc(firestoreDoc(activeDb, 'organizations', m.organizationId));
                const orgName = orgSnap.exists() ? (orgSnap.data() as any)?.name : undefined;
                return {
                  option: {
                    ...m,
                    displayName: typeof orgName === 'string' && orgName.trim() ? orgName.trim() : m.organizationId,
                  },
                  accessible: true,
                };
              } catch (orgErr: any) {
                console.warn(
                  `[Auth Context] Skipping inaccessible organization "${m.organizationId}" (expected active membership doc memberships/${m.organizationId}_${actualUserId}):`,
                  orgErr?.code || orgErr?.message || orgErr
                );
                return {
                  option: { ...m, displayName: m.organizationId },
                  accessible: false,
                };
              }
            })
          );

          const accessibleOptions = enriched.filter((e) => e.accessible).map((e) => e.option);
          const allOptions = enriched.map((e) => e.option);
          loadedMemberships = accessibleOptions.length > 0 ? accessibleOptions : allOptions;

          if (accessibleOptions.length > 0) {
            const storedOrgId = getStoredActiveOrgId();
            const chosen =
              (storedOrgId ? accessibleOptions.find((m) => m.organizationId === storedOrgId) : undefined) ||
              (organizationId ? accessibleOptions.find((m) => m.organizationId === organizationId) : undefined) ||
              (defaultOrganizationId ? accessibleOptions.find((m) => m.organizationId === defaultOrganizationId) : undefined) ||
              accessibleOptions[0];

            organizationId = chosen.organizationId;
            if (!isGlobalSystemAdmin) {
              role = chosen.role || role;
            }
            setStoredActiveOrgId(chosen.organizationId);
          } else {
            console.warn(
              `[Auth Context] No accessible organization doc found for uid=${actualUserId}. ` +
              `Verify Firestore Rules are published and memberships/{orgId}_${actualUserId} has role in [owner, tenant_admin, manager, supervisor, cashier, waiter, kitchen] and status="ACTIVE".`,
              loadedMemberships.map((m) => ({ organizationId: m.organizationId, role: m.role }))
            );
            if (loadedMemberships.length >= 2) {
              const storedOrgId = getStoredActiveOrgId();
              const defaultMatch =
                (storedOrgId ? loadedMemberships.find((m) => m.organizationId === storedOrgId) : undefined) ||
                (organizationId ? loadedMemberships.find((m) => m.organizationId === organizationId) : undefined) ||
                (defaultOrganizationId ? loadedMemberships.find((m) => m.organizationId === defaultOrganizationId) : undefined) ||
                loadedMemberships[0];
              organizationId = defaultMatch.organizationId;
              if (!role) role = defaultMatch.role;
            }
          }
        } else if (!role || !organizationId) {
          const activeMembership = loadedMemberships[0];
          organizationId = organizationId || activeMembership.organizationId;
          if (!role) role = activeMembership.role;
        }
      }

      availableMembershipsRef.current = loadedMemberships;
      setAvailableMemberships(loadedMemberships);

      // Allow system_admin users without a tenant claim to access the default org workspace
      if (isGlobalSystemAdmin && !organizationId) {
        organizationId = 'org_main';
      }

      // Always verify authoritative tenant staff record (role & live status) even when claims exist
      if (organizationId) {
        try {
          const staffDocSnap = await firestore.staff.getById(organizationId, actualUserId);
          if (staffDocSnap) {
            const staffData = staffDocSnap as any;
            if (!isGlobalSystemAdmin && staffData.role) {
              role = String(staffData.role).toLowerCase() as Role;
            }
            if (staffData.status) {
              status = staffData.status as UserStatus;
            }
            name = staffData.displayName || [staffData.firstName, staffData.lastName].filter(Boolean).join(' ') || name;
            displayName = staffData.displayName || name;
            phone = staffData.phone || phone;
            photoFileName = staffData.avatarUrl || photoFileName;
            staffCode = staffData.staffCode;
            const branchInfo = extractBranchAssignment(staffData);
            branchId = branchInfo.branchId;
            assignedBranchIds = branchInfo.assignedBranchIds;
          }
        } catch (e) {
          console.warn('Failed to fetch tenant staff document', e);
        }
      }

      const normalizedRole = role ? (String(role).toLowerCase() as Role) : null;

      if (!normalizedRole || !organizationId) {
        setUser(null);
        setAuthError({ type: 'role', message: 'No active roles assigned. Application access denied. Please contact an administrator.' });
        setLoading(false);
        return;
      }

      if (String(status).toUpperCase() !== UserStatus.ACTIVE) {
        setUser(null);
        setAuthError({
          type: 'role',
          message:
            status === UserStatus.PENDING_APPROVAL
              ? 'Your account is pending administrator approval.'
              : 'Your account is suspended or inactive. Please contact an administrator.'
        });
        setLoading(false);
        return;
      }

      const sessionUser: UserProfile = {
        uid: firebaseUser.uid,
        email: firebaseUser.email || undefined,
        displayName,
        organizationId,
        branchId,
        assignedBranchIds,
        role: normalizedRole,
        name,
        phone,
        photoFileName,
        staffCode,
        status,
        sessionId: `SEC-${Date.now()}`
      };

      hasLiveFirestoreRoleRef.current = loadedMemberships.length > 0 || Boolean(userDocData && !userDocError);
      userRef.current = sessionUser;
      setUser(sessionUser);
      setGuestNotice(null);
    } catch (error: any) {
      console.error("Error loading user profile:", error);
      const code = String(error?.code || '');
      const detail = error?.message || String(error);
      setAuthError({
        type: 'profile',
        code: code || undefined,
        message: code
          ? `Profile hydration failed [${code}]: ${detail}`
          : `Profile hydration failed: ${detail}`,
        email: firebaseUser?.email || null,
        uid: firebaseUser?.uid || null,
        displayName: firebaseUser?.displayName || null
      });
      hasLiveFirestoreRoleRef.current = false;
      userRef.current = null;
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const refreshToken = async (force: boolean = true, targetFirebaseUser?: FirebaseUser | null) => {
    const activeFirebaseUser = targetFirebaseUser || fireUser || auth?.currentUser;
    if (!activeFirebaseUser || activeFirebaseUser.isAnonymous) return;
    try {
      const tokenResult = await activeFirebaseUser.getIdTokenResult(force);
      const refreshedRole = tokenResult.claims.role ? (String(tokenResult.claims.role).trim().toLowerCase() as Role) : null;
      const refreshedOrgId = ((tokenResult.claims.organizationId || tokenResult.claims.orgId) as string) || null;

      if (refreshedRole && refreshedOrgId) {
        setUser(prev => {
          if (!prev) return prev;
          // Never overwrite a live Firestore staff/membership role with a potentially stale token claim
          if (hasLiveFirestoreRoleRef.current) {
            return prev;
          }
          // Preserve a validated multi-org switch across silent token refreshes
          const activeMemberships = availableMembershipsRef.current;
          const storedOrgId = getStoredActiveOrgId();
          const hasSwitchedSelection =
            activeMemberships.length >= 1 &&
            Boolean(prev.organizationId) &&
            activeMemberships.some((m) => m.organizationId === prev.organizationId) &&
            (!storedOrgId || prev.organizationId === storedOrgId);

          if (hasSwitchedSelection) {
            return prev;
          }

          const next = {
            ...prev,
            role: prev.role === 'system_admin' ? 'system_admin' : refreshedRole,
            organizationId: refreshedOrgId
          };
          userRef.current = next;
          return next;
        });
      }
    } catch (err) {
      console.warn('[Auth Context] Silent token refresh warning:', err);
    }
  };

  // Monitor token expiration and refresh automatically in background
  useEffect(() => {
    if (!fireUser || fireUser.isAnonymous) return;

    const checkAndRefreshToken = async () => {
      try {
        const tokenResult = await fireUser.getIdTokenResult(false);
        const expirationTimeMs = new Date(tokenResult.expirationTime).getTime();
        const timeRemainingMs = expirationTimeMs - Date.now();

        // Force refresh if token expires in less than 10 minutes (600,000 ms)
        if (timeRemainingMs < 10 * 60 * 1000) {
          console.info(`[Auth Context] Auth token expiring in ${Math.round(timeRemainingMs / 1000)}s. Performing proactive silent refresh.`);
          await refreshToken(true);
        }
      } catch (err) {
        console.warn('[Auth Context] Error inspecting auth token expiration:', err);
      }
    };

    checkAndRefreshToken();

    // Check expiration every 5 minutes
    const intervalId = setInterval(checkAndRefreshToken, 5 * 60 * 1000);

    // Re-check token when tab regains focus
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        console.info('[Auth Context] Application tab re-focused. Validating auth token freshness.');
        checkAndRefreshToken();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fireUser]);

  // Live role & status sync against Firestore (staff/{uid} with fallback to memberships/{orgId}_{uid})
  useEffect(() => {
    if (!db || !fireUser || fireUser.isAnonymous) return;
    const activeUid = fireUser.uid;
    const activeOrgId = user?.organizationId?.trim() || '';
    if (!activeOrgId || !user || user.uid !== activeUid || user.role === 'guest') return;

    const activeDb = db;
    let unsubscribeMembership: (() => void) | null = null;
    let isDisposed = false;

    const revokeSessionForStatus = (statusVal: string) => {
      if (isDisposed) return;
      const normalizedStatus = String(statusVal).trim().toUpperCase();
      hasLiveFirestoreRoleRef.current = false;
      userRef.current = null;
      setUser(null);
      setAuthError({
        type: 'role',
        message:
          normalizedStatus === UserStatus.PENDING_APPROVAL
            ? 'Your account is pending administrator approval.'
            : 'Your account is suspended or inactive. Please contact an administrator.',
      });
    };

    const syncRoleInMembershipsList = (orgId: string, nextRole: Role) => {
      setAvailableMemberships((prev) => {
        let changed = false;
        const updated = prev.map((m) => {
          if (m.organizationId === orgId && m.role !== nextRole) {
            changed = true;
            return { ...m, role: nextRole };
          }
          return m;
        });
        if (!changed) return prev;
        availableMembershipsRef.current = updated;
        return updated;
      });
    };

    const attachMembershipFallback = () => {
      if (unsubscribeMembership || isDisposed) return;
      const membershipRef = firestoreDoc(activeDb, 'memberships', `${activeOrgId}_${activeUid}`);
      unsubscribeMembership = firestoreOnSnapshot(
        membershipRef,
        (memSnap) => {
          if (isDisposed || !memSnap.exists()) return;
          const memData = memSnap.data() as any;
          hasLiveFirestoreRoleRef.current = true;
          if (memData?.status != null && String(memData.status).trim().toUpperCase() !== UserStatus.ACTIVE) {
            revokeSessionForStatus(String(memData.status));
            return;
          }
          const nextRole =
            !isGlobalSystemAdminRef.current && memData?.role
              ? (String(memData.role).trim().toLowerCase() as Role)
              : null;
          if (nextRole) {
            syncRoleInMembershipsList(activeOrgId, nextRole);
            setUser((prev) => {
              if (!prev || prev.uid !== activeUid || prev.organizationId !== activeOrgId) return prev;
              if (prev.role === nextRole) return prev;
              const next = { ...prev, role: nextRole };
              userRef.current = next;
              return next;
            });
          }
        },
        (memErr) => {
          console.warn('[Auth Context] Live membership sync warning:', memErr?.message || memErr);
        }
      );
    };

    const staffRef = firestoreDoc(activeDb, 'organizations', activeOrgId, 'staff', activeUid);
    const unsubscribeStaff = firestoreOnSnapshot(
      staffRef,
      (staffSnap) => {
        if (isDisposed) return;
        if (!staffSnap.exists()) {
          attachMembershipFallback();
          return;
        }
        if (unsubscribeMembership) {
          unsubscribeMembership();
          unsubscribeMembership = null;
        }
        const staffData = staffSnap.data() as any;
        hasLiveFirestoreRoleRef.current = true;
        if (staffData?.status != null && String(staffData.status).trim().toUpperCase() !== UserStatus.ACTIVE) {
          revokeSessionForStatus(String(staffData.status));
          return;
        }
        const nextRole =
          !isGlobalSystemAdminRef.current && staffData?.role
            ? (String(staffData.role).trim().toLowerCase() as Role)
            : null;
        if (nextRole) {
          syncRoleInMembershipsList(activeOrgId, nextRole);
        }
        setUser((prev) => {
          if (!prev || prev.uid !== activeUid || prev.organizationId !== activeOrgId) return prev;
          const resolvedRole = nextRole || prev.role;
          const resolvedStatus = (staffData?.status as UserStatus) || prev.status;
          const resolvedName =
            staffData?.displayName ||
            [staffData?.firstName, staffData?.lastName].filter(Boolean).join(' ') ||
            prev.name;
          const resolvedDisplayName = staffData?.displayName || resolvedName;
          const resolvedPhone = staffData?.phone || prev.phone;
          const resolvedPhoto = staffData?.avatarUrl || prev.photoFileName;
          const resolvedStaffCode = staffData?.staffCode ?? prev.staffCode;
          const branchInfo = extractBranchAssignment(staffData);
          const resolvedBranchId = branchInfo.branchId;
          const resolvedAssignedBranchIds = branchInfo.assignedBranchIds;

          if (
            prev.role === resolvedRole &&
            prev.status === resolvedStatus &&
            prev.name === resolvedName &&
            prev.displayName === resolvedDisplayName &&
            prev.phone === resolvedPhone &&
            prev.photoFileName === resolvedPhoto &&
            prev.staffCode === resolvedStaffCode &&
            prev.branchId === resolvedBranchId &&
            areStringArraysEqual(prev.assignedBranchIds, resolvedAssignedBranchIds)
          ) {
            return prev;
          }

          const next: UserProfile = {
            ...prev,
            role: resolvedRole,
            status: resolvedStatus,
            name: resolvedName,
            displayName: resolvedDisplayName,
            phone: resolvedPhone,
            photoFileName: resolvedPhoto,
            staffCode: resolvedStaffCode,
            branchId: resolvedBranchId,
            assignedBranchIds: resolvedAssignedBranchIds,
          };
          userRef.current = next;
          return next;
        });
      },
      (staffErr) => {
        console.warn('[Auth Context] Live staff sync warning, falling back to membership:', staffErr?.message || staffErr);
        attachMembershipFallback();
      }
    );

    return () => {
      isDisposed = true;
      unsubscribeStaff();
      if (unsubscribeMembership) {
        unsubscribeMembership();
        unsubscribeMembership = null;
      }
    };
  }, [fireUser, user?.uid, user?.organizationId]);

  useEffect(() => {
    if (!auth || !db) {
      setLoading(false);
      return;
    }

    // Surface any Google signInWithRedirect failure returned on reload
    void completeGoogleRedirectSignIn().catch((redirectErr: any) => {
      console.error('[Auth Context] Google redirect sign-in error:', redirectErr);
      setAuthError({
        type: 'auth',
        code: redirectErr?.code || 'auth/redirect-failed',
        message: redirectErr?.message || 'Google redirect sign-in failed.',
      });
      setLoading(false);
    });

    const unsubscribe = onIdTokenChanged(auth, async (firebaseUser: FirebaseUser | null) => {
      setFireUser(firebaseUser);
      if (firebaseUser) {
        // Avoid full reload screen if session is already active for the same UID
        if (userRef.current && userRef.current.uid === firebaseUser.uid) {
          if (firebaseUser.isAnonymous) {
            const storedPersona = getGuestPersona();
            if (storedPersona) {
              const updatedGuest = buildGuestProfile(firebaseUser.uid, storedPersona, 'GST');
              userRef.current = updatedGuest;
              setUser(updatedGuest);
            }
          } else {
            console.info('[Auth Context] ID token changed for active session. Updating token claims silently.');
            await refreshToken(false, firebaseUser);
          }
        } else {
          setLoading(true);
          await initUser(firebaseUser);
        }
      } else {
        // Do not auto-re-enter anonymous guest session while a staff Google/email sign-in is replacing it
        if (isGoogleSignInInProgress()) {
          userRef.current = null;
          setUser(null);
          return;
        }
        const urlParams = new URLSearchParams(window.location.search);
        const hasQrDeepLink = urlParams.has('item') || urlParams.has('category') || urlParams.has('table') || urlParams.get('view') === 'CUSTOMER';

        if (hasQrDeepLink) {
          const storedPersona = getGuestPersona();
          const guestAlias = (urlParams.get('guest') || '').trim().slice(0, 50);
          const qrPersona: GuestPersona = {
            name: guestAlias || storedPersona?.name || 'Guest Client (QR)',
            avatar: storedPersona?.avatar || 'fa-cat',
            color: storedPersona?.color || 'bg-indigo-500',
            organizationId: sanitizeOrganizationId(urlParams.get('org') || storedPersona?.organizationId || 'org_main'),
          };
          saveGuestPersona(qrPersona);

          if (!qrAutoSignInAttemptedRef.current) {
            qrAutoSignInAttemptedRef.current = true;
            setLoading(true);
            try {
              const res = await signInAsGuest(qrPersona.name, qrPersona.avatar, qrPersona.color, qrPersona.organizationId);
              if (!res.isFallback) {
                return; // onIdTokenChanged will fire with the anonymous firebaseUser
              }
              enterFallbackGuest(
                qrPersona,
                res.providerDisabled
                  ? 'Live cloud guest ordering and Concierge AI require Anonymous Sign-In to be enabled in Firebase Console. Browsing in local catalog mode.'
                  : 'Unable to initialize cloud guest session for ordering or Concierge AI. Browsing in local catalog mode.'
              );
              return;
            } catch (err: any) {
              console.warn('[Auth Context] Anonymous QR sign-in failed, falling back to local catalog mode:', err);
              enterFallbackGuest(qrPersona, 'Unable to initialize cloud guest session for ordering or Concierge AI. Browsing in local catalog mode.');
              return;
            }
          }

          enterFallbackGuest(qrPersona, 'Browsing in local catalog mode without a cloud guest session. Ordering and Concierge AI are unavailable.');
          return;
        }

        qrAutoSignInAttemptedRef.current = false;
        hasLiveFirestoreRoleRef.current = false;
        userRef.current = null;
        setUser(null);
        setGuestNotice(null);
        setAuthError(null);
        setLoading(false);
      }
    });

    const handleAuthOp = (e: Event) => {
      const customEvent = e as CustomEvent<{ loading: boolean }>;
      if (customEvent.detail && typeof customEvent.detail.loading === 'boolean') {
        console.log(`[Auth Context] Global loading state updated via custom auth listener: ${customEvent.detail.loading}`);
        setLoading(customEvent.detail.loading);
      }
    };

    window.addEventListener('firebase-auth-loading', handleAuthOp);

    return () => {
      unsubscribe();
      window.removeEventListener('firebase-auth-loading', handleAuthOp);
    };
  }, [enterFallbackGuest]);

  const switchOrganization = useCallback(async (targetOrgId: string): Promise<{ ok: boolean; error?: string }> => {
    const activeFirebaseUser = fireUser || auth?.currentUser;
    if (!activeFirebaseUser || activeFirebaseUser.isAnonymous || !userRef.current) {
      return { ok: false, error: 'Organization switching is only available for signed-in staff accounts.' };
    }
    const cleanTarget = (targetOrgId || '').trim();
    if (!cleanTarget) {
      return { ok: false, error: 'Invalid organization ID.' };
    }
    const membership = availableMembershipsRef.current.find((m) => m.organizationId === cleanTarget);
    if (!membership) {
      return { ok: false, error: 'You do not hold an active membership for that organization.' };
    }
    if (userRef.current.organizationId === cleanTarget) {
      return { ok: true };
    }
    if (switchingOrgRef.current) {
      return { ok: false, error: 'Switch already in progress.' };
    }

    switchingOrgRef.current = true;
    setIsSwitchingOrg(true);
    try {
      const current = userRef.current;
      let nextRole: Role = isGlobalSystemAdminRef.current ? 'system_admin' : membership.role;
      let nextName = current.name;
      let nextDisplayName = current.displayName || current.name;
      let nextPhone = current.phone;
      let nextPhoto = current.photoFileName;
      let nextStaffCode = current.staffCode;
      let nextBranchId: string | undefined = undefined;
      let nextAssignedBranchIds: string[] | undefined = undefined;

      try {
        const staffDocSnap = await firestore.staff.getById(cleanTarget, activeFirebaseUser.uid);
        if (staffDocSnap) {
          const staffData = staffDocSnap as any;
          if (staffData.status && String(staffData.status).toUpperCase() !== UserStatus.ACTIVE) {
            return { ok: false, error: 'Your staff profile in that organization is inactive or suspended.' };
          }
          if (!isGlobalSystemAdminRef.current && staffData.role) {
            nextRole = String(staffData.role).toLowerCase() as Role;
          }
          nextName = staffData.displayName || [staffData.firstName, staffData.lastName].filter(Boolean).join(' ') || nextName;
          nextDisplayName = staffData.displayName || nextName;
          nextPhone = staffData.phone || nextPhone;
          nextPhoto = staffData.avatarUrl || nextPhoto;
          nextStaffCode = staffData.staffCode;
          const branchInfo = extractBranchAssignment(staffData);
          nextBranchId = branchInfo.branchId;
          nextAssignedBranchIds = branchInfo.assignedBranchIds;
        }
      } catch (e) {
        console.warn('[Auth Context] Staff doc lookup skipped during org switch:', e);
      }

      setStoredActiveOrgId(cleanTarget);

      const nextUser: UserProfile = {
        ...current,
        organizationId: cleanTarget,
        branchId: nextBranchId,
        assignedBranchIds: nextAssignedBranchIds,
        role: nextRole,
        name: nextName,
        displayName: nextDisplayName,
        phone: nextPhone,
        photoFileName: nextPhoto,
        staffCode: nextStaffCode,
        sessionId: `SEC-${Date.now()}`,
      };
      userRef.current = nextUser;
      setUser(nextUser);
      setAuthError(null);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Unable to switch organization.' };
    } finally {
      switchingOrgRef.current = false;
      setIsSwitchingOrg(false);
    }
  }, [fireUser]);

  const logout = async () => {
    try {
      qrAutoSignInAttemptedRef.current = false;
      clearGuestPersona();
      clearStoredActiveOrgId();
      await logoutUser();
      availableMembershipsRef.current = [];
      setAvailableMemberships([]);
      isGlobalSystemAdminRef.current = false;
      hasLiveFirestoreRoleRef.current = false;
      setIsSwitchingOrg(false);
      userRef.current = null;
      setUser(null);
      setGuestNotice(null);
      setAuthError(null);
      setFireUser(null);
    } catch (e) {
      console.error('Logout error:', e);
    }
  };

  const updateUser = (data: Partial<UserProfile>) => {
    setUser(prev => {
      if (!prev) return prev;
      const next = { ...prev, ...data };
      userRef.current = next;
      return next;
    });
  };
  
  const retryInit = async () => {
    if (fireUser) {
      setLoading(true);
      await initUser(fireUser);
    }
  };

  const bootstrapSystemAdmin = async (organizationName?: string, displayName?: string) => {
    const activeFirebaseUser = fireUser || auth?.currentUser;
    if (!activeFirebaseUser || activeFirebaseUser.isAnonymous) {
      throw new Error('Sign in with an email or Google staff account before initializing System Administrator.');
    }
    if (!functions) {
      throw new Error('Firebase Functions are not initialized.');
    }
    const callBootstrap = httpsCallable(functions, 'bootstrapAdmin');
    try {
      await callBootstrap({
        organizationId: 'org_main',
        organizationName: (organizationName || '').trim() || 'IRSW Main Branch',
        displayName: (displayName || '').trim() || activeFirebaseUser.displayName || activeFirebaseUser.email?.split('@')[0] || 'System Admin'
      });
    } catch (callError: any) {
      const code = String(callError?.code || '');
      const msg = String(callError?.message || '');
      const isUnavailable =
        code === 'functions/not-found' ||
        code === 'functions/unimplemented' ||
        code === 'functions/unavailable' ||
        (code === 'functions/internal' && (!msg || msg === 'internal') && callError?.details === undefined);
      if (isUnavailable) {
        throw new Error('System Admin bootstrap Cloud Function (bootstrapAdmin) is not deployed or unreachable on this Firebase project yet.');
      }
      throw callError;
    }
    await activeFirebaseUser.getIdToken(true);
    setLoading(true);
    await initUser(activeFirebaseUser);
  };

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      authError,
      guestNotice,
      availableMemberships,
      activeOrganizationId: user?.organizationId || null,
      isSwitchingOrg,
      switchOrganization,
      logout,
      updateUser,
      retryInit,
      refreshToken,
      bootstrapSystemAdmin,
      enterFallbackGuest,
      clearGuestNotice
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
