import { supabase } from './supabase';
import { isMediaExpired } from './mediaRetention';
import type { MediaCategory, Profile, UserSettings } from '../types/database';

export type StorageBucket = 'avatars' | 'covers' | 'chat-media' | 'party-media' | 'voice-notes';

export const MAX_IMAGE_VIDEO_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_DOCUMENT_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/flac',
]);

const ALLOWED_DOC_EXTENSIONS = new Set([
  'pdf',
  'txt',
  'csv',
  'json',
  'zip',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'md',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'mp4',
  'webm',
  'mp3',
  'wav',
  'ogg',
  'm4a',
]);

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
let activeCacheUserId: string | null = null;
const SIGNED_URL_TTL_SECONDS = 3600;
const CACHE_SAFETY_MS = 50 * 60 * 1000;

export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
}

export function syncSignedUrlCacheUser(userId: string | null): void {
  if (userId !== activeCacheUserId) {
    signedUrlCache.clear();
    activeCacheUserId = userId;
  }
}

export interface MediaValidationResult {
  valid: boolean;
  category: MediaCategory;
  error?: string;
}

export function validateMediaFile(
  file: Pick<File, 'name' | 'type' | 'size'>,
  allowedMode: 'image' | 'party' | 'chat' | 'voice' | 'music' | 'video' | 'circular_video' = 'chat',
): MediaValidationResult {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  if (file.size <= 0) {
    return { valid: false, category: 'file', error: 'Selected file is empty.' };
  }

  if (allowedMode === 'image') {
    if (!ALLOWED_IMAGE_MIMES.has(mime) && !['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)) {
      return { valid: false, category: 'photo', error: 'Unsupported image format. Use JPG, PNG, WebP, or GIF.' };
    }
    if (file.size > MAX_IMAGE_VIDEO_FILE_BYTES) {
      return { valid: false, category: 'photo', error: 'Image must be 25 MB or smaller.' };
    }
    return { valid: true, category: 'photo' };
  }

  if (allowedMode === 'video' || allowedMode === 'circular_video') {
    const cat: MediaCategory = allowedMode === 'circular_video' ? 'circular_video' : 'video';
    if (!ALLOWED_VIDEO_MIMES.has(mime) && !['mp4', 'webm', 'mov'].includes(ext)) {
      return { valid: false, category: cat, error: 'Unsupported video format. Use MP4, WebM, or MOV.' };
    }
    if (file.size > MAX_IMAGE_VIDEO_FILE_BYTES) {
      return { valid: false, category: cat, error: 'Video must be 25 MB or smaller.' };
    }
    return { valid: true, category: cat };
  }

  if (allowedMode === 'voice') {
    if (!ALLOWED_AUDIO_MIMES.has(mime) && !['webm', 'ogg', 'mp3', 'm4a', 'wav', 'aac'].includes(ext)) {
      return { valid: false, category: 'voice', error: 'Unsupported audio format.' };
    }
    if (file.size > MAX_DOCUMENT_FILE_BYTES) {
      return { valid: false, category: 'voice', error: 'Voice note must be 20 MB or smaller.' };
    }
    return { valid: true, category: 'voice' };
  }

  if (allowedMode === 'music') {
    if (!ALLOWED_AUDIO_MIMES.has(mime) && !['mp3', 'm4a', 'ogg', 'wav', 'aac', 'flac', 'webm'].includes(ext)) {
      return { valid: false, category: 'file', error: 'Unsupported music format. Use MP3, M4A, WAV, OGG, or AAC.' };
    }
    if (file.size > MAX_DOCUMENT_FILE_BYTES) {
      return { valid: false, category: 'file', error: 'Audio track must be 20 MB or smaller.' };
    }
    return { valid: true, category: 'file' };
  }

  if (allowedMode === 'party') {
    if (ALLOWED_IMAGE_MIMES.has(mime) || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)) {
      if (file.size > MAX_IMAGE_VIDEO_FILE_BYTES) {
        return { valid: false, category: 'photo', error: 'Photo must be 25 MB or smaller.' };
      }
      return { valid: true, category: 'photo' };
    }
    if (ALLOWED_VIDEO_MIMES.has(mime) || ['mp4', 'webm', 'mov'].includes(ext)) {
      if (file.size > MAX_IMAGE_VIDEO_FILE_BYTES) {
        return { valid: false, category: 'video', error: 'Video must be 25 MB or smaller.' };
      }
      return { valid: true, category: 'video' };
    }
    return { valid: false, category: 'photo', error: 'Party media supports photos (JPG/PNG/WebP/GIF) and videos (MP4/WebM/MOV).' };
  }

  // 'chat' mode: photo, video, voice, or safe document/file
  if (ALLOWED_IMAGE_MIMES.has(mime) || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)) {
    if (file.size > MAX_IMAGE_VIDEO_FILE_BYTES) {
      return { valid: false, category: 'photo', error: 'Image must be 25 MB or smaller.' };
    }
    return { valid: true, category: 'photo' };
  }

  if (ALLOWED_VIDEO_MIMES.has(mime) || ['mp4', 'webm', 'mov'].includes(ext)) {
    if (file.size > MAX_IMAGE_VIDEO_FILE_BYTES) {
      return { valid: false, category: 'video', error: 'Video must be 25 MB or smaller.' };
    }
    return { valid: true, category: 'video' };
  }

  if (ALLOWED_AUDIO_MIMES.has(mime) || ['webm', 'ogg', 'mp3', 'm4a', 'wav', 'aac', 'flac'].includes(ext)) {
    if (file.size > MAX_DOCUMENT_FILE_BYTES) {
      return { valid: false, category: 'voice', error: 'Audio must be 20 MB or smaller.' };
    }
    return { valid: true, category: 'voice' };
  }

  if (ALLOWED_DOC_EXTENSIONS.has(ext) || mime === 'application/pdf' || mime.startsWith('text/')) {
    if (file.size > MAX_DOCUMENT_FILE_BYTES) {
      return { valid: false, category: 'document', error: 'Document must be 20 MB or smaller.' };
    }
    return { valid: true, category: 'document' };
  }

  return { valid: false, category: 'file', error: 'Unsupported file type.' };
}

