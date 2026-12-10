import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_PUSH_PREFERENCES, type PushPreferences } from '../types';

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

export function useWebPush(userIdentifier?: string | null) {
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

    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermission(Notification.permission);
    }

    try {
      const vapidRes = await fetch('/api/push/vapid-public-key');
      if (vapidRes.ok) {
        const data = (await vapidRes.json()) as {
          configured?: boolean;
          publicKey?: string | null;
        };
        const fallbackEnvKey =
          (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ||
          null;
        const resolvedKey =
          data.publicKey ||
          (fallbackEnvKey && !fallbackEnvKey.includes('YOUR_VAPID')
            ? fallbackEnvKey
            : null);
        setVapidConfigured(Boolean(data.configured));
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

    try {
      const reg = await navigator.serviceWorker.ready;
      const existingSub = await reg.pushManager.getSubscription();
      if (!existingSub) {
        setIsSubscribed(false);
        setCurrentEndpoint(null);
        setLoading(false);
        return;
      }

      setCurrentEndpoint(existingSub.endpoint);
      const statusRes = await fetch('/api/push/subscription-status', {
        method: 'POST',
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
        } else {
          // Re-sync browser subscription with backend if missing in DB
          const syncRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              subscription: existingSub.toJSON(),
              preferences,
              userIdentifier: userIdentifier || null,
              deviceLabel: getDeviceLabel(),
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
  }, [userIdentifier]);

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

    if (!vapidConfigured || !vapidPublicKey) {
      const msg =
        'مفاتيح VAPID غير مفعلة على الخادم بعد. يرجى إضافتها في إعدادات البيئة.';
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

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: subscription.toJSON(),
          preferences,
          userIdentifier: userIdentifier || null,
          deviceLabel: getDeviceLabel(),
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
  }, [isIOSNeedsInstall, preferences, supported, userIdentifier, vapidConfigured, vapidPublicKey]);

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
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint }),
        });
      }

      if (existingSub) {
        await existingSub.unsubscribe().catch(() => undefined);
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
  }, [currentEndpoint]);

  const updatePreferences = useCallback(
    async (next: PushPreferences): Promise<boolean> => {
      setPreferences(next);
      if (!currentEndpoint || !isSubscribed) {
        return true;
      }
      setBusy(true);
      try {
        const res = await fetch('/api/push/preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: currentEndpoint,
            preferences: next,
            isActive: true,
          }),
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        setBusy(false);
      }
    },
    [currentEndpoint, isSubscribed]
  );

  return {
    supported,
    isIOSNeedsInstall,
    permission,
    vapidConfigured,
    isSubscribed,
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
