import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { FirestoreCollections } from './repository';
import { GuestSessionDoc } from '../types/firestoreSchema';
import { DEFAULT_BRANCH_ID } from '../lib/featureFlags';

const GUEST_SESSION_STORAGE_KEY = 'irsw_guest_session_meta_v1';

export interface StoredGuestSessionMeta {
  sessionId: string;
  organizationId: string;
  branchId: string;
  tableId?: string;
  authUid: string;
  status: 'OPEN' | 'CLOSED' | 'CLEARED';
  updatedAt: number;
}

function readStoredMeta(): StoredGuestSessionMeta | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(GUEST_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.sessionId !== 'string' || typeof parsed.organizationId !== 'string') {
      return null;
    }
    const authUid = typeof parsed.authUid === 'string' ? parsed.authUid : parsed.guestUid;
    if (typeof authUid !== 'string' || !authUid) return null;
    return {
      sessionId: parsed.sessionId,
      organizationId: parsed.organizationId,
      branchId: typeof parsed.branchId === 'string' && parsed.branchId ? parsed.branchId : DEFAULT_BRANCH_ID,
      tableId: typeof parsed.tableId === 'string' ? parsed.tableId : undefined,
      authUid,
      status: parsed.status === 'CLOSED' || parsed.status === 'CLEARED' ? parsed.status : 'OPEN',
      updatedAt: Number(parsed.updatedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

function writeStoredMeta(meta: StoredGuestSessionMeta | null) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (!meta) {
      sessionStorage.removeItem(GUEST_SESSION_STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(GUEST_SESSION_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage errors
  }
}

function createNewSessionId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `gs_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    }
  } catch {
    // Fallback below
  }
  return `gs_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Ensures an anonymous guest has an active OPEN `guestSessions/{sessionId}` document.
 * - Matches `firestore.rules`: uses `authUid == request.auth.uid`, `status == "OPEN"`, and `branchId`.
 * - Resumes the stored session ONLY while Firestore confirms `status == "OPEN"` (and matches org/uid/branch/table).
 * - Rotates and creates a new session if the prior session was closed/cleared or belongs to a different table/org.
 * - Falls back gracefully to a local session ID when Firestore is unavailable or offline.
 */
export async function ensureOpenGuestSession(params: {
  organizationId: string;
  branchId?: string | null;
  tableId?: string | null;
  guestUid: string;
  guestName?: string;
}): Promise<StoredGuestSessionMeta> {
  const organizationId = params.organizationId.trim();
  const branchId = (params.branchId || '').trim() || DEFAULT_BRANCH_ID;
  const tableId = (params.tableId || '').trim() || undefined;
  const authUid = params.guestUid.trim();
  const now = Date.now();

  const existing = readStoredMeta();
  const matchesContext =
    existing &&
    existing.organizationId === organizationId &&
    existing.authUid === authUid &&
    existing.status === 'OPEN' &&
    (!tableId || existing.tableId === tableId) &&
    existing.branchId === branchId;

  if (db && authUid && !authUid.startsWith('guest_user')) {
    // Try resuming only while status == "OPEN"
    if (matchesContext && existing) {
      try {
        const ref = doc(db, FirestoreCollections.ORGANIZATIONS, organizationId, FirestoreCollections.GUEST_SESSIONS, existing.sessionId);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const data = snap.data() as Partial<GuestSessionDoc>;
          if (data.status === 'OPEN' && data.authUid === authUid) {
            const refreshed: StoredGuestSessionMeta = {
              ...existing,
              tableId: data.tableId || tableId,
              branchId: data.branchId || branchId,
              status: 'OPEN',
              updatedAt: now,
            };
            writeStoredMeta(refreshed);
            return refreshed;
          }
        }
      } catch (err) {
        console.warn('[guestSessionService] Could not verify stored guest session; rotating:', err);
      }
    }

    // Create a fresh session doc matching firestore.rules guestSessions create rules
    const newSessionId = createNewSessionId();
    const newDoc: GuestSessionDoc = {
      id: newSessionId,
      organizationId,
      branchId,
      ...(tableId ? { tableId } : {}),
      authUid,
      ...(params.guestName ? { guestName: params.guestName } : {}),
      status: 'OPEN',
      createdAt: now,
      updatedAt: now,
      createdBy: authUid,
      updatedBy: authUid,
    };

    try {
      const ref = doc(db, FirestoreCollections.ORGANIZATIONS, organizationId, FirestoreCollections.GUEST_SESSIONS, newSessionId);
      await setDoc(ref, newDoc);
    } catch (err) {
      console.warn('[guestSessionService] Guest session write failed (local fallback active):', err);
    }

    const meta: StoredGuestSessionMeta = {
      sessionId: newSessionId,
      organizationId,
      branchId,
      ...(tableId ? { tableId } : {}),
      authUid,
      status: 'OPEN',
      updatedAt: now,
    };
    writeStoredMeta(meta);
    return meta;
  }

  // Offline / local fallback
  if (matchesContext && existing) {
    return existing;
  }
  const localMeta: StoredGuestSessionMeta = {
    sessionId: createNewSessionId(),
    organizationId,
    branchId,
    ...(tableId ? { tableId } : {}),
    authUid,
    status: 'OPEN',
    updatedAt: now,
  };
  writeStoredMeta(localMeta);
  return localMeta;
}

/**
 * Clears the local guest session so the next QR check-in rotates to a new OPEN session.
 * Per `firestore.rules`, only org staff may update `guestSessions/{sessionId}` remotely to `CLEARED`.
 * Anonymous guests clear local sessionStorage only.
 */
export async function clearGuestSession(params?: {
  organizationId?: string | null;
  sessionId?: string | null;
  guestUid?: string | null;
  isStaff?: boolean;
}): Promise<void> {
  const existing = readStoredMeta();
  const orgId = params?.organizationId || existing?.organizationId;
  const sessionId = params?.sessionId || existing?.sessionId;
  const actorUid = params?.guestUid || existing?.authUid;
  const isStaff = params?.isStaff === true;

  writeStoredMeta(null);

  if (isStaff && db && orgId && sessionId && actorUid && !actorUid.startsWith('guest_user')) {
    try {
      const ref = doc(db, FirestoreCollections.ORGANIZATIONS, orgId, FirestoreCollections.GUEST_SESSIONS, sessionId);
      await updateDoc(ref, {
        status: 'CLEARED',
        clearedAt: Date.now(),
        updatedAt: Date.now(),
        updatedBy: actorUid,
      });
    } catch (err) {
      console.warn('[guestSessionService] Staff guest session clear update skipped:', err);
    }
  }
}

export function getActiveStoredGuestSession(): StoredGuestSessionMeta | null {
  const meta = readStoredMeta();
  if (!meta || meta.status !== 'OPEN') return null;
  return meta;
}
