import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export const GOAL_POINTS_TARGET = 5000;
export const QUIZ_CORRECT_POINTS = 10;

export interface StoredPointTransaction {
  id: string;
  action_key: string;
  label: string;
  points: number;
  source_ref?: string | null;
  created_at: string;
}

export interface StoredUserGamification {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  points: number;
  referral_code: string;
  referred_by: string | null;
  referrals_count: number;
  streak_days: number;
  last_checkin_date: string | null;
  daily_tasbih_awards_date: string | null;
  daily_tasbih_awards_count: number;
  daily_quran_award_date: string | null;
  push_bonus_awarded: boolean;
  goal_5000_reached_at?: string | null;
  last_achievement_label?: string | null;
  last_achievement_at?: string | null;
  transactions: StoredPointTransaction[];
  updated_at: string;
}

export interface GamificationStore {
  users: Record<string, StoredUserGamification>;
}

export type GamificationActionType =
  | 'daily_checkin'
  | 'tasbih_round'
  | 'quran_read'
  | 'enable_push';

const BADGE_TIERS = [
  { min: 0, title: 'طالب علم' },
  { min: 250, title: 'ذاكر مواظب' },
  { min: 1000, title: 'سابق بالخيرات' },
  { min: 2500, title: 'نور المعرفة' },
  { min: 5000, title: 'حافظ الزاد (هدف ٥٠٠٠)' },
];

export function computeGoalProgress(points: number): {
  goal_target: number;
  goal_progress_percent: number;
  points_to_goal: number;
  goal_reached: boolean;
} {
  const safePoints = Math.max(0, Number(points) || 0);
  const reached = safePoints >= GOAL_POINTS_TARGET;
  const rawPercent = Math.round((safePoints / GOAL_POINTS_TARGET) * 100);
  const percent = reached
    ? 100
    : safePoints > 0
    ? Math.max(1, Math.min(99, rawPercent))
    : 0;
  return {
    goal_target: GOAL_POINTS_TARGET,
    goal_progress_percent: percent,
    points_to_goal: Math.max(0, GOAL_POINTS_TARGET - safePoints),
    goal_reached: reached,
  };
}

export function computeBadgeProgress(points: number): {
  badge_title: string;
  next_badge_title: string | null;
  points_to_next_badge: number;
  progress_percent: number;
} {
  const safePoints = Math.max(0, Number(points) || 0);
  let currentIdx = 0;
  for (let i = 0; i < BADGE_TIERS.length; i += 1) {
    if (safePoints >= BADGE_TIERS[i].min) currentIdx = i;
  }
  const currentTier = BADGE_TIERS[currentIdx];
  const nextTier = BADGE_TIERS[currentIdx + 1] ?? null;
  if (!nextTier) {
    return {
      badge_title: currentTier.title,
      next_badge_title: null,
      points_to_next_badge: 0,
      progress_percent: 100,
    };
  }
  const rawPercent = Math.round((safePoints / nextTier.min) * 100);
  const percent =
    safePoints > 0 ? Math.max(1, Math.min(99, rawPercent)) : 0;
  return {
    badge_title: currentTier.title,
    next_badge_title: nextTier.title,
    points_to_next_badge: Math.max(0, nextTier.min - safePoints),
    progress_percent: percent,
  };
}

export function getCairoDateString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function getYesterdayCairoDateString(): string {
  return getCairoDateString(new Date(Date.now() - 24 * 60 * 60 * 1000));
}

export function deriveReferralCode(userId: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`zad-ref:${userId}`)
    .digest('hex')
    .toUpperCase();
  return `ZAD${hash.slice(0, 6)}`;
}

export function normalizeReferralCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
}

function isPlaceholderDisplayName(name?: string | null): boolean {
  const cleaned = typeof name === 'string' ? name.trim() : '';
  return (
    !cleaned ||
    cleaned === 'عضو زاد المسلم' ||
    cleaned === 'مستخدم زاد المسلم'
  );
}

function createInitialRecord(params: {
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
}): StoredUserGamification {
  const now = new Date().toISOString();
  const initialName = !isPlaceholderDisplayName(params.displayName)
    ? params.displayName!.trim()
    : 'عضو زاد المسلم';
  return {
    user_id: params.userId,
    display_name: initialName,
    avatar_url: params.avatarUrl || null,
    points: 0,
    referral_code: deriveReferralCode(params.userId),
    referred_by: null,
    referrals_count: 0,
    streak_days: 0,
    last_checkin_date: null,
    daily_tasbih_awards_date: null,
    daily_tasbih_awards_count: 0,
    daily_quran_award_date: null,
    push_bonus_awarded: false,
    goal_5000_reached_at: null,
    last_achievement_label: null,
    last_achievement_at: null,
    transactions: [],
    updated_at: now,
  };
}

