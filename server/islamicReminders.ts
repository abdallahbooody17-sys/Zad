import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type * as WebPushTypes from 'web-push';
import {
  EGYPT_AND_HARAMAIN_CITIES,
  fetchPrayerTimesAndDates,
  PRAYER_CALCULATION_METHODS,
} from './prayer.ts';
import {
  getVapidConfig,
  normalizeTimezone,
  type PushStore,
  type StoredPushSubscription,
} from './push.ts';

export type IslamicReminderCategory =
  | 'morning_adhkar'
  | 'evening_adhkar'
  | 'daily_quran'
  | 'salawat'
  | 'istighfar'
  | 'five_prayers';

export type IslamicPrayerSlotKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export interface IslamicReminderPreferencesRecord {
  user_id: string;
  master_enabled: boolean;
  timezone: string;
  city_key: string | null;
  city_name: string;
  latitude: number;
  longitude: number;
  calculation_method: number;

  morning_adhkar_enabled: boolean;
  morning_adhkar_time: string;

  evening_adhkar_enabled: boolean;
  evening_adhkar_time: string;

  daily_quran_enabled: boolean;
  daily_quran_time: string;

  salawat_enabled: boolean;
  salawat_interval_hours: number;
  salawat_start_time: string;

  istighfar_enabled: boolean;
  istighfar_interval_hours: number;
  istighfar_start_time: string;

  prayers_enabled: boolean;
  fajr_enabled: boolean;
  dhuhr_enabled: boolean;
  asr_enabled: boolean;
  maghrib_enabled: boolean;
  isha_enabled: boolean;

  created_at: string;
  updated_at: string;
}

export interface IslamicPrayerCacheRecord {
  cache_key: string;
  local_date: string;
  lat_round: number;
  lon_round: number;
  calculation_method: number;
  timezone: string;
  fajr_time: string;
  dhuhr_time: string;
  asr_time: string;
  maghrib_time: string;
  isha_time: string;
  fetched_at: string;
}

export interface IslamicReminderJobRecord {
  id: string;
  user_id: string;
  dedupe_key: string;
  reminder_type: IslamicReminderCategory;
  slot_key: string;
  local_date: string;
  timezone: string;
  scheduled_hhmm: string;
  scheduled_at_utc: string;
  title: string;
  body: string;
  target_url: string;
  status: 'pending' | 'processing' | 'sent' | 'skipped' | 'failed';
  attempt_count: number;
  last_error: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IslamicReminderLogRecord {
  id: string;
  user_id: string;
  job_id: string | null;
  dedupe_key: string;
  reminder_type: IslamicReminderCategory | 'test';
  slot_key: string;
  local_date: string;
  timezone: string;
  scheduled_hhmm: string;
  title: string;
  body: string;
  target_url: string;
  devices_targeted: number;
  devices_sent: number;
  devices_failed: number;
  expired_cleaned: number;
  status: 'sent' | 'partial' | 'no_devices' | 'skipped' | 'failed';
  error_message: string | null;
  sent_at: string;
}

export interface IslamicRemindersStore {
  preferences: Record<string, IslamicReminderPreferencesRecord>;
  prayerCache: Record<string, IslamicPrayerCacheRecord>;
  jobs: IslamicReminderJobRecord[];
  logs: IslamicReminderLogRecord[];
}

export interface ResolvedDailyPrayerTimes {
  localDate: string;
  timezone: string;
  calculationMethod: number;
  methodNameAr: string;
  cityName: string;
  fajr: string;
  dhuhr: string;
  asr: string;
  maghrib: string;
  isha: string;
  fromCache: boolean;
}

const DEFAULT_PREF_VALUES = {
  master_enabled: true,
  timezone: 'Africa/Cairo',
  city_key: 'cairo' as string | null,
  city_name: 'القاهرة، مصر',
  latitude: 30.0444,
  longitude: 31.2357,
  calculation_method: 5,
  morning_adhkar_enabled: true,
  morning_adhkar_time: '06:00',
  evening_adhkar_enabled: true,
  evening_adhkar_time: '17:00',
  daily_quran_enabled: true,
  daily_quran_time: '20:00',
  salawat_enabled: true,
  salawat_interval_hours: 4,
  salawat_start_time: '08:00',
  istighfar_enabled: true,
  istighfar_interval_hours: 4,
  istighfar_start_time: '09:00',
  prayers_enabled: true,
  fajr_enabled: true,
  dhuhr_enabled: true,
  asr_enabled: true,
  maghrib_enabled: true,
  isha_enabled: true,
};

export const LATE_WINDOW_MINUTES = 45;

const SALAWAT_VARIANTS = [
  'اللهم صلِّ وسلم وبارك على نبينا محمد وعلى آله وصحبه أجمعين.',
  'أكثروا من الصلاة على النبي ﷺ؛ فمَن صلّى عليه صلاةً صلّى الله عليه بها عشراً.',
  'اللهم صلِّ على محمد وعلى آل محمد كما صليت على إبراهيم وعلى آل إبراهيم إنك حميد مجيد.',
];

const ISTIGHFAR_VARIANTS = [
  'أستغفر الله العظيم الذي لا إله إلا هو الحي القيوم وأتوب إليه.',
  'رَبِّ اغْفِرْ لِي وَتُبْ عَلَيَّ إِنَّكَ أَنْتَ التَّوَّابُ الرَّحِيمُ.',
  'سيّد الاستغفار: اللهم أنت ربي لا إله إلا أنت، خلقتني وأنا عبدك... فأغفر لي فإنه لا يغفر الذنوب إلا أنت.',
];

const PRAYER_MESSAGE_MAP: Record<
  IslamicPrayerSlotKey,
  { ar: string; title: string; body: string }
> = {
  fajr: {
    ar: 'الفجر',
    title: 'حان الآن موعد صلاة الفجر',
    body: 'الصلاة خير من النوم — بادر إلى صلاة الفجر يبارك الله لك في يومك.',
  },
  dhuhr: {
    ar: 'الظهر',
    title: 'حان الآن موعد صلاة الظهر',
    body: 'حيَّ على الصلاة — خذ استراحة لقلبك وأدِّ صلاة الظهر بخشوع.',
  },
  asr: {
    ar: 'العصر',
    title: 'حان الآن موعد صلاة العصر',
    body: 'حافظ على الصلاة الوسطى — بادر إلى صلاة العصر في وقتها.',
  },
  maghrib: {
    ar: 'المغرب',
    title: 'حان الآن موعد صلاة المغرب',
    body: 'أذن المغرب — بادر إلى الصلاة واذكر الله مع دخول المساء.',
  },
  isha: {
    ar: 'العشاء',
    title: 'حان الآن موعد صلاة العشاء',
    body: 'ختام اليوم بالطاعة — أقم صلاة العشاء واطلب من الله السكينة والقبول.',
  },
};

let memoryStore: IslamicRemindersStore = {
  preferences: {},
  prayerCache: {},
  jobs: [],
  logs: [],
};

let cachedWebPush: typeof WebPushTypes | null = null;

async function getWebPushClient(): Promise<typeof WebPushTypes> {
  if (cachedWebPush) return cachedWebPush;
  const imported = (await import('web-push')) as unknown as {
    default?: typeof WebPushTypes;
  } & typeof WebPushTypes;
  const resolved =
    imported.default && typeof imported.default.setVapidDetails === 'function'
      ? imported.default
      : imported;
  cachedWebPush = resolved;
  return resolved;
}

function resolveStoreCandidates(customPath?: string): string[] {
  if (customPath) return [customPath];
  return [
    path.resolve(process.cwd(), 'data', 'islamic-reminders-store.json'),
    path.join('/tmp', 'zad_islamic-reminders-store.json'),
  ];
}

export function readIslamicRemindersStore(customPath?: string): IslamicRemindersStore {
  const candidates = resolveStoreCandidates(customPath);
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = JSON.parse(fs.readFileSync(candidate, 'utf8')) as Partial<IslamicRemindersStore>;
        const normalized: IslamicRemindersStore = {
          preferences:
            raw && raw.preferences && typeof raw.preferences === 'object'
              ? raw.preferences
              : {},
          prayerCache:
            raw && raw.prayerCache && typeof raw.prayerCache === 'object'
              ? raw.prayerCache
              : {},
          jobs: Array.isArray(raw?.jobs) ? raw.jobs : [],
          logs: Array.isArray(raw?.logs) ? raw.logs : [],
        };
        if (!customPath) memoryStore = normalized;
        return normalized;
      }
    } catch {
      // Try next fallback candidate
    }
  }
  return customPath
    ? { preferences: {}, prayerCache: {}, jobs: [], logs: [] }
    : memoryStore;
}

