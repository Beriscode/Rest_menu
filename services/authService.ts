import { auth, googleProvider, db } from '../lib/firebase';
import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signInAnonymously,
  signOut
} from 'firebase/auth';

export const GUEST_PERSONA_STORAGE_KEY = 'irsw_guest_persona';

let googleSignInInProgress = false;
export const isGoogleSignInInProgress = (): boolean => googleSignInInProgress;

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
  redirected?: boolean;
}

export interface GuestSignInResult extends AuthSignInResult {
  isFallback: boolean;
  providerDisabled?: boolean;
}

const isEmbeddedIframe = (): boolean => {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
};

export const formatFirebaseAuthError = (error: any): Error => {
  const code = String(error?.code || 'auth/unknown');
  const rawMessage = String(error?.message || 'Google Sign-In failed.');
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  let hint = '';
  switch (code) {
    case 'auth/unauthorized-domain':
      hint = host
        ? ` Add "${host}" to Firebase Console → Authentication → Settings → Authorized domains.`
        : ' Add this app domain to Firebase Console → Authentication → Settings → Authorized domains.';
      break;
    case 'auth/popup-blocked':
      hint = isEmbeddedIframe()
        ? ' This preview iframe blocked the Google popup. Allow popups or open the app directly in a new browser tab.'
        : ' Allow popups for this site and try again.';
      break;
    case 'auth/popup-closed-by-user':
      hint = ' The Google sign-in popup was closed before completing sign-in.';
      break;
    case 'auth/cancelled-popup-request':
      hint = ' Another sign-in popup request cancelled this one. Please click once and complete the popup.';
      break;
    case 'auth/operation-not-allowed':
      hint = ' Google provider is disabled in Firebase Console → Authentication → Sign-in method.';
      break;
    case 'auth/operation-not-supported-in-this-environment':
      hint = isEmbeddedIframe()
        ? ' Popup auth is not supported inside this embedded frame. Open the app directly in a new browser tab.'
        : ' Your browser environment blocked this sign-in method (check cookies/storage settings).';
      break;
    case 'auth/account-exists-with-different-credential':
      hint = ' An account with this email already exists using a different sign-in method (e.g., email/password). Sign in with that method first.';
      break;
    case 'auth/network-request-failed':
      hint = ' Check your internet connection or VPN/ad-blocker blocking Google/Firebase Auth.';
      break;
    default:
      hint = '';
  }

  const formatted = new Error(`[${code}] ${rawMessage}${hint}`) as Error & { code?: string };
  formatted.code = code;
  return formatted;
};

export const completeGoogleRedirectSignIn = async (): Promise<AuthSignInResult | null> => {
  if (!auth) return null;
  try {
    const result = await getRedirectResult(auth);
    if (!result?.user) return null;
    if (!result.user.email) {
      throw new Error('[auth/missing-email] No email returned from Google redirect sign-in.');
    }
    return {
      uid: result.user.uid,
      email: result.user.email,
    };
  } catch (error: any) {
    throw formatFirebaseAuthError(error);
  }
};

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
    throw new Error('[auth/not-initialized] Firebase Auth or Database is not initialized.');
  }

  googleSignInInProgress = true;
  dispatchAuthLoading(true);
  try {
    // Ensure any active anonymous QR guest session is cleanly cleared before staff Google Sign-In
    if (auth.currentUser?.isAnonymous) {
      clearGuestPersona();
      try {
        await signOut(auth);
      } catch (signOutErr) {
        console.warn('[Auth Service] Clearing anonymous guest session before Google Sign-In warned:', signOutErr);
      }
    }

    googleProvider.setCustomParameters({ prompt: 'select_account' });

    const result = await signInWithPopup(auth, googleProvider);
    if (!result.user?.email) {
      throw new Error('[auth/missing-email] No email payload returned from Google identity provider.');
    }

    // Profile, role, and active status hydration is handled authoritatively by AuthContext
    return {
      uid: result.user.uid,
      email: result.user.email,
    };
  } catch (error: any) {
    const code = String(error?.code || '');
    console.error('[Auth Service] Google Sign-In error:', code, error?.message || error);

    // Graceful redirect fallback ONLY when top-level (cross-origin iframes block redirect auth)
    if (
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') &&
      !isEmbeddedIframe()
    ) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return { uid: '', email: null, redirected: true };
      } catch (redirectErr: any) {
        throw formatFirebaseAuthError(redirectErr);
      }
    }

    throw formatFirebaseAuthError(error);
  } finally {
    googleSignInInProgress = false;
    dispatchAuthLoading(false);
  }
};

export const signInWithEmail = async (email: string, password: string): Promise<AuthSignInResult> => {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized.');
  }
  dispatchAuthLoading(true);
  try {
    if (auth.currentUser?.isAnonymous) {
      clearGuestPersona();
      await signOut(auth).catch(() => {});
    }
    const userCredential = await signInWithEmailAndPassword(auth, email.trim(), password);
    return {
      uid: userCredential.user.uid,
      email: userCredential.user.email,
    };
  } catch (error: any) {
    throw formatFirebaseAuthError(error);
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
    throw formatFirebaseAuthError(error);
  }
};