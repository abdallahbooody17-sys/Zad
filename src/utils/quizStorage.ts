import type { ClientDailyQuizState, ClientQuizQuestion } from '../types';

export interface QuizNavigationState {
  activeQuestionId: string | null;
  reviewMode: boolean;
  awaitingCompletionSummary: boolean;
}

interface StoredDailyQuizSnapshot {
  version: 1;
  userId: string;
  dayDate: string;
  daily: ClientDailyQuizState;
  nav: QuizNavigationState;
  savedAt: string;
}

const STORAGE_PREFIX = 'zad_daily_quiz_v1_';

export function getClientCairoDateString(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    const cairoApprox = new Date(date.getTime() + 2 * 60 * 60 * 1000);
    return cairoApprox.toISOString().slice(0, 10);
  }
}

function getQuizSnapshotKey(userId: string, dayDate: string): string {
  return `${STORAGE_PREFIX}${userId}_${dayDate}`;
}

function getQuizNavKey(userId: string, dayDate: string): string {
  return `${STORAGE_PREFIX}nav_${userId}_${dayDate}`;
}

function pruneOldUserDays(userId: string, activeDayDate: string): void {
  try {
    const userPrefix = `${STORAGE_PREFIX}${userId}_`;
    const navPrefix = `${STORAGE_PREFIX}nav_${userId}_`;
    const activeSnapshotKey = getQuizSnapshotKey(userId, activeDayDate);
    const activeNavKey = getQuizNavKey(userId, activeDayDate);
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        (key.startsWith(userPrefix) && key !== activeSnapshotKey) ||
        (key.startsWith(navPrefix) && key !== activeNavKey)
      ) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

function isValidDailyQuizState(
  raw: unknown,
  expectedDayDate: string
): raw is ClientDailyQuizState {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<ClientDailyQuizState>;
  return (
    candidate.dayDate === expectedDayDate &&
    Array.isArray(candidate.questions) &&
    candidate.questions.length > 0 &&
    typeof candidate.answeredCount === 'number' &&
    typeof candidate.dailyTarget === 'number'
  );
}

export function loadSavedQuizSnapshot(
  userId: string,
  dayDate: string
): { daily: ClientDailyQuizState; nav: QuizNavigationState } | null {
  if (!userId || !dayDate) return null;
  try {
    const raw = localStorage.getItem(getQuizSnapshotKey(userId, dayDate));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDailyQuizSnapshot>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      parsed.userId !== userId ||
      !isValidDailyQuizState(parsed.daily, dayDate)
    ) {
      return null;
    }
    const nav = loadSavedQuizNavigation(userId, dayDate) || {
      activeQuestionId: parsed.nav?.activeQuestionId ?? null,
      reviewMode: Boolean(parsed.nav?.reviewMode),
      awaitingCompletionSummary: Boolean(parsed.nav?.awaitingCompletionSummary),
    };
    return {
      daily: parsed.daily,
      nav,
    };
  } catch {
    return null;
  }
}

export function saveQuizSnapshot(
  userId: string,
  daily: ClientDailyQuizState,
  navOverride?: QuizNavigationState
): void {
  if (!userId || !daily?.dayDate || daily.questions.length === 0) return;
  try {
    const existingNav = navOverride ||
      loadSavedQuizNavigation(userId, daily.dayDate) || {
        activeQuestionId: null,
        reviewMode: false,
        awaitingCompletionSummary: false,
      };
    const payload: StoredDailyQuizSnapshot = {
      version: 1,
      userId,
      dayDate: daily.dayDate,
      daily,
      nav: existingNav,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(
      getQuizSnapshotKey(userId, daily.dayDate),
      JSON.stringify(payload)
    );
    pruneOldUserDays(userId, daily.dayDate);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedQuizNavigation(
  userId: string,
  dayDate: string
): QuizNavigationState | null {
  if (!userId || !dayDate) return null;
  try {
    const raw = localStorage.getItem(getQuizNavKey(userId, dayDate));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuizNavigationState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      activeQuestionId:
        typeof parsed.activeQuestionId === 'string' && parsed.activeQuestionId
          ? parsed.activeQuestionId
          : null,
      reviewMode: Boolean(parsed.reviewMode),
      awaitingCompletionSummary: Boolean(parsed.awaitingCompletionSummary),
    };
  } catch {
    return null;
  }
}

export function saveQuizNavigation(
  userId: string,
  dayDate: string,
  nav: QuizNavigationState
): void {
  if (!userId || !dayDate) return;
  try {
    localStorage.setItem(getQuizNavKey(userId, dayDate), JSON.stringify(nav));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Guarantees monotonic stability for today's 25-question challenge:
 * - Never changes question IDs or order once locked for the current day.
 * - Never rolls back answered questions or answeredCount from a stale/fallback response.
 * - Switches cleanly only when dayDate changes to a new day.
 */
export function mergeDailyQuizStates(
  prev: ClientDailyQuizState | null,
  incoming: ClientDailyQuizState
): ClientDailyQuizState {
  if (!prev || prev.dayDate !== incoming.dayDate) {
    return incoming;
  }

  if (prev.questions.length > 0 && incoming.questions.length === 0) {
    return prev;
  }

  // Never downgrade from a higher answered count on the same day
  if (prev.answeredCount > incoming.answeredCount) {
    return prev;
  }

  // Keep the exact locked order of prev.questions once the day's set is established
  if (prev.questions.length > 0) {
    const incomingById = new Map(incoming.questions.map((q) => [q.id, q]));
    const prevIdsMatch = prev.questions.every((q) => incomingById.has(q.id));

    if (!prevIdsMatch) {
      // If source flipped unexpectedly or returned a different set while we already have
      // a valid locked set with equal/more progress, preserve our locked set!
      if (prev.answeredCount >= incoming.answeredCount) {
        return prev;
      }
      return incoming;
    }

    const mergedQuestions: ClientQuizQuestion[] = prev.questions.map((prevQ, idx) => {
      const incQ = incomingById.get(prevQ.id);
      if (!incQ) return prevQ;
      // Preserve answered state monotonically (answered true never reverts to false)
      if (prevQ.answered && !incQ.answered) {
        return { ...prevQ, order: idx + 1 };
      }
      return {
        ...incQ,
        order: idx + 1,
        // Never shuffle or mutate option order after quiz start
        options: prevQ.options,
      };
    });

    const answeredCount = mergedQuestions.filter((q) => q.answered).length;
    const correctCount = mergedQuestions.filter(
      (q) => q.answered && q.isCorrect
    ).length;
    const wrongCount = answeredCount - correctCount;
    const dailyTarget = mergedQuestions.length || incoming.dailyTarget;
    const status: ClientDailyQuizState['status'] =
      dailyTarget > 0 && answeredCount >= dailyTarget
        ? 'completed'
        : answeredCount > 0
        ? 'in_progress'
        : 'not_started';
    const firstUnansweredIdx = mergedQuestions.findIndex((q) => !q.answered);

    return {
      ...incoming,
      dailyTarget,
      status,
      statusArabic:
        status === 'completed'
          ? 'اكتمل تحدي اليوم'
          : status === 'in_progress'
          ? 'مستمر'
          : 'لم تبدأ',
      answeredCount,
      correctCount,
      wrongCount,
      todayPointsEarned: correctCount * 10,
      currentQuestionIndex:
        firstUnansweredIdx >= 0
          ? firstUnansweredIdx
          : Math.max(0, mergedQuestions.length - 1),
      questions: mergedQuestions,
    };
  }

  return incoming;
}
