import { useCallback, useEffect, useState } from 'react';
import {
  cacheRemoteMediaFromUrl,
  getLocalMediaObjectUrl,
  subscribeLocalMediaCacheUpdates,
  type CachedMediaCategory,
} from '../lib/localMediaCache';
import { formatMediaRetentionLabel, isMediaExpired, type MediaRetentionDisplay } from '../lib/mediaRetention';
import type { StorageBucket } from '../lib/storage';

export interface UseCachedMediaOptions {
  bucket: StorageBucket;
  storagePath: string;
  signedUrl?: string | null;
  createdAt?: string | null;
  isExpired?: boolean | null;
  mediaCategory: CachedMediaCategory;
  mimeType: string;
  fileName: string;
  autoCache: boolean;
  lang: 'en' | 'fa';
}

export interface UseCachedMediaResult {
  displayUrl: string | null;
  isCachedLocally: boolean;
  isExpiredOnServer: boolean;
  isAvailable: boolean;
  isCachingNow: boolean;
  retention: MediaRetentionDisplay | null;
  saveToDevice: () => Promise<string | null>;
}

export function useCachedMedia(options: UseCachedMediaOptions): UseCachedMediaResult {
  const {
    bucket,
    storagePath,
    signedUrl,
    createdAt,
    isExpired,
    mediaCategory,
    mimeType,
    fileName,
    autoCache,
    lang,
  } = options;

  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [isCachingNow, setIsCachingNow] = useState(false);
  const [checkedLocal, setCheckedLocal] = useState(false);

  const loadFromLocal = useCallback(async () => {
    if (!storagePath) {
      setLocalUrl(null);
      setCheckedLocal(true);
      return null;
    }
    const found = await getLocalMediaObjectUrl(bucket, storagePath);
    setLocalUrl(found);
    setCheckedLocal(true);
    return found;
  }, [bucket, storagePath]);

  useEffect(() => {
    let active = true;
    void loadFromLocal().then((found) => {
      if (!active) return;
      setLocalUrl(found);
    });
    const unsubscribe = subscribeLocalMediaCacheUpdates(() => {
      void loadFromLocal();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadFromLocal]);

  const isExpiredOnServer = isMediaExpired({
    createdAt,
    bucket,
    isExpired,
  });

  const saveToDevice = useCallback(async (): Promise<string | null> => {
    if (!storagePath) return null;
    const existing = await getLocalMediaObjectUrl(bucket, storagePath);
    if (existing) {
      setLocalUrl(existing);
      return existing;
    }
    if (!signedUrl || isExpiredOnServer) {
      return null;
    }
    setIsCachingNow(true);
    try {
      const cached = await cacheRemoteMediaFromUrl({
        bucket,
        storagePath,
        remoteUrl: signedUrl,
        mediaCategory,
        mimeType,
        fileName,
      });
      if (cached) {
        setLocalUrl(cached);
      }
      return cached;
    } finally {
      setIsCachingNow(false);
    }
  }, [bucket, fileName, isExpiredOnServer, mediaCategory, mimeType, signedUrl, storagePath]);

  useEffect(() => {
    if (!checkedLocal || localUrl || !autoCache || !signedUrl || isExpiredOnServer) {
      return;
    }
    void saveToDevice();
  }, [autoCache, checkedLocal, isExpiredOnServer, localUrl, saveToDevice, signedUrl]);

  const displayUrl = localUrl ?? (!isExpiredOnServer ? signedUrl ?? null : null);
  const isCachedLocally = Boolean(localUrl);
  const isAvailable = Boolean(displayUrl);
  const retention = formatMediaRetentionLabel({
    createdAt,
    bucket,
    isExpired,
    lang,
  });

  return {
    displayUrl,
    isCachedLocally,
    isExpiredOnServer,
    isAvailable,
    isCachingNow,
    retention,
    saveToDevice,
  };
}
