import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EmploymentStatus,
  EmploymentType,
  Role,
  RoleDefinition,
  StaffAddress,
  StaffEmergencyContact,
  StaffPermanentAddress,
  UserProfile,
  UserStatus,
} from '../types';
import { Button } from './Button';
import {
  DEFAULT_DEPARTMENTS,
  DEFAULT_JOB_POSITIONS,
  EMERGENCY_RELATIONSHIP_OPTIONS,
  EMPTY_CURRENT_ADDRESS,
  EMPTY_EMERGENCY_CONTACT,
  EMPTY_PERMANENT_ADDRESS,
  EMPLOYMENT_STATUS_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  GENDER_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  WORK_SCHEDULE_OPTIONS,
  generateStaffCode,
  getStaffDisplayName,
  mapUserStatusToEmploymentStatus,
  mergeUniqueOptions,
  splitFullName,
  validateEmailAddress,
  validatePhoneNumber,
} from '../shared/personnelConstants';

export interface StaffProfileFormValues {
  // Record identifiers
  id?: string;
  isEdit: boolean;

  // 1. Personal Information
  staffCode: string;
  firstName: string;
  middleName: string;
  lastName: string;
  gender: 'Male' | 'Female' | 'Other' | 'Prefer not to say' | '';
  dateOfBirth: string;
  nationality: string;
  maritalStatus: string;
  photoFile: File | null;
  photoPreviewUrl: string;
  existingPhotoUrl: string;
  existingPhotoStoragePath: string;
  removePhoto: boolean;

  // 2. Contact Information
  phone: string;
  alternativePhone: string;
  email: string;
  currentAddress: StaffAddress;
  permanentAddress: StaffPermanentAddress;
  permanentSameAsCurrent: boolean;
  emergencyContact: StaffEmergencyContact;

  // 3. Employment Details
  employeeId: string;
  position: string;
  department: string;
  dutyStation: string;
  workAssignment: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  dateOfJoining: string;
  employmentEndDate: string;
  supervisorId: string;
  supervisorName: string;
  workSchedule: string;

  // 4. Identification and Qualifications
  nationalIdOrPassport: string;
  educationQualification: string;
  skills: string;
  certifications: string;
  previousExperience: string;
  notes: string;

  // 5. Account and Permissions
  createLoginAccount: boolean;
  hasLoginAccount: boolean;
  linkedUserId: string | null;
  role: Role;
  password: string;
  status: UserStatus;
}

interface PersonnelFormModalProps {
  isOpen: boolean;
  editingStaff: UserProfile | null;
  allStaff: UserProfile[];
  roleDefinitions: RoleDefinition[];
  currentUserRole?: Role;
  currentUserName?: string;
  organizationName?: string;
  customDepartments: string[];
  customPositions: string[];
  branches: string[];
  onClose: () => void;
  onOpenManageOptions: () => void;
  onSubmit: (values: StaffProfileFormValues) => Promise<{ photoWarning?: string } | void>;
}

type FormTab = 'personal' | 'contact' | 'employment' | 'identification' | 'account';

const TABS: { id: FormTab; label: string; shortLabel: string; icon: string }[] = [
  { id: 'personal', label: '1. Personal Information', shortLabel: 'Personal', icon: 'fa-user' },
  { id: 'contact', label: '2. Contact Information', shortLabel: 'Contact', icon: 'fa-address-book' },
  { id: 'employment', label: '3. Employment Details', shortLabel: 'Employment', icon: 'fa-briefcase' },
  { id: 'identification', label: '4. Identification & Qualifications', shortLabel: 'Qualifications', icon: 'fa-id-card' },
  { id: 'account', label: '5. Account & Permissions', shortLabel: 'Account', icon: 'fa-shield-halved' },
];

const inputClass =
  'w-full bg-slate-50 dark:bg-[#13211a] border border-slate-300 dark:border-[#334b3f] rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-brand-600 dark:focus:border-[#84cc16] transition-colors disabled:opacity-60 disabled:cursor-not-allowed';

const labelClass =
  'text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider block';

const errorTextClass = 'text-[11px] font-semibold text-rose-600 dark:text-rose-400 mt-1 block';

