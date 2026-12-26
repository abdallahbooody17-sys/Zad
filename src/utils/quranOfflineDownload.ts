import type { QuranAyah, QuranMetaPayload, QuranSurahMeta } from '../types';
import {
  buildQuranMetaFromCachedPages,
  getQuranCachedPageCount,
  idbGetKV,
  idbSetKV,
  loadQuranMetaFromIdb,
  loadQuranPageFromIdb,
  saveQuranMetaToIdb,
  saveQuranPagesBatchToIdb,
  type OfflineQuranPageRecord,
} from './offlineDb';

export type QuranOfflineStatus = 'idle' | 'downloading' | 'complete' | 'error';

export interface QuranOfflineState {
  status: QuranOfflineStatus;
  cachedPages: number;
  totalPages: number;
  completedJuz: number;
  totalJuz: number;
  percent: number;
  fontsCached: boolean;
  error: string | null;
}

const META_STORAGE_KEY = 'zad_quran_meta_v1';
const JUZ_DONE_KEY = 'quran_offline_juz_done_v1';
const FONTS_DONE_KEY = 'quran_offline_fonts_done_v1';
const FONTS_CACHE_NAME = 'zad-google-fonts-v1';
const GOOGLE_FONTS_CSS_URL =
  'https://fonts.googleapis.com/css2?family=Alexandria:wght@300;400;500;600;700;800&family=Amiri+Quran&family=Amiri:wght@400;700&family=Scheherazade+New:wght@400;600;700&display=swap';

const TOTAL_PAGES = 604;
const TOTAL_JUZ = 30;
const JUZ_CONCURRENCY = 3;

const listeners = new Set<(state: QuranOfflineState) => void>();

let currentState: QuranOfflineState = {
  status: 'idle',
  cachedPages: 0,
  totalPages: TOTAL_PAGES,
  completedJuz: 0,
  totalJuz: TOTAL_JUZ,
  percent: 0,
  fontsCached: false,
  error: null,
};

let activeDownloadPromise: Promise<QuranOfflineState> | null = null;
let initializedOnce = false;

function emit(partial: Partial<QuranOfflineState>): QuranOfflineState {
  currentState = { ...currentState, ...partial };
  for (const listener of listeners) {
    try {
      listener(currentState);
    } catch {
      // Ignore subscriber error
    }
  }
  return currentState;
}

export function getQuranOfflineState(): QuranOfflineState {
  return currentState;
}

export function subscribeQuranOfflineState(
  listener: (state: QuranOfflineState) => void
): () => void {
  listeners.add(listener);
  listener(currentState);
  if (!initializedOnce) {
    void refreshQuranOfflineStatus();
  }
  return () => {
    listeners.delete(listener);
  };
}

function saveMetaToLocalStorage(meta: QuranMetaPayload): void {
  try {
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore localStorage quota error; IndexedDB holds authoritative copy
  }
}

async function readDoneJuzSet(): Promise<Set<number>> {
  const saved = await idbGetKV<number[]>(JUZ_DONE_KEY);
  const set = new Set<number>();
  if (Array.isArray(saved)) {
    for (const j of saved) {
      if (Number.isInteger(j) && j >= 1 && j <= TOTAL_JUZ) {
        set.add(j);
      }
    }
  }
  return set;
}

async function writeDoneJuzSet(set: Set<number>): Promise<void> {
  const list = Array.from(set).sort((a, b) => a - b);
  await idbSetKV(JUZ_DONE_KEY, list);
}

export async function refreshQuranOfflineStatus(): Promise<QuranOfflineState> {
  initializedOnce = true;
  const [cachedPages, doneJuz, fontsDone] = await Promise.all([
    getQuranCachedPageCount(),
    readDoneJuzSet(),
    idbGetKV<boolean>(FONTS_DONE_KEY),
  ]);
  const isComplete = cachedPages >= TOTAL_PAGES;
  const completedJuz = isComplete ? TOTAL_JUZ : doneJuz.size;
  const percent = isComplete
    ? 100
    : Math.min(99, Math.round((cachedPages / TOTAL_PAGES) * 100));

  return emit({
    status: activeDownloadPromise
      ? 'downloading'
      : isComplete
        ? 'complete'
        : currentState.status === 'error'
          ? 'error'
          : 'idle',
    cachedPages,
    completedJuz,
    percent,
    fontsCached: Boolean(fontsDone),
  });
}

async function warmQuranFontsOffline(): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window)) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    const cache = await window.caches.open(FONTS_CACHE_NAME);
    const cssRes = await fetch(GOOGLE_FONTS_CSS_URL, { mode: 'cors' });
    if (!cssRes.ok) return false;

    const cssText = await cssRes.clone().text();
    await cache.put(GOOGLE_FONTS_CSS_URL, cssRes);

    const fontUrls = Array.from(
      new Set(
        Array.from(cssText.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)).map(
          (m) => m[1]
        )
      )
    );

    // Fetch font files in small batches so caching stays light and non-blocking
    for (let i = 0; i < fontUrls.length; i += 4) {
      const slice = fontUrls.slice(i, i + 4);
      await Promise.allSettled(
        slice.map(async (fontUrl) => {
          const existing = await cache.match(fontUrl);
          if (existing) return;
          const res = await fetch(fontUrl, { mode: 'cors' });
          if (res.ok) {
            await cache.put(fontUrl, res);
          }
        })
      );
    }
    await idbSetKV(FONTS_DONE_KEY, true);
    return true;
  } catch {
    return false;
  }
}

