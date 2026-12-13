import type {
  CompletedSession,
  GppLogEntry,
  PhaseNumber,
  WorkoutExerciseLog,
} from '../types';
import { PHASE_META } from '../data/program';

export const WORKOUT_BUDGET_SEC = 30 * 60; // 1800 seconds

export type PaceStatus = 'idle' | 'on_pace' | 'tight' | 'behind' | 'overtime';

export interface PacingSnapshot {
  elapsedSec: number;
  remainingSec: number;
  overtimeSec: number;
  projectedRemainingSec: number;
  recommendedRestSec: number;
  restTrimmed: boolean;
  status: PaceStatus;
  suggestTrimSet: boolean;
  bonusReady: boolean;
  coreSetsRemaining: number;
  coreSetsCompleted: number;
  coreSetsTotal: number;
}

export interface TrimSetTarget {
  exerciseIndex: number;
  setIndex: number;
  /** Present when trimming a balanced Phase 1 floor superset pair together */
  pairedTarget?: {
    exerciseIndex: number;
    setIndex: number;
  };
}

const SET_EXECUTION_SEC = 40;
const WARMUP_TOTAL_SEC = 50; // ~20s execution + 30s rest
const STATION_TRANSITION_SEC = 105; // ~1m45s commercial gym station switch
const SUPERSET_REST_SEC = 35; // alternating floor superset switch

function getSupersetPairKey(ex: WorkoutExerciseLog): string {
  if (ex.pairedSlotId) {
    return [ex.slotId, ex.pairedSlotId].sort().join('|');
  }
  return ex.slotId;
}

type TrimCandidateKind = 'duplicate_rpe' | 'light_set';

function pickTrimmableSetForExercise(
  ex: WorkoutExerciseLog
): { setIndex: number; kind: TrimCandidateKind } | null {
  if (ex.isBonus) return null;

  const activeSets = ex.sets
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => !s.skipped);
  if (activeSets.length < 2) return null;

  const unlogged = activeSets.filter(({ s }) => !s.completed);
  if (unlogged.length === 0) return null;

  const maxActiveRpe = Math.max(...activeSets.map(({ s }) => s.targetRpe));
  const rpeCounts = new Map<number, number>();
  for (const { s } of activeSets) {
    rpeCounts.set(s.targetRpe, (rpeCounts.get(s.targetRpe) ?? 0) + 1);
  }

  // 1. Prefer the last unlogged set whose targetRpe appears more than once among active sets
  //    (e.g. the 2nd @7 in [5,6,7,7] or 2nd @8 in [6,7,8,8]).
  for (let k = unlogged.length - 1; k >= 0; k--) {
    const item = unlogged[k];
    if ((rpeCounts.get(item.s.targetRpe) ?? 0) >= 2) {
      return { setIndex: item.idx, kind: 'duplicate_rpe' };
    }
  }

  // 2. Otherwise require >= 2 unlogged sets and drop the earliest light working set
  //    strictly below maxActiveRpe (never dropping a lone top-RPE set).
  if (unlogged.length < 2) return null;
  const earliestLight = unlogged.find(({ s }) => s.targetRpe < maxActiveRpe);
  if (earliestLight) {
    return { setIndex: earliestLight.idx, kind: 'light_set' };
  }

  return null;
}

function countUnloggedSets(ex: WorkoutExerciseLog): number {
  return ex.sets.filter((s) => !s.skipped && !s.completed).length;
}

/**
 * Selects a clinically safe core set (or balanced Phase 1 superset pair) to trim when behind pace:
 *  - Prefers duplicate-RPE repeat sets before earliest light ramp sets
 *  - Never drops an exercise's lone top-RPE working set
 *  - Keeps Phase 1 superset pairs balanced (trims larger half to rebalance, or both halves together)
 */
