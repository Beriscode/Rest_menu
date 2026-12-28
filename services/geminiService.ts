import { auth } from '../lib/firebase';
import {
  apiFetch,
  isServerApiEnabled,
  isServerApiUnavailableError,
  SERVER_API_UNAVAILABLE,
  SERVER_API_UNAVAILABLE_MESSAGE,
  ServerApiUnavailableError
} from '../lib/hostingCapabilities';
import { MenuItem, MenuCategory, CartItem, Role, AuditLog, MenuItemStatus } from '../types';
import { MENU_DIGITALIZATION_ENABLED } from '../lib/featureFlags';

/**
 * Client-side image resizing before forwarding to the server-side AI proxy.
 */
const resizeImage = async (base64Str: string, maxSize = 1024): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.src = base64Str.startsWith('data:') ? base64Str : `data:image/jpeg;base64,${base64Str}`;
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(base64Str.split(',')[1] || base64Str);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.8).split(',')[1]);
    };
    img.onerror = () => resolve(base64Str.split(',')[1] || base64Str);
  });
};

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  try {
    const currentUser = auth?.currentUser;
    if (currentUser) {
      const idToken = await currentUser.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    }
  } catch {
    // Proceed without token when guest session has no Firebase token yet
  }
  return headers;
}

export const parseVoiceOrder = async (
  transcript: string,
  menuContext: MenuItem[],
  organizationId?: string | null
): Promise<{ items: any[] }> => {
  if (!isServerApiEnabled()) {
    throw new ServerApiUnavailableError();
  }
  try {
    const headers = await buildAuthHeaders();
    const compactMenu = menuContext
      .filter(m => m.status === MenuItemStatus.AVAILABLE)
      .map(m => ({ id: m.id, name: m.name, status: m.status }));

    const response = await apiFetch('/api/ai/voice-order', {
      method: 'POST',
      headers,
      body: JSON.stringify({ transcript, menuContext: compactMenu, organizationId: organizationId || undefined })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        throw new Error(data?.error || 'Active staff authentication session required for voice ordering. Please sign in again.');
      }
      if (response.status === 403 || response.status === 503) {
        throw new Error(data?.error || 'Voice ordering is unavailable for this workspace.');
      }
      return { items: [] };
    }
    return Array.isArray(data?.items) ? data : { items: [] };
  } catch (err: any) {
    if (isServerApiUnavailableError(err)) throw err;
    console.error('[GeminiService] parseVoiceOrder Error:', err);
    if (err instanceof Error && err.message) throw err;
    return { items: [] };
  }
};

export const digitizeMenuFromImage = async (
  base64: string,
  categories: MenuCategory[],
  organizationId?: string | null
): Promise<Partial<MenuItem>[]> => {
  if (!MENU_DIGITALIZATION_ENABLED) {
    throw new Error('Menu digitization is coming soon. Please view or manage menu items manually.');
  }
  if (!isServerApiEnabled()) {
    throw new ServerApiUnavailableError();
  }
  try {
    const headers = await buildAuthHeaders();
    const optimized = await resizeImage(base64);
    const response = await apiFetch('/api/ai/digitize-menu', {
      method: 'POST',
      headers,
      body: JSON.stringify({ imageBase64: optimized, categories, organizationId: organizationId || undefined })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        throw new Error(data?.error || 'Active management authentication session required for menu digitization. Please sign in again.');
      }
      if (response.status === 403 || response.status === 503) {
        throw new Error(data?.error || 'AI menu digitization is unavailable for this plan.');
      }
      return [];
    }
    return Array.isArray(data?.items) ? data.items : [];
  } catch (err: any) {
    if (isServerApiUnavailableError(err)) throw err;
    console.error('[GeminiService] digitizeMenu Error:', err);
    if (err instanceof Error && err.message) throw err;
    return [];
  }
};

export const askAssistant = async (
  query: string,
  menu: MenuItem[],
  cart: CartItem[],
  role?: Role,
  _loc?: { lat: number; lng: number },
  audit?: AuditLog[],
  organizationId?: string | null
): Promise<{ text: string; links: any[]; code?: typeof SERVER_API_UNAVAILABLE }> => {
  if (!isServerApiEnabled()) {
    return {
      text: SERVER_API_UNAVAILABLE_MESSAGE,
      links: [],
      code: SERVER_API_UNAVAILABLE
    };
  }
  try {
    const headers = await buildAuthHeaders();
    if (!headers.Authorization) {
      return {
        text: 'An active guest or staff authentication session is required to use Concierge. Please refresh or re-open your QR guest session (ensure Anonymous Sign-In is enabled in Firebase Console).',
        links: []
      };
    }
    const currentRole: Role = role || 'guest';
    const compactMenu = menu.map(m => ({
      id: m.id,
      name: m.name,
      status: m.status,
      visible_to_guest: m.visible_to_guest
    }));
    const compactCart = cart.map(i => ({ name: i.name, quantity: i.quantity }));
    const compactAudit = (audit || []).slice(0, 10).map(l => ({
      timestamp: l.timestamp,
      action: l.action,
      userRole: l.userRole,
      userIdentifier: l.userIdentifier
    }));

    const response = await apiFetch('/api/ai/assistant', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        query,
        menu: compactMenu,
        cart: compactCart,
        role: currentRole,
        audit: compactAudit,
        organizationId: organizationId || undefined
      })
    });

    if (!response.ok) {
      if (response.status === 401) {
        return {
          text: 'Your session token is missing or expired. Please sign in or re-open your QR guest session to use Concierge.',
          links: []
        };
      }
      const errData = await response.json().catch(() => ({}));
      return {
        text: typeof errData?.text === 'string' && errData.text ? errData.text : 'Uplink issue. Please try manual input.',
        links: []
      };
    }
    const data = await response.json();
    return {
      text: typeof data?.text === 'string' ? data.text : 'No signal received.',
      links: Array.isArray(data?.links) ? data.links : []
    };
  } catch (err) {
    if (isServerApiUnavailableError(err)) {
      return { text: SERVER_API_UNAVAILABLE_MESSAGE, links: [], code: SERVER_API_UNAVAILABLE };
    }
    console.error('[GeminiService] askAssistant Error:', err);
    return { text: 'Uplink issue. Please try manual input.', links: [] };
  }
};
