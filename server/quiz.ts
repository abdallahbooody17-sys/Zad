import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALL_QUIZ_QUESTIONS,
  QUIZ_CATEGORIES,
  type QuizCategory,
  type QuizDifficulty,
} from './quizBank/index.ts';
import {
  awardQuizPoints,
  ensureUserGamification,
  getCairoDateString,
  QUIZ_CORRECT_POINTS,
  type GamificationStore,
  type StoredUserGamification,
} from './gamification.ts';

export const DAILY_QUIZ_TARGET = 25;
export const QUIZ_DAILY_COMPLETION_MESSAGE =
  'أحسنت! أكملت تحدي اليوم، عُد غدًا لاكتشاف 25 سؤالًا جديدًا';

const VALID_DIFFICULTIES: QuizDifficulty[] = ['سهل', 'متوسط', 'متقدم'];

export interface StoredQuizQuestion {
  id: string;
  seed_key: string | null;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  question: string;
  options: [string, string, string, string];
  correct_index: 0 | 1 | 2 | 3;
  explanation: string;
  wrong_options_note: string | null;
  reference: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoredQuizUserAnswer {
  id: string;
  user_id: string;
  question_id: string;
  day_date: string;
  selected_index: 0 | 1 | 2 | 3;
  is_correct: boolean;
  points_awarded: number;
  answered_at: string;
}

export interface StoredQuizDailyProgress {
  id: string;
  user_id: string;
  day_date: string;
  question_ids: string[];
  answered_count: number;
  correct_count: number;
  points_earned: number;
  status: 'not_started' | 'in_progress' | 'completed';
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuizStore {
  seeded: boolean;
  questions: StoredQuizQuestion[];
  answers: StoredQuizUserAnswer[];
  dailyProgress: StoredQuizDailyProgress[];
}

export interface ClientQuizQuestion {
  id: string;
  order: number;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  question: string;
  options: [string, string, string, string];
  answered: boolean;
  selectedIndex?: 0 | 1 | 2 | 3;
  isCorrect?: boolean;
  pointsAwarded?: number;
  answeredAt?: string;
  correctIndex?: 0 | 1 | 2 | 3;
  explanation?: string;
  wrongOptionsNote?: string | null;
  reference?: string;
}

export interface ClientDailyQuizState {
  dayDate: string;
  timezone: 'Africa/Cairo';
  dailyTarget: number;
  status: 'not_started' | 'in_progress' | 'completed';
  statusArabic: 'لم تبدأ' | 'مستمر' | 'اكتمل تحدي اليوم';
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  todayPointsEarned: number;
  currentQuestionIndex: number;
  completedAt: string | null;
  completionMessage: string | null;
  questions: ClientQuizQuestion[];
  stats: {
    totalAnsweredEver: number;
    totalCorrectEver: number;
    totalBankActive: number;
  };
  source: 'supabase' | 'server-store';
}

export function createInitialQuizStore(): QuizStore {
  const now = new Date().toISOString();
  return {
    seeded: true,
    questions: ALL_QUIZ_QUESTIONS.map((q) => ({
      id: q.seedKey,
      seed_key: q.seedKey,
      category: q.category,
      difficulty: q.difficulty,
      question: q.question,
      options: q.options,
      correct_index: q.correctIndex,
      explanation: q.explanation,
      wrong_options_note: q.wrongOptionsNote || null,
      reference: q.reference,
      is_active: true,
      created_at: now,
      updated_at: now,
    })),
    answers: [],
    dailyProgress: [],
  };
}

let supabaseSeededInProcess = false;

function isMissingQuizRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; details?: string };
  const msg = `${e.message || ''} ${e.details || ''}`.toLowerCase();
  return (
    e.code === 'PGRST205' ||
    e.code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

const userQuizLocks = new Map<string, Promise<unknown>>();
function withUserQuizLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = userQuizLocks.get(userId) || Promise.resolve();
  const runGuarded = async () => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        task(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(
              Object.assign(
                new Error('انتهت مهلة معالجة السؤال في الخادم، يرجى إعادة المحاولة.'),
                { httpStatus: 504 }
              )
            );
          }, 15_000);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const next = previous.catch(() => undefined).then(runGuarded);
  const cleanup = next
    .catch(() => undefined)
    .finally(() => {
      if (userQuizLocks.get(userId) === cleanup) {
        userQuizLocks.delete(userId);
      }
    });
  userQuizLocks.set(userId, cleanup);
  return next;
}

