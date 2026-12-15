import { useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Headphones,
  LoaderCircle,
  Pause,
  Play,
  Square,
  Volume2,
} from 'lucide-react';
import {
  QURAN_RECITERS,
  type QuranAyah,
  type QuranMetaPayload,
  type QuranUserSettings,
} from '../../types';
import type { ActiveAudioAyah } from '../../hooks/useQuranAudio';
import type { QuranSegmentResponse } from '../../hooks/useQuranData';
import { CustomSelectSheet } from '../CustomSelectSheet';
import { toArabicDigits } from './QuranUtils';

interface QuranAudioViewProps {
  meta: QuranMetaPayload;
  settings: QuranUserSettings;
  defaultSurahNumber: number;
  activeAudioAyah: ActiveAudioAyah | null;
  isAudioPlaying: boolean;
  audioLoading: boolean;
  audioError: string | null;
  onSelectReciter: (reciterId: string) => void;
  onLoadSurahAyahs: (surahNumber: number) => Promise<QuranSegmentResponse>;
  onPlayContinuous: (ayah: QuranAyah, queue: QuranAyah[]) => void;
  onTogglePlayPause: () => void;
  onStopAudio: () => void;
  onAudioNext: () => void;
  onAudioPrev: () => void;
  onOpenSurahReader: (surahNumber: number) => void;
  onNotifyToast: (msg: string) => void;
}

