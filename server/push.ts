import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type * as WebPushTypes from 'web-push';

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

export type DailyReminderType =
  | 'adhkar_morning_evening'
  | 'adhkar_evening'
  | 'quran_verse'
  | 'worship_daily'
  | 'sahih_hadith'
  | 'salawat'
  | 'istighfar'
  | 'prayers_fajr';

export interface PushPreferences {
  dailyReminders: boolean;
  adhkar: boolean;
  quranAndHadith: boolean;
  salawatAndIstighfar: boolean;
  prayers: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  dailyReminders: true,
  adhkar: true,
  quranAndHadith: true,
  salawatAndIstighfar: true,
  prayers: true,
};

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_id?: string | null;
  user_identifier: string | null;
  device_label: string | null;
  user_agent: string | null;
  timezone?: string | null;
  prayer_lat?: number | null;
  prayer_lon?: number | null;
  prayer_city_key?: string | null;
  last_sent_map?: Record<string, string> | null;
  is_active: boolean;
  preferences: PushPreferences;
  created_at: string;
  updated_at: string;
}

export interface StoredPushLog {
  id: string;
  title: string;
  body: string;
  image_url?: string | null;
  target_url: string;
  reminder_type: string;
  total_subscribers: number;
  sent_count: number;
  failed_count: number;
  status: string;
  error_summary: string | null;
  created_at: string;
}

