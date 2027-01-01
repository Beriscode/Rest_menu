import { auth, storage } from '../lib/firebase';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { firestore } from './firestoreService';

export interface StaffPhotoUploadResult {
  url: string;
  storagePath: string;
}

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_STAFF_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

export interface UserFile {
  id: string;
  name: string;
  storagePath: string;
  size: number;
  type: string;
  uploadedAt: any;
}

export const getUserFiles = async (uid: string): Promise<UserFile[]> => {
  return (await firestore.userFiles.find(uid)) as UserFile[];
};

export const uploadUserFile = async (file: File): Promise<string> => {
  if (!auth?.currentUser) {
    throw new Error('User not authenticated');
  }
  if (!storage) {
    throw new Error('Storage not initialized');
  }

  const uid = auth.currentUser.uid;
  const fileId = crypto.randomUUID();
  const storagePath = `user_uploads/${uid}/${fileId}_${file.name}`;
  
  // Upload to Storage
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, file);

  // Sync Metadata to Firestore
  const metadata = {
    name: file.name,
    storagePath,
    size: file.size,
    type: file.type,
    uploadedAt: Date.now(),
  };
  await firestore.userFiles.set(uid, fileId, metadata);

  return fileId;
};

export const downloadUserFile = async (fileId: string): Promise<void> => {
  if (!auth?.currentUser) {
    throw new Error('User not authenticated');
  }
  if (!storage) {
    throw new Error('Storage not initialized');
  }

  const uid = auth.currentUser.uid;
  
  // Fetch metadata from Firestore
  const metadata = await firestore.userFiles.getById(uid, fileId);
  
  if (!metadata) {
    throw new Error('File metadata not found');
  }
  
  if (!metadata.storagePath) {
    throw new Error('Storage path not found in metadata');
  }

  // Get download URL from Storage
  const storageRef = ref(storage, metadata.storagePath);
  const url = await getDownloadURL(storageRef);

  // Download via hidden anchor inside iframe-safe context (no window.open)
  const fileName = metadata.name || 'download';
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1500);
  } catch {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
};

export const uploadStaffPhoto = async (
  organizationId: string,
  staffId: string,
  file: File
): Promise<StaffPhotoUploadResult> => {
  if (!auth?.currentUser) {
    throw new Error('You must be signed in to upload a staff profile photo.');
  }
  if (!storage) {
    throw new Error('Firebase Storage is not initialized on this project.');
  }
  if (!ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Please upload a valid image file (JPG, PNG, WebP, or GIF).');
  }
  if (file.size > MAX_STAFF_PHOTO_BYTES) {
    throw new Error('Profile photo must be 5 MB or smaller.');
  }

  const fileId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `organizations/${organizationId}/staff_photos/${staffId}/${fileId}_${safeName}`;

  try {
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, {
      contentType: file.type,
      customMetadata: {
        organizationId,
        staffId,
        uploadedBy: auth.currentUser.uid,
      },
    });
    const url = await getDownloadURL(storageRef);
    return { url, storagePath };
  } catch (err: any) {
    const code = String(err?.code || '');
    const message = err?.message || 'Failed to upload staff profile photo.';
    console.error('[Storage] Staff profile photo upload failed:', {
      code,
      message,
      serverResponse: err?.customData?.serverResponse,
      storagePath,
      fileType: file?.type,
      fileSize: file?.size,
    });
    if (code === 'storage/unauthorized') {
      throw new Error(`Firebase Storage denied this upload (${code}). Check Storage security rules for organizations/{orgId}/staff_photos/.`);
    }
    throw new Error(code ? `${message} (${code})` : message);
  }
};

export const deleteStaffPhoto = async (storagePath?: string | null): Promise<void> => {
  if (!storagePath || !storage || !auth?.currentUser) return;
  try {
    const storageRef = ref(storage, storagePath);
    await deleteObject(storageRef);
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code !== 'storage/object-not-found') {
      console.warn('[Storage] Unable to delete previous staff photo:', err?.message || err);
    }
  }
};

