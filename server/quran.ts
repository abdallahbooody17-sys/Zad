import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export type TafsirEditionId =
  | 'muyassar'
  | 'saadi'
  | 'ibn-kathir'
  | 'tabari'
  | 'qurtubi';

export interface QuranReadingProgressRecord {
  surah_number: number;
  surah_name: string;
  ayah_number: number;
  page_number: number;
  juz_number: number;
  hizb_quarter: number;
  ayah_text_preview: string | null;
  updated_at: string;
}

export interface QuranBookmarkRecord {
  id: string;
  title?: string | null;
  surah_number: number;
  surah_name: string;
  ayah_number: number;
  page_number: number;
  juz_number: number;
  ayah_text: string;
  note: string | null;
  created_at: string;
}

export interface QuranFavoriteRecord {
  id: string;
  surah_number: number;
  surah_name: string;
  ayah_number: number;
  page_number: number;
  juz_number: number;
  ayah_text: string;
  created_at: string;
}

export interface QuranUserSettingsRecord {
  font_size: number;
  reading_theme: 'obsidian' | 'emerald-night' | 'warm-sepia';
  view_mode: 'mushaf' | 'ayah';
  show_translation: boolean;
  preferred_tafsir: TafsirEditionId;
  preferred_reciter: string;
  updated_at: string;
}

export interface QuranUserBucket {
  progress: QuranReadingProgressRecord | null;
  bookmarks: QuranBookmarkRecord[];
  favorites: QuranFavoriteRecord[];
  settings: QuranUserSettingsRecord;
}

export interface QuranUsersStore {
  users: Record<string, QuranUserBucket>;
}

export const DEFAULT_QURAN_SETTINGS_RECORD: QuranUserSettingsRecord = {
  font_size: 22,
  reading_theme: 'obsidian',
  view_mode: 'mushaf',
  show_translation: false,
  preferred_tafsir: 'muyassar',
  preferred_reciter: 'ar.alafasy',
  updated_at: new Date().toISOString(),
};

const JUZ_NAMES: string[] = [
  'الم',
  'سيقول',
  'تلك الرسل',
  'لن تنالوا',
  'والمحصنات',
  'لا يحب الله',
  'وإذا سمعوا',
  'ولو أننا',
  'قال الملأ',
  'واعلموا',
  'يعتذرون',
  'وما من دابة',
  'وما أبرئ',
  'ربما',
  'سبحان الذي',
  'قال ألم',
  'اقترب للناس',
  'قد أفلح',
  'وقال الذين',
  'أمن خلق',
  'اتل ما أوحي',
  'ومن يقنت',
  'وما لي',
  'فمن أظلم',
  'إليه يرد',
  'حم',
  'قال فما خطبكم',
  'قد سمع الله',
  'تبارك الذي',
  'عمّ',
];

const TAFSIR_SOURCES: Record<
  TafsirEditionId,
  {
    name: string;
    author: string;
    spa5kSlug: string;
    quranComId: number;
    alquranCloudEdition?: string;
  }
> = {
  muyassar: {
    name: 'التفسير الميسر',
    author: 'نخبة من العلماء — مجمع الملك فهد لطباعة المصحف الشريف',
    spa5kSlug: 'ar-tafsir-muyassar',
    quranComId: 16,
    alquranCloudEdition: 'ar.muyassar',
  },
  saadi: {
    name: 'تيسير الكريم الرحمن في تفسير كلام المنان (تفسير السعدي)',
    author: 'الشيخ عبد الرحمن بن ناصر السعدي',
    spa5kSlug: 'ar-tafseer-al-saddi',
    quranComId: 91,
  },
  'ibn-kathir': {
    name: 'تفسير القرآن العظيم (ابن كثير)',
    author: 'الإمام الحافظ عماد الدين إسماعيل بن كثير',
    spa5kSlug: 'ar-tafsir-ibn-kathir',
    quranComId: 14,
  },
  tabari: {
    name: 'جامع البيان في تأويل القرآن (الطبري)',
    author: 'الإمام أبو جعفر محمد بن جرير الطبري',
    spa5kSlug: 'ar-tafsir-al-tabari',
    quranComId: 15,
  },
  qurtubi: {
    name: 'الجامع لأحكام القرآن (القرطبي)',
    author: 'الإمام شمس الدين أبو عبد الله القرطبي',
    spa5kSlug: 'ar-tafseer-al-qurtubi',
    quranComId: 90,
  },
};

