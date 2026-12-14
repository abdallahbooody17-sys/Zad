import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PWABrowserType =
  | 'chrome'
  | 'samsung'
  | 'edge'
  | 'firefox'
  | 'opera'
  | 'safari'
  | 'other';

let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalInstalled = false;
const listeners = new Set<() => void>();

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

function checkIsInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function detectBrowserType(): PWABrowserType {
  if (typeof window === 'undefined') return 'other';
  const ua = window.navigator.userAgent.toLowerCase();
  if (/samsungbrowser/i.test(ua)) return 'samsung';
  if (/edg\/|edga\/|edgios\//i.test(ua)) return 'edge';
  if (/opr\/|opera/i.test(ua)) return 'opera';
  if (/firefox\/|fxios\//i.test(ua)) return 'firefox';
  if (/chrome\/|crios\//i.test(ua)) return 'chrome';
  if (/safari\//i.test(ua)) return 'safari';
  return 'other';
}

function notifyListeners() {
  for (const fn of listeners) {
    fn();
  }
}

if (typeof window !== 'undefined') {
  globalInstalled = checkIsStandalone();
  const win = window as Window & { __zadDeferredInstallPrompt?: Event | null };
  if (win.__zadDeferredInstallPrompt) {
    globalDeferredPrompt = win.__zadDeferredInstallPrompt as BeforeInstallPromptEvent;
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    win.__zadDeferredInstallPrompt = e;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalInstalled = true;
    globalDeferredPrompt = null;
    win.__zadDeferredInstallPrompt = null;
    notifyListeners();
  });

  const mediaQuery = window.matchMedia('(display-mode: standalone)');
  const handleDisplayChange = () => {
    globalInstalled = checkIsStandalone();
    notifyListeners();
  };
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handleDisplayChange);
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() => globalDeferredPrompt);
  const [isInstalled, setIsInstalled] = useState<boolean>(
    () => globalInstalled || checkIsStandalone()
  );
  const [isInIframe] = useState<boolean>(() => checkIsInIframe());
  const [browserType] = useState<PWABrowserType>(() => detectBrowserType());
  const [isAndroid] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return /android/i.test(window.navigator.userAgent);
  });
  const [isIOS] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const ua = window.navigator.userAgent.toLowerCase();
    return (
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    );
  });

  useEffect(() => {
    const sync = () => {
      const win = window as Window & { __zadDeferredInstallPrompt?: Event | null };
      if (!globalDeferredPrompt && win.__zadDeferredInstallPrompt) {
        globalDeferredPrompt = win.__zadDeferredInstallPrompt as BeforeInstallPromptEvent;
      }
      setDeferredPrompt(globalDeferredPrompt);
      setIsInstalled(globalInstalled || checkIsStandalone());
    };
    sync();
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const install = async () => {
    const win = window as Window & { __zadDeferredInstallPrompt?: Event | null };
    const promptEvent =
      globalDeferredPrompt ||
      deferredPrompt ||
      (win.__zadDeferredInstallPrompt as BeforeInstallPromptEvent | null);
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      globalDeferredPrompt = null;
      win.__zadDeferredInstallPrompt = null;
      if (outcome === 'accepted') {
        globalInstalled = true;
        notifyListeners();
        return true;
      }
      notifyListeners();
      return false;
    } catch {
      return false;
    }
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    isInIframe,
    browserType,
    install,
  };
}
