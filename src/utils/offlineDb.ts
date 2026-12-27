import type {
  ClientDailyQuizState,
  GamificationSummary,
  Notice,
  Post,
  PrayerTimesPayload,
  Profile,
  QuranAyah,
  QuranBookmark,
  QuranFavorite,
  QuranMetaPayload,
  QuranReaderMode,
  QuranReadingProgress,
  QuranSearchMatch,
  QuranSurahMeta,
  QuranUserSettings,
} from '../types';

export interface OfflineSessionSnapshot {
  user: { id: string; email: string; phone?: string };
  profile: Profile | null;
  authSource: 'supabase' | 'member-cookie' | 'admin-cookie' | 'guest-cookie';
  savedAt: string;
}

export interface OfflineContentSnapshot {
  posts: Post[];
  notices: Notice[];
  hasDatabasePosts: boolean;
  savedAt: string;
  etag?: string | null;
  etagScope?: string | null;
}

export interface OfflineQuranPageRecord {
  page: number;
  surahsInSegment: QuranSurahMeta[];
  ayahs: QuranAyah[];
}

export interface OfflineQuranUserSnapshot {
  progress: QuranReadingProgress | null;
  bookmarks: QuranBookmark[];
  favorites: QuranFavorite[];
  settings: QuranUserSettings;
  updatedAt: string;
}

export interface QuizOfflinePackItem {
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  wrongOptionsNote: string | null;
  reference: string;
}

export interface QuizOfflinePack {
  dayDate: string;
  items: Record<string, QuizOfflinePackItem>;
}

export type OfflineSyncMutation =
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'quiz_answer';
      payload: {
        questionId: string;
        selectedIndex: 0 | 1 | 2 | 3;
        dayDate: string;
      };
      createdAt: string;
    }
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'gamification_action';
      payload: {
        action: 'daily_checkin' | 'tasbih_round' | 'quran_read' | 'enable_push';
      };
      createdAt: string;
    }
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'quran_progress';
      payload: QuranReadingProgress;
      createdAt: string;
    }
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'quran_bookmark_add';
      payload: QuranBookmark;
      createdAt: string;
    }
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'quran_bookmark_update';
      payload: { id: string; title?: string | null; note?: string | null };
      createdAt: string;
    }
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'quran_bookmark_delete';
      payload: { id?: string; surahNumber?: number; ayahNumber?: number };
      createdAt: string;
    }
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'quran_favorite_add';
      payload: QuranFavorite;
      createdAt: string;
    }
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'quran_favorite_remove';
      payload: { surahNumber: number; ayahNumber: number };
      createdAt: string;
    }
  | {
      id?: number;
      dedupeKey: string;
      userId: string;
      type: 'quran_settings';
      payload: QuranUserSettings;
      createdAt: string;
    };

const DB_NAME = 'zad_almuslim_offline_v1';
const DB_VERSION = 1;