// In-memory LRU-style cache (bounded to keep memory small)
const apiCache = new Map<string, { expiresAt: number; value: unknown }>();

function getCached<T>(key: string): T | null {
  const hit = apiCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    apiCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached(key: string, value: unknown, ttlMs = 1000 * 60 * 60 * 6): void {
  if (apiCache.size > 400) {
    const firstKey = apiCache.keys().next().value;
    if (firstKey) apiCache.delete(firstKey);
  }
  apiCache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

function stripLeadingBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 10000): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function getQuranMeta() {
  const cacheKey = 'quran:meta';
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const raw = await fetchJsonWithTimeout<{
    code: number;
    data: {
      ayahs: { count: number };
      surahs: {
        count: number;
        references: Array<{
          number: number;
          name: string;
          englishName: string;
          englishNameTranslation: string;
          numberOfAyahs: number;
          revelationType: 'Meccan' | 'Medinan';
        }>;
      };
      juzs: {
        count: number;
        references: Array<{ surah: number; ayah: number }>;
      };
      hizbQuarters: {
        count: number;
        references: Array<{ surah: number; ayah: number }>;
      };
      pages: { count: number };
    };
  }>('https://api.alquran.cloud/v1/meta');

  const meta = {
    surahs: raw.data.surahs.references,
    juzs: raw.data.juzs.references.map((j, idx) => ({
      number: idx + 1,
      name: JUZ_NAMES[idx] || `الجزء ${idx + 1}`,
      surah: j.surah,
      ayah: j.ayah,
    })),
    hizbQuarters: raw.data.hizbQuarters.references.map((hq, idx) => ({
      number: idx + 1,
      hizb: Math.floor(idx / 4) + 1,
      quarterIndex: (idx % 4) + 1,
      surah: hq.surah,
      ayah: hq.ayah,
    })),
    totalPages: raw.data.pages.count || 604,
    totalAyahs: raw.data.ayahs.count || 6236,
  };

  setCached(cacheKey, meta, 1000 * 60 * 60 * 24);
  return meta;
}

interface RawAlQuranAyah {
  number: number;
  text: string;
  numberInSurah: number;
  juz: number;
  manzil: number;
  page: number;
  ruku: number;
  hizbQuarter: number;
  sajda: boolean | { id: number; recommended: boolean; obligatory: boolean };
  surah?: {
    number: number;
    name: string;
    englishName: string;
    revelationType: 'Meccan' | 'Medinan';
    numberOfAyahs?: number;
  };
}

export async function readQuranSegment(params: {
  mode: 'surah' | 'page' | 'juz' | 'hizbQuarter';
  value: number;
  withTranslation: boolean;
}) {
  const { mode, value, withTranslation } = params;
  const cacheKey = `quran:read:${mode}:${value}:${withTranslation ? 1 : 0}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const uthmaniUrl = `https://api.alquran.cloud/v1/${mode}/${value}/quran-uthmani`;
  const transUrl = `https://api.alquran.cloud/v1/${mode}/${value}/en.sahih`;

  const [uthmaniRes, transRes] = await Promise.all([
    fetchJsonWithTimeout<{
      data: {
        number?: number;
        name?: string;
        englishName?: string;
        englishNameTranslation?: string;
        revelationType?: 'Meccan' | 'Medinan';
        numberOfAyahs?: number;
        ayahs: RawAlQuranAyah[];
        surahs?: Record<
          string,
          {
            number: number;
            name: string;
            englishName: string;
            revelationType: 'Meccan' | 'Medinan';
            numberOfAyahs: number;
          }
        >;
      };
    }>(uthmaniUrl),
    withTranslation
      ? fetchJsonWithTimeout<{
          data: { ayahs: Array<{ number: number; text: string }> };
        }>(transUrl).catch(() => null)
      : Promise.resolve(null),
  ]);

  const transMap = new Map<number, string>();
  if (transRes?.data?.ayahs) {
    for (const ta of transRes.data.ayahs) {
      transMap.set(ta.number, ta.text);
    }
  }

  const data = uthmaniRes.data;
  const ayahs = (data.ayahs || []).map((a) => ({
    number: a.number,
    numberInSurah: a.numberInSurah,
    text: stripLeadingBom(a.text),
    juz: a.juz,
    manzil: a.manzil,
    page: a.page,
    ruku: a.ruku,
    hizbQuarter: a.hizbQuarter,
    sajda: a.sajda,
    surahNumber: a.surah?.number ?? data.number ?? 1,
    surahName: a.surah?.name ?? data.name ?? '',
    surahEnglishName: a.surah?.englishName ?? data.englishName ?? '',
    revelationType: a.surah?.revelationType ?? data.revelationType,
    translationText: transMap.get(a.number),
  }));

  const payload = {
    mode,
    value,
    surahMeta:
      mode === 'surah' && data.number
        ? {
            number: data.number,
            name: data.name || '',
            englishName: data.englishName || '',
            englishNameTranslation: data.englishNameTranslation || '',
            numberOfAyahs: data.numberOfAyahs || ayahs.length,
            revelationType: data.revelationType || 'Meccan',
          }
        : null,
    surahsInSegment: data.surahs ? Object.values(data.surahs) : [],
    ayahs,
  };

  setCached(cacheKey, payload, 1000 * 60 * 60 * 12);
  return payload;
}

export interface LocatedQuranPosition {
  page: number;
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  juz: number;
  hizbQuarter: number;
}

export async function locateQuranPage(params: {
  mode?: 'surah' | 'juz' | 'hizbQuarter' | 'ayah';
  value?: number;
  surah?: number;
  ayah?: number;
}): Promise<LocatedQuranPosition> {
  const mode = params.mode || 'ayah';
  if (mode === 'juz' && params.value) {
    const cacheKey = `quran:locate:juz:${params.value}`;
    const cached = getCached<LocatedQuranPosition>(cacheKey);
    if (cached) return cached;

    const seg = (await readQuranSegment({
      mode: 'juz',
      value: params.value,
      withTranslation: false,
    })) as { ayahs: Array<{ page: number; surahNumber: number; surahName: string; numberInSurah: number; juz: number; hizbQuarter: number }> };
    const first = seg.ayahs[0];
    if (!first) throw new Error('تعذر تحديد صفحة الجزء.');
    const loc: LocatedQuranPosition = {
      page: first.page,
      surahNumber: first.surahNumber,
      surahName: first.surahName,
      ayahNumber: first.numberInSurah,
      juz: first.juz,
      hizbQuarter: first.hizbQuarter,
    };
    setCached(cacheKey, loc, 1000 * 60 * 60 * 24);
    return loc;
  }

  if (mode === 'hizbQuarter' && params.value) {
    const cacheKey = `quran:locate:hq:${params.value}`;
    const cached = getCached<LocatedQuranPosition>(cacheKey);
    if (cached) return cached;

    const seg = (await readQuranSegment({
      mode: 'hizbQuarter',
      value: params.value,
      withTranslation: false,
    })) as { ayahs: Array<{ page: number; surahNumber: number; surahName: string; numberInSurah: number; juz: number; hizbQuarter: number }> };
    const first = seg.ayahs[0];
    if (!first) throw new Error('تعذر تحديد صفحة الحزب.');
    const loc: LocatedQuranPosition = {
      page: first.page,
      surahNumber: first.surahNumber,
      surahName: first.surahName,
      ayahNumber: first.numberInSurah,
      juz: first.juz,
      hizbQuarter: first.hizbQuarter,
    };
    setCached(cacheKey, loc, 1000 * 60 * 60 * 24);
    return loc;
  }

  const surahNum = Math.max(1, Math.min(114, params.surah || params.value || 1));
  const ayahNum = Math.max(1, params.ayah || 1);
  const cacheKey = `quran:locate:ayah:${surahNum}:${ayahNum}`;
  const cached = getCached<LocatedQuranPosition>(cacheKey);
  if (cached) return cached;

  const raw = await fetchJsonWithTimeout<{
    data?: {
      page?: number;
      numberInSurah?: number;
      juz?: number;
      hizbQuarter?: number;
      surah?: { number?: number; name?: string };
    };
  }>(`https://api.alquran.cloud/v1/ayah/${surahNum}:${ayahNum}/quran-uthmani`);

  const d = raw.data;
  if (!d || typeof d.page !== 'number') {
    throw new Error('تعذر تحديد رقم الصفحة لهذه الآية.');
  }

  const loc: LocatedQuranPosition = {
    page: Math.max(1, Math.min(604, d.page)),
    surahNumber: d.surah?.number ?? surahNum,
    surahName: d.surah?.name ?? '',
    ayahNumber: d.numberInSurah ?? ayahNum,
    juz: d.juz ?? 1,
    hizbQuarter: d.hizbQuarter ?? 1,
  };
  setCached(cacheKey, loc, 1000 * 60 * 60 * 24);
  return loc;
}

export async function getAyahTafsir(params: {
  surah: number;
  ayah: number;
  edition: TafsirEditionId;
  withTranslation: boolean;
}) {
  const { surah, ayah, edition, withTranslation } = params;
  const sourceInfo = TAFSIR_SOURCES[edition] || TAFSIR_SOURCES.muyassar;
  const cacheKey = `quran:tafsir:${edition}:${surah}:${ayah}:${withTranslation ? 1 : 0}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  let tafsirText: string | null = null;
  let sourceName = `${sourceInfo.name} — ${sourceInfo.author}`;

  // 1) Primary authoritative CDN (spa5k/tafsir_api)
  try {
    const cdnUrl = `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${sourceInfo.spa5kSlug}/${surah}/${ayah}.json`;
    const cdnRes = await fetchJsonWithTimeout<{ text?: string }>(cdnUrl, 8000);
    if (cdnRes?.text && cdnRes.text.trim()) {
      tafsirText = stripHtmlTags(cdnRes.text);
    }
  } catch {
    // Try secondary authoritative fallback
  }

  // 2) Secondary authoritative API (api.quran.com v4)
  if (!tafsirText) {
    try {
      const quranComUrl = `https://api.quran.com/api/v4/tafsirs/${sourceInfo.quranComId}/by_ayah/${surah}:${ayah}`;
      const qcRes = await fetchJsonWithTimeout<{
        tafsir?: { text?: string; resource_name?: string };
      }>(quranComUrl, 8000);
      if (qcRes?.tafsir?.text && qcRes.tafsir.text.trim()) {
        tafsirText = stripHtmlTags(qcRes.tafsir.text);
      }
    } catch {
      // Try AlQuran Cloud fallback if available for this edition
    }
  }

  // 3) Tertiary authoritative API for Al-Muyassar (api.alquran.cloud)
  if (!tafsirText && sourceInfo.alquranCloudEdition) {
    try {
      const aqcUrl = `https://api.alquran.cloud/v1/ayah/${surah}:${ayah}/${sourceInfo.alquranCloudEdition}`;
      const aqcRes = await fetchJsonWithTimeout<{ data?: { text?: string } }>(
        aqcUrl,
        8000
      );
      if (aqcRes?.data?.text && aqcRes.data.text.trim()) {
        tafsirText = stripHtmlTags(aqcRes.data.text);
      }
    } catch {
      // No fabricated fallback
    }
  }

  let translationText: string | null = null;
  if (withTranslation) {
    try {
      const trRes = await fetchJsonWithTimeout<{ data?: { text?: string } }>(
        `https://api.alquran.cloud/v1/ayah/${surah}:${ayah}/en.sahih`,
        7000
      );
      if (trRes?.data?.text) {
        translationText = trRes.data.text.trim();
      }
    } catch {
      translationText = null;
    }
  }

  const result = {
    available: Boolean(tafsirText),
    edition,
    bookName: sourceInfo.name,
    author: sourceInfo.author,
    sourceName,
    text: tafsirText,
    translationText,
    translationSource: translationText ? 'Sahih International' : null,
    message: tafsirText
      ? null
      : 'لم يتوفر نص التفسير لهذه الآية من المصدر المعتمد حالياً. يمكنك اختيار كتاب تفسير آخر أو المحاولة مجدداً.',
  };

  if (tafsirText) {
    setCached(cacheKey, result, 1000 * 60 * 60 * 12);
  }
  return result;
}

