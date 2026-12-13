import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_PUSH_PREFERENCES,
  type PushPreferences,
  type SavedPrayerLocation,
} from '../types';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function getDeviceLabel(): string {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'Android Chrome / PWA';
  if (/iphone|ipad|ipod/i.test(ua)) return 'iPhone / iPad Safari';
  if (/windows/i.test(ua)) return 'Windows Browser';
  if (/macintosh|mac os/i.test(ua)) return 'macOS Browser';
  return 'Web Browser';
}

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo';
  } catch {
    return 'Africa/Cairo';
  }
}

function getSavedPrayerLocation(): {
  lat: number;
  lon: number;
  cityKey?: string;
} | null {
  try {
    const raw = window.localStorage.getItem('zad_prayer_location_v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPrayerLocation>;
    if (
      typeof parsed.lat === 'number' &&
      typeof parsed.lon === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lon)
    ) {
      return {
        lat: parsed.lat,
        lon: parsed.lon,
        cityKey: parsed.cityKey,
      };
    }
  } catch {
    // Ignore storage error
  }
  return null;
}

function arrayBufferToBase64Url(
  buffer: ArrayBuffer | null | undefined
): string | null {
  if (!buffer) return null;
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function useWebPush(
  userIdentifier?: string | null,
  getAuthHeaders?: () => Promise<Record<string, string>>
) {
  const [supported, setSupported] = useState(false);
  const [isIOSNeedsInstall, setIsIOSNeedsInstall] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [vapidConfigured, setVapidConfigured] = useState<boolean | null>(null);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<PushPreferences>({
    ...DEFAULT_PUSH_PREFERENCES,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildRequestHeaders = useCallback(async (): Promise<
    Record<string, string>
  > => {
    const base: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (!getAuthHeaders) return base;
    try {
      const auth = await getAuthHeaders();
      return { ...base, ...auth };
    } catch {
      return base;
    }
  }, [getAuthHeaders]);

  const syncStatus = useCallback(async () => {
    setError(null);
    const hasNotification =
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window;

    const ua =
      typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
    const isIOS = /iphone|ipad|ipod/.test(ua);
    const isStandalone =
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone ===
          true);

    setIsIOSNeedsInstall(isIOS && !isStandalone);
    setSupported(hasNotification);

    const currentPerm: NotificationPermission =
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'default';
    setPermission(currentPerm);

    let resolvedConfigured = false;
    let resolvedKey: string | null = null;

    try {
      const vapidRes = await fetch('/api/push/vapid-public-key', {
        cache: 'no-store',
      });
      if (vapidRes.ok) {
        const data = (await vapidRes.json()) as {
          configured?: boolean;
          publicKey?: string | null;
        };
        const fallbackEnvKey =
          (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ||
          null;
        resolvedKey =
          data.publicKey ||
          (fallbackEnvKey && !fallbackEnvKey.includes('YOUR_VAPID')
            ? fallbackEnvKey
            : null);
        resolvedConfigured = Boolean(data.configured);
        setVapidConfigured(resolvedConfigured);
        setVapidPublicKey(resolvedKey);
      } else {
        setVapidConfigured(false);
      }
    } catch {
      setVapidConfigured(false);
    }

    if (!hasNotification) {
      setLoading(false);
      return;
    }

    let optedOut = false;
    try {
      optedOut = window.localStorage.getItem('zad_push_opted_out') === '1';
    } catch {
      optedOut = false;
    }

    try {
      const reg = await navigator.serviceWorker.ready;
      let existingSub = await reg.pushManager.getSubscription();
      let oldEndpointToReplace: string | null = null;

      // Repair stale subscription if server VAPID public key changed
      if (existingSub && resolvedConfigured && resolvedKey) {
        const subKey = arrayBufferToBase64Url(
          existingSub.options?.applicationServerKey
        );
        if (subKey && subKey !== resolvedKey) {
          oldEndpointToReplace = existingSub.endpoint;
          await existingSub.unsubscribe().catch(() => undefined);
          existingSub = null;
        }
      }

      const headers = await buildRequestHeaders();
      const timezone = getBrowserTimezone();
      const prayerLocation = getSavedPrayerLocation();

      // Re-subscribe silently ONLY if permission was already explicitly granted previously and user didn't opt out
      if (
        !existingSub &&
        currentPerm === 'granted' &&
        resolvedConfigured &&
        resolvedKey &&
        !optedOut
      ) {
        try {
          existingSub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(resolvedKey),
          });
          await fetch('/api/push/subscribe', {
            method: 'POST',
            credentials: 'same-origin',
            headers,
            body: JSON.stringify({
              subscription: existingSub.toJSON(),
              oldEndpoint: oldEndpointToReplace,
              preferences,
              userIdentifier: userIdentifier || null,
              deviceLabel: getDeviceLabel(),
              timezone,
              prayerLocation,
            }),
          });
        } catch {
          // Non-fatal; user can still enable manually
        }
      }

      if (!existingSub) {
        setIsSubscribed(false);
        setCurrentEndpoint(null);
        setLoading(false);
        return;
      }

      setCurrentEndpoint(existingSub.endpoint);
      const statusRes = await fetch('/api/push/subscription-status', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: existingSub.endpoint }),
      });

      if (statusRes.ok) {
        const statusData = (await statusRes.json()) as {
          subscribed?: boolean;
          isActive?: boolean;
          preferences?: PushPreferences;
        };
        if (statusData.subscribed) {
          setIsSubscribed(Boolean(statusData.isActive));
          if (statusData.preferences) {
            setPreferences(statusData.preferences);
          }
          // Refresh user_id, timezone, and prayerLocation association silently when active
          if (statusData.isActive) {
            void fetch('/api/push/subscribe', {
              method: 'POST',
              credentials: 'same-origin',
              headers,
              body: JSON.stringify({
                subscription: existingSub.toJSON(),
                preferences: statusData.preferences || preferences,
                userIdentifier: userIdentifier || null,
                deviceLabel: getDeviceLabel(),
                timezone,
                prayerLocation,
              }),
            }).catch(() => undefined);
          }
        } else {
          // Re-sync browser subscription with backend if missing in DB
          const syncRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            credentials: 'same-origin',
            headers,
            body: JSON.stringify({
              subscription: existingSub.toJSON(),
              preferences,
              userIdentifier: userIdentifier || null,
              deviceLabel: getDeviceLabel(),
              timezone,
              prayerLocation,
            }),
          });
          setIsSubscribed(syncRes.ok);
        }
      } else {
        setIsSubscribed(true);
      }
    } catch {
      setIsSubscribed(false);
    } finally {
      setLoading(false);
    }
  }, [buildRequestHeaders, userIdentifier]);

  useEffect(() => {
    void syncStatus();
  }, [syncStatus]);

  const enablePush = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    setError(null);
    if (!supported) {
      const msg = isIOSNeedsInstall
        ? 'على أجهزة iPhone و iPad: افتح قائمة المشاركة واضغط «إضافة إلى الشاشة الرئيسية» أولاً لتفعيل الإشعارات.'
        : 'متصفحك الحالي لا يدعم إشعارات Web Push.';
      setError(msg);
      return { ok: false, message: msg };
    }

    let resolvedConfigured = Boolean(vapidConfigured);
    let resolvedPublicKey = vapidPublicKey;
    let fetchFailed = false;

    if (!resolvedConfigured || !resolvedPublicKey) {
      try {
        const freshRes = await fetch('/api/push/vapid-public-key', {
          cache: 'no-store',
        });
        if (freshRes.ok) {
          const freshData = (await freshRes.json()) as {
            configured?: boolean;
            publicKey?: string | null;
            reason?: string;
          };
          resolvedConfigured = Boolean(freshData.configured);
          resolvedPublicKey = freshData.publicKey || null;
          setVapidConfigured(resolvedConfigured);
          setVapidPublicKey(resolvedPublicKey);
          if (!resolvedConfigured && freshData.reason === 'mismatch') {
            const msg =
              'مفتاح VAPID العام لا يطابق المفتاح الخاص على الخادم. يرجى مراجعة إعدادات البيئة.';
            setError(msg);
            return { ok: false, message: msg };
          }
          if (!resolvedConfigured && freshData.reason === 'vite_mismatch') {
            const msg =
              'قيمة VITE_VAPID_PUBLIC_KEY لا تطابق VAPID_PUBLIC_KEY على الخادم.';
            setError(msg);
            return { ok: false, message: msg };
          }
        } else {
          fetchFailed = true;
        }
      } catch {
        fetchFailed = true;
      }
    }

    if (!resolvedConfigured || !resolvedPublicKey) {
      const msg = fetchFailed
        ? 'تعذر الاتصال بخادم الإشعارات حالياً. تأكد من اتصالك بالإنترنت وحاول مرة أخرى.'
        : 'مفاتيح VAPID غير مفعلة على الخادم بعد. يرجى إضافتها في إعدادات البيئة.';
      setError(msg);
      return { ok: false, message: msg };
    }

    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);

      if (perm !== 'granted') {
        const msg =
          perm === 'denied'
            ? 'تم رفض إذن الإشعارات من المتصفح. يمكنك السماح بها من إعدادات الموقع في المتصفح.'
            : 'لم يتم منح إذن الإشعارات.';
        setError(msg);
        return { ok: false, message: msg };
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      let oldEndpoint: string | null = null;

      if (subscription) {
        const subKey = arrayBufferToBase64Url(
          subscription.options?.applicationServerKey
        );
        if (subKey && subKey !== resolvedPublicKey) {
          oldEndpoint = subscription.endpoint;
          await subscription.unsubscribe().catch(() => undefined);
          subscription = null;
        }
      }

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(resolvedPublicKey),
        });
      }

      const headers = await buildRequestHeaders();
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          subscription: subscription.toJSON(),
          oldEndpoint,
          preferences,
          userIdentifier: userIdentifier || null,
          deviceLabel: getDeviceLabel(),
          timezone: getBrowserTimezone(),
          prayerLocation: getSavedPrayerLocation(),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        preferences?: PushPreferences;
      };

      if (!res.ok) {
        const msg = data.error || 'تعذر حفظ اشتراك الإشعارات على الخادم.';
        setError(msg);
        return { ok: false, message: msg };
      }

      try {
        window.localStorage.removeItem('zad_push_opted_out');
      } catch {
        // Ignore storage errors
      }
      setCurrentEndpoint(subscription.endpoint);
      setIsSubscribed(true);
      if (data.preferences) setPreferences(data.preferences);
      return { ok: true, message: 'تم تفعيل الإشعارات على هذا الجهاز بنجاح.' };
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'حدث خطأ أثناء تفعيل الإشعارات.';
      setError(msg);
      return { ok: false, message: msg };
    } finally {
      setBusy(false);
    }
  }, [
    buildRequestHeaders,
    isIOSNeedsInstall,
    preferences,
    supported,
    userIdentifier,
    vapidConfigured,
    vapidPublicKey,
  ]);

  const disablePush = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    setError(null);
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const existingSub = await registration.pushManager.getSubscription();
      const endpoint = existingSub?.endpoint || currentEndpoint;

      if (endpoint) {
        const headers = await buildRequestHeaders();
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ endpoint }),
        });
      }

      if (existingSub) {
        await existingSub.unsubscribe().catch(() => undefined);
      }

      try {
        window.localStorage.setItem('zad_push_opted_out', '1');
      } catch {
        // Ignore storage errors
      }
      setIsSubscribed(false);
      setCurrentEndpoint(null);
      return { ok: true, message: 'تم إيقاف الإشعارات على هذا الجهاز.' };
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'تعذر إيقاف الإشعارات.';
      setError(msg);
      return { ok: false, message: msg };
    } finally {
      setBusy(false);
    }
  }, [buildRequestHeaders, currentEndpoint]);

  const updatePreferences = useCallback(
    async (next: PushPreferences): Promise<boolean> => {
      setPreferences(next);
      if (!currentEndpoint || !isSubscribed) {
        return true;
      }
      setBusy(true);
      try {
        const headers = await buildRequestHeaders();
        const res = await fetch('/api/push/preferences', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({
            endpoint: currentEndpoint,
            preferences: next,
            isActive: true,
            timezone: getBrowserTimezone(),
            prayerLocation: getSavedPrayerLocation(),
          }),
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        setBusy(false);
      }
    },
    [buildRequestHeaders, currentEndpoint, isSubscribed]
  );

  return {
    supported,
    isIOSNeedsInstall,
    permission,
    vapidConfigured,
    isSubscribed,
    currentEndpoint,
    preferences,
    loading,
    busy,
    error,
    enablePush,
    disablePush,
    updatePreferences,
    refresh: syncStatus,
  };
}
