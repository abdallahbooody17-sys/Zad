import { useCallback, useEffect, useState } from 'react';
import { QURAN_RECITERS, type QuranSurahMeta } from '../types';

export interface SurahAudioState {
  surahNumber: number | null;
  surahName: string;
  reciterId: string;
  reciterName: string;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  autoAdvance: boolean;
  error: string | null;
}

const SURAH_NAMES_STORAGE_KEY = 'zad_quran_surah_player_v1';

const PRIMARY_MP3QURAN_SERVERS: Record<string, string> = {
  'ar.alafasy': 'https://server8.mp3quran.net/afs',
  'ar.abdulbasitmurattal': 'https://server7.mp3quran.net/basit',
  'ar.husary': 'https://server13.mp3quran.net/husr',
  'ar.minshawi': 'https://server10.mp3quran.net/minsh',
  'ar.mahermuaiqly': 'https://server12.mp3quran.net/maher',
  'ar.abdurrahmaansudais': 'https://server11.mp3quran.net/sds',
  'ar.shaatree': 'https://server11.mp3quran.net/shatri',
};

const BACKUP_QURANICAUDIO_SERVERS: Record<string, string> = {
  'ar.alafasy': 'https://download.quranicaudio.com/quran/mishaari_raashid_al_3afaasee',
  'ar.abdulbasitmurattal': 'https://download.quranicaudio.com/quran/abdul_basit_murattal',
  'ar.husary': 'https://download.quranicaudio.com/quran/mahmood_khaleel_al-husaree',
  'ar.minshawi': 'https://download.quranicaudio.com/quran/muhammad_siddeeq_al-minshaawee',
  'ar.abdurrahmaansudais': 'https://download.quranicaudio.com/quran/abdurrahmaan_as-sudays',
  'ar.shaatree': 'https://download.quranicaudio.com/quran/abu_bakr_ash-shaatree',
};

function padSurahNumber(surahNumber: number): string {
  const safe = Math.max(1, Math.min(114, Math.round(surahNumber) || 1));
  return String(safe).padStart(3, '0');
}

function getSurahCandidates(reciterId: string, surahNumber: number): string[] {
  const padded = padSurahNumber(surahNumber);
  const safeNum = Math.max(1, Math.min(114, Math.round(surahNumber) || 1));
  const urls: string[] = [];
  const primary = PRIMARY_MP3QURAN_SERVERS[reciterId];
  if (primary) {
    urls.push(`${primary}/${padded}.mp3`);
  }
  const backup = BACKUP_QURANICAUDIO_SERVERS[reciterId];
  if (backup) {
    urls.push(`${backup}/${padded}.mp3`);
  }
  if (reciterId === 'ar.alafasy' || reciterId === 'ar.abdulbasitmurattal') {
    urls.push(`https://cdn.islamic.network/quran/audio-surah/128/${reciterId}/${safeNum}.mp3`);
  }
  if (urls.length === 0) {
    urls.push(`${PRIMARY_MP3QURAN_SERVERS['ar.alafasy']}/${padded}.mp3`);
  }
  return urls;
}

function getReciterName(reciterId: string): string {
  return (
    QURAN_RECITERS.find((r) => r.id === reciterId)?.name ||
    QURAN_RECITERS[0].name
  );
}

interface SavedPlaybackSnapshot {
  surahNumber: number;
  surahName: string;
  reciterId: string;
  currentTime: number;
  autoAdvance: boolean;
}