export function writeIslamicRemindersStore(
  next: IslamicRemindersStore,
  customPath?: string
): void {
  if (!customPath) memoryStore = next;
  const payload = JSON.stringify(next, null, 2);
  for (const candidate of resolveStoreCandidates(customPath)) {
    const tmpFile = `${candidate}.tmp-${process.pid}-${Date.now()}`;
    try {
      const dir = path.dirname(candidate);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(tmpFile, payload, 'utf8');
      fs.renameSync(tmpFile, candidate);
      return;
    } catch {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {
        // Ignore temp cleanup error
      }
    }
  }
}

export function isValidHHMM(raw: unknown): raw is string {
  return typeof raw === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(raw.trim());
}

export function normalizeHHMM(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return fallback;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallback;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Math.min(23, Math.max(0, Number(hStr || 0))) * 60 + Math.min(59, Math.max(0, Number(mStr || 0)));
}

export function minutesToHHMM(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getLocalClockInTimezone(
  timezone: string,
  nowDate: Date = new Date()
): {
  timezone: string;
  localDate: string;
  hhmm: string;
  minutesSinceMidnight: number;
} {
  const tz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(nowDate);

  const getPart = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const hour = Number(getPart('hour')) % 24;
  const minute = Number(getPart('minute'));
  return {
    timezone: tz,
    localDate: `${year}-${month}-${day}`,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

export function convertLocalDateAndHHMMToUtcIso(
  localDate: string,
  hhmm: string,
  timezone: string
): string {
  const tz = normalizeTimezone(timezone);
  const [year, month, day] = localDate.split('-').map(Number);
  const [hour, minute] = hhmm.split(':').map(Number);

  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  let candidateMs = targetWallMs;

  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  for (let i = 0; i < 2; i += 1) {
    const parts = fmt.formatToParts(new Date(candidateMs));
    const getNum = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
    const wallMs = Date.UTC(
      getNum('year'),
      getNum('month') - 1,
      getNum('day'),
      getNum('hour') % 24,
      getNum('minute'),
      getNum('second')
    );
    candidateMs += targetWallMs - wallMs;
  }

  return new Date(candidateMs).toISOString();
}

export function buildDefaultIslamicReminderPreferences(
  userId: string,
  seed?: Partial<IslamicReminderPreferencesRecord>
): IslamicReminderPreferencesRecord {
  const nowIso = new Date().toISOString();
  return {
    user_id: userId,
    master_enabled:
      typeof seed?.master_enabled === 'boolean'
        ? seed.master_enabled
        : DEFAULT_PREF_VALUES.master_enabled,
    timezone: normalizeTimezone(seed?.timezone || DEFAULT_PREF_VALUES.timezone),
    city_key:
      seed?.city_key !== undefined ? seed.city_key : DEFAULT_PREF_VALUES.city_key,
    city_name:
      typeof seed?.city_name === 'string' && seed.city_name.trim()
        ? seed.city_name.trim().slice(0, 120)
        : DEFAULT_PREF_VALUES.city_name,
    latitude:
      typeof seed?.latitude === 'number' &&
      Number.isFinite(seed.latitude) &&
      seed.latitude >= -90 &&
      seed.latitude <= 90
        ? seed.latitude
        : DEFAULT_PREF_VALUES.latitude,
    longitude:
      typeof seed?.longitude === 'number' &&
      Number.isFinite(seed.longitude) &&
      seed.longitude >= -180 &&
      seed.longitude <= 180
        ? seed.longitude
        : DEFAULT_PREF_VALUES.longitude,
    calculation_method:
      typeof seed?.calculation_method === 'number' &&
      PRAYER_CALCULATION_METHODS[seed.calculation_method]
        ? seed.calculation_method
        : DEFAULT_PREF_VALUES.calculation_method,

    morning_adhkar_enabled:
      typeof seed?.morning_adhkar_enabled === 'boolean'
        ? seed.morning_adhkar_enabled
        : DEFAULT_PREF_VALUES.morning_adhkar_enabled,
    morning_adhkar_time: normalizeHHMM(
      seed?.morning_adhkar_time,
      DEFAULT_PREF_VALUES.morning_adhkar_time
    ),

    evening_adhkar_enabled:
      typeof seed?.evening_adhkar_enabled === 'boolean'
        ? seed.evening_adhkar_enabled
        : DEFAULT_PREF_VALUES.evening_adhkar_enabled,
    evening_adhkar_time: normalizeHHMM(
      seed?.evening_adhkar_time,
      DEFAULT_PREF_VALUES.evening_adhkar_time
    ),

    daily_quran_enabled:
      typeof seed?.daily_quran_enabled === 'boolean'
        ? seed.daily_quran_enabled
        : DEFAULT_PREF_VALUES.daily_quran_enabled,
    daily_quran_time: normalizeHHMM(
      seed?.daily_quran_time,
      DEFAULT_PREF_VALUES.daily_quran_time
    ),

    salawat_enabled:
      typeof seed?.salawat_enabled === 'boolean'
        ? seed.salawat_enabled
        : DEFAULT_PREF_VALUES.salawat_enabled,
    salawat_interval_hours:
      typeof seed?.salawat_interval_hours === 'number' &&
      Number.isInteger(seed.salawat_interval_hours) &&
      seed.salawat_interval_hours >= 1 &&
      seed.salawat_interval_hours <= 12
        ? seed.salawat_interval_hours
        : DEFAULT_PREF_VALUES.salawat_interval_hours,
    salawat_start_time: normalizeHHMM(
      seed?.salawat_start_time,
      DEFAULT_PREF_VALUES.salawat_start_time
    ),

    istighfar_enabled:
      typeof seed?.istighfar_enabled === 'boolean'
        ? seed.istighfar_enabled
        : DEFAULT_PREF_VALUES.istighfar_enabled,
    istighfar_interval_hours:
      typeof seed?.istighfar_interval_hours === 'number' &&
      Number.isInteger(seed.istighfar_interval_hours) &&
      seed.istighfar_interval_hours >= 1 &&
      seed.istighfar_interval_hours <= 12
        ? seed.istighfar_interval_hours
        : DEFAULT_PREF_VALUES.istighfar_interval_hours,
    istighfar_start_time: normalizeHHMM(
      seed?.istighfar_start_time,
      DEFAULT_PREF_VALUES.istighfar_start_time
    ),

    prayers_enabled:
      typeof seed?.prayers_enabled === 'boolean'
        ? seed.prayers_enabled
        : DEFAULT_PREF_VALUES.prayers_enabled,
    fajr_enabled:
      typeof seed?.fajr_enabled === 'boolean'
        ? seed.fajr_enabled
        : DEFAULT_PREF_VALUES.fajr_enabled,
    dhuhr_enabled:
      typeof seed?.dhuhr_enabled === 'boolean'
        ? seed.dhuhr_enabled
        : DEFAULT_PREF_VALUES.dhuhr_enabled,
    asr_enabled:
      typeof seed?.asr_enabled === 'boolean'
        ? seed.asr_enabled
        : DEFAULT_PREF_VALUES.asr_enabled,
    maghrib_enabled:
      typeof seed?.maghrib_enabled === 'boolean'
        ? seed.maghrib_enabled
        : DEFAULT_PREF_VALUES.maghrib_enabled,
    isha_enabled:
      typeof seed?.isha_enabled === 'boolean'
        ? seed.isha_enabled
        : DEFAULT_PREF_VALUES.isha_enabled,

    created_at: seed?.created_at || nowIso,
    updated_at: nowIso,
  };
}

export function sanitizePreferencesPatch(
  existing: IslamicReminderPreferencesRecord,
  rawPatch: Record<string, unknown>
): IslamicReminderPreferencesRecord {
  let cityKey = existing.city_key;
  let cityName = existing.city_name;
  let latitude = existing.latitude;
  let longitude = existing.longitude;
  let timezone = existing.timezone;

  if (typeof rawPatch.city_key === 'string' && rawPatch.city_key.trim()) {
    const matched = EGYPT_AND_HARAMAIN_CITIES.find(
      (c) => c.key === rawPatch.city_key
    );
    if (matched) {
      cityKey = matched.key;
      cityName = `${matched.name}، ${matched.country}`;
      latitude = matched.lat;
      longitude = matched.lon;
      if (typeof rawPatch.timezone !== 'string') {
        timezone = matched.timezone;
      }
    }
  } else if (rawPatch.city_key === null) {
    cityKey = null;
  }

  if (
    typeof rawPatch.latitude === 'number' &&
    typeof rawPatch.longitude === 'number' &&
    Number.isFinite(rawPatch.latitude) &&
    Number.isFinite(rawPatch.longitude) &&
    rawPatch.latitude >= -90 &&
    rawPatch.latitude <= 90 &&
    rawPatch.longitude >= -180 &&
    rawPatch.longitude <= 180
  ) {
    latitude = rawPatch.latitude;
    longitude = rawPatch.longitude;
  }

  if (typeof rawPatch.city_name === 'string' && rawPatch.city_name.trim()) {
    cityName = rawPatch.city_name.trim().slice(0, 120);
  }

  if (typeof rawPatch.timezone === 'string' && rawPatch.timezone.trim()) {
    timezone = normalizeTimezone(rawPatch.timezone);
  }

  const methodCandidate = Number(rawPatch.calculation_method);
  const calculationMethod =
    Number.isInteger(methodCandidate) &&
    PRAYER_CALCULATION_METHODS[methodCandidate]
      ? methodCandidate
      : existing.calculation_method;

  const salawatIntervalRaw = Number(rawPatch.salawat_interval_hours);
  const salawatInterval =
    Number.isInteger(salawatIntervalRaw) &&
    salawatIntervalRaw >= 1 &&
    salawatIntervalRaw <= 12
      ? salawatIntervalRaw
      : existing.salawat_interval_hours;

  const istighfarIntervalRaw = Number(rawPatch.istighfar_interval_hours);
  const istighfarInterval =
    Number.isInteger(istighfarIntervalRaw) &&
    istighfarIntervalRaw >= 1 &&
    istighfarIntervalRaw <= 12
      ? istighfarIntervalRaw
      : existing.istighfar_interval_hours;

  return buildDefaultIslamicReminderPreferences(existing.user_id, {
    ...existing,
    master_enabled:
      typeof rawPatch.master_enabled === 'boolean'
        ? rawPatch.master_enabled
        : existing.master_enabled,
    timezone,
    city_key: cityKey,
    city_name: cityName,
    latitude,
    longitude,
    calculation_method: calculationMethod,
    morning_adhkar_enabled:
      typeof rawPatch.morning_adhkar_enabled === 'boolean'
        ? rawPatch.morning_adhkar_enabled
        : existing.morning_adhkar_enabled,
    morning_adhkar_time: normalizeHHMM(
      rawPatch.morning_adhkar_time,
      existing.morning_adhkar_time
    ),
    evening_adhkar_enabled:
      typeof rawPatch.evening_adhkar_enabled === 'boolean'
        ? rawPatch.evening_adhkar_enabled
        : existing.evening_adhkar_enabled,
    evening_adhkar_time: normalizeHHMM(
      rawPatch.evening_adhkar_time,
      existing.evening_adhkar_time
    ),
    daily_quran_enabled:
      typeof rawPatch.daily_quran_enabled === 'boolean'
        ? rawPatch.daily_quran_enabled
        : existing.daily_quran_enabled,
    daily_quran_time: normalizeHHMM(
      rawPatch.daily_quran_time,
      existing.daily_quran_time
    ),
    salawat_enabled:
      typeof rawPatch.salawat_enabled === 'boolean'
        ? rawPatch.salawat_enabled
        : existing.salawat_enabled,
    salawat_interval_hours: salawatInterval,
    salawat_start_time: normalizeHHMM(
      rawPatch.salawat_start_time,
      existing.salawat_start_time
    ),
    istighfar_enabled:
      typeof rawPatch.istighfar_enabled === 'boolean'
        ? rawPatch.istighfar_enabled
        : existing.istighfar_enabled,
    istighfar_interval_hours: istighfarInterval,
    istighfar_start_time: normalizeHHMM(
      rawPatch.istighfar_start_time,
      existing.istighfar_start_time
    ),
    prayers_enabled:
      typeof rawPatch.prayers_enabled === 'boolean'
        ? rawPatch.prayers_enabled
        : existing.prayers_enabled,
    fajr_enabled:
      typeof rawPatch.fajr_enabled === 'boolean'
        ? rawPatch.fajr_enabled
        : existing.fajr_enabled,
    dhuhr_enabled:
      typeof rawPatch.dhuhr_enabled === 'boolean'
        ? rawPatch.dhuhr_enabled
        : existing.dhuhr_enabled,
    asr_enabled:
      typeof rawPatch.asr_enabled === 'boolean'
        ? rawPatch.asr_enabled
        : existing.asr_enabled,
    maghrib_enabled:
      typeof rawPatch.maghrib_enabled === 'boolean'
        ? rawPatch.maghrib_enabled
        : existing.maghrib_enabled,
    isha_enabled:
      typeof rawPatch.isha_enabled === 'boolean'
        ? rawPatch.isha_enabled
        : existing.isha_enabled,
    created_at: existing.created_at,
  });
}

export async function getOrCreateUserIslamicPreferences(params: {
  sb: SupabaseClient | null;
  userId: string;
  customStorePath?: string;
}): Promise<{
  preferences: IslamicReminderPreferencesRecord;
  source: 'supabase' | 'server-store';
}> {
  const { sb, userId, customStorePath } = params;

  if (sb) {
    try {
      const { data, error } = await sb
        .from('islamic_reminder_preferences')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (!error) {
        if (data) {
          return {
            preferences: buildDefaultIslamicReminderPreferences(
              userId,
              data as Partial<IslamicReminderPreferencesRecord>
            ),
            source: 'supabase',
          };
        }

        // Seed defaults for new or existing user on first visit, carrying over any push location if set
        let seedOverrides: Partial<IslamicReminderPreferencesRecord> = {};
        try {
          const { data: pushSub } = await sb
            .from('push_subscriptions')
            .select('timezone, prayer_lat, prayer_lon, prayer_city_key')
            .or(`user_id.eq.${userId},user_identifier.eq.${userId}`)
            .eq('is_active', true)
            .limit(1)
            .maybeSingle();

          if (pushSub) {
            const matchedCity = pushSub.prayer_city_key
              ? EGYPT_AND_HARAMAIN_CITIES.find(
                  (c) => c.key === pushSub.prayer_city_key
                )
              : null;
            seedOverrides = {
              timezone: pushSub.timezone || matchedCity?.timezone || 'Africa/Cairo',
              city_key: pushSub.prayer_city_key || null,
              city_name: matchedCity
                ? `${matchedCity.name}، ${matchedCity.country}`
                : 'موقعي المحفوظ',
              latitude:
                typeof pushSub.prayer_lat === 'number'
                  ? pushSub.prayer_lat
                  : matchedCity?.lat ?? 30.0444,
              longitude:
                typeof pushSub.prayer_lon === 'number'
                  ? pushSub.prayer_lon
                  : matchedCity?.lon ?? 31.2357,
            };
          }
        } catch {
          // Optional location carryover
        }

        const defaults = buildDefaultIslamicReminderPreferences(userId, seedOverrides);
        const { data: inserted, error: insErr } = await sb
          .from('islamic_reminder_preferences')
          .upsert(defaults, { onConflict: 'user_id', ignoreDuplicates: true })
          .select('*')
          .maybeSingle();

        if (!insErr && inserted) {
          return {
            preferences: buildDefaultIslamicReminderPreferences(
              userId,
              inserted as Partial<IslamicReminderPreferencesRecord>
            ),
            source: 'supabase',
          };
        }
        return { preferences: defaults, source: 'supabase' };
      }
    } catch {
      // Fallback to local store below if table isn't migrated yet
    }
  }

  const store = readIslamicRemindersStore(customStorePath);
  if (store.preferences[userId]) {
    return {
      preferences: buildDefaultIslamicReminderPreferences(
        userId,
        store.preferences[userId]
      ),
      source: 'server-store',
    };
  }

  const created = buildDefaultIslamicReminderPreferences(userId);
  writeIslamicRemindersStore(
    {
      ...store,
      preferences: {
        ...store.preferences,
        [userId]: created,
      },
    },
    customStorePath
  );
  return { preferences: created, source: 'server-store' };
}

export async function saveUserIslamicPreferences(params: {
  sb: SupabaseClient | null;
  preferences: IslamicReminderPreferencesRecord;
  customStorePath?: string;
}): Promise<{
  preferences: IslamicReminderPreferencesRecord;
  source: 'supabase' | 'server-store';
}> {
  const { sb, preferences, customStorePath } = params;
  const normalized = buildDefaultIslamicReminderPreferences(
    preferences.user_id,
    preferences
  );

  if (sb) {
    try {
      const { data, error } = await sb
        .from('islamic_reminder_preferences')
        .upsert(normalized, { onConflict: 'user_id' })
        .select('*')
        .single();
      if (!error && data) {
        return {
          preferences: buildDefaultIslamicReminderPreferences(
            normalized.user_id,
            data as Partial<IslamicReminderPreferencesRecord>
          ),
          source: 'supabase',
        };
      }
    } catch {
      // Fallback to local store
    }
  }

  const store = readIslamicRemindersStore(customStorePath);
  writeIslamicRemindersStore(
    {
      ...store,
      preferences: {
        ...store.preferences,
        [normalized.user_id]: normalized,
      },
    },
    customStorePath
  );
  return { preferences: normalized, source: 'server-store' };
}

export type PrayerFetcherFn = (params: {
  lat: number;
  lon: number;
  cityName: string;
  hijriOffset: number;
  method: number;
  timeZone: string;
}) => Promise<{
  timings: {
    Fajr: string;
    Dhuhr: string;
    Asr: string;
    Maghrib: string;
    Isha: string;
  };
}>;

export async function resolveUserDailyPrayerTimes(params: {
  sb: SupabaseClient | null;
  prefs: IslamicReminderPreferencesRecord;
  localDate: string;
  hijriOffset?: number;
  customStorePath?: string;
  prayerFetcher?: PrayerFetcherFn;
}): Promise<ResolvedDailyPrayerTimes | null> {
  const {
    sb,
    prefs,
    localDate,
    hijriOffset = 0,
    customStorePath,
    prayerFetcher = fetchPrayerTimesAndDates,
  } = params;

  const latRound = Number(prefs.latitude.toFixed(2));
  const lonRound = Number(prefs.longitude.toFixed(2));
  const method = PRAYER_CALCULATION_METHODS[prefs.calculation_method]
    ? prefs.calculation_method
    : 5;
  const cacheKey = `${localDate}:${latRound}:${lonRound}:${method}`;

  // 1) Check Supabase prayer cache
  if (sb) {
    try {
      const { data, error } = await sb
        .from('islamic_prayer_times_cache')
        .select('*')
        .eq('cache_key', cacheKey)
        .maybeSingle();
      if (!error && data) {
        const row = data as IslamicPrayerCacheRecord;
        return {
          localDate: row.local_date,
          timezone: prefs.timezone,
          calculationMethod: method,
          methodNameAr:
            PRAYER_CALCULATION_METHODS[method] || 'الهيئة المصرية العامة للمساحة',
          cityName: prefs.city_name,
          fajr: row.fajr_time,
          dhuhr: row.dhuhr_time,
          asr: row.asr_time,
          maghrib: row.maghrib_time,
          isha: row.isha_time,
          fromCache: true,
        };
      }
    } catch {
      // Check local cache or fetch fresh
    }
  }

  // 2) Check local file cache
  const localStore = readIslamicRemindersStore(customStorePath);
  const localHit = localStore.prayerCache[cacheKey];
  if (localHit) {
    return {
      localDate: localHit.local_date,
      timezone: prefs.timezone,
      calculationMethod: method,
      methodNameAr:
        PRAYER_CALCULATION_METHODS[method] || 'الهيئة المصرية العامة للمساحة',
      cityName: prefs.city_name,
      fajr: localHit.fajr_time,
      dhuhr: localHit.dhuhr_time,
      asr: localHit.asr_time,
      maghrib: localHit.maghrib_time,
      isha: localHit.isha_time,
      fromCache: true,
    };
  }

  // 3) Fetch real astronomical times for user's coordinates, method, and local timezone
  try {
    const fetched = await prayerFetcher({
      lat: prefs.latitude,
      lon: prefs.longitude,
      cityName: prefs.city_name,
      hijriOffset,
      method,
      timeZone: prefs.timezone,
    });

    const record: IslamicPrayerCacheRecord = {
      cache_key: cacheKey,
      local_date: localDate,
      lat_round: latRound,
      lon_round: lonRound,
      calculation_method: method,
      timezone: prefs.timezone,
      fajr_time: fetched.timings.Fajr,
      dhuhr_time: fetched.timings.Dhuhr,
      asr_time: fetched.timings.Asr,
      maghrib_time: fetched.timings.Maghrib,
      isha_time: fetched.timings.Isha,
      fetched_at: new Date().toISOString(),
    };

    if (sb) {
      try {
        await sb
          .from('islamic_prayer_times_cache')
          .upsert(record, { onConflict: 'cache_key' });
      } catch {
        // Non-fatal cache write error
      }
    }

    const latest = readIslamicRemindersStore(customStorePath);
    const trimmedCache: Record<string, IslamicPrayerCacheRecord> = {};
    const keys = Object.keys(latest.prayerCache).slice(-120);
    for (const k of keys) trimmedCache[k] = latest.prayerCache[k];
    trimmedCache[cacheKey] = record;
    writeIslamicRemindersStore({ ...latest, prayerCache: trimmedCache }, customStorePath);

    return {
      localDate,
      timezone: prefs.timezone,
      calculationMethod: method,
      methodNameAr:
        PRAYER_CALCULATION_METHODS[method] || 'الهيئة المصرية العامة للمساحة',
      cityName: prefs.city_name,
      fajr: record.fajr_time,
      dhuhr: record.dhuhr_time,
      asr: record.asr_time,
      maghrib: record.maghrib_time,
      isha: record.isha_time,
      fromCache: false,
    };
  } catch {
    return null;
  }
}

export function buildPlannedSlotsForUserDate(params: {
  prefs: IslamicReminderPreferencesRecord;
  localDate: string;
  prayerTimes: ResolvedDailyPrayerTimes | null;
}): IslamicReminderJobRecord[] {
  const { prefs, localDate, prayerTimes } = params;
  if (!prefs.master_enabled) return [];

  const nowIso = new Date().toISOString();
  const plans: Array<{
    reminder_type: IslamicReminderCategory;
    slot_key: string;
    scheduled_hhmm: string;
    title: string;
    body: string;
    target_url: string;
  }> = [];

  if (prefs.morning_adhkar_enabled) {
    plans.push({
      reminder_type: 'morning_adhkar',
      slot_key: 'daily',
      scheduled_hhmm: prefs.morning_adhkar_time,
      title: 'أذكار الصباح — حصن المسلم',
      body: 'ابدأ يومك بذكر الله: «أصبحنا وأصبح الملك لله، والحمد لله، لا إله إلا الله وحده لا شريك له».',
      target_url: '/?tab=library&category=أذكار',
    });
  }

  if (prefs.evening_adhkar_enabled) {
    plans.push({
      reminder_type: 'evening_adhkar',
      slot_key: 'daily',
      scheduled_hhmm: prefs.evening_adhkar_time,
      title: 'أذكار المساء — سكينة وطمأنينة',
      body: 'حافظ على أذكار المساء للتحصين والبركة: «أمسينا وأمسى الملك لله والحمد لله».',
      target_url: '/?tab=library&category=أذكار',
    });
  }

  if (prefs.daily_quran_enabled) {
    plans.push({
      reminder_type: 'daily_quran',
      slot_key: 'daily',
      scheduled_hhmm: prefs.daily_quran_time,
      title: 'ورد القرآن اليومي',
      body: '﴿ إِنَّ هَٰذَا الْقُرْآنَ يَهْدِي لِلَّتِي هِيَ أَقْوَمُ ﴾ — خصّص وقتاً لتلاوة وردك اليومي من كتاب الله.',
      target_url: '/?tab=quran',
    });
  }

  if (prefs.salawat_enabled) {
    const startMins = hhmmToMinutes(prefs.salawat_start_time);
    const stepMins = Math.max(1, Math.min(12, prefs.salawat_interval_hours)) * 60;
    let slotIdx = 0;
    for (let m = startMins; m < 1440; m += stepMins) {
      const hhmm = minutesToHHMM(m);
      plans.push({
        reminder_type: 'salawat',
        slot_key: hhmm,
        scheduled_hhmm: hhmm,
        title: 'أكثروا من الصلاة على النبي ﷺ',
        body: SALAWAT_VARIANTS[slotIdx % SALAWAT_VARIANTS.length],
        target_url: '/?tab=home',
      });
      slotIdx += 1;
    }
  }

  if (prefs.istighfar_enabled) {
    const startMins = hhmmToMinutes(prefs.istighfar_start_time);
    const stepMins = Math.max(1, Math.min(12, prefs.istighfar_interval_hours)) * 60;
    let slotIdx = 0;
    for (let m = startMins; m < 1440; m += stepMins) {
      const hhmm = minutesToHHMM(m);
      plans.push({
        reminder_type: 'istighfar',
        slot_key: hhmm,
        scheduled_hhmm: hhmm,
        title: 'الاستغفار يفتح أبواب الرحمة',
        body: ISTIGHFAR_VARIANTS[slotIdx % ISTIGHFAR_VARIANTS.length],
        target_url: '/?tab=home',
      });
      slotIdx += 1;
    }
  }

  if (prefs.prayers_enabled && prayerTimes) {
    const prayerFlags: Array<{ key: IslamicPrayerSlotKey; enabled: boolean; hhmm: string }> = [
      { key: 'fajr', enabled: prefs.fajr_enabled, hhmm: prayerTimes.fajr },
      { key: 'dhuhr', enabled: prefs.dhuhr_enabled, hhmm: prayerTimes.dhuhr },
      { key: 'asr', enabled: prefs.asr_enabled, hhmm: prayerTimes.asr },
      { key: 'maghrib', enabled: prefs.maghrib_enabled, hhmm: prayerTimes.maghrib },
      { key: 'isha', enabled: prefs.isha_enabled, hhmm: prayerTimes.isha },
    ];

    for (const p of prayerFlags) {
      if (!p.enabled || !isValidHHMM(p.hhmm)) continue;
      const copy = PRAYER_MESSAGE_MAP[p.key];
      plans.push({
        reminder_type: 'five_prayers',
        slot_key: p.key,
        scheduled_hhmm: p.hhmm,
        title: `${copy.title} (${prefs.city_name.split('،')[0]})`,
        body: copy.body,
        target_url: '/?tab=home',
      });
    }
  }

  return plans.map((p) => ({
    id: crypto.randomUUID(),
    user_id: prefs.user_id,
    dedupe_key: `${prefs.user_id}:${p.reminder_type}:${localDate}:${p.slot_key}`,
    reminder_type: p.reminder_type,
    slot_key: p.slot_key,
    local_date: localDate,
    timezone: prefs.timezone,
    scheduled_hhmm: p.scheduled_hhmm,
    scheduled_at_utc: convertLocalDateAndHHMMToUtcIso(
      localDate,
      p.scheduled_hhmm,
      prefs.timezone
    ),
    title: p.title,
    body: p.body,
    target_url: p.target_url,
    status: 'pending',
    attempt_count: 0,
    last_error: null,
    sent_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  }));
}

export async function syncUserJobsForDate(params: {
  sb: SupabaseClient | null;
  prefs: IslamicReminderPreferencesRecord;
  localDate: string;
  prayerTimes: ResolvedDailyPrayerTimes | null;
  customStorePath?: string;
}): Promise<IslamicReminderJobRecord[]> {
  const { sb, prefs, localDate, prayerTimes, customStorePath } = params;
  const planned = buildPlannedSlotsForUserDate({ prefs, localDate, prayerTimes });
  const plannedKeys = new Set(planned.map((j) => j.dedupe_key));

  if (sb) {
    try {
      const { data: existingRows, error: fetchErr } = await sb
        .from('islamic_reminder_jobs')
        .select('*')
        .eq('user_id', prefs.user_id)
        .eq('local_date', localDate);

      if (!fetchErr) {
        const existing = (existingRows || []) as IslamicReminderJobRecord[];
        const byDedupe = new Map(existing.map((r) => [r.dedupe_key, r]));

        // Remove only UNSENT pending jobs that the user turned off or whose interval changed
        const obsoletePendingIds = existing
          .filter((r) => r.status === 'pending' && !plannedKeys.has(r.dedupe_key))
          .map((r) => r.id);

        if (obsoletePendingIds.length > 0) {
          await sb
            .from('islamic_reminder_jobs')
            .delete()
            .in('id', obsoletePendingIds)
            .eq('status', 'pending');
        }

        // Update pending jobs whose time/timezone/body changed, without touching sent/skipped
        for (const p of planned) {
          const prev = byDedupe.get(p.dedupe_key);
          if (
            prev &&
            prev.status === 'pending' &&
            (prev.scheduled_hhmm !== p.scheduled_hhmm ||
              prev.scheduled_at_utc !== p.scheduled_at_utc ||
              prev.timezone !== p.timezone ||
              prev.title !== p.title ||
              prev.body !== p.body)
          ) {
            await sb
              .from('islamic_reminder_jobs')
              .update({
                scheduled_hhmm: p.scheduled_hhmm,
                scheduled_at_utc: p.scheduled_at_utc,
                timezone: p.timezone,
                title: p.title,
                body: p.body,
              })
              .eq('id', prev.id)
              .eq('status', 'pending');
          }
        }

        // Insert missing jobs idempotently using unique dedupe_key
        const missing = planned.filter((p) => !byDedupe.has(p.dedupe_key));
        if (missing.length > 0) {
          await sb
            .from('islamic_reminder_jobs')
            .upsert(missing, { onConflict: 'dedupe_key', ignoreDuplicates: true });
        }

        const { data: finalRows } = await sb
          .from('islamic_reminder_jobs')
          .select('*')
          .eq('user_id', prefs.user_id)
          .eq('local_date', localDate)
          .order('scheduled_hhmm', { ascending: true });

        return (finalRows || []) as IslamicReminderJobRecord[];
      }
    } catch {
      // Fallback to local store below
    }
  }

  const store = readIslamicRemindersStore(customStorePath);
  const byDedupe = new Map(store.jobs.map((j) => [j.dedupe_key, j]));
  const plannedByDedupe = new Map(planned.map((j) => [j.dedupe_key, j]));

  const retained = store.jobs.filter((job) => {
    if (job.user_id !== prefs.user_id || job.local_date !== localDate) {
      return true;
    }
    if (job.status !== 'pending') {
      return true; // Never delete sent, processing, skipped, or failed history!
    }
    return plannedKeys.has(job.dedupe_key);
  });

  const updatedRetained = retained.map((job) => {
    if (
      job.user_id === prefs.user_id &&
      job.local_date === localDate &&
      job.status === 'pending'
    ) {
      const target = plannedByDedupe.get(job.dedupe_key);
      if (target) {
        return {
          ...job,
          scheduled_hhmm: target.scheduled_hhmm,
          scheduled_at_utc: target.scheduled_at_utc,
          timezone: target.timezone,
          title: target.title,
          body: target.body,
          updated_at: new Date().toISOString(),
        };
      }
    }
    return job;
  });

  const newJobs = planned.filter((p) => !byDedupe.has(p.dedupe_key));
  const mergedJobs = [...updatedRetained, ...newJobs].slice(-2000);
  writeIslamicRemindersStore({ ...store, jobs: mergedJobs }, customStorePath);

  return mergedJobs
    .filter((j) => j.user_id === prefs.user_id && j.local_date === localDate)
    .sort((a, b) => a.scheduled_hhmm.localeCompare(b.scheduled_hhmm));
}

export type PushSendFn = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  options?: { TTL?: number }
) => Promise<unknown>;

async function loadUserActiveSubscriptions(params: {
  sb: SupabaseClient | null;
  userId: string;
  getLocalPushStore?: () => PushStore;
}): Promise<StoredPushSubscription[]> {
  const { sb, userId, getLocalPushStore } = params;
  if (sb) {
    try {
      const { data, error } = await sb
        .from('push_subscriptions')
        .select('*')
        .eq('is_active', true)
        .or(`user_id.eq.${userId},user_identifier.eq.${userId}`);
      if (!error && Array.isArray(data)) {
        return data as StoredPushSubscription[];
      }
    } catch {
      // Fallback below
    }
  }
  if (getLocalPushStore) {
    return getLocalPushStore().subscriptions.filter(
      (s) =>
        s.is_active &&
        (s.user_id === userId || s.user_identifier === userId)
    );
  }
  return [];
}

async function cleanupExpiredPushEndpoints(params: {
  sb: SupabaseClient | null;
  endpoints: string[];
  getLocalPushStore?: () => PushStore;
  saveLocalPushStore?: (next: PushStore) => void;
}): Promise<void> {
  const { sb, endpoints, getLocalPushStore, saveLocalPushStore } = params;
  if (endpoints.length === 0) return;

  if (sb) {
    try {
      await sb
        .from('push_subscriptions')
        .update({ is_active: false })
        .in('endpoint', endpoints);
    } catch {
      // Non-fatal cleanup error
    }
  }

  if (getLocalPushStore && saveLocalPushStore) {
    const store = getLocalPushStore();
    if (store.subscriptions.some((s) => endpoints.includes(s.endpoint))) {
      saveLocalPushStore({
        ...store,
        subscriptions: store.subscriptions.map((s) =>
          endpoints.includes(s.endpoint)
            ? { ...s, is_active: false, updated_at: new Date().toISOString() }
            : s
        ),
      });
    }
  }
}

export async function dispatchPushPayloadToUserDevices(params: {
  sb: SupabaseClient | null;
  userId: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  reminderType: IslamicReminderCategory | 'test';
  targetSubscriptionsOverride?: StoredPushSubscription[];
  getLocalPushStore?: () => PushStore;
  saveLocalPushStore?: (next: PushStore) => void;
  sendNotificationImpl?: PushSendFn;
}): Promise<{
  devicesTargeted: number;
  devicesSent: number;
  devicesFailed: number;
  expiredCleaned: number;
  errorMessage: string | null;
}> {
  const {
    sb,
    userId,
    title,
    body,
    url,
    tag,
    reminderType,
    targetSubscriptionsOverride,
    getLocalPushStore,
    saveLocalPushStore,
    sendNotificationImpl,
  } = params;

  const subs = Array.isArray(targetSubscriptionsOverride)
    ? targetSubscriptionsOverride.filter((s) => s.is_active)
    : await loadUserActiveSubscriptions({ sb, userId, getLocalPushStore });

  if (subs.length === 0) {
    return {
      devicesTargeted: 0,
      devicesSent: 0,
      devicesFailed: 0,
      expiredCleaned: 0,
      errorMessage: 'لا توجد أجهزة مفعّلة لإشعارات Web Push لهذا المستخدم.',
    };
  }

  let sender: PushSendFn;
  if (sendNotificationImpl) {
    sender = sendNotificationImpl;
  } else {
    const vapid = getVapidConfig();
    if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
      throw new Error('مفاتيح VAPID غير مضبوطة على الخادم بعد.');
    }
    const webpush = await getWebPushClient();
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    sender = (sub, payload, options) => webpush.sendNotification(sub, payload, options);
  }

  const payload = JSON.stringify({
    title,
    body,
    url,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    reminderType: `islamic:${reminderType}`,
  });

  let devicesSent = 0;
  let devicesFailed = 0;
  const expiredEndpoints: string[] = [];
  const errors: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sender(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: 60 * 60 * 12 }
        );
        devicesSent += 1;
      } catch (err: unknown) {
        devicesFailed += 1;
        const statusCode =
          typeof err === 'object' &&
          err !== null &&
          'statusCode' in err &&
          typeof (err as { statusCode?: unknown }).statusCode === 'number'
            ? (err as { statusCode: number }).statusCode
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(sub.endpoint);
        } else {
          const msg = err instanceof Error ? err.message : 'Push delivery failed';
          if (errors.length < 3) errors.push(statusCode ? `HTTP ${statusCode}: ${msg}` : msg);
        }
      }
    })
  );

  if (expiredEndpoints.length > 0) {
    await cleanupExpiredPushEndpoints({
      sb,
      endpoints: expiredEndpoints,
      getLocalPushStore,
      saveLocalPushStore,
    });
  }

  return {
    devicesTargeted: subs.length,
    devicesSent,
    devicesFailed,
    expiredCleaned: expiredEndpoints.length,
    errorMessage:
      errors.length > 0
        ? errors.join(' | ').slice(0, 350)
        : expiredEndpoints.length > 0
        ? `تم تعطيل ${expiredEndpoints.length} اشتراك منتهي (404/410)`
        : null,
  };
}

