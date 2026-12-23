import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  const rules = readFileSync(resolve(__dirname, 'firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: 'irsw-rules-test',
    firestore: {
      rules,
    },
  });
});

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (!testEnv) return;
  await testEnv.clearFirestore();

  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc('users/admin_uid').set({
      email: 'lenchamo@gmail.com',
      globalRole: 'system_admin',
      status: 'ACTIVE',
    });
    await db.doc('organizations/org1').set({
      name: 'Test Org 1',
      status: 'ACTIVE',
      contactEmail: 'contact@test.com',
    });
    await db.doc('organizations/org2').set({
      name: 'Test Org 2',
      status: 'ACTIVE',
      contactEmail: 'other@test.com',
    });
    await db.doc('memberships/org1_owner_uid').set({
      userId: 'owner_uid',
      organizationId: 'org1',
      role: 'owner',
      status: 'ACTIVE',
    });
    await db.doc('organizations/org1/staff/owner_uid').set({
      uid: 'owner_uid',
      organizationId: 'org1',
      role: 'owner',
      status: 'ACTIVE',
      displayName: 'Owner One',
    });
    await db.doc('organizations/org1/staff/manager_uid').set({
      uid: 'manager_uid',
      organizationId: 'org1',
      role: 'manager',
      status: 'ACTIVE',
      displayName: 'Manager One',
    });
    await db.doc('organizations/org1/staff/cashier_uid').set({
      uid: 'cashier_uid',
      organizationId: 'org1',
      role: 'cashier',
      status: 'ACTIVE',
      displayName: 'Cashier One',
    });
    await db.doc('organizations/org1/staff/waiter_uid').set({
      uid: 'waiter_uid',
      organizationId: 'org1',
      role: 'waiter',
      status: 'ACTIVE',
      displayName: 'Waiter One',
    });
    await db.doc('organizations/org1/staff/kitchen_uid').set({
      uid: 'kitchen_uid',
      organizationId: 'org1',
      role: 'kitchen',
      status: 'ACTIVE',
      displayName: 'Kitchen One',
    });
    await db.doc('organizations/org1/staff/viewer_uid').set({
      uid: 'viewer_uid',
      organizationId: 'org1',
      role: 'viewer',
      status: 'ACTIVE',
      displayName: 'Viewer One',
    });
    await db.doc('organizations/org1/inventory/inv_1').set({
      name: 'Beef',
      currentStock: 20,
      unitOfMeasure: 'kg',
    });
    await db.doc('organizations/org1/orders/ord_kitchen_1').set({
      organizationId: 'org1',
      customerId: 'anon_guest_1',
      orderType: 'DINE_IN',
      items: [{ id: 'i1', menuItemId: 'visible_dish', name: 'Tibs Special', quantity: 1, unitPrice: 450 }],
      subtotal: 450,
      taxTotal: 0,
      discountTotal: 0,
      grandTotal: 450,
      status: 'PENDING',
      paymentStatus: 'PENDING',
      createdBy: 'waiter_uid',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });
    await db.doc('organizations/org1/menuItems/visible_dish').set({
      name: 'Tibs Special',
      price: 450,
      visible_to_guest: true,
      status: 'AVAILABLE',
    });
    await db.doc('organizations/org1/menuItems/hidden_dish').set({
      name: 'Staff Meal',
      price: 100,
      visible_to_guest: false,
      status: 'AVAILABLE',
    });
  });
});

