import {
  ONBOARDING_SECTION_KEYS,
  type OnboardingSectionKey,
  type UserOnboardingState,
} from '../types';
import { idbGetKV, idbSetKV } from './offlineDb';

const LOCAL_PREFIX = 'zad_onboarding_v1_';
const IDB_PREFIX = 'onboarding:';

const VALID_SECTION_SET = new Set<string>(ONBOARDING_SECTION_KEYS);

export function createEmptyOnboardingState(): UserOnboardingState {
  return {
    version: 1,
    mainTourCompleted: false,
    mainTourCompletedAt: null,
    seenSections: {},
    updatedAt: null,
  };
}

export function sanitizeOnboardingState(raw: unknown): UserOnboardingState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyOnboardingState();
  }
  const obj = raw as Record<string, unknown>;
  const seenSections: Partial<Record<OnboardingSectionKey, string>> = {};
  if (obj.seenSections && typeof obj.seenSections === 'object') {
    for (const [key, val] of Object.entries(
      obj.seenSections as Record<string, unknown>
    )) {
      if (VALID_SECTION_SET.has(key) && typeof val === 'string' && val.trim()) {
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

/**
 * دمج أحادي الاتجاه: أي خطوة أو قسم تم إنهاؤه لا يعود أبداً إلى غير مكتمل.
 */
export function mergeOnboardingStates(
  aRaw: unknown,
  bRaw: unknown
): UserOnboardingState {
  const a = sanitizeOnboardingState(aRaw);
  const b = sanitizeOnboardingState(bRaw);
  const seenSections: Partial<Record<OnboardingSectionKey, string>> = {
    ...a.seenSections,
  };
  for (const key of ONBOARDING_SECTION_KEYS) {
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
  const timestamps = [a.updatedAt, b.updatedAt].filter(
    (v): v is string => typeof v === 'string' && v.length > 0
  );
  timestamps.sort();
  return {
    version: 1,
    mainTourCompleted,
    mainTourCompletedAt,
    seenSections,
    updatedAt:
      timestamps.length > 0 ? timestamps[timestamps.length - 1] : null,
  };
}

export function readSyncLocalOnboardingState(
  userId: string
): UserOnboardingState {
  if (!userId) return createEmptyOnboardingState();
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFIX}${userId}`);
    if (!raw) return createEmptyOnboardingState();
    return sanitizeOnboardingState(JSON.parse(raw));
  } catch {
    return createEmptyOnboardingState();
  }
}

export async function loadLocalOnboardingState(
  userId: string
): Promise<UserOnboardingState> {
  if (!userId) return createEmptyOnboardingState();
  const lsState = readSyncLocalOnboardingState(userId);
  const idbRaw = await idbGetKV<UserOnboardingState>(`${IDB_PREFIX}${userId}`);
  const merged = mergeOnboardingStates(lsState, idbRaw);
  return merged;
}

export async function saveLocalOnboardingState(
  userId: string,
  state: UserOnboardingState
): Promise<void> {
  if (!userId) return;
  const sanitized = sanitizeOnboardingState(state);
  try {
    localStorage.setItem(`${LOCAL_PREFIX}${userId}`, JSON.stringify(sanitized));
  } catch {
    // Ignore localStorage quota errors
  }
  await idbSetKV(`${IDB_PREFIX}${userId}`, sanitized);
}
