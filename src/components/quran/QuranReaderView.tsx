import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Globe,
  Heart,
  LoaderCircle,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Square,
  Volume2,
} from 'lucide-react';
import {
  JUZ_NAMES,
  QURAN_RECITERS,
  type QuranAyah,
  type QuranBookmark,
  type QuranMetaPayload,
  type QuranReaderMode,
  type QuranReadingTheme,
  type QuranUserSettings,
} from '../../types';
import type { ActiveAudioAyah } from '../../hooks/useQuranAudio';
import type { QuranSegmentResponse } from '../../hooks/useQuranData';
import {
  READING_THEMES,
  revelationLabel,
  toArabicDigits,
} from './QuranUtils';

interface QuranReaderViewProps {
  meta: QuranMetaPayload;
  segment: QuranSegmentResponse | null;
  loading: boolean;
  error: string | null;
  mode: QuranReaderMode;
  value: number;
  highlightAyah: { surahNumber: number; ayahNumber: number } | null;
  settings: QuranUserSettings;
  favoriteKeys: Set<string>;
  bookmarkMap: Map<string, QuranBookmark>;
  activeAudioAyah: ActiveAudioAyah | null;
  isAudioPlaying: boolean;
  audioLoading: boolean;
  audioError: string | null;
  onRetryLoad: () => void;
  onNavigate: (mode: QuranReaderMode, value: number) => void;
  onSelectAyah: (ayah: QuranAyah) => void;
  onUpdateSettings: (partial: Partial<QuranUserSettings>) => void;
  onSaveProgress: (ayah: QuranAyah) => Promise<void>;
  onPlayContinuous: (ayah: QuranAyah, queue: QuranAyah[]) => void;
  onTogglePlayPause: () => void;
  onStopAudio: () => void;
  onAudioNext: () => void;
  onAudioPrev: () => void;
}

