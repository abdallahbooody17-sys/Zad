import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  LoaderCircle,
  Pause,
  Play,
  Radio,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  RARE_RECITATIONS,
  type RareRecitationItem,
  type RareRecitationType,
} from '../utils/rareRecitations';
import { pauseBackgroundSurahAudio } from '../utils/quranSurahPlayer';

interface RareRecitationsViewProps {
  searchQuery: string;
  onNotifyToast?: (msg: string) => void;
}

const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function toAr(value: number | string): string {
  return String(value).replace(/\d/g, (d) => AR_DIGITS[Number(d)] ?? d);
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '٠٠:٠٠';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${toAr(String(mins).padStart(2, '0'))}:${toAr(
    String(secs).padStart(2, '0')
  )}`;
}

type FilterOption = 'الكل' | RareRecitationType;

export const RareRecitationsView: React.FC<RareRecitationsViewProps> = ({
  searchQuery,
  onNotifyToast,
}) => {
  const [filterType, setFilterType] = useState<FilterOption>('الكل');
  const [activeId, setActiveId] = useState<string>(RARE_RECITATIONS[0]?.id ?? '');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const shouldAutoPlayRef = useRef(false);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return RARE_RECITATIONS.filter((item) => {
      const matchesType = filterType === 'الكل' || item.type === filterType;
      if (!matchesType) return false;
      if (!q) return true;
      return `${item.reciter} ${item.title} ${item.surahs} ${item.occasion} ${item.type}`
        .toLowerCase()
        .includes(q);
    });
  }, [filterType, searchQuery]);

  const activeTrack = useMemo(
    () =>
      RARE_RECITATIONS.find((t) => t.id === activeId) ??
      filteredList[0] ??
      RARE_RECITATIONS[0] ??
      null,
    [activeId, filteredList]
  );

  // Initialize HTMLAudioElement once
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;

    const handlePlaying = () => {
      setIsPlaying(true);
      setIsBuffering(false);
      setHasError(false);
    };
    const handlePause = () => {
      setIsPlaying(false);
      setIsBuffering(false);
    };
    const handleWaiting = () => {
      setIsBuffering(true);
    };
    const handleCanPlay = () => {
      setIsBuffering(false);
    };
    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
    };
    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const handleError = () => {
      setIsPlaying(false);
      setIsBuffering(false);
      setHasError(true);
      onNotifyToast?.('تعذر تشغيل هذا التسجيل الصوتي حالياً، تحقق من اتصال الإنترنت.');
    };

    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('error', handleError);

    const handleSurahAudioPlay = () => {
      audio.pause();
    };
    window.addEventListener('zad:surah-audio-play', handleSurahAudioPlay);

    return () => {
      window.removeEventListener('zad:surah-audio-play', handleSurahAudioPlay);
      audio.pause();
      audio.src = '';
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('error', handleError);
      audioRef.current = null;
    };
  }, [onNotifyToast]);

  // Handle track ended -> play next track in filtered list cleanly
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
      const list = filteredList.length > 0 ? filteredList : RARE_RECITATIONS;
      const idx = list.findIndex((t) => t.id === activeTrack?.id);
      if (idx >= 0 && idx + 1 < list.length) {
        const nextTrack = list[idx + 1];
        shouldAutoPlayRef.current = true;
        setActiveId(nextTrack.id);
      }
    };
    audio.addEventListener('ended', handleEnded);
    return () => {
      audio.removeEventListener('ended', handleEnded);
    };
  }, [filteredList, activeTrack?.id]);

  // Sync audio source when activeTrack changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !activeTrack) return;
    if (audio.src === activeTrack.audioUrl) return;

    audio.pause();
    setCurrentTime(0);
    setDuration(0);
    setHasError(false);
    audio.src = activeTrack.audioUrl;

    if (shouldAutoPlayRef.current) {
      shouldAutoPlayRef.current = false;
      pauseBackgroundSurahAudio();
      setIsBuffering(true);
      void audio.play().catch(() => {
        setIsBuffering(false);
        setIsPlaying(false);
      });
    }
  }, [activeTrack]);

  function selectAndPlayTrack(item: RareRecitationItem) {
    const audio = audioRef.current;
    if (!audio) return;
    if (activeTrack?.id === item.id) {
      togglePlayPause();
      return;
    }
    shouldAutoPlayRef.current = true;
    setActiveId(item.id);
    setHasError(false);
  }

  function togglePlayPause() {
    const audio = audioRef.current;
    if (!audio || !activeTrack) return;
    if (!audio.src || audio.src !== activeTrack.audioUrl) {
      audio.src = activeTrack.audioUrl;
    }
    if (audio.paused) {
      pauseBackgroundSurahAudio();
      setIsBuffering(true);
      setHasError(false);
      void audio.play().catch(() => {
        setIsBuffering(false);
        setHasError(true);
      });
    } else {
      audio.pause();
    }
  }

  function stepTrack(delta: -1 | 1) {
    const list = filteredList.length > 0 ? filteredList : RARE_RECITATIONS;
    if (list.length === 0 || !activeTrack) return;
    const idx = list.findIndex((t) => t.id === activeTrack.id);
    const nextIdx =
      idx === -1
        ? 0
        : (idx + delta + list.length) % list.length;
    shouldAutoPlayRef.current = true;
    setActiveId(list[nextIdx].id);
  }

  function handleSeek(nextSec: number) {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(nextSec)) return;
    audio.currentTime = nextSec;
    setCurrentTime(nextSec);
  }

  const concertsCount = RARE_RECITATIONS.filter(
    (t) => t.type === 'حفل نادر'
  ).length;
  const maghribCount = RARE_RECITATIONS.filter(
    (t) => t.type === 'قرآن المغرب'
  ).length;

  return (
    <div className="space-y-4">
      {/* المشغل الصوتي الثابت لتشغيل التلاوات المختارة */}
      {activeTrack && (
        <div className="rounded-[22px] border border-[#3e3722] bg-gradient-to-b from-[#17150e] via-[#101814] to-[#0b100e] p-4 space-y-3.5 shadow-[0_14px_34px_rgba(0,0,0,0.42)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1 text-[#c9ad72]">
                  {activeTrack.type === 'قرآن المغرب' ? (
                    <Radio size={13} />
                  ) : (
                    <AudioLines size={13} />
                  )}
                  <span>{activeTrack.type}</span>
                </span>
                <span className="text-[#4a574f]">·</span>
                <span className="text-[#55c69a] truncate">
                  {activeTrack.occasion}
                </span>
              </div>
              <h2 className="text-[16px] font-bold text-[#f4f6f1] mt-1 leading-snug">
                {activeTrack.reciter}
              </h2>
              <p className="text-[12px] text-[#cfd9d2] mt-0.5 truncate">
                {activeTrack.title} — {activeTrack.surahs}
              </p>
            </div>

            <span className="shrink-0 w-11 h-11 rounded-[14px] bg-[#241f12] border border-[#564726] text-[#e7ca88] grid place-items-center">
              {isPlaying ? (
                <Volume2 size={20} className="animate-pulse text-[#55c69a]" />
              ) : (
                <Sparkles size={19} />
              )}
            </span>
          </div>

          {/* شريط التمرير والوقت */}
          <div className="space-y-1">
            <input
              type="range"
              dir="ltr"
              min={0}
              max={duration > 0 ? Math.floor(duration) : 100}
              value={duration > 0 ? Math.min(Math.floor(currentTime), Math.floor(duration)) : 0}
              disabled={duration <= 0}
              onChange={(e) => handleSeek(Number(e.target.value))}
              aria-label="تقديم أو تأخير التلاوة"
              className="w-full h-2 accent-[#55c69a] cursor-pointer disabled:opacity-50"
            />
            <div className="flex items-center justify-between text-[11px] text-[#9ab0a2] tabular-nums">
              <span>{formatClock(currentTime)}</span>
              <span>
                {duration > 0 ? formatClock(duration) : activeTrack.duration}
              </span>
            </div>
          </div>

          {hasError && (
            <div className="rounded-[12px] border border-[#633034] bg-[#221214] px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-[#f3c6c8]">
              <span>تعذر تحميل الصوت الآن. تأكد من اتصالك بالإنترنت.</span>
              <button
                type="button"
                onClick={() => {
                  const audio = audioRef.current;
                  if (audio && activeTrack) {
                    setHasError(false);
                    audio.load();
                    setIsBuffering(true);
                    void audio.play().catch(() => {
                      setIsBuffering(false);
                      setHasError(true);
                    });
                  }
                }}
                className="shrink-0 px-2.5 py-1 rounded-[8px] bg-[#361d20] border border-[#734045] text-white font-semibold inline-flex items-center gap-1"
              >
                <RotateCcw size={12} />
                <span>إعادة</span>
              </button>
            </div>
          )}

          {/* أزرار التحكم الكبيرة المريحة */}
          <div className="flex items-center justify-center gap-3 pt-0.5">
            <button
              type="button"
              onClick={() => stepTrack(-1)}
              aria-label="التلاوة السابقة"
              className="min-w-[46px] min-h-[46px] rounded-[14px] border border-[#2a3b32] bg-[#111915] hover:border-[#416653] text-[#d5e3da] grid place-items-center"
            >
              <SkipForward size={18} />
            </button>

            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل التلاوة'}
              className="min-w-[148px] min-h-[48px] px-5 rounded-[15px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(29,118,88,0.34)] active:scale-[0.98] transition-transform"
            >
              {isBuffering ? (
                <>
                  <LoaderCircle size={18} className="animate-spin" />
                  <span>جاري التحميل...</span>
                </>
              ) : isPlaying ? (
                <>
                  <Pause size={18} />
                  <span>إيقاف مؤقت</span>
                </>
              ) : (
                <>
                  <Play size={18} />
                  <span>تشغيل التلاوة</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => stepTrack(1)}
              aria-label="التلاوة التالية"
              className="min-w-[46px] min-h-[46px] rounded-[14px] border border-[#2a3b32] bg-[#111915] hover:border-[#416653] text-[#d5e3da] grid place-items-center"
            >
              <SkipBack size={18} />
            </button>
          </div>
        </div>
      )}

      {/* تصنيف الحفلات وقرآن المغرب */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { key: 'الكل', label: `الكل (${toAr(RARE_RECITATIONS.length)})` },
            { key: 'حفل نادر', label: `حفلات نادرة (${toAr(concertsCount)})` },
            { key: 'قرآن المغرب', label: `قرآن المغرب (${toAr(maghribCount)})` },
          ] as Array<{ key: FilterOption; label: string }>
        ).map((tabOption) => {
          const selected = filterType === tabOption.key;
          return (
            <button
              key={tabOption.key}
              type="button"
              onClick={() => setFilterType(tabOption.key)}
              className={`min-h-[42px] px-2 rounded-[13px] border text-[11px] font-bold transition-colors ${
                selected
                  ? 'border-[#c9ad72] bg-[#241e11] text-[#f3dc9f]'
                  : 'border-[#202d26] bg-[#0e1411] text-[#a5b5ab] hover:border-[#344d40]'
              }`}
            >
              {tabOption.label}
            </button>
          );
        })}
      </div>

      {/* قائمة التلاوات الصوتية */}
      <div className="space-y-2.5">
        {filteredList.map((item, idx) => {
          const isActive = activeTrack?.id === item.id;
          const isCurrentlyPlaying = isActive && isPlaying;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectAndPlayTrack(item)}
              className={`w-full text-right rounded-[18px] border p-3.5 flex items-center justify-between gap-3 transition-all ${
                isActive
                  ? 'border-[#48a87b] bg-gradient-to-l from-[#142a1f] to-[#0e1512] shadow-[0_6px_20px_rgba(36,118,86,0.2)]'
                  : 'border-[#1f2c25] bg-[#101613] hover:border-[#345644]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span
                  className={`w-11 h-11 rounded-[14px] border grid place-items-center shrink-0 ${
                    isCurrentlyPlaying
                      ? 'bg-[#247656] border-[#55c69a] text-white'
                      : isActive
                      ? 'bg-[#1a3729] border-[#3d7c5d] text-[#83d2a7]'
                      : 'bg-[#131b17] border-[#24342c] text-[#c9ad72]'
                  }`}
                >
                  {isActive && isBuffering ? (
                    <LoaderCircle size={18} className="animate-spin" />
                  ) : isCurrentlyPlaying ? (
                    <Pause size={18} />
                  ) : (
                    <Play size={18} />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                    <span className="text-[#8da095] tabular-nums">
                      #{toAr(idx + 1)}
                    </span>
                    <span
                      className={
                        item.type === 'قرآن المغرب'
                          ? 'text-[#e3c681]'
                          : 'text-[#55c69a]'
                      }
                    >
                      {item.type}
                    </span>
                  </div>
                  <b className="block text-[14px] font-bold text-[#f1f2ec] truncate mt-0.5">
                    {item.reciter}
                  </b>
                  <span className="block text-[12px] text-[#c3d1c8] truncate">
                    {item.title} · {item.surahs}
                  </span>
                  <small className="block text-[10px] text-[#83948a] truncate mt-0.5">
                    {item.occasion}
                  </small>
                </div>
              </div>

              <span className="shrink-0 px-2.5 py-1 rounded-[9px] border border-[#28362e] bg-[#0a0f0d] text-[11px] font-bold text-[#c9ad72] tabular-nums">
                {item.duration}
              </span>
            </button>
          );
        })}

        {filteredList.length === 0 && (
          <div className="min-h-[180px] rounded-[18px] border border-[#1d2722] bg-[#0d1210] p-6 flex flex-col items-center justify-center gap-2 text-center">
            <Volume2 size={26} className="text-[#64746a]" />
            <b className="text-[13px] text-[#d5ded6]">
              لا توجد تلاوات مطابقة لبحثك
            </b>
            <small className="text-[11px] text-[#839188]">
              جرّب البحث باسم قارئ مثل عبد الباسط أو المنشاوي أو مصطفى إسماعيل.
            </small>
          </div>
        )}
      </div>
    </div>
  );
};