async function mergeAndPersistJuzPages(
  ayahs: QuranAyah[],
  surahsInSegment: QuranSurahMeta[]
): Promise<void> {
  const byPage = new Map<number, QuranAyah[]>();
  for (const a of ayahs) {
    const pNum = Math.max(1, Math.min(TOTAL_PAGES, Number(a.page) || 1));
    const list = byPage.get(pNum);
    if (list) list.push(a);
    else byPage.set(pNum, [a]);
  }

  const surahLookup = new Map<number, QuranSurahMeta>();
  for (const s of surahsInSegment) {
    surahLookup.set(s.number, s);
  }

  const recordsToSave: OfflineQuranPageRecord[] = [];
  for (const [pageNumber, incomingAyahs] of byPage.entries()) {
    const existing = await loadQuranPageFromIdb(pageNumber);
    const ayahMap = new Map<number, QuranAyah>();
    for (const prevAyah of existing?.ayahs || []) {
      ayahMap.set(prevAyah.number, prevAyah);
    }
    for (const nextAyah of incomingAyahs) {
      ayahMap.set(nextAyah.number, nextAyah);
    }
    const mergedAyahs = Array.from(ayahMap.values()).sort(
      (a, b) => a.number - b.number
    );

    const surahsMap = new Map<number, QuranSurahMeta>();
    for (const prevMeta of existing?.surahsInSegment || []) {
      surahsMap.set(prevMeta.number, prevMeta);
    }
    for (const a of mergedAyahs) {
      const matched = surahLookup.get(a.surahNumber);
      if (matched) {
        surahsMap.set(a.surahNumber, matched);
      } else if (!surahsMap.has(a.surahNumber)) {
        surahsMap.set(a.surahNumber, {
          number: a.surahNumber,
          name: a.surahName,
          englishName: a.surahEnglishName || `Surah ${a.surahNumber}`,
          englishNameTranslation: '',
          numberOfAyahs: 0,
          revelationType: a.revelationType || 'Meccan',
        });
      }
    }

    recordsToSave.push({
      page: pageNumber,
      surahsInSegment: Array.from(surahsMap.values()).sort(
        (a, b) => a.number - b.number
      ),
      ayahs: mergedAyahs,
    });
  }

  if (recordsToSave.length > 0) {
    await saveQuranPagesBatchToIdb(recordsToSave);
  }
}

async function fetchJsonWithRetry(url: string, retries = 1): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (res.ok) return res;
      if (res.status >= 400 && res.status < 500) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('تعذر الاتصال بالخادم.');
}

/**
 * Resumable, chunked full Mushaf downloader (30 Juz -> 604 merged pages + 114 surahs + fonts).
 * Uses the existing /api/quran/read?mode=juz endpoint so each request is small, fast, and Vercel-safe.
 */
