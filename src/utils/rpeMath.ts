import type { LoadType, LoggedSet, PhaseNumber, WarmupSetLog } from '../types';

/**
 * Exact BBM RPE Percentage Table from the spreadsheet's TABLES tab (RPE 6.5–10, 1–10 reps).
 */
const RPE_TABLE: Record<number, number[]> = {
  10: [1.0, 0.955, 0.922, 0.892, 0.863, 0.837, 0.811, 0.786, 0.762, 0.739],
  9.5: [0.978, 0.939, 0.907, 0.878, 0.85, 0.824, 0.799, 0.774, 0.751, 0.723],
  9: [0.955, 0.922, 0.892, 0.863, 0.837, 0.811, 0.786, 0.762, 0.739, 0.707],
  8.5: [0.939, 0.907, 0.878, 0.85, 0.824, 0.799, 0.774, 0.751, 0.723, 0.694],
  8: [0.922, 0.892, 0.863, 0.837, 0.811, 0.786, 0.762, 0.739, 0.707, 0.68],
  7.5: [0.907, 0.878, 0.85, 0.824, 0.799, 0.774, 0.751, 0.723, 0.694, 0.667],
  7: [0.892, 0.863, 0.837, 0.811, 0.786, 0.762, 0.739, 0.707, 0.68, 0.653],
  6.5: [0.878, 0.85, 0.824, 0.799, 0.774, 0.751, 0.723, 0.694, 0.667, 0.64],
};

/**
 * Exact BBM polynomial coefficients from tblRPECoefficientWithoutColumnHeaders:
 * p(x) = 0.0005 * x^2 - 0.0342 * x + 1.025, where x = reps + (10 - rpe)
 */
const COEF_A = 0.0005;
const COEF_B = -0.0342;
const COEF_C = 1.025;

export function getBbmPolyPercentage(reps: number, rpe: number): number {
  const effectiveReps = Math.max(1, Math.min(30, reps + (10 - rpe)));
  const pct = COEF_A * effectiveReps * effectiveReps + COEF_B * effectiveReps + COEF_C;
  return Math.max(0.35, Math.min(1.0, pct));
}

/**
 * Returns percentage of 1RM (0.35..1.0).
 * Uses BBM's exact polynomial for e1RM consistency with the weekly tabs (verified:
 * 350 lb x 8 @ 8 -> 478 lb; 390 lb x 5 @ 8 -> 482 lb) and supports RPE 4–10 & 1–20+ reps.
 */
export function getRpePercentage(reps: number, rpe: number, preferTable = false): number {
  if (preferTable && reps >= 1 && reps <= 10 && Number.isInteger(reps)) {
    const roundedRpe = Math.round(rpe * 2) / 2;
    const row = RPE_TABLE[roundedRpe];
    if (row) return row[reps - 1];
  }
  if (reps === 1 && rpe >= 10) return 1.0;
  return getBbmPolyPercentage(reps, rpe);
}

/**
 * Computes BBM Estimated 1RM (rounded up via Math.ceil, matching Excel ROUNDUP(..., 0)).
 */
export function calculateE1RM(
  weight: number | null,
  reps: number,
  rpe: number
): number | null {
  if (weight === null || weight <= 0 || reps <= 0 || rpe < 4 || rpe > 10) return null;
  const pct = getBbmPolyPercentage(reps, rpe);
  return Math.ceil(weight / pct);
}

export function roundToNearest(value: number, step = 5): number {
  if (value <= 0) return 0;
  return Math.max(step, Math.round(value / step) * step);
}

/**
 * Suggests a target working weight in lbs (rounded to nearest 5 lb) from a known e1RM.
 */
export function suggestTargetWeight(
  e1rm: number | null,
  targetReps: number,
  targetRpe: number,
  loadType: LoadType
): number | null {
  if (loadType === 'bw') return 0;
  if (e1rm === null || e1rm <= 0) return null;
  const pct = getRpePercentage(targetReps, targetRpe, false);
  return roundToNearest(e1rm * pct, 5);
}

/**
 * Generates Express Pin/Sled Warm-Up sets tailored for machines & upper-body dumbbells
 * (NO empty 45 lb barbell assumptions!).
 */
