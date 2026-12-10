import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    if (compact) {
      return (
        <button
          type="button"
          onClick={() => void install()}
          className="min-h-[36px] px-2.5 rounded-full border border-[#2f5b47] bg-[#132920] text-[#83d2a7] text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
        >
          <Download size={13} />
          <span>تثبيت</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => void install()}
        className="w-full flex items-center justify-between gap-3 rounded-[18px] border border-[#2d5843] bg-gradient-to-l from-[#142d22] to-[#0e1713] p-4 text-right hover:border-[#468866] transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-[12px] bg-[#1d4434] text-[#55c69a] grid place-items-center shrink-0">
            <Download size={18} />
          </span>
          <div className="min-w-0">
            <b className="block text-[13px] font-bold text-[#f1f2ec]">
              تثبيت تطبيق زاد المسلم
            </b>
            <small className="block text-[11px] text-[#9eb5a8] mt-0.5">
              أضف المنصة إلى شاشة هاتفك للوصول السريع واستقبال الإشعارات
            </small>
          </div>
        </div>
        <span className="shrink-0 px-3 py-1.5 rounded-[10px] bg-[#247656] text-white text-[11px] font-bold">
          تثبيت
        </span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {compact ? (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="min-h-[36px] px-2.5 rounded-full border border-[#2f5b47] bg-[#132920] text-[#83d2a7] text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Smartphone size={13} />
            <span>تثبيت</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="w-full flex items-center justify-between gap-3 rounded-[18px] border border-[#283c32] bg-[#101613] p-4 text-right"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-[12px] bg-[#1b3b2d] text-[#c9ad72] grid place-items-center shrink-0">
                <Smartphone size={18} />
              </span>
              <div className="min-w-0">
                <b className="block text-[13px] font-bold text-[#f1f2ec]">
                  تثبيت على iPhone / iPad
                </b>
                <small className="block text-[11px] text-[#93a098] mt-0.5">
                  لتفعيل الإشعارات وتجربة التطبيق الكاملة على iOS
                </small>
              </div>
            </div>
            <span className="shrink-0 px-3 py-1.5 rounded-[10px] border border-[#3a4f44] text-[#c9ad72] text-[11px] font-semibold">
              الطريقة
            </span>
          </button>
        )}

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/75 backdrop-blur-sm"
          >
            <div className="w-full max-w-[360px] rounded-[22px] border border-[#2d4539] bg-[#111815] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-bold text-[#f1f2ec]">
                  تثبيت زاد المسلم على iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="إغلاق"
                  className="min-w-[36px] min-h-[36px] rounded-[10px] bg-[#18221d] text-[#93a098] grid place-items-center"
                >
                  <X size={16} />
                </button>
              </div>
              <ol className="space-y-2.5 text-[12px] text-[#c8d3cb] leading-[1.8]">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#1b3b2d] text-[#55c69a] text-[11px] font-bold grid place-items-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    اضغط على زر <strong className="text-[#f1f2ec]">المشاركة</strong>{' '}
                    <Share size={13} className="inline text-[#55c69a]" /> في شريط
                    Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#1b3b2d] text-[#55c69a] text-[11px] font-bold grid place-items-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    مرّر للأسفل واختر{' '}
                    <strong className="text-[#f1f2ec]">
                      إضافة إلى الصفحة الرئيسية (Add to Home Screen)
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#1b3b2d] text-[#55c69a] text-[11px] font-bold grid place-items-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    افتح التطبيق من الشاشة الرئيسية ثم فعّل الإشعارات.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-[12px] bg-[#1b3c2d] border border-[#32664b] text-[#a5e1bd] text-[12px] font-bold"
              >
                فهمت
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
