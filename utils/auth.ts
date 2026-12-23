import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';

const SESSION_STORAGE_KEYS = ['irsw_active_cart', 'irsw_active_view'];

/**
 * IRSW Security Node: Session Termination Utility
 */
export const logoutUser = async () => {
  try {
    if (auth) {
      await signOut(auth).catch((err) => {
        console.warn('[Auth Utils] Firebase signOut warning:', err);
      });
    }

    // Remove only session-scoped keys so UI preferences (theme, sidebar) stay intact
    try {
      SESSION_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
    } catch (e) {}

    try {
      sessionStorage.clear();
    } catch (e) {}
  } catch (err) {
    console.error('[Auth Utils] Logout sequence interrupted:', err);
  }
};
