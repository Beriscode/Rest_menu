import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import { initializeApp, getApps } from 'firebase-admin/app';
import type { App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import {
  CANONICAL_PERMISSIONS,
  hasRolePermission,
  normalizeRoleId,
  type CanonicalPermission
} from './shared/permissions.ts';
import { CHAPA_ENABLED, MENU_DIGITALIZATION_ENABLED } from './lib/featureFlags.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = 'gemini-4-hydrogen';
const CONTAINER_SERVICE_ACCOUNT = 'ais-sandbox@ais-europe-west2-8d15e6d736514.iam.gserviceaccount.com';

type SubscriptionPlanId = 'BASIC' | 'PRO' | 'ENTERPRISE';

interface SubscriptionPlanConfig {
  id: SubscriptionPlanId;
  name: string;
  tagline: string;
  priceEtb: number;
  intervalDays: number;
  features: string[];
  highlighted?: boolean;
}

const SUBSCRIPTION_PLANS: Record<SubscriptionPlanId, SubscriptionPlanConfig> = {
  BASIC: {
    id: 'BASIC',
    name: 'Starter Node',
    tagline: 'Essential POS, KDS, Floor Map & Chapa order settlements',
    priceEtb: 1490,
    intervalDays: 30,
    features: [
      'POS Terminal & Kitchen Display (KDS)',
      'Floor Station Map & QR Guest Menu',
      'Chapa ETB Order Settlements',
      'Lumina Read-Only Concierge'
    ]
  },
  PRO: {
    id: 'PRO',
    name: 'Operations Pro',
    tagline: 'AI Menu Digitizer, Voice Ordering & Food Cost Engine',
    priceEtb: 3990,
    intervalDays: 30,
    highlighted: true,
    features: [
      'Everything in Starter Node',
      'AI Menu Image Digitizer (Gemini Vision)',
      'POS Voice-to-Order Parsing',
      'Food Cost Engine & Shift Drawer Audits'
    ]
  },
  ENTERPRISE: {
    id: 'ENTERPRISE',
    name: 'Enterprise Sovereign',
    tagline: 'Full Procurement Intelligence, Multi-Branch & Priority AI',
    priceEtb: 8990,
    intervalDays: 30,
    features: [
      'Everything in Operations Pro',
      'Procurement Intelligence & ABC Forecasting',
      'Supplier AP & 3-Way Invoice Matching',
      'Priority AI Quotas & Dedicated Governance'
    ]
  }
};

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

interface SandboxTransaction {
  txRef: string;
  kind: 'ORDER' | 'SUBSCRIPTION';
  orderId: string;
  planId?: SubscriptionPlanId;
  organizationId: string;
  createdByUid: string;
  amount: number;
  currency: 'ETB';
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  status: 'PENDING' | 'PAID' | 'FAILED';
  mode: 'CHAPA_API' | 'SANDBOX_SIMULATOR';
  channel: 'TELEBIRR' | 'CBE_BIRR' | 'CARD' | 'MPESA' | 'CHAPA_CHECKOUT' | null;
  processorTransactionId: string | null;
  checkoutUrl: string | null;
  createdAt: number;
  updatedAt: number;
  verifiedAt: number | null;
}

const sandboxLedger = new Map<string, SandboxTransaction>();
const MAX_LEDGER_SIZE = 5000;

function recordLedgerEntry(entry: SandboxTransaction) {
  if (sandboxLedger.size >= MAX_LEDGER_SIZE) {
    const oldestKey = sandboxLedger.keys().next().value;
    if (oldestKey) sandboxLedger.delete(oldestKey);
  }
  sandboxLedger.set(entry.txRef, entry);
}

interface FirebaseServerConfig {
  projectId: string;
  restDatabaseId: string;
  rawDatabaseId: string;
}

let cachedFirebaseConfig: FirebaseServerConfig | null = null;
function getFirebaseServerConfig(): FirebaseServerConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  let projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  let databaseId = (process.env.FIREBASE_DATABASE_ID || '').trim();
  try {
    const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (!projectId && typeof parsed?.projectId === 'string') {
        projectId = parsed.projectId.trim();
      }
      if (!databaseId && typeof parsed?.firestoreDatabaseId === 'string') {
        databaseId = parsed.firestoreDatabaseId.trim();
      }
    }
  } catch {
    // Fallback to env-only values
  }
  const restDatabaseId = !databaseId || databaseId === 'default' || databaseId === '(default)'
    ? '(default)'
    : databaseId;
  cachedFirebaseConfig = { projectId, restDatabaseId, rawDatabaseId: databaseId };
  return cachedFirebaseConfig;
}

let firebaseAdminApp: FirebaseAdminApp | null = null;
function getFirebaseAdminApp(): FirebaseAdminApp | null {
  if (firebaseAdminApp) return firebaseAdminApp;
  const existing = getApps();
  if (existing.length > 0) {
    firebaseAdminApp = existing[0];
    return firebaseAdminApp;
  }
  const { projectId } = getFirebaseServerConfig();
  if (!projectId) return null;
  firebaseAdminApp = initializeApp({ projectId });
  return firebaseAdminApp;
}

let adminFirestoreInstance: Firestore | null = null;
function getAdminFirestore(): Firestore | null {
  if (adminFirestoreInstance) return adminFirestoreInstance;
  const app = getFirebaseAdminApp();
  if (!app) return null;
  const { rawDatabaseId } = getFirebaseServerConfig();
  adminFirestoreInstance =
    !rawDatabaseId || rawDatabaseId === 'default' || rawDatabaseId === '(default)'
      ? getFirestore(app)
      : getFirestore(app, rawDatabaseId);
  return adminFirestoreInstance;
}

function isAdminIamError(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || '').toUpperCase();
  return code === 7 || msg.includes('PERMISSION_DENIED') || msg.includes('INSUFFICIENT');
}

function normalizePlanId(raw: unknown): SubscriptionPlanId | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'BASIC' || upper === 'PRO' || upper === 'ENTERPRISE') {
    return upper;
  }
  return null;
}

let adminFirestoreIamVerified = false;
let loggedPreviewFailOpen = false;

function isEntitlementFailClosed(): boolean {
  return process.env.ENTITLEMENT_ALLOW_FAIL_OPEN !== 'true';
}

async function probeAdminFirestoreIam(): Promise<void> {
  const adminDb = getAdminFirestore();
  if (!adminDb) return;
  try {
    await adminDb.doc('organizations/__iam_probe__').get();
    adminFirestoreIamVerified = true;
  } catch (err: any) {
    if (!isAdminIamError(err)) {
      console.warn('[Org Entitlement] Startup IAM probe warning:', err?.message || err);
    }
  }
}

async function fetchOrganizationEntitlement(
  organizationId: string,
  callerToken?: string,
  callerRole?: string
): Promise<{ exists: boolean; status: string; plan: SubscriptionPlanId; readable: boolean }> {
  const defaultResult = { exists: false, status: 'ACTIVE', plan: 'PRO' as SubscriptionPlanId, readable: false };
  if (!organizationId || !isValidDocId(organizationId)) return defaultResult;

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const snap = await adminDb.doc(`organizations/${organizationId}`).get();
      adminFirestoreIamVerified = true;
      if (!snap.exists) {
        return { exists: false, status: 'ACTIVE', plan: 'PRO', readable: true };
      }
      const data = snap.data() || {};
      const status = typeof data.status === 'string' && data.status.trim()
        ? data.status.trim().toUpperCase()
        : 'ACTIVE';
      const plan = normalizePlanId(data.plan) || 'PRO';
      return { exists: true, status, plan, readable: true };
    } catch (err: any) {
      if (!isAdminIamError(err)) {
        console.warn('[Org Entitlement] Admin SDK read warning:', err?.message || err);
      }
    }
  }

  if (callerToken && callerRole && callerRole !== 'guest' && callerRole !== 'viewer') {
    const restDoc = await fetchFirestoreDocWithToken(`organizations/${encodeURIComponent(organizationId)}`, callerToken);
    if (restDoc.status === 200 && restDoc.fields) {
      const status = (readFirestoreStringField(restDoc.fields, 'status') || 'ACTIVE').toUpperCase();
      const plan = normalizePlanId(readFirestoreStringField(restDoc.fields, 'plan')) || 'PRO';
      return { exists: true, status, plan, readable: true };
    }
    if (restDoc.status === 404) {
      return { exists: false, status: 'ACTIVE', plan: 'PRO', readable: true };
    }
  }

  return defaultResult;
}

async function assertOrganizationEntitled(
  organizationId: string,
  callerToken?: string,
  callerRole?: string,
  allowedPlans?: SubscriptionPlanId[]
): Promise<{ status: string; plan: SubscriptionPlanId }> {
  const ent = await fetchOrganizationEntitlement(organizationId, callerToken, callerRole);
  if (!ent.readable) {
    if (isEntitlementFailClosed()) {
      throw new HttpAuthError(
        503,
        'Unable to verify organization entitlement status. Please try again shortly.'
      );
    }
    if (!loggedPreviewFailOpen) {
      loggedPreviewFailOpen = true;
      console.warn(
        `[Org Entitlement] Explicit ENTITLEMENT_ALLOW_FAIL_OPEN=true bypass active on ${getFirebaseServerConfig().projectId || 'Firebase project'}.`
      );
    }
    return { status: ent.status, plan: ent.plan };
  }
  if (ent.exists) {
    if (ent.status === 'SUSPENDED' || ent.status === 'CANCELLED' || ent.status === 'INACTIVE') {
      throw new HttpAuthError(
        403,
        `Organization workspace is ${ent.status.toLowerCase()}. Renew subscription in Billing to restore access.`
      );
    }
    if (allowedPlans && allowedPlans.length > 0 && !allowedPlans.includes(ent.plan)) {
      throw new HttpAuthError(
        403,
        `Current plan (${ent.plan}) does not include this feature. Upgrade to ${allowedPlans.join(' or ')}.`
      );
    }
  }
  return { status: ent.status, plan: ent.plan };
}

