import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  HelpCircle,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  Target,
  Trophy,
  XCircle,
} from 'lucide-react';
import type {
  ClientDailyQuizState,
  GamificationSummary,
  QuizAnswerResponse,
} from '../../types';
import {
  loadOfflineQuizPack,
  saveOfflineDailyQuiz,
} from '../../utils/offlineDb';
import {
  applyOptimisticOfflinePoints,
  enqueueOfflineMutation,
} from '../../utils/offlineSync';
import {
  loadSavedQuizNavigation,
  saveQuizNavigation,
  saveQuizSnapshot,
} from '../../utils/quizStorage';
import {
  getVisualProgressPercent,
  reconcileGamificationSummary,
} from '../../utils/gamificationHelpers';

interface QuizSectionProps {
  userId: string;
  daily: ClientDailyQuizState | null;
  loading: boolean;
  summary: GamificationSummary | null;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onRefreshDaily: () => Promise<void>;
  onUpdateQuizState: (
    nextDaily: ClientDailyQuizState,
    nextSummary: GamificationSummary
  ) => void;
  onNotifyToast: (msg: string) => void;
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function toAr(n: number): string {
  return String(n).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د'];

export const QuizSection: React.FC<QuizSectionProps> = ({
  userId,
  daily,
  loading,
  summary,
  getAuthHeaders,
  onRefreshDaily,
  onUpdateQuizState,
  onNotifyToast,
}) => {
  const initialNav = useMemo(() => {
    if (!daily) return null;
    return loadSavedQuizNavigation(userId, daily.dayDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, daily?.dayDate]);

  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(() => {
    if (!daily || daily.questions.length === 0) return null;
    if (
      initialNav?.activeQuestionId &&
      daily.questions.some((q) => q.id === initialNav.activeQuestionId)
    ) {
      return initialNav.activeQuestionId;
    }
    return (
      daily.questions.find((q) => !q.answered)?.id ??
      daily.questions[0]?.id ??
      null
    );
  });
  const [lastSyncedDay, setLastSyncedDay] = useState<string | null>(
    () => daily?.dayDate ?? null
  );
  const [pendingOptionById, setPendingOptionById] = useState<
    Record<string, 0 | 1 | 2 | 3>
  >({});
  const [errorById, setErrorById] = useState<
    Record<string, { message: string; selectedIndex: 0 | 1 | 2 | 3 }>
  >({});
  const [reviewMode, setReviewMode] = useState(
    () => Boolean(initialNav?.reviewMode)
  );
  const [awaitingCompletionSummary, setAwaitingCompletionSummary] = useState(
    () => Boolean(initialNav?.awaitingCompletionSummary)
  );

  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollToFeedbackRef = useRef<string | null>(null);
  const activeQuestionIdRef = useRef<string | null>(activeQuestionId);
  activeQuestionIdRef.current = activeQuestionId;
  const mountedRef = useRef(true);
  const requestCounterRef = useRef(0);
  const inFlightRef = useRef<
    Map<
      string,
      {
        requestId: number;
        controller: AbortController;
        timerId: number | null;
        timedOut: boolean;
      }
    >
  >(new Map());

  const abortPendingForQuestion = (questionId: string | null | undefined) => {
    if (!questionId) return;
    const entry = inFlightRef.current.get(questionId);
    if (entry) {
      if (entry.timerId !== null) {
        window.clearTimeout(entry.timerId);
      }
      inFlightRef.current.delete(questionId);
      try {
        entry.controller.abort();
      } catch {
        // Ignore abort errors
      }
    }
    setPendingOptionById((prev) => {
      if (!(questionId in prev)) return prev;
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  };

  useEffect(() => {
    mountedRef.current = true;
    const inFlightMap = inFlightRef.current;
    return () => {
      mountedRef.current = false;
      for (const entry of inFlightMap.values()) {
        if (entry.timerId !== null) {
          window.clearTimeout(entry.timerId);
        }
        try {
          entry.controller.abort();
        } catch {
          // Ignore abort errors
        }
      }
      inFlightMap.clear();
    };
  }, []);

  // Sync only when day changes, userId changes, or activeQuestionId is missing/invalid
  useEffect(() => {
    if (!daily) return;
    const dayChanged = lastSyncedDay !== daily.dayDate;
    const stillExists =
      activeQuestionId !== null &&
      daily.questions.some((q) => q.id === activeQuestionId);

    if (dayChanged || !stillExists) {
      const savedNav = loadSavedQuizNavigation(userId, daily.dayDate);
      setLastSyncedDay(daily.dayDate);
      if (dayChanged) {
        for (const qid of Array.from(inFlightRef.current.keys())) {
          abortPendingForQuestion(qid);
        }
        setReviewMode(Boolean(savedNav?.reviewMode));
        setAwaitingCompletionSummary(Boolean(savedNav?.awaitingCompletionSummary));
        setErrorById({});
      }
      if (
        savedNav?.activeQuestionId &&
        daily.questions.some((q) => q.id === savedNav.activeQuestionId)
      ) {
        setActiveQuestionId(savedNav.activeQuestionId);
        return;
      }
      const firstUnanswered = daily.questions.find((q) => !q.answered);
      if (firstUnanswered) {
        setActiveQuestionId(firstUnanswered.id);
      } else {
        setActiveQuestionId(daily.questions[0]?.id ?? null);
      }
    }
  }, [userId, daily, activeQuestionId, lastSyncedDay]);

  // Persist current question & view state continuously across tab switches and reloads
  useEffect(() => {
    if (!daily || lastSyncedDay !== daily.dayDate) return;
    saveQuizNavigation(userId, daily.dayDate, {
      activeQuestionId,
      reviewMode,
      awaitingCompletionSummary,
    });
  }, [
    userId,
    daily,
    lastSyncedDay,
    activeQuestionId,
    reviewMode,
    awaitingCompletionSummary,
  ]);

  const activeIndex = useMemo(() => {
    if (!daily || daily.questions.length === 0) return 0;
    if (activeQuestionId) {
      const idx = daily.questions.findIndex((q) => q.id === activeQuestionId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [daily, activeQuestionId]);

  const currentQuestion = useMemo(() => {
    if (!daily || daily.questions.length === 0) return null;
    return daily.questions[activeIndex] ?? daily.questions[0];
  }, [daily, activeIndex]);

  useEffect(() => {
    if (
      !currentQuestion ||
      !currentQuestion.answered ||
      pendingScrollToFeedbackRef.current !== currentQuestion.id
    ) {
      return;
    }
    pendingScrollToFeedbackRef.current = null;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const el = feedbackRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const headerClearance = 76;
        const bottomNavClearance = 92;
        const availableHeight =
          window.innerHeight - headerClearance - bottomNavClearance;
        const topTarget = window.scrollY + rect.top - headerClearance;
        const bottomTarget =
          window.scrollY + rect.bottom + bottomNavClearance - window.innerHeight;

        let targetY = topTarget;
        if (rect.height <= availableHeight) {
          // Frame grading + explanation + Next button cleanly inside viewport
          targetY = Math.round((bottomTarget + topTarget) / 2);
          targetY = Math.max(bottomTarget, Math.min(topTarget, targetY));
        } else {
          // Keep Next button & lower explanation visible if block exceeds viewport height
          targetY = Math.max(topTarget, bottomTarget);
        }
        window.scrollTo({
          top: Math.max(0, targetY),
          behavior: 'smooth',
        });
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [currentQuestion]);

  if (loading && !daily) {
    return (
      <div className="rounded-[22px] border border-[#223029] bg-[#101613] p-8 flex flex-col items-center justify-center gap-3 text-center">
        <LoaderCircle size={24} className="animate-spin text-[#55c69a]" />
        <p className="text-[13px] font-semibold text-[#d7e2db]">
          جاري تجهيز تحدي اليوم من بنك الأسئلة...
        </p>
      </div>
    );
  }

  if (!daily) {
    return (
      <div className="rounded-[22px] border border-[#223029] bg-[#101613] p-6 text-center space-y-3">
        <HelpCircle size={28} className="text-[#c9ad72] mx-auto" />
        <b className="block text-[14px] text-[#f1f2ec]">
          تعذر تحميل تحدي «اختبر دينك»
        </b>
        <button
          type="button"
          onClick={() => void onRefreshDaily()}
          className="min-h-[42px] px-5 rounded-[12px] bg-[#1b3c2d] border border-[#32664b] text-[#a5e1bd] text-[12px] font-bold inline-flex items-center gap-2"
        >
          <RotateCcw size={15} />
          <span>إعادة المحاولة</span>
        </button>
      </div>
    );
  }

  const reconciledSummary = summary ? reconcileGamificationSummary(summary) : null;
  const totalPoints = reconciledSummary?.points ?? 0;
  const goalTarget = reconciledSummary?.goal_target ?? 5000;
  const goalPercent =
    reconciledSummary?.goal_progress_percent ??
    (totalPoints > 0 ? Math.max(1, Math.min(99, Math.round((totalPoints / goalTarget) * 100))) : 0);
  const goalBarWidth = getVisualProgressPercent(totalPoints, goalTarget);
  const pointsToGoal =
    reconciledSummary?.points_to_goal ?? Math.max(0, goalTarget - totalPoints);
  const goalReached = reconciledSummary?.goal_reached ?? totalPoints >= goalTarget;
  const dailyPercent =
    daily.dailyTarget > 0
      ? Math.round((daily.answeredCount / daily.dailyTarget) * 100)
      : 100;

  async function tryOfflineAnswer(
    submittedQuestionId: string,
    selectedIndex: 0 | 1 | 2 | 3,
    requestId?: number
  ): Promise<boolean> {
    if (!daily) return false;
    const pack = await loadOfflineQuizPack(userId, daily.dayDate);
    if (!mountedRef.current) return false;
    if (requestId !== undefined) {
      const entry = inFlightRef.current.get(submittedQuestionId);
      if (!entry || entry.requestId !== requestId) return false;
    }
    if (activeQuestionIdRef.current !== submittedQuestionId) return false;

    const packItem = pack?.items?.[submittedQuestionId];
    if (!packItem) return false;

    const isCorrect = selectedIndex === packItem.correctIndex;
    const pointsAwarded = isCorrect ? 10 : 0;
    const nowIso = new Date().toISOString();

    const updatedQuestions = daily.questions.map((q) => {
      if (q.id !== submittedQuestionId) return q;
      return {
        ...q,
        answered: true,
        selectedIndex,
        isCorrect,
        pointsAwarded,
        answeredAt: nowIso,
        correctIndex: packItem.correctIndex,
        explanation: packItem.explanation,
        wrongOptionsNote: packItem.wrongOptionsNote,
        reference: packItem.reference,
      };
    });

    const answeredCount = updatedQuestions.filter((q) => q.answered).length;
    const correctCount = updatedQuestions.filter(
      (q) => q.answered && q.isCorrect
    ).length;
    const wrongCount = answeredCount - correctCount;
    const dailyTarget = updatedQuestions.length || daily.dailyTarget;
    const dailyCompleted = dailyTarget > 0 && answeredCount >= dailyTarget;
    const status: ClientDailyQuizState['status'] = dailyCompleted
      ? 'completed'
      : answeredCount > 0
      ? 'in_progress'
      : 'not_started';
    const firstUnansweredIdx = updatedQuestions.findIndex((q) => !q.answered);

    const nextDaily: ClientDailyQuizState = {
      ...daily,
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
          : Math.max(0, updatedQuestions.length - 1),
      completedAt: dailyCompleted ? daily.completedAt || nowIso : null,
      completionMessage: dailyCompleted
        ? 'أحسنت! أكملت تحدي اليوم، عُد غدًا لاكتشاف 25 سؤالًا جديدًا'
        : null,
      questions: updatedQuestions,
      stats: {
        ...daily.stats,
        totalAnsweredEver: (daily.stats?.totalAnsweredEver ?? 0) + 1,
        totalCorrectEver:
          (daily.stats?.totalCorrectEver ?? 0) + (isCorrect ? 1 : 0),
      },
    };

    const prevPoints = summary?.points ?? 0;
    const summaryGoalTarget = summary?.goal_target ?? 5000;
    const nextSummary = await applyOptimisticOfflinePoints(
      userId,
      pointsAwarded,
      isCorrect ? 'إجابة صحيحة في اختبر دينك' : 'مشاركة في اختبر دينك',
      'quiz_answer'
    );
    if (!mountedRef.current || activeQuestionIdRef.current !== submittedQuestionId) {
      return false;
    }
    const goalJustReached =
      prevPoints < summaryGoalTarget && nextSummary.points >= summaryGoalTarget;

    await saveOfflineDailyQuiz(userId, nextDaily);
    saveQuizSnapshot(userId, nextDaily);

    await enqueueOfflineMutation({
      dedupeKey: `quiz_ans:${userId}:${submittedQuestionId}`,
      userId,
      type: 'quiz_answer',
      payload: {
        questionId: submittedQuestionId,
        selectedIndex,
        dayDate: daily.dayDate,
      },
    });

    pendingScrollToFeedbackRef.current = submittedQuestionId;
    if (dailyCompleted && !reviewMode) {
      setAwaitingCompletionSummary(true);
    }

    onUpdateQuizState(nextDaily, nextSummary);
    if (goalJustReached) {
      onNotifyToast('مبارك! بلغت هدف ٥٠٠٠ نقطة في زاد المسلم!');
    } else if (isCorrect && pointsAwarded > 0) {
      onNotifyToast(`إجابة صحيحة! +${toAr(pointsAwarded)} نقاط (محفوظة محلياً)`);
    } else {
      onNotifyToast('تم تسجيل الإجابة محلياً وستتم المزامنة عند عودة الاتصال.');
    }
    return true;
  }

  async function handleSelectOption(selectedIndex: 0 | 1 | 2 | 3) {
    if (!currentQuestion || currentQuestion.answered) return;
    const submittedQuestionId = currentQuestion.id;
    if (inFlightRef.current.has(submittedQuestionId)) return;

    const controller = new AbortController();
    const requestId = ++requestCounterRef.current;
    const entry = {
      requestId,
      controller,
      timerId: null as number | null,
      timedOut: false,
    };
    entry.timerId = window.setTimeout(() => {
      entry.timedOut = true;
      try {
        controller.abort();
      } catch {
        // Ignore abort errors
      }
    }, 12_000);
    inFlightRef.current.set(submittedQuestionId, entry);

    setPendingOptionById((prev) => ({
      ...prev,
      [submittedQuestionId]: selectedIndex,
    }));
    setErrorById((prev) => {
      if (!(submittedQuestionId in prev)) return prev;
      const next = { ...prev };
      delete next[submittedQuestionId];
      return next;
    });

    const isStillCurrent = () =>
      mountedRef.current &&
      inFlightRef.current.get(submittedQuestionId)?.requestId === requestId &&
      activeQuestionIdRef.current === submittedQuestionId;

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const handled = await tryOfflineAnswer(
          submittedQuestionId,
          selectedIndex,
          requestId
        );
        if (!handled && isStillCurrent()) {
          const msg =
            'أنت بدون اتصال ولم تُحفظ حزمة التصحيح المحلية لهذا السؤال بعد.';
          setErrorById((prev) => ({
            ...prev,
            [submittedQuestionId]: { message: msg, selectedIndex },
          }));
          onNotifyToast(msg);
        }
        return;
      }

      const headers = await getAuthHeaders();
      if (!isStillCurrent()) return;

      const res = await fetch('/api/quiz/answer', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          questionId: submittedQuestionId,
          selectedIndex,
        }),
      });
      if (!isStillCurrent()) return;

      if (res.status >= 500) {
        const handled = await tryOfflineAnswer(
          submittedQuestionId,
          selectedIndex,
          requestId
        );
        if (handled) return;
      }
      const data = (await res.json().catch(() => ({}))) as
        | QuizAnswerResponse
        | { error?: string };

      if (!isStillCurrent()) return;

      if (!res.ok || !('ok' in data) || !data.ok) {
        const msg = ('error' in data && data.error) || 'تعذر تصحيح الإجابة، حاول مرة أخرى.';
        setErrorById((prev) => ({
          ...prev,
          [submittedQuestionId]: { message: msg, selectedIndex },
        }));
        onNotifyToast(msg);
        return;
      }

      // Apply grading strictly for the active question without ever hijacking other questions
      pendingScrollToFeedbackRef.current = submittedQuestionId;
      if (data.dailyCompleted && !reviewMode) {
        setAwaitingCompletionSummary(true);
      }

      onUpdateQuizState(data.daily, data.summary);
      if (data.goalJustReached) {
        onNotifyToast('مبارك! بلغت هدف ٥٠٠٠ نقطة في زاد المسلم!');
      } else if (data.isCorrect && data.pointsAwarded > 0) {
        onNotifyToast(`إجابة صحيحة! +${toAr(data.pointsAwarded)} نقاط`);
      }
    } catch {
      const currentEntry = inFlightRef.current.get(submittedQuestionId);
      const userLeftQuestion =
        !mountedRef.current ||
        !currentEntry ||
        currentEntry.requestId !== requestId ||
        activeQuestionIdRef.current !== submittedQuestionId ||
        (controller.signal.aborted && !currentEntry.timedOut);

      if (userLeftQuestion) return;

      const handled = await tryOfflineAnswer(
        submittedQuestionId,
        selectedIndex,
        requestId
      );
      if (!handled && isStillCurrent()) {
        const msg = currentEntry.timedOut
          ? 'استغرق تصحيح السؤال وقتاً أطول من المعتاد. اضغط «إعادة المحاولة».'
          : 'تعذر الاتصال بالخادم، يرجى الضغط على «إعادة المحاولة».';
        setErrorById((prev) => ({
          ...prev,
          [submittedQuestionId]: { message: msg, selectedIndex },
        }));
        onNotifyToast(msg);
      }
    } finally {
      if (entry.timerId !== null) {
        window.clearTimeout(entry.timerId);
      }
      const latest = inFlightRef.current.get(submittedQuestionId);
      if (latest && latest.requestId === requestId) {
        inFlightRef.current.delete(submittedQuestionId);
      }
      if (mountedRef.current) {
        setPendingOptionById((prev) => {
          if (prev[submittedQuestionId] === undefined) return prev;
          if (latest && latest.requestId !== requestId) return prev;
          const next = { ...prev };
          delete next[submittedQuestionId];
          return next;
        });
      }
    }
  }

  function navigateToQuestion(nextQuestionId: string | null) {
    if (currentQuestion?.id && currentQuestion.id !== nextQuestionId) {
      abortPendingForQuestion(currentQuestion.id);
    }
    activeQuestionIdRef.current = nextQuestionId;
    setActiveQuestionId(nextQuestionId);
  }

  function handleNextQuestion() {
    if (!daily) return;
    if (currentQuestion?.id) {
      abortPendingForQuestion(currentQuestion.id);
    }

    if (daily.status === 'completed' && awaitingCompletionSummary) {
      setAwaitingCompletionSummary(false);
      setReviewMode(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (daily.status === 'completed' && !reviewMode) return;

    if (activeIndex + 1 < daily.questions.length) {
      const nextQ = daily.questions[activeIndex + 1];
      if (nextQ) navigateToQuestion(nextQ.id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const nextUnanswered = daily.questions.find((q) => !q.answered);
    if (nextUnanswered) {
      navigateToQuestion(nextUnanswered.id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setReviewMode(false);
      setAwaitingCompletionSummary(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  return (
    <section className="space-y-4">
      {/* الترويسة وحالة التحدي اليومي + هدف 5000 نقطة */}
      <div className="rounded-[22px] border border-[#2d4a3b] bg-gradient-to-b from-[#13221a] via-[#0f1713] to-[#0c110f] p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-[#55c69a]">
              تحدي يومي متجدد · {daily.dayDate}
            </span>
            <h1 className="text-[20px] font-bold text-[#f1f2ec] mt-0.5">
              اختبر دينك
            </h1>
          </div>

          <div className="text-left shrink-0 rounded-[14px] border border-[#4a3e23] bg-[#1b170e] px-3 py-1.5">
            <span className="block text-[10px] text-[#c9ad72]">رصيدك</span>
            <b className="text-[16px] font-extrabold text-[#f0d89d] tabular-nums">
              {toAr(totalPoints)} <small className="text-[10px] font-normal">نقطة</small>
            </b>
          </div>
        </div>

        {/* شريط التقدم اليومي (X / 25) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#c8d4cc] font-semibold">
              تقدم اليوم: {toAr(daily.answeredCount)} / {toAr(daily.dailyTarget)} سؤال
            </span>
            <span className="text-[#55c69a] font-bold tabular-nums">
              صحيح اليوم: {toAr(daily.correctCount)} · +{toAr(daily.todayPointsEarned)} نقطة
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[#090d0b] border border-[#223029] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-l from-[#3ca77a] to-[#55c69a] transition-all duration-300"
              style={{ width: `${dailyPercent}%` }}
            />
          </div>
        </div>

        {/* شريط التقدم نحو هدف 5000 نقطة */}
        <div className="rounded-[14px] border border-[#28332c] bg-[#0a0f0d] p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 text-[#e6d19a] font-semibold">
              <Target size={14} className="text-[#c9ad72] shrink-0" />
              <span>هدف ٥٠٠٠ نقطة</span>
            </div>
            <span className="text-[#c9ad72] font-bold tabular-nums">
              {toAr(totalPoints)} / {toAr(goalTarget)} ({toAr(goalPercent)}%)
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#060908] border border-[#252c22] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-l from-[#c9ad72] to-[#e9cc84] transition-all duration-500"
              style={{ width: `${goalBarWidth}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-[#90a096]">
            {goalReached ? (
              <span className="text-[#f0d89d] font-semibold">
                ما شاء الله! حققت هدف ٥٠٠٠ نقطة، ويستمر رصيدك في الزيادة مع كل إجابة صحيحة.
              </span>
            ) : (
              <span>متبقي {toAr(pointsToGoal)} نقطة لتحقيق الهدف الكبير</span>
            )}
          </div>
        </div>

        {goalReached && (
          <div className="rounded-[14px] border border-[#6e5a2b] bg-gradient-to-l from-[#2b2211] to-[#19160e] px-3.5 py-2.5 flex items-center gap-2.5 text-[#f3dc9f]">
            <Trophy size={18} className="text-[#e7c46d] shrink-0" />
            <div className="text-[11px] leading-[1.6]">
              <b className="block text-[12px]">إنجاز عظيم — تجاوزت ٥٠٠٠ نقطة!</b>
              <span>زادك الله علماً ونفعاً، وبارك في همتك.</span>
            </div>
          </div>
        )}
      </div>

      {/* شاشة إتمام تحدي اليوم (25 / 25) */}
      {daily.status === 'completed' && !reviewMode && !awaitingCompletionSummary ? (
        <div className="rounded-[22px] border border-[#3e6b53] bg-gradient-to-b from-[#13261d] to-[#0c120f] p-6 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-[20px] bg-[#1b3d2d] border border-[#448062] text-[#f0d89d] grid place-items-center shadow-[0_12px_30px_rgba(36,118,86,0.3)]">
            <Trophy size={30} />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-[18px] font-bold text-[#f1f2ec]">
              {daily.completionMessage ||
                'أحسنت! أكملت تحدي اليوم، عُد غدًا لاكتشاف 25 سؤالًا جديدًا'}
            </h2>
            <p className="text-[12px] text-[#a6b8ad] leading-[1.75]">
              تم فتح أسئلة اليوم فقط بتوقيت القاهرة، وتتجدد الأسئلة الجديدة تلقائياً عند منتصف الليل.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-[14px] border border-[#23382d] bg-[#0c1410] p-3">
              <b className="block text-[18px] font-extrabold text-[#55c69a] tabular-nums">
                {toAr(daily.correctCount)}
              </b>
              <small className="text-[10px] text-[#90a096]">إجابة صحيحة</small>
            </div>
            <div className="rounded-[14px] border border-[#23382d] bg-[#0c1410] p-3">
              <b className="block text-[18px] font-extrabold text-[#e08989] tabular-nums">
                {toAr(daily.wrongCount)}
              </b>
              <small className="text-[10px] text-[#90a096]">إجابة خاطئة</small>
            </div>
            <div className="rounded-[14px] border border-[#3d351f] bg-[#14120c] p-3">
              <b className="block text-[18px] font-extrabold text-[#f0d89d] tabular-nums">
                +{toAr(daily.todayPointsEarned)}
              </b>
              <small className="text-[10px] text-[#b4a682]">نقاط اليوم</small>
            </div>
          </div>

          {summary?.last_achievement_label && (
            <div className="rounded-[13px] border border-[#273a30] bg-[#0b110e] px-3.5 py-2.5 flex items-center justify-center gap-2 text-[11px] text-[#cbe2d4]">
              <Award size={15} className="text-[#c9ad72] shrink-0" />
              <span>آخر إنجاز: {summary.last_achievement_label}</span>
            </div>
          )}

          {daily.questions.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAwaitingCompletionSummary(false);
                navigateToQuestion(daily.questions[0]?.id ?? null);
                setReviewMode(true);
              }}
              className="w-full min-h-[46px] rounded-[13px] border border-[#32664b] bg-[#162f23] text-[#a5e1bd] text-[12px] font-bold flex items-center justify-center gap-2"
            >
              <BookOpen size={16} />
              <span>مراجعة أسئلة اليوم وإجاباتها وتفسيراتها</span>
            </button>
          )}
        </div>
      ) : daily.questions.length === 0 ? (
        <div className="rounded-[22px] border border-[#283c31] bg-[#101613] p-6 text-center space-y-3">
          <Sparkles size={28} className="text-[#c9ad72] mx-auto" />
          <h2 className="text-[16px] font-bold text-[#f1f2ec]">
            ما شاء الله! أتممت جميع الأسئلة المتاحة حالياً في البنك
          </h2>
          <p className="text-[12px] text-[#9eb0a5] leading-[1.75]">
            أجبت على {toAr(daily.stats.totalAnsweredEver)} سؤال من أصل{' '}
            {toAr(daily.stats.totalBankActive)} سؤال مفعل. يمكنك متابعة الأخبار والتحديثات عند إضافة الإدارة أسئلة جديدة.
          </p>
        </div>
      ) : currentQuestion ? (
        <div className="space-y-3.5">
          {/* شريط التنقل السريع بين أسئلة اليوم الـ 25 */}
          <div className="rounded-[16px] border border-[#1f2b24] bg-[#0d1210] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={activeIndex <= 0}
                onClick={() => {
                  const prevQ = daily.questions[Math.max(0, activeIndex - 1)];
                  if (prevQ) navigateToQuestion(prevQ.id);
                }}
                className="min-h-[36px] px-2.5 rounded-[10px] border border-[#24322b] bg-[#121915] text-[#c7d3cb] text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
              >
                <ChevronRight size={14} />
                <span>السابق</span>
              </button>

              <div className="flex items-center gap-2 text-[11px] font-bold text-[#e5ebe7] tabular-nums">
                <span>
                  سؤال {toAr(activeIndex + 1)} من {toAr(daily.questions.length)}
                </span>
                {(reviewMode || awaitingCompletionSummary) && (
                  <button
                    type="button"
                    onClick={() => {
                      abortPendingForQuestion(currentQuestion.id);
                      setAwaitingCompletionSummary(false);
                      setReviewMode(false);
                    }}
                    className="px-2 py-0.5 rounded-[7px] bg-[#2a2315] border border-[#564726] text-[#f0d89d] text-[10px]"
                  >
                    ملخص اليوم
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={activeIndex >= daily.questions.length - 1}
                onClick={() => {
                  const nextQ =
                    daily.questions[
                      Math.min(daily.questions.length - 1, activeIndex + 1)
                    ];
                  if (nextQ) navigateToQuestion(nextQ.id);
                }}
                className="min-h-[36px] px-2.5 rounded-[10px] border border-[#24322b] bg-[#121915] text-[#c7d3cb] text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
              >
                <span>التالي</span>
                <ChevronLeft size={14} />
              </button>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
              {daily.questions.map((qItem, idx) => {
                const isCurrent = qItem.id === currentQuestion.id;
                let pillStyle =
                  'border-[#1f2c25] bg-[#0a0f0d] text-[#7c8a81]';
                if (qItem.answered) {
                  pillStyle = qItem.isCorrect
                    ? 'border-[#336b4f] bg-[#142d21] text-[#83d2a7]'
                    : 'border-[#6b3438] bg-[#251315] text-[#e8a3a5]';
                }
                if (isCurrent) {
                  pillStyle += ' ring-1 ring-[#c9ad72] border-[#c9ad72] text-[#f4ead5]';
                }
                return (
                  <button
                    key={qItem.id}
                    type="button"
                    onClick={() => navigateToQuestion(qItem.id)}
                    className={`min-w-[28px] h-7 px-1.5 rounded-[8px] border text-[10px] font-bold tabular-nums shrink-0 transition-colors ${pillStyle}`}
                  >
                    {toAr(idx + 1)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* بطاقة السؤال والاختيارات */}
          <div className="rounded-[22px] border border-[#23332b] bg-[#101613] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-[8px] border border-[#2c4f3e] bg-[#14271e] text-[#83d2a7] text-[11px] font-semibold">
                {currentQuestion.category}
              </span>
              <span className="px-2.5 py-1 rounded-[8px] border border-[#3e3622] bg-[#1b180f] text-[#d9bd7c] text-[10px] font-semibold">
                المستوى: {currentQuestion.difficulty}
              </span>
            </div>

            <h2 className="text-[16px] sm:text-[17px] font-bold text-[#f4f6f1] leading-[1.75]">
              {currentQuestion.question}
            </h2>

            {(() => {
              const currentPendingOpt = pendingOptionById[currentQuestion.id];
              const isCurrentSubmitting = currentPendingOpt !== undefined;
              const currentError = errorById[currentQuestion.id];
              return (
                <>
                  <div className="space-y-2.5">
                    {currentQuestion.options.map((optText, idx) => {
                      const optionIdx = idx as 0 | 1 | 2 | 3;
                      const isAnswered = currentQuestion.answered;
                      const isCorrectOption =
                        isAnswered && currentQuestion.correctIndex === optionIdx;
                      const isSelectedWrong =
                        isAnswered &&
                        currentQuestion.selectedIndex === optionIdx &&
                        !isCorrectOption;

                      let btnStyle =
                        'border-[#23322a] bg-[#0b100e] text-[#e7ede8] hover:border-[#3c6f56] hover:bg-[#111c16]';
                      if (isCorrectOption) {
                        btnStyle =
                          'border-[#48a87b] bg-[#153124] text-[#dff6e9] shadow-[0_0_0_1px_rgba(85,198,154,0.28)]';
                      } else if (isSelectedWrong) {
                        btnStyle = 'border-[#a5454b] bg-[#251315] text-[#f4c6c8]';
                      } else if (isAnswered) {
                        btnStyle = 'border-[#1b241f] bg-[#090d0b] text-[#7c8a81] opacity-80';
                      }

                      return (
                        <button
                          key={optionIdx}
                          type="button"
                          disabled={isAnswered || isCurrentSubmitting}
                          onClick={() => void handleSelectOption(optionIdx)}
                          className={`w-full min-h-[52px] rounded-[14px] border px-3.5 py-3 text-right flex items-center justify-between gap-3 transition-all ${btnStyle}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-[9px] text-[12px] font-bold grid place-items-center shrink-0 border ${
                                isCorrectOption
                                  ? 'bg-[#247656] border-[#55c69a] text-white'
                                  : isSelectedWrong
                                  ? 'bg-[#7d2e33] border-[#c45b61] text-white'
                                  : 'bg-[#141c18] border-[#26352d] text-[#c9ad72]'
                              }`}
                            >
                              {OPTION_LETTERS[optionIdx]}
                            </span>
                            <span className="text-[13px] font-medium leading-[1.6]">
                              {optText}
                            </span>
                          </div>

                          {currentPendingOpt === optionIdx && !isAnswered && (
                            <LoaderCircle
                              size={16}
                              className="animate-spin text-[#55c69a] shrink-0"
                            />
                          )}
                          {isCorrectOption && (
                            <CheckCircle2 size={18} className="text-[#55c69a] shrink-0" />
                          )}
                          {isSelectedWrong && (
                            <XCircle size={18} className="text-[#e07a7a] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {currentError && !currentQuestion.answered && (
                    <div className="rounded-[12px] border border-[#633034] bg-[#221214] px-3 py-2.5 flex items-center justify-between gap-3 text-[11px] text-[#f3c6c8]">
                      <span className="leading-[1.6]">{currentError.message}</span>
                      <button
                        type="button"
                        disabled={isCurrentSubmitting}
                        onClick={() => void handleSelectOption(currentError.selectedIndex)}
                        className="shrink-0 min-h-[34px] px-3 rounded-[9px] bg-[#3b1c20] border border-[#7d3b42] text-[#fde2e3] font-bold inline-flex items-center gap-1.5 hover:bg-[#4a2227] disabled:opacity-50"
                      >
                        <RotateCcw size={13} />
                        <span>إعادة المحاولة</span>
                      </button>
                    </div>
                  )}
                </>
              );
            })()}

            {/* التقييم الفوري + التفسير + سبب خطأ باقي الاختيارات + المرجع */}
            {currentQuestion.answered && (
              <div
                ref={feedbackRef}
                className="pt-2 space-y-3 border-t border-[#1e2a23]"
              >
                <div
                  className={`rounded-[15px] border p-3.5 flex items-center justify-between gap-3 ${
                    currentQuestion.isCorrect
                      ? 'border-[#336e51] bg-[#12281d] text-[#c6f3da]'
                      : 'border-[#633034] bg-[#221214] text-[#f3c6c8]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {currentQuestion.isCorrect ? (
                      <CheckCircle2 size={20} className="text-[#55c69a] shrink-0" />
                    ) : (
                      <XCircle size={20} className="text-[#e07a7a] shrink-0" />
                    )}
                    <div>
                      <b className="block text-[14px] font-bold">
                        {currentQuestion.isCorrect
                          ? 'إجابة صحيحة، أحسنت!'
                          : 'إجابة غير صحيحة'}
                      </b>
                      <small className="block text-[11px] opacity-90 mt-0.5">
                        {currentQuestion.isCorrect
                          ? 'أُضيفت +١٠ نقاط إلى رصيدك بنجاح.'
                          : `الإجابة الصحيحة هي: ${
                              currentQuestion.options[currentQuestion.correctIndex ?? 0]
                            }`}
                      </small>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-[9px] text-[11px] font-extrabold tabular-nums ${
                      currentQuestion.isCorrect
                        ? 'bg-[#1c4431] text-[#f0d89d]'
                        : 'bg-[#2f181a] text-[#e7a6a8]'
                    }`}
                  >
                    {currentQuestion.isCorrect ? '+١٠ نقاط' : '٠ نقاط'}
                  </span>
                </div>

                <div className="rounded-[15px] border border-[#223229] bg-[#0b100e] p-3.5 space-y-2.5 text-[12px] leading-[1.8]">
                  <div>
                    <b className="block text-[#83d2a7] text-[11px] mb-0.5">
                      التفسير والفائدة العلمية:
                    </b>
                    <p className="text-[#dde5df]">{currentQuestion.explanation}</p>
                  </div>

                  {currentQuestion.wrongOptionsNote && (
                    <div className="pt-2 border-t border-[#1b2620]">
                      <b className="block text-[#c9ad72] text-[11px] mb-0.5">
                        توضيح الاختيارات الأخرى:
                      </b>
                      <p className="text-[#b8c6bd]">
                        {currentQuestion.wrongOptionsNote}
                      </p>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#1b2620] flex items-center gap-2 text-[11px] text-[#9eb4a6]">
                    <BookOpen size={14} className="text-[#c9ad72] shrink-0" />
                    <span>
                      <strong className="text-[#e3d2a4]">المرجع:</strong>{' '}
                      {currentQuestion.reference}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleNextQuestion}
                  className="w-full min-h-[48px] rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(29,118,88,0.28)]"
                >
                  <span>
                    {daily.status === 'completed' && (awaitingCompletionSummary || !reviewMode)
                      ? 'عرض نتيجة تحدي اليوم'
                      : activeIndex + 1 < daily.questions.length
                      ? 'السؤال التالي'
                      : 'إنهاء وعرض الملخص'}
                  </span>
                  <ChevronLeft size={17} />
                </button>
              </div>
            )}
          </div>

          {/* ملاحظة تجديد الأسئلة */}
          <div className="rounded-[14px] border border-[#1d2722] bg-[#0c110f] px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-[#85958b]">
            <Clock size={14} className="text-[#c9ad72] shrink-0" />
            <span>
              تُفتح ٢٥ سؤالاً جديدة كل يوم عند منتصف الليل بتوقيت القاهرة، ولا تتكرر الأسئلة التي أجبت عنها سابقاً.
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
};
