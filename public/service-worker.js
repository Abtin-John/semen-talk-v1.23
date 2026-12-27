// SEMEN — Service Worker for Web Push Notifications & Click Navigation
// Handles incoming PushManager push payloads, notification click deep-linking,
// and push subscription rotation while keeping all routing strictly same-origin.

const DEFAULT_NOTIFICATION_ICON = '/pwa-192x192.png';
const DEFAULT_NOTIFICATION_BADGE = '/pwa-192x192.png';
const DEFAULT_TARGET_PATH = '/app/chats';

function sanitizeNotificationPath(rawUrl) {
  if (typeof rawUrl !== 'string') return DEFAULT_TARGET_PATH;
  const trimmed = rawUrl.trim();
  // Require a single leading slash and block protocol-relative URLs (//evil.com)
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return DEFAULT_TARGET_PATH;
  }
  return trimmed;
}

function parsePushPayload(event) {
  const fallback = {
    title: 'SEMEN',
    body: 'You have a new notification.',
    url: DEFAULT_TARGET_PATH,
    tag: undefined,
    icon: DEFAULT_NOTIFICATION_ICON,
    badge: DEFAULT_NOTIFICATION_BADGE,
    requireInteraction: false,
    renotify: false,
    silent: false,
    vibrate: [140, 60, 140],
    unreadCount: undefined,
  };

  if (!event.data) return fallback;

  try {
    const parsed = event.data.json();
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.slice(0, 120) : fallback.title,
      body: typeof parsed.body === 'string' ? parsed.body.slice(0, 240) : '',
      url: sanitizeNotificationPath(parsed.url || parsed.link_path),
      tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag.slice(0, 80) : undefined,
      icon:
        typeof parsed.icon === 'string' && parsed.icon.startsWith('/')
          ? parsed.icon
          : DEFAULT_NOTIFICATION_ICON,
      badge:
        typeof parsed.badge === 'string' && parsed.badge.startsWith('/')
          ? parsed.badge
          : DEFAULT_NOTIFICATION_BADGE,
      requireInteraction: Boolean(parsed.requireInteraction),
      renotify: Boolean(parsed.renotify),
      silent: Boolean(parsed.silent),
      vibrate: Array.isArray(parsed.vibrate) ? parsed.vibrate : fallback.vibrate,
      unreadCount: typeof parsed.unreadCount === 'number' ? parsed.unreadCount : undefined,
    };
  } catch {
    try {
      const text = event.data.text();
      return {
        ...fallback,
        body: typeof text === 'string' ? text.slice(0, 240) : fallback.body,
      };
    } catch {
      return fallback;
    }
  }
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  const payload = parsePushPayload(event);

  const notificationOptions = {
    body: payload.body,
    icon: payload.icon,
    badge: payload.badge,
    tag: payload.tag,
    requireInteraction: payload.requireInteraction,
    renotify: payload.renotify,
    silent: payload.silent,
    data: {
      url: payload.url,
    },
  };

  if (!payload.silent && Array.isArray(payload.vibrate) && payload.vibrate.length > 0) {
    notificationOptions.vibrate = payload.vibrate;
  }

  event.waitUntil(
    (async () => {
      if (
        typeof payload.unreadCount === 'number' &&
        self.navigator &&
        typeof self.navigator.setAppBadge === 'function'
      ) {
        try {
          if (payload.unreadCount > 0) {
            await self.navigator.setAppBadge(payload.unreadCount);
          } else if (typeof self.navigator.clearAppBadge === 'function') {
            await self.navigator.clearAppBadge();
          }
        } catch {
          // Ignore badge API errors in unsupported environments
        }
      }

      await self.registration.showNotification(payload.title, notificationOptions);

      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin)) {
          try {
            client.postMessage({
              type: 'semen:push-received',
              payload: {
                title: payload.title,
                body: payload.body,
                url: payload.url,
                tag: payload.tag,
              },
            });
          } catch {
            // Ignore postMessage errors
          }
        }
      }
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl =
    event.notification &&
    event.notification.data &&
    typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : DEFAULT_TARGET_PATH;

  const safePath = sanitizeNotificationPath(rawUrl);
  const targetUrl = new URL(safePath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin)) {
            if ('focus' in client) {
              client.focus();
            }
            try {
              client.postMessage({
                type: 'semen:navigate-notification',
                path: safePath,
              });
            } catch {
              // Fallback if postMessage fails
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      }),
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin)) {
          try {
            client.postMessage({
              type: 'semen:push-subscription-changed',
            });
          } catch {
            // Ignore postMessage errors
          }
        }
      }
    })(),
  );
});
