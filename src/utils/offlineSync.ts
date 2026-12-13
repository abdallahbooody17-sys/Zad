import { mergeDailyQuizStates, saveQuizSnapshot } from './quizStorage';
import {
  idbCountSyncItems,
  idbDeleteSyncItem,
  idbDeleteSyncItemByDedupeKey,
  idbGetAllSyncItems,
  idbEnqueueSyncItem,
  idbUpdateSyncItem,
  loadOfflineDailyQuiz,
  loadOfflineGamification,
  loadQuranUserSnapshotFromIdb,
  saveOfflineDailyQuiz,
  saveOfflineGamification,
  saveQuranUserSnapshotToIdb,
  type OfflineSyncMutation,
} from './offlineDb';
import type {
  ClientDailyQuizState,
  GamificationSummary,
  QuizAnswerResponse,
  QuranBookmark,
} from '../types';

export interface OfflineSyncStatus {
  pendingCount: number;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface OfflineSyncCallbacks {
  onQuizSynced?: (
    daily: ClientDailyQuizState,
    summary: GamificationSummary
  ) => void;
  onGamificationSynced?: (summary: GamificationSummary) => void;
  onSyncCompleted?: (syncedCount: number) => void;
}

type SyncStatusListener = (status: OfflineSyncStatus) => void;

const listeners = new Set<SyncStatusListener>();
let currentStatus: OfflineSyncStatus = {
  pendingCount: 0,
  isSyncing: false,
  lastSyncedAt: null,
  lastError: null,
};

let activeSyncPromise: Promise<{ syncedCount: number; remainingCount: number }> | null =
  null;

function emitStatus(partial: Partial<OfflineSyncStatus>) {
  currentStatus = { ...currentStatus, ...partial };
  for (const listener of listeners) {
    try {
      listener(currentStatus);
    } catch {
      // Ignore listener error
    }
  }
}

export function getOfflineSyncStatus(): OfflineSyncStatus {
  return currentStatus;
}

export function subscribeSyncStatus(listener: SyncStatusListener): () => void {
  listeners.add(listener);
  listener(currentStatus);
  void refreshPendingSyncCount();
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshPendingSyncCount(): Promise<number> {
  const count = await idbCountSyncItems();
  emitStatus({ pendingCount: count });
  return count;
}

async function registerBackgroundSyncTag() {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    if (reg?.sync?.register) {
      await reg.sync.register('zad-offline-sync');
    }
  } catch {
    // Background Sync API optional in unsupported browsers
  }
}

export async function enqueueOfflineMutation(
  mutation: Omit<OfflineSyncMutation, 'id' | 'createdAt'>
): Promise<void> {
  const fullItem = {
    ...mutation,
    createdAt: new Date().toISOString(),
  } as Omit<OfflineSyncMutation, 'id'>;

  await idbEnqueueSyncItem(fullItem);
  await refreshPendingSyncCount();
  void registerBackgroundSyncTag();
}

export async function handleLocalBookmarkMutation(
  userKey: string,
  action:
    | {
        kind: 'update';
        id: string;
        patch: { title?: string | null; note?: string | null };
      }
    | { kind: 'delete'; id: string }
): Promise<boolean> {
  if (!action.id.startsWith('local-')) return false;
  const items = await idbGetAllSyncItems();
  const addItem = items.find(
    (item) =>
      item.type === 'quran_bookmark_add' &&
      item.userId === userKey &&
      item.payload.id === action.id
  );
  if (!addItem || addItem.id === undefined) {
    return false;
  }

  if (action.kind === 'delete') {
    await idbDeleteSyncItem(addItem.id);
    await refreshPendingSyncCount();
    return true;
  }

  if (addItem.type === 'quran_bookmark_add') {
    const updatedItem: OfflineSyncMutation = {
      ...addItem,
      payload: {
        ...addItem.payload,
        title:
          action.patch.title !== undefined
            ? action.patch.title
            : addItem.payload.title,
        note:
          action.patch.note !== undefined
            ? action.patch.note
            : addItem.payload.note,
      },
    };
    await idbUpdateSyncItem(updatedItem);
    return true;
  }
  return false;
}

export async function removePendingMutationByDedupeKey(
  dedupeKey: string
): Promise<boolean> {
  const deleted = await idbDeleteSyncItemByDedupeKey(dedupeKey);
  await refreshPendingSyncCount();
  return deleted;
}

function isOfflineOrNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return err instanceof TypeError || (err instanceof Error && /network|fetch/i.test(err.message));
}