describe('IRSW Firestore Security Rules', () => {
  test('denies unauthenticated access to org data', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(db.doc('organizations/org1/orders/ord_1').get());
    await assertFails(db.doc('organizations/org1/shifts/shift_1').get());
  });

  test('prevents cross-tenant reads and writes', async () => {
    const db = testEnv.authenticatedContext('cashier_uid', { email_verified: true }).firestore();
    await assertFails(db.doc('organizations/org2/orders/ord_2').get());
    await assertFails(db.doc('organizations/org2/shifts/s_2').get());
  });

  test('prevents privilege escalation on staff and membership docs', async () => {
    const cashierDb = testEnv.authenticatedContext('cashier_uid', { email_verified: true }).firestore();
    await assertFails(
      cashierDb.doc('organizations/org1/staff/cashier_uid').update({ role: 'owner' })
    );

    const managerDb = testEnv.authenticatedContext('manager_uid', { email_verified: true }).firestore();
    await assertFails(
      managerDb.doc('memberships/org1_cashier_uid').set({
        userId: 'cashier_uid',
        organizationId: 'org1',
        role: 'owner',
        status: 'ACTIVE',
      })
    );
  });

  test('guest anonymous auth can view published menu items, create AWAITING_APPROVAL orders, and submit CHAPA payment only', async () => {
    const guestDb = testEnv
      .authenticatedContext('anon_guest_1', {
        firebase: { sign_in_provider: 'anonymous' },
      })
      .firestore();

    await assertSucceeds(guestDb.doc('organizations/org1/menuItems/visible_dish').get());
    await assertFails(guestDb.doc('organizations/org1/menuItems/hidden_dish').get());

    const validOrder = {
      organizationId: 'org1',
      customerId: 'anon_guest_1',
      orderType: 'DINE_IN',
      items: [{ id: 'i1', menuItemId: 'visible_dish', name: 'Tibs Special', quantity: 1, unitPrice: 450 }],
      subtotal: 450,
      taxTotal: 0,
      discountTotal: 0,
      grandTotal: 450,
      status: 'AWAITING_APPROVAL',
      paymentStatus: 'PENDING',
      createdBy: 'anon_guest_1',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    await assertSucceeds(guestDb.doc('organizations/org1/orders/ord_guest_1').set(validOrder));

    // Guest cannot directly mark order PAID
    await assertFails(
      guestDb.doc('organizations/org1/orders/ord_guest_1').update({
        paymentStatus: 'PAID',
        status: 'PAID',
      })
    );

    // Guest cannot tamper with grandTotal while submitting Chapa
    await assertFails(
      guestDb.doc('organizations/org1/orders/ord_guest_1').update({
        paymentStatus: 'SUBMITTED',
        paymentMethod: 'CHAPA',
        grandTotal: 1,
      })
    );

    // Guest CAN submit verified Chapa payment
    await assertSucceeds(
      guestDb.doc('organizations/org1/orders/ord_guest_1').update({
        paymentStatus: 'SUBMITTED',
        paymentMethod: 'CHAPA',
        txRef: 'IRSW-TEST-001',
        processorTransactionId: 'CHAPA_SBX_123',
        paymentChannel: 'TELEBIRR',
        currency: 'ETB',
        updatedAt: Date.now(),
        updatedBy: 'anon_guest_1',
      })
    );
  });

  test('enforces staff shift check-in, isolation, terminal lock, and manager force-close', async () => {
    const cashierDb = testEnv.authenticatedContext('cashier_uid', { email_verified: true }).firestore();
    const waiterDb = testEnv.authenticatedContext('waiter_uid', { email_verified: true }).firestore();
    const managerDb = testEnv.authenticatedContext('manager_uid', { email_verified: true }).firestore();

    const baseShift = {
      organizationId: 'org1',
      staffId: 'cashier_uid',
      staffName: 'Cashier One',
      role: 'cashier',
      stationName: 'Front Register 1',
      drawerEnabled: true,
      status: 'ACTIVE',
      checkInAt: Date.now(),
      totalBreakMs: 0,
      openingFloat: 2000,
      cashSalesTotal: 0,
      adjustments: [],
      expectedCash: 2000,
      createdBy: 'cashier_uid',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    // Cashier cannot create a shift for waiter
    await assertFails(
      cashierDb.doc('organizations/org1/shifts/shift_spoof').set({
        ...baseShift,
        staffId: 'waiter_uid',
      })
    );

    // Cashier cannot create an already-completed shift
    await assertFails(
      cashierDb.doc('organizations/org1/shifts/shift_bad_status').set({
        ...baseShift,
        status: 'COMPLETED',
      })
    );

    // Cashier can check in for self
    await assertSucceeds(cashierDb.doc('organizations/org1/shifts/shift_1').set(baseShift));

    // Waiter cannot read or modify cashier's shift
    await assertFails(waiterDb.doc('organizations/org1/shifts/shift_1').get());
    await assertFails(
      waiterDb.doc('organizations/org1/shifts/shift_1').update({
        status: 'COMPLETED',
      })
    );

    // Cashier can toggle break and check out
    await assertSucceeds(
      cashierDb.doc('organizations/org1/shifts/shift_1').update({
        status: 'ON_BREAK',
        breakStartedAt: Date.now(),
      })
    );
    await assertSucceeds(
      cashierDb.doc('organizations/org1/shifts/shift_1').update({
        status: 'COMPLETED',
        checkOutAt: Date.now(),
        closingCash: 2000,
        cashVariance: 0,
      })
    );

    // Cashier cannot reopen or alter a COMPLETED shift
    await assertFails(
      cashierDb.doc('organizations/org1/shifts/shift_1').update({
        status: 'ACTIVE',
      })
    );

    // Manager can read and force-close another active shift
    await assertSucceeds(
      waiterDb.doc('organizations/org1/shifts/shift_waiter').set({
        ...baseShift,
        staffId: 'waiter_uid',
        staffName: 'Waiter One',
        role: 'waiter',
        drawerEnabled: false,
        openingFloat: 0,
        expectedCash: 0,
        createdBy: 'waiter_uid',
      })
    );
    await assertSucceeds(managerDb.doc('organizations/org1/shifts/shift_waiter').get());
    await assertSucceeds(
      managerDb.doc('organizations/org1/shifts/shift_waiter').update({
        status: 'FORCE_CLOSED',
        checkOutAt: Date.now(),
        closedBy: 'manager_uid',
        closedByName: 'Manager One',
      })
    );
  });

  test('auditLogs are append-only (create allowed, update/delete denied even for admin)', async () => {
    const cashierDb = testEnv.authenticatedContext('cashier_uid', { email_verified: true }).firestore();
    const adminDb = testEnv.authenticatedContext('admin_uid', { email_verified: true }).firestore();

    await assertSucceeds(
      cashierDb.doc('organizations/org1/auditLogs/log_1').set({
        action: 'STAFF_CHECK_IN',
        entityType: 'Shift',
        entityId: 'shift_1',
        timestamp: Date.now(),
      })
    );
    await assertFails(adminDb.doc('organizations/org1/auditLogs/log_1').update({ action: 'TAMPERED' }));
    await assertFails(adminDb.doc('organizations/org1/auditLogs/log_1').delete());
  });

  test('viewer cannot read operational/financial collections or create shifts', async () => {
    const viewerDb = testEnv.authenticatedContext('viewer_uid', { email_verified: true }).firestore();
    await assertSucceeds(viewerDb.doc('organizations/org1/menuItems/visible_dish').get());
    await assertFails(viewerDb.doc('organizations/org1/inventory/inv_1').get());
    await assertFails(viewerDb.doc('organizations/org1/orders/ord_kitchen_1').get());
    await assertFails(
      viewerDb.doc('organizations/org1/shifts/shift_viewer').set({
        organizationId: 'org1',
        staffId: 'viewer_uid',
        staffName: 'Viewer One',
        role: 'viewer',
        status: 'ACTIVE',
        checkInAt: Date.now(),
        totalBreakMs: 0,
        openingFloat: 0,
        createdBy: 'viewer_uid',
      })
    );
  });

  test('kitchen and waiter can update prep/service status on orders but cannot alter paymentStatus or totals', async () => {
    const kitchenDb = testEnv.authenticatedContext('kitchen_uid', { email_verified: true }).firestore();
    await assertSucceeds(
      kitchenDb.doc('organizations/org1/orders/ord_kitchen_1').update({
        status: 'PREPARING',
        preparingStartedAt: Date.now(),
        updatedAt: Date.now(),
        updatedBy: 'kitchen_uid',
      })
    );
    await assertFails(
      kitchenDb.doc('organizations/org1/orders/ord_kitchen_1').update({
        paymentStatus: 'PAID',
        status: 'PAID',
      })
    );
    await assertFails(
      kitchenDb.doc('organizations/org1/orders/ord_kitchen_1').update({
        grandTotal: 0,
      })
    );
  });

  test('personnel staff writes are restricted to owner/system_admin, not manager', async () => {
    const managerDb = testEnv.authenticatedContext('manager_uid', { email_verified: true }).firestore();
    const ownerDb = testEnv.authenticatedContext('owner_uid', { email_verified: true }).firestore();

    await assertFails(
      managerDb.doc('organizations/org1/staff/cashier_uid').update({ role: 'supervisor' })
    );
    await assertSucceeds(
      ownerDb.doc('organizations/org1/staff/cashier_uid').update({ role: 'supervisor' })
    );
    await assertFails(
      ownerDb.doc('organizations/org1/staff/cashier_uid').update({ role: 'system_admin' })
    );
  });

  test('protects organization billing/status fields and blocks writes when suspended', async () => {
    const ownerDb = testEnv.authenticatedContext('owner_uid', { email_verified: true }).firestore();
    const viewerDb = testEnv.authenticatedContext('viewer_uid', { email_verified: true }).firestore();
    const guestDb = testEnv
      .authenticatedContext('anon_guest_1', { firebase: { sign_in_provider: 'anonymous' } })
      .firestore();
    const adminDb = testEnv.authenticatedContext('admin_uid', { email_verified: true }).firestore();

    // Viewer and guest cannot read root organization metadata
    await assertFails(viewerDb.doc('organizations/org1').get());
    await assertFails(guestDb.doc('organizations/org1').get());
    await assertSucceeds(ownerDb.doc('organizations/org1').get());

    // Owner cannot self-upgrade plan, alter status, spoof billingProviderId, or inject ghost fields
    await assertFails(ownerDb.doc('organizations/org1').update({ plan: 'ENTERPRISE' }));
    await assertFails(ownerDb.doc('organizations/org1').update({ status: 'SUSPENDED' }));
    await assertFails(ownerDb.doc('organizations/org1').update({ billingProviderId: 'spoofed' }));
    await assertFails(ownerDb.doc('organizations/org1').update({ isEnterprise: true }));

    // Owner CAN update non-billing organization profile fields while ACTIVE
    await assertSucceeds(
      ownerDb.doc('organizations/org1').update({
        name: 'Test Org 1 Updated',
        updatedAt: Date.now(),
        updatedBy: 'owner_uid',
      })
    );

    // When suspended by system_admin, owner/staff cannot mutate org or operational subcollections
    await assertSucceeds(adminDb.doc('organizations/org1').update({ status: 'SUSPENDED' }));
    await assertFails(ownerDb.doc('organizations/org1').update({ name: 'Should Fail Suspended' }));
    await assertFails(
      ownerDb.doc('organizations/org1/orders/ord_kitchen_1').update({ status: 'SERVED' })
    );
    await assertSucceeds(adminDb.doc('organizations/org1').update({ status: 'ACTIVE' }));
  });

  test('protects system_admin roleDefinitions, tightens guest order payloads, and blocks kitchen updates on cancelled orders', async () => {
    const ownerDb = testEnv.authenticatedContext('owner_uid', { email_verified: true }).firestore();
    const adminDb = testEnv.authenticatedContext('admin_uid', { email_verified: true }).firestore();
    const guestDb = testEnv
      .authenticatedContext('anon_guest_1', { firebase: { sign_in_provider: 'anonymous' } })
      .firestore();
    const waiterDb = testEnv.authenticatedContext('waiter_uid', { email_verified: true }).firestore();

    // Owner cannot create/modify/delete system_admin roleDefinition
    await assertFails(
      ownerDb.doc('organizations/org1/roleDefinitions/system_admin').set({
        organizationId: 'org1',
        name: 'Tampered',
        permissions: ['VIEW_POS'],
        isSystem: true,
      })
    );
    await assertSucceeds(
      adminDb.doc('organizations/org1/roleDefinitions/system_admin').set({
        organizationId: 'org1',
        name: 'System Admin',
        permissions: ['VIEW_POS'],
        isSystem: true,
      })
    );
    await assertFails(
      ownerDb.doc('organizations/org1/roleDefinitions/system_admin').delete()
    );

    // Owner CAN manage non-system_admin roleDefinitions
    await assertSucceeds(
      ownerDb.doc('organizations/org1/roleDefinitions/waiter').set({
        organizationId: 'org1',
        name: 'Floor Server',
        permissions: ['VIEW_POS'],
        isSystem: false,
      })
    );

    // Guest cannot inject unauthorized fields like txRef or spoofed orderSource on creation
    await assertFails(
      guestDb.doc('organizations/org1/orders/ord_guest_forged').set({
        organizationId: 'org1',
        customerId: 'anon_guest_1',
        orderType: 'DINE_IN',
        orderSource: 'cashier',
        txRef: 'SPOOFED',
        items: [{ id: 'i1', menuItemId: 'visible_dish', name: 'Tibs', quantity: 1, unitPrice: 450 }],
        subtotal: 450,
        taxTotal: 0,
        discountTotal: 0,
        grandTotal: 450,
        status: 'AWAITING_APPROVAL',
        paymentStatus: 'PENDING',
        createdBy: 'anon_guest_1',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
    );

    // Waiter can cancel PENDING order, and once CANCELLED waiter cannot reopen it
    await assertSucceeds(
      waiterDb.doc('organizations/org1/orders/ord_kitchen_1').update({
        status: 'CANCELLED',
        updatedAt: Date.now(),
        updatedBy: 'waiter_uid',
      })
    );
    await assertFails(
      waiterDb.doc('organizations/org1/orders/ord_kitchen_1').update({
        status: 'PENDING',
        updatedAt: Date.now(),
        updatedBy: 'waiter_uid',
      })
    );
  });
});

