/**
 * =========================================================================
 * MOCK MULTI-TENANT & SUBSCRIPTION TESTING MODE CONFIGURATION
 * =========================================================================
 *
 * Set `ENABLE_MOCK_TENANT_SWITCHER` to `false` before shipping to production
 * to completely hide the switcher UI and disable mock mode overrides.
 *
 * No backend or Cloud Functions are required when testing in Mock Mode.
 */
export const ENABLE_MOCK_TENANT_SWITCHER = true;

export type MockSubscriptionTier = 'basic' | 'pro';

export interface MockTierEntitlements {
  tier: MockSubscriptionTier;
  label: string;
  maxUsers: number;
  maxRecords: number;
  allowDataExport: boolean;
  allowMultiBranch: boolean;
  allowAiAnalytics: boolean;
  allowAdvancedAnalytics: boolean;
  allowAuditLogs: boolean;
  allowCustomRoles: boolean;
}

export const BASIC_TIER_ENTITLEMENTS: MockTierEntitlements = {
  tier: 'basic',
  label: 'Basic',
  maxUsers: 2,
  maxRecords: 10,
  allowDataExport: false,
  allowMultiBranch: false,
  allowAiAnalytics: false,
  allowAdvancedAnalytics: false,
  allowAuditLogs: false,
  allowCustomRoles: false,
};

export const PRO_TIER_ENTITLEMENTS: MockTierEntitlements = {
  tier: 'pro',
  label: 'Pro',
  maxUsers: Infinity,
  maxRecords: Infinity,
  allowDataExport: true,
  allowMultiBranch: true,
  allowAiAnalytics: true,
  allowAdvancedAnalytics: true,
  allowAuditLogs: true,
  allowCustomRoles: true,
};

export function getMockTierEntitlements(tier: MockSubscriptionTier): MockTierEntitlements {
  return tier === 'pro' ? PRO_TIER_ENTITLEMENTS : BASIC_TIER_ENTITLEMENTS;
}

/**
 * Storage prefixes purged strictly on every tenant, role, or tier switch
 * so no stale tenantId, role, cart, view, or subscription state can leak.
 */
export const TENANT_STORAGE_KEYS_TO_CLEAR = [
  'irsw_active_cart',
  'irsw_active_view',
] as const;

export const TENANT_STORAGE_PREFIXES_TO_CLEAR = [
  'irsw_guest_orders_',
  'irsw_staff_shifts_',
  'irsw_mock_tenant_',
] as const;

export const MOCK_TENANT_STORAGE_KEY = 'irsw_mock_tenant_session_v1';
