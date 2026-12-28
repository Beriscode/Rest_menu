/**
 * Single source of truth for manual subscription bundles, limits,
 * 14-day free trial, 3-day grace window, and request types.
 *
 * Online Chapa checkout remains disabled (CHAPA_ENABLED = false).
 * Upgrades use a two-step manual verification workflow via `subscriptionRequests`.
 */

export type SubscriptionPlanId =
  | 'trial'
  | 'starter'
  | 'pro_growth'
  | 'pro_multi'
  | 'enterprise';

export type OrgSubscriptionStatus = 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED';

export type BillingCycle = 'monthly' | 'annual';

export type ManualPaymentMethod = 'telebirr' | 'bank_transfer' | 'awash_pay';

export type SubscriptionRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface OrganizationSubscription {
  planId: SubscriptionPlanId;
  status: OrgSubscriptionStatus;
  maxBranches: number;
  maxStaff: number;
  trialEndsAt?: number | null;
  currentPeriodStart: number;
  currentPeriodEnd: number;
}

export interface SubscriptionRequestDoc {
  id: string;
  organizationId: string;
  requestedPlanId: Exclude<SubscriptionPlanId, 'trial'>;
  billingCycle: BillingCycle;
  paymentMethod: ManualPaymentMethod;
  transactionRef: string;
  status: SubscriptionRequestStatus;
  requestedBy: string;
  createdAt: number;
  reviewedBy?: string | null;
  reviewedAt?: number | null;
}

export interface SubscriptionBundleConfig {
  id: SubscriptionPlanId;
  name: string;
  tagline: string;
  maxBranches: number;
  maxStaff: number;
  monthlyEtb: number;
  annualEtb: number;
  trialDays?: number;
  isCustom?: boolean;
  highlighted?: boolean;
  features: string[];
}

export const DAY_MS = 24 * 60 * 60 * 1000;
export const TRIAL_DURATION_DAYS = 14;
export const GRACE_WINDOW_DAYS = 3;
export const GRACE_WINDOW_MS = GRACE_WINDOW_DAYS * DAY_MS;

export const VALID_PLAN_IDS: SubscriptionPlanId[] = [
  'trial',
  'starter',
  'pro_growth',
  'pro_multi',
  'enterprise',
];

export const REQUESTABLE_PLAN_IDS: Array<Exclude<SubscriptionPlanId, 'trial'>> = [
  'starter',
  'pro_growth',
  'pro_multi',
  'enterprise',
];

export const MANUAL_PAYMENT_METHODS: Array<{
  id: ManualPaymentMethod;
  label: string;
  instructions: string;
}> = [
  {
    id: 'telebirr',
    label: 'Telebirr',
    instructions: 'Send payment via Telebirr and paste the transaction reference number below.',
  },
  {
    id: 'bank_transfer',
    label: 'Bank Transfer',
    instructions: 'Complete a bank transfer (CBE / Dashen / Abyssinia) and enter the receipt reference.',
  },
  {
    id: 'awash_pay',
    label: 'Awash Pay',
    instructions: 'Pay via Awash Pay and submit the confirmation reference code for review.',
  },
];

