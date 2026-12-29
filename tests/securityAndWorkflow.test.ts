import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { computeNetAdjustments, formatDurationMs } from '../components/ShiftDrawerModal';

const ROOT_DIR = resolve(__dirname, '..');

function collectSourceFiles(dirs: string[], rootFiles: string[]): string[] {
  const results: string[] = rootFiles
    .map((f) => join(ROOT_DIR, f))
    .filter((p) => {
      try {
        return statSync(p).isFile();
      } catch {
        return false;
      }
    });

  const walk = (dir: string) => {
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      const st = statSync(fullPath);
      if (st.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx|js|jsx)$/.test(entry)) {
        results.push(fullPath);
      }
    }
  };

  for (const d of dirs) {
    walk(join(ROOT_DIR, d));
  }
  return results;
}

describe('IRSW Architecture, Security & Shift Workflow Verification', () => {
  test('firestore.rules enforces deny-by-default and covers all tenant collections including shifts, payments, tasks, auditLogs, and roleDefinitions', () => {
    const rules = readFileSync(join(ROOT_DIR, 'firestore.rules'), 'utf8');

    expect(rules).toContain('allow read, write: if false;');
    const requiredMatches = [
      'match /users/{userId}',
      'match /memberships/{membershipId}',
      'match /organizations/{orgId}',
      'match /staff/{staffId}',
      'match /menuItems/{itemId}',
      'match /categories/{categoryId}',
      'match /inventory/{itemId}',
      'match /tables/{tableId}',
      'match /orders/{orderId}',
      'match /payments/{paymentId}',
      'match /auditLogs/{logId}',
      'match /roleDefinitions/{roleId}',
      'match /tasks/{taskId}',
      'match /shifts/{shiftId}',
      'isValidGuestOrderCreate',
      'isValidShiftWrite',
    ];
    for (const pattern of requiredMatches) {
      expect(rules).toContain(pattern);
    }
    expect(rules).toContain("data.paymentTiming == 'PAY_AFTER'");
    expect(rules).toContain("request.resource.data.method in ['CASH', 'CARD']");
    expect(rules).toContain('allow update, delete: if false;');
  });

  test('firebase-blueprint.json stays synchronized with firestore.rules entities and tenant paths', () => {
    const blueprint = JSON.parse(readFileSync(join(ROOT_DIR, 'firebase-blueprint.json'), 'utf8'));
    expect(blueprint.entities).toHaveProperty('User');
    expect(blueprint.entities).toHaveProperty('Organization');
    expect(blueprint.entities).toHaveProperty('Membership');
    expect(blueprint.entities).toHaveProperty('StaffMember');
    expect(blueprint.entities).toHaveProperty('TenantDocument');
    expect(blueprint.entities).toHaveProperty('Shift');
    expect(blueprint.firestore).toHaveProperty('/organizations/{orgId}/orders/{orderId}');
    expect(blueprint.firestore).toHaveProperty('/organizations/{orgId}/payments/{paymentId}');
    expect(blueprint.firestore).toHaveProperty('/organizations/{orgId}/auditLogs/{logId}');
    expect(blueprint.firestore).toHaveProperty('/organizations/{orgId}/roleDefinitions/{roleId}');
    expect(blueprint.firestore).toHaveProperty('/organizations/{orgId}/tasks/{taskId}');
    expect(blueprint.firestore).toHaveProperty('/organizations/{orgId}/shifts/{shiftId}');
  });

  test('client and server source files contain zero iframe-hostile dialogs (window.alert/confirm/prompt/open)', () => {
    const sourceFiles = collectSourceFiles(
      ['components', 'contexts', 'hooks', 'lib', 'services', 'types', 'utils', 'views'],
      ['App.tsx', 'index.tsx', 'server.ts', 'roleUtils.ts', 'constants.ts']
    );
    expect(sourceFiles.length).toBeGreaterThan(10);

    const forbidden = /\bwindow\.(alert|confirm|prompt|open)\s*\(/;
    const violations: string[] = [];

    for (const filePath of sourceFiles) {
      const content = readFileSync(filePath, 'utf8');
      if (forbidden.test(content)) {
        violations.push(filePath);
      }
    }

    expect(violations).toEqual([]);
  });

  test('package.json declares no phantom framer-motion or unused root firebase-functions dependencies', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT_DIR, 'package.json'), 'utf8'));
    expect(pkg.dependencies['firebase-functions']).toBeUndefined();
    expect(pkg.dependencies['@types/express']).toBeUndefined();
    expect(pkg.devDependencies['@types/express']).toBeDefined();

    const posView = readFileSync(join(ROOT_DIR, 'views', 'POSView.tsx'), 'utf8');
    expect(posView).not.toContain("from 'framer-motion'");
    expect(posView).toContain("from 'motion/react'");
  });

  test('shift cash drawer calculations handle float, cash sales, adjustments, and break duration accurately', () => {
    expect(formatDurationMs(3661000)).toBe('01:01:01');
    expect(formatDurationMs(-500)).toBe('00:00:00');

    const net = computeNetAdjustments([
      { id: 'a1', type: 'CASH_IN', amount: 500, reason: 'Change refill', timestamp: 1, recordedBy: 'Cashier' },
      { id: 'a2', type: 'SAFE_DROP', amount: 1200, reason: 'Safe drop', timestamp: 2, recordedBy: 'Cashier' },
      { id: 'a3', type: 'CASH_OUT', amount: 150, reason: 'Supplier petty cash', timestamp: 3, recordedBy: 'Cashier' },
    ]);
    expect(net).toBe(-850);

    const openingFloat = 2000;
    const cashSalesTotal = 3450;
    const expectedCash = openingFloat + cashSalesTotal + net;
    expect(expectedCash).toBe(4600);
  });

  test('server.ts enforces Firebase Bearer auth, role resolution, same-origin returnUrl, rate limiting, and ETB currency', () => {
    const serverSrc = readFileSync(join(ROOT_DIR, 'server.ts'), 'utf8');
    expect(serverSrc).toContain('crypto.timingSafeEqual');
    expect(serverSrc).toContain("currency !== 'ETB'");
    expect(serverSrc).toContain('requireFirebaseAuth');
    expect(serverSrc).toContain('resolveAuthenticatedRole');
    expect(serverSrc).not.toContain("return 'waiter';");
    expect(serverSrc).toContain("Active organization staff membership is required.");
    expect(serverSrc).toContain('createRateLimiter');
    expect(serverSrc).toContain('parsed.origin === base.origin');
    expect(serverSrc).toContain('entry.createdByUid !== authCtx.uid');
    expect(serverSrc).not.toContain('verifyOptionalBearerToken');
    expect(serverSrc).toContain("app.post('/api/ai/voice-order'");
    expect(serverSrc).toContain("app.post('/api/chapa/initialize'");
  });

  test('App.tsx enforces section-level admin guards and clears tenant state on logout', () => {
    const appSrc = readFileSync(join(ROOT_DIR, 'App.tsx'), 'utf8');
    expect(appSrc).toContain('SECTION_PERMISSION_MAP');
    expect(appSrc).toContain('canAccessView');
    expect(appSrc).toContain('setActiveOrders([]);');
    expect(appSrc).toContain('setAuditLogs([]);');
    expect(appSrc).toContain('setIngredients([]);');
    expect(appSrc).toContain('setOrgProfile(null);');
    expect(appSrc).toContain('setSubscriptionRecords([]);');
    expect(appSrc).toContain('ADMIN_BILLING');
  });

  test('server.ts and planEntitlements enforce subscription catalog pricing, webhook sync, and suspension gates', () => {
    const serverSrc = readFileSync(join(ROOT_DIR, 'server.ts'), 'utf8');
    expect(serverSrc).toContain("app.get('/api/subscriptions/plans'");
    expect(serverSrc).toContain("app.get('/api/subscriptions/status'");
    expect(serverSrc).toContain("app.post('/api/subscriptions/initialize'");
    expect(serverSrc).toContain('syncSubscriptionToFirestore');
    expect(serverSrc).toContain('assertOrganizationEntitled');
    expect(serverSrc).toContain('SUBSCRIPTION_PLANS');
    expect(serverSrc).toContain("if (entry.status === 'PAID')");

    // Pure logic check on plan entitlements and suspension helpers
    const entitlements = require('../lib/planEntitlements');
    expect(entitlements.hasPlanFeature('BASIC', 'AI_VOICE_ORDER')).toBe(false);
    expect(entitlements.hasPlanFeature('PRO', 'AI_VOICE_ORDER')).toBe(true);
    expect(entitlements.hasPlanFeature('PRO', 'AI_MENU_DIGITIZER')).toBe(true);

    // demo-id style active org without subscription docs should NOT be locked
    expect(entitlements.isOrganizationSuspended({ id: 'demo-id', name: 'Demo', status: 'ACTIVE', plan: 'PRO' }, [])).toEqual({
      locked: false,
      reason: null,
    });

    // SUSPENDED organization or PAST_DUE subscription MUST be locked
    expect(entitlements.isOrganizationSuspended({ id: 'demo-id', name: 'Demo', status: 'SUSPENDED', plan: 'PRO' }, []).locked).toBe(true);
    expect(
      entitlements.isOrganizationSuspended(
        { id: 'demo-id', name: 'Demo', status: 'ACTIVE', plan: 'PRO' },
        [{ id: 'sub1', organizationId: 'demo-id', planId: 'PRO', status: 'PAST_DUE', currentPeriodStart: 1, currentPeriodEnd: 2, cancelAtPeriodEnd: false }]
      ).locked
    ).toBe(true);
  });

  test('server.ts and App.tsx enforce authoritative order lookup, cross-session verify RBAC, and verified settlement guards', () => {
    const serverSrc = readFileSync(join(ROOT_DIR, 'server.ts'), 'utf8');
    const appSrc = readFileSync(join(ROOT_DIR, 'App.tsx'), 'utf8');

    expect(serverSrc).toContain('readServerOrderDoc');
    expect(serverSrc).toContain('assertCanVerifyOrderTransaction');
    expect(serverSrc).toContain('syncOrderPaymentAuditToFirestore');
    expect(serverSrc).toContain("Order has already been paid.");
    expect(serverSrc).toContain("Order not found in this organization.");
    expect(serverSrc).toContain("Read-only viewers cannot initiate order payments.");

    expect(appSrc).toContain('verifyChapaPayment(payload.txRef)');
    expect(appSrc).toContain('PAYMENT_VERIFICATION_REJECTED');
  });

  test('Priority #5 enforces ADMIN_MENU, MAP_OVERLAY, system_admin delete guards, Voice Order role gating, and profile cleanup ordering', () => {
    const rulesSrc = readFileSync(join(ROOT_DIR, 'firestore.rules'), 'utf8');
    const appSrc = readFileSync(join(ROOT_DIR, 'App.tsx'), 'utf8');
    const posSrc = readFileSync(join(ROOT_DIR, 'views', 'POSView.tsx'), 'utf8');
    const profileSrc = readFileSync(join(ROOT_DIR, 'views', 'ProfileView.tsx'), 'utf8');

    expect(rulesSrc).toContain('isValidAuditLogCreate');
    expect(rulesSrc).toContain('isValidRoleDefinitionWrite');
    expect(rulesSrc).toContain("!(roleId in ['system_admin', 'super_admin'])");
    expect(rulesSrc).toContain("!(resource.data.get('status', '') in ['PAID', 'CLOSED', 'CANCELLED'])");

    expect(appSrc).not.toContain('ADMIN_DASHBOARD');
    expect(appSrc).toContain("canAccessView('MAP_OVERLAY', user)");
    expect(appSrc).toContain('Only System Administrator can remove the system_admin protocol.');

    expect(posSrc).toContain('canSeeVoiceOrder');
    expect(posSrc).toContain("user.role !== 'viewer'");

    const auditIdx = profileSrc.indexOf("action: 'ACCOUNT_TERMINATED'");
    const inactiveIdx = profileSrc.indexOf("status: 'INACTIVE'");
    const deleteUserIdx = profileSrc.indexOf('deleteUser(currentUser)');
    expect(auditIdx).toBeGreaterThan(-1);
    expect(inactiveIdx).toBeGreaterThan(auditIdx);
    expect(deleteUserIdx).toBeGreaterThan(inactiveIdx);
  });

  test('firestore.rules safely handles legacy docs without branchId, case-insensitive status, orgId alias, and getRole fallthrough', () => {
    const rulesSrc = readFileSync(join(ROOT_DIR, 'firestore.rules'), 'utf8');

    // Legacy documents missing optional branchId/paymentStatus/customerId must never trigger CEL undefined-property errors
    expect(rulesSrc).not.toContain('resource.data.branchId');
    expect(rulesSrc).not.toContain('request.resource.data.branchId');
    expect(rulesSrc).toContain("resource.data.get('branchId', null)");
    expect(rulesSrc).toContain("request.resource.data.get('branchId', null)");
    expect(rulesSrc).toContain("resource.data.get('paymentStatus', '') == 'PAID'");
    expect(rulesSrc).toContain("resource.data.get('customerId', '') == request.auth.uid");

    // Case-insensitive & trimmed status/role helpers (fail closed on non-string or blank values)
    expect(rulesSrc).toContain('function isStatusActive(statusVal)');
    expect(rulesSrc).toContain("statusVal.trim().lower() == 'active'");
    expect(rulesSrc).toContain('function normalizeRole(roleVal)');
    expect(rulesSrc).toContain("roleVal.trim().size() > 0 ? roleVal.trim().lower() : null");
    expect(rulesSrc).toContain('!(request.auth.token.assignedBranchIds is list)');

    // Field alignment (organizationId vs orgId) without cross-tenant leakage
    expect(rulesSrc).toContain("userDocData().get('organizationId', null) == orgId");
    expect(rulesSrc).toContain("userDocData().get('orgId', null) == orgId");
    expect(rulesSrc).toContain("getClaimOrgId() == orgId && normalizeRole(getClaimRole()) != null");
    expect(rulesSrc).toContain("isUserAssignedToOrg(orgId) && normalizeRole(userDocData().get('role', null)) != null");

    // Staff -> membership -> claim -> user fallback chain
    expect(rulesSrc).toContain('function staffRole(orgId)');
    expect(rulesSrc).toContain('function membershipRole(orgId)');
    expect(rulesSrc).toContain("isSuperAdmin() || isOrgManager(orgId)");
    expect(rulesSrc).toContain("data.paymentTiming == 'PAY_AFTER'");
    expect(rulesSrc).toContain("request.resource.data.method in ['CASH', 'CARD']");

    // Owner read/list rules short-circuit before resource.data/hasBranchAccess evaluation for unfiltered list queries
    const inventoryBlock = rulesSrc.slice(
      rulesSrc.indexOf('match /inventory/{itemId}'),
      rulesSrc.indexOf('match /tables/{tableId}')
    );
    const ordersBlock = rulesSrc.slice(
      rulesSrc.indexOf('match /orders/{orderId}'),
      rulesSrc.indexOf('match /payments/{paymentId}')
    );
    const paymentsBlock = rulesSrc.slice(
      rulesSrc.indexOf('match /payments/{paymentId}'),
      rulesSrc.indexOf('match /auditLogs/{logId}')
    );
    expect(inventoryBlock).toContain('isSuperAdmin() || isOrgOwner(orgId) || (isOrgStaff(orgId)');
    expect(ordersBlock).toMatch(/isSuperAdmin\(\) \|\|\s+isOrgOwner\(orgId\) \|\|/);
    expect(paymentsBlock).toContain('isSuperAdmin() || isOrgOwner(orgId) || (isOrgStaff(orgId)');
  });

  test('subscriptionRequests & organizations/{orgId}.subscription enforce strict owner vs system_admin separation', () => {
    const rulesSrc = readFileSync(join(ROOT_DIR, 'firestore.rules'), 'utf8');

    // Top-level subscriptionRequests and global plans exist
    expect(rulesSrc).toContain('match /subscriptionRequests/{reqId}');
    expect(rulesSrc).toContain('match /plans/{planId}');

    // 1. Owner verified via memberships/{orgId}_{uid} with role == 'owner' & ACTIVE status can create PENDING request for their own org
    expect(rulesSrc).toContain('function isVerifiedMembershipOwner(orgId)');
    expect(rulesSrc).toContain("normalizeRole(membershipDocData(orgId).get('role', null)) == 'owner'");
    expect(rulesSrc).toContain("data.status == 'PENDING'");
    expect(rulesSrc).toContain('data.requestedBy == request.auth.uid');
    expect(rulesSrc).toContain('isVerifiedMembershipOwner(request.resource.data.get(\'organizationId\', \'\'))');

    // 2. Owner is DENIED from approving their own request or modifying organizations/{orgId}.subscription
    const subReqBlock = rulesSrc.slice(
      rulesSrc.indexOf('match /subscriptionRequests/{reqId}'),
      rulesSrc.indexOf('// --- Tenant Collections ---')
    );
    expect(subReqBlock).toContain('allow update: if isAuthenticated() && isValidId(reqId) &&');
    expect(subReqBlock).toContain('isSuperAdmin() &&');
    expect(subReqBlock).toContain('isValidSubscriptionRequestReview(request.resource.data, resource.data)');
    expect(subReqBlock).toContain('allow delete: if false;');
    expect(rulesSrc).toContain("'plan', 'status', 'subscription', 'billingProviderId', 'createdAt', 'createdBy', 'trialEndsAt', 'id'");

    // 3. Owner of Org A is DENIED from reading Org B's requests (get & list both bound to isVerifiedMembershipOwner on doc organizationId)
    expect(subReqBlock).toContain("isVerifiedMembershipOwner(resource.data.get('organizationId', ''))");
    const ownerReadMatches = subReqBlock.match(/isVerifiedMembershipOwner\(resource\.data\.get\('organizationId', ''\)\)/g) || [];
    expect(ownerReadMatches.length).toBeGreaterThanOrEqual(2);

    // 4. system_admin can approve request and update ONLY organizations/{orgId}.subscription, while denied from writing tenant staff or orders
    expect(rulesSrc).toContain("request.resource.data.diff(resource.data).affectedKeys().hasOnly(['subscription'])");
    expect(rulesSrc).toContain('isValidSubscriptionMap(request.resource.data.subscription)');
    const staffBlock = rulesSrc.slice(
      rulesSrc.indexOf('match /staff/{staffId}'),
      rulesSrc.indexOf('match /menuItems/{itemId}')
    );
    const ordersBlock = rulesSrc.slice(
      rulesSrc.indexOf('match /orders/{orderId}'),
      rulesSrc.indexOf('match /payments/{paymentId}')
    );
    expect(staffBlock).toContain('allow list: if isAuthenticated() && isValidId(orgId) && (');
    expect(staffBlock).toContain('!isSuperAdmin()');
    expect(ordersBlock).toContain('!isSuperAdmin()');
  });

  test('config/subscriptionPlans enforces bundle quotas, 14-day trial, 3-day grace window, expired read-only, and feature flags remain disabled', () => {
    const flagsSrc = readFileSync(join(ROOT_DIR, 'lib', 'featureFlags.ts'), 'utf8');
    expect(flagsSrc).toContain('export const CHAPA_ENABLED = false;');
    expect(flagsSrc).toContain('export const MENU_DIGITALIZATION_ENABLED = false;');

    const plans = require('../config/subscriptionPlans');
    expect(plans.SUBSCRIPTION_PLANS.trial.maxBranches).toBe(1);
    expect(plans.SUBSCRIPTION_PLANS.trial.maxStaff).toBe(5);
    expect(plans.SUBSCRIPTION_PLANS.trial.trialDays).toBe(14);
    expect(plans.SUBSCRIPTION_PLANS.starter.maxBranches).toBe(1);
    expect(plans.SUBSCRIPTION_PLANS.starter.maxStaff).toBe(5);
    expect(plans.SUBSCRIPTION_PLANS.pro_growth.maxBranches).toBe(1);
    expect(plans.SUBSCRIPTION_PLANS.pro_growth.maxStaff).toBe(15);
    expect(plans.SUBSCRIPTION_PLANS.pro_multi.maxBranches).toBe(3);
    expect(plans.SUBSCRIPTION_PLANS.pro_multi.maxStaff).toBe(45);
    expect(plans.SUBSCRIPTION_PLANS.enterprise.maxBranches).toBeGreaterThan(3);

    const now = 1_700_000_000_000;
    const trialSub = plans.buildTrialSubscription(now);
    const duringTrial = plans.resolveEffectiveSubscription({ subscription: trialSub }, now + 5 * plans.DAY_MS);
    expect(duringTrial.status).toBe('TRIAL');
    expect(duringTrial.daysRemaining).toBe(9);
    expect(duringTrial.isReadOnlyExpired).toBe(false);

    // 1 day past trial end -> GRACE window
    const inGrace = plans.resolveEffectiveSubscription({ subscription: trialSub }, now + 15 * plans.DAY_MS);
    expect(inGrace.status).toBe('GRACE');
    expect(inGrace.isGrace).toBe(true);
    expect(inGrace.isReadOnlyExpired).toBe(false);

    // 4 days past trial end (past 3-day grace window) -> EXPIRED read-only
    const afterGrace = plans.resolveEffectiveSubscription({ subscription: trialSub }, now + 18 * plans.DAY_MS);
    expect(afterGrace.status).toBe('EXPIRED');
    expect(afterGrace.isReadOnlyExpired).toBe(true);

    // Soft limits
    expect(plans.checkResourceLimit(5, 5).isAtLimit).toBe(true);
    expect(plans.checkResourceLimit(4, 5).isAtLimit).toBe(false);

    // Approved payload
    const approved = plans.buildApprovedSubscriptionPayload('pro_multi', 'annual', now);
    expect(approved.planId).toBe('pro_multi');
    expect(approved.status).toBe('ACTIVE');
    expect(approved.maxBranches).toBe(3);
    expect(approved.maxStaff).toBe(45);
    expect(approved.currentPeriodEnd).toBe(now + 365 * plans.DAY_MS);
  });
});


