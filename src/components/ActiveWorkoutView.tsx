import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Flame,
  Footprints,
  Info,
  MoreHorizontal,
  Scissors,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import type {
  ActiveWorkoutDraft,
  AppSettings,
  CompletedSession,
  EffortRating,
  ExerciseDef,
  GuidedStep,
  LoadType,
  LoggedSet,
  WarmupSetLog,
  WorkoutExerciseLog,
  WorkoutLocation,
} from '../types';
import { getExerciseById } from '../data/exercises';
import {
  autoregulateRemainingSets,
  calculateE1RM,
  describeEffortPlainEnglish,
  effortToRpe,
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
  buildGuidedStepQueue,
  findFirstIncompleteStepIndex,
  getLastUsedWeightForExercise,
  getLatestE1rmForExercise,
  isGuidedStepCompleted,
  shouldPromptPhase1Gate,
} from '../utils/workoutFactory';
import { playFinishChime, playRestDoneChime, unlockAudio } from '../utils/audio';
import {
  FinishSessionSheet,
  FormCuesSheet,
  SwapExerciseSheet,
  WorkoutOptionsSheet,
} from './WorkoutSheets';

const STALE_CHIME_THRESHOLD_MS = 10_000;

function getWeightWhisper(loadType: LoadType): string {
  switch (loadType) {
    case 'plates_added':
      return 'Plates added only';
    case 'db_per_hand':
      return 'Weight of 1 dumbbell';
    case 'stack':
      return 'Machine pin weight';
    case 'bw_plus':
      return '0 = bodyweight only';
    case 'assisted':
      return 'Assist Pin · Pin weight (lower = stronger)';
    case 'bw':
      return 'No extra weight needed';
  }
}

function getWeightUnitSuffix(loadType: LoadType): string {
  switch (loadType) {
    case 'db_per_hand':
      return 'lb/ea';
    case 'assisted':
      return 'lb pin';
    default:
      return 'lb';
  }
}

function formatWeightButtonDisplay(weight: number | null, loadType: LoadType): {
  text: string;
  isUnset: boolean;
} {
  if (loadType === 'bw') {
    return { text: 'Bodyweight', isUnset: false };
  }
  if (loadType === 'bw_plus') {
    if (weight === null || !Number.isFinite(weight) || weight === 0) {
      return { text: '0 lb (BW)', isUnset: false };
    }
    return { text: `${weight} lb`, isUnset: false };
  }
  if (weight !== null && Number.isFinite(weight)) {
    return { text: `${weight} lb`, isUnset: false };
  }
  return {
    text: loadType === 'assisted' ? 'Set pin' : 'Set lb',
    isUnset: true,
  };
}

function formatWarmupTarget(
  wu: WarmupSetLog,
  loadType: LoadType
): { headline: string; note: string } {
  const repsPart = `${wu.reps} reps`;

  if (loadType === 'assisted') {
    if (wu.weight !== null && Number.isFinite(wu.weight) && wu.weight > 0) {
      return {
        headline: `${repsPart} · ${wu.weight} lb pin`,
        note: 'Assist Pin · More counterweight = easier feeler',
      };
    }
    return {
      headline: `${repsPart} · More Assist`,
      note: 'Add +15–20 lb to assist pin for a light feeler',
    };
  }

  if (loadType === 'bw_plus') {
    if (wu.weight !== null && Number.isFinite(wu.weight) && wu.weight > 0) {
      return {
        headline: `${repsPart} · +${wu.weight} lb`,
        note: 'Light added plate ramp before working sets',
      };
    }
    return {
      headline: `${repsPart} · Bodyweight`,
      note: 'Smooth active range of motion · No added weight',
    };
  }

  if (wu.weight !== null && Number.isFinite(wu.weight) && wu.weight > 0) {
    return {
      headline: `${repsPart} · ${wu.weight} lb`,
      note: `${getWeightWhisper(loadType)} · Light feeler`,
    };
  }

  const isModerate = /75%|moderate/i.test(wu.label);
  return {
    headline: `${repsPart} · ${isModerate ? 'Moderate' : 'Light'}`,
    note: isModerate
      ? `${getWeightWhisper(loadType)} · ~75% feeler`
      : `${getWeightWhisper(loadType)} · ~50% feeler`,
  };
}

function getSetOrdinalInfo(
  ex: WorkoutExerciseLog,
  setIndex: number
): { current: number; total: number } {
  let total = 0;
  let current = 1;
  for (let i = 0; i < ex.sets.length; i++) {
    if (ex.sets[i].skipped) continue;
    total += 1;
    if (i === setIndex) {
      current = total;
    }
  }
  return { current, total: Math.max(1, total) };
}

function formatStepShortLabel(
  step: GuidedStep,
  exercises: WorkoutExerciseLog[]
): string {
  const ex = exercises[step.exerciseIndex];
  if (!ex) return 'Step';
  if (step.kind === 'warmup') {
    return ex.warmups.length > 1 && step.warmupIndex !== undefined
      ? `Warm-Up ${step.warmupIndex + 1} · ${ex.exerciseName}`
      : `Warm-Up · ${ex.exerciseName}`;
  }
  if (step.isSupersetRound && step.supersetRoundNum && step.supersetRoundsTotal) {
    return `Round ${step.supersetRoundNum}/${step.supersetRoundsTotal} · ${ex.exerciseName}`;
  }
  const ord =
    step.setIndex !== undefined
      ? getSetOrdinalInfo(ex, step.setIndex)
      : { current: 1, total: 1 };
  return `Set ${ord.current} · ${ex.exerciseName}`;
}