function buildInitialValues(
  editingStaff: UserProfile | null,
  allStaff: UserProfile[],
  defaultBranch: string
): StaffProfileFormValues {
  if (editingStaff) {
    const parsed = splitFullName(editingStaff.displayName || editingStaff.name);
    const hasLogin =
      typeof editingStaff.hasLoginAccount === 'boolean'
        ? editingStaff.hasLoginAccount
        : Boolean(editingStaff.uid && !editingStaff.id?.startsWith('emp_'));

    const currentAddress: StaffAddress = {
      ...EMPTY_CURRENT_ADDRESS,
      ...(editingStaff.currentAddress || {}),
    };
    const permanentSameAsCurrent = Boolean(editingStaff.permanentSameAsCurrent);
    const permanentAddress: StaffPermanentAddress = permanentSameAsCurrent
      ? {
          country: currentAddress.country || '',
          region: currentAddress.region || '',
          city: currentAddress.city || '',
          specificAddress: currentAddress.specificAddress || '',
        }
      : {
          ...EMPTY_PERMANENT_ADDRESS,
          ...(editingStaff.permanentAddress || {}),
        };

    return {
      id: editingStaff.id || editingStaff.uid,
      isEdit: true,
      staffCode:
        editingStaff.staffCode ||
        generateStaffCode(allStaff.map((s) => s.staffCode || '').filter(Boolean)),
      firstName: editingStaff.firstName || parsed.firstName,
      middleName: editingStaff.middleName || parsed.middleName,
      lastName: editingStaff.lastName || parsed.lastName,
      gender: editingStaff.gender || '',
      dateOfBirth: editingStaff.dateOfBirth || '',
      nationality: editingStaff.nationality || 'Ethiopian',
      maritalStatus: editingStaff.maritalStatus || '',
      photoFile: null,
      photoPreviewUrl: editingStaff.photoFileName || '',
      existingPhotoUrl: editingStaff.photoFileName || '',
      existingPhotoStoragePath: editingStaff.photoStoragePath || '',
      removePhoto: false,
      phone: editingStaff.phone || '',
      alternativePhone: editingStaff.alternativePhone || '',
      email: editingStaff.email || '',
      currentAddress,
      permanentAddress,
      permanentSameAsCurrent,
      emergencyContact: {
        ...EMPTY_EMERGENCY_CONTACT,
        ...(editingStaff.emergencyContact || {}),
      },
      employeeId: editingStaff.employeeId || '',
      position: editingStaff.position || '',
      department: editingStaff.department || '',
      dutyStation: editingStaff.dutyStation || defaultBranch,
      workAssignment: editingStaff.workAssignment || '',
      employmentType: editingStaff.employmentType || 'Permanent',
      employmentStatus: mapUserStatusToEmploymentStatus(
        editingStaff.status,
        editingStaff.employmentStatus
      ),
      dateOfJoining: editingStaff.dateOfJoining || '',
      employmentEndDate: editingStaff.employmentEndDate || '',
      supervisorId: editingStaff.supervisorId || '',
      supervisorName: editingStaff.supervisorName || '',
      workSchedule: editingStaff.workSchedule || '',
      nationalIdOrPassport: editingStaff.nationalIdOrPassport || '',
      educationQualification: editingStaff.educationQualification || '',
      skills: editingStaff.skills || '',
      certifications: editingStaff.certifications || '',
      previousExperience: editingStaff.previousExperience || '',
      notes: editingStaff.notes || '',
      createLoginAccount: false,
      hasLoginAccount: hasLogin,
      linkedUserId: editingStaff.linkedUserId || (hasLogin ? editingStaff.uid || null : null),
      role: editingStaff.role || 'viewer',
      password: '',
      status: editingStaff.status || UserStatus.ACTIVE,
    };
  }

  return {
    isEdit: false,
    staffCode: generateStaffCode(allStaff.map((s) => s.staffCode || '').filter(Boolean)),
    firstName: '',
    middleName: '',
    lastName: '',
    gender: '',
    dateOfBirth: '',
    nationality: 'Ethiopian',
    maritalStatus: '',
    photoFile: null,
    photoPreviewUrl: '',
    existingPhotoUrl: '',
    existingPhotoStoragePath: '',
    removePhoto: false,
    phone: '',
    alternativePhone: '',
    email: '',
    currentAddress: { ...EMPTY_CURRENT_ADDRESS },
    permanentAddress: { ...EMPTY_PERMANENT_ADDRESS },
    permanentSameAsCurrent: false,
    emergencyContact: { ...EMPTY_EMERGENCY_CONTACT },
    employeeId: '',
    position: '',
    department: '',
    dutyStation: defaultBranch,
    workAssignment: '',
    employmentType: 'Permanent',
    employmentStatus: 'Active',
    dateOfJoining: new Date().toISOString().slice(0, 10),
    employmentEndDate: '',
    supervisorId: '',
    supervisorName: '',
    workSchedule: '',
    nationalIdOrPassport: '',
    educationQualification: '',
    skills: '',
    certifications: '',
    previousExperience: '',
    notes: '',
    createLoginAccount: false,
    hasLoginAccount: false,
    linkedUserId: null,
    role: 'waiter',
    password: '',
    status: UserStatus.ACTIVE,
  };
}

