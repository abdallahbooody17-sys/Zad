import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Download,
  Headphones,
  LoaderCircle,
  Search,
} from 'lucide-react';
import { useQuranAudio } from '../../hooks/useQuranAudio';
import {
  useQuranData,
  type QuranSegmentResponse,
} from '../../hooks/useQuranData';
import type {
  QuranAyah,
  QuranFavorite,
  QuranReaderMode,
  QuranSearchMatch,
  QuranUserSettings,
} from '../../types';
import { pauseBackgroundSurahAudio } from '../../utils/quranSurahPlayer';
import { CustomSelectSheet } from '../CustomSelectSheet';
import { AyahDetailModal } from './AyahDetailModal';
import { QuranAudioView } from './QuranAudioView';
import { QuranIndexView } from './QuranIndexView';
import { QuranReaderView } from './QuranReaderView';
import { QuranSavedView } from './QuranSavedView';
import { QuranSearchView } from './QuranSearchView';
import { toArabicDigits } from './QuranUtils';

export type QuranSectionView = 'home' | 'reader' | 'index' | 'audio' | 'saved' | 'search';

interface QuranSectionProps {
  userKey: string;
  getAuthHeaders: () => Promise<Record<string, string>>;
  initialJump?: { surah: number; ayah?: number } | null;
  openAudioNonce?: number;
  onViewChange?: (view: QuranSectionView) => void;
  onNotifyToast: (msg: string) => void;
  onProgressSaved?: () => void;
}

const VIEW_TITLES: Record<Exclude<QuranSectionView, 'home' | 'reader'>, string> = {
  index: 'تصفح السور والأجزاء',
  audio: 'الاستماع للقرآن',
  saved: 'العلامات المرجعية',
  search: 'البحث في القرآن',
};