function formatUpNextPreview(
  step: GuidedStep,
  exercises: WorkoutExerciseLog[]
): { badge: string; targetLine: string } {
  const ex = exercises[step.exerciseIndex];
  if (!ex) {
    return { badge: 'Next Step', targetLine: '' };
  }

  if (step.kind === 'warmup') {
    const wu =
      step.warmupIndex !== undefined ? ex.warmups[step.warmupIndex] : undefined;
    const badge =
      ex.warmups.length > 1 && step.warmupIndex !== undefined
        ? `Warm-Up ${step.warmupIndex + 1} of ${ex.warmups.length}`
        : 'Warm-Up';
    if (!wu) return { badge, targetLine: 'Light feeler' };
    const formatted = formatWarmupTarget(wu, ex.loadType);
    return {
      badge: step.isBonus ? `Bonus · ${badge}` : badge,
      targetLine: formatted.headline,
    };
  }

  const set = step.setIndex !== undefined ? ex.sets[step.setIndex] : undefined;
  const ord =
    step.setIndex !== undefined
      ? getSetOrdinalInfo(ex, step.setIndex)
      : { current: 1, total: 1 };
  const baseBadge =
    step.isSupersetRound && step.supersetRoundNum && step.supersetRoundsTotal
      ? `Floor Round ${step.supersetRoundNum} of ${step.supersetRoundsTotal}`
      : `Set ${ord.current} of ${ord.total}`;
  const badge = step.isBonus ? `Bonus · ${baseBadge}` : baseBadge;

  if (!set) return { badge, targetLine: '' };

  let weightPart: string;
  if (ex.loadType === 'bw') {
    weightPart = 'Bodyweight';
  } else if (ex.loadType === 'bw_plus') {
    weightPart =
      set.weight !== null && Number.isFinite(set.weight) && set.weight > 0
        ? `+${set.weight} lb`
        : 'Bodyweight';
  } else if (ex.loadType === 'assisted') {
    weightPart =
      set.weight !== null && Number.isFinite(set.weight)
        ? `${set.weight} lb pin`
        : 'Pick assist pin';
  } else if (ex.loadType === 'db_per_hand') {
    weightPart =
      set.weight !== null && Number.isFinite(set.weight)
        ? `${set.weight} lb/hand`
        : 'Pick dumbbell';
  } else {
    weightPart =
      set.weight !== null && Number.isFinite(set.weight)
        ? `${set.weight} lb`
        : 'Pick weight';
  }

  return {
    badge,
    targetLine: `${set.reps} reps · ${weightPart}`,
  };
}

