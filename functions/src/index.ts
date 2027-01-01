import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from 'firebase-admin';

admin.initializeApp();

const ALLOWED_STAFF_ROLES = new Set([
  'system_admin',
  'owner',
  'manager',
  'supervisor',
  'cashier',
  'waiter',
  'kitchen',
  'viewer',
]);

const PRIVILEGED_CREATION_ROLES = new Set(['owner', 'system_admin']);
const DEFAULT_BRANCH_ID = 'br_main';
const DEFAULT_BRANCH_NAME = 'Main Branch';

export const createStaffUser = onCall(async (request) => {
  const { data, auth } = request;

  // 1. Verify Caller Auth & Role (Only ACTIVE MANAGER, OWNER, SYSTEM_ADMIN)
  if (!auth) {
    throw new HttpsError('unauthenticated', 'User must be authenticated to create staff.');
  }
  if (auth.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new HttpsError('permission-denied', 'Anonymous accounts cannot create staff.');
  }

  const rawName = data?.name;
  const rawEmail = data?.email;
  const rawRole = data?.role;
  const password = data?.password;
  const organizationId = data?.organizationId;

  if (
    typeof rawName !== 'string' ||
    typeof rawEmail !== 'string' ||
    typeof rawRole !== 'string' ||
    typeof password !== 'string' ||
    typeof organizationId !== 'string'
  ) {
    throw new HttpsError('invalid-argument', 'Missing or invalid required fields.');
  }

  const name = rawName.trim();
  const email = rawEmail.trim().toLowerCase();
  const normalizedRole = rawRole.trim().toLowerCase();

  if (!name || !email || !normalizedRole || !organizationId) {
    throw new HttpsError('invalid-argument', 'Missing required fields.');
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError('invalid-argument', 'A valid email address is required.');
  }

  if (password.length < 6) {
    throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');
  }

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(organizationId)) {
    throw new HttpsError('invalid-argument', 'Invalid organization identifier.');
  }

  if (!ALLOWED_STAFF_ROLES.has(normalizedRole)) {
    throw new HttpsError('invalid-argument', `Unsupported staff role: ${normalizedRole}`);
  }

  // Authorize based on authoritative RBAC source (supports staff/{uid} with fallback to memberships/{orgId}_{uid})
  const { callerId, callerRole, isSystemAdmin } = await assertAuthorizedManager(auth, organizationId);
  const db = admin.firestore();

  if (!isSystemAdmin) {
    if (normalizedRole === 'system_admin') {
      throw new HttpsError('permission-denied', 'Only a System Admin can assign the system_admin role.');
    }
    if (callerRole === 'manager' && PRIVILEGED_CREATION_ROLES.has(normalizedRole)) {
      throw new HttpsError('permission-denied', 'Managers cannot create Owner or System Admin accounts.');
    }
  }

  try {
    // 2. Create Firebase Auth user
    const userRecord = await admin.auth().createUser({
      email,
      password,
      displayName: name,
    });

    const staffDocId = userRecord.uid;

    try {
      await admin.auth().setCustomUserClaims(staffDocId, {
        organizationId,
        role: normalizedRole
      });
    } catch (claimsError) {
      console.error('Failed to set custom claims, rolling back auth user creation:', claimsError);
      await admin.auth().deleteUser(staffDocId);
      throw new HttpsError('internal', 'Failed to assign custom claims to new user.');
    }

    const shortCode = staffDocId.slice(0, 6).toUpperCase();
    const nameParts = name.split(/\s+/);
    const staffData = {
      uid: staffDocId,
      firstName: nameParts[0],
      lastName: nameParts.slice(1).join(' ') || '',
      displayName: name,
      email,
      staffCode: `STF-${shortCode}`,
      role: normalizedRole,
      assignedRoles: [normalizedRole],
      status: 'ACTIVE',
      organizationId,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: callerId,
    };

    const userData = {
      email,
      name,
      displayName: name,
      role: normalizedRole,
      globalRole: normalizedRole === 'system_admin' ? 'system_admin' : 'USER',
      status: 'ACTIVE',
      organizationId,
      defaultOrganizationId: organizationId,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      registeredByOrg: organizationId,
    };

    const membershipId = `${organizationId}_${staffDocId}`;
    const membershipData = {
      id: membershipId,
      userId: staffDocId,
      organizationId,
      role: normalizedRole,
      status: 'ACTIVE',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: callerId,
    };

    // 3. Execute Atomically
    const writeBatch = db.batch();

    // Create users/{uid}
    const userRef = db.doc(`users/${staffDocId}`);
    writeBatch.set(userRef, userData);

    // Create organizations/{orgId}/staff/{uid}
    const staffRef = db.doc(`organizations/${organizationId}/staff/${staffDocId}`);
    writeBatch.set(staffRef, staffData);

    // Create memberships/{orgId}_{uid}
    const membershipRef = db.doc(`memberships/${membershipId}`);
    writeBatch.set(membershipRef, membershipData);

    try {
      await writeBatch.commit();
    } catch (batchError) {
      // Rollback Auth User if Firestore writes fail
      console.error('Firestore batch write failed, rolling back auth user creation:', batchError);
      try {
        await admin.auth().deleteUser(staffDocId);
      } catch (rollbackError) {
        console.error('Failed to rollback auth user creation:', rollbackError);
      }
      throw batchError;
    }

    return {
      success: true,
      uid: staffDocId,
      message: 'Staff user created successfully.'
    };
  } catch (error: any) {
    console.error('Error creating staff user:', error);
    if (error instanceof HttpsError) {
      throw error;
    }
    if (error?.code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', 'A user with this email address already exists.');
    }
    if (error?.code === 'auth/invalid-email') {
      throw new HttpsError('invalid-argument', 'The email address is not valid.');
    }
    if (error?.code === 'auth/invalid-password') {
      throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');
    }
    throw new HttpsError('internal', error?.message || 'An error occurred during user creation.');
  }
});

