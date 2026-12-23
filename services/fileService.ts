import { auth, storage } from '../lib/firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { firestore } from './firestoreService';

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
