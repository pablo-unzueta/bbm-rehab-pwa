import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  HelpCircle,
  Info,
  Plus,
  Scissors,
  Sparkles,
  Timer,
  AlertCircle,
  X,
} from 'lucide-react';
import type {
  ActiveWorkoutDraft,
  AppSettings,
  CompletedSession,
  ExerciseDef,
  LoadType,
  LoggedSet,
  WorkoutExerciseLog,
} from '../types';
import { getDayPrescription } from '../data/program';
import { getExerciseById, LOAD_TYPE_LABELS } from '../data/exercises';
import {
  autoregulateRemainingSets,
  calculateE1RM,
  formatRpe,
  generateMachineWarmups,
  hasOvershotTopRpe,
  suggestTargetWeight,
} from '../utils/rpeMath';
import {
  computeLivePacing,
  findTrimmableSetTarget,
  formatClock,
} from '../utils/pacing';
import {
  getLastUsedWeightForExercise,
  getLatestE1rmForExercise,
  shouldPromptPhase1Gate,
} from '../utils/workoutFactory';
import { playFinishChime, playRestDoneChime, unlockAudio } from '../utils/audio';
import {
  FinishSessionSheet,
  FormCuesSheet,
  RpeGuideSheet,
  SwapExerciseSheet,
} from './WorkoutSheets';

