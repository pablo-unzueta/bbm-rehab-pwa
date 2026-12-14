import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Dumbbell,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  ActiveGppTimerState,
  ActiveWorkoutDraft,
  AppSettings,
  AppState,
  CompletedSession,
  ExerciseDef,
  GppLogEntry,
  SyncQueueItem,
  WorkoutLocation,
} from './types';
import { getDayPrescription } from './data/program';
import {
  createInitialState,
  hasLocalStorageState,
  loadStateFromIndexedDb,
  loadStateSync,
  requestPersistentStorage,
  saveState,
} from './utils/storage';
import {
  advanceCursorAfterSession,
  buildWorkoutDraft,
  getOverrideKey,
} from './utils/workoutFactory';
import {
  buildFlare24hSyncItem,
  buildGppSyncItem,
  buildSessionSyncItem,
  flushSyncQueue,
  postAppsScriptPayload,
} from './utils/sheetsSync';
import { TodayView } from './components/TodayView';
import { ActiveWorkoutView } from './components/ActiveWorkoutView';
import { GppView } from './components/GppView';
import { ProgressView } from './components/ProgressView';
import { ProgramSettingsView } from './components/ProgramSettingsView';

type NavTab = 'today' | 'progress' | 'more';

const SYNC_BACKOFF_MS = [1_000, 4_000, 15_000, 60_000] as const;
const AUTO_SYNC_DEBOUNCE_MS = 600;

function isValidHttpsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    return new URL(trimmed).protocol === 'https:';
  } catch {
    return false;
  }
}

function shouldAdoptIdbState(
  current: AppState,
  idbState: AppState,
  hadLocalStorage: boolean
): boolean {
  if (!hadLocalStorage) return true;
  if (idbState.updatedAt > current.updatedAt) return true;
  if (idbState.updatedAt === 0 && current.updatedAt === 0) {
    if (idbState.sessions.length > current.sessions.length) return true;
    if (idbState.gppLogs.length > current.gppLogs.length) return true;
    if (idbState.activeDraft && !current.activeDraft) return true;
    if (idbState.activeGppTimer && !current.activeGppTimer) return true;
    if (
      idbState.settings.sheetsWebhookUrl.trim() &&
      !current.settings.sheetsWebhookUrl.trim()
    ) {
      return true;
    }
    if (
      Object.keys(idbState.settings.phaseExerciseOverrides).length >
      Object.keys(current.settings.phaseExerciseOverrides).length
    ) {
      return true;
    }
    if (
      idbState.settings.customExercises.length >
      current.settings.customExercises.length
    ) {
      return true;
    }
  }
  return false;
}

export interface AppProps {
  swUpdateReady?: boolean;
  onApplySwUpdate?: () => void;
}

