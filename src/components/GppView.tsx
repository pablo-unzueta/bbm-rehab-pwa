import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Dumbbell,
  Flame,
  Home,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  ActiveGppTimerState,
  AppState,
  GppLogEntry,
  GppPrescription,
  WorkoutLocation,
} from '../types';
import { getGppForWeek, getPhaseForWeek } from '../data/program';
import { formatClock } from '../utils/pacing';
import {
  playEasyCue,
  playFinishChime,
  playSprintCue,
  unlockAudio,
} from '../utils/audio';

export interface GppViewProps {
  state: AppState;
  onLogGpp: (entry: Omit<GppLogEntry, 'entryId' | 'completedAt' | 'synced'>) => void;
  onDeleteGpp: (entryId: string) => void;
  onUpdateActiveGppTimer?: (next: ActiveGppTimerState | null) => void;
  onBack?: () => void;
}

function getHiitPhase(
  elapsedSec: number,
  cfg: NonNullable<GppPrescription['hiitConfig']>
): {
  stage: 'warmup' | 'sprint' | 'easy' | 'done';
  round: number;
  stageRemainingSec: number;
  stageElapsedSec: number;
  totalSec: number;
} {
  const intervalLen = cfg.sprintSec + cfg.easySec;
  const totalSec = cfg.warmupSec + cfg.rounds * intervalLen;

  if (elapsedSec >= totalSec) {
    return {
      stage: 'done',
      round: cfg.rounds,
      stageRemainingSec: 0,
      stageElapsedSec: Math.max(0, elapsedSec - totalSec),
      totalSec,
    };
  }
  if (elapsedSec < cfg.warmupSec) {
    return {
      stage: 'warmup',
      round: 0,
      stageRemainingSec: Math.ceil(cfg.warmupSec - elapsedSec),
      stageElapsedSec: Math.max(0, elapsedSec),
      totalSec,
    };
  }
  const intoIntervals = elapsedSec - cfg.warmupSec;
  const roundIdx = Math.floor(intoIntervals / intervalLen);
  const inRound = intoIntervals % intervalLen;
  if (inRound < cfg.sprintSec) {
    return {
      stage: 'sprint',
      round: roundIdx + 1,
      stageRemainingSec: Math.ceil(cfg.sprintSec - inRound),
      stageElapsedSec: inRound,
      totalSec,
    };
  }
  return {
    stage: 'easy',
    round: roundIdx + 1,
    stageRemainingSec: Math.ceil(intervalLen - inRound),
    stageElapsedSec: inRound - cfg.sprintSec,
    totalSec,
  };
}

function resolvePrescription(
  prescriptionId: string,
  week: number,
  location: WorkoutLocation
): GppPrescription | null {
  const exact = getGppForWeek(week, location).find((p) => p.id === prescriptionId);
  if (exact) return exact;
  for (const probeWeek of [1, 4, 9, 11]) {
    const found = getGppForWeek(probeWeek, location).find((p) => p.id === prescriptionId);
    if (found) return found;
  }
  return null;
}

