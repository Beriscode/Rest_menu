import { auth } from '../lib/firebase';
import { apiFetch } from '../lib/hostingCapabilities';

export type ChapaChannel = 'TELEBIRR' | 'CBE_BIRR' | 'CARD' | 'MPESA';

export interface ChapaInitializePayload {
  orderId: string;
  organizationId?: string;
  amount: number;
  currency?: 'ETB';
  email?: string;
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
  returnUrl?: string;
}

export interface ChapaInitializeResult {
  success: boolean;
  mode: 'CHAPA_API' | 'SANDBOX_SIMULATOR';
  txRef: string;
  orderId: string;
  amount: number;
  currency: 'ETB';
  checkoutUrl: string | null;
  message: string;
}

export interface ChapaConfirmSandboxPayload {
  txRef: string;
  channel: ChapaChannel;
  outcome: 'SUCCESS' | 'FAILED';
  customerPhone?: string;
}

export interface ChapaVerifyResult {
  success: boolean;
  status: 'PENDING' | 'PAID' | 'FAILED';
  txRef: string;
  orderId?: string;
  amount: number;
  currency: string;
  channel?: string | null;
  processorTransactionId?: string | null;
  verifiedAt?: number | null;
  mode?: 'CHAPA_API' | 'SANDBOX_SIMULATOR';
  message?: string;
}

async function buildHeaders(): Promise<Record<string, string>> {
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
    // Allow guest flows before anonymous auth is added
  }
  return headers;
}

export const initializeChapaPayment = async (
  payload: ChapaInitializePayload
): Promise<ChapaInitializeResult> => {
  const headers = await buildHeaders();
  const response = await apiFetch('/api/chapa/initialize', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...payload,
      currency: 'ETB'
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Failed to initialize Chapa payment.');
  }
  return data as ChapaInitializeResult;
};

export const confirmChapaSandboxPayment = async (
  payload: ChapaConfirmSandboxPayload
): Promise<ChapaVerifyResult> => {
  const headers = await buildHeaders();
  const response = await apiFetch('/api/chapa/sandbox/confirm', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 200) {
    throw new Error(data?.message || 'Sandbox confirmation failed.');
  }
  return data as ChapaVerifyResult;
};

export const verifyChapaPayment = async (txRef: string): Promise<ChapaVerifyResult> => {
  const headers = await buildHeaders();
  const response = await apiFetch(`/api/chapa/verify/${encodeURIComponent(txRef)}`, {
    method: 'GET',
    headers
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.message || 'Payment verification failed.');
  }
  return data as ChapaVerifyResult;
};

export interface SubscriptionPlanInfo {
  id: 'BASIC' | 'PRO' | 'ENTERPRISE';
  name: string;
  tagline: string;
  priceEtb: number;
  intervalDays: number;
  features: string[];
  highlighted?: boolean;
}

export interface SubscriptionStatusResponse {
  success: boolean;
  organizationId: string;
  organization: {
    id: string;
    name: string;
    plan: 'BASIC' | 'PRO' | 'ENTERPRISE';
    status: 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';
    billingProviderId?: string | null;
    trialEndsAt?: number | null;
    updatedAt?: number | null;
  } | null;
  subscriptions: Array<{
    id: string;
    organizationId: string;
    planId: 'BASIC' | 'PRO' | 'ENTERPRISE';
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
  }>;
  adminSdkReady: boolean;
  adminSdkWarning?: string | null;
}

export interface SubscriptionInitializePayload {
  organizationId: string;
  planId: 'BASIC' | 'PRO' | 'ENTERPRISE';
  email?: string;
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
  returnUrl?: string;
}

export interface SubscriptionInitializeResult extends ChapaInitializeResult {
  planId: 'BASIC' | 'PRO' | 'ENTERPRISE';
  organizationId: string;
  reusedSession?: boolean;
}

export const getSubscriptionPlans = async (): Promise<SubscriptionPlanInfo[]> => {
  const response = await apiFetch('/api/subscriptions/plans', { method: 'GET' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data?.plans)) {
    throw new Error(data?.message || 'Failed to load subscription plans.');
  }
  return data.plans as SubscriptionPlanInfo[];
};

export const getSubscriptionStatus = async (organizationId: string): Promise<SubscriptionStatusResponse> => {
  const headers = await buildHeaders();
  const response = await apiFetch(`/api/subscriptions/status?organizationId=${encodeURIComponent(organizationId)}`, {
    method: 'GET',
    headers
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Failed to load organization billing status.');
  }
  return data as SubscriptionStatusResponse;
};

export const initializeSubscriptionCheckout = async (
  payload: SubscriptionInitializePayload
): Promise<SubscriptionInitializeResult> => {
  const headers = await buildHeaders();
  const response = await apiFetch('/api/subscriptions/initialize', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Failed to initialize subscription checkout.');
  }
  return data as SubscriptionInitializeResult;
};

export const confirmSubscriptionSandbox = async (
  payload: ChapaConfirmSandboxPayload
): Promise<ChapaVerifyResult & { planId?: string; organizationId?: string }> => {
  const headers = await buildHeaders();
  const response = await apiFetch('/api/chapa/sandbox/confirm', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 200) {
    throw new Error(data?.message || 'Subscription sandbox confirmation failed.');
  }
  return data as ChapaVerifyResult & { planId?: string; organizationId?: string };
};

export const verifySubscriptionPayment = async (
  txRef: string
): Promise<ChapaVerifyResult & { planId?: string; organizationId?: string }> => {
  const headers = await buildHeaders();
  const response = await apiFetch(`/api/chapa/verify/${encodeURIComponent(txRef)}`, {
    method: 'GET',
    headers
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.message || 'Subscription verification failed.');
  }
  return data as ChapaVerifyResult & { planId?: string; organizationId?: string };
};