export async function ensureUserGamification(params: {
  sb: SupabaseClient | null;
  getLocalStore: () => GamificationStore;
  saveLocalStore: (next: GamificationStore) => void;
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  clearAvatar?: boolean;
}): Promise<{ record: StoredUserGamification; source: 'supabase' | 'server-store' }> {
  const {
    sb,
    getLocalStore,
    saveLocalStore,
    userId,
    displayName,
    avatarUrl,
    clearAvatar = false,
  } = params;
  const incomingRealName = !isPlaceholderDisplayName(displayName)
    ? displayName!.trim()
    : null;
  const incomingAvatar =
    typeof avatarUrl === 'string' && avatarUrl.trim().length > 0
      ? avatarUrl.trim()
      : null;

  if (sb) {
    try {
      const { data: existing, error } = await sb
        .from('user_gamification')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (!error) {
        let row = existing as Omit<StoredUserGamification, 'transactions'> | null;
        if (!row) {
          const initial = createInitialRecord({
            userId,
            displayName: incomingRealName,
            avatarUrl: incomingAvatar,
          });
          const { transactions: _initialTx, ...fullPayload } = initial;
          let { data: inserted, error: insertErr } = await sb
            .from('user_gamification')
            .upsert(fullPayload, {
              onConflict: 'user_id',
              ignoreDuplicates: true,
            })
            .select('*')
            .maybeSingle();

          if (insertErr) {
            // Fallback in case older DB schema lacks newer optional columns
            const {
              goal_5000_reached_at: _g,
              last_achievement_label: _l,
              last_achievement_at: _la,
              ...legacyPayload
            } = fullPayload;
            const retry = await sb
              .from('user_gamification')
              .upsert(legacyPayload, {
                onConflict: 'user_id',
                ignoreDuplicates: true,
              })
              .select('*')
              .maybeSingle();
            inserted = retry.data;
            insertErr = retry.error;
          }

          if (!insertErr && inserted) {
            row = inserted as Omit<StoredUserGamification, 'transactions'>;
          } else {
            // If another concurrent request inserted first, fetch the winning row
            const { data: refetch } = await sb
              .from('user_gamification')
              .select('*')
              .eq('user_id', userId)
              .maybeSingle();
            if (refetch) {
              row = refetch as Omit<StoredUserGamification, 'transactions'>;
            }
          }
        }

        if (row) {
          const patch: Record<string, unknown> = {};
          if (incomingRealName && row.display_name !== incomingRealName) {
            patch.display_name = incomingRealName;
          }
          if (clearAvatar) {
            if (row.avatar_url !== null) patch.avatar_url = null;
          } else if (incomingAvatar && row.avatar_url !== incomingAvatar) {
            patch.avatar_url = incomingAvatar;
          }

          if (Object.keys(patch).length > 0) {
            const { data: updated } = await sb
              .from('user_gamification')
              .update(patch)
              .eq('user_id', userId)
              .select('*')
              .maybeSingle();
            if (updated) {
              row = updated as Omit<StoredUserGamification, 'transactions'>;
            }
          }

          let txs: StoredPointTransaction[] = [];
          const [{ data: txData, error: txErr }, { data: allTxPts }, { data: quizAnsPts }] =
            await Promise.all([
              sb
                .from('point_transactions')
                .select('id, action_key, label, points, source_ref, created_at')
                .eq('user_id', userId)
                .order('created_at', { ascending: false })
                .limit(25),
              sb
                .from('point_transactions')
                .select('points')
                .eq('user_id', userId),
              sb
                .from('quiz_user_answers')
                .select('points_awarded, is_correct')
                .eq('user_id', userId),
            ]);

          if (!txErr && Array.isArray(txData)) {
            txs = txData as StoredPointTransaction[];
          } else {
            const { data: legacyTxData } = await sb
              .from('point_transactions')
              .select('id, action_key, label, points, created_at')
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .limit(25);
            txs = (legacyTxData || []) as StoredPointTransaction[];
          }

          const currentPoints = Math.max(0, Number(row.points) || 0);
          const txSum = Array.isArray(allTxPts)
            ? allTxPts.reduce(
                (acc, t) => acc + Math.max(0, Number((t as { points?: number }).points) || 0),
                0
              )
            : 0;
          const quizSum = Array.isArray(quizAnsPts)
            ? quizAnsPts.reduce((acc, a) => {
                const item = a as { points_awarded?: number; is_correct?: boolean };
                return (
                  acc +
                  (item.is_correct
                    ? Math.max(0, Number(item.points_awarded) || 0)
                    : 0)
                );
              }, 0)
            : 0;

          const reconciledPoints = Math.max(currentPoints, txSum, quizSum);
          if (reconciledPoints > currentPoints) {
            const { data: ptsUpdated } = await sb
              .from('user_gamification')
              .update({ points: reconciledPoints })
              .eq('user_id', userId)
              .select('*')
              .maybeSingle();
            if (ptsUpdated) {
              row = ptsUpdated as Omit<StoredUserGamification, 'transactions'>;
            } else {
              row = { ...row, points: reconciledPoints };
            }
          }

          return {
            record: {
              ...row,
              points: Math.max(Number(row.points) || 0, reconciledPoints),
              goal_5000_reached_at: row.goal_5000_reached_at ?? null,
              last_achievement_label: row.last_achievement_label ?? null,
              last_achievement_at: row.last_achievement_at ?? null,
              transactions: txs,
            },
            source: 'supabase',
          };
        }
      }
    } catch {
      // Fall back cleanly to local file/memory store if tables aren't created yet
    }
  }

  const store = getLocalStore();
  let current = store.users[userId];
  let dirty = false;
  if (!current) {
    current = createInitialRecord({
      userId,
      displayName: incomingRealName,
      avatarUrl: incomingAvatar,
    });
    dirty = true;
  } else {
    if (incomingRealName && current.display_name !== incomingRealName) {
      current = { ...current, display_name: incomingRealName };
      dirty = true;
    }
    if (clearAvatar) {
      if (current.avatar_url !== null) {
        current = { ...current, avatar_url: null };
        dirty = true;
      }
    } else if (incomingAvatar && current.avatar_url !== incomingAvatar) {
      current = { ...current, avatar_url: incomingAvatar };
      dirty = true;
    }
  }
  if (dirty) {
    saveLocalStore({
      users: { ...store.users, [userId]: current },
    });
  }
  return { record: current, source: 'server-store' };
}

