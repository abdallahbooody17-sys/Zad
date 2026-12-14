import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, Moon } from 'lucide-react';

interface WelcomeModalProps {
  open: boolean;
  onStartJourney: () => void;
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  open,
  onStartJourney,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onStartJourney();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onStartJourney]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="أهلًا بك في زاد المسلم"
      dir="rtl"
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-5 bg-black/80 backdrop-blur-sm zad-fade-in"
    >
      <div className="relative w-full max-w-[400px] max-h-[88dvh] overflow-y-auto rounded-[26px] border border-[#2c4a3b] bg-[radial-gradient(circle_at_50%_0%,rgba(45,110,76,0.24),transparent_58%),linear-gradient(180deg,#111a16_0%,#090d0b_100%)] p-6 text-center space-y-4 shadow-[0_28px_72px_rgba(0,0,0,0.88)]">
        <div className="flex flex-col items-center space-y-2">
          <span className="w-12 h-12 rounded-[16px] border border-[#36644d] bg-gradient-to-br from-[#1b4334] to-[#0e1915] text-[#c9ad72] grid place-items-center shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
            <Moon size={22} />
          </span>
          <h2 className="text-[19px] sm:text-[20px] font-bold text-[#f1f2ec] pt-1">
            أهلًا بك في زاد المسلم ❤️
          </h2>
          <p className="text-[13px] font-semibold text-[#e0c892]">
            «اجعل لحياتك زادًا، ولآخرتك نورًا»
          </p>
        </div>

        <div className="h-px w-28 mx-auto bg-gradient-to-r from-transparent via-[#c9ad72]/45 to-transparent" />

        <p className="text-[12.5px] leading-[1.95] text-[#c3d1c8]">
          منصة إسلامية متكاملة، تجمع لك القرآن الكريم والأذكار والأدعية والمحتوى
          الإيماني، لتكون رفيقك في طريق الطاعة والقرب من الله.
        </p>

        <div className="rounded-[16px] border border-[#284034] bg-[#0c1310]/90 px-4 py-3.5 space-y-2">
          <p className="font-amiri text-[19px] sm:text-[20px] leading-[1.8] text-[#ebd5a2]">
            «وَافْعَلُوا الْخَيْرَ لَعَلَّكُمْ تُفْلِحُونَ»
          </p>
          <p className="text-[12px] leading-[1.85] text-[#a3b7ab]">
            اجعل لك أثرًا طيبًا، فربما كان عملٌ صغير سببًا في نجاتك.
          </p>
        </div>

        <button
          type="button"
          onClick={onStartJourney}
          className="w-full min-h-[48px] rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] hover:brightness-105 active:scale-[0.99] transition-all text-white text-[13.5px] font-bold flex items-center justify-center gap-2 shadow-[0_12px_28px_rgba(29,118,88,0.34)]"
        >
          <span>ابدأ رحلتك</span>
          <ChevronLeft size={17} />
        </button>
      </div>
    </div>,
    document.body
  );
};
