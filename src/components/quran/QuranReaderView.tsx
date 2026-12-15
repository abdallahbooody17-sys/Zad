import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Heart,
  LoaderCircle,
  Minus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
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
import { CustomSelectSheet } from '../CustomSelectSheet';
import {
  BISMILLAH_UTHMANI,
  READING_THEMES,
  revelationLabel,
  splitInlineBismillah,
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
  onExitReader: () => void;
  onRetryLoad: () => void;
  onNavigate: (mode: QuranReaderMode, value: number) => void;
  onSelectAyah: (ayah: QuranAyah) => void;
  onUpdateSettings: (partial: Partial<QuranUserSettings>) => void;
  onTogglePlayPause: () => void;
  onStopAudio: () => void;
  onAudioNext: () => void;
  onAudioPrev: () => void;
}

const MUSHAF_LINE_HEIGHT = 1.72;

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
  onExitReader,
  onRetryLoad,
  onNavigate,
  onSelectAyah,
  onUpdateSettings,
  onTogglePlayPause,
  onStopAudio,
  onAudioNext,
  onAudioPrev,
}: QuranReaderViewProps) {
  const [showDisplaySettings, setShowDisplaySettings] = useState(false);
  const [showGestureHint, setShowGestureHint] = useState(true);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [layoutTick, setLayoutTick] = useState(0);
  const [fittedFontSize, setFittedFontSize] = useState<number>(() =>
    Math.max(15, Math.min(26, settings.font_size || 20))
  );
  const [localHighlight, setLocalHighlight] = useState<{
    surahNumber: number;
    ayahNumber: number;
  } | null>(highlightAyah);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(
    null
  );
  const isSwipingRef = useRef(false);
  const suppressTapUntilRef = useRef(0);

  useEffect(() => {
    setLocalHighlight(highlightAyah);
  }, [highlightAyah]);

  // Brief unobtrusive hint on opening the full-screen Mushaf
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowGestureHint(false);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, []);

  const ayahs = segment?.ayahs || [];
  const firstAyah = ayahs[0] || null;
  const currentPageNumber =
    mode === 'page' ? value : firstAyah?.page || 1;
  const currentJuz = firstAyah?.juz || 1;
  const currentHizb = firstAyah ? Math.ceil(firstAyah.hizbQuarter / 4) : 1;

  const maxValueByMode: Record<QuranReaderMode, number> = {
    surah: 114,
    page: 604,
    juz: 30,
    hizbQuarter: 240,
  };

  const canPrev = value > 1;
  const canNext = value < maxValueByMode[mode];

  const goPrevPage = useCallback(() => {
    if (canPrev) {
      onNavigate('page', currentPageNumber - 1);
    }
  }, [canPrev, currentPageNumber, onNavigate]);

  const goNextPage = useCallback(() => {
    if (canNext) {
      onNavigate('page', currentPageNumber + 1);
    }
  }, [canNext, currentPageNumber, onNavigate]);

  // Lock background scroll & wire keyboard navigation
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showDisplaySettings) {
          setShowDisplaySettings(false);
        } else {
          onExitReader();
        }
      } else if (e.key === 'ArrowLeft') {
        // In RTL Mushaf, left arrow moves to next page
        goNextPage();
      } else if (e.key === 'ArrowRight') {
        // In RTL Mushaf, right arrow moves to previous page
        goPrevPage();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [goNextPage, goPrevPage, onExitReader, showDisplaySettings]);

  const hasSegmentReady = Boolean(!loading && !error && segment && segment.ayahs.length > 0);

  // Re-calculate auto-fit font size when container dimensions or web fonts settle
  useEffect(() => {
    const bump = () => setLayoutTick((t) => t + 1);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && viewportRef.current) {
      observer = new ResizeObserver(bump);
      observer.observe(viewportRef.current);
    }

    window.addEventListener('resize', bump);

    if (typeof document !== 'undefined' && document.fonts) {
      void document.fonts.ready.then(bump);
      document.fonts.addEventListener?.('loadingdone', bump);
    }

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', bump);
      if (typeof document !== 'undefined' && document.fonts) {
        document.fonts.removeEventListener?.('loadingdone', bump);
      }
    };
  }, [hasSegmentReady]);

  // Dynamic binary-search auto-fit font sizing so 100% of page lines fit inside 100dvh without scroll or clipping
  useLayoutEffect(() => {
    if (loading || error || !segment || segment.ayahs.length === 0) return;
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    const availableHeight = viewport.clientHeight;
    if (availableHeight < 80) return;

    const userPref = settings.font_size || 24;
    const maxCeiling =
      userPref < 24
        ? Math.max(13, userPref)
        : Math.min(38, Math.max(32, userPref + 8));
    const minFloor = 10.5;

    let low = minFloor;
    let high = maxCeiling;
    let best = minFloor;

    for (let i = 0; i < 12; i++) {
      const mid = (low + high) / 2;
      content.style.fontSize = `${mid.toFixed(2)}px`;
      if (content.scrollHeight <= availableHeight - 2) {
        best = mid;
        low = mid;
      } else {
        high = mid;
      }
    }

    let finalSize = Math.max(minFloor, Math.floor(best * 4) / 4);
    content.style.fontSize = `${finalSize}px`;

    if (content.scrollHeight > availableHeight && finalSize > minFloor) {
      finalSize = Math.max(minFloor, finalSize - 0.5);
      content.style.fontSize = `${finalSize}px`;
    }

    setFittedFontSize(finalSize);
  }, [
    loading,
    error,
    segment,
    settings.font_size,
    layoutTick,
    activeAudioAyah,
    audioError,
  ]);

  const theme =
    READING_THEMES[settings.reading_theme] || READING_THEMES.obsidian;

  const surahLookup = useMemo(() => {
    const map = new Map<number, (typeof meta.surahs)[number]>();
    for (const s of meta.surahs) map.set(s.number, s);
    return map;
  }, [meta.surahs]);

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

  const surahsInPageTitle = useMemo(() => {
    if (surahGroups.length === 0) {
      return `صفحة ${toArabicDigits(currentPageNumber)}`;
    }
    return surahGroups.map((g) => g.surahName).join(' • ');
  }, [surahGroups, currentPageNumber]);

  const adjustFontSize = (delta: number) => {
    const next = Math.max(16, Math.min(40, settings.font_size + delta));
    onUpdateSettings({ font_size: next });
  };

  // Touch swipe handlers for RTL Mushaf page turning
  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
    isSwipingRef.current = false;
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;

    if (!isSwipingRef.current) {
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.1) {
        isSwipingRef.current = true;
      } else {
        return;
      }
    }

    // RTL Mushaf: dragging right (dx > 0) turns toward next page; dragging left (dx < 0) turns toward previous page
    const resistance =
      (dx > 0 && !canNext) || (dx < 0 && !canPrev) ? 0.22 : 0.72;
    const clamped = Math.max(-110, Math.min(110, dx * resistance));
    setDragOffsetX(clamped);
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartRef.current.x;
    const dx = endX - touchStartRef.current.x;
    const elapsed = Date.now() - touchStartRef.current.time;
    const wasSwiping = isSwipingRef.current;

    touchStartRef.current = null;
    isSwipingRef.current = false;
    setDragOffsetX(0);

    if (!wasSwiping) return;

    suppressTapUntilRef.current = Date.now() + 260;

    const threshold = elapsed < 260 ? 30 : 54;
    if (dx > threshold && canNext) {
      goNextPage();
    } else if (dx < -threshold && canPrev) {
      goPrevPage();
    }
  };

  const handleCanvasTap = () => {
    if (Date.now() < suppressTapUntilRef.current) return;
    setShowGestureHint(false);
    if (showDisplaySettings) {
      setShowDisplaySettings(false);
    }
  };

  const handleAyahTap = (e: MouseEvent, ayah: QuranAyah) => {
    if (Date.now() < suppressTapUntilRef.current) return;
    e.stopPropagation();
    setShowGestureHint(false);
    if (showDisplaySettings) {
      setShowDisplaySettings(false);
      return;
    }
    onSelectAyah(ayah);
  };

  const outerBgByTheme: Record<QuranReadingTheme, string> = {
    obsidian: 'bg-[#070a08]',
    'emerald-night': 'bg-[#060f0b]',
    'warm-sepia': 'bg-[#110d09]',
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      dir="rtl"
      className={`fixed inset-0 z-[70] h-[100dvh] w-full overflow-hidden flex flex-col select-none text-[#f1f2ec] zad-fade-in ${
        outerBgByTheme[settings.reading_theme] || outerBgByTheme.obsidian
      }`}
    >
      {/* 1. Always-Visible Slim Top Bar (Exit + Surah Info + Font Settings) */}
      <div className="shrink-0 relative z-30 pt-safe">
        <header className="border-b border-[#1c2921] bg-[#0a0f0c]/95 backdrop-blur-md px-3 py-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExitReader}
            className="min-h-[42px] px-3 rounded-[12px] border border-[#2a4536] bg-[#14231b] hover:border-[#4b8667] text-[#e5f5ec] text-[13px] font-bold flex items-center gap-1 shrink-0 transition-colors"
          >
            <ChevronRight size={17} className="text-[#55c69a]" />
            <span>خروج</span>
          </button>

          <div className="min-w-0 text-center flex-1 px-1">
            <h1 className="font-amiri text-[18px] sm:text-[21px] font-bold text-[#f0d89d] leading-tight truncate">
              {surahsInPageTitle}
            </h1>
            <span className="block text-[11px] text-[#9eb0a5] tabular-nums truncate">
              صفحة {toArabicDigits(currentPageNumber)} من ٦٠٤
              {firstAyah
                ? ` • الجزء ${toArabicDigits(currentJuz)} • الحزب ${toArabicDigits(
                    currentHizb
                  )}`
                : ''}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowDisplaySettings((prev) => !prev)}
            aria-label="حجم الخط واللون"
            className={`min-h-[42px] px-3 rounded-[12px] border text-[13px] font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
              showDisplaySettings
                ? 'bg-[#1b3c2d] border-[#55c69a] text-[#e4f9ee]'
                : 'bg-[#121915] border-[#25352c] text-[#d6e2db]'
            }`}
          >
            {showDisplaySettings ? (
              <X size={16} />
            ) : (
              <SlidersHorizontal size={16} />
            )}
            <span>الخط</span>
          </button>
        </header>

        {/* Display Settings Popover (floats right below top header without pushing Mushaf text) */}
        {showDisplaySettings && (
          <div className="absolute top-full inset-x-0 z-30 border-b border-[#223229] bg-[#0d1410]/98 backdrop-blur-md px-4 py-3.5 space-y-3 shadow-[0_14px_32px_rgba(0,0,0,0.75)]">
            <div className="max-w-[760px] mx-auto space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-bold text-[#e5efe8]">
                  الحد الأقصى للخط ({toArabicDigits(settings.font_size)})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => adjustFontSize(-2)}
                    aria-label="تصغير الخط"
                    className="min-h-[44px] px-4 rounded-[12px] border border-[#2a3b31] bg-[#141d18] text-[#f1f2ec] text-[14px] font-bold flex items-center gap-1"
                  >
                    <Minus size={16} />
                    <span>تصغير</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustFontSize(2)}
                    aria-label="تكبير الخط"
                    className="min-h-[44px] px-4 rounded-[12px] border border-[#3a6c52] bg-[#173225] text-[#e4f9ee] text-[14px] font-bold flex items-center gap-1"
                  >
                    <Plus size={16} />
                    <span>تكبير</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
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
                        className={`min-h-[44px] px-2 rounded-[12px] text-[13px] font-bold border transition-colors ${
                          active
                            ? 'bg-[#1b3c2d] border-[#55c69a] text-[#e4f9ee]'
                            : 'bg-[#121915] border-[#223029] text-[#a5b5ab]'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  }
                )}
              </div>

              <div>
                <CustomSelectSheet
                  ariaLabel="اختيار القارئ"
                  value={settings.preferred_reciter}
                  options={QURAN_RECITERS.map((r) => ({
                    value: r.id,
                    label: r.name,
                  }))}
                  onChange={(val) =>
                    onUpdateSettings({ preferred_reciter: val })
                  }
                  title="اختيار قارئ التلاوة"
                  searchable={false}
                  triggerLabel={`القارئ: ${
                    QURAN_RECITERS.find(
                      (r) => r.id === settings.preferred_reciter
                    )?.name || 'القارئ'
                  }`}
                  triggerClassName="w-full min-h-[44px] px-3.5 rounded-[12px] border border-[#2a3b31] bg-[#0b100e] text-[13px] font-semibold text-[#f0d89d]"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Full-Screen 100dvh Auto-Fitted Mushaf Body (NO vertical scroll) */}
      <div
        onClick={handleCanvasTap}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 min-h-0 overflow-hidden overscroll-contain flex flex-col px-1.5 sm:px-5 py-1.5 sm:py-2.5 relative"
      >
        {/* Subtle drag edge feedback while swiping */}
        {Math.abs(dragOffsetX) > 22 && (
          <div
            className={`pointer-events-none fixed top-1/2 -translate-y-1/2 z-20 px-3 py-1.5 rounded-full bg-[#13221a]/90 border border-[#55c69a]/60 text-[12px] font-bold text-[#e6f5ec] shadow-lg ${
              dragOffsetX > 0 ? 'left-3' : 'right-3'
            }`}
          >
            {dragOffsetX > 0
              ? canNext
                ? 'الصفحة التالية'
                : 'نهاية المصحف'
              : canPrev
                ? 'الصفحة السابقة'
                : 'بداية المصحف'}
          </div>
        )}

        <div
          style={{
            transform: dragOffsetX ? `translateX(${dragOffsetX}px)` : undefined,
            transition: dragOffsetX ? 'none' : 'transform 180ms ease-out',
          }}
          className="flex-1 min-h-0 w-full max-w-[760px] mx-auto flex flex-col"
        >
          {loading ? (
            <div className="flex-1 min-h-0 rounded-[20px] border border-[#27322c] bg-[#0c110e] flex flex-col items-center justify-center gap-3 text-[#55c69a]">
              <LoaderCircle size={28} className="animate-spin" />
              <p className="text-[14px] text-[#9eb0a5]">
                جاري تحميل صفحة {toArabicDigits(currentPageNumber)}...
              </p>
            </div>
          ) : error ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex-1 min-h-0 rounded-[20px] border border-[#543034] bg-[#1c1113] p-6 flex flex-col items-center justify-center text-center space-y-4"
            >
              <p className="text-[14px] text-[#eba0a0] leading-[1.8]">{error}</p>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onRetryLoad}
                  className="min-h-[48px] px-6 rounded-[14px] bg-[#2a2315] border border-[#c9ad72] text-[#f0d89d] text-[14px] font-bold"
                >
                  إعادة المحاولة
                </button>
                <button
                  type="button"
                  onClick={onExitReader}
                  className="min-h-[48px] px-5 rounded-[14px] border border-[#2a3b31] bg-[#111914] text-[#dce4de] text-[14px] font-bold"
                >
                  رجوع
                </button>
              </div>
            </div>
          ) : (
            <article
              className={`flex-1 min-h-0 overflow-hidden rounded-[18px] border p-2 sm:p-4 shadow-[0_14px_40px_rgba(0,0,0,0.55)] flex flex-col ${theme.surfaceClass}`}
            >
              <div
                className={`flex-1 min-h-0 overflow-hidden rounded-[14px] border px-2.5 sm:px-5 py-2 sm:py-3 flex flex-col ${theme.innerBorderClass}`}
              >
                {/* Exact measured box that fits 100% of the page's lines without vertical scroll */}
                <div
                  ref={viewportRef}
                  className="flex-1 min-h-0 overflow-hidden flex flex-col justify-center"
                >
                  <div
                    ref={contentRef}
                    style={{ fontSize: `${fittedFontSize}px` }}
                    className="w-full"
                  >
                    {surahGroups.map((group, groupIdx) => {
                      const startsSurah = group.ayahs[0]?.numberInSurah === 1;
                      const showBismillahBanner =
                        startsSurah &&
                        group.surahNumber !== 1 &&
                        group.surahNumber !== 9;

                      return (
                        <div
                          key={`${group.surahNumber}-${group.ayahs[0]?.number}`}
                          style={{
                            marginTop: groupIdx > 0 ? '0.38em' : undefined,
                          }}
                        >
                          {startsSurah && (
                            <header
                              style={{
                                padding: '0.26em 0.6em',
                                marginBottom: '0.25em',
                              }}
                              className={`rounded-[12px] border text-center ${theme.bannerBgClass}`}
                            >
                              <h2
                                style={{ fontSize: '1.05em', lineHeight: 1.3 }}
                                className="font-amiri font-bold text-[#f3dfb0]"
                              >
                                {group.surahName}
                              </h2>
                              <p
                                style={{ fontSize: '0.52em', lineHeight: 1.3 }}
                                className={theme.mutedTextClass}
                              >
                                {revelationLabel(group.revelationType)}
                                {group.numberOfAyahs
                                  ? ` • ${toArabicDigits(group.numberOfAyahs)} آية`
                                  : ''}
                              </p>
                            </header>
                          )}

                          {showBismillahBanner && (
                            <p
                              style={{
                                fontSize: '0.94em',
                                lineHeight: 1.45,
                                marginBottom: '0.18em',
                              }}
                              className="font-mushaf text-center text-[#f0d89d]"
                              dir="rtl"
                            >
                              {BISMILLAH_UTHMANI}
                            </p>
                          )}

                          <div
                            dir="rtl"
                            style={{
                              fontSize: '1em',
                              lineHeight: MUSHAF_LINE_HEIGHT,
                              textAlignLast: 'center',
                            }}
                            className={`font-mushaf text-justify ${theme.ayahTextClass}`}
                          >
                            {group.ayahs.map((ayah) => {
                              const key = `${ayah.surahNumber}:${ayah.numberInSurah}`;
                              const isPlayingHere =
                                activeAudioAyah?.number === ayah.number;
                              const isHighlighted =
                                localHighlight?.surahNumber === ayah.surahNumber &&
                                localHighlight?.ayahNumber === ayah.numberInSurah;
                              const isFav = favoriteKeys.has(key);
                              const isBm = bookmarkMap.has(key);
                              const { displayText } = splitInlineBismillah(
                                ayah.text,
                                ayah.surahNumber,
                                ayah.numberInSurah
                              );

                              return (
                                <span
                                  key={ayah.number}
                                  role="button"
                                  tabIndex={0}
                                  onClick={(e) => handleAyahTap(e, ayah)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      onSelectAyah(ayah);
                                    }
                                  }}
                                  className={`inline rounded-[6px] px-[0.08em] cursor-pointer transition-colors ${
                                    isPlayingHere || isHighlighted
                                      ? theme.activeAyahBgClass
                                      : 'active:bg-white/[0.06]'
                                  }`}
                                >
                                  <span>{displayText}</span>{' '}
                                  <span
                                    className={`inline-flex items-center gap-[0.12em] text-[0.78em] font-amiri whitespace-nowrap select-none ${theme.verseMarkerClass}`}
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
                        </div>
                      );
                    })}
                  </div>
                </div>

              </div>
            </article>
          )}
        </div>

        {/* Auto-fading discreet hint above bottom nav when first entering */}
        {showGestureHint && !loading && !error && (
          <div className="pointer-events-none fixed bottom-[70px] inset-x-0 z-20 flex justify-center px-4 zad-fade-in">
            <span className="px-3.5 py-1.5 rounded-full bg-[#0d1511]/90 border border-[#2a3f33] text-[11px] font-semibold text-[#cbe0d4] shadow-[0_8px_22px_rgba(0,0,0,0.65)]">
              اسحب للتقليب • اضغط على أي آية للتفسير أو التلاوة
            </span>
          </div>
        )}
      </div>

      {/* Slim Audio Bar (only visible while audio is actively playing or errored) */}
      {(activeAudioAyah || audioError) && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="shrink-0 border-t border-[#294435] bg-[#0e1914] px-3 py-1.5"
        >
          <div className="max-w-[780px] mx-auto space-y-1">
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
                  <b className="block text-[12px] font-bold text-[#f1f2ec] truncate">
                    {activeAudioAyah
                      ? `${activeAudioAyah.surahName} • آية ${toArabicDigits(
                          activeAudioAyah.numberInSurah
                        )}`
                      : 'التلاوة الصوتية'}
                  </b>
                  <span className="block text-[11px] text-[#9eb4a7] truncate">
                    {QURAN_RECITERS.find(
                      (r) => r.id === settings.preferred_reciter
                    )?.name || 'مشاري العفاسي'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onAudioPrev}
                  aria-label="الآية السابقة"
                  className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#24392e] bg-[#13221b] text-[#c7d7cd] grid place-items-center"
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlayPause}
                  aria-label={isAudioPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                  className="min-w-[44px] min-h-[40px] rounded-[10px] bg-[#247656] text-white grid place-items-center"
                >
                  {isAudioPlaying ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <button
                  type="button"
                  onClick={onAudioNext}
                  aria-label="الآية التالية"
                  className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#24392e] bg-[#13221b] text-[#c7d7cd] grid place-items-center"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={onStopAudio}
                  aria-label="إيقاف الصوت"
                  className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#3c2427] bg-[#1e1214] text-[#e39191] grid place-items-center"
                >
                  <Square size={14} />
                </button>
              </div>
            </div>
            {audioError && (
              <p className="text-[11px] text-[#eba0a0]">{audioError}</p>
            )}
          </div>
        </div>
      )}

      {/* 3. Always-Visible Slim Bottom Page Navigation Bar (Previous / Page / Next) */}
      <footer
        onClick={(e) => e.stopPropagation()}
        className="shrink-0 pb-safe border-t border-[#1c2921] bg-[#0a0f0c]/95 backdrop-blur-md px-3 py-1.5"
      >
        <div className="max-w-[780px] mx-auto grid grid-cols-3 items-center gap-2">
          <button
            type="button"
            disabled={!canPrev}
            onClick={goPrevPage}
            className="min-h-[44px] px-3 rounded-[12px] border border-[#26382e] bg-[#111914] text-[#e4ece7] text-[13px] font-bold flex items-center justify-center gap-1 disabled:opacity-40 whitespace-nowrap"
          >
            <ChevronRight size={16} />
            <span>السابقة</span>
          </button>

          <span className="text-center text-[13px] font-bold text-[#c9ad72] tabular-nums">
            {toArabicDigits(currentPageNumber)} / ٦٠٤
          </span>

          <button
            type="button"
            disabled={!canNext}
            onClick={goNextPage}
            className="min-h-[44px] px-3 rounded-[12px] border border-[#4a3e25] bg-[#1a160e] text-[#f0d89d] text-[13px] font-bold flex items-center justify-center gap-1 disabled:opacity-40 whitespace-nowrap"
          >
            <span>التالية</span>
            <ChevronLeft size={16} />
          </button>
        </div>
      </footer>
    </div>,
    document.body
  );
}