function sanitizeExtension(fileName: string, fallback = 'bin'): string {
  const rawExt = fileName.split('.').pop() ?? '';
  const cleaned = rawExt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toLowerCase();
  return cleaned || fallback;
}

const MIN_COMPRESSIBLE_IMAGE_BYTES = 85 * 1024;

function isCompressibleRasterImage(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
}

export async function compressImageFileForUpload(
  file: File,
  options?: { maxDim?: number; quality?: number },
): Promise<File> {
  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    !isCompressibleRasterImage(file) ||
    file.size < MIN_COMPRESSIBLE_IMAGE_BYTES
  ) {
    return file;
  }

  const maxDim = options?.maxDim ?? 1280;
  const quality = options?.quality ?? 0.78;

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image'));
        el.src = objectUrl;
      });

      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width || 1, img.naturalHeight || img.height || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      ctx.drawImage(img, 0, 0, width, height);

      const encodeCanvas = (targetMime: string): Promise<Blob | null> =>
        new Promise((resolve) => {
          canvas.toBlob((blob) => resolve(blob), targetMime, quality);
        });

      let compressedBlob = await encodeCanvas('image/webp');
      let targetExt = 'webp';
      let targetMime = 'image/webp';

      if (!compressedBlob || compressedBlob.size === 0 || compressedBlob.type !== 'image/webp') {
        compressedBlob = await encodeCanvas('image/jpeg');
        targetExt = 'jpg';
        targetMime = 'image/jpeg';
      }

      if (!compressedBlob || compressedBlob.size <= 0 || compressedBlob.size >= file.size) {
        return file;
      }

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
      return new File([compressedBlob], `${baseName}.${targetExt}`, {
        type: targetMime,
        lastModified: file.lastModified || Date.now(),
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return file;
  }
}