export function triggerOfflineSync(
  getAuthHeaders: () => Promise<Record<string, string>>,
  callbacks?: OfflineSyncCallbacks
): Promise<{ syncedCount: number; remainingCount: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return refreshPendingSyncCount().then((remainingCount) => ({
      syncedCount: 0,
      remainingCount,
    }));
  }

  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    const initialItems = await idbGetAllSyncItems();
    if (initialItems.length === 0) {
      emitStatus({ pendingCount: 0, isSyncing: false, lastError: null });
      return { syncedCount: 0, remainingCount: 0 };
    }

    emitStatus({
      pendingCount: initialItems.length,
      isSyncing: true,
      lastError: null,
    });

    let syncedCount = 0;
    let lastError: string | null = null;
    const localBookmarkIdMap = new Map<string, QuranBookmark>();

    try {
      const headers = await getAuthHeaders();

      for (const item of initialItems) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          break;
        }
        if (item.id === undefined) continue;

        try {
          if (item.type === 'quiz_answer') {
            const res = await fetch('/api/quiz/answer', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...headers,
              },
              body: JSON.stringify({
                questionId: item.payload.questionId,
                selectedIndex: item.payload.selectedIndex,
              }),
            });

            if (res.status >= 500) {
              lastError = 'خادم المزامنة غير متاح مؤقتاً.';
              continue;
            }

            if (res.ok) {
              const data = (await res.json().catch(() => ({}))) as Partial<QuizAnswerResponse>;
              if (data.ok && data.daily && data.summary) {
                const existing = await loadOfflineDailyQuiz(
                  item.userId,
                  data.daily.dayDate
                );
                const merged = mergeDailyQuizStates(existing, data.daily);
                await saveOfflineDailyQuiz(item.userId, merged);
                saveQuizSnapshot(item.userId, merged);
                await saveOfflineGamification(item.userId, data.summary);
                callbacks?.onQuizSynced?.(merged, data.summary);
              }
              await idbDeleteSyncItem(item.id);
              syncedCount += 1;
            } else {
              // 4xx (e.g. already answered or invalid item): drop so it doesn't block queue
              await idbDeleteSyncItem(item.id);
            }
            continue;
          }

          if (item.type === 'gamification_action') {
            const res = await fetch('/api/gamification/action', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...headers,
              },
              body: JSON.stringify({ action: item.payload.action }),
            });
            if (res.status >= 500) {
              lastError = 'تعذر مزامنة النقاط مؤقتاً.';
              continue;
            }
            if (res.ok) {
              const data = (await res.json().catch(() => ({}))) as {
                summary?: GamificationSummary;
              };
              if (data.summary) {
                await saveOfflineGamification(item.userId, data.summary);
                callbacks?.onGamificationSynced?.(data.summary);
              }
              await idbDeleteSyncItem(item.id);
              syncedCount += 1;
            } else {
              await idbDeleteSyncItem(item.id);
            }
            continue;
          }

          if (item.type === 'quran_progress') {
            const res = await fetch('/api/quran/progress', {
              method: 'PUT',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...headers,
              },
              body: JSON.stringify(item.payload),
            });
            if (res.status >= 500) continue;
            await idbDeleteSyncItem(item.id);
            if (res.ok) syncedCount += 1;
            continue;
          }

          if (item.type === 'quran_bookmark_add') {
            const res = await fetch('/api/quran/bookmarks', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...headers,
              },
              body: JSON.stringify(item.payload),
            });
            if (res.status >= 500) continue;
            if (res.ok) {
              const data = (await res.json().catch(() => ({}))) as {
                bookmark?: QuranBookmark;
              };
              if (data.bookmark) {
                localBookmarkIdMap.set(item.payload.id, data.bookmark);
                // Replace local-bm-* in cached Quran user snapshot
                const snap = await loadQuranUserSnapshotFromIdb(item.userId);
                if (snap) {
                  const updatedSnap = {
                    ...snap,
                    bookmarks: snap.bookmarks.map((b) =>
                      b.id === item.payload.id ? data.bookmark! : b
                    ),
                    updatedAt: new Date().toISOString(),
                  };
                  await saveQuranUserSnapshotToIdb(item.userId, updatedSnap);
                }
              }
              await idbDeleteSyncItem(item.id);
              syncedCount += 1;
            } else {
              await idbDeleteSyncItem(item.id);
            }
            continue;
          }

          if (item.type === 'quran_bookmark_update') {
            const mapped = localBookmarkIdMap.get(item.payload.id);
            const targetId = mapped ? mapped.id : item.payload.id;
            if (targetId.startsWith('local-')) {
              // Still unresolved local ID; skip dropping
              continue;
            }
            const res = await fetch(
              `/api/quran/bookmarks/${encodeURIComponent(targetId)}`,
              {
                method: 'PATCH',
                credentials: 'same-origin',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Requested-With': 'XMLHttpRequest',
                  ...headers,
                },
                body: JSON.stringify({
                  title: item.payload.title,
                  note: item.payload.note,
                }),
              }
            );
            if (res.status >= 500) continue;
            await idbDeleteSyncItem(item.id);
            if (res.ok) syncedCount += 1;
            continue;
          }

          if (item.type === 'quran_bookmark_delete') {
            let res: Response;
            if (item.payload.id) {
              const mapped = localBookmarkIdMap.get(item.payload.id);
              const targetId = mapped ? mapped.id : item.payload.id;
              if (targetId.startsWith('local-')) {
                await idbDeleteSyncItem(item.id);
                continue;
              }
              res = await fetch(
                `/api/quran/bookmarks/id/${encodeURIComponent(targetId)}`,
                {
                  method: 'DELETE',
                  credentials: 'same-origin',
                  headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    ...headers,
                  },
                }
              );
            } else if (
              item.payload.surahNumber !== undefined &&
              item.payload.ayahNumber !== undefined
            ) {
              res = await fetch(
                `/api/quran/bookmarks/${item.payload.surahNumber}/${item.payload.ayahNumber}`,
                {
                  method: 'DELETE',
                  credentials: 'same-origin',
                  headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    ...headers,
                  },
                }
              );
            } else {
              await idbDeleteSyncItem(item.id);
              continue;
            }
            if (res.status >= 500) continue;
            await idbDeleteSyncItem(item.id);
            if (res.ok) syncedCount += 1;
            continue;
          }

          if (item.type === 'quran_favorite_add') {
            const res = await fetch('/api/quran/favorites', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...headers,
              },
              body: JSON.stringify(item.payload),
            });
            if (res.status >= 500) continue;
            await idbDeleteSyncItem(item.id);
            if (res.ok) syncedCount += 1;
            continue;
          }

          if (item.type === 'quran_favorite_remove') {
            const res = await fetch(
              `/api/quran/favorites/${item.payload.surahNumber}/${item.payload.ayahNumber}`,
              {
                method: 'DELETE',
                credentials: 'same-origin',
                headers: {
                  'X-Requested-With': 'XMLHttpRequest',
                  ...headers,
                },
              }
            );
            if (res.status >= 500) continue;
            await idbDeleteSyncItem(item.id);
            if (res.ok) syncedCount += 1;
            continue;
          }

          if (item.type === 'quran_settings') {
            const res = await fetch('/api/quran/settings', {
              method: 'PUT',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...headers,
              },
              body: JSON.stringify(item.payload),
            });
            if (res.status >= 500) continue;
            await idbDeleteSyncItem(item.id);
            if (res.ok) syncedCount += 1;
            continue;
          }
        } catch (err) {
          if (isOfflineOrNetworkError(err)) {
            lastError = 'تم تعليق المزامنة لعدم توفر اتصال.';
            break;
          }
        }
      }
    } finally {
      const remainingCount = await idbCountSyncItems();
      emitStatus({
        pendingCount: remainingCount,
        isSyncing: false,
        lastSyncedAt: syncedCount > 0 ? new Date().toISOString() : currentStatus.lastSyncedAt,
        lastError,
      });
      activeSyncPromise = null;

      if (syncedCount > 0) {
        callbacks?.onSyncCompleted?.(syncedCount);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('zad-sync-complete', {
              detail: { syncedCount, remainingCount },
            })
          );
        }
      }
    }

    const remainingCount = await idbCountSyncItems();
    return { syncedCount, remainingCount };
  })();

  return activeSyncPromise;
}

