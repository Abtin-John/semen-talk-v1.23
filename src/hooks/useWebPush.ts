import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import {
  getDeviceNotificationPermission,
  getVibrationPattern,
  isWithinDndWindow,
  playNotificationSound,
  shouldDeduplicateDeviceAlert,
  showDeviceNotification,
  triggerDeviceVibration,
} from '../lib/notifications';
import { loadExtendedSettingsPrefs } from '../lib/settingsPrefs';
import { useAuth } from '../contexts/AuthContext';
import type { ChatMessage, PartyProposal } from '../types/database';

export interface WebPushNotificationPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
}

export interface UseWebPushOptions {
  /** Override enablement (defaults to true when signed in). */
  enabled?: boolean;
}

export interface UseWebPushResult {
  permission: NotificationPermission | 'unsupported';
  isSupported: boolean;
  isBackground: boolean;
  isListening: boolean;
  lastNotificationAt: number | null;
  requestPermission: () => Promise<NotificationPermission | 'unsupported'>;
}

interface DirectConversationMeta {
  isParticipant: boolean;
  isMuted: boolean;
}

/**
 * Returns true when the browser tab is hidden, minimized, or does not currently have window focus.
 */
export function isAppInBackground(
  doc: Pick<Document, 'visibilityState' | 'hasFocus'> | null = typeof document !== 'undefined'
    ? document
    : null,
): boolean {
  if (!doc) return false;
  if (doc.visibilityState === 'hidden') return true;
  try {
    return typeof doc.hasFocus === 'function' ? !doc.hasFocus() : false;
  } catch {
    return false;
  }
}

/**
 * Formats an incoming direct message into a native browser notification payload.
 */
export function formatDirectMessagePushPayload(
  message: Pick<ChatMessage, 'id' | 'conversation_id' | 'type' | 'body'>,
  senderLabel: string,
  showPreview: boolean,
): WebPushNotificationPayload {
  const cleanBody =
    message.type === 'text'
      ? (message.body || '').replace(/\s+/g, ' ').trim().slice(0, 140)
      : `[${message.type}]`;

  return {
    title: senderLabel.trim() || 'SEMEN',
    body: showPreview ? cleanBody : '',
    tag: `dm:${message.id}`,
    url: message.conversation_id ? `/app/chats?c=${message.conversation_id}` : '/app/chats',
  };
}

/**
 * Formats an incoming party proposal/invite into a native browser notification payload.
 */
export function formatPartyInvitePushPayload(
  party: Pick<PartyProposal, 'id' | 'name' | 'party_date' | 'location'>,
  showPreview: boolean,
): WebPushNotificationPayload {
  const detail = [party.party_date, party.location].filter(Boolean).join(' · ').slice(0, 140);
  return {
    title: party.name?.trim() || 'SEMEN Party',
    body: showPreview ? detail : '',
    tag: `party-invite:${party.id}`,
    url: `/app/party?p=${party.id}`,
  };
}

/**
 * Listens directly to Supabase Realtime `INSERT` events on `public.messages` (direct chats)
 * and `public.party_proposals` (party invites) and triggers native browser notifications via
 * the Notification / Service Worker API whenever the app is in the background.
 */