async function syncSubscriptionToFirestore(
  entry: SandboxTransaction,
  lifecycleStatus: 'PENDING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED'
): Promise<{ ok: boolean; iamDenied?: boolean; message?: string }> {
  if (entry.kind !== 'SUBSCRIPTION' || !entry.planId) {
    return { ok: true };
  }
  const adminDb = getAdminFirestore();
  if (!adminDb) {
    return { ok: false, message: 'Firebase Admin Firestore is not configured.' };
  }
  const plan = SUBSCRIPTION_PLANS[entry.planId];
  const now = Date.now();
  const periodStart = entry.verifiedAt || now;
  const periodEnd = periodStart + plan.intervalDays * 24 * 60 * 60 * 1000;

  try {
    const subRef = adminDb.doc(`organizations/${entry.organizationId}/subscriptions/${entry.txRef}`);
    await subRef.set(
      {
        id: entry.txRef,
        organizationId: entry.organizationId,
        planId: entry.planId,
        status: lifecycleStatus,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        amount: entry.amount,
        currency: 'ETB',
        txRef: entry.txRef,
        processorTransactionId: entry.processorTransactionId || null,
        channel: entry.channel || null,
        provider: entry.mode === 'CHAPA_API' ? 'CHAPA' : 'SANDBOX',
        createdAt: entry.createdAt,
        updatedAt: now,
        createdBy: entry.createdByUid,
        updatedBy: entry.createdByUid
      },
      { merge: true }
    );

    if (lifecycleStatus === 'ACTIVE' || lifecycleStatus === 'PAST_DUE' || lifecycleStatus === 'CANCELED') {
      const orgRef = adminDb.doc(`organizations/${entry.organizationId}`);
      await orgRef.set(
        {
          id: entry.organizationId,
          ...(lifecycleStatus === 'ACTIVE'
            ? {
                plan: entry.planId,
                billingProviderId: entry.mode === 'CHAPA_API' ? 'CHAPA' : 'SANDBOX'
              }
            : {}),
          status:
            lifecycleStatus === 'ACTIVE'
              ? 'ACTIVE'
              : lifecycleStatus === 'CANCELED'
                ? 'CANCELLED'
                : 'SUSPENDED',
          updatedAt: now,
          updatedBy: entry.createdByUid
        },
        { merge: true }
      );
    }
    adminFirestoreIamVerified = true;
    return { ok: true };
  } catch (err: any) {
    if (isAdminIamError(err)) {
      return {
        ok: false,
        iamDenied: true,
        message: `Server Firestore write denied (IAM). Grant roles/datastore.user to ${CONTAINER_SERVICE_ACCOUNT} on project ${getFirebaseServerConfig().projectId}.`
      };
    }
    return { ok: false, message: err?.message || 'Failed to persist subscription record to Firestore.' };
  }
}

function assertPermission(
  role: string | null | undefined,
  permission: CanonicalPermission,
  message?: string
): void {
  if (!hasRolePermission(role, permission)) {
    throw new HttpAuthError(403, message || `Insufficient permission (${permission}).`);
  }
}

interface ServerOrderLookupResult {
  exists: boolean;
  forbidden: boolean;
  unavailable?: boolean;
  data: {
    customerId: string | null;
    status: string | null;
    paymentStatus: string | null;
    grandTotal: number | null;
  } | null;
}

async function readServerOrderDoc(
  organizationId: string,
  orderId: string,
  callerToken?: string
): Promise<ServerOrderLookupResult> {
  if (!isValidDocId(organizationId) || !isValidDocId(orderId)) {
    return { exists: false, forbidden: false, data: null };
  }

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const snap = await adminDb.doc(`organizations/${organizationId}/orders/${orderId}`).get();
      adminFirestoreIamVerified = true;
      if (!snap.exists) {
        return { exists: false, forbidden: false, data: null };
      }
      const d = snap.data() || {};
      const grandTotal =
        typeof d.grandTotal === 'number' && Number.isFinite(d.grandTotal)
          ? d.grandTotal
          : typeof d.total === 'number' && Number.isFinite(d.total)
            ? d.total
            : null;
      return {
        exists: true,
        forbidden: false,
        data: {
          customerId: typeof d.customerId === 'string' && d.customerId.trim() ? d.customerId.trim() : null,
          status: typeof d.status === 'string' ? d.status.trim().toUpperCase() : null,
          paymentStatus: typeof d.paymentStatus === 'string' ? d.paymentStatus.trim().toUpperCase() : null,
          grandTotal
        }
      };
    } catch (err: any) {
      if (!isAdminIamError(err)) {
        console.warn('[Order Lookup] Admin SDK read warning:', err?.message || err);
      }
    }
  }

  if (callerToken) {
    const orderDoc = await fetchFirestoreDocWithToken(
      `organizations/${encodeURIComponent(organizationId)}/orders/${encodeURIComponent(orderId)}`,
      callerToken
    );
    if (orderDoc.status === 403) {
      return { exists: false, forbidden: true, data: null };
    }
    if (orderDoc.status === 404) {
      return { exists: false, forbidden: false, data: null };
    }
    if (orderDoc.status === 200 && orderDoc.fields) {
      const grandTotal =
        readFirestoreNumberField(orderDoc.fields, 'grandTotal') ??
        readFirestoreNumberField(orderDoc.fields, 'total');
      return {
        exists: true,
        forbidden: false,
        data: {
          customerId: readFirestoreStringField(orderDoc.fields, 'customerId'),
          status: readFirestoreStringField(orderDoc.fields, 'status')?.toUpperCase() || null,
          paymentStatus: readFirestoreStringField(orderDoc.fields, 'paymentStatus')?.toUpperCase() || null,
          grandTotal
        }
      };
    }
  }

  return { exists: false, forbidden: false, unavailable: true, data: null };
}

async function syncOrderPaymentAuditToFirestore(entry: SandboxTransaction): Promise<void> {
  if (entry.kind !== 'ORDER' || entry.status !== 'PAID') return;
  const adminDb = getAdminFirestore();
  if (!adminDb) return;
  const now = Date.now();
  try {
    await adminDb.doc(`organizations/${entry.organizationId}/payments/${entry.txRef}`).set(
      {
        id: entry.txRef,
        organizationId: entry.organizationId,
        orderId: entry.orderId,
        amount: entry.amount,
        currency: 'ETB',
        method: 'CHAPA',
        status: 'COMPLETED',
        gateway: entry.mode,
        txRef: entry.txRef,
        channel: entry.channel || 'CHAPA_CHECKOUT',
        processorTransactionId: entry.processorTransactionId || entry.txRef,
        verifiedAt: entry.verifiedAt || now,
        createdAt: entry.createdAt,
        updatedAt: now,
        createdBy: entry.createdByUid,
        updatedBy: entry.createdByUid
      },
      { merge: true }
    );
  } catch (err: any) {
    if (!isAdminIamError(err)) {
      console.warn('[Order Sync] Payment audit write warning:', err?.message || err);
    }
  }
}

async function assertCanVerifyOrderTransaction(
  authCtx: { uid: string; token: string; decoded: any },
  organizationId?: string | null,
  createdByUid?: string | null
): Promise<void> {
  if (createdByUid && createdByUid === authCtx.uid) {
    return;
  }
  const role = await resolveAuthenticatedRole(
    authCtx,
    organizationId && isValidDocId(organizationId) ? organizationId : undefined
  );
  if (hasRolePermission(role, CANONICAL_PERMISSIONS.PROCESS_PAYMENTS)) {
    return;
  }
  throw new HttpAuthError(403, 'Forbidden: transaction belongs to another session.');
}

class HttpAuthError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function requireFirebaseAuth(req: Request) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new HttpAuthError(401, 'Authentication required.');
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new HttpAuthError(401, 'Authentication token is empty.');
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    throw new HttpAuthError(503, 'Authentication service is not configured.');
  }
  try {
    const decoded = await getAuth(app).verifyIdToken(token);
    return { uid: decoded.uid, token, decoded };
  } catch {
    throw new HttpAuthError(401, 'Invalid or expired authentication token.');
  }
}

function normalizeServerRole(raw: unknown): string | null {
  return normalizeRoleId(raw);
}

