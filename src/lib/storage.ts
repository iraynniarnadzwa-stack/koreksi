import type { Exam, StudentSubmission } from '../types/exam';

const DB_NAME = 'korektor_ai_scan_media_db';
const DB_VERSION = 2;
const STORE_SCAN_IMAGES = 'scan_images';
const STORE_META = 'meta';
const STORE_PENDING_SYNC = 'pending_sync';

export interface SavedScanMedia {
  submissionId: string;
  scanVariant: 'enhanced' | 'original';
  enhancedImageUrl: string;
  originalImageUrl: string;
  previewImageUrl: string;
  updatedAt: number;
}

export type PendingMutation =
  | {
      id: string;
      userUid: string;
      kind: 'exam:update';
      entityId: string;
      payload: Exam;
      createdAt: number;
    }
  | {
      id: string;
      userUid: string;
      kind: 'submission:create';
      entityId: string;
      payload: StudentSubmission;
      createdAt: number;
    }
  | {
      id: string;
      userUid: string;
      kind: 'submission:update';
      entityId: string;
      payload: StudentSubmission;
      createdAt: number;
    }
  | {
      id: string;
      userUid: string;
      kind: 'submission:delete';
      entityId: string;
      payload: { examId: string; submissionId: string };
      createdAt: number;
    };

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SCAN_IMAGES)) {
        db.createObjectStore(STORE_SCAN_IMAGES, { keyPath: 'submissionId' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_SYNC)) {
        const store = db.createObjectStore(STORE_PENDING_SYNC, { keyPath: 'id' });
        store.createIndex('userUid', 'userUid', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveScanImagesLocal(media: SavedScanMedia): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SCAN_IMAGES, 'readwrite');
      tx.objectStore(STORE_SCAN_IMAGES).put(media);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Gracefully ignore local cache write failures
  }
}

export async function loadScanImagesLocal(
  submissionId: string
): Promise<SavedScanMedia | null> {
  try {
    const db = await openMediaDb();
    return await new Promise<SavedScanMedia | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SCAN_IMAGES, 'readonly');
      const req = tx.objectStore(STORE_SCAN_IMAGES).get(submissionId);
      req.onsuccess = () =>
        resolve((req.result as SavedScanMedia | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteScanImagesLocal(submissionId: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SCAN_IMAGES, 'readwrite');
      tx.objectStore(STORE_SCAN_IMAGES).delete(submissionId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function hydrateSubmissionsWithScanImages(
  submissions: StudentSubmission[]
): Promise<StudentSubmission[]> {
  return Promise.all(
    submissions.map(async (sub) => {
      const media = await loadScanImagesLocal(sub.id);
      if (!media) return sub;
      const chosenVariant = sub.scanVariant || media.scanVariant || 'enhanced';
      const chosenPreview =
        chosenVariant === 'original'
          ? media.originalImageUrl || media.previewImageUrl
          : media.enhancedImageUrl || media.previewImageUrl;
      return {
        ...sub,
        scanVariant: chosenVariant,
        enhancedImageUrl: media.enhancedImageUrl,
        originalImageUrl: media.originalImageUrl,
        previewImageUrl: chosenPreview,
      };
    })
  );
}

export async function loadActiveExamIdForUser(uid: string): Promise<string | null> {
  try {
    const db = await openMediaDb();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(`activeExamId_${uid}`);
      req.onsuccess = () =>
        resolve((req.result as { value?: string } | undefined)?.value ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveActiveExamIdForUser(
  uid: string,
  examId: string
): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({
        key: `activeExamId_${uid}`,
        value: examId,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore meta storage failures
  }
}

export async function enqueuePendingMutation(
  mutation: PendingMutation
): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_SYNC, 'readwrite');
      tx.objectStore(STORE_PENDING_SYNC).put(mutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IndexedDB quota/write issues gracefully
  }
}

export async function listPendingMutations(
  userUid: string
): Promise<PendingMutation[]> {
  try {
    const db = await openMediaDb();
    return await new Promise<PendingMutation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_SYNC, 'readonly');
      const index = tx.objectStore(STORE_PENDING_SYNC).index('userUid');
      const req = index.getAll(userUid);
      req.onsuccess = () => {
        const list = ((req.result as PendingMutation[] | undefined) || []).sort(
          (a, b) => a.createdAt - b.createdAt
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removePendingMutation(id: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_SYNC, 'readwrite');
      tx.objectStore(STORE_PENDING_SYNC).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors
  }
}