export async function uploadPrivateMedia(
  bucket: StorageBucket,
  userId: string,
  file: File,
  prefix = 'media',
): Promise<{ storagePath: string; fileSizeBytes: number; mimeType: string; fileName: string; file: File }> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const preparedFile =
    bucket === 'chat-media' || bucket === 'party-media'
      ? await compressImageFileForUpload(file)
      : file;

  const ext = sanitizeExtension(preparedFile.name, bucket === 'voice-notes' ? 'webm' : 'bin');
  const uniquePart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const storagePath = `${userId}/${prefix}-${Date.now()}-${uniquePart}.${ext}`;

  const { error } = await supabase.storage.from(bucket).upload(storagePath, preparedFile, {
    upsert: false,
    contentType: preparedFile.type || undefined,
  });

  if (error) {
    throw new Error(error.message);
  }

  return {
    storagePath,
    fileSizeBytes: preparedFile.size,
    mimeType: preparedFile.type || 'application/octet-stream',
    fileName: preparedFile.name,
    file: preparedFile,
  };
}

function extractBucketRelativePath(
  bucket: StorageBucket,
  storedValue: string,
): { resolved?: string; path?: string } {
  const trimmed = storedValue.trim();
  if (!trimmed) return {};

  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return { resolved: trimmed };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const markerPublic = `/storage/v1/object/public/${bucket}/`;
    const markerSign = `/storage/v1/object/sign/${bucket}/`;
    const markerAuth = `/storage/v1/object/authenticated/${bucket}/`;

    if (trimmed.includes(markerSign)) {
      return { resolved: trimmed };
    }
    for (const marker of [markerPublic, markerAuth]) {
      const idx = trimmed.indexOf(marker);
      if (idx !== -1) {
        const rawPath = trimmed.slice(idx + marker.length).split('?')[0];
        return { path: decodeURIComponent(rawPath) };
      }
    }
    return { resolved: trimmed };
  }

  return { path: trimmed };
}

export async function resolvePrivateMediaUrl(
  bucket: StorageBucket,
  storedValue: string | null,
  retentionOptions?: { createdAt?: string | null; isExpired?: boolean | null },
): Promise<string | null> {
  if (!storedValue || !supabase) return null;

  if (
    retentionOptions &&
    isMediaExpired({
      bucket,
      createdAt: retentionOptions.createdAt,
      isExpired: retentionOptions.isExpired,
    })
  ) {
    return null;
  }

  const parsed = extractBucketRelativePath(bucket, storedValue);
  if (parsed.resolved) return parsed.resolved;
  if (!parsed.path) return null;

  const cacheKey = `${activeCacheUserId ?? 'anon'}:${bucket}:${parsed.path}`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(parsed.path, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    return null;
  }

  signedUrlCache.set(cacheKey, {
    url: data.signedUrl,
    expiresAt: Date.now() + CACHE_SAFETY_MS,
  });

  return data.signedUrl;
}

export async function deletePrivateMedia(
  bucket: StorageBucket,
  storedPath: string | null | undefined,
): Promise<void> {
  if (!supabase || !storedPath) return;
  const parsed = extractBucketRelativePath(bucket, storedPath);
  const path = parsed.path;
  if (!path) return;
  const cacheKey = `${activeCacheUserId ?? 'anon'}:${bucket}:${path}`;
  signedUrlCache.delete(cacheKey);
  await supabase.storage.from(bucket).remove([path]).catch(() => null);
}