function normalizeArabicQuery(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function searchQuranText(rawQuery: string) {
  const cleaned = normalizeArabicQuery(rawQuery);
  if (cleaned.length < 2) {
    return { count: 0, matches: [] };
  }

  const cacheKey = `quran:search:${cleaned}`;
  const cached = getCached<{ count: number; matches: unknown[] }>(cacheKey);
  if (cached) return cached;

  const url = `https://api.alquran.cloud/v1/search/${encodeURIComponent(
    cleaned
  )}/all/quran-simple-clean`;

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (res.status === 404) {
      return { count: 0, matches: [] };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      data?: {
        count?: number;
        matches?: Array<{
          number: number;
          numberInSurah: number;
          text: string;
          surah: {
            number: number;
            name: string;
            revelationType?: 'Meccan' | 'Medinan';
          };
        }>;
      };
    };

    const matches = (json.data?.matches || []).slice(0, 60).map((m) => ({
      number: m.number,
      numberInSurah: m.numberInSurah,
      text: m.text,
      surahNumber: m.surah.number,
      surahName: m.surah.name,
      revelationType: m.surah.revelationType,
    }));

    const out = {
      count: json.data?.count ?? matches.length,
      matches,
    };
    setCached(cacheKey, out, 1000 * 60 * 60);
    return out;
  } catch (err) {
    throw new Error(
      err instanceof Error ? err.message : 'تعذر البحث في القرآن الكريم حالياً.'
    );
  }
}