export function startFullQuranOfflineDownload(options?: {
  onMetaLoaded?: (meta: QuranMetaPayload) => void;
  silentIfOffline?: boolean;
}): Promise<QuranOfflineState> {
  if (activeDownloadPromise) return activeDownloadPromise;

  activeDownloadPromise = (async () => {
    try {
      const [initialCount, doneJuz, existingFontsDone] = await Promise.all([
        getQuranCachedPageCount(),
        readDoneJuzSet(),
        idbGetKV<boolean>(FONTS_DONE_KEY),
      ]);

      // Already have all 604 pages: ensure meta & fonts exist without re-downloading Quran text
      if (initialCount >= TOTAL_PAGES) {
        let meta = await loadQuranMetaFromIdb();
        if (!meta) {
          meta = await buildQuranMetaFromCachedPages();
          if (meta) {
            await saveQuranMetaToIdb(meta);
            saveMetaToLocalStorage(meta);
          }
        }
        if (meta) options?.onMetaLoaded?.(meta);

        let fontsReady = Boolean(existingFontsDone);
        if (!fontsReady && typeof navigator !== 'undefined' && navigator.onLine) {
          fontsReady = await warmQuranFontsOffline();
        }
        return emit({
          status: 'complete',
          cachedPages: initialCount,
          completedJuz: TOTAL_JUZ,
          percent: 100,
          fontsCached: fontsReady,
          error: null,
        });
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return emit({
          status: options?.silentIfOffline ? 'idle' : 'error',
          cachedPages: initialCount,
          completedJuz: doneJuz.size,
          percent: Math.min(99, Math.round((initialCount / TOTAL_PAGES) * 100)),
          error: options?.silentIfOffline
            ? null
            : 'أنت غير متصل بالإنترنت حاليًا. اتصل بالإنترنت مرة واحدة لتنزيل المصحف كاملًا.',
        });
      }

      emit({
        status: 'downloading',
        cachedPages: initialCount,
        completedJuz: doneJuz.size,
        percent: Math.max(
          1,
          Math.min(99, Math.round((doneJuz.size / TOTAL_JUZ) * 100))
        ),
        error: null,
      });

      // 1) Ensure full 114-surah metadata is saved first
      let meta = await loadQuranMetaFromIdb();
      if (!meta) {
        const metaRes = await fetchJsonWithRetry('/api/quran/meta', 1);
        if (metaRes.ok) {
          meta = (await metaRes.json()) as QuranMetaPayload;
          await saveQuranMetaToIdb(meta);
          saveMetaToLocalStorage(meta);
          options?.onMetaLoaded?.(meta);
        }
      } else {
        options?.onMetaLoaded?.(meta);
      }

      // 2) Download remaining Juz in light parallel batches (resumable if interrupted)
      const pendingJuz: number[] = [];
      for (let j = 1; j <= TOTAL_JUZ; j += 1) {
        if (!doneJuz.has(j)) pendingJuz.push(j);
      }

      // If all 30 Juz were flagged done yet fewer than 604 pages exist, reset and verify
      if (pendingJuz.length === 0 && initialCount < TOTAL_PAGES) {
        doneJuz.clear();
        for (let j = 1; j <= TOTAL_JUZ; j += 1) pendingJuz.push(j);
      }

      for (let i = 0; i < pendingJuz.length; i += JUZ_CONCURRENCY) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const countNow = await getQuranCachedPageCount();
          return emit({
            status: 'error',
            cachedPages: countNow,
            completedJuz: doneJuz.size,
            percent: Math.min(99, Math.round((countNow / TOTAL_PAGES) * 100)),
            error: 'انقطع الاتصال أثناء التنزيل. اضغط استكمال عند عودة الإنترنت.',
          });
        }

        const batch = pendingJuz.slice(i, i + JUZ_CONCURRENCY);
        await Promise.all(
          batch.map(async (juzNumber) => {
            const res = await fetchJsonWithRetry(
              `/api/quran/read?mode=juz&value=${juzNumber}&withTranslation=0`,
              1
            );
            if (!res.ok) {
              throw new Error(`تعذر تنزيل الجزء ${juzNumber}.`);
            }
            const data = (await res.json()) as {
              ayahs?: QuranAyah[];
              surahsInSegment?: QuranSurahMeta[];
            };
            if (!Array.isArray(data.ayahs) || data.ayahs.length === 0) {
              throw new Error(`بيانات الجزء ${juzNumber} غير مكتملة.`);
            }
            await mergeAndPersistJuzPages(
              data.ayahs,
              Array.isArray(data.surahsInSegment) ? data.surahsInSegment : []
            );
            doneJuz.add(juzNumber);
          })
        );

        await writeDoneJuzSet(doneJuz);
        const countNow = await getQuranCachedPageCount();
        emit({
          status: 'downloading',
          cachedPages: countNow,
          completedJuz: doneJuz.size,
          percent: Math.min(99, Math.round((doneJuz.size / TOTAL_JUZ) * 100)),
          error: null,
        });
      }

      // 3) Synthesize meta if /api/quran/meta failed earlier
      if (!meta) {
        const built = await buildQuranMetaFromCachedPages();
        if (built) {
          await saveQuranMetaToIdb(built);
          saveMetaToLocalStorage(built);
          options?.onMetaLoaded?.(built);
        }
      }

      // 4) Warm Uthmani Mushaf fonts for crisp offline rendering
      const fontsReady = await warmQuranFontsOffline();
      const finalCount = await getQuranCachedPageCount();
      const complete = finalCount >= TOTAL_PAGES;

      return emit({
        status: complete ? 'complete' : 'error',
        cachedPages: finalCount,
        completedJuz: doneJuz.size,
        percent: complete
          ? 100
          : Math.min(99, Math.round((finalCount / TOTAL_PAGES) * 100)),
        fontsCached: fontsReady || Boolean(existingFontsDone),
        error: complete
          ? null
          : `تم حفظ ${finalCount} من ${TOTAL_PAGES} صفحة فقط. اضغط استكمال لإتمام الباقي.`,
      });
    } catch (err: unknown) {
      const countNow = await getQuranCachedPageCount();
      const doneNow = await readDoneJuzSet();
      const isQuotaError =
        err instanceof Error &&
        /quota|storage|disk|space/i.test(`${err.name} ${err.message}`);
      return emit({
        status: 'error',
        cachedPages: countNow,
        completedJuz: doneNow.size,
        percent: Math.min(99, Math.round((countNow / TOTAL_PAGES) * 100)),
        error: isQuotaError
          ? 'مساحة التخزين على الجهاز غير كافية لحفظ المصحف كاملًا.'
          : err instanceof Error && err.message
            ? err.message
            : 'تعذر إكمال تنزيل المصحف حاليًا. يرجى المحاولة مرة أخرى.',
      });
    } finally {
      activeDownloadPromise = null;
    }
  })();

  return activeDownloadPromise;
}