const ALLOWED_STAFF_STATUSES = new Set([
  'ACTIVE',
  'INACTIVE',
  'PENDING_APPROVAL',
  'SUSPENDED',
  'REJECTED',
]);

async function assertAuthorizedManager(
  auth: { uid: string; token: admin.auth.DecodedIdToken },
  organizationId: string
): Promise<{ callerId: string; callerRole: string; isSystemAdmin: boolean }> {
  const callerId = auth.uid;
  const db = admin.firestore();

  if (auth.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new HttpsError('permission-denied', 'Anonymous accounts cannot manage staff.');
  }

  const tokenRole = auth.token?.role ? String(auth.token.role).toLowerCase() : null;
  let isSystemAdmin = tokenRole === 'system_admin';
  let callerRole: string | null = tokenRole;

  const callerUserDoc = await db.doc(`users/${callerId}`).get();
  if (callerUserDoc.exists) {
    const callerUserData = callerUserDoc.data();
    const userStatus = callerUserData?.status ? String(callerUserData.status).toUpperCase() : 'ACTIVE';
    if (userStatus !== 'ACTIVE') {
      throw new HttpsError('permission-denied', 'Caller account is not active.');
    }
    const docRole = callerUserData?.role ? String(callerUserData.role).toLowerCase() : null;
    const docGlobalRole = callerUserData?.globalRole ? String(callerUserData.globalRole).toLowerCase() : null;
    if (docRole === 'system_admin' || docGlobalRole === 'system_admin') {
      isSystemAdmin = true;
      callerRole = 'system_admin';
    }
  }

  if (isSystemAdmin) {
    return { callerId, callerRole: 'system_admin', isSystemAdmin: true };
  }

  const orgDoc = await db.doc(`organizations/${organizationId}`).get();
  if (orgDoc.exists) {
    const orgStatus = orgDoc.data()?.status ? String(orgDoc.data()?.status).trim().toUpperCase() : 'ACTIVE';
    if (orgStatus !== 'ACTIVE') {
      throw new HttpsError('permission-denied', `Organization workspace is ${orgStatus.toLowerCase()}.`);
    }
  }

  const callerStaffDoc = await db.doc(`organizations/${organizationId}/staff/${callerId}`).get();
  if (callerStaffDoc.exists) {
    const callerData = callerStaffDoc.data();
    const callerStatus = callerData?.status ? String(callerData.status).toUpperCase() : '';
    if (callerStatus !== 'ACTIVE') {
      throw new HttpsError('permission-denied', 'Caller staff record is not active.');
    }

    callerRole = callerData?.role ? String(callerData.role).toLowerCase() : null;
  } else {
    const membershipDoc = await db.doc(`memberships/${organizationId}_${callerId}`).get();
    if (!membershipDoc.exists) {
      throw new HttpsError('permission-denied', 'Caller is not part of the organization.');
    }
    const memData = membershipDoc.data();
    const memOrgId = memData?.organizationId ? String(memData.organizationId) : '';
    const memUserId = memData?.userId ? String(memData.userId) : '';
    const memStatus = memData?.status ? String(memData.status).toUpperCase() : 'ACTIVE';
    if (memOrgId !== organizationId || memUserId !== callerId || memStatus !== 'ACTIVE') {
      throw new HttpsError('permission-denied', 'Active organization membership is required.');
    }
    callerRole = memData?.role ? String(memData.role).toLowerCase() : null;
  }

  if (callerRole !== 'manager' && callerRole !== 'owner' && callerRole !== 'system_admin') {
    throw new HttpsError('permission-denied', 'Caller does not have sufficient permissions to manage staff.');
  }

  return { callerId, callerRole, isSystemAdmin: callerRole === 'system_admin' };
}