function normalizePromptKey(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function deterministicHashScore(userId: string, dayDate: string, questionId: string): string {
  return crypto
    .createHash('sha256')
    .update(`zad-quiz:${userId}:${dayDate}:${questionId}`)
    .digest('hex');
}

function selectBalancedDailyIds(params: {
  userId: string;
  dayDate: string;
  activeQuestions: StoredQuizQuestion[];
  answeredIds: Set<string>;
}): string[] {
  const { userId, dayDate, activeQuestions, answeredIds } = params;
  const unanswered = activeQuestions.filter((q) => !answeredIds.has(q.id));
  if (unanswered.length === 0) return [];

  const targetCount = Math.min(DAILY_QUIZ_TARGET, unanswered.length);
  const byCategory = new Map<QuizCategory, Array<{ q: StoredQuizQuestion; hash: string }>>();
  for (const cat of QUIZ_CATEGORIES) {
    byCategory.set(cat, []);
  }

  for (const q of unanswered) {
    const bucket = byCategory.get(q.category) || [];
    bucket.push({
      q,
      hash: deterministicHashScore(userId, dayDate, q.id),
    });
    byCategory.set(q.category, bucket);
  }

  for (const bucket of byCategory.values()) {
    bucket.sort((a, b) => a.hash.localeCompare(b.hash));
  }

  // Rotate starting category per day/user so the 25-question sequence feels fresh daily
  const daySeedNum = Number.parseInt(
    crypto.createHash('sha256').update(`${userId}:${dayDate}`).digest('hex').slice(0, 8),
    16
  );
  const startCatOffset = daySeedNum % QUIZ_CATEGORIES.length;
  const rotatedCategories = [
    ...QUIZ_CATEGORIES.slice(startCatOffset),
    ...QUIZ_CATEGORIES.slice(0, startCatOffset),
  ];

  const picked: Array<{ q: StoredQuizQuestion; hash: string }> = [];
  const pickedIds = new Set<string>();
  let round = 0;

  while (picked.length < targetCount && round < 50) {
    let addedInRound = false;
    for (const cat of rotatedCategories) {
      if (picked.length >= targetCount) break;
      const bucket = byCategory.get(cat);
      if (!bucket || round >= bucket.length) continue;
      const candidate = bucket[round];
      if (!pickedIds.has(candidate.q.id)) {
        picked.push(candidate);
        pickedIds.add(candidate.q.id);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  // Interleave deterministically so categories alternate naturally across the 25 questions
  picked.sort((a, b) => a.hash.localeCompare(b.hash));
  return picked.map((item) => item.q.id);
}

function normalizeStoredQuestionRow(raw: Record<string, unknown>): StoredQuizQuestion {
  const optsRaw = Array.isArray(raw.options) ? raw.options : [];
  const options: [string, string, string, string] = [
    String(optsRaw[0] ?? ''),
    String(optsRaw[1] ?? ''),
    String(optsRaw[2] ?? ''),
    String(optsRaw[3] ?? ''),
  ];
  const ci = Number(raw.correct_index);
  const correct_index: 0 | 1 | 2 | 3 =
    ci === 0 || ci === 1 || ci === 2 || ci === 3 ? ci : 0;
  const diffRaw = String(raw.difficulty ?? 'متوسط');
  const difficulty: QuizDifficulty = VALID_DIFFICULTIES.includes(
    diffRaw as QuizDifficulty
  )
    ? (diffRaw as QuizDifficulty)
    : 'متوسط';
  const catRaw = String(raw.category ?? QUIZ_CATEGORIES[0]);
  const category: QuizCategory = QUIZ_CATEGORIES.includes(catRaw as QuizCategory)
    ? (catRaw as QuizCategory)
    : QUIZ_CATEGORIES[0];

  return {
    id: String(raw.id),
    seed_key: typeof raw.seed_key === 'string' ? raw.seed_key : null,
    category,
    difficulty,
    question: String(raw.question ?? ''),
    options,
    correct_index,
    explanation: String(raw.explanation ?? ''),
    wrong_options_note:
      typeof raw.wrong_options_note === 'string' && raw.wrong_options_note.trim()
        ? raw.wrong_options_note
        : null,
    reference: String(raw.reference ?? ''),
    is_active: raw.is_active !== false,
    created_at: String(raw.created_at ?? new Date().toISOString()),
    updated_at: String(raw.updated_at ?? new Date().toISOString()),
  };
}

async function fetchAllSupabaseQuestions(
  sb: SupabaseClient,
  opts?: { activeOnly?: boolean }
): Promise<{ rows: StoredQuizQuestion[]; ok: boolean }> {
  const all: StoredQuizQuestion[] = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    let query = sb
      .from('quiz_questions')
      .select('*')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (opts?.activeOnly) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) {
      return { rows: [], ok: false };
    }
    for (const r of data) {
      all.push(normalizeStoredQuestionRow(r as Record<string, unknown>));
    }
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return { rows: all, ok: true };
}

export async function ensureSupabaseQuizSeeded(
  sb: SupabaseClient | null,
  forceCheck = false
): Promise<boolean> {
  if (!sb) return false;
  if (supabaseSeededInProcess && !forceCheck) return true;

  try {
    const existingSeedKeys = new Set<string>();
    const pageSize = 1000;
    let from = 0;

    while (true) {
      const { data, error } = await sb
        .from('quiz_questions')
        .select('seed_key')
        .not('seed_key', 'is', null)
        .range(from, from + pageSize - 1);

      if (error) return false;
      const rows = data || [];
      for (const r of rows) {
        if (typeof r.seed_key === 'string' && r.seed_key) {
          existingSeedKeys.add(r.seed_key);
        }
      }
      if (rows.length < pageSize) break;
      from += pageSize;
    }

    const missing = ALL_QUIZ_QUESTIONS.filter(
      (q) => !existingSeedKeys.has(q.seedKey)
    );

    if (missing.length > 0) {
      const batchSize = 200;
      for (let i = 0; i < missing.length; i += batchSize) {
        const chunk = missing.slice(i, i + batchSize).map((q) => ({
          seed_key: q.seedKey,
          category: q.category,
          difficulty: q.difficulty,
          question: q.question,
          options: q.options,
          correct_index: q.correctIndex,
          explanation: q.explanation,
          wrong_options_note: q.wrongOptionsNote || null,
          reference: q.reference,
          is_active: true,
        }));

        const { error: upErr } = await sb
          .from('quiz_questions')
          .upsert(chunk, { onConflict: 'seed_key', ignoreDuplicates: true });

        if (upErr) {
          return false;
        }
      }
    }

    supabaseSeededInProcess = true;
    return true;
  } catch {
    return false;
  }
}

export function ensureLocalQuizSeeded(
  getQuizStore: () => QuizStore,
  saveQuizStore: (next: QuizStore) => void
): QuizStore {
  const store = getQuizStore();
  if (!store.seeded) {
    const seededIds = new Set(store.questions.map((q) => q.seed_key || q.id));
    const now = new Date().toISOString();
    const missing = ALL_QUIZ_QUESTIONS.filter((q) => !seededIds.has(q.seedKey)).map(
      (q): StoredQuizQuestion => ({
        id: q.seedKey,
        seed_key: q.seedKey,
        category: q.category,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options,
        correct_index: q.correctIndex,
        explanation: q.explanation,
        wrong_options_note: q.wrongOptionsNote || null,
        reference: q.reference,
        is_active: true,
        created_at: now,
        updated_at: now,
      })
    );
    const next: QuizStore = {
      ...store,
      seeded: true,
      questions: [...store.questions, ...missing],
    };
    saveQuizStore(next);
    return next;
  }
  return store;
}

function buildStatusArabic(
  status: 'not_started' | 'in_progress' | 'completed'
): 'لم تبدأ' | 'مستمر' | 'اكتمل تحدي اليوم' {
  if (status === 'completed') return 'اكتمل تحدي اليوم';
  if (status === 'in_progress') return 'مستمر';
  return 'لم تبدأ';
}

function buildClientQuestions(params: {
  questionIds: string[];
  questionById: Map<string, StoredQuizQuestion>;
  userAnswerByQuestionId: Map<string, StoredQuizUserAnswer>;
}): ClientQuizQuestion[] {
  const { questionIds, questionById, userAnswerByQuestionId } = params;
  const out: ClientQuizQuestion[] = [];

  for (let i = 0; i < questionIds.length; i += 1) {
    const qId = questionIds[i];
    const q = questionById.get(qId);
    if (!q) continue;
    const ans = userAnswerByQuestionId.get(qId);

    if (ans) {
      out.push({
        id: q.id,
        order: i + 1,
        category: q.category,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options,
        answered: true,
        selectedIndex: ans.selected_index,
        isCorrect: ans.is_correct,
        pointsAwarded: ans.points_awarded,
        answeredAt: ans.answered_at,
        correctIndex: q.correct_index,
        explanation: q.explanation,
        wrongOptionsNote: q.wrong_options_note,
        reference: q.reference,
      });
    } else {
      // STRICT SECURITY: never expose correctIndex, explanation, wrongOptionsNote, or reference before answering!
      out.push({
        id: q.id,
        order: i + 1,
        category: q.category,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options,
        answered: false,
      });
    }
  }

  return out;
}

export async function getDailyQuizState(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  userId: string;
  dayDateOverride?: string;
}): Promise<ClientDailyQuizState> {
  return withUserQuizLock(params.userId, () => getDailyQuizStateInternal(params));
}

async function getDailyQuizStateInternal(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  userId: string;
  dayDateOverride?: string;
}): Promise<ClientDailyQuizState> {
  const { sb, getQuizStore, saveQuizStore, userId, dayDateOverride } = params;
  const today = dayDateOverride || getCairoDateString();

  if (sb) {
    let sawMissingRelation = false;
    try {
      // Fast path: check existing progress, user answers, and active bank count first
      // without downloading all 1,000 question rows on every read.
      const [progRes, ansRes, countRes] = await Promise.all([
        sb
          .from('quiz_daily_progress')
          .select('*')
          .eq('user_id', userId)
          .eq('day_date', today)
          .maybeSingle(),
        sb.from('quiz_user_answers').select('*').eq('user_id', userId),
        sb
          .from('quiz_questions')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true),
      ]);

      const firstErr = progRes.error || ansRes.error || countRes.error;
      if (firstErr) {
        if (isMissingQuizRelationError(firstErr)) {
          sawMissingRelation = true;
        } else {
          throw Object.assign(
            new Error('تعذر تحميل تحدي اليوم مؤقتاً من قاعدة البيانات.'),
            { httpStatus: 503 }
          );
        }
      }

      if (!sawMissingRelation) {
        let totalActiveCount = countRes.count ?? 0;
        if (
          !supabaseSeededInProcess &&
          (!progRes.data || totalActiveCount < ALL_QUIZ_QUESTIONS.length)
        ) {
          const seededOk = await ensureSupabaseQuizSeeded(sb);
          if (seededOk && totalActiveCount === 0) {
            const recount = await sb
              .from('quiz_questions')
              .select('id', { count: 'exact', head: true })
              .eq('is_active', true);
            if (!recount.error && typeof recount.count === 'number') {
              totalActiveCount = recount.count;
            }
          }
        } else if (totalActiveCount >= ALL_QUIZ_QUESTIONS.length) {
          supabaseSeededInProcess = true;
        }

        const allAnswers = (ansRes.data || []) as StoredQuizUserAnswer[];
        const userAnswerByQuestionId = new Map(
          allAnswers.map((a) => [a.question_id, a])
        );
        const answeredIds = new Set(allAnswers.map((a) => a.question_id));

        let progress = progRes.data as StoredQuizDailyProgress | null;
        let questionById = new Map<string, StoredQuizQuestion>();

        const existingRawIds =
          progress && Array.isArray(progress.question_ids)
            ? progress.question_ids.map(String).filter(Boolean)
            : [];

        if (progress && existingRawIds.length > 0) {
          // Fetch ONLY today's 25 questions instead of the full 1,000-question bank
          const { data: qRows, error: qInErr } = await sb
            .from('quiz_questions')
            .select('*')
            .in('id', existingRawIds);

          if (qInErr) {
            if (isMissingQuizRelationError(qInErr)) {
              sawMissingRelation = true;
            } else {
              throw Object.assign(
                new Error('تعذر تحميل أسئلة اليوم مؤقتاً من قاعدة البيانات.'),
                { httpStatus: 503 }
              );
            }
          } else if (Array.isArray(qRows)) {
            for (const row of qRows) {
              const norm = normalizeStoredQuestionRow(row as Record<string, unknown>);
              questionById.set(norm.id, norm);
            }
          }
        }

        if (!sawMissingRelation) {
          let allQuestionsCache: StoredQuizQuestion[] | null = null;
          const loadAllActiveFallback = async (): Promise<StoredQuizQuestion[]> => {
            if (allQuestionsCache) return allQuestionsCache;
            const seededOk = await ensureSupabaseQuizSeeded(sb);
            if (!seededOk) {
              throw Object.assign(
                new Error('تعذر تهيئة بنك الأسئلة حالياً.'),
                { httpStatus: 503 }
              );
            }
            const { rows, ok } = await fetchAllSupabaseQuestions(sb, {
              activeOnly: false,
            });
            if (!ok) {
              throw Object.assign(
                new Error('تعذر قراءة بنك الأسئلة حالياً.'),
                { httpStatus: 503 }
              );
            }
            allQuestionsCache = rows;
            questionById = new Map(rows.map((q) => [q.id, q]));
            totalActiveCount = rows.filter((q) => q.is_active).length;
            return rows;
          };

          if (!progress) {
            const allRows = await loadAllActiveFallback();
            const activeQuestions = allRows.filter((q) => q.is_active);
            const selectedIds = selectBalancedDailyIds({
              userId,
              dayDate: today,
              activeQuestions,
              answeredIds,
            });
            const insertPayload = {
              user_id: userId,
              day_date: today,
              question_ids: selectedIds,
              answered_count: 0,
              correct_count: 0,
              points_earned: 0,
              status: 'not_started',
            };
            const { data: createdProg, error: insErr } = await sb
              .from('quiz_daily_progress')
              .upsert(insertPayload, {
                onConflict: 'user_id,day_date',
                ignoreDuplicates: true,
              })
              .select('*')
              .maybeSingle();

            if (!insErr && createdProg) {
              progress = createdProg as StoredQuizDailyProgress;
            } else {
              const { data: fetchedAfterRace, error: raceErr } = await sb
                .from('quiz_daily_progress')
                .select('*')
                .eq('user_id', userId)
                .eq('day_date', today)
                .maybeSingle();
              if (raceErr) {
                throw Object.assign(
                  new Error('تعذر استعادة جدول تحدي اليوم.'),
                  { httpStatus: 503 }
                );
              }
              progress = fetchedAfterRace as StoredQuizDailyProgress | null;
              if (
                progress &&
                Array.isArray(progress.question_ids) &&
                progress.question_ids.length > 0
              ) {
                const raceIds = progress.question_ids.map(String).filter(Boolean);
                const missingIds = raceIds.filter((id) => !questionById.has(id));
                if (missingIds.length > 0) {
                  const { data: extraRows } = await sb
                    .from('quiz_questions')
                    .select('*')
                    .in('id', missingIds);
                  for (const row of extraRows || []) {
                    const norm = normalizeStoredQuestionRow(
                      row as Record<string, unknown>
                    );
                    questionById.set(norm.id, norm);
                  }
                }
              }
            }
          }

          if (progress) {
            const rawIds = Array.isArray(progress.question_ids)
              ? progress.question_ids.map(String)
              : [];
            let validIds = rawIds.filter((id) => {
              const q = questionById.get(id);
              if (!q) return false;
              return q.is_active || userAnswerByQuestionId.has(id);
            });

            // Self-heal ONLY if progress row had empty/broken IDs while unanswered
            if (validIds.length === 0 && progress.answered_count === 0) {
              const allRows = await loadAllActiveFallback();
              const activeQuestions = allRows.filter((q) => q.is_active);
              const healedIds = selectBalancedDailyIds({
                userId,
                dayDate: today,
                activeQuestions,
                answeredIds,
              });
              if (healedIds.length > 0) {
                validIds = healedIds;
                await sb
                  .from('quiz_daily_progress')
                  .update({ question_ids: healedIds })
                  .eq('user_id', userId)
                  .eq('day_date', today);
              }
            }

            const clientQuestions = buildClientQuestions({
              questionIds: validIds,
              questionById,
              userAnswerByQuestionId,
            });

            const dailyTarget = clientQuestions.length;
            const answeredCount = clientQuestions.filter((q) => q.answered).length;
            const correctCount = clientQuestions.filter(
              (q) => q.answered && q.isCorrect
            ).length;
            const wrongCount = answeredCount - correctCount;
            const status: 'not_started' | 'in_progress' | 'completed' =
              dailyTarget > 0 && answeredCount >= dailyTarget
                ? 'completed'
                : answeredCount > 0
                ? 'in_progress'
                : 'not_started';
            const firstUnansweredIdx = clientQuestions.findIndex((q) => !q.answered);

            return {
              dayDate: today,
              timezone: 'Africa/Cairo',
              dailyTarget: dailyTarget || DAILY_QUIZ_TARGET,
              status,
              statusArabic: buildStatusArabic(status),
              answeredCount,
              correctCount,
              wrongCount,
              todayPointsEarned: correctCount * QUIZ_CORRECT_POINTS,
              currentQuestionIndex:
                firstUnansweredIdx >= 0
                  ? firstUnansweredIdx
                  : Math.max(0, clientQuestions.length - 1),
              completedAt: status === 'completed' ? progress.completed_at : null,
              completionMessage:
                status === 'completed' ? QUIZ_DAILY_COMPLETION_MESSAGE : null,
              questions: clientQuestions,
              stats: {
                totalAnsweredEver: allAnswers.length,
                totalCorrectEver: allAnswers.filter((a) => a.is_correct).length,
                totalBankActive: totalActiveCount || ALL_QUIZ_QUESTIONS.length,
              },
              source: 'supabase',
            };
          }
        }
      }
    } catch (err: unknown) {
      if (!sawMissingRelation && !isMissingQuizRelationError(err)) {
        // Re-throw transient Supabase errors instead of silently flipping to an empty local store!
        if (err && typeof err === 'object' && 'httpStatus' in err) {
          throw err;
        }
        throw Object.assign(
          new Error('تعذر الاتصال بقاعدة بيانات التحدي مؤقتاً.'),
          { httpStatus: 503 }
        );
      }
    }
  }

  // Local file/memory fallback store
  const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
  const activeQuestions = store.questions.filter((q) => q.is_active);
  const questionById = new Map(store.questions.map((q) => [q.id, q]));
  const allUserAnswers = store.answers.filter((a) => a.user_id === userId);
  const userAnswerByQuestionId = new Map(
    allUserAnswers.map((a) => [a.question_id, a])
  );
  const answeredIds = new Set(allUserAnswers.map((a) => a.question_id));

  let progress = store.dailyProgress.find(
    (p) => p.user_id === userId && p.day_date === today
  );

  if (!progress) {
    const selectedIds = selectBalancedDailyIds({
      userId,
      dayDate: today,
      activeQuestions,
      answeredIds,
    });
    const now = new Date().toISOString();
    progress = {
      id: crypto.randomUUID(),
      user_id: userId,
      day_date: today,
      question_ids: selectedIds,
      answered_count: 0,
      correct_count: 0,
      points_earned: 0,
      status: 'not_started',
      started_at: null,
      completed_at: null,
      created_at: now,
      updated_at: now,
    };
    saveQuizStore({
      ...store,
      dailyProgress: [progress, ...store.dailyProgress],
    });
  }

  let validIds = progress.question_ids.filter((id) => {
    const q = questionById.get(id);
    if (!q) return false;
    return q.is_active || userAnswerByQuestionId.has(id);
  });

  if (validIds.length === 0 && progress.answered_count === 0) {
    const healedIds = selectBalancedDailyIds({
      userId,
      dayDate: today,
      activeQuestions,
      answeredIds,
    });
    if (healedIds.length > 0) {
      validIds = healedIds;
      saveQuizStore({
        ...store,
        dailyProgress: store.dailyProgress.map((p) =>
          p.user_id === userId && p.day_date === today
            ? { ...p, question_ids: healedIds, updated_at: new Date().toISOString() }
            : p
        ),
      });
    }
  }

  const clientQuestions = buildClientQuestions({
    questionIds: validIds,
    questionById,
    userAnswerByQuestionId,
  });

  const dailyTarget = clientQuestions.length;
  const answeredCount = clientQuestions.filter((q) => q.answered).length;
  const correctCount = clientQuestions.filter((q) => q.answered && q.isCorrect).length;
  const wrongCount = answeredCount - correctCount;
  const status: 'not_started' | 'in_progress' | 'completed' =
    dailyTarget > 0 && answeredCount >= dailyTarget
      ? 'completed'
      : answeredCount > 0
      ? 'in_progress'
      : 'not_started';
  const firstUnansweredIdx = clientQuestions.findIndex((q) => !q.answered);

  return {
    dayDate: today,
    timezone: 'Africa/Cairo',
    dailyTarget: dailyTarget || DAILY_QUIZ_TARGET,
    status,
    statusArabic: buildStatusArabic(status),
    answeredCount,
    correctCount,
    wrongCount,
    todayPointsEarned: correctCount * QUIZ_CORRECT_POINTS,
    currentQuestionIndex:
      firstUnansweredIdx >= 0
        ? firstUnansweredIdx
        : Math.max(0, clientQuestions.length - 1),
    completedAt: status === 'completed' ? progress.completed_at : null,
    completionMessage:
      status === 'completed' ? QUIZ_DAILY_COMPLETION_MESSAGE : null,
    questions: clientQuestions,
    stats: {
      totalAnsweredEver: allUserAnswers.length,
      totalCorrectEver: allUserAnswers.filter((a) => a.is_correct).length,
      totalBankActive: activeQuestions.length,
    },
    source: 'server-store',
  };
}

