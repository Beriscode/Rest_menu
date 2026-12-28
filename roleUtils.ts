import { Role, STAFF_ROLES } from './types';

export const isStaff = (role: Role): boolean =>
  STAFF_ROLES.includes(role);

export const isGuest = (role: Role): boolean =>
  role === 'guest';

export const isSuperAdmin = (role: Role): boolean =>
  role === 'system_admin';

export const isReadOnlySystemAdmin = (role?: Role | string | null): boolean => {
  const normalized = String(role || '').trim().toLowerCase();
  return normalized === 'system_admin' || normalized === 'super_admin';
};

/**
 * IRSW Authority Node: Role Identity Aliases
 * isSuperAdmin is the authoritative check for kernel-level configuration access.
 */

/**
 * IRSW Authority Node: Kernel Permissions
 * canManageSystem grants access to core system configuration and flags.
 */
export const canManageSystem = (role: Role): boolean =>
  role === 'system_admin';

/**
 * IRSW Authority Node: Access Control Permissions
 * canManageRoles allows modification of the RBAC matrix.
 */
export const canManageRoles = (role: Role): boolean =>
  role === 'system_admin' || role === 'owner';

/**
 * IRSW Authority Node: Operational Permissions
 * canManageMenu allows catalogue modification and item availability toggling.
 */
export const canManageMenu = (role: Role): boolean =>
  ['manager', 'owner', 'system_admin'].includes(role);

/**
 * IRSW Authority Node: Governance Permissions
 * canReadAudit allows viewing the immutable system audit trail.
 */
export const canReadAudit = (role: Role): boolean =>
  ['manager', 'owner', 'system_admin'].includes(role);

/**
 * IRSW Authority Node: Transactional Permissions
 * canWriteOrders identifies roles capable of committing new order payloads to the ledger.
 */
export const canWriteOrders = (role: Role): boolean =>
  isStaff(role) || isGuest(role);