export function generateMachineWarmups(
  targetSet1Weight: number | null,
  targetReps: number,
  phase: PhaseNumber,
  loadType: LoadType,
  isBonus = false,
  isSupersetPair = false
): WarmupSetLog[] {
  // Floor / superset / bodyweight exercises need at most 1 quick prep check or none
  if (isSupersetPair || loadType === 'bw') {
    return [];
  }

  // Bonus exercises when already warmed up: just 1 fast feeler set
  if (isBonus) {
    const feeler =
      targetSet1Weight && targetSet1Weight >= 20
        ? roundToNearest(targetSet1Weight * 0.6, 5)
        : null;
    return [
      {
        id: 'wu-1',
        label: feeler ? `Light prep · ${feeler} lb × 6` : 'Light feeler set · 6–8 reps',
        weight: feeler,
        reps: 6,
        completed: false,
      },
    ];
  }

  // Phase 1 & 2: Set 1 starts at light RPE 4–5, so only 1 rapid light pin/sled ramp set is needed
  if (phase === 1 || phase === 2) {
    if (targetSet1Weight && targetSet1Weight >= 20) {
      const w1 = roundToNearest(targetSet1Weight * 0.55, 5);
      return [
        {
          id: 'wu-1',
          label: `Pin/Sled Prep · ${w1} lb × 8`,
          weight: w1,
          reps: 8,
          completed: false,
        },
      ];
    }
    return [
      {
        id: 'wu-1',
        label: 'Light Prep · ~50% × 8 reps',
        weight: null,
        reps: 8,
        completed: false,
      },
    ];
  }

  // Phase 3: heavier 5–8s starting at RPE 5–6 -> 2 rapid pin/sled ramp sets (~50% x 8, ~75% x 5)
  const ramp2Reps = Math.min(5, Math.max(3, targetReps));
  if (targetSet1Weight && targetSet1Weight >= 25) {
    const w1 = roundToNearest(targetSet1Weight * 0.5, 5);
    const w2 = roundToNearest(targetSet1Weight * 0.75, 5);
    const list: WarmupSetLog[] = [
      {
        id: 'wu-1',
        label: `Ramp 1 · ${w1} lb × 8`,
        weight: w1,
        reps: 8,
        completed: false,
      },
    ];
    if (w2 > w1) {
      list.push({
        id: 'wu-2',
        label: `Ramp 2 · ${w2} lb × ${ramp2Reps}`,
        weight: w2,
        reps: ramp2Reps,
        completed: false,
      });
    }
    return list;
  }

  return [
    {
      id: 'wu-1',
      label: 'Ramp 1 · Light (~50%) × 8',
      weight: null,
      reps: 8,
      completed: false,
    },
    {
      id: 'wu-2',
      label: `Ramp 2 · Moderate (~75%) × ${ramp2Reps}`,
      weight: null,
      reps: ramp2Reps,
      completed: false,
    },
  ];
}

export interface AutoregulationResult {
  sets: LoggedSet[];
  liveE1rm: number | null;
  overshotTopRpe: boolean;
}

/**
 * Recalculates live session e1RM from a completed set and dynamically updates
 * suggested & pre-filled weights on remaining unlogged sets (never overwriting logged sets).
 */
export function autoregulateRemainingSets(
  sets: LoggedSet[],
  completedIndex: number,
  loadType: LoadType
): AutoregulationResult {
  const completed = sets[completedIndex];
  if (!completed) {
    return { sets, liveE1rm: null, overshotTopRpe: false };
  }

  const maxPrescribedRpe = Math.max(...sets.map((s) => s.targetRpe));
  const overshotTopRpe =
    completed.completed &&
    completedIndex < sets.length - 1 &&
    completed.rpe >= maxPrescribedRpe &&
    completed.rpe > completed.targetRpe;

  if (loadType === 'bw' || !completed.weight || completed.weight <= 0) {
    return { sets, liveE1rm: null, overshotTopRpe };
  }

  const liveE1rm = calculateE1RM(completed.weight, completed.reps, completed.rpe);
  if (!liveE1rm) {
    return { sets, liveE1rm: null, overshotTopRpe };
  }

  const nextSets = sets.map((s, idx) => {
    if (idx === completedIndex) {
      return { ...s, e1rm: liveE1rm };
    }
    if (idx > completedIndex && !s.completed && !s.skipped) {
      const nextTarget = suggestTargetWeight(liveE1rm, s.targetReps, s.targetRpe, loadType);
      return {
        ...s,
        suggestedWeight: nextTarget,
        weight: nextTarget,
      };
    }
    return s;
  });

  return { sets: nextSets, liveE1rm, overshotTopRpe };
}

export function formatRpe(rpe: number): string {
  return Number.isInteger(rpe) ? `${rpe}` : rpe.toFixed(1);
}
