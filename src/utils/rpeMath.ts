import type {
  EffortRating,
  LoadType,
  LoggedSet,
  PhaseNumber,
  WarmupSetLog,
} from '../types';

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
 * Returns null for bodyweight and counterweight-assisted movements or non-finite inputs.
 */
export function calculateE1RM(
  weight: number | null,
  reps: number,
  rpe: number,
  loadType?: LoadType
): number | null {
  if (loadType === 'bw' || loadType === 'assisted') return null;
  if (
    weight === null ||
    !Number.isFinite(weight) ||
    !Number.isFinite(reps) ||
    !Number.isFinite(rpe) ||
    weight <= 0 ||
    reps <= 0 ||
    rpe < 4 ||
    rpe > 10
  ) {
    return null;
  }
  const pct = getRpePercentage(reps, rpe, false);
  if (!Number.isFinite(pct) || pct <= 0) return null;
  return Math.ceil(weight / pct);
}

export function roundToNearest(value: number, step = 5, allowZero = false): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 5;
  const rounded = Math.round(value / safeStep) * safeStep;
  return allowZero ? Math.max(0, rounded) : Math.max(safeStep, rounded);
}

/**
 * Suggests a target working weight in lbs (rounded to nearest 5 lb) from a known e1RM.
 * Returns null for counterweight-assisted movements, 0 for bodyweight, and allows
 * bw_plus targets below 2.5 lb to round down to 0 (bodyweight only).
 */
export function suggestTargetWeight(
  e1rm: number | null,
  targetReps: number,
  targetRpe: number,
  loadType: LoadType
): number | null {
  if (loadType === 'assisted') return null;
  if (loadType === 'bw') return 0;
  if (
    e1rm === null ||
    !Number.isFinite(e1rm) ||
    !Number.isFinite(targetReps) ||
    !Number.isFinite(targetRpe) ||
    e1rm <= 0 ||
    targetReps <= 0 ||
    targetRpe < 4 ||
    targetRpe > 10
  ) {
    return null;
  }
  const pct = getRpePercentage(targetReps, targetRpe, false);
  if (!Number.isFinite(pct) || pct <= 0) return null;
  return roundToNearest(e1rm * pct, 5, loadType === 'bw_plus');
}

/**
 * Generates Express Pin/Sled/DB/BW+ Warm-Up sets tailored for machines, dumbbells,
 * assisted counterweight stacks, and weighted bodyweight movements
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
  // Floor / superset / bodyweight exercises need no weighted warm-up ramp
  if (isSupersetPair || loadType === 'bw') {
    return [];
  }

  const safeReps = Number.isFinite(targetReps) && targetReps > 0 ? targetReps : 8;
  const validTarget =
    targetSet1Weight !== null && Number.isFinite(targetSet1Weight) && targetSet1Weight > 0
      ? targetSet1Weight
      : null;

  // Counterweight-assisted machines: HIGHER pin weight = MORE assistance (easier)
  if (loadType === 'assisted') {
    const wuReps = isBonus ? 6 : 8;
    if (
      targetSet1Weight !== null &&
      Number.isFinite(targetSet1Weight) &&
      targetSet1Weight >= 0
    ) {
      const assistPin = roundToNearest(targetSet1Weight + 20, 5);
      return [
        {
          id: 'wu-1',
          label: `More Assist Prep · ${assistPin} lb pin × ${wuReps}`,
          weight: assistPin,
          reps: wuReps,
          completed: false,
        },
      ];
    }
    return [
      {
        id: 'wu-1',
        label: isBonus
          ? 'More assist feeler (+15–20 lb pin) × 6'
          : 'More assist prep (+15–20 lb pin) × 8',
        weight: null,
        reps: wuReps,
        completed: false,
      },
    ];
  }

  // Bodyweight + optional plate/DB: always warm up with BW first; add 50% plate ramp only if >= 35 lb
  if (loadType === 'bw_plus') {
    if (isBonus) {
      return [
        {
          id: 'wu-1',
          label: 'BW Prep · BW × 6',
          weight: 0,
          reps: 6,
          completed: false,
        },
      ];
    }
    const list: WarmupSetLog[] = [
      {
        id: 'wu-1',
        label: 'BW Prep · BW × 8',
        weight: 0,
        reps: 8,
        completed: false,
      },
    ];
    if (validTarget !== null && validTarget >= 35) {
      const plateRamp = roundToNearest(validTarget * 0.5, 5);
      const rampReps = Math.min(5, Math.max(3, safeReps));
      list.push({
        id: 'wu-2',
        label: `Plate Ramp · +${plateRamp} lb × ${rampReps}`,
        weight: plateRamp,
        reps: rampReps,
        completed: false,
      });
    }
    return list;
  }

  const isDb = loadType === 'db_per_hand';
  const prepPrefix = isDb ? 'DB Prep' : 'Pin/Sled Prep';
  const unit = isDb ? 'lb/hand' : 'lb';

  // Bonus exercises when already warmed up: just 1 fast feeler set
  if (isBonus) {
    const feeler =
      validTarget !== null && validTarget >= 20
        ? roundToNearest(validTarget * 0.6, 5)
        : null;
    return [
      {
        id: 'wu-1',
        label: feeler
          ? `${prepPrefix} · ${feeler} ${unit} × 6`
          : `${prepPrefix} · Light feeler × 6–8`,
        weight: feeler,
        reps: 6,
        completed: false,
      },
    ];
  }

  // Phase 1 & 2: Set 1 starts at light RPE 4–5, so only 1 rapid light prep set is needed
  if (phase === 1 || phase === 2) {
    if (validTarget !== null && validTarget >= 20) {
      const w1 = roundToNearest(validTarget * 0.55, 5);
      return [
        {
          id: 'wu-1',
          label: `${prepPrefix} · ${w1} ${unit} × 8`,
          weight: w1,
          reps: 8,
          completed: false,
        },
      ];
    }
    return [
      {
        id: 'wu-1',
        label: `${prepPrefix} · ~50% × 8 reps`,
        weight: null,
        reps: 8,
        completed: false,
      },
    ];
  }

  // Phase 3: heavier 5–8s starting at RPE 5–6 -> 2 rapid ramp sets (~50% x 8, ~75% x 5)
  const ramp2Reps = Math.min(5, Math.max(3, safeReps));
  if (validTarget !== null && validTarget >= 20) {
    const w1 = roundToNearest(validTarget * 0.5, 5);
    const w2 = roundToNearest(validTarget * 0.75, 5);
    const list: WarmupSetLog[] = [
      {
        id: 'wu-1',
        label: `${prepPrefix} 1 · ${w1} ${unit} × 8`,
        weight: w1,
        reps: 8,
        completed: false,
      },
    ];
    if (w2 > w1 && w2 < validTarget) {
      list.push({
        id: 'wu-2',
        label: `${prepPrefix} 2 · ${w2} ${unit} × ${ramp2Reps}`,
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
      label: `${prepPrefix} 1 · Light (~50%) × 8`,
      weight: null,
      reps: 8,
      completed: false,
    },
    {
      id: 'wu-2',
      label: `${prepPrefix} 2 · Moderate (~75%) × ${ramp2Reps}`,
      weight: null,
      reps: ramp2Reps,
      completed: false,
    },
  ];
}

/**
 * Returns true if any completed non-skipped set overshot the exercise's max active
 * prescribed RPE (computed over !s.skipped) while at least one trailing unlogged
 * (!completed && !skipped) set remains after it.
 */