export function findTrimmableSetTarget(
  exercises: WorkoutExerciseLog[]
): TrimSetTarget | null {
  const nonSupersetDup: TrimSetTarget[] = [];
  const supersetDup: TrimSetTarget[] = [];
  const nonSupersetLight: TrimSetTarget[] = [];
  const supersetLight: TrimSetTarget[] = [];

  // Group superset indices by canonical pair key
  const supersetGroups = new Map<string, number[]>();
  for (let i = 0; i < exercises.length; i++) {
    const ex = exercises[i];
    if (ex.isBonus) continue;
    if (ex.isSupersetPair) {
      const key = getSupersetPairKey(ex);
      const arr = supersetGroups.get(key) ?? [];
      arr.push(i);
      supersetGroups.set(key, arr);
    } else {
      const pick = pickTrimmableSetForExercise(ex);
      if (!pick) continue;
      const target: TrimSetTarget = { exerciseIndex: i, setIndex: pick.setIndex };
      if (pick.kind === 'duplicate_rpe') {
        nonSupersetDup.push(target);
      } else {
        nonSupersetLight.push(target);
      }
    }
  }

  // Evaluate superset pairs while keeping them balanced
  for (const indices of supersetGroups.values()) {
    // Only consider active halves (ignoring frozen split-swap logs with 0 unlogged sets)
    const withUnlogged = indices.filter((idx) => countUnloggedSets(exercises[idx]) > 0);
    if (withUnlogged.length === 0) continue;

    if (withUnlogged.length === 1) {
      const idx = withUnlogged[0];
      const pick = pickTrimmableSetForExercise(exercises[idx]);
      if (!pick) continue;
      const target: TrimSetTarget = { exerciseIndex: idx, setIndex: pick.setIndex };
      if (pick.kind === 'duplicate_rpe') {
        supersetDup.push(target);
      } else {
        supersetLight.push(target);
      }
      continue;
    }

    // Standard paired superset (A & B)
    const idxA = withUnlogged[0];
    const idxB = withUnlogged[withUnlogged.length - 1];
    const remA = countUnloggedSets(exercises[idxA]);
    const remB = countUnloggedSets(exercises[idxB]);

    if (remA !== remB) {
      // Rebalance by trimming 1 set from whichever half has more unlogged sets
      const largerIdx = remA > remB ? idxA : idxB;
      const pick = pickTrimmableSetForExercise(exercises[largerIdx]);
      if (!pick) continue;
      const target: TrimSetTarget = { exerciseIndex: largerIdx, setIndex: pick.setIndex };
      if (pick.kind === 'duplicate_rpe') {
        supersetDup.push(target);
      } else {
        supersetLight.push(target);
      }
    } else {
      // Balanced pair: trim 1 matching set from BOTH halves so the superset stays balanced
      const pickA = pickTrimmableSetForExercise(exercises[idxA]);
      const pickB = pickTrimmableSetForExercise(exercises[idxB]);
      if (!pickA || !pickB) continue;
      const target: TrimSetTarget = {
        exerciseIndex: idxA,
        setIndex: pickA.setIndex,
        pairedTarget: {
          exerciseIndex: idxB,
          setIndex: pickB.setIndex,
        },
      };
      if (pickA.kind === 'duplicate_rpe' && pickB.kind === 'duplicate_rpe') {
        supersetDup.push(target);
      } else {
        supersetLight.push(target);
      }
    }
  }

  // Prefer later stations within each priority tier
  if (nonSupersetDup.length > 0) return nonSupersetDup[nonSupersetDup.length - 1];
  if (supersetDup.length > 0) return supersetDup[supersetDup.length - 1];
  if (nonSupersetLight.length > 0) return nonSupersetLight[nonSupersetLight.length - 1];
  if (supersetLight.length > 0) return supersetLight[supersetLight.length - 1];
  return null;
}