export const GppView: React.FC<GppViewProps> = ({
  state,
  onLogGpp,
  onDeleteGpp,
  onUpdateActiveGppTimer,
  onBack,
}) => {
  const currentWeek = state.cursor.week;
  const currentPhase = getPhaseForWeek(currentWeek);
  const location: WorkoutLocation = state.location === 'home' ? 'home' : 'gym';

  const prescriptions = useMemo(
    () => getGppForWeek(currentWeek, location),
    [currentWeek, location]
  );
  const weekLogs = useMemo(
    () =>
      state.gppLogs
        .filter((g) => g.week === currentWeek)
        .sort((a, b) => b.completedAt - a.completedAt),
    [state.gppLogs, currentWeek]
  );

  // Fallback local timer state when App.tsx hasn't wired onUpdateActiveGppTimer
  const [localTimer, setLocalTimer] = useState<ActiveGppTimerState | null>(
    () => state.activeGppTimer ?? null
  );
  const timerState: ActiveGppTimerState | null = onUpdateActiveGppTimer
    ? state.activeGppTimer
    : localTimer;

  const timerStateRef = useRef<ActiveGppTimerState | null>(timerState);
  timerStateRef.current = timerState;

  const setTimerState = useCallback(
    (
      updater:
        | ActiveGppTimerState
        | null
        | ((prev: ActiveGppTimerState | null) => ActiveGppTimerState | null)
    ) => {
      const next =
        typeof updater === 'function' ? updater(timerStateRef.current) : updater;
      timerStateRef.current = next;
      if (onUpdateActiveGppTimer) {
        onUpdateActiveGppTimer(next);
      } else {
        setLocalTimer(next);
      }
    },
    [onUpdateActiveGppTimer]
  );

  const activePrescription = useMemo(
    () =>
      timerState
        ? resolvePrescription(timerState.prescriptionId, timerState.week, location)
        : null,
    [timerState?.prescriptionId, timerState?.week, location]
  );

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pendingReplace, setPendingReplace] = useState<GppPrescription | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const lastStageRef = useRef<string>('');
  const finishAlertedRef = useRef(false);
  const timerSectionRef = useRef<HTMLElement | null>(null);

  const isRunning = Boolean(timerState?.running && activePrescription);

  // Local 250ms tick ONLY while running (never writes to IDB/AppState on ticks)
  useEffect(() => {
    if (!isRunning) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isRunning]);

  const totalTargetSec = useMemo(() => {
    if (!activePrescription) return 0;
    if (activePrescription.timerMode === 'hiit' && activePrescription.hiitConfig) {
      const cfg = activePrescription.hiitConfig;
      return cfg.warmupSec + cfg.rounds * (cfg.sprintSec + cfg.easySec);
    }
    return activePrescription.durationMin * 60;
  }, [activePrescription]);

  const rawElapsedSec = useMemo(() => {
    if (!timerState || !activePrescription) return 0;
    const live =
      timerState.running && timerState.resumedAtMs
        ? Math.max(0, (nowMs - timerState.resumedAtMs) / 1000)
        : 0;
    return Math.max(0, timerState.elapsedBeforePauseSec + live);
  }, [timerState, activePrescription, nowMs]);

  const elapsedSec =
    totalTargetSec > 0 ? Math.min(rawElapsedSec, totalTargetSec) : rawElapsedSec;
  const remainingSec = Math.max(0, Math.ceil(totalTargetSec - elapsedSec));
  const isTimerFinished = Boolean(
    timerState && activePrescription && totalTargetSec > 0 && elapsedSec >= totalTargetSec
  );

  const hiitInfo =
    activePrescription?.timerMode === 'hiit' && activePrescription.hiitConfig
      ? getHiitPhase(elapsedSec, activePrescription.hiitConfig)
      : null;

  // Audio cues for latest reached HIIT stage + clean auto-stop & clamp at target completion
  useEffect(() => {
    if (!timerState || !activePrescription || !timerState.running) return;

    if (totalTargetSec > 0 && rawElapsedSec >= totalTargetSec) {
      if (!finishAlertedRef.current) {
        finishAlertedRef.current = true;
        playFinishChime(state.settings.soundEnabled);
      }
      if (hiitInfo) {
        lastStageRef.current = `done-${hiitInfo.round}`;
      }
      setTimerState((prev) =>
        prev && prev.running
          ? {
              ...prev,
              running: false,
              elapsedBeforePauseSec: totalTargetSec,
              resumedAtMs: null,
            }
          : prev
      );
      return;
    }

    if (hiitInfo) {
      const key = `${hiitInfo.stage}-${hiitInfo.round}`;
      if (lastStageRef.current && lastStageRef.current !== key) {
        // Only chime when transitioning near the stage boundary (suppress stale mid-stage lock-jumps)
        if (hiitInfo.stageElapsedSec <= 3) {
          if (hiitInfo.stage === 'sprint') {
            playSprintCue(state.settings.soundEnabled);
          } else if (hiitInfo.stage === 'easy') {
            playEasyCue(state.settings.soundEnabled);
          }
        }
      }
      lastStageRef.current = key;
    }
  }, [
    timerState,
    activePrescription,
    hiitInfo,
    rawElapsedSec,
    totalTargetSec,
    state.settings.soundEnabled,
    setTimerState,
  ]);

  const scrollTimerIntoView = () => {
    window.requestAnimationFrame(() => {
      if (timerSectionRef.current) {
        timerSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  };

  const commitOpenTimer = (p: GppPrescription) => {
    unlockAudio();
    lastStageRef.current = '';
    finishAlertedRef.current = false;
    setPendingReplace(null);
    setNowMs(Date.now());
    setTimerState({
      prescriptionId: p.id,
      week: currentWeek,
      running: false,
      elapsedBeforePauseSec: 0,
      resumedAtMs: null,
      reps: 0,
      rpe: p.timerMode === 'hiit' ? 9 : 7,
      notes: p.suggestedExercises?.[0] ?? '',
      skippedWarmupSec: 0,
    });
    scrollTimerIntoView();
  };

  const openTimerFor = (p: GppPrescription) => {
    if (timerState && activePrescription) {
      if (timerState.prescriptionId === p.id) {
        setPendingReplace(null);
        scrollTimerIntoView();
        return;
      }
      const hasProgress =
        timerState.running || elapsedSec > 0 || timerState.reps > 0;
      if (hasProgress) {
        setPendingReplace(p);
        return;
      }
    }
    commitOpenTimer(p);
  };

  const toggleRun = () => {
    if (!timerState || !activePrescription) return;
    unlockAudio();
    const now = Date.now();
    setNowMs(now);
    if (timerState.running) {
      setTimerState({
        ...timerState,
        running: false,
        elapsedBeforePauseSec: elapsedSec,
        resumedAtMs: null,
      });
    } else if (isTimerFinished) {
      lastStageRef.current = '';
      finishAlertedRef.current = false;
      setTimerState({
        ...timerState,
        running: true,
        elapsedBeforePauseSec: 0,
        resumedAtMs: now,
        skippedWarmupSec: 0,
      });
    } else {
      setTimerState({
        ...timerState,
        running: true,
        resumedAtMs: now,
      });
    }
  };

  const skipHiitWarmup = () => {
    if (!timerState || !activePrescription?.hiitConfig) return;
    const warmupSec = activePrescription.hiitConfig.warmupSec;
    if (elapsedSec >= warmupSec) return;
    const now = Date.now();
    const skippedDelta = Math.max(0, warmupSec - elapsedSec);
    setNowMs(now);
    lastStageRef.current = 'warmup-0';
    setTimerState((prev) =>
      prev
        ? {
            ...prev,
            elapsedBeforePauseSec: warmupSec,
            resumedAtMs: prev.running ? now : null,
            skippedWarmupSec: (prev.skippedWarmupSec ?? 0) + skippedDelta,
          }
        : null
    );
  };

  const handleSaveTimerLog = () => {
    if (!timerState || !activePrescription) return;
    const skipped = timerState.skippedWarmupSec ?? 0;
    const actualWorkedSec = Math.max(0, elapsedSec - skipped);
    const fallbackSec = Math.max(60, totalTargetSec - skipped);
    const loggedMins = Math.max(
      1,
      Math.round((actualWorkedSec > 30 ? actualWorkedSec : fallbackSec) / 60)
    );
    const logWeek = timerState.week;
    onLogGpp({
      phase: getPhaseForWeek(logWeek),
      week: logWeek,
      location,
      prescriptionId: activePrescription.id,
      category: activePrescription.category,
      title: activePrescription.title,
      durationMin: loggedMins,
      totalReps:
        activePrescription.timerMode === 'amrap' || timerState.reps > 0
          ? timerState.reps
          : undefined,
      rpe: timerState.rpe,
      notes: timerState.notes.trim(),
    });
    setPendingReplace(null);
    setTimerState(null);
  };

  const getBestAmrapReps = (prescriptionId: string): number | null => {
    const matches = state.gppLogs
      .filter((g) => g.prescriptionId === prescriptionId && (g.totalReps ?? 0) > 0)
      .map((g) => g.totalReps as number);
    return matches.length > 0 ? Math.max(...matches) : null;
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-3 pb-28 space-y-4">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-300 hover:text-white py-1 -ml-1 active:scale-95 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Today
        </button>
      )}

      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-widest text-rose-400">
            Phase {currentPhase} · Week {currentWeek} · Off-Day Conditioning
          </p>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#171a21] border border-[#2a303d] text-[11px] font-semibold text-gray-300 shrink-0">
            {location === 'home' ? (
              <>
                <Home className="w-3 h-3 text-sky-400" />
                Home
              </>
            ) : (
              <>
                <Dumbbell className="w-3 h-3 text-rose-400" />
                Gym
              </>
            )}
          </span>
        </div>
        <h1 className="text-2xl font-extrabold text-white tracking-tight mt-0.5">
          Express GPP &amp; Timers
        </h1>
        <p className="text-xs text-gray-400 mt-1">
          {location === 'home'
            ? 'Home-friendly conditioning & accessories sized to finish inside 30 min.'
            : 'Sized to finish inside 30 min (20–25m LISS, 4m+16m HIIT, 6m AMRAPs per BBM’s time-crunch guide).'}
        </p>
      </div>

      {/* Active Interactive GPP Timer Panel */}
      {timerState && activePrescription && (
        <section
          ref={timerSectionRef}
          className={`p-5 rounded-3xl border space-y-4 shadow-xl transition-colors scroll-mt-4 ${
            hiitInfo?.stage === 'sprint'
              ? 'bg-rose-950/60 border-rose-500'
              : hiitInfo?.stage === 'easy' || isTimerFinished
              ? 'bg-emerald-950/40 border-emerald-500/60'
              : 'bg-[#171a21] border-rose-500/50'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                {hiitInfo
                  ? hiitInfo.stage === 'warmup'
                    ? 'HIIT · Easy Warm-Up (4 min)'
                    : hiitInfo.stage === 'sprint'
                    ? `HIIT · Round ${hiitInfo.round}/${activePrescription.hiitConfig?.rounds} · SPRINT!`
                    : hiitInfo.stage === 'easy'
                    ? `HIIT · Round ${hiitInfo.round}/${activePrescription.hiitConfig?.rounds} · Easy Spin`
                    : 'HIIT Complete!'
                  : isTimerFinished
                  ? `${activePrescription.title} · Complete!`
                  : `${activePrescription.title} · ${activePrescription.rpeTarget}`}
              </span>
              <h2 className="text-lg font-bold text-white">{activePrescription.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingReplace(null);
                setTimerState(null);
              }}
              className="text-xs font-semibold text-gray-400 px-2.5 py-1 rounded-lg bg-[#20242e]"
            >
              Close
            </button>
          </div>

          {/* Big Clock Readout */}
          <div className="text-center py-2">
            <p className="text-6xl font-black tracking-tight text-white tnum">
              {hiitInfo ? formatClock(hiitInfo.stageRemainingSec) : formatClock(remainingSec)}
            </p>
            <p className="text-xs text-gray-400 mt-1 tnum">
              {hiitInfo
                ? `Total remaining: ${formatClock(
                    Math.max(0, hiitInfo.totalSec - Math.floor(elapsedSec))
                  )}`
                : `Elapsed: ${formatClock(elapsedSec)} / ${formatClock(totalTargetSec)}`}
            </p>

            {hiitInfo?.stage === 'warmup' && (
              <button
                type="button"
                onClick={skipHiitWarmup}
                className="mt-2 px-3 py-1 rounded-full bg-[#20242e] border border-[#343c4e] text-[11px] font-semibold text-gray-300"
              >
                Skip Warm-Up → Round 1 Sprint
              </button>
            )}
          </div>

          {/* HIIT Round Dots */}
          {hiitInfo && activePrescription.hiitConfig && (
            <div className="flex justify-center gap-1.5">
              {Array.from({ length: activePrescription.hiitConfig.rounds }).map((_, i) => {
                const rNum = i + 1;
                const done = hiitInfo.stage === 'done' || hiitInfo.round > rNum;
                const active = !done && hiitInfo.round === rNum;
                return (
                  <span
                    key={rNum}
                    className={`h-2.5 rounded-full transition-all ${
                      done
                        ? 'w-2.5 bg-emerald-400'
                        : active
                        ? 'w-6 bg-rose-500'
                        : 'w-2.5 bg-[#2c3344]'
                    }`}
                  />
                );
              })}
            </div>
          )}

          {/* Timer Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleRun}
              className="flex-1 py-3.5 rounded-2xl bg-[#e11d48] text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-95"
            >
              {timerState.running ? (
                <>
                  <Pause className="w-4 h-4 fill-current" /> Pause
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />{' '}
                  {isTimerFinished
                    ? 'Restart Timer'
                    : elapsedSec > 0
                    ? 'Resume'
                    : 'Start Timer'}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                lastStageRef.current = '';
                finishAlertedRef.current = false;
                setNowMs(Date.now());
                setTimerState({
                  ...timerState,
                  running: false,
                  elapsedBeforePauseSec: 0,
                  resumedAtMs: null,
                  skippedWarmupSec: 0,
                });
              }}
              className="p-3.5 rounded-2xl bg-[#20242e] border border-[#2a303d] text-gray-300 active:scale-95"
              aria-label="Reset timer"
            >
              <RotateCcw className="w-5 h-5" />
            </button>
          </div>

          {/* AMRAP / Sets Rep Tally */}
          {(activePrescription.timerMode === 'amrap' ||
            activePrescription.timerMode === 'sets') && (
            <div className="p-3.5 rounded-2xl bg-[#101319] border border-[#262d3b] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-300">Total Reps Tally</span>
                <span className="text-2xl font-extrabold text-emerald-400 tnum">
                  {timerState.reps} reps
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[-1, 1, 5, 10].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() =>
                      setTimerState((prev) =>
                        prev ? { ...prev, reps: Math.max(0, prev.reps + delta) } : null
                      )
                    }
                    className="py-2.5 rounded-xl bg-[#20242e] text-xs font-bold text-white tnum active:scale-95"
                  >
                    {delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Exercise / Modality Note + RPE + Save */}
          <div className="space-y-2.5">
            {activePrescription.suggestedExercises && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {activePrescription.suggestedExercises.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setTimerState({ ...timerState, notes: ex })}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold shrink-0 border ${
                      timerState.notes === ex
                        ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                        : 'bg-[#20242e] border-[#2a303d] text-gray-300'
                    }`}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}

            <input
              type="text"
              aria-label="Modality or exercise notes"
              value={timerState.notes}
              onChange={(e) => setTimerState({ ...timerState, notes: e.target.value })}
              placeholder={
                location === 'home'
                  ? 'Modality / exercise (e.g. Outdoor walk, 1-Arm DB Row)'
                  : 'Modality / exercise / pin weight (e.g. Bike, Lat Pulldown 90 lb)'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0f1115] border border-[#2a303d] text-base text-white placeholder:text-gray-500 focus:outline-none focus:border-rose-500"
            />

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-400">Effort (RPE)</span>
              <div className="flex gap-1">
                {[6, 7, 8, 9, 10].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setTimerState({ ...timerState, rpe: v })}
                    className={`w-9 py-1.5 rounded-lg text-xs font-bold tnum ${
                      timerState.rpe === v
                        ? 'bg-[#e11d48] text-white'
                        : 'bg-[#20242e] text-gray-300'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveTimerLog}
              className="w-full py-3.5 rounded-2xl bg-emerald-500 text-black font-extrabold text-sm flex items-center justify-center gap-1.5 active:scale-[0.99]"
            >
              <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
              Log GPP Session
            </button>
          </div>
        </section>
      )}

      {/* Weekly GPP Prescription Cards */}
      <div className="space-y-3">
        {prescriptions.map((p) => {
          const doneCount = weekLogs.filter((l) => l.prescriptionId === p.id).length;
          const isComplete = doneCount >= p.targetPerWeek;
          const bestReps = p.timerMode === 'amrap' ? getBestAmrapReps(p.id) : null;
          const isCurrentlyOpen = timerState?.prescriptionId === p.id;
          const isPendingReplace = pendingReplace?.id === p.id;

          return (
            <div
              key={p.id}
              className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {p.timerMode === 'hiit' ? (
                      <Zap className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : p.timerMode === 'amrap' ? (
                      <Flame className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : (
                      <Timer className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <h3 className="text-base font-bold text-white">{p.title}</h3>
                  </div>
                  <p className="text-xs text-gray-400 mt-1 leading-snug">{p.description}</p>
                  {bestReps !== null && (
                    <p className="text-[11px] font-semibold text-emerald-400 mt-1 tnum">
                      Best 6-min record: {bestReps} reps — try to beat it!
                    </p>
                  )}
                </div>

                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 tnum ${
                    isComplete
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-[#20242e] text-gray-300'
                  }`}
                >
                  {doneCount}/{p.targetPerWeek}
                </span>
              </div>

              {isPendingReplace && activePrescription ? (
                <div className="p-3 rounded-2xl bg-[#101319] border border-amber-500/40 space-y-2">
                  <p className="text-xs text-amber-200 leading-snug">
                    Replace active{' '}
                    <span className="font-bold text-white">{activePrescription.title}</span>{' '}
                    timer ({formatClock(elapsedSec)}
                    {timerState && timerState.reps > 0 ? ` · ${timerState.reps} reps` : ''})?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingReplace(null)}
                      className="py-2 rounded-xl bg-[#20242e] text-xs font-bold text-gray-300 active:scale-95"
                    >
                      Keep Current
                    </button>
                    <button
                      type="button"
                      onClick={() => commitOpenTimer(p)}
                      className="py-2 rounded-xl bg-rose-600 text-xs font-bold text-white active:scale-95"
                    >
                      Replace Timer
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => openTimerFor(p)}
                    className="flex-1 py-2.5 rounded-2xl bg-[#e11d48] text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {isCurrentlyOpen ? 'View Active Timer' : `Open ${p.durationMin}m Timer`}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onLogGpp({
                        phase: currentPhase,
                        week: currentWeek,
                        location,
                        prescriptionId: p.id,
                        category: p.category,
                        title: p.title,
                        durationMin: p.durationMin,
                        rpe: p.timerMode === 'hiit' ? 9 : 7,
                        notes: 'Quick check-off',
                      })
                    }
                    className="px-3.5 py-2.5 rounded-2xl bg-[#20242e] border border-[#2f3646] text-xs font-bold text-gray-200 inline-flex items-center gap-1 active:scale-95"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Quick Log
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Logged GPP This Week */}
      {weekLogs.length > 0 && (
        <section className="space-y-2 pt-2">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Logged in Week {currentWeek}
          </p>
          {weekLogs.map((log) => {
            const isConfirmingDelete = confirmDeleteId === log.entryId;
            const logIsHome = log.location === 'home';
            return (
              <div
                key={log.entryId}
                className="px-4 py-3 rounded-2xl bg-[#171a21] border border-[#2a303d] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-white truncate">{log.title}</p>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                        logIsHome
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'bg-[#20242e] text-gray-300'
                      }`}
                    >
                      {logIsHome ? 'Home' : 'Gym'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-400 tnum">
                    {new Date(log.completedAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}{' '}
                    · {log.durationMin}m · RPE {log.rpe}
                    {log.totalReps ? ` · ${log.totalReps} reps` : ''}
                    {log.notes ? ` · ${log.notes}` : ''}
                  </p>
                </div>
                {isConfirmingDelete ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#20242e] text-xs font-semibold text-gray-300 active:scale-95"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteGpp(log.entryId);
                        setConfirmDeleteId(null);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-rose-600 text-xs font-bold text-white active:scale-95"
                    >
                      Confirm?
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(log.entryId)}
                    className="p-2 rounded-xl text-gray-500 hover:text-rose-400 shrink-0"
                    aria-label="Delete GPP entry"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
};