export async function submitQuizAnswer(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  getGamificationStore: () => GamificationStore;
  saveGamificationStore: (next: GamificationStore) => void;
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  questionId: string;
  selectedIndex: number;
  dayDateOverride?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  statusCode?: number;
  alreadyAnswered: boolean;
  isCorrect: boolean;
  pointsAwarded: number;
  feedbackTitle: string;
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  wrongOptionsNote: string | null;
  reference: string;
  dailyCompleted: boolean;
  goalJustReached: boolean;
  daily: ClientDailyQuizState;
  gamificationRecord: StoredUserGamification;
}> {
  return withUserQuizLock(params.userId, () => submitQuizAnswerInternal(params));
}

async function submitQuizAnswerInternal(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  getGamificationStore: () => GamificationStore;
  saveGamificationStore: (next: GamificationStore) => void;
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  questionId: string;
  selectedIndex: number;
  dayDateOverride?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  statusCode?: number;
  alreadyAnswered: boolean;
  isCorrect: boolean;
  pointsAwarded: number;
  feedbackTitle: string;
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  wrongOptionsNote: string | null;
  reference: string;
  dailyCompleted: boolean;
  goalJustReached: boolean;
  daily: ClientDailyQuizState;
  gamificationRecord: StoredUserGamification;
}> {
  const {
    sb,
    getQuizStore,
    saveQuizStore,
    getGamificationStore,
    saveGamificationStore,
    userId,
    displayName,
    avatarUrl,
    questionId,
    selectedIndex,
    dayDateOverride,
  } = params;

  if (![0, 1, 2, 3].includes(selectedIndex)) {
    throw Object.assign(new Error('الاختيار المحدد غير صالح.'), { httpStatus: 400 });
  }
  const cleanIdx = selectedIndex as 0 | 1 | 2 | 3;
  const cleanQuestionId = String(questionId || '').trim();
  if (!cleanQuestionId) {
    throw Object.assign(new Error('معرف السؤال غير صالح.'), { httpStatus: 400 });
  }

  const today = dayDateOverride || getCairoDateString();

  // Ensure today's daily state exists first (internal to avoid re-entering per-user lock)
  const initialDaily = await getDailyQuizStateInternal({
    sb,
    getQuizStore,
    saveQuizStore,
    userId,
    dayDateOverride: today,
  });

  const inTodaysList = initialDaily.questions.some((q) => q.id === cleanQuestionId);
  if (!inTodaysList) {
    throw Object.assign(
      new Error('هذا السؤال غير مدرج في تحدي اليوم الحالي.'),
      { httpStatus: 403 }
    );
  }

  // Supabase path
  if (sb && initialDaily.source === 'supabase') {
    const [{ data: qRaw, error: qErr }, { data: existingAns }] = await Promise.all([
      sb.from('quiz_questions').select('*').eq('id', cleanQuestionId).maybeSingle(),
      sb
        .from('quiz_user_answers')
        .select('*')
        .eq('user_id', userId)
        .eq('question_id', cleanQuestionId)
        .maybeSingle(),
    ]);

    if (qErr || !qRaw) {
      throw Object.assign(new Error('تعذر العثور على السؤال المطلوب.'), {
        httpStatus: 404,
      });
    }

    const question = normalizeStoredQuestionRow(qRaw as Record<string, unknown>);

    if (existingAns) {
      const existing = existingAns as StoredQuizUserAnswer;
      const { record } = await ensureUserGamification({
        sb,
        getLocalStore: getGamificationStore,
        saveLocalStore: saveGamificationStore,
        userId,
        displayName,
        avatarUrl,
      });
      return {
        ok: true,
        alreadyAnswered: true,
        isCorrect: existing.is_correct,
        pointsAwarded: 0,
        feedbackTitle: existing.is_correct
          ? 'إجابة صحيحة، أحسنت!'
          : 'إجابة غير صحيحة',
        correctIndex: question.correct_index,
        explanation: question.explanation,
        wrongOptionsNote: question.wrong_options_note,
        reference: question.reference,
        dailyCompleted: initialDaily.status === 'completed',
        goalJustReached: false,
        daily: initialDaily,
        gamificationRecord: record,
      };
    }

    const isCorrect = cleanIdx === question.correct_index;
    const candidatePoints = isCorrect ? QUIZ_CORRECT_POINTS : 0;

    const { error: insErr } = await sb.from('quiz_user_answers').insert({
      user_id: userId,
      question_id: cleanQuestionId,
      day_date: today,
      selected_index: cleanIdx,
      is_correct: isCorrect,
      points_awarded: candidatePoints,
    });

    if (insErr) {
      if (insErr.code === '23505') {
        // Concurrent double-submit caught at DB unique constraint -> 0 duplicate points!
        const refreshed = await getDailyQuizStateInternal({
          sb,
          getQuizStore,
          saveQuizStore,
          userId,
          dayDateOverride: today,
        });
        const { record } = await ensureUserGamification({
          sb,
          getLocalStore: getGamificationStore,
          saveLocalStore: saveGamificationStore,
          userId,
          displayName,
          avatarUrl,
        });
        const ansItem = refreshed.questions.find((q) => q.id === cleanQuestionId);
        return {
          ok: true,
          alreadyAnswered: true,
          isCorrect: Boolean(ansItem?.isCorrect),
          pointsAwarded: 0,
          feedbackTitle: ansItem?.isCorrect
            ? 'إجابة صحيحة، أحسنت!'
            : 'إجابة غير صحيحة',
          correctIndex: question.correct_index,
          explanation: question.explanation,
          wrongOptionsNote: question.wrong_options_note,
          reference: question.reference,
          dailyCompleted: refreshed.status === 'completed',
          goalJustReached: false,
          daily: refreshed,
          gamificationRecord: record,
        };
      }
      throw Object.assign(new Error('تعذر حفظ إجابتك في قاعدة البيانات.'), {
        httpStatus: 500,
      });
    }

    const now = new Date().toISOString();
    const updatedQuestions = initialDaily.questions.map((q) =>
      q.id === cleanQuestionId
        ? {
            ...q,
            answered: true,
            selectedIndex: cleanIdx,
            isCorrect,
            pointsAwarded: candidatePoints,
            answeredAt: now,
            correctIndex: question.correct_index,
            explanation: question.explanation,
            wrongOptionsNote: question.wrong_options_note,
            reference: question.reference,
          }
        : q
    );
    const answeredCount = updatedQuestions.filter((q) => q.answered).length;
    const correctCount = updatedQuestions.filter(
      (q) => q.answered && q.isCorrect
    ).length;
    const wrongCount = answeredCount - correctCount;
    const dailyTarget = updatedQuestions.length || initialDaily.dailyTarget;
    const dailyCompleted = dailyTarget > 0 && answeredCount >= dailyTarget;
    const nextStatus: 'not_started' | 'in_progress' | 'completed' = dailyCompleted
      ? 'completed'
      : answeredCount > 0
      ? 'in_progress'
      : 'not_started';
    const firstUnansweredIdx = updatedQuestions.findIndex((q) => !q.answered);

    const updatedDaily: ClientDailyQuizState = {
      ...initialDaily,
      status: nextStatus,
      statusArabic: buildStatusArabic(nextStatus),
      answeredCount,
      correctCount,
      wrongCount,
      todayPointsEarned: correctCount * QUIZ_CORRECT_POINTS,
      currentQuestionIndex:
        firstUnansweredIdx >= 0
          ? firstUnansweredIdx
          : Math.max(0, updatedQuestions.length - 1),
      completedAt: dailyCompleted ? initialDaily.completedAt || now : null,
      completionMessage: dailyCompleted ? QUIZ_DAILY_COMPLETION_MESSAGE : null,
      questions: updatedQuestions,
      stats: {
        ...initialDaily.stats,
        totalAnsweredEver: (initialDaily.stats?.totalAnsweredEver ?? 0) + 1,
        totalCorrectEver:
          (initialDaily.stats?.totalCorrectEver ?? 0) + (isCorrect ? 1 : 0),
      },
    };

    const progressUpdatePayload: Record<string, unknown> = {
      answered_count: updatedDaily.answeredCount,
      correct_count: updatedDaily.correctCount,
      points_earned: updatedDaily.todayPointsEarned,
      status: updatedDaily.status,
      completed_at: dailyCompleted ? now : null,
    };
    if (initialDaily.answeredCount === 0) {
      progressUpdatePayload.started_at = now;
    }

    const [, pointsOutcome] = await Promise.all([
      sb
        .from('quiz_daily_progress')
        .update(progressUpdatePayload)
        .eq('user_id', userId)
        .eq('day_date', today),
      awardQuizPoints({
        sb,
        getLocalStore: getGamificationStore,
        saveLocalStore: saveGamificationStore,
        userId,
        displayName,
        avatarUrl,
        questionId: cleanQuestionId,
        category: question.category,
        isCorrect,
        dailyCompleted,
        dailyCorrectCount: updatedDaily.correctCount,
      }),
    ]);

    return {
      ok: true,
      alreadyAnswered: false,
      isCorrect,
      pointsAwarded: pointsOutcome.pointsAdded,
      feedbackTitle: isCorrect ? 'إجابة صحيحة، أحسنت!' : 'إجابة غير صحيحة',
      correctIndex: question.correct_index,
      explanation: question.explanation,
      wrongOptionsNote: question.wrong_options_note,
      reference: question.reference,
      dailyCompleted,
      goalJustReached: pointsOutcome.goalJustReached,
      daily: updatedDaily,
      gamificationRecord: pointsOutcome.record,
    };
  }

  // Local store fallback path
  const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
  const question = store.questions.find((q) => q.id === cleanQuestionId);
  if (!question) {
    throw Object.assign(new Error('تعذر العثور على السؤال المطلوب.'), {
      httpStatus: 404,
    });
  }

  const existing = store.answers.find(
    (a) => a.user_id === userId && a.question_id === cleanQuestionId
  );
  if (existing) {
    const { record } = await ensureUserGamification({
      sb: null,
      getLocalStore: getGamificationStore,
      saveLocalStore: saveGamificationStore,
      userId,
      displayName,
      avatarUrl,
    });
    return {
      ok: true,
      alreadyAnswered: true,
      isCorrect: existing.is_correct,
      pointsAwarded: 0,
      feedbackTitle: existing.is_correct
        ? 'إجابة صحيحة، أحسنت!'
        : 'إجابة غير صحيحة',
      correctIndex: question.correct_index,
      explanation: question.explanation,
      wrongOptionsNote: question.wrong_options_note,
      reference: question.reference,
      dailyCompleted: initialDaily.status === 'completed',
      goalJustReached: false,
      daily: initialDaily,
      gamificationRecord: record,
    };
  }

  const isCorrect = cleanIdx === question.correct_index;
  const candidatePoints = isCorrect ? QUIZ_CORRECT_POINTS : 0;
  const now = new Date().toISOString();

  const newAnswer: StoredQuizUserAnswer = {
    id: crypto.randomUUID(),
    user_id: userId,
    question_id: cleanQuestionId,
    day_date: today,
    selected_index: cleanIdx,
    is_correct: isCorrect,
    points_awarded: candidatePoints,
    answered_at: now,
  };

  const nextAnswers = [...store.answers, newAnswer];
  const nextStoreWithAnswer: QuizStore = {
    ...store,
    answers: nextAnswers,
  };

  // Compute updated daily state deterministically in memory, then persist answers + dailyProgress in ONE atomic save
  const updatedDaily = await getDailyQuizStateInternal({
    sb: null,
    getQuizStore: () => nextStoreWithAnswer,
    saveQuizStore: () => undefined,
    userId,
    dayDateOverride: today,
  });

  const dailyCompleted = updatedDaily.status === 'completed';
  saveQuizStore({
    ...nextStoreWithAnswer,
    dailyProgress: nextStoreWithAnswer.dailyProgress.map((p) =>
      p.user_id === userId && p.day_date === today
        ? {
            ...p,
            answered_count: updatedDaily.answeredCount,
            correct_count: updatedDaily.correctCount,
            points_earned: updatedDaily.todayPointsEarned,
            status: updatedDaily.status,
            started_at: p.started_at || now,
            completed_at: dailyCompleted ? p.completed_at || now : null,
            updated_at: now,
          }
        : p
    ),
  });

  const pointsOutcome = await awardQuizPoints({
    sb: null,
    getLocalStore: getGamificationStore,
    saveLocalStore: saveGamificationStore,
    userId,
    displayName,
    avatarUrl,
    questionId: cleanQuestionId,
    category: question.category,
    isCorrect,
    dailyCompleted,
    dailyCorrectCount: updatedDaily.correctCount,
  });

  return {
    ok: true,
    alreadyAnswered: false,
    isCorrect,
    pointsAwarded: pointsOutcome.pointsAdded,
    feedbackTitle: isCorrect ? 'إجابة صحيحة، أحسنت!' : 'إجابة غير صحيحة',
    correctIndex: question.correct_index,
    explanation: question.explanation,
    wrongOptionsNote: question.wrong_options_note,
    reference: question.reference,
    dailyCompleted,
    goalJustReached: pointsOutcome.goalJustReached,
    daily: updatedDaily,
    gamificationRecord: pointsOutcome.record,
  };
}

