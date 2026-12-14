import type {
  ActiveWorkoutDraft,
  AppSettings,
  CompletedSession,
  GuidedStep,
  ProgramCursor,
  WorkoutExerciseLog,
  WorkoutLocation,
} from '../types';
import { getDayPrescription, getDaysInWeek } from '../data/program';
import { getExerciseById } from '../data/exercises';
import { generateMachineWarmups, suggestTargetWeight } from './rpeMath';

export function getOverrideKey(
  location: WorkoutLocation,
  phase: number,
  slotId: string
): string {
  return `${location}:p${phase}:${slotId}`;
}

export function getLatestE1rmForExercise(
  exerciseId: string,
  sessions: CompletedSession[]
): number | null {
  // Sessions are stored newest-first or arbitrary order; sort newest first
  const sorted = [...sessions].sort((a, b) => b.completedAt - a.completedAt);
  for (const session of sorted) {
    for (const ex of session.exercises) {
      if (ex.exerciseId !== exerciseId) continue;
      if (ex.loadType === 'bw' || ex.loadType === 'assisted') continue;
      const e1rms = ex.sets
        .filter(
          (s) =>
            s.completed &&
            typeof s.e1rm === 'number' &&
            Number.isFinite(s.e1rm) &&
            s.e1rm > 0
        )
        .map((s) => s.e1rm as number);
      if (e1rms.length > 0) {
        return Math.max(...e1rms);
      }
    }
  }
  return null;
}

export function getLastUsedWeightForExercise(
  exerciseId: string,
  sessions: CompletedSession[]
): number | null {
  const sorted = [...sessions].sort((a, b) => b.completedAt - a.completedAt);
  for (const session of sorted) {
    for (const ex of session.exercises) {
      if (ex.exerciseId !== exerciseId) continue;
      const weights = ex.sets
        .filter(
          (s) =>
            s.completed &&
            s.weight !== null &&
            Number.isFinite(s.weight) &&
            (ex.loadType === 'assisted' ? s.weight >= 0 : s.weight > 0)
        )
        .map((s) => s.weight as number);
      if (weights.length > 0) return weights[0];
    }
  }
  return null;
}

