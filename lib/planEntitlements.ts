import type { OrganizationPlan, OrganizationProfile, SubscriptionRecord } from '../types';

export interface PlanDefinition {
  id: OrganizationPlan;
  name: string;
  tagline: string;
  priceEtb: number;
  intervalDays: number;
  features: string[];
  highlighted?: boolean;
}

export const SUBSCRIPTION_PLAN_CATALOG: Record<OrganizationPlan, PlanDefinition> = {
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

export type PlanFeatureKey =
  | 'AI_VOICE_ORDER'
  | 'AI_MENU_DIGITIZER'
  | 'PROCUREMENT_INTELLIGENCE'
  | 'FOOD_COST_ENGINE';

const FEATURE_MIN_PLAN: Record<PlanFeatureKey, OrganizationPlan[]> = {
  AI_VOICE_ORDER: ['PRO', 'ENTERPRISE'],
  AI_MENU_DIGITIZER: ['PRO', 'ENTERPRISE'],
  FOOD_COST_ENGINE: ['PRO', 'ENTERPRISE'],
  PROCUREMENT_INTELLIGENCE: ['ENTERPRISE', 'PRO']
};

export function normalizePlan(raw?: string | null): OrganizationPlan {
  const upper = String(raw || 'PRO').trim().toUpperCase();
  if (upper === 'BASIC' || upper === 'PRO' || upper === 'ENTERPRISE') {
    return upper;
  }
  return 'PRO';
}

export function isOrganizationSuspended(
  org: OrganizationProfile | null | undefined,
  subscriptions: SubscriptionRecord[] = []
): { locked: boolean; reason: string | null } {
  if (org && (org.status === 'SUSPENDED' || org.status === 'CANCELLED')) {
    return {
      locked: true,
      reason:
        org.status === 'CANCELLED'
          ? 'Organization subscription has been cancelled.'
          : 'Organization workspace is currently suspended pending subscription renewal.'
    };
  }

  // If billing subscription records exist, verify the most recent finalized record isn't PAST_DUE or CANCELED
  // without a newer ACTIVE record. (When no subscription records exist yet—e.g. demo-id seeded with ACTIVE—allow.)
  const nonPending = subscriptions.filter((s) => s.status !== 'PENDING');
  if (nonPending.length > 0) {
    const sorted = [...nonPending].sort(
      (a, b) => Number(b.updatedAt || b.currentPeriodEnd || 0) - Number(a.updatedAt || a.currentPeriodEnd || 0)
    );
    const latest = sorted[0];
    if (latest.status === 'PAST_DUE' || latest.status === 'CANCELED') {
      return {
        locked: true,
        reason:
          latest.status === 'PAST_DUE'
            ? 'Workspace subscription is past due. Please renew via Billing to restore access.'
            : 'Workspace subscription was cancelled. Please reactivate a plan to resume operations.'
      };
    }
    if (latest.status === 'ACTIVE' && latest.currentPeriodEnd && latest.currentPeriodEnd < Date.now()) {
      return {
        locked: true,
        reason: 'Current billing period has expired. Renew subscription to restore tenant operations.'
      };
    }
  }

  return { locked: false, reason: null };
}

export function hasPlanFeature(plan: OrganizationPlan | string | null | undefined, feature: PlanFeatureKey): boolean {
  const normalized = normalizePlan(plan);
  return FEATURE_MIN_PLAN[feature].includes(normalized);
}