export function computeLivePacing(
  exercises: WorkoutExerciseLog[],
  phase: PhaseNumber,
  startedAt: number | null,
  nowMs: number
): PacingSnapshot {
  const { defaultRestSec, minRestSec } = PHASE_META[phase];
  const coreExercises = exercises.filter((e) => !e.isBonus);
  const bonusSetsRemaining = exercises
    .filter((e) => e.isBonus)
    .reduce((sum, ex) => sum + ex.sets.filter((s) => !s.skipped && !s.completed).length, 0);

  let coreSetsTotal = 0;
  let coreSetsCompleted = 0;
  let coreSetsRemaining = 0;
  let warmupsRemaining = 0;
  let nonSupersetRemainingSets = 0;
  let standardRestSlots = 0;
  let anyNonSupersetInProgress = false;

  const activeStationKeys = new Set<string>();
  const supersetProgress = new Map<string, { rem: number; done: number }>();

  for (const ex of coreExercises) {
    const exActiveSets = ex.sets.filter((s) => !s.skipped);
    coreSetsTotal += exActiveSets.length;
    const exDone = exActiveSets.filter((s) => s.completed).length;
    const exRem = exActiveSets.length - exDone;
    coreSetsCompleted += exDone;
    coreSetsRemaining += exRem;

    const wuRem = ex.warmups.filter((w) => !w.completed).length;
    warmupsRemaining += wuRem;

    if (ex.isSupersetPair) {
      const pairKey = getSupersetPairKey(ex);
      const cur = supersetProgress.get(pairKey) ?? { rem: 0, done: 0 };
      cur.rem += exRem;
      cur.done += exDone;
      supersetProgress.set(pairKey, cur);
      if (exRem > 0 || wuRem > 0) {
        activeStationKeys.add(`superset:${pairKey}`);
      }
    } else {
      nonSupersetRemainingSets += exRem;
      if (exRem > 1) {
        standardRestSlots += exRem - 1;
      }
      if (exDone > 0 && exRem > 0) {
        anyNonSupersetInProgress = true;
      }
      if (exRem > 0 || wuRem > 0) {
        activeStationKeys.add(`slot:${ex.slotId}`);
      }
    }
  }

  let supersetRestSlots = 0;
  let anySupersetInProgress = false;
  for (const pair of supersetProgress.values()) {
    if (pair.rem > 1) {
      supersetRestSlots += pair.rem - 1;
    }
    if (pair.done > 0 && pair.rem > 0) {
      anySupersetInProgress = true;
    }
  }

  const stationsWithWorkRemaining = activeStationKeys.size;
  const transitionsRemaining = Math.max(0, stationsWithWorkRemaining - 1);

  if (!startedAt) {
    const initialProjected =
      warmupsRemaining * WARMUP_TOTAL_SEC +
      coreSetsRemaining * SET_EXECUTION_SEC +
      transitionsRemaining * STATION_TRANSITION_SEC +
      supersetRestSlots * SUPERSET_REST_SEC +
      standardRestSlots * defaultRestSec;
    return {
      elapsedSec: 0,
      remainingSec: WORKOUT_BUDGET_SEC,
      overtimeSec: 0,
      projectedRemainingSec: initialProjected,
      recommendedRestSec: defaultRestSec,
      restTrimmed: false,
      status: 'idle',
      suggestTrimSet: false,
      bonusReady: false,
      coreSetsRemaining,
      coreSetsCompleted,
      coreSetsTotal,
    };
  }

  const elapsedSec = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const remainingSec = Math.max(0, WORKOUT_BUDGET_SEC - elapsedSec);
  const overtimeSec = Math.max(0, elapsedSec - WORKOUT_BUDGET_SEC);

  // Account for 1 active/pending rest between the just-completed set and the next remaining set
  let pendingStandardRest = 0;
  let pendingSupersetRest = 0;
  if (coreSetsCompleted > 0 && coreSetsRemaining > 0) {
    if (
      anyNonSupersetInProgress ||
      (nonSupersetRemainingSets > 0 && standardRestSlots === 0)
    ) {
      pendingStandardRest = 1;
    } else if (
      anySupersetInProgress ||
      (nonSupersetRemainingSets === 0 && supersetRestSlots === 0)
    ) {
      pendingSupersetRest = 1;
    }
  }

  const effectiveRestSlots = standardRestSlots + pendingStandardRest;
  const effectiveSupersetRestSlots = supersetRestSlots + pendingSupersetRest;

  const fixedOverheadSec =
    warmupsRemaining * WARMUP_TOTAL_SEC +
    coreSetsRemaining * SET_EXECUTION_SEC +
    transitionsRemaining * STATION_TRANSITION_SEC +
    effectiveSupersetRestSlots * SUPERSET_REST_SEC;

  const projectedAtDefault = fixedOverheadSec + effectiveRestSlots * defaultRestSec;

  // Dynamic rest tightening if projected overrun or already in overtime
  let recommendedRestSec = defaultRestSec;
  if (overtimeSec > 0) {
    recommendedRestSec = minRestSec;
  } else if (coreSetsRemaining > 0 && projectedAtDefault > remainingSec) {
    if (effectiveRestSlots > 0) {
      const availableForRest = Math.max(0, remainingSec - fixedOverheadSec);
      const idealPerRest = Math.floor(availableForRest / effectiveRestSlots / 15) * 15;
      recommendedRestSec = Math.max(minRestSec, Math.min(defaultRestSec, idealPerRest));
    } else {
      recommendedRestSec = minRestSec;
    }
  }

  const projectedRemainingSec =
    fixedOverheadSec + effectiveRestSlots * recommendedRestSec;
  const restTrimmed = recommendedRestSec < defaultRestSec;

  let status: PaceStatus = 'on_pace';
  if (overtimeSec > 0) {
    status = 'overtime';
  } else if (projectedRemainingSec > remainingSec + 60) {
    status = 'behind';
  } else if (restTrimmed || projectedRemainingSec > remainingSec - 45) {
    status = 'tight';
  }

  // Gate trim suggestion on exact trimmable-target eligibility so button is never a no-op
  const trimTarget = findTrimmableSetTarget(exercises);
  const suggestTrimSet =
    trimTarget !== null && (status === 'behind' || status === 'overtime');

  // Bonus lights up only when core is complete, >= 4 min remain, AND bonus sets remain
  const bonusReady =
    coreSetsRemaining === 0 && bonusSetsRemaining > 0 && remainingSec >= 240;

  return {
    elapsedSec,
    remainingSec,
    overtimeSec,
    projectedRemainingSec,
    recommendedRestSec,
    restTrimmed,
    status,
    suggestTrimSet,
    bonusReady,
    coreSetsRemaining,
    coreSetsCompleted,
    coreSetsTotal,
  };
}

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export interface WeeklyLoadMetrics {
  /** 1-based sequential calendar-week index across the training timeline */
  week: number;
  /** ISO date (YYYY-MM-DD) of the Sunday starting this calendar week */
  weekKey: string;
  /** Short readable calendar week label (e.g. "Dec 8") */
  weekLabel: string;
  weeklyAu: number;
  chronicAu: number | null;
  acwr: number | null;
  totalTonnage: number;
  sessionsCount: number;
  gppCount: number;
  avgPain: number | null;
}