export async function getOfflineQuranBundle() {
  const cacheKey = 'quran:offline-bundle:v1';
  const cached = getCached<{
    version: number;
    totalPages: number;
    totalAyahs: number;
    meta: Awaited<ReturnType<typeof getQuranMeta>>;
    pages: Array<{
      page: number;
      surahsInSegment: Array<{
        number: number;
        name: string;
        englishName: string;
        revelationType: 'Meccan' | 'Medinan';
        numberOfAyahs: number;
      }>;
      ayahs: Array<{
        number: number;
        numberInSurah: number;
        text: string;
        juz: number;
        manzil: number;
        page: number;
        ruku: number;
        hizbQuarter: number;
        sajda: boolean | { id: number; recommended: boolean; obligatory: boolean };
        surahNumber: number;
        surahName: string;
        surahEnglishName?: string;
        revelationType?: 'Meccan' | 'Medinan';
      }>;
    }>;
  }>(cacheKey);
  if (cached) return cached;

  const [meta, fullRaw] = await Promise.all([
    getQuranMeta(),
    fetchJsonWithTimeout<{
      data?: {
        surahs?: Array<{
          number: number;
          name: string;
          englishName: string;
          englishNameTranslation?: string;
          revelationType: 'Meccan' | 'Medinan';
          numberOfAyahs?: number;
          ayahs: RawAlQuranAyah[];
        }>;
      };
    }>('https://api.alquran.cloud/v1/quran/quran-uthmani', 25000),
  ]);

  const surahs = fullRaw.data?.surahs || [];
  if (surahs.length < 114) {
    throw new Error('لم تكتمل بيانات المصحف الكامل من المصدر.');
  }

  const pageMap = new Map<
    number,
    {
      ayahs: Array<{
        number: number;
        numberInSurah: number;
        text: string;
        juz: number;
        manzil: number;
        page: number;
        ruku: number;
        hizbQuarter: number;
        sajda: boolean | { id: number; recommended: boolean; obligatory: boolean };
        surahNumber: number;
        surahName: string;
        surahEnglishName?: string;
        revelationType?: 'Meccan' | 'Medinan';
      }>;
      surahsMap: Map<
        number,
        {
          number: number;
          name: string;
          englishName: string;
          revelationType: 'Meccan' | 'Medinan';
          numberOfAyahs: number;
        }
      >;
    }
  >();

  for (let p = 1; p <= 604; p += 1) {
    pageMap.set(p, { ayahs: [], surahsMap: new Map() });
  }

  let totalAyahs = 0;
  for (const s of surahs) {
    const sMeta = {
      number: s.number,
      name: s.name,
      englishName: s.englishName,
      revelationType: s.revelationType,
      numberOfAyahs: s.numberOfAyahs || s.ayahs.length,
    };
    for (const a of s.ayahs || []) {
      totalAyahs += 1;
      const pNum = Math.max(1, Math.min(604, Number(a.page) || 1));
      const bucket = pageMap.get(pNum)!;
      bucket.surahsMap.set(s.number, sMeta);
      bucket.ayahs.push({
        number: a.number,
        numberInSurah: a.numberInSurah,
        text: stripLeadingBom(a.text),
        juz: a.juz,
        manzil: a.manzil,
        page: pNum,
        ruku: a.ruku,
        hizbQuarter: a.hizbQuarter,
        sajda: a.sajda,
        surahNumber: s.number,
        surahName: s.name,
        surahEnglishName: s.englishName,
        revelationType: s.revelationType,
      });
    }
  }

  const pages = Array.from(pageMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([page, val]) => ({
      page,
      surahsInSegment: Array.from(val.surahsMap.values()),
      ayahs: val.ayahs,
    }));

  const bundle = {
    version: 1,
    totalPages: 604,
    totalAyahs,
    meta,
    pages,
  };

  setCached(cacheKey, bundle, 1000 * 60 * 60 * 24 * 7);
  return bundle;
}

