import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  getSupabaseAnonKey,
  getSupabaseEdgeFunctionUrl,
  isSupabaseConfigured,
  isValidHeaderToken,
  safeFetch,
  supabase,
  supabaseConfigError,
} from '../lib/supabase';
import {
  clearSignedUrlCache,
  deletePrivateMedia,
  hydrateProfileMedia,
  listProfileGallery,
  resolvePrivateMediaUrl,
  syncSignedUrlCacheUser,
  validateMediaFile,
  type ProfilePhotoItem,
} from '../lib/storage';
import { useTheme } from './ThemeContext';
import { useLanguage } from './LanguageContext';
import { unregisterNativeFcmPush } from '../lib/nativePush';
import type { AppRole, Profile, UserSettings } from '../types/database';

interface RegisterPayload {
  username: string;
  password: string;
  displayName?: string;
  birthday?: string;
  bio?: string;
  avatarFile?: File | null;
}

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  profilePhotos: ProfilePhotoItem[];
  settings: UserSettings | null;
  role: AppRole;
  loading: boolean;
  isConfigured: boolean;
  deviceFingerprint: string;
  loginWithUsername: (username: string, password: string) => Promise<void>;
  registerWithUsername: (payload: RegisterPayload) => Promise<{ avatarUploadWarning?: string }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshProfilePhotos: () => Promise<void>;
  changeUsername: (newUsername: string) => Promise<void>;
  updateProfile: (patch: Partial<Profile>) => Promise<void>;
  uploadProfileImage: (file: File, bucket: 'avatars' | 'covers') => Promise<string>;
  addProfilePhoto: (file: File, setAsPrimary?: boolean) => Promise<string>;
  setPrimaryProfilePhoto: (pathOrUrl: string) => Promise<void>;
  deleteProfilePhoto: (pathOrUrl: string) => Promise<void>;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  ownerResetUserPassword: (targetUserId: string, temporaryPassword: string) => Promise<void>;
  deleteAccount: (currentPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function getOrCreateDeviceFingerprint(): string {
  const key = 'semen.device_fp';
  let fp = window.localStorage.getItem(key);
  if (!fp) {
    fp =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(key, fp);
  }
  return fp;
}

function detectDeviceInfo() {
  const ua = navigator.userAgent;
  let osName = 'Unknown OS';
  if (/Windows/i.test(ua)) osName = 'Windows';
  else if (/iPhone|iPad|iPod/i.test(ua)) osName = 'iOS';
  else if (/Android/i.test(ua)) osName = 'Android';
  else if (/Mac OS X/i.test(ua)) osName = 'macOS';
  else if (/Linux/i.test(ua)) osName = 'Linux';

  let browserName = 'Browser';
  if (/Edg\//i.test(ua)) browserName = 'Microsoft Edge';
  else if (/Chrome\//i.test(ua)) browserName = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browserName = 'Safari';
  else if (/Firefox\//i.test(ua)) browserName = 'Firefox';

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
  const deviceName = isStandalone ? `${osName} PWA` : `${browserName} on ${osName}`;
  return { deviceName, osName, browserName };
}

async function callAuthEdgeFunction(body: Record<string, unknown>, accessToken?: string) {
  if (!isSupabaseConfigured) {
    throw new Error(supabaseConfigError ?? 'Supabase environment variables are not configured.');
  }

  const url = getSupabaseEdgeFunctionUrl('auth-username');
  const anonKey = getSupabaseAnonKey();
  const bearerToken = accessToken ?? anonKey;

  if (!isValidHeaderToken(anonKey)) {
    throw new Error(
      'VITE_SUPABASE_ANON_KEY contains invalid or non-ISO-8859-1 characters. Check your environment configuration.',
    );
  }
  if (!isValidHeaderToken(bearerToken)) {
    throw new Error('Authentication token is invalid. Please sign out and sign in again.');
  }

  const res = await safeFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      Authorization: `Bearer ${bearerToken}`,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Authentication request failed');
  }
  return data;
}

const DEFAULT_GUEST_USER_ID = '00000000-0000-0000-0000-000000000001';
const DEFAULT_GUEST_SESSION: Session = {
  access_token: 'guest-default-token',
  refresh_token: 'guest-default-refresh',
  expires_in: 3600000,
  token_type: 'bearer',
  user: {
    id: DEFAULT_GUEST_USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'guest@semen.app',
    phone: '',
    confirmed_at: new Date().toISOString(),
    last_sign_in_at: new Date().toISOString(),
    app_metadata: { provider: 'email' },
    user_metadata: { username: 'guest' },
    identities: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
};

const DEFAULT_GUEST_PROFILE: Profile = {
  id: DEFAULT_GUEST_USER_ID,
  username: 'guest',
  display_name: 'کاربر مهمان (پیش‌فرض)',
  bio: 'ورود خودکار پیش‌فرض بدون نیاز به نام کاربری',
  avatar_url: null,
  cover_url: null,
  birthday: null,
  personal_status: 'Online',
  profile_theme_color: 'indigo',
  is_online: true,
  last_seen_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setTheme } = useTheme();
  const { setLang } = useLanguage();

  const isTestRoute = typeof window !== 'undefined' && window.location.pathname.startsWith('/test');

  const [session, setSession] = useState<Session | null>(isTestRoute ? DEFAULT_GUEST_SESSION : null);
  const [profile, setProfile] = useState<Profile | null>(isTestRoute ? DEFAULT_GUEST_PROFILE : null);
  const [profilePhotos, setProfilePhotos] = useState<ProfilePhotoItem[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [role, setRole] = useState<AppRole>('member');
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured && !isTestRoute);
  const [deviceFingerprint] = useState<string>(() =>
    typeof window !== 'undefined' ? getOrCreateDeviceFingerprint() : 'ssr',
  );

  const hydratedSettingsForUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (settings?.typeface) {
      root.dataset.typeface = settings.typeface;
    } else {
      delete root.dataset.typeface;
    }
    if (settings?.glass_transparency !== undefined && settings?.glass_transparency !== null) {
      const raw = Number(settings.glass_transparency);
      const pct = Number.isFinite(raw) ? (raw <= 1.5 ? raw * 100 : raw) : 72;
      const clamped = Math.min(100, Math.max(20, Math.round(pct)));
      root.style.setProperty('--glass-alpha', `${clamped}%`);
    } else {
      root.style.removeProperty('--glass-alpha');
    }
  }, [settings?.typeface, settings?.glass_transparency]);

  const loadAccountData = useCallback(
    async (activeSession: Session | null) => {
      const isTestPath = typeof window !== 'undefined' && window.location.pathname.startsWith('/test');
      const effectiveSession = activeSession ?? (isTestPath ? DEFAULT_GUEST_SESSION : null);
      syncSignedUrlCacheUser(effectiveSession?.user?.id ?? null);
      if (!supabase || !effectiveSession?.user) {
        if (isTestPath) {
          hydratedSettingsForUserRef.current = DEFAULT_GUEST_USER_ID;
          setSession(DEFAULT_GUEST_SESSION);
          setProfile(DEFAULT_GUEST_PROFILE);
          setProfilePhotos([]);
          setRole('member');
          return;
        }
        hydratedSettingsForUserRef.current = null;
        setSession(null);
        setProfile(null);
        setProfilePhotos([]);
        setSettings(null);
        setRole('member');
        return;
      }

      const uid = effectiveSession.user.id;
      const [profileRes, settingsRes, roleRes, deviceRes, gallery] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
        supabase.from('user_settings').select('*').eq('user_id', uid).maybeSingle(),
        (async () => {
          try {
            return await supabase.from('admin_roles').select('role').eq('user_id', uid).maybeSingle();
          } catch {
            return { data: null, error: null };
          }
        })(),
        supabase
          .from('user_devices')
          .select('id, is_revoked')
          .eq('user_id', uid)
          .eq('device_fingerprint', deviceFingerprint)
          .maybeSingle(),
        listProfileGallery(uid),
      ]);

      // Never auto-clear a revoked device record on session reload
      if (deviceRes.data?.is_revoked) {
        await supabase.auth.signOut().catch(() => null);
        clearSignedUrlCache();
        syncSignedUrlCacheUser(null);
        hydratedSettingsForUserRef.current = null;
        setSession(null);
        setProfile(null);
        setProfilePhotos([]);
        setSettings(null);
        setRole('member');
        return;
      }

      setProfilePhotos(gallery);

      if (profileRes.data) {
        const hydrated = await hydrateProfileMedia(profileRes.data as Profile);
        setProfile(hydrated);
      }
      if (settingsRes.data) {
        const loadedSettings = settingsRes.data as UserSettings;
        setSettings(loadedSettings);
        if (hydratedSettingsForUserRef.current !== uid) {
          hydratedSettingsForUserRef.current = uid;
          if (loadedSettings.theme_mode === 'light' || loadedSettings.theme_mode === 'dark' || loadedSettings.theme_mode === 'system') {
            setTheme(loadedSettings.theme_mode);
          }
          if (loadedSettings.language === 'en' || loadedSettings.language === 'fa') {
            setLang(loadedSettings.language);
          }
        }
      }
      if (roleRes?.error) {
        setRole('member');
      } else {
        setRole((roleRes?.data?.role as AppRole) ?? 'member');
      }

      const { deviceName, osName, browserName } = detectDeviceInfo();
      const nowIso = new Date().toISOString();

      const deviceWrite = deviceRes.data
        ? supabase
            .from('user_devices')
            .update({
              device_name: deviceName,
              os_name: osName,
              browser_name: browserName,
              last_active_at: nowIso,
            })
            .eq('id', deviceRes.data.id)
        : supabase.from('user_devices').insert({
            user_id: uid,
            device_fingerprint: deviceFingerprint,
            device_name: deviceName,
            os_name: osName,
            browser_name: browserName,
            last_active_at: nowIso,
            is_revoked: false,
          });

      await Promise.all([
        deviceWrite,
        supabase
          .from('profiles')
          .update({ is_online: true, last_seen_at: nowIso })
          .eq('id', uid),
      ]);
    },
    [deviceFingerprint, setLang, setTheme],
  );

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const effectiveSession = data.session ?? DEFAULT_GUEST_SESSION;
      setSession(effectiveSession);
      await loadAccountData(effectiveSession);
      if (mounted) setLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      const effectiveSession = nextSession ?? DEFAULT_GUEST_SESSION;
      setSession(effectiveSession);
      await loadAccountData(effectiveSession);
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadAccountData]);

  // Keep online presence accurate across browser visibility/focus changes
  useEffect(() => {
    if (!supabase || !session?.user) return;
    const uid = session.user.id;
    const client = supabase;

    const updatePresence = (online: boolean) => {
      void client
        .from('profiles')
        .update({ is_online: online, last_seen_at: new Date().toISOString() })
        .eq('id', uid);
    };

    const handleVisibility = () => {
      updatePresence(document.visibilityState === 'visible');
    };

    const handlePageHide = () => {
      updatePresence(false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        updatePresence(true);
      }
    }, 60_000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.clearInterval(heartbeat);
    };
  }, [session?.user]);

  const refreshProfile = useCallback(async () => {
    await loadAccountData(session);
  }, [loadAccountData, session]);

  const loginWithUsername = async (username: string, password: string) => {
    if (!supabase) throw new Error('Supabase environment variables are not configured.');
    const data = await callAuthEdgeFunction({ action: 'login', username, password });
    if (!data?.session?.access_token || !data?.session?.refresh_token) {
      throw new Error('Server did not return a valid session.');
    }
    const { data: setData, error } = await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (error) throw error;
    setSession(setData.session);
    await loadAccountData(setData.session);
  };

  const registerWithUsername = async (
    payload: RegisterPayload,
  ): Promise<{ avatarUploadWarning?: string }> => {
    if (!supabase) throw new Error('Supabase environment variables are not configured.');
    const data = await callAuthEdgeFunction({
      action: 'register',
      username: payload.username,
      password: payload.password,
      displayName: payload.displayName ?? '',
      birthday: payload.birthday || null,
      bio: payload.bio ?? '',
    });
    if (!data?.session?.access_token || !data?.session?.refresh_token) {
      throw new Error('Registration succeeded, but session initialization failed.');
    }
    const { data: setData, error } = await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (error) throw error;

    let avatarUploadWarning: string | undefined;
    if (payload.avatarFile && setData.session?.user) {
      const validation = validateMediaFile(payload.avatarFile, 'image');
      if (!validation.valid) {
        avatarUploadWarning = validation.error ?? 'Invalid avatar image.';
      } else {
        const rawExt = payload.avatarFile.name.split('.').pop() ?? '';
        const ext = rawExt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'png';
        const path = `${setData.session.user.id}/avatar-${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from('avatars')
          .upload(path, payload.avatarFile, { upsert: true, contentType: payload.avatarFile.type || undefined });
        if (uploadErr) {
          avatarUploadWarning = uploadErr.message;
        } else {
          const { error: profileUpdErr } = await supabase
            .from('profiles')
            .update({ avatar_url: path })
            .eq('id', setData.session.user.id);
          if (profileUpdErr) {
            await deletePrivateMedia('avatars', path);
            avatarUploadWarning = profileUpdErr.message;
          }
        }
      }
    }

    setSession(setData.session);
    await loadAccountData(setData.session);
    return { avatarUploadWarning };
  };

  const refreshProfilePhotos = useCallback(async () => {
    if (!session?.user) {
      setProfilePhotos([]);
      return;
    }
    const items = await listProfileGallery(session.user.id);
    setProfilePhotos(items);
  }, [session?.user]);

  const logout = async () => {
    if (!supabase) return;
    if (session?.user) {
      await Promise.all([
        supabase
          .from('profiles')
          .update({ is_online: false, last_seen_at: new Date().toISOString() })
          .eq('id', session.user.id),
        unregisterNativeFcmPush(session.user.id).catch(() => {}),
      ]);
    }
    await supabase.auth.signOut();
    clearSignedUrlCache();
    syncSignedUrlCacheUser(null);
    hydratedSettingsForUserRef.current = null;
    setSession(null);
    setProfile(null);
    setProfilePhotos([]);
    setSettings(null);
    setRole('member');
  };

  const changeUsername = async (newUsername: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.rpc('change_my_username', {
      p_new_username: newUsername,
    });
    if (error) throw error;
    await refreshProfile();
  };

  const updateProfile = async (patch: Partial<Profile>) => {
    if (!supabase || !session?.user) throw new Error('Not authenticated.');
    const { error } = await supabase
      .from('profiles')
      .update(patch)
      .eq('id', session.user.id);
    if (error) throw error;
    await refreshProfile();
  };

  const addProfilePhoto = async (file: File, setAsPrimary = true): Promise<string> => {
    if (!supabase || !session?.user) throw new Error('Not authenticated.');
    const validation = validateMediaFile(file, 'image');
    if (!validation.valid) {
      throw new Error(validation.error ?? 'Unsupported image file.');
    }
    const rawExt = file.name.split('.').pop() ?? '';
    const ext = rawExt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'png';
    const rand = Math.random().toString(36).slice(2, 7);
    const path = `${session.user.id}/avatar-${Date.now()}-${rand}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from('avatars')
      .upload(path, file, { upsert: false, contentType: file.type || undefined });
    if (uploadErr) throw uploadErr;

    if (setAsPrimary) {
      try {
        await updateProfile({ avatar_url: path });
      } catch (err) {
        await deletePrivateMedia('avatars', path);
        throw err;
      }
    } else {
      await refreshProfilePhotos();
    }
    const signedUrl = await resolvePrivateMediaUrl('avatars', path);
    return signedUrl ?? path;
  };

  const setPrimaryProfilePhoto = async (pathOrUrl: string): Promise<void> => {
    await updateProfile({ avatar_url: pathOrUrl });
  };

  const deleteProfilePhoto = async (pathOrUrl: string): Promise<void> => {
    if (!supabase || !session?.user) throw new Error('Not authenticated.');
    await deletePrivateMedia('avatars', pathOrUrl);
    const updatedGallery = await listProfileGallery(session.user.id);
    setProfilePhotos(updatedGallery);
    const { data: rawProf } = await supabase
      .from('profiles')
      .select('avatar_url')
      .eq('id', session.user.id)
      .maybeSingle();
    if (rawProf?.avatar_url === pathOrUrl) {
      await updateProfile({ avatar_url: updatedGallery[0]?.path ?? null });
    }
  };

  const uploadProfileImage = async (file: File, bucket: 'avatars' | 'covers') => {
    if (bucket === 'avatars') {
      return addProfilePhoto(file, true);
    }
    if (!supabase || !session?.user) throw new Error('Not authenticated.');
    const validation = validateMediaFile(file, 'image');
    if (!validation.valid) {
      throw new Error(validation.error ?? 'Unsupported image file.');
    }
    const rawExt = file.name.split('.').pop() ?? '';
    const ext = rawExt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'png';
    const path = `${session.user.id}/${bucket}-${Date.now()}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from(bucket)
      .upload(path, file, { upsert: true, contentType: file.type || undefined });
    if (uploadErr) throw uploadErr;
    try {
      await updateProfile({ cover_url: path });
    } catch (err) {
      await deletePrivateMedia(bucket, path);
      throw err;
    }
    const signedUrl = await resolvePrivateMediaUrl(bucket, path);
    return signedUrl ?? path;
  };

  const updateSettings = async (patch: Partial<UserSettings>) => {
    if (!supabase || !session?.user) throw new Error('Not authenticated.');
    setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    const { error } = await supabase
      .from('user_settings')
      .update(patch)
      .eq('user_id', session.user.id);
    if (error) {
      await refreshProfile().catch(() => {});
      throw error;
    }
    await refreshProfile();
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!session?.access_token) throw new Error('Not authenticated.');
    await callAuthEdgeFunction(
      { action: 'change-password', currentPassword, newPassword },
      session.access_token,
    );
  };

  const ownerResetUserPassword = async (targetUserId: string, temporaryPassword: string) => {
    if (!session?.access_token) throw new Error('Not authenticated.');
    await callAuthEdgeFunction(
      { action: 'owner-reset-password', targetUserId, temporaryPassword },
      session.access_token,
    );
  };

  const deleteAccount = async (currentPassword: string) => {
    if (!session?.access_token) throw new Error('Not authenticated.');
    await callAuthEdgeFunction(
      { action: 'delete-account', currentPassword },
      session.access_token,
    );
    if (supabase) await supabase.auth.signOut();
    clearSignedUrlCache();
    syncSignedUrlCacheUser(null);
    hydratedSettingsForUserRef.current = null;
    setSession(null);
    setProfile(null);
    setProfilePhotos([]);
    setSettings(null);
    setRole('member');
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        profilePhotos,
        settings,
        role,
        loading,
        isConfigured: isSupabaseConfigured,
        deviceFingerprint,
        loginWithUsername,
        registerWithUsername,
        logout,
        refreshProfile,
        refreshProfilePhotos,
        changeUsername,
        updateProfile,
        uploadProfileImage,
        addProfilePhoto,
        setPrimaryProfilePhoto,
        deleteProfilePhoto,
        updateSettings,
        changePassword,
        ownerResetUserPassword,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