export interface ActiveWorkoutViewProps {
  draft: ActiveWorkoutDraft;
  cursorWeek?: number;
  sessions: CompletedSession[];
  settings: AppSettings;
  onUpdateDraft: (next: ActiveWorkoutDraft) => void;
  onSaveOverride: (
    phase: number,
    slotId: string,
    exerciseId: string,
    location?: WorkoutLocation
  ) => void;
  onAddCustomExercise: (ex: ExerciseDef) => void;
  onSwitchLocation?: (nextLoc: WorkoutLocation) => void;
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
  onSwitchLocation,
  onFinishSession,
  onExit,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showDirectWeight, setShowDirectWeight] = useState(false);
  const [weightDraft, setWeightDraft] = useState('');
  const [showRepsAdjust, setShowRepsAdjust] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [swapExIdx, setSwapExIdx] = useState<number | null>(null);
  const [cuesExercise, setCuesExercise] = useState<ExerciseDef | null>(null);
  const [showFinish, setShowFinish] = useState(false);
  const [lastLoggedExIdx, setLastLoggedExIdx] = useState<number | null>(null);

  const location: WorkoutLocation = draft.location ?? 'gym';

  // Rest timer persisted on ActiveWorkoutDraft so exiting & resuming preserves it
  const restEndMs = draft.restEndMs ?? null;
  const restTotalSec = draft.restTotalSec ?? 75;
  const restLabel = draft.restLabel ?? 'Rest';

  // Track which restEndMs already alerted or auto-cleared
  const lastAlertedRestEndMsRef = useRef<number | null>(
    draft.restEndMs && Date.now() - draft.restEndMs > STALE_CHIME_THRESHOLD_MS
      ? draft.restEndMs
      : null
  );
  const autoClearedRestEndMsRef = useRef<number | null>(null);
  const budgetAlertedRef = useRef<boolean>(Boolean(draft.budgetAlerted));
  const autoOpenedFinishRef = useRef<boolean>(false);

  // Reset session-scoped refs & UI state whenever a different workout session loads (e.g. Switch Home/Gym)
  useEffect(() => {
    lastAlertedRestEndMsRef.current =
      draft.restEndMs && Date.now() - draft.restEndMs > STALE_CHIME_THRESHOLD_MS
        ? draft.restEndMs
        : null;
    autoClearedRestEndMsRef.current = null;
    autoOpenedFinishRef.current = false;
    setLastLoggedExIdx(null);
    setShowDirectWeight(false);
    setShowRepsAdjust(false);
    setSwapExIdx(null);
    setCuesExercise(null);
    setShowFinish(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.sessionId]);

  useEffect(() => {
    budgetAlertedRef.current = Boolean(draft.budgetAlerted);
  }, [draft.sessionId, draft.budgetAlerted]);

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

  const bonusExercises = useMemo(
    () => draft.exercises.filter((ex) => ex.isBonus),
    [draft.exercises]
  );

  const hasAnyBonusProgress = useMemo(
    () =>
      bonusExercises.some(
        (ex) =>
          ex.warmups.some((w) => w.completed) || ex.sets.some((s) => s.completed)
      ),
    [bonusExercises]
  );

  const hasPendingBonus = useMemo(
    () =>
      bonusExercises.some((ex) =>
        ex.sets.some((s) => !s.completed && !s.skipped)
      ),
    [bonusExercises]
  );

  const includeBonus = Boolean(draft.bonusAccepted || hasAnyBonusProgress);

  const steps = useMemo(
    () => buildGuidedStepQueue(draft.exercises, includeBonus),
    [draft.exercises, includeBonus]
  );

  const firstIncompleteIdx = useMemo(
    () => findFirstIncompleteStepIndex(steps, draft.exercises),
    [steps, draft.exercises]
  );

  const activeStep: GuidedStep | null =
    firstIncompleteIdx >= 0 ? steps[firstIncompleteIdx] : null;

  const completedStepsCount = useMemo(
    () =>
      steps.reduce(
        (count, step) =>
          count + (isGuidedStepCompleted(step, draft.exercises) ? 1 : 0),
        0
      ),
    [steps, draft.exercises]
  );

  const lastCompletedStep: GuidedStep | null = useMemo(() => {
    const startIdx =
      (firstIncompleteIdx === -1 ? steps.length : firstIncompleteIdx) - 1;
    for (let i = startIdx; i >= 0; i--) {
      if (isGuidedStepCompleted(steps[i], draft.exercises)) {
        return steps[i];
      }
    }
    return null;
  }, [steps, firstIncompleteIdx, draft.exercises]);

  const totalCompletedSets = useMemo(
    () =>
      draft.exercises.reduce(
        (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
        0
      ),
    [draft.exercises]
  );

  const restRemainingSec = restEndMs
    ? Math.max(0, Math.ceil((restEndMs - nowMs) / 1000))
    : 0;

  const showRestScreen = Boolean(restEndMs) && activeStep !== null;
  const showBonusGate =
    !showRestScreen &&
    activeStep === null &&
    !includeBonus &&
    hasPendingBonus &&
    pacing.remainingSec >= 240;
  const showAllDone = !showRestScreen && activeStep === null && !showBonusGate;

  // Reset inline controls whenever the active step changes
  const activeStepId = activeStep?.stepId ?? null;
  useEffect(() => {
    setShowDirectWeight(false);
    setShowRepsAdjust(false);
  }, [activeStepId]);

  // Atomic timer side-effects: rest auto-advance + 30:00 budget chime (persisted on draft)
  useEffect(() => {
    let patch: Partial<ActiveWorkoutDraft> | null = null;

    if (restEndMs) {
      if (activeStep === null) {
        if (autoClearedRestEndMsRef.current !== restEndMs) {
          autoClearedRestEndMsRef.current = restEndMs;
          patch = { restEndMs: null };
        }
      } else if (restRemainingSec === 0) {
        if (lastAlertedRestEndMsRef.current !== restEndMs) {
          lastAlertedRestEndMsRef.current = restEndMs;
          if (Date.now() - restEndMs <= STALE_CHIME_THRESHOLD_MS) {
            playRestDoneChime(settings.soundEnabled);
          }
        }
        if (autoClearedRestEndMsRef.current !== restEndMs) {
          autoClearedRestEndMsRef.current = restEndMs;
          patch = { restEndMs: null };
        }
      }
    }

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
      patch = { ...(patch ?? {}), budgetAlerted: true };
    }

    if (patch) {
      onUpdateDraft({ ...draft, ...patch });
    }
  }, [
    restEndMs,
    restRemainingSec,
    activeStep,
    draft,
    pacing.overtimeSec,
    settings.soundEnabled,
    onUpdateDraft,
  ]);

  // Auto-open 5-second Check-In when all queued steps finish (and not on Bonus Gate)
  useEffect(() => {
    if (showAllDone) {
      if (!autoOpenedFinishRef.current) {
        autoOpenedFinishRef.current = true;
        setShowFinish(true);
      }
    } else {
      autoOpenedFinishRef.current = false;
    }
  }, [showAllDone]);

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
    unlockAudio();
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

  const handleCompleteWarmup = (
    exIdx: number,
    wuIdx: number,
    skipRest: boolean
  ) => {
    const now = Date.now();
    const base = skipRest ? draft : ensureClockStarted(draft, now);
    const nextExercises = base.exercises.map((ex, i) => {
      if (i !== exIdx) return ex;
      const nextWarmups = ex.warmups.map((w, j) =>
        j === wuIdx ? { ...w, completed: true } : w
      );
      return { ...ex, warmups: nextWarmups };
    });

    const nextQueue = buildGuidedStepQueue(nextExercises, includeBonus);
    const hasNextStep =
      findFirstIncompleteStepIndex(nextQueue, nextExercises) !== -1;

    let nextDraft: ActiveWorkoutDraft = { ...base, exercises: nextExercises };
    if (!skipRest && hasNextStep) {
      nextDraft = withRestStarted(nextDraft, 30, 'Warm-Up Rest', now);
    } else if (nextDraft.restEndMs) {
      nextDraft = { ...nextDraft, restEndMs: null };
    }
    setLastLoggedExIdx(null);
    onUpdateDraft(nextDraft);
  };

  const handleLogWorkingSet = (
    exIdx: number,
    setIdx: number,
    rating: EffortRating
  ) => {
    const now = Date.now();
    const started = ensureClockStarted(draft, now);
    const ex = started.exercises[exIdx];
    const targetSet = ex?.sets[setIdx];
    if (!ex || !targetSet) return;

    const loggedRpe = effortToRpe(targetSet.targetRpe, rating);
    const resolvedWeight =
      targetSet.weight ??
      (ex.loadType === 'bw' || ex.loadType === 'bw_plus' ? 0 : null);

    let updatedSets: LoggedSet[] = ex.sets.map((s, j) => {
      if (j !== setIdx) return s;
      return {
        ...s,
        weight: resolvedWeight,
        rpe: loggedRpe,
        completed: true,
        skipped: false,
        e1rm: calculateE1RM(resolvedWeight, s.reps, loggedRpe, ex.loadType),
      };
    });

    const auto = autoregulateRemainingSets(updatedSets, setIdx, ex.loadType);
    updatedSets = auto.sets;

    const nextExercises = started.exercises.map((item, i) =>
      i === exIdx ? { ...item, sets: updatedSets } : item
    );

    const nextQueue = buildGuidedStepQueue(nextExercises, includeBonus);
    const nextIncompleteIdx = findFirstIncompleteStepIndex(
      nextQueue,
      nextExercises
    );

    let nextDraft: ActiveWorkoutDraft = {
      ...started,
      exercises: nextExercises,
    };

    if (nextIncompleteIdx !== -1) {
      const nextStep = nextQueue[nextIncompleteIdx];
      const nextPacing = computeLivePacing(
        nextExercises,
        draft.phase,
        nextDraft.startedAt,
        now
      );
      const isSupersetSwitch = Boolean(
        ex.isSupersetPair && !nextStep.stationSwitchBefore
      );
      const restSec = isSupersetSwitch ? 35 : nextPacing.recommendedRestSec;
      const label = isSupersetSwitch
        ? 'Superset Switch'
        : nextPacing.restTrimmed
        ? 'Rest (Auto-Tightened)'
        : 'Rest';
      nextDraft = withRestStarted(nextDraft, restSec, label, now);
    } else if (nextDraft.restEndMs) {
      nextDraft = { ...nextDraft, restEndMs: null };
    }

    setLastLoggedExIdx(exIdx);
    setShowDirectWeight(false);
    setShowRepsAdjust(false);
    onUpdateDraft(nextDraft);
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
      if (nextSets[setIdx]?.completed) {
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

  const toggleDirectWeight = (exIdx: number, setIdx: number) => {
    if (showDirectWeight) {
      setShowDirectWeight(false);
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
    setShowDirectWeight(true);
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

  const handleTogglePainFlag = (exIdx: number) => {
    const nextExercises = draft.exercises.map((ex, i) =>
      i === exIdx ? { ...ex, painFlag: !ex.painFlag } : ex
    );
    onUpdateDraft({ ...draft, exercises: nextExercises });
  };

  const handlePreviousStep = () => {
    if (!lastCompletedStep) return;
    const { exerciseIndex, kind, warmupIndex, setIndex } = lastCompletedStep;
    const nextExercises = draft.exercises.map((ex, i) => {
      if (i !== exerciseIndex) return ex;
      if (kind === 'warmup' && warmupIndex !== undefined) {
        return {
          ...ex,
          warmups: ex.warmups.map((w, j) =>
            j === warmupIndex ? { ...w, completed: false } : w
          ),
        };
      }
      if (kind === 'set' && setIndex !== undefined) {
        return {
          ...ex,
          sets: ex.sets.map((s, j) =>
            j === setIndex
              ? {
                  ...s,
                  completed: false,
                  skipped: false,
                  rpe: s.targetRpe,
                  e1rm: null,
                }
              : s
          ),
        };
      }
      return ex;
    });
    setLastLoggedExIdx(null);
    setShowFinish(false);
    onUpdateDraft({
      ...draft,
      exercises: nextExercises,
      restEndMs: null,
    });
  };

  const handleSkipExercise = (exIdx: number) => {
    const nextExercises = draft.exercises.map((ex, i) => {
      if (i !== exIdx) return ex;
      const nextSets = ex.sets.map((s) =>
        s.completed ? s : { ...s, skipped: true, completed: false, e1rm: null }
      );
      // If any set was already completed, mark remaining warmups complete so they don't linger
      const hasCompletedSets = nextSets.some((s) => s.completed);
      const nextWarmups = hasCompletedSets
        ? ex.warmups.map((w) => ({ ...w, completed: true }))
        : ex.warmups;
      return { ...ex, warmups: nextWarmups, sets: nextSets };
    });

    const nextQueue = buildGuidedStepQueue(nextExercises, includeBonus);
    const hasNextStep =
      findFirstIncompleteStepIndex(nextQueue, nextExercises) !== -1;

    setLastLoggedExIdx(null);
    onUpdateDraft({
      ...draft,
      exercises: nextExercises,
      restEndMs: hasNextStep ? draft.restEndMs : null,
    });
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

    const nextQueue = buildGuidedStepQueue(nextExercises, includeBonus);
    const hasNextStep =
      findFirstIncompleteStepIndex(nextQueue, nextExercises) !== -1;

    onUpdateDraft({
      ...draft,
      exercises: nextExercises,
      restEndMs: hasNextStep ? draft.restEndMs : null,
    });
  };

  const applyExerciseSwap = (
    exIdx: number,
    newDef: ExerciseDef,
    scope: 'session' | 'phase'
  ) => {
    const target = draft.exercises[exIdx];
    if (!target) return;

    if (scope === 'phase') {
      onSaveOverride(draft.phase, target.slotId, newDef.id, location);
    }

    setShowDirectWeight(false);
    setShowRepsAdjust(false);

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

    const computeSuggestedForSet = (
      s: Pick<LoggedSet, 'targetReps' | 'targetRpe'>
    ) =>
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

  // Determine active exercise context (for active step, rest preview, and options menu)
  const activeExIdx = activeStep ? activeStep.exerciseIndex : null;
  const activeEx =
    activeExIdx !== null ? draft.exercises[activeExIdx] ?? null : null;
  const activeExDef = activeEx
    ? getExerciseById(activeEx.exerciseId, settings.customExercises)
    : null;

  // Determine if the exercise just logged overshot its top prescribed RPE
  const overshotExIdx: number | null = useMemo(() => {
    if (!showRestScreen) return null;
    if (
      lastLoggedExIdx !== null &&
      draft.exercises[lastLoggedExIdx] &&
      hasOvershotTopRpe(draft.exercises[lastLoggedExIdx].sets)
    ) {
      return lastLoggedExIdx;
    }
    if (
      lastCompletedStep &&
      lastCompletedStep.kind === 'set' &&
      draft.exercises[lastCompletedStep.exerciseIndex] &&
      hasOvershotTopRpe(draft.exercises[lastCompletedStep.exerciseIndex].sets)
    ) {
      return lastCompletedStep.exerciseIndex;
    }
    return null;
  }, [showRestScreen, lastLoggedExIdx, lastCompletedStep, draft.exercises]);

  const overshotEx =
    overshotExIdx !== null ? draft.exercises[overshotExIdx] ?? null : null;
  const overshotRemainingCount = overshotEx
    ? overshotEx.sets.filter((s) => !s.completed && !s.skipped).length
    : 0;

  const elapsedMinutes = Math.max(1, Math.round(pacing.elapsedSec / 60));

  const totalStepsCount = steps.length;
  const displayStepNum =
    firstIncompleteIdx >= 0
      ? Math.min(totalStepsCount, firstIncompleteIdx + 1)
      : totalStepsCount;
  const stepProgressPct =
    totalStepsCount > 0
      ? Math.min(100, Math.round((completedStepsCount / totalStepsCount) * 100))
      : 100;

  const bonusDisplayName =
    bonusExercises.map((ex) => ex.exerciseName).join(' + ') || 'Bonus';

  const canSwitchLocation = totalCompletedSets === 0 && Boolean(onSwitchLocation);

  const renderWarmupStep = (
    step: GuidedStep,
    ex: WorkoutExerciseLog,
    exIdx: number,
    exDef: ExerciseDef
  ) => {
    const wuIdx = step.warmupIndex ?? 0;
    const wu = ex.warmups[wuIdx];
    if (!wu) return null;

    const target = formatWarmupTarget(wu, ex.loadType);
    const pillLabel =
      ex.warmups.length > 1
        ? `Warm-Up ${wuIdx + 1} of ${ex.warmups.length}`
        : 'Warm-Up';

    return (
      <div className="flex-1 flex flex-col justify-between px-5 pt-4 pb-4 safe-bottom min-h-0">
        <div className="flex-1 flex flex-col justify-center items-center text-center min-h-0">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold uppercase tracking-wider">
            <Flame className="w-3.5 h-3.5" />
            {step.isBonus ? `Bonus · ${pillLabel}` : pillLabel}
          </span>

          <div className="mt-4 flex items-center justify-center gap-2 max-w-full">
            <h1 className="text-[24px] sm:text-[26px] font-extrabold text-white leading-tight tracking-tight min-w-0">
              {ex.exerciseName}
            </h1>
            <button
              type="button"
              onClick={() => setCuesExercise(exDef)}
              aria-label="How to do this exercise"
              className="shrink-0 w-8 h-8 rounded-full bg-[#1c202a] border border-[#2c3344] text-gray-300 flex items-center justify-center active:scale-95"
            >
              <Info className="w-4 h-4" />
            </button>
          </div>

          {ex.painFlag && (
            <button
              type="button"
              onClick={() => setSwapExIdx(exIdx)}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-200 active:scale-95"
            >
              <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
              Back irritated — Tap to Swap
            </button>
          )}

          <div className="mt-6 w-full rounded-3xl bg-[#171a21] border border-[#2a303d] px-5 py-6">
            <p className="text-[26px] font-extrabold text-white tracking-tight tnum">
              {target.headline}
            </p>
            <p className="text-xs text-gray-400 mt-1.5">{target.note}</p>
          </div>
        </div>

        <div className="shrink-0 pt-4 space-y-2">
          <button
            type="button"
            onClick={() => handleCompleteWarmup(exIdx, wuIdx, false)}
            className="w-full py-4 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-lg shadow-lg shadow-amber-950/40 active:scale-[0.98] transition"
          >
            Done — 30s Rest
          </button>
          <button
            type="button"
            onClick={() => handleCompleteWarmup(exIdx, wuIdx, true)}
            className="w-full py-2.5 rounded-xl text-sm font-semibold text-gray-400 hover:text-gray-200 active:scale-95 transition"
          >
            Skip Warm-Up
          </button>
        </div>
      </div>
    );
  };

  const renderWorkingSetStep = (
    step: GuidedStep,
    ex: WorkoutExerciseLog,
    exIdx: number,
    exDef: ExerciseDef
  ) => {
    const setIdx = step.setIndex ?? 0;
    const currentSet = ex.sets[setIdx];
    if (!currentSet) return null;

    const ord = getSetOrdinalInfo(ex, setIdx);
    const pillBase =
      step.isSupersetRound && step.supersetRoundNum && step.supersetRoundsTotal
        ? `Floor Round ${step.supersetRoundNum} of ${step.supersetRoundsTotal}`
        : `Set ${ord.current} of ${ord.total}`;
    const pillLabel = step.isBonus ? `Bonus · ${pillBase}` : pillBase;

    const effortInfo = describeEffortPlainEnglish(currentSet.targetRpe);
    const weightDisplay = formatWeightButtonDisplay(currentSet.weight, ex.loadType);

    const easySubLabel =
      ex.loadType === 'bw'
        ? 'easier'
        : ex.loadType === 'assisted'
        ? '−pin next'
        : '+wt next';
    const hardSubLabel =
      ex.loadType === 'bw'
        ? 'harder'
        : ex.loadType === 'assisted'
        ? '+pin next'
        : '−wt next';

    return (
      <div className="flex-1 flex flex-col justify-between px-4 pt-3 pb-4 safe-bottom min-h-0">
        {/* Top/Center Guided Focus Block */}
        <div className="flex-1 flex flex-col justify-center min-h-0 space-y-4">
          {/* Pill & Exercise Title */}
          <div className="text-center">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider border ${
                step.isSupersetRound
                  ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                  : 'bg-[#171a21] border-[#2d3546] text-rose-300'
              }`}
            >
              {pillLabel}
            </span>

            <div className="mt-2.5 flex items-center justify-center gap-2 max-w-full">
              <h1 className="text-[24px] sm:text-[26px] font-extrabold text-white leading-tight tracking-tight min-w-0">
                {ex.exerciseName}
              </h1>
              <button
                type="button"
                onClick={() => setCuesExercise(exDef)}
                aria-label="How to do this exercise"
                className="shrink-0 w-8 h-8 rounded-full bg-[#1c202a] border border-[#2c3344] text-gray-300 flex items-center justify-center active:scale-95"
              >
                <Info className="w-4 h-4" />
              </button>
            </div>

            {ex.painFlag && (
              <button
                type="button"
                onClick={() => setSwapExIdx(exIdx)}
                className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-200 active:scale-95"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                Back irritated — Tap to Swap
              </button>
            )}
          </div>

          {/* Clear Target Block */}
          <div className="rounded-3xl bg-[#171a21] border border-[#2a303d] px-4 py-4 text-center">
            <div className="flex items-baseline justify-center gap-2.5 flex-wrap">
              <span className="text-[30px] font-extrabold text-white tracking-tight leading-none tnum">
                {currentSet.reps} reps
              </span>
              <span className="text-gray-500 font-bold">·</span>
              <span className="text-lg font-bold text-rose-300 leading-tight">
                {effortInfo.label}
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-1.5 tnum">
              (RPE {formatRpe(currentSet.targetRpe)})
              {currentSet.reps !== currentSet.targetReps
                ? ` · Target ${currentSet.targetReps} reps`
                : ` · ${effortInfo.detail}`}
            </p>
          </div>

          {/* Right-On-Screen Weight Control */}
          <div>
            {ex.loadType === 'bw' ? (
              <div className="flex flex-col items-center">
                <span className="inline-flex items-center px-5 py-2.5 rounded-2xl bg-[#171a21] border border-[#2a303d] text-base font-bold text-gray-200">
                  Bodyweight
                </span>
                <p className="text-[11px] text-gray-400 mt-1.5">
                  No extra weight needed
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-[46px_46px_1fr_46px_46px] gap-1.5 items-center">
                  <button
                    type="button"
                    onClick={() => applyWeightDelta(exIdx, setIdx, -10)}
                    className="h-12 rounded-2xl bg-[#1c202a] border border-[#2c3344] text-xs font-bold text-gray-200 tnum active:scale-95 transition"
                  >
                    −10
                  </button>
                  <button
                    type="button"
                    onClick={() => applyWeightDelta(exIdx, setIdx, -5)}
                    className="h-12 rounded-2xl bg-[#1c202a] border border-[#2c3344] text-xs font-bold text-gray-200 tnum active:scale-95 transition"
                  >
                    −5
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleDirectWeight(exIdx, setIdx)}
                    aria-label="Edit weight directly"
                    aria-expanded={showDirectWeight}
                    className={`h-12 px-2 rounded-2xl border font-extrabold tnum whitespace-nowrap flex items-center justify-center active:scale-[0.98] transition ${
                      showDirectWeight
                        ? 'bg-rose-500/15 border-rose-500 text-white text-lg'
                        : weightDisplay.isUnset
                        ? ex.loadType === 'assisted'
                          ? 'bg-[#171a21] border-dashed border-sky-500/50 text-sky-300 text-base'
                          : 'bg-[#171a21] border-dashed border-rose-500/50 text-rose-300 text-base'
                        : 'bg-[#171a21] border-[#323a4c] text-white text-xl'
                    }`}
                  >
                    {weightDisplay.text}
                  </button>

                  <button
                    type="button"
                    onClick={() => applyWeightDelta(exIdx, setIdx, 5)}
                    className="h-12 rounded-2xl bg-[#1c202a] border border-rose-500/30 text-xs font-bold text-rose-200 tnum active:scale-95 transition"
                  >
                    +5
                  </button>
                  <button
                    type="button"
                    onClick={() => applyWeightDelta(exIdx, setIdx, 10)}
                    className="h-12 rounded-2xl bg-[#1c202a] border border-rose-500/30 text-xs font-bold text-rose-200 tnum active:scale-95 transition"
                  >
                    +10
                  </button>
                </div>

                {showDirectWeight && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => applyWeightDelta(exIdx, setIdx, -2.5)}
                      className="h-11 px-2.5 rounded-xl bg-[#20242e] border border-[#2d3445] text-xs font-bold text-gray-200 tnum active:scale-95 shrink-0"
                    >
                      −2.5
                    </button>
                    <div className="relative flex-1 min-w-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        enterKeyHint="done"
                        value={weightDraft}
                        placeholder="0"
                        aria-label="Enter weight"
                        autoFocus
                        onChange={(e) =>
                          handleWeightDraftChange(exIdx, setIdx, e.target.value)
                        }
                        onBlur={() => handleWeightDraftBlur(exIdx, setIdx)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.currentTarget.blur();
                            setShowDirectWeight(false);
                          }
                        }}
                        className="w-full h-11 pl-3 pr-12 rounded-xl bg-[#0f1115] border border-rose-500/60 text-center text-base font-bold text-white tnum focus:outline-none focus:border-rose-400"
                      />
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-gray-400">
                        {getWeightUnitSuffix(ex.loadType)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => applyWeightDelta(exIdx, setIdx, 2.5)}
                      className="h-11 px-2.5 rounded-xl bg-[#20242e] border border-rose-500/30 text-xs font-bold text-rose-200 tnum active:scale-95 shrink-0"
                    >
                      +2.5
                    </button>
                  </div>
                )}

                <p
                  className={`text-[11px] text-center ${
                    ex.loadType === 'assisted' ? 'text-sky-300/90' : 'text-gray-400'
                  }`}
                >
                  {getWeightWhisper(ex.loadType)}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Bottom 1-Tap Effort Finish Zone */}
        <div className="shrink-0 pt-3 space-y-2.5">
          <button
            type="button"
            onClick={() => handleLogWorkingSet(exIdx, setIdx, 'just_right')}
            className="w-full py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-lg shadow-lg shadow-emerald-950/45 active:scale-[0.98] transition flex items-center justify-center gap-2"
          >
            <span>Just Right</span>
            <Check className="w-5 h-5 stroke-[3]" />
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleLogWorkingSet(exIdx, setIdx, 'too_easy')}
              className="py-3 px-3 rounded-2xl bg-[#171a21] border border-[#2d3546] hover:border-sky-500/50 active:scale-[0.98] transition text-center"
            >
              <span className="block text-sm font-bold text-white">Too Easy</span>
              <span className="block text-[11px] font-medium text-sky-300 mt-0.5">
                {easySubLabel}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleLogWorkingSet(exIdx, setIdx, 'too_hard')}
              className="py-3 px-3 rounded-2xl bg-[#171a21] border border-[#2d3546] hover:border-amber-500/50 active:scale-[0.98] transition text-center"
            >
              <span className="block text-sm font-bold text-white">Too Hard</span>
              <span className="block text-[11px] font-medium text-amber-300 mt-0.5">
                {hardSubLabel}
              </span>
            </button>
          </div>

          {/* Subtle Different Reps? toggle */}
          <div className="pt-0.5 flex flex-col items-center">
            {showRepsAdjust ? (
              <div className="flex items-center justify-center gap-3 py-1">
                <button
                  type="button"
                  onClick={() =>
                    handleEditSetField(exIdx, setIdx, {
                      reps: Math.max(1, currentSet.reps - 1),
                    })
                  }
                  className="w-11 h-9 rounded-xl bg-[#20242e] border border-[#2f3646] text-sm font-bold text-gray-200 tnum active:scale-95"
                >
                  −1
                </button>
                <span className="min-w-[76px] text-center text-sm font-bold text-white tnum">
                  {currentSet.reps} reps
                </span>
                <button
                  type="button"
                  onClick={() =>
                    handleEditSetField(exIdx, setIdx, {
                      reps: currentSet.reps + 1,
                    })
                  }
                  className="w-11 h-9 rounded-xl bg-[#20242e] border border-[#2f3646] text-sm font-bold text-gray-200 tnum active:scale-95"
                >
                  +1
                </button>
                <button
                  type="button"
                  onClick={() => setShowRepsAdjust(false)}
                  className="px-2.5 h-9 rounded-xl text-xs font-semibold text-gray-400 hover:text-white"
                >
                  Done
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowRepsAdjust(true)}
                className="py-1 px-3 text-xs font-semibold text-gray-400 hover:text-gray-200 active:scale-95 transition"
              >
                Different reps?
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderRestScreen = (nextStep: GuidedStep, nextEx: WorkoutExerciseLog) => {
    const preview = formatUpNextPreview(nextStep, draft.exercises);
    const restPct =
      restTotalSec > 0
        ? Math.max(
            0,
            Math.min(100, ((restTotalSec - restRemainingSec) / restTotalSec) * 100)
          )
        : 100;

    return (
      <div className="flex-1 flex flex-col justify-between px-5 pt-4 pb-4 safe-bottom min-h-0">
        {/* Top/Center Countdown */}
        <div className="flex-1 flex flex-col justify-center items-center min-h-0">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-400">
            {restLabel}
          </p>
          <p className="mt-2 text-[68px] font-extrabold tracking-tight leading-none text-white tnum">
            {formatClock(restRemainingSec)}
          </p>

          <div className="mt-4 w-full max-w-[260px] h-2 rounded-full bg-[#1d222f] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                restRemainingSec === 0 ? 'bg-emerald-400' : 'bg-[#e11d48]'
              }`}
              style={{ width: `${restPct}%` }}
            />
          </div>

          <div className="mt-6 w-full space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => adjustRest(-15)}
                className="py-3 rounded-2xl bg-[#171a21] border border-[#2a303d] text-sm font-bold text-gray-200 tnum active:scale-95 transition"
              >
                −15s
              </button>
              <button
                type="button"
                onClick={() => adjustRest(30)}
                className="py-3 rounded-2xl bg-[#171a21] border border-[#2a303d] text-sm font-bold text-gray-200 tnum active:scale-95 transition"
              >
                +30s
              </button>
            </div>
            <button
              type="button"
              onClick={dismissRest}
              className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-extrabold text-base shadow-lg shadow-rose-950/45 active:scale-[0.98] transition flex items-center justify-center gap-2"
            >
              <span>Skip Rest</span>
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Bottom: Up Next Preview + Optional Smart Chips */}
        <div className="shrink-0 pt-4 space-y-2.5">
          <div
            className={`rounded-3xl border p-4 ${
              nextStep.stationSwitchBefore
                ? 'bg-amber-500/10 border-amber-500/35'
                : 'bg-[#171a21] border-[#2a303d]'
            }`}
          >
            {nextStep.stationSwitchBefore ? (
              <>
                <div className="flex items-center gap-1.5 text-amber-300">
                  <Footprints className="w-4 h-4 shrink-0" />
                  <p className="text-[11px] font-bold uppercase tracking-wider">
                    Next Station · {preview.badge}
                  </p>
                </div>
                <p className="text-lg font-extrabold text-white mt-1 leading-snug">
                  Walk to {nextEx.exerciseName}
                </p>
                {preview.targetLine && (
                  <p className="text-sm font-semibold text-amber-200/90 mt-0.5 tnum">
                    {preview.targetLine}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Up Next · {preview.badge}
                </p>
                <p className="text-base font-bold text-white mt-1 leading-snug">
                  {nextEx.exerciseName}
                </p>
                {preview.targetLine && (
                  <p className="text-sm font-semibold text-rose-300 mt-0.5 tnum">
                    {preview.targetLine}
                  </p>
                )}
              </>
            )}
          </div>

          {overshotExIdx !== null && overshotEx && overshotRemainingCount > 0 && (
            <button
              type="button"
              onClick={() => handleSkipExercise(overshotExIdx)}
              className="w-full px-4 py-3 rounded-2xl bg-amber-500/12 border border-amber-500/40 text-left active:scale-[0.99] transition"
            >
              <p className="text-xs font-bold text-amber-300">
                Hit ceiling early — Skip remaining{' '}
                {overshotRemainingCount === 1
                  ? 'set?'
                  : `${overshotRemainingCount} sets?`}
              </p>
              <p className="text-[11px] text-amber-100/80 mt-0.5">
                {overshotEx.loadType === 'assisted'
                  ? 'Per BBM guide, move on or add assist pin counterweight.'
                  : overshotEx.loadType === 'bw'
                  ? 'Per BBM guide, you can move on and save energy.'
                  : 'Remaining load auto-trimmed down, or tap to move on.'}
              </p>
            </button>
          )}

          {pacing.suggestTrimSet && trimTarget && (
            <button
              type="button"
              onClick={handleTrimOneSetForPace}
              className="w-full px-4 py-3 rounded-2xl bg-amber-500/12 border border-amber-500/40 flex items-center justify-between gap-3 active:scale-[0.99] transition"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Scissors className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="text-xs font-bold text-amber-200 truncate">
                  {trimTarget.pairedTarget
                    ? 'Trim 1 pair to finish by 30:00'
                    : 'Trim 1 set to finish by 30:00'}
                </span>
              </div>
              <span className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500 text-black text-[11px] font-bold">
                Trim
              </span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderBonusGate = () => (
    <div className="flex-1 flex flex-col justify-between px-5 pt-6 pb-4 safe-bottom min-h-0">
      <div className="flex-1 flex flex-col justify-center items-center text-center min-h-0">
        <div className="w-16 h-16 rounded-3xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center">
          <Sparkles className="w-8 h-8" />
        </div>

        <h1 className="mt-5 text-[28px] font-extrabold text-white leading-tight tracking-tight">
          Core Workout Complete!
        </h1>

        <span className="mt-3 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-sm font-bold tnum">
          <Clock className="w-4 h-4" />
          {formatClock(pacing.remainingSec)} left on the clock
        </span>

        <div className="mt-6 w-full rounded-3xl bg-[#171a21] border border-[#2a303d] p-4 text-center">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Optional Bonus Available
          </p>
          <p className="text-base font-bold text-white mt-1">{bonusDisplayName}</p>
          <p className="text-xs text-gray-400 mt-1">
            You finished ahead of schedule. Wrap up now or add the bonus station.
          </p>
        </div>
      </div>

      <div className="shrink-0 pt-4 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowFinish(true)}
          className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-extrabold text-base shadow-lg shadow-rose-950/50 active:scale-[0.98] transition"
        >
          Finish Workout
        </button>
        <button
          type="button"
          onClick={() => {
            unlockAudio();
            onUpdateDraft({
              ...draft,
              bonusAccepted: true,
              bonusExpanded: true,
              restEndMs: null,
            });
          }}
          className="w-full px-4 py-4 rounded-2xl bg-[#171a21] border border-emerald-500/45 text-emerald-300 font-bold text-base leading-snug active:scale-[0.98] transition"
        >
          Do Bonus ({bonusDisplayName})
        </button>
      </div>
    </div>
  );

  const renderAllDoneFallback = () => (
    <div className="flex-1 flex flex-col justify-between px-5 pt-6 pb-4 safe-bottom min-h-0">
      <div className="flex-1 flex flex-col justify-center items-center text-center min-h-0">
        <div className="w-16 h-16 rounded-3xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center">
          <Check className="w-8 h-8 stroke-[2.75]" />
        </div>
        <h1 className="mt-5 text-[28px] font-extrabold text-white leading-tight">
          Workout Complete!
        </h1>
        <p className="mt-2 text-sm text-gray-400 tnum">
          {totalCompletedSets} {totalCompletedSets === 1 ? 'set' : 'sets'} logged ·{' '}
          {elapsedMinutes} min
        </p>
      </div>

      <div className="shrink-0 pt-4 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowFinish(true)}
          className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-extrabold text-base shadow-lg shadow-rose-950/50 active:scale-[0.98] transition"
        >
          Finish &amp; Check-In
        </button>
        {lastCompletedStep && (
          <button
            type="button"
            onClick={handlePreviousStep}
            className="w-full py-3 rounded-2xl bg-[#171a21] border border-[#2a303d] text-gray-300 font-semibold text-sm inline-flex items-center justify-center gap-2 active:scale-[0.98] transition"
          >
            <Undo2 className="w-4 h-4" />
            Redo Last Step
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="h-[100dvh] bg-[#0f1115] text-[#f3f4f6] flex flex-col overflow-hidden">
      {/* Minimal Guided Top Bar */}
      <header className="shrink-0 bg-[#0f1115]/95 backdrop-blur-md border-b border-[#232836] safe-top z-30">
        <div className="max-w-lg mx-auto px-4 py-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit workout (draft saved)"
            className="w-10 h-10 rounded-xl bg-[#171a21] border border-[#2a303d] text-gray-300 flex items-center justify-center active:scale-95 transition"
          >
            <X className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!draft.startedAt) onUpdateDraft(ensureClockStarted(draft));
            }}
            className="flex flex-col items-center min-w-0"
          >
            <span className="text-[11px] font-semibold text-gray-400 tnum truncate">
              {showBonusGate
                ? 'Core Complete'
                : showAllDone
                ? 'Workout Complete'
                : `Step ${displayStepNum} of ${totalStepsCount}`}
            </span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Clock
                className={`w-3.5 h-3.5 ${
                  pacing.status === 'overtime'
                    ? 'text-rose-400'
                    : pacing.status === 'behind' || pacing.status === 'tight'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }`}
              />
              <span
                className={`text-base font-extrabold tracking-tight leading-none tnum ${
                  pacing.status === 'overtime' ? 'text-rose-300' : 'text-white'
                }`}
              >
                {pacing.status === 'overtime'
                  ? `+${formatClock(pacing.overtimeSec)}`
                  : formatClock(pacing.remainingSec)}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowOptions(true)}
            aria-label="Workout options"
            className="w-10 h-10 rounded-xl bg-[#171a21] border border-[#2a303d] text-gray-200 flex items-center justify-center active:scale-95 transition"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>

        {/* Slim Step Progress Bar */}
        <div className="h-1 w-full bg-[#1b202b]">
          <div
            className={`h-full transition-all duration-300 ${
              stepProgressPct >= 100 ? 'bg-emerald-500' : 'bg-[#e11d48]'
            }`}
            style={{ width: `${stepProgressPct}%` }}
          />
        </div>
      </header>

      {/* Main Single-Step Viewport Body (zero scroll on 375x812 & 390x844; safe overflow fallback) */}
      <main className="flex-1 min-h-0 overflow-y-auto flex flex-col max-w-lg w-full mx-auto">
        {showRestScreen && activeStep && activeEx
          ? renderRestScreen(activeStep, activeEx)
          : showBonusGate
          ? renderBonusGate()
          : showAllDone
          ? renderAllDoneFallback()
          : activeStep && activeEx && activeExIdx !== null && activeExDef
          ? activeStep.kind === 'warmup'
            ? renderWarmupStep(activeStep, activeEx, activeExIdx, activeExDef)
            : renderWorkingSetStep(activeStep, activeEx, activeExIdx, activeExDef)
          : renderAllDoneFallback()}
      </main>

      {/* Workout Options Sheet */}
      <WorkoutOptionsSheet
        open={showOptions}
        exerciseName={activeEx?.exerciseName ?? null}
        painFlag={Boolean(activeEx?.painFlag)}
        canUndoPrevious={Boolean(lastCompletedStep)}
        previousStepLabel={
          lastCompletedStep
            ? formatStepShortLabel(lastCompletedStep, draft.exercises)
            : null
        }
        canSkipExercise={activeExIdx !== null && activeEx !== null}
        canSwitchLocation={canSwitchLocation}
        currentLocation={location}
        onShowCues={() => {
          if (activeExDef) setCuesExercise(activeExDef);
        }}
        onOpenSwap={() => {
          if (activeExIdx !== null) setSwapExIdx(activeExIdx);
        }}
        onTogglePainFlag={() => {
          if (activeExIdx !== null) handleTogglePainFlag(activeExIdx);
        }}
        onPreviousStep={handlePreviousStep}
        onSkipExercise={() => {
          if (activeExIdx !== null) handleSkipExercise(activeExIdx);
        }}
        onSwitchLocation={
          onSwitchLocation
            ? () => onSwitchLocation(location === 'home' ? 'gym' : 'home')
            : undefined
        }
        onFinishEarly={() => setShowFinish(true)}
        onClose={() => setShowOptions(false)}
      />

      {/* Swap Exercise Sheet */}
      {swapExIdx !== null && draft.exercises[swapExIdx] && (
        <SwapExerciseSheet
          open
          movementClass={draft.exercises[swapExIdx].movementClass}
          currentExerciseId={draft.exercises[swapExIdx].exerciseId}
          customExercises={settings.customExercises}
          location={location}
          onSelect={(ex, scope) => applyExerciseSwap(swapExIdx, ex, scope)}
          onCreateCustom={(ex, scope) => {
            onAddCustomExercise(ex);
            applyExerciseSwap(swapExIdx, ex, scope);
          }}
          onClose={() => setSwapExIdx(null)}
        />
      )}

      {/* Offline Form & Setup Cues Sheet */}
      <FormCuesSheet
        exercise={cuesExercise}
        onClose={() => setCuesExercise(null)}
      />

      {/* 5-Second Pain & Effort Check-In Sheet (Conditionally Mounted) */}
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
          location={location}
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