export function QuranSection({
  userKey,
  getAuthHeaders,
  initialJump,
  openAudioNonce = 0,
  onViewChange,
  onNotifyToast,
  onProgressSaved,
}: QuranSectionProps) {
  const quran = useQuranData(userKey, getAuthHeaders);
  const audio = useQuranAudio(quran.settings.preferred_reciter);

  const [activeView, setActiveView] = useState<QuranSectionView>(
    openAudioNonce > 0
      ? 'audio'
      : initialJump && initialJump.surah >= 1
      ? 'reader'
      : 'home'
  );
  const lastAudioNonceRef = useRef(openAudioNonce);

  useEffect(() => {
    onViewChange?.(activeView);
  }, [activeView, onViewChange]);

  useEffect(() => {
    if (openAudioNonce > 0 && openAudioNonce !== lastAudioNonceRef.current) {
      lastAudioNonceRef.current = openAudioNonce;
      setActiveView('audio');
    }
  }, [openAudioNonce]);

  useEffect(() => {
    const handleSurahPlay = () => {
      audio.stopAudio();
    };
    window.addEventListener('zad:surah-audio-play', handleSurahPlay);
    return () => {
      window.removeEventListener('zad:surah-audio-play', handleSurahPlay);
    };
  }, [audio.stopAudio]);
  const [readerReturnView, setReaderReturnView] =
    useState<Exclude<QuranSectionView, 'reader'>>('home');

  const [readerMode, setReaderMode] = useState<QuranReaderMode>('page');
  const [readerValue, setReaderValue] = useState<number>(1);
  const [highlightAyah, setHighlightAyah] = useState<{
    surahNumber: number;
    ayahNumber: number;
  } | null>(null);

  const [segment, setSegment] = useState<QuranSegmentResponse | null>(null);
  const [segmentLoading, setSegmentLoading] = useState(true);
  const [segmentError, setSegmentError] = useState<string | null>(null);
  const [locatingPage, setLocatingPage] = useState(false);

  const [selectedAyah, setSelectedAyah] = useState<QuranAyah | null>(null);
  const [appliedInitialRestore, setAppliedInitialRestore] = useState(false);

  // Quick Access state (bottom card on Quran home screen)
  const [quickSurah, setQuickSurah] = useState<string>('1');
  const [quickPage, setQuickPage] = useState<string>('1');
  const [quickTarget, setQuickTarget] = useState<'surah' | 'page'>('page');
  const [quickSyncedFromProgress, setQuickSyncedFromProgress] = useState(false);

  const lastAutoSavedPageRef = useRef<number | null>(null);
  const hasUserNavigatedRef = useRef(false);

  const openPage = useCallback(
    (
      pageNumber: number,
      highlight?: { surahNumber: number; ayahNumber: number },
      fromView?: Exclude<QuranSectionView, 'reader'>
    ) => {
      const safePage = Math.max(1, Math.min(604, Math.round(pageNumber) || 1));
      setReaderReturnView(
        fromView ?? (activeView === 'reader' ? readerReturnView : activeView)
      );
      setReaderMode('page');
      setReaderValue(safePage);
      setHighlightAyah(highlight ?? null);
      setActiveView('reader');
    },
    [activeView, readerReturnView]
  );

  const locateAndOpenPage = useCallback(
    async (
      params: {
        mode?: 'surah' | 'juz' | 'hizbQuarter' | 'ayah';
        value?: number;
        surah?: number;
        ayah?: number;
      },
      fromView?: Exclude<QuranSectionView, 'reader'>
    ) => {
      hasUserNavigatedRef.current = true;
      const originView =
        fromView ?? (activeView === 'reader' ? readerReturnView : activeView);
      setLocatingPage(true);
      try {
        const loc = await quran.locatePage(params);
        openPage(
          loc.page,
          {
            surahNumber: loc.surahNumber,
            ayahNumber: loc.ayahNumber,
          },
          originView
        );
      } catch (err: unknown) {
        onNotifyToast(
          err instanceof Error ? err.message : 'تعذر الانتقال إلى الصفحة المطلوبة.'
        );
      } finally {
        setLocatingPage(false);
      }
    },
    [activeView, readerReturnView, onNotifyToast, openPage, quran.locatePage]
  );

  // Restore last reading progress & prefill quick access selectors once
  useEffect(() => {
    if (appliedInitialRestore) return;
    if (initialJump && initialJump.surah >= 1 && initialJump.surah <= 114) {
      setAppliedInitialRestore(true);
      void locateAndOpenPage(
        {
          mode: 'ayah',
          surah: initialJump.surah,
          ayah: initialJump.ayah || 1,
        },
        'home'
      );
      return;
    }
    if (!quran.userDataLoaded && !quran.progress) {
      return;
    }
    if (quran.progress) {
      const safePage = Math.max(1, Math.min(604, quran.progress.page_number || 1));
      setReaderMode('page');
      setReaderValue(safePage);
      setHighlightAyah({
        surahNumber: quran.progress.surah_number,
        ayahNumber: quran.progress.ayah_number,
      });
      if (!quickSyncedFromProgress) {
        setQuickSurah(String(quran.progress.surah_number || 1));
        setQuickPage(String(safePage));
        setQuickSyncedFromProgress(true);
      }
    }
    setAppliedInitialRestore(true);
  }, [
    initialJump,
    quran.progress,
    quran.userDataLoaded,
    appliedInitialRestore,
    quickSyncedFromProgress,
    locateAndOpenPage,
  ]);

  const loadCurrentSegment = useCallback(async () => {
    setSegmentLoading(true);
    setSegmentError(null);
    try {
      const data = await quran.readSegment(
        readerMode,
        readerValue,
        quran.settings.show_translation
      );
      setSegment(data);
    } catch (err: unknown) {
      setSegmentError(
        err instanceof Error
          ? err.message
          : 'تعذر تحميل النص القرآني. تأكد من الاتصال بالإنترنت.'
      );
    } finally {
      setSegmentLoading(false);
    }
  }, [
    quran.readSegment,
    readerMode,
    readerValue,
    quran.settings.show_translation,
  ]);

  useEffect(() => {
    if (activeView === 'reader') {
      void loadCurrentSegment();
    }
  }, [activeView, loadCurrentSegment]);

  // Auto-save last read page once the user opens or turns pages in the Mushaf reader
  useEffect(() => {
    if (activeView !== 'reader') return;
    if (!appliedInitialRestore || !hasUserNavigatedRef.current) return;
    if (!segment || segment.ayahs.length === 0 || readerMode !== 'page') return;
    if (lastAutoSavedPageRef.current === readerValue) return;
    lastAutoSavedPageRef.current = readerValue;
    const first = segment.ayahs[0];
    void quran.saveProgress(first).then(() => {
      onProgressSaved?.();
    });
  }, [
    activeView,
    appliedInitialRestore,
    segment,
    readerMode,
    readerValue,
    quran.saveProgress,
    onProgressSaved,
  ]);

  function openSegment(
    mode: QuranReaderMode,
    value: number,
    highlight?: { surahNumber: number; ayahNumber: number }
  ) {
    hasUserNavigatedRef.current = true;
    const originView = activeView === 'reader' ? readerReturnView : activeView;
    if (mode === 'page') {
      openPage(value, highlight, originView);
      return;
    }
    void locateAndOpenPage(
      {
        mode,
        value,
        surah: highlight?.surahNumber,
        ayah: highlight?.ayahNumber,
      },
      originView
    );
  }

  function openFromSearchMatch(match: QuranSearchMatch) {
    hasUserNavigatedRef.current = true;
    if (match.page && match.page >= 1 && match.page <= 604) {
      openPage(
        match.page,
        {
          surahNumber: match.surahNumber,
          ayahNumber: match.numberInSurah,
        },
        'search'
      );
      return;
    }
    void locateAndOpenPage(
      {
        mode: 'ayah',
        surah: match.surahNumber,
        ayah: match.numberInSurah,
      },
      'search'
    );
  }

  function handleUpdateSettings(partial: Partial<QuranUserSettings>) {
    void quran.updateSettings(partial);
  }

  function handleResumeReading() {
    hasUserNavigatedRef.current = true;
    if (quran.progress) {
      openPage(
        quran.progress.page_number || 1,
        {
          surahNumber: quran.progress.surah_number,
          ayahNumber: quran.progress.ayah_number,
        },
        'home'
      );
      return;
    }
    openPage(1, { surahNumber: 1, ayahNumber: 1 }, 'home');
  }

  async function handleQuickSurahChange(val: string) {
    setQuickSurah(val);
    setQuickTarget('surah');
    const sNum = Number(val);
    if (Number.isInteger(sNum) && sNum >= 1 && sNum <= 114) {
      try {
        const loc = await quran.locatePage({ mode: 'surah', value: sNum });
        if (loc?.page >= 1 && loc.page <= 604) {
          setQuickPage(String(loc.page));
        }
      } catch {
        // Non-fatal: quickTarget='surah' still resolves on button click
      }
    }
  }

  function handleQuickStart() {
    hasUserNavigatedRef.current = true;
    if (quickTarget === 'page') {
      const pNum = Math.max(1, Math.min(604, Number(quickPage) || 1));
      openPage(pNum, undefined, 'home');
      return;
    }
    const sNum = Math.max(1, Math.min(114, Number(quickSurah) || 1));
    void locateAndOpenPage({ mode: 'surah', value: sNum }, 'home');
  }

  const pageDropdownOptions = useMemo(
    () =>
      Array.from({ length: 604 }, (_, i) => {
        const p = i + 1;
        return {
          value: String(p),
          label: `صفحة ${toArabicDigits(p)}`,
        };
      }),
    []
  );

  const resumePageNum = quran.progress?.page_number || 1;
  const resumeSurahName = quran.progress?.surah_name || 'سورة الفاتحة';

  const selectedKey = selectedAyah
    ? `${selectedAyah.surahNumber}:${selectedAyah.numberInSurah}`
    : '';
  const selectedBookmark = selectedKey
    ? quran.bookmarkMap.get(selectedKey)
    : undefined;

  return (
    <section className="space-y-4 pb-6">
      {/* Sub-page Back Header (only on non-home, non-fullscreen views) */}
      {activeView !== 'home' && activeView !== 'reader' && (
        <div className="flex items-center justify-between gap-2 rounded-[18px] border border-[#24342b] bg-[#0e1511] px-3 py-2">
          <button
            type="button"
            onClick={() => {
              setActiveView('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="min-h-[46px] px-3 rounded-[12px] border border-[#2a4536] bg-[#14231b] hover:border-[#4b8667] text-[#e5f5ec] text-[14px] font-bold flex items-center gap-1.5 transition-colors"
          >
            <ChevronRight size={18} className="text-[#55c69a]" />
            <span>العودة</span>
          </button>

          <h2 className="text-[16px] font-bold text-[#f0d89d] truncate px-1">
            {VIEW_TITLES[activeView]}
          </h2>
        </div>
      )}

      {locatingPage && (
        <div className="rounded-[14px] border border-[#3a311e] bg-[#15130d] px-4 py-3 flex items-center justify-center gap-2 text-[13px] font-semibold text-[#e7ca88]">
          <LoaderCircle size={16} className="animate-spin" />
          <span>جاري فتح المصحف الشريف...</span>
        </div>
      )}

      {/* Meta Loading / Error Guard */}
      {quran.metaLoading && !quran.meta ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-[#55c69a]">
          <LoaderCircle size={28} className="animate-spin" />
          <span className="text-[14px] text-[#9eb0a5]">
            جاري تجهيز القرآن الكريم...
          </span>
        </div>
      ) : quran.metaError && !quran.meta ? (
        <div className="rounded-[20px] border border-[#543034] bg-[#1c1113] p-5 text-center space-y-3">
          <p className="text-[14px] text-[#eba0a0] leading-[1.8]">
            {quran.metaError}
          </p>
          {quran.offlineState.status === 'downloading' && (
            <div className="space-y-2 text-right">
              <div className="flex items-center justify-between text-[12px] text-[#d9e5dd]">
                <span>جاري تنزيل المصحف...</span>
                <span className="tabular-nums font-bold text-[#55c69a]">
                  {toArabicDigits(quran.offlineState.percent)}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#151e19] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-l from-[#247656] to-[#55c69a] transition-all duration-300"
                  style={{ width: `${Math.max(3, quran.offlineState.percent)}%` }}
                />
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void quran.reloadMeta()}
              className="min-h-[46px] px-5 rounded-[14px] bg-[#2a2315] border border-[#c9ad72] text-[#f0d89d] text-[13px] font-bold"
            >
              إعادة المحاولة
            </button>
            <button
              type="button"
              disabled={quran.offlineState.status === 'downloading'}
              onClick={() => void quran.startOfflineDownload(false)}
              className="min-h-[46px] px-5 rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center gap-1.5 disabled:opacity-60"
            >
              <Download size={15} />
              <span>تنزيل المصحف كاملًا</span>
            </button>
          </div>
        </div>
      ) : (
        quran.meta && (
          <>
            {/* ==============================================================
                SENIOR-FRIENDLY QURAN HOME (Calm Selection Screen)
               ============================================================== */}
            {activeView === 'home' && (
              <div className="space-y-4">
                {/* 1. Top Main Card: Resume Reading */}
                <div className="rounded-[24px] border border-[#4c3e24] bg-[radial-gradient(circle_at_15%_15%,rgba(201,173,114,0.18),transparent_55%),linear-gradient(135deg,#17140d,#0b1310_72%)] p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h1 className="font-amiri text-[30px] sm:text-[32px] font-bold text-[#f5f2e8] leading-snug">
                      القرآن الكريم
                    </h1>
                    <span className="w-14 h-14 rounded-[18px] bg-[#211c11] border border-[#564628] text-[#c9ad72] grid place-items-center shrink-0">
                      <BookOpen size={28} />
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleResumeReading}
                    className="w-full min-h-[60px] rounded-[16px] bg-gradient-to-l from-[#247656] to-[#3ca77a] hover:brightness-105 active:scale-[0.99] px-4 py-3 text-white text-center shadow-[0_12px_28px_rgba(29,118,88,0.34)] transition-all"
                  >
                    <span className="block text-[16px] sm:text-[17px] font-bold leading-snug">
                      استكمال القراءة
                    </span>
                    <span className="block text-[13px] font-medium text-[#e4f9ee] mt-0.5">
                      (متابعة من صفحة {toArabicDigits(resumePageNum)} -{' '}
                      {resumeSurahName})
                    </span>
                  </button>
                </div>

                {/* Offline Full Mushaf Storage & Progress Card */}
                {quran.offlineState.status === 'complete' ? (
                  <div className="rounded-[16px] border border-[#244233] bg-[#0e1813] px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px] text-[#a7dec0]">
                    <span className="flex items-center gap-2 font-semibold">
                      <CheckCircle2 size={15} className="text-[#55c69a] shrink-0" />
                      <span>المصحف محفوظ بالكامل للقراءة دون إنترنت</span>
                    </span>
                    <span className="text-[11px] text-[#83b89b] tabular-nums shrink-0">
                      ٦٠٤ / ٦٠٤
                    </span>
                  </div>
                ) : (
                  <div className="rounded-[18px] border border-[#2b3f34] bg-[#0e1612] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <b className="block text-[13px] font-bold text-[#f0d89d]">
                          {quran.offlineState.status === 'downloading'
                            ? 'جاري تنزيل المصحف للقراءة دون إنترنت...'
                            : 'تحميل المصحف للعمل دون إنترنت'}
                        </b>
                        <small className="block text-[11px] text-[#9eb0a5] tabular-nums">
                          {toArabicDigits(quran.offlineState.cachedPages)} / ٦٠٤ صفحة
                          {quran.offlineState.completedJuz > 0
                            ? ` • ${toArabicDigits(quran.offlineState.completedJuz)} / ٣٠ جزءًا`
                            : ''}
                        </small>
                      </div>
                      {quran.offlineState.status === 'downloading' ? (
                        <span className="text-[13px] font-bold text-[#55c69a] tabular-nums shrink-0">
                          {toArabicDigits(quran.offlineState.percent)}%
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void quran.startOfflineDownload(false)}
                          className="min-h-[40px] px-3.5 rounded-[11px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center gap-1.5 shrink-0 active:scale-[0.98]"
                        >
                          <Download size={14} />
                          <span>
                            {quran.offlineState.cachedPages > 0
                              ? 'استكمال التنزيل'
                              : 'تنزيل الكل'}
                          </span>
                        </button>
                      )}
                    </div>

                    {(quran.offlineState.status === 'downloading' ||
                      quran.offlineState.cachedPages > 0) && (
                      <div className="h-2 rounded-full bg-[#15201a] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-l from-[#247656] to-[#55c69a] transition-all duration-300"
                          style={{
                            width: `${Math.max(2, quran.offlineState.percent)}%`,
                          }}
                        />
                      </div>
                    )}

                    {quran.offlineState.error && (
                      <p className="text-[11px] leading-[1.6] text-[#eba0a0]">
                        {quran.offlineState.error}
                      </p>
                    )}
                  </div>
                )}

                {/* 2. 4 Big Cards (2×2 Grid) */}
                <div className="grid grid-cols-2 gap-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('index');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[154px] rounded-[22px] border border-[#24382d] bg-gradient-to-b from-[#131d17] to-[#0c120f] hover:border-[#498766] active:scale-[0.98] p-4 flex flex-col items-center justify-center text-center gap-3 transition-all"
                  >
                    <span className="w-13 h-13 rounded-[16px] bg-[#1a3a2b] border border-[#346e52] text-[#55c69a] grid place-items-center">
                      <BookOpen size={26} />
                    </span>
                    <div className="space-y-1">
                      <b className="block text-[16px] font-bold text-[#f1f2ec] leading-snug">
                        قراءة المصحف
                      </b>
                      <small className="block text-[12px] text-[#9eb0a5] leading-snug">
                        تصفح السور والأجزاء
                      </small>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('audio');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[154px] rounded-[22px] border border-[#3c3420] bg-gradient-to-b from-[#19160e] to-[#0e1210] hover:border-[#c9ad72]/70 active:scale-[0.98] p-4 flex flex-col items-center justify-center text-center gap-3 transition-all"
                  >
                    <span className="w-13 h-13 rounded-[16px] bg-[#251f12] border border-[#5a4a28] text-[#d9bd7e] grid place-items-center">
                      <Headphones size={26} />
                    </span>
                    <div className="space-y-1">
                      <b className="block text-[16px] font-bold text-[#f1f2ec] leading-snug">
                        الاستماع للقرآن
                      </b>
                      <small className="block text-[12px] text-[#9eb0a5] leading-snug">
                        بأصوات كبار المشايخ
                      </small>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('saved');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[154px] rounded-[22px] border border-[#3c3420] bg-gradient-to-b from-[#18150e] to-[#0d1210] hover:border-[#c9ad72]/70 active:scale-[0.98] p-4 flex flex-col items-center justify-center text-center gap-3 transition-all"
                  >
                    <span className="w-13 h-13 rounded-[16px] bg-[#241e12] border border-[#564726] text-[#e7ca88] grid place-items-center">
                      <Bookmark size={26} />
                    </span>
                    <div className="space-y-1">
                      <b className="block text-[16px] font-bold text-[#f1f2ec] leading-snug">
                        العلامات المرجعية
                      </b>
                      <small className="block text-[12px] text-[#9eb0a5] leading-snug">
                        الصفحات والآيات المحفوظة
                      </small>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('search');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[154px] rounded-[22px] border border-[#24382d] bg-gradient-to-b from-[#131d17] to-[#0c120f] hover:border-[#498766] active:scale-[0.98] p-4 flex flex-col items-center justify-center text-center gap-3 transition-all"
                  >
                    <span className="w-13 h-13 rounded-[16px] bg-[#183327] border border-[#2f5d47] text-[#66cf9e] grid place-items-center">
                      <Search size={26} />
                    </span>
                    <div className="space-y-1">
                      <b className="block text-[16px] font-bold text-[#f1f2ec] leading-snug">
                        البحث في القرآن
                      </b>
                      <small className="block text-[12px] text-[#9eb0a5] leading-snug">
                        ابحث عن آية أو كلمة
                      </small>
                    </div>
                  </button>
                </div>

                {/* 3. Bottom Quick Access Card */}
                <div className="rounded-[22px] border border-[#24352c] bg-[#0e1511] p-5 space-y-4">
                  <h2 className="text-[17px] font-bold text-[#f4ead5]">
                    الوصول السريع
                  </h2>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <span className="block text-[13px] font-semibold text-[#b4c6bb]">
                        اختر السورة
                      </span>
                      <CustomSelectSheet
                        ariaLabel="اختر السورة"
                        value={quickSurah}
                        options={quran.meta.surahs.map((s) => ({
                          value: String(s.number),
                          label: s.name,
                          subtitle: `سورة ${toArabicDigits(s.number)} • ${toArabicDigits(
                            s.numberOfAyahs
                          )} آية`,
                        }))}
                        onChange={(val) => void handleQuickSurahChange(val)}
                        title="اختيار السورة"
                        searchPlaceholder="ابحث باسم السورة..."
                        triggerClassName="w-full min-h-[54px] px-3.5 rounded-[14px] border border-[#2c4035] bg-[#0a0f0c] text-[14px] font-bold text-[#f0d89d]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[13px] font-semibold text-[#b4c6bb]">
                        رقم الصفحة
                      </span>
                      <CustomSelectSheet
                        ariaLabel="اختر رقم الصفحة"
                        value={quickPage}
                        options={pageDropdownOptions}
                        onChange={(val) => {
                          setQuickPage(val);
                          setQuickTarget('page');
                        }}
                        title="اختيار رقم الصفحة"
                        searchPlaceholder="ابحث برقم الصفحة (١ إلى ٦٠٤)..."
                        triggerClassName="w-full min-h-[54px] px-3.5 rounded-[14px] border border-[#2c4035] bg-[#0a0f0c] text-[14px] font-bold text-[#f1f2ec]"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleQuickStart}
                    className="w-full min-h-[54px] rounded-[15px] bg-gradient-to-l from-[#247656] to-[#3ca77a] hover:brightness-105 active:scale-[0.99] text-white text-[16px] font-bold shadow-[0_10px_24px_rgba(29,118,88,0.3)] transition-all"
                  >
                    ابدأ القراءة الآن
                  </button>
                </div>
              </div>
            )}

            {/* ==============================================================
                DEDICATED FULL-SCREEN MUSHAF READER
               ============================================================== */}
            {activeView === 'reader' && (
              <QuranReaderView
                meta={quran.meta}
                segment={segment}
                loading={segmentLoading}
                error={segmentError}
                mode={readerMode}
                value={readerValue}
                highlightAyah={highlightAyah}
                settings={quran.settings}
                favoriteKeys={quran.favoriteKeys}
                bookmarkMap={quran.bookmarkMap}
                activeAudioAyah={audio.activeAyah}
                isAudioPlaying={audio.isPlaying}
                audioLoading={audio.audioLoading}
                audioError={audio.audioError}
                onExitReader={() => setActiveView(readerReturnView)}
                onRetryLoad={() => void loadCurrentSegment()}
                onNavigate={(m, v) => openSegment(m, v)}
                onSelectAyah={setSelectedAyah}
                onUpdateSettings={handleUpdateSettings}
                onTogglePlayPause={() => void audio.togglePlayPause()}
                onStopAudio={audio.stopAudio}
                onAudioNext={audio.playNext}
                onAudioPrev={audio.playPrev}
              />
            )}

            {activeView === 'index' && (
              <QuranIndexView
                meta={quran.meta}
                onOpenSegment={(m, v, hl) => openSegment(m, v, hl)}
                onLocateAndOpenPage={(params) =>
                  void locateAndOpenPage(params, 'index')
                }
              />
            )}

            {activeView === 'audio' && (
              <QuranAudioView
                meta={quran.meta}
                settings={quran.settings}
                defaultSurahNumber={quran.progress?.surah_number || 1}
                onSelectReciter={(reciterId) =>
                  handleUpdateSettings({ preferred_reciter: reciterId })
                }
              />
            )}

            {activeView === 'search' && (
              <QuranSearchView onOpenMatch={openFromSearchMatch} />
            )}

            {activeView === 'saved' && (
              <QuranSavedView
                progress={quran.progress}
                bookmarks={quran.bookmarks}
                favorites={quran.favorites}
                onOpenPageLocation={(pageNum, hl) => {
                  hasUserNavigatedRef.current = true;
                  openPage(pageNum, hl, 'saved');
                }}
                onUpdateBookmark={async (id, patch) => {
                  await quran.updateBookmark(id, patch);
                  onNotifyToast('تم تعديل العلامة المرجعية.');
                }}
                onRemoveBookmarkById={async (id) => {
                  await quran.removeBookmarkById(id);
                  onNotifyToast('تم حذف العلامة المرجعية.');
                }}
                onRemoveFavorite={async (fav: QuranFavorite) => {
                  await quran.toggleFavoriteAyah({
                    number: 0,
                    numberInSurah: fav.ayah_number,
                    text: fav.ayah_text,
                    juz: fav.juz_number,
                    manzil: 1,
                    page: fav.page_number,
                    ruku: 1,
                    hizbQuarter: 1,
                    sajda: false,
                    surahNumber: fav.surah_number,
                    surahName: fav.surah_name,
                  });
                  onNotifyToast('تمت إزالة الآية من المفضلة.');
                }}
              />
            )}
          </>
        )
      )}

      {/* Honest Source Attribution Footer */}
      {activeView !== 'reader' && (
        <footer className="rounded-[14px] border border-[#1d2822] bg-[#0b0f0d] px-3.5 py-2.5 text-center text-[11px] text-[#7c8e83] leading-[1.7]">
          النص القرآني بالرسم العثماني الموثق (مصحف المدينة المنورة) • التفاسير
          منقولة بأمانة من كتب الميسر والسعدي وابن كثير والطبري والقرطبي.
        </footer>
      )}

      {/* Ayah Tap Choices Modal (Tafsir / Audio / Bookmark) */}
      <AyahDetailModal
        ayah={selectedAyah}
        preferredTafsir={quran.settings.preferred_tafsir}
        showTranslation={quran.settings.show_translation}
        isFavorite={selectedKey ? quran.favoriteKeys.has(selectedKey) : false}
        isBookmarked={Boolean(selectedBookmark)}
        existingTitle={selectedBookmark?.title}
        existingNote={selectedBookmark?.note}
        isPlayingThisAyah={
          Boolean(selectedAyah) &&
          audio.activeAyah?.number === selectedAyah?.number &&
          audio.isPlaying
        }
        audioLoading={audio.audioLoading}
        onClose={() => setSelectedAyah(null)}
        onChangeTafsirEdition={(edition) =>
          handleUpdateSettings({ preferred_tafsir: edition })
        }
        onTogglePlayAyah={(ayah) => {
          if (audio.activeAyah?.number === ayah.number && audio.isPlaying) {
            void audio.togglePlayPause();
          } else {
            pauseBackgroundSurahAudio();
            void audio.playSingleAyah(ayah, segment?.ayahs || [ayah]);
          }
        }}
        onPlayContinuousFromAyah={(ayah) => {
          pauseBackgroundSurahAudio();
          const queue = segment?.ayahs || [ayah];
          void audio.playContinuousFromAyah(ayah, queue);
        }}
        onToggleFavorite={async (ayah) => {
          const res = await quran.toggleFavoriteAyah(ayah);
          onNotifyToast(
            res === 'added'
              ? 'تمت إضافة الآية إلى المفضلة.'
              : 'تمت إزالة الآية من المفضلة.'
          );
        }}
        onSaveBookmark={async (ayah, opts) => {
          await quran.addBookmark(ayah, opts);
          onNotifyToast(
            `تم حفظ العلامة المرجعية: ${opts.title?.trim() || ayah.surahName}`
          );
        }}
        onRemoveBookmark={async (ayah) => {
          await quran.removeBookmark(ayah.surahNumber, ayah.numberInSurah);
          onNotifyToast('تمت إزالة علامات هذه الآية.');
        }}
        onMarkLastRead={async (ayah) => {
          await quran.saveProgress(ayah);
          onNotifyToast(
            `تم حفظ موضع القراءة: صفحة ${toArabicDigits(ayah.page)} — ${ayah.surahName}`
          );
          onProgressSaved?.();
        }}
        onNotifyToast={onNotifyToast}
      />
    </section>
  );
}
