import type { QuranReadingTheme, QuranRevelationType } from '../../types';

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabicDigits(num: number | string): string {
  return String(num).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

export function revelationLabel(type?: QuranRevelationType): string {
  return type === 'Medinan' ? 'مدنية' : 'مكية';
}

export function normalizeArabicSearchInput(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .trim();
}

export const BISMILLAH_UTHMANI = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';

const LEADING_BISMILLAH_REGEX =
  /^\uFEFF?\s*بِسْمِ\s+[ٱا]للَّهِ\s+[ٱا]لرَّحْمَٰنِ\s+[ٱا]لرَّحِيمِ\s*/;

/**
 * Strips the prepended Bismillah returned by AlQuran Cloud on Ayah 1 of Surahs 2..114
 * (except Surah 1 Al-Fatihah where Bismillah IS Ayah 1, and Surah 9 At-Tawbah).
 */
export function splitInlineBismillah(
  text: string,
  surahNumber: number,
  numberInSurah: number
): { hasBannerBismillah: boolean; displayText: string } {
  if (numberInSurah !== 1 || surahNumber === 1 || surahNumber === 9) {
    return { hasBannerBismillah: false, displayText: text };
  }
  const stripped = text.replace(LEADING_BISMILLAH_REGEX, '').trim();
  return {
    hasBannerBismillah: true,
    displayText: stripped || text,
  };
}

export interface ReadingThemePalette {
  id: QuranReadingTheme;
  label: string;
  surfaceClass: string;
  innerBorderClass: string;
  ayahTextClass: string;
  mutedTextClass: string;
  verseMarkerClass: string;
  activeAyahBgClass: string;
  bannerBgClass: string;
}

export const READING_THEMES: Record<QuranReadingTheme, ReadingThemePalette> = {
  obsidian: {
    id: 'obsidian',
    label: 'داكن فخم',
    surfaceClass:
      'bg-gradient-to-b from-[#0d1210] via-[#090d0b] to-[#080a0c] border-[#292418]',
    innerBorderClass: 'border-[#332b1a]/80',
    ayahTextClass: 'text-[#f5f3ea]',
    mutedTextClass: 'text-[#9aa79f]',
    verseMarkerClass: 'text-[#c9ad72]',
    activeAyahBgClass: 'bg-[#1f2922] ring-1 ring-[#c9ad72]/60',
    bannerBgClass:
      'bg-[radial-gradient(circle_at_50%_0%,rgba(201,173,114,0.16),transparent_65%),linear-gradient(135deg,#17140d,#0e1411)] border-[#4c3e24]',
  },
  'emerald-night': {
    id: 'emerald-night',
    label: 'زمردي هادئ',
    surfaceClass:
      'bg-gradient-to-b from-[#0c1a14] via-[#09130f] to-[#070d0a] border-[#204231]',
    innerBorderClass: 'border-[#254b38]/80',
    ayahTextClass: 'text-[#eef5ef]',
    mutedTextClass: 'text-[#90b09e]',
    verseMarkerClass: 'text-[#6bd0a5]',
    activeAyahBgClass: 'bg-[#163125] ring-1 ring-[#55c69a]/60',
    bannerBgClass:
      'bg-[radial-gradient(circle_at_50%_0%,rgba(85,198,154,0.18),transparent_65%),linear-gradient(135deg,#12291f,#0b1712)] border-[#2d5d46]',
  },
  'warm-sepia': {
    id: 'warm-sepia',
    label: 'دافئ مريح',
    surfaceClass:
      'bg-gradient-to-b from-[#1d1812] via-[#16120d] to-[#110e0a] border-[#423524]',
    innerBorderClass: 'border-[#4a3c28]/80',
    ayahTextClass: 'text-[#f4ead5]',
    mutedTextClass: 'text-[#b5a389]',
    verseMarkerClass: 'text-[#dfc082]',
    activeAyahBgClass: 'bg-[#2a2217] ring-1 ring-[#dfc082]/60',
    bannerBgClass:
      'bg-[radial-gradient(circle_at_50%_0%,rgba(223,192,130,0.18),transparent_65%),linear-gradient(135deg,#241d13,#15110b)] border-[#5c492e]',
  },
};
