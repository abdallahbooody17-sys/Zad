import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  BellRing,
  BookOpen,
  BookText,
  ChevronLeft,
  Download,
  Moon,
  X,
} from 'lucide-react';

interface OnboardingTourModalProps {
  open: boolean;
  onStartNow: () => void;
}

const PLATFORM_OVERVIEW_ITEMS = [
  {
    title: 'القرآن الكريم',
    detail: 'قراءة المصحف الشريف بوضوح، التفسير الميسر، الاستماع للتلاوة، وحفظ موضعك.',
    icon: <BookText size={16} />,
  },
  {
    title: 'المكتبة الإيمانية والمفضلة',
    detail: 'أذكار وأدعية وأحاديث وقصص الأنبياء متاحة لك دائماً حتى دون إنترنت.',
    icon: <BookOpen size={16} />,
  },
  {
    title: 'التذكيرات واختبر دينك',
    detail: 'تنبيهات الأذكار ومواقيت الصلاة، وأسئلة يومية ممتعة لزيادة علمك وحسناتك.',
    icon: <BellRing size={16} />,
  },
  {
    title: 'تثبيت المنصة على هاتفك',
    detail: 'اضغط على «تحميل المنصة» بالهيدر أو بحسابك لتشغيلها كتطبيق مستقل.',
    icon: <Download size={16} />,
  },
];

export const OnboardingTourModal: React.FC<OnboardingTourModalProps> = ({
  open,
  onStartNow,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onStartNow();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onStartNow]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="دليل منصة زاد المسلم"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onStartNow();
        }
      }}
      className="fixed inset-0 z-[115] flex items-center justify-center p-4 sm:p-5 bg-black/80 backdrop-blur-sm zad-fade-in"
    >
      <div className="relative w-full max-w-[420px] max-h-[90dvh] overflow-y-auto rounded-[26px] border border-[#2c4a3b] bg-[radial-gradient(circle_at_50%_0%,rgba(45,110,76,0.24),transparent_58%),linear-gradient(180deg,#111a16_0%,#090d0b_100%)] p-5 sm:p-6 shadow-[0_28px_72px_rgba(0,0,0,0.88)] space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11.5px] font-semibold text-[#8ed8b2]">
            نبذة سريعة عن المنصة
          </span>
          <button
            type="button"
            onClick={onStartNow}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-[10px] border border-[#223229] bg-[#0e1512] text-[#94a69b] hover:text-[#f1f2ec] hover:border-[#395547] grid place-items-center transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col items-center text-center space-y-2">
          <span className="w-12 h-12 rounded-[16px] border border-[#36644d] bg-gradient-to-br from-[#1b4334] to-[#0e1915] text-[#c9ad72] grid place-items-center shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
            <Moon size={22} />
          </span>
          <h2 className="text-[19px] sm:text-[20px] font-bold text-[#f1f2ec] leading-snug pt-0.5">
            دليلك السريع في زاد المسلم 🌙
          </h2>
          <p className="text-[12.5px] leading-[1.85] text-[#c3d1c8]">
            كل ما تحتاجه في يومك من القرآن والأذكار والتذكيرات في مكان واحد
            بسيط وهادئ:
          </p>
        </div>

        <div className="h-px w-28 mx-auto bg-gradient-to-r from-transparent via-[#c9ad72]/45 to-transparent" />

        <div className="space-y-2.5 text-right">
          {PLATFORM_OVERVIEW_ITEMS.map((item) => (
            <div
              key={item.title}
              className="flex items-start gap-3 rounded-[16px] border border-[#22362c] bg-[#0c1310]/95 px-3.5 py-3"
            >
              <span className="w-9 h-9 rounded-[11px] bg-[#163024] border border-[#2d5b44] text-[#c9ad72] grid place-items-center shrink-0 mt-0.5">
                {item.icon}
              </span>
              <div className="min-w-0 flex-1">
                <b className="block text-[13px] font-bold text-[#f1f2ec]">
                  {item.title}
                </b>
                <p className="text-[11.5px] leading-[1.7] text-[#a6b8ad] mt-0.5">
                  {item.detail}
                </p>
              </div>
            </div>
          ))}
        </div>

        <p className="font-amiri text-center text-[17px] leading-[1.7] text-[#ebd5a2]">
          قال ﷺ: «أحب الأعمال إلى الله أدومها وإن قل»
        </p>

        <button
          type="button"
          onClick={onStartNow}
          className="w-full min-h-[48px] rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] hover:brightness-105 active:scale-[0.99] transition-all text-white text-[14px] font-bold flex items-center justify-center gap-2 shadow-[0_12px_28px_rgba(29,118,88,0.34)]"
        >
          <span>ابدأ الآن</span>
          <ChevronLeft size={17} />
        </button>
      </div>
    </div>,
    document.body
  );
};
