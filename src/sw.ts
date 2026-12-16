import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute, setCatchHandler } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';

interface PrecacheManifestEntry {
  url: string;
  revision: string | null;
}

interface SWNotificationOptions {
  body?: string;
  icon?: string;
  badge?: string;
  image?: string;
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

interface SWSyncEvent extends SWExtendableEvent {
  tag: string;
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

const SHELL_CACHE_NAME = 'zad-app-shell-v2';
const PAGES_CACHE_NAME = 'zad-pages-cache-v2';
const STATIC_CACHE_NAME = 'zad-static-cache-v2';
const API_CACHE_NAME = 'zad-api-offline-v1';
const FONTS_CACHE_NAME = 'zad-google-fonts-v1';
const PRESERVED_RUNTIME_CACHES = new Set([
  SHELL_CACHE_NAME,
  PAGES_CACHE_NAME,
  STATIC_CACHE_NAME,
  API_CACHE_NAME,
  FONTS_CACHE_NAME,
]);

const ESSENTIAL_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const CACHEABLE_API_PATHS = new Set([
  '/api/content',
  '/api/quran/meta',
  '/api/quran/read',
  '/api/quran/locate',
  '/api/quran/offline-bundle',
  '/api/quran/user-data',
  '/api/prayer-times',
  '/api/prayer-times/cities',
  '/api/app-settings/public',
  '/api/quiz/daily',
  '/api/quiz/offline-pack',
  '/api/gamification/me',
  '/api/auth/session',
  '/api/islamic-reminders/state',
]);

async function getOfflinePageFallback(): Promise<Response | undefined> {
  const candidates = ['/index.html', '/'];
  const pagesCache = await caches.open(PAGES_CACHE_NAME);
  for (const url of candidates) {
    const match = await pagesCache.match(url, { ignoreSearch: true });
    if (match) return match;
  }
  const shellCache = await caches.open(SHELL_CACHE_NAME);
  for (const url of candidates) {
    const match = await shellCache.match(url, { ignoreSearch: true });
    if (match) return match;
  }
  for (const url of candidates) {
    const match = await caches.match(url, { ignoreSearch: true });
    if (match) return match;
  }
  return undefined;
}

cleanupOutdatedCaches();
const precacheEntries = ((self as unknown as SWGlobalScope).__WB_MANIFEST ?? []).filter(
  (entry) => {
    const rawUrl = typeof entry === 'string' ? entry : entry.url;
    const normalized = rawUrl.replace(/^\//, '');
    return normalized !== 'index.html' && normalized !== '';
  }
);
precacheAndRoute(precacheEntries);

// Navigation requests: Network First, always falling back to cached app shell offline
const pagesNetworkFirst = new NetworkFirst({
  cacheName: PAGES_CACHE_NAME,
  networkTimeoutSeconds: 4,
  plugins: [
    {
      handlerDidError: async () => {
        const fallback = await getOfflinePageFallback();
        return fallback ?? Response.error();
      },
    },
  ],
});

registerRoute(
  ({ request }) => request.mode === 'navigate',
  pagesNetworkFirst
);

// Dynamic GET API data: Network First with offline cache fallback
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.origin === sw.location.origin &&
    CACHEABLE_API_PATHS.has(url.pathname),
  new NetworkFirst({
    cacheName: API_CACHE_NAME,
    networkTimeoutSeconds: 6,
  })
);

// Web App Manifest: Network First with offline fallback so PWA/TWA updates propagate immediately
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.origin === sw.location.origin &&
    (url.pathname === '/manifest.webmanifest' || url.pathname === '/manifest.json'),
  new NetworkFirst({
    cacheName: SHELL_CACHE_NAME,
    networkTimeoutSeconds: 4,
  })
);

// Google Fonts: Cache First
registerRoute(
  ({ url }) =>
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: FONTS_CACHE_NAME,
  })
);

// Static JS, CSS, Fonts, Images & Icons (same-origin, non-API, non-.well-known): Cache First
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.origin === sw.location.origin &&
    !url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/.well-known/') &&
    !url.pathname.startsWith('/src/sw') &&
    url.pathname !== '/manifest.webmanifest' &&
    url.pathname !== '/manifest.json' &&
    (request.destination === 'script' ||
      request.destination === 'style' ||
      request.destination === 'font' ||
      request.destination === 'image' ||
      request.destination === 'worker' ||
      /\.(?:js|css|svg|png|jpe?g|webp|woff2?|ico|json)$/i.test(
        url.pathname
      )),
  new CacheFirst({
    cacheName: STATIC_CACHE_NAME,
  })
);

setCatchHandler(async ({ request }) => {
  if (request.destination === 'document' || request.mode === 'navigate') {
    const fallback = await getOfflinePageFallback();
    if (fallback) return fallback;
  }
  return Response.error();
});

sw.addEventListener('install', (event: SWExtendableEvent) => {
  event.waitUntil(
    (async () => {
      try {
        const shellCache = await caches.open(SHELL_CACHE_NAME);
        await Promise.allSettled(
          ESSENTIAL_SHELL_URLS.map(async (assetUrl) => {
            const res = await fetch(assetUrl, { cache: 'reload' });
            if (res.ok) {
              await shellCache.put(assetUrl, res);
            }
          })
        );
      } catch {
        // Non-fatal in dev/offline install
      }
      await sw.skipWaiting();
    })()
  );
});

sw.addEventListener('activate', (event: SWExtendableEvent) => {
  event.waitUntil(
    (async () => {
      try {
        const cacheNames = await caches.keys();
        await Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName.startsWith('workbox-precache')) {
              return Promise.resolve(false);
            }
            if (PRESERVED_RUNTIME_CACHES.has(cacheName)) {
              return Promise.resolve(false);
            }
            if (
              cacheName.startsWith('zad-app-shell-') ||
              cacheName.startsWith('zad-pages-cache-') ||
              cacheName.startsWith('zad-static-cache-') ||
              cacheName.startsWith('zad-google-fonts-')
            ) {
              return caches.delete(cacheName);
            }
            return Promise.resolve(false);
          })
        );
      } catch {
        // Non-fatal cache cleanup error
      }
      await sw.clients.claim();
    })()
  );
});

sw.addEventListener('message', (event: Event & { data?: { type?: string } }) => {
  if (event.data?.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
  }
});

sw.addEventListener('sync', (event: SWSyncEvent) => {
  if (event.tag === 'zad-offline-sync') {
    event.waitUntil(
      (async () => {
        const allClients = await sw.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (const client of allClients) {
          client.postMessage({ type: 'ZAD_TRIGGER_OFFLINE_SYNC' });
        }
      })()
    );
  }
});

function sanitizeNotificationUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '/';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed, sw.location.origin);
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.origin === sw.location.origin
    ) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
    }
  } catch {
    return '/';
  }
  return '/';
}

function sanitizeNotificationImage(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

sw.addEventListener('push', (event: SWPushEvent) => {
  let payload: {
    title?: string;
    body?: string;
    url?: string;
    icon?: string;
    badge?: string;
    image?: string;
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
  const safeImage = sanitizeNotificationImage(payload.image);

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

  if (safeImage) {
    options.image = safeImage;
  }

  event.waitUntil(
    (async () => {
      await sw.registration.showNotification(title, options);
      try {
        const allClients = await sw.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (const client of allClients) {
          client.postMessage({
            type: 'ZAD_PUSH_RECEIVED',
            title,
            body,
            reminderType: payload.reminderType,
          });
        }
      } catch {
        // Ignore client postMessage errors
      }
    })()
  );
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
