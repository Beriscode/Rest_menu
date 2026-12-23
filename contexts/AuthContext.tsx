import React, { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react';
import { auth, db, functions } from '../lib/firebase';
import { onIdTokenChanged, User as FirebaseUser } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { firestore } from '../services/firestoreService';
import {
  clearGuestPersona,
  getGuestPersona,
  GuestPersona,
  sanitizeOrganizationId,
  saveGuestPersona,
  signInAsGuest
} from '../services/authService';
import { UserProfile, Role, UserStatus } from '../types';
import { logoutUser } from '../utils/auth';

interface AuthError {
  type: 'auth' | 'profile' | 'organization' | 'role';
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<AuthError | null>(null);
  const [guestNotice, setGuestNotice] = useState<string | null>(null);
  const [fireUser, setFireUser] = useState<FirebaseUser | null>(null);
  const userRef = useRef<UserProfile | null>(null);
  const qrAutoSignInAttemptedRef = useRef(false);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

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
        userRef.current = guestSessionUser;
        setUser(guestSessionUser);
        setGuestNotice(null);
        return;
      }

      console.log('Firebase UID:', firebaseUser.uid);

      const tokenResult = await firebaseUser.getIdTokenResult(true);
      const claimRole = tokenResult.claims.role ? (String(tokenResult.claims.role).toLowerCase() as Role) : null;
      const claimOrgId = (tokenResult.claims.organizationId as string) || null;

      const userDocData = await firestore.users.getById(firebaseUser.uid);

      if (!userDocData) {
        setUser(null);
        setAuthError({
          type: 'profile',
          message: 'No active staff profile found for this account. Please contact your Manager or Owner to provision access.',
          email: firebaseUser.email,
          uid: firebaseUser.uid,
          displayName: firebaseUser.displayName
        });
        setLoading(false);
        return;
      }

      const data = userDocData as any;
      const actualUserId = data.id || firebaseUser.uid;

      let name = data.name || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User';
      let displayName = data.displayName || name;
      const defaultOrganizationId = data.defaultOrganizationId || null;
      let phone = data.phone || '';
      let photoFileName = data.photoFileName || '';
      let staffCode: string | undefined = undefined;
      let status: UserStatus = (data.status as UserStatus) || UserStatus.ACTIVE;

      const isGlobalSystemAdmin =
        (data.globalRole && ['system_admin', 'super_admin'].includes(String(data.globalRole).toLowerCase())) ||
        (data.role && ['system_admin', 'super_admin'].includes(String(data.role).toLowerCase())) ||
        claimRole === 'system_admin' ||
        String(claimRole || '').toLowerCase() === 'super_admin';

      let role: Role | null = isGlobalSystemAdmin
        ? 'system_admin'
        : claimRole || (data.role ? (String(data.role).toLowerCase() as Role) : null);

      let organizationId: string | null =
        claimOrgId || data.organizationId || defaultOrganizationId || null;

      // Single memberships query only if org or role is still unresolved
      if (!role || !organizationId) {
        try {
          const memberships = await firestore.memberships.executeQuery({
            where: [
              { field: 'userId', operator: '==', value: actualUserId },
              { field: 'status', operator: '==', value: 'ACTIVE' }
            ]
          });

          if (memberships.length > 0) {
            const targetOrg = defaultOrganizationId || organizationId;
            const activeMembership =
              (targetOrg ? memberships.find((d: any) => d.organizationId === targetOrg) : null) ||
              memberships[0];

            if (activeMembership) {
              const membershipDoc = activeMembership as any;
              organizationId = organizationId || membershipDoc.organizationId;
              if (!role && membershipDoc.role) {
                role = String(membershipDoc.role).toLowerCase() as Role;
              }
            }
          }
        } catch (err) {
          console.warn('Membership query failed:', err);
        }
      }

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
        role: normalizedRole,
        name,
        phone,
        photoFileName,
        staffCode,
        status,
        sessionId: `SEC-${Date.now()}`
      };

      userRef.current = sessionUser;
      setUser(sessionUser);
      setGuestNotice(null);
    } catch (error: any) {
      console.error("Error loading user profile:", error);
      setAuthError({ type: 'profile', message: 'Internal system error during profile hydration. Please try again.' });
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
      const refreshedRole = tokenResult.claims.role ? (String(tokenResult.claims.role).toLowerCase() as Role) : null;
      const refreshedOrgId = (tokenResult.claims.organizationId as string) || null;

      if (refreshedRole && refreshedOrgId) {
        setUser(prev => {
          if (!prev) return prev;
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

  useEffect(() => {
    if (!auth || !db) {
      setLoading(false);
      return;
    }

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

  const logout = async () => {
    try {
      qrAutoSignInAttemptedRef.current = false;
      clearGuestPersona();
      await logoutUser();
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
    <AuthContext.Provider value={{ user, loading, authError, guestNotice, logout, updateUser, retryInit, refreshToken, bootstrapSystemAdmin, enterFallbackGuest, clearGuestNotice }}>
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