export async function getLeaderboard(params: {
  sb: SupabaseClient | null;
  getLocalStore: () => GamificationStore;
  currentUserId: string;
}): Promise<
  Array<{
    rank: number;
    display_name: string;
    avatar_url: string | null;
    points: number;
    badge_title: string;
    is_me: boolean;
  }>
> {
  const { sb, getLocalStore, currentUserId } = params;

  if (sb) {
    try {
      const { data, error } = await sb
        .from('user_gamification')
        .select('user_id, display_name, avatar_url, points')
        .order('points', { ascending: false })
        .limit(10);
      if (!error && Array.isArray(data)) {
        const missingIds = data
          .filter(
            (r) =>
              isPlaceholderDisplayName(
                typeof r.display_name === 'string' ? r.display_name : null
              ) || !r.avatar_url
          )
          .map((r) => String(r.user_id));

        const profileMap = new Map<
          string,
          { full_name?: string | null; avatar_url?: string | null }
        >();
        if (missingIds.length > 0) {
          const { data: profs } = await sb
            .from('profiles')
            .select('id, full_name, avatar_url')
            .in('id', missingIds);
          if (Array.isArray(profs)) {
            for (const p of profs) {
              profileMap.set(String(p.id), {
                full_name: typeof p.full_name === 'string' ? p.full_name : null,
                avatar_url:
                  typeof p.avatar_url === 'string' ? p.avatar_url : null,
              });
            }
          }
        }

        return data.map((row, idx) => {
          const prof = profileMap.get(String(row.user_id));
          const resolvedName = !isPlaceholderDisplayName(row.display_name)
            ? String(row.display_name).trim()
            : !isPlaceholderDisplayName(prof?.full_name)
            ? prof!.full_name!.trim()
            : 'عضو زاد المسلم';
          const resolvedAvatar =
            (typeof row.avatar_url === 'string' && row.avatar_url) ||
            prof?.avatar_url ||
            null;
          return {
            rank: idx + 1,
            display_name: resolvedName,
            avatar_url: resolvedAvatar,
            points: Number(row.points) || 0,
            badge_title: computeBadgeProgress(Number(row.points) || 0).badge_title,
            is_me: row.user_id === currentUserId,
          };
        });
      }
    } catch {
      // Fallback to local store
    }
  }

  const store = getLocalStore();
  return Object.values(store.users)
    .sort((a, b) => b.points - a.points)
    .slice(0, 10)
    .map((u, idx) => ({
      rank: idx + 1,
      display_name: u.display_name || 'عضو زاد المسلم',
      avatar_url: u.avatar_url || null,
      points: u.points,
      badge_title: computeBadgeProgress(u.points).badge_title,
      is_me: u.user_id === currentUserId,
    }));
}

async function persistGamificationPatchAndTx(params: {
  sb: SupabaseClient | null;
  source: 'supabase' | 'server-store';
  getLocalStore: () => GamificationStore;
  saveLocalStore: (next: GamificationStore) => void;
  record: StoredUserGamification;
  patch: Partial<StoredUserGamification>;
  nextPoints: number;
  tx: StoredPointTransaction | null;
}): Promise<StoredUserGamification> {
  const { sb, source, getLocalStore, saveLocalStore, record, patch, nextPoints, tx } = params;
  const now = new Date().toISOString();

  if (source === 'supabase' && sb) {
    const updatePayload: Record<string, unknown> = {
      ...patch,
      points: nextPoints,
    };
    let { data: updated, error: updErr } = await sb
      .from('user_gamification')
      .update(updatePayload)
      .eq('user_id', record.user_id)
      .select('*')
      .single();

    if (updErr) {
      // Retry without newly-added optional columns if migration is pending
      const {
        goal_5000_reached_at: _g,
        last_achievement_label: _l,
        last_achievement_at: _la,
        ...legacyPatch
      } = updatePayload;
      const retry = await sb
        .from('user_gamification')
        .update(legacyPatch)
        .eq('user_id', record.user_id)
        .select('*')
        .single();
      updated = retry.data;
    }

    if (tx) {
      const txInsert = await sb.from('point_transactions').insert({
        user_id: record.user_id,
        action_key: tx.action_key,
        label: tx.label,
        points: tx.points,
        ...(tx.source_ref ? { source_ref: tx.source_ref } : {}),
      });
      if (txInsert.error && tx.source_ref) {
        // Fallback if source_ref column is not yet added, unless unique violation (23505)
        if (txInsert.error.code !== '23505') {
          await sb.from('point_transactions').insert({
            user_id: record.user_id,
            action_key: tx.action_key,
            label: tx.label,
            points: tx.points,
          });
        }
      }
    }

    return {
      ...record,
      ...(updated || patch),
      points: nextPoints,
      transactions: tx ? [tx, ...record.transactions].slice(0, 25) : record.transactions,
      updated_at: now,
    };
  }

  const store = getLocalStore();
  const nextRecord: StoredUserGamification = {
    ...record,
    ...patch,
    points: nextPoints,
    transactions: tx ? [tx, ...record.transactions].slice(0, 25) : record.transactions,
    updated_at: now,
  };
  saveLocalStore({
    users: {
      ...store.users,
      [record.user_id]: nextRecord,
    },
  });
  return nextRecord;
}