// ============================================================================
// Admin Question Bank CRUD, Import, Toggle & Analytics
// ============================================================================

export function validateAdminQuestionInput(raw: unknown): {
  valid: boolean;
  error?: string;
  data?: {
    category: QuizCategory;
    difficulty: QuizDifficulty;
    question: string;
    options: [string, string, string, string];
    correct_index: 0 | 1 | 2 | 3;
    explanation: string;
    wrong_options_note: string | null;
    reference: string;
    is_active: boolean;
  };
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'بيانات السؤال غير صالحة.' };
  }
  const obj = raw as Record<string, unknown>;
  const category = typeof obj.category === 'string' ? obj.category.trim() : '';
  const difficulty = typeof obj.difficulty === 'string' ? obj.difficulty.trim() : 'متوسط';
  const question = typeof obj.question === 'string' ? obj.question.trim() : '';
  const explanation = typeof obj.explanation === 'string' ? obj.explanation.trim() : '';
  const wrongOptionsNote =
    typeof obj.wrongOptionsNote === 'string'
      ? obj.wrongOptionsNote.trim()
      : typeof obj.wrong_options_note === 'string'
      ? obj.wrong_options_note.trim()
      : '';
  const reference = typeof obj.reference === 'string' ? obj.reference.trim() : '';
  const isActive = typeof obj.is_active === 'boolean' ? obj.is_active : true;
  const correctIdxRaw =
    obj.correctIndex !== undefined ? Number(obj.correctIndex) : Number(obj.correct_index);

  if (!QUIZ_CATEGORIES.includes(category as QuizCategory)) {
    return { valid: false, error: 'القسم المختار غير صحيح.' };
  }
  if (!VALID_DIFFICULTIES.includes(difficulty as QuizDifficulty)) {
    return { valid: false, error: 'مستوى الصعوبة يجب أن يكون: سهل أو متوسط أو متقدم.' };
  }
  if (!question || question.length < 8 || question.length > 600) {
    return { valid: false, error: 'نص السؤال يجب أن يكون بين 8 و 600 حرف.' };
  }
  if (!Array.isArray(obj.options) || obj.options.length !== 4) {
    return { valid: false, error: 'يجب إدخال 4 اختيارات بالضبط.' };
  }
  const cleanOpts = obj.options.map((o) => (typeof o === 'string' ? o.trim() : ''));
  if (cleanOpts.some((o) => !o || o.length > 300)) {
    return { valid: false, error: 'جميع الاختيارات الأربعة مطلوبة.' };
  }
  if (new Set(cleanOpts).size !== 4) {
    return { valid: false, error: 'يجب أن تكون الاختيارات الأربعة مختلفة عن بعضها.' };
  }
  if (![0, 1, 2, 3].includes(correctIdxRaw)) {
    return { valid: false, error: 'رقم الإجابة الصحيحة يجب أن يكون من 0 إلى 3.' };
  }
  if (!explanation || explanation.length < 8 || explanation.length > 1500) {
    return { valid: false, error: 'تفسير الإجابة مطلوب (8 أحرف على الأقل).' };
  }
  if (!reference || reference.length < 4 || reference.length > 300) {
    return { valid: false, error: 'المرجع الموثوق مطلوب (مثل اسم السورة ورقم الآية أو الحديث).' };
  }

  return {
    valid: true,
    data: {
      category: category as QuizCategory,
      difficulty: difficulty as QuizDifficulty,
      question,
      options: [cleanOpts[0], cleanOpts[1], cleanOpts[2], cleanOpts[3]],
      correct_index: correctIdxRaw as 0 | 1 | 2 | 3,
      explanation,
      wrong_options_note: wrongOptionsNote || null,
      reference,
      is_active: isActive,
    },
  };
}

