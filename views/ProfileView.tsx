import React, { useState, useEffect } from 'react';
import { UserProfile, UserStatus, ShiftRecord, ShiftStatus } from '../types';
import { Button } from '../components/Button';
import { auth, db } from '../lib/firebase';
import { deleteUser } from 'firebase/auth';
import { uploadUserFile, downloadUserFile, UserFile, getUserFiles } from '../services/fileService';
import { firestore } from '../services/firestoreService';

interface ProfileViewProps {
  user: UserProfile;
  onLogout: () => void;
  onProfileUpdate?: (updated: Partial<UserProfile>) => void;
  activeShift?: ShiftRecord | null;
  recentShifts?: ShiftRecord[];
  onOpenShiftModal?: () => void;
  mockMode?: boolean;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ user, onLogout, onProfileUpdate, activeShift, recentShifts = [], onOpenShiftModal, mockMode = false }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(user.name);
  const email = user.email || '';
  const [photoFileName, setPhotoFileName] = useState(user.photoFileName || '');
  const [userFiles, setUserFiles] = useState<UserFile[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mockMode) return;
    fetchFiles();
  }, [mockMode]);

  const fetchFiles = async () => {
    if (mockMode || !auth?.currentUser) return;
    try {
      const files = await getUserFiles(auth.currentUser.uid);
      setUserFiles(files);
    } catch (err) {
      console.error("Failed to fetch user files:", err);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    if (mockMode) {
      setError('File uploads are disabled in Simulator Mode (no data is saved).');
      e.target.value = '';
      return;
    }
    const file = e.target.files[0];
    
    setIsUploading(true);
    setError(null);
    try {
      await uploadUserFile(file);
      await fetchFiles(); // Refresh file list
    } catch (err: any) {
      console.error(err);
      setError('File upload failed: ' + (err.message || 'Unknown error'));
    } finally {
      setIsUploading(false);
      // Reset input
      e.target.value = '';
    }
  };

  const handleFileDownload = async (fileId: string) => {
    if (mockMode) {
      setError('File downloads are disabled in Simulator Mode.');
      return;
    }
    try {
      await downloadUserFile(fileId);
    } catch (err: any) {
      console.error(err);
      setError('File download failed: ' + (err.message || 'Unknown error'));
    }
  };

  const handleUpdate = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Assigned name cannot be empty.');
      return;
    }

    if (mockMode) {
      setError(null);
      if (onProfileUpdate) {
        onProfileUpdate({
          name: trimmedName,
          displayName: trimmedName,
          photoFileName: photoFileName.trim(),
        });
      }
      setIsEditing(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const uid = auth?.currentUser?.uid;
      if (!uid) throw new Error("No authenticated user sequence found.");

      const trimmedPhoto = photoFileName.trim();
      const userUpdates = {
        name: trimmedName,
        displayName: trimmedName,
        photoFileName: trimmedPhoto,
      };

      await firestore.users.update(uid, userUpdates as any, uid);

      if (user.organizationId) {
        const nameParts = trimmedName.split(/\s+/);
        try {
          await firestore.staff.update(
            user.organizationId,
            uid,
            {
              displayName: trimmedName,
              firstName: nameParts[0],
              lastName: nameParts.slice(1).join(' ') || '',
              avatarUrl: trimmedPhoto,
            } as any,
            uid
          );
        } catch (staffErr) {
          console.warn('Staff profile sync skipped or denied:', staffErr);
        }
      }

      if (onProfileUpdate) {
        onProfileUpdate(userUpdates);
      }
      setIsEditing(false);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to update user profile parameters.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (mockMode) {
      setIsConfirmingDelete(false);
      setError('Account deletion is disabled in Simulator Mode.');
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const currentUser = auth?.currentUser;
      if (!currentUser) throw new Error("No authenticated user sequence found.");

      const lastSignInMs = currentUser.metadata?.lastSignInTime
        ? new Date(currentUser.metadata.lastSignInTime).getTime()
        : 0;
      if (!lastSignInMs || Date.now() - lastSignInMs > 4 * 60 * 1000) {
        setIsConfirmingDelete(false);
        setError('For security, please sign out and sign back in right before terminating your account.');
        setIsLoading(false);
        return;
      }

      const uid = currentUser.uid;
      if (user.organizationId && user.role !== 'guest') {
        try {
          await firestore.auditLogs.create(
            user.organizationId,
            {
              action: 'ACCOUNT_TERMINATED',
              entityType: 'User',
              entityId: uid,
              timestamp: Date.now(),
              userRole: String(user.role),
              userIdentifier: user.name || uid,
              targetEntityType: 'User',
              targetEntityId: uid,
              outcome: 'SUCCESS',
              notes: 'User initiated self-service account termination.'
            } as any,
            uid,
            { silentOnPermissionDenied: true }
          );
        } catch (auditErr) {
          console.warn('Account termination audit log skipped:', auditErr);
        }
        try {
          await firestore.staff.update(
            user.organizationId,
            uid,
            { status: 'INACTIVE' as any },
            uid
          );
        } catch (staffCleanupErr) {
          console.warn('Staff profile deactivation skipped during account termination:', staffCleanupErr);
        }
      }
      await firestore.users.delete(uid, uid);
      await deleteUser(currentUser);
      onLogout();
    } catch (err: any) {
      console.error(err);
      setIsConfirmingDelete(false);
      setError('Failed to purge account. Try signing out and signing back in first. ' + (err.message || ''));
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 w-full">
      <div className="bg-white dark:bg-[#0f1b15] rounded-xl border border-border overflow-hidden">
        <header className="px-4 py-3 border-b border-border bg-slate-50/70 dark:bg-[#13211a] flex flex-wrap justify-between items-center gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">Account Profile</h2>
            <p className="text-xs text-muted-foreground">Account details, shift status &amp; uploaded files</p>
          </div>
        </header>

        <div className="p-3 sm:p-4 space-y-4">
          {onOpenShiftModal && (
            <div className="p-3.5 rounded-lg bg-[#0b1611] text-white border border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${activeShift ? (activeShift.status === ShiftStatus.ON_BREAK ? 'bg-amber-400' : 'bg-[#84cc16]') : 'bg-slate-400'}`} />
                  <span className="text-xs font-medium text-slate-200">
                    {activeShift
                      ? activeShift.status === ShiftStatus.ON_BREAK
                        ? 'On Break'
                        : 'Active Shift'
                      : 'Currently Clocked Out'}
                  </span>
                </div>
                <p className="text-sm font-semibold mt-1 text-white">
                  {activeShift
                    ? `${activeShift.stationName || 'Main Terminal'} · Checked in ${new Date(activeShift.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : `Completed shifts logged: ${recentShifts.filter(s => s.staffId === user.uid).length}`}
                </p>
                {activeShift?.drawerEnabled && (
                  <p className="text-xs font-mono text-[#bef264] mt-0.5 tabular-nums">
                    Expected Drawer: ETB {Number(activeShift.expectedCash || 0).toFixed(2)}
                  </p>
                )}
              </div>
              <Button type="button" size="sm" onClick={onOpenShiftModal} icon="fa-clock">
                {activeShift ? 'Manage Shift' : 'Check In'}
              </Button>
            </div>
          )}

          {error && (
            <div className="bg-red-50 dark:bg-red-950/60 border border-red-400 dark:border-red-600 text-red-900 dark:text-red-100 px-3 py-2.5 rounded-lg text-xs font-medium">
              <i className="fas fa-triangle-exclamation mr-1.5"></i> {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <div className="w-16 h-16 rounded-xl bg-brand-600 dark:bg-[#84cc16] text-white dark:text-[#0a140d] border border-border flex items-center justify-center shrink-0 font-semibold text-2xl uppercase">
              {name.charAt(0)}
            </div>

            <div className="flex-1 w-full min-w-0">
              {!isEditing ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50/70 dark:bg-[#13211a] p-4 rounded-lg border border-border">
                  <div className="min-w-0">
                    <label className="text-xs text-muted-foreground block mb-0.5">Full Name</label>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{name}</p>
                  </div>
                  <div className="min-w-0">
                    <label className="text-xs text-muted-foreground block mb-0.5">Email</label>
                    <p className="text-[13px] font-medium text-slate-900 dark:text-slate-100 break-all">{email || 'Unassigned'}</p>
                  </div>
                  <div className="min-w-0">
                    <label className="text-xs text-muted-foreground block mb-0.5">Avatar Signature</label>
                    <p className="text-[13px] font-medium text-slate-700 dark:text-slate-200 truncate">{photoFileName || 'None'}</p>
                  </div>
                  <div className="md:col-span-3 pt-3 border-t border-border flex justify-start">
                    <Button size="sm" onClick={() => setIsEditing(true)}>Edit Profile</Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 bg-slate-50/70 dark:bg-[#13211a] p-4 rounded-lg border border-border">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-200 block mb-1">Full Name</label>
                      <input 
                        className="w-full h-9 text-[13px] font-medium px-3 bg-white dark:bg-[#0b1611] text-slate-900 dark:text-white rounded-lg border border-border focus:border-brand-600 dark:focus:border-[#84cc16] outline-none"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-200 block mb-1">Avatar Signature</label>
                      <input 
                        className="w-full h-9 text-[13px] font-medium px-3 bg-white dark:bg-[#0b1611] text-slate-900 dark:text-white placeholder:text-muted-foreground rounded-lg border border-border focus:border-brand-600 dark:focus:border-[#84cc16] outline-none"
                        value={photoFileName}
                        placeholder="e.g. avatar.png"
                        onChange={(e) => setPhotoFileName(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-200 block mb-1">Email (Managed by Auth)</label>
                    <input 
                      readOnly
                      disabled
                      className="w-full h-9 text-[13px] font-medium px-3 bg-slate-200/80 dark:bg-[#0f1c16] text-muted-foreground rounded-lg border border-border cursor-not-allowed"
                      value={email}
                      type="email"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button size="sm" onClick={handleUpdate} isLoading={isLoading}>Save Changes</Button>
                    <Button size="sm" onClick={() => setIsEditing(false)} variant="secondary" disabled={isLoading}>Cancel</Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-[#0f1b15] rounded-xl border border-border p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Secured File Uploads</h3>
          <div className="relative">
            <input 
              type="file" 
              onChange={handleFileUpload} 
              disabled={isUploading}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
            />
            <Button size="sm" variant="secondary" disabled={isUploading} className="pointer-events-none" icon={isUploading ? 'fa-circle-notch fa-spin' : 'fa-cloud-upload-alt'}>
              {isUploading ? 'Uploading...' : 'Upload File'}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          {userFiles.map(file => (
            <div key={file.id} className="flex justify-between items-center gap-3 p-3 bg-slate-50/70 dark:bg-[#13211a] border border-border rounded-lg">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 shrink-0 rounded-md bg-white dark:bg-[#0b1611] border border-border flex items-center justify-center text-brand-700 dark:text-[#84cc16]">
                  <i className={`fas fa-file${file.type.includes('image') ? '-image' : file.type.includes('pdf') ? '-pdf' : '-alt'} text-xs`}></i>
                </div>
                <div className="min-w-0">
                  <p className="font-medium text-[13px] text-slate-900 dark:text-white truncate">{file.name}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {(file.size / 1024).toFixed(1)} KB • {new Date(file.uploadedAt?.toMillis?.() || Date.now()).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <Button size="sm" variant="secondary" onClick={() => handleFileDownload(file.id)} title="Download file" icon="fa-download" />
            </div>
          ))}
          {userFiles.length === 0 && (
            <div className="text-center py-6 px-4 bg-slate-50/50 dark:bg-[#13211a] rounded-lg border border-dashed border-border">
              <p className="text-xs text-muted-foreground">No files uploaded yet</p>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-[#0f1b15] rounded-xl border border-border p-4">
        {!isConfirmingDelete ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Account Termination</h3>
              <p className="text-xs text-muted-foreground">Permanently delete your profile and sign-in credentials.</p>
            </div>
            <Button size="sm" onClick={() => setIsConfirmingDelete(true)} isLoading={isLoading} variant="danger" icon="fa-trash">
              Terminate Account
            </Button>
          </div>
        ) : (
          <div className="bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-500/60 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-medium text-rose-800 dark:text-rose-100">
              This permanently deletes your profile and login credentials. Continue?
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={handleDeleteAccount} isLoading={isLoading} variant="danger">
                Confirm Delete
              </Button>
              <Button size="sm" onClick={() => setIsConfirmingDelete(false)} disabled={isLoading} variant="secondary">
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