export const PersonnelFormModal: React.FC<PersonnelFormModalProps> = ({
  isOpen,
  editingStaff,
  allStaff,
  roleDefinitions,
  currentUserRole,
  currentUserName,
  organizationName,
  customDepartments,
  customPositions,
  branches,
  onClose,
  onOpenManageOptions,
  onSubmit,
}) => {
  const [activeTab, setActiveTab] = useState<FormTab>('personal');
  const [values, setValues] = useState<StaffProfileFormValues>(() =>
    buildInitialValues(editingStaff, allStaff, branches[0] || organizationName || '')
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const departmentOptions = useMemo(
    () => mergeUniqueOptions(DEFAULT_DEPARTMENTS, customDepartments),
    [customDepartments]
  );
  const positionOptions = useMemo(
    () => mergeUniqueOptions(DEFAULT_JOB_POSITIONS, customPositions),
    [customPositions]
  );
  const branchOptions = useMemo(() => {
    const base = branches.length > 0 ? branches : [organizationName || 'Main Branch'];
    if (editingStaff?.dutyStation && !base.some((b) => b.toLowerCase() === editingStaff.dutyStation!.toLowerCase())) {
      return [...base, editingStaff.dutyStation];
    }
    return base;
  }, [branches, organizationName, editingStaff?.dutyStation]);

  const supervisorCandidates = useMemo(
    () =>
      allStaff.filter((s) => {
        if (s.archived) return false;
        if (editingStaff && (s.id === editingStaff.id || s.uid === editingStaff.uid)) return false;
        return true;
      }),
    [allStaff, editingStaff]
  );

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

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('personal');
    setErrors({});
    setSubmitError(null);
    setIsConfirmOpen(false);
    setValues(buildInitialValues(editingStaff, allStaff, branchOptions[0] || ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editingStaff?.id, editingStaff?.uid]);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  if (!isOpen) return null;

  const setField = <K extends keyof StaffProfileFormValues>(
    field: K,
    val: StaffProfileFormValues[K]
  ) => {
    setValues((prev) => ({ ...prev, [field]: val }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const setCurrentAddressField = <K extends keyof StaffAddress>(field: K, val: string) => {
    setValues((prev) => {
      const nextCurrent = { ...prev.currentAddress, [field]: val };
      const nextPermanent = prev.permanentSameAsCurrent
        ? {
            country: nextCurrent.country || '',
            region: nextCurrent.region || '',
            city: nextCurrent.city || '',
            specificAddress: nextCurrent.specificAddress || '',
          }
        : prev.permanentAddress;
      return {
        ...prev,
        currentAddress: nextCurrent,
        permanentAddress: nextPermanent,
      };
    });
  };

  const setPermanentAddressField = <K extends keyof StaffPermanentAddress>(field: K, val: string) => {
    setValues((prev) => ({
      ...prev,
      permanentAddress: { ...prev.permanentAddress, [field]: val },
    }));
  };

  const togglePermanentSameAsCurrent = (checked: boolean) => {
    setValues((prev) => ({
      ...prev,
      permanentSameAsCurrent: checked,
      permanentAddress: checked
        ? {
            country: prev.currentAddress.country || '',
            region: prev.currentAddress.region || '',
            city: prev.currentAddress.city || '',
            specificAddress: prev.currentAddress.specificAddress || '',
          }
        : prev.permanentAddress,
    }));
  };

  const handlePhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setErrors((prev) => ({
        ...prev,
        photo: 'Please choose a JPG, PNG, WebP, or GIF image file.',
      }));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, photo: 'Profile photo must be 5 MB or smaller.' }));
      return;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
    }
    const previewUrl = URL.createObjectURL(file);
    objectUrlRef.current = previewUrl;
    setValues((prev) => ({
      ...prev,
      photoFile: file,
      photoPreviewUrl: previewUrl,
      removePhoto: false,
    }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next.photo;
      return next;
    });
  };

  const handleRemovePhoto = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setValues((prev) => ({
      ...prev,
      photoFile: null,
      photoPreviewUrl: '',
      removePhoto: true,
    }));
  };

  const handleReset = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setValues(buildInitialValues(editingStaff, allStaff, branchOptions[0] || ''));
    setErrors({});
    setSubmitError(null);
    setActiveTab('personal');
  };

  const validate = (): { valid: boolean; firstErrorTab?: FormTab } => {
    const nextErrors: Record<string, string> = {};
    let firstErrorTab: FormTab | undefined;
    const mark = (key: string, msg: string, tab: FormTab) => {
      nextErrors[key] = msg;
      if (!firstErrorTab) firstErrorTab = tab;
    };

    if (!values.firstName.trim()) {
      mark('firstName', 'First name is required.', 'personal');
    }
    if (!values.lastName.trim()) {
      mark('lastName', 'Last name is required.', 'personal');
    }
    if (!values.phone.trim()) {
      mark('phone', 'Primary phone number is required.', 'contact');
    } else if (!validatePhoneNumber(values.phone)) {
      mark('phone', 'Enter a valid phone number (e.g. +251 9XXXXXXXX).', 'contact');
    }
    if (values.alternativePhone.trim() && !validatePhoneNumber(values.alternativePhone)) {
      mark('alternativePhone', 'Enter a valid alternative phone number.', 'contact');
    }
    if (values.email.trim() && !validateEmailAddress(values.email)) {
      mark('email', 'Enter a valid email address.', 'contact');
    }
    if (values.emergencyContact.phone?.trim() && !validatePhoneNumber(values.emergencyContact.phone)) {
      mark('emergencyPhone', 'Enter a valid emergency contact phone number.', 'contact');
    }
    if (!values.position.trim()) {
      mark('position', 'Position / Job Title is required.', 'employment');
    }
    if (!values.department.trim()) {
      mark('department', 'Department / Category is required.', 'employment');
    }
    if (!values.dutyStation.trim()) {
      mark('dutyStation', 'Duty Station / Branch is required.', 'employment');
    }
    if (
      values.dateOfJoining &&
      values.employmentEndDate &&
      values.employmentEndDate < values.dateOfJoining
    ) {
      mark('employmentEndDate', 'End date cannot be earlier than joining date.', 'employment');
    }

    if (values.createLoginAccount && !values.hasLoginAccount) {
      if (!values.email.trim()) {
        mark('email', 'Email address is required to create an application login account.', 'contact');
      } else if (!validateEmailAddress(values.email)) {
        mark('email', 'Enter a valid email address for login.', 'contact');
      }
      if (!values.password || values.password.length < 6) {
        mark('password', 'Initial password must be at least 6 characters.', 'account');
      }
      if (!values.role) {
        mark('role', 'Select a system access role.', 'account');
      }
    }

    setErrors(nextErrors);
    return { valid: Object.keys(nextErrors).length === 0, firstErrorTab };
  };

  const handleRequestSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const { valid, firstErrorTab } = validate();
    if (!valid) {
      if (firstErrorTab) setActiveTab(firstErrorTab);
      setSubmitError('Please review the highlighted fields before saving.');
      return;
    }
    setIsConfirmOpen(true);
  };

  const handleConfirmedSave = async () => {
    setIsConfirmOpen(false);
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit(values);
      onClose();
    } catch (err: any) {
      setSubmitError(err?.message || 'Failed to save staff profile.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const fullNamePreview = [values.firstName, values.middleName, values.lastName]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');

  const tabHasError = (tab: FormTab) => {
    const map: Record<FormTab, string[]> = {
      personal: ['firstName', 'lastName', 'photo'],
      contact: ['phone', 'alternativePhone', 'email', 'emergencyPhone'],
      employment: ['position', 'department', 'dutyStation', 'employmentEndDate'],
      identification: [],
      account: ['password', 'role'],
    };
    return map[tab].some((k) => Boolean(errors[k]));
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-5xl bg-white dark:bg-[#0e1b14] rounded-3xl border border-slate-200 dark:border-[#263830] shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#263830] flex items-center justify-between gap-4 bg-slate-50/70 dark:bg-[#0a140f]">
          <div>
            <h3 className="text-lg sm:text-xl font-black uppercase tracking-tight text-slate-900 dark:text-white">
              {values.isEdit ? 'Edit Staff Profile' : 'Register New Staff Member'}
            </h3>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">
              Staff ID: <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{values.staffCode}</span>
              {' • '}Fields marked <span className="text-rose-500 font-bold">*</span> are required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close registration form"
            className="w-9 h-9 rounded-xl bg-white dark:bg-[#13211a] border border-slate-200 dark:border-[#334b3f] text-slate-600 dark:text-slate-300 hover:bg-slate-100 flex items-center justify-center shrink-0"
          >
            <i className="fas fa-xmark"></i>
          </button>
        </div>

        {/* 5 Tabs */}
        <div className="px-4 sm:px-6 pt-3 border-b border-slate-200 dark:border-[#263830] flex gap-1.5 overflow-x-auto bg-white dark:bg-[#0e1b14]">
          {TABS.map((tab) => {
            const hasErr = tabHasError(tab.id);
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wider border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
                  isActive
                    ? 'border-brand-600 dark:border-[#84cc16] text-brand-700 dark:text-[#a3e635]'
                    : hasErr
                      ? 'border-rose-500 text-rose-600 dark:text-rose-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <i className={`fas ${tab.icon}`}></i>
                <span className="hidden md:inline">{tab.label}</span>
                <span className="md:hidden">{tab.shortLabel}</span>
                {hasErr && <span className="w-2 h-2 rounded-full bg-rose-500"></span>}
              </button>
            );
          })}
        </div>

        {/* Form Body */}
        <form id="personnel-profile-form" onSubmit={handleRequestSave} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {submitError && (
            <div className="bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-500/60 text-rose-800 dark:text-rose-100 px-4 py-3 rounded-xl text-xs font-bold flex items-center gap-3">
              <i className="fas fa-circle-exclamation shrink-0"></i>
              <span>{submitError}</span>
            </div>
          )}

          {/* TAB 1: PERSONAL INFORMATION */}
          {activeTab === 'personal' && (
            <div className="space-y-6">
              {/* Profile Photo Uploader */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830]">
                {values.photoPreviewUrl ? (
                  <img
                    src={values.photoPreviewUrl}
                    alt="Staff profile preview"
                    className="w-20 h-20 rounded-2xl object-cover border border-slate-300 dark:border-[#334b3f] shrink-0"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-brand-50 dark:bg-brand-950/50 border border-dashed border-brand-300 dark:border-brand-700 text-brand-700 dark:text-brand-300 flex items-center justify-center text-2xl font-black shrink-0">
                    {fullNamePreview ? fullNamePreview.charAt(0).toUpperCase() : <i className="fas fa-user"></i>}
                  </div>
                )}
                <div className="space-y-2 flex-1">
                  <div>
                    <p className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">Profile Photo</p>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Upload JPG, PNG, WebP, or GIF (max 5 MB). Stored in Firebase Storage.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/jpg,image/png,image/webp,image/gif"
                      onChange={handlePhotoSelected}
                      className="hidden"
                      id="staff-photo-input"
                    />
                    <label
                      htmlFor="staff-photo-input"
                      className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0e1b14] border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1a2d23]"
                    >
                      <i className="fas fa-upload"></i>
                      {values.photoPreviewUrl ? 'Change Photo' : 'Upload Photo'}
                    </label>
                    {values.photoPreviewUrl && (
                      <button
                        type="button"
                        onClick={handleRemovePhoto}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/60 text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <i className="fas fa-trash"></i>
                        Remove
                      </button>
                    )}
                  </div>
                  {errors.photo && <span className={errorTextClass}>{errors.photo}</span>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className={labelClass}>Staff ID (Auto-generated)</label>
                  <input
                    type="text"
                    readOnly
                    value={values.staffCode}
                    className={`${inputClass} font-mono bg-slate-100 dark:bg-[#0a140f]`}
                  />
                </div>
                <div>
                  <label className={labelClass}>
                    First Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={values.firstName}
                    onChange={(e) => setField('firstName', e.target.value)}
                    placeholder="Enter first name"
                    className={`${inputClass} ${errors.firstName ? 'border-rose-500' : ''}`}
                  />
                  {errors.firstName && <span className={errorTextClass}>{errors.firstName}</span>}
                </div>
                <div>
                  <label className={labelClass}>Middle Name</label>
                  <input
                    type="text"
                    value={values.middleName}
                    onChange={(e) => setField('middleName', e.target.value)}
                    placeholder="Enter middle name"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>
                    Last Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={values.lastName}
                    onChange={(e) => setField('lastName', e.target.value)}
                    placeholder="Enter last name"
                    className={`${inputClass} ${errors.lastName ? 'border-rose-500' : ''}`}
                  />
                  {errors.lastName && <span className={errorTextClass}>{errors.lastName}</span>}
                </div>
                <div>
                  <label className={labelClass}>Gender</label>
                  <select
                    value={values.gender}
                    onChange={(e) => setField('gender', e.target.value as StaffProfileFormValues['gender'])}
                    className={inputClass}
                  >
                    <option value="">Select gender</option>
                    {GENDER_OPTIONS.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Date of Birth</label>
                  <input
                    type="date"
                    value={values.dateOfBirth}
                    onChange={(e) => setField('dateOfBirth', e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Nationality</label>
                  <input
                    type="text"
                    value={values.nationality}
                    onChange={(e) => setField('nationality', e.target.value)}
                    placeholder="e.g. Ethiopian"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Marital Status (Optional)</label>
                  <select
                    value={values.maritalStatus}
                    onChange={(e) => setField('maritalStatus', e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Select marital status</option>
                    {MARITAL_STATUS_OPTIONS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: CONTACT INFORMATION */}
          {activeTab === 'contact' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelClass}>
                    Primary Phone Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    value={values.phone}
                    onChange={(e) => setField('phone', e.target.value)}
                    placeholder="e.g. +251 9XXXXXXXX"
                    className={`${inputClass} ${errors.phone ? 'border-rose-500' : ''}`}
                  />
                  {errors.phone && <span className={errorTextClass}>{errors.phone}</span>}
                </div>
                <div>
                  <label className={labelClass}>Alternative Phone Number</label>
                  <input
                    type="tel"
                    value={values.alternativePhone}
                    onChange={(e) => setField('alternativePhone', e.target.value)}
                    placeholder="e.g. +251 9XXXXXXXX"
                    className={`${inputClass} ${errors.alternativePhone ? 'border-rose-500' : ''}`}
                  />
                  {errors.alternativePhone && <span className={errorTextClass}>{errors.alternativePhone}</span>}
                </div>
                <div>
                  <label className={labelClass}>
                    Email Address {values.createLoginAccount && !values.hasLoginAccount ? <span className="text-rose-500">*</span> : null}
                  </label>
                  <input
                    type="email"
                    value={values.email}
                    onChange={(e) => setField('email', e.target.value)}
                    placeholder="Enter email address"
                    className={`${inputClass} ${errors.email ? 'border-rose-500' : ''}`}
                  />
                  {errors.email && <span className={errorTextClass}>{errors.email}</span>}
                </div>
              </div>

              {/* Current Address */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830] space-y-4">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                  Current Address
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className={labelClass}>Country</label>
                    <input
                      type="text"
                      value={values.currentAddress.country || ''}
                      onChange={(e) => setCurrentAddressField('country', e.target.value)}
                      placeholder="e.g. Ethiopia"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Region</label>
                    <input
                      type="text"
                      value={values.currentAddress.region || ''}
                      onChange={(e) => setCurrentAddressField('region', e.target.value)}
                      placeholder="e.g. Addis Ababa"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>City / Town</label>
                    <input
                      type="text"
                      value={values.currentAddress.city || ''}
                      onChange={(e) => setCurrentAddressField('city', e.target.value)}
                      placeholder="Enter city or town"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Sub-city / Woreda</label>
                    <input
                      type="text"
                      value={values.currentAddress.subCityWoreda || ''}
                      onChange={(e) => setCurrentAddressField('subCityWoreda', e.target.value)}
                      placeholder="Enter sub-city or woreda"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Kebele</label>
                    <input
                      type="text"
                      value={values.currentAddress.kebele || ''}
                      onChange={(e) => setCurrentAddressField('kebele', e.target.value)}
                      placeholder="Enter kebele"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Specific Address</label>
                    <input
                      type="text"
                      value={values.currentAddress.specificAddress || ''}
                      onChange={(e) => setCurrentAddressField('specificAddress', e.target.value)}
                      placeholder="House no., street, or landmark"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* Permanent Address */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                    Previous / Permanent Address
                  </h4>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={values.permanentSameAsCurrent}
                      onChange={(e) => togglePermanentSameAsCurrent(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span>Permanent address is the same as current address.</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className={labelClass}>Country</label>
                    <input
                      type="text"
                      disabled={values.permanentSameAsCurrent}
                      value={values.permanentAddress.country || ''}
                      onChange={(e) => setPermanentAddressField('country', e.target.value)}
                      placeholder="e.g. Ethiopia"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Region</label>
                    <input
                      type="text"
                      disabled={values.permanentSameAsCurrent}
                      value={values.permanentAddress.region || ''}
                      onChange={(e) => setPermanentAddressField('region', e.target.value)}
                      placeholder="Enter region"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>City / Town</label>
                    <input
                      type="text"
                      disabled={values.permanentSameAsCurrent}
                      value={values.permanentAddress.city || ''}
                      onChange={(e) => setPermanentAddressField('city', e.target.value)}
                      placeholder="Enter city or town"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Specific Address</label>
                    <input
                      type="text"
                      disabled={values.permanentSameAsCurrent}
                      value={values.permanentAddress.specificAddress || ''}
                      onChange={(e) => setPermanentAddressField('specificAddress', e.target.value)}
                      placeholder="House no., street, or landmark"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* Emergency Contact */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830] space-y-4">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                  Emergency Contact
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className={labelClass}>Emergency Contact Name</label>
                    <input
                      type="text"
                      value={values.emergencyContact.name || ''}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          emergencyContact: { ...prev.emergencyContact, name: e.target.value },
                        }))
                      }
                      placeholder="Enter contact full name"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Relationship</label>
                    <select
                      value={values.emergencyContact.relationship || ''}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          emergencyContact: { ...prev.emergencyContact, relationship: e.target.value },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="">Select relationship</option>
                      {EMERGENCY_RELATIONSHIP_OPTIONS.map((rel) => (
                        <option key={rel} value={rel}>{rel}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Emergency Contact Phone</label>
                    <input
                      type="tel"
                      value={values.emergencyContact.phone || ''}
                      onChange={(e) => {
                        setValues((prev) => ({
                          ...prev,
                          emergencyContact: { ...prev.emergencyContact, phone: e.target.value },
                        }));
                        if (errors.emergencyPhone) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.emergencyPhone;
                            return next;
                          });
                        }
                      }}
                      placeholder="e.g. +251 9XXXXXXXX"
                      className={`${inputClass} ${errors.emergencyPhone ? 'border-rose-500' : ''}`}
                    />
                    {errors.emergencyPhone && <span className={errorTextClass}>{errors.emergencyPhone}</span>}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: EMPLOYMENT DETAILS */}
          {activeTab === 'employment' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830] rounded-2xl px-4 py-3">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Need a custom department, job position, or restaurant branch?
                </p>
                <button
                  type="button"
                  onClick={onOpenManageOptions}
                  className="text-xs font-bold uppercase tracking-wider text-brand-700 dark:text-[#a3e635] hover:underline"
                >
                  <i className="fas fa-sliders mr-1.5"></i>Manage Options
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className={labelClass}>Employee ID</label>
                  <input
                    type="text"
                    value={values.employeeId}
                    onChange={(e) => setField('employeeId', e.target.value)}
                    placeholder="Optional internal HR ID"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>
                    Position / Job Title <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={values.position}
                    onChange={(e) => setField('position', e.target.value)}
                    className={`${inputClass} ${errors.position ? 'border-rose-500' : ''}`}
                  >
                    <option value="">Select job position</option>
                    {positionOptions.map((pos) => (
                      <option key={pos} value={pos}>{pos}</option>
                    ))}
                  </select>
                  {errors.position && <span className={errorTextClass}>{errors.position}</span>}
                </div>
                <div>
                  <label className={labelClass}>
                    Department / Category <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={values.department}
                    onChange={(e) => setField('department', e.target.value)}
                    className={`${inputClass} ${errors.department ? 'border-rose-500' : ''}`}
                  >
                    <option value="">Select department</option>
                    {departmentOptions.map((dept) => (
                      <option key={dept} value={dept}>{dept}</option>
                    ))}
                  </select>
                  {errors.department && <span className={errorTextClass}>{errors.department}</span>}
                </div>
                <div>
                  <label className={labelClass}>
                    Duty Station / Branch <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={values.dutyStation}
                    onChange={(e) => setField('dutyStation', e.target.value)}
                    className={`${inputClass} ${errors.dutyStation ? 'border-rose-500' : ''}`}
                  >
                    <option value="">Select restaurant branch</option>
                    {branchOptions.map((branch) => (
                      <option key={branch} value={branch}>{branch}</option>
                    ))}
                  </select>
                  {errors.dutyStation && <span className={errorTextClass}>{errors.dutyStation}</span>}
                </div>
                <div>
                  <label className={labelClass}>Work Assignment</label>
                  <input
                    type="text"
                    value={values.workAssignment}
                    onChange={(e) => setField('workAssignment', e.target.value)}
                    placeholder="e.g. Main Dining Hall, Hot Line"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Employment Type</label>
                  <select
                    value={values.employmentType}
                    onChange={(e) => setField('employmentType', e.target.value as EmploymentType)}
                    className={inputClass}
                  >
                    {EMPLOYMENT_TYPE_OPTIONS.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Employment Status</label>
                  <select
                    value={values.employmentStatus}
                    onChange={(e) => setField('employmentStatus', e.target.value as EmploymentStatus)}
                    className={inputClass}
                  >
                    {EMPLOYMENT_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Date of Joining</label>
                  <input
                    type="date"
                    value={values.dateOfJoining}
                    onChange={(e) => setField('dateOfJoining', e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Employment End Date</label>
                  <input
                    type="date"
                    value={values.employmentEndDate}
                    onChange={(e) => setField('employmentEndDate', e.target.value)}
                    className={`${inputClass} ${errors.employmentEndDate ? 'border-rose-500' : ''}`}
                  />
                  {errors.employmentEndDate && <span className={errorTextClass}>{errors.employmentEndDate}</span>}
                </div>
                <div>
                  <label className={labelClass}>Reporting Supervisor / Manager</label>
                  <select
                    value={values.supervisorId}
                    onChange={(e) => {
                      const selectedId = e.target.value;
                      const match = supervisorCandidates.find((s) => (s.id || s.uid) === selectedId);
                      setValues((prev) => ({
                        ...prev,
                        supervisorId: selectedId,
                        supervisorName: match ? getStaffDisplayName(match) : '',
                      }));
                    }}
                    className={inputClass}
                  >
                    <option value="">None / Not assigned</option>
                    {supervisorCandidates.map((sup) => {
                      const supId = sup.id || sup.uid || '';
                      return (
                        <option key={supId} value={supId}>
                          {getStaffDisplayName(sup)}{sup.position ? ` (${sup.position})` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="sm:col-span-2 lg:col-span-2">
                  <label className={labelClass}>Work Schedule / Shift</label>
                  <select
                    value={values.workSchedule}
                    onChange={(e) => setField('workSchedule', e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Select work schedule or shift</option>
                    {WORK_SCHEDULE_OPTIONS.map((sc) => (
                      <option key={sc} value={sc}>{sc}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: IDENTIFICATION & QUALIFICATIONS */}
          {activeTab === 'identification' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>National ID / Passport Number (Optional)</label>
                <input
                  type="text"
                  value={values.nationalIdOrPassport}
                  onChange={(e) => setField('nationalIdOrPassport', e.target.value)}
                  placeholder="Enter ID or passport number"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Educational Qualification</label>
                <input
                  type="text"
                  value={values.educationQualification}
                  onChange={(e) => setField('educationQualification', e.target.value)}
                  placeholder="e.g. Diploma in Hospitality Management"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Professional Skills</label>
                <textarea
                  rows={3}
                  value={values.skills}
                  onChange={(e) => setField('skills', e.target.value)}
                  placeholder="e.g. Food safety, espresso preparation, POS operation"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Certifications and Training</label>
                <textarea
                  rows={3}
                  value={values.certifications}
                  onChange={(e) => setField('certifications', e.target.value)}
                  placeholder="e.g. Hygiene certificate, Fire safety training"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Previous Work Experience</label>
                <textarea
                  rows={3}
                  value={values.previousExperience}
                  onChange={(e) => setField('previousExperience', e.target.value)}
                  placeholder="Summarize prior roles, employers, and years of experience"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Additional Notes</label>
                <textarea
                  rows={2}
                  value={values.notes}
                  onChange={(e) => setField('notes', e.target.value)}
                  placeholder="Optional internal HR notes"
                  className={inputClass}
                />
              </div>
            </div>
          )}

          {/* TAB 5: ACCOUNT & PERMISSIONS */}
          {activeTab === 'account' && (
            <div className="space-y-5">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                      Application Login Account
                    </h4>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                      Employee profiles are stored independently from system login credentials. Only enable a login account if this employee needs to sign into the app.
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border whitespace-nowrap self-start sm:self-center ${
                      values.hasLoginAccount
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {values.hasLoginAccount ? 'Linked Account' : 'Profile Only'}
                  </span>
                </div>

                {!values.hasLoginAccount && (
                  <label className="flex items-start gap-3 pt-2 border-t border-slate-200 dark:border-[#263830] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={values.createLoginAccount}
                      onChange={(e) => setField('createLoginAccount', e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <div>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                        Create an application login account for this employee
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        Uses the existing `createStaffUser` Cloud Function with the email entered in Contact Information and the role/password below.
                      </span>
                    </div>
                  </label>
                )}
              </div>

              {(values.hasLoginAccount || values.createLoginAccount) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className={labelClass}>
                      System Access Role <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={values.role}
                      onChange={(e) => setField('role', e.target.value as Role)}
                      className={`${inputClass} ${errors.role ? 'border-rose-500' : ''}`}
                    >
                      {assignableRoles.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                      {!assignableRoles.some((r) => r.id === values.role) && (
                        <option value={values.role}>{values.role}</option>
                      )}
                    </select>
                    {errors.role && <span className={errorTextClass}>{errors.role}</span>}
                  </div>
                  <div>
                    <label className={labelClass}>Account Status</label>
                    <input
                      type="text"
                      readOnly
                      value={values.status.replace(/_/g, ' ')}
                      className={`${inputClass} bg-slate-100 dark:bg-[#0a140f]`}
                    />
                  </div>
                  {values.createLoginAccount && !values.hasLoginAccount && (
                    <div>
                      <label className={labelClass}>
                        Temporary Password <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="password"
                        value={values.password}
                        onChange={(e) => setField('password', e.target.value)}
                        placeholder="Minimum 6 characters"
                        className={`${inputClass} ${errors.password ? 'border-rose-500' : ''}`}
                      />
                      {errors.password && <span className={errorTextClass}>{errors.password}</span>}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-[#263830]">
                <div>
                  <label className={labelClass}>Linked Application User ID</label>
                  <input
                    type="text"
                    readOnly
                    value={values.linkedUserId || (values.hasLoginAccount ? editingStaff?.uid || '' : 'Not linked')}
                    className={`${inputClass} font-mono bg-slate-100 dark:bg-[#0a140f]`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Profile Created By</label>
                  <input
                    type="text"
                    readOnly
                    value={editingStaff?.createdBy || currentUserName || 'Current Administrator'}
                    className={`${inputClass} bg-slate-100 dark:bg-[#0a140f]`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Creation Date</label>
                  <input
                    type="text"
                    readOnly
                    value={editingStaff?.createdAt ? new Date(editingStaff.createdAt).toLocaleString() : 'Will be set on save'}
                    className={`${inputClass} bg-slate-100 dark:bg-[#0a140f]`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Last Updated Date</label>
                  <input
                    type="text"
                    readOnly
                    value={editingStaff?.updatedAt ? new Date(editingStaff.updatedAt).toLocaleString() : 'Will be set on save'}
                    className={`${inputClass} bg-slate-100 dark:bg-[#0a140f]`}
                  />
                </div>
              </div>
            </div>
          )}
        </form>

        {/* Footer Controls */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-[#263830] bg-slate-50/70 dark:bg-[#0a140f] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#13211a] disabled:opacity-50"
            >
              Reset
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#13211a] disabled:opacity-50"
            >
              Cancel
            </button>
            <Button
              type="submit"
              form="personnel-profile-form"
              isLoading={isSubmitting}
              className="px-6 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider shadow-glow"
            >
              <i className={`fas ${values.isEdit ? 'fa-floppy-disk' : 'fa-user-plus'} mr-2`}></i>
              {values.isEdit ? 'Update Profile' : 'Save Staff Profile'}
            </Button>
          </div>
        </div>
      </div>

      {/* Save Confirmation Dialog */}
      {isConfirmOpen && (
        <div className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#0e1b14] rounded-3xl border border-slate-200 dark:border-[#263830] shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-[#a3e635] flex items-center justify-center shrink-0">
                <i className="fas fa-circle-check text-lg"></i>
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900 dark:text-white uppercase tracking-tight">
                  {values.isEdit ? 'Confirm Profile Update' : 'Confirm Staff Registration'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Please verify the key details before saving.
                </p>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#13211a] border border-slate-200 dark:border-[#263830] space-y-1.5 text-xs">
              <p><span className="font-bold text-slate-500">Name:</span> <span className="font-bold text-slate-900 dark:text-white">{fullNamePreview}</span></p>
              <p><span className="font-bold text-slate-500">Staff ID:</span> <span className="font-mono font-bold text-slate-900 dark:text-white">{values.staffCode}</span></p>
              <p><span className="font-bold text-slate-500">Position:</span> <span className="font-semibold text-slate-900 dark:text-white">{values.position}</span></p>
              <p><span className="font-bold text-slate-500">Department:</span> <span className="font-semibold text-slate-900 dark:text-white">{values.department}</span></p>
              <p><span className="font-bold text-slate-500">Duty Station:</span> <span className="font-semibold text-slate-900 dark:text-white">{values.dutyStation}</span></p>
              <p><span className="font-bold text-slate-500">Phone:</span> <span className="font-semibold text-slate-900 dark:text-white">{values.phone}</span></p>
              <p>
                <span className="font-bold text-slate-500">Login Account:</span>{' '}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {values.hasLoginAccount
                    ? `Already linked (${values.role})`
                    : values.createLoginAccount
                      ? `Will create new account (${values.role})`
                      : 'None (HR profile only)'}
                </span>
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:bg-slate-100"
              >
                Back
              </button>
              <Button
                type="button"
                onClick={handleConfirmedSave}
                className="px-5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider"
              >
                Confirm & Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
