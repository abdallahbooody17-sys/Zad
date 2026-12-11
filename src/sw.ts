import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';

interface PrecacheManifestEntry {
  url: string;
  revision: string | null;
}

interface SWNotificationOptions {
  body?: string;
  icon?: string;
  badge?: string;
  tag?: string;
  dir?: 'auto' | 'ltr' | 'rtl';
  lang?: string;
  renotify?: boolean;
  requireInteraction?: boolean;
  data?: {
    url?: string;
    reminderType?: string;
  };
}

interface SWWindowClient {
  url: string;
  focused?: boolean;
  focus: () => Promise<SWWindowClient>;
  navigate?: (url: string) => Promise<SWWindowClient | null>;
  postMessage: (message: unknown) => void;
}

interface SWPushEvent extends Event {
  data?: {
    json: () => unknown;
    text: () => string;
  } | null;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWNotificationEvent extends Event {
  notification: {
    data?: {
      url?: string;
    };
    close: () => void;
  };
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWExtendableEvent extends Event {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWGlobalScope {
  __WB_MANIFEST?: Array<PrecacheManifestEntry | string>;
  skipWaiting: () => Promise<void>;
  clients: {
    claim: () => Promise<void>;
    matchAll: (options?: { type?: string; includeUncontrolled?: boolean }) => Promise<SWWindowClient[]>;
    openWindow: (url: string) => Promise<SWWindowClient | null>;
  };
  registration: {
    showNotification: (title: string, options?: SWNotificationOptions) => Promise<void>;
    pushManager: {
      subscribe: (options: { userVisibleOnly: boolean; applicationServerKey?: BufferSource | null }) => Promise<PushSubscription>;
    };
  };
  location: Location;
  addEventListener: (type: string, listener: (event: never) => void) => void;
}

const sw = self as unknown as SWGlobalScope;

cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SWGlobalScope).__WB_MANIFEST ?? []);

registerRoute(
  ({ request }) => request.mode === 'navigate',
  new NetworkFirst({
    cacheName: 'zad-pages-cache-v1',
    networkTimeoutSeconds: 4,
  })
);

registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.origin === sw.location.origin &&
    (url.pathname === '/api/content' ||
      url.pathname === '/api/quran/meta' ||
      url.pathname === '/api/quran/read' ||
      url.pathname === '/api/prayer-times' ||
      url.pathname === '/api/prayer-times/cities' ||
      url.pathname === '/api/app-settings/public'),
  new NetworkFirst({
    cacheName: 'zad-api-offline-v1',
    networkTimeoutSeconds: 4,
  })
);

registerRoute(
  ({ url }) =>
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'zad-google-fonts-v1',
  })
);

sw.addEventListener('install', () => {
  void sw.skipWaiting();
});

sw.addEventListener('activate', (event: SWExtendableEvent) => {
  event.waitUntil(sw.clients.claim());
});

function sanitizeNotificationUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '/';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed, sw.location.origin);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return '/';
  }
  return '/';
}

sw.addEventListener('push', (event: SWPushEvent) => {
  let payload: {
    title?: string;
    body?: string;
    url?: string;
    icon?: string;
    badge?: string;
    tag?: string;
    reminderType?: string;
  } = {};

  if (event.data) {
    try {
      payload = (event.data.json() as typeof payload) || {};
    } catch {
      const text = event.data.text();
      payload = { title: 'زاد المسلم', body: text };
    }
  }

  const title = payload.title?.trim() || 'زاد المسلم';
  const body =
    payload.body?.trim() || 'تذكير إيماني جديد من منصة زاد المسلم.';
  const targetUrl = sanitizeNotificationUrl(payload.url);

  const options: SWNotificationOptions = {
    body,
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-192x192.png',
    tag: payload.tag || `zad-${Date.now()}`,
    dir: 'rtl',
    lang: 'ar',
    renotify: true,
    data: {
      url: targetUrl,
      reminderType: payload.reminderType,
    },
  };

  event.waitUntil(sw.registration.showNotification(title, options));
});

sw.addEventListener('notificationclick', (event: SWNotificationEvent) => {
  event.notification.close();
  const targetUrl = sanitizeNotificationUrl(event.notification.data?.url);

  event.waitUntil(
    (async () => {
      const allClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      const resolvedTarget = new URL(targetUrl, sw.location.origin);
      const isSameOrigin = resolvedTarget.origin === sw.location.origin;

      for (const client of allClients) {
        if (isSameOrigin && client.url.startsWith(sw.location.origin)) {
          await client.focus();
          client.postMessage({
            type: 'ZAD_NOTIFICATION_CLICK',
            url: targetUrl,
          });
          if (
            client.navigate &&
            resolvedTarget.pathname + resolvedTarget.search !== '/'
          ) {
            try {
              await client.navigate(resolvedTarget.href);
            } catch {
              // Ignore navigation failure if already focused
            }
          }
          return;
        }
      }

      await sw.clients.openWindow(resolvedTarget.href);
    })()
  );
});

sw.addEventListener('pushsubscriptionchange', (event: SWExtendableEvent & { oldSubscription?: PushSubscription; newSubscription?: PushSubscription }) => {
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch('/api/push/vapid-public-key');
        if (!res.ok) return;
        const { configured, publicKey } = (await res.json()) as {
          configured?: boolean;
          publicKey?: string | null;
        };
        if (!configured || !publicKey) return;

        const padding = '='.repeat((4 - (publicKey.length % 4)) % 4);
        const base64 = (publicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
        const rawData = atob(base64);
        const keyArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; i++) {
          keyArray[i] = rawData.charCodeAt(i);
        }

        const nextSub =
          event.newSubscription ||
          (await sw.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: keyArray,
          }));

        await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription: nextSub.toJSON(),
            oldEndpoint: event.oldSubscription?.endpoint,
          }),
        });
      } catch {
        // Ignore silent renewal failure; user can re-enable in Notification Settings
      }
    })()
  );
});
