export interface CityCoordinate {
  key: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  timezone: string;
}

export const EGYPT_AND_HARAMAIN_CITIES: CityCoordinate[] = [
  { key: 'cairo', name: 'القاهرة', country: 'مصر', lat: 30.0444, lon: 31.2357, timezone: 'Africa/Cairo' },
  { key: 'giza', name: 'الجيزة', country: 'مصر', lat: 30.0131, lon: 31.2089, timezone: 'Africa/Cairo' },
  { key: 'alexandria', name: 'الإسكندرية', country: 'مصر', lat: 31.2001, lon: 29.9187, timezone: 'Africa/Cairo' },
  { key: 'dakahlia', name: 'المنصورة (الدقهلية)', country: 'مصر', lat: 31.0409, lon: 31.3785, timezone: 'Africa/Cairo' },
  { key: 'sharqia', name: 'الزقازيق (الشرقية)', country: 'مصر', lat: 30.5877, lon: 31.502, timezone: 'Africa/Cairo' },
  { key: 'gharbia', name: 'طنطا (الغربية)', country: 'مصر', lat: 30.7865, lon: 31.0004, timezone: 'Africa/Cairo' },
  { key: 'qalyubia', name: 'بنها (القليوبية)', country: 'مصر', lat: 30.466, lon: 31.1848, timezone: 'Africa/Cairo' },
  { key: 'monufia', name: 'شبين الكوم (المنوفية)', country: 'مصر', lat: 30.5503, lon: 31.0106, timezone: 'Africa/Cairo' },
  { key: 'beheira', name: 'دمنهور (البحيرة)', country: 'مصر', lat: 31.0341, lon: 30.4682, timezone: 'Africa/Cairo' },
  { key: 'kafr-el-sheikh', name: 'كفر الشيخ', country: 'مصر', lat: 31.1107, lon: 30.9388, timezone: 'Africa/Cairo' },
  { key: 'damietta', name: 'دمياط', country: 'مصر', lat: 31.4175, lon: 31.8144, timezone: 'Africa/Cairo' },
  { key: 'port-said', name: 'بورسعيد', country: 'مصر', lat: 31.2653, lon: 32.3019, timezone: 'Africa/Cairo' },
  { key: 'ismailia', name: 'الإسماعيلية', country: 'مصر', lat: 30.5965, lon: 32.2715, timezone: 'Africa/Cairo' },
  { key: 'suez', name: 'السويس', country: 'مصر', lat: 29.9668, lon: 32.5498, timezone: 'Africa/Cairo' },
  { key: 'fayoum', name: 'الفيوم', country: 'مصر', lat: 29.3084, lon: 30.8428, timezone: 'Africa/Cairo' },
  { key: 'beni-suef', name: 'بني سويف', country: 'مصر', lat: 29.0661, lon: 31.0994, timezone: 'Africa/Cairo' },
  { key: 'minya', name: 'المنيا', country: 'مصر', lat: 28.0871, lon: 30.7618, timezone: 'Africa/Cairo' },
  { key: 'asyut', name: 'أسيوط', country: 'مصر', lat: 27.1783, lon: 31.1859, timezone: 'Africa/Cairo' },
  { key: 'sohag', name: 'سوهاج', country: 'مصر', lat: 26.559, lon: 31.6957, timezone: 'Africa/Cairo' },
  { key: 'qena', name: 'قنا', country: 'مصر', lat: 26.1551, lon: 32.716, timezone: 'Africa/Cairo' },
  { key: 'luxor', name: 'الأقصر', country: 'مصر', lat: 25.6872, lon: 32.6396, timezone: 'Africa/Cairo' },
  { key: 'aswan', name: 'أسوان', country: 'مصر', lat: 24.0889, lon: 32.8998, timezone: 'Africa/Cairo' },
  { key: 'red-sea', name: 'الغردقة (البحر الأحمر)', country: 'مصر', lat: 27.2579, lon: 33.8116, timezone: 'Africa/Cairo' },
  { key: 'matrouh', name: 'مرسى مطروح', country: 'مصر', lat: 31.3543, lon: 27.2373, timezone: 'Africa/Cairo' },
  { key: 'new-valley', name: 'الخارجة (الوادي الجديد)', country: 'مصر', lat: 25.439, lon: 30.5586, timezone: 'Africa/Cairo' },
  { key: 'north-sinai', name: 'العريش (شمال سيناء)', country: 'مصر', lat: 31.1321, lon: 33.8033, timezone: 'Africa/Cairo' },
  { key: 'south-sinai', name: 'شرم الشيخ (جنوب سيناء)', country: 'مصر', lat: 27.9158, lon: 34.33, timezone: 'Africa/Cairo' },
  { key: 'makkah', name: 'مكة المكرمة', country: 'السعودية', lat: 21.3891, lon: 39.8579, timezone: 'Asia/Riyadh' },
  { key: 'madinah', name: 'المدينة المنورة', country: 'السعودية', lat: 24.5247, lon: 39.5692, timezone: 'Asia/Riyadh' },
];

