import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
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

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);