export const SUBSCRIPTION_PLANS: Record<SubscriptionPlanId, SubscriptionBundleConfig> = {
  trial: {
    id: 'trial',
    name: '14-Day Free Trial',
    tagline: 'Full Pro Growth preview for new workspaces',
    maxBranches: 1,
    maxStaff: 5,
    monthlyEtb: 0,
    annualEtb: 0,
    trialDays: TRIAL_DURATION_DAYS,
    features: [
      'Full Pro Growth feature preview',
      'Up to 1 branch & 5 active staff',
      'POS, KDS, QR Guest Menu & Sales Reports',
      '3-day grace window after trial ends',
    ],
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    tagline: 'Essential workflow for a single cafe or restaurant',
    maxBranches: 1,
    maxStaff: 5,
    monthlyEtb: 1490,
    annualEtb: 14900,
    features: [
      '1 branch location',
      'Up to 5 active staff',
      'POS, KDS & QR Guest Ordering',
      'Daily Sales Reports',
    ],
  },
  pro_growth: {
    id: 'pro_growth',
    name: 'Pro Growth',
    tagline: 'Built for growing single-branch teams',
    maxBranches: 1,
    maxStaff: 15,
    monthlyEtb: 3990,
    annualEtb: 39900,
    highlighted: true,
    features: [
      '1 branch location',
      'Up to 15 active staff',
      'Inventory, Recipes & Food Cost Engine',
      'Shift Drawers & Procurement Tracking',
    ],
  },
  pro_multi: {
    id: 'pro_multi',
    name: 'Pro Multi-Branch',
    tagline: 'Coordinate up to three branches from one console',
    maxBranches: 3,
    maxStaff: 45,
    monthlyEtb: 7990,
    annualEtb: 79900,
    features: [
      'Up to 3 branch locations',
      'Up to 45 active staff',
      'Cross-branch Sales & Inventory oversight',
      'Role-based approvals & audit logs',
    ],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'Custom capacity for large hospitality groups',
    maxBranches: 99,
    maxStaff: 999,
    monthlyEtb: 14990,
    annualEtb: 149900,
    isCustom: true,
    features: [
      'Custom / high branch limit (99+)',
      'Custom / high staff limit (999+)',
      'Dedicated onboarding & support SLA',
      'All Pro Multi-Branch capabilities',
    ],
  },
};

export function normalizeSubscriptionPlanId(raw?: string | null): SubscriptionPlanId {
  const key = String(raw || '').trim().toLowerCase();
  if (key === 'trial' || key === 'starter' || key === 'pro_growth' || key === 'pro_multi' || key === 'enterprise') {
    return key;
  }
  if (key === 'basic') return 'starter';
  if (key === 'pro') return 'pro_growth';
  return 'pro_growth';
}

export function getPlanConfig(planId?: string | null): SubscriptionBundleConfig {
  return SUBSCRIPTION_PLANS[normalizeSubscriptionPlanId(planId)];
}

export function getPlanPriceEtb(planId: SubscriptionPlanId, cycle: BillingCycle): number {
  const cfg = SUBSCRIPTION_PLANS[planId];
  return cycle === 'annual' ? cfg.annualEtb : cfg.monthlyEtb;
}

export interface EffectiveSubscriptionState {
  planId: SubscriptionPlanId;
  planName: string;
  status: OrgSubscriptionStatus;
  maxBranches: number;
  maxStaff: number;
  trialEndsAt: number | null;
  currentPeriodStart: number | null;
  currentPeriodEnd: number | null;
  daysRemaining: number | null;
  graceDaysRemaining: number | null;
  isTrial: boolean;
  isGrace: boolean;
  isExpired: boolean;
  isReadOnlyExpired: boolean;
  hasExplicitSubscription: boolean;
}

/**
 * Resolves the effective subscription state from `organizations/{orgId}.subscription`
 * (or legacy `plan` / `trialEndsAt` fields).
 *
 * Legacy organizations with no `subscription` object and no `trialEndsAt` remain ACTIVE
 * so existing live tenants are never accidentally locked out before migration.
 */