export async function awardGamificationAction(params: {
  sb: SupabaseClient | null;
  getLocalStore: () => GamificationStore;
  saveLocalStore: (next: GamificationStore) => void;
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  action: GamificationActionType;
}): Promise<{
  awarded: boolean;
  pointsAdded: number;
  message: string;
  record: StoredUserGamification;
  source: 'supabase' | 'server-store';
}> {
  const { sb, getLocalStore, saveLocalStore, userId, displayName, avatarUrl, action } =
    params;

  const { record, source } = await ensureUserGamification({
    sb,
    getLocalStore,
    saveLocalStore,
    userId,
    displayName,
    avatarUrl,
  });

  const today = getCairoDateString();
  const yesterday = getYesterdayCairoDateString();

  // daily_checkin NO LONGER awards points — prevents automatic +10 inflation on login/open/refresh!
  if (action === 'daily_checkin') {
    if (record.last_checkin_date === today) {
      return {
        awarded: false,
        pointsAdded: 0,
        message: 'حضورك اليومي مسجّل بالفعل (النقاط تُكتسب من الإجابات الصحيحة في اختبر دينك والأذكار والقرآن).',
        record,
        source,
      };
    }
    const nextStreak =
      record.last_checkin_date === yesterday ? record.streak_days + 1 : 1;
    const nextRecord = await persistGamificationPatchAndTx({
      sb,
      source,
      getLocalStore,
      saveLocalStore,
      record,
      patch: {
        last_checkin_date: today,
        streak_days: nextStreak,
      },
      nextPoints: record.points,
      tx: null,
    });
    return {
      awarded: false,
      pointsAdded: 0,
      message: `تم توثيق حضورك لليوم (${nextStreak} يوم متواصل). النقاط تُحتسب من اختبر دينك والأذكار والقرآن.`,
      record: nextRecord,
      source,
    };
  }

  let pointsAdded = 0;
  let label = '';
  const patch: Partial<StoredUserGamification> = {};
  let message = '';
  let sourceRef: string | null = null;

  if (action === 'tasbih_round') {
    const countToday =
      record.daily_tasbih_awards_date === today
        ? record.daily_tasbih_awards_count
        : 0;
    if (countToday >= 10) {
      return {
        awarded: false,
        pointsAdded: 0,
        message: 'بلغت الحد اليومي لمكافآت المسبحة (10 أوراد يومياً). بارك الله في ذكرك!',
        record,
        source,
      };
    }
    pointsAdded = 5;
    label = 'إتمام ورد تسبيح (33 تسبيحة)';
    sourceRef = `tasbih:${today}:${countToday + 1}`;
    patch.daily_tasbih_awards_date = today;
    patch.daily_tasbih_awards_count = countToday + 1;
    message = `ما شاء الله! حصلت على +${pointsAdded} نقاط لإتمام ورد التسبيح.`;
  } else if (action === 'quran_read') {
    if (record.daily_quran_award_date === today) {
      return {
        awarded: false,
        pointsAdded: 0,
        message: 'تم احتساب نقاط ورد القرآن الكريم لهذا اليوم بالفعل.',
        record,
        source,
      };
    }
    pointsAdded = 10;
    label = 'ورد القراءة اليومي من القرآن الكريم';
    sourceRef = `quran:${today}`;
    patch.daily_quran_award_date = today;
    message = `تقبل الله تلاوتك! حصلت على +${pointsAdded} نقاط لورد القرآن اليومي.`;
  } else if (action === 'enable_push') {
    if (record.push_bonus_awarded) {
      return {
        awarded: false,
        pointsAdded: 0,
        message: 'تم منح مكافأة تفعيل الإشعارات مسبقاً.',
        record,
        source,
      };
    }
    pointsAdded = 20;
    label = 'تفعيل إشعارات التذكير اليومي';
    sourceRef = 'enable_push_once';
    patch.push_bonus_awarded = true;
    message = `حصلت على +${pointsAdded} نقطة لتفعيل التذكيرات الإيمانية!`;
  }

  const nextPoints = record.points + pointsAdded;
  const now = new Date().toISOString();
  if (nextPoints >= GOAL_POINTS_TARGET && !record.goal_5000_reached_at) {
    patch.goal_5000_reached_at = now;
  }
  patch.last_achievement_label = label;
  patch.last_achievement_at = now;

  const tx: StoredPointTransaction = {
    id: crypto.randomUUID(),
    action_key: action,
    label,
    points: pointsAdded,
    source_ref: sourceRef,
    created_at: now,
  };

  const nextRecord = await persistGamificationPatchAndTx({
    sb,
    source,
    getLocalStore,
    saveLocalStore,
    record,
    patch,
    nextPoints,
    tx,
  });

  return {
    awarded: true,
    pointsAdded,
    message,
    record: nextRecord,
    source,
  };
}