const WEEK_MS = 7 * 86400_000;
const EPOCH_FIRST_SUNDAY_UTC_MS = 3 * 86400_000; // 1970-01-04T00:00:00Z (Sunday)
const MAX_LAYOFF_GAP_WEEKS = 52;
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function getLocalSundayWeekOrdinal(timestampMs: number): number {
  const d = new Date(timestampMs);
  const sundayUtcMs = Date.UTC(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - d.getDay()
  );
  return Math.round((sundayUtcMs - EPOCH_FIRST_SUNDAY_UTC_MS) / WEEK_MS);
}

function formatWeekOrdinal(ordinal: number): { weekKey: string; weekLabel: string } {
  const sunUtc = new Date(EPOCH_FIRST_SUNDAY_UTC_MS + ordinal * WEEK_MS);
  const y = sunUtc.getUTCFullYear();
  const m = sunUtc.getUTCMonth();
  const day = sunUtc.getUTCDate();
  const weekKey = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const weekLabel = `${MONTH_SHORT[m]} ${day}`;
  return { weekKey, weekLabel };
}

interface WeekBucket {
  sessions: CompletedSession[];
  gppLogs: GppLogEntry[];
}

/**
 * Computes Weekly AU (lifting sessions + GPP durationMin * rpe) and ACWR
 * (Acute:Chronic Workload Ratio = Current Week AU / prior 4-wk rolling avg)
 * bucketed chronologically by Sunday-start calendar week with 0-AU layoff gap backfill
 * (capped at 52 total gap weeks to guard against corrupt timestamps).
 */