export interface StoredDailyReminder {
  id: string;
  reminder_key: DailyReminderType;
  reminder_type: string;
  title: string;
  message: string;
  target_url: string;
  send_time: string;
  timezone: string;
  is_enabled: boolean;
  last_sent_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface StoredScheduledPushNotification {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  target_url: string;
  scheduled_for: string;
  timezone: string;
  also_save_in_app: boolean;
  status: 'pending' | 'processing' | 'sent' | 'cancelled' | 'failed';
  error_message: string | null;
  sent_log_id: string | null;
  sent_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PushStore {
  subscriptions: StoredPushSubscription[];
  logs: StoredPushLog[];
  reminders: StoredDailyReminder[];
  scheduled?: StoredScheduledPushNotification[];
}

export const DEFAULT_DAILY_REMINDERS: StoredDailyReminder[] = [
  {
    id: 'rem-adhkar',
    reminder_key: 'adhkar_morning_evening',
    reminder_type: 'أذكار الصباح',
    title: 'حصّن يومك بأذكار الصباح',
    message:
      'لا تنسَ قراءة أذكار الصباح، فهي حِصن المسلم وسبب للسكينة والبركة طوال اليوم.',
    target_url: '/?tab=library&category=أذكار',
    send_time: '06:30',
    timezone: 'Africa/Cairo',
    is_enabled: true,
    last_sent_date: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'rem-adhkar-evening',
    reminder_key: 'adhkar_evening',
    reminder_type: 'أذكار المساء',
    title: 'وقت أذكار المساء — حصّن نفسك',
    message:
      'أمسينا وأمسى الملك لله والحمد لله — لا تنسَ قراءة أذكار المساء للسكينة والحفظ.',
    target_url: '/?tab=library&category=أذكار',
    send_time: '17:30',
    timezone: 'Africa/Cairo',
    is_enabled: true,
    last_sent_date: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'rem-quran',
    reminder_key: 'quran_verse',
    reminder_type: 'آية قرآنية وتدبر',
    title: 'تذكير بقراءة وردك من القرآن الكريم',
    message:
      '﴿ أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ ﴾ — خصّص دقائق من يومك لتلاوة وردك من كتاب الله.',
    target_url: '/?tab=quran',
    send_time: '09:00',
    timezone: 'Africa/Cairo',
    is_enabled: true,
    last_sent_date: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'rem-worship',
    reminder_key: 'worship_daily',
    reminder_type: 'تذكير يومي بالعبادات',
    title: 'تذكير يومي بالطاعات والعبادات',
    message:
      'جدّد نيتك اليوم في قراءة وردك من القرآن، والصدقة، وذكر الله، والمحافظة على السنن الرواتب.',
    target_url: '/?tab=home',
    send_time: '11:00',
    timezone: 'Africa/Cairo',
    is_enabled: true,
    last_sent_date: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'rem-hadith',
    reminder_key: 'sahih_hadith',
    reminder_type: 'حديث نبوي صحيح',
    title: 'هدي نبوي صحيح',
    message:
      'قال رسول الله ﷺ: «أَحَبُّ الأَعْمَالِ إِلَى اللَّهِ تَعَالَى أَدْوَمُهَا وَإِنْ قَلَّ» — متفق عليه.',
    target_url: '/?tab=library&category=أحاديث',
    send_time: '13:00',
    timezone: 'Africa/Cairo',
    is_enabled: true,
    last_sent_date: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'rem-salawat',
    reminder_key: 'salawat',
    reminder_type: 'الصلاة على النبي ﷺ',
    title: 'أكثروا من الصلاة على النبي ﷺ',
    message: 'اللهم صلِّ وسلم وبارك على نبينا محمد وعلى آله وصحبه أجمعين.',
    target_url: '/?tab=home',
    send_time: '16:00',
    timezone: 'Africa/Cairo',
    is_enabled: true,
    last_sent_date: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'rem-istighfar',
    reminder_key: 'istighfar',
    reminder_type: 'الاستغفار',
    title: 'وقت الاستغفار والإنابة',
    message:
      'أستغفر الله العظيم الذي لا إله إلا هو الحي القيوم وأتوب إليه — فالزم الاستغفار يفتح الله لك أبواب الفرج.',
    target_url: '/?tab=home',
    send_time: '20:00',
    timezone: 'Africa/Cairo',
    is_enabled: true,
    last_sent_date: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'rem-prayers',
    reminder_key: 'prayers_fajr',
    reminder_type: 'تذكير بصلاة الفجر والصلوات الخمس',
    title: 'الصلاة عماد الدين — حافظ على الفجر والصلوات الخمس',
    message:
      'بادر إلى تلبية نداء الله في وقته، واحرص على صلاة الفجر والصلوات الخمس بخشوع وطمأنينة.',
    target_url: '/?tab=library&category=أدعية',
    send_time: '04:45',
    timezone: 'Africa/Cairo',
    is_enabled: true,
    last_sent_date: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

function cleanEnvValue(raw?: string): string {
  return (raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
}

function decodeBase64Url(input: string): Buffer | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  try {
    const padLen = (4 - (input.length % 4)) % 4;
    const base64 = (input + '='.repeat(padLen))
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    return Buffer.from(base64, 'base64');
  } catch {
    return null;
  }
}

function doVapidKeysMatch(publicKey: string, privateKey: string): boolean {
  const pubBuf = decodeBase64Url(publicKey);
  const privBuf = decodeBase64Url(privateKey);
  if (!pubBuf || !privBuf || pubBuf.length !== 65 || privBuf.length !== 32) {
    return false;
  }
  try {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(privBuf);
    const derived = ecdh.getPublicKey(null, 'uncompressed');
    return (
      derived.length === pubBuf.length && crypto.timingSafeEqual(derived, pubBuf)
    );
  } catch {
    return false;
  }
}

interface StoredVapidKeys {
  publicKey: string;
  privateKey: string;
  createdAt: string;
}

let cachedAutoVapidKeys: StoredVapidKeys | null = null;

function resolveVapidStoreCandidates(): string[] {
  return [
    path.resolve(process.cwd(), 'data', 'vapid-keys.json'),
    path.join('/tmp', 'zad_vapid-keys.json'),
  ];
}

function readPersistedVapidKeys(): StoredVapidKeys | null {
  if (
    cachedAutoVapidKeys &&
    doVapidKeysMatch(
      cachedAutoVapidKeys.publicKey,
      cachedAutoVapidKeys.privateKey
    )
  ) {
    return cachedAutoVapidKeys;
  }

  for (const candidate of resolveVapidStoreCandidates()) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const parsed = JSON.parse(
        fs.readFileSync(candidate, 'utf8')
      ) as Partial<StoredVapidKeys>;
      const pub = cleanEnvValue(parsed.publicKey);
      const priv = cleanEnvValue(parsed.privateKey);
      if (pub && priv && doVapidKeysMatch(pub, priv)) {
        cachedAutoVapidKeys = {
          publicKey: pub,
          privateKey: priv,
          createdAt:
            typeof parsed.createdAt === 'string'
              ? parsed.createdAt
              : new Date().toISOString(),
        };
        return cachedAutoVapidKeys;
      }
    } catch {
      // Try next storage location
    }
  }
  return null;
}

function persistVapidKeys(keys: StoredVapidKeys): void {
  cachedAutoVapidKeys = keys;
  const serialized = JSON.stringify(keys, null, 2);
  for (const candidate of resolveVapidStoreCandidates()) {
    try {
      const dir = path.dirname(candidate);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(candidate, serialized, 'utf8');
      return;
    } catch {
      // Fall back to /tmp candidate if primary workspace path is read-only
    }
  }
}

function generateAndPersistVapidKeys(): StoredVapidKeys {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const publicKey = ecdh
    .getPublicKey(null, 'uncompressed')
    .toString('base64url');
  const privateKey = ecdh.getPrivateKey().toString('base64url');
  const generated: StoredVapidKeys = {
    publicKey,
    privateKey,
    createdAt: new Date().toISOString(),
  };
  persistVapidKeys(generated);
  return generated;
}

function normalizeVapidSubject(rawSubject: string): string {
  if (rawSubject && !rawSubject.includes('example.com')) {
    if (/^(mailto:|https?:\/\/)/i.test(rawSubject)) {
      return rawSubject;
    }
    if (rawSubject.includes('@')) {
      return `mailto:${rawSubject}`;
    }
  }
  return 'mailto:admin@zadalmuslim.app';
}

export function getVapidConfig(): {
  configured: boolean;
  publicKey: string | null;
  privateKey: string | null;
  subject: string;
  reason?: 'missing' | 'mismatch' | 'vite_mismatch';
  source?: 'env' | 'runtime';
} {
  const serverPublicKey = cleanEnvValue(process.env.VAPID_PUBLIC_KEY);
  const vitePublicKey = cleanEnvValue(process.env.VITE_VAPID_PUBLIC_KEY);
  const envPublicKey = serverPublicKey || vitePublicKey;
  const envPrivateKey = cleanEnvValue(process.env.VAPID_PRIVATE_KEY);
  const subject = normalizeVapidSubject(
    cleanEnvValue(process.env.VAPID_SUBJECT)
  );

  const envHasPlaceholders =
    !envPublicKey ||
    !envPrivateKey ||
    envPublicKey.includes('YOUR_VAPID') ||
    envPrivateKey.includes('YOUR_VAPID');

  if (!envHasPlaceholders && doVapidKeysMatch(envPublicKey, envPrivateKey)) {
    return {
      configured: true,
      publicKey: envPublicKey,
      privateKey: envPrivateKey,
      subject,
      source: 'env',
    };
  }

  // Auto-provision or load persisted runtime ECDSA P-256 keys when env vars are missing/incomplete
  const persisted = readPersistedVapidKeys() || generateAndPersistVapidKeys();
  return {
    configured: true,
    publicKey: persisted.publicKey,
    privateKey: persisted.privateKey,
    subject,
    source: 'runtime',
  };
}

export function normalizePreferences(raw: unknown): PushPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PUSH_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    dailyReminders:
      typeof obj.dailyReminders === 'boolean' ? obj.dailyReminders : true,
    adhkar: typeof obj.adhkar === 'boolean' ? obj.adhkar : true,
    quranAndHadith:
      typeof obj.quranAndHadith === 'boolean' ? obj.quranAndHadith : true,
    salawatAndIstighfar:
      typeof obj.salawatAndIstighfar === 'boolean'
        ? obj.salawatAndIstighfar
        : true,
    prayers: typeof obj.prayers === 'boolean' ? obj.prayers : true,
  };
}