export async function awardQuizPoints(params: {
  sb: SupabaseClient | null;
  getLocalStore: () => GamificationStore;
  saveLocalStore: (next: GamificationStore) => void;
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  questionId: string;
  category: string;
  isCorrect: boolean;
  dailyCompleted: boolean;
  dailyCorrectCount: number;
}): Promise<{
  awarded: boolean;
  pointsAdded: number;
  goalJustReached: boolean;
  record: StoredUserGamification;
  source: 'supabase' | 'server-store';
}> {
  const {
    sb,
    getLocalStore,
    saveLocalStore,
    userId,
    displayName,
    avatarUrl,
    questionId,
    category,
    isCorrect,
    dailyCompleted,
    dailyCorrectCount,
  } = params;

  const { record, source } = await ensureUserGamification({
    sb,
    getLocalStore,
    saveLocalStore,
    userId,
    displayName,
    avatarUrl,
  });

  const now = new Date().toISOString();
  let achievementLabel = record.last_achievement_label || null;
  if (dailyCompleted) {
    achievementLabel = `إتمام تحدي اليوم (٢٥ سؤالاً — ${dailyCorrectCount} إجابة صحيحة)`;
  } else if (isCorrect) {
    achievementLabel = `إجابة صحيحة في «${category}» (+${QUIZ_CORRECT_POINTS} نقاط)`;
  }

  if (!isCorrect) {
    if (dailyCompleted) {
      const nextRec = await persistGamificationPatchAndTx({
        sb,
        source,
        getLocalStore,
        saveLocalStore,
        record,
        patch: {
          last_achievement_label: achievementLabel,
          last_achievement_at: now,
        },
        nextPoints: record.points,
        tx: null,
      });
      return {
        awarded: false,
        pointsAdded: 0,
        goalJustReached: false,
        record: nextRec,
        source,
      };
    }
    return {
      awarded: false,
      pointsAdded: 0,
      goalJustReached: false,
      record,
      source,
    };
  }

  // Idempotency guard: ensure questionId wasn't already credited
  if (source === 'supabase' && sb) {
    try {
      const { data: dupTx } = await sb
        .from('point_transactions')
        .select('id')
        .eq('user_id', userId)
        .eq('action_key', 'quiz_correct')
        .eq('source_ref', questionId)
        .maybeSingle();
      if (dupTx) {
        return {
          awarded: false,
          pointsAdded: 0,
          goalJustReached: false,
          record,
          source,
        };
      }
    } catch {
      // Legacy fallback check below in memory/transactions
    }
  }

  if (
    record.transactions.some(
      (t) => t.action_key === 'quiz_correct' && t.source_ref === questionId
    )
  ) {
    return {
      awarded: false,
      pointsAdded: 0,
      goalJustReached: false,
      record,
      source,
    };
  }

  const pointsAdded = QUIZ_CORRECT_POINTS;
  const nextPoints = record.points + pointsAdded;
  const goalJustReached =
    record.points < GOAL_POINTS_TARGET && nextPoints >= GOAL_POINTS_TARGET;

  const finalAchievement = goalJustReached
    ? 'الوصول إلى هدف ٥٠٠٠ نقطة في زاد المسلم'
    : achievementLabel;

  const patch: Partial<StoredUserGamification> = {
    last_achievement_label: finalAchievement,
    last_achievement_at: now,
  };
  if (nextPoints >= GOAL_POINTS_TARGET && !record.goal_5000_reached_at) {
    patch.goal_5000_reached_at = now;
  }

  const tx: StoredPointTransaction = {
    id: crypto.randomUUID(),
    action_key: 'quiz_correct',
    label: `إجابة صحيحة في اختبر دينك (${category})`,
    points: pointsAdded,
    source_ref: questionId,
    created_at: now,
  };

  const nextRecord = await persistGamificationPatchAndTx({
    sb,
    source,
    getLocalStore,
    saveLocalStore,
    record,
    patch,
    nextPoints,
    tx,
  });

  return {
    awarded: true,
    pointsAdded,
    goalJustReached,
    record: nextRecord,
    source,
  };
}