const RPE_CHOICES = [4, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const STALE_CHIME_THRESHOLD_MS = 10_000;

function hasActiveRemainingSets(
  exercises: WorkoutExerciseLog[],
  completedIsBonus: boolean,
  bonusExpanded: boolean
): boolean {
  const coreRemaining = exercises
    .filter((ex) => !ex.isBonus)
    .some((ex) => ex.sets.some((s) => !s.completed && !s.skipped));
  if (coreRemaining) return true;
  if (completedIsBonus || bonusExpanded) {
    return exercises
      .filter((ex) => ex.isBonus)
      .some((ex) => ex.sets.some((s) => !s.completed && !s.skipped));
  }
  return false;
}

function formatWeightPillLabel(weight: number | null, loadType: LoadType): string {
  if (loadType === 'bw' || loadType === 'bw_plus') {
    return weight !== null && weight > 0 ? `${weight} lb` : 'BW';
  }
  if (weight !== null) {
    return `${weight} lb`;
  }
  return loadType === 'assisted' ? 'Set pin' : 'Set lb';
}

function getWarmupStripHeading(loadType: LoadType): string {
  switch (loadType) {
    case 'assisted':
      return 'Express Assisted Warm-Up (30s rest · more pin = easier)';
    case 'db_per_hand':
      return 'Express DB Warm-Up (30s rest · excluded from e1RM)';
    case 'bw_plus':
      return 'Express BW+ Warm-Up (30s rest · excluded from e1RM)';
    default:
      return 'Express Pin/Sled Warm-Up (30s rest · excluded from e1RM)';
  }
}

interface ActiveWorkoutViewProps {
  draft: ActiveWorkoutDraft;
  cursorWeek?: number;
  sessions: CompletedSession[];
  settings: AppSettings;
  onUpdateDraft: (next: ActiveWorkoutDraft) => void;
  onSaveOverride: (phase: number, slotId: string, exerciseId: string) => void;
  onAddCustomExercise: (ex: ExerciseDef) => void;
  onFinishSession: (payload: {
    durationMin: number;
    sessionRpe: number;
    postPain: number;
    functionOk: boolean;
    notes: string;
    phase1Decision?: 'repeat' | 'advance_phase2';
  }) => void;
  onExit: () => void;
}

export const ActiveWorkoutView: React.FC<ActiveWorkoutViewProps> = ({
  draft,
  cursorWeek,
  sessions,
  settings,
  onUpdateDraft,
  onSaveOverride,
  onAddCustomExercise,
  onFinishSession,
  onExit,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editingSetKey, setEditingSetKey] = useState<string | null>(null);
  const [weightDraft, setWeightDraft] = useState<string>('');
  const [swapExIdx, setSwapExIdx] = useState<number | null>(null);
  const [cuesExercise, setCuesExercise] = useState<ExerciseDef | null>(null);
  const [showRpeGuide, setShowRpeGuide] = useState(false);
  const [showFinish, setShowFinish] = useState(false);

  // Rest timer persisted on ActiveWorkoutDraft so exiting & resuming preserves it
  const restEndMs = draft.restEndMs ?? null;
  const restTotalSec = draft.restTotalSec ?? 75;
  const restLabel = draft.restLabel ?? 'Rest';

  // Track which restEndMs timestamp already alerted (pre-suppress if resumed >10s stale)
  const lastAlertedRestEndMsRef = useRef<number | null>(
    draft.restEndMs && Date.now() - draft.restEndMs > STALE_CHIME_THRESHOLD_MS
      ? draft.restEndMs
      : null
  );
  const budgetAlertedRef = useRef<boolean>(Boolean(draft.budgetAlerted));

  useEffect(() => {
    budgetAlertedRef.current = Boolean(draft.budgetAlerted);
  }, [draft.sessionId, draft.budgetAlerted]);

  const prescription = useMemo(
    () => getDayPrescription(draft.week, draft.day),
    [draft.week, draft.day]
  );

  // Tick every 500ms while workout view is active
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  const pacing = useMemo(
    () => computeLivePacing(draft.exercises, draft.phase, draft.startedAt, nowMs),
    [draft.exercises, draft.phase, draft.startedAt, nowMs]
  );

  const trimTarget = useMemo(
    () => (pacing.suggestTrimSet ? findTrimmableSetTarget(draft.exercises) : null),
    [pacing.suggestTrimSet, draft.exercises]
  );

  // Play chime when rest timer finishes (suppress if expired >10s ago while backgrounded)
  const restRemainingSec = restEndMs ? Math.max(0, Math.ceil((restEndMs - nowMs) / 1000)) : 0;
  useEffect(() => {
    if (!restEndMs) return;
    if (restRemainingSec === 0 && lastAlertedRestEndMsRef.current !== restEndMs) {
      lastAlertedRestEndMsRef.current = restEndMs;
      if (Date.now() - restEndMs <= STALE_CHIME_THRESHOLD_MS) {
        playRestDoneChime(settings.soundEnabled);
      }
    }
  }, [restEndMs, restRemainingSec, settings.soundEnabled]);

  // Play subtle chime once when 30:00 budget is reached (persisted on draft so exit/resume doesn't re-chime)
  useEffect(() => {
    if (
      draft.startedAt &&
      pacing.overtimeSec > 0 &&
      !draft.budgetAlerted &&
      !budgetAlertedRef.current
    ) {
      budgetAlertedRef.current = true;
      if (pacing.overtimeSec <= 10) {
        playFinishChime(settings.soundEnabled);
      }
      onUpdateDraft({ ...draft, budgetAlerted: true });
    }
  }, [draft, pacing.overtimeSec, settings.soundEnabled, onUpdateDraft]);

  const ensureClockStarted = (
    base: ActiveWorkoutDraft,
    now: number = Date.now()
  ): ActiveWorkoutDraft => {
    unlockAudio();
    if (base.startedAt) return base;
    setNowMs(now);
    return { ...base, startedAt: now };
  };

  const withRestStarted = (
    base: ActiveWorkoutDraft,
    seconds: number,
    label: string,
    now: number = Date.now()
  ): ActiveWorkoutDraft => {
    setNowMs(now);
    return {
      ...base,
      restEndMs: now + seconds * 1000,
      restTotalSec: seconds,
      restLabel: label,
    };
  };

  const dismissRest = () => {
    onUpdateDraft({
      ...draft,
      restEndMs: null,
    });
  };

  const adjustRest = (deltaSec: number) => {
    if (!restEndMs) return;
    unlockAudio();
    const now = Date.now();
    // If already at 0:00 and user taps -15s, dismiss cleanly instead of re-arming a 1s chime
    if (deltaSec < 0 && restEndMs <= now) {
      dismissRest();
      return;
    }
    const anchor = Math.max(now, restEndMs);
    const nextEnd = anchor + deltaSec * 1000;
    if (deltaSec < 0 && nextEnd <= now) {
      dismissRest();
      return;
    }
    const nextRemainingSec = Math.max(1, Math.ceil((nextEnd - now) / 1000));
    const nextTotalSec =
      restEndMs <= now && deltaSec > 0
        ? deltaSec
        : Math.max(nextRemainingSec, restTotalSec + deltaSec);
    setNowMs(now);
    onUpdateDraft({
      ...draft,
      restEndMs: nextEnd,
      restTotalSec: Math.max(15, nextTotalSec),
    });
  };

  const toggleEditingSet = (exIdx: number, setIdx: number) => {
    const setKey = `${exIdx}-${setIdx}`;
    if (editingSetKey === setKey) {
      setEditingSetKey(null);
      return;
    }
    const currentWeight = draft.exercises[exIdx]?.sets[setIdx]?.weight;
    setWeightDraft(
      currentWeight !== null &&
        currentWeight !== undefined &&
        Number.isFinite(currentWeight)
        ? String(currentWeight)
        : ''
    );
    setEditingSetKey(setKey);
  };

  const handleToggleWarmup = (exIdx: number, wuIdx: number) => {
    const now = Date.now();
    const started = ensureClockStarted(draft, now);
    const targetEx = started.exercises[exIdx];
    const nextExercises = started.exercises.map((ex, i) => {
      if (i !== exIdx) return ex;
      const nextWarmups = ex.warmups.map((w, j) =>
        j === wuIdx ? { ...w, completed: !w.completed } : w
      );
      return { ...ex, warmups: nextWarmups };
    });

    const justCompleted = !draft.exercises[exIdx].warmups[wuIdx].completed;
    let nextDraft: ActiveWorkoutDraft = { ...started, exercises: nextExercises };
    if (
      justCompleted &&
      hasActiveRemainingSets(nextExercises, targetEx.isBonus, nextDraft.bonusExpanded)
    ) {
      nextDraft = withRestStarted(nextDraft, 30, 'Warm-Up Rest', now);
    }
    onUpdateDraft(nextDraft);
  };

  const handleToggleSetComplete = (exIdx: number, setIdx: number) => {
    const now = Date.now();
    const started = ensureClockStarted(draft, now);
    const ex = started.exercises[exIdx];
    const targetSet = ex.sets[setIdx];
    const nowCompleted = !targetSet.completed;

    let updatedSets: LoggedSet[] = ex.sets.map((s, j) => {
      if (j !== setIdx) return s;
      const w =
        s.weight ?? (ex.loadType === 'bw' || ex.loadType === 'bw_plus' ? 0 : null);
      return {
        ...s,
        weight: w,
        completed: nowCompleted,
        skipped: false,
        e1rm: nowCompleted ? calculateE1RM(w, s.reps, s.rpe, ex.loadType) : null,
      };
    });

    if (nowCompleted) {
      const auto = autoregulateRemainingSets(updatedSets, setIdx, ex.loadType);
      updatedSets = auto.sets;
    }

    const nextExercises = started.exercises.map((item, i) =>
      i === exIdx ? { ...item, sets: updatedSets } : item
    );

    let nextDraft: ActiveWorkoutDraft = {
      ...started,
      exercises: nextExercises,
    };

    if (nowCompleted) {
      const hasRemaining = hasActiveRemainingSets(
        nextExercises,
        ex.isBonus,
        nextDraft.bonusExpanded
      );
      if (hasRemaining) {
        const nextPacing = computeLivePacing(
          nextExercises,
          draft.phase,
          nextDraft.startedAt,
          now
        );
        const restSec = ex.isSupersetPair ? 35 : nextPacing.recommendedRestSec;
        const label = ex.isSupersetPair
          ? 'Superset Switch'
          : nextPacing.restTrimmed
          ? 'Rest (Auto-Tightened)'
          : 'Rest';
        nextDraft = withRestStarted(nextDraft, restSec, label, now);
      } else if (nextDraft.restEndMs) {
        nextDraft = { ...nextDraft, restEndMs: null };
      }
    }

    onUpdateDraft(nextDraft);
    setEditingSetKey(null);
  };

  const handleEditSetField = (
    exIdx: number,
    setIdx: number,
    patch: Partial<Pick<LoggedSet, 'weight' | 'reps' | 'rpe' | 'skipped'>>
  ) => {
    const started = ensureClockStarted(draft);
    const nextExercises = started.exercises.map((ex, i) => {
      if (i !== exIdx) return ex;
      let nextSets = ex.sets.map((s, j) => {
        if (j !== setIdx) return s;
        const merged = { ...s, ...patch };
        if (patch.skipped) {
          merged.completed = false;
          merged.e1rm = null;
        } else if (merged.completed) {
          merged.e1rm = calculateE1RM(
            merged.weight,
            merged.reps,
            merged.rpe,
            ex.loadType
          );
        }
        return merged;
      });
      if (nextSets[setIdx].completed) {
        const auto = autoregulateRemainingSets(nextSets, setIdx, ex.loadType);
        nextSets = auto.sets;
      }
      return { ...ex, sets: nextSets };
    });
    onUpdateDraft({ ...started, exercises: nextExercises });
  };

  const applyWeightDelta = (exIdx: number, setIdx: number, delta: number) => {
    const current = draft.exercises[exIdx]?.sets[setIdx]?.weight;
    const base =
      current !== null && current !== undefined && Number.isFinite(current)
        ? current
        : 0;
    const nextWeight = Math.max(0, Math.round((base + delta) * 100) / 100);
    setWeightDraft(String(nextWeight));
    handleEditSetField(exIdx, setIdx, { weight: nextWeight });
  };

  const handleWeightDraftChange = (exIdx: number, setIdx: number, raw: string) => {
    const normalized = raw.replace(/,/g, '.');
    if (!/^\d*\.?\d*$/.test(normalized)) {
      return;
    }
    setWeightDraft(normalized);
    if (normalized === '') {
      handleEditSetField(exIdx, setIdx, { weight: null });
      return;
    }
    if (normalized === '.' || normalized.endsWith('.')) {
      return;
    }
    const parsed = Number(normalized);
    if (Number.isFinite(parsed) && parsed >= 0) {
      handleEditSetField(exIdx, setIdx, { weight: parsed });
    }
  };

  const handleWeightDraftBlur = (exIdx: number, setIdx: number) => {
    const trimmed = weightDraft.trim().replace(/,/g, '.');
    if (trimmed === '' || trimmed === '.') {
      setWeightDraft('');
      handleEditSetField(exIdx, setIdx, { weight: null });
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0) {
      setWeightDraft(String(parsed));
      handleEditSetField(exIdx, setIdx, { weight: parsed });
    }
  };

  const handleAddSet = (exIdx: number) => {
    const ex = draft.exercises[exIdx];
    const last = ex.sets[ex.sets.length - 1];
    const newSet: LoggedSet = {
      id: `${ex.slotId}-extra-${Date.now()}`,
      setNumber: ex.sets.length + 1,
      targetReps: last?.targetReps ?? 8,
      targetRpe: last?.targetRpe ?? 7,
      weight: last?.weight ?? (ex.loadType === 'bw' ? 0 : null),
      reps: last?.reps ?? 8,
      rpe: last?.targetRpe ?? 7,
      completed: false,
      suggestedWeight: last?.weight ?? null,
      e1rm: null,
    };
    const nextExercises = draft.exercises.map((item, i) =>
      i === exIdx ? { ...item, sets: [...item.sets, newSet] } : item
    );
    onUpdateDraft({ ...draft, exercises: nextExercises });
  };

  const handleTogglePainFlag = (exIdx: number) => {
    const nextExercises = draft.exercises.map((ex, i) =>
      i === exIdx ? { ...ex, painFlag: !ex.painFlag } : ex
    );
    onUpdateDraft({ ...draft, exercises: nextExercises });
  };

  const handleTrimOneSetForPace = () => {
    const target = findTrimmableSetTarget(draft.exercises);
    if (!target) return;

    const nextExercises = draft.exercises.map((ex, exIdx) => {
      const skipPrimary = exIdx === target.exerciseIndex;
      const skipPaired =
        target.pairedTarget !== undefined &&
        exIdx === target.pairedTarget.exerciseIndex;
      if (!skipPrimary && !skipPaired) return ex;

      return {
        ...ex,
        sets: ex.sets.map((s, sIdx) => {
          if (
            (skipPrimary && sIdx === target.setIndex) ||
            (skipPaired && sIdx === target.pairedTarget?.setIndex)
          ) {
            return { ...s, skipped: true, completed: false, e1rm: null };
          }
          return s;
        }),
      };
    });

    if (
      editingSetKey === `${target.exerciseIndex}-${target.setIndex}` ||
      (target.pairedTarget &&
        editingSetKey ===
          `${target.pairedTarget.exerciseIndex}-${target.pairedTarget.setIndex}`)
    ) {
      setEditingSetKey(null);
    }

    onUpdateDraft({ ...draft, exercises: nextExercises });
  };

  const applyExerciseSwap = (
    exIdx: number,
    newDef: ExerciseDef,
    scope: 'session' | 'phase'
  ) => {
    const target = draft.exercises[exIdx];
    if (!target) return;

    if (scope === 'phase') {
      onSaveOverride(draft.phase, target.slotId, newDef.id);
    }

    setEditingSetKey(null);

    // If re-selecting the already active exercise, preserve current sets/weights
    if (newDef.id === target.exerciseId) {
      return;
    }

    const latestE1rm =
      newDef.loadType === 'assisted' || newDef.loadType === 'bw'
        ? null
        : getLatestE1rmForExercise(newDef.id, sessions);
    const lastAssistedWeight =
      newDef.loadType === 'assisted'
        ? getLastUsedWeightForExercise(newDef.id, sessions)
        : null;

    const computeSuggestedForSet = (s: Pick<LoggedSet, 'targetReps' | 'targetRpe'>) =>
      newDef.loadType === 'assisted'
        ? lastAssistedWeight
        : suggestTargetWeight(latestE1rm, s.targetReps, s.targetRpe, newDef.loadType);

    const hasCompleted = target.sets.some((s) => s.completed);

    if (hasCompleted) {
      // Split the slot: freeze original log with ONLY completed sets & completed warmups
      const completedSets = target.sets.filter((s) => s.completed);
      const frozenOriginal: WorkoutExerciseLog = {
        ...target,
        warmups: target.warmups.filter((w) => w.completed),
        sets: completedSets,
      };

      const remainingSource = target.sets.filter((s) => !s.completed);
      const stamp = Date.now();
      let swappedSets: LoggedSet[];

      if (remainingSource.length > 0) {
        swappedSets = remainingSource.map((s, idx) => {
          const suggested = computeSuggestedForSet(s);
          return {
            ...s,
            id: `${target.slotId}-swap-${stamp}-${idx + 1}-${Math.random()
              .toString(36)
              .slice(2, 6)}`,
            setNumber: idx + 1,
            suggestedWeight: suggested,
            weight: newDef.loadType === 'bw' ? 0 : suggested,
            e1rm: null,
          };
        });
      } else {
        // Edge case: all sets were already completed; create 1 fresh set for the new movement
        const template = target.sets[target.sets.length - 1];
        const targetReps = template?.targetReps ?? 8;
        const targetRpe = template?.targetRpe ?? 7;
        const suggested = computeSuggestedForSet({ targetReps, targetRpe });
        swappedSets = [
          {
            id: `${target.slotId}-swap-${stamp}-1-${Math.random()
              .toString(36)
              .slice(2, 6)}`,
            setNumber: 1,
            targetReps,
            targetRpe,
            weight: newDef.loadType === 'bw' ? 0 : suggested,
            reps: targetReps,
            rpe: targetRpe,
            completed: false,
            suggestedWeight: suggested,
            e1rm: null,
          },
        ];
      }

      const firstUnlogged = swappedSets.find((s) => !s.skipped) ?? swappedSets[0];
      const nextWarmups = generateMachineWarmups(
        firstUnlogged?.suggestedWeight ?? lastAssistedWeight,
        firstUnlogged?.targetReps ?? 8,
        draft.phase,
        newDef.loadType,
        target.isBonus,
        Boolean(target.isSupersetPair)
      );

      const replacementLog: WorkoutExerciseLog = {
        ...target,
        exerciseId: newDef.id,
        exerciseName: newDef.name,
        loadType: newDef.loadType,
        painFlag: false,
        warmups: nextWarmups,
        sets: swappedSets,
      };

      const nextExercises = [
        ...draft.exercises.slice(0, exIdx),
        frozenOriginal,
        replacementLog,
        ...draft.exercises.slice(exIdx + 1),
      ];
      onUpdateDraft({ ...draft, exercises: nextExercises });
      return;
    }

    // 0 sets completed: swap in place and reset painFlag
    const nextSets = target.sets.map((s) => {
      const suggested = computeSuggestedForSet(s);
      return {
        ...s,
        suggestedWeight: suggested,
        weight: newDef.loadType === 'bw' ? 0 : suggested,
        e1rm: null,
      };
    });

    const firstUnlogged = nextSets.find((s) => !s.skipped) ?? nextSets[0];
    const nextWarmups = generateMachineWarmups(
      firstUnlogged?.suggestedWeight ?? lastAssistedWeight,
      firstUnlogged?.targetReps ?? 8,
      draft.phase,
      newDef.loadType,
      target.isBonus,
      Boolean(target.isSupersetPair)
    );

    const nextExercises = draft.exercises.map((ex, i) =>
      i === exIdx
        ? {
            ...ex,
            exerciseId: newDef.id,
            exerciseName: newDef.name,
            loadType: newDef.loadType,
            painFlag: false,
            warmups: nextWarmups,
            sets: nextSets,
          }
        : ex
    );
    onUpdateDraft({ ...draft, exercises: nextExercises });
  };

  const totalCompletedSets = draft.exercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
    0
  );

  const coreExercises = draft.exercises
    .map((ex, idx) => ({ ex, idx }))
    .filter((item) => !item.ex.isBonus);

  const bonusExercises = draft.exercises
    .map((ex, idx) => ({ ex, idx }))
    .filter((item) => item.ex.isBonus);

  const elapsedMinutes = Math.max(1, Math.round(pacing.elapsedSec / 60));

  const renderExerciseCard = (ex: WorkoutExerciseLog, exIdx: number) => {
    const def = getExerciseById(ex.exerciseId, settings.customExercises);
    const supportsE1rm = ex.loadType !== 'bw' && ex.loadType !== 'assisted';
    const completedE1rms = supportsE1rm
      ? ex.sets
          .filter((s) => s.completed && typeof s.e1rm === 'number' && s.e1rm > 0)
          .map((s) => s.e1rm as number)
      : [];
    const bestSessionE1rm =
      completedE1rms.length > 0 ? Math.max(...completedE1rms) : null;
    const prevE1rm = supportsE1rm
      ? getLatestE1rmForExercise(ex.exerciseId, sessions)
      : null;
    const prevAssistPin =
      ex.loadType === 'assisted'
        ? getLastUsedWeightForExercise(ex.exerciseId, sessions)
        : null;
    const overshotTopRpe = hasOvershotTopRpe(ex.sets);

    return (
      <section
        key={`${ex.slotId}-${exIdx}`}
        className={`rounded-3xl bg-[#171a21] border overflow-hidden ${
          ex.painFlag ? 'border-amber-500/60' : 'border-[#2a303d]'
        }`}
      >
        {/* Exercise Header */}
        <div className="px-4 pt-4 pb-3 border-b border-[#242936]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
                  {ex.label}
                </span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                    ex.loadType === 'assisted'
                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                      : 'bg-[#20242e] text-gray-300 border-[#2f3646]'
                  }`}
                >
                  {LOAD_TYPE_LABELS[ex.loadType].short}
                </span>
              </div>
              <h2 className="text-lg font-bold text-white leading-tight mt-1">
                {ex.exerciseName}
              </h2>
              <div className="flex items-center gap-3 mt-1 text-[11px] text-gray-400 tnum">
                {ex.loadType === 'assisted' ? (
                  <span className="text-sky-300/90">
                    {prevAssistPin !== null
                      ? `Prev pin: ${prevAssistPin} lb · Lower pin = stronger`
                      : 'Assisted · Lower pin = stronger'}
                  </span>
                ) : ex.loadType === 'bw' ? (
                  <span>Bodyweight movement</span>
                ) : bestSessionE1rm ? (
                  <span className="text-emerald-400 font-semibold">
                    Today e1RM: {bestSessionE1rm} lb
                  </span>
                ) : prevE1rm ? (
                  <span>Prev e1RM: {prevE1rm} lb</span>
                ) : ex.loadType === 'bw_plus' ? (
                  <span>Start with BW (0) or light added plate</span>
                ) : (
                  <span>First time — pick comfortable start weight</span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setCuesExercise(def)}
                className="w-9 h-9 rounded-xl bg-[#20242e] border border-[#2a303d] text-gray-300 flex items-center justify-center active:scale-95"
                aria-label="Setup and form cues"
                title="Setup & Form Cues"
              >
                <Info className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSwapExIdx(exIdx)}
                className="w-9 h-9 rounded-xl bg-[#20242e] border border-[#2a303d] text-gray-300 flex items-center justify-center active:scale-95"
                aria-label="Swap exercise"
                title="Swap Exercise"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleTogglePainFlag(exIdx)}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center active:scale-95 transition ${
                  ex.painFlag
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-[#20242e] border-[#2a303d] text-gray-500'
                }`}
                aria-label="Flag back irritation"
                title="Flag if this bothered your back"
              >
                <AlertCircle className="w-4 h-4" />
              </button>
            </div>
          </div>

          {ex.painFlag && (
            <div className="mt-2.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2">
              <p className="text-[11px] text-amber-200 leading-snug">
                Irritation flagged — try stepping down 1 notch on the threat ladder or trimming load.
              </p>
              <button
                type="button"
                onClick={() => setSwapExIdx(exIdx)}
                className="shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-500 text-black"
              >
                Swap
              </button>
            </div>
          )}
        </div>

        {/* Express Warm-Up Strip */}
        {ex.warmups.length > 0 && (
          <div className="px-4 py-2.5 bg-[#13161c] border-b border-[#242936] space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
              <Flame className="w-3 h-3 text-amber-400" />
              {getWarmupStripHeading(ex.loadType)}
            </p>
            <div className="flex flex-wrap gap-2">
              {ex.warmups.map((wu, wuIdx) => (
                <button
                  key={wu.id}
                  type="button"
                  onClick={() => handleToggleWarmup(exIdx, wuIdx)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border active:scale-95 transition tnum ${
                    wu.completed
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 line-through'
                      : 'bg-[#20242e] border-[#2e3545] text-gray-200'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-md flex items-center justify-center ${
                      wu.completed ? 'bg-emerald-500 text-black' : 'border border-gray-500'
                    }`}
                  >
                    {wu.completed && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  {wu.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Working Sets */}
        <div className="divide-y divide-[#222733]">
          {ex.sets.map((s, setIdx) => {
            const setKey = `${exIdx}-${setIdx}`;
            const isEditing = editingSetKey === setKey;

            if (s.skipped) {
              return (
                <div
                  key={s.id}
                  className="px-3.5 py-2.5 flex items-center justify-between bg-[#13161c]/70 text-xs text-gray-500"
                >
                  <span>
                    Set {s.setNumber} ({s.targetReps} @ RPE {formatRpe(s.targetRpe)}) — Skipped
                  </span>
                  <button
                    type="button"
                    onClick={() => handleEditSetField(exIdx, setIdx, { skipped: false })}
                    className="text-rose-400 font-semibold"
                  >
                    Restore
                  </button>
                </div>
              );
            }

            const weightLabel = formatWeightPillLabel(s.weight, ex.loadType);
            const isSuggestedActive =
              ex.loadType !== 'bw' &&
              s.suggestedWeight !== null &&
              s.suggestedWeight !== undefined &&
              s.weight === s.suggestedWeight &&
              !s.completed;

            return (
              <div key={s.id} className={s.completed ? 'bg-emerald-500/[0.06]' : ''}>
                <div className="px-3 py-3 flex items-center justify-between gap-1.5">
                  {/* Left: Set # & Target */}
                  <div className="w-[54px] shrink-0">
                    <p className="text-xs font-bold text-white leading-tight">
                      Set {s.setNumber}
                    </p>
                    <p className="text-[11px] text-gray-400 tnum leading-tight mt-0.5">
                      {s.targetReps} @ {formatRpe(s.targetRpe)}
                    </p>
                  </div>

                  {/* Middle: Tappable Weight, Reps, RPE pills (sized cleanly for 375px viewports) */}
                  <div className="flex items-center gap-1 flex-1 min-w-0 justify-center">
                    <button
                      type="button"
                      onClick={() => toggleEditingSet(exIdx, setIdx)}
                      className={`min-w-[66px] px-2 py-2.5 rounded-xl text-[13px] font-bold tnum whitespace-nowrap border active:scale-95 transition ${
                        isEditing
                          ? 'bg-rose-500/20 border-rose-500 text-white'
                          : s.weight === null &&
                            ex.loadType !== 'bw' &&
                            ex.loadType !== 'bw_plus'
                          ? 'bg-[#20242e] border-dashed border-gray-500 text-gray-400'
                          : 'bg-[#20242e] border-[#2f3646] text-white'
                      }`}
                    >
                      {isSuggestedActive ? (
                        <span className="inline-flex items-center gap-0.5">
                          <Sparkles className="w-3 h-3 text-rose-400 shrink-0" />
                          {weightLabel}
                        </span>
                      ) : (
                        weightLabel
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleEditingSet(exIdx, setIdx)}
                      className={`min-w-[38px] px-1.5 py-2.5 rounded-xl text-[13px] font-bold tnum whitespace-nowrap border active:scale-95 ${
                        isEditing
                          ? 'bg-rose-500/20 border-rose-500 text-white'
                          : 'bg-[#20242e] border-[#2f3646] text-gray-200'
                      }`}
                    >
                      ×{s.reps}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleEditingSet(exIdx, setIdx)}
                      className={`min-w-[46px] px-1.5 py-2.5 rounded-xl text-[13px] font-bold tnum whitespace-nowrap border active:scale-95 ${
                        isEditing
                          ? 'bg-rose-500/20 border-rose-500 text-white'
                          : s.rpe !== s.targetRpe
                          ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                          : 'bg-[#20242e] border-[#2f3646] text-rose-300'
                      }`}
                    >
                      @{formatRpe(s.rpe)}
                    </button>
                  </div>

                  {/* Right: Big Thumb Confirm Button */}
                  <button
                    type="button"
                    onClick={() => handleToggleSetComplete(exIdx, setIdx)}
                    aria-label={
                      s.completed
                        ? `Uncheck set ${s.setNumber}`
                        : `Complete set ${s.setNumber}`
                    }
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 active:scale-90 transition ${
                      s.completed
                        ? 'bg-emerald-500 text-black shadow-md shadow-emerald-950/60'
                        : 'bg-[#242a38] border border-[#363f54] text-gray-300 hover:border-rose-500'
                    }`}
                  >
                    <Check className="w-5 h-5 stroke-[2.75]" />
                  </button>
                </div>

                {/* Inline Zero-Friction Stepper Drawer */}
                {isEditing && (
                  <div className="px-4 pb-4 pt-2.5 bg-[#12151c] border-t border-[#242936] space-y-3">
                    {/* 2-Row Weight Stepper */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-gray-400">
                          {ex.loadType === 'assisted'
                            ? 'Assist Pin'
                            : `Weight (${LOAD_TYPE_LABELS[ex.loadType].short})`}
                        </span>
                        <span className="text-[10px] text-gray-500 text-right">
                          {LOAD_TYPE_LABELS[ex.loadType].hint}
                        </span>
                      </div>

                      <div className="relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={weightDraft}
                          placeholder={
                            ex.loadType === 'bw' || ex.loadType === 'bw_plus'
                              ? '0 (BW)'
                              : '0'
                          }
                          aria-label={`Weight for set ${s.setNumber}`}
                          onChange={(e) =>
                            handleWeightDraftChange(exIdx, setIdx, e.target.value)
                          }
                          onBlur={() => handleWeightDraftBlur(exIdx, setIdx)}
                          className="w-full py-2.5 pl-4 pr-14 rounded-xl bg-[#0f1115] border border-rose-500/60 text-center text-base font-bold text-white tnum focus:outline-none focus:border-rose-400"
                        />
                        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">
                          {ex.loadType === 'db_per_hand'
                            ? 'lb/ea'
                            : ex.loadType === 'assisted'
                            ? 'lb pin'
                            : 'lb'}
                        </span>
                      </div>

                      <div className="grid grid-cols-6 gap-1.5">
                        {[-10, -5, -2.5, 2.5, 5, 10].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => applyWeightDelta(exIdx, setIdx, d)}
                            className={`py-2.5 rounded-xl text-xs font-bold tnum active:scale-95 border ${
                              d < 0
                                ? 'bg-[#20242e] border-[#2d3445] text-gray-200'
                                : 'bg-[#20242e] border-rose-500/30 text-rose-200'
                            }`}
                          >
                            {d > 0 ? `+${d}` : d}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Reps stepper */}
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-gray-400">
                        Reps Completed (target {s.targetReps})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleEditSetField(exIdx, setIdx, {
                              reps: Math.max(1, s.reps - 1),
                            })
                          }
                          className="w-10 py-2 rounded-xl bg-[#20242e] font-bold text-sm text-gray-200 active:scale-95"
                        >
                          -1
                        </button>
                        <span className="w-8 text-center font-bold text-white tnum">
                          {s.reps}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleEditSetField(exIdx, setIdx, {
                              reps: s.reps + 1,
                            })
                          }
                          className="w-10 py-2 rounded-xl bg-[#20242e] font-bold text-sm text-gray-200 active:scale-95"
                        >
                          +1
                        </button>
                      </div>
                    </div>

                    {/* RPE horizontal strip */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-semibold text-gray-400">
                          Actual RPE (target @{formatRpe(s.targetRpe)})
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowRpeGuide(true)}
                          className="text-[11px] font-semibold text-rose-400 inline-flex items-center gap-1"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          RPE Guide
                        </button>
                      </div>
                      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                        {RPE_CHOICES.map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => handleEditSetField(exIdx, setIdx, { rpe: val })}
                            className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 tnum transition ${
                              s.rpe === val
                                ? 'bg-[#e11d48] text-white'
                                : 'bg-[#20242e] text-gray-300 border border-[#2a303d]'
                            }`}
                          >
                            @{formatRpe(val)}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Row Actions */}
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          handleEditSetField(exIdx, setIdx, { skipped: true });
                          setEditingSetKey(null);
                        }}
                        className="text-xs font-semibold text-gray-400 hover:text-amber-300"
                      >
                        Skip Set
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (s.completed) {
                            setEditingSetKey(null);
                          } else {
                            handleToggleSetComplete(exIdx, setIdx);
                          }
                        }}
                        className="px-4 py-2 rounded-xl bg-emerald-500 text-black text-xs font-bold flex items-center gap-1.5 active:scale-95"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                        {s.completed ? 'Update Set' : 'Log Set & Start Rest'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Derived Overshoot Tip (V38) */}
        {overshotTopRpe && (
          <div className="mx-4 my-2.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-snug">
            {ex.loadType === 'bw'
              ? 'Top RPE reached early — per BBM guide you can trim reps or skip the final set and move on.'
              : ex.loadType === 'assisted'
              ? 'Top RPE reached early — increase assist pin counterweight or per BBM guide skip the final set and move on.'
              : 'Top RPE reached early — remaining target weights auto-adjusted down, or per BBM guide you can skip the final set and move on.'}
          </div>
        )}

        {/* Footer: + Add Set */}
        <div className="px-4 py-2.5 bg-[#13161c] border-t border-[#222733] flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleAddSet(exIdx)}
            className="text-xs font-semibold text-gray-300 inline-flex items-center gap-1.5 py-1 active:scale-95"
          >
            <Plus className="w-3.5 h-3.5 text-rose-400" />
            Add Set
          </button>
          <span className="text-[11px] text-gray-500 tnum">
            {ex.sets.filter((s) => s.completed).length}/
            {ex.sets.filter((s) => !s.skipped).length} done
          </span>
        </div>
      </section>
    );
  };

  return (
    <div
      className={`min-h-screen bg-[#0f1115] ${restEndMs ? 'pb-44' : 'pb-32'}`}
      style={{
        paddingBottom: restEndMs
          ? 'calc(11rem + var(--safe-bottom))'
          : 'calc(8rem + var(--safe-bottom))',
      }}
    >
      {/* Sticky 30:00 Pacing Header */}
      <header className="sticky top-0 z-30 bg-[#0f1115]/95 backdrop-blur-md border-b border-[#232836] safe-top">
        <div className="max-w-lg mx-auto px-4 py-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="p-2 -ml-1 rounded-xl bg-[#171a21] border border-[#2a303d] text-gray-300 active:scale-95"
            aria-label="Back to Today"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Center 30:00 Countdown Clock */}
          <button
            type="button"
            onClick={() => {
              if (!draft.startedAt) onUpdateDraft(ensureClockStarted(draft));
            }}
            className="flex flex-col items-center"
          >
            <div className="flex items-center gap-1.5">
              <Clock
                className={`w-4 h-4 ${
                  pacing.status === 'overtime'
                    ? 'text-rose-400'
                    : pacing.status === 'behind' || pacing.status === 'tight'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }`}
              />
              <span className="text-lg font-extrabold tracking-tight text-white tnum">
                {pacing.status === 'overtime'
                  ? `+${formatClock(pacing.overtimeSec)}`
                  : formatClock(pacing.remainingSec)}
              </span>
            </div>
            <span
              className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                pacing.status === 'idle'
                  ? 'bg-[#20242e] text-gray-400'
                  : pacing.status === 'on_pace'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : pacing.status === 'tight'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {pacing.status === 'idle'
                ? 'Tap Set or Here to Start 30:00'
                : pacing.status === 'on_pace'
                ? `On Pace · Rest ${formatClock(pacing.recommendedRestSec)}`
                : pacing.status === 'tight'
                ? `Tight · Rest ${formatClock(pacing.recommendedRestSec)}`
                : pacing.status === 'behind'
                ? `Behind · Rest ${formatClock(pacing.recommendedRestSec)}`
                : '30:00 Reached · Overtime'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowFinish(true)}
            className="px-3.5 py-2 rounded-xl bg-[#e11d48] text-white text-xs font-bold active:scale-95 shadow"
          >
            Finish
          </button>
        </div>

        {/* 30-Min Progress Bar */}
        <div className="h-1 w-full bg-[#1b202b]">
          <div
            className={`h-full transition-all duration-500 ${
              pacing.status === 'overtime'
                ? 'bg-rose-500'
                : pacing.status === 'behind'
                ? 'bg-amber-500'
                : 'bg-emerald-500'
            }`}
            style={{
              width: `${Math.min(100, (pacing.elapsedSec / 1800) * 100)}%`,
            }}
          />
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        {/* Session Meta Banner */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-rose-400">
              Phase {draft.phase} · Week {draft.week} · Day {draft.day}
            </p>
            <h1 className="text-base font-bold text-white">{prescription.title}</h1>
          </div>
          <button
            type="button"
            onClick={() => setShowRpeGuide(true)}
            className="px-3 py-1.5 rounded-xl bg-[#171a21] border border-[#2a303d] text-xs font-semibold text-gray-300 inline-flex items-center gap-1.5"
          >
            <HelpCircle className="w-3.5 h-3.5 text-rose-400" />
            RPE Guide
          </button>
        </div>

        {/* Dynamic Smart Pace Trim Nudge */}
        {pacing.suggestTrimSet && trimTarget && (
          <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-500/40 flex items-center justify-between gap-3">
            <div className="text-xs text-amber-100 leading-snug">
              <p className="font-bold text-amber-300">Tight for 30:00</p>
              <p>
                Rest is auto-trimmed to {formatClock(pacing.recommendedRestSec)}. Drop{' '}
                {trimTarget.pairedTarget ? '1 superset round' : '1 repeat set'} to finish on time?
              </p>
            </div>
            <button
              type="button"
              onClick={handleTrimOneSetForPace}
              className="shrink-0 px-3 py-2 rounded-xl bg-amber-500 text-black text-xs font-bold inline-flex items-center gap-1.5 active:scale-95"
            >
              <Scissors className="w-3.5 h-3.5" />
              {trimTarget.pairedTarget ? 'Trim 1 Pair' : 'Trim 1 Set'}
            </button>
          </div>
        )}

        {/* Phase 1 Floor Superset Hint + Core Exercise Cards */}
        {coreExercises.map(({ ex, idx }, pos) => {
          const prevEx = pos > 0 ? coreExercises[pos - 1].ex : null;
          const showSupersetDivider = ex.isSupersetPair && (!prevEx || !prevEx.isSupersetPair);
          return (
            <React.Fragment key={`${ex.slotId}-${idx}`}>
              {showSupersetDivider && (
                <div className="px-3.5 py-2 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-300">
                    Floor Rehab Superset (~4 min)
                  </span>
                  <span className="text-[11px] text-gray-300">
                    Alternate A ↔ B · 35s between
                  </span>
                </div>
              )}
              {renderExerciseCard(ex, idx)}
            </React.Fragment>
          );
        })}

        {/* Collapsed "If Time Remains (Bonus)" Section */}
        {bonusExercises.length > 0 && (
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={() =>
                onUpdateDraft({ ...draft, bonusExpanded: !draft.bonusExpanded })
              }
              className={`w-full px-4 py-3.5 rounded-2xl border flex items-center justify-between transition ${
                pacing.bonusReady
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
                  : 'bg-[#171a21] border-[#2a303d] text-gray-300'
              }`}
            >
              <div className="text-left">
                <p className="text-xs font-bold uppercase tracking-wider">
                  {pacing.bonusReady
                    ? `${formatClock(pacing.remainingSec)} left · Bonus Unlocked!`
                    : 'If Time Remains (Optional Bonus)'}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {bonusExercises.map((b) => b.ex.exerciseName).join(' · ')}
                </p>
              </div>
              {draft.bonusExpanded ? (
                <ChevronUp className="w-5 h-5 shrink-0" />
              ) : (
                <ChevronDown className="w-5 h-5 shrink-0" />
              )}
            </button>

            {draft.bonusExpanded &&
              bonusExercises.map(({ ex, idx }) => renderExerciseCard(ex, idx))}
          </div>
        )}

        {/* Bottom Complete Session CTA */}
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setShowFinish(true)}
            className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-bold text-base shadow-lg shadow-rose-950/50 active:scale-[0.99] transition"
          >
            Finish Workout ({totalCompletedSets}{' '}
            {totalCompletedSets === 1 ? 'Set' : 'Sets'} Logged)
          </button>
        </div>
      </main>

      {/* Floating Rest Timer Pill */}
      {restEndMs && (
        <div className="fixed bottom-4 left-0 right-0 z-40 px-4 pointer-events-none safe-bottom">
          <div className="max-w-lg mx-auto pointer-events-auto rounded-2xl bg-[#1c212c]/95 backdrop-blur-md border border-[#343d52] shadow-2xl overflow-hidden">
            <div className="h-1 bg-[#2a3142]">
              <div
                className={`h-full transition-all duration-300 ${
                  restRemainingSec === 0 ? 'bg-emerald-400' : 'bg-[#e11d48]'
                }`}
                style={{
                  width: `${
                    restTotalSec > 0
                      ? Math.max(
                          0,
                          Math.min(
                            100,
                            ((restTotalSec - restRemainingSec) / restTotalSec) * 100
                          )
                        )
                      : 100
                  }%`,
                }}
              />
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Timer
                  className={`w-5 h-5 ${
                    restRemainingSec === 0 ? 'text-emerald-400 animate-pulse' : 'text-rose-400'
                  }`}
                />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    {restRemainingSec === 0 ? 'Rest Done — Next Set!' : restLabel}
                  </p>
                  <p
                    className={`text-xl font-extrabold leading-none tnum ${
                      restRemainingSec === 0 ? 'text-emerald-400' : 'text-white'
                    }`}
                  >
                    {formatClock(restRemainingSec)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => adjustRest(-15)}
                  className="px-2.5 py-2 rounded-xl bg-[#272e3d] text-xs font-bold text-gray-200 tnum active:scale-95"
                >
                  -15s
                </button>
                <button
                  type="button"
                  onClick={() => adjustRest(30)}
                  className="px-2.5 py-2 rounded-xl bg-[#272e3d] text-xs font-bold text-gray-200 tnum active:scale-95"
                >
                  +30s
                </button>
                <button
                  type="button"
                  onClick={dismissRest}
                  className="p-2 rounded-xl bg-[#272e3d] text-gray-400 active:scale-95"
                  aria-label="Dismiss rest timer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modals / Sheets */}
      {swapExIdx !== null && draft.exercises[swapExIdx] && (
        <SwapExerciseSheet
          open
          movementClass={draft.exercises[swapExIdx].movementClass}
          currentExerciseId={draft.exercises[swapExIdx].exerciseId}
          customExercises={settings.customExercises}
          onSelect={(ex, scope) => applyExerciseSwap(swapExIdx, ex, scope)}
          onCreateCustom={(ex, scope) => {
            onAddCustomExercise(ex);
            applyExerciseSwap(swapExIdx, ex, scope);
          }}
          onClose={() => setSwapExIdx(null)}
        />
      )}

      <FormCuesSheet exercise={cuesExercise} onClose={() => setCuesExercise(null)} />
      <RpeGuideSheet open={showRpeGuide} onClose={() => setShowRpeGuide(false)} />

      {showFinish && (
        <FinishSessionSheet
          open
          defaultDurationMin={elapsedMinutes}
          week={draft.week}
          day={draft.day}
          setsCompleted={totalCompletedSets}
          showPhase1Gate={shouldPromptPhase1Gate(
            draft.week,
            draft.day,
            cursorWeek ?? draft.week
          )}
          onSave={(payload) => {
            setShowFinish(false);
            onFinishSession(payload);
          }}
          onClose={() => setShowFinish(false)}
        />
      )}
    </div>
  );
};
