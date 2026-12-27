import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_DAILY_REMINDERS,
  DEFAULT_PUSH_PREFERENCES,
  dispatchWebPushNotifications,
  getDateAndTimeInTimezone,
  getVapidConfig,
  isValidPushEndpoint,
  normalizePreferences,
  normalizeTimezone,
  parseScheduledDateTime,
  parseTimeToMinutes,
  sanitizeImageUrl,
  sanitizeTargetUrl,
  type DailyReminderType,
  type PushStore,
  type StoredDailyReminder,
  type StoredPushLog,
  type StoredPushSubscription,
  type StoredScheduledPushNotification,
} from './push.ts';
import {
  DEFAULT_QURAN_SETTINGS_RECORD,
  getAyahTafsir,
  getOfflineQuranBundle,
  getOrInitUserBucket,
  getQuranMeta,
  loadQuranUserDataFromSupabase,
  locateQuranPage,
  makeBookmarkOrFavoriteId,
  normalizeQuranSettings,
  packBookmarkTitleNoteFallback,
  readQuranSegment,
  searchQuranText,
  unpackBookmarkTitleAndNote,
  type QuranUsersStore,
  type TafsirEditionId,
} from './quran.ts';
import { DEFAULT_NOTICES, DEFAULT_POSTS } from './defaultContent.ts';
import {
  DEFAULT_APP_PUBLIC_SETTINGS,
  EGYPT_AND_HARAMAIN_CITIES,
  fetchPrayerTimesAndDates,
  reverseGeocodeCityName,
  type AppPublicSettings,
} from './prayer.ts';
import {
  awardGamificationAction,
  claimFriendReferral,
  completePrayerAndAwardPoints,
  computeBadgeProgress,
  computeGoalProgress,
  ensureUserGamification,
  getCairoDateString,
  getCompletedPrayersForDate,
  getLeaderboard,
  isObligatoryPrayerKey,
  normalizeReferralCode,
  type GamificationActionType,
  type GamificationStore,
  type StoredUserGamification,
} from './gamification.ts';
import {
  adminBulkImportQuizQuestions,
  adminCreateQuizQuestion,
  adminDeleteOrDeactivateQuizQuestion,
  adminGetQuizAnalytics,
  adminListQuizQuestions,
  adminToggleQuizQuestion,
  adminUpdateQuizQuestion,
  getDailyQuizOfflinePack,
  getDailyQuizState,
  submitQuizAnswer,
  type QuizStore,
} from './quiz.ts';
import {
  getIslamicReminderUserState,
  getOrCreateUserIslamicPreferences,
  runIslamicRemindersScheduler,
  sanitizePreferencesPatch,
  saveUserIslamicPreferences,
  sendTestIslamicReminderForUser,
} from './islamicReminders.ts';
import {
  getCountryByCode,
  isValidIanaTimezone,
  normalizeAndValidatePhone,
  toAsciiDigits,
} from '../src/utils/worldCountries.ts';

export type ContentCategory =
  | 'أدعية'
  | 'أذكار'
  | 'استغفار'
  | 'آيات قرآنية'
  | 'أحاديث'
  | 'قصص الأنبياء'
  | 'قصص القرآن والعبر'
  | 'خواطر إيمانية';

const ALLOWED_CATEGORIES: ContentCategory[] = [
  'أدعية',
  'أذكار',
  'استغفار',
  'آيات قرآنية',
  'أحاديث',
  'قصص الأنبياء',
  'قصص القرآن والعبر',
  'خواطر إيمانية',
];

export interface StoredPost {
  id: string;
  title: string;
  body: string;
  category: ContentCategory;
  reference: string | null;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoredNotice {
  id: string;
  title: string;
  body: string;
  is_published?: boolean;
  isSample?: boolean;
  created_at: string;
}

interface ContentStore {
  posts: StoredPost[];
  notices: StoredNotice[];
}

interface AdminAuthStore {
  passcodeHash: string | null;
}

export interface StoredMember {
  id: string;
  phone: string;
  email: string;
  full_name: string;
  avatar_url?: string | null;
  country_code?: string | null;
  timezone?: string | null;
  role: 'member';
  passwordHash: string;
  created_at: string;
}

export interface StoredGuestSession {
  guest_id: string;
  device_token_hash: string;
  display_name: string;
  country_code: string | null;
  timezone: string | null;
  converted_user_id: string | null;
  converted_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
}

interface GuestsStore {
  guests: StoredGuestSession[];
}

function phoneToInternalEmail(phone: string): string {
  const digits = toAsciiDigits(phone).replace(/\D/g, '');
  return `p${digits}@phone.zadalmuslim.app`;
}

function hashGuestDeviceToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function sanitizeCountryCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (!upper) return null;
  return getCountryByCode(upper) ? upper : null;
}

function sanitizeOptionalTimezone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return isValidIanaTimezone(trimmed) ? trimmed : null;
}

interface MembersStore {
  members: StoredMember[];
}

function deriveSessionSecret(): string {
  const explicit = process.env.ADMIN_SESSION_SECRET?.trim();
  if (explicit) return explicit;

  // On serverless platforms (e.g. Vercel), derive a deterministic HMAC key from existing
  // server-only deployment secrets so cold starts do not invalidate active sessions.
  const seedMaterial = [
    cleanServerEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY),
    cleanServerEnvValue(process.env.VAPID_PRIVATE_KEY),
    cleanServerEnvValue(process.env.ADMIN_PASSCODE),
    cleanServerEnvValue(process.env.CRON_SECRET),
  ]
    .filter(Boolean)
    .join('|');

  if (seedMaterial) {
    return crypto
      .createHmac('sha256', seedMaterial)
      .update('zad-almuslim-session-signing-v1')
      .digest('hex');
  }

  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = deriveSessionSecret();

let memoryAuthStore: AdminAuthStore = { passcodeHash: null };
let memoryMembersStore: MembersStore = { members: [] };
let memoryGuestsStore: GuestsStore = { guests: [] };
let memoryContentStore: ContentStore = {
  posts: [...DEFAULT_POSTS],
  notices: [...DEFAULT_NOTICES],
};
let memoryPushStore: PushStore = {
  subscriptions: [],
  logs: [],
  reminders: DEFAULT_DAILY_REMINDERS.map((r) => ({ ...r })),
};
let memoryQuranStore: QuranUsersStore = {
  users: {},
};
let memoryAppSettings: AppPublicSettings = {
  ...DEFAULT_APP_PUBLIC_SETTINGS,
};
let memoryGamificationStore: GamificationStore = {
  users: {},
};
let memoryQuizStore: QuizStore = {
  seeded: false,
  questions: [],
  answers: [],
  dailyProgress: [],
};

type OnboardingSectionKey =
  | 'quran'
  | 'quiz'
  | 'library'
  | 'islamic_reminders'
  | 'notifications'
  | 'favorites'
  | 'account';

const ALLOWED_ONBOARDING_SECTIONS = new Set<OnboardingSectionKey>([
  'quran',
  'quiz',
  'library',
  'islamic_reminders',
  'notifications',
  'favorites',
  'account',
]);

interface StoredOnboardingState {
  version: number;
  mainTourCompleted: boolean;
  mainTourCompletedAt: string | null;
  seenSections: Partial<Record<OnboardingSectionKey, string>>;
  updatedAt: string | null;
}

interface OnboardingStore {
  users: Record<string, StoredOnboardingState>;
}

let memoryOnboardingStore: OnboardingStore = {
  users: {},
};

function resolveStorePath(filename: string): string {
  const localDir = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    const testPath = path.join(localDir, filename);
    return testPath;
  } catch {
    return path.join('/tmp', `zad_${filename}`);
  }
}

function readJsonStore<T>(filename: string, fallback: T): T {
  const primary = resolveStorePath(filename);
  const tmpPath = path.join('/tmp', `zad_${filename}`);
  for (const candidate of [primary, tmpPath]) {
    try {
      if (fs.existsSync(candidate)) {
        return JSON.parse(fs.readFileSync(candidate, 'utf8')) as T;
      }
    } catch {
      // Try fallback
    }
  }
  return fallback;
}

function writeJsonStore<T>(filename: string, data: T): void {
  const payload = JSON.stringify(data, null, 2);
  const primary = resolveStorePath(filename);
  const primaryTmp = `${primary}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(primaryTmp, payload, 'utf8');
    fs.renameSync(primaryTmp, primary);
    return;
  } catch {
    try {
      if (fs.existsSync(primaryTmp)) fs.unlinkSync(primaryTmp);
    } catch {
      // Ignore cleanup error
    }
    // Fallback to /tmp for read-only serverless environments
  }
  const tmpTarget = path.join('/tmp', `zad_${filename}`);
  const tmpStaging = `${tmpTarget}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmpStaging, payload, 'utf8');
    fs.renameSync(tmpStaging, tmpTarget);
  } catch {
    try {
      if (fs.existsSync(tmpStaging)) fs.unlinkSync(tmpStaging);
    } catch {
      // Keep in-memory state if filesystem is completely read-only
    }
  }
}

function getAuthStore(): AdminAuthStore {
  const loaded = readJsonStore<AdminAuthStore>('admin-auth.json', memoryAuthStore);
  memoryAuthStore = loaded;
  return loaded;
}

function saveAuthStore(next: AdminAuthStore): void {
  memoryAuthStore = next;
  writeJsonStore('admin-auth.json', next);
}

function getMembersStore(): MembersStore {
  const loaded = readJsonStore<Partial<MembersStore>>(
    'members-store.json',
    memoryMembersStore
  );
  const normalized: MembersStore = {
    members: Array.isArray(loaded?.members)
      ? loaded.members.filter(
          (m): m is StoredMember =>
            Boolean(m && typeof m === 'object' && typeof m.phone === 'string')
        )
      : [],
  };
  memoryMembersStore = normalized;
  return normalized;
}

function saveMembersStore(next: MembersStore): void {
  memoryMembersStore = next;
  writeJsonStore('members-store.json', next);
}

function getGuestsStore(): GuestsStore {
  const loaded = readJsonStore<Partial<GuestsStore>>(
    'guests-store.json',
    memoryGuestsStore
  );
  const normalized: GuestsStore = {
    guests: Array.isArray(loaded?.guests)
      ? loaded.guests.filter(
          (g): g is StoredGuestSession =>
            Boolean(
              g &&
                typeof g === 'object' &&
                typeof g.guest_id === 'string' &&
                typeof g.device_token_hash === 'string'
            )
        )
      : [],
  };
  memoryGuestsStore = normalized;
  return normalized;
}

function saveGuestsStore(next: GuestsStore): void {
  memoryGuestsStore = next;
  writeJsonStore('guests-store.json', next);
}

const guestLastSeenWriteMap = new Map<string, number>();
const GUEST_LAST_SEEN_THROTTLE_MS = 2 * 60 * 1000;

async function touchGuestLastSeenThrottled(
  sb: SupabaseClient | null,
  guestId: string
): Promise<void> {
  const now = Date.now();
  const prev = guestLastSeenWriteMap.get(guestId) || 0;
  if (now - prev < GUEST_LAST_SEEN_THROTTLE_MS) return;
  guestLastSeenWriteMap.set(guestId, now);
  if (guestLastSeenWriteMap.size > 5000) {
    const firstKey = guestLastSeenWriteMap.keys().next().value;
    if (firstKey) guestLastSeenWriteMap.delete(firstKey);
  }
  const iso = new Date(now).toISOString();
  if (sb) {
    try {
      await sb
        .from('guest_sessions')
        .update({ last_seen_at: iso })
        .eq('guest_id', guestId);
    } catch {
      // Non-fatal
    }
  }
  const gStore = getGuestsStore();
  const idx = gStore.guests.findIndex((g) => g.guest_id === guestId);
  if (idx >= 0) {
    gStore.guests[idx] = { ...gStore.guests[idx], last_seen_at: iso };
    saveGuestsStore(gStore);
  }
}

const GUEST_SESSION_COLUMNS =
  'guest_id, device_token_hash, display_name, country_code, timezone, converted_user_id, converted_at, first_seen_at, last_seen_at, created_at';
const convertedGuestIdsCache = new Set<string>();

function markGuestConvertedInCache(guestId: string): void {
  if (!guestId) return;
  convertedGuestIdsCache.add(guestId);
  if (convertedGuestIdsCache.size > 5000) {
    const first = convertedGuestIdsCache.values().next().value;
    if (first) convertedGuestIdsCache.delete(first);
  }
}

async function resolveGuestRecordById(
  sb: SupabaseClient | null,
  guestId: string
): Promise<StoredGuestSession | null> {
  if (!guestId.startsWith('guest_')) return null;
  if (sb) {
    try {
      const { data, error } = await sb
        .from('guest_sessions')
        .select(GUEST_SESSION_COLUMNS)
        .eq('guest_id', guestId)
        .maybeSingle();
      if (!error) {
        if (data && (data as StoredGuestSession).converted_user_id) {
          markGuestConvertedInCache(guestId);
        }
        return (data as StoredGuestSession | null) ?? null;
      }
      if (!isMissingRelationError(error)) {
        return null;
      }
    } catch {
      return null;
    }
  }
  const gStore = getGuestsStore();
  return gStore.guests.find((g) => g.guest_id === guestId) || null;
}

async function resolveGuestRecordByDeviceHash(
  sb: SupabaseClient | null,
  deviceTokenHash: string
): Promise<StoredGuestSession | null> {
  if (!deviceTokenHash) return null;
  if (sb) {
    try {
      const { data, error } = await sb
        .from('guest_sessions')
        .select(GUEST_SESSION_COLUMNS)
        .eq('device_token_hash', deviceTokenHash)
        .maybeSingle();
      if (!error) {
        if (data && (data as StoredGuestSession).converted_user_id) {
          markGuestConvertedInCache((data as StoredGuestSession).guest_id);
        }
        return (data as StoredGuestSession | null) ?? null;
      }
      if (!isMissingRelationError(error)) {
        return null;
      }
    } catch {
      return null;
    }
  }
  const gStore = getGuestsStore();
  return gStore.guests.find((g) => g.device_token_hash === deviceTokenHash) || null;
}

/**
 * Safely migrate a guest's real gamification, quiz, and Quran progress to a newly created member account.
 * Respects all unique constraints so duplicate points or quiz answers are never created.
 */
async function migrateGuestDataToMember(params: {
  sb: SupabaseClient | null;
  guestId: string;
  memberId: string;
  memberName: string;
  avatarUrl: string | null;
}): Promise<boolean> {
  const { sb, guestId, memberId, memberName, avatarUrl } = params;
  if (!guestId || !guestId.startsWith('guest_') || !memberId || guestId === memberId) {
    return false;
  }

  let migratedAnything = false;

  // 1) Migrate local stores (always kept safe for dev/fallback)
  try {
    const gamStore = getGamificationStore();
    const guestGam = gamStore.users[guestId];
    if (guestGam) {
      const memberGam = gamStore.users[memberId];
      const existingTxKeys = new Set(
        (memberGam?.transactions || []).map(
          (t) => `${t.action_key}|${t.label}|${t.created_at}`
        )
      );
      const mergedTx = [...(memberGam?.transactions || [])];
      let addedPoints = 0;
      for (const tx of guestGam.transactions || []) {
        const key = `${tx.action_key}|${tx.label}|${tx.created_at}`;
        if (!existingTxKeys.has(key)) {
          mergedTx.push(tx);
          existingTxKeys.add(key);
          addedPoints += Number(tx.points) || 0;
        }
      }
      const nextPoints = Math.max(
        Number(memberGam?.points || 0) + (memberGam ? addedPoints : Number(guestGam.points || 0)),
        Number(guestGam.points || 0)
      );
      gamStore.users[memberId] = {
        ...(memberGam || guestGam),
        user_id: memberId,
        display_name: memberName,
        avatar_url: avatarUrl ?? memberGam?.avatar_url ?? guestGam.avatar_url ?? null,
        points: nextPoints,
        streak_days: Math.max(
          Number(memberGam?.streak_days || 0),
          Number(guestGam.streak_days || 0)
        ),
        transactions: mergedTx,
        updated_at: new Date().toISOString(),
      };
      delete gamStore.users[guestId];
      saveGamificationStore(gamStore);
      migratedAnything = true;
    }
  } catch {
    // Non-fatal
  }

  try {
    const quizStore = getQuizStore();
    let changed = false;
    const memberAnsweredIds = new Set(
      quizStore.answers
        .filter((a) => a.user_id === memberId)
        .map((a) => a.question_id)
    );
    const nextAnswers = quizStore.answers.flatMap((a) => {
      if (a.user_id !== guestId) return [a];
      changed = true;
      if (memberAnsweredIds.has(a.question_id)) return [];
      memberAnsweredIds.add(a.question_id);
      return [{ ...a, user_id: memberId }];
    });
    const memberDays = new Set(
      quizStore.dailyProgress
        .filter((d) => d.user_id === memberId)
        .map((d) => d.day_date)
    );
    const nextDaily = quizStore.dailyProgress.flatMap((d) => {
      if (d.user_id !== guestId) return [d];
      changed = true;
      if (memberDays.has(d.day_date)) return [];
      memberDays.add(d.day_date);
      return [{ ...d, user_id: memberId }];
    });
    if (changed) {
      saveQuizStore({ ...quizStore, answers: nextAnswers, dailyProgress: nextDaily });
      migratedAnything = true;
    }
  } catch {
    // Non-fatal
  }

  try {
    const qStore = getQuranUsersStore();
    const guestQ = qStore.users[guestId];
    if (guestQ) {
      const existingQ = qStore.users[memberId];
      if (!existingQ) {
        qStore.users[memberId] = guestQ;
      } else {
        const bmKeys = new Set(existingQ.bookmarks.map((b) => `${b.surah_number}:${b.ayah_number}`));
        const favKeys = new Set(existingQ.favorites.map((f) => `${f.surah_number}:${f.ayah_number}`));
        qStore.users[memberId] = {
          progress: existingQ.progress || guestQ.progress,
          bookmarks: [
            ...existingQ.bookmarks,
            ...guestQ.bookmarks.filter((b) => !bmKeys.has(`${b.surah_number}:${b.ayah_number}`)),
          ],
          favorites: [
            ...existingQ.favorites,
            ...guestQ.favorites.filter((f) => !favKeys.has(`${f.surah_number}:${f.ayah_number}`)),
          ],
          settings: existingQ.settings || guestQ.settings,
        };
      }
      delete qStore.users[guestId];
      saveQuranUsersStore(qStore);
      migratedAnything = true;
    }
  } catch {
    // Non-fatal
  }

  // 2) Migrate Supabase rows when configured
  if (sb) {
    try {
      // Ensure member has their own user_gamification row with a unique referral_code first
      const [{ data: guestGamRow }, { data: initialMemberGamRow }] = await Promise.all([
        sb.from('user_gamification').select('*').eq('user_id', guestId).maybeSingle(),
        sb.from('user_gamification').select('*').eq('user_id', memberId).maybeSingle(),
      ]);

      await ensureUserGamification({
        sb,
        getLocalStore: getGamificationStore,
        saveLocalStore: saveGamificationStore,
        userId: memberId,
        displayName: memberName,
        avatarUrl,
      });

      // point_transactions: deduplicate by (action_key, source_ref) and (action_key, label, created_at)
      const [{ data: guestTxs }, { data: memberTxs }] = await Promise.all([
        sb.from('point_transactions').select('*').eq('user_id', guestId),
        sb.from('point_transactions').select('action_key, label, source_ref, created_at').eq('user_id', memberId),
      ]);
      const existingRefKeys = new Set<string>();
      const existingFallbackKeys = new Set<string>();
      if (Array.isArray(memberTxs)) {
        for (const m of memberTxs) {
          const rec = m as { action_key?: string; label?: string; source_ref?: string | null; created_at?: string };
          if (rec.source_ref) {
            existingRefKeys.add(`${rec.action_key || ''}|${rec.source_ref}`);
          }
          existingFallbackKeys.add(`${rec.action_key || ''}|${rec.label || ''}|${rec.created_at || ''}`);
        }
      }
      if (Array.isArray(guestTxs) && guestTxs.length > 0) {
        for (const tx of guestTxs) {
          const row = tx as Record<string, unknown>;
          const actionKey = typeof row.action_key === 'string' ? row.action_key : '';
          const label = typeof row.label === 'string' ? row.label : '';
          const sourceRef = typeof row.source_ref === 'string' && row.source_ref ? row.source_ref : null;
          const createdAt = typeof row.created_at === 'string' ? row.created_at : '';
          const refKey = sourceRef ? `${actionKey}|${sourceRef}` : null;
          const fallbackKey = `${actionKey}|${label}|${createdAt}`;
          if ((refKey && existingRefKeys.has(refKey)) || existingFallbackKeys.has(fallbackKey)) {
            continue;
          }
          const payload: Record<string, unknown> = {
            user_id: memberId,
            action_key: actionKey,
            label,
            points: Number(row.points) || 0,
            ...(sourceRef ? { source_ref: sourceRef } : {}),
            ...(createdAt ? { created_at: createdAt } : {}),
          };
          const { error: txErr } = await sb.from('point_transactions').insert(payload);
          if (txErr && txErr.code !== '23505' && sourceRef) {
            await sb.from('point_transactions').insert({
              user_id: memberId,
              action_key: actionKey,
              label,
              points: Number(row.points) || 0,
              ...(createdAt ? { created_at: createdAt } : {}),
            });
          }
          if (refKey) existingRefKeys.add(refKey);
          existingFallbackKeys.add(fallbackKey);
        }
        migratedAnything = true;
      }

      // user_gamification: UPDATE only non-unique columns (never copy guest's referral_code!)
      if (guestGamRow) {
        const gRow = guestGamRow as Record<string, unknown>;
        const mRow = (initialMemberGamRow || null) as Record<string, unknown> | null;
        const gPts = Math.max(0, Number(gRow.points) || 0);
        const mPts = Math.max(0, Number(mRow?.points) || 0);
        const gStreak = Math.max(0, Number(gRow.streak_days) || 0);
        const mStreak = Math.max(0, Number(mRow?.streak_days) || 0);
        const mergedPatch: Record<string, unknown> = {
          display_name: memberName,
          avatar_url: avatarUrl ?? (mRow?.avatar_url as string | null) ?? null,
          points: Math.max(mPts, gPts),
          streak_days: Math.max(mStreak, gStreak),
          last_checkin_date: (mRow?.last_checkin_date as string | null) ?? (gRow.last_checkin_date as string | null) ?? null,
          daily_tasbih_awards_date: (mRow?.daily_tasbih_awards_date as string | null) ?? (gRow.daily_tasbih_awards_date as string | null) ?? null,
          daily_tasbih_awards_count: Math.max(
            Number(mRow?.daily_tasbih_awards_count) || 0,
            Number(gRow.daily_tasbih_awards_count) || 0
          ),
          daily_quran_award_date: (mRow?.daily_quran_award_date as string | null) ?? (gRow.daily_quran_award_date as string | null) ?? null,
          push_bonus_awarded: Boolean(mRow?.push_bonus_awarded) || Boolean(gRow.push_bonus_awarded),
          goal_5000_reached_at: (mRow?.goal_5000_reached_at as string | null) ?? (gRow.goal_5000_reached_at as string | null) ?? null,
          last_achievement_label: (mRow?.last_achievement_label as string | null) ?? (gRow.last_achievement_label as string | null) ?? null,
          last_achievement_at: (mRow?.last_achievement_at as string | null) ?? (gRow.last_achievement_at as string | null) ?? null,
          updated_at: new Date().toISOString(),
        };
        const { error: gamUpdErr } = await sb
          .from('user_gamification')
          .update(mergedPatch)
          .eq('user_id', memberId);
        if (gamUpdErr) {
          // Retry without newer optional columns if remote schema is older
          const {
            goal_5000_reached_at: _g,
            last_achievement_label: _l,
            last_achievement_at: _la,
            ...legacyPatch
          } = mergedPatch;
          await sb.from('user_gamification').update(legacyPatch).eq('user_id', memberId);
        }
        migratedAnything = true;
      }

      // quiz_user_answers (ignore duplicates via unique (user_id, question_id))
      const { data: guestAnswers } = await sb
        .from('quiz_user_answers')
        .select('*')
        .eq('user_id', guestId);
      if (Array.isArray(guestAnswers) && guestAnswers.length > 0) {
        const payload = guestAnswers.map((row) => {
          const { id: _id, ...rest } = row as Record<string, unknown>;
          return { ...rest, user_id: memberId };
        });
        await sb
          .from('quiz_user_answers')
          .upsert(payload, { onConflict: 'user_id,question_id', ignoreDuplicates: true });
        migratedAnything = true;
      }

      // quiz_daily_progress (ignore duplicates via unique (user_id, day_date))
      const { data: guestDaily } = await sb
        .from('quiz_daily_progress')
        .select('*')
        .eq('user_id', guestId);
      if (Array.isArray(guestDaily) && guestDaily.length > 0) {
        const payload = guestDaily.map((row) => {
          const { id: _id, ...rest } = row as Record<string, unknown>;
          return { ...rest, user_id: memberId };
        });
        await sb
          .from('quiz_daily_progress')
          .upsert(payload, { onConflict: 'user_id,day_date', ignoreDuplicates: true });
        migratedAnything = true;
      }

      // Quran tables (explicitly deduplicate before insert/upsert so missing composite indexes never break migration)
      const { data: guestProg } = await sb
        .from('quran_reading_progress')
        .select('*')
        .eq('user_identifier', guestId)
        .maybeSingle();
      if (guestProg) {
        const { id: _id, ...rest } = guestProg as Record<string, unknown>;
        await sb
          .from('quran_reading_progress')
          .upsert(
            { ...rest, user_identifier: memberId },
            { onConflict: 'user_identifier', ignoreDuplicates: true }
          );
      }

      const [{ data: guestBms }, { data: memberBms }] = await Promise.all([
        sb.from('quran_bookmarks').select('*').eq('user_identifier', guestId),
        sb.from('quran_bookmarks').select('surah_number, ayah_number').eq('user_identifier', memberId),
      ]);
      if (Array.isArray(guestBms) && guestBms.length > 0) {
        const existingBmKeys = new Set(
          (Array.isArray(memberBms) ? memberBms : []).map(
            (r) => `${(r as { surah_number?: number }).surah_number}:${(r as { ayah_number?: number }).ayah_number}`
          )
        );
        const toInsert = guestBms
          .filter((row) => {
            const r = row as { surah_number?: number; ayah_number?: number };
            const key = `${r.surah_number}:${r.ayah_number}`;
            if (existingBmKeys.has(key)) return false;
            existingBmKeys.add(key);
            return true;
          })
          .map((row) => {
            const { id: _id, ...rest } = row as Record<string, unknown>;
            return { ...rest, user_identifier: memberId };
          });
        if (toInsert.length > 0) {
          const { error: bmErr } = await sb.from('quran_bookmarks').insert(toInsert);
          if (bmErr) {
            const withoutTitle = toInsert.map((r) => {
              const { title: _t, ...rest } = r as Record<string, unknown>;
              return rest;
            });
            await sb.from('quran_bookmarks').insert(withoutTitle);
          }
        }
      }

      const [{ data: guestFavs }, { data: memberFavs }] = await Promise.all([
        sb.from('quran_favorites').select('*').eq('user_identifier', guestId),
        sb.from('quran_favorites').select('surah_number, ayah_number').eq('user_identifier', memberId),
      ]);
      if (Array.isArray(guestFavs) && guestFavs.length > 0) {
        const existingFavKeys = new Set(
          (Array.isArray(memberFavs) ? memberFavs : []).map(
            (r) => `${(r as { surah_number?: number }).surah_number}:${(r as { ayah_number?: number }).ayah_number}`
          )
        );
        const toInsert = guestFavs
          .filter((row) => {
            const r = row as { surah_number?: number; ayah_number?: number };
            const key = `${r.surah_number}:${r.ayah_number}`;
            if (existingFavKeys.has(key)) return false;
            existingFavKeys.add(key);
            return true;
          })
          .map((row) => {
            const { id: _id, ...rest } = row as Record<string, unknown>;
            return { ...rest, user_identifier: memberId };
          });
        if (toInsert.length > 0) {
          await sb.from('quran_favorites').insert(toInsert);
        }
      }

      const { data: guestSettings } = await sb
        .from('quran_user_settings')
        .select('*')
        .eq('user_identifier', guestId)
        .maybeSingle();
      if (guestSettings) {
        const { id: _id, ...rest } = guestSettings as Record<string, unknown>;
        await sb
          .from('quran_user_settings')
          .upsert(
            { ...rest, user_identifier: memberId },
            { onConflict: 'user_identifier', ignoreDuplicates: true }
          );
      }

      // Mark guest session as converted (audit trail preserved, never deletes row)
      const nowIso = new Date().toISOString();
      await sb
        .from('guest_sessions')
        .update({
          converted_user_id: memberId,
          converted_at: nowIso,
          last_seen_at: nowIso,
        })
        .eq('guest_id', guestId);
    } catch {
      // Non-fatal
    }
  }

  markGuestConvertedInCache(guestId);

  // Always mark local fallback record as converted
  try {
    const gStore = getGuestsStore();
    const gIdx = gStore.guests.findIndex((g) => g.guest_id === guestId);
    if (gIdx >= 0) {
      const nowIso = new Date().toISOString();
      gStore.guests[gIdx] = {
        ...gStore.guests[gIdx],
        converted_user_id: memberId,
        converted_at: nowIso,
        last_seen_at: nowIso,
      };
      saveGuestsStore(gStore);
    }
  } catch {
    // Non-fatal
  }

  return migratedAnything;
}

function getContentStore(): ContentStore {
  const loaded = readJsonStore<ContentStore>('content-store.json', memoryContentStore);
  const existing = Array.isArray(loaded.posts) ? loaded.posts : [];
  const defaultById = new Map(DEFAULT_POSTS.map((p) => [p.id, p]));
  const defaultByTitle = new Map(DEFAULT_POSTS.map((p) => [p.title, p]));

  // Upgrade any built-in starter entries to the latest expanded 50-page version
  const upgradedExisting = existing.map((item) => {
    const updatedStarter = defaultById.get(item.id) || defaultByTitle.get(item.title);
    if (updatedStarter && updatedStarter.body.length >= item.body.length) {
      return {
        ...item,
        title: updatedStarter.title,
        body: updatedStarter.body,
        reference: updatedStarter.reference,
      };
    }
    return item;
  });

  const existingIds = new Set(upgradedExisting.map((p) => p.id));
  const existingTitles = new Set(upgradedExisting.map((p) => p.title));
  const missingDefaults = DEFAULT_POSTS.filter(
    (p) => !existingIds.has(p.id) && !existingTitles.has(p.title)
  );
  const mergedPosts = [...upgradedExisting, ...missingDefaults];

  const normalized: ContentStore = {
    posts: mergedPosts,
    notices:
      Array.isArray(loaded.notices) && loaded.notices.length > 0
        ? loaded.notices
        : [...DEFAULT_NOTICES],
  };
  memoryContentStore = normalized;
  return normalized;
}

function saveContentStore(next: ContentStore): void {
  memoryContentStore = next;
  writeJsonStore('content-store.json', next);
}

function getPushStore(): PushStore {
  const loaded = readJsonStore<PushStore>('push-store.json', memoryPushStore);
  const loadedReminders = Array.isArray(loaded.reminders) ? loaded.reminders : [];
  const existingKeys = new Set(loadedReminders.map((r) => r.reminder_key));
  const mergedReminders = [
    ...loadedReminders,
    ...DEFAULT_DAILY_REMINDERS.filter((d) => !existingKeys.has(d.reminder_key)).map(
      (d) => ({ ...d })
    ),
  ];
  const reminders =
    mergedReminders.length > 0
      ? mergedReminders
      : DEFAULT_DAILY_REMINDERS.map((r) => ({ ...r }));
  const normalized: PushStore = {
    subscriptions: Array.isArray(loaded.subscriptions) ? loaded.subscriptions : [],
    logs: Array.isArray(loaded.logs) ? loaded.logs : [],
    reminders,
    scheduled: Array.isArray(loaded.scheduled) ? loaded.scheduled : [],
  };
  memoryPushStore = normalized;
  return normalized;
}

