/**
 * Central application feature flags and shared policy helpers.
 * Keep online Chapa checkout and AI/bulk menu digitization strictly disabled
 * until backend & payment compliance gates are enabled for production.
 */

export const CHAPA_ENABLED = false;
export const MENU_DIGITALIZATION_ENABLED = false;

export const DEFAULT_BRANCH_ID = 'br_main';

export function resolveActiveBranchId(
  userBranchId?: string | null,
  mockActiveBranch?: string | null,
  orgBranches?: string[] | null
): string {
  const candidates = [mockActiveBranch, userBranchId, orgBranches?.[0]];
  for (const candidate of candidates) {
    const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
    if (trimmed) return trimmed;
  }
  return DEFAULT_BRANCH_ID;
}

/**
 * Matches a document to the active branch while staying backwards-compatible
 * with legacy documents written before branchId was mandatory.
 */
export function matchesActiveBranch(
  docBranchId: string | undefined | null,
  activeBranchId: string
): boolean {
  if (!docBranchId || !String(docBranchId).trim()) return true;
  return String(docBranchId).trim() === activeBranchId;
}

/**
 * True when an order requires upfront payment (PAY_NOW) and has not been paid yet.
 * Kitchen Display (KDS) must never render these orders.
 */
export function isPayNowUnpaidOrder(order: {
  paymentTiming?: string | null;
  paymentStatus?: string | null;
}): boolean {
  const timing = String(order?.paymentTiming || '').toUpperCase();
  const status = String(order?.paymentStatus || '').toUpperCase();
  return timing === 'PAY_NOW' && status !== 'PAID';
}

/**
 * system_admin is strictly read-only on tenant operational collections in the UI.
 */
export function isReadOnlySystemAdminRole(role?: string | null): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return normalized === 'system_admin' || normalized === 'super_admin';
}

export function generateIdempotencyKey(prefix = 'ord'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {
    // Fallback below
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