/**
 * Computes deterministic optimistic offline gamification summary update
 * so user points stay accurate offline while awaiting server reconciliation.
 */
export async function applyOptimisticOfflinePoints(
  userId: string,
  pointsDelta: number,
  label: string,
  actionKey: string
): Promise<GamificationSummary> {
  const existing = await loadOfflineGamification(userId);
  const currentPoints = existing?.points ?? 0;
  const nextPoints = Math.max(0, currentPoints + pointsDelta);
  const goalTarget = existing?.goal_target ?? 5000;
  const goalPercent = Math.min(100, Math.round((nextPoints / goalTarget) * 100));
  const nowIso = new Date().toISOString();

  const nextSummary: GamificationSummary = {
    points: nextPoints,
    badge_title: existing?.badge_title || 'طالب علم مجتهد',
    next_badge_title: existing?.next_badge_title ?? null,
    points_to_next_badge: Math.max(0, (existing?.points_to_next_badge ?? 0) - pointsDelta),
    progress_percent: existing?.progress_percent ?? 0,
    goal_target: goalTarget,
    goal_progress_percent: goalPercent,
    points_to_goal: Math.max(0, goalTarget - nextPoints),
    goal_reached: nextPoints >= goalTarget,
    goal_5000_reached_at:
      existing?.goal_5000_reached_at ??
      (nextPoints >= goalTarget ? nowIso : null),
    last_achievement_label: pointsDelta > 0 ? label : existing?.last_achievement_label ?? null,
    last_achievement_at: pointsDelta > 0 ? nowIso : existing?.last_achievement_at ?? null,
    referral_code: existing?.referral_code || '',
    referred_by: existing?.referred_by ?? null,
    referrals_count: existing?.referrals_count ?? 0,
    streak_days: existing?.streak_days ?? 1,
    can_claim_daily_checkin:
      actionKey === 'daily_checkin'
        ? false
        : existing?.can_claim_daily_checkin ?? false,
    push_bonus_awarded:
      actionKey === 'enable_push'
        ? true
        : existing?.push_bonus_awarded ?? false,
    transactions:
      pointsDelta > 0
        ? [
            {
              id: `offline-tx-${Date.now()}`,
              action_key: actionKey,
              label: `${label} (بانتظار المزامنة)`,
              points: pointsDelta,
              created_at: nowIso,
            },
            ...(existing?.transactions || []),
          ].slice(0, 30)
        : existing?.transactions || [],
    leaderboard: existing?.leaderboard || [],
    source: existing?.source || 'server-store',
  };

  await saveOfflineGamification(userId, nextSummary);
  return nextSummary;
}