export async function getIslamicReminderUserState(params: {
  sb: SupabaseClient | null;
  userId: string;
  hijriOffset?: number;
  customStorePath?: string;
  getLocalPushStore?: () => PushStore;
  prayerFetcher?: PrayerFetcherFn;
  now?: Date;
}) {
  const {
    sb,
    userId,
    hijriOffset = 0,
    customStorePath,
    getLocalPushStore,
    prayerFetcher,
    now = new Date(),
  } = params;

  const { preferences, source } = await getOrCreateUserIslamicPreferences({
    sb,
    userId,
    customStorePath,
  });

  const localClock = getLocalClockInTimezone(preferences.timezone, now);
  const prayerTimes = await resolveUserDailyPrayerTimes({
    sb,
    prefs: preferences,
    localDate: localClock.localDate,
    hijriOffset,
    customStorePath,
    prayerFetcher,
  });

  const todayJobs = await syncUserJobsForDate({
    sb,
    prefs: preferences,
    localDate: localClock.localDate,
    prayerTimes,
    customStorePath,
  });

  let recentLogs: IslamicReminderLogRecord[] = [];
  if (sb) {
    try {
      const { data, error } = await sb
        .from('islamic_reminder_logs')
        .select('*')
        .eq('user_id', userId)
        .order('sent_at', { ascending: false })
        .limit(25);
      if (!error && Array.isArray(data)) {
        recentLogs = data as IslamicReminderLogRecord[];
      }
    } catch {
      // Fallback below
    }
  }
  if (recentLogs.length === 0 && !sb) {
    recentLogs = readIslamicRemindersStore(customStorePath)
      .logs.filter((l) => l.user_id === userId)
      .sort((a, b) => b.sent_at.localeCompare(a.sent_at))
      .slice(0, 25);
  }

  const activeSubs = await loadUserActiveSubscriptions({
    sb,
    userId,
    getLocalPushStore,
  });

  return {
    preferences,
    prayerTimes,
    todayJobs,
    recentLogs,
    activeDevicesCount: activeSubs.length,
    localClock: {
      localDate: localClock.localDate,
      hhmm: localClock.hhmm,
    },
    source,
  };
}