export const bootstrapAdmin = onCall(async (request) => {
  const { data, auth } = request;

  if (!auth) {
    throw new HttpsError('unauthenticated', 'You must sign in before initializing the System Administrator.');
  }
  if (auth.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new HttpsError('permission-denied', 'Anonymous guests cannot claim System Administrator access.');
  }

  const callerId = auth.uid;
  const rawOrgId = typeof data?.organizationId === 'string' ? data.organizationId.trim() : 'org_main';
  const organizationId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawOrgId) ? rawOrgId : 'org_main';
  const organizationName = typeof data?.organizationName === 'string' && data.organizationName.trim()
    ? data.organizationName.trim().slice(0, 120)
    : 'IRSW Main Branch';

  const authUser = await admin.auth().getUser(callerId);
  const email = (authUser.email || '').trim().toLowerCase();
  if (!email) {
    throw new HttpsError('failed-precondition', 'Authenticated account must have a verified email address.');
  }
  if (authUser.emailVerified !== true) {
    throw new HttpsError(
      'failed-precondition',
      'Email address must be verified before initializing the System Administrator.'
    );
  }

  const allowedEmailsRaw = (process.env.BOOTSTRAP_ADMIN_EMAILS || '').trim();
  if (allowedEmailsRaw) {
    const allowedEmails = new Set(
      allowedEmailsRaw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    );
    if (allowedEmails.size > 0 && !allowedEmails.has(email)) {
      throw new HttpsError(
        'permission-denied',
        'This email address is not authorized to initialize the System Administrator.'
      );
    }
  }

  const displayName =
    (typeof data?.displayName === 'string' && data.displayName.trim())
      ? data.displayName.trim().slice(0, 120)
      : (authUser.displayName || email.split('@')[0] || 'System Admin');

  const db = admin.firestore();
  const nowMs = Date.now();
  const shortCode = callerId.slice(0, 6).toUpperCase();
  const nameParts = displayName.split(/\s+/);
  const membershipId = `${organizationId}_${callerId}`;

  const bootstrapLockRef = db.doc('systemBootstrap/admin');
  const globalAdminQuery = db
    .collection('users')
    .where('globalRole', '==', 'system_admin')
    .limit(1);
  const roleAdminQuery = db
    .collection('users')
    .where('role', '==', 'system_admin')
    .limit(1);

  await db.runTransaction(async (tx) => {
    const bootstrapLockSnap = await tx.get(bootstrapLockRef);
    if (bootstrapLockSnap.exists && bootstrapLockSnap.data()?.adminUid !== callerId) {
      throw new HttpsError(
        'failed-precondition',
        'System Administrator has already been initialized. Please contact your administrator for staff onboarding.'
      );
    }

    const [existingGlobalAdmins, existingRoleAdmins] = await Promise.all([
      tx.get(globalAdminQuery),
      tx.get(roleAdminQuery),
    ]);
    const existingAdminDoc = existingGlobalAdmins.docs[0] || existingRoleAdmins.docs[0];
    if (existingAdminDoc && existingAdminDoc.id !== callerId) {
      throw new HttpsError(
        'failed-precondition',
        'System Administrator has already been initialized. Please contact your administrator for staff onboarding.'
      );
    }

    const orgRef = db.doc(`organizations/${organizationId}`);
    const orgSnap = await tx.get(orgRef);
    const branchRef = db.doc(`organizations/${organizationId}/branches/${DEFAULT_BRANCH_ID}`);
    const branchSnap = await tx.get(branchRef);
    const userRef = db.doc(`users/${callerId}`);
    const staffRef = db.doc(`organizations/${organizationId}/staff/${callerId}`);
    const membershipRef = db.doc(`memberships/${membershipId}`);
    const auditRef = db.collection(`organizations/${organizationId}/auditLogs`).doc();

    if (!bootstrapLockSnap.exists) {
      tx.set(bootstrapLockRef, {
        initialized: true,
        adminUid: callerId,
        email,
        organizationId,
        initializedAt: nowMs,
      });
    }

    if (!orgSnap.exists) {
      tx.set(orgRef, {
        id: organizationId,
        name: organizationName,
        status: 'ACTIVE',
        plan: 'ENTERPRISE',
        contactEmail: email,
        defaultBranchId: DEFAULT_BRANCH_ID,
        settings: {
          currency: 'ETB',
          timezone: 'Africa/Addis_Ababa',
          taxRate: 0.15,
        },
        createdAt: nowMs,
        updatedAt: nowMs,
        createdBy: callerId,
      });
    } else if (!orgSnap.data()?.defaultBranchId) {
      tx.set(
        orgRef,
        {
          defaultBranchId: DEFAULT_BRANCH_ID,
          updatedAt: nowMs,
        },
        { merge: true }
      );
    }

    if (!branchSnap.exists) {
      tx.set(branchRef, {
        id: DEFAULT_BRANCH_ID,
        organizationId,
        name: DEFAULT_BRANCH_NAME,
        status: 'ACTIVE',
        isDefault: true,
        createdAt: nowMs,
        updatedAt: nowMs,
        createdBy: callerId,
      });
    }

    tx.set(
      userRef,
      {
        id: callerId,
        email,
        name: displayName,
        displayName,
        role: 'system_admin',
        globalRole: 'system_admin',
        status: 'ACTIVE',
        organizationId,
        defaultOrganizationId: organizationId,
        registeredByOrg: organizationId,
        createdAt: nowMs,
        updatedAt: nowMs,
      },
      { merge: true }
    );

    tx.set(
      staffRef,
      {
        uid: callerId,
        firstName: nameParts[0] || 'System',
        lastName: nameParts.slice(1).join(' ') || 'Admin',
        displayName,
        email,
        staffCode: `ADM-${shortCode}`,
        role: 'system_admin',
        assignedRoles: ['system_admin'],
        status: 'ACTIVE',
        organizationId,
        createdAt: nowMs,
        updatedAt: nowMs,
        createdBy: callerId,
      },
      { merge: true }
    );

    tx.set(
      membershipRef,
      {
        id: membershipId,
        userId: callerId,
        organizationId,
        role: 'system_admin',
        status: 'ACTIVE',
        createdAt: nowMs,
        updatedAt: nowMs,
        createdBy: callerId,
      },
      { merge: true }
    );

    tx.set(auditRef, {
      id: auditRef.id,
      organizationId,
      timestamp: nowMs,
      userRole: 'system_admin',
      userIdentifier: displayName,
      action: 'SYSTEM_ADMIN_BOOTSTRAPPED',
      targetEntityType: 'User',
      targetEntityId: callerId,
      outcome: 'SUCCESS',
      notes: `Initialized System Administrator (${email}) for organization ${organizationId}.`,
      createdAt: nowMs,
      updatedAt: nowMs,
      createdBy: callerId,
    });
  });

  await admin.auth().setCustomUserClaims(callerId, {
    organizationId,
    role: 'system_admin',
  });

  return {
    success: true,
    uid: callerId,
    organizationId,
    role: 'system_admin',
    message: 'System Administrator bootstrapped successfully.',
  };
});