export interface AppPublicSettings {
  hijriOffset: number;
  calculationMethod: number; // 5 = Egyptian General Authority of Survey
}

export const DEFAULT_APP_PUBLIC_SETTINGS: AppPublicSettings = {
  hijriOffset: 0,
  calculationMethod: 5,
};

export const PRAYER_CALCULATION_METHODS: Record<number, string> = {
  5: 'الهيئة المصرية العامة للمساحة',
  4: 'جامعة أم القرى — مكة المكرمة',
  3: 'رابطة العالم الإسلامي',
  2: 'الجمعية الإسلامية لأمريكا الشمالية (ISNA)',
  1: 'جامعة العلوم الإسلامية — كراتشي',
  8: 'منطقة الخليج',
  9: 'دولة الكويت',
  10: 'دولة قطر',
  11: 'مجلس أوغاما الإسلامي — سنغافورة',
  12: 'اتحاد المنظمات الإسلامية — فرنسا',
  13: 'رئاسة الشؤون الدينية — تركيا',
  14: 'الإدارة الدينية لمسلمي روسيا',
};

interface AladhanTimingsResponse {
  code: number;
  data?: {
    timings?: Record<string, string>;
    date?: {
      readable?: string;
      hijri?: {
        date?: string;
        day?: string;
        year?: string;
        weekday?: { ar?: string; en?: string };
        month?: { number?: number; ar?: string; en?: string };
      };
      gregorian?: {
        date?: string;
        day?: string;
        year?: string;
        month?: { number?: number; en?: string };
      };
    };
    meta?: {
      timezone?: string;
      method?: { id?: number; name?: string };
    };
  };
}

const prayerCache = new Map<string, { expiresAt: number; value: unknown }>();

