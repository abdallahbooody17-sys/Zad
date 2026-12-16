import { useEffect, useState } from 'react';
import {
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Headphones,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Square,
} from 'lucide-react';
import {
  QURAN_RECITERS,
  type QuranMetaPayload,
  type QuranUserSettings,
} from '../../types';
import {
  useSurahAudioPlayer,
  type SurahAudioState,
} from '../../utils/quranSurahPlayer';
import { CustomSelectSheet } from '../CustomSelectSheet';
import { toArabicDigits } from './QuranUtils';

interface QuranAudioViewProps {
  meta: QuranMetaPayload;
  settings: QuranUserSettings;
  defaultSurahNumber: number;
  onSelectReciter: (reciterId: string) => void;
}

function formatDurationClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '٠٠:٠٠';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${toArabicDigits(hours)}:${toArabicDigits(mm)}:${toArabicDigits(ss)}`;
  }
  return `${toArabicDigits(mm)}:${toArabicDigits(ss)}`;
}

export function QuranAudioView({
  meta,
  settings,
  defaultSurahNumber,
  onSelectReciter,
}: QuranAudioViewProps) {
  const player = useSurahAudioPlayer(meta.surahs);
  const audioState: SurahAudioState = player.state;

  const [selectedSurah, setSelectedSurah] = useState<number>(() => {
    if (audioState.surahNumber) return audioState.surahNumber;
    return defaultSurahNumber >= 1 && defaultSurahNumber <= 114
      ? defaultSurahNumber
      : 1;
  });

  // Keep selector synced when background player auto-advances to the next surah
  useEffect(() => {
    if (audioState.surahNumber) {
      setSelectedSurah(audioState.surahNumber);
    }
  }, [audioState.surahNumber]);

  const selectedSurahMeta =
    meta.surahs.find((s) => s.number === selectedSurah) || meta.surahs[0];
  const activeSurahMeta =
    audioState.surahNumber
      ? meta.surahs.find((s) => s.number === audioState.surahNumber) || selectedSurahMeta
      : selectedSurahMeta;

  const activeReciterId = audioState.surahNumber
    ? audioState.reciterId
    : settings.preferred_reciter;
  const currentReciter =
    QURAN_RECITERS.find((r) => r.id === activeReciterId) || QURAN_RECITERS[0];

  const isSelectedCurrentlyLoaded =
    audioState.surahNumber === selectedSurah &&
    audioState.reciterId === settings.preferred_reciter;

  const displaySurahNumber = audioState.surahNumber ?? selectedSurah;
  const displaySurahName = audioState.surahNumber
    ? audioState.surahName
    : selectedSurahMeta?.name || 'سورة الفاتحة';

  const duration = audioState.duration > 0 ? audioState.duration : 0;
  const currentTime = Math.min(
    audioState.currentTime || 0,
    duration > 0 ? duration : audioState.currentTime || 0
  );
  const progressRatio = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const savedResume = player.getSavedResumeFor(
    selectedSurah,
    settings.preferred_reciter
  );

  function handlePlayOrToggle() {
    if (isSelectedCurrentlyLoaded) {
      void player.togglePlayPause();
      return;
    }
    const resumeTime = player.getSavedResumeFor(
      selectedSurah,
      settings.preferred_reciter
    );
    void player.playSurah(
      selectedSurah,
      settings.preferred_reciter,
      selectedSurahMeta?.name,
      resumeTime > 5 ? resumeTime : 0
    );
  }

  return (
    <div className="space-y-4">
      {/* 1. Music-Player Style Audio Deck (No Quran Text) */}
      <section className="rounded-[24px] border border-[#4a3e25] bg-[radial-gradient(circle_at_50%_0%,rgba(201,173,114,0.16),transparent_60%),linear-gradient(180deg,#151b17,#0d1210)] p-4 sm:p-5 space-y-4 shadow-[0_14px_34px_rgba(0,0,0,0.45)]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-12 h-12 rounded-[15px] bg-[#1a3a2b] border border-[#32674c] text-[#55c69a] grid place-items-center shrink-0">
              {audioState.isPlaying ? (
                <AudioLines size={22} className="animate-pulse" />
              ) : (
                <Headphones size={22} />
              )}
            </span>
            <div className="min-w-0">
              <span className="block text-[11px] font-semibold text-[#c9ad72]">
                {audioState.surahNumber
                  ? audioState.isBuffering
                    ? 'جاري تحميل التلاوة...'
                    : audioState.isPlaying
                    ? 'قيد التشغيل الآن'
                    : 'متوقف مؤقتاً'
                  : 'مشغّل التلاوة المستمر'}
              </span>
              <h2 className="font-amiri text-[22px] font-bold text-[#f5f2e8] truncate leading-tight mt-0.5">
                {displaySurahName}
              </h2>
              <p className="text-[12px] text-[#9eb4a7] truncate">
                {currentReciter.name} • سورة {toArabicDigits(displaySurahNumber)} من ١١٤
                {activeSurahMeta
                  ? ` • ${toArabicDigits(activeSurahMeta.numberOfAyahs)} آية`
                  : ''}
              </p>
            </div>
          </div>

          {audioState.surahNumber && (
            <button
              type="button"
              onClick={player.stop}
              aria-label="إيقاف المشغل"
              className="min-w-[40px] min-h-[40px] rounded-[12px] border border-[#422a2d] bg-[#1b1214] text-[#e39b9b] grid place-items-center shrink-0"
            >
              <Square size={15} />
            </button>
          )}
        </div>

        {/* Interactive Seek Bar (Forward / Backward Scrubbing) */}
        <div className="space-y-1.5 pt-1" dir="ltr">
          <div className="relative h-6 flex items-center">
            <div className="w-full h-2 rounded-full bg-[#090d0b] border border-[#223029] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#3ca77a] via-[#55c69a] to-[#c9ad72] transition-[width] duration-150"
                style={{ width: `${progressRatio}%` }}
              />
            </div>
            <input
              type="range"
              aria-label="شريط تقديم وتأخير التلاوة"
              min={0}
              max={duration > 0 ? Math.floor(duration) : 100}
              step={1}
              disabled={!audioState.surahNumber || duration <= 0}
              value={duration > 0 ? Math.floor(currentTime) : 0}
              onChange={(e) => player.seekTo(Number(e.target.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-bold text-[#9eb4a7] tabular-nums">
            <span>{formatDurationClock(currentTime)}</span>
            <span>{duration > 0 ? formatDurationClock(duration) : '--:--'}</span>
          </div>
        </div>

        {audioState.error && (
          <p className="text-[12px] text-[#f0a5a5] text-center bg-[#231215] border border-[#562b30] rounded-[11px] px-3 py-2">
            {audioState.error}
          </p>
        )}

        {/* Primary Playback Controls: Prev Surah / -15s / Play-Pause / +15s / Next Surah */}
        <div className="grid grid-cols-5 gap-2 items-center">
          <button
            type="button"
            onClick={() => void player.prevSurah()}
            aria-label="السورة السابقة"
            title="السورة السابقة"
            className="min-h-[48px] rounded-[13px] border border-[#24362c] bg-[#101814] hover:border-[#3c624d] text-[#d7e4dc] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold"
          >
            <ChevronRight size={17} />
            <span>السابقة</span>
          </button>

          <button
            type="button"
            disabled={!audioState.surahNumber}
            onClick={() => player.seekBy(-15)}
            aria-label="تأخير ١٥ ثانية"
            title="تأخير ١٥ ثانية"
            className="min-h-[48px] rounded-[13px] border border-[#24362c] bg-[#101814] hover:border-[#3c624d] text-[#d7e4dc] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold disabled:opacity-40"
          >
            <RotateCcw size={15} />
            <span>-١٥ ث</span>
          </button>

          <button
            type="button"
            onClick={handlePlayOrToggle}
            aria-label={
              isSelectedCurrentlyLoaded && audioState.isPlaying
                ? 'إيقاف مؤقت'
                : 'تشغيل التلاوة'
            }
            className="min-h-[54px] rounded-[16px] bg-gradient-to-l from-[#247656] to-[#3ca77a] hover:brightness-105 active:scale-[0.97] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(29,118,88,0.36)] transition-all"
          >
            {audioState.isBuffering && isSelectedCurrentlyLoaded ? (
              <LoaderCircle size={22} className="animate-spin" />
            ) : isSelectedCurrentlyLoaded && audioState.isPlaying ? (
              <Pause size={22} />
            ) : (
              <Play size={22} />
            )}
          </button>

          <button
            type="button"
            disabled={!audioState.surahNumber}
            onClick={() => player.seekBy(15)}
            aria-label="تقديم ١٥ ثانية"
            title="تقديم ١٥ ثانية"
            className="min-h-[48px] rounded-[13px] border border-[#24362c] bg-[#101814] hover:border-[#3c624d] text-[#d7e4dc] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold disabled:opacity-40"
          >
            <RotateCw size={15} />
            <span>+١٥ ث</span>
          </button>

          <button
            type="button"
            onClick={() => void player.nextSurah()}
            aria-label="السورة التالية"
            title="السورة التالية"
            className="min-h-[48px] rounded-[13px] border border-[#24362c] bg-[#101814] hover:border-[#3c624d] text-[#d7e4dc] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold"
          >
            <ChevronLeft size={17} />
            <span>التالية</span>
          </button>
        </div>

        {/* Auto-advance & background status */}
        <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="block text-[12px] font-bold text-[#e6ede8]">
              الانتقال التلقائي للسورة التالية
            </span>
            <small className="block text-[10.5px] text-[#8fa397] mt-0.5">
              يستمر التشغيل في الخلفية وعند قفل الشاشة وينتقل للسورة التالية تلقائياً
            </small>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={audioState.autoAdvance}
            onClick={() => player.setAutoAdvance(!audioState.autoAdvance)}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
              audioState.autoAdvance ? 'bg-[#3ca77a]' : 'bg-[#25302a]'
            }`}
          >
            <span
              className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                audioState.autoAdvance ? 'left-0.5' : 'left-[22px]'
              }`}
            />
          </button>
        </div>
      </section>

      {/* 2. Surah Selection */}
      <section className="rounded-[22px] border border-[#26362d] bg-[#0f1613] p-4 sm:p-5 space-y-3">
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
            onChange={(val) => {
              const num = Number(val) || 1;
              setSelectedSurah(num);
              const metaItem = meta.surahs.find((s) => s.number === num);
              const resume = player.getSavedResumeFor(
                num,
                settings.preferred_reciter
              );
              void player.playSurah(
                num,
                settings.preferred_reciter,
                metaItem?.name,
                resume > 5 ? resume : 0
              );
            }}
            title="اختر السورة"
            searchPlaceholder="ابحث باسم السورة..."
            triggerClassName="w-full min-h-[54px] px-4 rounded-[14px] border border-[#3a311e] bg-[#0b100e] font-amiri text-[18px] font-bold text-[#f0d89d]"
          />
        </div>

        <button
          type="button"
          onClick={handlePlayOrToggle}
          className="w-full min-h-[52px] rounded-[15px] bg-[#183326] border border-[#32684d] hover:bg-[#1e4030] text-[#d8f6e5] text-[14px] font-bold flex items-center justify-center gap-2 transition-colors"
        >
          {isSelectedCurrentlyLoaded && audioState.isPlaying ? (
            <>
              <Pause size={18} />
              <span>إيقاف مؤقت — {selectedSurahMeta?.name || ''}</span>
            </>
          ) : isSelectedCurrentlyLoaded ? (
            <>
              <Play size={18} />
              <span>استئناف — {selectedSurahMeta?.name || ''}</span>
            </>
          ) : savedResume > 5 ? (
            <>
              <Play size={18} />
              <span>
                استكمال {selectedSurahMeta?.name || ''} من{' '}
                {formatDurationClock(savedResume)}
              </span>
            </>
          ) : (
            <>
              <Play size={18} />
              <span>تشغيل {selectedSurahMeta?.name || 'السورة'}</span>
            </>
          )}
        </button>
      </section>

      {/* 3. Reciter Picker */}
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
              تلاوة متواصلة بأصوات كبار مشايخ القرآن الكريم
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
                onClick={() => {
                  onSelectReciter(reciter.id);
                  void player.changeReciter(reciter.id);
                }}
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
    </div>
  );
}