export async function claimFriendReferral(params: {
  sb: SupabaseClient | null;
  getLocalStore: () => GamificationStore;
  saveLocalStore: (next: GamificationStore) => void;
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  referralCode: string;
}): Promise<{
  ok: boolean;
  message: string;
  pointsAdded: number;
}> {
  const { sb, getLocalStore, saveLocalStore, userId, displayName, avatarUrl } = params;
  const code = normalizeReferralCode(params.referralCode);
  if (!code || code.length < 5) {
    return {
      ok: false,
      message: 'يرجى إدخال كود دعوة صالح.',
      pointsAdded: 0,
    };
  }

  const { record: me, source } = await ensureUserGamification({
    sb,
    getLocalStore,
    saveLocalStore,
    userId,
    displayName,
    avatarUrl,
  });

  if (me.referred_by) {
    return {
      ok: false,
      message: 'لقد استخدمت كود دعوة من قبل؛ يُسمح بكود دعوة واحد لكل حساب.',
      pointsAdded: 0,
    };
  }

  if (me.referral_code === code) {
    return {
      ok: false,
      message: 'لا يمكنك استخدام كود الدعوة الخاص بك لنفسك.',
      pointsAdded: 0,
    };
  }

  const friendBonus = 25;
  const inviterBonus = 50;
  const now = new Date().toISOString();

  if (source === 'supabase' && sb) {
    const { data: inviter } = await sb
      .from('user_gamification')
      .select('*')
      .eq('referral_code', code)
      .maybeSingle();

    if (!inviter || inviter.user_id === userId) {
      return {
        ok: false,
        message: 'كود الدعوة غير موجود أو غير صالح.',
        pointsAdded: 0,
      };
    }

    const { data: claimedMe, error: claimErr } = await sb
      .from('user_gamification')
      .update({
        referred_by: inviter.user_id,
        points: me.points + friendBonus,
      })
      .eq('user_id', userId)
      .is('referred_by', null)
      .select('user_id')
      .maybeSingle();

    if (claimErr || !claimedMe) {
      return {
        ok: false,
        message: 'لقد استخدمت كود دعوة من قبل؛ يُسمح بكود دعوة واحد لكل حساب.',
        pointsAdded: 0,
      };
    }

    await Promise.all([
      sb
        .from('user_gamification')
        .update({
          referrals_count: (Number(inviter.referrals_count) || 0) + 1,
          points: (Number(inviter.points) || 0) + inviterBonus,
        })
        .eq('user_id', inviter.user_id),
      sb.from('point_transactions').insert([
        {
          user_id: userId,
          action_key: 'referral_welcome',
          label: `مكافأة التسجيل بدعوة صديق (${code})`,
          points: friendBonus,
        },
        {
          user_id: inviter.user_id,
          action_key: 'referral_invite',
          label: `دعوة صديق جديد (${me.display_name})`,
          points: inviterBonus,
        },
      ]),
    ]);

    return {
      ok: true,
      message: `تم تفعيل كود الدعوة! حصلت على +${friendBonus} نقطة، وحصل صديقك على +${inviterBonus} نقطة.`,
      pointsAdded: friendBonus,
    };
  }

  const store = getLocalStore();
  const inviter = Object.values(store.users).find((u) => u.referral_code === code);
  if (!inviter || inviter.user_id === userId) {
    return {
      ok: false,
      message: 'كود الدعوة غير موجود أو غير صالح.',
      pointsAdded: 0,
    };
  }

  const myTx: StoredPointTransaction = {
    id: crypto.randomUUID(),
    action_key: 'referral_welcome',
    label: `مكافأة التسجيل بدعوة صديق (${code})`,
    points: friendBonus,
    created_at: now,
  };
  const inviterTx: StoredPointTransaction = {
    id: crypto.randomUUID(),
    action_key: 'referral_invite',
    label: `دعوة صديق جديد (${me.display_name})`,
    points: inviterBonus,
    created_at: now,
  };

  saveLocalStore({
    users: {
      ...store.users,
      [userId]: {
        ...me,
        referred_by: inviter.user_id,
        points: me.points + friendBonus,
        transactions: [myTx, ...me.transactions].slice(0, 25),
        updated_at: now,
      },
      [inviter.user_id]: {
        ...inviter,
        referrals_count: inviter.referrals_count + 1,
        points: inviter.points + inviterBonus,
        transactions: [inviterTx, ...inviter.transactions].slice(0, 25),
        updated_at: now,
      },
    },
  });

  return {
    ok: true,
    message: `تم تفعيل كود الدعوة! حصلت على +${friendBonus} نقطة، وحصل صديقك على +${inviterBonus} نقطة.`,
    pointsAdded: friendBonus,
  };
}

export const PRAYER_COMPLETED_POINTS = 10;
export const PRAYER_ACTION_KEY = 'prayer_completed';

export type ObligatoryPrayerKey = 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';

export const OBLIGATORY_PRAYER_LABELS: Record<ObligatoryPrayerKey, string> = {
  Fajr: 'الفجر',
  Dhuhr: 'الظهر',
  Asr: 'العصر',
  Maghrib: 'المغرب',
  Isha: 'العشاء',
};

export const OBLIGATORY_PRAYER_KEYS: readonly ObligatoryPrayerKey[] = [
  'Fajr',
  'Dhuhr',
  'Asr',
  'Maghrib',
  'Isha',
];

export function isObligatoryPrayerKey(value: unknown): value is ObligatoryPrayerKey {
  return (
    typeof value === 'string' &&
    (OBLIGATORY_PRAYER_KEYS as readonly string[]).includes(value)
  );
}

export function buildPrayerSourceRef(
  prayerKey: ObligatoryPrayerKey,
  dateKey: string
): string {
  return `prayer:${prayerKey}:${dateKey}`;
}

function isMissingSourceRefColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42703') return true;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('source_ref') && (msg.includes('column') || msg.includes('schema cache'));
}

export async function getCompletedPrayersForDate(params: {
  sb: SupabaseClient | null;
  getLocalStore: () => GamificationStore;
  userId: string;
  dateKey?: string;
}): Promise<{
  dateKey: string;
  completedPrayers: ObligatoryPrayerKey[];
  source: 'supabase' | 'server-store';
}> {
  const { sb, getLocalStore, userId } = params;
  const dateKey = params.dateKey || getCairoDateString();
  const refs = OBLIGATORY_PRAYER_KEYS.map((key) => buildPrayerSourceRef(key, dateKey));
  const refToKey = new Map<string, ObligatoryPrayerKey>(
    OBLIGATORY_PRAYER_KEYS.map((key) => [buildPrayerSourceRef(key, dateKey), key])
  );

  if (sb) {
    try {
      const { data, error } = await sb
        .from('point_transactions')
        .select('source_ref')
        .eq('user_id', userId)
        .eq('action_key', PRAYER_ACTION_KEY)
        .in('source_ref', refs);

      if (!error && Array.isArray(data)) {
        const seen = new Set<ObligatoryPrayerKey>();
        for (const row of data) {
          const ref = (row as { source_ref?: string | null }).source_ref;
          if (!ref) continue;
          const key = refToKey.get(ref);
          if (key) seen.add(key);
        }
        return {
          dateKey,
          completedPrayers: OBLIGATORY_PRAYER_KEYS.filter((k) => seen.has(k)),
          source: 'supabase',
        };
      }
      if (error && isMissingSourceRefColumnError(error)) {
        return { dateKey, completedPrayers: [], source: 'supabase' };
      }
    } catch {
      // Fall through to local store only when Supabase is unreachable
    }
  }

  const store = getLocalStore();
  const user = store.users[userId];
  const seen = new Set<ObligatoryPrayerKey>();
  if (user && Array.isArray(user.transactions)) {
    for (const tx of user.transactions) {
      if (tx.action_key !== PRAYER_ACTION_KEY || !tx.source_ref) continue;
      const key = refToKey.get(tx.source_ref);
      if (key) seen.add(key);
    }
  }
  return {
    dateKey,
    completedPrayers: OBLIGATORY_PRAYER_KEYS.filter((k) => seen.has(k)),
    source: 'server-store',
  };
}

