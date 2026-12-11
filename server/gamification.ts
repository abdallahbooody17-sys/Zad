import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface StoredPointTransaction {
  id: string;
  action_key: string;
  label: string;
  points: number;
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
  { min: 0, title: 'طالب خير' },
  { min: 100, title: 'ذاكر مواظب' },
  { min: 300, title: 'سابق بالخيرات' },
  { min: 700, title: 'قدوة في الخير' },
];

export function computeBadgeProgress(points: number): {
  badge_title: string;
  next_badge_title: string | null;
  points_to_next_badge: number;
  progress_percent: number;
} {
  let currentIdx = 0;
  for (let i = 0; i < BADGE_TIERS.length; i += 1) {
    if (points >= BADGE_TIERS[i].min) currentIdx = i;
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
  const span = nextTier.min - currentTier.min;
  const gained = points - currentTier.min;
  const percent = Math.max(4, Math.min(100, Math.round((gained / span) * 100)));
  return {
    badge_title: currentTier.title,
    next_badge_title: nextTier.title,
    points_to_next_badge: Math.max(0, nextTier.min - points),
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

function createInitialRecord(params: {
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
}): StoredUserGamification {
  const now = new Date().toISOString();
  return {
    user_id: params.userId,
    display_name: params.displayName?.trim() || 'عضو زاد المسلم',
    avatar_url: params.avatarUrl || null,
    points: 10,
    referral_code: deriveReferralCode(params.userId),
    referred_by: null,
    referrals_count: 0,
    streak_days: 0,
    last_checkin_date: null,
    daily_tasbih_awards_date: null,
    daily_tasbih_awards_count: 0,
    daily_quran_award_date: null,
    push_bonus_awarded: false,
    transactions: [
      {
        id: crypto.randomUUID(),
        action_key: 'welcome',
        label: 'نقاط الترحيب بالانضمام لمنصة زاد المسلم',
        points: 10,
        created_at: now,
      },
    ],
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
}): Promise<{ record: StoredUserGamification; source: 'supabase' | 'server-store' }> {
  const { sb, getLocalStore, saveLocalStore, userId, displayName, avatarUrl } = params;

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
          const initial = createInitialRecord({ userId, displayName, avatarUrl });
          const { transactions: initialTx, ...rowPayload } = initial;
          const { data: inserted, error: insertErr } = await sb
            .from('user_gamification')
            .insert(rowPayload)
            .select('*')
            .single();
          if (!insertErr && inserted) {
            await sb.from('point_transactions').insert({
              user_id: userId,
              action_key: initialTx[0].action_key,
              label: initialTx[0].label,
              points: initialTx[0].points,
            });
            row = inserted as Omit<StoredUserGamification, 'transactions'>;
          }
        } else if (
          (displayName && displayName.trim() && row.display_name !== displayName.trim()) ||
          (avatarUrl !== undefined && avatarUrl !== row.avatar_url)
        ) {
          const patch: Record<string, unknown> = {};
          if (displayName && displayName.trim()) patch.display_name = displayName.trim();
          if (avatarUrl !== undefined) patch.avatar_url = avatarUrl;
          const { data: updated } = await sb
            .from('user_gamification')
            .update(patch)
            .eq('user_id', userId)
            .select('*')
            .single();
          if (updated) {
            row = updated as Omit<StoredUserGamification, 'transactions'>;
          }
        }

        if (row) {
          const { data: txs } = await sb
            .from('point_transactions')
            .select('id, action_key, label, points, created_at')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(25);
          return {
            record: {
              ...row,
              transactions: (txs || []) as StoredPointTransaction[],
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
    current = createInitialRecord({ userId, displayName, avatarUrl });
    dirty = true;
  } else {
    if (displayName && displayName.trim() && current.display_name !== displayName.trim()) {
      current = { ...current, display_name: displayName.trim() };
      dirty = true;
    }
    if (avatarUrl !== undefined && current.avatar_url !== avatarUrl) {
      current = { ...current, avatar_url: avatarUrl };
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
        return data.map((row, idx) => ({
          rank: idx + 1,
          display_name:
            typeof row.display_name === 'string' && row.display_name.trim()
              ? row.display_name
              : 'عضو زاد المسلم',
          avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
          points: Number(row.points) || 0,
          badge_title: computeBadgeProgress(Number(row.points) || 0).badge_title,
          is_me: row.user_id === currentUserId,
        }));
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

  let pointsAdded = 0;
  let label = '';
  const patch: Partial<StoredUserGamification> = {};
  let message = '';

  if (action === 'daily_checkin') {
    if (record.last_checkin_date === today) {
      return {
        awarded: false,
        pointsAdded: 0,
        message: 'تم تسجيل حضورك اليومي بالفعل لهذا اليوم.',
        record,
        source,
      };
    }
    pointsAdded = 10;
    label = 'مكافأة الدخول والورد اليومي';
    const nextStreak =
      record.last_checkin_date === yesterday ? record.streak_days + 1 : 1;
    patch.last_checkin_date = today;
    patch.streak_days = nextStreak;
    message = `حصلت على +${pointsAdded} نقاط لتسجيل حضورك اليوم (سلسلة ${nextStreak} يوم)!`;
  } else if (action === 'tasbih_round') {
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
    patch.push_bonus_awarded = true;
    message = `حصلت على +${pointsAdded} نقطة لتفعيل التذكيرات الإيمانية!`;
  }

  const nextPoints = record.points + pointsAdded;
  const tx: StoredPointTransaction = {
    id: crypto.randomUUID(),
    action_key: action,
    label,
    points: pointsAdded,
    created_at: new Date().toISOString(),
  };

  if (source === 'supabase' && sb) {
    const { data: updated } = await sb
      .from('user_gamification')
      .update({
        ...patch,
        points: nextPoints,
      })
      .eq('user_id', userId)
      .select('*')
      .single();
    await sb.from('point_transactions').insert({
      user_id: userId,
      action_key: tx.action_key,
      label: tx.label,
      points: tx.points,
    });
    const nextRecord: StoredUserGamification = {
      ...record,
      ...(updated || patch),
      points: nextPoints,
      transactions: [tx, ...record.transactions].slice(0, 25),
      updated_at: new Date().toISOString(),
    };
    return {
      awarded: true,
      pointsAdded,
      message,
      record: nextRecord,
      source: 'supabase',
    };
  }

  const store = getLocalStore();
  const nextRecord: StoredUserGamification = {
    ...record,
    ...patch,
    points: nextPoints,
    transactions: [tx, ...record.transactions].slice(0, 25),
    updated_at: new Date().toISOString(),
  };
  saveLocalStore({
    users: {
      ...store.users,
      [userId]: nextRecord,
    },
  });
  return {
    awarded: true,
    pointsAdded,
    message,
    record: nextRecord,
    source: 'server-store',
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