// ============================================================================
// User Quran State Persistence Helpers (Supabase + Safe Fallback Store)
// ============================================================================

export function normalizeQuranSettings(raw: unknown): QuranUserSettingsRecord {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_QURAN_SETTINGS_RECORD, updated_at: new Date().toISOString() };
  }
  const obj = raw as Record<string, unknown>;
  const fontSize = Number(obj.font_size);
  const readingTheme = obj.reading_theme;
  const viewMode = obj.view_mode;
  const tafsir = obj.preferred_tafsir;
  const reciter =
    typeof obj.preferred_reciter === 'string' && obj.preferred_reciter.trim()
      ? obj.preferred_reciter.trim().slice(0, 60)
      : 'ar.alafasy';

  return {
    font_size:
      Number.isFinite(fontSize) && fontSize >= 16 && fontSize <= 40
        ? Math.round(fontSize)
        : 22,
    reading_theme:
      readingTheme === 'obsidian' ||
      readingTheme === 'emerald-night' ||
      readingTheme === 'warm-sepia'
        ? readingTheme
        : 'obsidian',
    view_mode: viewMode === 'mushaf' || viewMode === 'ayah' ? viewMode : 'mushaf',
    show_translation: Boolean(obj.show_translation),
    preferred_tafsir:
      tafsir === 'muyassar' ||
      tafsir === 'saadi' ||
      tafsir === 'ibn-kathir' ||
      tafsir === 'tabari' ||
      tafsir === 'qurtubi'
        ? tafsir
        : 'muyassar',
    preferred_reciter: reciter,
    updated_at: new Date().toISOString(),
  };
}

