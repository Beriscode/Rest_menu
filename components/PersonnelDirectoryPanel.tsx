import React, { useMemo, useState } from 'react';
import {
  OrganizationProfile,
  Role,
  RoleDefinition,
  ShiftRecord,
  ShiftStatus,
  UserProfile,
  UserStatus,
} from '../types';
import { Button } from './Button';
import { PersonnelFormModal, StaffProfileFormValues } from './PersonnelFormModal';
import { PersonnelDetailModal } from './PersonnelDetailModal';
import { PersonnelSettingsModal } from './PersonnelSettingsModal';
import {
  DEFAULT_DEPARTMENTS,
  DEFAULT_JOB_POSITIONS,
  EMPLOYMENT_STATUS_OPTIONS,
  getEmploymentStatusBadgeClass,
  getStaffDisplayName,
  mapUserStatusToEmploymentStatus,
  mergeUniqueOptions,
} from '../shared/personnelConstants';
import { LimitReachedBanner } from './SubscriptionGateViews';

interface PersonnelDirectoryPanelProps {
  staffDirectory: UserProfile[];
  roleDefinitions: RoleDefinition[];
  shifts: ShiftRecord[];
  currentUserRole?: Role;
  currentUserId?: string;
  currentUserName?: string;
  organizationProfile?: OrganizationProfile | null;
  onSaveStaffProfile: (values: StaffProfileFormValues) => Promise<{ photoWarning?: string } | void>;
  onUpdateStaffStatus?: (staffId: string, status: UserStatus) => Promise<void> | void;
  onUpdateStaffRole?: (staffId: string, role: Role) => Promise<void> | void;
  onArchiveStaffProfile?: (staff: UserProfile, archived: boolean) => Promise<void>;
  onSavePersonnelSettings?: (next: {
    customDepartments: string[];
    customPositions: string[];
    branches: string[];
  }) => Promise<void>;
  mockUserLimit?: {
    current: number;
    max: number;
    isAtLimit: boolean;
    tenantName: string;
    allowMultiBranch: boolean;
    onInviteMockUser: (name: string, email: string, role: Role) => { ok: boolean; error?: string };
    onUpgradeToPro: () => void;
  };
  subscriptionLimits?: {
    planName: string;
    activeStaff: number;
    maxStaff: number;
    branchesUsed: number;
    maxBranches: number;
    isReadOnlyExpired: boolean;
    onUpgradePlan?: () => void;
  };
}

