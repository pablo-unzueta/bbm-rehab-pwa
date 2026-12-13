import type {
  ActiveWorkoutDraft,
  AppSettings,
  CompletedSession,
  ProgramCursor,
  WorkoutExerciseLog,
} from '../types';
import { getDayPrescription, getDaysInWeek } from '../data/program';
import { getExerciseById } from '../data/exercises';
import { generateMachineWarmups, suggestTargetWeight } from './rpeMath';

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
  settings: AppSettings
): ActiveWorkoutDraft {
  const prescription = getDayPrescription(week, day);

  const exercises: WorkoutExerciseLog[] = prescription.slots.map((slot) => {
    const overrideKey = `p${prescription.phase}:${slot.slotId}`;
    const resolvedId = settings.phaseExerciseOverrides[overrideKey] || slot.defaultExerciseId;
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
    startedAt: null,
    exercises,
    bonusExpanded: false,
  };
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