export function getOrInitUserBucket(
  store: QuranUsersStore,
  userIdentifier: string
): QuranUserBucket {
  const existing = store.users[userIdentifier];
  if (existing) {
    return existing;
  }
  return {
    progress: null,
    bookmarks: [],
    favorites: [],
    settings: { ...DEFAULT_QURAN_SETTINGS_RECORD },
  };
}

export async function loadQuranUserDataFromSupabase(
  sb: SupabaseClient,
  userIdentifier: string
): Promise<QuranUserBucket | null> {
  const [progRes, bmRes, favRes, setRes] = await Promise.all([
    sb
      .from('quran_reading_progress')
      .select('*')
      .eq('user_identifier', userIdentifier)
      .maybeSingle(),
    sb
      .from('quran_bookmarks')
      .select('*')
      .eq('user_identifier', userIdentifier)
      .order('created_at', { ascending: false }),
    sb
      .from('quran_favorites')
      .select('*')
      .eq('user_identifier', userIdentifier)
      .order('created_at', { ascending: false }),
    sb
      .from('quran_user_settings')
      .select('*')
      .eq('user_identifier', userIdentifier)
      .maybeSingle(),
  ]);

  if (progRes.error || bmRes.error || favRes.error || setRes.error) {
    return null;
  }

  const bookmarks = ((bmRes.data as QuranBookmarkRecord[]) ?? []).map((bm) => {
    const unpacked = unpackBookmarkTitleAndNote(bm.title, bm.note);
    return {
      ...bm,
      title: unpacked.title,
      note: unpacked.note,
    };
  });

  return {
    progress: (progRes.data as QuranReadingProgressRecord | null) ?? null,
    bookmarks,
    favorites: (favRes.data as QuranFavoriteRecord[]) ?? [],
    settings: normalizeQuranSettings(setRes.data),
  };
}