export function useWebPush(options: UseWebPushOptions = {}): UseWebPushResult {
  const { enabled = true } = options;
  const { profile, settings } = useAuth();
  const userId = profile?.id ?? null;

  const isSupported = typeof window !== 'undefined' && 'Notification' in window;

  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getDeviceNotificationPermission(),
  );
  const [isBackground, setIsBackground] = useState<boolean>(() => isAppInBackground());
  const [isListening, setIsListening] = useState(false);
  const [lastNotificationAt, setLastNotificationAt] = useState<number | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const convMetaCacheRef = useRef<Map<string, DirectConversationMeta>>(new Map());
  const senderLabelCacheRef = useRef<Map<string, string>>(new Map());

  // Track background/foreground status & browser permission changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const updateState = () => {
      setIsBackground(isAppInBackground(document));
      setPermission(getDeviceNotificationPermission());
    };

    window.addEventListener('focus', updateState);
    window.addEventListener('blur', updateState);
    document.addEventListener('visibilitychange', updateState);
    return () => {
      window.removeEventListener('focus', updateState);
      window.removeEventListener('blur', updateState);
      document.removeEventListener('visibilitychange', updateState);
    };
  }, []);

  const requestPermission = useCallback(async (): Promise<NotificationPermission | 'unsupported'> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported');
      return 'unsupported';
    }
    const next = await window.Notification.requestPermission();
    setPermission(next);
    return next;
  }, []);

  // Preload the current user's direct conversation memberships for fast Realtime filtering
  useEffect(() => {
    convMetaCacheRef.current.clear();
    if (!enabled || !supabase || !userId) return;

    let cancelled = false;
    void supabase
      .from('conversation_participants')
      .select('conversation_id, is_muted')
      .eq('user_id', userId)
      .then(({ data }) => {
        if (cancelled || !data) return;
        for (const row of data) {
          convMetaCacheRef.current.set(String(row.conversation_id), {
            isParticipant: true,
            isMuted: Boolean(row.is_muted),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, userId]);

  useEffect(() => {
    if (!enabled || !supabase || !userId) {
      setIsListening(false);
      return;
    }

    const client = supabase;
    let active = true;

    const resolveDirectConversationMeta = async (
      conversationId: string,
    ): Promise<DirectConversationMeta> => {
      const cached = convMetaCacheRef.current.get(conversationId);
      if (cached) return cached;

      const { data } = await client
        .from('conversation_participants')
        .select('conversation_id, is_muted')
        .eq('conversation_id', conversationId)
        .eq('user_id', userId)
        .maybeSingle();

      const meta: DirectConversationMeta = {
        isParticipant: Boolean(data),
        isMuted: Boolean(data?.is_muted),
      };
      convMetaCacheRef.current.set(conversationId, meta);
      return meta;
    };

    const resolveSenderLabel = async (senderId: string): Promise<string> => {
      const cached = senderLabelCacheRef.current.get(senderId);
      if (cached) return cached;

      const { data } = await client
        .from('profiles')
        .select('username, display_name')
        .eq('id', senderId)
        .maybeSingle();

      const label = data?.username
        ? `@${data.username}`
        : data?.display_name?.trim() || 'SEMEN';
      senderLabelCacheRef.current.set(senderId, label);
      return label;
    };

    const dispatchBackgroundAlert = async (
      payload: WebPushNotificationPayload,
      dedupKey: string,
    ) => {
      if (!active) return;
      if (!isAppInBackground()) return;
      if (getDeviceNotificationPermission() !== 'granted') return;

      const currentSettings = settingsRef.current;
      if (isWithinDndWindow(currentSettings)) return;
      if (shouldDeduplicateDeviceAlert(dedupKey)) return;

      const extPrefs = loadExtendedSettingsPrefs(userId).notifications;
      const isSilent = (currentSettings?.notification_sound ?? 'chime').toLowerCase() === 'none';
      const vibPattern =
        extPrefs.vibration_mode === 'off' ? undefined : getVibrationPattern(extPrefs.vibration_mode);

      if (!isSilent) {
        playNotificationSound(currentSettings?.notification_sound);
      }
      if (vibPattern) {
        triggerDeviceVibration(extPrefs.vibration_mode);
      }

      const shown = await showDeviceNotification({
        title: payload.title,
        body: payload.body,
        tag: payload.tag,
        url: payload.url,
        silent: isSilent,
        vibrate: vibPattern,
      });

      if (shown && active) {
        setLastNotificationAt(Date.now());
      }
    };

    const channel: RealtimeChannel = client
      .channel(`web-push-realtime:${userId}`)
      // 1. Incoming Direct Messages (`public.messages` INSERT)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const msg = payload.new as ChatMessage | null;
          if (!msg || !msg.conversation_id) return;
          if (msg.sender_id === userId || msg.deleted_for_all || msg.is_silent) return;
          if (!isAppInBackground()) return;

          const currentSettings = settingsRef.current;
          if (currentSettings && !currentSettings.notify_private) return;

          void (async () => {
            const meta = await resolveDirectConversationMeta(msg.conversation_id!);
            if (!meta.isParticipant || meta.isMuted) return;

            const extPrefs = loadExtendedSettingsPrefs(userId).notifications;
            const showPreview =
              (currentSettings?.lockscreen_preview ?? true) && !extPrefs.show_sender_only;
            const senderLabel = await resolveSenderLabel(msg.sender_id);
            const formatted = formatDirectMessagePushPayload(msg, senderLabel, showPreview);

            await dispatchBackgroundAlert(formatted, `dm-conv:${msg.conversation_id}`);
          })();
        },
      )
      // Keep direct conversation mute/membership cache fresh
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_participants',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = (payload.new ?? payload.old) as {
            conversation_id?: string;
            is_muted?: boolean;
          } | null;
          if (!row?.conversation_id) return;
          if (payload.eventType === 'DELETE') {
            convMetaCacheRef.current.delete(row.conversation_id);
          } else {
            convMetaCacheRef.current.set(row.conversation_id, {
              isParticipant: true,
              isMuted: Boolean(row.is_muted),
            });
          }
        },
      )
      // 2. Incoming Party Invites (`public.party_proposals` INSERT)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'party_proposals' },
        (payload) => {
          const party = payload.new as PartyProposal | null;
          if (!party || party.creator_id === userId) return;
          if (!isAppInBackground()) return;

          const currentSettings = settingsRef.current;
          if (currentSettings && !currentSettings.notify_parties) return;

          const extPrefs = loadExtendedSettingsPrefs(userId).notifications;
          const showPreview =
            (currentSettings?.lockscreen_preview ?? true) && !extPrefs.show_sender_only;
          const formatted = formatPartyInvitePushPayload(party, showPreview);

          void dispatchBackgroundAlert(formatted, `party-invite:${party.id}`);
        },
      )
      .subscribe((status) => {
        if (!active) return;
        setIsListening(status === 'SUBSCRIBED');
      });

    return () => {
      active = false;
      setIsListening(false);
      void client.removeChannel(channel);
    };
  }, [enabled, userId]);

  return {
    permission,
    isSupported,
    isBackground,
    isListening,
    lastNotificationAt,
    requestPermission,
  };
}
