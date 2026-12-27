import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchNotifications,
  getDeviceNotificationPermission,
  isNotificationCategoryEnabled,
  isWithinDndWindow,
  markAllNotificationsRead,
  markNotificationRead,
  sendTestDeviceNotification,
  subscribeToNotifications,
  syncBirthdayNotifications,
  triggerBrowserNotificationIfAllowed,
  updateAppBadgeCount,
} from '../lib/notifications';
import {
  ensurePushServiceWorkerRegistration,
  getExistingPushSubscription,
  isWebPushSupported,
  resolveVapidPublicKey,
  savePushSubscriptionToSupabase,
  subscribeDeviceToWebPush,
  triggerServerWebPushTest,
  unsubscribeDeviceFromWebPush,
} from '../lib/push';
import {
  attachNativePushTapListener,
  getNativeNotificationPermission,
  getStoredNativeFcmToken,
  isNativePushPlatform,
  registerNativeFcmPush,
  saveNativeFcmTokenToSupabase,
  unregisterNativeFcmPush,
} from '../lib/nativePush';
import { loadExtendedSettingsPrefs } from '../lib/settingsPrefs';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';
import { useToast } from './ToastContext';
import type { NotificationRecord } from '../types/database';

interface NotificationContextValue {
  items: NotificationRecord[];
  unreadCount: number;
  loading: boolean;
  permission: NotificationPermission | 'unsupported';
  pushSupported: boolean;
  pushSubscribed: boolean;
  pushBusy: boolean;
  vapidConfigured: boolean;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  refreshNotifications: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  requestPermission: () => Promise<NotificationPermission | 'unsupported'>;
  subscribeWebPush: () => Promise<boolean>;
  unsubscribeWebPush: () => Promise<boolean>;
  sendTestAlert: () => Promise<boolean>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session, profile, settings } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();

  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getDeviceNotificationPermission(),
  );
  const [isNativePush] = useState<boolean>(() => isNativePushPlatform());
  const [pushSupported] = useState<boolean>(() => isNativePushPlatform() || isWebPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [vapidConfigured, setVapidConfigured] = useState(false);

  const syncedBirthdaysForRef = useRef<string | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const accessToken = session?.access_token ?? null;

  const unreadCount = useMemo(() => items.filter((n) => !n.is_read).length, [items]);

  // Keep OS app badge synced with unread notifications count
  useEffect(() => {
    updateAppBadgeCount(unreadCount);
  }, [unreadCount]);

  // Keep browser Notification permission synced when returning to tab
  useEffect(() => {
    const syncPerm = () => setPermission(getDeviceNotificationPermission());
    window.addEventListener('focus', syncPerm);
    document.addEventListener('visibilitychange', syncPerm);
    return () => {
      window.removeEventListener('focus', syncPerm);
      document.removeEventListener('visibilitychange', syncPerm);
    };
  }, []);

  // Register Service Worker (Web) or FCM listeners (Native Android APK) & sync subscription on login
  useEffect(() => {
    if (isNativePush) {
      let cancelled = false;
      let detachTap: (() => void) | null = null;

      void (async () => {
        detachTap = await attachNativePushTapListener();
        const nativePerm = await getNativeNotificationPermission();
        const existingToken = getStoredNativeFcmToken();
        if (cancelled) return;
        setPermission(nativePerm);
        setVapidConfigured(true);
        setPushSubscribed(Boolean(existingToken && nativePerm === 'granted'));

        if (profile?.id && existingToken && nativePerm === 'granted') {
          void saveNativeFcmTokenToSupabase(profile.id, existingToken);
        }
      })();

      return () => {
        cancelled = true;
        detachTap?.();
      };
    }

    if (!pushSupported) return;
    let cancelled = false;

    void (async () => {
      await ensurePushServiceWorkerRegistration();
      const [existingSub, vapidKey] = await Promise.all([
        getExistingPushSubscription(),
        resolveVapidPublicKey(accessToken),
      ]);
      if (cancelled) return;

      setVapidConfigured(Boolean(vapidKey));
      setPushSubscribed(Boolean(existingSub));

      // Keep Supabase push_subscriptions synced if user already granted & subscribed this device
      if (existingSub && profile?.id) {
        void savePushSubscriptionToSupabase(profile.id, existingSub);
      }
    })();

    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string } | null;
      if (data?.type === 'semen:push-subscription-changed' && profile?.id) {
        void subscribeDeviceToWebPush({
          userId: profile.id,
          accessToken,
        }).then((res) => {
          if (!cancelled) {
            setPushSubscribed(res.status === 'subscribed');
          }
        });
      }
    };

    navigator.serviceWorker?.addEventListener('message', onSwMessage);
    return () => {
      cancelled = true;
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, [accessToken, isNativePush, profile?.id, pushSupported]);

  const refreshNotifications = useCallback(async () => {
    if (!profile) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      if (syncedBirthdaysForRef.current !== profile.id) {
        syncedBirthdaysForRef.current = profile.id;
        await syncBirthdayNotifications().catch(() => 0);
      }
      const list = await fetchNotifications(profile.id);
      setItems(list);
    } catch {
      // Ignore transient fetch errors
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    if (!profile) {
      setItems([]);
      setDrawerOpen(false);
      syncedBirthdaysForRef.current = null;
      return;
    }
    void refreshNotifications();
  }, [profile, refreshNotifications]);

  // Global Supabase Realtime subscription for public.notifications (active across ALL routes)
  useEffect(() => {
    if (!profile) return;

    const unsubscribe = subscribeToNotifications(
      profile.id,
      (incoming) => {
        setItems((prev) => [incoming, ...prev.filter((i) => i.id !== incoming.id)].slice(0, 50));

        const currentSettings = settingsRef.current;
        const extPrefs = loadExtendedSettingsPrefs(profile.id).notifications;

        // Avoid double-notifying if user is already viewing the exact active thread in foreground
        const currentLocation =
          typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '';
        const isViewingSameTarget =
          typeof document !== 'undefined' &&
          document.visibilityState === 'visible' &&
          Boolean(incoming.link_path) &&
          currentLocation === incoming.link_path;

        if (!isViewingSameTarget) {
          triggerBrowserNotificationIfAllowed(incoming, currentSettings, extPrefs);

          // In-app banner preview when foreground and allowed
          if (
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible' &&
            extPrefs.in_app_preview &&
            !isWithinDndWindow(currentSettings) &&
            isNotificationCategoryEnabled(incoming.category, currentSettings)
          ) {
            const showBody =
              (currentSettings?.lockscreen_preview ?? true) && !extPrefs.show_sender_only;
            const summary =
              showBody && incoming.body
                ? `${incoming.title}: ${incoming.body}`
                : incoming.title || 'SEMEN';
            showToast(summary, 'info');
          }
        }
      },
      (updated) => {
        setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      },
    );

    return unsubscribe;
  }, [profile, showToast]);

  const markRead = useCallback(async (id: string) => {
    await markNotificationRead(id);
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, is_read: true } : x)));
  }, []);

  const markAllRead = useCallback(async () => {
    if (!profile) return;
    await markAllNotificationsRead(profile.id);
    setItems((prev) => prev.map((x) => ({ ...x, is_read: true })));
  }, [profile]);

  const subscribeWebPush = useCallback(async (): Promise<boolean> => {
    setPushBusy(true);
    try {
      if (isNativePush) {
        const nativeRes = await registerNativeFcmPush(profile?.id ?? null);
        setPermission(await getNativeNotificationPermission());
        if (nativeRes.status === 'subscribed') {
          setPushSubscribed(true);
          setVapidConfigured(true);
          showToast(t.notifications.pushSubscribedSuccess, 'success');
          return true;
        }
        if (nativeRes.status === 'permission_denied') {
          showToast(t.notifications.browserAlertsDenied, 'error');
          return false;
        }
        if (nativeRes.status === 'unsupported') {
          showToast(t.notifications.browserAlertsUnsupported, 'error');
          return false;
        }
        showToast(nativeRes.message || t.notifications.pushSubscribeFailed, 'error');
        return false;
      }

      const result = await subscribeDeviceToWebPush({
        userId: profile?.id ?? null,
        accessToken,
      });
      setPermission(getDeviceNotificationPermission());

      if (result.status === 'subscribed') {
        setPushSubscribed(true);
        setVapidConfigured(true);
        showToast(t.notifications.pushSubscribedSuccess, 'success');
        return true;
      }
      if (result.status === 'permission_denied') {
        showToast(t.notifications.browserAlertsDenied, 'error');
        return false;
      }
      if (result.status === 'unsupported') {
        showToast(t.notifications.browserAlertsUnsupported, 'error');
        return false;
      }
      if (result.status === 'vapid_unconfigured') {
        setVapidConfigured(false);
        showToast(t.notifications.pushVapidMissingHint, 'info');
        return false;
      }
      showToast(t.notifications.pushSubscribeFailed, 'error');
      return false;
    } finally {
      setPushBusy(false);
    }
  }, [
    accessToken,
    isNativePush,
    profile?.id,
    showToast,
    t.notifications.browserAlertsDenied,
    t.notifications.browserAlertsUnsupported,
    t.notifications.pushSubscribeFailed,
    t.notifications.pushSubscribedSuccess,
    t.notifications.pushVapidMissingHint,
  ]);

  const unsubscribeWebPush = useCallback(async (): Promise<boolean> => {
    setPushBusy(true);
    try {
      if (isNativePush) {
        await unregisterNativeFcmPush(profile?.id ?? null);
      } else {
        await unsubscribeDeviceFromWebPush(profile?.id ?? null);
      }
      setPushSubscribed(false);
      showToast(t.notifications.pushUnsubscribedSuccess, 'info');
      return true;
    } finally {
      setPushBusy(false);
    }
  }, [isNativePush, profile?.id, showToast, t.notifications.pushUnsubscribedSuccess]);

  const requestPermission = useCallback(async (): Promise<NotificationPermission | 'unsupported'> => {
    if (isNativePush) {
      const nativeRes = await registerNativeFcmPush(profile?.id ?? null);
      const nextPerm = await getNativeNotificationPermission();
      setPermission(nextPerm);
      if (nativeRes.status === 'subscribed') {
        setPushSubscribed(true);
        setVapidConfigured(true);
        showToast(t.notifications.browserAlertsGranted, 'success');
      } else if (nativeRes.status === 'permission_denied') {
        showToast(t.notifications.browserAlertsDenied, 'error');
      }
      return nextPerm;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported');
      showToast(t.notifications.browserAlertsUnsupported, 'error');
      return 'unsupported';
    }
    const perm = await window.Notification.requestPermission();
    setPermission(perm);
    if (perm === 'granted') {
      showToast(t.notifications.browserAlertsGranted, 'success');
      // Automatically subscribe via PushManager to Supabase when VAPID is configured
      if (pushSupported && profile?.id) {
        const pushRes = await subscribeDeviceToWebPush({
          userId: profile.id,
          accessToken,
        });
        if (pushRes.status === 'subscribed') {
          setPushSubscribed(true);
          setVapidConfigured(true);
        }
      }
      const extPrefs = loadExtendedSettingsPrefs(profile?.id ?? null).notifications;
      void sendTestDeviceNotification({
        title: t.notifications.testAlertTitle,
        body: t.notifications.testAlertBody,
        soundName: settingsRef.current?.notification_sound,
        vibrationMode: extPrefs.vibration_mode,
      });
    } else if (perm === 'denied') {
      showToast(t.notifications.browserAlertsDenied, 'error');
    }
    return perm;
  }, [
    accessToken,
    isNativePush,
    profile?.id,
    pushSupported,
    showToast,
    t.notifications.browserAlertsDenied,
    t.notifications.browserAlertsGranted,
    t.notifications.browserAlertsUnsupported,
    t.notifications.testAlertBody,
    t.notifications.testAlertTitle,
  ]);

  const sendTestAlert = useCallback(async (): Promise<boolean> => {
    if (isNativePush) {
      if (pushSubscribed && accessToken) {
        const serverRes = await triggerServerWebPushTest({
          accessToken,
          title: t.notifications.testAlertTitle,
          body: t.notifications.testAlertBody,
        });
        if (serverRes.ok) {
          showToast(t.notifications.testAlertSent, 'success');
          return true;
        }
      }
      const nextPerm = await requestPermission();
      return nextPerm === 'granted';
    }

    let currentPerm = getDeviceNotificationPermission();
    if (currentPerm === 'default') {
      currentPerm = await requestPermission();
      return currentPerm === 'granted';
    }
    if (currentPerm === 'unsupported') {
      showToast(t.notifications.browserAlertsUnsupported, 'error');
      return false;
    }
    if (currentPerm === 'denied') {
      showToast(t.notifications.browserAlertsDenied, 'error');
      return false;
    }

    // Prefer end-to-end Supabase Web Push test when this device is subscribed
    if (pushSubscribed && accessToken) {
      const serverRes = await triggerServerWebPushTest({
        accessToken,
        title: t.notifications.testAlertTitle,
        body: t.notifications.testAlertBody,
      });
      if (serverRes.ok) {
        showToast(t.notifications.testAlertSent, 'success');
        return true;
      }
    }

    // Fallback to local Service Worker notification test
    const extPrefs = loadExtendedSettingsPrefs(profile?.id ?? null).notifications;
    const ok = await sendTestDeviceNotification({
      title: t.notifications.testAlertTitle,
      body: t.notifications.testAlertBody,
      soundName: settingsRef.current?.notification_sound,
      vibrationMode: extPrefs.vibration_mode,
    });
    if (ok) {
      showToast(t.notifications.testAlertSent, 'success');
    } else {
      showToast(t.notifications.browserAlertsDenied, 'error');
    }
    return ok;
  }, [
    accessToken,
    isNativePush,
    profile?.id,
    pushSubscribed,
    requestPermission,
    showToast,
    t.notifications.browserAlertsDenied,
    t.notifications.browserAlertsUnsupported,
    t.notifications.testAlertBody,
    t.notifications.testAlertSent,
    t.notifications.testAlertTitle,
  ]);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const value = useMemo<NotificationContextValue>(
    () => ({
      items,
      unreadCount,
      loading,
      permission,
      pushSupported,
      pushSubscribed,
      pushBusy,
      vapidConfigured,
      drawerOpen,
      openDrawer,
      closeDrawer,
      refreshNotifications,
      markRead,
      markAllRead,
      requestPermission,
      subscribeWebPush,
      unsubscribeWebPush,
      sendTestAlert,
    }),
    [
      closeDrawer,
      drawerOpen,
      items,
      loading,
      markAllRead,
      markRead,
      openDrawer,
      permission,
      pushBusy,
      pushSubscribed,
      pushSupported,
      refreshNotifications,
      requestPermission,
      sendTestAlert,
      subscribeWebPush,
      unreadCount,
      unsubscribeWebPush,
      vapidConfigured,
    ],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotifications = (): NotificationContextValue => {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
};