const TITLE_TAG_PREFIX = '[[title:';
const TITLE_TAG_SEP = ']]';

export function packBookmarkTitleNoteFallback(
  title: string | null,
  note: string | null
): string | null {
  if (!title) return note;
  const cleanTitle = title.replace(/\]\]/g, '').trim();
  if (!cleanTitle) return note;
  return note ? `${TITLE_TAG_PREFIX}${cleanTitle}${TITLE_TAG_SEP}\n${note}` : `${TITLE_TAG_PREFIX}${cleanTitle}${TITLE_TAG_SEP}`;
}

export function unpackBookmarkTitleAndNote(
  rawTitle: string | null | undefined,
  rawNote: string | null | undefined
): { title: string | null; note: string | null } {
  const noteStr = typeof rawNote === 'string' ? rawNote : null;
  if (rawTitle && rawTitle.trim()) {
    return { title: rawTitle.trim(), note: noteStr };
  }
  if (noteStr && noteStr.startsWith(TITLE_TAG_PREFIX)) {
    const endIdx = noteStr.indexOf(TITLE_TAG_SEP);
    if (endIdx !== -1) {
      const extractedTitle = noteStr
        .slice(TITLE_TAG_PREFIX.length, endIdx)
        .trim();
      const restNote = noteStr.slice(endIdx + TITLE_TAG_SEP.length).trim();
      return {
        title: extractedTitle || null,
        note: restNote || null,
      };
    }
  }
  return { title: null, note: noteStr };
}

export function makeBookmarkOrFavoriteId(): string {
  return crypto.randomUUID();
}