export async function adminListQuizQuestions(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  category?: string;
  difficulty?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}) {
  const { sb, getQuizStore, saveQuizStore, category, difficulty, status, search } = params;
  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.max(1, Math.min(50, Number(params.limit) || 20));

  let allQuestions: StoredQuizQuestion[] = [];
  let source: 'supabase' | 'server-store' = 'server-store';

  if (sb) {
    const seeded = await ensureSupabaseQuizSeeded(sb);
    if (seeded) {
      const res = await fetchAllSupabaseQuestions(sb, { activeOnly: false });
      if (res.ok) {
        allQuestions = res.rows;
        source = 'supabase';
      }
    }
  }

  if (source === 'server-store') {
    const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
    allQuestions = store.questions;
  }

  const byCategory: Record<string, { total: number; active: number }> = {};
  for (const cat of QUIZ_CATEGORIES) {
    byCategory[cat] = { total: 0, active: 0 };
  }
  for (const q of allQuestions) {
    if (!byCategory[q.category]) byCategory[q.category] = { total: 0, active: 0 };
    byCategory[q.category].total += 1;
    if (q.is_active) byCategory[q.category].active += 1;
  }

  const qSearch = (search || '').trim().toLowerCase();
  const filtered = allQuestions.filter((q) => {
    if (category && category !== 'الكل' && q.category !== category) return false;
    if (difficulty && difficulty !== 'الكل' && q.difficulty !== difficulty) return false;
    if (status === 'active' && !q.is_active) return false;
    if (status === 'disabled' && q.is_active) return false;
    if (qSearch) {
      const hay = `${q.question} ${q.options.join(' ')} ${q.reference} ${q.category}`.toLowerCase();
      if (!hay.includes(qSearch)) return false;
    }
    return true;
  });

  // Sort newest first for admin convenience while keeping stable ordering
  filtered.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;

  return {
    questions: filtered.slice(start, start + limit),
    total,
    page: safePage,
    totalPages,
    stats: {
      totalQuestions: allQuestions.length,
      activeCount: allQuestions.filter((q) => q.is_active).length,
      disabledCount: allQuestions.filter((q) => !q.is_active).length,
      byCategory,
    },
    source,
  };
}

