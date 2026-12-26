const IN_APP_BROWSER_REGEX =
  /(FBAN|FBAV|FB_IAB|FBIOS|Instagram|WhatsApp|Messenger|Line\/|Twitter|Snapchat|; wv\))/i;
const ANDROID_REGEX = /Android/i;
const IOS_REGEX = /iPhone|iPad|iPod/i;

const AUTO_ATTEMPT_KEY = 'zad_external_browser_attempted_v1';
const BANNER_DISMISSED_KEY = 'zad_external_browser_dismissed_v1';

export function isAndroidInAppBrowser(userAgent?: string): boolean {
  if (typeof window === 'undefined') return false;
  const ua = userAgent ?? window.navigator.userAgent ?? '';
  if (!ua) return false;

  // Never interfere with iPhone/iPad or non-Android browsers
  if (IOS_REGEX.test(ua) || !ANDROID_REGEX.test(ua)) return false;

  // Never trigger inside an already-installed standalone PWA / TWA
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  if (isStandalone) return false;

  return IN_APP_BROWSER_REGEX.test(ua);
}

export function buildAndroidChromeIntentUrl(targetUrl?: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = new URL(targetUrl || window.location.href);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const pathPart = `${parsed.host}${parsed.pathname}${parsed.search}`;
    const scheme = parsed.protocol.replace(':', '');
    const fallback = encodeURIComponent(parsed.href);
    return `intent://${pathPart}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  } catch {
    return null;
  }
}

export function hasAutoAttemptedExternalBrowser(): boolean {
  try {
    return window.sessionStorage.getItem(AUTO_ATTEMPT_KEY) === '1';
  } catch {
    return true;
  }
}

export function markAutoAttemptedExternalBrowser(): void {
  try {
    window.sessionStorage.setItem(AUTO_ATTEMPT_KEY, '1');
  } catch {
    // Ignore sessionStorage errors
  }
}

export function isExternalBrowserBannerDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissExternalBrowserBanner(): void {
  try {
    window.sessionStorage.setItem(BANNER_DISMISSED_KEY, '1');
  } catch {
    // Ignore sessionStorage errors
  }
}

export function openInExternalAndroidBrowser(targetUrl?: string): boolean {
  const intentUrl = buildAndroidChromeIntentUrl(targetUrl);
  if (!intentUrl || typeof window === 'undefined') return false;
  try {
    window.location.href = intentUrl;
    return true;
  } catch {
    return false;
  }
}
