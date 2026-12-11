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

export interface LocatedQuranPage {
  page: number;
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  juz: number;
  hizbQuarter: number;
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

function generateTempId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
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
  const [userDataLoaded, setUserDataLoaded] = useState(false);

  const segmentCacheRef = useRef<Map<string, QuranSegmentResponse>>(new Map());
  const locateCacheRef = useRef<Map<string, LocatedQuranPage>>(new Map());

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
      const res = await fetch('/api/quran/meta', {
        credentials: 'same-origin',
      });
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
      const res = await fetch('/api/quran/user-data', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...headers,
        },
      });
      if (!res.ok) {
        setUserDataLoaded(true);
        return;
      }
      const data = (await res.json()) as Partial<LocalQuranUserState>;
      setUserState((prev) => {
        const serverBookmarks = Array.isArray(data.bookmarks) ? data.bookmarks : [];
        const serverIds = new Set(serverBookmarks.map((b) => b.id));
        const pendingLocal = prev.bookmarks.filter(
          (b) => b.id.startsWith('local-') && !serverIds.has(b.id)
        );
        const mergedBookmarks = [...pendingLocal, ...serverBookmarks];

        const next: LocalQuranUserState = {
          progress: data.progress ?? prev.progress ?? null,
          bookmarks: mergedBookmarks,
          favorites: Array.isArray(data.favorites) ? data.favorites : prev.favorites,
          settings: {
            ...DEFAULT_QURAN_SETTINGS,
            ...(data.settings || prev.settings || {}),
          },
        };
        persistLocalUserState(next);
        return next;
      });
    } catch {
      // Keep local cache if offline
    } finally {
      setUserDataLoaded(true);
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
        }`,
        { credentials: 'same-origin' }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'تعذر تحميل الآيات الكريمة.');
      }
      const data = (await res.json()) as QuranSegmentResponse;
      if (segmentCacheRef.current.size > 60) {
        const first = segmentCacheRef.current.keys().next().value;
        if (first) segmentCacheRef.current.delete(first);
      }
      segmentCacheRef.current.set(cacheKey, data);
      return data;
    },
    []
  );

  const locatePage = useCallback(
    async (params: {
      mode?: 'surah' | 'juz' | 'hizbQuarter' | 'ayah';
      value?: number;
      surah?: number;
      ayah?: number;
    }): Promise<LocatedQuranPage> => {
      const cacheKey = `${params.mode || 'ayah'}:${params.value || ''}:${
        params.surah || ''
      }:${params.ayah || ''}`;
      const hit = locateCacheRef.current.get(cacheKey);
      if (hit) return hit;

      const qs = new URLSearchParams();
      if (params.mode) qs.set('mode', params.mode);
      if (params.value !== undefined) qs.set('value', String(params.value));
      if (params.surah !== undefined) qs.set('surah', String(params.surah));
      if (params.ayah !== undefined) qs.set('ayah', String(params.ayah));

      const res = await fetch(`/api/quran/locate?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'تعذر تحديد موضع الصفحة.');
      }
      const located = (await res.json()) as LocatedQuranPage;
      locateCacheRef.current.set(cacheKey, located);
      return located;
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
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
          body: JSON.stringify(nextProgress),
        });
      } catch {
        // Offline-safe: kept in localStorage
      }
    },
    [getAuthHeaders, persistLocalUserState]
  );

  const addBookmark = useCallback(
    async (
      ayah: QuranAyah,
      options?: { title?: string; note?: string }
    ): Promise<QuranBookmark> => {
      const tempId = generateTempId('local-bm');
      const trimmedTitle = options?.title?.trim() || null;
      const trimmedNote = options?.note?.trim() || null;

      const optimisticBookmark: QuranBookmark = {
        id: tempId,
        title: trimmedTitle,
        surah_number: ayah.surahNumber,
        surah_name: ayah.surahName,
        ayah_number: ayah.numberInSurah,
        page_number: ayah.page,
        juz_number: ayah.juz,
        ayah_text: ayah.text,
        note: trimmedNote,
        created_at: new Date().toISOString(),
      };

      setUserState((prev) => {
        const next = {
          ...prev,
          bookmarks: [optimisticBookmark, ...prev.bookmarks],
        };
        persistLocalUserState(next);
        return next;
      });

      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/quran/bookmarks', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
          body: JSON.stringify(optimisticBookmark),
        });

        if (res.ok) {
          const data = (await res.json()) as { bookmark?: QuranBookmark };
          if (data.bookmark) {
            const saved = data.bookmark;
            setUserState((prev) => {
              const next = {
                ...prev,
                bookmarks: prev.bookmarks.map((b) =>
                  b.id === tempId ? saved : b
                ),
              };
              persistLocalUserState(next);
              return next;
            });
            return saved;
          }
        }
      } catch {
        // Offline-safe: retained in localStorage with local- prefix so loadUserData keeps it
      }
      return optimisticBookmark;
    },
    [getAuthHeaders, persistLocalUserState]
  );

  const updateBookmark = useCallback(
    async (
      id: string,
      patch: { title?: string | null; note?: string | null }
    ) => {
      setUserState((prev) => {
        const next = {
          ...prev,
          bookmarks: prev.bookmarks.map((b) =>
            b.id === id
              ? {
                  ...b,
                  title: patch.title !== undefined ? patch.title : b.title,
                  note: patch.note !== undefined ? patch.note : b.note,
                }
              : b
          ),
        };
        persistLocalUserState(next);
        return next;
      });

      if (id.startsWith('local-')) return;

      try {
        const headers = await getAuthHeaders();
        await fetch(`/api/quran/bookmarks/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
          body: JSON.stringify(patch),
        });
      } catch {
        // Offline-safe
      }
    },
    [getAuthHeaders, persistLocalUserState]
  );

  const removeBookmarkById = useCallback(
    async (id: string) => {
      setUserState((prev) => {
        const next = {
          ...prev,
          bookmarks: prev.bookmarks.filter((b) => b.id !== id),
        };
        persistLocalUserState(next);
        return next;
      });

      if (id.startsWith('local-')) return;

      try {
        const headers = await getAuthHeaders();
        await fetch(`/api/quran/bookmarks/id/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
        });
      } catch {
        // Offline-safe
      }
    },
    [getAuthHeaders, persistLocalUserState]
  );

  const toggleBookmark = useCallback(
    async (
      ayah: QuranAyah,
      note?: string,
      title?: string
    ): Promise<'added' | 'removed'> => {
      const existing = userState.bookmarks.find(
        (b) =>
          b.surah_number === ayah.surahNumber &&
          b.ayah_number === ayah.numberInSurah
      );

      if (existing && note === undefined && title === undefined) {
        await removeBookmarkById(existing.id);
        return 'removed';
      }

      if (existing) {
        await updateBookmark(existing.id, {
          title: title !== undefined ? title.trim() || null : existing.title ?? null,
          note: note !== undefined ? note.trim() || null : existing.note ?? null,
        });
        return 'added';
      }

      await addBookmark(ayah, { title, note });
      return 'added';
    },
    [addBookmark, removeBookmarkById, updateBookmark, userState.bookmarks]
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
          credentials: 'same-origin',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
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
            {
              method: 'DELETE',
              credentials: 'same-origin',
              headers: {
                'X-Requested-With': 'XMLHttpRequest',
                ...headers,
              },
            }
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
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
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
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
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

  const pageBookmarkCountMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const b of userState.bookmarks) {
      map.set(b.page_number, (map.get(b.page_number) || 0) + 1);
    }
    return map;
  }, [userState.bookmarks]);

  return {
    meta,
    metaLoading,
    metaError,
    reloadMeta: loadMeta,
    userDataLoaded,
    progress: userState.progress,
    bookmarks: userState.bookmarks,
    favorites: userState.favorites,
    settings: userState.settings,
    favoriteKeys,
    bookmarkMap,
    pageBookmarkCountMap,
    readSegment,
    locatePage,
    saveProgress,
    addBookmark,
    updateBookmark,
    removeBookmarkById,
    toggleBookmark,
    removeBookmark,
    toggleFavoriteAyah,
    updateSettings,
  };
}