export function shouldAutoDownloadMedia(
  fileSizeBytes: number,
  settings?: Pick<
    UserSettings,
    'auto_download_wifi' | 'auto_download_mobile' | 'auto_download_roaming' | 'max_auto_download_mb'
  > | null,
): boolean {
  const maxMb = Number(settings?.max_auto_download_mb ?? 10);
  if (maxMb <= 0 || fileSizeBytes > maxMb * 1024 * 1024) {
    return false;
  }

  if (typeof navigator !== 'undefined') {
    const conn = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection;
    if (conn?.saveData) {
      return false;
    }
    if (conn?.type === 'cellular') {
      return settings?.auto_download_mobile ?? false;
    }
  }

  return settings?.auto_download_wifi ?? true;
}

export async function hydrateProfileMedia(profile: Profile): Promise<Profile> {
  const [avatarUrl, coverUrl] = await Promise.all([
    resolvePrivateMediaUrl('avatars', profile.avatar_url),
    resolvePrivateMediaUrl('covers', profile.cover_url),
  ]);

  return {
    ...profile,
    avatar_url: avatarUrl,
    cover_url: coverUrl,
  };
}

export async function hydrateProfilesMedia(profiles: Profile[]): Promise<Profile[]> {
  return Promise.all(profiles.map((p) => hydrateProfileMedia(p)));
}

export interface ProfilePhotoItem {
  path: string;
  name: string;
  url: string;
  createdAt?: string;
}

export async function listProfileGallery(userId: string): Promise<ProfilePhotoItem[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase.storage.from('avatars').list(userId, {
    limit: 50,
    sortBy: { column: 'created_at', order: 'desc' },
  });
  if (error || !data) return [];

  const fileItems = data.filter((item) => item.id !== null && item.name && !item.name.startsWith('.'));
  const resolved: (ProfilePhotoItem | null)[] = await Promise.all(
    fileItems.map(async (item): Promise<ProfilePhotoItem | null> => {
      const storagePath = `${userId}/${item.name}`;
      const url = await resolvePrivateMediaUrl('avatars', storagePath);
      if (!url) return null;
      return {
        path: storagePath,
        name: item.name,
        url,
        createdAt: item.created_at ?? undefined,
      };
    }),
  );

  return resolved.filter((item): item is ProfilePhotoItem => item !== null);
}

export async function uploadCommunityAvatar(
  userId: string,
  kind: 'group' | 'channel',
  entityId: string,
  file: File,
): Promise<{ storagePath: string; signedUrl: string }> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const validation = validateMediaFile(file, 'image');
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Unsupported image format.');
  }

  const ext = sanitizeExtension(file.name, 'png');
  const uniquePart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  // Stored in subfolder `${userId}/community/` so top-level `${userId}/` stays personal gallery
  // while RLS `(storage.foldername(name))[1] = auth.uid()::text` remains satisfied.
  const storagePath = `${userId}/community/${kind}-${entityId}-${Date.now()}-${uniquePart}.${ext}`;

  const { error } = await supabase.storage.from('avatars').upload(storagePath, file, {
    upsert: true,
    contentType: file.type || undefined,
  });
  if (error) throw new Error(error.message);

  const signedUrl = (await resolvePrivateMediaUrl('avatars', storagePath)) ?? storagePath;
  return { storagePath, signedUrl };
}

const WALLPAPER_PREFIX = 'semen.chat_wallpaper.';

export function getChatWallpaper(scopeKey: string): string | null {
  try {
    return window.localStorage.getItem(`${WALLPAPER_PREFIX}${scopeKey}`);
  } catch {
    return null;
  }
}

export function setChatWallpaper(scopeKey: string, dataUrl: string | null): void {
  try {
    if (dataUrl) {
      window.localStorage.setItem(`${WALLPAPER_PREFIX}${scopeKey}`, dataUrl);
    } else {
      window.localStorage.removeItem(`${WALLPAPER_PREFIX}${scopeKey}`);
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export async function compressImageToDataUrl(file: File, maxDim = 1440): Promise<string> {
  const validation = validateMediaFile(file, 'image');
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Unsupported image format.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(typeof reader.result === 'string' ? reader.result : '');
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}
