import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

declare global {
  interface Window {
    __zadDeferredInstallPrompt?: Event | null;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    window.__zadDeferredInstallPrompt = event;
  });
  window.addEventListener('appinstalled', () => {
    window.__zadDeferredInstallPrompt = null;
  });
}

function isUserActivelyEditing(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active) return false;
  const tag = active.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    active.isContentEditable
  );
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let hasActiveController = Boolean(navigator.serviceWorker.controller);
  let isReloadScheduled = false;

  const performSafeReload = () => {
    if (isReloadScheduled) return;
    isReloadScheduled = true;
    try {
      sessionStorage.setItem('zad_pwa_updated_notice', '1');
    } catch {
      // Ignore sessionStorage restriction
    }
    window.setTimeout(() => {
      window.location.reload();
    }, 250);
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hasActiveController) {
      hasActiveController = true;
      return;
    }
    if (isReloadScheduled) return;

    if (!isUserActivelyEditing()) {
      performSafeReload();
      return;
    }

    const handleIdle = () => {
      if (!isUserActivelyEditing()) {
        document.removeEventListener('focusout', handleIdle);
        document.removeEventListener('visibilitychange', handleIdle);
        performSafeReload();
      }
    };
    document.addEventListener('focusout', handleIdle);
    document.addEventListener('visibilitychange', handleIdle);
  });
}

let lastSwCheckAt = 0;

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration || typeof window === 'undefined') return;
    const triggerUpdate = (force = false) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (!force && now - lastSwCheckAt < 30_000) return;
      lastSwCheckAt = now;
      void registration.update().catch(() => undefined);
    };

    triggerUpdate(true);
    window.addEventListener('online', () => triggerUpdate(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        triggerUpdate(false);
      }
    });
    window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        triggerUpdate(false);
      }
    }, 15 * 60 * 1000);
  },
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