export const updateStaffStatus = onCall(async (request) => {
  const { data, auth } = request;
  if (!auth) {
    throw new HttpsError('unauthenticated', 'User must be authenticated to update staff status.');
  }

  const organizationId = typeof data?.organizationId === 'string' ? data.organizationId.trim() : '';
  const targetUid = typeof data?.staffId === 'string' ? data.staffId.trim() : '';
  const rawStatus = typeof data?.status === 'string' ? data.status.trim().toUpperCase() : '';

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(organizationId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
    throw new HttpsError('invalid-argument', 'Valid organizationId and staffId are required.');
  }
  if (!ALLOWED_STAFF_STATUSES.has(rawStatus)) {
    throw new HttpsError('invalid-argument', `Unsupported staff status: ${rawStatus}`);
  }

  try {
    const { callerId, callerRole, isSystemAdmin } = await assertAuthorizedManager(auth, organizationId);
    if (targetUid === callerId) {
      throw new HttpsError('failed-precondition', 'Cannot modify status of your own active session.');
    }

    const db = admin.firestore();
    const staffRef = db.doc(`organizations/${organizationId}/staff/${targetUid}`);
    const staffSnap = await staffRef.get();
    if (!staffSnap.exists) {
      throw new HttpsError('not-found', 'Target staff record not found.');
    }

    const targetRole = String(staffSnap.data()?.role || '').toLowerCase();
    if (!isSystemAdmin) {
      if (targetRole === 'system_admin') {
        throw new HttpsError('permission-denied', 'Only a System Admin can modify a System Admin account.');
      }
      if (callerRole === 'manager' && targetRole === 'owner') {
        throw new HttpsError('permission-denied', 'Managers cannot modify Owner accounts.');
      }
    }

    const nowMs = Date.now();
    const membershipRef = db.doc(`memberships/${organizationId}_${targetUid}`);
    const userRef = db.doc(`users/${targetUid}`);
    const auditRef = db.collection(`organizations/${organizationId}/auditLogs`).doc();

    const batch = db.batch();
    batch.update(staffRef, {
      status: rawStatus,
      updatedAt: nowMs,
      updatedBy: callerId,
    });

    const memSnap = await membershipRef.get();
    if (memSnap.exists) {
      batch.update(membershipRef, {
        status: rawStatus,
        updatedAt: nowMs,
        updatedBy: callerId,
      });
    }

    const userSnap = await userRef.get();
    if (userSnap.exists) {
      batch.update(userRef, {
        status: rawStatus,
        updatedAt: nowMs,
      });
    }

    batch.set(auditRef, {
      id: auditRef.id,
      organizationId,
      timestamp: nowMs,
      userRole: callerRole,
      userIdentifier: auth.token?.email || callerId,
      action: 'STAFF_STATUS_UPDATED',
      targetEntityType: 'User',
      targetEntityId: targetUid,
      outcome: 'SUCCESS',
      notes: `Account status shifted to ${rawStatus} by ${callerRole}.`,
      createdAt: nowMs,
      updatedAt: nowMs,
      createdBy: callerId,
    });

    await batch.commit();

    // Sync Firebase Auth disabled flag & revoke active tokens when deactivated
    try {
      const shouldDisable = rawStatus !== 'ACTIVE';
      await admin.auth().updateUser(targetUid, { disabled: shouldDisable });
      if (shouldDisable) {
        await admin.auth().revokeRefreshTokens(targetUid);
      }
    } catch (authSyncErr) {
      console.warn('[updateStaffStatus] Firebase Auth sync warning:', authSyncErr);
    }

    return {
      success: true,
      staffId: targetUid,
      status: rawStatus,
    };
  } catch (error: any) {
    console.error('[updateStaffStatus] Failed:', error);
    if (error instanceof HttpsError) {
      throw error;
    }
    throw new HttpsError('internal', error?.message || 'Failed to update staff status.');
  }
});