function loadSavedSnapshot(): SavedPlaybackSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SURAH_NAMES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPlaybackSnapshot>;
    if (
      typeof parsed.surahNumber === 'number' &&
      parsed.surahNumber >= 1 &&
      parsed.surahNumber <= 114
    ) {
      return {
        surahNumber: parsed.surahNumber,
        surahName: typeof parsed.surahName === 'string' ? parsed.surahName : `سورة رقم ${parsed.surahNumber}`,
        reciterId: typeof parsed.reciterId === 'string' ? parsed.reciterId : QURAN_RECITERS[0].id,
        currentTime: Number.isFinite(Number(parsed.currentTime)) ? Math.max(0, Number(parsed.currentTime)) : 0,
        autoAdvance: parsed.autoAdvance !== false,
      };
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

class SurahAudioEngine {
  private audio: HTMLAudioElement | null = null;
  private listeners = new Set<(state: SurahAudioState) => void>();
  private surahCatalog: QuranSurahMeta[] = [];
  private candidateUrls: string[] = [];
  private candidateIndex = 0;
  private lastSavedAt = 0;
  private pendingSeekSeconds: number | null = null;
  private state: SurahAudioState;

  constructor() {
    const saved = loadSavedSnapshot();
    this.state = {
      surahNumber: null,
      surahName: '',
      reciterId: saved?.reciterId || QURAN_RECITERS[0].id,
      reciterName: getReciterName(saved?.reciterId || QURAN_RECITERS[0].id),
      isPlaying: false,
      isBuffering: false,
      currentTime: 0,
      duration: 0,
      autoAdvance: saved?.autoAdvance ?? true,
      error: null,
    };
  }

  private ensureAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (this.audio) return this.audio;

    const audio = new Audio();
    audio.preload = 'metadata';
    this.audio = audio;

    audio.addEventListener('playing', () => {
      this.setState({ isPlaying: true, isBuffering: false, error: null });
      this.updateMediaSessionState();
    });

    audio.addEventListener('pause', () => {
      this.setState({ isPlaying: false, isBuffering: false });
      this.persistSnapshot(true);
      this.updateMediaSessionState();
    });

    audio.addEventListener('waiting', () => {
      this.setState({ isBuffering: true });
    });

    audio.addEventListener('canplay', () => {
      this.setState({ isBuffering: false });
    });

    audio.addEventListener('loadedmetadata', () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      if (this.pendingSeekSeconds !== null && dur > 0) {
        const clamped = Math.max(0, Math.min(dur - 1, this.pendingSeekSeconds));
        this.pendingSeekSeconds = null;
        try {
          audio.currentTime = clamped;
        } catch {
          // Ignore seek clamp error
        }
      }
      this.setState({
        duration: dur,
        currentTime: audio.currentTime || 0,
      });
      this.updateMediaSessionPosition();
    });

    audio.addEventListener('durationchange', () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      if (dur > 0) {
        this.setState({ duration: dur });
        this.updateMediaSessionPosition();
      }
    });

    audio.addEventListener('timeupdate', () => {
      const ct = audio.currentTime || 0;
      this.setState({ currentTime: ct });
      this.persistSnapshot(false);
      this.updateMediaSessionPosition();
    });

    audio.addEventListener('ended', () => {
      const curNum = this.state.surahNumber;
      if (this.state.autoAdvance && curNum && curNum < 114) {
        void this.playSurah(curNum + 1, this.state.reciterId, this.resolveSurahName(curNum + 1), 0);
        return;
      }
      this.setState({ isPlaying: false, isBuffering: false, currentTime: 0 });
      this.persistSnapshot(true);
      this.updateMediaSessionState();
    });

    audio.addEventListener('error', () => {
      if (this.candidateIndex + 1 < this.candidateUrls.length) {
        this.candidateIndex += 1;
        const nextUrl = this.candidateUrls[this.candidateIndex];
        audio.src = nextUrl;
        audio.load();
        void audio.play().catch(() => {
          // Wait for next error or play handler
        });
        return;
      }
      this.setState({
        isPlaying: false,
        isBuffering: false,
        error: 'تعذر تحميل التلاوة الصوتية حالياً. تأكد من اتصال الإنترنت.',
      });
      this.updateMediaSessionState();
    });

    return audio;
  }

  private resolveSurahName(surahNumber: number, explicitName?: string): string {
    if (explicitName) return explicitName;
    const found = this.surahCatalog.find((s) => s.number === surahNumber);
    if (found?.name) return found.name;
    return `سورة رقم ${surahNumber}`;
  }

  private setState(partial: Partial<SurahAudioState>) {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private persistSnapshot(force: boolean) {
    if (typeof window === 'undefined' || !this.state.surahNumber) return;
    const now = Date.now();
    if (!force && now - this.lastSavedAt < 4000) return;
    this.lastSavedAt = now;
    try {
      const payload: SavedPlaybackSnapshot = {
        surahNumber: this.state.surahNumber,
        surahName: this.state.surahName,
        reciterId: this.state.reciterId,
        currentTime: this.state.currentTime,
        autoAdvance: this.state.autoAdvance,
      };
      localStorage.setItem(SURAH_NAMES_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }

  private setupMediaSessionHandlers() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('play', () => {
        void this.resume();
      });
      ms.setActionHandler('pause', () => {
        this.pause();
      });
      ms.setActionHandler('stop', () => {
        this.stop();
      });
      ms.setActionHandler('seekbackward', (details) => {
        this.seekBy(-(details.seekOffset || 15));
      });
      ms.setActionHandler('seekforward', (details) => {
        this.seekBy(details.seekOffset || 15);
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          this.seekTo(details.seekTime);
        }
      });
      ms.setActionHandler('previoustrack', () => {
        void this.prevSurah();
      });
      ms.setActionHandler('nexttrack', () => {
        void this.nextSurah();
      });
    } catch {
      // Some browsers don't support all MediaSession action handlers
    }
  }

  private updateMediaSessionMetadata() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!this.state.surahNumber) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: this.state.surahName || `سورة رقم ${this.state.surahNumber}`,
        artist: this.state.reciterName,
        album: 'زاد المسلم — تلاوة القرآن الكريم',
        artwork: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch {
      // Ignore MediaMetadata failure
    }
    this.setupMediaSessionHandlers();
    this.updateMediaSessionState();
  }

  private updateMediaSessionState() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = !this.state.surahNumber
        ? 'none'
        : this.state.isPlaying
        ? 'playing'
        : 'paused';
    } catch {
      // Ignore
    }
  }

  private updateMediaSessionPosition() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (typeof ms.setPositionState !== 'function') return;
    const duration = this.state.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    try {
      ms.setPositionState({
        duration,
        playbackRate: 1,
        position: Math.max(0, Math.min(duration, this.state.currentTime || 0)),
      });
    } catch {
      // Ignore invalid position errors
    }
  }

  subscribe(listener: (state: SurahAudioState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): SurahAudioState {
    return this.state;
  }

  setSurahCatalog(surahs: QuranSurahMeta[]) {
    if (Array.isArray(surahs) && surahs.length > 0) {
      this.surahCatalog = surahs;
    }
  }

  getSavedResumeFor(surahNumber: number, reciterId: string): number {
    const snap = loadSavedSnapshot();
    if (
      snap &&
      snap.surahNumber === surahNumber &&
      snap.reciterId === reciterId &&
      snap.currentTime > 3
    ) {
      return snap.currentTime;
    }
    return 0;
  }

  async playSurah(
    surahNumber: number,
    reciterId: string,
    surahName?: string,
    startAtSeconds?: number
  ) {
    const audio = this.ensureAudio();
    if (!audio) return;

    const safeSurah = Math.max(1, Math.min(114, Math.round(surahNumber) || 1));
    const resolvedName = this.resolveSurahName(safeSurah, surahName);
    const resolvedReciter = reciterId || this.state.reciterId || QURAN_RECITERS[0].id;
    const resolvedReciterName = getReciterName(resolvedReciter);

    // Notify other audio players (e.g. Ayah-tap reader / Rare Recitations) to pause cleanly
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('zad:surah-audio-play'));
    }

    const sameTrack =
      this.state.surahNumber === safeSurah &&
      this.state.reciterId === resolvedReciter &&
      Boolean(audio.src);

    if (sameTrack && startAtSeconds === undefined) {
      await this.togglePlayPause();
      return;
    }

    this.candidateUrls = getSurahCandidates(resolvedReciter, safeSurah);
    this.candidateIndex = 0;
    this.pendingSeekSeconds =
      typeof startAtSeconds === 'number' && startAtSeconds > 0
        ? startAtSeconds
        : null;

    this.setState({
      surahNumber: safeSurah,
      surahName: resolvedName,
      reciterId: resolvedReciter,
      reciterName: resolvedReciterName,
      isPlaying: false,
      isBuffering: true,
      currentTime: this.pendingSeekSeconds ?? 0,
      duration: 0,
      error: null,
    });

    this.updateMediaSessionMetadata();
    audio.src = this.candidateUrls[0];
    audio.load();

    try {
      await audio.play();
      this.setState({ isPlaying: true, isBuffering: false, error: null });
      this.persistSnapshot(true);
      this.updateMediaSessionState();
    } catch {
      this.setState({
        isPlaying: false,
        isBuffering: false,
        error: 'اضغط على زر التشغيل لبدء الاستماع.',
      });
    }
  }

  async changeReciter(reciterId: string) {
    const resolvedName = getReciterName(reciterId);
    const wasActive = this.state.surahNumber !== null;
    const wasPlaying = this.state.isPlaying;
    const curSurah = this.state.surahNumber;
    const curSurahName = this.state.surahName;

    this.setState({
      reciterId,
      reciterName: resolvedName,
    });

    if (wasActive && curSurah) {
      if (wasPlaying) {
        await this.playSurah(curSurah, reciterId, curSurahName, 0);
      } else if (this.audio) {
        this.candidateUrls = getSurahCandidates(reciterId, curSurah);
        this.candidateIndex = 0;
        this.audio.src = this.candidateUrls[0];
        this.setState({ currentTime: 0, duration: 0 });
        this.updateMediaSessionMetadata();
      }
    }
  }

  async resume() {
    const audio = this.audio;
    if (!audio || !this.state.surahNumber) return;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('zad:surah-audio-play'));
    }
    try {
      await audio.play();
      this.setState({ isPlaying: true, error: null });
      this.updateMediaSessionState();
    } catch {
      this.setState({ error: 'تعذر استئناف التلاوة.' });
    }
  }

  pause() {
    const audio = this.audio;
    if (!audio) return;
    audio.pause();
    this.setState({ isPlaying: false, isBuffering: false });
    this.persistSnapshot(true);
    this.updateMediaSessionState();
  }

  async togglePlayPause() {
    if (!this.state.surahNumber) return;
    if (this.state.isPlaying) {
      this.pause();
    } else {
      await this.resume();
    }
  }

  stop() {
    const audio = this.audio;
    this.persistSnapshot(true);
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      audio.removeAttribute('src');
      audio.load();
    }
    this.setState({
      surahNumber: null,
      surahName: '',
      isPlaying: false,
      isBuffering: false,
      currentTime: 0,
      duration: 0,
      error: null,
    });
    this.updateMediaSessionState();
  }

  seekTo(seconds: number) {
    const audio = this.audio;
    if (!audio || !this.state.surahNumber) return;
    const max =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : this.state.duration;
    const target = Math.max(0, max > 0 ? Math.min(max - 0.5, seconds) : seconds);
    try {
      audio.currentTime = target;
      this.setState({ currentTime: target });
      this.persistSnapshot(true);
      this.updateMediaSessionPosition();
    } catch {
      // Ignore seek errors before metadata ready
    }
  }

  seekBy(deltaSeconds: number) {
    const cur = this.audio?.currentTime ?? this.state.currentTime;
    this.seekTo(cur + deltaSeconds);
  }

  async nextSurah() {
    const cur = this.state.surahNumber ?? 1;
    const next = cur >= 114 ? 1 : cur + 1;
    await this.playSurah(
      next,
      this.state.reciterId,
      this.resolveSurahName(next),
      0
    );
  }

  async prevSurah() {
    const cur = this.state.surahNumber ?? 1;
    const prev = cur <= 1 ? 114 : cur - 1;
    await this.playSurah(
      prev,
      this.state.reciterId,
      this.resolveSurahName(prev),
      0
    );
  }

  setAutoAdvance(enabled: boolean) {
    this.setState({ autoAdvance: enabled });
    this.persistSnapshot(true);
  }
}

