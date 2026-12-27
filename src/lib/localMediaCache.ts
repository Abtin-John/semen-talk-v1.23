import type { MediaCategory } from '../types/database';
import type { StorageBucket } from './storage';

export type CachedMediaCategory = MediaCategory | 'party_photo' | 'party_video';

export interface CachedMediaRecord {
  key: string;
  bucket: StorageBucket;
  storagePath: string;
  mediaCategory: CachedMediaCategory;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  blob: Blob;
  savedAt: number;
  lastAccessedAt: number;
}

export interface LocalMediaCacheStats {
  totalBytes: number;
  itemCount: number;
  breakdown: {
    photosBytes: number;
    videosBytes: number;
    audioBytes: number;
    partyBytes: number;
    docsBytes: number;
  };
}

const DB_NAME = 'semen-local-media-v1';
const DB_VERSION = 1;
const STORE_NAME = 'media_blobs';

const objectUrlCache = new Map<string, string>();
const inflightRemoteFetches = new Map<string, Promise<string | null>>();
const cacheListeners = new Set<() => void>();

export function makeMediaCacheKey(bucket: StorageBucket, storagePath: string): string {
  return `${bucket}:${storagePath}`;
}

export function subscribeLocalMediaCacheUpdates(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

function notifyCacheListeners(): void {
  for (const listener of cacheListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors cleanly
    }
  }
}

function hasIndexedDbSupport(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDbSupport()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('bucket', 'bucket', { unique: false });
          store.createIndex('savedAt', 'savedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function putLocalMediaBlob(params: {
  bucket: StorageBucket;
  storagePath: string;
  mediaCategory: CachedMediaCategory;
  mimeType: string;
  fileName: string;
  blob: Blob;
}): Promise<string | null> {
  if (!params.storagePath || params.blob.size <= 0) return null;
  const key = makeMediaCacheKey(params.bucket, params.storagePath);

  let objectUrl = objectUrlCache.get(key) ?? null;
  if (!objectUrl && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    objectUrl = URL.createObjectURL(params.blob);
    objectUrlCache.set(key, objectUrl);
  }

  const db = await openMediaDb();
  if (!db) {
    notifyCacheListeners();
    return objectUrl;
  }

  const now = Date.now();
  const record: CachedMediaRecord = {
    key,
    bucket: params.bucket,
    storagePath: params.storagePath,
    mediaCategory: params.mediaCategory,
    mimeType: params.mimeType || params.blob.type || 'application/octet-stream',
    fileName: params.fileName || 'media',
    sizeBytes: params.blob.size,
    blob: params.blob,
    savedAt: now,
    lastAccessedAt: now,
  };

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });

  notifyCacheListeners();
  return objectUrl;
}

export async function getLocalMediaEntry(
  bucket: StorageBucket,
  storagePath: string,
): Promise<CachedMediaRecord | null> {
  if (!storagePath) return null;
  const db = await openMediaDb();
  if (!db) return null;

  const key = makeMediaCacheKey(bucket, storagePath);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as CachedMediaRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getLocalMediaObjectUrl(
  bucket: StorageBucket,
  storagePath: string,
): Promise<string | null> {
  if (!storagePath) return null;
  const key = makeMediaCacheKey(bucket, storagePath);
  const existingUrl = objectUrlCache.get(key);
  if (existingUrl) {
    return existingUrl;
  }

  const entry = await getLocalMediaEntry(bucket, storagePath);
  if (!entry || !(entry.blob instanceof Blob) || entry.blob.size <= 0) {
    return null;
  }

  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(entry.blob);
    objectUrlCache.set(key, url);
    return url;
  }

  return null;
}

export async function cacheRemoteMediaFromUrl(params: {
  bucket: StorageBucket;
  storagePath: string;
  remoteUrl: string;
  mediaCategory: CachedMediaCategory;
  mimeType: string;
  fileName: string;
}): Promise<string | null> {
  if (!params.storagePath || !params.remoteUrl) return null;
  const key = makeMediaCacheKey(params.bucket, params.storagePath);

  const alreadyCachedUrl = await getLocalMediaObjectUrl(params.bucket, params.storagePath);
  if (alreadyCachedUrl) {
    return alreadyCachedUrl;
  }

  const inflight = inflightRemoteFetches.get(key);
  if (inflight) {
    return inflight;
  }

  const task = (async (): Promise<string | null> => {
    try {
      const response = await fetch(params.remoteUrl);
      if (!response.ok) return null;
      const blob = await response.blob();
      if (!blob || blob.size <= 0) return null;

      return await putLocalMediaBlob({
        bucket: params.bucket,
        storagePath: params.storagePath,
        mediaCategory: params.mediaCategory,
        mimeType: params.mimeType || blob.type || 'application/octet-stream',
        fileName: params.fileName,
        blob,
      });
    } catch {
      return null;
    } finally {
      inflightRemoteFetches.delete(key);
    }
  })();

  inflightRemoteFetches.set(key, task);
  return task;
}

export async function removeLocalMediaEntry(
  bucket: StorageBucket,
  storagePath: string,
): Promise<void> {
  if (!storagePath) return;
  const key = makeMediaCacheKey(bucket, storagePath);
  const cachedUrl = objectUrlCache.get(key);
  if (cachedUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(cachedUrl);
  }
  objectUrlCache.delete(key);

  const db = await openMediaDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  notifyCacheListeners();
}

export async function getLocalMediaCacheStats(): Promise<LocalMediaCacheStats> {
  const empty: LocalMediaCacheStats = {
    totalBytes: 0,
    itemCount: 0,
    breakdown: {
      photosBytes: 0,
      videosBytes: 0,
      audioBytes: 0,
      partyBytes: 0,
      docsBytes: 0,
    },
  };

  const db = await openMediaDb();
  if (!db) return empty;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as CachedMediaRecord[] | undefined) ?? [];
        const stats: LocalMediaCacheStats = {
          totalBytes: 0,
          itemCount: rows.length,
          breakdown: {
            photosBytes: 0,
            videosBytes: 0,
            audioBytes: 0,
            partyBytes: 0,
            docsBytes: 0,
          },
        };
        for (const r of rows) {
          const size = Number(r.sizeBytes ?? r.blob?.size ?? 0);
          stats.totalBytes += size;
          if (r.bucket === 'party-media' || r.mediaCategory === 'party_photo' || r.mediaCategory === 'party_video') {
            stats.breakdown.partyBytes += size;
          } else if (r.mediaCategory === 'photo') {
            stats.breakdown.photosBytes += size;
          } else if (r.mediaCategory === 'video' || r.mediaCategory === 'circular_video') {
            stats.breakdown.videosBytes += size;
          } else if (r.mediaCategory === 'voice' || r.mimeType?.startsWith('audio/')) {
            stats.breakdown.audioBytes += size;
          } else {
            stats.breakdown.docsBytes += size;
          }
        }
        resolve(stats);
      };
      req.onerror = () => resolve(empty);
    } catch {
      resolve(empty);
    }
  });
}

export async function clearAllLocalMediaCache(): Promise<void> {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const url of objectUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
  }
  objectUrlCache.clear();

  const db = await openMediaDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  notifyCacheListeners();
}