export const updateStaffRole = onCall(async (request) => {
  const { data, auth } = request;
  if (!auth) {
    throw new HttpsError('unauthenticated', 'User must be authenticated to update staff roles.');
  }

  const organizationId = typeof data?.organizationId === 'string' ? data.organizationId.trim() : '';
  const targetUid = typeof data?.staffId === 'string' ? data.staffId.trim() : '';
  const newRole = typeof data?.role === 'string' ? data.role.trim().toLowerCase() : '';

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(organizationId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
    throw new HttpsError('invalid-argument', 'Valid organizationId and staffId are required.');
  }
  if (!ALLOWED_STAFF_ROLES.has(newRole)) {
    throw new HttpsError('invalid-argument', `Unsupported staff role: ${newRole}`);
  }

  try {
    const { callerId, callerRole, isSystemAdmin } = await assertAuthorizedManager(auth, organizationId);
    if (targetUid === callerId) {
      throw new HttpsError('failed-precondition', 'Cannot modify role of your own active session.');
    }

    const db = admin.firestore();
    const staffRef = db.doc(`organizations/${organizationId}/staff/${targetUid}`);
    const staffSnap = await staffRef.get();
    if (!staffSnap.exists) {
      throw new HttpsError('not-found', 'Target staff record not found.');
    }

    const currentTargetRole = String(staffSnap.data()?.role || '').toLowerCase();
    if (!isSystemAdmin) {
      if (newRole === 'system_admin' || currentTargetRole === 'system_admin') {
        throw new HttpsError('permission-denied', 'Only a System Admin can assign or modify system_admin.');
      }
      if (callerRole === 'manager' && (currentTargetRole === 'owner' || newRole === 'owner')) {
        throw new HttpsError('permission-denied', 'Managers cannot assign or modify Owner accounts.');
      }
    }

    const nowMs = Date.now();
    const membershipRef = db.doc(`memberships/${organizationId}_${targetUid}`);
    const userRef = db.doc(`users/${targetUid}`);
    const auditRef = db.collection(`organizations/${organizationId}/auditLogs`).doc();

    const batch = db.batch();
    batch.update(staffRef, {
      role: newRole,
      assignedRoles: [newRole],
      updatedAt: nowMs,
      updatedBy: callerId,
    });

    const memSnap = await membershipRef.get();
    if (memSnap.exists) {
      batch.update(membershipRef, {
        role: newRole,
        updatedAt: nowMs,
        updatedBy: callerId,
      });
    }

    const userSnap = await userRef.get();
    if (userSnap.exists) {
      batch.update(userRef, {
        role: newRole,
        globalRole: newRole === 'system_admin' ? 'system_admin' : 'USER',
        updatedAt: nowMs,
      });
    }

    batch.set(auditRef, {
      id: auditRef.id,
      organizationId,
      timestamp: nowMs,
      userRole: callerRole,
      userIdentifier: auth.token?.email || callerId,
      action: 'STAFF_ROLE_UPDATED',
      targetEntityType: 'User',
      targetEntityId: targetUid,
      outcome: 'SUCCESS',
      notes: `Role updated from ${currentTargetRole || 'unknown'} to ${newRole}.`,
      createdAt: nowMs,
      updatedAt: nowMs,
      createdBy: callerId,
    });

    await batch.commit();

    try {
      await admin.auth().setCustomUserClaims(targetUid, {
        organizationId,
        role: newRole,
      });
      await admin.auth().revokeRefreshTokens(targetUid);
    } catch (claimsErr) {
      console.warn('[updateStaffRole] Custom claims sync warning:', claimsErr);
    }

    return {
      success: true,
      staffId: targetUid,
      role: newRole,
    };
  } catch (error: any) {
    console.error('[updateStaffRole] Failed:', error);
    if (error instanceof HttpsError) {
      throw error;
    }
    throw new HttpsError('internal', error?.message || 'Failed to update staff role.');
  }
});