export function QuranAudioView({
  meta,
  settings,
  defaultSurahNumber,
  activeAudioAyah,
  isAudioPlaying,
  audioLoading,
  audioError,
  onSelectReciter,
  onLoadSurahAyahs,
  onPlayContinuous,
  onTogglePlayPause,
  onStopAudio,
  onAudioNext,
  onAudioPrev,
  onOpenSurahReader,
  onNotifyToast,
}: QuranAudioViewProps) {
  const [selectedSurah, setSelectedSurah] = useState<number>(
    defaultSurahNumber >= 1 && defaultSurahNumber <= 114
      ? defaultSurahNumber
      : 1
  );
  const [loadingSurah, setLoadingSurah] = useState(false);
  const [loadedSurahAyahs, setLoadedSurahAyahs] = useState<QuranAyah[]>([]);
  const [loadedSurahNumber, setLoadedSurahNumber] = useState<number | null>(null);

  const selectedSurahMeta =
    meta.surahs.find((s) => s.number === selectedSurah) || meta.surahs[0];
  const currentReciter =
    QURAN_RECITERS.find((r) => r.id === settings.preferred_reciter) ||
    QURAN_RECITERS[0];

  const isPlayingSelectedSurah =
    Boolean(activeAudioAyah) &&
    activeAudioAyah?.surahNumber === selectedSurah &&
    loadedSurahNumber === selectedSurah;

  const activeFullAyah =
    activeAudioAyah && loadedSurahAyahs.length > 0
      ? loadedSurahAyahs.find((a) => a.number === activeAudioAyah.number) || null
      : null;

  async function handlePlaySurah() {
    if (isPlayingSelectedSurah && activeAudioAyah) {
      onTogglePlayPause();
      return;
    }

    setLoadingSurah(true);
    try {
      const seg = await onLoadSurahAyahs(selectedSurah);
      if (!seg.ayahs || seg.ayahs.length === 0) {
        onNotifyToast('تعذر تحميل آيات السورة للتلاوة.');
        return;
      }
      setLoadedSurahAyahs(seg.ayahs);
      setLoadedSurahNumber(selectedSurah);
      onPlayContinuous(seg.ayahs[0], seg.ayahs);
    } catch (err: unknown) {
      onNotifyToast(
        err instanceof Error
          ? err.message
          : 'تعذر تشغيل التلاوة. تأكد من الاتصال بالإنترنت.'
      );
    } finally {
      setLoadingSurah(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Reciter Picker */}
      <section className="rounded-[22px] border border-[#24342b] bg-[#0f1613] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <span className="w-10 h-10 rounded-[12px] bg-[#193528] border border-[#2f5d47] text-[#55c69a] grid place-items-center shrink-0">
            <Headphones size={20} />
          </span>
          <div>
            <h2 className="text-[16px] font-bold text-[#f1f2ec]">
              اختر القارئ
            </h2>
            <p className="text-[12px] text-[#9eb0a5]">
              تلاوة مرتلة بأصوات كبار مشايخ القرآن الكريم
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2">
          {QURAN_RECITERS.map((reciter) => {
            const active = reciter.id === settings.preferred_reciter;
            return (
              <button
                key={reciter.id}
                type="button"
                onClick={() => onSelectReciter(reciter.id)}
                className={`w-full min-h-[52px] rounded-[14px] border px-4 py-2.5 flex items-center justify-between gap-3 text-right transition-colors ${
                  active
                    ? 'border-[#55c69a] bg-[#163125] text-[#f1f2ec]'
                    : 'border-[#213028] bg-[#121a16] text-[#c7d4cc] hover:border-[#375546]'
                }`}
              >
                <span className="text-[14px] font-bold">{reciter.name}</span>
                <span
                  className={`text-[12px] font-semibold ${
                    active ? 'text-[#7ce0b2]' : 'text-[#8ea095]'
                  }`}
                >
                  {active ? 'مختار حالياً' : reciter.style}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Surah Selection & Player */}
      <section className="rounded-[22px] border border-[#4a3e25] bg-gradient-to-b from-[#17140e] to-[#0f1613] p-4 sm:p-5 space-y-4">
        <div className="space-y-1.5">
          <label className="block text-[14px] font-bold text-[#f4ead5]">
            اختر السورة للاستماع
          </label>
          <CustomSelectSheet
            ariaLabel="اختيار السورة للاستماع"
            value={String(selectedSurah)}
            options={meta.surahs.map((s) => ({
              value: String(s.number),
              label: `${toArabicDigits(s.number)}. ${s.name}`,
              subtitle: `${toArabicDigits(s.numberOfAyahs)} آية`,
            }))}
            onChange={(val) => setSelectedSurah(Number(val) || 1)}
            title="اختر السورة"
            searchPlaceholder="ابحث باسم السورة..."
            triggerClassName="w-full min-h-[54px] px-4 rounded-[14px] border border-[#3a311e] bg-[#0b100e] font-amiri text-[18px] font-bold text-[#f0d89d]"
          />
        </div>

        <button
          type="button"
          disabled={loadingSurah}
          onClick={() => void handlePlaySurah()}
          className="w-full min-h-[56px] rounded-[16px] bg-gradient-to-l from-[#247656] to-[#3ca77a] hover:brightness-105 active:scale-[0.99] text-white text-[16px] font-bold flex items-center justify-center gap-2.5 shadow-[0_12px_28px_rgba(29,118,88,0.34)] transition-all disabled:opacity-60"
        >
          {loadingSurah || (isPlayingSelectedSurah && audioLoading) ? (
            <LoaderCircle size={20} className="animate-spin" />
          ) : isPlayingSelectedSurah && isAudioPlaying ? (
            <Pause size={20} />
          ) : (
            <Play size={20} />
          )}
          <span>
            {isPlayingSelectedSurah && isAudioPlaying
              ? `إيقاف مؤقت — ${selectedSurahMeta?.name || ''}`
              : isPlayingSelectedSurah
              ? `استئناف التلاوة — ${selectedSurahMeta?.name || ''}`
              : `تشغيل ${selectedSurahMeta?.name || 'السورة'}`}
          </span>
        </button>

        {/* Active Playback Card */}
        {(activeAudioAyah || audioError) && (
          <div className="rounded-[18px] border border-[#355644] bg-[#0c1611] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-[12px] bg-[#1a3e2e] text-[#55c69a] grid place-items-center shrink-0">
                  <Volume2 size={18} />
                </span>
                <div className="min-w-0">
                  <b className="block text-[14px] font-bold text-[#f1f2ec] truncate">
                    {activeAudioAyah
                      ? `${activeAudioAyah.surahName} — الآية ${toArabicDigits(
                          activeAudioAyah.numberInSurah
                        )}`
                      : 'التلاوة الصوتية'}
                  </b>
                  <span className="block text-[12px] text-[#9eb4a7] truncate">
                    القارئ: {currentReciter.name}
                  </span>
                </div>
              </div>
            </div>

            {activeFullAyah && (
              <p
                dir="rtl"
                className="font-mushaf text-[22px] leading-[2] text-[#f5f2e8] text-center py-2 border-y border-white/10"
              >
                {activeFullAyah.text}
              </p>
            )}

            {audioError && (
              <p className="text-[13px] text-[#f0a5a5] text-center">
                {audioError}
              </p>
            )}

            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={onAudioPrev}
                aria-label="الآية السابقة"
                className="min-h-[48px] rounded-[12px] border border-[#283e32] bg-[#13211a] text-[#e4ece7] text-[13px] font-bold flex items-center justify-center gap-1"
              >
                <ChevronRight size={16} />
                <span>السابقة</span>
              </button>

              <button
                type="button"
                onClick={onTogglePlayPause}
                className="col-span-2 min-h-[48px] rounded-[12px] bg-[#247656] text-white text-[14px] font-bold flex items-center justify-center gap-1.5"
              >
                {isAudioPlaying ? <Pause size={16} /> : <Play size={16} />}
                <span>{isAudioPlaying ? 'إيقاف' : 'تشغيل'}</span>
              </button>

              <button
                type="button"
                onClick={onAudioNext}
                aria-label="الآية التالية"
                className="min-h-[48px] rounded-[12px] border border-[#283e32] bg-[#13211a] text-[#e4ece7] text-[13px] font-bold flex items-center justify-center gap-1"
              >
                <span>التالية</span>
                <ChevronLeft size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onStopAudio}
                className="min-h-[46px] rounded-[12px] border border-[#422a2d] bg-[#1b1214] text-[#e39b9b] text-[13px] font-bold flex items-center justify-center gap-1.5"
              >
                <Square size={14} />
                <span>إيقاف التلاوة</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onOpenSurahReader(
                    activeAudioAyah?.surahNumber || selectedSurah
                  )
                }
                className="min-h-[46px] rounded-[12px] border border-[#4c3e24] bg-[#1c1810] text-[#f0d89d] text-[13px] font-bold flex items-center justify-center gap-1.5"
              >
                <BookOpen size={15} />
                <span>فتح في المصحف</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