export function computeWeeklyLoadMetrics(
  sessions: CompletedSession[],
  gppLogs: GppLogEntry[] = []
): WeeklyLoadMetrics[] {
  const buckets = new Map<number, WeekBucket>();

  const ensureBucket = (ordinal: number): WeekBucket => {
    let bucket = buckets.get(ordinal);
    if (!bucket) {
      bucket = { sessions: [], gppLogs: [] };
      buckets.set(ordinal, bucket);
    }
    return bucket;
  };

  for (const s of sessions) {
    if (!Number.isFinite(s.completedAt) || s.completedAt <= 0) continue;
    const ord = getLocalSundayWeekOrdinal(s.completedAt);
    ensureBucket(ord).sessions.push(s);
  }

  for (const g of gppLogs) {
    if (!Number.isFinite(g.completedAt) || g.completedAt <= 0) continue;
    const ord = getLocalSundayWeekOrdinal(g.completedAt);
    ensureBucket(ord).gppLogs.push(g);
  }

  const activeOrdinals = Array.from(buckets.keys()).sort((a, b) => a - b);
  if (activeOrdinals.length === 0) return [];

  // Build ordered timeline inserting 0-AU layoff gap weeks (capped at MAX_LAYOFF_GAP_WEEKS total)
  const timelineOrdinals: number[] = [];
  let remainingGapBudget = MAX_LAYOFF_GAP_WEEKS;

  for (let i = 0; i < activeOrdinals.length; i++) {
    const ord = activeOrdinals[i];
    if (i > 0) {
      const prevOrd = activeOrdinals[i - 1];
      const gap = ord - prevOrd - 1;
      if (gap > 0 && remainingGapBudget > 0) {
        const toInsert = Math.min(gap, remainingGapBudget);
        // Insert the gap weeks immediately preceding `ord` so rolling 4-wk chronic AU decays accurately
        const startGapOrd = ord - toInsert;
        for (let gOrd = startGapOrd; gOrd < ord; gOrd++) {
          timelineOrdinals.push(gOrd);
        }
        remainingGapBudget -= toInsert;
      }
    }
    timelineOrdinals.push(ord);
  }

  const results: WeeklyLoadMetrics[] = [];

  for (let i = 0; i < timelineOrdinals.length; i++) {
    const ord = timelineOrdinals[i];
    const bucket = buckets.get(ord);
    const sessionList = bucket?.sessions ?? [];
    const gppList = bucket?.gppLogs ?? [];

    const sessionAu = sessionList.reduce(
      (sum, s) => sum + (Number.isFinite(s.sessionAu) ? Math.max(0, s.sessionAu) : 0),
      0
    );
    const gppAu = gppList.reduce((sum, g) => {
      const mins = Number.isFinite(g.durationMin) ? Math.max(0, g.durationMin) : 0;
      const rpe = Number.isFinite(g.rpe) ? Math.max(0, g.rpe) : 0;
      return sum + mins * rpe;
    }, 0);
    const weeklyAu = Math.round((sessionAu + gppAu) * 10) / 10;

    const totalTonnage = sessionList.reduce(
      (sum, s) =>
        sum + (Number.isFinite(s.totalTonnage) ? Math.max(0, s.totalTonnage) : 0),
      0
    );

    const validPains = sessionList
      .map((s) => s.postPain)
      .filter((p) => Number.isFinite(p));
    const avgPain =
      validPains.length > 0
        ? Math.round(
            (validPains.reduce((sum, p) => sum + p, 0) / validPains.length) * 10
          ) / 10
        : null;

    // Chronic = rolling average of up to 4 preceding calendar weeks
    const prior = results.slice(Math.max(0, results.length - 4));
    let chronicAu: number | null = null;
    let acwr: number | null = null;
    if (prior.length >= 2) {
      chronicAu = Math.round(
        prior.reduce((sum, r) => sum + r.weeklyAu, 0) / prior.length
      );
      acwr = chronicAu > 0 ? Math.round((weeklyAu / chronicAu) * 100) / 100 : null;
    }

    const { weekKey, weekLabel } = formatWeekOrdinal(ord);
    results.push({
      week: i + 1,
      weekKey,
      weekLabel,
      weeklyAu,
      chronicAu,
      acwr,
      totalTonnage,
      sessionsCount: sessionList.length,
      gppCount: gppList.length,
      avgPain,
    });
  }

  return results;
}