export const PersonnelDirectoryPanel: React.FC<PersonnelDirectoryPanelProps> = ({
  staffDirectory,
  roleDefinitions,
  shifts,
  currentUserRole,
  currentUserId,
  currentUserName,
  organizationProfile,
  onSaveStaffProfile,
  onUpdateStaffStatus,
  onUpdateStaffRole,
  onArchiveStaffProfile,
  onSavePersonnelSettings,
  mockUserLimit,
  subscriptionLimits,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [viewMode, setViewMode] = useState<'ACTIVE' | 'ARCHIVED'>('ACTIVE');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<UserProfile | null>(null);
  const [viewingStaff, setViewingStaff] = useState<UserProfile | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [archiveConfirmTarget, setArchiveConfirmTarget] = useState<UserProfile | null>(null);

  const [updatingStaffId, setUpdatingStaffId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);
  const [isMockInviteOpen, setIsMockInviteOpen] = useState(false);
  const [mockInviteName, setMockInviteName] = useState('');
  const [mockInviteEmail, setMockInviteEmail] = useState('');
  const [mockInviteRole, setMockInviteRole] = useState<Role>('viewer');

  const canManagePersonnel =
    currentUserRole === 'owner' || currentUserRole === 'system_admin';

  const customDepartments = organizationProfile?.settings?.customDepartments || [];
  const customPositions = organizationProfile?.settings?.customPositions || [];
  const branches = organizationProfile?.settings?.branches || [];

  const departmentOptions = useMemo(() => {
    const fromStaff = staffDirectory.map((s) => s.department || '').filter(Boolean);
    return mergeUniqueOptions([...DEFAULT_DEPARTMENTS, ...fromStaff], customDepartments);
  }, [staffDirectory, customDepartments]);

  const positionOptions = useMemo(() => {
    const fromStaff = staffDirectory.map((s) => s.position || '').filter(Boolean);
    return mergeUniqueOptions([...DEFAULT_JOB_POSITIONS, ...fromStaff], customPositions);
  }, [staffDirectory, customPositions]);

  const branchOptions = useMemo(() => {
    const fromStaff = staffDirectory.map((s) => s.dutyStation || '').filter(Boolean);
    const base = branches.length > 0 ? branches : organizationProfile?.name ? [organizationProfile.name] : [];
    return mergeUniqueOptions(base, fromStaff);
  }, [branches, organizationProfile?.name, staffDirectory]);

  const activeCount = useMemo(
    () => staffDirectory.filter((s) => !s.archived).length,
    [staffDirectory]
  );
  const archivedCount = useMemo(
    () => staffDirectory.filter((s) => Boolean(s.archived)).length,
    [staffDirectory]
  );
  const linkedLoginCount = useMemo(
    () =>
      staffDirectory.filter(
        (s) =>
          !s.archived &&
          (typeof s.hasLoginAccount === 'boolean' ? s.hasLoginAccount : Boolean(s.uid))
      ).length,
    [staffDirectory]
  );
  const onLeaveOrSuspendedCount = useMemo(
    () =>
      staffDirectory.filter((s) => {
        if (s.archived) return false;
        const st = mapUserStatusToEmploymentStatus(s.status, s.employmentStatus);
        return st === 'On Leave' || st === 'Suspended';
      }).length,
    [staffDirectory]
  );

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffDirectory.filter((staff) => {
      if (viewMode === 'ARCHIVED' ? !staff.archived : Boolean(staff.archived)) {
        return false;
      }

      if (q) {
        const haystack = [
          getStaffDisplayName(staff),
          staff.staffCode,
          staff.employeeId,
          staff.email,
          staff.phone,
          staff.department,
          staff.position,
          staff.dutyStation,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (departmentFilter && (staff.department || '') !== departmentFilter) {
        return false;
      }
      if (positionFilter && (staff.position || '') !== positionFilter) {
        return false;
      }
      if (branchFilter && (staff.dutyStation || '') !== branchFilter) {
        return false;
      }
      if (statusFilter) {
        const empStatus = mapUserStatusToEmploymentStatus(staff.status, staff.employmentStatus);
        if (empStatus !== statusFilter) return false;
      }
      return true;
    });
  }, [staffDirectory, viewMode, searchQuery, departmentFilter, positionFilter, branchFilter, statusFilter]);

  const hasFilters = Boolean(
    searchQuery.trim() || departmentFilter || positionFilter || branchFilter || statusFilter
  );

  const clearFilters = () => {
    setSearchQuery('');
    setDepartmentFilter('');
    setPositionFilter('');
    setBranchFilter('');
    setStatusFilter('');
  };

  const canManageTarget = (staff: UserProfile): boolean => {
    if (!canManagePersonnel) return false;
    const targetId = staff.id || staff.uid || '';
    if (!targetId) return false;
    if (staff.uid === currentUserId || staff.id === currentUserId) return false;
    if (currentUserRole !== 'system_admin' && staff.role === 'system_admin') return false;
    return true;
  };

  const assignableRoles = useMemo(
    () =>
      roleDefinitions.filter(
        (r) =>
          r.id !== 'guest' &&
          (r.id !== 'system_admin' || currentUserRole === 'system_admin') &&
          (currentUserRole !== 'manager' || r.id !== 'owner')
      ),
    [roleDefinitions, currentUserRole]
  );

  const handleOpenCreate = () => {
    setBanner(null);
    setEditingStaff(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (staff: UserProfile) => {
    setBanner(null);
    setEditingStaff(staff);
    setIsFormOpen(true);
  };

  const handleFormSubmit = async (values: StaffProfileFormValues) => {
    const result = await onSaveStaffProfile(values);
    if (result?.photoWarning) {
      setBanner({
        type: 'warning',
        message: result.photoWarning,
      });
      return;
    }
    setBanner({
      type: 'success',
      message: values.isEdit
        ? `Updated staff profile for ${values.firstName} ${values.lastName}.`
        : values.createLoginAccount
          ? `Registered ${values.firstName} ${values.lastName} and created application login account.`
          : `Registered employee profile for ${values.firstName} ${values.lastName}.`,
    });
  };

  const handleStatusChange = async (staff: UserProfile, nextStatus: UserStatus) => {
    const targetId = staff.id || staff.uid || '';
    if (!targetId || !onUpdateStaffStatus) return;
    setBanner(null);
    setUpdatingStaffId(targetId);
    try {
      await onUpdateStaffStatus(targetId, nextStatus);
      setBanner({
        type: 'success',
        message: `Updated status for ${getStaffDisplayName(staff)} to ${nextStatus.replace(/_/g, ' ')}.`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', message: err?.message || 'Failed to update staff status.' });
    } finally {
      setUpdatingStaffId(null);
    }
  };

  const handleArchiveConfirmed = async () => {
    if (!archiveConfirmTarget || !onArchiveStaffProfile) return;
    const target = archiveConfirmTarget;
    const nextArchived = !target.archived;
    setArchiveConfirmTarget(null);
    setBanner(null);
    const targetId = target.id || target.uid || '';
    setUpdatingStaffId(targetId);
    try {
      await onArchiveStaffProfile(target, nextArchived);
      if (viewingStaff && (viewingStaff.id || viewingStaff.uid) === targetId) {
        setViewingStaff(null);
      }
      setBanner({
        type: 'success',
        message: nextArchived
          ? `Archived staff profile for ${getStaffDisplayName(target)}.`
          : `Restored staff profile for ${getStaffDisplayName(target)}.`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', message: err?.message || 'Failed to update archive status.' });
    } finally {
      setUpdatingStaffId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <div className="bg-white dark:bg-[#0e1b14] p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-[#263830] shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white uppercase tracking-tight">
              Personnel Directory
            </h3>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1">
              Manage employee records, positions, departments, duty stations, and linked application accounts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {canManagePersonnel && onSavePersonnelSettings && (
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-[#334b3f] bg-slate-50 dark:bg-[#13211a] text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1c3026]"
              >
                <i className="fas fa-sliders mr-1.5"></i> Departments & Positions
              </button>
            )}
            {canManagePersonnel && (() => {
              const isStaffLimitBlocked = Boolean(
                !mockUserLimit &&
                  subscriptionLimits &&
                  (subscriptionLimits.isReadOnlyExpired || subscriptionLimits.activeStaff >= subscriptionLimits.maxStaff)
              );
              return (
              <Button
                type="button"
                disabled={Boolean(mockUserLimit?.isAtLimit) || isStaffLimitBlocked}
                title={
                  mockUserLimit?.isAtLimit
                    ? `Basic limit reached (${mockUserLimit.current}/${mockUserLimit.max} users). Upgrade to Pro.`
                    : subscriptionLimits?.isReadOnlyExpired
                      ? 'Subscription expired. Upgrade your plan to add new staff.'
                      : isStaffLimitBlocked
                        ? `Staff limit reached (${subscriptionLimits?.activeStaff}/${subscriptionLimits?.maxStaff}). Upgrade your plan.`
                        : undefined
                }
                onClick={() => {
                  if (mockUserLimit) {
                    if (mockUserLimit.isAtLimit) return;
                    setBanner(null);
                    setIsMockInviteOpen((v) => !v);
                    return;
                  }
                  if (isStaffLimitBlocked) return;
                  handleOpenCreate();
                }}
                className="px-5 py-2.5 rounded-xl font-bold uppercase text-xs tracking-wider shadow-glow disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <i className={`fas ${mockUserLimit?.isAtLimit || isStaffLimitBlocked ? 'fa-lock' : 'fa-user-plus'} mr-2`}></i>
                {mockUserLimit ? 'Invite User' : 'Register Staff'}
              </Button>
              );
            })()}
          </div>
        </div>

        {mockUserLimit?.isAtLimit && (
          <LimitReachedBanner
            title="User Seat Limit Reached"
            usageLabel={`${mockUserLimit.current}/${mockUserLimit.max} users`}
            message={`${mockUserLimit.tenantName} is on the Basic plan (max ${mockUserLimit.max} active users). Invite User is disabled until you upgrade to Pro.`}
            onUpgradeToPro={mockUserLimit.onUpgradeToPro}
          />
        )}

        {!mockUserLimit && subscriptionLimits && (subscriptionLimits.isReadOnlyExpired || subscriptionLimits.activeStaff >= subscriptionLimits.maxStaff) && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <i className="fas fa-lock text-xs" aria-hidden="true"></i>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                  {subscriptionLimits.isReadOnlyExpired
                    ? 'Workspace Read-Only — Plan Expired'
                    : `Staff Limit Reached (${subscriptionLimits.activeStaff} / ${subscriptionLimits.maxStaff})`}
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  {subscriptionLimits.isReadOnlyExpired
                    ? 'New staff additions are paused until your bundle is renewed. Sales Reports and Upgrade Request remain available.'
                    : `Your ${subscriptionLimits.planName} bundle allows up to ${subscriptionLimits.maxStaff} active staff. Upgrade your plan to add more.`}
                </p>
              </div>
            </div>
            {subscriptionLimits.onUpgradePlan && (
              <button
                type="button"
                onClick={subscriptionLimits.onUpgradePlan}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold uppercase tracking-wider shrink-0 cursor-pointer"
              >
                Upgrade Plan
              </button>
            )}
          </div>
        )}

        {mockUserLimit && !mockUserLimit.isAtLimit && isMockInviteOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = mockUserLimit.onInviteMockUser(mockInviteName, mockInviteEmail, mockInviteRole);
              if (res.ok) {
                setBanner({ type: 'success', message: `Invited ${mockInviteName.trim()} (${mockInviteRole}) to ${mockUserLimit.tenantName}.` });
                setMockInviteName('');
                setMockInviteEmail('');
                setIsMockInviteOpen(false);
              } else {
                setBanner({ type: 'error', message: res.error || 'Could not invite user.' });
              }
            }}
            className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-brand-600/30 dark:border-[#84cc16]/40 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
          >
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={mockInviteName}
                onChange={(e) => setMockInviteName(e.target.value)}
                placeholder="e.g. Meron Tadesse"
                className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#0e1b14] border border-slate-300 dark:border-[#334b3f] text-xs font-medium text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Email</label>
              <input
                type="email"
                required
                value={mockInviteEmail}
                onChange={(e) => setMockInviteEmail(e.target.value)}
                placeholder="meron@example.test"
                className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#0e1b14] border border-slate-300 dark:border-[#334b3f] text-xs font-medium text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Role</label>
              <select
                value={mockInviteRole}
                onChange={(e) => setMockInviteRole(e.target.value as Role)}
                className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#0e1b14] border border-slate-300 dark:border-[#334b3f] text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="viewer">Viewer</option>
                <option value="waiter">Waiter</option>
                <option value="manager">Manager</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 h-9 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Send Mock Invite
              </button>
              <button
                type="button"
                onClick={() => setIsMockInviteOpen(false)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-[#334b3f] text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200/80 dark:border-[#263830]">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Active Staff Profiles
            </span>
            <span className="text-2xl font-mono font-black text-slate-900 dark:text-white mt-1 block">
              {activeCount}
            </span>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200/80 dark:border-[#263830]">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Linked Login Accounts
            </span>
            <span className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
              {linkedLoginCount}
            </span>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200/80 dark:border-[#263830]">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              On Leave / Suspended
            </span>
            <span className="text-2xl font-mono font-black text-amber-600 dark:text-amber-400 mt-1 block">
              {onLeaveOrSuspendedCount}
            </span>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200/80 dark:border-[#263830]">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Archived Records
            </span>
            <span className="text-2xl font-mono font-black text-slate-600 dark:text-slate-300 mt-1 block">
              {archivedCount}
            </span>
          </div>
        </div>

        {/* Feedback Banner */}
        {banner && (
          <div
            className={`px-4 py-3 rounded-xl text-xs font-bold flex items-center justify-between gap-3 border ${
              banner.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-500/60 text-emerald-900 dark:text-emerald-100'
                : banner.type === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-500/60 text-amber-900 dark:text-amber-100'
                  : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-500/60 text-rose-800 dark:text-rose-100'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <i className={`fas ${banner.type === 'success' ? 'fa-circle-check' : banner.type === 'warning' ? 'fa-triangle-exclamation' : 'fa-circle-exclamation'}`}></i>
              <span>{banner.message}</span>
            </div>
            <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
              <i className="fas fa-xmark"></i>
            </button>
          </div>
        )}

        {/* Search & Filters */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
            <div className="relative flex-1">
              <i className="fas fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, Staff ID, Employee ID, phone, or email..."
                className="w-full bg-slate-50 dark:bg-[#13211a] border border-slate-300 dark:border-[#334b3f] rounded-xl pl-9 pr-4 py-2.5 text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
              />
            </div>
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-[#13211a] p-1 rounded-xl border border-slate-200 dark:border-[#263830]">
              <button
                type="button"
                onClick={() => setViewMode('ACTIVE')}
                className={`px-3.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors ${
                  viewMode === 'ACTIVE'
                    ? 'bg-white dark:bg-[#0e1b14] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Active ({activeCount})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('ARCHIVED')}
                className={`px-3.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors ${
                  viewMode === 'ARCHIVED'
                    ? 'bg-white dark:bg-[#0e1b14] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Archived ({archivedCount})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <select
              aria-label="Filter by department"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="bg-slate-50 dark:bg-[#13211a] border border-slate-300 dark:border-[#334b3f] rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-brand-600"
            >
              <option value="">All Departments</option>
              {departmentOptions.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select
              aria-label="Filter by position"
              value={positionFilter}
              onChange={(e) => setPositionFilter(e.target.value)}
              className="bg-slate-50 dark:bg-[#13211a] border border-slate-300 dark:border-[#334b3f] rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-brand-600"
            >
              <option value="">All Positions</option>
              {positionOptions.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <select
              aria-label="Filter by branch"
              disabled={mockUserLimit ? !mockUserLimit.allowMultiBranch : false}
              title={mockUserLimit && !mockUserLimit.allowMultiBranch ? 'Single branch only on Basic plan (Pro required)' : undefined}
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="bg-slate-50 dark:bg-[#13211a] border border-slate-300 dark:border-[#334b3f] rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-brand-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <option value="">{mockUserLimit && !mockUserLimit.allowMultiBranch ? 'Single Branch (Pro for Multi)' : 'All Branches'}</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
            <select
              aria-label="Filter by employment status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-50 dark:bg-[#13211a] border border-slate-300 dark:border-[#334b3f] rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-brand-600"
            >
              <option value="">All Statuses</option>
              {EMPLOYMENT_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!hasFilters}
              onClick={clearFilters}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#13211a] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Clear Filters
            </button>
          </div>
        </div>
      </div>

      {/* Staff Table (Desktop) / Cards (Mobile) */}
      <div className="bg-white dark:bg-[#0e1b14] rounded-3xl border border-slate-200 dark:border-[#263830] shadow-sm overflow-hidden">
        {filteredStaff.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <i className="fas fa-users text-4xl text-slate-300 dark:text-slate-700"></i>
            <p className="text-sm font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
              {hasFilters
                ? 'No matching staff profiles found'
                : viewMode === 'ARCHIVED'
                  ? 'No archived staff profiles'
                  : 'No staff registered yet'}
            </p>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {hasFilters
                ? 'Try adjusting or clearing your search and filters.'
                : viewMode === 'ACTIVE'
                  ? 'Click "Register Staff" to create a complete employee profile.'
                  : 'Archived employee records remain safely stored here for audit history.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#263830] bg-slate-50/80 dark:bg-[#0a140f]">
                    <th className="px-5 py-3.5 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Staff Member</th>
                    <th className="px-4 py-3.5 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Staff ID</th>
                    <th className="px-4 py-3.5 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Position & Department</th>
                    <th className="px-4 py-3.5 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Duty Station</th>
                    <th className="px-4 py-3.5 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Phone</th>
                    <th className="px-4 py-3.5 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Status</th>
                    <th className="px-4 py-3.5 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Access Role</th>
                    <th className="px-5 py-3.5 text-right text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1f3128]">
                  {filteredStaff.map((staff) => {
                    const targetId = staff.id || staff.uid || '';
                    const fullName = getStaffDisplayName(staff);
                    const empStatus = mapUserStatusToEmploymentStatus(staff.status, staff.employmentStatus);
                    const hasLogin = typeof staff.hasLoginAccount === 'boolean' ? staff.hasLoginAccount : Boolean(staff.uid);
                    const manageable = canManageTarget(staff);
                    const isUpdating = updatingStaffId === targetId;
                    const activeShift = shifts.find(
                      (s) =>
                        (s.staffId === staff.uid || s.staffId === staff.id) &&
                        (s.status === ShiftStatus.ACTIVE || s.status === ShiftStatus.ON_BREAK)
                    );

                    return (
                      <tr key={targetId || staff.staffCode} className="hover:bg-slate-50/70 dark:hover:bg-[#13211a]/70 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3 min-w-[200px]">
                            {staff.photoFileName ? (
                              <img
                                src={staff.photoFileName}
                                alt={fullName}
                                className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-[#334b3f] shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 flex items-center justify-center text-sm font-black shrink-0">
                                {fullName.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => setViewingStaff(staff)}
                                className="text-sm font-bold text-slate-900 dark:text-white hover:text-brand-700 dark:hover:text-[#a3e635] truncate block text-left"
                              >
                                {fullName}
                              </button>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                                  {staff.email || (hasLogin ? 'Linked account' : 'No login account')}
                                </span>
                                {activeShift && (
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title={activeShift.status === ShiftStatus.ON_BREAK ? 'On Break' : 'On Shift'} />
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-mono font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {staff.staffCode || '—'}
                        </td>
                        <td className="px-4 py-3.5 min-w-[160px]">
                          <span className="text-xs font-bold text-slate-900 dark:text-white block">
                            {staff.position || '—'}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                            {staff.department || '—'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {staff.dutyStation || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {staff.phone || '—'}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span className={`inline-flex px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${getEmploymentStatusBadgeClass(empStatus)}`}>
                            {empStatus}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {hasLogin ? (
                            manageable && onUpdateStaffRole && !staff.archived ? (
                              <select
                                aria-label={`Change role for ${fullName}`}
                                disabled={isUpdating}
                                value={staff.role}
                                onChange={async (e) => {
                                  const nextRole = e.target.value as Role;
                                  if (nextRole === staff.role) return;
                                  setUpdatingStaffId(targetId);
                                  try {
                                    await onUpdateStaffRole(targetId, nextRole);
                                  } finally {
                                    setUpdatingStaffId(null);
                                  }
                                }}
                                className="px-2.5 py-1 bg-slate-50 dark:bg-[#13211a] border border-slate-300 dark:border-[#334b3f] rounded-lg text-[10px] font-bold uppercase text-brand-700 dark:text-[#a3e635] outline-none"
                              >
                                {assignableRoles.map((r) => (
                                  <option key={r.id} value={r.id}>{r.name}</option>
                                ))}
                                {!assignableRoles.some((r) => r.id === staff.role) && (
                                  <option value={staff.role}>{staff.role}</option>
                                )}
                              </select>
                            ) : (
                              <span className="text-[11px] font-bold uppercase text-brand-700 dark:text-[#a3e635]">
                                {roleDefinitions.find((r) => r.id === staff.role)?.name || staff.role}
                              </span>
                            )
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                              Profile only
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingStaff(staff)}
                              title="View profile"
                              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-[#334b3f] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1d3127] flex items-center justify-center"
                            >
                              <i className="fas fa-eye text-xs"></i>
                            </button>
                            {canManagePersonnel && (
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(staff)}
                                title="Edit profile"
                                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-[#334b3f] text-brand-700 dark:text-[#a3e635] hover:bg-brand-50 dark:hover:bg-brand-950/40 flex items-center justify-center"
                              >
                                <i className="fas fa-pen text-xs"></i>
                              </button>
                            )}
                            {manageable && !staff.archived && onUpdateStaffStatus && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  handleStatusChange(
                                    staff,
                                    staff.status === UserStatus.ACTIVE ? UserStatus.SUSPENDED : UserStatus.ACTIVE
                                  )
                                }
                                title={staff.status === UserStatus.ACTIVE ? 'Deactivate' : 'Activate'}
                                className={`w-8 h-8 rounded-lg border flex items-center justify-center disabled:opacity-40 ${
                                  staff.status === UserStatus.ACTIVE
                                    ? 'border-amber-200 dark:border-amber-800/60 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                                    : 'border-emerald-200 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                }`}
                              >
                                <i className={`fas ${staff.status === UserStatus.ACTIVE ? 'fa-user-slash' : 'fa-user-check'} text-xs`}></i>
                              </button>
                            )}
                            {manageable && onArchiveStaffProfile && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => setArchiveConfirmTarget(staff)}
                                title={staff.archived ? 'Restore profile' : 'Archive profile'}
                                className="w-8 h-8 rounded-lg border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center disabled:opacity-40"
                              >
                                <i className={`fas ${staff.archived ? 'fa-rotate-left' : 'fa-box-archive'} text-xs`}></i>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile / Tablet Cards */}
            <div className="lg:hidden divide-y divide-slate-100 dark:divide-[#1f3128]">
              {filteredStaff.map((staff) => {
                const targetId = staff.id || staff.uid || '';
                const fullName = getStaffDisplayName(staff);
                const empStatus = mapUserStatusToEmploymentStatus(staff.status, staff.employmentStatus);
                const manageable = canManageTarget(staff);
                const isUpdating = updatingStaffId === targetId;

                return (
                  <div key={targetId || staff.staffCode} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {staff.photoFileName ? (
                          <img
                            src={staff.photoFileName}
                            alt={fullName}
                            className="w-12 h-12 rounded-2xl object-cover border border-slate-200 dark:border-[#334b3f] shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-2xl bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 flex items-center justify-center text-lg font-black shrink-0">
                            {fullName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h4 className="font-bold text-sm text-slate-900 dark:text-white truncate">{fullName}</h4>
                          <p className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                            {staff.staffCode || 'No Staff ID'}
                          </p>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border shrink-0 ${getEmploymentStatusBadgeClass(empStatus)}`}>
                        {empStatus}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Position</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">{staff.position || '—'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Department</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">{staff.department || '—'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Duty Station</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">{staff.dutyStation || '—'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Phone</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{staff.phone || '—'}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setViewingStaff(staff)}
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-[#334b3f] text-[11px] font-bold uppercase text-slate-700 dark:text-slate-200"
                      >
                        View
                      </button>
                      {canManagePersonnel && (
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(staff)}
                          className="flex-1 px-3 py-2 rounded-xl bg-brand-600 text-white text-[11px] font-bold uppercase"
                        >
                          Edit
                        </button>
                      )}
                      {manageable && onArchiveStaffProfile && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => setArchiveConfirmTarget(staff)}
                          className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 text-[11px] font-bold uppercase disabled:opacity-40"
                        >
                          {staff.archived ? 'Restore' : 'Archive'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Modals */}
      <PersonnelFormModal
        isOpen={isFormOpen}
        editingStaff={editingStaff}
        allStaff={staffDirectory}
        roleDefinitions={roleDefinitions}
        currentUserRole={currentUserRole}
        currentUserName={currentUserName}
        organizationName={organizationProfile?.name}
        customDepartments={customDepartments}
        customPositions={customPositions}
        branches={branches}
        onClose={() => setIsFormOpen(false)}
        onOpenManageOptions={() => setIsSettingsOpen(true)}
        onSubmit={handleFormSubmit}
      />

      <PersonnelDetailModal
        isOpen={Boolean(viewingStaff)}
        staff={viewingStaff}
        roleDefinitions={roleDefinitions}
        shifts={shifts}
        canManage={canManagePersonnel}
        isCurrentUser={Boolean(
          viewingStaff &&
            (viewingStaff.uid === currentUserId || viewingStaff.id === currentUserId)
        )}
        onClose={() => setViewingStaff(null)}
        onEdit={(s) => handleOpenEdit(s)}
        onToggleStatus={(s, nextStatus) => handleStatusChange(s, nextStatus)}
        onArchiveToggle={(s) => setArchiveConfirmTarget(s)}
      />

      {onSavePersonnelSettings && (
        <PersonnelSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          customDepartments={customDepartments}
          customPositions={customPositions}
          branches={branchOptions}
          maxBranches={!mockUserLimit ? subscriptionLimits?.maxBranches : undefined}
          onUpgradePlan={subscriptionLimits?.onUpgradePlan}
          onSave={onSavePersonnelSettings}
        />
      )}

      {archiveConfirmTarget && (
        <div className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#0e1b14] rounded-3xl border border-slate-200 dark:border-[#263830] shadow-2xl p-6 space-y-4">
            <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
              {archiveConfirmTarget.archived ? 'Restore Staff Profile?' : 'Archive Staff Profile?'}
            </h4>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
              {archiveConfirmTarget.archived
                ? `This will restore ${getStaffDisplayName(archiveConfirmTarget)} to the active Personnel directory.`
                : `This will archive ${getStaffDisplayName(archiveConfirmTarget)} and deactivate their status while preserving full historical records.`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setArchiveConfirmTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleArchiveConfirmed}
                className={`px-5 py-2 rounded-xl text-xs font-bold uppercase text-white ${
                  archiveConfirmTarget.archived
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {archiveConfirmTarget.archived ? 'Restore' : 'Archive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