export async function runIslamicRemindersScheduler(params: {
  sb: SupabaseClient | null;
  now?: Date;
  hijriOffset?: number;
  userIdFilter?: string;
  customStorePath?: string;
  getLocalPushStore?: () => PushStore;
  saveLocalPushStore?: (next: PushStore) => void;
  prayerFetcher?: PrayerFetcherFn;
  sendNotificationImpl?: PushSendFn;
}): Promise<{
  checkedAt: string;
  usersProcessed: number;
  dispatched: Array<{
    userId: string;
    dedupeKey: string;
    reminderType: IslamicReminderCategory;
    slotKey: string;
    devicesTargeted: number;
    devicesSent: number;
    devicesFailed: number;
    expiredCleaned: number;
  }>;
  skipped: Array<{
    userId: string;
    dedupeKey: string;
    reason: 'already_logged' | 'missed_window' | 'not_due_yet' | 'lock_conflict';
  }>;
  errors: Array<{ userId: string; reason: string }>;
}> {
  const {
    sb,
    now = new Date(),
    hijriOffset = 0,
    userIdFilter,
    customStorePath,
    getLocalPushStore,
    saveLocalPushStore,
    prayerFetcher,
    sendNotificationImpl,
  } = params;

  const nowMs = now.getTime();
  const dispatched: Array<{
    userId: string;
    dedupeKey: string;
    reminderType: IslamicReminderCategory;
    slotKey: string;
    devicesTargeted: number;
    devicesSent: number;
    devicesFailed: number;
    expiredCleaned: number;
  }> = [];
  const skipped: Array<{
    userId: string;
    dedupeKey: string;
    reason: 'already_logged' | 'missed_window' | 'not_due_yet' | 'lock_conflict';
  }> = [];
  const errors: Array<{ userId: string; reason: string }> = [];

  // 1) Load enabled user preference records
  let allPrefs: IslamicReminderPreferencesRecord[] = [];
  if (sb) {
    try {
      let query = sb
        .from('islamic_reminder_preferences')
        .select('*')
        .eq('master_enabled', true);
      if (userIdFilter) query = query.eq('user_id', userIdFilter);
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        allPrefs = data.map((row) =>
          buildDefaultIslamicReminderPreferences(
            String((row as IslamicReminderPreferencesRecord).user_id),
            row as Partial<IslamicReminderPreferencesRecord>
          )
        );
      }
    } catch {
      // Fallback below
    }
  }

  if (allPrefs.length === 0 && !sb) {
    const store = readIslamicRemindersStore(customStorePath);
    allPrefs = Object.values(store.preferences)
      .filter(
        (p) =>
          p.master_enabled &&
          (!userIdFilter || p.user_id === userIdFilter)
      )
      .map((p) => buildDefaultIslamicReminderPreferences(p.user_id, p));
  }

  // 2) For each enabled user, resolve today's slots in their own timezone and evaluate due jobs
  for (const prefs of allPrefs) {
    try {
      const localClock = getLocalClockInTimezone(prefs.timezone, now);
      const prayerTimes = await resolveUserDailyPrayerTimes({
        sb,
        prefs,
        localDate: localClock.localDate,
        hijriOffset,
        customStorePath,
        prayerFetcher,
      });

      const jobs = await syncUserJobsForDate({
        sb,
        prefs,
        localDate: localClock.localDate,
        prayerTimes,
        customStorePath,
      });

      const pendingJobs = jobs.filter((j) => j.status === 'pending');
      for (const job of pendingJobs) {
        const scheduledMs = new Date(job.scheduled_at_utc).getTime();
        if (scheduledMs > nowMs) {
          skipped.push({
            userId: prefs.user_id,
            dedupeKey: job.dedupe_key,
            reason: 'not_due_yet',
          });
          continue;
        }

        const lateMs = nowMs - scheduledMs;
        if (lateMs > LATE_WINDOW_MINUTES * 60_000) {
          if (sb) {
            await sb
              .from('islamic_reminder_jobs')
              .update({ status: 'skipped', last_error: 'missed_window' })
              .eq('id', job.id)
              .eq('status', 'pending');
          } else {
            const st = readIslamicRemindersStore(customStorePath);
            writeIslamicRemindersStore(
              {
                ...st,
                jobs: st.jobs.map((j) =>
                  j.id === job.id && j.status === 'pending'
                    ? {
                        ...j,
                        status: 'skipped',
                        last_error: 'missed_window',
                        updated_at: now.toISOString(),
                      }
                    : j
                ),
              },
              customStorePath
            );
          }
          skipped.push({
            userId: prefs.user_id,
            dedupeKey: job.dedupe_key,
            reason: 'missed_window',
          });
          continue;
        }

        // Deduplication gate + atomic claim
        if (sb) {
          const { data: existingLog } = await sb
            .from('islamic_reminder_logs')
            .select('id')
            .eq('dedupe_key', job.dedupe_key)
            .maybeSingle();

          if (existingLog) {
            await sb
              .from('islamic_reminder_jobs')
              .update({ status: 'sent' })
              .eq('id', job.id);
            skipped.push({
              userId: prefs.user_id,
              dedupeKey: job.dedupe_key,
              reason: 'already_logged',
            });
            continue;
          }

          const { data: claimed } = await sb
            .from('islamic_reminder_jobs')
            .update({
              status: 'processing',
              attempt_count: job.attempt_count + 1,
            })
            .eq('id', job.id)
            .eq('status', 'pending')
            .select('id')
            .maybeSingle();

          if (!claimed) {
            skipped.push({
              userId: prefs.user_id,
              dedupeKey: job.dedupe_key,
              reason: 'lock_conflict',
            });
            continue;
          }
        } else {
          const st = readIslamicRemindersStore(customStorePath);
          if (st.logs.some((l) => l.dedupe_key === job.dedupe_key)) {
            writeIslamicRemindersStore(
              {
                ...st,
                jobs: st.jobs.map((j) =>
                  j.id === job.id
                    ? { ...j, status: 'sent', updated_at: now.toISOString() }
                    : j
                ),
              },
              customStorePath
            );
            skipped.push({
              userId: prefs.user_id,
              dedupeKey: job.dedupe_key,
              reason: 'already_logged',
            });
            continue;
          }

          let locked = false;
          const nextJobs = st.jobs.map((j) => {
            if (j.id === job.id && j.status === 'pending') {
              locked = true;
              return {
                ...j,
                status: 'processing' as const,
                attempt_count: j.attempt_count + 1,
                updated_at: now.toISOString(),
              };
            }
            return j;
          });
          if (!locked) {
            skipped.push({
              userId: prefs.user_id,
              dedupeKey: job.dedupe_key,
              reason: 'lock_conflict',
            });
            continue;
          }
          writeIslamicRemindersStore({ ...st, jobs: nextJobs }, customStorePath);
        }

        // Dispatch Web Push to all active devices of THIS user only
        const delivery = await dispatchPushPayloadToUserDevices({
          sb,
          userId: prefs.user_id,
          title: job.title,
          body: job.body,
          url: job.target_url,
          tag: `zad-islamic-${job.reminder_type}-${job.slot_key}-${job.local_date}`,
          reminderType: job.reminder_type,
          getLocalPushStore,
          saveLocalPushStore,
          sendNotificationImpl,
        });

        const logStatus: IslamicReminderLogRecord['status'] =
          delivery.devicesTargeted === 0
            ? 'no_devices'
            : delivery.devicesSent > 0 && delivery.devicesFailed === 0
            ? 'sent'
            : delivery.devicesSent > 0
            ? 'partial'
            : 'failed';

        const logRecord: IslamicReminderLogRecord = {
          id: crypto.randomUUID(),
          user_id: prefs.user_id,
          job_id: job.id,
          dedupe_key: job.dedupe_key,
          reminder_type: job.reminder_type,
          slot_key: job.slot_key,
          local_date: job.local_date,
          timezone: job.timezone,
          scheduled_hhmm: job.scheduled_hhmm,
          title: job.title,
          body: job.body,
          target_url: job.target_url,
          devices_targeted: delivery.devicesTargeted,
          devices_sent: delivery.devicesSent,
          devices_failed: delivery.devicesFailed,
          expired_cleaned: delivery.expiredCleaned,
          status: logStatus,
          error_message: delivery.errorMessage,
          sent_at: now.toISOString(),
        };

        if (sb) {
          await sb
            .from('islamic_reminder_logs')
            .upsert(logRecord, { onConflict: 'dedupe_key', ignoreDuplicates: true });

          await sb
            .from('islamic_reminder_jobs')
            .update({
              status: 'sent',
              sent_at: now.toISOString(),
              last_error: delivery.errorMessage,
            })
            .eq('id', job.id);
        } else {
          const st = readIslamicRemindersStore(customStorePath);
          const alreadyLogged = st.logs.some(
            (l) => l.dedupe_key === logRecord.dedupe_key
          );
          writeIslamicRemindersStore(
            {
              ...st,
              logs: alreadyLogged
                ? st.logs
                : [logRecord, ...st.logs].slice(0, 1000),
              jobs: st.jobs.map((j) =>
                j.id === job.id
                  ? {
                      ...j,
                      status: 'sent',
                      sent_at: now.toISOString(),
                      last_error: delivery.errorMessage,
                      updated_at: now.toISOString(),
                    }
                  : j
              ),
            },
            customStorePath
          );
        }

        dispatched.push({
          userId: prefs.user_id,
          dedupeKey: job.dedupe_key,
          reminderType: job.reminder_type,
          slotKey: job.slot_key,
          devicesTargeted: delivery.devicesTargeted,
          devicesSent: delivery.devicesSent,
          devicesFailed: delivery.devicesFailed,
          expiredCleaned: delivery.expiredCleaned,
        });
      }
    } catch (err: unknown) {
      errors.push({
        userId: prefs.user_id,
        reason: err instanceof Error ? err.message : 'scheduler_error',
      });
    }
  }

  return {
    checkedAt: now.toISOString(),
    usersProcessed: allPrefs.length,
    dispatched,
    skipped,
    errors,
  };
}