export async function completePrayerAndAwardPoints(params: {
  sb: SupabaseClient | null;
  getLocalStore: () => GamificationStore;
  saveLocalStore: (next: GamificationStore) => void;
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  prayerKey: ObligatoryPrayerKey;
}): Promise<{
  ok: boolean;
  awarded: boolean;
  alreadyCompleted: boolean;
  pointsAdded: number;
  dateKey: string;
  completedPrayers: ObligatoryPrayerKey[];
  message: string;
  record: StoredUserGamification;
  source: 'supabase' | 'server-store';
}> {
  const {
    sb,
    getLocalStore,
    saveLocalStore,
    userId,
    displayName,
    avatarUrl,
    prayerKey,
  } = params;

  const dateKey = getCairoDateString();
  const sourceRef = buildPrayerSourceRef(prayerKey, dateKey);
  const prayerLabel = OBLIGATORY_PRAYER_LABELS[prayerKey];
  const label = `إتمام صلاة ${prayerLabel}`;
  const successMessage = 'تقبّل الله، حصلت على 10 نقاط';
  const duplicateMessage = `تم تسجيل إتمام صلاة ${prayerLabel} لهذا اليوم بالفعل.`;

  const { record, source } = await ensureUserGamification({
    sb,
    getLocalStore,
    saveLocalStore,
    userId,
    displayName,
    avatarUrl,
  });

  if (source === 'supabase' && sb) {
    // 1) Fast idempotency check by unique (user_id, action_key, source_ref)
    const { data: existingTx, error: checkErr } = await sb
      .from('point_transactions')
      .select('id')
      .eq('user_id', userId)
      .eq('action_key', PRAYER_ACTION_KEY)
      .eq('source_ref', sourceRef)
      .maybeSingle();

    if (checkErr && isMissingSourceRefColumnError(checkErr)) {
      return {
        ok: false,
        awarded: false,
        alreadyCompleted: false,
        pointsAdded: 0,
        dateKey,
        completedPrayers: [],
        message: 'يتعذر التحقق من عدم تكرار النقاط حالياً، لم تُضف نقاط للحفاظ على الأمان.',
        record,
        source,
      };
    }

    if (existingTx) {
      const state = await getCompletedPrayersForDate({
        sb,
        getLocalStore,
        userId,
        dateKey,
      });
      return {
        ok: true,
        awarded: false,
        alreadyCompleted: true,
        pointsAdded: 0,
        dateKey,
        completedPrayers: state.completedPrayers,
        message: duplicateMessage,
        record,
        source,
      };
    }

    // 2) Atomic insert FIRST into point_transactions (enforced by uq_point_transactions_idempotent)
    const { data: insertedTx, error: insertErr } = await sb
      .from('point_transactions')
      .insert({
        user_id: userId,
        action_key: PRAYER_ACTION_KEY,
        label,
        points: PRAYER_COMPLETED_POINTS,
        source_ref: sourceRef,
      })
      .select('id, action_key, label, points, source_ref, created_at')
      .maybeSingle();

    if (insertErr) {
      if (insertErr.code === '23505') {
        const state = await getCompletedPrayersForDate({
          sb,
          getLocalStore,
          userId,
          dateKey,
        });
        return {
          ok: true,
          awarded: false,
          alreadyCompleted: true,
          pointsAdded: 0,
          dateKey,
          completedPrayers: state.completedPrayers,
          message: duplicateMessage,
          record,
          source,
        };
      }
      return {
        ok: false,
        awarded: false,
        alreadyCompleted: false,
        pointsAdded: 0,
        dateKey,
        completedPrayers: (
          await getCompletedPrayersForDate({ sb, getLocalStore, userId, dateKey })
        ).completedPrayers,
        message: 'تعذر تسجيل إتمام الصلاة حالياً، يرجى المحاولة بعد قليل.',
        record,
        source,
      };
    }

    // 3) Compare-And-Swap increment on user_gamification.points so concurrent prayers never lose +10
    const now = new Date().toISOString();
    let updatedRow: Omit<StoredUserGamification, 'transactions'> | null = null;
    let finalPoints = record.points;

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const { data: fresh } = await sb
        .from('user_gamification')
        .select('points, goal_5000_reached_at')
        .eq('user_id', userId)
        .maybeSingle();

      const freshPoints = Math.max(
        0,
        Number((fresh as { points?: number } | null)?.points ?? record.points) || 0
      );
      const nextPoints = freshPoints + PRAYER_COMPLETED_POINTS;
      const existingGoalAt =
        (fresh as { goal_5000_reached_at?: string | null } | null)
          ?.goal_5000_reached_at ?? record.goal_5000_reached_at;

      const fullPatch: Record<string, unknown> = {
        points: nextPoints,
        last_achievement_label: `${label} (+${PRAYER_COMPLETED_POINTS} نقاط)`,
        last_achievement_at: now,
      };
      if (nextPoints >= GOAL_POINTS_TARGET && !existingGoalAt) {
        fullPatch.goal_5000_reached_at = now;
      }

      const { data: casUpdated, error: casErr } = await sb
        .from('user_gamification')
        .update(fullPatch)
        .eq('user_id', userId)
        .eq('points', freshPoints)
        .select('*')
        .maybeSingle();

      if (casErr) {
        // Fallback if optional achievement columns are absent, still guarded by CAS .eq('points', freshPoints)
        const { data: legacyUpdated } = await sb
          .from('user_gamification')
          .update({ points: nextPoints })
          .eq('user_id', userId)
          .eq('points', freshPoints)
          .select('*')
          .maybeSingle();
        if (legacyUpdated) {
          updatedRow = legacyUpdated as Omit<StoredUserGamification, 'transactions'>;
          finalPoints = Math.max(nextPoints, Number(updatedRow.points) || 0);
          break;
        }
        continue;
      }

      if (casUpdated) {
        updatedRow = casUpdated as Omit<StoredUserGamification, 'transactions'>;
        finalPoints = Math.max(nextPoints, Number(updatedRow.points) || 0);
        break;
      }
    }

    const txRecord: StoredPointTransaction = insertedTx
      ? (insertedTx as StoredPointTransaction)
      : {
          id: crypto.randomUUID(),
          action_key: PRAYER_ACTION_KEY,
          label,
          points: PRAYER_COMPLETED_POINTS,
          source_ref: sourceRef,
          created_at: now,
        };

    const nextRecord: StoredUserGamification = {
      ...record,
      ...(updatedRow || {}),
      points: updatedRow ? finalPoints : record.points + PRAYER_COMPLETED_POINTS,
      goal_5000_reached_at:
        updatedRow?.goal_5000_reached_at ?? record.goal_5000_reached_at ?? null,
      last_achievement_label:
        updatedRow?.last_achievement_label ??
        `${label} (+${PRAYER_COMPLETED_POINTS} نقاط)`,
      last_achievement_at: updatedRow?.last_achievement_at ?? now,
      transactions: [txRecord, ...record.transactions].slice(0, 25),
      updated_at: now,
    };

    const state = await getCompletedPrayersForDate({
      sb,
      getLocalStore,
      userId,
      dateKey,
    });
    const completedSet = new Set<ObligatoryPrayerKey>(state.completedPrayers);
    completedSet.add(prayerKey);

    return {
      ok: true,
      awarded: true,
      alreadyCompleted: false,
      pointsAdded: PRAYER_COMPLETED_POINTS,
      dateKey,
      completedPrayers: OBLIGATORY_PRAYER_KEYS.filter((k) => completedSet.has(k)),
      message: successMessage,
      record: nextRecord,
      source,
    };
  }

  // Synchronous local server-store path (no await between check & save)
  const store = getLocalStore();
  const current = store.users[userId] || record;
  const alreadyExists = current.transactions.some(
    (tx) => tx.action_key === PRAYER_ACTION_KEY && tx.source_ref === sourceRef
  );

  const refs = new Map<string, ObligatoryPrayerKey>(
    OBLIGATORY_PRAYER_KEYS.map((key) => [buildPrayerSourceRef(key, dateKey), key])
  );
  const completedSet = new Set<ObligatoryPrayerKey>();
  for (const tx of current.transactions) {
    if (tx.action_key !== PRAYER_ACTION_KEY || !tx.source_ref) continue;
    const key = refs.get(tx.source_ref);
    if (key) completedSet.add(key);
  }

  if (alreadyExists) {
    return {
      ok: true,
      awarded: false,
      alreadyCompleted: true,
      pointsAdded: 0,
      dateKey,
      completedPrayers: OBLIGATORY_PRAYER_KEYS.filter((k) => completedSet.has(k)),
      message: duplicateMessage,
      record: current,
      source: 'server-store',
    };
  }

  const now = new Date().toISOString();
  const nextPoints = current.points + PRAYER_COMPLETED_POINTS;
  const txRecord: StoredPointTransaction = {
    id: crypto.randomUUID(),
    action_key: PRAYER_ACTION_KEY,
    label,
    points: PRAYER_COMPLETED_POINTS,
    source_ref: sourceRef,
    created_at: now,
  };
  const nextRecord: StoredUserGamification = {
    ...current,
    points: nextPoints,
    goal_5000_reached_at:
      nextPoints >= GOAL_POINTS_TARGET && !current.goal_5000_reached_at
        ? now
        : current.goal_5000_reached_at ?? null,
    last_achievement_label: `${label} (+${PRAYER_COMPLETED_POINTS} نقاط)`,
    last_achievement_at: now,
    transactions: [txRecord, ...current.transactions].slice(0, 25),
    updated_at: now,
  };
  saveLocalStore({
    users: {
      ...store.users,
      [userId]: nextRecord,
    },
  });
  completedSet.add(prayerKey);

  return {
    ok: true,
    awarded: true,
    alreadyCompleted: false,
    pointsAdded: PRAYER_COMPLETED_POINTS,
    dateKey,
    completedPrayers: OBLIGATORY_PRAYER_KEYS.filter((k) => completedSet.has(k)),
    message: successMessage,
    record: nextRecord,
    source: 'server-store',
  };
}