export async function adminCreateQuizQuestion(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  input: unknown;
}) {
  const { sb, getQuizStore, saveQuizStore, input } = params;
  const check = validateAdminQuestionInput(input);
  if (!check.valid || !check.data) {
    throw Object.assign(new Error(check.error || 'بيانات السؤال غير صالحة.'), {
      httpStatus: 400,
    });
  }

  if (sb) {
    const seeded = await ensureSupabaseQuizSeeded(sb);
    if (seeded) {
      const existingCheck = await fetchAllSupabaseQuestions(sb, { activeOnly: false });
      const normalizedNew = normalizePromptKey(check.data.question);
      if (
        existingCheck.ok &&
        existingCheck.rows.some(
          (q) => normalizePromptKey(q.question) === normalizedNew
        )
      ) {
        throw Object.assign(new Error('هذا السؤال موجود بالفعل في بنك الأسئلة.'), {
          httpStatus: 409,
        });
      }

      const { data, error } = await sb
        .from('quiz_questions')
        .insert({
          ...check.data,
          seed_key: null,
        })
        .select('*')
        .single();

      if (error || !data) {
        throw Object.assign(
          new Error(error?.message || 'تعذر حفظ السؤال في قاعدة البيانات.'),
          { httpStatus: 500 }
        );
      }
      return {
        question: normalizeStoredQuestionRow(data as Record<string, unknown>),
        source: 'supabase' as const,
      };
    }
  }

  const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
  const normalizedNew = normalizePromptKey(check.data.question);
  if (store.questions.some((q) => normalizePromptKey(q.question) === normalizedNew)) {
    throw Object.assign(new Error('هذا السؤال موجود بالفعل في بنك الأسئلة.'), {
      httpStatus: 409,
    });
  }
  const now = new Date().toISOString();
  const created: StoredQuizQuestion = {
    id: crypto.randomUUID(),
    seed_key: null,
    ...check.data,
    created_at: now,
    updated_at: now,
  };
  saveQuizStore({
    ...store,
    questions: [created, ...store.questions],
  });
  return { question: created, source: 'server-store' as const };
}

