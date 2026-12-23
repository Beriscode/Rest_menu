import { auth, googleProvider, db } from '../lib/firebase';
import { signInWithPopup, signInWithEmailAndPassword, sendPasswordResetEmail, signInAnonymously } from 'firebase/auth';

export const GUEST_PERSONA_STORAGE_KEY = 'irsw_guest_persona';

export interface GuestPersona {
  name: string;
  avatar: string;
  color: string;
  organizationId: string;
}

export const sanitizeOrganizationId = (orgId?: string | null): string => {
  const trimmed = (orgId || '').trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) ? trimmed : 'org_main';
};

export const saveGuestPersona = (persona: GuestPersona): void => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(GUEST_PERSONA_STORAGE_KEY, JSON.stringify({
        name: (persona.name || 'Guest Client').trim().slice(0, 50) || 'Guest Client',
        avatar: persona.avatar || 'fa-cat',
        color: persona.color || 'bg-indigo-500',
        organizationId: sanitizeOrganizationId(persona.organizationId),
      }));
    }
  } catch (e) {
    console.warn('[Auth Service] Failed to persist guest persona:', e);
  }
};

export const getGuestPersona = (): GuestPersona | null => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(GUEST_PERSONA_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return {
        name: typeof parsed?.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 50) : 'Guest Client',
        avatar: typeof parsed?.avatar === 'string' && parsed.avatar ? parsed.avatar : 'fa-cat',
        color: typeof parsed?.color === 'string' && parsed.color ? parsed.color : 'bg-indigo-500',
        organizationId: sanitizeOrganizationId(parsed?.organizationId),
      };
    }
  } catch (e) {
    console.warn('[Auth Service] Failed to read guest persona:', e);
  }
  return null;
};

export const clearGuestPersona = (): void => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(GUEST_PERSONA_STORAGE_KEY);
    }
  } catch (e) {}
};

export const dispatchAuthLoading = (loading: boolean) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('firebase-auth-loading', { detail: { loading } }));
  }
};

export interface AuthSignInResult {
  uid: string;
  email: string | null;
}

export interface GuestSignInResult extends AuthSignInResult {
  isFallback: boolean;
  providerDisabled?: boolean;
}

export const signInAsGuest = async (
  name: string,
  avatar: string = 'fa-cat',
  color: string = 'bg-indigo-500',
  organizationId: string = 'org_main'
): Promise<GuestSignInResult> => {
  const persona: GuestPersona = {
    name: (name || 'Guest Client').trim().slice(0, 50) || 'Guest Client',
    avatar: avatar || 'fa-cat',
    color: color || 'bg-indigo-500',
    organizationId: sanitizeOrganizationId(organizationId),
  };
  saveGuestPersona(persona);

  if (!auth) {
    return { uid: 'guest_user', email: null, isFallback: true, providerDisabled: false };
  }

  if (auth.currentUser?.isAnonymous) {
    return { uid: auth.currentUser.uid, email: null, isFallback: false };
  }

  dispatchAuthLoading(true);
  try {
    const credential = await signInAnonymously(auth);
    return {
      uid: credential.user.uid,
      email: null,
      isFallback: false,
    };
  } catch (error: any) {
    const code = error?.code || '';
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      console.warn('[Auth Service] Firebase Anonymous Auth is disabled in Firebase Console. Falling back to local catalog guest mode.');
      return {
        uid: 'guest_user',
        email: null,
        isFallback: true,
        providerDisabled: true,
      };
    }
    throw error;
  } finally {
    dispatchAuthLoading(false);
  }
};

export const signInWithGoogle = async (): Promise<AuthSignInResult> => {
  if (!auth || !googleProvider || !db) {
    throw new Error('Firebase Auth or Database is not initialized.');
  }

  dispatchAuthLoading(true);
  try {
    const result = await signInWithPopup(auth, googleProvider);
    if (!result.user?.email) {
      throw new Error('AUTH_FAILED: No email payload returned from identity provider.');
    }

    // Profile, role, and active status hydration is handled authoritatively by AuthContext
    return {
      uid: result.user.uid,
      email: result.user.email,
    };
  } catch (error: any) {
    if (error.code === 'auth/popup-closed-by-user') {
      throw new Error('Handshake cancelled by user.');
    }
    throw error;
  } finally {
    dispatchAuthLoading(false);
  }
};

export const signInWithEmail = async (email: string, password: string): Promise<AuthSignInResult> => {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized.');
  }
  dispatchAuthLoading(true);
  try {
    const userCredential = await signInWithEmailAndPassword(auth, email.trim(), password);
    return {
      uid: userCredential.user.uid,
      email: userCredential.user.email,
    };
  } catch (error: any) {
    const errorMsg = error?.message
      ? `Password or Email Incorrect (${error.message})`
      : 'Password or Email Incorrect';
    throw new Error(errorMsg);
  } finally {
    dispatchAuthLoading(false);
  }
};

export const resetPassword = async (email: string) => {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized.');
  }
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (error: any) {
    console.error('Password reset error', error);
    throw error;
  }
};