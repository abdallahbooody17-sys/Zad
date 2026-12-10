import { useCallback, useEffect, useRef, useState } from 'react';
import { QURAN_RECITERS, type QuranAyah } from '../types';

export interface ActiveAudioAyah {
  number: number;
  surahNumber: number;
  numberInSurah: number;
  surahName: string;
}

export function buildAyahAudioUrl(reciterId: string, globalAyahNumber: number): string {
  const reciter =
    QURAN_RECITERS.find((r) => r.id === reciterId) || QURAN_RECITERS[0];
  return `https://cdn.islamic.network/quran/audio/${reciter.bitrate}/${reciter.id}/${globalAyahNumber}.mp3`;
}

export function useQuranAudio(reciterId: string) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<QuranAyah[]>([]);
  const continuousRef = useRef<boolean>(false);
  const currentAyahRef = useRef<QuranAyah | null>(null);
  const reciterIdRef = useRef<string>(reciterId);

  const [activeAyah, setActiveAyah] = useState<ActiveAudioAyah | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  reciterIdRef.current = reciterId;

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.preload = 'auto';
    }
    return audioRef.current;
  }, []);

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    continuousRef.current = false;
    currentAyahRef.current = null;
    setIsPlaying(false);
    setAudioLoading(false);
    setActiveAyah(null);
    setAudioError(null);
  }, []);

  const playTargetAyah = useCallback(
    async (ayah: QuranAyah, queue: QuranAyah[], continuous: boolean) => {
      const audio = ensureAudio();
      queueRef.current = queue;
      continuousRef.current = continuous;
      currentAyahRef.current = ayah;

      setAudioError(null);
      setAudioLoading(true);
      setActiveAyah({
        number: ayah.number,
        surahNumber: ayah.surahNumber,
        numberInSurah: ayah.numberInSurah,
        surahName: ayah.surahName,
      });

      const url = buildAyahAudioUrl(reciterIdRef.current, ayah.number);
      if (audio.src !== url) {
        audio.src = url;
      }

      try {
        await audio.play();
        setIsPlaying(true);
        setAudioLoading(false);
      } catch {
        setIsPlaying(false);
        setAudioLoading(false);
        setAudioError('تعذر تشغيل التلاوة الصوتية حالياً. تأكد من الاتصال أو جرّب قارئاً آخر.');
      }
    },
    [ensureAudio]
  );

  const playNext = useCallback(() => {
    const cur = currentAyahRef.current;
    const queue = queueRef.current;
    if (!cur || queue.length === 0) return;
    const idx = queue.findIndex((a) => a.number === cur.number);
    if (idx >= 0 && idx + 1 < queue.length) {
      void playTargetAyah(queue[idx + 1], queue, continuousRef.current);
    } else {
      stopAudio();
    }
  }, [playTargetAyah, stopAudio]);

  const playPrev = useCallback(() => {
    const cur = currentAyahRef.current;
    const queue = queueRef.current;
    if (!cur || queue.length === 0) return;
    const idx = queue.findIndex((a) => a.number === cur.number);
    if (idx > 0) {
      void playTargetAyah(queue[idx - 1], queue, continuousRef.current);
    }
  }, [playTargetAyah, stopAudio]);

  useEffect(() => {
    const audio = ensureAudio();

    const handleEnded = () => {
      if (continuousRef.current) {
        const cur = currentAyahRef.current;
        const queue = queueRef.current;
        const idx = cur ? queue.findIndex((a) => a.number === cur.number) : -1;
        if (idx >= 0 && idx + 1 < queue.length) {
          void playTargetAyah(queue[idx + 1], queue, true);
          return;
        }
      }
      setIsPlaying(false);
      setAudioLoading(false);
    };

    const handleError = () => {
      setIsPlaying(false);
      setAudioLoading(false);
      setAudioError('تعذر تحميل ملف التلاوة لهذه الآية.');
    };

    const handleWaiting = () => setAudioLoading(true);
    const handleCanPlay = () => setAudioLoading(false);

    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('canplay', handleCanPlay);

    return () => {
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('canplay', handleCanPlay);
    };
  }, [ensureAudio, playTargetAyah]);

  // Cleanup audio element on full unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  // If reciter changes while active, restart current ayah with new reciter
  useEffect(() => {
    if (isPlaying && currentAyahRef.current) {
      void playTargetAyah(
        currentAyahRef.current,
        queueRef.current,
        continuousRef.current
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reciterId]);

  const togglePlayPause = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !currentAyahRef.current) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      try {
        await audio.play();
        setIsPlaying(true);
        setAudioError(null);
      } catch {
        setAudioError('تعذر استئناف التشغيل.');
      }
    }
  }, [isPlaying]);

  return {
    activeAyah,
    isPlaying,
    audioLoading,
    audioError,
    playSingleAyah: (ayah: QuranAyah, queue: QuranAyah[] = [ayah]) =>
      playTargetAyah(ayah, queue, false),
    playContinuousFromAyah: (ayah: QuranAyah, queue: QuranAyah[]) =>
      playTargetAyah(ayah, queue, true),
    togglePlayPause,
    stopAudio,
    playNext,
    playPrev,
  };
}