export function resolveEffectiveSubscription(
  org?: {
    plan?: string | null;
    trialEndsAt?: number | null;
    subscription?: Partial<OrganizationSubscription> | null;
  } | null,
  nowMs: number = Date.now()
): EffectiveSubscriptionState {
  const sub = org?.subscription;
  const planId = normalizeSubscriptionPlanId(sub?.planId || org?.plan);
  const planCfg = SUBSCRIPTION_PLANS[planId];

  const maxBranches =
    typeof sub?.maxBranches === 'number' && Number.isFinite(sub.maxBranches) && sub.maxBranches >= 1
      ? Math.floor(sub.maxBranches)
      : planCfg.maxBranches;

  const maxStaff =
    typeof sub?.maxStaff === 'number' && Number.isFinite(sub.maxStaff) && sub.maxStaff >= 1
      ? Math.floor(sub.maxStaff)
      : planCfg.maxStaff;

  const trialEndsAt =
    typeof sub?.trialEndsAt === 'number'
      ? sub.trialEndsAt
      : typeof org?.trialEndsAt === 'number'
        ? org.trialEndsAt
        : null;

  const currentPeriodStart =
    typeof sub?.currentPeriodStart === 'number' ? sub.currentPeriodStart : null;
  const currentPeriodEnd =
    typeof sub?.currentPeriodEnd === 'number' ? sub.currentPeriodEnd : null;

  const hasExplicitSubscription = Boolean(sub && typeof sub === 'object' && (sub.status || sub.planId));

  let status: OrgSubscriptionStatus = 'ACTIVE';
  const rawStatus = String(sub?.status || '').trim().toUpperCase();
  if (rawStatus === 'TRIAL' || rawStatus === 'ACTIVE' || rawStatus === 'GRACE' || rawStatus === 'EXPIRED') {
    status = rawStatus;
  } else if (planId === 'trial' || (trialEndsAt && !hasExplicitSubscription)) {
    status = 'TRIAL';
  }

  let daysRemaining: number | null = null;
  let graceDaysRemaining: number | null = null;

  const effectiveEndMs =
    status === 'TRIAL' ? (trialEndsAt ?? currentPeriodEnd) : currentPeriodEnd;

  if (status === 'EXPIRED') {
    daysRemaining = 0;
    graceDaysRemaining = 0;
  } else if (typeof effectiveEndMs === 'number' && Number.isFinite(effectiveEndMs)) {
    const remainingMs = effectiveEndMs - nowMs;
    if (remainingMs > 0) {
      daysRemaining = Math.max(1, Math.ceil(remainingMs / DAY_MS));
    } else {
      const overdueMs = nowMs - effectiveEndMs;
      if (overdueMs <= GRACE_WINDOW_MS) {
        status = 'GRACE';
        daysRemaining = 0;
        graceDaysRemaining = Math.max(1, Math.ceil((GRACE_WINDOW_MS - overdueMs) / DAY_MS));
      } else {
        status = 'EXPIRED';
        daysRemaining = 0;
        graceDaysRemaining = 0;
      }
    }
  } else if (status === 'GRACE') {
    daysRemaining = 0;
    graceDaysRemaining = GRACE_WINDOW_DAYS;
  }

  return {
    planId,
    planName: planCfg.name,
    status,
    maxBranches,
    maxStaff,
    trialEndsAt,
    currentPeriodStart,
    currentPeriodEnd,
    daysRemaining,
    graceDaysRemaining,
    isTrial: status === 'TRIAL',
    isGrace: status === 'GRACE',
    isExpired: status === 'EXPIRED',
    isReadOnlyExpired: status === 'EXPIRED',
    hasExplicitSubscription,
  };
}

export interface ResourceLimitResult {
  current: number;
  max: number;
  remaining: number;
  isAtLimit: boolean;
  percentUsed: number;
}

export function checkResourceLimit(current: number, max: number): ResourceLimitResult {
  const safeCurrent = Math.max(0, Math.floor(Number.isFinite(current) ? current : 0));
  const safeMax = Math.max(1, Math.floor(Number.isFinite(max) ? max : 1));
  const remaining = Math.max(0, safeMax - safeCurrent);
  const percentUsed = Math.min(100, Math.round((safeCurrent / safeMax) * 100));
  return {
    current: safeCurrent,
    max: safeMax,
    remaining,
    isAtLimit: safeCurrent >= safeMax,
    percentUsed,
  };
}

export function buildTrialSubscription(nowMs: number = Date.now()): OrganizationSubscription {
  const trialEndsAt = nowMs + TRIAL_DURATION_DAYS * DAY_MS;
  return {
    planId: 'trial',
    status: 'TRIAL',
    maxBranches: SUBSCRIPTION_PLANS.trial.maxBranches,
    maxStaff: SUBSCRIPTION_PLANS.trial.maxStaff,
    trialEndsAt,
    currentPeriodStart: nowMs,
    currentPeriodEnd: trialEndsAt,
  };
}

export function buildApprovedSubscriptionPayload(
  requestedPlanId: Exclude<SubscriptionPlanId, 'trial'>,
  billingCycle: BillingCycle,
  nowMs: number = Date.now()
): OrganizationSubscription {
  const plan = SUBSCRIPTION_PLANS[requestedPlanId];
  const durationDays = billingCycle === 'annual' ? 365 : 30;
  return {
    planId: plan.id,
    status: 'ACTIVE',
    maxBranches: plan.maxBranches,
    maxStaff: plan.maxStaff,
    trialEndsAt: null,
    currentPeriodStart: nowMs,
    currentPeriodEnd: nowMs + durationDays * DAY_MS,
  };
}