function savePushStore(next: PushStore): void {
  memoryPushStore = next;
  writeJsonStore('push-store.json', next);
}

function getQuranUsersStore(): QuranUsersStore {
  const loaded = readJsonStore<QuranUsersStore>(
    'quran-users-store.json',
    memoryQuranStore
  );
  const normalized: QuranUsersStore = {
    users: loaded && typeof loaded.users === 'object' && loaded.users ? loaded.users : {},
  };
  memoryQuranStore = normalized;
  return normalized;
}

function saveQuranUsersStore(next: QuranUsersStore): void {
  memoryQuranStore = next;
  writeJsonStore('quran-users-store.json', next);
}

function getAppSettingsStore(): AppPublicSettings {
  const loaded = readJsonStore<Partial<AppPublicSettings>>(
    'app-settings.json',
    memoryAppSettings
  );
  const rawOffset = Number(loaded?.hijriOffset ?? 0);
  const normalized: AppPublicSettings = {
    hijriOffset:
      Number.isInteger(rawOffset) && rawOffset >= -2 && rawOffset <= 2
        ? rawOffset
        : 0,
    calculationMethod: 5,
  };
  memoryAppSettings = normalized;
  return normalized;
}

function saveAppSettingsStore(next: AppPublicSettings): void {
  memoryAppSettings = next;
  writeJsonStore('app-settings.json', next);
}

function getGamificationStore(): GamificationStore {
  const loaded = readJsonStore<Partial<GamificationStore>>(
    'gamification-store.json',
    memoryGamificationStore
  );
  const normalized: GamificationStore = {
    users:
      loaded && typeof loaded.users === 'object' && loaded.users
        ? loaded.users
        : {},
  };
  memoryGamificationStore = normalized;
  return normalized;
}

function saveGamificationStore(next: GamificationStore): void {
  memoryGamificationStore = next;
  writeJsonStore('gamification-store.json', next);
}

function getQuizStore(): QuizStore {
  const loaded = readJsonStore<Partial<QuizStore>>('quiz-store.json', memoryQuizStore);
  const normalized: QuizStore = {
    seeded: Boolean(loaded?.seeded),
    questions: Array.isArray(loaded?.questions) ? loaded.questions : [],
    answers: Array.isArray(loaded?.answers) ? loaded.answers : [],
    dailyProgress: Array.isArray(loaded?.dailyProgress) ? loaded.dailyProgress : [],
  };
  memoryQuizStore = normalized;
  return normalized;
}

function saveQuizStore(next: QuizStore): void {
  memoryQuizStore = next;
  writeJsonStore('quiz-store.json', next);
}

function createEmptyOnboardingState(): StoredOnboardingState {
  return {
    version: 1,
    mainTourCompleted: false,
    mainTourCompletedAt: null,
    seenSections: {},
    updatedAt: null,
  };
}

function sanitizeOnboardingState(raw: unknown): StoredOnboardingState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyOnboardingState();
  }
  const obj = raw as Record<string, unknown>;
  const seenSections: Partial<Record<OnboardingSectionKey, string>> = {};
  if (obj.seenSections && typeof obj.seenSections === 'object') {
    for (const [key, val] of Object.entries(
      obj.seenSections as Record<string, unknown>
    )) {
      if (
        ALLOWED_ONBOARDING_SECTIONS.has(key as OnboardingSectionKey) &&
        typeof val === 'string' &&
        val.trim()
      ) {
        seenSections[key as OnboardingSectionKey] = val.trim();
      }
    }
  }
  const mainTourCompleted = Boolean(obj.mainTourCompleted);
  const mainTourCompletedAt =
    mainTourCompleted && typeof obj.mainTourCompletedAt === 'string'
      ? obj.mainTourCompletedAt
      : null;
  const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt : null;
  return {
    version: 1,
    mainTourCompleted,
    mainTourCompletedAt,
    seenSections,
    updatedAt,
  };
}

function mergeOnboardingStates(
  aRaw: unknown,
  bRaw: unknown
): StoredOnboardingState {
  const a = sanitizeOnboardingState(aRaw);
  const b = sanitizeOnboardingState(bRaw);
  const seenSections: Partial<Record<OnboardingSectionKey, string>> = {
    ...a.seenSections,
  };
  for (const key of ALLOWED_ONBOARDING_SECTIONS) {
    const aVal = a.seenSections[key];
    const bVal = b.seenSections[key];
    if (!aVal && bVal) {
      seenSections[key] = bVal;
    } else if (aVal && bVal) {
      seenSections[key] = aVal <= bVal ? aVal : bVal;
    }
  }
  const mainTourCompleted = a.mainTourCompleted || b.mainTourCompleted;
  const mainTourCompletedAt = mainTourCompleted
    ? a.mainTourCompletedAt || b.mainTourCompletedAt || new Date().toISOString()
    : null;
  const updatedAtCandidates = [a.updatedAt, b.updatedAt].filter(
    (v): v is string => typeof v === 'string' && v.length > 0
  );
  updatedAtCandidates.sort();
  return {
    version: 1,
    mainTourCompleted,
    mainTourCompletedAt,
    seenSections,
    updatedAt:
      updatedAtCandidates.length > 0
        ? updatedAtCandidates[updatedAtCandidates.length - 1]
        : null,
  };
}

function getOnboardingStore(): OnboardingStore {
  const loaded = readJsonStore<Partial<OnboardingStore>>(
    'onboarding-store.json',
    memoryOnboardingStore
  );
  const users: Record<string, StoredOnboardingState> = {};
  if (loaded && typeof loaded.users === 'object' && loaded.users) {
    for (const [uid, val] of Object.entries(loaded.users)) {
      if (uid && typeof uid === 'string') {
        users[uid] = sanitizeOnboardingState(val);
      }
    }
  }
  const normalized: OnboardingStore = { users };
  memoryOnboardingStore = normalized;
  return normalized;
}

function saveOnboardingStore(next: OnboardingStore): void {
  memoryOnboardingStore = next;
  writeJsonStore('onboarding-store.json', next);
}

function validateAndNormalizeAvatarDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(
    trimmed
  );
  if (!match) return null;
  const subtype = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
  const b64 = match[2];
  if (b64.length > 720_000) return null;

  let buf: Buffer;
  try {
    buf = Buffer.from(b64, 'base64');
  } catch {
    return null;
  }
  if (buf.length < 32 || buf.length > 512 * 1024) return null;

  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng =
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  const isWebp =
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (subtype === 'jpeg' && !isJpeg) ||
    (subtype === 'png' && !isPng) ||
    (subtype === 'webp' && !isWebp)
  ) {
    return null;
  }

  return `data:image/${subtype};base64,${b64}`;
}

async function loadPersistedAppSettings(
  sb: SupabaseClient | null
): Promise<AppPublicSettings> {
  if (sb) {
    try {
      const { data, error } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'calendar')
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        const val = data.value as Record<string, unknown>;
        const offset = Number(val.hijriOffset ?? 0);
        return {
          hijriOffset:
            Number.isInteger(offset) && offset >= -2 && offset <= 2 ? offset : 0,
          calculationMethod: 5,
        };
      }
    } catch {
      // Fall back to file/memory store if app_settings table is not created yet
    }
  }
  return getAppSettingsStore();
}

function isPlaceholderMemberName(name?: string | null): boolean {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  return (
    !trimmed ||
    trimmed === 'عضو زاد المسلم' ||
    trimmed === 'مستخدم زاد المسلم'
  );
}

function pickRealMemberName(...candidates: Array<string | null | undefined>): string | null {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() && !isPlaceholderMemberName(c)) {
      return c.trim();
    }
  }
  return null;
}

function pickValidAvatar(...candidates: Array<string | null | undefined>): string | null {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim();
    }
  }
  return null;
}

const MEMBER_DETAILS_CACHE_TTL_MS = 45_000;
const MAX_MEMBER_DETAILS_CACHE_ENTRIES = 2000;

interface CachedMemberDetails {
  role: 'admin' | 'member';
  fullName: string | null;
  avatarUrl: string | null;
  phone: string | null;
  countryCode: string | null;
  timezone: string | null;
  expiresAt: number;
}

const memberDetailsCache = new Map<string, CachedMemberDetails>();

function invalidateMemberDetailsCache(userId: string): void {
  memberDetailsCache.delete(userId);
}

const authRateLimitBuckets = new Map<string, number[]>();

function checkAuthRateLimit(
  req: Request,
  scope: string,
  maxRequests: number,
  windowMs: number
): boolean {
  const clientIp = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
  const key = `${scope}:${clientIp}`;
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = (authRateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (existing.length >= maxRequests) {
    authRateLimitBuckets.set(key, existing);
    return false;
  }
  existing.push(now);
  authRateLimitBuckets.set(key, existing);
  if (authRateLimitBuckets.size > 5000) {
    for (const [k, list] of authRateLimitBuckets.entries()) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) authRateLimitBuckets.delete(k);
    }
  }
  return true;
}

async function resolveMemberDetailsFromSupabase(
  sb: SupabaseClient,
  userId: string,
  fallback?: {
    phone?: string | null;
    fullName?: string | null;
    avatarUrl?: string | null;
    countryCode?: string | null;
    timezone?: string | null;
  }
): Promise<{
  role: 'admin' | 'member';
  fullName: string | null;
  avatarUrl: string | null;
  phone: string | null;
  countryCode: string | null;
  timezone: string | null;
}> {
  const cached = memberDetailsCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      role: cached.role,
      fullName: cached.fullName || fallback?.fullName || null,
      avatarUrl: cached.avatarUrl || fallback?.avatarUrl || null,
      phone: cached.phone || fallback?.phone || null,
      countryCode: cached.countryCode || fallback?.countryCode || null,
      timezone: cached.timezone || fallback?.timezone || null,
    };
  }
  let role: 'admin' | 'member' = 'member';
  let profName: string | null = null;
  let profAvatar: string | null = null;
  let profPhone: string | null = null;
  let profEmail: string | null = null;
  let metaName: string | null = null;
  let metaAvatar: string | null = null;
  let metaPhone: string | null = null;
  let metaCountryCode: string | null = null;
  let metaTimezone: string | null = null;
  let gamName: string | null = null;
  let gamAvatar: string | null = null;
  let hasProfileRow = false;

  const [profRes, authRes, gamRes] = await Promise.all([
    sb
      .from('profiles')
      .select('role, full_name, avatar_url, phone, email')
      .eq('id', userId)
      .maybeSingle()
      .then((r) => r, () => ({ data: null, error: null })),
    sb.auth.admin
      .getUserById(userId)
      .then((r) => r, () => ({ data: { user: null }, error: null })),
    sb
      .from('user_gamification')
      .select('display_name, avatar_url')
      .eq('user_id', userId)
      .maybeSingle()
      .then((r) => r, () => ({ data: null, error: null })),
  ]);

  if (profRes?.data) {
    hasProfileRow = true;
    const p = profRes.data as Record<string, unknown>;
    if (p.role === 'admin') role = 'admin';
    if (typeof p.full_name === 'string') profName = p.full_name;
    if (typeof p.avatar_url === 'string') profAvatar = p.avatar_url;
    if (typeof p.phone === 'string') profPhone = p.phone;
    if (typeof p.email === 'string') profEmail = p.email;
  }

  const sbUser = authRes?.data?.user;
  if (sbUser) {
    const meta = (sbUser.user_metadata || {}) as Record<string, unknown>;
    if (typeof meta.full_name === 'string') metaName = meta.full_name;
    if (typeof meta.avatar_url === 'string') metaAvatar = meta.avatar_url;
    if (typeof meta.phone === 'string') metaPhone = meta.phone;
    if (typeof meta.country_code === 'string') metaCountryCode = sanitizeCountryCode(meta.country_code);
    if (typeof meta.timezone === 'string') metaTimezone = sanitizeOptionalTimezone(meta.timezone);
    if (!profEmail && typeof sbUser.email === 'string') profEmail = sbUser.email;
  }

  if (gamRes?.data) {
    const g = gamRes.data as Record<string, unknown>;
    if (typeof g.display_name === 'string') gamName = g.display_name;
    if (typeof g.avatar_url === 'string') gamAvatar = g.avatar_url;
  }

  const fullName = pickRealMemberName(
    profName,
    metaName,
    gamName,
    fallback?.fullName
  );
  const avatarUrl = pickValidAvatar(
    profAvatar,
    metaAvatar,
    gamAvatar,
    fallback?.avatarUrl
  );
  const phone =
    (profPhone && profPhone.trim()) ||
    (metaPhone && metaPhone.trim()) ||
    (fallback?.phone && fallback.phone.trim()) ||
    null;

  // Backfill profiles row if missing or missing resolved name/avatar so subsequent client reads see it
  if (
    sbUser &&
    (!hasProfileRow ||
      (fullName && isPlaceholderMemberName(profName)) ||
      (avatarUrl && !profAvatar))
  ) {
    try {
      await sb.from('profiles').upsert(
        {
          id: userId,
          email: profEmail || (phone ? phoneToInternalEmail(phone) : ''),
          phone: phone || '',
          full_name: fullName || '',
          ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
          role,
        },
        { onConflict: 'id' }
      );
    } catch {
      // Non-fatal backfill
    }
  }

  if (memberDetailsCache.size >= MAX_MEMBER_DETAILS_CACHE_ENTRIES) {
    const firstKey = memberDetailsCache.keys().next().value;
    if (firstKey) memberDetailsCache.delete(firstKey);
  }
  const countryCode = metaCountryCode || fallback?.countryCode || null;
  const timezone = metaTimezone || fallback?.timezone || null;

  memberDetailsCache.set(userId, {
    role,
    fullName,
    avatarUrl,
    phone,
    countryCode,
    timezone,
    expiresAt: Date.now() + MEMBER_DETAILS_CACHE_TTL_MS,
  });

  return { role, fullName, avatarUrl, phone, countryCode, timezone };
}

async function resolveAuthenticatedUser(
  req: Request,
  sb: SupabaseClient | null
): Promise<{
  userId: string;
  role: 'admin' | 'member' | 'guest';
  displayName: string;
  avatarUrl: string | null;
} | null> {
  const resolveFromToken = async (token: string) => {
    const verified = verifySessionToken(token);
    if (verified) {
      if (verified.role === 'admin') {
        return {
          userId: 'passcode-admin',
          role: 'admin' as const,
          displayName: 'مدير المنصة',
          avatarUrl: null,
        };
      }
      if (verified.role === 'guest' && verified.sub && verified.sub.startsWith('guest_')) {
        if (convertedGuestIdsCache.has(verified.sub)) {
          return null;
        }
        const guestRec = await resolveGuestRecordById(sb, verified.sub);
        if (guestRec?.converted_user_id) {
          markGuestConvertedInCache(verified.sub);
          return null;
        }
        void touchGuestLastSeenThrottled(sb, verified.sub);
        return {
          userId: verified.sub,
          role: 'guest' as const,
          displayName: guestRec?.display_name || 'زائر',
          avatarUrl: null,
        };
      }
      const userId = verified.sub || verified.email || 'member';
      const store = getMembersStore();
      const member = store.members.find(
        (m) => m.id === userId || m.phone === verified.email
      );
      let resolvedRole: 'admin' | 'member' = 'member';
      let resolvedName = pickRealMemberName(member?.full_name);
      let resolvedAvatar = pickValidAvatar(member?.avatar_url);

      if (sb && userId && userId !== 'member') {
        try {
          const sbDetails = await resolveMemberDetailsFromSupabase(sb, userId, {
            phone: member?.phone || verified.email || null,
            fullName: resolvedName,
            avatarUrl: resolvedAvatar,
          });
          resolvedRole = sbDetails.role;
          resolvedName = sbDetails.fullName || resolvedName;
          resolvedAvatar = sbDetails.avatarUrl || resolvedAvatar;
        } catch {
          // Keep member fallback
        }
      }

      return {
        userId,
        role: resolvedRole,
        displayName: resolvedName || 'عضو زاد المسلم',
        avatarUrl: resolvedAvatar,
      };
    }

    if (sb) {
      try {
        const { data, error } = await sb.auth.getUser(token);
        if (!error && data.user) {
          const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
          const details = await resolveMemberDetailsFromSupabase(sb, data.user.id, {
            phone: typeof meta.phone === 'string' ? meta.phone : data.user.phone || null,
            fullName: typeof meta.full_name === 'string' ? meta.full_name : null,
            avatarUrl: typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
          });
          return {
            userId: data.user.id,
            role: details.role,
            displayName: details.fullName || 'عضو زاد المسلم',
            avatarUrl: details.avatarUrl,
          };
        }
      } catch {
        // Ignore invalid token
      }
    }
    return null;
  };

  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) {
      const resolved = await resolveFromToken(token);
      if (resolved) return resolved;
    }
  }

  const cookieToken = getSessionCookieToken(req);
  if (cookieToken && (req.method === 'GET' || verifyCookieOrigin(req))) {
    return resolveFromToken(cookieToken);
  }
  return null;
}