export async function adminUpdateQuizQuestion(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  id: string;
  input: unknown;
}) {
  const { sb, getQuizStore, saveQuizStore, id, input } = params;
  const check = validateAdminQuestionInput(input);
  if (!check.valid || !check.data) {
    throw Object.assign(new Error(check.error || 'بيانات السؤال غير صالحة.'), {
      httpStatus: 400,
    });
  }

  if (sb) {
    const seeded = await ensureSupabaseQuizSeeded(sb);
    if (seeded) {
      const { data, error } = await sb
        .from('quiz_questions')
        .update(check.data)
        .eq('id', id)
        .select('*')
        .single();
      if (error || !data) {
        throw Object.assign(
          new Error(error?.message || 'تعذر تحديث السؤال في قاعدة البيانات.'),
          { httpStatus: error ? 404 : 500 }
        );
      }
      return {
        question: normalizeStoredQuestionRow(data as Record<string, unknown>),
        source: 'supabase' as const,
      };
    }
  }

  const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
  const idx = store.questions.findIndex((q) => q.id === id);
  if (idx === -1) {
    throw Object.assign(new Error('السؤال غير موجود.'), { httpStatus: 404 });
  }
  const updated: StoredQuizQuestion = {
    ...store.questions[idx],
    ...check.data,
    updated_at: new Date().toISOString(),
  };
  const nextQuestions = [...store.questions];
  nextQuestions[idx] = updated;
  saveQuizStore({ ...store, questions: nextQuestions });
  return { question: updated, source: 'server-store' as const };
}

export async function adminToggleQuizQuestion(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  id: string;
  isActive?: boolean;
}) {
  const { sb, getQuizStore, saveQuizStore, id, isActive } = params;

  if (sb) {
    const seeded = await ensureSupabaseQuizSeeded(sb);
    if (seeded) {
      const { data: current } = await sb
        .from('quiz_questions')
        .select('id, is_active')
        .eq('id', id)
        .maybeSingle();
      if (!current) {
        throw Object.assign(new Error('السؤال غير موجود.'), { httpStatus: 404 });
      }
      const nextActive = typeof isActive === 'boolean' ? isActive : !current.is_active;
      const { data, error } = await sb
        .from('quiz_questions')
        .update({ is_active: nextActive })
        .eq('id', id)
        .select('*')
        .single();
      if (error || !data) {
        throw Object.assign(new Error('تعذر تحديث حالة السؤال.'), { httpStatus: 500 });
      }
      return {
        question: normalizeStoredQuestionRow(data as Record<string, unknown>),
        source: 'supabase' as const,
      };
    }
  }

  const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
  const idx = store.questions.findIndex((q) => q.id === id);
  if (idx === -1) {
    throw Object.assign(new Error('السؤال غير موجود.'), { httpStatus: 404 });
  }
  const nextActive =
    typeof isActive === 'boolean' ? isActive : !store.questions[idx].is_active;
  const updated: StoredQuizQuestion = {
    ...store.questions[idx],
    is_active: nextActive,
    updated_at: new Date().toISOString(),
  };
  const nextQuestions = [...store.questions];
  nextQuestions[idx] = updated;
  saveQuizStore({ ...store, questions: nextQuestions });
  return { question: updated, source: 'server-store' as const };
}

export async function adminDeleteOrDeactivateQuizQuestion(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  id: string;
}) {
  const { sb, getQuizStore, saveQuizStore, id } = params;

  if (sb) {
    const seeded = await ensureSupabaseQuizSeeded(sb);
    if (seeded) {
      const { count } = await sb
        .from('quiz_user_answers')
        .select('id', { count: 'exact', head: true })
        .eq('question_id', id);

      if ((count ?? 0) > 0) {
        const { error } = await sb
          .from('quiz_questions')
          .update({ is_active: false })
          .eq('id', id);
        if (error) {
          throw Object.assign(new Error('تعذر تعطيل السؤال.'), { httpStatus: 500 });
        }
        return {
          ok: true,
          mode: 'deactivated' as const,
          message:
            'تم تعطيل السؤال بدلاً من حذفه حفاظاً على سجل إجابات المستخدمين ونقاطهم.',
        };
      }

      const { error: delErr } = await sb.from('quiz_questions').delete().eq('id', id);
      if (delErr) {
        throw Object.assign(new Error('تعذر حذف السؤال.'), { httpStatus: 500 });
      }
      return {
        ok: true,
        mode: 'deleted' as const,
        message: 'تم حذف السؤال نهائياً من بنك الأسئلة.',
      };
    }
  }

  const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
  const exists = store.questions.some((q) => q.id === id);
  if (!exists) {
    throw Object.assign(new Error('السؤال غير موجود.'), { httpStatus: 404 });
  }
  const hasAnswers = store.answers.some((a) => a.question_id === id);
  if (hasAnswers) {
    saveQuizStore({
      ...store,
      questions: store.questions.map((q) =>
        q.id === id
          ? { ...q, is_active: false, updated_at: new Date().toISOString() }
          : q
      ),
    });
    return {
      ok: true,
      mode: 'deactivated' as const,
      message:
        'تم تعطيل السؤال بدلاً من حذفه حفاظاً على سجل إجابات المستخدمين ونقاطهم.',
    };
  }

  saveQuizStore({
    ...store,
    questions: store.questions.filter((q) => q.id !== id),
  });
  return {
    ok: true,
    mode: 'deleted' as const,
    message: 'تم حذف السؤال نهائياً من بنك الأسئلة.',
  };
}

export async function adminBulkImportQuizQuestions(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  items: unknown[];
}) {
  const { sb, getQuizStore, saveQuizStore, items } = params;
  if (!Array.isArray(items) || items.length === 0) {
    throw Object.assign(new Error('يرجى إرسال مصفوفة من الأسئلة بصيغة JSON صالحة.'), {
      httpStatus: 400,
    });
  }
  if (items.length > 500) {
    throw Object.assign(new Error('الحد الأقصى للاستيراد في الدفعة الواحدة 500 سؤال.'), {
      httpStatus: 400,
    });
  }

  let existingPrompts = new Set<string>();
  let source: 'supabase' | 'server-store' = 'server-store';

  if (sb && (await ensureSupabaseQuizSeeded(sb))) {
    const res = await fetchAllSupabaseQuestions(sb, { activeOnly: false });
    if (res.ok) {
      existingPrompts = new Set(res.rows.map((q) => normalizePromptKey(q.question)));
      source = 'supabase';
    }
  }
  if (source === 'server-store') {
    const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
    existingPrompts = new Set(store.questions.map((q) => normalizePromptKey(q.question)));
  }

  const validRows: Array<NonNullable<ReturnType<typeof validateAdminQuestionInput>['data']>> = [];
  const errors: string[] = [];
  let skippedDuplicates = 0;

  items.forEach((item, idx) => {
    const check = validateAdminQuestionInput(item);
    if (!check.valid || !check.data) {
      errors.push(`عنصر #${idx + 1}: ${check.error}`);
      return;
    }
    const key = normalizePromptKey(check.data.question);
    if (existingPrompts.has(key)) {
      skippedDuplicates += 1;
      return;
    }
    existingPrompts.add(key);
    validRows.push(check.data);
  });

  if (validRows.length > 0) {
    if (source === 'supabase' && sb) {
      const batchSize = 200;
      for (let i = 0; i < validRows.length; i += batchSize) {
        const chunk = validRows.slice(i, i + batchSize).map((r) => ({
          ...r,
          seed_key: null,
        }));
        const { error } = await sb.from('quiz_questions').insert(chunk);
        if (error) {
          throw Object.assign(
            new Error(`تعذر حفظ دفعة الأسئلة المستوردة: ${error.message}`),
            { httpStatus: 500 }
          );
        }
      }
    } else {
      const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
      const now = new Date().toISOString();
      const created = validRows.map((r) => ({
        id: crypto.randomUUID(),
        seed_key: null,
        ...r,
        created_at: now,
        updated_at: now,
      }));
      saveQuizStore({
        ...store,
        questions: [...created, ...store.questions],
      });
    }
  }

  return {
    insertedCount: validRows.length,
    skippedDuplicates,
    invalidCount: errors.length,
    errors: errors.slice(0, 15),
    source,
  };
}