const STORE_KV = 'kv';
const STORE_QURAN_PAGES = 'quran_pages';
const STORE_SYNC_QUEUE = 'sync_queue';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_QURAN_PAGES)) {
          db.createObjectStore(STORE_QURAN_PAGES, { keyPath: 'page' });
        }
        if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
          const queueStore = db.createObjectStore(STORE_SYNC_QUEUE, {
            keyPath: 'id',
            autoIncrement: true,
          });
          queueStore.createIndex('dedupeKey', 'dedupeKey', { unique: true });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function idbGetKV<T>(key: string): Promise<T | null> {
  const db = await openOfflineDb();
  if (!db) {
    try {
      const raw = localStorage.getItem(`zad_idb_fb_${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => {
        const rec = req.result as { key: string; value: T } | undefined;
        resolve(rec ? rec.value : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSetKV<T>(key: string, value: T): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    try {
      localStorage.setItem(`zad_idb_fb_${key}`, JSON.stringify(value));
    } catch {
      // Ignore quota errors
    }
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).put({
        key,
        value,
        updatedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbDeleteKV(key: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    try {
      localStorage.removeItem(`zad_idb_fb_${key}`);
    } catch {
      // Ignore
    }
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ============================================================================
// Offline Auth Session & Content Helpers
// ============================================================================

const SESSION_LS_KEY = 'zad_offline_session_v1';

export async function saveOfflineSession(
  session: OfflineSessionSnapshot
): Promise<void> {
  try {
    localStorage.setItem(SESSION_LS_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
  await idbSetKV('auth_session', session);
}

export async function loadOfflineSession(): Promise<OfflineSessionSnapshot | null> {
  const fromIdb = await idbGetKV<OfflineSessionSnapshot>('auth_session');
  if (fromIdb?.user?.id) return fromIdb;
  try {
    const raw = localStorage.getItem(SESSION_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineSessionSnapshot;
    return parsed?.user?.id ? parsed : null;
  } catch {
    return null;
  }
}

export async function clearOfflineSession(): Promise<void> {
  try {
    localStorage.removeItem(SESSION_LS_KEY);
  } catch {
    // Ignore
  }
  await idbDeleteKV('auth_session');
}

export async function saveOfflineContent(
  snapshot: OfflineContentSnapshot
): Promise<void> {
  await idbSetKV('content_bundle', snapshot);
}

export async function loadOfflineContent(): Promise<OfflineContentSnapshot | null> {
  return idbGetKV<OfflineContentSnapshot>('content_bundle');
}

export async function saveOfflineGamification(
  userId: string,
  summary: GamificationSummary
): Promise<void> {
  if (!userId) return;
  await idbSetKV(`gamification:${userId}`, summary);
}

export async function loadOfflineGamification(
  userId: string
): Promise<GamificationSummary | null> {
  if (!userId) return null;
  return idbGetKV<GamificationSummary>(`gamification:${userId}`);
}

export async function saveOfflineDailyQuiz(
  userId: string,
  daily: ClientDailyQuizState
): Promise<void> {
  if (!userId || !daily?.dayDate) return;
  await idbSetKV(`quiz_daily:${userId}:${daily.dayDate}`, daily);
}

export async function loadOfflineDailyQuiz(
  userId: string,
  dayDate: string
): Promise<ClientDailyQuizState | null> {
  if (!userId || !dayDate) return null;
  return idbGetKV<ClientDailyQuizState>(`quiz_daily:${userId}:${dayDate}`);
}

export async function saveOfflineQuizPack(
  userId: string,
  pack: QuizOfflinePack
): Promise<void> {
  if (!userId || !pack?.dayDate) return;
  await idbSetKV(`quiz_pack:${userId}:${pack.dayDate}`, pack);
}

export async function loadOfflineQuizPack(
  userId: string,
  dayDate: string
): Promise<QuizOfflinePack | null> {
  if (!userId || !dayDate) return null;
  return idbGetKV<QuizOfflinePack>(`quiz_pack:${userId}:${dayDate}`);
}

export async function saveOfflinePrayerTimes(
  cacheKey: string,
  payload: PrayerTimesPayload
): Promise<void> {
  await idbSetKV(`prayer:${cacheKey}`, payload);
}

export async function loadOfflinePrayerTimes(
  cacheKey: string
): Promise<PrayerTimesPayload | null> {
  return idbGetKV<PrayerTimesPayload>(`prayer:${cacheKey}`);
}

// ============================================================================
// Complete 604-Page Quran IndexedDB Storage + Offline Search & Lookup
// ============================================================================

export async function saveQuranMetaToIdb(meta: QuranMetaPayload): Promise<void> {
  await idbSetKV('quran_meta', meta);
}

export async function loadQuranMetaFromIdb(): Promise<QuranMetaPayload | null> {
  return idbGetKV<QuranMetaPayload>('quran_meta');
}

export async function saveQuranUserSnapshotToIdb(
  userKey: string,
  snapshot: OfflineQuranUserSnapshot
): Promise<void> {
  await idbSetKV(`quran_user:${userKey}`, snapshot);
}

export async function loadQuranUserSnapshotFromIdb(
  userKey: string
): Promise<OfflineQuranUserSnapshot | null> {
  return idbGetKV<OfflineQuranUserSnapshot>(`quran_user:${userKey}`);
}

export async function saveQuranPagesBatchToIdb(
  pages: OfflineQuranPageRecord[]
): Promise<void> {
  const db = await openOfflineDb();
  if (!db || pages.length === 0) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_QURAN_PAGES, 'readwrite');
      const store = tx.objectStore(STORE_QURAN_PAGES);
      for (const page of pages) {
        if (page && Number.isInteger(page.page) && page.ayahs?.length > 0) {
          store.put(page);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveQuranPageToIdb(
  record: OfflineQuranPageRecord
): Promise<void> {
  await saveQuranPagesBatchToIdb([record]);
}

export async function loadQuranPageFromIdb(
  pageNumber: number
): Promise<OfflineQuranPageRecord | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QURAN_PAGES, 'readonly');
      const req = tx.objectStore(STORE_QURAN_PAGES).get(pageNumber);
      req.onsuccess = () => {
        resolve((req.result as OfflineQuranPageRecord | undefined) || null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAllQuranPagesFromIdb(): Promise<OfflineQuranPageRecord[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QURAN_PAGES, 'readonly');
      const req = tx.objectStore(STORE_QURAN_PAGES).getAll();
      req.onsuccess = () => {
        const list = (req.result as OfflineQuranPageRecord[]) || [];
        list.sort((a, b) => a.page - b.page);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getQuranCachedPageCount(): Promise<number> {
  const db = await openOfflineDb();
  if (!db) return 0;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QURAN_PAGES, 'readonly');
      const req = tx.objectStore(STORE_QURAN_PAGES).count();
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

export async function buildQuranMetaFromCachedPages(): Promise<QuranMetaPayload | null> {
  const allPages = await loadAllQuranPagesFromIdb();
  if (allPages.length === 0) return null;

  const surahsMap = new Map<number, QuranSurahMeta>();
  const surahAyahCounts = new Map<number, number>();
  const juzMap = new Map<number, { number: number; name: string; surah: number; ayah: number }>();
  const hizbMap = new Map<
    number,
    {
      number: number;
      hizb: number;
      quarterIndex: number;
      surah: number;
      ayah: number;
    }
  >();
  let totalAyahs = 0;

  for (const p of allPages) {
    for (const s of p.surahsInSegment || []) {
      if (!surahsMap.has(s.number)) {
        surahsMap.set(s.number, {
          number: s.number,
          name: s.name,
          englishName: s.englishName || `Surah ${s.number}`,
          englishNameTranslation: s.englishNameTranslation || '',
          numberOfAyahs: s.numberOfAyahs || 0,
          revelationType: s.revelationType || 'Meccan',
        });
      }
    }
    for (const a of p.ayahs || []) {
      totalAyahs += 1;
      surahAyahCounts.set(
        a.surahNumber,
        Math.max(surahAyahCounts.get(a.surahNumber) || 0, a.numberInSurah)
      );
      if (!surahsMap.has(a.surahNumber)) {
        surahsMap.set(a.surahNumber, {
          number: a.surahNumber,
          name: a.surahName,
          englishName: a.surahEnglishName || `Surah ${a.surahNumber}`,
          englishNameTranslation: '',
          numberOfAyahs: a.numberInSurah,
          revelationType: a.revelationType || 'Meccan',
        });
      }
      if (!juzMap.has(a.juz)) {
        juzMap.set(a.juz, {
          number: a.juz,
          name: `الجزء ${a.juz}`,
          surah: a.surahNumber,
          ayah: a.numberInSurah,
        });
      }
      if (!hizbMap.has(a.hizbQuarter)) {
        hizbMap.set(a.hizbQuarter, {
          number: a.hizbQuarter,
          hizb: Math.ceil(a.hizbQuarter / 4),
          quarterIndex: ((a.hizbQuarter - 1) % 4) + 1,
          surah: a.surahNumber,
          ayah: a.numberInSurah,
        });
      }
    }
  }

  const surahs = Array.from(surahsMap.values())
    .sort((a, b) => a.number - b.number)
    .map((s) => ({
      ...s,
      numberOfAyahs: s.numberOfAyahs || surahAyahCounts.get(s.number) || 0,
    }));

  if (surahs.length === 0) return null;

  return {
    surahs,
    juzs: Array.from(juzMap.values()).sort((a, b) => a.number - b.number),
    hizbQuarters: Array.from(hizbMap.values()).sort((a, b) => a.number - b.number),
    totalPages: 604,
    totalAyahs,
  };
}

export async function readOfflineQuranSegment(
  mode: QuranReaderMode,
  value: number
): Promise<{
  mode: QuranReaderMode;
  value: number;
  surahMeta: QuranSurahMeta | null;
  surahsInSegment: QuranSurahMeta[];
  ayahs: QuranAyah[];
} | null> {
  if (mode === 'page') {
    const rec = await loadQuranPageFromIdb(value);
    if (!rec || !rec.ayahs.length) return null;
    return {
      mode: 'page',
      value,
      surahMeta: null,
      surahsInSegment: rec.surahsInSegment,
      ayahs: rec.ayahs,
    };
  }

  const allPages = await loadAllQuranPagesFromIdb();
  if (allPages.length === 0) return null;

  const ayahs: QuranAyah[] = [];
  const surahsMap = new Map<number, QuranSurahMeta>();
  for (const p of allPages) {
    for (const a of p.ayahs) {
      const matches =
        (mode === 'surah' && a.surahNumber === value) ||
        (mode === 'juz' && a.juz === value) ||
        (mode === 'hizbQuarter' && a.hizbQuarter === value);
      if (!matches) continue;
      ayahs.push(a);
      const matchedMeta = p.surahsInSegment.find(
        (s) => s.number === a.surahNumber
      );
      if (matchedMeta) {
        surahsMap.set(a.surahNumber, matchedMeta);
      }
    }
  }

  if (ayahs.length === 0) return null;
  const surahsInSegment = Array.from(surahsMap.values());
  return {
    mode,
    value,
    surahMeta: mode === 'surah' ? surahsInSegment[0] || null : null,
    surahsInSegment,
    ayahs,
  };
}

export async function locateOfflineQuranPage(params: {
  mode?: 'surah' | 'juz' | 'hizbQuarter' | 'ayah';
  value?: number;
  surah?: number;
  ayah?: number;
}): Promise<{
  page: number;
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  juz: number;
  hizbQuarter: number;
} | null> {
  const mode = params.mode || 'ayah';
  const allPages = await loadAllQuranPagesFromIdb();
  if (allPages.length === 0) return null;

  for (const p of allPages) {
    for (const a of p.ayahs) {
      if (
        (mode === 'juz' && params.value && a.juz === params.value) ||
        (mode === 'hizbQuarter' &&
          params.value &&
          a.hizbQuarter === params.value) ||
        (mode === 'surah' &&
          (params.surah || params.value) &&
          a.surahNumber === (params.surah || params.value)) ||
        (mode === 'ayah' &&
          a.surahNumber === (params.surah || params.value || 1) &&
          a.numberInSurah === (params.ayah || 1))
      ) {
        return {
          page: a.page,
          surahNumber: a.surahNumber,
          surahName: a.surahName,
          ayahNumber: a.numberInSurah,
          juz: a.juz,
          hizbQuarter: a.hizbQuarter,
        };
      }
    }
  }
  return null;
}

function normalizeArabicText(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function searchOfflineQuran(rawQuery: string): Promise<{
  count: number;
  matches: QuranSearchMatch[];
}> {
  const cleaned = normalizeArabicText(rawQuery);
  if (cleaned.length < 2) return { count: 0, matches: [] };

  const allPages = await loadAllQuranPagesFromIdb();
  const matches: QuranSearchMatch[] = [];
  for (const p of allPages) {
    for (const a of p.ayahs) {
      if (normalizeArabicText(a.text).includes(cleaned)) {
        matches.push({
          number: a.number,
          numberInSurah: a.numberInSurah,
          text: a.text,
          surahNumber: a.surahNumber,
          surahName: a.surahName,
          revelationType: a.revelationType || 'Meccan',
          page: a.page,
        });
        if (matches.length >= 60) {
          return { count: matches.length, matches };
        }
      }
    }
  }
  return { count: matches.length, matches };
}

// ============================================================================
// Sync Queue Storage (IndexedDB)
// ============================================================================

export async function idbEnqueueSyncItem(
  item: Omit<OfflineSyncMutation, 'id'>
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_SYNC_QUEUE);
      const idx = store.index('dedupeKey');
      const getExisting = idx.getKey(item.dedupeKey);
      getExisting.onsuccess = () => {
        const existingId = getExisting.result;
        if (existingId !== undefined) {
          store.put({ ...item, id: existingId });
        } else {
          store.add(item);
        }
      };
      getExisting.onerror = () => {
        store.add(item);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbDeleteSyncItemByDedupeKey(
  dedupeKey: string
): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      let deleted = false;
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_SYNC_QUEUE);
      const idx = store.index('dedupeKey');
      const req = idx.getKey(dedupeKey);
      req.onsuccess = () => {
        if (req.result !== undefined) {
          store.delete(req.result);
          deleted = true;
        }
      };
      tx.oncomplete = () => resolve(deleted);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbGetAllSyncItems(): Promise<OfflineSyncMutation[]> {
  const db = await openOfflineDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_SYNC_QUEUE).getAll();
      req.onsuccess = () => {
        const list = (req.result as OfflineSyncMutation[]) || [];
        list.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbDeleteSyncItem(id: number): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
      tx.objectStore(STORE_SYNC_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbUpdateSyncItem(
  item: OfflineSyncMutation
): Promise<void> {
  const db = await openOfflineDb();
  if (!db || item.id === undefined) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
      tx.objectStore(STORE_SYNC_QUEUE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbCountSyncItems(): Promise<number> {
  const db = await openOfflineDb();
  if (!db) return 0;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_SYNC_QUEUE).count();
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}