async function resolveQuranUserIdentifier(
  req: Request,
  sb: SupabaseClient | null
): Promise<string | null> {
  const user = await resolveAuthenticatedUser(req, sb);
  return user ? user.userId : null;
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function timingSafeTextMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyScryptHash(secret: string, storedHash: string): boolean {
  if (typeof secret !== 'string' || typeof storedHash !== 'string') return false;
  try {
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex || keyHex.length % 2 !== 0) return false;
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(secret, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function verifyAdminPasscode(passcode: string): boolean {
  const envPasscode = getEnvPasscode();
  if (envPasscode) {
    return timingSafeTextMatch(passcode, envPasscode);
  }
  const authStore = getAuthStore();
  if (authStore.passcodeHash) {
    return verifyScryptHash(passcode, authStore.passcodeHash);
  }
  return false;
}

const SESSION_COOKIE_NAME = 'zad_session';
const GUEST_DEVICE_COOKIE_NAME = 'zad_guest_device';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_MAX_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;
const GUEST_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const GUEST_SESSION_MAX_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function getSessionCookieToken(req: Request): string | null {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  return token && token.trim() ? token.trim() : null;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function getGuestDeviceCookieToken(req: Request): string | null {
  const cookies = parseCookies(req);
  const raw = cookies[GUEST_DEVICE_COOKIE_NAME];
  return raw && raw.trim().length >= 32 ? raw.trim() : null;
}

function setGuestDeviceCookie(req: Request, res: Response, deviceToken: string): void {
  const maxAgeSec = Math.floor(GUEST_SESSION_MAX_LIFETIME_MS / 1000);
  const parts = [
    `${GUEST_DEVICE_COOKIE_NAME}=${encodeURIComponent(deviceToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearGuestDeviceCookie(req: Request, res: Response): void {
  const parts = [
    `${GUEST_DEVICE_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function setGuestSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(GUEST_SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function verifyCookieOrigin(req: Request): boolean {
  const originHeader = req.headers.origin;
  const hostHeader = String(
    req.headers['x-forwarded-host'] || req.headers.host || ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (typeof originHeader === 'string' && originHeader.trim()) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (hostHeader && originHost === hostHeader) {
        return true;
      }
    } catch {
      // Fall through to custom header check
    }
  }
  const requestedWith = String(req.headers['x-requested-with'] || '').trim();
  return requestedWith.length > 0;
}

function signSessionToken(payloadData: {
  role: 'admin' | 'member' | 'guest';
  sub?: string;
  email?: string;
  sessionStart?: number;
}): string {
  const now = Date.now();
  const sessionStart = payloadData.sessionStart ?? now;
  const ttl = payloadData.role === 'guest' ? GUEST_SESSION_TTL_MS : SESSION_TTL_MS;
  const maxLifetime =
    payloadData.role === 'guest'
      ? GUEST_SESSION_MAX_LIFETIME_MS
      : SESSION_MAX_LIFETIME_MS;
  const maxExp = sessionStart + maxLifetime;
  const exp = Math.min(now + ttl, maxExp);
  const payload = {
    role: payloadData.role,
    sub: payloadData.sub,
    email: payloadData.email,
    sessionStart,
    iat: now,
    exp,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifySessionToken(
  token: string
): {
  role: 'admin' | 'member' | 'guest';
  sub?: string;
  email?: string;
  exp: number;
  sessionStart: number;
} | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as {
      role?: string;
      sub?: string;
      email?: string;
      exp?: number;
      iat?: number;
      sessionStart?: number;
    };
    if (
      (parsed.role !== 'admin' &&
        parsed.role !== 'member' &&
        parsed.role !== 'guest') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    const maxLifetime =
      parsed.role === 'guest'
        ? GUEST_SESSION_MAX_LIFETIME_MS
        : SESSION_MAX_LIFETIME_MS;
    const sessionStart =
      typeof parsed.sessionStart === 'number'
        ? parsed.sessionStart
        : typeof parsed.iat === 'number'
        ? parsed.iat
        : Date.now();
    if (Date.now() > sessionStart + maxLifetime) {
      return null;
    }
    return {
      role: parsed.role,
      sub: parsed.sub,
      email: parsed.email,
      exp: parsed.exp,
      sessionStart,
    };
  } catch {
    return null;
  }
}

async function isAuthorizedAdminToken(token: string): Promise<boolean> {
  const verified = verifySessionToken(token);
  if (verified && verified.role === 'admin') {
    return true;
  }
  const sb = getSupabaseAdminClient();
  if (!sb) return false;
  try {
    const { data: userData, error } = await sb.auth.getUser(token);
    if (error || !userData.user) return false;
    const { data: profile } = await sb
      .from('profiles')
      .select('role')
      .eq('id', userData.user.id)
      .maybeSingle();
    return profile?.role === 'admin';
  } catch {
    return false;
  }
}

async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    const ok = await isAuthorizedAdminToken(token);
    if (ok) {
      next();
      return;
    }
  }
  const cookieToken = getSessionCookieToken(req);
  if (cookieToken) {
    if (req.method !== 'GET' && !verifyCookieOrigin(req)) {
      res.status(403).json({ error: 'طلب غير موثوق المصدر.' });
      return;
    }
    const ok = await isAuthorizedAdminToken(cookieToken);
    if (ok) {
      next();
      return;
    }
  }
  res.status(401).json({ error: 'مطلوب تسجيل دخول الأدمن أولاً.' });
}

function requireMember(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    const verified = verifySessionToken(token);
    if (verified && verified.role === 'member' && verified.sub) {
      (req as Request & { memberId?: string }).memberId = verified.sub;
      next();
      return;
    }
  }
  const cookieToken = getSessionCookieToken(req);
  if (cookieToken) {
    if (req.method !== 'GET' && !verifyCookieOrigin(req)) {
      res.status(403).json({ error: 'طلب غير موثوق المصدر.' });
      return;
    }
    const verified = verifySessionToken(cookieToken);
    if (verified && verified.role === 'member' && verified.sub) {
      (req as Request & { memberId?: string }).memberId = verified.sub;
      next();
      return;
    }
  }
  res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.' });
}

function cleanServerEnvValue(raw?: string): string {
  if (!raw) return '';
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getConfiguredSupabaseUrl(): string | null {
  return normalizeSupabaseUrl(
    process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL
  );
}

function isPlaceholderSupabaseKey(value: string): boolean {
  if (!value || value.length < 12) return true;
  const upper = value.toUpperCase();
  return (
    upper.includes('YOUR_SUPABASE') ||
    upper.includes('YOUR_PROJECT') ||
    upper.includes('MY_SUPABASE') ||
    upper.includes('REPLACE_ME') ||
    upper.includes('EXAMPLE')
  );
}

function inspectSupabaseJwtRole(key: string): string | null {
  if (!key.startsWith('eyJ')) return null;
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  try {
    const payloadRaw = Buffer.from(parts[1], 'base64url').toString('utf8');
    const parsed = JSON.parse(payloadRaw) as { role?: unknown };
    return typeof parsed.role === 'string' ? parsed.role : null;
  } catch {
    return null;
  }
}

function getSupabaseServiceKeyInfo(): {
  key: string | null;
  reason: 'ok' | 'missing' | 'placeholder' | 'wrong_key_type_anon';
} {
  const raw =
    cleanServerEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
    cleanServerEnvValue(process.env.SUPABASE_SERVICE_KEY) ||
    cleanServerEnvValue(process.env.SUPABASE_SECRET_KEY);
  if (!raw) return { key: null, reason: 'missing' };
  if (isPlaceholderSupabaseKey(raw)) return { key: null, reason: 'placeholder' };
  const jwtRole = inspectSupabaseJwtRole(raw);
  if (raw.startsWith('sb_publishable_') || jwtRole === 'anon') {
    return { key: null, reason: 'wrong_key_type_anon' };
  }
  return { key: raw, reason: 'ok' };
}

function getConfiguredSupabaseAnonKey(): string | null {
  const raw =
    cleanServerEnvValue(process.env.SUPABASE_ANON_KEY) ||
    cleanServerEnvValue(process.env.VITE_SUPABASE_ANON_KEY) ||
    cleanServerEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (!raw || isPlaceholderSupabaseKey(raw)) return null;
  return raw;
}

function normalizeSupabaseUrl(raw?: string): string | null {
  const cleaned = cleanServerEnvValue(raw);
  if (!cleaned || cleaned.includes('YOUR_PROJECT')) return null;
  let trimmed = cleaned;
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.hostname === 'supabase.com' ||
      parsed.hostname === 'app.supabase.com'
    ) {
      const match = parsed.pathname.match(
        /\/(?:dashboard\/)?project\/([a-z0-9]{10,30})/i
      );
      if (match) {
        return `https://${match[1]}.supabase.co`;
      }
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function isSupabaseUrlConfigured(): boolean {
  return Boolean(getConfiguredSupabaseUrl());
}

function isEphemeralServerlessEnv(): boolean {
  return Boolean(
    process.env.VERCEL === '1' ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME
  );
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const url = getConfiguredSupabaseUrl();
  const serviceInfo = getSupabaseServiceKeyInfo();
  if (!url || !serviceInfo.key) {
    return null;
  }
  return createClient(url, serviceInfo.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getSupabaseAnonOnlyClient(): SupabaseClient | null {
  const url = getConfiguredSupabaseUrl();
  const anonKey = getConfiguredSupabaseAnonKey();
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getSupabaseAuthClient(): SupabaseClient | null {
  const url = getConfiguredSupabaseUrl();
  const anonKey = getConfiguredSupabaseAnonKey();
  const serviceInfo = getSupabaseServiceKeyInfo();
  const key = anonKey || serviceInfo.key;
  if (!url || !key) {
    return null;
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getSupabaseClientFromRequestBearer(req: Request): SupabaseClient | null {
  const url = getConfiguredSupabaseUrl();
  const anonKey = getConfiguredSupabaseAnonKey();
  if (!url || !anonKey) {
    return null;
  }
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!token || verifySessionToken(token)) return null;
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getSupabaseAdminWriteClient(req: Request): SupabaseClient | null {
  return getSupabaseAdminClient() || getSupabaseClientFromRequestBearer(req);
}

function isMissingRelationError(
  err: { message?: string; code?: string } | null | undefined
): boolean {
  const code = String(err?.code || '').toUpperCase();
  const raw = String(err?.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    raw.includes('schema cache') ||
    raw.includes('could not find the table') ||
    (raw.includes('relation') && raw.includes('does not exist'))
  );
}

function toDeterministicPostUuid(rawId: string): string {
  const cleaned = String(rawId || '').trim();
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      cleaned
    )
  ) {
    return cleaned.toLowerCase();
  }
  const hash = crypto
    .createHash('sha256')
    .update(`zad-almuslim:post:${cleaned}`)
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(
    12,
    16
  )}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function postContentSignature(title: string, category: string, body: string): string {
  const bodyHash = crypto
    .createHash('sha256')
    .update(String(body || '').trim())
    .digest('hex');
  return `${String(title || '').trim()}::${String(category || '').trim()}::${bodyHash}`;
}

function collectSeedablePostsForSupabase(): StoredPost[] {
  const store = getContentStore();
  const byId = new Map<string, StoredPost>();
  const seenSignatures = new Set<string>();

  for (const p of DEFAULT_POSTS) {
    const title = String(p.title || '').trim();
    const category = String(p.category || '').trim() as ContentCategory;
    if (!title || !p.body) continue;
    const id = toDeterministicPostUuid(p.id);
    byId.set(id, {
      ...p,
      id,
      title,
      category,
      reference: p.reference ?? null,
      is_published: p.is_published !== false,
    });
    seenSignatures.add(postContentSignature(title, category, p.body));
  }

  for (const p of store.posts) {
    const title = String(p.title || '').trim();
    const category = String(p.category || '').trim() as ContentCategory;
    if (!title || !p.body) continue;
    const id = toDeterministicPostUuid(p.id || `${title}:${category}`);
    const sig = postContentSignature(title, category, p.body);
    if (!byId.has(id) && !seenSignatures.has(sig)) {
      byId.set(id, {
        ...p,
        id,
        title,
        category,
        reference: p.reference ?? null,
        is_published: p.is_published !== false,
      });
      seenSignatures.add(sig);
    }
  }

  return Array.from(byId.values());
}

function resolveSupabasePostsList(
  dbPosts: StoredPost[]
): Array<StoredPost & { isSample: boolean }> {
  if (dbPosts.length === 0) {
    return DEFAULT_POSTS.map((p) => ({ ...p, isSample: true }));
  }
  return dbPosts.map((p) => ({ ...p, isSample: false }));
}

function normalizeNoticesList(rawList: unknown[]): StoredNotice[] {
  const byId = new Map<string, StoredNotice>();
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.is_published === false) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const body = typeof item.body === 'string' ? item.body : '';
    const created_at =
      typeof item.created_at === 'string' && item.created_at.trim()
        ? item.created_at
        : new Date().toISOString();
    if (!id || !title) continue;
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        title,
        body,
        created_at,
        ...(item.isSample === true ? { isSample: true } : {}),
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const tDiff =
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
    return b.id.localeCompare(a.id);
  });
}

function syncStoreNoticesMirror(notices: StoredNotice[]): void {
  const real = normalizeNoticesList(notices).filter(
    (n) => !n.isSample && n.id !== 'notice-starter-1'
  );
  if (real.length === 0) return;
  const store = getContentStore();
  saveContentStore({
    ...store,
    notices: real.slice(0, 50),
  });
}

function formatSupabaseDbError(
  err: { message?: string; code?: string } | null | undefined,
  fallback: string
): { status: number; message: string } {
  const raw = err?.message || '';
  const code = err?.code || '';
  if (
    code === '42501' ||
    raw.toLowerCase().includes('row-level security') ||
    raw.toLowerCase().includes('permission denied')
  ) {
    return {
      status: 403,
      message:
        'رفضت قاعدة البيانات العملية بسبب صلاحيات RLS. تأكد من أن حسابك يمتلك role = admin ومن تشغيل ملف الترقية SQL في Supabase.',
    };
  }
  return {
    status: 500,
    message: raw ? `${fallback}: ${raw}` : fallback,
  };
}

function validatePostBody(raw: unknown): {
  title: string;
  body: string;
  category: ContentCategory;
  reference: string | null;
  is_published: boolean;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const body = typeof obj.body === 'string' ? obj.body.trim() : '';
  const category = typeof obj.category === 'string' ? obj.category.trim() : '';
  const reference =
    typeof obj.reference === 'string' && obj.reference.trim()
      ? obj.reference.trim().slice(0, 140)
      : null;
  const is_published =
    typeof obj.is_published === 'boolean' ? obj.is_published : true;

  if (!title || title.length > 200 || !body || body.length > 15000) {
    return null;
  }
  if (!ALLOWED_CATEGORIES.includes(category as ContentCategory)) {
    return null;
  }

  return {
    title,
    body,
    category: category as ContentCategory,
    reference,
    is_published,
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));
  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate'
    );
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // Digital Asset Links for Android TWA (Trusted Web Activity) verification
  router.get('/assetlinks', (_req: Request, res: Response) => {
    const packageName =
      (process.env.TWA_PACKAGE_NAME || 'com.zadalmuslim.app').trim() ||
      'com.zadalmuslim.app';
    const rawEnv = (
      process.env.TWA_SHA256_FINGERPRINT ||
      process.env.ANDROID_TWA_SHA256 ||
      ''
    ).trim();

    const envFingerprints = rawEnv
      .split(/[\s,;]+/)
      .map((item) => item.trim().toUpperCase())
      .map((item) => {
        if (/^[0-9A-F]{64}$/.test(item)) {
          return item.match(/.{2}/g)?.join(':') || item;
        }
        return item;
      })
      .filter((item) => /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/.test(item));

    if (envFingerprints.length > 0) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json([
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: packageName,
            sha256_cert_fingerprints: envFingerprints,
          },
        },
      ]);
      return;
    }

    const candidates = [
      path.resolve(process.cwd(), 'public', '.well-known', 'assetlinks.json'),
      path.resolve(process.cwd(), 'dist', '.well-known', 'assetlinks.json'),
    ];
    for (const filePath of candidates) {
      try {
        if (fs.existsSync(filePath)) {
          const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
          if (Array.isArray(parsed)) {
            res.setHeader('Cache-Control', 'public, max-age=300');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.json(parsed);
            return;
          }
        }
      } catch {
        // Ignore malformed local fallback
      }
    }

    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: [],
        },
      },
    ]);
  });

  // Scoped ETag-keyed memory cache for /api/content (revalidated against DB fingerprint on every request)
  const CONTENT_RESPONSE_CACHE_TTL_MS = 30_000;
  const CONTENT_RESPONSE_CACHE_MAX_ENTRIES = 6;
  const contentResponseCache = new Map<
    string,
    {
      expiresAt: number;
      body: {
        source: 'supabase' | 'server-store';
        hasDatabasePosts: boolean;
        noticesAuthoritative: boolean;
        posts: unknown[];
        notices: unknown[];
      };
    }
  >();

  function getContentCacheEntry(etag: string) {
    const entry = contentResponseCache.get(etag);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      contentResponseCache.delete(etag);
      return null;
    }
    return entry.body;
  }

  function setContentCacheEntry(
    etag: string,
    body: {
      source: 'supabase' | 'server-store';
      hasDatabasePosts: boolean;
      noticesAuthoritative: boolean;
      posts: unknown[];
      notices: unknown[];
    }
  ) {
    if (contentResponseCache.size >= CONTENT_RESPONSE_CACHE_MAX_ENTRIES) {
      const oldestKey = contentResponseCache.keys().next().value;
      if (oldestKey) contentResponseCache.delete(oldestKey);
    }
    contentResponseCache.set(etag, {
      expiresAt: Date.now() + CONTENT_RESPONSE_CACHE_TTL_MS,
      body,
    });
  }

  function getContentClientScope(
    req: Request,
    candidateKind: 'admin' | 'bearer' | 'anon',
    canReadNotifications: boolean
  ): string {
    const cookies = parseCookies(req);
    const hasBearer = Boolean(
      typeof req.headers.authorization === 'string' &&
        req.headers.authorization.startsWith('Bearer ')
    );
    const hasSessionCookie = Boolean(cookies[SESSION_COOKIE_NAME]);
    const hasGuestCookie = Boolean(cookies[GUEST_DEVICE_COOKIE_NAME]);
    // Isolate guest vs member vs admin vs anon caches explicitly
    let bucket = 'anon';
    if (hasSessionCookie || hasBearer) {
      bucket = hasGuestCookie && !hasBearer ? 'guest-session' : 'auth-session';
    } else if (hasGuestCookie) {
      bucket = 'guest';
    }
    return `${candidateKind}:${canReadNotifications ? 'notices' : 'nonotices'}:${bucket}`;
  }

  function matchesIfNoneMatch(headerValue: unknown, etag: string): boolean {
    if (typeof headerValue !== 'string' || !headerValue.trim()) return false;
    const normalizedTarget = etag.replace(/^W\//i, '').trim();
    return headerValue
      .split(',')
      .map((part) => part.trim())
      .some((part) => {
        if (part === '*') return true;
        return part === etag || part.replace(/^W\//i, '').trim() === normalizedTarget;
      });
  }

  function applyContentCacheHeaders(res: Response, etag: string | null): void {
    res.setHeader('Cache-Control', 'private, no-cache, must-revalidate');
    res.setHeader('Vary', 'Authorization, Cookie');
    res.removeHeader('Pragma');
    if (etag) {
      res.setHeader('ETag', etag);
    }
  }

  async function computeSupabaseContentEtag(params: {
    client: SupabaseClient;
    canReadNotifications: boolean;
    scope: string;
  }): Promise<{ etag: string | null; noticesReadable: boolean }> {
    const { client, canReadNotifications, scope } = params;
    try {
      const [postsCountRes, postsMaxUpdRes, postsMaxCrtRes, noticesPair] =
        await Promise.all([
          client
            .from('posts')
            .select('id', { count: 'exact', head: true })
            .eq('is_published', true),
          client
            .from('posts')
            .select('id, updated_at')
            .eq('is_published', true)
            .order('updated_at', { ascending: false })
            .limit(1),
          client
            .from('posts')
            .select('id, created_at')
            .eq('is_published', true)
            .order('created_at', { ascending: false })
            .limit(1),
          canReadNotifications
            ? Promise.all([
                client.from('notifications').select('id', { count: 'exact', head: true }),
                client
                  .from('notifications')
                  .select('id, created_at')
                  .order('created_at', { ascending: false })
                  .limit(1),
              ])
            : Promise.resolve(null),
        ]);

      // Fail open (no 304) if any posts fingerprint query failed or count/updated_at cannot be guaranteed
      if (postsCountRes.error || postsMaxUpdRes.error || postsMaxCrtRes.error) {
        return { etag: null, noticesReadable: false };
      }
      const pCount = postsCountRes.count;
      if (typeof pCount !== 'number' || !Number.isFinite(pCount)) {
        return { etag: null, noticesReadable: false };
      }

      const topUpd = Array.isArray(postsMaxUpdRes.data)
        ? (postsMaxUpdRes.data[0] as { id?: string; updated_at?: string } | undefined)
        : undefined;
      const topCrt = Array.isArray(postsMaxCrtRes.data)
        ? (postsMaxCrtRes.data[0] as { id?: string; created_at?: string } | undefined)
        : undefined;

      if (pCount > 0 && (!topUpd?.id || !topUpd?.updated_at || !topCrt?.id || !topCrt?.created_at)) {
        return { etag: null, noticesReadable: false };
      }

      let nPart = 'no-notices';
      let noticesReadable = false;
      if (canReadNotifications && noticesPair) {
        const [nCountRes, nMaxRes] = noticesPair;
        if (nCountRes.error || nMaxRes.error || typeof nCountRes.count !== 'number') {
          // Cannot verify notices freshness safely -> disable 304 for this request
          return { etag: null, noticesReadable: false };
        }
        const topNotice = Array.isArray(nMaxRes.data)
          ? (nMaxRes.data[0] as { id?: string; created_at?: string } | undefined)
          : undefined;
        nPart = `n:${nCountRes.count}:${topNotice?.id || ''}:${topNotice?.created_at || ''}`;
        noticesReadable = true;
      }

      const rawFingerprint = [
        'v1',
        scope,
        `p:${pCount}`,
        `u:${topUpd?.id || ''}:${topUpd?.updated_at || ''}`,
        `c:${topCrt?.id || ''}:${topCrt?.created_at || ''}`,
        nPart,
      ].join('|');

      const hash = crypto
        .createHash('sha256')
        .update(rawFingerprint)
        .digest('hex')
        .slice(0, 20);
      return { etag: `W/"c-${hash}"`, noticesReadable };
    } catch {
      return { etag: null, noticesReadable: false };
    }
  }

  // Public content read (serves Supabase first, supports safe ETag/304, falls back cleanly to server-store)
  router.get('/content', async (req: Request, res: Response) => {
    const sbAdmin = getSupabaseAdminClient();
    const sbBearer = getSupabaseClientFromRequestBearer(req);
    const sbAnon = getSupabaseAnonOnlyClient();
    const serviceInfo = getSupabaseServiceKeyInfo();
    const urlConfigured = Boolean(getConfiguredSupabaseUrl());

    const candidates: Array<{
      kind: 'admin' | 'bearer' | 'anon';
      client: SupabaseClient;
      canReadNotifications: boolean;
    }> = [];
    if (sbAdmin) {
      candidates.push({ kind: 'admin', client: sbAdmin, canReadNotifications: true });
    }
    if (sbBearer) {
      candidates.push({ kind: 'bearer', client: sbBearer, canReadNotifications: true });
    }
    if (sbAnon) {
      candidates.push({ kind: 'anon', client: sbAnon, canReadNotifications: false });
    }

    let lastFailureReason = !urlConfigured
      ? 'missing_supabase_url'
      : candidates.length === 0
      ? `service_key_${serviceInfo.reason}_and_missing_anon_key`
      : 'unknown';

    for (const candidate of candidates) {
      try {
        const scope = getContentClientScope(
          req,
          candidate.kind,
          candidate.canReadNotifications
        );
        const { etag } = await computeSupabaseContentEtag({
          client: candidate.client,
          canReadNotifications: candidate.canReadNotifications,
          scope,
        });

        // Fast 304 path: skips full posts.select('*') (512 KB) completely on Supabase!
        if (etag && matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
          applyContentCacheHeaders(res, etag);
          res.status(304).end();
          return;
        }

        // Reuse serialized payload on same warm instance only when freshly verified ETag matches
        if (etag) {
          const cachedBody = getContentCacheEntry(etag);
          if (cachedBody) {
            applyContentCacheHeaders(res, etag);
            res.json(cachedBody);
            return;
          }
        }

        const readPostsFromCandidate = async () => {
          const primary = await candidate.client
            .from('posts')
            .select('*')
            .eq('is_published', true)
            .order('created_at', { ascending: false });

          if (!primary.error) {
            return { data: primary.data, error: null };
          }
          const code = String(primary.error.code || '').toUpperCase();
          const msg = String(primary.error.message || '').toLowerCase();
          if (code === '42703' || (msg.includes('column') && msg.includes('does not exist'))) {
            const compat = await candidate.client.from('posts').select('*');
            if (!compat.error && Array.isArray(compat.data)) {
              const filtered = (compat.data as StoredPost[])
                .filter((p) => p && p.is_published !== false)
                .sort((a, b) =>
                  String(b.created_at || '').localeCompare(String(a.created_at || ''))
                );
              return { data: filtered, error: null };
            }
            return { data: null, error: compat.error || primary.error };
          }
          return { data: null, error: primary.error };
        };

        const readNoticesFromCandidate = async () => {
          if (!candidate.canReadNotifications) {
            return { data: null, error: { code: 'AUTH_REQUIRED', message: 'auth_required_for_notices' } };
          }
          const primary = await candidate.client
            .from('notifications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(50);
          if (!primary.error) {
            return { data: primary.data, error: null };
          }
          const code = String(primary.error.code || '').toUpperCase();
          const msg = String(primary.error.message || '').toLowerCase();
          if (code === '42703' || (msg.includes('column') && msg.includes('does not exist'))) {
            const compat = await candidate.client.from('notifications').select('*').limit(50);
            return { data: compat.data, error: compat.error };
          }
          return { data: null, error: primary.error };
        };

        const [postsRes, noticesQueryRes] = await Promise.all([
          readPostsFromCandidate(),
          readNoticesFromCandidate(),
        ]);

        if (!postsRes.error) {
          const dbPosts = (postsRes.data ?? []) as StoredPost[];
          const resolvedPosts = resolveSupabasePostsList(dbPosts);
          const nErr = noticesQueryRes.error;
          const noticesData = noticesQueryRes.data;

          if (candidate.canReadNotifications && !nErr && Array.isArray(noticesData)) {
            const dbNotices = normalizeNoticesList(noticesData);
            if (dbNotices.length > 0) {
              syncStoreNoticesMirror(dbNotices);
            }
            const resolvedNotices =
              dbNotices.length > 0
                ? dbNotices
                : DEFAULT_NOTICES.map((n) => ({ ...n, isSample: true }));

            const body = {
              source: 'supabase' as const,
              hasDatabasePosts: dbPosts.length > 0,
              noticesAuthoritative: true,
              posts: resolvedPosts,
              notices: resolvedNotices,
            };
            if (etag) setContentCacheEntry(etag, body);
            applyContentCacheHeaders(res, etag);
            res.json(body);
            return;
          }

          if (candidate.canReadNotifications && nErr) {
            console.warn('[api/content] notifications read warning:', {
              role: candidate.kind,
              code: (nErr as { code?: string }).code || 'unknown',
            });
          }

          const store = getContentStore();
          const storeRealNotices = normalizeNoticesList(store.notices).filter(
            (n) => !n.isSample && n.id !== 'notice-starter-1'
          );
          const fallbackNotices =
            storeRealNotices.length > 0
              ? storeRealNotices
              : DEFAULT_NOTICES.map((n) => ({ ...n, isSample: true }));

          const body = {
            source: 'supabase' as const,
            hasDatabasePosts: dbPosts.length > 0,
            noticesAuthoritative: false,
            posts: resolvedPosts,
            notices: fallbackNotices,
          };
          if (etag) setContentCacheEntry(etag, body);
          applyContentCacheHeaders(res, etag);
          res.json(body);
          return;
        }

        const errCode = String(postsRes.error.code || 'query_error');
        lastFailureReason = `${candidate.kind}:${errCode}`;
        console.warn('[api/content] Supabase posts read failed:', {
          role: candidate.kind,
          code: errCode,
          serviceKeyState: serviceInfo.reason,
        });
      } catch (err) {
        lastFailureReason = `${candidate.kind}:exception`;
        console.warn('[api/content] Supabase exception:', {
          role: candidate.kind,
          message: err instanceof Error ? err.message.slice(0, 120) : 'unknown_error',
        });
      }
    }

    res.setHeader('X-Content-Fallback-Reason', lastFailureReason);
    const store = getContentStore();
    const published = store.posts.filter((p) => p.is_published !== false);
    const storeRealNotices = normalizeNoticesList(store.notices).filter(
      (n) => !n.isSample && n.id !== 'notice-starter-1'
    );
    const hasCustomLocalNotices = storeRealNotices.length > 0;
    const noticesOut = hasCustomLocalNotices
      ? storeRealNotices
      : DEFAULT_NOTICES.map((n) => ({ ...n, isSample: true }));
    const localScope = getContentClientScope(req, 'anon', hasCustomLocalNotices);
    const localHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          s: localScope,
          p: published.map((p) => [p.id, p.updated_at || p.created_at || '']),
          n: noticesOut.map((n) => [n.id, n.created_at || '']),
        })
      )
      .digest('hex')
      .slice(0, 20);
    const localEtag = `W/"c-local-${localHash}"`;

    if (matchesIfNoneMatch(req.headers['if-none-match'], localEtag)) {
      applyContentCacheHeaders(res, localEtag);
      res.status(304).end();
      return;
    }

    applyContentCacheHeaders(res, localEtag);
    res.json({
      source: 'server-store',
      hasDatabasePosts: published.length > 0,
      noticesAuthoritative: hasCustomLocalNotices && !isSupabaseUrlConfigured(),
      posts: published,
      notices: noticesOut,
    });
  });

  // Admin passcode status
  router.get('/admin/status', (_req: Request, res: Response) => {
    const envPasscode = getEnvPasscode();
    if (envPasscode) {
      res.json({ configured: true, mode: 'env' });
      return;
    }
    const authStore = getAuthStore();
    if (authStore.passcodeHash) {
      res.json({ configured: true, mode: 'claimed' });
      return;
    }
    res.json({ configured: false, mode: 'unclaimed' });
  });

  // One-time first-run admin passcode setup (locks automatically once claimed or when env is set)
  router.post('/admin/setup', (req: Request, res: Response) => {
    if (!checkAuthRateLimit(req, 'admin-setup', 12, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح به. انتظر قليلاً وحاول مجدداً.' });
      return;
    }
    if (getEnvPasscode()) {
      res.status(409).json({
        error: 'تم تعيين رمز مرور الأدمن عبر متغير البيئة ADMIN_PASSCODE.',
      });
      return;
    }
    const existing = getAuthStore();
    if (existing.passcodeHash) {
      res.status(409).json({
        error: 'تم إعداد رمز مرور الأدمن مسبقاً. استخدم تسجيل الدخول برمز المرور.',
      });
      return;
    }

    const rawPasscode =
      req.body && typeof req.body.passcode === 'string'
        ? req.body.passcode.trim()
        : '';
    if (rawPasscode.length < 4 || rawPasscode.length > 128) {
      res.status(400).json({
        error: 'يجب أن يتكون رمز المرور من 4 خانات على الأقل.',
      });
      return;
    }

    saveAuthStore({ passcodeHash: hashSecret(rawPasscode) });
    const token = signSessionToken({ role: 'admin' });
    setSessionCookie(req, res, token);
    res.status(201).json({ token });
  });

  // Admin passcode login
  router.post('/admin/login', (req: Request, res: Response) => {
    if (!checkAuthRateLimit(req, 'admin-login', 12, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'تم تجاوز عدد محاولات تسجيل الدخول. يرجى الانتظار ١٥ دقيقة.' });
      return;
    }
    const envPasscode = getEnvPasscode();
    const authStore = getAuthStore();
    if (!envPasscode && !authStore.passcodeHash) {
      res.status(409).json({
        error: 'لم يتم إعداد رمز مرور الأدمن بعد. يرجى تعيين الرمز أولاً.',
      });
      return;
    }

    const rawPasscode =
      req.body && typeof req.body.passcode === 'string'
        ? req.body.passcode.trim()
        : '';
    if (!rawPasscode) {
      res.status(400).json({ error: 'يرجى إدخال رمز مرور الأدمن.' });
      return;
    }

    if (!verifyAdminPasscode(rawPasscode)) {
      res.status(401).json({ error: 'رمز مرور الأدمن غير صحيح.' });
      return;
    }

    const token = signSessionToken({ role: 'admin' });
    setSessionCookie(req, res, token);
    res.json({ token });
  });

  router.get('/admin/verify', requireAdmin, (_req: Request, res: Response) => {
    res.json({ valid: true });
  });

  // Restore & smoothly refresh current session across reloads / browser reopen
  router.get('/auth/session', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : null;
    const rawToken = bearerToken || getSessionCookieToken(req);

    if (!rawToken) {
      res.json({ authenticated: false });
      return;
    }

    const verified = verifySessionToken(rawToken);
    if (!verified) {
      clearSessionCookie(req, res);
      res.json({ authenticated: false });
      return;
    }

    // Rolling refresh when < 3 days remain
    let activeToken = rawToken;
    const remainingMs = verified.exp - Date.now();
    const maxLife =
      verified.role === 'guest'
        ? GUEST_SESSION_MAX_LIFETIME_MS
        : SESSION_MAX_LIFETIME_MS;
    if (
      remainingMs < 3 * 24 * 60 * 60 * 1000 &&
      Date.now() + 60 * 1000 < verified.sessionStart + maxLife
    ) {
      activeToken = signSessionToken({
        role: verified.role,
        sub: verified.sub,
        email: verified.email,
        sessionStart: verified.sessionStart,
      });
      if (verified.role === 'guest') {
        setGuestSessionCookie(req, res, activeToken);
      } else {
        setSessionCookie(req, res, activeToken);
      }
    }

    if (verified.role === 'admin') {
      res.json({
        authenticated: true,
        role: 'admin',
        token: activeToken,
        user: {
          id: 'passcode-admin',
          email: 'إدارة زاد المسلم',
          full_name: 'مدير المنصة',
          role: 'admin',
        },
      });
      return;
    }

    if (verified.role === 'guest' && verified.sub) {
      const sbAdmin = getSupabaseAdminClient();
      const record = await resolveGuestRecordById(sbAdmin, verified.sub);
      if (record?.converted_user_id) {
        clearSessionCookie(req, res);
        res.json({ authenticated: false });
        return;
      }
      void touchGuestLastSeenThrottled(sbAdmin, verified.sub);
      res.json({
        authenticated: true,
        role: 'guest',
        token: activeToken,
        user: {
          id: verified.sub,
          email: verified.sub,
          phone: null,
          full_name: record?.display_name || 'زائر',
          avatar_url: null,
          role: 'guest',
          country_code: record?.country_code || null,
          timezone: record?.timezone || null,
        },
      });
      return;
    }

    const store = getMembersStore();
    const member = store.members.find(
      (m) => m.id === verified.sub || m.phone === verified.email
    );
    let phone = member?.phone || verified.email || '';
    const userId = member?.id || verified.sub || phone;
    let effectiveRole: 'admin' | 'member' = 'member';
    let dbFullName = pickRealMemberName(member?.full_name);
    let dbAvatar = pickValidAvatar(member?.avatar_url);
    let countryCode: string | null = member?.country_code || null;
    let timezone: string | null = member?.timezone || null;

    const sbAdmin = getSupabaseAdminClient();
    if (sbAdmin && userId) {
      try {
        const sbDetails = await resolveMemberDetailsFromSupabase(sbAdmin, userId, {
          phone,
          fullName: dbFullName,
          avatarUrl: dbAvatar,
          countryCode,
          timezone,
        });
        effectiveRole = sbDetails.role;
        dbFullName = sbDetails.fullName || dbFullName;
        dbAvatar = sbDetails.avatarUrl || dbAvatar;
        if (sbDetails.phone) phone = sbDetails.phone;
        countryCode = sbDetails.countryCode || countryCode;
        timezone = sbDetails.timezone || timezone;
      } catch {
        // Ignore non-fatal Supabase profile sync failure
      }
    }

    res.json({
      authenticated: true,
      role: effectiveRole,
      token: activeToken,
      user: {
        id: userId,
        phone,
        email: phone,
        full_name: dbFullName,
        avatar_url: dbAvatar,
        role: effectiveRole,
        country_code: countryCode,
        timezone,
      },
    });
  });

  router.post('/auth/logout', (req: Request, res: Response) => {
    if (!verifyCookieOrigin(req)) {
      res.status(403).json({ error: 'طلب غير موثوق المصدر.' });
      return;
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Member registration by name + international/Egyptian phone + password (always role = 'member')
  router.post('/member/register', async (req: Request, res: Response) => {
    if (!checkAuthRateLimit(req, 'member-register', 30, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'تم تجاوز عدد محاولات التسجيل المسموح بها. يرجى الانتظار قليلاً.' });
      return;
    }
    try {
      const obj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const phoneInfo = normalizeAndValidatePhone(obj.phone, obj.countryCode);
      const password = typeof obj.password === 'string' ? obj.password : '';
      const fullName =
        typeof obj.fullName === 'string' ? obj.fullName.trim().slice(0, 100) : '';
      const countryCode = phoneInfo.ok ? phoneInfo.countryCode : null;
      const timezone =
        sanitizeOptionalTimezone(obj.timezone) ||
        getCountryByCode(countryCode)?.timezones[0]?.value ||
        null;

      if (fullName.length < 2) {
        res.status(400).json({ error: 'يرجى إدخال اسمك (حرفين على الأقل).' });
        return;
      }
      if (!phoneInfo.ok) {
        res.status(400).json({
          error: phoneInfo.error || 'يرجى إدخال رقم هاتف صحيح.',
        });
        return;
      }
      const phone = phoneInfo.canonicalPhone;
      if (password.length < 6 || password.length > 128) {
        res
          .status(400)
          .json({ error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.' });
        return;
      }

      const rawAvatar = obj.avatarDataUrl;
      let avatarUrl: string | null = null;
      if (typeof rawAvatar === 'string' && rawAvatar.trim().length > 0) {
        avatarUrl = validateAndNormalizeAvatarDataUrl(rawAvatar);
        if (!avatarUrl) {
          res.status(400).json({
            error:
              'يرجى اختيار صورة صالحة بصيغة JPG أو PNG أو WebP وبحجم أقل من 512 كيلوبايت.',
          });
          return;
        }
      }

      const store = getMembersStore();
      if (
        store.members.some(
          (m) =>
            phoneInfo.lookupPhones.includes(m.phone) ||
            phoneInfo.lookupEmails.includes(phoneToInternalEmail(m.phone))
        )
      ) {
        res.status(409).json({
          error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
          code: 'PHONE_EXISTS',
        });
        return;
      }

      const primaryInternalEmail = phoneInfo.lookupEmails[0] || phoneToInternalEmail(phone);
      let memberId: string = crypto.randomUUID();

      // Sync with Supabase Auth when configured so accounts persist across container/serverless restarts
      const sbAdmin = getSupabaseAdminClient();
      if (sbAdmin) {
        // Cross-format duplicate check (prevents Egypt 010... vs +2010... duplicates)
        try {
          for (const candidatePhone of phoneInfo.lookupPhones) {
            const { data: existingByPhone } = await sbAdmin
              .from('profiles')
              .select('id')
              .eq('phone', candidatePhone)
              .maybeSingle();
            if (existingByPhone?.id) {
              res.status(409).json({
                error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
                code: 'PHONE_EXISTS',
              });
              return;
            }
          }
          for (const candidateEmail of phoneInfo.lookupEmails) {
            const { data: existingByEmail } = await sbAdmin
              .from('profiles')
              .select('id')
              .eq('email', candidateEmail)
              .maybeSingle();
            if (existingByEmail?.id) {
              res.status(409).json({
                error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
                code: 'PHONE_EXISTS',
              });
              return;
            }
          }
        } catch {
          // Proceed to Auth createUser which also enforces unique email
        }

        try {
          const { data: createdSb, error: sbErr } = await sbAdmin.auth.admin.createUser({
            email: primaryInternalEmail,
            password,
            email_confirm: true,
            user_metadata: {
              phone,
              full_name: fullName,
              country_code: countryCode,
              ...(timezone ? { timezone } : {}),
              ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
            },
          });
          if (sbErr) {
            const msg = sbErr.message.toLowerCase();
            if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
              res.status(409).json({
                error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
                code: 'PHONE_EXISTS',
              });
              return;
            }
          } else if (createdSb.user?.id) {
            memberId = createdSb.user.id;
            try {
              const { error: upsertErr } = await sbAdmin.from('profiles').upsert(
                {
                  id: memberId,
                  email: primaryInternalEmail,
                  phone,
                  full_name: fullName,
                  ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
                  role: 'member',
                },
                { onConflict: 'id' }
              );
              if (upsertErr && avatarUrl) {
                await sbAdmin.from('profiles').upsert(
                  {
                    id: memberId,
                    email: primaryInternalEmail,
                    phone,
                    full_name: fullName,
                    role: 'member',
                  },
                  { onConflict: 'id' }
                );
              }
            } catch {
              // Non-fatal if profiles table is pending
            }
          }
        } catch {
          // Proceed with local store even if Supabase admin call fails
        }
      }

      const created: StoredMember = {
        id: memberId,
        phone,
        email: phone,
        full_name: fullName,
        avatar_url: avatarUrl,
        country_code: countryCode,
        timezone,
        role: 'member',
        passwordHash: hashSecret(password),
        created_at: new Date().toISOString(),
      };

      saveMembersStore({
        members: [
          created,
          ...store.members.filter((m) => !phoneInfo.lookupPhones.includes(m.phone)),
        ],
      });

      // Check if caller currently has an active guest session and migrate their progress safely
      const currentAuth = await resolveAuthenticatedUser(req, sbAdmin);
      let guestMigrated = false;
      if (currentAuth?.role === 'guest' && currentAuth.userId.startsWith('guest_')) {
        guestMigrated = await migrateGuestDataToMember({
          sb: sbAdmin,
          guestId: currentAuth.userId,
          memberId: created.id,
          memberName: created.full_name,
          avatarUrl,
        });
        clearGuestDeviceCookie(req, res);
      }

      const referralInput = normalizeReferralCode(obj.referralCode);
      await ensureUserGamification({
        sb: sbAdmin,
        getLocalStore: getGamificationStore,
        saveLocalStore: saveGamificationStore,
        userId: created.id,
        displayName: created.full_name,
        avatarUrl,
      });

      let referralMessage: string | null = null;
      if (referralInput) {
        const refRes = await claimFriendReferral({
          sb: sbAdmin,
          getLocalStore: getGamificationStore,
          saveLocalStore: saveGamificationStore,
          userId: created.id,
          displayName: created.full_name,
          avatarUrl,
          referralCode: referralInput,
        });
        if (refRes.ok) {
          referralMessage = refRes.message;
        }
      }

      const token = signSessionToken({
        role: 'member',
        sub: created.id,
        email: created.phone,
      });
      setSessionCookie(req, res, token);

      let supabaseSession: {
        access_token: string;
        refresh_token: string;
      } | null = null;
      const sbAuth = getSupabaseAuthClient();
      if (sbAuth) {
        try {
          const { data: sbSignIn } = await sbAuth.auth.signInWithPassword({
            email: primaryInternalEmail,
            password,
          });
          if (
            sbSignIn.session?.access_token &&
            sbSignIn.session?.refresh_token
          ) {
            supabaseSession = {
              access_token: sbSignIn.session.access_token,
              refresh_token: sbSignIn.session.refresh_token,
            };
          }
        } catch {
          // Non-fatal if Supabase Auth isn't active
        }
      }

      res.status(201).json({
        token,
        supabaseSession,
        referralMessage,
        guestMigrated,
        user: {
          id: created.id,
          phone: created.phone,
          email: created.phone,
          full_name: created.full_name,
          avatar_url: avatarUrl,
          country_code: countryCode,
          timezone,
          role: 'member',
        },
      });
    } catch {
      res.status(500).json({
        error: 'حدث خطأ داخلي أثناء إنشاء الحساب، يرجى المحاولة مرة أخرى.',
      });
    }
  });

  // Member login by international or legacy Egyptian phone + password
  router.post('/member/login', async (req: Request, res: Response) => {
    try {
      const obj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const phoneInfo = normalizeAndValidatePhone(obj.phone, obj.countryCode);
      const password = typeof obj.password === 'string' ? obj.password : '';

      if (!phoneInfo.ok) {
        res.status(400).json({
          error: phoneInfo.error || 'يرجى إدخال رقم هاتف صحيح.',
        });
        return;
      }
      if (!password) {
        res.status(400).json({ error: 'يرجى إدخال كلمة المرور.' });
        return;
      }

      if (!checkAuthRateLimit(req, 'member-login', 30, 15 * 60 * 1000)) {
        res.status(429).json({ error: 'تم تجاوز عدد محاولات تسجيل الدخول. يرجى الانتظار قليلاً.' });
        return;
      }
      const store = getMembersStore();
      let member = store.members.find(
        (m) =>
          phoneInfo.lookupPhones.includes(m.phone) ||
          phoneInfo.lookupEmails.includes(phoneToInternalEmail(m.phone))
      );
      let matchedEmail =
        (member ? phoneToInternalEmail(member.phone) : null) ||
        phoneInfo.lookupEmails[0] ||
        phoneToInternalEmail(phoneInfo.canonicalPhone);

      if (!member) {
        // Check Supabase Auth across legacy & E.164 email candidates
        const sbAuth = getSupabaseAuthClient();
        if (sbAuth) {
          try {
            let signedInUser: {
              id: string;
              email?: string;
              created_at?: string;
              user_metadata?: Record<string, unknown>;
            } | null = null;
            let sawInvalidLogin = false;

            for (const candidateEmail of phoneInfo.lookupEmails) {
              const { data: signInData, error: signInErr } =
                await sbAuth.auth.signInWithPassword({
                  email: candidateEmail,
                  password,
                });
              if (!signInErr && signInData.user) {
                signedInUser = signInData.user;
                matchedEmail = candidateEmail;
                break;
              }
              if (
                signInErr &&
                signInErr.message.toLowerCase().includes('invalid login')
              ) {
                sawInvalidLogin = true;
              }
            }

            if (signedInUser) {
              const meta = (signedInUser.user_metadata || {}) as Record<
                string,
                unknown
              >;
              const resolvedPhone =
                (typeof meta.phone === 'string' && meta.phone.trim()) ||
                phoneInfo.canonicalPhone;
              const syncedMember: StoredMember = {
                id: signedInUser.id,
                phone: resolvedPhone,
                email: resolvedPhone,
                full_name:
                  typeof meta.full_name === 'string' ? meta.full_name : '',
                avatar_url:
                  typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
                country_code:
                  sanitizeCountryCode(meta.country_code) || phoneInfo.countryCode,
                timezone: sanitizeOptionalTimezone(meta.timezone),
                role: 'member',
                passwordHash: hashSecret(password),
                created_at:
                  signedInUser.created_at || new Date().toISOString(),
              };
              saveMembersStore({
                members: [
                  syncedMember,
                  ...store.members.filter(
                    (m) => !phoneInfo.lookupPhones.includes(m.phone)
                  ),
                ],
              });
              member = syncedMember;
            } else if (sawInvalidLogin) {
              const sbAdmin = getSupabaseAdminClient();
              if (sbAdmin) {
                let existsInSb = false;
                for (const candidateEmail of phoneInfo.lookupEmails) {
                  const { data: byEmail } = await sbAdmin
                    .from('profiles')
                    .select('id')
                    .eq('email', candidateEmail)
                    .maybeSingle();
                  if (byEmail) {
                    existsInSb = true;
                    break;
                  }
                }
                if (!existsInSb) {
                  for (const candidatePhone of phoneInfo.lookupPhones) {
                    const { data: byPhone } = await sbAdmin
                      .from('profiles')
                      .select('id')
                      .eq('phone', candidatePhone)
                      .maybeSingle();
                    if (byPhone) {
                      existsInSb = true;
                      break;
                    }
                  }
                }
                if (existsInSb) {
                  res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
                  return;
                }
              }
            }
          } catch {
            // Fall through to USER_NOT_FOUND
          }
        }
      }

      if (!member) {
        res.status(404).json({
          error: 'رقم الهاتف غير مسجل بعد. اختر «إنشاء حساب جديد» وأدخل اسمك للدخول فوراً.',
          code: 'USER_NOT_FOUND',
        });
        return;
      }

      if (!verifyScryptHash(password, member.passwordHash)) {
        let verifiedViaSupabase = false;
        const sbAuthFallback = getSupabaseAuthClient();
        if (sbAuthFallback) {
          try {
            const candidateEmails = Array.from(
              new Set([matchedEmail, ...phoneInfo.lookupEmails])
            );
            for (const cand of candidateEmails) {
              const { data: sbCheck, error: sbCheckErr } =
                await sbAuthFallback.auth.signInWithPassword({
                  email: cand,
                  password,
                });
              if (!sbCheckErr && sbCheck.user) {
                verifiedViaSupabase = true;
                matchedEmail = cand;
                const refreshed = getMembersStore();
                const idx = refreshed.members.findIndex((m) => m.id === member!.id);
                if (idx >= 0) {
                  refreshed.members[idx] = {
                    ...refreshed.members[idx],
                    passwordHash: hashSecret(password),
                  };
                  saveMembersStore(refreshed);
                }
                break;
              }
            }
          } catch {
            // Fall through to 401
          }
        }
        if (!verifiedViaSupabase) {
          res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
          return;
        }
      }

      let effectiveRole: 'admin' | 'member' = 'member';
      let effectiveName = pickRealMemberName(member.full_name);
      let effectiveAvatar = pickValidAvatar(member.avatar_url);
      let effectiveCountryCode: string | null =
        member.country_code || phoneInfo.countryCode;
      let effectiveTimezone: string | null = member.timezone || null;
      const sbAdminForRole = getSupabaseAdminClient();
      if (sbAdminForRole) {
        try {
          const sbDetails = await resolveMemberDetailsFromSupabase(
            sbAdminForRole,
            member.id,
            {
              phone: member.phone,
              fullName: effectiveName,
              avatarUrl: effectiveAvatar,
              countryCode: effectiveCountryCode,
              timezone: effectiveTimezone,
            }
          );
          effectiveRole = sbDetails.role;
          effectiveName = sbDetails.fullName || effectiveName;
          effectiveAvatar = sbDetails.avatarUrl || effectiveAvatar;
          effectiveCountryCode = sbDetails.countryCode || effectiveCountryCode;
          effectiveTimezone = sbDetails.timezone || effectiveTimezone;

          if (
            (effectiveName && effectiveName !== member.full_name) ||
            (effectiveAvatar && effectiveAvatar !== member.avatar_url)
          ) {
            const refreshedStore = getMembersStore();
            const mIdx = refreshedStore.members.findIndex((m) => m.id === member!.id);
            if (mIdx >= 0) {
              refreshedStore.members[mIdx] = {
                ...refreshedStore.members[mIdx],
                full_name: effectiveName || refreshedStore.members[mIdx].full_name,
                avatar_url:
                  effectiveAvatar ?? refreshedStore.members[mIdx].avatar_url,
                country_code: effectiveCountryCode,
                timezone: effectiveTimezone,
              };
              saveMembersStore(refreshedStore);
            }
          }
        } catch {
          // Non-fatal
        }
      }

      const token = signSessionToken({
        role: effectiveRole,
        sub: member.id,
        email: member.phone,
      });
      setSessionCookie(req, res, token);

      let supabaseSession: {
        access_token: string;
        refresh_token: string;
      } | null = null;
      const sbAuth = getSupabaseAuthClient();
      if (sbAuth) {
        try {
          const { data: sbSignIn } = await sbAuth.auth.signInWithPassword({
            email: matchedEmail,
            password,
          });
          if (
            sbSignIn.session?.access_token &&
            sbSignIn.session?.refresh_token
          ) {
            supabaseSession = {
              access_token: sbSignIn.session.access_token,
              refresh_token: sbSignIn.session.refresh_token,
            };
          }
        } catch {
          // Non-fatal
        }
      }

      res.json({
        token,
        supabaseSession,
        user: {
          id: member.id,
          phone: member.phone,
          email: member.phone,
          full_name: effectiveName,
          avatar_url: effectiveAvatar,
          country_code: effectiveCountryCode,
          timezone: effectiveTimezone,
          role: effectiveRole,
        },
      });
    } catch {
      res.status(500).json({
        error: 'حدث خطأ داخلي أثناء تسجيل الدخول، يرجى المحاولة مرة أخرى.',
      });
    }
  });

  // Member profile update (name & locale preferences; role cannot be changed; guests blocked from member profiles)
  router.patch('/member/profile', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser || authUser.userId === 'passcode-admin') {
      res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.' });
      return;
    }
    if (authUser.role === 'guest') {
      res.status(403).json({ error: 'هذا الإجراء متاح للأعضاء المسجلين فقط.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const fullName =
      typeof body.fullName === 'string'
        ? body.fullName.trim().slice(0, 100)
        : '';
    if (fullName.length < 2) {
      res.status(400).json({ error: 'يرجى إدخال اسم لا يقل عن حرفين.' });
      return;
    }
    const nextCountryCode = sanitizeCountryCode(body.countryCode);
    const nextTimezone = sanitizeOptionalTimezone(body.timezone);

    const store = getMembersStore();
    const idx = store.members.findIndex((m) => m.id === authUser.userId);
    if (idx >= 0) {
      store.members[idx] = {
        ...store.members[idx],
        full_name: fullName,
        ...(nextCountryCode ? { country_code: nextCountryCode } : {}),
        ...(nextTimezone ? { timezone: nextTimezone } : {}),
      };
      saveMembersStore(store);
    }

    if (sb) {
      try {
        await sb
          .from('profiles')
          .upsert(
            {
              id: authUser.userId,
              full_name: fullName,
              role: authUser.role,
            },
            { onConflict: 'id' }
          );
        const { data: userRes } = await sb.auth.admin.getUserById(authUser.userId);
        if (userRes?.user) {
          await sb.auth.admin.updateUserById(authUser.userId, {
            user_metadata: {
              ...(userRes.user.user_metadata || {}),
              full_name: fullName,
              ...(nextCountryCode ? { country_code: nextCountryCode } : {}),
              ...(nextTimezone ? { timezone: nextTimezone } : {}),
            },
          });
        }
      } catch {
        // Ignore if profiles row doesn't exist
      }
    }

    invalidateMemberDetailsCache(authUser.userId);
    await ensureUserGamification({
      sb,
      getLocalStore: getGamificationStore,
      saveLocalStore: saveGamificationStore,
      userId: authUser.userId,
      displayName: fullName,
      avatarUrl: authUser.avatarUrl,
    });

    const updatedMember = idx >= 0 ? store.members[idx] : null;
    res.json({
      user: {
        id: authUser.userId,
        phone: updatedMember?.phone || null,
        email: updatedMember?.phone || '',
        full_name: fullName,
        avatar_url: updatedMember?.avatar_url ?? authUser.avatarUrl,
        country_code: nextCountryCode || updatedMember?.country_code || null,
        timezone: nextTimezone || updatedMember?.timezone || null,
        role: authUser.role,
      },
    });
  });

  // Profile Avatar Upload & Removal (validated JPEG/PNG/WebP data URLs, never SVG)
  router.post('/user/avatar', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
      return;
    }
    if (authUser.role === 'guest') {
      res.status(403).json({ error: 'تغيير الصورة الشخصية متاح للأعضاء المسجلين فقط.' });
      return;
    }

    const normalizedAvatar = validateAndNormalizeAvatarDataUrl(
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>).avatarDataUrl
        : null
    );
    if (!normalizedAvatar) {
      res.status(400).json({
        error: 'يرجى اختيار صورة صالحة بصيغة JPG أو PNG أو WebP وبحجم أقل من 512 كيلوبايت.',
      });
      return;
    }

    const store = getMembersStore();
    const idx = store.members.findIndex((m) => m.id === authUser.userId);
    if (idx >= 0) {
      store.members[idx] = {
        ...store.members[idx],
        avatar_url: normalizedAvatar,
      };
      saveMembersStore(store);
    }

    if (sb && authUser.userId !== 'passcode-admin') {
      try {
        await sb
          .from('profiles')
          .upsert(
            {
              id: authUser.userId,
              avatar_url: normalizedAvatar,
              ...(isPlaceholderMemberName(authUser.displayName)
                ? {}
                : { full_name: authUser.displayName }),
              role: authUser.role,
            },
            { onConflict: 'id' }
          );
        const { data: userRes } = await sb.auth.admin.getUserById(authUser.userId);
        if (userRes?.user) {
          await sb.auth.admin.updateUserById(authUser.userId, {
            user_metadata: {
              ...(userRes.user.user_metadata || {}),
              avatar_url: normalizedAvatar,
            },
          });
        }
      } catch {
        // Non-fatal if Supabase profiles.avatar_url column isn't migrated yet
      }
    }

    invalidateMemberDetailsCache(authUser.userId);
    await ensureUserGamification({
      sb,
      getLocalStore: getGamificationStore,
      saveLocalStore: saveGamificationStore,
      userId: authUser.userId,
      displayName: authUser.displayName,
      avatarUrl: normalizedAvatar,
    });

    res.json({ ok: true, avatar_url: normalizedAvatar });
  });

  router.delete('/user/avatar', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
      return;
    }
    if (authUser.role === 'guest') {
      res.status(403).json({ error: 'هذا الإجراء متاح للأعضاء المسجلين فقط.' });
      return;
    }

    const store = getMembersStore();
    const idx = store.members.findIndex((m) => m.id === authUser.userId);
    if (idx >= 0) {
      store.members[idx] = {
        ...store.members[idx],
        avatar_url: null,
      };
      saveMembersStore(store);
    }

    if (sb && authUser.userId !== 'passcode-admin') {
      try {
        await sb
          .from('profiles')
          .update({ avatar_url: null })
          .eq('id', authUser.userId);
        const { data: userRes } = await sb.auth.admin.getUserById(authUser.userId);
        if (userRes?.user) {
          await sb.auth.admin.updateUserById(authUser.userId, {
            user_metadata: {
              ...(userRes.user.user_metadata || {}),
              avatar_url: null,
            },
          });
        }
      } catch {
        // Non-fatal
      }
    }

    invalidateMemberDetailsCache(authUser.userId);
    await ensureUserGamification({
      sb,
      getLocalStore: getGamificationStore,
      saveLocalStore: saveGamificationStore,
      userId: authUser.userId,
      displayName: authUser.displayName,
      avatarUrl: null,
      clearAvatar: true,
    });

    res.json({ ok: true, avatar_url: null });
  });

  // ============================================================================
  // Guest Mode Sessions, Preferences, Conversion & Admin Guests Directory
  // ============================================================================

  router.post('/guest/session', async (req: Request, res: Response) => {
    if (!checkAuthRateLimit(req, 'guest-session', 60, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح به. يرجى الانتظار قليلاً.' });
      return;
    }
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const reqCountryCode = sanitizeCountryCode(body.countryCode);
      const reqTimezone = sanitizeOptionalTimezone(body.timezone);
      const sb = getSupabaseAdminClient();
      const nowIso = new Date().toISOString();

      let deviceToken = getGuestDeviceCookieToken(req);
      let existingRecord: StoredGuestSession | null = null;

      if (deviceToken) {
        const deviceHash = hashGuestDeviceToken(deviceToken);
        existingRecord = await resolveGuestRecordByDeviceHash(sb, deviceHash);
        // If this device's previous guest was already converted into a member account,
        // issue a brand-new guest identity on explicit new guest visit.
        if (existingRecord?.converted_user_id) {
          existingRecord = null;
          deviceToken = null;
        }
      }

      let record: StoredGuestSession;
      let isNewGuest = false;

      if (existingRecord && deviceToken) {
        const updatedCountry = reqCountryCode || existingRecord.country_code;
        const updatedTimezone = reqTimezone || existingRecord.timezone;
        record = {
          ...existingRecord,
          country_code: updatedCountry,
          timezone: updatedTimezone,
          last_seen_at: nowIso,
        };
        if (sb) {
          try {
            const { error: updateErr } = await sb
              .from('guest_sessions')
              .update({
                country_code: updatedCountry,
                timezone: updatedTimezone,
                last_seen_at: nowIso,
              })
              .eq('guest_id', existingRecord.guest_id);
            if (updateErr && !isMissingRelationError(updateErr)) {
              res.status(503).json({
                error: 'تعذر تحديث جلسة الزائر في قاعدة البيانات حالياً. يرجى المحاولة لاحقاً.',
              });
              return;
            }
          } catch {
            if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
              res.status(503).json({
                error: 'تعذر تحديث جلسة الزائر مؤقتاً، يرجى المحاولة مرة أخرى.',
              });
              return;
            }
          }
        }
        setGuestDeviceCookie(req, res, deviceToken);
        const gStore = getGuestsStore();
        const idx = gStore.guests.findIndex(
          (g) => g.guest_id === existingRecord!.guest_id
        );
        if (idx >= 0) {
          gStore.guests[idx] = record;
          saveGuestsStore(gStore);
        } else {
          saveGuestsStore({ guests: [record, ...gStore.guests] });
        }
      } else {
        isNewGuest = true;
        deviceToken = crypto.randomBytes(32).toString('hex');
        const deviceHash = hashGuestDeviceToken(deviceToken);
        const guestId = `guest_${crypto.randomUUID()}`;
        record = {
          guest_id: guestId,
          device_token_hash: deviceHash,
          display_name: 'زائر',
          country_code: reqCountryCode,
          timezone: reqTimezone,
          converted_user_id: null,
          converted_at: null,
          first_seen_at: nowIso,
          last_seen_at: nowIso,
          created_at: nowIso,
        };

        if (sb) {
          try {
            const { error: insertErr } = await sb.from('guest_sessions').insert({
              guest_id: record.guest_id,
              device_token_hash: record.device_token_hash,
              display_name: record.display_name,
              country_code: record.country_code,
              timezone: record.timezone,
              first_seen_at: record.first_seen_at,
              last_seen_at: record.last_seen_at,
              created_at: record.created_at,
            });
            if (insertErr && !isMissingRelationError(insertErr)) {
              res.status(503).json({
                error: 'تعذر حفظ جلسة الزائر في قاعدة البيانات حالياً. يرجى المحاولة لاحقاً.',
              });
              return;
            }
          } catch {
            if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
              res.status(503).json({
                error: 'تعذر إنشاء جلسة الزائر مؤقتاً، يرجى المحاولة مرة أخرى.',
              });
              return;
            }
          }
        }

        const gStore = getGuestsStore();
        saveGuestsStore({ guests: [record, ...gStore.guests] });
        setGuestDeviceCookie(req, res, deviceToken);
      }

      // Ensure guest has a gamification bucket ready (role = guest, never touches profiles)
      await ensureUserGamification({
        sb,
        getLocalStore: getGamificationStore,
        saveLocalStore: saveGamificationStore,
        userId: record.guest_id,
        displayName: 'زائر',
        avatarUrl: null,
      });

      const token = signSessionToken({
        role: 'guest',
        sub: record.guest_id,
        email: record.guest_id,
      });
      setGuestSessionCookie(req, res, token);

      res.status(isNewGuest ? 201 : 200).json({
        token,
        isNewGuest,
        user: {
          id: record.guest_id,
          email: record.guest_id,
          phone: null,
          full_name: record.display_name || 'زائر',
          avatar_url: null,
          role: 'guest',
          country_code: record.country_code,
          timezone: record.timezone,
        },
      });
    } catch {
      res.status(500).json({
        error: 'حدث خطأ أثناء بدء جلسة الزائر، يرجى المحاولة مرة أخرى.',
      });
    }
  });

  router.patch('/guest/preferences', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser || authUser.role !== 'guest') {
      res.status(401).json({ error: 'جلسة الزائر غير صالحة.' });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const countryCode = sanitizeCountryCode(body.countryCode);
    const timezone = sanitizeOptionalTimezone(body.timezone);
    if (!countryCode && !timezone) {
      res.status(400).json({ error: 'يرجى تحديد دولة أو منطقة زمنية صالحة.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const patch: Record<string, string> = { last_seen_at: nowIso };
    if (countryCode) patch.country_code = countryCode;
    if (timezone) patch.timezone = timezone;

    if (sb) {
      try {
        const { error: prefErr } = await sb
          .from('guest_sessions')
          .update(patch)
          .eq('guest_id', authUser.userId);
        if (prefErr && !isMissingRelationError(prefErr)) {
          res.status(503).json({
            error: 'تعذر حفظ تفضيلات الزائر في قاعدة البيانات حالياً.',
          });
          return;
        }
      } catch {
        if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
          res.status(503).json({ error: 'تعذر حفظ تفضيلات الزائر مؤقتاً.' });
          return;
        }
      }
    }
    const gStore = getGuestsStore();
    const idx = gStore.guests.findIndex((g) => g.guest_id === authUser.userId);
    if (idx >= 0) {
      gStore.guests[idx] = {
        ...gStore.guests[idx],
        ...(countryCode ? { country_code: countryCode } : {}),
        ...(timezone ? { timezone } : {}),
        last_seen_at: nowIso,
      };
      saveGuestsStore(gStore);
    }

    res.json({
      ok: true,
      country_code: countryCode,
      timezone,
    });
  });

  router.post('/guest/convert', async (req: Request, res: Response) => {
    if (!checkAuthRateLimit(req, 'guest-convert', 20, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح بها. يرجى الانتظار قليلاً.' });
      return;
    }
    const sbAdmin = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sbAdmin);
    if (!authUser || authUser.role !== 'guest' || !authUser.userId.startsWith('guest_')) {
      res.status(401).json({ error: 'لا توجد جلسة زائر نشطة للتحويل.' });
      return;
    }

    try {
      const obj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const fullName =
        typeof obj.fullName === 'string' ? obj.fullName.trim().slice(0, 100) : '';
      const phoneInfo = normalizeAndValidatePhone(obj.phone, obj.countryCode);
      const password = typeof obj.password === 'string' ? obj.password : '';

      if (fullName.length < 2) {
        res.status(400).json({ error: 'يرجى إدخال اسمك (حرفين على الأقل).' });
        return;
      }
      if (!phoneInfo.ok) {
        res.status(400).json({ error: phoneInfo.error || 'يرجى إدخال رقم هاتف صحيح.' });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.' });
        return;
      }

      const guestRecord = await resolveGuestRecordById(sbAdmin, authUser.userId);
      if (guestRecord?.converted_user_id) {
        markGuestConvertedInCache(authUser.userId);
        clearSessionCookie(req, res);
        res.status(409).json({
          error: 'تمت ترقية جلسة الزائر هذه مسبقاً إلى حساب عضو دائم.',
          code: 'GUEST_ALREADY_CONVERTED',
        });
        return;
      }
      const countryCode = phoneInfo.countryCode;
      const timezone =
        sanitizeOptionalTimezone(obj.timezone) ||
        guestRecord?.timezone ||
        getCountryByCode(countryCode)?.timezones[0]?.value ||
        null;
      const phone = phoneInfo.canonicalPhone;
      const primaryInternalEmail = phoneInfo.lookupEmails[0] || phoneToInternalEmail(phone);

      const store = getMembersStore();
      if (
        store.members.some(
          (m) =>
            phoneInfo.lookupPhones.includes(m.phone) ||
            phoneInfo.lookupEmails.includes(phoneToInternalEmail(m.phone))
        )
      ) {
        res.status(409).json({
          error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
          code: 'PHONE_EXISTS',
        });
        return;
      }

      let memberId: string = crypto.randomUUID();
      if (sbAdmin) {
        for (const candidatePhone of phoneInfo.lookupPhones) {
          const { data: existingByPhone } = await sbAdmin
            .from('profiles')
            .select('id')
            .eq('phone', candidatePhone)
            .maybeSingle();
          if (existingByPhone?.id) {
            res.status(409).json({
              error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
              code: 'PHONE_EXISTS',
            });
            return;
          }
        }
        for (const candidateEmail of phoneInfo.lookupEmails) {
          const { data: existingByEmail } = await sbAdmin
            .from('profiles')
            .select('id')
            .eq('email', candidateEmail)
            .maybeSingle();
          if (existingByEmail?.id) {
            res.status(409).json({
              error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
              code: 'PHONE_EXISTS',
            });
            return;
          }
        }

        const { data: createdSb, error: sbErr } = await sbAdmin.auth.admin.createUser({
          email: primaryInternalEmail,
          password,
          email_confirm: true,
          user_metadata: {
            phone,
            full_name: fullName,
            country_code: countryCode,
            ...(timezone ? { timezone } : {}),
          },
        });
        if (sbErr) {
          const msg = sbErr.message.toLowerCase();
          if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
            res.status(409).json({
              error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
              code: 'PHONE_EXISTS',
            });
            return;
          }
          res.status(503).json({
            error: 'تعذر إنشاء الحساب الدائم في خدمة المصادقة حالياً. يرجى المحاولة لاحقاً.',
          });
          return;
        } else if (createdSb.user?.id) {
          memberId = createdSb.user.id;
          await sbAdmin
            .from('profiles')
            .upsert(
              {
                id: memberId,
                email: primaryInternalEmail,
                phone,
                full_name: fullName,
                role: 'member',
              },
              { onConflict: 'id' }
            )
            .then(
              () => undefined,
              () => undefined
            );
        }
      }

      const created: StoredMember = {
        id: memberId,
        phone,
        email: phone,
        full_name: fullName,
        avatar_url: null,
        country_code: countryCode,
        timezone,
        role: 'member',
        passwordHash: hashSecret(password),
        created_at: new Date().toISOString(),
      };
      saveMembersStore({
        members: [
          created,
          ...store.members.filter((m) => !phoneInfo.lookupPhones.includes(m.phone)),
        ],
      });

      const migrated = await migrateGuestDataToMember({
        sb: sbAdmin,
        guestId: authUser.userId,
        memberId: created.id,
        memberName: created.full_name,
        avatarUrl: null,
      });

      await ensureUserGamification({
        sb: sbAdmin,
        getLocalStore: getGamificationStore,
        saveLocalStore: saveGamificationStore,
        userId: created.id,
        displayName: created.full_name,
        avatarUrl: null,
      });

      clearGuestDeviceCookie(req, res);
      const token = signSessionToken({
        role: 'member',
        sub: created.id,
        email: created.phone,
      });
      setSessionCookie(req, res, token);

      let supabaseSession: { access_token: string; refresh_token: string } | null = null;
      const sbAuth = getSupabaseAuthClient();
      if (sbAuth) {
        try {
          const { data: sbSignIn } = await sbAuth.auth.signInWithPassword({
            email: primaryInternalEmail,
            password,
          });
          if (sbSignIn.session?.access_token && sbSignIn.session?.refresh_token) {
            supabaseSession = {
              access_token: sbSignIn.session.access_token,
              refresh_token: sbSignIn.session.refresh_token,
            };
          }
        } catch {
          // Non-fatal
        }
      }

      res.status(201).json({
        ok: true,
        migrated,
        token,
        supabaseSession,
        user: {
          id: created.id,
          phone: created.phone,
          email: created.phone,
          full_name: created.full_name,
          avatar_url: null,
          country_code: countryCode,
          timezone,
          role: 'member',
        },
      });
    } catch {
      res.status(500).json({
        error: 'حدث خطأ أثناء ترقية الحساب، يرجى المحاولة مرة أخرى.',
      });
    }
  });

  // Admin-only real guests directory synced from public.guest_sessions + user_gamification
  router.get('/admin/guests', requireAdmin, async (_req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();

    const formatGuests = (
      rows: StoredGuestSession[],
      pointsMap: Map<string, number>,
      source: 'supabase' | 'server-store'
    ) => {
      const guests = rows.map((row) => {
        const lastMs = new Date(row.last_seen_at || row.created_at).getTime();
        const isActive =
          !row.converted_user_id &&
          Number.isFinite(lastMs) &&
          nowMs - lastMs <= ACTIVE_WINDOW_MS;
        return {
          guestId: row.guest_id,
          displayName: row.display_name || 'زائر',
          countryCode: row.country_code || null,
          timezone: row.timezone || null,
          points: Math.max(0, Number(pointsMap.get(row.guest_id) || 0)),
          firstSeenAt: row.first_seen_at || row.created_at,
          lastSeenAt: row.last_seen_at || row.created_at,
          isActive,
          convertedUserId: row.converted_user_id || null,
          convertedAt: row.converted_at || null,
        };
      });
      res.json({
        source,
        guests,
        totalCount: guests.length,
        activeCount: guests.filter((g) => g.isActive).length,
        convertedCount: guests.filter((g) => Boolean(g.convertedUserId)).length,
        error: null,
      });
    };

    if (sb) {
      try {
        const { data, error } = await sb
          .from('guest_sessions')
          .select(
            'guest_id, display_name, country_code, timezone, converted_user_id, converted_at, first_seen_at, last_seen_at, created_at'
          )
          .order('last_seen_at', { ascending: false })
          .limit(500);

        if (error) {
          if (isMissingRelationError(error)) {
            res.json({
              source: 'table-missing',
              guests: [],
              totalCount: 0,
              activeCount: 0,
              convertedCount: 0,
              error:
                'جدول public.guest_sessions غير موجود بعد في Supabase. نفّذ ملف supabase/migrations/20261225_guest_sessions.sql.',
            });
            return;
          }
          const formatted = formatSupabaseDbError(error, 'تعذر قراءة سجل الزوار');
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }

        const rows = (data || []) as StoredGuestSession[];
        const pointsMap = new Map<string, number>();
        if (rows.length > 0) {
          const ids = rows.map((r) => r.guest_id);
          const { data: gamRows } = await sb
            .from('user_gamification')
            .select('user_id, points')
            .in('user_id', ids);
          if (Array.isArray(gamRows)) {
            for (const g of gamRows) {
              const rec = g as { user_id: string; points?: number };
              pointsMap.set(rec.user_id, Math.max(0, Number(rec.points) || 0));
            }
          }
        }
        formatGuests(rows, pointsMap, 'supabase');
        return;
      } catch (err: unknown) {
        const formatted = formatSupabaseDbError(
          err as { message?: string; code?: string } | null,
          'تعذر قراءة سجل الزوار'
        );
        res.status(formatted.status).json({ error: formatted.message });
        return;
      }
    }

    const gStore = getGuestsStore();
    const gamStore = getGamificationStore();
    const pointsMap = new Map<string, number>();
    for (const g of gStore.guests) {
      const pts = Number(gamStore.users[g.guest_id]?.points || 0);
      pointsMap.set(g.guest_id, pts);
    }
    const sorted = [...gStore.guests].sort((a, b) =>
      (b.last_seen_at || b.created_at).localeCompare(a.last_seen_at || a.created_at)
    );
    formatGuests(sorted, pointsMap, 'server-store');
  });

  // ============================================================================
  // Interactive Onboarding & First-Visit Section Tours (Per-User Cross-Device)
  // ============================================================================

  router.get('/onboarding/state', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
      return;
    }

    const store = getOnboardingStore();
    const localState = store.users[authUser.userId] ?? createEmptyOnboardingState();
    let remoteState: StoredOnboardingState | null = null;
    let source: 'supabase' | 'server-store' = 'server-store';

    if (sb && authUser.userId !== 'passcode-admin') {
      try {
        const { data: userRes } = await sb.auth.admin.getUserById(authUser.userId);
        const meta = (userRes?.user?.user_metadata || {}) as Record<string, unknown>;
        if (meta.onboarding_state && typeof meta.onboarding_state === 'object') {
          remoteState = sanitizeOnboardingState(meta.onboarding_state);
          source = 'supabase';
        }
      } catch {
        // Non-fatal fallback to local server store
      }
    }

    const merged = mergeOnboardingStates(localState, remoteState);
    if (
      JSON.stringify(merged) !== JSON.stringify(localState) ||
      !store.users[authUser.userId]
    ) {
      store.users[authUser.userId] = merged;
      saveOnboardingStore(store);
    }

    if (
      sb &&
      authUser.userId !== 'passcode-admin' &&
      remoteState &&
      JSON.stringify(merged) !== JSON.stringify(remoteState)
    ) {
      try {
        const { data: userRes } = await sb.auth.admin.getUserById(authUser.userId);
        if (userRes?.user) {
          await sb.auth.admin.updateUserById(authUser.userId, {
            user_metadata: {
              ...(userRes.user.user_metadata || {}),
              onboarding_state: merged,
            },
          });
        }
      } catch {
        // Non-fatal backfill
      }
    }

    res.json({ ok: true, state: merged, source });
  });

  router.post('/onboarding/state', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const nowIso = new Date().toISOString();

    const store = getOnboardingStore();
    const existingLocal =
      store.users[authUser.userId] ?? createEmptyOnboardingState();
    let existingRemote: StoredOnboardingState | null = null;
    let existingUserMeta: Record<string, unknown> | null = null;

    if (sb && authUser.userId !== 'passcode-admin') {
      try {
        const { data: userRes } = await sb.auth.admin.getUserById(authUser.userId);
        if (userRes?.user) {
          existingUserMeta = (userRes.user.user_metadata || {}) as Record<
            string,
            unknown
          >;
          if (
            existingUserMeta.onboarding_state &&
            typeof existingUserMeta.onboarding_state === 'object'
          ) {
            existingRemote = sanitizeOnboardingState(
              existingUserMeta.onboarding_state
            );
          }
        }
      } catch {
        // Non-fatal
      }
    }

    let nextState = mergeOnboardingStates(existingLocal, existingRemote);

    if (body.state && typeof body.state === 'object') {
      nextState = mergeOnboardingStates(nextState, body.state);
    }

    if (body.mainTourCompleted === true && !nextState.mainTourCompleted) {
      nextState = {
        ...nextState,
        mainTourCompleted: true,
        mainTourCompletedAt: nextState.mainTourCompletedAt || nowIso,
        updatedAt: nowIso,
      };
    }

    const rawMarkSection =
      typeof body.markSectionSeen === 'string' ? body.markSectionSeen.trim() : '';
    if (
      rawMarkSection &&
      ALLOWED_ONBOARDING_SECTIONS.has(rawMarkSection as OnboardingSectionKey)
    ) {
      const sectionKey = rawMarkSection as OnboardingSectionKey;
      if (!nextState.seenSections[sectionKey]) {
        nextState = {
          ...nextState,
          seenSections: {
            ...nextState.seenSections,
            [sectionKey]: nowIso,
          },
          updatedAt: nowIso,
        };
      }
    }

    if (!nextState.updatedAt) {
      nextState = { ...nextState, updatedAt: nowIso };
    }

    store.users[authUser.userId] = nextState;
    saveOnboardingStore(store);

    let source: 'supabase' | 'server-store' = 'server-store';
    if (sb && authUser.userId !== 'passcode-admin') {
      try {
        if (!existingUserMeta) {
          const { data: userRes } = await sb.auth.admin.getUserById(authUser.userId);
          existingUserMeta = (userRes?.user?.user_metadata || {}) as Record<
            string,
            unknown
          >;
        }
        await sb.auth.admin.updateUserById(authUser.userId, {
          user_metadata: {
            ...(existingUserMeta || {}),
            onboarding_state: nextState,
          },
        });
        source = 'supabase';
      } catch {
        // Non-fatal: local store already persisted
      }
    }

    res.json({ ok: true, state: nextState, source });
  });

  // ============================================================================
  // Points & Friend Referral System Routes
  // ============================================================================

  async function buildGamificationResponse(
    sb: SupabaseClient | null,
    user: { userId: string; displayName: string; avatarUrl: string | null },
    preloadedRecord?: StoredUserGamification,
    includeLeaderboard = false
  ) {
    let record: StoredUserGamification;
    let source: 'supabase' | 'server-store';
    if (preloadedRecord) {
      record = preloadedRecord;
      source = sb ? 'supabase' : 'server-store';
    } else {
      const ensured = await ensureUserGamification({
        sb,
        getLocalStore: getGamificationStore,
        saveLocalStore: saveGamificationStore,
        userId: user.userId,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
      });
      record = ensured.record;
      source = ensured.source;
    }

    let leaderboard: Awaited<ReturnType<typeof getLeaderboard>> = [];
    if (includeLeaderboard) {
      const leaderboardPromise = getLeaderboard({
        sb,
        getLocalStore: getGamificationStore,
        currentUserId: user.userId,
      }).catch(() => []);

      leaderboard = preloadedRecord
        ? await Promise.race([
            leaderboardPromise,
            new Promise<Awaited<ReturnType<typeof getLeaderboard>>>((resolve) =>
              setTimeout(() => resolve([]), 2000)
            ),
          ])
        : await leaderboardPromise;
    }

    const badge = computeBadgeProgress(record.points);
    const goal = computeGoalProgress(record.points);

    return {
      points: record.points,
      badge_title: badge.badge_title,
      next_badge_title: badge.next_badge_title,
      points_to_next_badge: badge.points_to_next_badge,
      progress_percent: badge.progress_percent,
      goal_target: goal.goal_target,
      goal_progress_percent: goal.goal_progress_percent,
      points_to_goal: goal.points_to_goal,
      goal_reached: goal.goal_reached,
      goal_5000_reached_at: record.goal_5000_reached_at ?? null,
      last_achievement_label: record.last_achievement_label ?? null,
      last_achievement_at: record.last_achievement_at ?? null,
      referral_code: record.referral_code,
      referred_by: record.referred_by,
      referrals_count: record.referrals_count,
      streak_days: record.streak_days,
      can_claim_daily_checkin: false,
      push_bonus_awarded: record.push_bonus_awarded,
      transactions: record.transactions,
      leaderboard,
      source,
    };
  }

  router.get('/gamification/me', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لعرض نقاطك.' });
      return;
    }

    const summary = await buildGamificationResponse(sb, authUser);
    res.json(summary);
  });

  router.post('/gamification/action', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
      return;
    }

    const rawAction =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>).action
        : '';
    const allowed: GamificationActionType[] = [
      'daily_checkin',
      'tasbih_round',
      'quran_read',
      'enable_push',
    ];
    if (!allowed.includes(rawAction as GamificationActionType)) {
      res.status(400).json({ error: 'نوع المكافأة غير صالح.' });
      return;
    }

    const result = await awardGamificationAction({
      sb,
      getLocalStore: getGamificationStore,
      saveLocalStore: saveGamificationStore,
      userId: authUser.userId,
      displayName: authUser.displayName,
      avatarUrl: authUser.avatarUrl,
      action: rawAction as GamificationActionType,
    });

    const summary = await buildGamificationResponse(sb, authUser);
    res.json({
      awarded: result.awarded,
      pointsAdded: result.pointsAdded,
      message: result.message,
      summary,
    });
  });

  router.get('/gamification/prayers/today', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
      return;
    }

    const state = await getCompletedPrayersForDate({
      sb,
      getLocalStore: getGamificationStore,
      userId: authUser.userId,
    });
    res.json(state);
  });

  router.post('/gamification/prayer-complete', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لتسجيل إتمام الصلاة.' });
      return;
    }

    const rawPrayerKey =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>).prayerKey
        : '';
    if (!isObligatoryPrayerKey(rawPrayerKey)) {
      res.status(400).json({ error: 'اسم الصلاة غير صالح.' });
      return;
    }

    const result = await completePrayerAndAwardPoints({
      sb,
      getLocalStore: getGamificationStore,
      saveLocalStore: saveGamificationStore,
      userId: authUser.userId,
      displayName: authUser.displayName,
      avatarUrl: authUser.avatarUrl,
      prayerKey: rawPrayerKey,
    });

    if (!result.ok) {
      res.status(503).json({
        ok: false,
        awarded: false,
        alreadyCompleted: false,
        pointsAdded: 0,
        dateKey: result.dateKey,
        completedPrayers: result.completedPrayers,
        error: result.message,
      });
      return;
    }

    const summary = await buildGamificationResponse(
      sb,
      authUser,
      result.record,
      false
    );
    res.json({
      ok: true,
      awarded: result.awarded,
      alreadyCompleted: result.alreadyCompleted,
      pointsAdded: result.pointsAdded,
      dateKey: result.dateKey,
      completedPrayers: result.completedPrayers,
      message: result.message,
      summary,
    });
  });

  router.post('/gamification/claim-referral', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
      return;
    }

    const rawCode =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>).referralCode
        : '';
    const outcome = await claimFriendReferral({
      sb,
      getLocalStore: getGamificationStore,
      saveLocalStore: saveGamificationStore,
      userId: authUser.userId,
      displayName: authUser.displayName,
      avatarUrl: authUser.avatarUrl,
      referralCode: typeof rawCode === 'string' ? rawCode : '',
    });

    if (!outcome.ok) {
      res.status(400).json({ error: outcome.message });
      return;
    }

    const summary = await buildGamificationResponse(sb, authUser);
    res.json({
      ok: true,
      message: outcome.message,
      pointsAdded: outcome.pointsAdded,
      summary,
    });
  });

  // ============================================================================
  // «اختبر دينك» Daily Islamic Quiz & Admin Question Bank Routes
  // ============================================================================

  router.get('/quiz/daily', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لبدء تحدي اختبر دينك.' });
      return;
    }

    try {
      const [daily, summary] = await Promise.all([
        getDailyQuizState({
          sb,
          getQuizStore,
          saveQuizStore,
          userId: authUser.userId,
        }),
        buildGamificationResponse(sb, authUser),
      ]);
      res.json({ daily, summary });
    } catch (err: unknown) {
      const status =
        err && typeof err === 'object' && 'httpStatus' in err
          ? Number((err as { httpStatus?: number }).httpStatus) || 500
          : 500;
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر تحميل أسئلة تحدي اليوم.';
      res.status(status).json({ error: message });
    }
  });

  router.get('/quiz/offline-pack', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
      return;
    }
    try {
      const pack = await getDailyQuizOfflinePack({
        sb,
        getQuizStore,
        saveQuizStore,
        userId: authUser.userId,
      });
      res.json(pack);
    } catch {
      res.status(503).json({ error: 'تعذر تجهيز حزمة التحدي للأوفلاين.' });
    }
  });

  router.post('/quiz/answer', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول للإجابة عن الأسئلة.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
    const selectedIndex = Number(body.selectedIndex);

    if (!questionId || ![0, 1, 2, 3].includes(selectedIndex)) {
      res.status(400).json({ error: 'بيانات الإجابة غير مكتملة أو غير صالحة.' });
      return;
    }

    try {
      const outcome = await submitQuizAnswer({
        sb,
        getQuizStore,
        saveQuizStore,
        getGamificationStore,
        saveGamificationStore,
        userId: authUser.userId,
        displayName: authUser.displayName,
        avatarUrl: authUser.avatarUrl,
        questionId,
        selectedIndex,
      });

      const summary = await buildGamificationResponse(
        sb,
        authUser,
        outcome.gamificationRecord
      );
      res.json({
        ok: true,
        alreadyAnswered: outcome.alreadyAnswered,
        isCorrect: outcome.isCorrect,
        pointsAwarded: outcome.pointsAwarded,
        feedbackTitle: outcome.feedbackTitle,
        correctIndex: outcome.correctIndex,
        explanation: outcome.explanation,
        wrongOptionsNote: outcome.wrongOptionsNote,
        reference: outcome.reference,
        dailyCompleted: outcome.dailyCompleted,
        goalJustReached: outcome.goalJustReached,
        daily: outcome.daily,
        summary,
      });
    } catch (err: unknown) {
      const status =
        err && typeof err === 'object' && 'httpStatus' in err
          ? Number((err as { httpStatus?: number }).httpStatus) || 400
          : 500;
      const message =
        err instanceof Error ? err.message : 'تعذر تسجيل إجابتك حالياً.';
      res.status(status).json({ error: message });
    }
  });

  router.get('/admin/quiz/questions', requireAdmin, async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    try {
      const data = await adminListQuizQuestions({
        sb,
        getQuizStore,
        saveQuizStore,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        difficulty:
          typeof req.query.difficulty === 'string' ? req.query.difficulty : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 20,
      });
      res.json(data);
    } catch {
      res.status(500).json({ error: 'تعذر تحميل بنك الأسئلة.' });
    }
  });

  router.post('/admin/quiz/questions', requireAdmin, async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    try {
      const result = await adminCreateQuizQuestion({
        sb,
        getQuizStore,
        saveQuizStore,
        input: req.body,
      });
      res.status(201).json(result);
    } catch (err: unknown) {
      const status =
        err && typeof err === 'object' && 'httpStatus' in err
          ? Number((err as { httpStatus?: number }).httpStatus) || 400
          : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'تعذر إضافة السؤال.',
      });
    }
  });

  router.put('/admin/quiz/questions/:id', requireAdmin, async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'معرف السؤال غير صالح.' });
      return;
    }
    try {
      const result = await adminUpdateQuizQuestion({
        sb,
        getQuizStore,
        saveQuizStore,
        id,
        input: req.body,
      });
      res.json(result);
    } catch (err: unknown) {
      const status =
        err && typeof err === 'object' && 'httpStatus' in err
          ? Number((err as { httpStatus?: number }).httpStatus) || 400
          : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'تعذر تعديل السؤال.',
      });
    }
  });

  router.patch(
    '/admin/quiz/questions/:id/toggle',
    requireAdmin,
    async (req: Request, res: Response) => {
      const sb = getSupabaseAdminClient();
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ error: 'معرف السؤال غير صالح.' });
        return;
      }
      try {
        const isActive =
          req.body && typeof (req.body as Record<string, unknown>).is_active === 'boolean'
            ? ((req.body as Record<string, unknown>).is_active as boolean)
            : undefined;
        const result = await adminToggleQuizQuestion({
          sb,
          getQuizStore,
          saveQuizStore,
          id,
          isActive,
        });
        res.json(result);
      } catch (err: unknown) {
        const status =
          err && typeof err === 'object' && 'httpStatus' in err
            ? Number((err as { httpStatus?: number }).httpStatus) || 400
            : 500;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'تعذر تغيير حالة السؤال.',
        });
      }
    }
  );

  router.delete(
    '/admin/quiz/questions/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const sb = getSupabaseAdminClient();
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ error: 'معرف السؤال غير صالح.' });
        return;
      }
      try {
        const result = await adminDeleteOrDeactivateQuizQuestion({
          sb,
          getQuizStore,
          saveQuizStore,
          id,
        });
        res.json(result);
      } catch (err: unknown) {
        const status =
          err && typeof err === 'object' && 'httpStatus' in err
            ? Number((err as { httpStatus?: number }).httpStatus) || 400
            : 500;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'تعذر حذف السؤال.',
        });
      }
    }
  );

  router.post('/admin/quiz/import', requireAdmin, async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const items = Array.isArray(body.items) ? body.items : Array.isArray(req.body) ? req.body : [];
    try {
      const result = await adminBulkImportQuizQuestions({
        sb,
        getQuizStore,
        saveQuizStore,
        items,
      });
      res.status(201).json(result);
    } catch (err: unknown) {
      const status =
        err && typeof err === 'object' && 'httpStatus' in err
          ? Number((err as { httpStatus?: number }).httpStatus) || 400
          : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'تعذر استيراد الأسئلة.',
      });
    }
  });

  router.get('/admin/quiz/analytics', requireAdmin, async (_req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    try {
      const analytics = await adminGetQuizAnalytics({
        sb,
        getQuizStore,
        saveQuizStore,
        getGamificationStore,
      });
      res.json(analytics);
    } catch {
      res.status(500).json({ error: 'تعذر تحميل إحصائيات اختبر دينك.' });
    }
  });

  async function broadcastAdminNoticeAndPush(params: {
    sb: SupabaseClient | null;
    title: string;
    body: string;
    url: string;
    reminderTypeLabel: string;
    saveNoticeRow: boolean;
    sendPush: boolean;
    strictNoticeDb?: boolean;
  }): Promise<{
    notice: StoredNotice | null;
    noticeWarning: string | null;
    pushSentCount: number;
    pushSubscribers: number;
    pushWarning: string | null;
  }> {
    const {
      sb,
      title,
      body,
      url,
      reminderTypeLabel,
      saveNoticeRow,
      sendPush,
      strictNoticeDb = false,
    } = params;

    let savedNotice: StoredNotice | null = null;
    let noticeWarning: string | null = null;

    if (saveNoticeRow) {
      if (sb) {
        const { data, error } = await sb
          .from('notifications')
          .insert({ title, body })
          .select('*')
          .single();

        if (error || !data?.id) {
          if (isMissingRelationError(error)) {
            const created: StoredNotice = {
              id: crypto.randomUUID(),
              title,
              body,
              created_at: new Date().toISOString(),
            };
            const contentStore = getContentStore();
            saveContentStore({
              ...contentStore,
              notices: [created, ...contentStore.notices],
            });
            savedNotice = created;
          } else {
            const formatted = formatSupabaseDbError(
              error,
              'تعذر حفظ الإشعار في قاعدة البيانات'
            );
            if (strictNoticeDb) {
              throw Object.assign(new Error(formatted.message), {
                httpStatus: formatted.status,
              });
            }
            noticeWarning = formatted.message;
          }
        } else {
          // Confirmation read-back to ensure the notice is actually persisted & readable
          const { data: verifiedNotice, error: verifyErr } = await sb
            .from('notifications')
            .select('*')
            .eq('id', data.id)
            .single();
          if (verifyErr || !verifiedNotice?.id) {
            const msg = 'تعذر التحقق من حفظ الإشعار واسترجاعه من قاعدة البيانات.';
            if (strictNoticeDb) {
              throw Object.assign(new Error(msg), { httpStatus: 500 });
            }
            noticeWarning = msg;
          } else {
            savedNotice = verifiedNotice as StoredNotice;
            const contentStore = getContentStore();
            const existingReal = normalizeNoticesList(contentStore.notices).filter(
              (n) => !n.isSample && n.id !== 'notice-starter-1' && n.id !== savedNotice!.id
            );
            saveContentStore({
              ...contentStore,
              notices: [savedNotice, ...existingReal].slice(0, 50),
            });
          }
        }
      } else {
        if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
          const msg =
            'تعذر حفظ الإشعار لأن الخادم غير متصل بقاعدة بيانات Supabase (أضف SUPABASE_SERVICE_ROLE_KEY في إعدادات البيئة أو سجّل بحساب أدمن).';
          if (strictNoticeDb) {
            throw Object.assign(new Error(msg), { httpStatus: 503 });
          }
          noticeWarning = msg;
        } else {
          const created: StoredNotice = {
            id: crypto.randomUUID(),
            title,
            body,
            created_at: new Date().toISOString(),
          };
          const contentStore = getContentStore();
          saveContentStore({
            ...contentStore,
            notices: [created, ...contentStore.notices],
          });
          const verifiedLocal =
            getContentStore().notices.find((n) => n.id === created.id) ?? null;
          if (!verifiedLocal) {
            const msg = 'تعذر تأكيد حفظ الإشعار على الخادم.';
            if (strictNoticeDb) {
              throw Object.assign(new Error(msg), { httpStatus: 500 });
            }
            noticeWarning = msg;
          } else {
            savedNotice = verifiedLocal;
          }
        }
      }
    }

    let pushSentCount = 0;
    let pushSubscribers = 0;
    let pushWarning: string | null = null;

    if (sendPush) {
      try {
        const pushRes = await dispatchWebPushNotifications({
          sb,
          getLocalStore: getPushStore,
          saveLocalStore: savePushStore,
          title,
          body,
          url,
          reminderKey: 'instant',
          reminderTypeLabel,
          alsoSaveInAppNotice: false,
        });
        pushSentCount = pushRes.sentCount;
        pushSubscribers = pushRes.totalSubscribers;
      } catch (err: unknown) {
        pushWarning =
          err instanceof Error ? err.message : 'تعذر إرسال تنبيه Web Push.';
      }
    }

    return {
      notice: savedNotice,
      noticeWarning,
      pushSentCount,
      pushSubscribers,
      pushWarning,
    };
  }

  // Admin: list all posts (including drafts) & notifications
  router.get('/admin/posts', requireAdmin, async (req: Request, res: Response) => {
    const sb = getSupabaseAdminWriteClient(req);
    if (sb) {
      try {
        const [{ data: posts, error: pErr }, { data: notices, error: nErr }] =
          await Promise.all([
            sb.from('posts').select('*').order('created_at', { ascending: false }),
            sb
              .from('notifications')
              .select('*')
              .order('created_at', { ascending: false })
              .limit(50),
          ]);
        if (!pErr) {
          const dbPosts = (posts ?? []) as StoredPost[];
          const merged = resolveSupabasePostsList(dbPosts);
          const store = getContentStore();
          const dbNotices = !nErr && Array.isArray(notices) ? normalizeNoticesList(notices) : [];
          if (dbNotices.length > 0) {
            syncStoreNoticesMirror(dbNotices);
          }
          const storeRealNotices = normalizeNoticesList(store.notices).filter(
            (n) => !n.isSample && n.id !== 'notice-starter-1'
          );
          const resolvedNotices =
            !nErr && Array.isArray(notices)
              ? dbNotices.length > 0
                ? dbNotices
                : DEFAULT_NOTICES.map((n) => ({ ...n, isSample: true }))
              : storeRealNotices.length > 0
              ? storeRealNotices
              : DEFAULT_NOTICES.map((n) => ({ ...n, isSample: true }));

          res.json({
            source: 'supabase',
            hasDatabasePosts: dbPosts.length > 0,
            databasePostsCount: dbPosts.length,
            noticesAuthoritative: !nErr,
            posts: merged,
            notices: resolvedNotices,
          });
          return;
        }
        if (isMissingRelationError(pErr)) {
          const store = getContentStore();
          res.json({
            source: 'server-store',
            hasDatabasePosts: false,
            databasePostsCount: 0,
            noticesAuthoritative: false,
            posts: store.posts,
            notices: normalizeNoticesList(store.notices),
            schemaMissing: true,
          });
          return;
        }
        const formatted = formatSupabaseDbError(
          pErr,
          'تعذر قراءة المنشورات من قاعدة البيانات'
        );
        // Preserve library/stories content smoothly while surfacing warning if non-auth error
        const store = getContentStore();
        res.json({
          source: 'server-store',
          hasDatabasePosts: false,
          databasePostsCount: 0,
          noticesAuthoritative: false,
          posts: store.posts,
          notices: normalizeNoticesList(store.notices),
          warning: formatted.message,
        });
        return;
      } catch {
        const store = getContentStore();
        res.json({
          source: 'server-store',
          hasDatabasePosts: false,
          databasePostsCount: 0,
          noticesAuthoritative: false,
          posts: store.posts,
          notices: normalizeNoticesList(store.notices),
        });
        return;
      }
    }

    const store = getContentStore();
    res.json({
      source: 'server-store',
      hasDatabasePosts: false,
      databasePostsCount: 0,
      noticesAuthoritative: !isSupabaseUrlConfigured(),
      posts: store.posts,
      notices: normalizeNoticesList(store.notices),
    });
  });

  // Admin: create post (strict INSERT + confirmation read-back, then optional broadcast)
  router.post('/admin/posts', requireAdmin, async (req: Request, res: Response) => {
    const parsed = validatePostBody(req.body);
    if (!parsed) {
      res.status(400).json({ error: 'بيانات المنشور غير مكتملة أو غير صالحة.' });
      return;
    }

    const obj = (req.body || {}) as Record<string, unknown>;
    const notifyUsers =
      parsed.is_published && obj.notifyUsers !== false;

    const sb = getSupabaseAdminWriteClient(req);
    let createdPost: StoredPost | null = null;
    let usedLocalFallback = false;

    if (sb) {
      const { data, error } = await sb
        .from('posts')
        .insert(parsed)
        .select('*')
        .single();
      if (error || !data?.id) {
        if (isMissingRelationError(error)) {
          usedLocalFallback = true;
        } else {
          const formatted = formatSupabaseDbError(
            error,
            'تعذر حفظ المنشور في قاعدة البيانات'
          );
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }
      } else {
        // Confirmation read-back so we never report success unless persisted & readable
        const { data: verifiedPost, error: verifyErr } = await sb
          .from('posts')
          .select('*')
          .eq('id', data.id)
          .single();
        if (verifyErr || !verifiedPost?.id) {
          res.status(500).json({
            error: 'تم إرسال الطلب لكن تعذر تأكيد حفظ المنشور في قاعدة البيانات.',
          });
          return;
        }
        createdPost = verifiedPost as StoredPost;
      }
    } else if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
      res.status(503).json({
        error:
          'تعذر حفظ المنشور لأن الخادم غير متصل بـ Supabase (أضف SUPABASE_SERVICE_ROLE_KEY في إعدادات البيئة أو سجّل الدخول بحساب أدمن).',
      });
      return;
    } else {
      usedLocalFallback = true;
    }

    if (usedLocalFallback) {
      const now = new Date().toISOString();
      const created: StoredPost = {
        id: crypto.randomUUID(),
        ...parsed,
        created_at: now,
        updated_at: now,
      };
      const store = getContentStore();
      saveContentStore({
        ...store,
        posts: [created, ...store.posts],
      });
      const verifiedLocal =
        getContentStore().posts.find((p) => p.id === created.id) ?? null;
      if (!verifiedLocal) {
        res.status(500).json({ error: 'تعذر التحقق من حفظ المنشور على الخادم.' });
        return;
      }
      createdPost = verifiedLocal;
    }

    let broadcast: {
      notice: StoredNotice | null;
      noticeWarning: string | null;
      pushSentCount: number;
      pushSubscribers: number;
      pushWarning: string | null;
    } | null = null;

    if (notifyUsers) {
      const excerpt =
        parsed.body.length > 160
          ? `${parsed.body.slice(0, 157)}...`
          : parsed.body;
      broadcast = await broadcastAdminNoticeAndPush({
        sb,
        title: `تحديث جديد في ${parsed.category}: ${parsed.title}`,
        body: excerpt,
        url: `/?tab=library&category=${encodeURIComponent(parsed.category)}`,
        reminderTypeLabel: 'تحديث محتوى',
        saveNoticeRow: true,
        sendPush: true,
        strictNoticeDb: false,
      });
    }

    res.status(201).json({
      post: createdPost,
      verified: true,
      source: sb ? 'supabase' : 'server-store',
      broadcast,
    });
  });

  // Admin: seed starter + server-store posts into Supabase idempotently without altering server-store
  router.post(
    '/admin/posts/seed',
    requireAdmin,
    async (req: Request, res: Response) => {
      const sb = getSupabaseAdminWriteClient(req);
      const sourcePosts = collectSeedablePostsForSupabase();

      if (sb) {
        const { data: existingRows, error: readErr } = await sb
          .from('posts')
          .select('id, title, category, body');
        if (readErr) {
          if (!isMissingRelationError(readErr)) {
            const formatted = formatSupabaseDbError(
              readErr,
              'تعذر قراءة المنشورات الحالية من قاعدة البيانات'
            );
            res.status(formatted.status).json({ error: formatted.message });
            return;
          }
        } else {
          const existingIds = new Set(
            (existingRows || []).map((r) =>
              String((r as { id?: string }).id || '').toLowerCase()
            )
          );
          const existingExactSignatures = new Set(
            (existingRows || []).map((r) => {
              const item = r as { title?: string; category?: string; body?: string };
              return postContentSignature(
                String(item.title || ''),
                String(item.category || ''),
                String(item.body || '')
              );
            })
          );

          const pendingRows = sourcePosts
            .filter((p) => {
              const idMatch = existingIds.has(p.id.toLowerCase());
              const exactDuplicate = existingExactSignatures.has(
                postContentSignature(p.title, p.category, p.body)
              );
              return !idMatch && !exactDuplicate;
            })
            .map((p) => ({
              id: p.id,
              title: p.title,
              body: p.body,
              category: p.category,
              reference: p.reference ?? null,
              is_published: p.is_published !== false,
              created_at: p.created_at,
              updated_at: p.updated_at,
            }));

          let insertedCount = 0;
          if (pendingRows.length > 0) {
            for (let i = 0; i < pendingRows.length; i += 40) {
              const chunk = pendingRows.slice(i, i + 40);
              const { data: insertedRows, error } = await sb
                .from('posts')
                .upsert(chunk, { onConflict: 'id', ignoreDuplicates: true })
                .select('id');
              if (error) {
                const formatted = formatSupabaseDbError(
                  error,
                  'تعذر حفظ المحتوى المبدئي في قاعدة البيانات'
                );
                res.status(formatted.status).json({ error: formatted.message });
                return;
              }
              insertedCount += Array.isArray(insertedRows)
                ? insertedRows.length
                : chunk.length;
            }
          }

          const { count: totalInDatabase } = await sb
            .from('posts')
            .select('*', { count: 'exact', head: true });

          res.status(201).json({
            ok: true,
            source: 'supabase',
            inserted: insertedCount,
            skippedExisting: Math.max(0, sourcePosts.length - insertedCount),
            totalInDatabase: totalInDatabase ?? (existingRows?.length || 0) + insertedCount,
          });
          return;
        }
      }

      if (isSupabaseUrlConfigured()) {
        res.status(503).json({
          error:
            'يرجى إضافة SUPABASE_SERVICE_ROLE_KEY في متغيرات البيئة لحفظ المحتوى المبدئي في Supabase.',
        });
        return;
      }

      const store = getContentStore();
      res.status(201).json({
        ok: true,
        source: 'server-store',
        inserted: 0,
        skippedExisting: store.posts.length,
        totalInDatabase: 0,
      });
    }
  );

  // Admin: update post (strict UPDATE + confirmation read-back)
  router.put('/admin/posts/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'معرف المنشور غير صالح.' });
      return;
    }

    const sb = getSupabaseAdminWriteClient(req);
    const obj = (req.body || {}) as Record<string, unknown>;

    // Allow partial toggle of is_published OR full post update
    if (
      Object.keys(obj).length === 1 &&
      typeof obj.is_published === 'boolean'
    ) {
      let useLocalToggle = false;
      if (sb) {
        const { data, error } = await sb
          .from('posts')
          .update({ is_published: obj.is_published })
          .eq('id', id)
          .select('*')
          .single();
        if (!error && data?.id) {
          res.json({ post: data, verified: true });
          return;
        }
        if (isMissingRelationError(error)) {
          useLocalToggle = true;
        } else {
          const formatted = formatSupabaseDbError(
            error,
            'تعذر تحديث حالة نشر المنشور'
          );
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }
      } else if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
        res.status(503).json({
          error: 'تعذر تحديث المنشور لأن اتصال الخادم بقاعدة البيانات غير مكتمل.',
        });
        return;
      } else {
        useLocalToggle = true;
      }

      if (useLocalToggle) {
        const store = getContentStore();
        const idx = store.posts.findIndex((p) => p.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'المنشور غير موجود.' });
          return;
        }
        store.posts[idx] = {
          ...store.posts[idx],
          is_published: obj.is_published,
          updated_at: new Date().toISOString(),
        };
        saveContentStore(store);
        res.json({ post: store.posts[idx], verified: true });
        return;
      }
    }

    const parsed = validatePostBody(req.body);
    if (!parsed) {
      res.status(400).json({ error: 'بيانات المنشور غير صالحة.' });
      return;
    }

    let updatedPost: StoredPost | null = null;
    let useLocalUpdate = false;
    if (sb) {
      const { data, error } = await sb
        .from('posts')
        .update(parsed)
        .eq('id', id)
        .select('*')
        .single();
      if (error || !data?.id) {
        if (isMissingRelationError(error)) {
          useLocalUpdate = true;
        } else {
          const formatted = formatSupabaseDbError(
            error,
            'تعذر تحديث المنشور في قاعدة البيانات'
          );
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }
      } else {
        const { data: verifiedRow, error: verifyErr } = await sb
          .from('posts')
          .select('*')
          .eq('id', data.id)
          .single();
        if (verifyErr || !verifiedRow?.id) {
          res.status(500).json({ error: 'تعذر تأكيد تحديث المنشور من قاعدة البيانات.' });
          return;
        }
        updatedPost = verifiedRow as StoredPost;
      }
    } else if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
      res.status(503).json({
        error: 'تعذر تحديث المنشور لأن اتصال الخادم بقاعدة البيانات غير مكتمل.',
      });
      return;
    } else {
      useLocalUpdate = true;
    }

    if (useLocalUpdate) {
      const store = getContentStore();
      const idx = store.posts.findIndex((p) => p.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'المنشور غير موجود.' });
        return;
      }
      store.posts[idx] = {
        ...store.posts[idx],
        ...parsed,
        updated_at: new Date().toISOString(),
      };
      saveContentStore(store);
      updatedPost = store.posts[idx];
    }

    let broadcast = null;
    if (parsed.is_published && obj.notifyUsers === true) {
      const excerpt =
        parsed.body.length > 160
          ? `${parsed.body.slice(0, 157)}...`
          : parsed.body;
      broadcast = await broadcastAdminNoticeAndPush({
        sb,
        title: `تحديث جديد في ${parsed.category}: ${parsed.title}`,
        body: excerpt,
        url: `/?tab=library&category=${encodeURIComponent(parsed.category)}`,
        reminderTypeLabel: 'تحديث محتوى',
        saveNoticeRow: true,
        sendPush: true,
        strictNoticeDb: false,
      });
    }

    res.json({ post: updatedPost, verified: true, broadcast });
  });

  // Admin: delete post
  router.delete(
    '/admin/posts/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const id = String(req.params.id || '').trim();
      if (!id || id.length > 100) {
        res.status(400).json({ error: 'معرف المنشور غير صالح.' });
        return;
      }

      const sb = getSupabaseAdminWriteClient(req);
      let useLocalDelete = false;
      if (sb) {
        const { error } = await sb.from('posts').delete().eq('id', id);
        if (!error) {
          res.json({ ok: true });
          return;
        }
        if (isMissingRelationError(error)) {
          useLocalDelete = true;
        } else {
          const formatted = formatSupabaseDbError(
            error,
            'تعذر حذف المنشور من قاعدة البيانات'
          );
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }
      } else if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
        res.status(503).json({
          error: 'تعذر حذف المنشور لأن اتصال الخادم بقاعدة البيانات غير مكتمل.',
        });
        return;
      } else {
        useLocalDelete = true;
      }

      if (useLocalDelete) {
        const store = getContentStore();
        saveContentStore({
          ...store,
          posts: store.posts.filter((p) => p.id !== id),
        });
        res.json({ ok: true });
      }
    }
  );

  // Admin: publish notification (strict INSERT + verification, then optional Web Push)
  router.post(
    '/admin/notifications',
    requireAdmin,
    async (req: Request, res: Response) => {
      const obj = (req.body || {}) as Record<string, unknown>;
      const title = typeof obj.title === 'string' ? obj.title.trim() : '';
      const body = typeof obj.body === 'string' ? obj.body.trim() : '';
      const alsoSendPush = obj.alsoSendPush !== false;

      if (!title || title.length > 200 || !body || body.length > 4000) {
        res.status(400).json({ error: 'يرجى إدخال عنوان ونص الإشعار.' });
        return;
      }

      const sb = getSupabaseAdminWriteClient(req);
      try {
        const broadcast = await broadcastAdminNoticeAndPush({
          sb,
          title,
          body,
          url: '/?tab=notifications',
          reminderTypeLabel: 'إشعار عام',
          saveNoticeRow: true,
          sendPush: alsoSendPush,
          strictNoticeDb: true,
        });

        res.status(201).json({
          notification: broadcast.notice,
          verified: true,
          pushSentCount: broadcast.pushSentCount,
          pushSubscribers: broadcast.pushSubscribers,
          pushWarning: broadcast.pushWarning,
        });
      } catch (err: unknown) {
        const httpStatus =
          typeof err === 'object' &&
          err !== null &&
          'httpStatus' in err &&
          typeof (err as { httpStatus?: unknown }).httpStatus === 'number'
            ? (err as { httpStatus: number }).httpStatus
            : 500;
        res.status(httpStatus).json({
          error:
            err instanceof Error
              ? err.message
              : 'تعذر نشر الإشعار في قاعدة البيانات.',
        });
      }
    }
  );

  // Admin: delete notification
  router.delete(
    '/admin/notifications/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const id = String(req.params.id || '').trim();
      if (!id || id.length > 100) {
        res.status(400).json({ error: 'معرف الإشعار غير صالح.' });
        return;
      }

      const sb = getSupabaseAdminWriteClient(req);
      let useLocalNoticeDel = false;
      if (sb) {
        const { error } = await sb.from('notifications').delete().eq('id', id);
        if (!error) {
          const store = getContentStore();
          if (store.notices.some((n) => n.id === id)) {
            saveContentStore({
              ...store,
              notices: store.notices.filter((n) => n.id !== id),
            });
          }
          res.json({ ok: true });
          return;
        }
        if (isMissingRelationError(error)) {
          useLocalNoticeDel = true;
        } else {
          const formatted = formatSupabaseDbError(
            error,
            'تعذر حذف الإشعار من قاعدة البيانات'
          );
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }
      } else if (isEphemeralServerlessEnv() && isSupabaseUrlConfigured()) {
        res.status(503).json({
          error: 'تعذر حذف الإشعار لأن اتصال الخادم بقاعدة البيانات غير مكتمل.',
        });
        return;
      } else {
        useLocalNoticeDel = true;
      }

      if (useLocalNoticeDel) {
        const store = getContentStore();
        saveContentStore({
          ...store,
          notices: store.notices.filter((n) => n.id !== id),
        });
        res.json({ ok: true });
      }
    }
  );

  // Admin: real registered users directory synced directly from Supabase + live project diagnostics
  router.get('/admin/users', requireAdmin, async (_req: Request, res: Response) => {
    const rawUrl = getConfiguredSupabaseUrl();
    const anonConfigured = Boolean(getConfiguredSupabaseAnonKey());
    const serviceInfo = getSupabaseServiceKeyInfo();
    const serviceKeyConfigured = Boolean(serviceInfo.key);

    const sbAdmin = getSupabaseAdminClient();
    let supabaseHost: string | null = null;
    if (rawUrl) {
      try {
        supabaseHost = new URL(rawUrl).hostname;
      } catch {
        supabaseHost = null;
      }
    }

    const tableNames = [
      'profiles',
      'posts',
      'notifications',
      'user_gamification',
      'point_transactions',
      'quiz_questions',
      'quiz_daily_progress',
      'quiz_user_answers',
      'push_subscriptions',
      'push_logs',
      'push_scheduled_notifications',
      'daily_reminders',
      'quran_reading_progress',
      'quran_bookmarks',
      'quran_favorites',
      'quran_user_settings',
      'app_settings',
      'islamic_reminder_preferences',
      'islamic_prayer_times_cache',
      'islamic_reminder_jobs',
      'islamic_reminder_logs',
    ] as const;

    const tableDiagnostics: Record<
      string,
      { ok: boolean; count: number; error: string | null }
    > = {};

    if (!sbAdmin) {
      for (const tbl of tableNames) {
        tableDiagnostics[tbl] = {
          ok: false,
          count: 0,
          error: !rawUrl
            ? 'متغير SUPABASE_URL غير مضبوط في بيئة التشغيل.'
            : serviceInfo.reason === 'wrong_key_type_anon'
            ? 'تم وضع مفتاح Anon/Publishable بدلاً من SUPABASE_SERVICE_ROLE_KEY السري.'
            : 'متغير SUPABASE_SERVICE_ROLE_KEY غير مضبوط في بيئة التشغيل.',
        };
      }

      // Return ONLY genuine registered members from local store if any exist (never mock/fake data)
      const membersStore = getMembersStore();
      const gamStore = getGamificationStore();
      const quizStore = getQuizStore();
      const pushStore = getPushStore();
      const todayCairo = getCairoDateString();

      const users = membersStore.members.map((m) => {
        const g = gamStore.users[m.id];
        const pts = Math.max(0, Number(g?.points) || 0);
        const daily = quizStore.dailyProgress.find(
          (d) => d.user_id === m.id && d.day_date === todayCairo
        );
        const userAns = quizStore.answers.filter((a) => a.user_id === m.id);
        const pushCount = pushStore.subscriptions.filter(
          (s) => s.is_active && (s.user_identifier === m.phone || s.user_identifier === m.id)
        ).length;
        return {
          id: m.id,
          fullName: pickRealMemberName(g?.display_name, m.full_name) || m.phone,
          phone: m.phone || null,
          email: m.email || null,
          avatarUrl: pickValidAvatar(g?.avatar_url, m.avatar_url),
          role: 'member' as const,
          createdAt: m.created_at,
          lastSignInAt: null,
          points: pts,
          badgeTitle: computeBadgeProgress(pts).badge_title,
          streakDays: Number(g?.streak_days) || 0,
          referralsCount: Number(g?.referrals_count) || 0,
          referralCode: g?.referral_code || null,
          referredBy: g?.referred_by || null,
          lastAchievementLabel: g?.last_achievement_label || null,
          quizTodayAnswered: daily?.question_ids
            ? userAns.filter(
                (a) => a.day_date === todayCairo && daily.question_ids.includes(a.question_id)
              ).length
            : 0,
          quizTodayCorrect: Number(daily?.correct_count) || 0,
          quizTodayStatus: daily?.status || 'not_started',
          quizTotalAnswered: userAns.length,
          quizTotalCorrect: userAns.filter((a) => a.is_correct).length,
          pushSubscriptionsCount: pushCount,
        };
      });

      res.json({
        source: 'not-configured',
        users,
        totalCount: users.length,
        diagnostics: {
          supabaseUrlConfigured: Boolean(rawUrl),
          supabaseAnonKeyConfigured: anonConfigured,
          supabaseServiceRoleConfigured: serviceKeyConfigured,
          supabaseHost,
          authConnected: false,
          authError: !serviceKeyConfigured
            ? 'لا يمكن قراءة Auth من Supabase بدون SUPABASE_SERVICE_ROLE_KEY على الخادم.'
            : null,
          tables: tableDiagnostics,
          checkedAt: new Date().toISOString(),
        },
      });
      return;
    }

    // Check table connectivity & real counts in parallel
    await Promise.all(
      tableNames.map(async (tbl) => {
        try {
          const { count, error } = await sbAdmin
            .from(tbl)
            .select('*', { count: 'exact', head: true });
          tableDiagnostics[tbl] = {
            ok: !error,
            count: typeof count === 'number' ? count : 0,
            error: error ? error.message : null,
          };
        } catch (err: unknown) {
          tableDiagnostics[tbl] = {
            ok: false,
            count: 0,
            error: err instanceof Error ? err.message : 'تعذر فحص الجدول.',
          };
        }
      })
    );

    let authConnected = false;
    let authError: string | null = null;
    const authUsers: Array<{
      id: string;
      email: string | null;
      phone: string | null;
      created_at: string;
      last_sign_in_at: string | null;
      user_metadata: Record<string, unknown>;
    }> = [];

    try {
      for (let page = 1; page <= 10; page += 1) {
        const { data, error } = await sbAdmin.auth.admin.listUsers({
          page,
          perPage: 200,
        });
        if (error) {
          authError = error.message;
          break;
        }
        authConnected = true;
        const batch = data?.users || [];
        for (const u of batch) {
          authUsers.push({
            id: u.id,
            email: u.email ?? null,
            phone: u.phone ?? null,
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at ?? null,
            user_metadata: (u.user_metadata || {}) as Record<string, unknown>,
          });
        }
        if (batch.length < 200) break;
      }
    } catch (err: unknown) {
      authError = err instanceof Error ? err.message : 'تعذر الاتصال بـ Supabase Auth.';
    }

    const todayCairo = getCairoDateString();

    const [
      { data: profilesRows },
      { data: gamRows },
      { data: dailyRows },
      { data: answerRows },
      { data: pushRows },
    ] = await Promise.all([
      sbAdmin
        .from('profiles')
        .select('id, email, phone, full_name, avatar_url, role, created_at')
        .then((r) => r, () => ({ data: null })),
      sbAdmin
        .from('user_gamification')
        .select(
          'user_id, display_name, avatar_url, points, streak_days, referrals_count, referral_code, referred_by, last_achievement_label, updated_at'
        )
        .then((r) => r, () => ({ data: null })),
      sbAdmin
        .from('quiz_daily_progress')
        .select('user_id, answered_count, correct_count, status, completed_at')
        .eq('day_date', todayCairo)
        .then((r) => r, () => ({ data: null })),
      sbAdmin
        .from('quiz_user_answers')
        .select('user_id, is_correct, points_awarded')
        .then((r) => r, () => ({ data: null })),
      sbAdmin
        .from('push_subscriptions')
        .select('id, user_id, user_identifier, is_active')
        .eq('is_active', true)
        .then(
          (r) => (r.error ? sbAdmin.from('push_subscriptions').select('id, user_identifier, is_active').eq('is_active', true) : r),
          () => ({ data: null })
        ),
    ]);

    const profileById = new Map<string, Record<string, unknown>>();
    for (const p of profilesRows || []) {
      profileById.set(String(p.id), p as Record<string, unknown>);
    }

    const gamById = new Map<string, Record<string, unknown>>();
    for (const g of gamRows || []) {
      gamById.set(String(g.user_id), g as Record<string, unknown>);
    }

    const dailyById = new Map<string, Record<string, unknown>>();
    for (const d of dailyRows || []) {
      dailyById.set(String(d.user_id), d as Record<string, unknown>);
    }

    const answerStatsById = new Map<
      string,
      { total: number; correct: number; quizPoints: number }
    >();
    for (const a of answerRows || []) {
      const row = a as { user_id: string; is_correct?: boolean; points_awarded?: number };
      const cur = answerStatsById.get(row.user_id) || {
        total: 0,
        correct: 0,
        quizPoints: 0,
      };
      cur.total += 1;
      if (row.is_correct) {
        cur.correct += 1;
        cur.quizPoints += Math.max(0, Number(row.points_awarded) || 0);
      }
      answerStatsById.set(row.user_id, cur);
    }

    const pushSubIdsByKey = new Map<string, Set<string>>();
    for (const sub of pushRows || []) {
      const row = sub as { id?: string; user_id?: string; user_identifier?: string };
      const subId = String(row.id || `${row.user_id || ''}:${row.user_identifier || ''}`);
      for (const rawKey of [row.user_id, row.user_identifier]) {
        const ident = String(rawKey || '').trim();
        if (!ident) continue;
        let bucket = pushSubIdsByKey.get(ident);
        if (!bucket) {
          bucket = new Set<string>();
          pushSubIdsByKey.set(ident, bucket);
        }
        bucket.add(subId);
      }
    }

    const allUserIds = new Set<string>([
      ...authUsers.map((u) => u.id),
      ...profileById.keys(),
      ...gamById.keys(),
    ]);

    const authById = new Map(authUsers.map((u) => [u.id, u]));

    const users = Array.from(allUserIds)
      .map((uid) => {
        const authU = authById.get(uid);
        const prof = profileById.get(uid);
        const gam = gamById.get(uid);
        const daily = dailyById.get(uid);
        const ansStats = answerStatsById.get(uid) || {
          total: 0,
          correct: 0,
          quizPoints: 0,
        };
        const meta = authU?.user_metadata || {};

        const rawPhone =
          (typeof prof?.phone === 'string' && prof.phone.trim()) ||
          (typeof meta.phone === 'string' && meta.phone.trim()) ||
          (authU?.phone && authU.phone.trim()) ||
          null;
        const rawEmail =
          (typeof prof?.email === 'string' && prof.email.trim()) ||
          (authU?.email && authU.email.trim()) ||
          null;
        const cleanDisplayEmail =
          rawEmail && rawEmail.endsWith('@phone.zadalmuslim.app')
            ? null
            : rawEmail;

        const derivedPhoneFromEmail =
          !rawPhone && rawEmail && /^p(01[0125]\d{8})@phone\.zadalmuslim\.app$/i.test(rawEmail)
            ? rawEmail.slice(1, 12)
            : null;
        const finalPhone = rawPhone || derivedPhoneFromEmail;

        const fullName =
          pickRealMemberName(
            typeof prof?.full_name === 'string' ? prof.full_name : null,
            typeof meta.full_name === 'string' ? meta.full_name : null,
            typeof gam?.display_name === 'string' ? gam.display_name : null
          ) ||
          finalPhone ||
          cleanDisplayEmail ||
          'مستخدم مسجل';

        const avatarUrl = pickValidAvatar(
          typeof prof?.avatar_url === 'string' ? prof.avatar_url : null,
          typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
          typeof gam?.avatar_url === 'string' ? gam.avatar_url : null
        );

        const role: 'admin' | 'member' =
          prof?.role === 'admin' ? 'admin' : 'member';

        const gamPoints = Math.max(0, Number(gam?.points) || 0);
        const points = Math.max(gamPoints, ansStats.quizPoints);

        const matchedSubIds = new Set<string>();
        for (const lookupKey of [uid, finalPhone, cleanDisplayEmail]) {
          if (!lookupKey) continue;
          const bucket = pushSubIdsByKey.get(lookupKey);
          if (bucket) {
            for (const sid of bucket) matchedSubIds.add(sid);
          }
        }
        const pushCount = matchedSubIds.size;

        return {
          id: uid,
          fullName,
          phone: finalPhone,
          email: cleanDisplayEmail,
          avatarUrl,
          role,
          createdAt:
            authU?.created_at ||
            (typeof prof?.created_at === 'string' ? prof.created_at : null) ||
            (typeof gam?.updated_at === 'string' ? gam.updated_at : new Date().toISOString()),
          lastSignInAt: authU?.last_sign_in_at || null,
          points,
          badgeTitle: computeBadgeProgress(points).badge_title,
          streakDays: Number(gam?.streak_days) || 0,
          referralsCount: Number(gam?.referrals_count) || 0,
          referralCode:
            typeof gam?.referral_code === 'string' ? gam.referral_code : null,
          referredBy:
            typeof gam?.referred_by === 'string' ? gam.referred_by : null,
          lastAchievementLabel:
            typeof gam?.last_achievement_label === 'string'
              ? gam.last_achievement_label
              : null,
          quizTodayAnswered: Number(daily?.answered_count) || 0,
          quizTodayCorrect: Number(daily?.correct_count) || 0,
          quizTodayStatus:
            daily?.status === 'completed' || daily?.status === 'in_progress'
              ? (daily.status as 'completed' | 'in_progress')
              : ('not_started' as const),
          quizTotalAnswered: ansStats.total,
          quizTotalCorrect: ansStats.correct,
          pushSubscriptionsCount: pushCount,
        };
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

    res.json({
      source: 'supabase',
      users,
      totalCount: users.length,
      diagnostics: {
        supabaseUrlConfigured: Boolean(rawUrl),
        supabaseAnonKeyConfigured: anonConfigured,
        supabaseServiceRoleConfigured: serviceKeyConfigured,
        supabaseHost,
        authConnected,
        authError,
        tables: tableDiagnostics,
        checkedAt: new Date().toISOString(),
      },
    });
  });

  // Admin: non-destructive idempotent backfill for missing profiles, gamification rows, and quiz seed bank
  router.post('/admin/supabase/backfill', requireAdmin, async (_req: Request, res: Response) => {
    const sbAdmin = getSupabaseAdminClient();
    if (!sbAdmin) {
      res.status(503).json({
        error: 'الخادم غير متصل بـ Supabase بعد (يلزم ضبط VITE_SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY).',
      });
      return;
    }

    const allTables = [
      'profiles',
      'posts',
      'notifications',
      'user_gamification',
      'point_transactions',
      'quiz_questions',
      'quiz_daily_progress',
      'quiz_user_answers',
      'push_subscriptions',
      'push_logs',
      'push_scheduled_notifications',
      'daily_reminders',
      'quran_reading_progress',
      'quran_bookmarks',
      'quran_favorites',
      'quran_user_settings',
      'app_settings',
      'islamic_reminder_preferences',
      'islamic_prayer_times_cache',
      'islamic_reminder_jobs',
      'islamic_reminder_logs',
    ] as const;

    const tables: Record<string, { ok: boolean; count: number; error: string | null }> = {};
    await Promise.all(
      allTables.map(async (tbl) => {
        try {
          const { count, error } = await sbAdmin
            .from(tbl)
            .select('*', { count: 'exact', head: true });
          tables[tbl] = {
            ok: !error,
            count: typeof count === 'number' ? count : 0,
            error: error ? error.message : null,
          };
        } catch (err: unknown) {
          tables[tbl] = {
            ok: false,
            count: 0,
            error: err instanceof Error ? err.message : 'تعذر فحص الجدول.',
          };
        }
      })
    );

    const authUsers: Array<{
      id: string;
      email: string | null;
      phone: string | null;
      user_metadata: Record<string, unknown>;
    }> = [];

    for (let page = 1; page <= 10; page += 1) {
      const { data, error } = await sbAdmin.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (error) {
        res.status(500).json({ error: `تعذر قراءة قائمة المستخدمين من Auth: ${error.message}` });
        return;
      }
      const batch = data?.users || [];
      for (const u of batch) {
        authUsers.push({
          id: u.id,
          email: u.email ?? null,
          phone: u.phone ?? null,
          user_metadata: (u.user_metadata || {}) as Record<string, unknown>,
        });
      }
      if (batch.length < 200) break;
    }

    const [{ data: existingProfiles }, { data: existingGam }] = await Promise.all([
      sbAdmin.from('profiles').select('id'),
      sbAdmin.from('user_gamification').select('user_id'),
    ]);

    const existingProfileIds = new Set((existingProfiles || []).map((p) => String(p.id)));
    const existingGamIds = new Set((existingGam || []).map((g) => String(g.user_id)));

    let profilesBackfilled = 0;
    let gamificationBackfilled = 0;

    if (tables.profiles?.ok) {
      for (const u of authUsers) {
        if (existingProfileIds.has(u.id)) continue;
        const meta = u.user_metadata || {};
        const derivedPhone =
          (typeof meta.phone === 'string' && meta.phone.trim()) ||
          (u.phone && u.phone.trim()) ||
          (u.email && /^p(01[0125]\d{8})@phone\.zadalmuslim\.app$/i.test(u.email)
            ? u.email.slice(1, 12)
            : '') ||
          '';
        const fullName = typeof meta.full_name === 'string' ? meta.full_name.trim() : '';
        const avatarUrl = typeof meta.avatar_url === 'string' && meta.avatar_url.trim() ? meta.avatar_url.trim() : null;
        const { error: upErr } = await sbAdmin.from('profiles').upsert(
          {
            id: u.id,
            email: u.email || '',
            phone: derivedPhone,
            full_name: fullName,
            ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
            role: 'member',
          },
          { onConflict: 'id', ignoreDuplicates: true }
        );
        if (!upErr) {
          profilesBackfilled += 1;
        }
      }
    }

    if (tables.user_gamification?.ok) {
      const chunkSize = 5;
      for (let i = 0; i < authUsers.length; i += chunkSize) {
        const chunk = authUsers.slice(i, i + chunkSize);
        await Promise.all(
          chunk.map(async (u) => {
            const meta = u.user_metadata || {};
            const fullName =
              typeof meta.full_name === 'string' ? meta.full_name.trim() : null;
            const avatarUrl =
              typeof meta.avatar_url === 'string' && meta.avatar_url.trim()
                ? meta.avatar_url.trim()
                : null;
            const hadRow = existingGamIds.has(u.id);
            await ensureUserGamification({
              sb: sbAdmin,
              getLocalStore: getGamificationStore,
              saveLocalStore: saveGamificationStore,
              userId: u.id,
              displayName: fullName,
              avatarUrl,
            });
            if (!hadRow) gamificationBackfilled += 1;
          })
        );
      }
    }

    const { ensureSupabaseQuizSeeded } = await import('./quiz.ts');
    const quizSeeded = tables.quiz_questions?.ok
      ? await ensureSupabaseQuizSeeded(sbAdmin, true)
      : false;

    const readyTables = Object.values(tables).filter((t) => t.ok).length;

    res.json({
      ok: true,
      authUsersCount: authUsers.length,
      profilesBackfilled,
      gamificationBackfilled,
      quizSeeded,
      readyTables,
      totalTables: allTables.length,
      tables,
    });
  });

  // ============================================================================
  // Web Push Subscriptions & Preferences (Public / Device Endpoints)
  // ============================================================================

  function parsePrayerLocationPayload(raw: unknown): {
    lat: number | null;
    lon: number | null;
    cityKey: string | null;
  } {
    if (!raw || typeof raw !== 'object') {
      return { lat: null, lon: null, cityKey: null };
    }
    const obj = raw as Record<string, unknown>;
    const lat = Number(obj.lat);
    const lon = Number(obj.lon);
    const hasCoords =
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180;
    const cityKey =
      typeof obj.cityKey === 'string' && obj.cityKey.trim()
        ? obj.cityKey.trim().slice(0, 60)
        : null;
    return {
      lat: hasCoords ? Number(lat.toFixed(4)) : null,
      lon: hasCoords ? Number(lon.toFixed(4)) : null,
      cityKey,
    };
  }

  router.get('/push/vapid-public-key', (_req: Request, res: Response) => {
    const vapid = getVapidConfig();
    res.json({
      configured: vapid.configured,
      publicKey: vapid.publicKey,
      reason: vapid.reason,
    });
  });

  router.post('/push/subscribe', async (req: Request, res: Response) => {
    const obj = (req.body || {}) as Record<string, unknown>;
    const sub = obj.subscription as
      | { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
      | undefined;

    if (!sub || !isValidPushEndpoint(sub.endpoint)) {
      res.status(400).json({ error: 'بيانات اشتراك الإشعارات غير صالحة.' });
      return;
    }

    const p256dh =
      typeof sub.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const auth = typeof sub.keys?.auth === 'string' ? sub.keys.auth.trim() : '';
    if (!p256dh || !auth || p256dh.length > 500 || auth.length > 500) {
      res.status(400).json({ error: 'مفاتيح التشفير الخاصة بالجهاز غير مكتملة.' });
      return;
    }

    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);

    const preferences = normalizePreferences(obj.preferences);
    const clientIdentifier =
      typeof obj.userIdentifier === 'string' && obj.userIdentifier.trim()
        ? obj.userIdentifier.trim().slice(0, 120)
        : null;
    const userId = authUser?.userId || null;
    const userIdentifier = userId || clientIdentifier;
    const deviceLabel =
      typeof obj.deviceLabel === 'string' && obj.deviceLabel.trim()
        ? obj.deviceLabel.trim().slice(0, 120)
        : null;
    const timezone = normalizeTimezone(obj.timezone);
    const prayerLoc = parsePrayerLocationPayload(obj.prayerLocation);
    const oldEndpoint = isValidPushEndpoint(obj.oldEndpoint)
      ? obj.oldEndpoint
      : null;
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 300) || null;

    if (sb) {
      try {
        if (oldEndpoint && oldEndpoint !== sub.endpoint) {
          await sb
            .from('push_subscriptions')
            .update({ is_active: false })
            .eq('endpoint', oldEndpoint);
        }

        const upsertPayload: Record<string, unknown> = {
          endpoint: sub.endpoint,
          p256dh,
          auth,
          user_id: userId,
          user_identifier: userIdentifier,
          device_label: deviceLabel,
          user_agent: userAgent,
          timezone,
          is_active: true,
          preferences,
        };
        if (prayerLoc.lat !== null && prayerLoc.lon !== null) {
          upsertPayload.prayer_lat = prayerLoc.lat;
          upsertPayload.prayer_lon = prayerLoc.lon;
        }
        if (prayerLoc.cityKey) {
          upsertPayload.prayer_city_key = prayerLoc.cityKey;
        }

        let { error } = await sb
          .from('push_subscriptions')
          .upsert(upsertPayload, { onConflict: 'endpoint' });

        // Graceful compatibility if migration columns haven't been applied yet
        if (
          error &&
          /(user_id|timezone|prayer_lat|prayer_lon|prayer_city_key)/i.test(
            error.message || ''
          )
        ) {
          const legacyPayload = {
            endpoint: sub.endpoint,
            p256dh,
            auth,
            user_identifier: userIdentifier,
            device_label: deviceLabel,
            user_agent: userAgent,
            is_active: true,
            preferences,
          };
          const retry = await sb
            .from('push_subscriptions')
            .upsert(legacyPayload, { onConflict: 'endpoint' });
          error = retry.error;
        }

        if (!error) {
          res.status(201).json({
            ok: true,
            isActive: true,
            preferences,
            timezone,
            userId,
          });
          return;
        }
      } catch {
        // Fallback to server store if Supabase push_subscriptions table is missing
      }
    }

    const store = getPushStore();
    const now = new Date().toISOString();
    let updatedSubs = store.subscriptions.map((item) =>
      oldEndpoint && item.endpoint === oldEndpoint && item.endpoint !== sub.endpoint
        ? { ...item, is_active: false, updated_at: now }
        : item
    );

    const existingIdx = updatedSubs.findIndex((item) => item.endpoint === sub.endpoint);
    if (existingIdx >= 0) {
      updatedSubs[existingIdx] = {
        ...updatedSubs[existingIdx],
        p256dh,
        auth,
        user_id: userId ?? updatedSubs[existingIdx].user_id ?? null,
        user_identifier: userIdentifier ?? updatedSubs[existingIdx].user_identifier,
        device_label: deviceLabel ?? updatedSubs[existingIdx].device_label,
        user_agent: userAgent,
        timezone,
        prayer_lat:
          prayerLoc.lat !== null
            ? prayerLoc.lat
            : updatedSubs[existingIdx].prayer_lat ?? null,
        prayer_lon:
          prayerLoc.lon !== null
            ? prayerLoc.lon
            : updatedSubs[existingIdx].prayer_lon ?? null,
        prayer_city_key:
          prayerLoc.cityKey ?? updatedSubs[existingIdx].prayer_city_key ?? null,
        is_active: true,
        preferences,
        updated_at: now,
      };
    } else {
      const created: StoredPushSubscription = {
        id: crypto.randomUUID(),
        endpoint: sub.endpoint,
        p256dh,
        auth,
        user_id: userId,
        user_identifier: userIdentifier,
        device_label: deviceLabel,
        user_agent: userAgent,
        timezone,
        prayer_lat: prayerLoc.lat,
        prayer_lon: prayerLoc.lon,
        prayer_city_key: prayerLoc.cityKey,
        last_sent_map: {},
        is_active: true,
        preferences,
        created_at: now,
        updated_at: now,
      };
      updatedSubs = [created, ...updatedSubs];
    }

    savePushStore({ ...store, subscriptions: updatedSubs });
    res.status(201).json({
      ok: true,
      isActive: true,
      preferences,
      timezone,
      userId,
    });
  });

  router.post('/push/unsubscribe', async (req: Request, res: Response) => {
    const obj = (req.body || {}) as Record<string, unknown>;
    if (!isValidPushEndpoint(obj.endpoint)) {
      res.status(400).json({ error: 'معرّف الاشتراك غير صالح.' });
      return;
    }

    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    let existingOwnerId: string | null = null;

    if (sb) {
      try {
        const { data: existingRow } = await sb
          .from('push_subscriptions')
          .select('user_id, user_identifier')
          .eq('endpoint', obj.endpoint)
          .maybeSingle();
        if (existingRow) {
          const rowObj = existingRow as Record<string, unknown>;
          const uid =
            typeof rowObj.user_id === 'string' && rowObj.user_id.trim()
              ? rowObj.user_id.trim()
              : typeof rowObj.user_identifier === 'string' && rowObj.user_identifier.trim()
              ? rowObj.user_identifier.trim()
              : null;
          existingOwnerId = uid;
        }
      } catch {
        // Ignore lookup error and check local store
      }
    }

    const store = getPushStore();
    if (!existingOwnerId) {
      const localSub = store.subscriptions.find((s) => s.endpoint === obj.endpoint);
      if (localSub?.user_id && localSub.user_id.trim()) {
        existingOwnerId = localSub.user_id.trim();
      }
    }

    if (
      existingOwnerId &&
      (!authUser || (authUser.userId !== existingOwnerId && authUser.role !== 'admin'))
    ) {
      res.status(403).json({
        error: 'لا تملك صلاحية تعطيل اشتراك جهاز يخص مستخدماً آخر.',
      });
      return;
    }

    if (sb) {
      try {
        const { error } = await sb
          .from('push_subscriptions')
          .update({ is_active: false })
          .eq('endpoint', obj.endpoint);
        if (!error) {
          res.json({ ok: true, isActive: false });
          return;
        }
      } catch {
        // Fallback to server store
      }
    }

    savePushStore({
      ...store,
      subscriptions: store.subscriptions.map((s) =>
        s.endpoint === obj.endpoint
          ? { ...s, is_active: false, updated_at: new Date().toISOString() }
          : s
      ),
    });
    res.json({ ok: true, isActive: false });
  });

  router.post('/push/preferences', async (req: Request, res: Response) => {
    const obj = (req.body || {}) as Record<string, unknown>;
    if (!isValidPushEndpoint(obj.endpoint)) {
      res.status(400).json({ error: 'يرجى تفعيل اشتراك الجهاز أولاً.' });
      return;
    }

    const preferences = normalizePreferences(obj.preferences);
    const hasIsActive = typeof obj.isActive === 'boolean';
    const hasTimezone = typeof obj.timezone === 'string' && obj.timezone.trim().length > 0;
    const timezone = hasTimezone ? normalizeTimezone(obj.timezone) : null;
    const prayerLoc = parsePrayerLocationPayload(obj.prayerLocation);

    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    let existingOwnerId: string | null = null;

    if (sb) {
      try {
        const { data: existingRow } = await sb
          .from('push_subscriptions')
          .select('user_id, user_identifier')
          .eq('endpoint', obj.endpoint)
          .maybeSingle();
        if (existingRow) {
          const rowObj = existingRow as Record<string, unknown>;
          const uid =
            typeof rowObj.user_id === 'string' && rowObj.user_id.trim()
              ? rowObj.user_id.trim()
              : typeof rowObj.user_identifier === 'string' && rowObj.user_identifier.trim()
              ? rowObj.user_identifier.trim()
              : null;
          existingOwnerId = uid;
        }
      } catch {
        // Ignore lookup error and check local store
      }
    }

    const store = getPushStore();
    if (!existingOwnerId) {
      const localSub = store.subscriptions.find((s) => s.endpoint === obj.endpoint);
      if (localSub?.user_id && localSub.user_id.trim()) {
        existingOwnerId = localSub.user_id.trim();
      }
    }

    if (
      existingOwnerId &&
      (!authUser || (authUser.userId !== existingOwnerId && authUser.role !== 'admin'))
    ) {
      res.status(403).json({
        error: 'لا تملك صلاحية تعديل تفضيلات اشتراك جهاز يخص مستخدماً آخر.',
      });
      return;
    }

    if (sb) {
      try {
        const patch: Record<string, unknown> = { preferences };
        if (hasIsActive) patch.is_active = obj.isActive;
        if (timezone) patch.timezone = timezone;
        if (authUser?.userId) {
          patch.user_id = authUser.userId;
          patch.user_identifier = authUser.userId;
        }
        if (prayerLoc.lat !== null && prayerLoc.lon !== null) {
          patch.prayer_lat = prayerLoc.lat;
          patch.prayer_lon = prayerLoc.lon;
        }
        if (prayerLoc.cityKey) {
          patch.prayer_city_key = prayerLoc.cityKey;
        }

        let { error } = await sb
          .from('push_subscriptions')
          .update(patch)
          .eq('endpoint', obj.endpoint);

        if (
          error &&
          /(user_id|timezone|prayer_lat|prayer_lon|prayer_city_key)/i.test(
            error.message || ''
          )
        ) {
          const legacyPatch: Record<string, unknown> = { preferences };
          if (hasIsActive) legacyPatch.is_active = obj.isActive;
          const retry = await sb
            .from('push_subscriptions')
            .update(legacyPatch)
            .eq('endpoint', obj.endpoint);
          error = retry.error;
        }

        if (!error) {
          res.json({
            ok: true,
            isActive: hasIsActive ? Boolean(obj.isActive) : true,
            preferences,
          });
          return;
        }
      } catch {
        // Fallback to server store
      }
    }

    savePushStore({
      ...store,
      subscriptions: store.subscriptions.map((s) =>
        s.endpoint === obj.endpoint
          ? {
              ...s,
              preferences,
              user_id: authUser?.userId ?? s.user_id ?? null,
              timezone: timezone ?? s.timezone ?? 'Africa/Cairo',
              prayer_lat:
                prayerLoc.lat !== null ? prayerLoc.lat : s.prayer_lat ?? null,
              prayer_lon:
                prayerLoc.lon !== null ? prayerLoc.lon : s.prayer_lon ?? null,
              prayer_city_key:
                prayerLoc.cityKey ?? s.prayer_city_key ?? null,
              is_active: hasIsActive ? Boolean(obj.isActive) : s.is_active,
              updated_at: new Date().toISOString(),
            }
          : s
      ),
    });
    res.json({
      ok: true,
      isActive: hasIsActive ? Boolean(obj.isActive) : true,
      preferences,
    });
  });

  router.post('/push/subscription-status', async (req: Request, res: Response) => {
    const obj = (req.body || {}) as Record<string, unknown>;
    if (!isValidPushEndpoint(obj.endpoint)) {
      res.json({
        subscribed: false,
        isActive: false,
        preferences: DEFAULT_PUSH_PREFERENCES,
      });
      return;
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('push_subscriptions')
          .select('is_active, preferences')
          .eq('endpoint', obj.endpoint)
          .maybeSingle();

        if (!error) {
          if (!data) {
            res.json({
              subscribed: false,
              isActive: false,
              preferences: DEFAULT_PUSH_PREFERENCES,
            });
            return;
          }
          res.json({
            subscribed: true,
            isActive: Boolean(data.is_active),
            preferences: normalizePreferences(data.preferences),
          });
          return;
        }
      } catch {
        // Fallback to server store
      }
    }

    const store = getPushStore();
    const found = store.subscriptions.find((s) => s.endpoint === obj.endpoint);
    if (!found) {
      res.json({
        subscribed: false,
        isActive: false,
        preferences: DEFAULT_PUSH_PREFERENCES,
      });
      return;
    }
    res.json({
      subscribed: true,
      isActive: found.is_active,
      preferences: normalizePreferences(found.preferences),
    });
  });

  // ============================================================================
  // Admin Web Push & Daily Reminders Management
  // ============================================================================

  async function ensureSupabaseReminders(
    sb: SupabaseClient
  ): Promise<StoredDailyReminder[]> {
    const { data: existing, error } = await sb
      .from('daily_reminders')
      .select('*')
      .order('send_time', { ascending: true });
    if (error) {
      throw new Error(error.message);
    }
    const current = (existing || []) as StoredDailyReminder[];
    const existingKeys = new Set(current.map((r) => r.reminder_key));
    const missing = DEFAULT_DAILY_REMINDERS.filter(
      (r) => !existingKeys.has(r.reminder_key)
    );
    if (missing.length > 0) {
      const seedRows = missing.map((r) => ({
        reminder_key: r.reminder_key,
        reminder_type: r.reminder_type,
        title: r.title,
        message: r.message,
        target_url: r.target_url,
        send_time: r.send_time,
        timezone: r.timezone,
        is_enabled: r.is_enabled,
      }));
      const { data: inserted } = await sb
        .from('daily_reminders')
        .upsert(seedRows, { onConflict: 'reminder_key', ignoreDuplicates: true })
        .select('*');
      if (inserted && inserted.length > 0) {
        const refreshed = await sb
          .from('daily_reminders')
          .select('*')
          .order('send_time', { ascending: true });
        if (!refreshed.error && refreshed.data) {
          return refreshed.data as StoredDailyReminder[];
        }
      }
    }
    return current;
  }

  router.get('/admin/push/overview', requireAdmin, async (_req: Request, res: Response) => {
    const vapid = getVapidConfig();
    const sb = getSupabaseAdminClient();

    if (sb) {
      try {
        const [totalSubRes, activeSubRes, logsRes, reminders, scheduledRes] =
          await Promise.all([
            sb
              .from('push_subscriptions')
              .select('id', { count: 'exact', head: true }),
            sb
              .from('push_subscriptions')
              .select('id', { count: 'exact', head: true })
              .eq('is_active', true),
            sb
              .from('push_logs')
              .select('*')
              .order('created_at', { ascending: false })
              .limit(40),
            ensureSupabaseReminders(sb),
            sb
              .from('push_scheduled_notifications')
              .select('*')
              .order('scheduled_for', { ascending: false })
              .limit(30),
          ]);

        if (totalSubRes.error || activeSubRes.error || logsRes.error) {
          throw new Error(
            (totalSubRes.error || activeSubRes.error || logsRes.error)?.message
          );
        }

        const scheduledNotifications: StoredScheduledPushNotification[] =
          !scheduledRes.error && Array.isArray(scheduledRes.data)
            ? (scheduledRes.data as StoredScheduledPushNotification[])
            : getPushStore().scheduled || [];

        res.json({
          vapidConfigured: vapid.configured,
          subscribersCount: totalSubRes.count ?? 0,
          activeSubscribersCount: activeSubRes.count ?? 0,
          logs: (logsRes.data || []) as StoredPushLog[],
          reminders,
          scheduledNotifications,
          source: 'supabase',
        });
        return;
      } catch {
        // Fallback to server-store if Supabase push tables aren't migrated yet
      }
    }

    const store = getPushStore();
    res.json({
      vapidConfigured: vapid.configured,
      subscribersCount: store.subscriptions.length,
      activeSubscribersCount: store.subscriptions.filter((s) => s.is_active).length,
      logs: store.logs.slice(0, 40),
      reminders: store.reminders,
      scheduledNotifications: (store.scheduled || []).slice(0, 30),
      source: 'server-store',
    });
  });

  router.post('/admin/push/send', requireAdmin, async (req: Request, res: Response) => {
    const obj = (req.body || {}) as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    const body = typeof obj.body === 'string' ? obj.body.trim() : '';
    const url = sanitizeTargetUrl(obj.url);
    const imageCheck = sanitizeImageUrl(obj.imageUrl);
    const alsoSaveInAppNotice = obj.alsoSaveInAppNotice !== false;
    const rawScheduledFor =
      typeof obj.scheduledFor === 'string' ? obj.scheduledFor.trim() : '';

    if (!title || title.length > 160 || !body || body.length > 1000) {
      res.status(400).json({
        error: 'يرجى كتابة عنوان الإشعار (حتى 160 حرفاً) ونص الإشعار (حتى 1000 حرف).',
      });
      return;
    }

    if (!imageCheck.valid) {
      res.status(400).json({
        error: imageCheck.error || 'رابط صورة الإشعار غير صالح.',
      });
      return;
    }

    const sb = getSupabaseAdminWriteClient(req);
    const adminUser = await resolveAuthenticatedUser(req, sb);

    // Scheduled notification mode
    if (rawScheduledFor) {
      const parsedSchedule = parseScheduledDateTime(rawScheduledFor, obj.timezone);
      if (!parsedSchedule.valid || !parsedSchedule.isoUtc) {
        res.status(400).json({
          error: parsedSchedule.error || 'تاريخ ووقت الجدولة غير صالح.',
        });
        return;
      }
      if (new Date(parsedSchedule.isoUtc).getTime() < Date.now() - 60_000) {
        res.status(400).json({
          error: 'يرجى اختيار وقت مستقبلي لجدولة الإشعار.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      if (sb) {
        try {
          const { data, error } = await sb
            .from('push_scheduled_notifications')
            .insert({
              title,
              body,
              image_url: imageCheck.url,
              target_url: url,
              scheduled_for: parsedSchedule.isoUtc,
              timezone: parsedSchedule.timezone,
              also_save_in_app: alsoSaveInAppNotice,
              status: 'pending',
              created_by: adminUser?.userId || 'admin',
            })
            .select('*')
            .single();

          if (!error && data) {
            res.status(201).json({
              ok: true,
              scheduled: true,
              scheduledNotification: data as StoredScheduledPushNotification,
            });
            return;
          }
          if (error && !isMissingRelationError(error)) {
            res.status(400).json({ error: error.message });
            return;
          }
        } catch {
          // Fallback below if table isn't migrated yet
        }
      }

      const created: StoredScheduledPushNotification = {
        id: crypto.randomUUID(),
        title,
        body,
        image_url: imageCheck.url,
        target_url: url,
        scheduled_for: parsedSchedule.isoUtc,
        timezone: parsedSchedule.timezone,
        also_save_in_app: alsoSaveInAppNotice,
        status: 'pending',
        error_message: null,
        sent_log_id: null,
        sent_at: null,
        created_by: adminUser?.userId || 'admin',
        created_at: nowIso,
        updated_at: nowIso,
      };
      const store = getPushStore();
      savePushStore({
        ...store,
        scheduled: [created, ...(store.scheduled || [])].slice(0, 100),
      });
      res.status(201).json({
        ok: true,
        scheduled: true,
        scheduledNotification: created,
      });
      return;
    }

    try {
      const result = await dispatchWebPushNotifications({
        sb,
        getLocalStore: getPushStore,
        saveLocalStore: savePushStore,
        title,
        body,
        url,
        imageUrl: imageCheck.url,
        reminderKey: 'instant',
        reminderTypeLabel: 'إشعار فوري',
        alsoSaveInAppNotice: false,
      });

      let notice: StoredNotice | null = null;
      let noticeWarning: string | null = null;
      if (alsoSaveInAppNotice) {
        const noticeRes = await broadcastAdminNoticeAndPush({
          sb,
          title,
          body,
          url,
          reminderTypeLabel: 'إشعار فوري',
          saveNoticeRow: true,
          sendPush: false,
          strictNoticeDb: false,
        });
        notice = noticeRes.notice;
        noticeWarning = noticeRes.noticeWarning;
      }

      res.status(201).json({
        ...result,
        notice,
        noticeWarning,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'تعذر إرسال الإشعارات الفورية.';
      res.status(400).json({ error: message });
    }
  });

  router.post('/admin/push/test', requireAdmin, async (req: Request, res: Response) => {
    const obj = (req.body || {}) as Record<string, unknown>;
    const title =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 160)
        : 'إشعار تجريبي — زاد المسلم';
    const body =
      typeof obj.body === 'string' && obj.body.trim()
        ? obj.body.trim().slice(0, 1000)
        : 'تمت تجربة نظام إشعارات Web Push بنجاح على جهازك.';
    const url = sanitizeTargetUrl(obj.url || '/?tab=notifications');
    const imageCheck = sanitizeImageUrl(obj.imageUrl);
    if (!imageCheck.valid) {
      res.status(400).json({
        error: imageCheck.error || 'رابط صورة الإشعار غير صالح.',
      });
      return;
    }

    const deviceEndpoint = isValidPushEndpoint(obj.endpoint) ? obj.endpoint : null;
    const sb = getSupabaseAdminClient();
    const adminUser = await resolveAuthenticatedUser(req, sb);

    let allActiveSubs: StoredPushSubscription[] = [];
    if (sb) {
      try {
        const { data, error } = await sb
          .from('push_subscriptions')
          .select('*')
          .eq('is_active', true);
        if (!error && Array.isArray(data)) {
          allActiveSubs = data as StoredPushSubscription[];
        }
      } catch {
        // Fallback to local store
      }
    }
    if (allActiveSubs.length === 0) {
      allActiveSubs = getPushStore().subscriptions.filter((s) => s.is_active);
    }

    let targetSubs: StoredPushSubscription[] = [];
    if (deviceEndpoint) {
      targetSubs = allActiveSubs.filter((s) => s.endpoint === deviceEndpoint);
    }
    if (targetSubs.length === 0 && adminUser?.userId) {
      targetSubs = allActiveSubs.filter(
        (s) =>
          s.user_id === adminUser.userId ||
          s.user_identifier === adminUser.userId
      );
    }

    if (targetSubs.length === 0) {
      res.status(400).json({
        error:
          'جهازك الحالي غير مشترك في الإشعارات بعد. انتقل إلى تبويب «الإشعارات» ← «إعدادات الإشعارات» واضغط «تفعيل الإشعارات» ثم أعد التجربة.',
      });
      return;
    }

    try {
      const result = await dispatchWebPushNotifications({
        sb,
        getLocalStore: getPushStore,
        saveLocalStore: savePushStore,
        title,
        body,
        url,
        imageUrl: imageCheck.url,
        reminderKey: 'test',
        reminderTypeLabel: 'إشعار تجريبي للأدمن',
        targetSubscriptions: targetSubs,
        alsoSaveInAppNotice: false,
      });

      res.json({
        ok: result.sentCount > 0,
        ...result,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'تعذر إرسال الإشعار التجريبي.';
      res.status(400).json({ error: msg });
    }
  });

  router.delete(
    '/admin/push/scheduled/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const id = String(req.params.id || '').trim();
      if (!id || id.length > 100) {
        res.status(400).json({ error: 'معرف الإشعار المجدول غير صالح.' });
        return;
      }

      const sb = getSupabaseAdminClient();
      if (sb) {
        try {
          const { data: existing, error: findErr } = await sb
            .from('push_scheduled_notifications')
            .select('id, status')
            .eq('id', id)
            .maybeSingle();

          if (!findErr) {
            if (!existing) {
              res.status(404).json({ error: 'الإشعار المجدول غير موجود.' });
              return;
            }
            if (existing.status === 'sent') {
              res.status(400).json({ error: 'تم إرسال هذا الإشعار بالفعل ولا يمكن إلغاؤه.' });
              return;
            }
            const { data: updated, error: updErr } = await sb
              .from('push_scheduled_notifications')
              .update({ status: 'cancelled' })
              .eq('id', id)
              .select('*')
              .single();
            if (updErr) {
              res.status(400).json({ error: updErr.message });
              return;
            }
            res.json({ ok: true, scheduledNotification: updated });
            return;
          }
        } catch {
          // Fallback below
        }
      }

      const store = getPushStore();
      const list = store.scheduled || [];
      const idx = list.findIndex((item) => item.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'الإشعار المجدول غير موجود.' });
        return;
      }
      if (list[idx].status === 'sent') {
        res.status(400).json({ error: 'تم إرسال هذا الإشعار بالفعل ولا يمكن إلغاؤه.' });
        return;
      }
      const nextScheduled = list.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'cancelled' as const,
              updated_at: new Date().toISOString(),
            }
          : item
      );
      savePushStore({ ...store, scheduled: nextScheduled });
      res.json({ ok: true, scheduledNotification: nextScheduled[idx] });
    }
  );

  router.put('/admin/reminders/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'معرف التذكير غير صالح.' });
      return;
    }

    const obj = (req.body || {}) as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    const message = typeof obj.message === 'string' ? obj.message.trim() : '';
    const sendTimeRaw =
      typeof obj.send_time === 'string' ? obj.send_time.trim() : '06:00';
    const timezone = normalizeTimezone(obj.timezone);
    const isEnabled =
      typeof obj.is_enabled === 'boolean' ? obj.is_enabled : true;
    const targetUrl = sanitizeTargetUrl(obj.target_url);

    if (!title || title.length > 160 || !message || message.length > 1000) {
      res.status(400).json({
        error: 'يرجى إدخال عنوان ورسالة التذكير اليومي بشكل صحيح.',
      });
      return;
    }

    if (!/^\d{2}:\d{2}$/.test(sendTimeRaw)) {
      res.status(400).json({ error: 'صيغة وقت الإرسال يجب أن تكون HH:MM.' });
      return;
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('daily_reminders')
          .update({
            title,
            message,
            send_time: sendTimeRaw,
            timezone,
            is_enabled: isEnabled,
            target_url: targetUrl,
          })
          .eq('id', id)
          .select('*')
          .single();

        if (!error && data) {
          res.json({ reminder: data });
          return;
        }
      } catch {
        // Fallback to server store
      }
    }

    const store = getPushStore();
    const idx = store.reminders.findIndex((r) => r.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'التذكير غير موجود.' });
      return;
    }
    store.reminders[idx] = {
      ...store.reminders[idx],
      title,
      message,
      send_time: sendTimeRaw,
      timezone,
      is_enabled: isEnabled,
      target_url: targetUrl,
      updated_at: new Date().toISOString(),
    };
    savePushStore(store);
    res.json({ reminder: store.reminders[idx] });
  });

  router.post(
    '/admin/reminders/:id/test',
    requireAdmin,
    async (req: Request, res: Response) => {
      const id = String(req.params.id || '').trim();
      if (!id || id.length > 100) {
        res.status(400).json({ error: 'معرف التذكير غير صالح.' });
        return;
      }

      const sb = getSupabaseAdminClient();
      let reminder: StoredDailyReminder | null = null;

      if (sb) {
        try {
          const { data, error } = await sb
            .from('daily_reminders')
            .select('*')
            .eq('id', id)
            .maybeSingle();
          if (!error && data) {
            reminder = data as StoredDailyReminder;
          }
        } catch {
          // Fallback to local store
        }
      }
      if (!reminder) {
        const store = getPushStore();
        reminder = store.reminders.find((r) => r.id === id) ?? null;
      }

      if (!reminder) {
        res.status(404).json({ error: 'التذكير غير موجود.' });
        return;
      }

      try {
        const result = await dispatchWebPushNotifications({
          sb,
          getLocalStore: getPushStore,
          saveLocalStore: savePushStore,
          title: reminder.title,
          body: reminder.message,
          url: sanitizeTargetUrl(reminder.target_url),
          reminderKey: reminder.reminder_key as DailyReminderType,
          reminderTypeLabel: reminder.reminder_type,
        });
        res.json(result);
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'تعذر إرسال التذكير التجريبي.';
        res.status(400).json({ error: msg });
      }
    }
  );

  // ============================================================================
  // Scheduled Cron Endpoint for Automated Daily Reminders & Scheduled Push
  // ============================================================================

  const PRAYER_NAMES_AR: Record<'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha', string> = {
    Fajr: 'الفجر',
    Dhuhr: 'الظهر',
    Asr: 'العصر',
    Maghrib: 'المغرب',
    Isha: 'العشاء',
  };

  async function processDueScheduledNotifications(sb: SupabaseClient | null): Promise<{
    sent: Array<{ id: string; title: string; sentCount: number; failedCount: number }>;
    errors: Array<{ id: string; reason: string }>;
  }> {
    const sent: Array<{ id: string; title: string; sentCount: number; failedCount: number }> = [];
    const errors: Array<{ id: string; reason: string }> = [];
    const nowIso = new Date().toISOString();

    if (sb) {
      try {
        const { data: dueRows, error } = await sb
          .from('push_scheduled_notifications')
          .select('*')
          .eq('status', 'pending')
          .lte('scheduled_for', nowIso)
          .order('scheduled_for', { ascending: true })
          .limit(10);

        if (!error && Array.isArray(dueRows)) {
          for (const row of dueRows as StoredScheduledPushNotification[]) {
            // Atomic claim so concurrent cron runs cannot double-send
            const { data: claimed } = await sb
              .from('push_scheduled_notifications')
              .update({ status: 'processing' })
              .eq('id', row.id)
              .eq('status', 'pending')
              .select('id')
              .maybeSingle();
            if (!claimed) continue;

            try {
              const result = await dispatchWebPushNotifications({
                sb,
                getLocalStore: getPushStore,
                saveLocalStore: savePushStore,
                title: row.title,
                body: row.body,
                url: sanitizeTargetUrl(row.target_url),
                imageUrl: row.image_url,
                reminderKey: 'scheduled',
                reminderTypeLabel: 'إشعار مجدول',
                alsoSaveInAppNotice: row.also_save_in_app,
              });

              await sb
                .from('push_scheduled_notifications')
                .update({
                  status: 'sent',
                  sent_at: new Date().toISOString(),
                  sent_log_id: result.log?.id || null,
                  error_message: null,
                })
                .eq('id', row.id);

              sent.push({
                id: row.id,
                title: row.title,
                sentCount: result.sentCount,
                failedCount: result.failedCount,
              });
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : 'scheduled_dispatch_error';
              await sb
                .from('push_scheduled_notifications')
                .update({
                  status: 'failed',
                  error_message: msg.slice(0, 300),
                })
                .eq('id', row.id);
              errors.push({ id: row.id, reason: msg });
            }
          }
          return { sent, errors };
        }
      } catch {
        // Fallback to local store if table doesn't exist
      }
    }

    const store = getPushStore();
    const list = store.scheduled || [];
    const dueLocal = list.filter(
      (item) => item.status === 'pending' && item.scheduled_for <= nowIso
    );
    for (const item of dueLocal) {
      try {
        const result = await dispatchWebPushNotifications({
          sb,
          getLocalStore: getPushStore,
          saveLocalStore: savePushStore,
          title: item.title,
          body: item.body,
          url: sanitizeTargetUrl(item.target_url),
          imageUrl: item.image_url,
          reminderKey: 'scheduled',
          reminderTypeLabel: 'إشعار مجدول',
          alsoSaveInAppNotice: item.also_save_in_app,
        });
        const latest = getPushStore();
        savePushStore({
          ...latest,
          scheduled: (latest.scheduled || []).map((s) =>
            s.id === item.id
              ? {
                  ...s,
                  status: 'sent',
                  sent_at: new Date().toISOString(),
                  sent_log_id: result.log?.id || null,
                  updated_at: new Date().toISOString(),
                }
              : s
          ),
        });
        sent.push({
          id: item.id,
          title: item.title,
          sentCount: result.sentCount,
          failedCount: result.failedCount,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'scheduled_dispatch_error';
        const latest = getPushStore();
        savePushStore({
          ...latest,
          scheduled: (latest.scheduled || []).map((s) =>
            s.id === item.id
              ? {
                  ...s,
                  status: 'failed',
                  error_message: msg,
                  updated_at: new Date().toISOString(),
                }
              : s
          ),
        });
        errors.push({ id: item.id, reason: msg });
      }
    }
    return { sent, errors };
  }

  const OVERLAPPING_ISLAMIC_REMINDER_KEYS = new Set<string>([
    'adhkar_morning_evening',
    'adhkar_evening',
    'quran_verse',
    'salawat',
    'istighfar',
    'prayers_fajr',
  ]);

  async function loadIslamicReminderEnabledUserIds(
    sb: SupabaseClient | null
  ): Promise<Set<string>> {
    const enabledIds = new Set<string>();
    if (!sb) return enabledIds;
    try {
      const { data, error } = await sb
        .from('islamic_reminder_preferences')
        .select('user_id')
        .eq('master_enabled', true);
      if (!error && Array.isArray(data)) {
        for (const row of data as Array<{ user_id?: unknown }>) {
          if (typeof row.user_id === 'string' && row.user_id.trim()) {
            enabledIds.add(row.user_id.trim());
          }
        }
      }
    } catch {
      // Non-fatal: keep empty exclusion set on transient lookup error
    }
    return enabledIds;
  }

  async function processPerUserPrayerWindowReminders(
    sb: SupabaseClient | null,
    excludeUserIds?: Set<string> | null
  ): Promise<Array<{ prayer: string; sentCount: number }>> {
    const dispatchedPrayers: Array<{ prayer: string; sentCount: number }> = [];
    let activeSubs: StoredPushSubscription[] = [];

    if (sb) {
      try {
        const { data, error } = await sb
          .from('push_subscriptions')
          .select('*')
          .eq('is_active', true);
        if (!error && Array.isArray(data)) {
          activeSubs = data as StoredPushSubscription[];
        }
      } catch {
        // Fallback below
      }
    }
    if (activeSubs.length === 0) {
      activeSubs = getPushStore().subscriptions.filter((s) => s.is_active);
    }

    const prayerSubscribers = activeSubs.filter((s) => {
      const prefs = normalizePreferences(s.preferences);
      if (!prefs.dailyReminders || !prefs.prayers) return false;
      if (excludeUserIds && excludeUserIds.size > 0) {
        const uid = typeof s.user_id === 'string' ? s.user_id.trim() : '';
        const uidAlt =
          typeof s.user_identifier === 'string' ? s.user_identifier.trim() : '';
        if ((uid && excludeUserIds.has(uid)) || (uidAlt && excludeUserIds.has(uidAlt))) {
          return false;
        }
      }
      return true;
    });
    if (prayerSubscribers.length === 0) return dispatchedPrayers;

    const appSettings = await loadPersistedAppSettings(sb);
    const coordCache = new Map<string, Awaited<ReturnType<typeof fetchPrayerTimesAndDates>> | null>();
    const batches = new Map<
      string,
      {
        prayerKey: 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';
        dateStr: string;
        subs: StoredPushSubscription[];
      }
    >();

    for (const sub of prayerSubscribers) {
      const lat =
        typeof sub.prayer_lat === 'number' && Number.isFinite(sub.prayer_lat)
          ? sub.prayer_lat
          : 30.0444;
      const lon =
        typeof sub.prayer_lon === 'number' && Number.isFinite(sub.prayer_lon)
          ? sub.prayer_lon
          : 31.2357;
      const coordKey = `${lat.toFixed(2)}:${lon.toFixed(2)}`;

      let prayerInfo = coordCache.get(coordKey);
      if (prayerInfo === undefined) {
        if (coordCache.size >= 20) continue; // Guard against excessive upstream API fan-out
        try {
          prayerInfo = await fetchPrayerTimesAndDates({
            lat,
            lon,
            cityName: sub.prayer_city_key || 'موقعي',
            hijriOffset: appSettings.hijriOffset,
            method: appSettings.calculationMethod,
          });
        } catch {
          prayerInfo = null;
        }
        coordCache.set(coordKey, prayerInfo);
      }

      if (!prayerInfo) continue;
      const pTimings = (prayerInfo as { timings?: Record<string, string>; timezone?: string }).timings;
      const pTimezone = normalizeTimezone(
        sub.timezone || (prayerInfo as { timezone?: string }).timezone || 'Africa/Cairo'
      );
      if (!pTimings) continue;

      const { dateStr, minutesSinceMidnight } = getDateAndTimeInTimezone(pTimezone);
      const sentMap =
        sub.last_sent_map && typeof sub.last_sent_map === 'object'
          ? sub.last_sent_map
          : {};

      const keys: Array<'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha'> = [
        'Fajr',
        'Dhuhr',
        'Asr',
        'Maghrib',
        'Isha',
      ];
      for (const pk of keys) {
        const hhmm = pTimings[pk];
        if (!hhmm) continue;
        const targetMins = parseTimeToMinutes(hhmm);
        // Trigger within [prayerTime - 5m, prayerTime + 25m] and only once per day per prayer
        if (
          minutesSinceMidnight >= targetMins - 5 &&
          minutesSinceMidnight <= targetMins + 25 &&
          sentMap[`prayer:${pk}`] !== dateStr
        ) {
          const bKey = `${pk}:${dateStr}`;
          const existingBatch = batches.get(bKey) || {
            prayerKey: pk,
            dateStr,
            subs: [],
          };
          existingBatch.subs.push(sub);
          batches.set(bKey, existingBatch);
        }
      }
    }

    for (const batch of batches.values()) {
      const prayerAr = PRAYER_NAMES_AR[batch.prayerKey];
      try {
        const result = await dispatchWebPushNotifications({
          sb,
          getLocalStore: getPushStore,
          saveLocalStore: savePushStore,
          title: `حان الآن موعد صلاة ${prayerAr}`,
          body: `تذكير بمحافظة الوقت: بادر إلى صلاة ${prayerAr} بخشوع وطمأنينة.`,
          url: '/?tab=home',
          reminderKey: 'prayers_fajr',
          reminderTypeLabel: `مواقيت الصلاة (${prayerAr})`,
          targetSubscriptions: batch.subs,
        });

        // Persist per-subscriber deduplication marker
        for (const sub of batch.subs) {
          const nextMap = {
            ...(sub.last_sent_map && typeof sub.last_sent_map === 'object'
              ? sub.last_sent_map
              : {}),
            [`prayer:${batch.prayerKey}`]: batch.dateStr,
          };
          if (sb) {
            try {
              await sb
                .from('push_subscriptions')
                .update({ last_sent_map: nextMap })
                .eq('endpoint', sub.endpoint);
            } catch {
              // Ignore non-fatal marker persistence error
            }
          } else {
            const store = getPushStore();
            savePushStore({
              ...store,
              subscriptions: store.subscriptions.map((s) =>
                s.endpoint === sub.endpoint
                  ? { ...s, last_sent_map: nextMap, updated_at: new Date().toISOString() }
                  : s
              ),
            });
          }
        }

        dispatchedPrayers.push({
          prayer: prayerAr,
          sentCount: result.sentCount,
        });
      } catch {
        // Non-fatal per-prayer error
      }
    }

    return dispatchedPrayers;
  }

  async function handleCronDailyReminders(req: Request, res: Response): Promise<void> {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
    const cookieToken = getSessionCookieToken(req);

    const isAdminCaller =
      (bearerToken ? await isAuthorizedAdminToken(bearerToken) : false) ||
      Boolean(
        cookieToken &&
          (req.method === 'GET' || verifyCookieOrigin(req)) &&
          (await isAuthorizedAdminToken(cookieToken))
      );
    const isCronSecretValid = Boolean(
      cronSecret && bearerToken && timingSafeTextMatch(bearerToken, cronSecret)
    );

    if (cronSecret) {
      if (!isCronSecretValid && !isAdminCaller) {
        res.status(401).json({ error: 'غير مصرح بتشغيل مهمة التذكير.' });
        return;
      }
    } else if (!isAdminCaller) {
      res.status(401).json({
        error: 'يرجى ضبط CRON_SECRET في متغيرات البيئة أو التسجيل كأدمن.',
      });
      return;
    }

    const vapid = getVapidConfig();
    if (!vapid.configured) {
      res.status(400).json({
        error: 'مفاتيح VAPID غير مضبوطة على الخادم بعد.',
      });
      return;
    }

    const forceAllEnabled = req.query.force === '1';
    const sb = getSupabaseAdminClient();

    // 1) Process any due scheduled admin notifications
    const scheduledResults = await processDueScheduledNotifications(sb);

    // Load users enrolled in the dedicated Islamic Reminders system to avoid duplicate automatic pushes
    const islamicEnabledUserIds = await loadIslamicReminderEnabledUserIds(sb);

    // 2) Process global daily automated reminders
    let reminders: StoredDailyReminder[] = [];
    if (sb) {
      try {
        reminders = await ensureSupabaseReminders(sb);
      } catch {
        reminders = getPushStore().reminders;
      }
    } else {
      reminders = getPushStore().reminders;
    }

    const dispatched: Array<{
      key: string;
      type: string;
      sentCount: number;
      failedCount: number;
    }> = [];
    const skipped: Array<{ key: string; reason: string }> = [];

    for (const reminder of reminders) {
      if (!reminder.is_enabled) {
        skipped.push({ key: reminder.reminder_key, reason: 'disabled' });
        continue;
      }

      const { dateStr, minutesSinceMidnight } = getDateAndTimeInTimezone(
        reminder.timezone || 'Africa/Cairo'
      );
      if (reminder.last_sent_date === dateStr) {
        skipped.push({ key: reminder.reminder_key, reason: 'already_sent_today' });
        continue;
      }

      const targetMinutes = parseTimeToMinutes(reminder.send_time);
      if (!forceAllEnabled && minutesSinceMidnight < targetMinutes) {
        skipped.push({ key: reminder.reminder_key, reason: 'not_due_yet' });
        continue;
      }

      try {
        const result = await dispatchWebPushNotifications({
          sb,
          getLocalStore: getPushStore,
          saveLocalStore: savePushStore,
          title: reminder.title,
          body: reminder.message,
          url: sanitizeTargetUrl(reminder.target_url),
          reminderKey: reminder.reminder_key,
          reminderTypeLabel: reminder.reminder_type,
          excludeUserIds: OVERLAPPING_ISLAMIC_REMINDER_KEYS.has(
            reminder.reminder_key
          )
            ? islamicEnabledUserIds
            : null,
        });

        if (sb) {
          await sb
            .from('daily_reminders')
            .update({ last_sent_date: dateStr })
            .eq('id', reminder.id);
        } else {
          const store = getPushStore();
          savePushStore({
            ...store,
            reminders: store.reminders.map((r) =>
              r.id === reminder.id
                ? { ...r, last_sent_date: dateStr, updated_at: new Date().toISOString() }
                : r
            ),
          });
        }

        dispatched.push({
          key: reminder.reminder_key,
          type: reminder.reminder_type,
          sentCount: result.sentCount,
          failedCount: result.failedCount,
        });
      } catch (err: unknown) {
        skipped.push({
          key: reminder.reminder_key,
          reason: err instanceof Error ? err.message : 'dispatch_error',
        });
      }
    }

    // 3) Process per-user timezone & prayer-location aware prayer reminders (excluding users on dedicated Islamic Reminders)
    const prayerRemindersDispatched = await processPerUserPrayerWindowReminders(
      sb,
      islamicEnabledUserIds
    );

    res.json({
      ok: true,
      checkedAt: new Date().toISOString(),
      scheduledSent: scheduledResults.sent,
      scheduledErrors: scheduledResults.errors,
      dispatched,
      prayerRemindersDispatched,
      skipped,
    });
  }

  router.get('/cron/daily-reminders', handleCronDailyReminders);
  router.post('/cron/daily-reminders', handleCronDailyReminders);

  // ============================================================================
  // Holy Quran Routes (Authentic Uthmani Text, Tafsir, Search & User Persistence)
  // ============================================================================

  router.get('/quran/meta', async (_req: Request, res: Response) => {
    try {
      const meta = await getQuranMeta();
      res.json(meta);
    } catch (err: unknown) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر تحميل فهرس القرآن الكريم: ${err.message}`
            : 'تعذر تحميل فهرس القرآن الكريم حالياً.',
      });
    }
  });

  router.get('/quran/offline-bundle', async (_req: Request, res: Response) => {
    try {
      const bundle = await getOfflineQuranBundle();
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.json(bundle);
    } catch (err: unknown) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر تجهيز المصحف الكامل للأوفلاين: ${err.message}`
            : 'تعذر تجهيز المصحف الكامل حالياً.',
      });
    }
  });

  router.get('/quran/read', async (req: Request, res: Response) => {
    const rawMode = String(req.query.mode || 'surah');
    const value = Number(req.query.value || 1);
    const withTranslation =
      req.query.withTranslation === '1' || req.query.withTranslation === 'true';

    const mode =
      rawMode === 'surah' ||
      rawMode === 'page' ||
      rawMode === 'juz' ||
      rawMode === 'hizbQuarter'
        ? rawMode
        : null;

    if (!mode || !Number.isInteger(value)) {
      res.status(400).json({ error: 'معاملات قراءة المصحف غير صالحة.' });
      return;
    }

    const maxByMode: Record<typeof mode, number> = {
      surah: 114,
      page: 604,
      juz: 30,
      hizbQuarter: 240,
    };

    if (value < 1 || value > maxByMode[mode]) {
      res.status(400).json({ error: 'رقم السورة أو الصفحة أو الجزء خارج النطاق الصحيح.' });
      return;
    }

    try {
      const payload = await readQuranSegment({ mode, value, withTranslation });
      res.json(payload);
    } catch (err: unknown) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر تحميل النص القرآني: ${err.message}`
            : 'تعذر تحميل النص القرآني حالياً.',
      });
    }
  });

  router.get('/quran/locate', async (req: Request, res: Response) => {
    const rawMode = String(req.query.mode || 'ayah');
    const mode =
      rawMode === 'surah' ||
      rawMode === 'juz' ||
      rawMode === 'hizbQuarter' ||
      rawMode === 'ayah'
        ? rawMode
        : 'ayah';
    const value = req.query.value !== undefined ? Number(req.query.value) : undefined;
    const surah = req.query.surah !== undefined ? Number(req.query.surah) : undefined;
    const ayah = req.query.ayah !== undefined ? Number(req.query.ayah) : undefined;

    try {
      const located = await locateQuranPage({ mode, value, surah, ayah });
      res.json(located);
    } catch (err: unknown) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر تحديد موضع الصفحة: ${err.message}`
            : 'تعذر تحديد موضع الصفحة.',
      });
    }
  });

  router.get('/quran/tafsir', async (req: Request, res: Response) => {
    const surah = Number(req.query.surah || 0);
    const ayah = Number(req.query.ayah || 0);
    const rawEdition = String(req.query.edition || 'muyassar');
    const withTranslation =
      req.query.withTranslation === '1' || req.query.withTranslation === 'true';

    if (
      !Number.isInteger(surah) ||
      surah < 1 ||
      surah > 114 ||
      !Number.isInteger(ayah) ||
      ayah < 1
    ) {
      res.status(400).json({ error: 'رقم السورة أو الآية غير صالح.' });
      return;
    }

    const edition: TafsirEditionId =
      rawEdition === 'muyassar' ||
      rawEdition === 'saadi' ||
      rawEdition === 'ibn-kathir' ||
      rawEdition === 'tabari' ||
      rawEdition === 'qurtubi'
        ? rawEdition
        : 'muyassar';

    try {
      const result = await getAyahTafsir({
        surah,
        ayah,
        edition,
        withTranslation,
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر تحميل التفسير: ${err.message}`
            : 'تعذر تحميل التفسير حالياً.',
      });
    }
  });

  router.get('/quran/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      res.json({ count: 0, matches: [] });
      return;
    }
    try {
      const result = await searchQuranText(q);
      res.json(result);
    } catch (err: unknown) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر البحث في القرآن الكريم: ${err.message}`
            : 'تعذر البحث في القرآن الكريم حالياً.',
      });
    }
  });

  router.get('/quran/user-data', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const userIdentifier = await resolveQuranUserIdentifier(req, sb);
    if (!userIdentifier) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول للوصول إلى محفوظات القرآن.' });
      return;
    }

    const store = getQuranUsersStore();
    const bucket = getOrInitUserBucket(store, userIdentifier);

    if (sb) {
      try {
        const sbData = await loadQuranUserDataFromSupabase(sb, userIdentifier);
        if (sbData) {
          const seenIds = new Set(sbData.bookmarks.map((b) => b.id));
          const extraBookmarks = bucket.bookmarks.filter((b) => !seenIds.has(b.id));
          const mergedBookmarks = [...extraBookmarks, ...sbData.bookmarks].sort(
            (a, b) =>
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
          res.json({
            ...sbData,
            bookmarks: mergedBookmarks,
            source: 'supabase',
          });
          return;
        }
      } catch {
        // Fall back to server store if Supabase Quran tables aren't migrated yet
      }
    }

    res.json({ ...bucket, source: 'server-store' });
  });

  router.put('/quran/progress', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const userIdentifier = await resolveQuranUserIdentifier(req, sb);
    if (!userIdentifier) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لحفظ موضع القراءة.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const surahNumber = Number(body.surah_number);
    const ayahNumber = Number(body.ayah_number);
    const pageNumber = Number(body.page_number || 1);
    const juzNumber = Number(body.juz_number || 1);
    const hizbQuarter = Number(body.hizb_quarter || 1);
    const surahName =
      typeof body.surah_name === 'string' ? body.surah_name.trim().slice(0, 100) : '';
    const preview =
      typeof body.ayah_text_preview === 'string'
        ? body.ayah_text_preview.trim().slice(0, 140)
        : null;

    if (
      !Number.isInteger(surahNumber) ||
      surahNumber < 1 ||
      surahNumber > 114 ||
      !Number.isInteger(ayahNumber) ||
      ayahNumber < 1 ||
      !surahName
    ) {
      res.status(400).json({ error: 'بيانات موضع القراءة غير مكتملة.' });
      return;
    }

    const record = {
      surah_number: surahNumber,
      surah_name: surahName,
      ayah_number: ayahNumber,
      page_number: Math.max(1, Math.min(604, Math.round(pageNumber) || 1)),
      juz_number: Math.max(1, Math.min(30, Math.round(juzNumber) || 1)),
      hizb_quarter: Math.max(1, Math.min(240, Math.round(hizbQuarter) || 1)),
      ayah_text_preview: preview,
      updated_at: new Date().toISOString(),
    };

    if (sb) {
      try {
        const { error } = await sb.from('quran_reading_progress').upsert(
          {
            user_identifier: userIdentifier,
            ...record,
          },
          { onConflict: 'user_identifier' }
        );
        if (!error) {
          res.json({ ok: true, progress: record, source: 'supabase' });
          return;
        }
      } catch {
        // Fall back to server store
      }
    }

    const store = getQuranUsersStore();
    const bucket = getOrInitUserBucket(store, userIdentifier);
    store.users[userIdentifier] = { ...bucket, progress: record };
    saveQuranUsersStore(store);
    res.json({ ok: true, progress: record, source: 'server-store' });
  });

  router.post('/quran/bookmarks', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const userIdentifier = await resolveQuranUserIdentifier(req, sb);
    if (!userIdentifier) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لإضافة علامة مرجعية.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const surahNumber = Number(body.surah_number);
    const ayahNumber = Number(body.ayah_number);
    const pageNumber = Number(body.page_number || 1);
    const juzNumber = Number(body.juz_number || 1);
    const surahName =
      typeof body.surah_name === 'string' ? body.surah_name.trim().slice(0, 100) : '';
    const ayahText =
      typeof body.ayah_text === 'string' ? body.ayah_text.trim().slice(0, 2000) : '';
    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : null;
    const note =
      typeof body.note === 'string' && body.note.trim()
        ? body.note.trim().slice(0, 400)
        : null;

    if (
      !Number.isInteger(surahNumber) ||
      surahNumber < 1 ||
      surahNumber > 114 ||
      !Number.isInteger(ayahNumber) ||
      ayahNumber < 1 ||
      !surahName ||
      !ayahText
    ) {
      res.status(400).json({ error: 'بيانات العلامة المرجعية غير مكتملة.' });
      return;
    }

    const record = {
      id: makeBookmarkOrFavoriteId(),
      title,
      surah_number: surahNumber,
      surah_name: surahName,
      ayah_number: ayahNumber,
      page_number: Math.max(1, Math.min(604, Math.round(pageNumber) || 1)),
      juz_number: Math.max(1, Math.min(30, Math.round(juzNumber) || 1)),
      ayah_text: ayahText,
      note,
      created_at: new Date().toISOString(),
    };

    if (sb) {
      try {
        const { data, error } = await sb
          .from('quran_bookmarks')
          .insert({
            id: record.id,
            user_identifier: userIdentifier,
            title: record.title,
            surah_number: record.surah_number,
            surah_name: record.surah_name,
            ayah_number: record.ayah_number,
            page_number: record.page_number,
            juz_number: record.juz_number,
            ayah_text: record.ayah_text,
            note: record.note,
          })
          .select('*')
          .single();
        if (!error && data) {
          const unpacked = unpackBookmarkTitleAndNote(
            (data as { title?: string | null }).title,
            (data as { note?: string | null }).note
          );
          res.json({
            ok: true,
            bookmark: { ...data, title: unpacked.title ?? record.title, note: unpacked.note },
            source: 'supabase',
          });
          return;
        }

        // Fallback if remote Supabase table hasn't been migrated with `title` column yet
        const packedNote = packBookmarkTitleNoteFallback(record.title, record.note);
        const { data: fallbackData, error: fallbackErr } = await sb
          .from('quran_bookmarks')
          .insert({
            id: record.id,
            user_identifier: userIdentifier,
            surah_number: record.surah_number,
            surah_name: record.surah_name,
            ayah_number: record.ayah_number,
            page_number: record.page_number,
            juz_number: record.juz_number,
            ayah_text: record.ayah_text,
            note: packedNote,
          })
          .select('*')
          .single();
        if (!fallbackErr && fallbackData) {
          const unpacked = unpackBookmarkTitleAndNote(null, (fallbackData as { note?: string | null }).note);
          res.json({
            ok: true,
            bookmark: { ...fallbackData, title: unpacked.title ?? record.title, note: unpacked.note },
            source: 'supabase',
          });
          return;
        }
      } catch {
        // Fall back to server store seamlessly
      }
    }

    const store = getQuranUsersStore();
    const bucket = getOrInitUserBucket(store, userIdentifier);
    store.users[userIdentifier] = {
      ...bucket,
      bookmarks: [record, ...bucket.bookmarks],
    };
    saveQuranUsersStore(store);
    res.json({ ok: true, bookmark: record, source: 'server-store' });
  });

  router.patch('/quran/bookmarks/:id', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const userIdentifier = await resolveQuranUserIdentifier(req, sb);
    if (!userIdentifier) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
      return;
    }

    const bookmarkId = String(req.params.id || '').trim();
    if (!bookmarkId || bookmarkId.length > 100) {
      res.status(400).json({ error: 'معرف العلامة المرجعية غير صالح.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const hasTitle = Object.prototype.hasOwnProperty.call(body, 'title');
    const hasNote = Object.prototype.hasOwnProperty.call(body, 'note');
    const nextTitle =
      hasTitle && typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : hasTitle
        ? null
        : undefined;
    const nextNote =
      hasNote && typeof body.note === 'string' && body.note.trim()
        ? body.note.trim().slice(0, 400)
        : hasNote
        ? null
        : undefined;

    if (sb) {
      try {
        const { data: existing } = await sb
          .from('quran_bookmarks')
          .select('*')
          .eq('id', bookmarkId)
          .eq('user_identifier', userIdentifier)
          .maybeSingle();

        if (existing) {
          const unpacked = unpackBookmarkTitleAndNote(
            (existing as { title?: string | null }).title,
            (existing as { note?: string | null }).note
          );
          const mergedTitle = nextTitle !== undefined ? nextTitle : unpacked.title;
          const mergedNote = nextNote !== undefined ? nextNote : unpacked.note;

          const { data: updated, error: updErr } = await sb
            .from('quran_bookmarks')
            .update({ title: mergedTitle, note: mergedNote })
            .eq('id', bookmarkId)
            .eq('user_identifier', userIdentifier)
            .select('*')
            .single();

          if (!updErr && updated) {
            res.json({
              ok: true,
              bookmark: { ...updated, title: mergedTitle, note: mergedNote },
              source: 'supabase',
            });
            return;
          }

          const packed = packBookmarkTitleNoteFallback(mergedTitle, mergedNote);
          const { data: fbUpdated, error: fbErr } = await sb
            .from('quran_bookmarks')
            .update({ note: packed })
            .eq('id', bookmarkId)
            .eq('user_identifier', userIdentifier)
            .select('*')
            .single();

          if (!fbErr && fbUpdated) {
            res.json({
              ok: true,
              bookmark: { ...fbUpdated, title: mergedTitle, note: mergedNote },
              source: 'supabase',
            });
            return;
          }
        }
      } catch {
        // Fall through to server store
      }
    }

    const store = getQuranUsersStore();
    const bucket = getOrInitUserBucket(store, userIdentifier);
    let updatedItem = null;
    const nextBookmarks = bucket.bookmarks.map((b) => {
      if (b.id !== bookmarkId) return b;
      updatedItem = {
        ...b,
        title: nextTitle !== undefined ? nextTitle : b.title ?? null,
        note: nextNote !== undefined ? nextNote : b.note ?? null,
      };
      return updatedItem;
    });

    if (!updatedItem) {
      res.status(404).json({ error: 'العلامة المرجعية غير موجودة.' });
      return;
    }

    store.users[userIdentifier] = { ...bucket, bookmarks: nextBookmarks };
    saveQuranUsersStore(store);
    res.json({ ok: true, bookmark: updatedItem, source: 'server-store' });
  });

  router.delete(
    '/quran/bookmarks/id/:id',
    async (req: Request, res: Response) => {
      const sb = getSupabaseAdminClient();
      const userIdentifier = await resolveQuranUserIdentifier(req, sb);
      if (!userIdentifier) {
        res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
        return;
      }

      const bookmarkId = String(req.params.id || '').trim();
      if (!bookmarkId || bookmarkId.length > 100) {
        res.status(400).json({ error: 'معرف العلامة المرجعية غير صالح.' });
        return;
      }

      let deletedInSupabase = false;
      if (sb) {
        try {
          const { error } = await sb
            .from('quran_bookmarks')
            .delete()
            .eq('user_identifier', userIdentifier)
            .eq('id', bookmarkId);
          if (!error) {
            deletedInSupabase = true;
          }
        } catch {
          // Fall back to server store
        }
      }

      const store = getQuranUsersStore();
      const bucket = getOrInitUserBucket(store, userIdentifier);
      store.users[userIdentifier] = {
        ...bucket,
        bookmarks: bucket.bookmarks.filter((b) => b.id !== bookmarkId),
      };
      saveQuranUsersStore(store);
      res.json({
        ok: true,
        source: deletedInSupabase ? 'supabase' : 'server-store',
      });
    }
  );

  router.delete(
    '/quran/bookmarks/:surah/:ayah',
    async (req: Request, res: Response) => {
      const sb = getSupabaseAdminClient();
      const userIdentifier = await resolveQuranUserIdentifier(req, sb);
      if (!userIdentifier) {
        res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
        return;
      }

      const surah = Number(req.params.surah);
      const ayah = Number(req.params.ayah);
      if (!Number.isInteger(surah) || !Number.isInteger(ayah)) {
        res.status(400).json({ error: 'معرف الآية غير صالح.' });
        return;
      }

      let deletedInSupabase = false;
      if (sb) {
        try {
          const { error } = await sb
            .from('quran_bookmarks')
            .delete()
            .eq('user_identifier', userIdentifier)
            .eq('surah_number', surah)
            .eq('ayah_number', ayah);
          if (!error) {
            deletedInSupabase = true;
          }
        } catch {
          // Fall back to server store
        }
      }

      const store = getQuranUsersStore();
      const bucket = getOrInitUserBucket(store, userIdentifier);
      store.users[userIdentifier] = {
        ...bucket,
        bookmarks: bucket.bookmarks.filter(
          (b) => !(b.surah_number === surah && b.ayah_number === ayah)
        ),
      };
      saveQuranUsersStore(store);
      res.json({
        ok: true,
        source: deletedInSupabase ? 'supabase' : 'server-store',
      });
    }
  );

  router.post('/quran/favorites', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const userIdentifier = await resolveQuranUserIdentifier(req, sb);
    if (!userIdentifier) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لإضافة الآية للمفضلة.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const surahNumber = Number(body.surah_number);
    const ayahNumber = Number(body.ayah_number);
    const pageNumber = Number(body.page_number || 1);
    const juzNumber = Number(body.juz_number || 1);
    const surahName =
      typeof body.surah_name === 'string' ? body.surah_name.trim().slice(0, 100) : '';
    const ayahText =
      typeof body.ayah_text === 'string' ? body.ayah_text.trim().slice(0, 2000) : '';

    if (
      !Number.isInteger(surahNumber) ||
      surahNumber < 1 ||
      surahNumber > 114 ||
      !Number.isInteger(ayahNumber) ||
      ayahNumber < 1 ||
      !surahName ||
      !ayahText
    ) {
      res.status(400).json({ error: 'بيانات الآية غير مكتملة.' });
      return;
    }

    const record = {
      id: makeBookmarkOrFavoriteId(),
      surah_number: surahNumber,
      surah_name: surahName,
      ayah_number: ayahNumber,
      page_number: Math.max(1, Math.min(604, Math.round(pageNumber) || 1)),
      juz_number: Math.max(1, Math.min(30, Math.round(juzNumber) || 1)),
      ayah_text: ayahText,
      created_at: new Date().toISOString(),
    };

    if (sb) {
      try {
        const { data, error } = await sb
          .from('quran_favorites')
          .upsert(
            {
              user_identifier: userIdentifier,
              surah_number: record.surah_number,
              surah_name: record.surah_name,
              ayah_number: record.ayah_number,
              page_number: record.page_number,
              juz_number: record.juz_number,
              ayah_text: record.ayah_text,
            },
            { onConflict: 'user_identifier,surah_number,ayah_number' }
          )
          .select('*')
          .single();
        if (!error && data) {
          res.json({ ok: true, favorite: data, source: 'supabase' });
          return;
        }
      } catch {
        // Fall back to server store
      }
    }

    const store = getQuranUsersStore();
    const bucket = getOrInitUserBucket(store, userIdentifier);
    const filtered = bucket.favorites.filter(
      (f) => !(f.surah_number === surahNumber && f.ayah_number === ayahNumber)
    );
    store.users[userIdentifier] = {
      ...bucket,
      favorites: [record, ...filtered],
    };
    saveQuranUsersStore(store);
    res.json({ ok: true, favorite: record, source: 'server-store' });
  });

  router.delete(
    '/quran/favorites/:surah/:ayah',
    async (req: Request, res: Response) => {
      const sb = getSupabaseAdminClient();
      const userIdentifier = await resolveQuranUserIdentifier(req, sb);
      if (!userIdentifier) {
        res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
        return;
      }

      const surah = Number(req.params.surah);
      const ayah = Number(req.params.ayah);
      if (!Number.isInteger(surah) || !Number.isInteger(ayah)) {
        res.status(400).json({ error: 'معرف الآية غير صالح.' });
        return;
      }

      if (sb) {
        try {
          const { error } = await sb
            .from('quran_favorites')
            .delete()
            .eq('user_identifier', userIdentifier)
            .eq('surah_number', surah)
            .eq('ayah_number', ayah);
          if (!error) {
            res.json({ ok: true, source: 'supabase' });
            return;
          }
        } catch {
          // Fall back to server store
        }
      }

      const store = getQuranUsersStore();
      const bucket = getOrInitUserBucket(store, userIdentifier);
      store.users[userIdentifier] = {
        ...bucket,
        favorites: bucket.favorites.filter(
          (f) => !(f.surah_number === surah && f.ayah_number === ayah)
        ),
      };
      saveQuranUsersStore(store);
      res.json({ ok: true, source: 'server-store' });
    }
  );

  router.put('/quran/settings', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const userIdentifier = await resolveQuranUserIdentifier(req, sb);
    if (!userIdentifier) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لحفظ إعدادات القراءة.' });
      return;
    }

    const store = getQuranUsersStore();
    const bucket = getOrInitUserBucket(store, userIdentifier);
    const merged = normalizeQuranSettings({
      ...(bucket.settings || DEFAULT_QURAN_SETTINGS_RECORD),
      ...(req.body && typeof req.body === 'object' ? req.body : {}),
    });

    if (sb) {
      try {
        const { error } = await sb.from('quran_user_settings').upsert(
          {
            user_identifier: userIdentifier,
            ...merged,
          },
          { onConflict: 'user_identifier' }
        );
        if (!error) {
          res.json({ ok: true, settings: merged, source: 'supabase' });
          return;
        }
      } catch {
        // Fall back to server store
      }
    }

    store.users[userIdentifier] = {
      ...bucket,
      settings: merged,
    };
    saveQuranUsersStore(store);
    res.json({ ok: true, settings: merged, source: 'server-store' });
  });

  // ============================================================================
  // Prayer Times, Hijri/Gregorian Dates & Admin Calendar Offset Routes
  // ============================================================================

  router.get('/prayer-times/cities', (_req: Request, res: Response) => {
    res.json({ cities: EGYPT_AND_HARAMAIN_CITIES });
  });

  router.get('/app-settings/public', async (_req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const settings = await loadPersistedAppSettings(sb);
    res.json(settings);
  });

  router.put(
    '/admin/app-settings',
    requireAdmin,
    async (req: Request, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawOffset = Number(body.hijriOffset);
      if (!Number.isInteger(rawOffset) || rawOffset < -2 || rawOffset > 2) {
        res.status(400).json({
          error: 'فرق التاريخ الهجري يجب أن يكون بين -2 و +2 يوم.',
        });
        return;
      }

      const next: AppPublicSettings = {
        hijriOffset: rawOffset,
        calculationMethod: 5,
      };

      const sb = getSupabaseAdminClient();
      if (sb) {
        try {
          const { error } = await sb.from('app_settings').upsert(
            {
              key: 'calendar',
              value: next,
            },
            { onConflict: 'key' }
          );
          if (!error) {
            saveAppSettingsStore(next);
            res.json({ ok: true, settings: next, source: 'supabase' });
            return;
          }
        } catch {
          // Fall back to server store if app_settings table isn't migrated yet
        }
      }

      saveAppSettingsStore(next);
      res.json({ ok: true, settings: next, source: 'server-store' });
    }
  );

  router.get('/prayer-times', async (req: Request, res: Response) => {
    const cityKey =
      typeof req.query.cityKey === 'string' ? req.query.cityKey.trim() : '';
    const customCityName =
      typeof req.query.cityName === 'string' ? req.query.cityName.trim() : '';
    const rawLat = req.query.lat !== undefined ? Number(req.query.lat) : null;
    const rawLon = req.query.lon !== undefined ? Number(req.query.lon) : null;

    let lat = 30.0444;
    let lon = 31.2357;
    let cityName = 'القاهرة، مصر';

    if (cityKey) {
      const matched = EGYPT_AND_HARAMAIN_CITIES.find((c) => c.key === cityKey);
      if (matched) {
        lat = matched.lat;
        lon = matched.lon;
        cityName = `${matched.name}، ${matched.country}`;
      }
    } else if (
      rawLat !== null &&
      rawLon !== null &&
      Number.isFinite(rawLat) &&
      Number.isFinite(rawLon) &&
      rawLat >= -90 &&
      rawLat <= 90 &&
      rawLon >= -180 &&
      rawLon <= 180
    ) {
      lat = rawLat;
      lon = rawLon;
      cityName =
        customCityName || (await reverseGeocodeCityName(lat, lon));
    }

    const sb = getSupabaseAdminClient();
    const appSettings = await loadPersistedAppSettings(sb);

    const rawTimezone =
      typeof req.query.timezone === 'string' ? req.query.timezone.trim() : '';
    const explicitTimezone = isValidIanaTimezone(rawTimezone)
      ? rawTimezone
      : undefined;

    try {
      const payload = await fetchPrayerTimesAndDates({
        lat,
        lon,
        cityName,
        hijriOffset: appSettings.hijriOffset,
        method: appSettings.calculationMethod,
        timeZone: explicitTimezone,
      });
      res.json(payload);
    } catch (err: unknown) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر جلب مواقيت الصلاة الحقيقية: ${err.message}`
            : 'تعذر جلب مواقيت الصلاة حالياً.',
      });
    }
  });

  // ============================================================================
  // Standalone Automatic Islamic Reminders («التذكيرات الإسلامية») API & Cron
  // Completely independent of manual admin notifications (`public.notifications`)
  // ============================================================================

  router.get('/islamic-reminders/state', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({
        error: 'يرجى تسجيل الدخول لإدارة التذكيرات الإسلامية الخاصة بحسابك.',
      });
      return;
    }

    const appSettings = await loadPersistedAppSettings(sb);
    const state = await getIslamicReminderUserState({
      sb,
      userId: authUser.userId,
      hijriOffset: appSettings.hijriOffset,
      getLocalPushStore: getPushStore,
    });
    res.json(state);
  });

  router.put(
    '/islamic-reminders/preferences',
    async (req: Request, res: Response) => {
      const sb = getSupabaseAdminClient();
      const authUser = await resolveAuthenticatedUser(req, sb);
      if (!authUser) {
        res.status(401).json({
          error: 'يرجى تسجيل الدخول لحفظ إعدادات التذكيرات الإسلامية.',
        });
        return;
      }

      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ error: 'بيانات التفضيلات غير صالحة.' });
        return;
      }

      const { preferences: existing } = await getOrCreateUserIslamicPreferences({
        sb,
        userId: authUser.userId,
      });

      const updatedPrefs = sanitizePreferencesPatch(
        existing,
        req.body as Record<string, unknown>
      );

      await saveUserIslamicPreferences({
        sb,
        preferences: updatedPrefs,
      });

      // Keep active push subscriptions belonging to THIS user synced with timezone/city for consistency
      if (sb) {
        try {
          await sb
            .from('push_subscriptions')
            .update({
              timezone: updatedPrefs.timezone,
              prayer_lat: updatedPrefs.latitude,
              prayer_lon: updatedPrefs.longitude,
              prayer_city_key: updatedPrefs.city_key,
            })
            .or(`user_id.eq.${authUser.userId},user_identifier.eq.${authUser.userId}`)
            .eq('is_active', true);
        } catch {
          // Non-fatal location sync
        }
      }

      const appSettings = await loadPersistedAppSettings(sb);
      const nextState = await getIslamicReminderUserState({
        sb,
        userId: authUser.userId,
        hijriOffset: appSettings.hijriOffset,
        getLocalPushStore: getPushStore,
      });
      res.json(nextState);
    }
  );

  router.post('/islamic-reminders/test', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    const authUser = await resolveAuthenticatedUser(req, sb);
    if (!authUser) {
      res.status(401).json({
        error: 'يرجى تسجيل الدخول لإرسال إشعار تجريبي.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const endpoint = isValidPushEndpoint(body.endpoint) ? body.endpoint : null;

    try {
      const result = await sendTestIslamicReminderForUser({
        sb,
        userId: authUser.userId,
        endpoint,
        getLocalPushStore: getPushStore,
        saveLocalPushStore: savePushStore,
      });

      if (result.devicesTargeted === 0) {
        res.status(400).json({
          ...result,
          ok: false,
          error:
            'لم يتم العثور على اشتراك إشعارات مفعّل لحسابك على هذا الجهاز. اضغط على «تفعيل إذن الإشعارات» أولاً ثم أعد المحاولة.',
        });
        return;
      }

      res.json(result);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'تعذر إرسال الإشعار التجريبي.';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  async function handleCronIslamicReminders(
    req: Request,
    res: Response
  ): Promise<void> {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
    const cookieToken = getSessionCookieToken(req);

    const isAdminCaller =
      (bearerToken ? await isAuthorizedAdminToken(bearerToken) : false) ||
      Boolean(
        cookieToken &&
          (req.method === 'GET' || verifyCookieOrigin(req)) &&
          (await isAuthorizedAdminToken(cookieToken))
      );
    const isCronSecretValid = Boolean(
      cronSecret && bearerToken && timingSafeTextMatch(bearerToken, cronSecret)
    );

    if (cronSecret) {
      if (!isCronSecretValid && !isAdminCaller) {
        res.status(401).json({ error: 'غير مصرح بتشغيل مجدول التذكيرات الإسلامية.' });
        return;
      }
    } else if (!isAdminCaller) {
      res.status(401).json({
        error: 'يرجى ضبط CRON_SECRET في متغيرات البيئة أو التسجيل كأدمن.',
      });
      return;
    }

    const vapid = getVapidConfig();
    if (!vapid.configured) {
      res.status(400).json({ error: 'مفاتيح VAPID غير مضبوطة على الخادم بعد.' });
      return;
    }

    const sb = getSupabaseAdminClient();
    const appSettings = await loadPersistedAppSettings(sb);
    const summary = await runIslamicRemindersScheduler({
      sb,
      hijriOffset: appSettings.hijriOffset,
      getLocalPushStore: getPushStore,
      saveLocalPushStore: savePushStore,
    });

    res.json({
      ok: true,
      ...summary,
    });
  }

  router.get('/cron/islamic-reminders', handleCronIslamicReminders);
  router.post('/cron/islamic-reminders', handleCronIslamicReminders);

  // Always return JSON for unmatched API routes or parser/server errors (never HTML)
  router.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'نقطة الاتصال المطلوبة غير موجودة.' });
  });

  router.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (
        err &&
        typeof err === 'object' &&
        'type' in err &&
        (err as { type?: string }).type === 'entity.parse.failed'
      ) {
        res.status(400).json({ error: 'صيغة البيانات المرسلة غير صالحة.' });
        return;
      }
      res.status(500).json({
        error: 'حدث خطأ في الخادم أثناء معالجة الطلب، يرجى المحاولة مرة أخرى.',
      });
    }
  );

  return router;
}

