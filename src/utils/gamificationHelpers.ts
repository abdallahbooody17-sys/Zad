import type { GamificationSummary } from '../types';

export const GOAL_POINTS_TARGET = 5000;

export const CLIENT_BADGE_TIERS = [
  { min: 0, title: 'طالب علم' },
  { min: 250, title: 'ذاكر مواظب' },
  { min: 1000, title: 'سابق بالخيرات' },
  { min: 2500, title: 'نور المعرفة' },
  { min: 5000, title: 'حافظ الزاد (هدف ٥٠٠٠)' },
] as const;

export function getNextBadgeThreshold(points: number): number | null {
  const safePoints = Math.max(0, Math.round(Number(points) || 0));
  for (const tier of CLIENT_BADGE_TIERS) {
    if (safePoints < tier.min) {
      return tier.min;
    }
  }
  return null;
}

export function computeClientBadgeProgress(points: number): {
  badge_title: string;
  next_badge_title: string | null;
  points_to_next_badge: number;
  progress_percent: number;
} {
  const safePoints = Math.max(0, Math.round(Number(points) || 0));
  let currentIdx = 0;
  for (let i = 0; i < CLIENT_BADGE_TIERS.length; i += 1) {
    if (safePoints >= CLIENT_BADGE_TIERS[i].min) currentIdx = i;
  }
  const currentTier = CLIENT_BADGE_TIERS[currentIdx];
  const nextTier = CLIENT_BADGE_TIERS[currentIdx + 1] ?? null;
  if (!nextTier) {
    return {
      badge_title: currentTier.title,
      next_badge_title: null,
      points_to_next_badge: 0,
      progress_percent: 100,
    };
  }
  const rawPercent = Math.round((safePoints / nextTier.min) * 100);
  const progress_percent =
    safePoints > 0 ? Math.max(1, Math.min(99, rawPercent)) : 0;
  return {
    badge_title: currentTier.title,
    next_badge_title: nextTier.title,
    points_to_next_badge: Math.max(0, nextTier.min - safePoints),
    progress_percent,
  };
}

export function computeClientGoalProgress(
  points: number,
  goalTarget = GOAL_POINTS_TARGET
): {
  goal_target: number;
  goal_progress_percent: number;
  points_to_goal: number;
  goal_reached: boolean;
} {
  const safePoints = Math.max(0, Math.round(Number(points) || 0));
  const safeTarget = Math.max(
    1,
    Math.round(Number(goalTarget) || GOAL_POINTS_TARGET)
  );
  const reached = safePoints >= safeTarget;
  const rawPercent = Math.round((safePoints / safeTarget) * 100);
  const percent = reached
    ? 100
    : safePoints > 0
    ? Math.max(1, Math.min(99, rawPercent))
    : 0;
  return {
    goal_target: safeTarget,
    goal_progress_percent: percent,
    points_to_goal: Math.max(0, safeTarget - safePoints),
    goal_reached: reached,
  };
}

/**
 * Ensures CSS progress bar fill is visibly non-empty whenever points > 0,
 * preventing 1-24 points out of 5000 from rendering as a 0%-width empty track.
 */
export function getVisualProgressPercent(points: number, target: number): number {
  const safePoints = Math.max(0, Number(points) || 0);
  const safeTarget = Math.max(1, Number(target) || GOAL_POINTS_TARGET);
  if (safePoints <= 0) return 0;
  if (safePoints >= safeTarget) return 100;
  const exact = (safePoints / safeTarget) * 100;
  return Math.max(4, Math.min(100, Number(exact.toFixed(2))));
}

export function reconcileGamificationSummary(
  summary: GamificationSummary
): GamificationSummary {
  const safePoints = Math.max(0, Math.round(Number(summary.points) || 0));
  const goalTarget = Math.max(
    1,
    Number(summary.goal_target) || GOAL_POINTS_TARGET
  );
  const badge = computeClientBadgeProgress(safePoints);
  const goal = computeClientGoalProgress(safePoints, goalTarget);

  return {
    ...summary,
    points: safePoints,
    badge_title: badge.badge_title,
    next_badge_title: badge.next_badge_title,
    points_to_next_badge: badge.points_to_next_badge,
    progress_percent: badge.progress_percent,
    goal_target: goal.goal_target,
    goal_progress_percent: goal.goal_progress_percent,
    points_to_goal: goal.points_to_goal,
    goal_reached: goal.goal_reached,
  };
}

export function getGamificationStorageKey(userId: string): string {
  return `zad_gamification_${userId}`;
}

export function loadSavedGamificationSnapshot(
  userId: string
): GamificationSummary | null {
  try {
    const raw = localStorage.getItem(getGamificationStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GamificationSummary;
    if (!parsed || typeof parsed.points !== 'number') return null;
    return reconcileGamificationSummary(parsed);
  } catch {
    return null;
  }
}

export function saveGamificationSnapshot(
  userId: string,
  summary: GamificationSummary
): void {
  try {
    localStorage.setItem(
      getGamificationStorageKey(userId),
      JSON.stringify(reconcileGamificationSummary(summary))
    );
  } catch {
    // Ignore storage quota errors
  }
}