function getCached<T>(key: string): T | null {
  const hit = prayerCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    prayerCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached(key: string, value: unknown, ttlMs = 1000 * 60 * 60 * 4): void {
  if (prayerCache.size > 200) {
    const first = prayerCache.keys().next().value;
    if (first) prayerCache.delete(first);
  }
  prayerCache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

function cleanTimingHHMM(raw?: string): string {
  if (!raw) return '00:00';
  const match = raw.match(/(\d{1,2}):(\d{2})/);
  if (!match) return '00:00';
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

function formatDateDDMMYYYY(date: Date, timeZone = 'Africa/Cairo'): {
  ddmmyyyy: string;
  isoDate: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return {
    ddmmyyyy: `${day}-${month}-${year}`,
    isoDate: `${year}-${month}-${day}`,
  };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

const ARABIC_GREGORIAN_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function formatArabicGregorian(date: Date, timeZone = 'Africa/Cairo'): {
  day: number;
  monthName: string;
  year: number;
  weekdayAr: string;
  formatted: string;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);

  const day = Number(parts.find((p) => p.type === 'day')?.value || 1);
  const monthNum = Number(parts.find((p) => p.type === 'month')?.value || 1);
  const year = Number(parts.find((p) => p.type === 'year')?.value || 2026);
  const weekdayAr = new Intl.DateTimeFormat('ar-EG', {
    timeZone,
    weekday: 'long',
  }).format(date);

  const monthName = ARABIC_GREGORIAN_MONTHS[monthNum - 1] || '';
  return {
    day,
    monthName,
    year,
    weekdayAr,
    formatted: `${day} ${monthName} ${year} م`,
  };
}

function formatArabicHijriFromIntl(adjustedDate: Date, timeZone = 'Africa/Cairo') {
  const formatter = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
    timeZone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'long',
  });
  const parts = formatter.formatToParts(adjustedDate);
  const day = parts.find((p) => p.type === 'day')?.value || '';
  const monthAr = parts.find((p) => p.type === 'month')?.value || '';
  const yearRaw = parts.find((p) => p.type === 'year')?.value || '';
  const year = yearRaw.replace(/\D/g, '') || yearRaw;
  const weekdayAr = parts.find((p) => p.type === 'weekday')?.value || '';
  return {
    day,
    monthAr,
    year,
    weekdayAr,
  };
}

export function findNearestEgyptCity(lat: number, lon: number): CityCoordinate {
  let best = EGYPT_AND_HARAMAIN_CITIES[0];
  let bestDist = Infinity;
  for (const city of EGYPT_AND_HARAMAIN_CITIES) {
    const dLat = city.lat - lat;
    const dLon = city.lon - lon;
    const dist = dLat * dLat + dLon * dLon;
    if (dist < bestDist) {
      bestDist = dist;
      best = city;
    }
  }
  return best;
}

export async function reverseGeocodeCityName(
  lat: number,
  lon: number
): Promise<string> {
  const cacheKey = `geo:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = getCached<string>(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=ar`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        city?: string;
        locality?: string;
        principalSubdivision?: string;
        countryName?: string;
      };
      const label =
        json.city ||
        json.locality ||
        json.principalSubdivision ||
        '';
      if (label.trim()) {
        const cleaned = json.countryName
          ? `${label.trim()}، ${json.countryName.trim()}`
          : label.trim();
        setCached(cacheKey, cleaned, 1000 * 60 * 60 * 24);
        return cleaned;
      }
    }
  } catch {
    // Fallback to nearest city name below
  }

  const nearest = findNearestEgyptCity(lat, lon);
  return `${nearest.name}، ${nearest.country}`;
}

export interface PrayerTimesDatesResult {
  isoDate: string;
  timezone: string;
  latitude: number;
  longitude: number;
  cityName: string;
  method: number;
  methodNameAr: string;
  hijriOffset: number;
  hijri: {
    day: string;
    monthNumber: number;
    monthAr: string;
    year: string;
    weekdayAr: string;
  };
  gregorian: {
    day: number;
    monthName: string;
    year: number;
    weekdayAr: string;
    formatted: string;
  };
  timings: {
    Fajr: string;
    Sunrise: string;
    Dhuhr: string;
    Asr: string;
    Maghrib: string;
    Isha: string;
  };
  tomorrowFajr: string;
  updatedAt: string;
}