/**
 * Append-only audit log for system_admin read-only tenant support access.
 * Writes to top-level `supportAccessLogs` and tenant `organizations/{orgId}/auditLogs`.
 */
export const logSupportAccess = onCall({ region: 'us-central1' }, async (request) => {
  const auth = request.auth;
  if (!auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  const organizationId = String(request.data?.organizationId || '').trim();
  const reason = String(request.data?.reason || '').trim();
  const ticketRef = String(request.data?.ticketRef || '').trim().slice(0, 64);

  if (!organizationId || !/^[a-zA-Z0-9_-]{2,128}$/.test(organizationId)) {
    throw new HttpsError('invalid-argument', 'Valid organizationId is required.');
  }
  if (reason.length < 10 || reason.length > 400) {
    throw new HttpsError('invalid-argument', 'Support reason must be between 10 and 400 characters.');
  }

  const db = admin.firestore();
  const userSnap = await db.doc(`users/${auth.uid}`).get();
  const userData = userSnap.data() || {};
  const tokenRole = String(auth.token?.role || '').toLowerCase();
  const globalRole = String(userData.globalRole || userData.role || '').toLowerCase();
  const isSystemAdmin =
    tokenRole === 'system_admin' ||
    globalRole === 'system_admin' ||
    auth.token?.system_admin === true;

  if (!isSystemAdmin) {
    throw new HttpsError('permission-denied', 'Only system_admin accounts can log support access sessions.');
  }

  const nowMs = Date.now();
  const supportLogRef = db.collection('supportAccessLogs').doc();
  const auditRef = db.collection(`organizations/${organizationId}/auditLogs`).doc();

  const batch = db.batch();
  batch.set(supportLogRef, {
    id: supportLogRef.id,
    organizationId,
    actorUid: auth.uid,
    actorEmail: auth.token?.email || userData.email || '',
    actorRole: 'system_admin',
    reason,
    ...(ticketRef ? { ticketRef } : {}),
    createdAt: nowMs,
    source: 'CALLABLE',
  });

  batch.set(auditRef, {
    id: auditRef.id,
    organizationId,
    timestamp: nowMs,
    userRole: 'system_admin',
    userIdentifier: auth.token?.email || auth.uid,
    action: 'SUPPORT_ACCESS_READ_ONLY',
    targetEntityType: 'Organization',
    targetEntityId: organizationId,
    outcome: 'SUCCESS',
    notes: `${reason}${ticketRef ? ` [Ref: ${ticketRef}]` : ''}`,
    createdAt: nowMs,
    updatedAt: nowMs,
    createdBy: auth.uid,
  });

  await batch.commit();

  return {
    success: true,
    logId: supportLogRef.id,
    createdAt: nowMs,
  };
});

/**
 * Provision a new tenant organization with the standardized root + default branch structure.
 * Transactional subcollections (payments, dailySalesReports, ratings, guestSessions, recipes,
 * orders, inventory) are intentionally left to be created lazily on first write.
 */
export const createOrganization = onCall({ region: 'us-central1' }, async (request) => {
  const auth = request.auth;
  if (!auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }
  if (auth.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new HttpsError('permission-denied', 'Anonymous accounts cannot create organizations.');
  }

  const db = admin.firestore();
  const callerSnap = await db.doc(`users/${auth.uid}`).get();
  const callerData = callerSnap.data() || {};
  const isLiveSystemAdmin =
    String(callerData.globalRole || '').toLowerCase() === 'system_admin' &&
    String(callerData.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

  if (!isLiveSystemAdmin) {
    throw new HttpsError('permission-denied', 'Only active system_admin accounts can provision organizations.');
  }

  const organizationId = String(request.data?.organizationId || '').trim();
  const name = String(request.data?.name || '').trim();
  const contactEmail = String(request.data?.contactEmail || auth.token?.email || '').trim().toLowerCase();
  const rawPlan = String(request.data?.plan || 'BASIC').trim().toUpperCase();
  const plan = rawPlan === 'PRO' || rawPlan === 'ENTERPRISE' ? rawPlan : 'BASIC';
  const currency = String(request.data?.currency || 'ETB').trim().toUpperCase() || 'ETB';
  const timezone = String(request.data?.timezone || 'Africa/Addis_Ababa').trim() || 'Africa/Addis_Ababa';
  const rawTaxRate = Number(request.data?.taxRate ?? 0.15);
  const taxRate = Number.isFinite(rawTaxRate) && rawTaxRate >= 0 && rawTaxRate <= 1 ? rawTaxRate : 0.15;

  if (!organizationId || !/^[a-zA-Z0-9_-]{2,128}$/.test(organizationId)) {
    throw new HttpsError('invalid-argument', 'Valid organizationId is required (2-128 alphanumeric, underscore, or hyphen chars).');
  }
  if (!name || name.length > 150) {
    throw new HttpsError('invalid-argument', 'Organization name is required (max 150 chars).');
  }

  const nowMs = Date.now();
  const orgRef = db.doc(`organizations/${organizationId}`);
  const branchRef = db.doc(`organizations/${organizationId}/branches/${DEFAULT_BRANCH_ID}`);
  const auditRef = db.collection(`organizations/${organizationId}/auditLogs`).doc();

  await db.runTransaction(async (tx) => {
    const [orgSnap, branchSnap] = await Promise.all([tx.get(orgRef), tx.get(branchRef)]);

    if (!orgSnap.exists) {
      tx.set(orgRef, {
        id: organizationId,
        name,
        status: 'ACTIVE',
        plan,
        contactEmail,
        defaultBranchId: DEFAULT_BRANCH_ID,
        settings: {
          currency,
          timezone,
          taxRate,
        },
        createdAt: nowMs,
        updatedAt: nowMs,
        createdBy: auth.uid,
      });
    } else if (!orgSnap.data()?.defaultBranchId) {
      tx.set(
        orgRef,
        {
          defaultBranchId: DEFAULT_BRANCH_ID,
          updatedAt: nowMs,
        },
        { merge: true }
      );
    }

    if (!branchSnap.exists) {
      tx.set(branchRef, {
        id: DEFAULT_BRANCH_ID,
        organizationId,
        name: DEFAULT_BRANCH_NAME,
        status: 'ACTIVE',
        isDefault: true,
        createdAt: nowMs,
        updatedAt: nowMs,
        createdBy: auth.uid,
      });
    }

    tx.set(auditRef, {
      id: auditRef.id,
      organizationId,
      timestamp: nowMs,
      userRole: 'system_admin',
      userIdentifier: auth.token?.email || auth.uid,
      action: orgSnap.exists ? 'ORGANIZATION_DEFAULT_BRANCH_ENSURED' : 'ORGANIZATION_CREATED',
      targetEntityType: 'Organization',
      targetEntityId: organizationId,
      outcome: 'SUCCESS',
      notes: `Ensured default branch ${DEFAULT_BRANCH_ID} (${DEFAULT_BRANCH_NAME}).`,
      createdAt: nowMs,
      updatedAt: nowMs,
      createdBy: auth.uid,
    });
  });

  return {
    success: true,
    organizationId,
    defaultBranchId: DEFAULT_BRANCH_ID,
  };
});