export const App: React.FC<AppProps> = ({
  swUpdateReady = false,
  onApplySwUpdate,
}) => {
  const hadLocalOnBootRef = useRef<boolean | null>(null);
  if (hadLocalOnBootRef.current === null) {
    hadLocalOnBootRef.current = hasLocalStorageState();
  }

  const [state, setState] = useState<AppState>(() => loadStateSync());
  const [hydrated, setHydrated] = useState(false);
  const [tab, setTab] = useState<NavTab>('today');
  const [showGpp, setShowGpp] = useState(false);
  const [inWorkout, setInWorkout] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [onlineEpoch, setOnlineEpoch] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);
  const [dismissedSwBanner, setDismissedSwBanner] = useState(false);

  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  const mountedRef = useRef(true);
  const hydratedRef = useRef(false);
  const adoptedIdbRef = useRef(false);
  const syncingRef = useRef(false);
  const rerunRequestedRef = useRef(false);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const knownQueueIdsRef = useRef<Set<string>>(
    new Set(state.syncQueue.map((q) => q.id))
  );
  const prevWebhookUrlRef = useRef<string>(state.settings.sheetsWebhookUrl);
  const prevSecretTokenRef = useRef<string>(state.settings.sheetsSecretToken);
  const prevOnlineEpochRef = useRef<number>(0);
  const didInitialAutoFlushRef = useRef(false);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  // Cleanup mount flag & retry timers on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRetryTimer();
    };
  }, [clearRetryTimer]);

  // Every user/app state mutation stamps a strictly increasing updatedAt so edits,
  // deletes, resets, and imports always beat stale older store copies.
  const mutateState = useCallback((updater: (prev: AppState) => AppState) => {
    setState((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      const stamped: AppState = {
        ...next,
        updatedAt: Math.max(Date.now(), prev.updatedAt + 1),
      };
      stateRef.current = stamped;
      return stamped;
    });
  }, []);

  // Hydrate from IndexedDB on mount BEFORE any saveState() is permitted
  useEffect(() => {
    let cancelled = false;
    requestPersistentStorage();
    const hadLocal = hadLocalOnBootRef.current ?? false;

    loadStateFromIndexedDb()
      .then((idbState) => {
        if (cancelled) return;
        hydratedRef.current = true;

        if (idbState && shouldAdoptIdbState(stateRef.current, idbState, hadLocal)) {
          adoptedIdbRef.current = true;
          stateRef.current = idbState;
          setState(idbState);
        }
        setHydrated(true);
      })
      .catch(() => {
        if (cancelled) return;
        hydratedRef.current = true;
        setHydrated(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Persist every state change to localStorage + IndexedDB ONLY after hydration resolves
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (
      state.updatedAt === 0 &&
      !hadLocalOnBootRef.current &&
      !adoptedIdbRef.current
    ) {
      return;
    }
    void saveState(state);
  }, [state, hydrated]);

  // Track connectivity and wake sync engine on reconnect
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setOnlineEpoch((n) => n + 1);
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const runSync = useCallback(
    async (options?: { manual?: boolean; queueOverride?: SyncQueueItem[] }) => {
      const manual = options?.manual ?? false;
      const current = stateRef.current;
      const url = current.settings.sheetsWebhookUrl.trim();
      const token = current.settings.sheetsSecretToken;
      const queue = options?.queueOverride ?? current.syncQueue;

      if (!url || queue.length === 0) return;
      if (!isValidHttpsUrl(url)) {
        if (manual) {
          setLastSyncMessage('Sync failed: Webhook URL must start with https://');
        }
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (manual) {
          setLastSyncMessage('Offline — queued items will sync when back online.');
        }
        return;
      }

      if (syncingRef.current) {
        rerunRequestedRef.current = true;
        return;
      }

      if (manual) {
        retryCountRef.current = 0;
        clearRetryTimer();
      }

      prevWebhookUrlRef.current = current.settings.sheetsWebhookUrl;
      prevSecretTokenRef.current = current.settings.sheetsSecretToken;

      syncingRef.current = true;
      setSyncing(true);

      let res: Awaited<ReturnType<typeof flushSyncQueue>> | null = null;
      try {
        res = await flushSyncQueue(url, token, queue);
      } catch (err) {
        res = {
          syncedIds: [],
          failedCount: queue.length,
          error: (err as Error)?.message || 'Unexpected sync error',
        };
      } finally {
        syncingRef.current = false;
        if (mountedRef.current) {
          setSyncing(false);
        }
      }

      if (!mountedRef.current || !res) return;

      if (res.syncedIds.length > 0) {
        const syncedSet = new Set(res.syncedIds);
        mutateState((prev) => ({
          ...prev,
          syncQueue: prev.syncQueue.filter((q) => !syncedSet.has(q.id)),
          sessions: prev.sessions.map((s) =>
            syncedSet.has(`sync-session-${s.sessionId}`)
              ? { ...s, synced: true }
              : s
          ),
          gppLogs: prev.gppLogs.map((g) =>
            syncedSet.has(`sync-gpp-${g.entryId}`)
              ? { ...g, synced: true }
              : g
          ),
        }));
      }

      if (res.failedCount === 0 && res.syncedIds.length > 0) {
        retryCountRef.current = 0;
        clearRetryTimer();
        setLastSyncMessage(
          `Synced ${res.syncedIds.length} item${res.syncedIds.length === 1 ? '' : 's'} to Google Sheets.`
        );
      } else if (res.failedCount > 0) {
        const errorDetail = res.error || 'Unknown error';
        if (res.syncedIds.length > 0) {
          setLastSyncMessage(
            `Synced ${res.syncedIds.length} item${res.syncedIds.length === 1 ? '' : 's'}, ${res.failedCount} failed: ${errorDetail}`
          );
        } else {
          setLastSyncMessage(`Sync deferred: ${errorDetail}`);
        }

        const latestOnline =
          typeof navigator === 'undefined' || navigator.onLine !== false;
        const latestUrl = stateRef.current.settings.sheetsWebhookUrl;
        if (
          latestOnline &&
          isValidHttpsUrl(latestUrl) &&
          retryCountRef.current < SYNC_BACKOFF_MS.length
        ) {
          const delayMs = SYNC_BACKOFF_MS[retryCountRef.current];
          retryCountRef.current += 1;
          clearRetryTimer();
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            void runSync();
          }, delayMs);
        }
      }

      if (rerunRequestedRef.current) {
        rerunRequestedRef.current = false;
        const latest = stateRef.current;
        if (
          latest.syncQueue.length > 0 &&
          isValidHttpsUrl(latest.settings.sheetsWebhookUrl) &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          clearRetryTimer();
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            void runSync();
          }, 150);
        }
      }
    },
    [clearRetryTimer, mutateState]
  );

  // Auto-flush queue when coming back online, when new items arrive, or when URL/token changes
  // (never includes `syncing` in deps; retries use bounded exponential backoff 1s -> 4s -> 15s -> 60s)
  useEffect(() => {
    if (!hydrated) return;

    const currentIds = new Set(state.syncQueue.map((q) => q.id));
    let hasNewQueueItem = false;
    for (const id of currentIds) {
      if (!knownQueueIdsRef.current.has(id)) {
        hasNewQueueItem = true;
        break;
      }
    }
    knownQueueIdsRef.current = currentIds;

    const urlChanged =
      state.settings.sheetsWebhookUrl !== prevWebhookUrlRef.current;
    prevWebhookUrlRef.current = state.settings.sheetsWebhookUrl;

    const tokenChanged =
      state.settings.sheetsSecretToken !== prevSecretTokenRef.current;
    prevSecretTokenRef.current = state.settings.sheetsSecretToken;

    const cameOnline = onlineEpoch !== prevOnlineEpochRef.current;
    prevOnlineEpochRef.current = onlineEpoch;

    if (
      !isOnline ||
      state.syncQueue.length === 0 ||
      !isValidHttpsUrl(state.settings.sheetsWebhookUrl)
    ) {
      clearRetryTimer();
      if (state.syncQueue.length === 0 || cameOnline || urlChanged || tokenChanged) {
        retryCountRef.current = 0;
      }
      return;
    }

    const needsInitialFlush = !didInitialAutoFlushRef.current;
    const shouldResetAndFlush =
      hasNewQueueItem || urlChanged || tokenChanged || cameOnline || needsInitialFlush;

    if (shouldResetAndFlush) {
      didInitialAutoFlushRef.current = true;
      retryCountRef.current = 0;
      clearRetryTimer();

      if (syncingRef.current) {
        rerunRequestedRef.current = true;
      } else {
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          void runSync();
        }, AUTO_SYNC_DEBOUNCE_MS);
      }
    }
  }, [
    hydrated,
    isOnline,
    onlineEpoch,
    state.settings.sheetsWebhookUrl,
    state.settings.sheetsSecretToken,
    state.syncQueue,
    runSync,
    clearRetryTimer,
  ]);

  const unsyncedCount = useMemo(() => {
    const queuedIds = new Set(state.syncQueue.map((q) => q.id));
    const unsyncedSessions = state.sessions.filter(
      (s) => !s.synced && !queuedIds.has(`sync-session-${s.sessionId}`)
    ).length;
    const unsyncedGpp = state.gppLogs.filter(
      (g) => !g.synced && !queuedIds.has(`sync-gpp-${g.entryId}`)
    ).length;
    return unsyncedSessions + unsyncedGpp;
  }, [state.sessions, state.gppLogs, state.syncQueue]);

  const startWorkout = (week: number, day: number) => {
    const current = stateRef.current;
    const loc: WorkoutLocation = current.location === 'home' ? 'home' : 'gym';
    const draft = buildWorkoutDraft(
      week,
      day,
      current.sessions,
      current.settings,
      loc
    );
    mutateState((prev) => ({ ...prev, activeDraft: draft }));
    setShowGpp(false);
    setInWorkout(true);
  };

  const handleSwitchWorkoutLocation = (nextLoc: WorkoutLocation) => {
    mutateState((prev) => {
      const draft = prev.activeDraft;
      if (!draft) {
        return prev.location === nextLoc ? prev : { ...prev, location: nextLoc };
      }
      const completedSets = draft.exercises.reduce(
        (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
        0
      );
      if (completedSets > 0) {
        return prev;
      }
      if (draft.location === nextLoc && prev.location === nextLoc) {
        return prev;
      }
      const rebuilt = buildWorkoutDraft(
        draft.week,
        draft.day,
        prev.sessions,
        prev.settings,
        nextLoc
      );
      return {
        ...prev,
        location: nextLoc,
        activeDraft: rebuilt,
      };
    });
  };

  const handleUpdateDraft = (next: ActiveWorkoutDraft) => {
    mutateState((prev) => ({ ...prev, activeDraft: next }));
  };

  const handleDiscardDraft = () => {
    mutateState((prev) => ({ ...prev, activeDraft: null }));
    setInWorkout(false);
  };

  const handleUpdateActiveGppTimer = useCallback(
    (next: ActiveGppTimerState | null) => {
      mutateState((prev) => ({ ...prev, activeGppTimer: next }));
    },
    [mutateState]
  );

  const handleSaveOverride = (
    phase: number,
    slotId: string,
    exerciseId: string,
    location?: WorkoutLocation
  ) => {
    mutateState((prev) => {
      const loc: WorkoutLocation =
        location ?? prev.activeDraft?.location ?? prev.location ?? 'gym';
      const key = getOverrideKey(loc, phase, slotId);
      return {
        ...prev,
        settings: {
          ...prev.settings,
          phaseExerciseOverrides: {
            ...prev.settings.phaseExerciseOverrides,
            [key]: exerciseId,
          },
        },
      };
    });
  };

  const handleAddCustomExercise = (ex: ExerciseDef) => {
    mutateState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        customExercises: [...prev.settings.customExercises, ex],
      },
    }));
  };

  const handleFinishSession = (payload: {
    durationMin: number;
    sessionRpe: number;
    postPain: number;
    functionOk: boolean;
    notes: string;
    phase1Decision?: 'repeat' | 'advance_phase2';
  }) => {
    const current = stateRef.current;
    const draft = current.activeDraft;
    if (!draft) return;
    const loc: WorkoutLocation = draft.location ?? current.location ?? 'gym';
    const presc = getDayPrescription(draft.week, draft.day, loc);

    let totalTonnage = 0;
    let totalReps = 0;
    for (const ex of draft.exercises) {
      for (const s of ex.sets) {
        if (!s.completed) continue;
        const safeReps =
          typeof s.reps === 'number' && Number.isFinite(s.reps) && s.reps > 0
            ? s.reps
            : 0;
        const safeWeight =
          typeof s.weight === 'number' && Number.isFinite(s.weight) && s.weight > 0
            ? s.weight
            : 0;
        totalReps += safeReps;
        if (ex.loadType !== 'assisted') {
          const setTonnage = safeWeight * safeReps;
          if (Number.isFinite(setTonnage)) {
            totalTonnage += setTonnage;
          }
        }
      }
    }
    if (!Number.isFinite(totalTonnage)) totalTonnage = 0;
    if (!Number.isFinite(totalReps)) totalReps = 0;

    const safeDurationMin = Number.isFinite(payload.durationMin)
      ? Math.max(0, payload.durationMin)
      : 0;
    const safeSessionRpe = Number.isFinite(payload.sessionRpe)
      ? Math.min(10, Math.max(0, payload.sessionRpe))
      : 6;
    const safePostPain = Number.isFinite(payload.postPain)
      ? Math.min(10, Math.max(0, payload.postPain))
      : 0;

    const completed: CompletedSession = {
      sessionId: draft.sessionId,
      completedAt: Date.now(),
      phase: draft.phase,
      week: draft.week,
      day: draft.day,
      location: loc,
      title: presc.title,
      durationMin: safeDurationMin,
      sessionRpe: safeSessionRpe,
      sessionAu: safeDurationMin * safeSessionRpe,
      postPain: safePostPain,
      functionOk: payload.functionOk,
      flare24h: 'pending',
      notes: payload.notes,
      exercises: draft.exercises,
      totalTonnage,
      totalReps,
    };

    const syncItem = buildSessionSyncItem(completed);

    mutateState((prev) => {
      const nextCursor = advanceCursorAfterSession(
        prev.cursor,
        draft.week,
        draft.day,
        payload.phase1Decision
      );
      return {
        ...prev,
        cursor: nextCursor,
        activeDraft: null,
        sessions: [completed, ...prev.sessions],
        syncQueue: prev.settings.sheetsWebhookUrl.trim()
          ? [...prev.syncQueue, syncItem]
          : prev.syncQueue,
      };
    });

    setShowGpp(false);
    setInWorkout(false);
    setTab('today');
  };

  const handleAnswer24hFlare = (
    sessionId: string,
    status: 'ok' | 'flared' | 'dismissed'
  ) => {
    const syncItem =
      status === 'dismissed' ? null : buildFlare24hSyncItem(sessionId, status);
    mutateState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.sessionId === sessionId
          ? { ...s, flare24h: status, flareCheckedAt: Date.now() }
          : s
      ),
      syncQueue:
        syncItem && prev.settings.sheetsWebhookUrl.trim()
          ? [...prev.syncQueue, syncItem]
          : prev.syncQueue,
    }));
  };

  const handleLogGpp = (
    entry: Omit<GppLogEntry, 'entryId' | 'completedAt' | 'synced'>
  ) => {
    const created: GppLogEntry = {
      ...entry,
      location: entry.location ?? stateRef.current.location,
      durationMin: Number.isFinite(entry.durationMin)
        ? Math.max(0, entry.durationMin)
        : 0,
      rpe: Number.isFinite(entry.rpe)
        ? Math.min(10, Math.max(0, entry.rpe))
        : 6,
      entryId: `gpp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      completedAt: Date.now(),
    };
    const syncItem = buildGppSyncItem(created);
    mutateState((prev) => ({
      ...prev,
      gppLogs: [created, ...prev.gppLogs],
      syncQueue: prev.settings.sheetsWebhookUrl.trim()
        ? [...prev.syncQueue, syncItem]
        : prev.syncQueue,
    }));
  };

  const handleDeleteGpp = (entryId: string) => {
    mutateState((prev) => ({
      ...prev,
      gppLogs: prev.gppLogs.filter((g) => g.entryId !== entryId),
      syncQueue: prev.syncQueue.filter((q) => {
        if (q.id === `sync-gpp-${entryId}`) return false;
        if (
          q.kind === 'gpp' &&
          q.payload?.gpp &&
          typeof q.payload.gpp === 'object' &&
          (q.payload.gpp as { entryId?: unknown }).entryId === entryId
        ) {
          return false;
        }
        return true;
      }),
    }));
  };

  const handleDeleteSession = (sessionId: string) => {
    mutateState((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((s) => s.sessionId !== sessionId),
      syncQueue: prev.syncQueue.filter((q) => {
        if (q.id === `sync-session-${sessionId}`) return false;
        if (q.id.startsWith(`sync-flare-${sessionId}-`)) return false;
        if (q.kind === 'flare24h' && q.payload?.sessionId === sessionId) {
          return false;
        }
        if (
          q.kind === 'session' &&
          q.payload?.session &&
          typeof q.payload.session === 'object' &&
          (q.payload.session as { sessionId?: unknown }).sessionId === sessionId
        ) {
          return false;
        }
        return true;
      }),
    }));
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    stateRef.current = {
      ...stateRef.current,
      settings: { ...stateRef.current.settings, ...patch },
    };
    mutateState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleManualSync = useCallback(async () => {
    retryCountRef.current = 0;
    clearRetryTimer();
    await runSync({ manual: true });
  }, [clearRetryTimer, runSync]);

  const handleBackfillUnsynced = () => {
    const current = stateRef.current;
    const existingIds = new Set(current.syncQueue.map((q) => q.id));

    const missingSessions = [...current.sessions]
      .filter((s) => !s.synced && !existingIds.has(`sync-session-${s.sessionId}`))
      .sort((a, b) => a.completedAt - b.completedAt)
      .map((s) => buildSessionSyncItem(s));

    const missingGpp = [...current.gppLogs]
      .filter((g) => !g.synced && !existingIds.has(`sync-gpp-${g.entryId}`))
      .sort((a, b) => a.completedAt - b.completedAt)
      .map((g) => buildGppSyncItem(g));

    const toEnqueue = [...missingSessions, ...missingGpp];
    if (toEnqueue.length === 0) return;

    // Mark newly queued items known so the auto-flush effect doesn't double-trigger
    for (const item of toEnqueue) {
      knownQueueIdsRef.current.add(item.id);
    }

    const nextQueue = [...current.syncQueue, ...toEnqueue];
    stateRef.current = {
      ...current,
      syncQueue: nextQueue,
    };

    mutateState((prev) => {
      const prevIds = new Set(prev.syncQueue.map((q) => q.id));
      const fresh = toEnqueue.filter((item) => !prevIds.has(item.id));
      if (fresh.length === 0) return prev;
      return {
        ...prev,
        syncQueue: [...prev.syncQueue, ...fresh],
      };
    });

    void runSync({ manual: true, queueOverride: nextQueue });
  };

  const handleTestWebhook = async (
    overrideUrl?: string,
    overrideToken?: string
  ): Promise<string> => {
    const url = (overrideUrl ?? stateRef.current.settings.sheetsWebhookUrl).trim();
    const token = (
      overrideToken ?? stateRef.current.settings.sheetsSecretToken
    ).trim();

    if (!url) return 'Enter a Web App URL first.';
    if (!isValidHttpsUrl(url)) {
      return 'Webhook URL must start with https://';
    }

    const res = await postAppsScriptPayload(url, {
      kind: 'ping',
      token: token || undefined,
    });
    if (!res.ok) {
      return `Connection failed: ${res.error}`;
    }
    return res.message || 'Connected! Ready to sync.';
  };

  if (inWorkout && state.activeDraft) {
    return (
      <ActiveWorkoutView
        draft={state.activeDraft}
        cursorWeek={state.cursor.week}
        sessions={state.sessions}
        settings={state.settings}
        onUpdateDraft={handleUpdateDraft}
        onSaveOverride={handleSaveOverride}
        onAddCustomExercise={handleAddCustomExercise}
        onSwitchLocation={handleSwitchWorkoutLocation}
        onFinishSession={handleFinishSession}
        onExit={() => setInWorkout(false)}
      />
    );
  }

  const showSwUpdateBanner = Boolean(
    swUpdateReady &&
      onApplySwUpdate &&
      !dismissedSwBanner &&
      !inWorkout &&
      !state.activeGppTimer?.running
  );

  return (
    <div className="min-h-screen bg-[#0f1115] text-[#f3f4f6] safe-top">
      {/* Fixed iOS status-bar cover so scrolled content never collides with translucent bar */}
      <div
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 z-20 bg-[#0f1115]/95 backdrop-blur-md pointer-events-none"
        style={{ height: 'var(--safe-top)' }}
      />

      {showSwUpdateBanner && (
        <div className="max-w-lg mx-auto px-4 pt-2">
          <div className="flex items-center gap-2 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 px-3 py-2">
            <button
              type="button"
              onClick={onApplySwUpdate}
              className="flex-1 flex items-center gap-2 text-left text-xs font-bold text-emerald-200 active:scale-[0.99]"
            >
              <RefreshCw className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>New version ready — Tap to Update</span>
            </button>
            <button
              type="button"
              onClick={() => setDismissedSwBanner(true)}
              aria-label="Dismiss update banner"
              className="p-1 rounded-lg text-emerald-300/80 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {showGpp ? (
        <GppView
          state={state}
          onLogGpp={handleLogGpp}
          onDeleteGpp={handleDeleteGpp}
          onUpdateActiveGppTimer={handleUpdateActiveGppTimer}
          onBack={() => setShowGpp(false)}
        />
      ) : (
        <>
          {tab === 'today' && (
            <TodayView
              state={state}
              isOnline={isOnline}
              onSetLocation={(loc) =>
                mutateState((prev) =>
                  prev.location === loc ? prev : { ...prev, location: loc }
                )
              }
              onStartNextWorkout={() =>
                startWorkout(state.cursor.week, state.cursor.day)
              }
              onResumeDraft={() => {
                setShowGpp(false);
                setInWorkout(true);
              }}
              onDiscardDraft={handleDiscardDraft}
              onAnswer24hFlare={handleAnswer24hFlare}
              onOpenGpp={() => setShowGpp(true)}
              onOpenProgram={() => {
                setShowGpp(false);
                setTab('more');
              }}
            />
          )}

          {tab === 'progress' && (
            <ProgressView
              state={state}
              onAnswer24hFlare={handleAnswer24hFlare}
              onDeleteSession={handleDeleteSession}
            />
          )}

          {tab === 'more' && (
            <ProgramSettingsView
              state={state}
              isOnline={isOnline}
              syncing={syncing}
              lastSyncMessage={lastSyncMessage}
              unsyncedCount={unsyncedCount}
              onStartSpecificDay={startWorkout}
              onSetCursor={(week, day) =>
                mutateState((prev) => ({
                  ...prev,
                  cursor: { ...prev.cursor, week, day },
                }))
              }
              onUpdateSettings={handleUpdateSettings}
              onManualSync={handleManualSync}
              onTestWebhook={handleTestWebhook}
              onBackfillUnsynced={handleBackfillUnsynced}
              onImportState={(next) => {
                clearRetryTimer();
                retryCountRef.current = 0;
                mutateState((prev) => ({
                  ...next,
                  syncQueue: [],
                  settings: {
                    ...next.settings,
                    sheetsWebhookUrl: prev.settings.sheetsWebhookUrl,
                    sheetsSecretToken: prev.settings.sheetsSecretToken,
                  },
                }));
                setShowGpp(false);
                setInWorkout(false);
              }}
              onResetAllData={() => {
                clearRetryTimer();
                retryCountRef.current = 0;
                mutateState(() => createInitialState());
                setShowGpp(false);
                setInWorkout(false);
                setLastSyncMessage(null);
              }}
            />
          )}
        </>
      )}

      {/* Calm 3-Tab iOS Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-[#12151c]/95 backdrop-blur-md border-t border-[#232836] safe-bottom">
        <div className="max-w-lg mx-auto grid grid-cols-3 px-2 pt-2 pb-1">
          {[
            { id: 'today' as NavTab, label: 'Today', Icon: Dumbbell },
            { id: 'progress' as NavTab, label: 'Progress', Icon: BarChart3 },
            { id: 'more' as NavTab, label: 'More', Icon: SlidersHorizontal },
          ].map(({ id, label, Icon }) => {
            const active = showGpp ? id === 'today' : tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setShowGpp(false);
                  setTab(id);
                }}
                className={`flex flex-col items-center gap-1 py-1.5 rounded-2xl transition ${
                  active ? 'text-[#f43f5e]' : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.5]' : 'stroke-[2]'}`} />
                <span className="text-[11px] font-bold">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

export default App;