function readFirestoreStringField(fields: Record<string, any> | undefined, key: string): string | null {
  const value = fields?.[key]?.stringValue;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readFirestoreNumberField(fields: Record<string, any> | undefined, key: string): number | null {
  const field = fields?.[key];
  if (!field) return null;
  if (typeof field.doubleValue === 'number') return field.doubleValue;
  if (typeof field.integerValue === 'string' || typeof field.integerValue === 'number') {
    const num = Number(field.integerValue);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

async function fetchFirestoreDocWithToken(docPath: string, token: string): Promise<{ status: number; fields?: Record<string, any> }> {
  const { projectId, restDatabaseId } = getFirebaseServerConfig();
  if (!projectId) return { status: 503 };
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(restDatabaseId)}/documents/${docPath}`;
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!resp.ok) return { status: resp.status };
    const json: any = await resp.json().catch(() => null);
    return { status: resp.status, fields: json?.fields };
  } catch {
    return { status: 502 };
  }
}

async function resolveAuthenticatedRole(
  authCtx: { uid: string; token: string; decoded: any },
  organizationId?: string
): Promise<string> {
  if (authCtx.decoded?.firebase?.sign_in_provider === 'anonymous') {
    return 'guest';
  }

  const claimRole = normalizeServerRole(authCtx.decoded?.role);
  const userDoc = await fetchFirestoreDocWithToken(`users/${encodeURIComponent(authCtx.uid)}`, authCtx.token);
  if (userDoc.status !== 200 && userDoc.status !== 404) {
    throw new HttpAuthError(503, 'Unable to verify user account status. Please try again shortly.');
  }
  if (userDoc.status === 200 && userDoc.fields) {
    const userStatus = readFirestoreStringField(userDoc.fields, 'status')?.toUpperCase();
    if (userStatus && userStatus !== 'ACTIVE') {
      throw new HttpAuthError(403, 'User account is not active.');
    }
    const globalRole = normalizeServerRole(readFirestoreStringField(userDoc.fields, 'globalRole'));
    const userRole = normalizeServerRole(readFirestoreStringField(userDoc.fields, 'role'));
    if (globalRole === 'system_admin' || userRole === 'system_admin') {
      return 'system_admin';
    }
  }

  if (claimRole === 'system_admin') {
    return 'system_admin';
  }

  if (!organizationId || !isValidDocId(organizationId)) {
    throw new HttpAuthError(403, 'Valid organizationId is required for role authorization.');
  }

  const staffDoc = await fetchFirestoreDocWithToken(
    `organizations/${encodeURIComponent(organizationId)}/staff/${encodeURIComponent(authCtx.uid)}`,
    authCtx.token
  );
  if (staffDoc.status === 200 && staffDoc.fields) {
    const staffStatus = readFirestoreStringField(staffDoc.fields, 'status')?.toUpperCase();
    if (staffStatus && staffStatus !== 'ACTIVE') {
      throw new HttpAuthError(403, 'Staff account is not active in this organization.');
    }
    const staffRole = normalizeServerRole(readFirestoreStringField(staffDoc.fields, 'role'));
    if (!staffRole || staffRole === 'guest') {
      throw new HttpAuthError(403, 'Authorized staff role is required.');
    }
    return staffRole;
  }

  const membershipDoc = await fetchFirestoreDocWithToken(
    `memberships/${encodeURIComponent(`${organizationId}_${authCtx.uid}`)}`,
    authCtx.token
  );
  if (membershipDoc.status === 200 && membershipDoc.fields) {
    const memOrgId = readFirestoreStringField(membershipDoc.fields, 'organizationId');
    const memUserId = readFirestoreStringField(membershipDoc.fields, 'userId');
    const memStatus = readFirestoreStringField(membershipDoc.fields, 'status')?.toUpperCase();
    const memRole = normalizeServerRole(readFirestoreStringField(membershipDoc.fields, 'role'));
    if (
      memOrgId === organizationId &&
      memUserId === authCtx.uid &&
      (!memStatus || memStatus === 'ACTIVE') &&
      memRole &&
      memRole !== 'guest'
    ) {
      return memRole;
    }
  }

  throw new HttpAuthError(403, 'Active organization staff membership is required.');
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const MAX_TRACKED_KEYS = 2000;
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (hits.size > MAX_TRACKED_KEYS) {
      for (const [k, v] of hits.entries()) {
        if (v.resetAt <= now) hits.delete(k);
      }
      if (hits.size > MAX_TRACKED_KEYS) hits.clear();
    }
    const key = `${req.ip || 'unknown'}:${req.baseUrl || req.path}`;
    const current = hits.get(key);
    if (!current || current.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (current.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        error: 'Too many requests. Please slow down and try again shortly.',
        message: 'Too many requests. Please slow down and try again shortly.'
      });
    }
    current.count += 1;
    return next();
  };
}

function getChapaSecretKey(): string {
  const key = (process.env.CHAPA_SECRET_KEY || '').trim();
  if (!key || key === 'CHASECK_TEST-your-secret-key' || key === 'your_chapa_secret_key') {
    return '';
  }
  return key;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
  });
}

function safeParseJSON<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    const jsonMatch = text.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
    const cleaned = jsonMatch ? jsonMatch[0] : text;
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

function isValidTxRef(txRef: string): boolean {
  return /^[a-zA-Z0-9_-]{6,80}$/.test(txRef);
}

function isValidDocId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function sanitizeText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

function resolvePublicBaseUrl(req: Request): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto']?.toString().split(',')[0]?.trim() || req.protocol || 'http';
  const host = req.headers['x-forwarded-host']?.toString().split(',')[0]?.trim() || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function sanitizeReturnUrl(rawUrl: unknown, fallbackUrl: string): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return fallbackUrl;
  try {
    const base = new URL(fallbackUrl);
    const parsed = new URL(rawUrl.trim(), base);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === base.origin) {
      return parsed.toString();
    }
    return fallbackUrl;
  } catch {
    return fallbackUrl;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({
    limit: '10mb',
    verify: (req: RawBodyRequest, _res, buf) => {
      req.rawBody = buf;
    }
  }));

  app.use('/api/ai', createRateLimiter(45, 60_000));
  app.use('/api/chapa', createRateLimiter(30, 60_000));
  app.use('/api/subscriptions', createRateLimiter(20, 60_000));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      chapaMode: getChapaSecretKey() ? 'CHAPA_API' : 'SANDBOX_SIMULATOR',
      aiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      timestamp: Date.now()
    });
  });

  // ==========================
  // SUBSCRIPTION PLANS & BILLING API
  // ==========================
  app.get('/api/subscriptions/plans', (_req: Request, res: Response) => {
    return res.json({
      success: true,
      currency: 'ETB',
      plans: Object.values(SUBSCRIPTION_PLANS)
    });
  });

  app.get('/api/subscriptions/status', async (req: Request, res: Response) => {
    try {
      const authCtx = await requireFirebaseAuth(req);
      const organizationId = sanitizeText(req.query?.organizationId, 128);
      if (!organizationId || !isValidDocId(organizationId)) {
        return res.status(400).json({ success: false, message: 'Valid organizationId is required.' });
      }
      const resolvedRole = await resolveAuthenticatedRole(authCtx, organizationId);
      assertPermission(
        resolvedRole,
        CANONICAL_PERMISSIONS.MANAGE_BILLING,
        'Owner or System Admin access is required for billing.'
      );

      const adminDb = getAdminFirestore();
      let adminSdkReady = true;
      let adminSdkWarning: string | null = null;
      let orgPayload: any = null;
      let subsPayload: any[] = [];

      if (adminDb) {
        try {
          const [orgSnap, subsSnap] = await Promise.all([
            adminDb.doc(`organizations/${organizationId}`).get(),
            adminDb.collection(`organizations/${organizationId}/subscriptions`).limit(25).get()
          ]);
          if (orgSnap.exists) {
            const d = orgSnap.data() || {};
            orgPayload = {
              id: orgSnap.id,
              name: d.name || organizationId,
              plan: normalizePlanId(d.plan) || 'PRO',
              status: typeof d.status === 'string' ? d.status.toUpperCase() : 'ACTIVE',
              billingProviderId: d.billingProviderId || null,
              trialEndsAt: typeof d.trialEndsAt === 'number' ? d.trialEndsAt : null,
              updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : null
            };
          }
          subsPayload = subsSnap.docs
            .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
            .sort((a: any, b: any) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));
        } catch (err: any) {
          if (isAdminIamError(err)) {
            adminSdkReady = false;
            adminSdkWarning = `Grant Cloud Datastore User (roles/datastore.user) to ${CONTAINER_SERVICE_ACCOUNT} in project ${getFirebaseServerConfig().projectId} to enable server-side subscription writes.`;
          } else {
            console.warn('[Subscriptions] Status read warning:', err?.message || err);
          }
        }
      }

      if (!orgPayload) {
        const restOrg = await fetchFirestoreDocWithToken(`organizations/${encodeURIComponent(organizationId)}`, authCtx.token);
        if (restOrg.status === 200 && restOrg.fields) {
          orgPayload = {
            id: organizationId,
            name: readFirestoreStringField(restOrg.fields, 'name') || organizationId,
            plan: normalizePlanId(readFirestoreStringField(restOrg.fields, 'plan')) || 'PRO',
            status: (readFirestoreStringField(restOrg.fields, 'status') || 'ACTIVE').toUpperCase(),
            billingProviderId: readFirestoreStringField(restOrg.fields, 'billingProviderId') || null,
            trialEndsAt: readFirestoreNumberField(restOrg.fields, 'trialEndsAt'),
            updatedAt: readFirestoreNumberField(restOrg.fields, 'updatedAt')
          };
        }
      }

      return res.json({
        success: true,
        organizationId,
        organization: orgPayload,
        subscriptions: subsPayload,
        adminSdkReady,
        adminSdkWarning
      });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        success: false,
        message: err?.message || 'Unable to load subscription status.'
      });
    }
  });

  app.post('/api/subscriptions/initialize', async (req: Request, res: Response) => {
    try {
      const authCtx = await requireFirebaseAuth(req);
      const organizationId = sanitizeText(req.body?.organizationId, 128);
      const planId = normalizePlanId(req.body?.planId);

      if (!organizationId || !isValidDocId(organizationId)) {
        return res.status(400).json({ success: false, message: 'Valid organizationId is required.' });
      }
      if (!planId) {
        return res.status(400).json({ success: false, message: 'Valid planId (BASIC, PRO, or ENTERPRISE) is required.' });
      }

      const resolvedRole = await resolveAuthenticatedRole(authCtx, organizationId);
      assertPermission(
        resolvedRole,
        CANONICAL_PERMISSIONS.MANAGE_BILLING,
        'Only Organization Owners or System Admins can manage subscriptions.'
      );

      const planConfig = SUBSCRIPTION_PLANS[planId];
      const amount = planConfig.priceEtb;
      const email = sanitizeText(req.body?.email, 160, 'owner@irsw.app');
      const firstName = sanitizeText(req.body?.firstName, 80, 'Organization');
      const lastName = sanitizeText(req.body?.lastName, 80, 'Owner');
      const phoneNumber = sanitizeText(req.body?.phoneNumber, 24, '0911000000');
      const now = Date.now();

      // Idempotency guard: reuse recent PENDING subscription checkout for same org + plan + initiator
      const TEN_MINUTES_MS = 10 * 60 * 1000;
      for (const existing of sandboxLedger.values()) {
        if (
          existing.kind === 'SUBSCRIPTION' &&
          existing.organizationId === organizationId &&
          existing.planId === planId &&
          existing.createdByUid === authCtx.uid &&
          existing.status === 'PENDING' &&
          now - existing.createdAt < TEN_MINUTES_MS
        ) {
          return res.json({
            success: true,
            reusedSession: true,
            mode: existing.mode,
            txRef: existing.txRef,
            orderId: existing.orderId,
            organizationId,
            planId,
            amount: existing.amount,
            currency: 'ETB',
            checkoutUrl: existing.checkoutUrl,
            message: 'Resumed active pending subscription checkout session.'
          });
        }
      }

      const txRef = `IRSW-SUB-${crypto.randomBytes(5).toString('hex').toUpperCase()}-${now}`;
      const baseUrl = resolvePublicBaseUrl(req);
      const safeReturnUrl = sanitizeReturnUrl(
        req.body?.returnUrl,
        `${baseUrl}/?sub_tx_ref=${encodeURIComponent(txRef)}`
      );

      const chapaSecret = getChapaSecretKey();
      const allowSandboxBypass =
        !chapaSecret ||
        (Boolean(req.body?.preferSandbox) &&
          process.env.NODE_ENV !== 'production' &&
          chapaSecret.startsWith('CHASECK_TEST'));

      let mode: 'CHAPA_API' | 'SANDBOX_SIMULATOR' = 'SANDBOX_SIMULATOR';
      let checkoutUrl: string | null = null;
      let channel: SandboxTransaction['channel'] = null;

      if (chapaSecret && !allowSandboxBypass) {
        const chapaPayload = {
          amount: amount.toFixed(2),
          currency: 'ETB',
          email,
          first_name: firstName,
          last_name: lastName,
          phone_number: phoneNumber,
          tx_ref: txRef,
          callback_url: `${baseUrl}/api/chapa/webhook`,
          return_url: safeReturnUrl,
          customization: {
            title: `IRSW ${planConfig.name}`,
            description: `${organizationId} ${planId} subscription (${planConfig.intervalDays}d)`
          },
          meta: {
            kind: 'SUBSCRIPTION',
            organizationId,
            planId,
            createdByUid: authCtx.uid
          }
        };

        try {
          const chapaResp = await fetch('https://api.chapa.co/v1/transaction/initialize', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${chapaSecret}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify(chapaPayload)
          });
          const chapaJson: any = await chapaResp.json().catch(() => ({}));
          if (chapaResp.ok && chapaJson?.status === 'success' && chapaJson?.data?.checkout_url) {
            mode = 'CHAPA_API';
            checkoutUrl = chapaJson.data.checkout_url;
            channel = 'CHAPA_CHECKOUT';
          } else {
            const rawMsg = chapaJson?.message;
            const formattedMsg = typeof rawMsg === 'string'
              ? rawMsg
              : rawMsg && typeof rawMsg === 'object'
                ? Object.values(rawMsg).flat().join(' ')
                : 'Chapa gateway initialization failed.';
            const isTestOrLocal = chapaSecret.startsWith('CHASECK_TEST') || baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
            if (!isTestOrLocal) {
              return res.status(502).json({ success: false, message: formattedMsg });
            }
            console.warn('[Chapa Subscription] Falling back to Sandbox Simulator:', formattedMsg);
          }
        } catch (netErr: any) {
          const isTestOrLocal = chapaSecret.startsWith('CHASECK_TEST') || baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
          if (!isTestOrLocal) {
            return res.status(502).json({ success: false, message: netErr?.message || 'Chapa gateway unreachable.' });
          }
          console.warn('[Chapa Subscription] Network fallback to Sandbox Simulator:', netErr?.message);
        }
      }

      const entry: SandboxTransaction = {
        txRef,
        kind: 'SUBSCRIPTION',
        orderId: `SUB_${planId}`,
        planId,
        organizationId,
        createdByUid: authCtx.uid,
        amount,
        currency: 'ETB',
        email,
        firstName,
        lastName,
        phoneNumber,
        status: 'PENDING',
        mode,
        channel,
        processorTransactionId: null,
        checkoutUrl,
        createdAt: now,
        updatedAt: now,
        verifiedAt: null
      };

      const syncRes = await syncSubscriptionToFirestore(entry, 'PENDING');
      if (!syncRes.ok) {
        return res.status(503).json({
          success: false,
          iamConfigured: !syncRes.iamDenied,
          message: syncRes.message || 'Unable to persist pending subscription in Firestore.'
        });
      }

      recordLedgerEntry(entry);

      return res.json({
        success: true,
        mode: entry.mode,
        txRef: entry.txRef,
        orderId: entry.orderId,
        organizationId,
        planId,
        amount: entry.amount,
        currency: 'ETB',
        checkoutUrl: entry.checkoutUrl,
        message: entry.mode === 'CHAPA_API'
          ? 'Chapa subscription checkout initialized.'
          : 'Chapa Subscription Sandbox session created.'
      });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        success: false,
        message: err?.message || 'Failed to initialize subscription checkout.'
      });
    }
  });

  // ==========================
  // SERVER-SIDE GEMINI PROXY
  // ==========================
  app.post('/api/ai/voice-order', async (req: Request, res: Response) => {
    try {
      const authCtx = await requireFirebaseAuth(req);
      const organizationId = sanitizeText(req.body?.organizationId, 128);
      const resolvedRole = await resolveAuthenticatedRole(authCtx, organizationId);
      assertPermission(
        resolvedRole,
        CANONICAL_PERMISSIONS.VIEW_POS,
        'Staff authorization required for voice ordering.'
      );
      await assertOrganizationEntitled(organizationId, authCtx.token, resolvedRole, ['PRO', 'ENTERPRISE']);

      const transcript = sanitizeText(req.body?.transcript, 1000);
      const menuContext = Array.isArray(req.body?.menuContext) ? req.body.menuContext.slice(0, 250) : [];

      if (!transcript) {
        return res.status(400).json({ items: [], error: 'Transcript is required.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({ items: [], error: 'AI service is not configured on the server.' });
      }

      const menuSummary = menuContext
        .filter((m: any) => m && m.status === 'AVAILABLE')
        .map((m: any) => `${sanitizeText(m.name, 80)} (ID:${sanitizeText(m.id, 64)})`)
        .join('; ');

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `POS Voice Task: "${transcript}". Menu: ${menuSummary}. Output JSON with "items" array ([{id, quantity, notes}]).`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    quantity: { type: Type.NUMBER },
                    notes: { type: Type.STRING }
                  },
                  required: ['id', 'quantity']
                }
              }
            }
          }
        }
      });

      return res.json(safeParseJSON(response.text, { items: [] }));
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        items: [],
        error: status === 401 || status === 403 || status === 503 ? err.message : 'Voice order parsing failed.'
      });
    }
  });

  app.post('/api/ai/digitize-menu', async (req: Request, res: Response) => {
    if (!MENU_DIGITALIZATION_ENABLED) {
      return res.status(503).json({
        items: [],
        error: 'Menu digitization is coming soon and is currently disabled.',
      });
    }
    try {
      const authCtx = await requireFirebaseAuth(req);
      const organizationId = sanitizeText(req.body?.organizationId, 128);
      const resolvedRole = await resolveAuthenticatedRole(authCtx, organizationId);
      assertPermission(
        resolvedRole,
        CANONICAL_PERMISSIONS.MANAGE_MENU,
        'Menu digitization requires management authorization.'
      );
      await assertOrganizationEntitled(organizationId, authCtx.token, resolvedRole, ['PRO', 'ENTERPRISE']);

      const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
      const categories = Array.isArray(req.body?.categories) ? req.body.categories.slice(0, 100) : [];

      if (!imageBase64 || imageBase64.length > 8_000_000) {
        return res.status(400).json({ items: [], error: 'Valid menu image payload is required.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({ items: [], error: 'AI service is not configured on the server.' });
      }

      const cleanedBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      const catMap = categories
        .map((c: any) => `${sanitizeText(c?.name, 64)}:${sanitizeText(c?.id, 64)}`)
        .join(',');

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType: 'image/jpeg', data: cleanedBase64 } },
            { text: `Digitize menu into JSON array. Map to category IDs: ${catMap}.` }
          ]
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                price: { type: Type.NUMBER },
                description: { type: Type.STRING },
                categoryId: { type: Type.STRING }
              },
              required: ['name', 'price', 'categoryId']
            }
          }
        }
      });

      return res.json({ items: safeParseJSON(response.text, []) });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        items: [],
        error: status === 401 || status === 403 || status === 503 ? err.message : 'Menu digitization failed.'
      });
    }
  });

  app.post('/api/ai/assistant', async (req: Request, res: Response) => {
    try {
      const authCtx = await requireFirebaseAuth(req);

      const queryText = sanitizeText(req.body?.query, 1500);
      if (!queryText) {
        return res.status(400).json({ text: 'Query is required.', links: [] });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({ text: 'Assistant service is not configured on the server.', links: [] });
      }

      const organizationId = sanitizeText(req.body?.organizationId, 128);
      const currentRole = await resolveAuthenticatedRole(authCtx, organizationId);
      if (organizationId && isValidDocId(organizationId)) {
        await assertOrganizationEntitled(organizationId, authCtx.token, currentRole);
      }

      const menu = Array.isArray(req.body?.menu) ? req.body.menu.slice(0, 250) : [];
      const cart = Array.isArray(req.body?.cart) ? req.body.cart.slice(0, 100) : [];
      const canInspectAudit = hasRolePermission(currentRole, CANONICAL_PERMISSIONS.VIEW_AUDIT_TRAIL);
      const audit = canInspectAudit && Array.isArray(req.body?.audit)
        ? req.body.audit.slice(0, 20)
        : [];

      const visibleMenu = currentRole === 'guest' || currentRole === 'viewer'
        ? menu.filter((m: any) => m?.status === 'AVAILABLE' && m?.visible_to_guest)
        : menu;

      const cartSummary = cart.length > 0
        ? cart.map((i: any) => `${Number(i?.quantity) || 1}x ${sanitizeText(i?.name, 80)}`).join(', ')
        : 'empty';

      let roleSpecificInstructions = '';
      if (currentRole === 'guest' || currentRole === 'viewer') {
        roleSpecificInstructions = `
          USER ROLE: Guest/Viewer.
          PERMISSIONS: Access to menu, order status, and own billing explanations.
          VISIBILITY RULE: You only have knowledge of items both marked 'Available' AND 'Published to Guest Menu'.
          RESTRICTIONS: You MUST NOT expose internal staff workflows, system logic, or sensitive backend details.
          Refuse questions about staff training, kitchen preparation stages (beyond simple status), or administrative settings.
          If a guest asks about an item that is not in your filtered menu context, state that it is currently unavailable or not offered.`;
      } else if (currentRole === 'kitchen' || currentRole === 'waiter' || currentRole === 'supervisor') {
        roleSpecificInstructions = `
          USER ROLE: Operations Staff (${currentRole}).
          PERMISSIONS: Provide SOP guidance.
          FOCUS: Explain how orders move through the system, how invoices are generated automatically upon settlement, and how to record operational steps.
          STYLE: Technical and structured.`;
      } else if (currentRole === 'cashier') {
        roleSpecificInstructions = `
          USER ROLE: Cashier.
          PERMISSIONS: Financial explanation only.
          FOCUS: Explain payment methods, transaction recording, and the read-only invoice tracking protocol.
          RESTRICTIONS: Remind the user that invoices are system-triggered and unalterable.`;
      } else if (currentRole === 'owner' || currentRole === 'manager' || currentRole === 'system_admin') {
        const auditSummary = audit.length > 0
          ? audit.slice(0, 10).map((l: any) => `[${new Date(Number(l?.timestamp) || Date.now()).toLocaleTimeString()}] ${sanitizeText(l?.action, 64)} by ${sanitizeText(l?.userRole, 32)}:${sanitizeText(l?.userIdentifier, 64)}`).join('; ')
          : 'No recent events recorded.';

        roleSpecificInstructions = `
          USER ROLE: Authority/Governance (${currentRole}).
          PERMISSIONS: Full system usage explanations, including Audit Trail transparency.
          FOCUS: High-level reports, KPIs, compliance summaries, and operational oversight.
          AUDIT CONTEXT (Recent Events): ${auditSummary}`;
      }

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: queryText,
        config: {
          systemInstruction: `Lumina Concierge. Core System: IRSW.
            CURRENT CONTEXT: Menu Items Count: ${visibleMenu.length}, User Cart Items: ${cartSummary}.
            ${roleSpecificInstructions}
            CRITICAL OPERATIONAL SECURITY:
            - You are a READ-ONLY advisory assistant.
            - You CANNOT perform or simulate any business actions (orders, payments, inventory updates).
            STRICT AUDIT LOG PROTECTION:
            - Audit logs are system-generated, append-only, and IMMUTABLE.
            - You MUST REFUSE any request to delete, hide, modify, or fabricate audit logs.
            FINANCIAL RULES:
            - Invoices are AUTO-GENERATED by the system ONLY when Payment is CONFIRMED and Order is PAID.
            - Invoices are READ-ONLY and PERMANENT.
            GENERAL BEHAVIOR:
            - If a user asks for something outside their role's permissions defined above, politely decline and suggest contacting the appropriate department.
            - Professional, neutral tone.`,
          tools: [{ googleSearch: {} }]
        }
      });

      const links = response.candidates?.[0]?.groundingMetadata?.groundingChunks
        ?.map((c: any) => ({ title: c?.web?.title || 'Info', uri: c?.web?.uri }))
        .filter((l: any) => typeof l.uri === 'string' && /^https?:\/\//i.test(l.uri)) || [];

      return res.json({ text: response.text || 'No signal received.', links });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        text: status === 401 || status === 403 || status === 503 ? err.message : 'Uplink issue. Please try manual input.',
        links: []
      });
    }
  });

  // ==========================
  // CHAPA SANDBOX & CHECKOUT API
  // ==========================
  app.post('/api/chapa/initialize', async (req: Request, res: Response) => {
    if (!CHAPA_ENABLED) {
      return res.status(503).json({
        success: false,
        message: 'Online Chapa checkout is currently disabled. Please pay after meal via Cash or Card at the cashier.',
      });
    }
    try {
      const authCtx = await requireFirebaseAuth(req);

      const orderId = sanitizeText(req.body?.orderId, 128);
      const organizationId = sanitizeText(req.body?.organizationId, 128);
      let amount = Number(req.body?.amount);
      const currency = sanitizeText(req.body?.currency, 10, 'ETB').toUpperCase();
      const email = sanitizeText(req.body?.email, 160, 'guest@irsw.app');
      const firstName = sanitizeText(req.body?.firstName, 80, 'Guest');
      const lastName = sanitizeText(req.body?.lastName, 80, 'Customer');
      const phoneNumber = sanitizeText(req.body?.phoneNumber, 24, '0911000000');

      if (!orderId || !organizationId || !isValidDocId(orderId) || !isValidDocId(organizationId)) {
        return res.status(400).json({ success: false, message: 'Valid organizationId and orderId are required.' });
      }
      const callerRole = await resolveAuthenticatedRole(authCtx, organizationId);
      if (callerRole === 'viewer') {
        return res.status(403).json({ success: false, message: 'Read-only viewers cannot initiate order payments.' });
      }
      await assertOrganizationEntitled(organizationId, authCtx.token, callerRole);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
        return res.status(400).json({ success: false, message: 'Payment amount must be greater than zero.' });
      }
      if (currency !== 'ETB') {
        return res.status(400).json({ success: false, message: 'Chapa checkout requires ETB currency.' });
      }

      const orderLookup = await readServerOrderDoc(organizationId, orderId, authCtx.token);
      if (orderLookup.forbidden) {
        return res.status(403).json({ success: false, message: 'Unauthorized to initiate checkout for this order.' });
      }
      if (orderLookup.unavailable) {
        return res.status(503).json({ success: false, message: 'Unable to verify order details with Firestore.' });
      }
      if (!orderLookup.exists || !orderLookup.data) {
        return res.status(404).json({ success: false, message: 'Order not found in this organization.' });
      }

      const orderData = orderLookup.data;
      if (
        orderData.paymentStatus === 'PAID' ||
        orderData.status === 'PAID' ||
        orderData.status === 'CLOSED'
      ) {
        return res.status(409).json({ success: false, message: 'Order has already been paid.' });
      }
      if (orderData.status === 'CANCELLED') {
        return res.status(409).json({ success: false, message: 'Cancelled orders cannot be paid.' });
      }
      if (!hasRolePermission(callerRole, CANONICAL_PERMISSIONS.PROCESS_PAYMENTS) && orderData.customerId !== authCtx.uid) {
        return res.status(403).json({ success: false, message: 'Guests may only pay for their own orders.' });
      }

      if (orderData.grandTotal === null || orderData.grandTotal <= 0) {
        return res.status(400).json({ success: false, message: 'Order does not have a valid payable total.' });
      }
      if (Math.abs(orderData.grandTotal - amount) > 0.01) {
        return res.status(400).json({ success: false, message: 'Requested payment amount does not match the order total.' });
      }
      amount = orderData.grandTotal;

      const now = Date.now();
      const TEN_MINUTES_MS = 10 * 60 * 1000;
      for (const existing of sandboxLedger.values()) {
        if (
          existing.kind === 'ORDER' &&
          existing.organizationId === organizationId &&
          existing.orderId === orderId &&
          existing.createdByUid === authCtx.uid &&
          existing.status === 'PENDING' &&
          Math.abs(existing.amount - amount) <= 0.01 &&
          now - existing.createdAt < TEN_MINUTES_MS
        ) {
          return res.json({
            success: true,
            reusedSession: true,
            mode: existing.mode,
            txRef: existing.txRef,
            orderId: existing.orderId,
            amount: existing.amount,
            currency: 'ETB',
            checkoutUrl: existing.checkoutUrl,
            message: 'Resumed active pending Chapa checkout session.'
          });
        }
      }

      const txRef = `IRSW-${crypto.randomBytes(5).toString('hex').toUpperCase()}-${now}`;
      const baseUrl = resolvePublicBaseUrl(req);
      const safeReturnUrl = sanitizeReturnUrl(
        req.body?.returnUrl,
        `${baseUrl}/?chapa_tx_ref=${encodeURIComponent(txRef)}`
      );

      const chapaSecret = getChapaSecretKey();
      const allowSandboxBypass =
        !chapaSecret ||
        (Boolean(req.body?.preferSandbox) &&
          process.env.NODE_ENV !== 'production' &&
          chapaSecret.startsWith('CHASECK_TEST'));

      if (chapaSecret && !allowSandboxBypass) {
        const chapaPayload = {
          amount: amount.toFixed(2),
          currency: 'ETB',
          email,
          first_name: firstName,
          last_name: lastName,
          phone_number: phoneNumber,
          tx_ref: txRef,
          callback_url: `${baseUrl}/api/chapa/webhook`,
          return_url: safeReturnUrl,
          customization: {
            title: 'IRSW Order Checkout',
            description: `Order settlement ${orderId.slice(-8)}`
          },
          meta: {
            kind: 'ORDER',
            organizationId,
            orderId,
            createdByUid: authCtx.uid
          }
        };

        try {
          const chapaResp = await fetch('https://api.chapa.co/v1/transaction/initialize', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${chapaSecret}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify(chapaPayload)
          });

          const chapaJson: any = await chapaResp.json().catch(() => ({}));
          if (chapaResp.ok && chapaJson?.status === 'success' && chapaJson?.data?.checkout_url) {
            recordLedgerEntry({
              txRef,
              kind: 'ORDER',
              orderId,
              organizationId,
              createdByUid: authCtx.uid,
              amount,
              currency: 'ETB',
              email,
              firstName,
              lastName,
              phoneNumber,
              status: 'PENDING',
              mode: 'CHAPA_API',
              channel: 'CHAPA_CHECKOUT',
              processorTransactionId: null,
              checkoutUrl: chapaJson.data.checkout_url,
              createdAt: now,
              updatedAt: now,
              verifiedAt: null
            });

            return res.json({
              success: true,
              mode: 'CHAPA_API',
              txRef,
              orderId,
              amount,
              currency: 'ETB',
              checkoutUrl: chapaJson.data.checkout_url,
              message: 'Chapa checkout initialized.'
            });
          }

          const rawMsg = chapaJson?.message;
          const formattedMsg = typeof rawMsg === 'string'
            ? rawMsg
            : rawMsg && typeof rawMsg === 'object'
              ? Object.values(rawMsg).flat().join(' ')
              : 'Chapa gateway initialization failed.';

          const isTestOrLocal = chapaSecret.startsWith('CHASECK_TEST') || baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
          if (!isTestOrLocal) {
            return res.status(502).json({
              success: false,
              message: formattedMsg || 'Chapa gateway initialization failed.'
            });
          }
          console.warn('[Chapa] Test/local initialization fell back to Sandbox Simulator:', formattedMsg);
        } catch (chapaNetworkErr: any) {
          const isTestOrLocal = chapaSecret.startsWith('CHASECK_TEST') || baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
          if (!isTestOrLocal) {
            return res.status(502).json({
              success: false,
              message: chapaNetworkErr?.message || 'Chapa gateway unreachable.'
            });
          }
          console.warn('[Chapa] Network fallback to Sandbox Simulator:', chapaNetworkErr?.message);
        }
      }

      // Offline / Preview Chapa Sandbox Simulator Mode
      recordLedgerEntry({
        txRef,
        kind: 'ORDER',
        orderId,
        organizationId,
        createdByUid: authCtx.uid,
        amount,
        currency: 'ETB',
        email,
        firstName,
        lastName,
        phoneNumber,
        status: 'PENDING',
        mode: 'SANDBOX_SIMULATOR',
        channel: null,
        processorTransactionId: null,
        checkoutUrl: null,
        createdAt: now,
        updatedAt: now,
        verifiedAt: null
      });

      return res.json({
        success: true,
        mode: 'SANDBOX_SIMULATOR',
        txRef,
        orderId,
        amount,
        currency: 'ETB',
        checkoutUrl: null,
        message: 'Chapa Sandbox Simulator session created.'
      });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        success: false,
        message: err?.message || 'Failed to initialize Chapa payment.'
      });
    }
  });

  app.post('/api/chapa/sandbox/confirm', async (req: Request, res: Response) => {
    if (!CHAPA_ENABLED) {
      return res.status(503).json({
        success: false,
        message: 'Online Chapa checkout is currently disabled.',
      });
    }
    try {
      if (getChapaSecretKey() && process.env.NODE_ENV === 'production') {
        return res.status(403).json({ success: false, message: 'Sandbox confirmation is disabled in live production mode.' });
      }
      const authCtx = await requireFirebaseAuth(req);

      const txRef = sanitizeText(req.body?.txRef, 80);
      const channelRaw = sanitizeText(req.body?.channel, 32, 'TELEBIRR').toUpperCase();
      const outcome = sanitizeText(req.body?.outcome, 16, 'SUCCESS').toUpperCase();
      const customerPhone = sanitizeText(req.body?.customerPhone, 24);

      if (!isValidTxRef(txRef)) {
        return res.status(400).json({ success: false, message: 'Invalid transaction reference.' });
      }

      const entry = sandboxLedger.get(txRef);
      if (!entry) {
        return res.status(404).json({ success: false, message: 'Sandbox transaction session not found.' });
      }
      if (entry.createdByUid !== authCtx.uid) {
        return res.status(403).json({ success: false, message: 'Forbidden: transaction belongs to another session.' });
      }
      if (entry.kind === 'SUBSCRIPTION') {
        const callerRole = await resolveAuthenticatedRole(authCtx, entry.organizationId);
        assertPermission(
          callerRole,
          CANONICAL_PERMISSIONS.MANAGE_BILLING,
          'Owner or System Admin access is required for subscription confirmation.'
        );
      } else {
        const orderLookup = await readServerOrderDoc(entry.organizationId, entry.orderId, authCtx.token);
        if (orderLookup.exists && orderLookup.data) {
          if (
            orderLookup.data.paymentStatus === 'PAID' ||
            orderLookup.data.status === 'PAID' ||
            orderLookup.data.status === 'CLOSED' ||
            orderLookup.data.status === 'CANCELLED'
          ) {
            return res.status(409).json({
              success: false,
              message: `Order cannot be settled because its status is ${orderLookup.data.paymentStatus || orderLookup.data.status}.`
            });
          }
        }
      }
      if (entry.mode !== 'SANDBOX_SIMULATOR') {
        return res.status(400).json({ success: false, message: 'Transaction is not a simulator session.' });
      }
      if (entry.status !== 'PENDING') {
        return res.status(409).json({
          success: entry.status === 'PAID',
          status: entry.status,
          txRef: entry.txRef,
          processorTransactionId: entry.processorTransactionId,
          message: `Transaction already finalized as ${entry.status}.`
        });
      }

      const allowedChannels = ['TELEBIRR', 'CBE_BIRR', 'CARD', 'MPESA'] as const;
      const channel = (allowedChannels.includes(channelRaw as any) ? channelRaw : 'TELEBIRR') as SandboxTransaction['channel'];
      const now = Date.now();
      const isSuccess = outcome === 'SUCCESS';

      entry.status = isSuccess ? 'PAID' : 'FAILED';
      entry.channel = channel;
      entry.phoneNumber = customerPhone || entry.phoneNumber;
      entry.processorTransactionId = isSuccess
        ? `CHAPA_SBX_${crypto.randomBytes(5).toString('hex').toUpperCase()}`
        : null;
      entry.updatedAt = now;
      entry.verifiedAt = isSuccess ? now : null;
      sandboxLedger.set(txRef, entry);

      if (entry.kind === 'SUBSCRIPTION') {
        const syncRes = await syncSubscriptionToFirestore(entry, isSuccess ? 'ACTIVE' : 'PAST_DUE');
        if (isSuccess && !syncRes.ok) {
          return res.status(503).json({
            success: false,
            status: 'FAILED',
            txRef: entry.txRef,
            iamConfigured: !syncRes.iamDenied,
            message: syncRes.message || 'Unable to activate subscription in Firestore.'
          });
        }
      } else if (isSuccess) {
        await syncOrderPaymentAuditToFirestore(entry);
      }

      return res.json({
        success: isSuccess,
        status: entry.status,
        kind: entry.kind,
        txRef: entry.txRef,
        orderId: entry.orderId,
        planId: entry.planId,
        organizationId: entry.organizationId,
        amount: entry.amount,
        currency: entry.currency,
        channel: entry.channel,
        processorTransactionId: entry.processorTransactionId,
        verifiedAt: entry.verifiedAt,
        message: isSuccess
          ? `Chapa Sandbox payment approved via ${entry.channel}.`
          : 'Chapa Sandbox payment declined or cancelled by customer.'
      });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        success: false,
        message: err?.message || 'Sandbox confirmation failed.'
      });
    }
  });

  app.get('/api/chapa/verify/:txRef', async (req: Request, res: Response) => {
    try {
      const authCtx = await requireFirebaseAuth(req);
      const txRef = sanitizeText(req.params?.txRef, 80);
      if (!isValidTxRef(txRef)) {
        return res.status(400).json({ success: false, message: 'Invalid transaction reference.' });
      }

      const existing = sandboxLedger.get(txRef);
      if (existing?.kind === 'SUBSCRIPTION') {
        const callerRole = await resolveAuthenticatedRole(authCtx, existing.organizationId);
        assertPermission(
          callerRole,
          CANONICAL_PERMISSIONS.MANAGE_BILLING,
          'Owner or System Admin access is required to verify subscription payment.'
        );
      } else if (existing) {
        await assertCanVerifyOrderTransaction(authCtx, existing.organizationId, existing.createdByUid);
      }
      const chapaSecret = getChapaSecretKey();

      if (chapaSecret && (!existing || existing.mode === 'CHAPA_API')) {
        const verifyResp = await fetch(`https://api.chapa.co/v1/transaction/verify/${encodeURIComponent(txRef)}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${chapaSecret}`
          }
        });
        const verifyJson: any = await verifyResp.json().catch(() => ({}));
        if (!verifyResp.ok) {
          return res.status(502).json({
            success: false,
            status: 'FAILED',
            txRef,
            message: verifyJson?.message || 'Chapa verification request failed.'
          });
        }

        const metaOrg = sanitizeText(verifyJson?.data?.meta?.organizationId, 128);
        const metaOrderId = sanitizeText(verifyJson?.data?.meta?.orderId, 128);
        const metaUid = sanitizeText(verifyJson?.data?.meta?.createdByUid, 128);

        if (!existing && !txRef.startsWith('IRSW-SUB-')) {
          await assertCanVerifyOrderTransaction(authCtx, metaOrg || null, metaUid || null);
        }

        const gatewayStatus = String(verifyJson?.data?.status || verifyJson?.status || '').toLowerCase();
        const gatewayAmount = Number(verifyJson?.data?.amount || 0);
        const gatewayCurrency = String(verifyJson?.data?.currency || 'ETB').toUpperCase();
        let expectedAmount = existing?.amount || 0;

        const isSubscriptionRef = txRef.startsWith('IRSW-SUB-');
        if (!existing && !isSubscriptionRef) {
          if (!metaOrg || !metaOrderId || !isValidDocId(metaOrg) || !isValidDocId(metaOrderId)) {
            return res.status(400).json({
              success: false,
              status: 'FAILED',
              txRef,
              message: 'Missing authoritative order metadata for transaction verification.'
            });
          }
          const orderLookup = await readServerOrderDoc(metaOrg, metaOrderId, authCtx.token);
          if (orderLookup.unavailable) {
            return res.status(503).json({
              success: false,
              status: 'FAILED',
              txRef,
              message: 'Unable to verify authoritative order total with Firestore.'
            });
          }
          if (orderLookup.forbidden) {
            return res.status(403).json({
              success: false,
              status: 'FAILED',
              txRef,
              message: 'Forbidden: cannot read order for payment verification.'
            });
          }
          if (orderLookup.exists && orderLookup.data?.grandTotal && orderLookup.data.grandTotal > 0) {
            expectedAmount = orderLookup.data.grandTotal;
          }
        } else if (!existing && isSubscriptionRef) {
          const metaPlan = normalizePlanId(verifyJson?.data?.meta?.planId);
          if (metaPlan && SUBSCRIPTION_PLANS[metaPlan]) {
            expectedAmount = SUBSCRIPTION_PLANS[metaPlan].priceEtb;
          }
        }

        if (expectedAmount <= 0) {
          return res.status(400).json({
            success: false,
            status: 'FAILED',
            txRef,
            message: 'Unable to verify payment: expected transaction amount is unavailable.'
          });
        }

        const amountOk = expectedAmount > 0 && gatewayAmount >= expectedAmount - 0.01;
        const currencyOk = gatewayCurrency === 'ETB';
        const isPaid = existing?.status === 'PAID' || (gatewayStatus === 'success' && amountOk && currencyOk);
        const refId = verifyJson?.data?.reference || verifyJson?.data?.tx_ref || txRef;
        const verifiedAt = Date.now();

        if (existing) {
          if (existing.status !== 'PAID') {
            existing.status = isPaid ? 'PAID' : 'FAILED';
            existing.processorTransactionId = refId;
            existing.updatedAt = verifiedAt;
            existing.verifiedAt = isPaid ? verifiedAt : null;
            sandboxLedger.set(txRef, existing);
          }

          if (existing.kind === 'SUBSCRIPTION') {
            const syncRes = await syncSubscriptionToFirestore(existing, existing.status === 'PAID' ? 'ACTIVE' : 'PAST_DUE');
            if (existing.status === 'PAID' && !syncRes.ok) {
              return res.status(503).json({
                success: false,
                status: 'FAILED',
                txRef,
                iamConfigured: !syncRes.iamDenied,
                message: syncRes.message || 'Unable to sync verified subscription to Firestore.'
              });
            }
          } else if (existing.status === 'PAID') {
            await syncOrderPaymentAuditToFirestore(existing);
          }
        } else if (isPaid && txRef.startsWith('IRSW-SUB-')) {
          const metaPlan = normalizePlanId(verifyJson?.data?.meta?.planId);
          if (metaOrg && metaPlan && isValidDocId(metaOrg)) {
            const callerRole = await resolveAuthenticatedRole(authCtx, metaOrg);
            assertPermission(
              callerRole,
              CANONICAL_PERMISSIONS.MANAGE_BILLING,
              'Owner or System Admin access required.'
            );
            const planConfig = SUBSCRIPTION_PLANS[metaPlan];
            if (gatewayAmount >= planConfig.priceEtb - 0.01) {
              const recovered: SandboxTransaction = {
                txRef,
                kind: 'SUBSCRIPTION',
                orderId: `SUB_${metaPlan}`,
                planId: metaPlan,
                organizationId: metaOrg,
                createdByUid: authCtx.uid,
                amount: planConfig.priceEtb,
                currency: 'ETB',
                email: sanitizeText(verifyJson?.data?.email, 160, 'owner@irsw.app'),
                firstName: sanitizeText(verifyJson?.data?.first_name, 80, 'Organization'),
                lastName: sanitizeText(verifyJson?.data?.last_name, 80, 'Owner'),
                phoneNumber: '0911000000',
                status: 'PAID',
                mode: 'CHAPA_API',
                channel: 'CHAPA_CHECKOUT',
                processorTransactionId: refId,
                checkoutUrl: null,
                createdAt: verifiedAt,
                updatedAt: verifiedAt,
                verifiedAt
              };
              const syncRes = await syncSubscriptionToFirestore(recovered, 'ACTIVE');
              if (!syncRes.ok) {
                return res.status(503).json({
                  success: false,
                  status: 'FAILED',
                  txRef,
                  iamConfigured: !syncRes.iamDenied,
                  message: syncRes.message || 'Unable to sync recovered subscription to Firestore.'
                });
              }
              recordLedgerEntry(recovered);
            }
          }
        } else if (isPaid && metaOrg && metaOrderId && isValidDocId(metaOrg) && isValidDocId(metaOrderId) && expectedAmount > 0) {
          const recoveredOrder: SandboxTransaction = {
            txRef,
            kind: 'ORDER',
            orderId: metaOrderId,
            organizationId: metaOrg,
            createdByUid: metaUid || authCtx.uid,
            amount: expectedAmount,
            currency: 'ETB',
            email: sanitizeText(verifyJson?.data?.email, 160, 'guest@irsw.app'),
            firstName: sanitizeText(verifyJson?.data?.first_name, 80, 'Guest'),
            lastName: sanitizeText(verifyJson?.data?.last_name, 80, 'Customer'),
            phoneNumber: '0911000000',
            status: 'PAID',
            mode: 'CHAPA_API',
            channel: 'CHAPA_CHECKOUT',
            processorTransactionId: refId,
            checkoutUrl: null,
            createdAt: verifiedAt,
            updatedAt: verifiedAt,
            verifiedAt
          };
          recordLedgerEntry(recoveredOrder);
          await syncOrderPaymentAuditToFirestore(recoveredOrder);
        }

        const syncedEntry = sandboxLedger.get(txRef);
        return res.json({
          success: isPaid,
          status: isPaid ? 'PAID' : 'FAILED',
          kind: syncedEntry?.kind || (txRef.startsWith('IRSW-SUB-') ? 'SUBSCRIPTION' : 'ORDER'),
          txRef,
          orderId: syncedEntry?.orderId || metaOrderId || '',
          planId: syncedEntry?.planId,
          organizationId: syncedEntry?.organizationId || metaOrg || undefined,
          amount: syncedEntry?.amount || gatewayAmount || 0,
          currency: gatewayCurrency,
          channel: syncedEntry?.channel || 'CHAPA_CHECKOUT',
          processorTransactionId: refId,
          verifiedAt: isPaid ? (syncedEntry?.verifiedAt || verifiedAt) : null,
          mode: 'CHAPA_API'
        });
      }

      if (!existing) {
        return res.status(404).json({ success: false, status: 'PENDING', message: 'Transaction reference not found.' });
      }

      if (existing.kind === 'SUBSCRIPTION' && existing.status === 'PAID') {
        const syncRes = await syncSubscriptionToFirestore(existing, 'ACTIVE');
        if (!syncRes.ok) {
          return res.status(503).json({
            success: false,
            status: 'FAILED',
            txRef: existing.txRef,
            iamConfigured: !syncRes.iamDenied,
            message: syncRes.message || 'Unable to persist verified subscription to Firestore.'
          });
        }
      } else if (existing.kind === 'ORDER' && existing.status === 'PAID') {
        await syncOrderPaymentAuditToFirestore(existing);
      }

      return res.json({
        success: existing.status === 'PAID',
        status: existing.status,
        kind: existing.kind,
        txRef: existing.txRef,
        orderId: existing.orderId,
        planId: existing.planId,
        organizationId: existing.organizationId,
        amount: existing.amount,
        currency: existing.currency,
        channel: existing.channel,
        processorTransactionId: existing.processorTransactionId,
        verifiedAt: existing.verifiedAt,
        mode: existing.mode
      });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        success: false,
        message: err?.message || 'Verification failed.'
      });
    }
  });

  app.post('/api/support-access-log', async (req: Request, res: Response) => {
    try {
      const authCtx = await requireFirebaseAuth(req);
      const organizationId = sanitizeText(req.body?.organizationId, 128);
      const reason = sanitizeText(req.body?.reason, 400);
      const ticketRef = sanitizeText(req.body?.ticketRef, 64);

      if (!organizationId || !isValidDocId(organizationId)) {
        return res.status(400).json({ success: false, error: 'Valid organizationId is required.' });
      }
      if (reason.length < 10) {
        return res.status(400).json({ success: false, error: 'Support reason must be at least 10 characters.' });
      }

      const resolvedRole = await resolveAuthenticatedRole(authCtx, organizationId);
      if (resolvedRole !== 'system_admin') {
        return res.status(403).json({ success: false, error: 'Only system_admin may log support access.' });
      }

      const adminDb = getAdminFirestore();
      if (!adminDb) {
        return res.status(503).json({ success: false, error: 'Admin Firestore is not configured on this server.' });
      }

      const nowMs = Date.now();
      const logRef = adminDb.collection('supportAccessLogs').doc();
      const auditRef = adminDb.collection(`organizations/${organizationId}/auditLogs`).doc();
      const batch = adminDb.batch();
      batch.set(logRef, {
        id: logRef.id,
        organizationId,
        actorUid: authCtx.uid,
        actorEmail: authCtx.decoded?.email || '',
        actorRole: 'system_admin',
        reason,
        ...(ticketRef ? { ticketRef } : {}),
        createdAt: nowMs,
        source: 'SERVER_API',
      });
      batch.set(auditRef, {
        id: auditRef.id,
        organizationId,
        timestamp: nowMs,
        userRole: 'system_admin',
        userIdentifier: authCtx.decoded?.email || authCtx.uid,
        action: 'SUPPORT_ACCESS_READ_ONLY',
        targetEntityType: 'Organization',
        targetEntityId: organizationId,
        outcome: 'SUCCESS',
        notes: `${reason}${ticketRef ? ` [Ref: ${ticketRef}]` : ''}`,
        createdAt: nowMs,
        updatedAt: nowMs,
        createdBy: authCtx.uid,
      });
      await batch.commit();

      return res.json({ success: true, logId: logRef.id, createdAt: nowMs });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        success: false,
        error: err?.message || 'Unable to log support access reason.',
      });
    }
  });

  app.post('/api/chapa/webhook', async (req: RawBodyRequest, res: Response) => {
    const webhookSecret = (
      process.env.CHAPA_WEBHOOK_SECRET ||
      (process.env.NODE_ENV !== 'production' ? getChapaSecretKey() : '')
    ).trim();
    if (!webhookSecret) {
      return res.status(503).json({ received: false, error: 'Webhook verification secret not configured.' });
    }

    const signature = (req.header('Chapa-Signature') || req.header('x-chapa-signature') || '').trim();
    if (!signature || !req.rawBody) {
      return res.status(401).json({ received: false, error: 'Missing Chapa webhook signature.' });
    }

    const expectedHex = crypto
      .createHmac('sha256', webhookSecret)
      .update(req.rawBody)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return res.status(401).json({ received: false, error: 'Invalid webhook signature.' });
    }

    const txRef = sanitizeText(req.body?.tx_ref, 80);
    const eventStatus = sanitizeText(req.body?.status, 32).toLowerCase();
    const reference = sanitizeText(req.body?.reference, 128);
    const eventAmount = Number(req.body?.amount);
    const eventCurrency = sanitizeText(req.body?.currency, 10, 'ETB').toUpperCase();

    if (txRef && sandboxLedger.has(txRef)) {
      const entry = sandboxLedger.get(txRef)!;
      if (entry.status === 'PAID') {
        return res.json({ received: true, alreadyPaid: true });
      }
      const amountValid = Number.isFinite(eventAmount) && eventAmount >= entry.amount - 0.01;
      const currencyValid = eventCurrency === 'ETB';
      const now = Date.now();
      entry.status = eventStatus === 'success' && amountValid && currencyValid ? 'PAID' : 'FAILED';
      entry.processorTransactionId = reference || entry.processorTransactionId || txRef;
      entry.updatedAt = now;
      entry.verifiedAt = entry.status === 'PAID' ? now : null;
      sandboxLedger.set(txRef, entry);

      if (entry.kind === 'SUBSCRIPTION') {
        const syncRes = await syncSubscriptionToFirestore(entry, entry.status === 'PAID' ? 'ACTIVE' : 'PAST_DUE');
        if (!syncRes.ok) {
          return res.status(503).json({ received: false, error: syncRes.message || 'Subscription Firestore sync failed.' });
        }
      } else if (entry.status === 'PAID') {
        await syncOrderPaymentAuditToFirestore(entry);
      }
    } else if (txRef && txRef.startsWith('IRSW-SUB-') && eventStatus === 'success') {
      const metaOrg = sanitizeText(req.body?.meta?.organizationId, 128);
      const metaPlan = normalizePlanId(req.body?.meta?.planId);
      const metaUid = sanitizeText(req.body?.meta?.createdByUid, 128, 'chapa_webhook');
      if (metaOrg && metaPlan && isValidDocId(metaOrg)) {
        const planConfig = SUBSCRIPTION_PLANS[metaPlan];
        const amountValid = Number.isFinite(eventAmount) && eventAmount >= planConfig.priceEtb - 0.01;
        if (amountValid && eventCurrency === 'ETB') {
          const adminDb = getAdminFirestore();
          if (!adminDb) {
            return res.status(503).json({ received: false, error: 'Firebase Admin Firestore is not configured.' });
          }
          try {
            const orgSnap = await adminDb.doc(`organizations/${metaOrg}`).get();
            if (!orgSnap.exists) {
              return res.status(404).json({ received: false, error: 'Target organization does not exist.' });
            }
          } catch (orgErr: any) {
            return res.status(503).json({ received: false, error: orgErr?.message || 'Unable to verify target organization.' });
          }
          const now = Date.now();
          const recovered: SandboxTransaction = {
            txRef,
            kind: 'SUBSCRIPTION',
            orderId: `SUB_${metaPlan}`,
            planId: metaPlan,
            organizationId: metaOrg,
            createdByUid: metaUid,
            amount: planConfig.priceEtb,
            currency: 'ETB',
            email: sanitizeText(req.body?.email, 160, 'owner@irsw.app'),
            firstName: sanitizeText(req.body?.first_name, 80, 'Organization'),
            lastName: sanitizeText(req.body?.last_name, 80, 'Owner'),
            phoneNumber: '0911000000',
            status: 'PAID',
            mode: 'CHAPA_API',
            channel: 'CHAPA_CHECKOUT',
            processorTransactionId: reference || txRef,
            checkoutUrl: null,
            createdAt: now,
            updatedAt: now,
            verifiedAt: now
          };
          const syncRes = await syncSubscriptionToFirestore(recovered, 'ACTIVE');
          if (!syncRes.ok) {
            return res.status(503).json({ received: false, error: syncRes.message || 'Subscription Firestore sync failed.' });
          }
          recordLedgerEntry(recovered);
        }
      }
    } else if (txRef && txRef.startsWith('IRSW-') && eventStatus === 'success') {
      const metaOrg = sanitizeText(req.body?.meta?.organizationId, 128);
      const metaOrderId = sanitizeText(req.body?.meta?.orderId, 128);
      const metaUid = sanitizeText(req.body?.meta?.createdByUid, 128, 'chapa_webhook');
      if (metaOrg && metaOrderId && isValidDocId(metaOrg) && isValidDocId(metaOrderId) && eventCurrency === 'ETB') {
        const orderLookup = await readServerOrderDoc(metaOrg, metaOrderId);
        if (orderLookup.data?.paymentStatus === 'PAID') {
          return res.json({ received: true, alreadyPaid: true });
        }
        const authoritativeTotal = orderLookup.exists && orderLookup.data ? orderLookup.data.grandTotal : null;
        if (
          typeof authoritativeTotal === 'number' &&
          Number.isFinite(authoritativeTotal) &&
          authoritativeTotal > 0 &&
          Number.isFinite(eventAmount) &&
          eventAmount >= authoritativeTotal - 0.01
        ) {
          const now = Date.now();
          const recoveredOrder: SandboxTransaction = {
            txRef,
            kind: 'ORDER',
            orderId: metaOrderId,
            organizationId: metaOrg,
            createdByUid: metaUid,
            amount: authoritativeTotal,
            currency: 'ETB',
            email: sanitizeText(req.body?.email, 160, 'guest@irsw.app'),
            firstName: sanitizeText(req.body?.first_name, 80, 'Guest'),
            lastName: sanitizeText(req.body?.last_name, 80, 'Customer'),
            phoneNumber: '0911000000',
            status: 'PAID',
            mode: 'CHAPA_API',
            channel: 'CHAPA_CHECKOUT',
            processorTransactionId: reference || txRef,
            checkoutUrl: null,
            createdAt: now,
            updatedAt: now,
            verifiedAt: now
          };
          recordLedgerEntry(recoveredOrder);
          await syncOrderPaymentAuditToFirestore(recoveredOrder);
        }
      }
    }

    return res.json({ received: true });
  });

  // ==========================
  // VITE DEV MIDDLEWARE / STATIC SPA
  // ==========================
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[IRSW Server] Listening on http://0.0.0.0:${PORT}`);
    void probeAdminFirestoreIam();
  });
}

startServer().catch((err) => {
  console.error('[IRSW Server] Fatal startup error:', err);
  process.exit(1);
});