export const quranSurahEngine = new SurahAudioEngine();

export function pauseBackgroundSurahAudio() {
  if (quranSurahEngine.getState().isPlaying) {
    quranSurahEngine.pause();
  }
}

export function useSurahAudioPlayer(surahs?: QuranSurahMeta[]) {
  const [state, setState] = useState<SurahAudioState>(() =>
    quranSurahEngine.getState()
  );

  useEffect(() => {
    if (surahs && surahs.length > 0) {
      quranSurahEngine.setSurahCatalog(surahs);
    }
  }, [surahs]);

  useEffect(() => {
    return quranSurahEngine.subscribe(setState);
  }, []);

  const playSurah = useCallback(
    (
      surahNumber: number,
      reciterId: string,
      surahName?: string,
      startAtSeconds?: number
    ) => quranSurahEngine.playSurah(surahNumber, reciterId, surahName, startAtSeconds),
    []
  );

  const changeReciter = useCallback(
    (reciterId: string) => quranSurahEngine.changeReciter(reciterId),
    []
  );

  const togglePlayPause = useCallback(
    () => quranSurahEngine.togglePlayPause(),
    []
  );

  const pause = useCallback(() => quranSurahEngine.pause(), []);
  const stop = useCallback(() => quranSurahEngine.stop(), []);
  const seekTo = useCallback((sec: number) => quranSurahEngine.seekTo(sec), []);
  const seekBy = useCallback(
    (delta: number) => quranSurahEngine.seekBy(delta),
    []
  );
  const nextSurah = useCallback(() => quranSurahEngine.nextSurah(), []);
  const prevSurah = useCallback(() => quranSurahEngine.prevSurah(), []);
  const setAutoAdvance = useCallback(
    (enabled: boolean) => quranSurahEngine.setAutoAdvance(enabled),
    []
  );

  return {
    state,
    playSurah,
    changeReciter,
    togglePlayPause,
    pause,
    stop,
    seekTo,
    seekBy,
    nextSurah,
    prevSurah,
    setAutoAdvance,
    getSavedResumeFor: (surahNum: number, recId: string) =>
      quranSurahEngine.getSavedResumeFor(surahNum, recId),
  };
}