export async function sendTestIslamicReminderForUser(params: {
  sb: SupabaseClient | null;
  userId: string;
  endpoint?: string | null;
  customStorePath?: string;
  getLocalPushStore?: () => PushStore;
  saveLocalPushStore?: (next: PushStore) => void;
  sendNotificationImpl?: PushSendFn;
}): Promise<{
  ok: boolean;
  devicesTargeted: number;
  devicesSent: number;
  devicesFailed: number;
  expiredCleaned: number;
  errorMessage: string | null;
  log: IslamicReminderLogRecord;
}> {
  const {
    sb,
    userId,
    endpoint,
    customStorePath,
    getLocalPushStore,
    saveLocalPushStore,
    sendNotificationImpl,
  } = params;

  const { preferences } = await getOrCreateUserIslamicPreferences({
    sb,
    userId,
    customStorePath,
  });

  const now = new Date();
  const localClock = getLocalClockInTimezone(preferences.timezone, now);

  let targetSubs = await loadUserActiveSubscriptions({
    sb,
    userId,
    getLocalPushStore,
  });
  if (endpoint) {
    const matched = targetSubs.filter((s) => s.endpoint === endpoint);
    if (matched.length > 0) targetSubs = matched;
  }

  const title = 'اختبار التذكيرات الإسلامية — زاد المسلم';
  const body =
    'سبحان الله وبحمده، سبحان الله العظيم — نظام التذكيرات الإسلامية التلقائية يعمل بنجاح على جهازك.';

  const delivery = await dispatchPushPayloadToUserDevices({
    sb,
    userId,
    title,
    body,
    url: '/?tab=islamic-reminders',
    tag: `zad-islamic-test-${Date.now()}`,
    reminderType: 'test',
    targetSubscriptionsOverride: targetSubs,
    getLocalPushStore,
    saveLocalPushStore,
    sendNotificationImpl,
  });

  const logStatus: IslamicReminderLogRecord['status'] =
    delivery.devicesTargeted === 0
      ? 'no_devices'
      : delivery.devicesSent > 0 && delivery.devicesFailed === 0
      ? 'sent'
      : delivery.devicesSent > 0
      ? 'partial'
      : 'failed';

  const testLog: IslamicReminderLogRecord = {
    id: crypto.randomUUID(),
    user_id: userId,
    job_id: null,
    dedupe_key: `${userId}:test:${localClock.localDate}:${now.getTime()}`,
    reminder_type: 'test',
    slot_key: `test-${now.getTime()}`,
    local_date: localClock.localDate,
    timezone: preferences.timezone,
    scheduled_hhmm: localClock.hhmm,
    title,
    body,
    target_url: '/?tab=islamic-reminders',
    devices_targeted: delivery.devicesTargeted,
    devices_sent: delivery.devicesSent,
    devices_failed: delivery.devicesFailed,
    expired_cleaned: delivery.expiredCleaned,
    status: logStatus,
    error_message: delivery.errorMessage,
    sent_at: now.toISOString(),
  };

  if (sb) {
    try {
      await sb.from('islamic_reminder_logs').insert(testLog);
    } catch {
      // Non-fatal
    }
  } else {
    const st = readIslamicRemindersStore(customStorePath);
    writeIslamicRemindersStore(
      { ...st, logs: [testLog, ...st.logs].slice(0, 1000) },
      customStorePath
    );
  }

  return {
    ok: delivery.devicesSent > 0,
    ...delivery,
    log: testLog,
  };
}
