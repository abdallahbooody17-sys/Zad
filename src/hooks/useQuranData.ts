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
import {
  getQuranCachedPageCount,
  loadQuranMetaFromIdb,
  loadQuranPageFromIdb,
  loadQuranUserSnapshotFromIdb,
  locateOfflineQuranPage,
  readOfflineQuranSegment,
  saveQuranMetaToIdb,
  saveQuranPageToIdb,
  saveQuranPagesBatchToIdb,
  saveQuranUserSnapshotToIdb,
  type OfflineQuranPageRecord,
} from '../utils/offlineDb';
import {
  enqueueOfflineMutation,
  handleLocalBookmarkMutation,
} from '../utils/offlineSync';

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

let offlineBundleSyncPromise: Promise<void> | null = null;

async function ensureFullQuranCachedOffline(
  onMetaLoaded?: (meta: QuranMetaPayload) => void
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (offlineBundleSyncPromise) return offlineBundleSyncPromise;

  offlineBundleSyncPromise = (async () => {
    try {
      const count = await getQuranCachedPageCount();
      if (count >= 604) return;

      const res = await fetch('/api/quran/offline-bundle', {
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const bundle = (await res.json()) as {
        meta?: QuranMetaPayload;
        pages?: OfflineQuranPageRecord[];
      };
      if (bundle.meta) {
        await saveQuranMetaToIdb(bundle.meta);
        try {
          localStorage.setItem(META_STORAGE_KEY, JSON.stringify(bundle.meta));
        } catch {
          // Ignore quota errors
        }
        onMetaLoaded?.(bundle.meta);
      }
      if (Array.isArray(bundle.pages) && bundle.pages.length > 0) {
        await saveQuranPagesBatchToIdb(bundle.pages);
      }
    } catch {
      // Retry on next online session
    } finally {
      offlineBundleSyncPromise = null;
    }
  })();

  return offlineBundleSyncPromise;
}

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
  const metaRef = useRef<QuranMetaPayload | null>(meta);
  metaRef.current = meta;

  const persistLocalUserState = useCallback(
    (next: LocalQuranUserState) => {
      try {
        localStorage.setItem(`zad_quran_state_${userKey}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      void saveQuranUserSnapshotToIdb(userKey, {
        ...next,
        updatedAt: new Date().toISOString(),
      });
    },
    [userKey]
  );

  // Hydrate Quran meta & user snapshot from IndexedDB on startup (critical for offline)
  useEffect(() => {
    let active = true;
    void (async () => {
      if (!metaRef.current) {
        const idbMeta = await loadQuranMetaFromIdb();
        if (active && idbMeta) {
          setMeta(idbMeta);
          setMetaLoading(false);
          setMetaError(null);
        }
      }
      const idbUser = await loadQuranUserSnapshotFromIdb(userKey);
      if (active && idbUser) {
        setUserState((prev) => ({
          progress: prev.progress ?? idbUser.progress ?? null,
          bookmarks:
            prev.bookmarks.length > 0 ? prev.bookmarks : idbUser.bookmarks || [],
          favorites:
            prev.favorites.length > 0 ? prev.favorites : idbUser.favorites || [],
          settings: {
            ...DEFAULT_QURAN_SETTINGS,
            ...(idbUser.settings || {}),
            ...(prev.settings || {}),
          },
        }));
      }
    })();
    return () => {
      active = false;
    };
  }, [userKey]);

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const idbMeta = await loadQuranMetaFromIdb();
      if (idbMeta) {
        setMeta(idbMeta);
        setMetaLoading(false);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          return;
        }
      }

      const res = await fetch('/api/quran/meta', {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'تعذر تحميل فهرس القرآن الكريم.');
      }
      const data = (await res.json()) as QuranMetaPayload;
      setMeta(data);
      void saveQuranMetaToIdb(data);
      try {
        localStorage.setItem(META_STORAGE_KEY, JSON.stringify(data));
      } catch {
        // Ignore storage quota errors
      }
    } catch (err: unknown) {
      if (!metaRef.current) {
        const idbMeta = await loadQuranMetaFromIdb();
        if (idbMeta) {
          setMeta(idbMeta);
        } else {
          setMetaError(
            err instanceof Error
              ? err.message
              : 'تعذر الاتصال لتحميل فهرس القرآن الكريم.'
          );
        }
      }
    } finally {
      setMetaLoading(false);
    }
  }, []);

  const loadUserData = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setUserDataLoaded(true);
      return;
    }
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
      // Keep local/IndexedDB cache if offline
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

  // Background-cache the entire 604-page Mushaf into IndexedDB once when online
  useEffect(() => {
    void ensureFullQuranCachedOffline((loadedMeta) => {
      setMeta((prev) => prev || loadedMeta);
      setMetaLoading(false);
    });
    const onOnline = () => {
      void ensureFullQuranCachedOffline((loadedMeta) => {
        setMeta((prev) => prev || loadedMeta);
        setMetaLoading(false);
      });
    };
    const onSyncDone = () => {
      void loadUserData();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('zad-sync-complete', onSyncDone);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('zad-sync-complete', onSyncDone);
    };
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

      // Fast path from IndexedDB when offline or when Arabic Mushaf page is already cached
      if (!withTranslation || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        const offlineSeg = await readOfflineQuranSegment(mode, value);
        if (offlineSeg && offlineSeg.ayahs.length > 0) {
          segmentCacheRef.current.set(cacheKey, offlineSeg);
          return offlineSeg;
        }
      }

      try {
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

        // Save page to IndexedDB for future offline access
        if (mode === 'page' && !withTranslation && data.ayahs?.length > 0) {
          void saveQuranPageToIdb({
            page: value,
            surahsInSegment: data.surahsInSegment,
            ayahs: data.ayahs,
          });
        }
        return data;
      } catch (err) {
        const offlineSeg = await readOfflineQuranSegment(mode, value);
        if (offlineSeg && offlineSeg.ayahs.length > 0) {
          segmentCacheRef.current.set(cacheKey, offlineSeg);
          return offlineSeg;
        }
        throw err;
      }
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

      // Offline-first check against full IndexedDB Quran
      const offlineLocated = await locateOfflineQuranPage(params);
      if (offlineLocated) {
        locateCacheRef.current.set(cacheKey, offlineLocated);
        return offlineLocated;
      }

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

      const queueProgress = async () => {
        await enqueueOfflineMutation({
          dedupeKey: `quran_progress:${userKey}`,
          userId: userKey,
          type: 'quran_progress',
          payload: nextProgress,
        });
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueProgress();
        return;
      }

      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/quran/progress', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
          body: JSON.stringify(nextProgress),
        });
        if (!res.ok && res.status >= 500) {
          await queueProgress();
        }
      } catch {
        await queueProgress();
      }
    },
    [getAuthHeaders, persistLocalUserState, userKey]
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

      const queueAdd = async () => {
        await enqueueOfflineMutation({
          dedupeKey: `quran_bm_add:${userKey}:${tempId}`,
          userId: userKey,
          type: 'quran_bookmark_add',
          payload: optimisticBookmark,
        });
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueAdd();
        return optimisticBookmark;
      }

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
        } else if (res.status >= 500) {
          await queueAdd();
        }
      } catch {
        await queueAdd();
      }
      return optimisticBookmark;
    },
    [getAuthHeaders, persistLocalUserState, userKey]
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

      if (id.startsWith('local-')) {
        const updatedQueued = await handleLocalBookmarkMutation(userKey, {
          kind: 'update',
          id,
          patch,
        });
        if (updatedQueued) return;
      }

      const queueUpdate = async () => {
        await enqueueOfflineMutation({
          dedupeKey: `quran_bm_upd:${userKey}:${id}`,
          userId: userKey,
          type: 'quran_bookmark_update',
          payload: { id, ...patch },
        });
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueUpdate();
        return;
      }

      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/quran/bookmarks/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
          body: JSON.stringify(patch),
        });
        if (!res.ok && res.status >= 500) {
          await queueUpdate();
        }
      } catch {
        await queueUpdate();
      }
    },
    [getAuthHeaders, persistLocalUserState, userKey]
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

      if (id.startsWith('local-')) {
        await handleLocalBookmarkMutation(userKey, { kind: 'delete', id });
        return;
      }

      const queueDelete = async () => {
        await enqueueOfflineMutation({
          dedupeKey: `quran_bm_del:${userKey}:${id}`,
          userId: userKey,
          type: 'quran_bookmark_delete',
          payload: { id },
        });
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueDelete();
        return;
      }

      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/quran/bookmarks/id/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
        });
        if (!res.ok && res.status >= 500) {
          await queueDelete();
        }
      } catch {
        await queueDelete();
      }
    },
    [getAuthHeaders, persistLocalUserState, userKey]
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
      let localIds: string[] = [];
      setUserState((prev) => {
        localIds = prev.bookmarks
          .filter(
            (b) =>
              b.surah_number === surahNumber &&
              b.ayah_number === ayahNumber &&
              b.id.startsWith('local-')
          )
          .map((b) => b.id);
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

      for (const localId of localIds) {
        await handleLocalBookmarkMutation(userKey, { kind: 'delete', id: localId });
      }

      const queueDelete = async () => {
        await enqueueOfflineMutation({
          dedupeKey: `quran_bm_del_ayah:${userKey}:${surahNumber}:${ayahNumber}`,
          userId: userKey,
          type: 'quran_bookmark_delete',
          payload: { surahNumber, ayahNumber },
        });
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueDelete();
        return;
      }

      try {
        const headers = await getAuthHeaders();
        const res = await fetch(
          `/api/quran/bookmarks/${surahNumber}/${ayahNumber}`,
          {
            method: 'DELETE',
            credentials: 'same-origin',
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              ...headers,
            },
          }
        );
        if (!res.ok && res.status >= 500) {
          await queueDelete();
        }
      } catch {
        await queueDelete();
      }
    },
    [getAuthHeaders, persistLocalUserState, userKey]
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

        const queueRemove = async () => {
          await enqueueOfflineMutation({
            dedupeKey: `quran_fav:${userKey}:${ayah.surahNumber}:${ayah.numberInSurah}`,
            userId: userKey,
            type: 'quran_favorite_remove',
            payload: {
              surahNumber: ayah.surahNumber,
              ayahNumber: ayah.numberInSurah,
            },
          });
        };

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          await queueRemove();
          return 'removed';
        }

        try {
          const headers = await getAuthHeaders();
          const res = await fetch(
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
          if (!res.ok && res.status >= 500) {
            await queueRemove();
          }
        } catch {
          await queueRemove();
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

      const queueAdd = async () => {
        await enqueueOfflineMutation({
          dedupeKey: `quran_fav:${userKey}:${ayah.surahNumber}:${ayah.numberInSurah}`,
          userId: userKey,
          type: 'quran_favorite_add',
          payload: optimisticFav,
        });
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueAdd();
        return 'added';
      }

      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/quran/favorites', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
          body: JSON.stringify(optimisticFav),
        });
        if (!res.ok && res.status >= 500) {
          await queueAdd();
        }
      } catch {
        await queueAdd();
      }
      return 'added';
    },
    [getAuthHeaders, persistLocalUserState, userKey, userState.favorites]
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

      const queueSettings = async () => {
        await enqueueOfflineMutation({
          dedupeKey: `quran_settings:${userKey}`,
          userId: userKey,
          type: 'quran_settings',
          payload: mergedSettings,
        });
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueSettings();
        return;
      }

      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/quran/settings', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...headers,
          },
          body: JSON.stringify(mergedSettings),
        });
        if (!res.ok && res.status >= 500) {
          await queueSettings();
        }
      } catch {
        await queueSettings();
      }
    },
    [getAuthHeaders, persistLocalUserState, userKey, userState.settings]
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