export async function fetchPrayerTimesAndDates(params: {
  lat: number;
  lon: number;
  cityName: string;
  hijriOffset: number;
  method?: number;
  timeZone?: string;
}): Promise<PrayerTimesDatesResult> {
  const lat = Math.max(-90, Math.min(90, Number(params.lat)));
  const lon = Math.max(-180, Math.min(180, Number(params.lon)));
  const hijriOffset = Math.max(-2, Math.min(2, Math.round(params.hijriOffset)));
  const method =
    typeof params.method === 'number' && PRAYER_CALCULATION_METHODS[params.method]
      ? params.method
      : 5; // 5 = Egyptian General Authority of Survey

  const now = new Date();
  let baseTz = 'Africa/Cairo';
  if (params.timeZone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: params.timeZone }).format(now);
      baseTz = params.timeZone;
    } catch {
      baseTz = 'Africa/Cairo';
    }
  }
  const todayInfo = formatDateDDMMYYYY(now, baseTz);
  const tomorrowInfo = formatDateDDMMYYYY(addDays(now, 1), baseTz);

  const cacheKey = `prayer:${todayInfo.isoDate}:${lat.toFixed(3)}:${lon.toFixed(
    3
  )}:${method}:${hijriOffset}`;
  const cached = getCached<PrayerTimesDatesResult>(cacheKey);
  if (cached) {
    return {
      ...cached,
      cityName: params.cityName,
    };
  }

  const todayUrl = `https://api.aladhan.com/v1/timings/${todayInfo.ddmmyyyy}?latitude=${lat}&longitude=${lon}&method=${method}&adjustment=${hijriOffset}`;
  const tomorrowUrl = `https://api.aladhan.com/v1/timings/${tomorrowInfo.ddmmyyyy}?latitude=${lat}&longitude=${lon}&method=${method}&adjustment=${hijriOffset}`;

  const [todayRes, tomorrowRes] = await Promise.all([
    fetch(todayUrl, { signal: AbortSignal.timeout(9000) }),
    fetch(tomorrowUrl, { signal: AbortSignal.timeout(9000) }).catch(() => null),
  ]);

  if (!todayRes.ok) {
    throw new Error(`Aladhan HTTP ${todayRes.status}`);
  }

  const todayJson = (await todayRes.json()) as AladhanTimingsResponse;
  const tomorrowJson = tomorrowRes?.ok
    ? ((await tomorrowRes.json()) as AladhanTimingsResponse)
    : null;

  const rawTimings = todayJson.data?.timings;
  if (!rawTimings) {
    throw new Error('لم تُرجع خدمة مواقيت الصلاة بيانات صالحة.');
  }

  const resolvedTz = todayJson.data?.meta?.timezone || baseTz;
  const tzToday = formatDateDDMMYYYY(now, resolvedTz);
  const greg = formatArabicGregorian(now, resolvedTz);

  // Use Intl with explicit hijriOffset days so +1/-1/-2/+2 adjustment is ALWAYS exact and predictable
  const adjustedDateForHijri = addDays(now, hijriOffset);
  const intlHijri = formatArabicHijriFromIntl(adjustedDateForHijri, resolvedTz);

  // Prefer Aladhan's Arabic month name if offset is 0, else Intl adjusted accurately
  const aladhanHijri = todayJson.data?.date?.hijri;
  const hijri =
    hijriOffset === 0 && aladhanHijri?.day && aladhanHijri?.month?.ar
      ? {
          day: aladhanHijri.day,
          monthNumber: aladhanHijri.month.number || 1,
          monthAr: aladhanHijri.month.ar,
          year: aladhanHijri.year || intlHijri.year,
          weekdayAr: aladhanHijri.weekday?.ar || greg.weekdayAr,
        }
      : {
          day: intlHijri.day,
          monthNumber: aladhanHijri?.month?.number || 1,
          monthAr: intlHijri.monthAr,
          year: intlHijri.year,
          weekdayAr: greg.weekdayAr,
        };

  const payload: PrayerTimesDatesResult = {
    isoDate: tzToday.isoDate,
    timezone: resolvedTz,
    latitude: lat,
    longitude: lon,
    cityName: params.cityName,
    method,
    methodNameAr:
      PRAYER_CALCULATION_METHODS[method] || 'الهيئة المصرية العامة للمساحة',
    hijriOffset,
    hijri,
    gregorian: greg,
    timings: {
      Fajr: cleanTimingHHMM(rawTimings.Fajr),
      Sunrise: cleanTimingHHMM(rawTimings.Sunrise),
      Dhuhr: cleanTimingHHMM(rawTimings.Dhuhr),
      Asr: cleanTimingHHMM(rawTimings.Asr),
      Maghrib: cleanTimingHHMM(rawTimings.Maghrib),
      Isha: cleanTimingHHMM(rawTimings.Isha),
    },
    tomorrowFajr: cleanTimingHHMM(
      tomorrowJson?.data?.timings?.Fajr || rawTimings.Fajr
    ),
    updatedAt: new Date().toISOString(),
  };

  setCached(cacheKey, payload, 1000 * 60 * 60 * 3);
  return payload;
}