export async function adminGetQuizAnalytics(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  getGamificationStore: () => GamificationStore;
}) {
  const { sb, getQuizStore, saveQuizStore, getGamificationStore } = params;
  const today = getCairoDateString();

  if (sb && (await ensureSupabaseQuizSeeded(sb))) {
    try {
      const [{ rows: allQuestions, ok: qOk }, ansRes, progRes, gamRes] =
        await Promise.all([
          fetchAllSupabaseQuestions(sb, { activeOnly: false }),
          sb
            .from('quiz_user_answers')
            .select('user_id, is_correct, day_date, points_awarded'),
          sb
            .from('quiz_daily_progress')
            .select('*')
            .order('updated_at', { ascending: false })
            .limit(100),
          sb
            .from('user_gamification')
            .select('user_id, display_name, points, goal_5000_reached_at'),
        ]);

      if (qOk && !ansRes.error && !progRes.error) {
        const answers = (ansRes.data || []) as Array<{
          user_id: string;
          is_correct: boolean;
          day_date: string;
          points_awarded: number;
        }>;
        const progressRows = (progRes.data || []) as StoredQuizDailyProgress[];
        const gamRows = (gamRes.data || []) as Array<{
          user_id: string;
          display_name: string;
          points: number;
          goal_5000_reached_at: string | null;
        }>;
        const gamByUser = new Map(gamRows.map((g) => [g.user_id, g]));

        const participantIds = new Set(answers.map((a) => a.user_id));
        const totalCorrect = answers.filter((a) => a.is_correct).length;
        const todayProg = progressRows.filter((p) => p.day_date === today);

        const byCategory: Record<string, { total: number; active: number }> = {};
        for (const cat of QUIZ_CATEGORIES) byCategory[cat] = { total: 0, active: 0 };
        for (const q of allQuestions) {
          byCategory[q.category].total += 1;
          if (q.is_active) byCategory[q.category].active += 1;
        }

        const recentParticipants = todayProg.slice(0, 15).map((p) => {
          const g = gamByUser.get(p.user_id);
          return {
            userId: p.user_id,
            displayName: g?.display_name || 'عضو زاد المسلم',
            totalPoints: g?.points ?? 0,
            answeredToday: p.answered_count,
            correctToday: p.correct_count,
            status: p.status,
          };
        });

        return {
          totalQuestions: allQuestions.length,
          activeQuestions: allQuestions.filter((q) => q.is_active).length,
          disabledQuestions: allQuestions.filter((q) => !q.is_active).length,
          totalParticipants: participantIds.size,
          totalAnswersEver: answers.length,
          totalCorrectEver: totalCorrect,
          accuracyPercent:
            answers.length > 0 ? Math.round((totalCorrect / answers.length) * 100) : 0,
          todayCompletions: todayProg.filter((p) => p.status === 'completed').length,
          todayActiveUsers: todayProg.filter((p) => p.answered_count > 0).length,
          goal5000Achievers: gamRows.filter((g) => (Number(g.points) || 0) >= 5000).length,
          byCategory,
          recentParticipants,
          source: 'supabase' as const,
        };
      }
    } catch {
      // Fall through to local store
    }
  }

  const store = ensureLocalQuizSeeded(getQuizStore, saveQuizStore);
  const gamStore = getGamificationStore();
  const participantIds = new Set(store.answers.map((a) => a.user_id));
  const totalCorrect = store.answers.filter((a) => a.is_correct).length;
  const todayProg = store.dailyProgress.filter((p) => p.day_date === today);

  const byCategory: Record<string, { total: number; active: number }> = {};
  for (const cat of QUIZ_CATEGORIES) byCategory[cat] = { total: 0, active: 0 };
  for (const q of store.questions) {
    byCategory[q.category].total += 1;
    if (q.is_active) byCategory[q.category].active += 1;
  }

  return {
    totalQuestions: store.questions.length,
    activeQuestions: store.questions.filter((q) => q.is_active).length,
    disabledQuestions: store.questions.filter((q) => !q.is_active).length,
    totalParticipants: participantIds.size,
    totalAnswersEver: store.answers.length,
    totalCorrectEver: totalCorrect,
    accuracyPercent:
      store.answers.length > 0
        ? Math.round((totalCorrect / store.answers.length) * 100)
        : 0,
    todayCompletions: todayProg.filter((p) => p.status === 'completed').length,
    todayActiveUsers: todayProg.filter((p) => p.answered_count > 0).length,
    goal5000Achievers: Object.values(gamStore.users).filter((u) => u.points >= 5000).length,
    byCategory,
    recentParticipants: todayProg.slice(0, 15).map((p) => {
      const g = gamStore.users[p.user_id];
      return {
        userId: p.user_id,
        displayName: g?.display_name || 'عضو زاد المسلم',
        totalPoints: g?.points ?? 0,
        answeredToday: p.answered_count,
        correctToday: p.correct_count,
        status: p.status,
      };
    }),
    source: 'server-store' as const,
  };
}

export async function getDailyQuizOfflinePack(params: {
  sb: SupabaseClient | null;
  getQuizStore: () => QuizStore;
  saveQuizStore: (next: QuizStore) => void;
  userId: string;
  dayDateOverride?: string;
}): Promise<{
  dayDate: string;
  items: Record<
    string,
    {
      correctIndex: 0 | 1 | 2 | 3;
      explanation: string;
      wrongOptionsNote: string | null;
      reference: string;
    }
  >;
}> {
  const daily = await getDailyQuizState(params);
  const questionIds = daily.questions.map((q) => q.id);
  const items: Record<
    string,
    {
      correctIndex: 0 | 1 | 2 | 3;
      explanation: string;
      wrongOptionsNote: string | null;
      reference: string;
    }
  > = {};

  if (questionIds.length === 0) {
    return { dayDate: daily.dayDate, items };
  }

  if (params.sb && daily.source === 'supabase') {
    const { data, error } = await params.sb
      .from('quiz_questions')
      .select('id, correct_index, explanation, wrong_options_note, reference')
      .in('id', questionIds);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const ci = Number(row.correct_index);
        items[String(row.id)] = {
          correctIndex: ci === 0 || ci === 1 || ci === 2 || ci === 3 ? ci : 0,
          explanation: String(row.explanation ?? ''),
          wrongOptionsNote:
            typeof row.wrong_options_note === 'string' &&
            row.wrong_options_note.trim()
              ? row.wrong_options_note
              : null,
          reference: String(row.reference ?? ''),
        };
      }
      return { dayDate: daily.dayDate, items };
    }
  }

  const store = ensureLocalQuizSeeded(params.getQuizStore, params.saveQuizStore);
  const byId = new Map(store.questions.map((q) => [q.id, q]));
  for (const id of questionIds) {
    const q = byId.get(id);
    if (!q) continue;
    items[id] = {
      correctIndex: q.correct_index,
      explanation: q.explanation,
      wrongOptionsNote: q.wrong_options_note,
      reference: q.reference,
    };
  }

  return { dayDate: daily.dayDate, items };
}
