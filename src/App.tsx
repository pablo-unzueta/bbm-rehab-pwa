import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Calendar, Dumbbell, Timer } from 'lucide-react';
import type {
  ActiveWorkoutDraft,
  AppSettings,
  AppState,
  CompletedSession,
  ExerciseDef,
  GppLogEntry,
} from './types';
import { getDayPrescription } from './data/program';
import {
  createInitialState,
  loadStateFromIndexedDb,
  loadStateSync,
  requestPersistentStorage,
  saveState,
} from './utils/storage';
import {
  advanceCursorAfterSession,
  buildWorkoutDraft,
} from './utils/workoutFactory';
import {
  buildFlare24hSyncItem,
  buildGppSyncItem,
  buildSessionSyncItem,
  flushSyncQueue,
} from './utils/sheetsSync';
import { TodayView } from './components/TodayView';
import { ActiveWorkoutView } from './components/ActiveWorkoutView';
import { GppView } from './components/GppView';
import { ProgressView } from './components/ProgressView';
import { ProgramSettingsView } from './components/ProgramSettingsView';

type NavTab = 'today' | 'gpp' | 'progress' | 'program';

export const App: React.FC = () => {
  const [state, setState] = useState<AppState>(() => loadStateSync());
  const [tab, setTab] = useState<NavTab>('today');
  const [inWorkout, setInWorkout] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncing, setSyncing] = useState(false);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);

  // Hydrate from IndexedDB on mount (if IDB holds newer/fuller state) & ask iOS for persistent storage
  useEffect(() => {
    requestPersistentStorage();
    loadStateFromIndexedDb().then((idbState) => {
      if (!idbState) return;
      setState((current) => {
        if (
          idbState.sessions.length > current.sessions.length ||
          idbState.gppLogs.length > current.gppLogs.length
        ) {
          return idbState;
        }
        return current;
      });
    });
  }, []);

  // Persist every state change immediately to localStorage + IndexedDB
  useEffect(() => {
    saveState(state);
  }, [state]);

  // Track connectivity
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const runSync = useCallback(
    async (overrideState?: AppState) => {
      const target = overrideState ?? state;
      const url = target.settings.sheetsWebhookUrl.trim();
      if (!url || target.syncQueue.length === 0 || !navigator.onLine) return;

      setSyncing(true);
      const res = await flushSyncQueue(
        url,
        target.settings.sheetsSecretToken,
        target.syncQueue
      );
      setSyncing(false);

      if (res.syncedIds.length > 0) {
        const syncedSet = new Set(res.syncedIds);
        setState((prev) => ({
          ...prev,
          syncQueue: prev.syncQueue.filter((q) => !syncedSet.has(q.id)),
        }));
        setLastSyncMessage(
          `Synced ${res.syncedIds.length} item${res.syncedIds.length === 1 ? '' : 's'} to Google Sheets.`
        );
      } else if (res.error) {
        setLastSyncMessage(`Sync deferred: ${res.error}`);
      }
    },
    [state]
  );

  // Auto-flush queue when coming back online or when new items arrive
  useEffect(() => {
    if (
      isOnline &&
      !syncing &&
      state.settings.sheetsWebhookUrl.trim() &&
      state.syncQueue.length > 0
    ) {
      const timer = window.setTimeout(() => {
        runSync();
      }, 600);
      return () => window.clearTimeout(timer);
    }
  }, [isOnline, state.syncQueue.length, state.settings.sheetsWebhookUrl, syncing, runSync]);

  const startWorkout = (week: number, day: number) => {
    const draft = buildWorkoutDraft(week, day, state.sessions, state.settings);
    setState((prev) => ({ ...prev, activeDraft: draft }));
    setInWorkout(true);
  };

  const handleUpdateDraft = (next: ActiveWorkoutDraft) => {
    setState((prev) => ({ ...prev, activeDraft: next }));
  };

  const handleSaveOverride = (phase: number, slotId: string, exerciseId: string) => {
    const key = `p${phase}:${slotId}`;
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        phaseExerciseOverrides: {
          ...prev.settings.phaseExerciseOverrides,
          [key]: exerciseId,
        },
      },
    }));
  };

  const handleAddCustomExercise = (ex: ExerciseDef) => {
    setState((prev) => ({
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
    if (!state.activeDraft) return;
    const draft = state.activeDraft;
    const presc = getDayPrescription(draft.week, draft.day);

    let totalTonnage = 0;
    let totalReps = 0;
    for (const ex of draft.exercises) {
      for (const s of ex.sets) {
        if (!s.completed) continue;
        totalReps += s.reps;
        totalTonnage += (s.weight ?? 0) * s.reps;
      }
    }

    const completed: CompletedSession = {
      sessionId: draft.sessionId,
      completedAt: Date.now(),
      phase: draft.phase,
      week: draft.week,
      day: draft.day,
      title: presc.title,
      durationMin: payload.durationMin,
      sessionRpe: payload.sessionRpe,
      sessionAu: payload.durationMin * payload.sessionRpe,
      postPain: payload.postPain,
      functionOk: payload.functionOk,
      flare24h: 'pending',
      notes: payload.notes,
      exercises: draft.exercises,
      totalTonnage,
      totalReps,
    };

    const nextCursor = advanceCursorAfterSession(
      state.cursor,
      draft.week,
      draft.day,
      payload.phase1Decision
    );

    const syncItem = buildSessionSyncItem(completed);

    setState((prev) => ({
      ...prev,
      cursor: nextCursor,
      activeDraft: null,
      sessions: [completed, ...prev.sessions],
      syncQueue: prev.settings.sheetsWebhookUrl.trim()
        ? [...prev.syncQueue, syncItem]
        : prev.syncQueue,
    }));

    setInWorkout(false);
    setTab('today');
  };

  const handleAnswer24hFlare = (sessionId: string, status: 'ok' | 'flared') => {
    const syncItem = buildFlare24hSyncItem(sessionId, status);
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.sessionId === sessionId
          ? { ...s, flare24h: status, flareCheckedAt: Date.now() }
          : s
      ),
      syncQueue: prev.settings.sheetsWebhookUrl.trim()
        ? [...prev.syncQueue, syncItem]
        : prev.syncQueue,
    }));
  };

  const handleLogGpp = (
    entry: Omit<GppLogEntry, 'entryId' | 'completedAt' | 'synced'>
  ) => {
    const created: GppLogEntry = {
      ...entry,
      entryId: `gpp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      completedAt: Date.now(),
    };
    const syncItem = buildGppSyncItem(created);
    setState((prev) => ({
      ...prev,
      gppLogs: [created, ...prev.gppLogs],
      syncQueue: prev.settings.sheetsWebhookUrl.trim()
        ? [...prev.syncQueue, syncItem]
        : prev.syncQueue,
    }));
  };

  const handleDeleteGpp = (entryId: string) => {
    setState((prev) => ({
      ...prev,
      gppLogs: prev.gppLogs.filter((g) => g.entryId !== entryId),
    }));
  };

  const handleDeleteSession = (sessionId: string) => {
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((s) => s.sessionId !== sessionId),
    }));
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleTestWebhook = async (): Promise<string> => {
    const url = state.settings.sheetsWebhookUrl.trim();
    if (!url) return 'Enter a Web App URL first.';
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          kind: 'ping',
          token: state.settings.sheetsSecretToken.trim() || undefined,
        }),
      });
      if (!res.ok) return `Failed: HTTP ${res.status}`;
      const text = await res.text();
      try {
        const json = JSON.parse(text) as { ok?: boolean; message?: string; error?: string };
        if (json.ok === false) return `Error: ${json.error || 'Rejected'}`;
        return json.message || 'Connected! Ready to sync.';
      } catch {
        return 'Connected! (HTTP 200 OK)';
      }
    } catch (err) {
      return `Connection failed: ${(err as Error).message}`;
    }
  };

  if (inWorkout && state.activeDraft) {
    return (
      <ActiveWorkoutView
        draft={state.activeDraft}
        sessions={state.sessions}
        settings={state.settings}
        onUpdateDraft={handleUpdateDraft}
        onSaveOverride={handleSaveOverride}
        onAddCustomExercise={handleAddCustomExercise}
        onFinishSession={handleFinishSession}
        onExit={() => setInWorkout(false)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0f1115] text-[#f3f4f6] safe-top">
      {tab === 'today' && (
        <TodayView
          state={state}
          isOnline={isOnline}
          onStartNextWorkout={() => startWorkout(state.cursor.week, state.cursor.day)}
          onResumeDraft={() => setInWorkout(true)}
          onAnswer24hFlare={handleAnswer24hFlare}
          onOpenGpp={() => setTab('gpp')}
          onOpenProgram={() => setTab('program')}
        />
      )}

      {tab === 'gpp' && (
        <GppView
          state={state}
          onLogGpp={handleLogGpp}
          onDeleteGpp={handleDeleteGpp}
        />
      )}

      {tab === 'progress' && (
        <ProgressView
          state={state}
          onAnswer24hFlare={handleAnswer24hFlare}
          onDeleteSession={handleDeleteSession}
        />
      )}

      {tab === 'program' && (
        <ProgramSettingsView
          state={state}
          isOnline={isOnline}
          syncing={syncing}
          lastSyncMessage={lastSyncMessage}
          onStartSpecificDay={startWorkout}
          onSetCursor={(week, day) =>
            setState((prev) => ({
              ...prev,
              cursor: { ...prev.cursor, week, day },
            }))
          }
          onUpdateSettings={handleUpdateSettings}
          onManualSync={() => runSync()}
          onTestWebhook={handleTestWebhook}
          onImportState={(next) => setState(next)}
          onResetAllData={() => setState(createInitialState())}
        />
      )}

      {/* iOS-friendly Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-[#12151c]/95 backdrop-blur-md border-t border-[#232836] safe-bottom">
        <div className="max-w-lg mx-auto grid grid-cols-4 px-2 pt-2 pb-1">
          {[
            { id: 'today' as NavTab, label: 'Today', Icon: Dumbbell },
            { id: 'gpp' as NavTab, label: 'GPP', Icon: Timer },
            { id: 'progress' as NavTab, label: 'Progress', Icon: BarChart3 },
            { id: 'program' as NavTab, label: 'Program', Icon: Calendar },
          ].map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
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
