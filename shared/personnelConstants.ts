import {
  EmploymentStatus,
  EmploymentType,
  StaffAddress,
  StaffEmergencyContact,
  StaffPermanentAddress,
  UserStatus,
} from '../types';
import { StaffDoc } from '../types/firestoreSchema';

export const DEFAULT_DEPARTMENTS: readonly string[] = [
  'Management and Administration',
  'Finance and Accounting',
  'Human Resources',
  'Restaurant Operations',
  'Kitchen and Food Preparation',
  'Food and Beverage Service',
  'Bar and Beverage',
  'Procurement and Store',
  'Cleaning and Sanitation',
  'Security',
  'Maintenance and Technical Support',
  'Delivery and Logistics',
  'Other',
];

export const DEFAULT_JOB_POSITIONS: readonly string[] = [
  'General Manager',
  'Restaurant Manager',
  'Assistant Manager',
  'Shift Supervisor',
  'HR Officer',
  'Accountant',
  'Cashier',
  'Head Chef',
  'Sous Chef',
  'Line Cook',
  'Pastry Chef',
  'Kitchen Assistant',
  'Dishwasher',
  'Head Waiter',
  'Waiter / Server',
  'Host / Hostess',
  'Bartender',
  'Barista',
  'Storekeeper',
  'Procurement Officer',
  'Cleaner / Housekeeper',
  'Security Guard',
  'Maintenance Technician',
  'Delivery Rider',
];

export const GENDER_OPTIONS = [
  'Male',
  'Female',
  'Other',
  'Prefer not to say',
] as const;

export const MARITAL_STATUS_OPTIONS = [
  'Single',
  'Married',
  'Divorced',
  'Widowed',
  'Prefer not to say',
] as const;

export const EMPLOYMENT_TYPE_OPTIONS: readonly EmploymentType[] = [
  'Permanent',
  'Contract',
  'Temporary',
  'Part-time',
  'Casual',
];

export const EMPLOYMENT_STATUS_OPTIONS: readonly EmploymentStatus[] = [
  'Active',
  'On Leave',
  'Suspended',
  'Terminated',
  'Resigned',
];

export const WORK_SCHEDULE_OPTIONS = [
  'Morning Shift (06:00 - 14:00)',
  'Day Shift (08:00 - 17:00)',
  'Afternoon Shift (14:00 - 22:00)',
  'Evening / Night Shift (18:00 - 02:00)',
  'Split Shift',
  'Rotating Shift',
  'Weekend Only',
  'Flexible',
] as const;

export const EMERGENCY_RELATIONSHIP_OPTIONS = [
  'Spouse',
  'Parent',
  'Sibling',
  'Child',
  'Relative',
  'Friend',
  'Guardian',
  'Other',
] as const;

export const EMPTY_CURRENT_ADDRESS: StaffAddress = {
  country: 'Ethiopia',
  region: '',
  city: '',
  subCityWoreda: '',
  kebele: '',
  specificAddress: '',
};

export const EMPTY_PERMANENT_ADDRESS: StaffPermanentAddress = {
  country: 'Ethiopia',
  region: '',
  city: '',
  specificAddress: '',
};

export const EMPTY_EMERGENCY_CONTACT: StaffEmergencyContact = {
  name: '',
  relationship: '',
  phone: '',
};

export function generateStaffCode(existingCodes: string[] = []): string {
  const normalized = new Set(existingCodes.map((c) => c.trim().toUpperCase()).filter(Boolean));
  const year = new Date().getFullYear().toString().slice(-2);
  for (let i = 0; i < 50; i++) {
    const rand = Math.floor(1000 + Math.random() * 9000);
    const candidate = `STF-${year}-${rand}`;
    if (!normalized.has(candidate)) {
      return candidate;
    }
  }
  return `STF-${year}-${Date.now().toString().slice(-5)}`;
}

export function generateStaffDocumentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `emp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }
  return `emp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function validatePhoneNumber(phone: string): boolean {
  const trimmed = phone.trim();
  if (!trimmed) return false;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  return /^\+?[0-9\s\-().]+$/.test(trimmed);
}

export function validateEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed) return true; // optional unless login account is enabled
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function mapEmploymentStatusToUserStatus(
  employmentStatus: EmploymentStatus,
  currentStatus?: UserStatus | string
): UserStatus {
  switch (employmentStatus) {
    case 'Active':
      return currentStatus === UserStatus.PENDING_APPROVAL
        ? UserStatus.PENDING_APPROVAL
        : UserStatus.ACTIVE;
    case 'On Leave':
    case 'Suspended':
      return UserStatus.SUSPENDED;
    case 'Terminated':
    case 'Resigned':
      return UserStatus.REJECTED;
    default:
      return UserStatus.ACTIVE;
  }
}

export function mapUserStatusToEmploymentStatus(
  status?: UserStatus | string,
  employmentStatus?: EmploymentStatus
): EmploymentStatus {
  if (employmentStatus) return employmentStatus;
  switch (status) {
    case UserStatus.SUSPENDED:
      return 'Suspended';
    case UserStatus.REJECTED:
      return 'Terminated';
    case 'INACTIVE':
      return 'Resigned';
    case UserStatus.ACTIVE:
    case UserStatus.PENDING_APPROVAL:
    default:
      return 'Active';
  }
}

export function getStaffDisplayName(record: {
  firstName?: string;
  middleName?: string;
  lastName?: string;
  displayName?: string;
  name?: string;
}): string {
  const parts = [record.firstName, record.middleName, record.lastName]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  if (parts.length > 0) return parts.join(' ');
  return (record.displayName || record.name || 'Unnamed Staff').trim();
}

export function splitFullName(fullName?: string): {
  firstName: string;
  middleName: string;
  lastName: string;
} {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', middleName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], middleName: '', lastName: '' };
  if (parts.length === 2) return { firstName: parts[0], middleName: '', lastName: parts[1] };
  return {
    firstName: parts[0],
    middleName: parts.slice(1, -1).join(' '),
    lastName: parts[parts.length - 1],
  };
}

export function mergeUniqueOptions(defaults: readonly string[], custom?: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...defaults, ...(custom || [])]) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function getEmploymentStatusBadgeClass(status: EmploymentStatus): string {
  switch (status) {
    case 'Active':
      return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    case 'On Leave':
      return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    case 'Suspended':
      return 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800';
    case 'Terminated':
    case 'Resigned':
      return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
    default:
      return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
}

export function isLegacyStaffLinkedAccount(doc: Partial<StaffDoc>): boolean {
  if (typeof doc.hasLoginAccount === 'boolean') return doc.hasLoginAccount;
  return Boolean(doc.uid);
}
