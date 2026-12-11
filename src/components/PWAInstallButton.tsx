import React, { useState } from 'react';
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
  const { isInstallable, isInstalled, isIOS, isInIframe, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState<'ios' | 'browser' | null>(null);

  if (isInstalled) {
    if (compact) return null;
    return (
      <div className="w-full flex items-center gap-3 rounded-[18px] border border-[#284f3c] bg-[#101c16] p-3.5 text-right">
        <span className="w-9 h-9 rounded-[11px] bg-[#1a3e2e] text-[#55c69a] grid place-items-center shrink-0">
          <CheckCircle2 size={18} />
        </span>
        <div className="min-w-0">
          <b className="block text-[13px] font-bold text-[#a5e1bd]">
            التطبيق مثبت بالفعل
          </b>
          <small className="block text-[11px] text-[#8ea598] mt-0.5">
            تستخدم الآن تطبيق زاد المسلم المثبت على جهازك بكل المزايا.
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

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          title="تحميل وتثبيت المنصة على الهاتف أو سطح المكتب"
          className="min-h-[36px] px-2.5 rounded-full border border-[#54472a] bg-gradient-to-l from-[#241f13] to-[#132920] text-[#f0d89d] text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap hover:border-[#c9ad72] transition-colors"
        >
          {isIOS && !isInstallable ? (
            <Smartphone size={13} className="text-[#c9ad72]" />
          ) : (
            <Download size={13} className="text-[#c9ad72]" />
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
                تثبيت زاد المسلم على هاتفك
              </b>
              <small className="block text-[11px] text-[#a7b3ab] mt-0.5">
                {isInstallable
                  ? 'اضغط للتثبيت الفوري على سطح المكتب أو شاشة الهاتف'
                  : isIOS
                  ? 'أضفه إلى الشاشة الرئيسية على iPhone و iPad بسهولة'
                  : 'تثبيت مباشر كتطبيق مستقل على الهاتف والكمبيوتر'}
              </small>
            </div>
          </div>
          <span className="shrink-0 px-3 py-1.5 rounded-[10px] bg-gradient-to-l from-[#9c7d3b] to-[#c9ad72] text-[#080a0c] text-[11px] font-bold whitespace-nowrap">
            تثبيت الآن
          </span>
        </button>
      )}

      {showGuide === 'ios' && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/75 backdrop-blur-sm"
        >
          <div className="w-full max-w-[360px] rounded-[22px] border border-[#2d4539] bg-[#111815] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#f1f2ec]">
                تثبيت زاد المسلم على iPhone / Safari
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(null)}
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
                  التطبيق على شاشتك الرئيسية ويعمل كتطبيق مستقل.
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
      )}

      {showGuide === 'browser' && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/75 backdrop-blur-sm"
        >
          <div className="w-full max-w-[380px] rounded-[22px] border border-[#4a3f24] bg-[#111815] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#f1f2ec]">
                تثبيت زاد المسلم على سطح المكتب أو الهاتف
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(null)}
                aria-label="إغلاق"
                className="min-w-[36px] min-h-[36px] rounded-[10px] bg-[#18221d] text-[#93a098] grid place-items-center"
              >
                <X size={16} />
              </button>
            </div>

            {isInIframe ? (
              <div className="space-y-3">
                <p className="text-[12px] text-[#e3c688] leading-[1.85] rounded-[12px] border border-[#564724] bg-[#1f1a0f] p-3">
                  أنت تتصفح المنصة داخل إطار معاينة مضمّن؛ لذلك لا يُظهر المتصفح
                  نافذة التثبيت التلقائية هنا. افتح المنصة في تبويب مستقل
                  وسيظهر زر التثبيت المباشر على سطح المكتب والهاتف فوراً:
                </p>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#9c7d3b] to-[#c9ad72] text-[#080a0c] text-[12px] font-bold flex items-center justify-center gap-2"
                >
                  <ExternalLink size={15} />
                  <span>فتح المنصة في نافذة مستقلة للتثبيت</span>
                </a>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[12px] text-[#c8d3cb] leading-[1.85]">
                  لتثبيت المنصة مباشرة على <strong className="text-[#f1f2ec]">سطح المكتب</strong> أو{' '}
                  <strong className="text-[#f1f2ec]">شاشة الهاتف</strong>:
                </p>
                <ol className="space-y-2.5 text-[12px] text-[#c8d3cb] leading-[1.8]">
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#262114] text-[#c9ad72] text-[11px] font-bold grid place-items-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      <strong className="text-[#f1f2ec]">على الكمبيوتر (Chrome / Edge):</strong>{' '}
                      اضغط على أيقونة التثبيت{' '}
                      <MonitorDown size={13} className="inline text-[#c9ad72]" /> في
                      أعلى شريط العنوان، أو من قائمة المتصفح اختر{' '}
                      <strong className="text-[#f1f2ec]">«تثبيت زاد المسلم»</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#262114] text-[#c9ad72] text-[11px] font-bold grid place-items-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      <strong className="text-[#f1f2ec]">على الهاتف (Android):</strong>{' '}
                      اضغط على قائمة المتصفح{' '}
                      <MoreVertical size={13} className="inline text-[#c9ad72]" /> ثم
                      اختر <strong className="text-[#f1f2ec]">«إضافة إلى الشاشة الرئيسية»</strong> أو{' '}
                      <strong className="text-[#f1f2ec]">«تثبيت التطبيق»</strong>.
                    </span>
                  </li>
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
      )}
    </>
  );
};
