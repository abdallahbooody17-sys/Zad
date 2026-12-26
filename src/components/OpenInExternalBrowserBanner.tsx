import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import {
  dismissExternalBrowserBanner,
  hasAutoAttemptedExternalBrowser,
  isAndroidInAppBrowser,
  isExternalBrowserBannerDismissed,
  markAutoAttemptedExternalBrowser,
  openInExternalAndroidBrowser,
} from '../utils/externalBrowser';

interface OpenInExternalBrowserBannerProps {
  onNotifyToast?: (msg: string) => void;
}

export const OpenInExternalBrowserBanner: React.FC<
  OpenInExternalBrowserBannerProps
> = ({ onNotifyToast }) => {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isAndroidInAppBrowser()) return;
    if (isExternalBrowserBannerDismissed()) return;

    setVisible(true);

    // Attempt opening Chrome safely once per session to prevent redirect loops
    if (!hasAutoAttemptedExternalBrowser()) {
      markAutoAttemptedExternalBrowser();
      const timer = window.setTimeout(() => {
        openInExternalAndroidBrowser();
      }, 350);
      return () => window.clearTimeout(timer);
    }
  }, []);

  if (!visible) return null;

  const handleOpenExternal = () => {
    markAutoAttemptedExternalBrowser();
    openInExternalAndroidBrowser();
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      onNotifyToast?.('تم نسخ الرابط، يمكنك فتحه في متصفح Chrome.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotifyToast?.('انسخ الرابط من شريط العنوان وافتحه في Chrome.');
    }
  };

  const handleDismiss = () => {
    dismissExternalBrowserBanner();
    setVisible(false);
  };

  return (
    <div
      dir="rtl"
      className="fixed top-2 inset-x-3 z-[95] max-w-[460px] mx-auto rounded-[16px] border border-[#3a654f] bg-[#0e1713]/96 backdrop-blur-md p-3 shadow-[0_14px_34px_rgba(0,0,0,0.75)] zad-fade-in"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 space-y-1">
          <p className="text-[12px] font-bold text-[#f1f2ec] leading-snug">
            لتجربة أفضل وتثبيت التطبيق وتفعيل الإشعارات
          </p>
          <p className="text-[11px] text-[#9eb4a7] leading-[1.6]">
            افتح المنصة في متصفح Google Chrome بدل المتصفح الداخلي للتطبيق.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="إغلاق التنبيه"
          className="min-w-[32px] min-h-[32px] rounded-[10px] border border-[#23352b] bg-[#121d17] text-[#8ea195] grid place-items-center shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={handleOpenExternal}
          className="flex-1 min-h-[40px] px-3 rounded-[11px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.99]"
        >
          <ExternalLink size={14} />
          <span>فتح في المتصفح الخارجي</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopyLink()}
          className="min-h-[40px] px-3 rounded-[11px] border border-[#2d4136] bg-[#121b16] text-[#d3dfd8] text-[11px] font-semibold flex items-center justify-center gap-1.5 shrink-0"
        >
          {copied ? <Check size={13} className="text-[#55c69a]" /> : <Copy size={13} />}
          <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
        </button>
      </div>
    </div>
  );
};
