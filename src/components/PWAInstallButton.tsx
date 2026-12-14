import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  MonitorDown,
  MoreVertical,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isInIframe,
    browserType,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState<'ios' | 'browser' | null>(null);

  useEffect(() => {
    if (!showGuide) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowGuide(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showGuide]);

  if (isInstalled) {
    if (compact) return null;
    return (
      <div className="w-full flex items-center gap-3 rounded-[18px] border border-[#284f3c] bg-[#101c16] p-3.5 text-right">
        <span className="w-9 h-9 rounded-[11px] bg-[#1a3e2e] text-[#55c69a] grid place-items-center shrink-0">
          <CheckCircle2 size={18} />
        </span>
        <div className="min-w-0">
          <b className="block text-[13px] font-bold text-[#a5e1bd]">
            المنصة مثبّتة كتطبيق مستقل
          </b>
          <small className="block text-[11px] text-[#8ea598] mt-0.5">
            تستخدم الآن تطبيق زاد المسلم بواجهة مستقلة مع التحديثات التلقائية.
          </small>
        </div>
      </div>
    );
  }

  async function handleInstallClick() {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(isIOS ? 'ios' : 'browser');
  }

  const androidStepsText = (() => {
    if (browserType === 'samsung') {
      return 'اضغط على زر القائمة (≡) أسفل متصفح سامسونج ثم اختر «إضافة صفحة إلى» ← «الشاشة الرئيسية».';
    }
    if (browserType === 'firefox') {
      return 'اضغط على قائمة المتصفح (⋮) ثم اختر «تثبيت» (Install) لإضافة التطبيق إلى الشاشة الرئيسية.';
    }
    return 'اضغط على قائمة المتصفح (⋮) أعلى الشاشة ثم اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».';
  })();

  const iosGuideModal =
    showGuide === 'ios' ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="تحميل المنصة على iPhone"
        dir="rtl"
        onClick={() => setShowGuide(null)}
        className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-5 bg-black/80 backdrop-blur-sm"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[380px] max-h-[85dvh] overflow-y-auto rounded-[22px] border border-[#2d4539] bg-[#111815] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[15px] font-bold text-[#f1f2ec]">
              تحميل المنصة على iPhone / Safari
            </h3>
            <button
              type="button"
              onClick={() => setShowGuide(null)}
              aria-label="إغلاق"
              className="min-w-[36px] min-h-[36px] rounded-[10px] bg-[#18221d] text-[#93a098] grid place-items-center shrink-0"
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
                <Share size={13} className="inline text-[#55c69a]" /> في أسفل
                شريط متصفح Safari.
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
                اضغط <strong className="text-[#f1f2ec]">إضافة</strong> ليظهر
                التطبيق بأيقونته على شاشتك الرئيسية ويعمل دون شريط المتصفح.
              </span>
            </li>
          </ol>
          <button
            type="button"
            onClick={() => setShowGuide(null)}
            className="w-full min-h-[44px] rounded-[12px] bg-[#1b3c2d] border border-[#32664b] text-[#a5e1bd] text-[12px] font-bold"
          >
            فهمت
          </button>
        </div>
      </div>
    ) : null;

  const browserGuideModal =
    showGuide === 'browser' ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="تحميل المنصة وتثبيتها"
        dir="rtl"
        onClick={() => setShowGuide(null)}
        className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-5 bg-black/80 backdrop-blur-sm"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[390px] max-h-[85dvh] overflow-y-auto rounded-[22px] border border-[#4a3f24] bg-[#111815] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[15px] font-bold text-[#f1f2ec]">
              تحميل المنصة وتثبيتها على جهازك
            </h3>
            <button
              type="button"
              onClick={() => setShowGuide(null)}
              aria-label="إغلاق"
              className="min-w-[36px] min-h-[36px] rounded-[10px] bg-[#18221d] text-[#93a098] grid place-items-center shrink-0"
            >
              <X size={16} />
            </button>
          </div>

          {isInstallable ? (
            <div className="space-y-3">
              <p className="text-[12px] text-[#bfead1] leading-[1.85] rounded-[12px] border border-[#2a5c45] bg-[#10221a] p-3">
                أصبحت نافذة التثبيت الأصلية جاهزة الآن على جهازك. اضغط بالأسفل
                لتثبيت منصة زاد المسلم مباشرة:
              </p>
              <button
                type="button"
                onClick={async () => {
                  const installed = await install();
                  if (installed) setShowGuide(null);
                }}
                className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#9c7d3b] to-[#c9ad72] text-[#080a0c] text-[12px] font-bold flex items-center justify-center gap-2"
              >
                <Download size={15} />
                <span>تثبيت مباشر الآن</span>
              </button>
            </div>
          ) : isInIframe ? (
            <div className="space-y-3">
              <p className="text-[12px] text-[#e3c688] leading-[1.85] rounded-[12px] border border-[#564724] bg-[#1f1a0f] p-3.5">
                أنت تتصفح المنصة داخل إطار معاينة مضمّن؛ لذلك لا يُظهر المتصفح
                نافذة التثبيت الأصلية هنا. افتح المنصة في تبويب مستقل وسيظهر
                التثبيت المباشر فوراً:
              </p>
              <a
                href={typeof window !== 'undefined' ? window.location.href : '/'}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#9c7d3b] to-[#c9ad72] text-[#080a0c] text-[12px] font-bold flex items-center justify-center gap-2"
              >
                <ExternalLink size={15} />
                <span>فتح المنصة في تبويب مستقل للتثبيت</span>
              </a>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[12px] text-[#c8d3cb] leading-[1.85]">
                {isAndroid
                  ? 'لتثبيت المنصة على هاتفك الأندرويد كتطبيق مستقل بأيقونة على الشاشة الرئيسية:'
                  : 'لتثبيت المنصة مباشرة على شاشة الهاتف أو سطح المكتب:'}
              </p>
              <ol className="space-y-2.5 text-[12px] text-[#c8d3cb] leading-[1.8]">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#262114] text-[#c9ad72] text-[11px] font-bold grid place-items-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    <strong className="text-[#f1f2ec]">على الهاتف (Android):</strong>{' '}
                    <MoreVertical size={13} className="inline text-[#c9ad72]" />{' '}
                    {androidStepsText}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#262114] text-[#c9ad72] text-[11px] font-bold grid place-items-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    <strong className="text-[#f1f2ec]">على الكمبيوتر (Chrome / Edge):</strong>{' '}
                    اضغط على أيقونة التثبيت{' '}
                    <MonitorDown size={13} className="inline text-[#c9ad72]" /> في
                    أعلى شريط العنوان، أو من قائمة المتصفح اختر{' '}
                    <strong className="text-[#f1f2ec]">«تثبيت زاد المسلم»</strong>.
                  </span>
                </li>
                {isAndroid && (
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#262114] text-[#c9ad72] text-[11px] font-bold grid place-items-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      إذا كنت قد فتحت الرابط من داخل تطبيق آخر (مثل واتساب أو تيليجرام)،
                      اختر <strong className="text-[#f1f2ec]">«الفتح في Chrome»</strong> أولاً.
                    </span>
                  </li>
                )}
              </ol>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowGuide(null)}
            className="w-full min-h-[44px] rounded-[12px] bg-[#262114] border border-[#564829] text-[#e8d19e] text-[12px] font-bold"
          >
            حسناً
          </button>
        </div>
      </div>
    ) : null;

  const activeModal = iosGuideModal || browserGuideModal;

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          title="تحميل المنصة وتثبيتها كتطبيق مستقل"
          className="min-h-[32px] px-2 rounded-full border border-[#54472a] bg-gradient-to-l from-[#241f13] to-[#132920] text-[#f0d89d] text-[10.5px] font-semibold flex items-center gap-1 whitespace-nowrap hover:border-[#c9ad72] transition-colors"
        >
          {isIOS && !isInstallable ? (
            <Smartphone size={12} className="text-[#c9ad72] shrink-0" />
          ) : (
            <Download size={12} className="text-[#c9ad72] shrink-0" />
          )}
          <span>تحميل المنصة</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="w-full flex items-center justify-between gap-3 rounded-[18px] border border-[#4f4225] bg-gradient-to-l from-[#1d1a11] via-[#131d18] to-[#0e1411] p-4 text-right hover:border-[#c9ad72]/70 transition-colors shadow-[0_10px_28px_rgba(0,0,0,0.35)]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-[12px] bg-[#252014] border border-[#564829] text-[#c9ad72] grid place-items-center shrink-0">
              {isIOS && !isInstallable ? (
                <Smartphone size={18} />
              ) : (
                <Download size={18} />
              )}
            </span>
            <div className="min-w-0">
              <b className="block text-[13px] font-bold text-[#f1f2ec]">
                تحميل المنصة
              </b>
              <small className="block text-[11px] text-[#a7b3ab] mt-0.5">
                {isInstallable
                  ? 'اضغط للتثبيت الفوري كتطبيق مستقل بواجهة كاملة وتحديثات تلقائية'
                  : isIOS
                  ? 'أضف المنصة إلى الشاشة الرئيسية على iPhone و iPad بسهولة'
                  : 'تثبيت مباشر كتطبيق مستقل على الهاتف دون شريط المتصفح'}
              </small>
            </div>
          </div>
          <span className="shrink-0 px-3 py-1.5 rounded-[10px] bg-gradient-to-l from-[#9c7d3b] to-[#c9ad72] text-[#080a0c] text-[11px] font-bold whitespace-nowrap">
            تحميل المنصة
          </span>
        </button>
      )}

      {activeModal && typeof document !== 'undefined'
        ? createPortal(activeModal, document.body)
        : null}
    </>
  );
};