export function hasOvershotTopRpe(sets: LoggedSet[]): boolean {
  const activeSets = sets.filter((s) => !s.skipped);
  if (activeSets.length === 0) return false;
  const maxPrescribedRpe = Math.max(...activeSets.map((s) => s.targetRpe));
  return sets.some(
    (s, idx) =>
      s.completed &&
      !s.skipped &&
      Number.isFinite(s.rpe) &&
      s.rpe >= maxPrescribedRpe &&
      s.rpe > s.targetRpe &&
      sets.slice(idx + 1).some((rem) => !rem.completed && !rem.skipped)
  );
}

export interface AutoregulationResult {
  sets: LoggedSet[];
  liveE1rm: number | null;
  overshotTopRpe: boolean;
}

/**
 * Recalculates live session e1RM from a completed set and dynamically updates
 * suggested & pre-filled weights on remaining unlogged sets (never overwriting logged sets).
 * Skips weight math for bodyweight and counterweight-assisted movements while preserving
 * accurate top-RPE overshoot detection.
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

  const overshotTopRpe = hasOvershotTopRpe(sets);

  if (
    !completed.completed ||
    completed.skipped ||
    loadType === 'bw' ||
    loadType === 'assisted' ||
    completed.weight === null ||
    !Number.isFinite(completed.weight) ||
    completed.weight <= 0
  ) {
    return { sets, liveE1rm: null, overshotTopRpe };
  }

  const liveE1rm = calculateE1RM(
    completed.weight,
    completed.reps,
    completed.rpe,
    loadType
  );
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

/**
 * Translates a numeric BBM RPE target into calm, plain-English effort copy for the guided UI.
 */
export function describeEffortPlainEnglish(rpe: number): {
  label: string;
  detail: string;
} {
  if (!Number.isFinite(rpe) || rpe <= 4.5) {
    return {
      label: 'Very Easy',
      detail: 'Very light active motion — zero strain',
    };
  }
  if (rpe <= 5.5) {
    return {
      label: 'Easy effort',
      detail: 'Light, smooth reps — 5+ reps left in tank',
    };
  }
  if (rpe <= 6.5) {
    return {
      label: 'Light–Moderate',
      detail: 'Controlled effort — ~4 reps left in tank',
    };
  }
  if (rpe <= 7.5) {
    return {
      label: 'Moderate (3 left)',
      detail: 'Steady work — about 3 reps left in tank',
    };
  }
  if (rpe <= 8.5) {
    return {
      label: 'Challenging (2 left)',
      detail: 'Solid effort — about 2 reps left in tank',
    };
  }
  return {
    label: 'Hard (1 left)',
    detail:
      rpe >= 9.5
        ? 'Near-maximal effort — 0–1 reps left'
        : 'Heavy effort — about 1 rep left in tank',
  };
}

/**
 * Maps the 1-tap V2 effort rating ("Too Easy" / "Just Right" / "Too Hard")
 * onto the exact BBM RPE scale (4..10 in 0.5 increments) so BBM autoregulation runs invisibly.
 */
export function effortToRpe(targetRpe: number, rating: EffortRating): number {
  const safeTarget = Number.isFinite(targetRpe)
    ? Math.max(4, Math.min(10, targetRpe))
    : 6;
  if (rating === 'just_right') {
    return safeTarget;
  }
  if (rating === 'too_easy') {
    return Math.max(4, Math.round((safeTarget - 1) * 2) / 2);
  }
  return Math.min(10, Math.round((safeTarget + 1.5) * 2) / 2);
}