export function buildWorkoutDraft(
  week: number,
  day: number,
  sessions: CompletedSession[],
  settings: AppSettings,
  location: WorkoutLocation = 'gym'
): ActiveWorkoutDraft {
  const prescription = getDayPrescription(week, day, location);

  const exercises: WorkoutExerciseLog[] = prescription.slots.map((slot) => {
    const locOverrideKey = getOverrideKey(location, prescription.phase, slot.slotId);
    const legacyOverrideKey = `p${prescription.phase}:${slot.slotId}`;
    const resolvedId =
      settings.phaseExerciseOverrides[locOverrideKey] ||
      (location === 'gym' ? settings.phaseExerciseOverrides[legacyOverrideKey] : undefined) ||
      slot.defaultExerciseId;
    const def = getExerciseById(resolvedId, settings.customExercises);
    const latestE1rm =
      def.loadType === 'assisted' || def.loadType === 'bw'
        ? null
        : getLatestE1rmForExercise(def.id, sessions);
    const lastAssistedWeight =
      def.loadType === 'assisted'
        ? getLastUsedWeightForExercise(def.id, sessions)
        : null;

    const sets = slot.sets.map((sp, idx) => {
      const suggested =
        def.loadType === 'assisted'
          ? lastAssistedWeight
          : suggestTargetWeight(
              latestE1rm,
              sp.targetReps,
              sp.targetRpe,
              def.loadType
            );
      return {
        id: `${slot.slotId}-s${idx + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        setNumber: idx + 1,
        targetReps: sp.targetReps,
        targetRpe: sp.targetRpe,
        weight: def.loadType === 'bw' ? 0 : suggested,
        reps: sp.targetReps,
        rpe: sp.targetRpe,
        completed: false,
        suggestedWeight: suggested,
        e1rm: null,
      };
    });

    const firstSetTarget = sets[0]?.suggestedWeight ?? null;
    const warmups = generateMachineWarmups(
      firstSetTarget,
      slot.sets[0]?.targetReps ?? 8,
      prescription.phase,
      def.loadType,
      Boolean(slot.isBonus),
      Boolean(slot.isSupersetPair)
    );

    return {
      slotId: slot.slotId,
      label: slot.label,
      exerciseId: def.id,
      exerciseName: def.name,
      movementClass: slot.movementClass,
      loadType: def.loadType,
      isBonus: Boolean(slot.isBonus),
      isSupersetPair: slot.isSupersetPair,
      pairedSlotId: slot.pairedSlotId,
      painFlag: false,
      warmups,
      sets,
    };
  });

  return {
    sessionId: `w${week}d${day}-${Date.now()}`,
    phase: prescription.phase,
    week,
    day,
    location,
    startedAt: null,
    exercises,
    bonusExpanded: false,
    bonusAccepted: false,
  };
}

/**
 * Flattens a workout into a linear guided step sequence:
 * - Walks core exercises first, then bonus exercises (when `includeBonus` is true).
 * - Interleaves Phase 1 superset pairs round-by-round (A1 -> B1 -> A2 -> B2 -> A3 -> B3).
 * - Omits skipped sets (and omits warm-ups of fully-skipped exercises).
 * - Sets `stationSwitchBefore: true` on the first step of each new station after the first
 *   (never between alternating halves of the same superset).
 */
export function buildGuidedStepQueue(
  exercises: WorkoutExerciseLog[],
  includeBonus: boolean
): GuidedStep[] {
  const steps: GuidedStep[] = [];
  const visited = new Set<number>();

  const coreIndices: number[] = [];
  const bonusIndices: number[] = [];
  for (let i = 0; i < exercises.length; i++) {
    if (exercises[i].isBonus) {
      if (includeBonus) bonusIndices.push(i);
    } else {
      coreIndices.push(i);
    }
  }
  const orderedIndices = [...coreIndices, ...bonusIndices];

  let lastStationKey: string | null = null;

  const pushStep = (
    step: Omit<GuidedStep, 'stationSwitchBefore'>,
    stationKey: string
  ) => {
    const stationSwitchBefore =
      lastStationKey !== null && lastStationKey !== stationKey;
    steps.push({
      ...step,
      ...(stationSwitchBefore ? { stationSwitchBefore: true } : {}),
    });
    lastStationKey = stationKey;
  };

  for (const idx of orderedIndices) {
    if (visited.has(idx)) continue;
    const ex = exercises[idx];

    if (ex.isSupersetPair && ex.pairedSlotId) {
      const pairKey = [ex.slotId, ex.pairedSlotId].sort().join('|');
      const stationKey = `superset:${ex.isBonus ? 'bonus' : 'core'}:${pairKey}`;

      const groupIndices = orderedIndices.filter((candidateIdx) => {
        if (visited.has(candidateIdx)) return false;
        const cand = exercises[candidateIdx];
        if (!cand.isSupersetPair || !cand.pairedSlotId) return false;
        if (cand.isBonus !== ex.isBonus) return false;
        return [cand.slotId, cand.pairedSlotId].sort().join('|') === pairKey;
      });

      const sideAIndices = groupIndices.filter(
        (gIdx) => exercises[gIdx].slotId === ex.slotId
      );
      const sideBIndices = groupIndices.filter(
        (gIdx) => exercises[gIdx].slotId !== ex.slotId
      );

      for (const gIdx of groupIndices) {
        visited.add(gIdx);
      }

      const collectActiveSets = (indices: number[]) => {
        const refs: Array<{
          exerciseIndex: number;
          setIndex: number;
          setId: string;
          isBonus: boolean;
        }> = [];
        for (const gIdx of indices) {
          const gEx = exercises[gIdx];
          for (let sIdx = 0; sIdx < gEx.sets.length; sIdx++) {
            const s = gEx.sets[sIdx];
            if (s.skipped) continue;
            refs.push({
              exerciseIndex: gIdx,
              setIndex: sIdx,
              setId: s.id,
              isBonus: gEx.isBonus,
            });
          }
        }
        return refs;
      };

      const sideASets = collectActiveSets(sideAIndices);
      const sideBSets = collectActiveSets(sideBIndices);

      // Emit warmups only for halves that have active sets (supersets normally have 0 warmups)
      for (const gIdx of [...sideAIndices, ...sideBIndices]) {
        const gEx = exercises[gIdx];
        if (gEx.sets.length > 0 && gEx.sets.every((s) => Boolean(s.skipped))) {
          continue;
        }
        for (let wIdx = 0; wIdx < gEx.warmups.length; wIdx++) {
          const wu = gEx.warmups[wIdx];
          pushStep(
            {
              stepId: `wu:${gIdx}:${wu.id}`,
              kind: 'warmup',
              exerciseIndex: gIdx,
              warmupIndex: wIdx,
              isBonus: gEx.isBonus,
            },
            stationKey
          );
        }
      }

      const hasBothSides = sideASets.length > 0 && sideBSets.length > 0;
      const totalRounds = Math.max(sideASets.length, sideBSets.length);

      for (let r = 0; r < totalRounds; r++) {
        const a = sideASets[r];
        if (a) {
          pushStep(
            {
              stepId: `set:${a.exerciseIndex}:${a.setId}`,
              kind: 'set',
              exerciseIndex: a.exerciseIndex,
              setIndex: a.setIndex,
              isBonus: a.isBonus,
              ...(hasBothSides
                ? {
                    isSupersetRound: true,
                    supersetRoundNum: r + 1,
                    supersetRoundsTotal: totalRounds,
                  }
                : {}),
            },
            stationKey
          );
        }
        const b = sideBSets[r];
        if (b) {
          pushStep(
            {
              stepId: `set:${b.exerciseIndex}:${b.setId}`,
              kind: 'set',
              exerciseIndex: b.exerciseIndex,
              setIndex: b.setIndex,
              isBonus: b.isBonus,
              ...(hasBothSides
                ? {
                    isSupersetRound: true,
                    supersetRoundNum: r + 1,
                    supersetRoundsTotal: totalRounds,
                  }
                : {}),
            },
            stationKey
          );
        }
      }
      continue;
    }

    visited.add(idx);

    // If every working set of this exercise was skipped, omit its warmups too
    if (ex.sets.length > 0 && ex.sets.every((s) => Boolean(s.skipped))) {
      continue;
    }

    const stationKey = `ex:${idx}:${ex.slotId}`;

    for (let wIdx = 0; wIdx < ex.warmups.length; wIdx++) {
      const wu = ex.warmups[wIdx];
      pushStep(
        {
          stepId: `wu:${idx}:${wu.id}`,
          kind: 'warmup',
          exerciseIndex: idx,
          warmupIndex: wIdx,
          isBonus: ex.isBonus,
        },
        stationKey
      );
    }

    for (let sIdx = 0; sIdx < ex.sets.length; sIdx++) {
      const s = ex.sets[sIdx];
      if (s.skipped) continue;
      pushStep(
        {
          stepId: `set:${idx}:${s.id}`,
          kind: 'set',
          exerciseIndex: idx,
          setIndex: sIdx,
          isBonus: ex.isBonus,
        },
        stationKey
      );
    }
  }

  return steps;
}

export function isGuidedStepCompleted(
  step: GuidedStep,
  exercises: WorkoutExerciseLog[]
): boolean {
  const ex = exercises[step.exerciseIndex];
  if (!ex) return true;
  if (step.kind === 'warmup') {
    const wu =
      step.warmupIndex !== undefined ? ex.warmups[step.warmupIndex] : undefined;
    return wu ? wu.completed : true;
  }
  const set = step.setIndex !== undefined ? ex.sets[step.setIndex] : undefined;
  return set ? set.completed || Boolean(set.skipped) : true;
}

/**
 * Returns the index of the first incomplete step in `steps`, or -1 when all steps are completed.
 */
export function findFirstIncompleteStepIndex(
  steps: GuidedStep[],
  exercises: WorkoutExerciseLog[]
): number {
  for (let i = 0; i < steps.length; i++) {
    if (!isGuidedStepCompleted(steps[i], exercises)) {
      return i;
    }
  }
  return -1;
}

/**
 * Returns whether finishing this (week, day) triggers the Phase 1 Repeat vs. Advance prompt.
 * Only prompts while the program cursor is still in Phase 1 (cursorWeek <= 3).
 */
export function shouldPromptPhase1Gate(
  week: number,
  day: number,
  cursorWeek = week
): boolean {
  return cursorWeek <= 3 && (week === 1 || week === 2) && day === 3;
}

export function advanceCursorAfterSession(
  current: ProgramCursor,
  completedWeek: number,
  completedDay: number,
  phase1Decision?: 'repeat' | 'advance_phase2'
): ProgramCursor {
  // Never regress the program cursor on backward replays of earlier workouts
  if (
    completedWeek < current.week ||
    (completedWeek === current.week && completedDay < current.day)
  ) {
    return current;
  }

  if (phase1Decision === 'advance_phase2') {
    return {
      week: 4,
      day: 1,
      phase1WeeksCompleted: Math.max(current.phase1WeeksCompleted, completedWeek),
    };
  }

  if (phase1Decision === 'repeat') {
    const nextWeek = Math.min(3, completedWeek + 1);
    return {
      week: nextWeek,
      day: 1,
      phase1WeeksCompleted: Math.max(current.phase1WeeksCompleted, completedWeek),
    };
  }

  const daysThisWeek = getDaysInWeek(completedWeek).length;
  if (completedDay < daysThisWeek) {
    return {
      ...current,
      week: completedWeek,
      day: completedDay + 1,
    };
  }

  if (completedWeek < 12) {
    return {
      week: completedWeek + 1,
      day: 1,
      phase1WeeksCompleted:
        completedWeek <= 3
          ? Math.max(current.phase1WeeksCompleted, completedWeek)
          : current.phase1WeeksCompleted,
    };
  }

  // Program complete (Week 12 Day 4) -> stay on Week 12 Day 4 or loop cleanly
  return {
    ...current,
    week: 12,
    day: 4,
  };
}

/**
 * Finds the most recent completed session if it is eligible for the 24-hour flare check
 * banner (between 18 hours and 96 hours after completion, still 'pending').
 * Inspects only the latest session so newer workouts supersede stale prompts.
 */
export function findPending24hCheckSession(
  sessions: CompletedSession[],
  nowMs: number
): CompletedSession | null {
  if (sessions.length === 0) return null;
  const MIN_MS = 18 * 60 * 60 * 1000;
  const MAX_MS = 96 * 60 * 60 * 1000;
  const sorted = [...sessions].sort((a, b) => b.completedAt - a.completedAt);
  const latest = sorted[0];
  if (!latest || latest.flare24h !== 'pending') return null;
  const elapsed = nowMs - latest.completedAt;
  if (elapsed >= MIN_MS && elapsed <= MAX_MS) {
    return latest;
  }
  return null;
}
