import { useCallback, useEffect, useRef, useState } from 'react';
import type { OnboardingSectionKey, UserOnboardingState } from '../types';
import {
  createEmptyOnboardingState,
  loadLocalOnboardingState,
  mergeOnboardingStates,
  readSyncLocalOnboardingState,
  saveLocalOnboardingState,
} from '../utils/onboardingStorage';

interface UseOnboardingOptions {
  userId: string | null;
  getAuthHeaders: () => Promise<Record<string, string>>;
  showWelcomeModal: boolean;
  isModalBlocked: boolean;
}

export function useOnboarding({
  userId,
  getAuthHeaders,
  showWelcomeModal,
  isModalBlocked,
}: UseOnboardingOptions) {
  const [state, setState] = useState<UserOnboardingState>(() =>
    createEmptyOnboardingState()
  );
  const [loaded, setLoaded] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const stateRef = useRef<UserOnboardingState>(state);
  stateRef.current = state;
  const userIdRef = useRef<string | null>(userId);
  userIdRef.current = userId;
  const reqSeqRef = useRef(0);

  const syncPatchToServer = useCallback(
    async (
      targetUserId: string,
      payload: {
        mainTourCompleted?: boolean;
        state?: UserOnboardingState;
      }
    ) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/onboarding/state', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          state?: UserOnboardingState;
        } | null;
        if (data?.state && userIdRef.current === targetUserId) {
          const merged = mergeOnboardingStates(stateRef.current, data.state);
          stateRef.current = merged;
          setState(merged);
          void saveLocalOnboardingState(targetUserId, merged);
        }
      } catch {
        // Non-fatal: local cache keeps state and syncs later
      }
    },
    [getAuthHeaders]
  );

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    setIsOpen(false);

    if (!userId) {
      const empty = createEmptyOnboardingState();
      stateRef.current = empty;
      setState(empty);
      setLoaded(false);
      return;
    }

    setLoaded(false);
    const immediateLocal = readSyncLocalOnboardingState(userId);
    stateRef.current = immediateLocal;
    setState(immediateLocal);

    let cancelled = false;
    void (async () => {
      const fullLocal = await loadLocalOnboardingState(userId);
      if (cancelled || reqSeqRef.current !== seq) return;
      const baseMerged = mergeOnboardingStates(stateRef.current, fullLocal);
      stateRef.current = baseMerged;
      setState(baseMerged);

      let serverState: UserOnboardingState | null = null;
      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          const headers = await getAuthHeaders();
          const res = await fetch('/api/onboarding/state', {
            credentials: 'same-origin',
            cache: 'no-store',
            headers,
          });
          if (res.ok) {
            const data = (await res.json().catch(() => null)) as {
              state?: UserOnboardingState;
            } | null;
            if (data?.state) {
              serverState = data.state;
            }
          }
        } catch {
          // Offline or transient network error; fall back to local cache
        }
      }

      if (cancelled || reqSeqRef.current !== seq) return;

      if (serverState) {
        const merged = mergeOnboardingStates(baseMerged, serverState);
        stateRef.current = merged;
        setState(merged);
        void saveLocalOnboardingState(userId, merged);

        if (
          (baseMerged.mainTourCompleted && !serverState.mainTourCompleted) ||
          Object.keys(baseMerged.seenSections).some(
            (k) => !serverState?.seenSections?.[k as OnboardingSectionKey]
          )
        ) {
          void syncPatchToServer(userId, { state: merged });
        }
      } else {
        void saveLocalOnboardingState(userId, baseMerged);
      }

      setLoaded(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, getAuthHeaders, syncPatchToServer]);

  useEffect(() => {
    if (!userId) return;
    const onOnline = () => {
      void syncPatchToServer(userId, { state: stateRef.current });
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [userId, syncPatchToServer]);

  useEffect(() => {
    if (!userId || !loaded || showWelcomeModal || isModalBlocked) {
      return;
    }
    if (!state.mainTourCompleted) {
      setIsOpen(true);
    }
  }, [userId, loaded, showWelcomeModal, isModalBlocked, state.mainTourCompleted]);

  const completeOnboarding = useCallback(() => {
    const activeUserId = userIdRef.current;
    const nowIso = new Date().toISOString();
    const next: UserOnboardingState = {
      ...stateRef.current,
      mainTourCompleted: true,
      mainTourCompletedAt: stateRef.current.mainTourCompletedAt || nowIso,
      updatedAt: nowIso,
    };
    stateRef.current = next;
    setState(next);
    setIsOpen(false);
    if (activeUserId) {
      void saveLocalOnboardingState(activeUserId, next);
      void syncPatchToServer(activeUserId, {
        mainTourCompleted: true,
        state: next,
      });
    }
  }, [syncPatchToServer]);

  return {
    loaded,
    isOpen,
    completeOnboarding,
  };
}