export function QuranReaderView({
  meta,
  segment,
  loading,
  error,
  mode,
  value,
  highlightAyah,
  settings,
  favoriteKeys,
  bookmarkMap,
  activeAudioAyah,
  isAudioPlaying,
  audioLoading,
  audioError,
  onRetryLoad,
  onNavigate,
  onSelectAyah,
  onUpdateSettings,
  onSaveProgress,
  onPlayContinuous,
  onTogglePlayPause,
  onStopAudio,
  onAudioNext,
  onAudioPrev,
}: QuranReaderViewProps) {
  const [showSettings, setShowSettings] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [ayahJumpValue, setAyahJumpValue] = useState('');
  const [localHighlight, setLocalHighlight] = useState<{
    surahNumber: number;
    ayahNumber: number;
  } | null>(highlightAyah);
  const ayahRefs = useRef<Map<string, HTMLElement>>(new Map());
  const fullScreenScrollRef = useRef<HTMLDivElement | null>(null);
  const hadNativeFullscreenRef = useRef(false);

  useEffect(() => {
    setLocalHighlight(highlightAyah);
  }, [highlightAyah]);

  // Enter & exit Full-Screen Reading Mode cleanly across desktop & mobile browsers
  const enterFullScreen = useCallback(async () => {
    setIsFullScreen(true);
    setShowSettings(false);
    try {
      const rootEl = document.documentElement;
      if (rootEl.requestFullscreen && !document.fullscreenElement) {
        await rootEl.requestFullscreen();
        hadNativeFullscreenRef.current = Boolean(document.fullscreenElement);
      }
    } catch {
      hadNativeFullscreenRef.current = false;
    }
  }, []);

  const exitFullScreen = useCallback(async () => {
    hadNativeFullscreenRef.current = false;
    setIsFullScreen(false);
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore exit errors
    }
  }, []);

  // Lock background scroll in Full-Screen mode + sync Escape / native fullscreen exit
  useEffect(() => {
    if (!isFullScreen) {
      document.body.style.overflow = '';
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void exitFullScreen();
      }
    };
    const handleFullscreenChange = () => {
      if (document.fullscreenElement) {
        hadNativeFullscreenRef.current = true;
      } else if (hadNativeFullscreenRef.current) {
        hadNativeFullscreenRef.current = false;
        setIsFullScreen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [isFullScreen, exitFullScreen]);

  // Scroll to top of full-screen canvas when changing Surah/Page
  useEffect(() => {
    if (isFullScreen && fullScreenScrollRef.current) {
      fullScreenScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [isFullScreen, mode, value]);

  // Scroll highlighted or playing ayah smoothly into view
  useEffect(() => {
    if (!segment || segment.ayahs.length === 0) return;
    const target = localHighlight;
    if (!target) return;
    const el = ayahRefs.current.get(
      `${target.surahNumber}:${target.ayahNumber}`
    );
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [segment, localHighlight, isFullScreen]);

  const theme =
    READING_THEMES[settings.reading_theme] || READING_THEMES.obsidian;

  const surahLookup = useMemo(() => {
    const map = new Map<number, (typeof meta.surahs)[number]>();
    for (const s of meta.surahs) map.set(s.number, s);
    return map;
  }, [meta.surahs]);

  const maxValueByMode: Record<QuranReaderMode, number> = {
    surah: 114,
    page: 604,
    juz: 30,
    hizbQuarter: 240,
  };

  const canPrev = value > 1;
  const canNext = value < maxValueByMode[mode];

  function getHeaderTitle(): string {
    if (mode === 'surah') {
      return (
        segment?.surahMeta?.name ||
        surahLookup.get(value)?.name ||
        `سورة ${toArabicDigits(value)}`
      );
    }
    if (mode === 'page') {
      return `صفحة ${toArabicDigits(value)}`;
    }
    if (mode === 'juz') {
      return `الجزء ${toArabicDigits(value)} — ${JUZ_NAMES[value - 1] || ''}`;
    }
    const hizb = Math.floor((value - 1) / 4) + 1;
    const q = ((value - 1) % 4) + 1;
    return `الحزب ${toArabicDigits(hizb)} — الربع ${toArabicDigits(q)}`;
  }

  function getNavLabels(): { prev: string; next: string } {
    if (mode === 'surah') {
      return { prev: 'السورة السابقة', next: 'السورة التالية' };
    }
    if (mode === 'page') {
      return { prev: 'الصفحة السابقة', next: 'الصفحة التالية' };
    }
    if (mode === 'juz') {
      return { prev: 'الجزء السابق', next: 'الجزء التالي' };
    }
    return { prev: 'الربع السابق', next: 'الربع التالي' };
  }

  const navLabels = getNavLabels();
  const ayahs = segment?.ayahs || [];

  const surahGroups = useMemo(() => {
    const groups: Array<{
      surahNumber: number;
      surahName: string;
      revelationType?: 'Meccan' | 'Medinan';
      numberOfAyahs?: number;
      ayahs: QuranAyah[];
    }> = [];

    for (const a of ayahs) {
      const last = groups[groups.length - 1];
      if (last && last.surahNumber === a.surahNumber) {
        last.ayahs.push(a);
      } else {
        const sMeta = surahLookup.get(a.surahNumber);
        groups.push({
          surahNumber: a.surahNumber,
          surahName: a.surahName || sMeta?.name || `سورة ${a.surahNumber}`,
          revelationType: a.revelationType || sMeta?.revelationType,
          numberOfAyahs: sMeta?.numberOfAyahs,
          ayahs: [a],
        });
      }
    }
    return groups;
  }, [ayahs, surahLookup]);

  function handleJumpToAyahInSegment(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(ayahJumpValue);
    if (!Number.isInteger(num) || ayahs.length === 0) return;
    const found = ayahs.find((a) => a.numberInSurah === num);
    if (found) {
      setLocalHighlight({
        surahNumber: found.surahNumber,
        ayahNumber: found.numberInSurah,
      });
    }
  }

  const firstAyah = ayahs[0] || null;
  const pageNumbersSummary = useMemo(() => {
    if (ayahs.length === 0) return '';
    const minP = ayahs[0].page;
    const maxP = ayahs[ayahs.length - 1].page;
    return minP === maxP
      ? `ص ${toArabicDigits(minP)}`
      : `ص ${toArabicDigits(minP)}–${toArabicDigits(maxP)}`;
  }, [ayahs]);

  const effectiveFontSize = isFullScreen
    ? Math.max(16, settings.font_size - 1)
    : settings.font_size;

  const adjustFontSize = (delta: number) => {
    const next = Math.max(16, Math.min(40, settings.font_size + delta));
    onUpdateSettings({ font_size: next });
  };

  function renderMushafBody(compactFullScreen: boolean) {
    if (loading) {
      return (
        <div className="rounded-[24px] border border-[#27322c] bg-[#0c110e] py-20 flex flex-col items-center justify-center gap-3 text-[#55c69a]">
          <LoaderCircle size={26} className="animate-spin" />
          <p className="text-[12px] text-[#9eb0a5]">
            جاري تحميل صفحات المصحف الشريف بالرسم العثماني...
          </p>
        </div>
      );
    }

    if (error) {
      return (
        <div className="rounded-[22px] border border-[#543034] bg-[#1c1113] p-5 text-center space-y-3">
          <p className="text-[13px] text-[#eba0a0] leading-[1.8]">{error}</p>
          <button
            type="button"
            onClick={onRetryLoad}
            className="min-h-[44px] px-5 rounded-[12px] bg-[#2a2315] border border-[#c9ad72] text-[#f0d89d] text-[12px] font-bold"
          >
            إعادة المحاولة
          </button>
        </div>
      );
    }

    return (
      <article
        className={`${
          compactFullScreen
            ? 'rounded-[20px] border p-3.5 sm:p-7 max-w-[780px] mx-auto'
            : 'rounded-[26px] border p-3.5 sm:p-5 shadow-[0_18px_48px_rgba(0,0,0,0.55)]'
        } ${theme.surfaceClass}`}
      >
        <div
          className={`${
            compactFullScreen
              ? 'rounded-[16px] border px-3.5 py-4 sm:px-6 sm:py-5 space-y-4'
              : 'rounded-[20px] border p-3 sm:p-4 space-y-5'
          } ${theme.innerBorderClass}`}
        >
          {!compactFullScreen && (
            <p className={`text-center text-[10px] ${theme.mutedTextClass}`}>
              اضغط على أي آية لعرض تفسيرها الموثق أو الاستماع إليها أو حفظها
            </p>
          )}

          {surahGroups.map((group) => (
            <div
              key={`${group.surahNumber}-${group.ayahs[0]?.number}`}
              className="space-y-4"
            >
              {(group.ayahs[0]?.numberInSurah === 1 || mode === 'surah') && (
                <header
                  className={`rounded-[16px] border px-4 py-2.5 text-center space-y-0.5 ${theme.bannerBgClass}`}
                >
                  <div className="text-[10px] tracking-[8px] text-[#c9ad72]">
                    ✦ ✧ ✦
                  </div>
                  <h3 className="font-amiri text-[22px] font-bold text-[#f3dfb0]">
                    {group.surahName}
                  </h3>
                  <p className={`text-[11px] ${theme.mutedTextClass}`}>
                    {revelationLabel(group.revelationType)}
                    {group.numberOfAyahs
                      ? ` • ${toArabicDigits(group.numberOfAyahs)} آية`
                      : ''}
                  </p>
                </header>
              )}

              {settings.view_mode === 'mushaf' && !settings.show_translation ? (
                <div
                  dir="rtl"
                  style={{
                    fontSize: `${effectiveFontSize}px`,
                    lineHeight: compactFullScreen ? 2.15 : 2.25,
                  }}
                  className={`font-mushaf text-justify ${theme.ayahTextClass}`}
                >
                  {group.ayahs.map((ayah) => {
                    const key = `${ayah.surahNumber}:${ayah.numberInSurah}`;
                    const isPlayingHere = activeAudioAyah?.number === ayah.number;
                    const isHighlighted =
                      localHighlight?.surahNumber === ayah.surahNumber &&
                      localHighlight?.ayahNumber === ayah.numberInSurah;
                    const isFav = favoriteKeys.has(key);
                    const isBm = bookmarkMap.has(key);

                    return (
                      <span
                        key={ayah.number}
                        ref={(el) => {
                          if (el) ayahRefs.current.set(key, el);
                          else ayahRefs.current.delete(key);
                        }}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectAyah(ayah)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectAyah(ayah);
                          }
                        }}
                        className={`inline rounded-[8px] px-1 py-0.5 cursor-pointer transition-colors ${
                          isPlayingHere || isHighlighted
                            ? theme.activeAyahBgClass
                            : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <span>{ayah.text}</span>{' '}
                        <span
                          className={`inline-flex items-center gap-0.5 text-[0.78em] font-amiri select-none ${theme.verseMarkerClass}`}
                        >
                          ﴿{toArabicDigits(ayah.numberInSurah)}﴾
                          {isBm && (
                            <Bookmark
                              size={11}
                              fill="currentColor"
                              className="inline text-[#e7ca88]"
                            />
                          )}
                          {isFav && (
                            <Heart
                              size={11}
                              fill="currentColor"
                              className="inline text-[#ea8d8d]"
                            />
                          )}
                        </span>{' '}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  {group.ayahs.map((ayah) => {
                    const key = `${ayah.surahNumber}:${ayah.numberInSurah}`;
                    const isPlayingHere = activeAudioAyah?.number === ayah.number;
                    const isHighlighted =
                      localHighlight?.surahNumber === ayah.surahNumber &&
                      localHighlight?.ayahNumber === ayah.numberInSurah;
                    const isFav = favoriteKeys.has(key);
                    const isBm = bookmarkMap.has(key);

                    return (
                      <div
                        key={ayah.number}
                        ref={(el) => {
                          if (el) ayahRefs.current.set(key, el);
                          else ayahRefs.current.delete(key);
                        }}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectAyah(ayah)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectAyah(ayah);
                          }
                        }}
                        className={`rounded-[16px] border p-3.5 cursor-pointer transition-colors space-y-2.5 ${
                          isPlayingHere || isHighlighted
                            ? `${theme.activeAyahBgClass} border-[#c9ad72]/60`
                            : 'border-white/10 bg-black/20 hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[11px] font-bold ${theme.verseMarkerClass}`}
                          >
                            الآية {toArabicDigits(ayah.numberInSurah)} • ص{' '}
                            {toArabicDigits(ayah.page)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {isBm && (
                              <Bookmark
                                size={13}
                                fill="currentColor"
                                className="text-[#e7ca88]"
                              />
                            )}
                            {isFav && (
                              <Heart
                                size={13}
                                fill="currentColor"
                                className="text-[#ea8d8d]"
                              />
                            )}
                            <span className="text-[10px] text-[#55c69a]">
                              التفسير والخيارات
                            </span>
                          </div>
                        </div>

                        <p
                          style={{
                            fontSize: `${effectiveFontSize}px`,
                            lineHeight: 2.1,
                          }}
                          className={`font-mushaf text-right ${theme.ayahTextClass}`}
                        >
                          {ayah.text}{' '}
                          <span
                            className={`text-[0.8em] ${theme.verseMarkerClass}`}
                          >
                            ﴿{toArabicDigits(ayah.numberInSurah)}﴾
                          </span>
                        </p>

                        {settings.show_translation && ayah.translationText && (
                          <p
                            dir="ltr"
                            className="pt-2 border-t border-white/10 text-left text-[12px] leading-[1.7] text-[#b4c2b9]"
                          >
                            {ayah.translationText}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </article>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Full-Screen Reading Mode Overlay */}
      {isFullScreen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 flex flex-col bg-[#060907] text-[#f1f2ec] zad-fade-in"
        >
          {/* Minimal Slim Top Toolbar */}
          <header className="pt-safe shrink-0 border-b border-[#1d2a22] bg-[#0a0f0c]/95 backdrop-blur-md px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <select
                aria-label="اختيار السورة"
                value={mode === 'surah' ? value : firstAyah?.surahNumber || 1}
                onChange={(e) => onNavigate('surah', Number(e.target.value))}
                className="max-w-[160px] sm:max-w-[220px] h-10 px-2.5 rounded-[11px] border border-[#3a311e] bg-[#14120c] font-amiri text-[16px] font-bold text-[#f0d89d] focus:outline-none focus:border-[#c9ad72]"
              >
                {meta.surahs.map((s) => (
                  <option key={s.number} value={s.number}>
                    {toArabicDigits(s.number)}. {s.name}
                  </option>
                ))}
              </select>
              {firstAyah && (
                <span className="hidden sm:inline text-[11px] text-[#8ea095] whitespace-nowrap">
                  ج {toArabicDigits(firstAyah.juz)} • {pageNumbersSummary}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {/* Font Size Controls (- / +) */}
              <button
                type="button"
                onClick={() => adjustFontSize(-2)}
                aria-label="تصغير الخط"
                className="min-w-[38px] min-h-[38px] rounded-[10px] border border-[#24342b] bg-[#121915] text-[#e4ece7] grid place-items-center"
              >
                <Minus size={14} />
              </button>
              <span className="min-w-[26px] text-center text-[11px] font-bold text-[#c9ad72] tabular-nums">
                {toArabicDigits(effectiveFontSize)}
              </span>
              <button
                type="button"
                onClick={() => adjustFontSize(2)}
                aria-label="تكبير الخط"
                className="min-w-[38px] min-h-[38px] rounded-[10px] border border-[#24342b] bg-[#121915] text-[#e4ece7] grid place-items-center"
              >
                <Plus size={14} />
              </button>

              {firstAyah && (
                <button
                  type="button"
                  onClick={() => void onSaveProgress(firstAyah)}
                  aria-label="حفظ موضع القراءة"
                  title="حفظ موضع القراءة"
                  className="min-w-[38px] min-h-[38px] rounded-[10px] border border-[#24342b] bg-[#121915] text-[#55c69a] grid place-items-center"
                >
                  <MapPin size={15} />
                </button>
              )}

              <button
                type="button"
                onClick={() => void exitFullScreen()}
                className="min-h-[38px] px-2.5 rounded-[10px] border border-[#4a3e25] bg-[#1e1910] text-[#f0d89d] text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
              >
                <Minimize2 size={14} />
                <span>خروج</span>
              </button>
            </div>
          </header>

          {/* Main Full-Viewport Scrollable Quran Area */}
          <div
            ref={fullScreenScrollRef}
            className="flex-1 overflow-y-auto px-2.5 sm:px-6 py-3 sm:py-5"
          >
            {renderMushafBody(true)}
          </div>

          {/* Minimal Bottom Navigation Bar */}
          <footer className="pb-safe shrink-0 border-t border-[#1d2a22] bg-[#0a0f0c]/95 backdrop-blur-md px-3 py-2">
            <div className="max-w-[780px] mx-auto flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={!canPrev}
                onClick={() => canPrev && onNavigate(mode, value - 1)}
                className="min-h-[42px] px-3 rounded-[11px] border border-[#24332b] bg-[#101613] text-[#e4ece7] text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
              >
                <ChevronRight size={15} />
                <span>{navLabels.prev}</span>
              </button>

              <form
                onSubmit={handleJumpToAyahInSegment}
                className="flex items-center gap-1.5"
              >
                <input
                  type="number"
                  min={1}
                  max={6236}
                  value={ayahJumpValue}
                  onChange={(e) => setAyahJumpValue(e.target.value)}
                  placeholder="آية رقم..."
                  className="w-[82px] h-10 px-2.5 rounded-[10px] border border-[#24342b] bg-[#0d1310] text-[11px] text-[#f1f2ec] text-center placeholder:text-[#66776d] focus:outline-none focus:border-[#c9ad72]"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-2.5 rounded-[10px] border border-[#2a3b31] bg-[#131b17] text-[11px] font-semibold text-[#c9ad72]"
                >
                  انتقال
                </button>
              </form>

              <button
                type="button"
                disabled={!canNext}
                onClick={() => canNext && onNavigate(mode, value + 1)}
                className="min-h-[42px] px-3 rounded-[11px] border border-[#4a3e25] bg-[#1a160e] text-[#f0d89d] text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
              >
                <span>{navLabels.next}</span>
                <ChevronLeft size={15} />
              </button>
            </div>
          </footer>
        </div>
      )}

      {/* Top Reader Controls Strip */}
      <div className="rounded-[18px] border border-[#24322a] bg-[#0e1411] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-amiri text-[20px] font-bold text-[#f0d89d] leading-tight truncate">
              {getHeaderTitle()}
            </h2>
            {firstAyah && (
              <span className="block text-[10px] text-[#8ea095] mt-0.5 tabular-nums">
                الجزء {toArabicDigits(firstAyah.juz)} • {pageNumbersSummary}
                {mode === 'surah' && segment?.surahMeta && (
                  <>
                    {' '}
                    • {revelationLabel(segment.surahMeta.revelationType)} •{' '}
                    {toArabicDigits(segment.surahMeta.numberOfAyahs)} آية
                  </>
                )}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {firstAyah && (
              <button
                type="button"
                onClick={() => void onSaveProgress(firstAyah)}
                title="حفظ كبداية موضع القراءة"
                aria-label="حفظ موضع القراءة"
                className="min-w-[40px] min-h-[40px] rounded-[11px] border border-[#24342b] bg-[#131b17] text-[#a8c8b3] grid place-items-center"
              >
                <MapPin size={16} />
              </button>
            )}

            {firstAyah && (
              <button
                type="button"
                onClick={() => {
                  if (isAudioPlaying) {
                    onTogglePlayPause();
                  } else {
                    onPlayContinuous(firstAyah, ayahs);
                  }
                }}
                title="تشغيل التلاوة"
                aria-label="تشغيل التلاوة"
                className={`min-h-[40px] px-2.5 rounded-[11px] border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                  isAudioPlaying
                    ? 'bg-[#1a3e2e] border-[#3d7c5c] text-[#9de3be]'
                    : 'bg-[#2a2315] border-[#5f4d2c] text-[#f0d89d]'
                }`}
              >
                {isAudioPlaying ? <Pause size={14} /> : <Play size={14} />}
                <span>{isAudioPlaying ? 'إيقاف' : 'استماع'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              aria-label="إعدادات القراءة والمصحف"
              className={`min-w-[40px] min-h-[40px] rounded-[11px] border grid place-items-center transition-colors ${
                showSettings
                  ? 'bg-[#1b3c2d] border-[#428162] text-[#a5e1bd]'
                  : 'bg-[#131b17] border-[#24342b] text-[#c7d3cb]'
              }`}
            >
              <SlidersHorizontal size={16} />
            </button>
          </div>
        </div>

        {/* Dedicated Full-Screen Mushaf + Direct Ayah Jump Row */}
        <div className="flex items-center gap-2 pt-1.5 border-t border-white/5">
          <button
            type="button"
            onClick={() => void enterFullScreen()}
            className="min-h-[40px] px-3 rounded-[11px] border border-[#c9ad72]/60 bg-gradient-to-l from-[#282112] to-[#171b16] hover:border-[#c9ad72] text-[#f0d89d] text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <Maximize2 size={14} />
            <span>تكبير المصحف</span>
          </button>

          {ayahs.length > 0 && (
            <form
              onSubmit={handleJumpToAyahInSegment}
              className="flex-1 flex items-center gap-1.5 min-w-0"
            >
              <input
                type="number"
                min={1}
                max={6236}
                value={ayahJumpValue}
                onChange={(e) => setAyahJumpValue(e.target.value)}
                placeholder="آية رقم..."
                className="flex-1 min-w-0 h-10 px-2.5 rounded-[10px] border border-[#212f27] bg-[#0a0f0c] text-[11px] text-[#f1f2ec] placeholder:text-[#637369] focus:outline-none focus:border-[#c9ad72]"
              />
              <button
                type="submit"
                className="min-h-[40px] px-2.5 rounded-[10px] border border-[#2a3b31] bg-[#131b17] text-[11px] font-semibold text-[#c9ad72] shrink-0"
              >
                انتقال
              </button>
            </form>
          )}
        </div>

        {/* Collapsible Reading Settings Panel */}
        {showSettings && (
          <div className="pt-2.5 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#b8c6bd]">
                حجم الخط ({toArabicDigits(settings.font_size)})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => adjustFontSize(-2)}
                  aria-label="تصغير الخط"
                  className="min-w-[40px] min-h-[38px] rounded-[10px] border border-[#25352c] bg-[#131b17] text-[#e4ece7] grid place-items-center"
                >
                  <Minus size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => adjustFontSize(2)}
                  aria-label="تكبير الخط"
                  className="min-w-[40px] min-h-[38px] rounded-[10px] border border-[#25352c] bg-[#131b17] text-[#e4ece7] grid place-items-center"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#b8c6bd]">
                نمط العرض
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'mushaf' as const, label: 'مصحف متصل' },
                  { id: 'ayah' as const, label: 'آية بآية' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ view_mode: opt.id })}
                    className={`min-h-[38px] px-3 rounded-[10px] text-[11px] font-semibold border ${
                      settings.view_mode === opt.id
                        ? 'bg-[#2a2315] border-[#c9ad72] text-[#f0d89d]'
                        : 'bg-[#121915] border-[#223029] text-[#95a69c]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-[#b8c6bd]">
                وضع القراءة الليلي
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(Object.keys(READING_THEMES) as QuranReadingTheme[]).map(
                  (themeKey) => {
                    const t = READING_THEMES[themeKey];
                    const active = settings.reading_theme === themeKey;
                    return (
                      <button
                        key={themeKey}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({ reading_theme: themeKey })
                        }
                        className={`min-h-[38px] px-2 rounded-[10px] text-[11px] font-semibold border ${
                          active
                            ? 'bg-[#1b3c2d] border-[#55c69a] text-[#dbf3e3]'
                            : 'bg-[#121915] border-[#223029] text-[#95a69c]'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    show_translation: !settings.show_translation,
                  })
                }
                className={`min-h-[40px] px-3 rounded-[10px] border text-[11px] font-semibold flex items-center gap-1.5 ${
                  settings.show_translation
                    ? 'bg-[#1b3c2d] border-[#3d7c5c] text-[#a5e1bd]'
                    : 'bg-[#121915] border-[#223029] text-[#95a69c]'
                }`}
              >
                <Globe size={14} />
                <span>ترجمة المعاني (EN)</span>
              </button>

              <select
                aria-label="اختيار القارئ"
                value={settings.preferred_reciter}
                onChange={(e) =>
                  onUpdateSettings({ preferred_reciter: e.target.value })
                }
                className="flex-1 min-w-0 h-10 px-2.5 rounded-[10px] border border-[#24342b] bg-[#0b100e] text-[11px] text-[#f1f2ec] focus:outline-none focus:border-[#c9ad72]"
              >
                {QURAN_RECITERS.map((r) => (
                  <option key={r.id} value={r.id}>
                    القارئ: {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Audio Player Bar */}
      {(activeAudioAyah || audioError) && (
        <div className="sticky top-[62px] z-20 rounded-[16px] border border-[#3a5547] bg-[#0e1914]/95 backdrop-blur-md px-3.5 py-2.5 shadow-[0_12px_28px_rgba(0,0,0,0.65)] space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-[10px] bg-[#1a3e2e] text-[#55c69a] grid place-items-center shrink-0">
                {audioLoading ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Volume2 size={15} />
                )}
              </span>
              <div className="min-w-0">
                <b className="block text-[11px] font-bold text-[#f1f2ec] truncate">
                  {activeAudioAyah
                    ? `${activeAudioAyah.surahName} • آية ${toArabicDigits(
                        activeAudioAyah.numberInSurah
                      )}`
                    : 'التلاوة الصوتية'}
                </b>
                <span className="block text-[10px] text-[#9eb4a7] truncate">
                  {QURAN_RECITERS.find((r) => r.id === settings.preferred_reciter)
                    ?.name || 'مشاري العفاسي'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onAudioPrev}
                aria-label="الآية السابقة"
                className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[#24392e] bg-[#13221b] text-[#c7d7cd] grid place-items-center"
              >
                <ChevronRight size={15} />
              </button>
              <button
                type="button"
                onClick={onTogglePlayPause}
                aria-label={isAudioPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                className="min-w-[40px] min-h-[36px] rounded-[9px] bg-[#247656] text-white grid place-items-center"
              >
                {isAudioPlaying ? <Pause size={15} /> : <Play size={15} />}
              </button>
              <button
                type="button"
                onClick={onAudioNext}
                aria-label="الآية التالية"
                className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[#24392e] bg-[#13221b] text-[#c7d7cd] grid place-items-center"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                onClick={onStopAudio}
                aria-label="إيقاف الصوت"
                className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[#3c2427] bg-[#1e1214] text-[#e39191] grid place-items-center"
              >
                <Square size={13} />
              </button>
            </div>
          </div>

          {audioError && (
            <p className="text-[11px] text-[#eba0a0]">{audioError}</p>
          )}
        </div>
      )}

      {/* Normal Mushaf Reading Canvas */}
      {renderMushafBody(false)}

      {/* Previous / Next Surah / Page / Juz / Quarter Navigation */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={!canPrev}
          onClick={() => canPrev && onNavigate(mode, value - 1)}
          className="min-h-[48px] px-3 rounded-[14px] border border-[#24332b] bg-[#101613] text-[#e4ece7] text-[12px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          <ChevronRight size={16} />
          <span>{navLabels.prev}</span>
        </button>

        <button
          type="button"
          disabled={!canNext}
          onClick={() => canNext && onNavigate(mode, value + 1)}
          className="min-h-[48px] px-3 rounded-[14px] border border-[#4a3e25] bg-[#1a160e] text-[#f0d89d] text-[12px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          <span>{navLabels.next}</span>
          <ChevronLeft size={16} />
        </button>
      </div>
    </div>
  );
}
