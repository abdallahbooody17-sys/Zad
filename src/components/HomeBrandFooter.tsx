import React from 'react';
import { Moon } from 'lucide-react';

export const HomeBrandFooter: React.FC = () => {
  return (
    <footer
      aria-label="تعريف بمنصة زاد المسلم"
      className="relative overflow-hidden rounded-[22px] border border-[#22342b] bg-[radial-gradient(circle_at_50%_0%,rgba(45,110,76,0.16),transparent_62%),linear-gradient(180deg,#101714_0%,#0a0e0c_100%)] px-5 py-6 text-center space-y-4 shadow-[0_14px_34px_rgba(0,0,0,0.34)]"
    >
      <div className="flex flex-col items-center space-y-1.5">
        <span className="w-10 h-10 rounded-[13px] border border-[#2f5b47] bg-gradient-to-br from-[#193d30] to-[#0f1915] text-[#c9ad72] grid place-items-center shadow-[0_6px_18px_rgba(0,0,0,0.35)]">
          <Moon size={18} />
        </span>
        <h2 className="text-[18px] font-bold text-[#f1f2ec] pt-1">
          زاد المسلم
        </h2>
        <p className="text-[12.5px] font-semibold text-[#d8be85]">
          «اجعل لحياتك زادًا، ولآخرتك نورًا»
        </p>
      </div>

      <div className="h-px w-28 mx-auto bg-gradient-to-r from-transparent via-[#34614b]/70 to-transparent" />

      <p className="text-[12px] leading-[1.95] text-[#b8c6bd] max-w-[380px] mx-auto">
        منصة إسلامية متكاملة، تجمع لك القرآن الكريم والأذكار والأدعية والمحتوى
        الإيماني، لتكون رفيقك في طريق الطاعة والقرب من الله.
      </p>

      <div className="rounded-[15px] border border-[#24382e] bg-[#0c120f]/90 px-4 py-3.5 space-y-1.5">
        <p className="font-amiri text-[18px] sm:text-[19px] leading-[1.8] text-[#ebd5a2]">
          «وَافْعَلُوا الْخَيْرَ لَعَلَّكُمْ تُفْلِحُونَ»
        </p>
        <p className="text-[11.5px] leading-[1.85] text-[#9eb2a6]">
          اجعل لك أثرًا طيبًا، فربما كان عملٌ صغير سببًا في نجاتك.
        </p>
      </div>

      <div className="pt-2 border-t border-white/[0.06]">
        <p className="text-[10.5px] text-[#7c8c83]">
          جميع الحقوق محفوظة © 2027 – منصة زاد المسلم.
        </p>
      </div>
    </footer>
  );
};
