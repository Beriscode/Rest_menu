import React from 'react';
import {
  Role,
  RoleDefinition,
  ShiftRecord,
  ShiftStatus,
  UserProfile,
  UserStatus,
} from '../types';
import {
  getEmploymentStatusBadgeClass,
  getStaffDisplayName,
  mapUserStatusToEmploymentStatus,
} from '../shared/personnelConstants';

interface PersonnelDetailModalProps {
  isOpen: boolean;
  staff: UserProfile | null;
  roleDefinitions: RoleDefinition[];
  shifts: ShiftRecord[];
  canManage: boolean;
  isCurrentUser: boolean;
  onClose: () => void;
  onEdit: (staff: UserProfile) => void;
  onToggleStatus: (staff: UserProfile, nextStatus: UserStatus) => Promise<void> | void;
  onArchiveToggle: (staff: UserProfile) => Promise<void> | void;
}

const formatDateTime = (ts?: number | null): string => {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '—';
  }
};

const DetailField: React.FC<{ label: string; value?: string | null }> = ({ label, value }) => (
  <div className="space-y-1">
    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
      {label}
    </span>
    <span className="text-sm font-semibold text-slate-900 dark:text-white break-words block">
      {value && value.trim() ? value : '—'}
    </span>
  </div>
);

export const PersonnelDetailModal: React.FC<PersonnelDetailModalProps> = ({
  isOpen,
  staff,
  roleDefinitions,
  shifts,
  canManage,
  isCurrentUser,
  onClose,
  onEdit,
  onToggleStatus,
  onArchiveToggle,
}) => {
  if (!isOpen || !staff) return null;

  const fullName = getStaffDisplayName(staff);
  const employmentStatus = mapUserStatusToEmploymentStatus(staff.status, staff.employmentStatus);
  const hasLogin = typeof staff.hasLoginAccount === 'boolean' ? staff.hasLoginAccount : Boolean(staff.uid);
  const roleLabel = roleDefinitions.find((r) => r.id === staff.role)?.name || staff.role;
  const activeShift = shifts.find(
    (s) =>
      (s.staffId === staff.uid || s.staffId === staff.id) &&
      (s.status === ShiftStatus.ACTIVE || s.status === ShiftStatus.ON_BREAK)
  );

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl bg-white dark:bg-[#0e1b14] rounded-3xl border border-slate-200 dark:border-[#263830] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 dark:border-[#263830] flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/70 dark:bg-[#0a140f]">
          <div className="flex items-center gap-4 min-w-0">
            {staff.photoFileName ? (
              <img
                src={staff.photoFileName}
                alt={fullName}
                className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-[#334b3f] shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 flex items-center justify-center text-2xl font-black shrink-0">
                {fullName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                  {fullName}
                </h3>
                {staff.archived && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    Archived
                  </span>
                )}
              </div>
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                {staff.staffCode || 'No Staff ID'}
                {staff.position ? ` • ${staff.position}` : ''}
                {staff.department ? ` • ${staff.department}` : ''}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${getEmploymentStatusBadgeClass(employmentStatus)}`}>
                  {employmentStatus}
                </span>
                <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                  {hasLogin ? `Login Linked (${roleLabel})` : 'HR Record Only (No Login)'}
                </span>
                {activeShift && (
                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    {activeShift.status === ShiftStatus.ON_BREAK ? 'On Break' : 'On Shift'}
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close staff profile"
            className="w-9 h-9 rounded-xl bg-white dark:bg-[#13211a] border border-slate-200 dark:border-[#334b3f] text-slate-600 dark:text-slate-300 hover:bg-slate-100 flex items-center justify-center self-end sm:self-center"
          >
            <i className="fas fa-xmark"></i>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* 1. Personal Information */}
          <section className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 dark:text-[#a3e635] border-b border-slate-200 dark:border-[#263830] pb-2">
              1. Personal Information
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <DetailField label="Staff ID" value={staff.staffCode} />
              <DetailField label="First Name" value={staff.firstName} />
              <DetailField label="Middle Name" value={staff.middleName} />
              <DetailField label="Last Name" value={staff.lastName} />
              <DetailField label="Gender" value={staff.gender} />
              <DetailField label="Date of Birth" value={staff.dateOfBirth} />
              <DetailField label="Nationality" value={staff.nationality} />
              <DetailField label="Marital Status" value={staff.maritalStatus} />
            </div>
          </section>

          {/* 2. Contact Information */}
          <section className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 dark:text-[#a3e635] border-b border-slate-200 dark:border-[#263830] pb-2">
              2. Contact Information
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <DetailField label="Primary Phone" value={staff.phone} />
              <DetailField label="Alternative Phone" value={staff.alternativePhone} />
              <DetailField label="Email Address" value={staff.email} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830] space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">Current Address</span>
                <div className="grid grid-cols-2 gap-3">
                  <DetailField label="Country" value={staff.currentAddress?.country} />
                  <DetailField label="Region" value={staff.currentAddress?.region} />
                  <DetailField label="City / Town" value={staff.currentAddress?.city} />
                  <DetailField label="Sub-city / Woreda" value={staff.currentAddress?.subCityWoreda} />
                  <DetailField label="Kebele" value={staff.currentAddress?.kebele} />
                  <DetailField label="Specific Address" value={staff.currentAddress?.specificAddress} />
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830] space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                  Permanent Address {staff.permanentSameAsCurrent ? '(Same as current)' : ''}
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <DetailField label="Country" value={staff.permanentAddress?.country} />
                  <DetailField label="Region" value={staff.permanentAddress?.region} />
                  <DetailField label="City / Town" value={staff.permanentAddress?.city} />
                  <DetailField label="Specific Address" value={staff.permanentAddress?.specificAddress} />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <DetailField label="Emergency Contact Name" value={staff.emergencyContact?.name} />
              <DetailField label="Emergency Relationship" value={staff.emergencyContact?.relationship} />
              <DetailField label="Emergency Phone" value={staff.emergencyContact?.phone} />
            </div>
          </section>

          {/* 3. Employment Details */}
          <section className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 dark:text-[#a3e635] border-b border-slate-200 dark:border-[#263830] pb-2">
              3. Employment Details
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <DetailField label="Employee ID" value={staff.employeeId} />
              <DetailField label="Position / Job Title" value={staff.position} />
              <DetailField label="Department / Category" value={staff.department} />
              <DetailField label="Duty Station / Branch" value={staff.dutyStation} />
              <DetailField label="Work Assignment" value={staff.workAssignment} />
              <DetailField label="Employment Type" value={staff.employmentType} />
              <DetailField label="Employment Status" value={employmentStatus} />
              <DetailField label="Date of Joining" value={staff.dateOfJoining} />
              <DetailField label="Employment End Date" value={staff.employmentEndDate} />
              <DetailField label="Reporting Supervisor" value={staff.supervisorName} />
              <DetailField label="Work Schedule / Shift" value={staff.workSchedule} />
            </div>
          </section>

          {/* 4. Identification and Qualifications */}
          <section className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 dark:text-[#a3e635] border-b border-slate-200 dark:border-[#263830] pb-2">
              4. Identification and Qualifications
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <DetailField label="National ID / Passport Number" value={staff.nationalIdOrPassport} />
              <DetailField label="Educational Qualification" value={staff.educationQualification} />
              <DetailField label="Professional Skills" value={staff.skills} />
              <DetailField label="Certifications and Training" value={staff.certifications} />
              <DetailField label="Previous Work Experience" value={staff.previousExperience} />
              <DetailField label="Additional Notes" value={staff.notes} />
            </div>
          </section>

          {/* 5. Account and Permissions */}
          <section className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 dark:text-[#a3e635] border-b border-slate-200 dark:border-[#263830] pb-2">
              5. Account and Permissions
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <DetailField label="Linked Application User Account" value={hasLogin ? (staff.linkedUserId || staff.uid || staff.email || 'Linked') : 'None (Profile Only)'} />
              <DetailField label="System Access Role" value={hasLogin ? roleLabel : 'No Login Access'} />
              <DetailField label="Account Status" value={staff.status.replace(/_/g, ' ')} />
              <DetailField label="Profile Created By" value={staff.createdBy} />
              <DetailField label="Creation Date" value={formatDateTime(staff.createdAt)} />
              <DetailField label="Last Updated Date" value={formatDateTime(staff.updatedAt)} />
              {staff.archived && (
                <>
                  <DetailField label="Archived By" value={staff.archivedBy} />
                  <DetailField label="Archived Date" value={formatDateTime(staff.archivedAt)} />
                </>
              )}
            </div>
          </section>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-[#263830] flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#0a140f]">
          <div className="flex flex-wrap items-center gap-2">
            {canManage && !isCurrentUser && !staff.archived && (
              <button
                type="button"
                onClick={() =>
                  onToggleStatus(
                    staff,
                    staff.status === UserStatus.ACTIVE ? UserStatus.SUSPENDED : UserStatus.ACTIVE
                  )
                }
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#13211a]"
              >
                {staff.status === UserStatus.ACTIVE ? 'Deactivate' : 'Activate'}
              </button>
            )}
            {canManage && !isCurrentUser && (
              <button
                type="button"
                onClick={() => onArchiveToggle(staff)}
                className="px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-800/60 text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                {staff.archived ? 'Restore Profile' : 'Archive Profile'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#13211a]"
            >
              Close
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(staff);
                }}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold uppercase tracking-wider shadow-sm"
              >
                <i className="fas fa-pen-to-square mr-1.5"></i> Edit Profile
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
