import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_QURAN_SETTINGS,
  type QuranAyah,
  type QuranBookmark,
  type QuranFavorite,
  type QuranMetaPayload,
  type QuranReaderMode,
  type QuranReadingProgress,
  type QuranSurahMeta,
  type QuranUserSettings,
} from '../types';

export interface QuranSegmentResponse {
  mode: QuranReaderMode;
  value: number;
  surahMeta: QuranSurahMeta | null;
  surahsInSegment: QuranSurahMeta[];
  ayahs: QuranAyah[];
}

interface LocalQuranUserState {
  progress: QuranReadingProgress | null;
  bookmarks: QuranBookmark[];
  favorites: QuranFavorite[];
  settings: QuranUserSettings;
}

const META_STORAGE_KEY = 'zad_quran_meta_v1';

function ayahKey(surahNumber: number, ayahNumber: number): string {
  return `${surahNumber}:${ayahNumber}`;
}

export function useQuranData(
  userKey: string,
  getAuthHeaders: () => Promise<Record<string, string>>
) {
  const [meta, setMeta] = useState<QuranMetaPayload | null>(() => {
    try {
      const raw = localStorage.getItem(META_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as QuranMetaPayload) : null;
    } catch {
      return null;
    }
  });
  const [metaLoading, setMetaLoading] = useState(!meta);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [userState, setUserState] = useState<LocalQuranUserState>(() => {
    try {
      const raw = localStorage.getItem(`zad_quran_state_${userKey}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalQuranUserState>;
        return {
          progress: parsed.progress ?? null,
          bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
          favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
          settings: {
            ...DEFAULT_QURAN_SETTINGS,
            ...(parsed.settings || {}),
          },
        };
      }
    } catch {
      // Ignore invalid cached data
    }
    return {
      progress: null,
      bookmarks: [],
      favorites: [],
      settings: { ...DEFAULT_QURAN_SETTINGS },
    };
  });

  const segmentCacheRef = useRef<Map<string, QuranSegmentResponse>>(new Map());

  const persistLocalUserState = useCallback(
    (next: LocalQuranUserState) => {
      try {
        localStorage.setItem(`zad_quran_state_${userKey}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    },
    [userKey]
  );

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const res = await fetch('/api/quran/meta');
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'تعذر تحميل فهرس القرآن الكريم.');
      }
      const data = (await res.json()) as QuranMetaPayload;
      setMeta(data);
      try {
        localStorage.setItem(META_STORAGE_KEY, JSON.stringify(data));
      } catch {
        // Ignore storage quota errors
      }
    } catch (err: unknown) {
      if (!meta) {
        setMetaError(
          err instanceof Error
            ? err.message
            : 'تعذر الاتصال لتحميل فهرس القرآن الكريم.'
        );
      }
    } finally {
      setMetaLoading(false);
    }
  }, [meta]);

  const loadUserData = useCallback(async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/quran/user-data', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as Partial<LocalQuranUserState>;
      const next: LocalQuranUserState = {
        progress: data.progress ?? null,
        bookmarks: Array.isArray(data.bookmarks) ? data.bookmarks : [],
        favorites: Array.isArray(data.favorites) ? data.favorites : [],
        settings: {
          ...DEFAULT_QURAN_SETTINGS,
          ...(data.settings || {}),
        },
      };
      setUserState(next);
      persistLocalUserState(next);
    } catch {
      // Keep local cache if offline
    }
  }, [getAuthHeaders, persistLocalUserState]);

  useEffect(() => {
    if (!meta) {
      void loadMeta();
    }
  }, [meta, loadMeta]);

  useEffect(() => {
    void loadUserData();
  }, [loadUserData]);

  const readSegment = useCallback(
    async (
      mode: QuranReaderMode,
      value: number,
      withTranslation: boolean
    ): Promise<QuranSegmentResponse> => {
      const cacheKey = `${mode}:${value}:${withTranslation ? 1 : 0}`;
      const hit = segmentCacheRef.current.get(cacheKey);
      if (hit) return hit;

      const res = await fetch(
        `/api/quran/read?mode=${encodeURIComponent(mode)}&value=${value}&withTranslation=${
          withTranslation ? '1' : '0'
        }`
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'تعذر تحميل الآيات الكريمة.');
      }
      const data = (await res.json()) as QuranSegmentResponse;
      if (segmentCacheRef.current.size > 40) {
        const first = segmentCacheRef.current.keys().next().value;
        if (first) segmentCacheRef.current.delete(first);
      }
      segmentCacheRef.current.set(cacheKey, data);
      return data;
    },
    []
  );

  const saveProgress = useCallback(
    async (ayah: QuranAyah) => {
      const nextProgress: QuranReadingProgress = {
        surah_number: ayah.surahNumber,
        surah_name: ayah.surahName,
        ayah_number: ayah.numberInSurah,
        page_number: ayah.page,
        juz_number: ayah.juz,
        hizb_quarter: ayah.hizbQuarter,
        ayah_text_preview: ayah.text.slice(0, 110),
        updated_at: new Date().toISOString(),
      };

      setUserState((prev) => {
        const next = { ...prev, progress: nextProgress };
        persistLocalUserState(next);
        return next;
      });

      try {
        const headers = await getAuthHeaders();
        await fetch('/api/quran/progress', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(nextProgress),
        });
      } catch {
        // Offline-safe: kept in localStorage
      }
    },
    [getAuthHeaders, persistLocalUserState]
  );

  const toggleBookmark = useCallback(
    async (ayah: QuranAyah, note?: string): Promise<'added' | 'removed'> => {
      const exists = userState.bookmarks.some(
        (b) =>
          b.surah_number === ayah.surahNumber &&
          b.ayah_number === ayah.numberInSurah
      );

      if (exists && note === undefined) {
        setUserState((prev) => {
          const next = {
            ...prev,
            bookmarks: prev.bookmarks.filter(
              (b) =>
                !(
                  b.surah_number === ayah.surahNumber &&
                  b.ayah_number === ayah.numberInSurah
                )
            ),
          };
          persistLocalUserState(next);
          return next;
        });

        try {
          const headers = await getAuthHeaders();
          await fetch(
            `/api/quran/bookmarks/${ayah.surahNumber}/${ayah.numberInSurah}`,
            { method: 'DELETE', headers }
          );
        } catch {
          // Offline-safe
        }
        return 'removed';
      }

      const optimisticBookmark: QuranBookmark = {
        id: `bm-${ayah.surahNumber}-${ayah.numberInSurah}`,
        surah_number: ayah.surahNumber,
        surah_name: ayah.surahName,
        ayah_number: ayah.numberInSurah,
        page_number: ayah.page,
        juz_number: ayah.juz,
        ayah_text: ayah.text,
        note: note?.trim() ? note.trim() : null,
        created_at: new Date().toISOString(),
      };

      setUserState((prev) => {
        const filtered = prev.bookmarks.filter(
          (b) =>
            !(
              b.surah_number === ayah.surahNumber &&
              b.ayah_number === ayah.numberInSurah
            )
        );
        const next = {
          ...prev,
          bookmarks: [optimisticBookmark, ...filtered],
        };
        persistLocalUserState(next);
        return next;
      });

      try {
        const headers = await getAuthHeaders();
        await fetch('/api/quran/bookmarks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(optimisticBookmark),
        });
      } catch {
        // Offline-safe
      }
      return 'added';
    },
    [getAuthHeaders, persistLocalUserState, userState.bookmarks]
  );

  const removeBookmark = useCallback(
    async (surahNumber: number, ayahNumber: number) => {
      setUserState((prev) => {
        const next = {
          ...prev,
          bookmarks: prev.bookmarks.filter(
            (b) =>
              !(b.surah_number === surahNumber && b.ayah_number === ayahNumber)
          ),
        };
        persistLocalUserState(next);
        return next;
      });

      try {
        const headers = await getAuthHeaders();
        await fetch(`/api/quran/bookmarks/${surahNumber}/${ayahNumber}`, {
          method: 'DELETE',
          headers,
        });
      } catch {
        // Offline-safe
      }
    },
    [getAuthHeaders, persistLocalUserState]
  );

  const toggleFavoriteAyah = useCallback(
    async (ayah: QuranAyah): Promise<'added' | 'removed'> => {
      const exists = userState.favorites.some(
        (f) =>
          f.surah_number === ayah.surahNumber &&
          f.ayah_number === ayah.numberInSurah
      );

      if (exists) {
        setUserState((prev) => {
          const next = {
            ...prev,
            favorites: prev.favorites.filter(
              (f) =>
                !(
                  f.surah_number === ayah.surahNumber &&
                  f.ayah_number === ayah.numberInSurah
                )
            ),
          };
          persistLocalUserState(next);
          return next;
        });

        try {
          const headers = await getAuthHeaders();
          await fetch(
            `/api/quran/favorites/${ayah.surahNumber}/${ayah.numberInSurah}`,
            { method: 'DELETE', headers }
          );
        } catch {
          // Offline-safe
        }
        return 'removed';
      }

      const optimisticFav: QuranFavorite = {
        id: `fav-${ayah.surahNumber}-${ayah.numberInSurah}`,
        surah_number: ayah.surahNumber,
        surah_name: ayah.surahName,
        ayah_number: ayah.numberInSurah,
        page_number: ayah.page,
        juz_number: ayah.juz,
        ayah_text: ayah.text,
        created_at: new Date().toISOString(),
      };

      setUserState((prev) => {
        const next = {
          ...prev,
          favorites: [optimisticFav, ...prev.favorites],
        };
        persistLocalUserState(next);
        return next;
      });

      try {
        const headers = await getAuthHeaders();
        await fetch('/api/quran/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(optimisticFav),
        });
      } catch {
        // Offline-safe
      }
      return 'added';
    },
    [getAuthHeaders, persistLocalUserState, userState.favorites]
  );

  const updateSettings = useCallback(
    async (partial: Partial<QuranUserSettings>) => {
      let mergedSettings: QuranUserSettings = {
        ...userState.settings,
        ...partial,
      };
      setUserState((prev) => {
        mergedSettings = { ...prev.settings, ...partial };
        const next = { ...prev, settings: mergedSettings };
        persistLocalUserState(next);
        return next;
      });

      try {
        const headers = await getAuthHeaders();
        await fetch('/api/quran/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(mergedSettings),
        });
      } catch {
        // Offline-safe
      }
    },
    [getAuthHeaders, persistLocalUserState, userState.settings]
  );

  const favoriteKeys = useMemo(() => {
    const set = new Set<string>();
    for (const f of userState.favorites) {
      set.add(ayahKey(f.surah_number, f.ayah_number));
    }
    return set;
  }, [userState.favorites]);

  const bookmarkMap = useMemo(() => {
    const map = new Map<string, QuranBookmark>();
    for (const b of userState.bookmarks) {
      map.set(ayahKey(b.surah_number, b.ayah_number), b);
    }
    return map;
  }, [userState.bookmarks]);

  return {
    meta,
    metaLoading,
    metaError,
    reloadMeta: loadMeta,
    progress: userState.progress,
    bookmarks: userState.bookmarks,
    favorites: userState.favorites,
    settings: userState.settings,
    favoriteKeys,
    bookmarkMap,
    readSegment,
    saveProgress,
    toggleBookmark,
    removeBookmark,
    toggleFavoriteAyah,
    updateSettings,
  };
}