export function normalizeTimezone(raw: unknown): string {
  const candidate = typeof raw === 'string' ? raw.trim().slice(0, 80) : '';
  if (!candidate) return 'Africa/Cairo';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(
      new Date()
    );
    return candidate;
  } catch {
    return 'Africa/Cairo';
  }
}

export function sanitizeTargetUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed) return '/';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 400);
  }
  const appOrigin = (() => {
    const rawAppUrl = (process.env.APP_URL || '').trim();
    if (!rawAppUrl) return null;
    try {
      return new URL(rawAppUrl).origin;
    } catch {
      return null;
    }
  })();
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      appOrigin &&
      parsed.origin === appOrigin
    ) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`.slice(0, 400) || '/';
    }
  } catch {
    return '/';
  }
  return '/';
}

function isDisallowedPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '::1' ||
    h === '0.0.0.0'
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function sanitizeImageUrl(raw: unknown): {
  valid: boolean;
  url: string | null;
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return { valid: true, url: null };
  }
  if (typeof raw !== 'string') {
    return { valid: false, url: null, error: 'رابط الصورة غير صالح.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, url: null };
  }
  if (trimmed.length > 500) {
    return {
      valid: false,
      url: null,
      error: 'رابط الصورة طويل جداً (الحد الأقصى 500 حرف).',
    };
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..')) {
      return { valid: false, url: null, error: 'مسار الصورة المحلي غير آمن.' };
    }
    return { valid: true, url: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        url: null,
        error: 'يجب أن يبدأ رابط الصورة الخارجية بـ https:// لضمان عملها على جميع الأجهزة.',
      };
    }
    if (parsed.username || parsed.password || isDisallowedPrivateHost(parsed.hostname)) {
      return {
        valid: false,
        url: null,
        error: 'نطاق رابط الصورة غير مسموح به.',
      };
    }
    return { valid: true, url: parsed.href };
  } catch {
    return {
      valid: false,
      url: null,
      error: 'صيغة رابط الصورة غير صحيحة.',
    };
  }
}

export function isValidPushEndpoint(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1500) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      !isDisallowedPrivateHost(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export function subscriptionMatchesReminder(
  prefs: PushPreferences | undefined | null,
  reminderKey: DailyReminderType | 'instant' | 'test' | 'scheduled'
): boolean {
  if (
    reminderKey === 'instant' ||
    reminderKey === 'test' ||
    reminderKey === 'scheduled'
  ) {
    return true;
  }
  const p = prefs || DEFAULT_PUSH_PREFERENCES;
  if (!p.dailyReminders) return false;
  switch (reminderKey) {
    case 'adhkar_morning_evening':
    case 'adhkar_evening':
      return p.adhkar;
    case 'quran_verse':
    case 'sahih_hadith':
      return p.quranAndHadith;
    case 'salawat':
    case 'istighfar':
      return p.salawatAndIstighfar;
    case 'prayers_fajr':
      return p.prayers;
    case 'worship_daily':
      return p.dailyReminders;
    default:
      return true;
  }
}

export function getDateAndTimeInTimezone(timezone: string): {
  dateStr: string;
  timeStr: string;
  minutesSinceMidnight: number;
} {
  const tz = normalizeTimezone(timezone);
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const getPart = (type: string) =>
    parts.find((p) => p.type === type)?.value || '00';
  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const hourNum = Number(getPart('hour')) % 24;
  const minuteNum = Number(getPart('minute'));
  const hh = String(hourNum).padStart(2, '0');
  const mm = String(minuteNum).padStart(2, '0');

  return {
    dateStr: `${year}-${month}-${day}`,
    timeStr: `${hh}:${mm}`,
    minutesSinceMidnight: hourNum * 60 + minuteNum,
  };
}

export function parseScheduledDateTime(
  rawScheduledFor: unknown,
  timezoneInput: unknown
): {
  valid: boolean;
  isoUtc?: string;
  timezone: string;
  error?: string;
} {
  const timezone = normalizeTimezone(timezoneInput);
  if (typeof rawScheduledFor !== 'string' || !rawScheduledFor.trim()) {
    return {
      valid: false,
      timezone,
      error: 'يرجى تحديد تاريخ ووقت جدولة الإشعار.',
    };
  }
  const raw = rawScheduledFor.trim();

  // Explicit timezone offset / UTC ISO string
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)) {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) {
      return { valid: false, timezone, error: 'تاريخ الجدولة غير صالح.' };
    }
    return { valid: true, isoUtc: d.toISOString(), timezone };
  }

  // Local datetime string "YYYY-MM-DDTHH:mm(:ss)?" interpreted in chosen IANA timezone
  const m =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (!m) {
    return {
      valid: false,
      timezone,
      error: 'صيغة تاريخ ووقت الجدولة غير صحيحة.',
    };
  }

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6] || '0');

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return { valid: false, timezone, error: 'قيم التاريخ أو الوقت غير صالحة.' };
  }

  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, second);
  let candidateMs = targetWallMs;

  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  // Two-pass convergence accurately resolves DST / offset transitions
  for (let i = 0; i < 2; i += 1) {
    const parts = fmt.formatToParts(new Date(candidateMs));
    const getNum = (t: string) =>
      Number(parts.find((p) => p.type === t)?.value || 0);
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

  const resolved = new Date(candidateMs);
  if (Number.isNaN(resolved.getTime())) {
    return { valid: false, timezone, error: 'تعذر تحويل موعد الجدولة.' };
  }
  return { valid: true, isoUtc: resolved.toISOString(), timezone };
}

export function parseTimeToMinutes(timeStr: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '').trim());
  if (!match) return 6 * 60;
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return h * 60 + m;
}

export interface DispatchPushResult {
  totalSubscribers: number;
  sentCount: number;
  failedCount: number;
  expiredCleaned: number;
  log: StoredPushLog;
}

export async function dispatchWebPushNotifications(params: {
  sb: SupabaseClient | null;
  getLocalStore: () => PushStore;
  saveLocalStore: (next: PushStore) => void;
  title: string;
  body: string;
  url: string;
  imageUrl?: string | null;
  reminderKey: DailyReminderType | 'instant' | 'test' | 'scheduled';
  reminderTypeLabel: string;
  targetSubscriptions?: StoredPushSubscription[];
  excludeUserIds?: Set<string> | null;
  alsoSaveInAppNotice?: boolean;
  onSaveLocalNotice?: (title: string, body: string) => void;
}): Promise<DispatchPushResult> {
  const {
    sb,
    getLocalStore,
    saveLocalStore,
    title,
    body,
    url,
    imageUrl = null,
    reminderKey,
    reminderTypeLabel,
    targetSubscriptions,
    excludeUserIds = null,
    alsoSaveInAppNotice,
    onSaveLocalNotice,
  } = params;

  const vapid = getVapidConfig();
  if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
    throw new Error(
      vapid.reason === 'mismatch'
        ? 'مفتاح VAPID العام لا يطابق المفتاح الخاص على الخادم.'
        : vapid.reason === 'vite_mismatch'
        ? 'قيمة VITE_VAPID_PUBLIC_KEY لا تطابق VAPID_PUBLIC_KEY.'
        : 'مفاتيح VAPID غير مضبوطة على الخادم. يرجى إضافة VAPID_PUBLIC_KEY و VAPID_PRIVATE_KEY في متغيرات البيئة.'
    );
  }

  const webpush = await getWebPushClient();
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  let activeSubs: StoredPushSubscription[] = [];
  let useSupabasePush = Boolean(sb);

  if (Array.isArray(targetSubscriptions)) {
    activeSubs = targetSubscriptions.map((s) => ({
      ...s,
      preferences: normalizePreferences(s.preferences),
    }));
  } else {
    if (sb) {
      try {
        const { data, error } = await sb
          .from('push_subscriptions')
          .select('*')
          .eq('is_active', true);
        if (error) {
          useSupabasePush = false;
        } else {
          activeSubs = ((data || []) as StoredPushSubscription[]).map((s) => ({
            ...s,
            preferences: normalizePreferences(s.preferences),
          }));
        }
      } catch {
        useSupabasePush = false;
      }
    }

    if (!useSupabasePush) {
      const store = getLocalStore();
      activeSubs = store.subscriptions.filter((s) => s.is_active);
    }
  }

  const isAutomatedReminder =
    reminderKey !== 'instant' &&
    reminderKey !== 'test' &&
    reminderKey !== 'scheduled';

  const eligibleSubs = activeSubs.filter((sub) => {
    if (!subscriptionMatchesReminder(sub.preferences, reminderKey)) {
      return false;
    }
    if (isAutomatedReminder && excludeUserIds && excludeUserIds.size > 0) {
      const uid = typeof sub.user_id === 'string' ? sub.user_id.trim() : '';
      const uidAlt =
        typeof sub.user_identifier === 'string' ? sub.user_identifier.trim() : '';
      if ((uid && excludeUserIds.has(uid)) || (uidAlt && excludeUserIds.has(uidAlt))) {
        return false;
      }
    }
    return true;
  });

  const payloadObj: Record<string, unknown> = {
    title,
    body,
    url,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `zad-${reminderKey}-${Date.now()}`,
    reminderType: reminderTypeLabel,
  };
  if (imageUrl) {
    payloadObj.image = imageUrl;
  }
  const payload = JSON.stringify(payloadObj);

  let sentCount = 0;
  let failedCount = 0;
  const expiredEndpoints: string[] = [];
  const errorMessages: string[] = [];

  const BATCH_SIZE = 20;
  for (let i = 0; i < eligibleSubs.length; i += BATCH_SIZE) {
    const batch = eligibleSubs.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            payload,
            { TTL: 60 * 60 * 12 }
          );
          sentCount += 1;
        } catch (err: unknown) {
          failedCount += 1;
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
            const rawMsg =
              err instanceof Error ? err.message : 'Push delivery error';
            const formatted = statusCode
              ? `HTTP ${statusCode}: ${rawMsg}`
              : rawMsg;
            if (errorMessages.length < 3) errorMessages.push(formatted);
          }
        }
      })
    );
  }

  // Delete expired/gone (404/410) subscriptions automatically so DB stays clean
  if (expiredEndpoints.length > 0) {
    if (useSupabasePush && sb) {
      try {
        await sb
          .from('push_subscriptions')
          .delete()
          .in('endpoint', expiredEndpoints);
      } catch {
        // Ignore cleanup failure
      }
    }
    const store = getLocalStore();
    if (store.subscriptions.some((s) => expiredEndpoints.includes(s.endpoint))) {
      saveLocalStore({
        ...store,
        subscriptions: store.subscriptions.filter(
          (s) => !expiredEndpoints.includes(s.endpoint)
        ),
      });
    }
  }

  const status =
    eligibleSubs.length === 0
      ? 'no_subscribers'
      : failedCount === 0
      ? 'completed'
      : sentCount > 0
      ? 'partial'
      : 'failed';

  const errorSummary =
    errorMessages.length > 0
      ? errorMessages.join(' | ').slice(0, 400)
      : expiredEndpoints.length > 0
      ? `تم حذف ${expiredEndpoints.length} اشتراك منتهي الصلاحية (404/410)`
      : null;

  const logEntry: StoredPushLog = {
    id: crypto.randomUUID(),
    title,
    body,
    image_url: imageUrl,
    target_url: url,
    reminder_type: reminderTypeLabel,
    total_subscribers: eligibleSubs.length,
    sent_count: sentCount,
    failed_count: failedCount,
    status,
    error_summary: errorSummary,
    created_at: new Date().toISOString(),
  };

  if (useSupabasePush && sb) {
    let insertedLog: StoredPushLog | null = null;
    try {
      const insertRow: Record<string, unknown> = {
        title: logEntry.title,
        body: logEntry.body,
        image_url: logEntry.image_url,
        target_url: logEntry.target_url,
        reminder_type: logEntry.reminder_type,
        total_subscribers: logEntry.total_subscribers,
        sent_count: logEntry.sent_count,
        failed_count: logEntry.failed_count,
        status: logEntry.status,
        error_summary: logEntry.error_summary,
      };
      let { data, error: logErr } = await sb
        .from('push_logs')
        .insert(insertRow)
        .select('*')
        .single();

      // Retry without image_url if SQL migration hasn't added column yet
      if (logErr && /image_url/i.test(logErr.message || '')) {
        delete insertRow.image_url;
        const retryRes = await sb
          .from('push_logs')
          .insert(insertRow)
          .select('*')
          .single();
        data = retryRes.data;
      }

      if (data) insertedLog = data as StoredPushLog;
    } catch {
      // Fallback to local log store below
    }

    if (alsoSaveInAppNotice) {
      let savedNoticeInSb = false;
      try {
        const { error: noticeErr } = await sb
          .from('notifications')
          .insert({ title, body });
        savedNoticeInSb = !noticeErr;
      } catch {
        savedNoticeInSb = false;
      }
      if (!savedNoticeInSb && onSaveLocalNotice) {
        onSaveLocalNotice(title, body);
      }
    }

    if (insertedLog) {
      return {
        totalSubscribers: eligibleSubs.length,
        sentCount,
        failedCount,
        expiredCleaned: expiredEndpoints.length,
        log: insertedLog,
      };
    }
  }

  const store = getLocalStore();
  saveLocalStore({
    ...store,
    logs: [logEntry, ...store.logs].slice(0, 100),
  });
  if (!useSupabasePush && alsoSaveInAppNotice && onSaveLocalNotice) {
    onSaveLocalNotice(title, body);
  }

  return {
    totalSubscribers: eligibleSubs.length,
    sentCount,
    failedCount,
    expiredCleaned: expiredEndpoints.length,
    log: logEntry,
  };
}
