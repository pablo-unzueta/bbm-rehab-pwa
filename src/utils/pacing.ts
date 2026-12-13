import type { CompletedSession, PhaseNumber, WorkoutExerciseLog } from '../types';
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

const SET_EXECUTION_SEC = 40;
const WARMUP_TOTAL_SEC = 50; // ~20s execution + 30s rest
const STATION_TRANSITION_SEC = 105; // ~1m45s commercial gym station switch

export function computeLivePacing(
  exercises: WorkoutExerciseLog[],
  phase: PhaseNumber,
  startedAt: number | null,
  nowMs: number
): PacingSnapshot {
  const { defaultRestSec, minRestSec } = PHASE_META[phase];
  const coreExercises = exercises.filter((e) => !e.isBonus);

  let coreSetsTotal = 0;
  let coreSetsCompleted = 0;
  let coreSetsRemaining = 0;
  let warmupsRemaining = 0;
  let stationsWithWorkRemaining = 0;

  for (const ex of coreExercises) {
    const exActiveSets = ex.sets.filter((s) => !s.skipped);
    coreSetsTotal += exActiveSets.length;
    const exDone = exActiveSets.filter((s) => s.completed).length;
    const exRem = exActiveSets.length - exDone;
    coreSetsCompleted += exDone;
    coreSetsRemaining += exRem;

    const wuRem = ex.warmups.filter((w) => !w.completed).length;
    warmupsRemaining += wuRem;

    if (exRem > 0 || wuRem > 0) {
      // Count superset pairs as 1 shared floor station
      if (!ex.isSupersetPair || ex.slotId.endsWith('_flex')) {
        stationsWithWorkRemaining += 1;
      }
    }
  }

  const transitionsRemaining = Math.max(0, stationsWithWorkRemaining - 1);

  if (!startedAt) {
    const initialProjected =
      warmupsRemaining * WARMUP_TOTAL_SEC +
      coreSetsRemaining * (SET_EXECUTION_SEC + defaultRestSec) +
      transitionsRemaining * STATION_TRANSITION_SEC;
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

  const restSlots = Math.max(0, coreSetsRemaining - 1);
  const fixedOverheadSec =
    warmupsRemaining * WARMUP_TOTAL_SEC +
    coreSetsRemaining * SET_EXECUTION_SEC +
    transitionsRemaining * STATION_TRANSITION_SEC;

  const projectedAtDefault = fixedOverheadSec + restSlots * defaultRestSec;

  // Dynamic rest tightening if projected overrun
  let recommendedRestSec = defaultRestSec;
  if (coreSetsRemaining > 0 && projectedAtDefault > remainingSec && restSlots > 0) {
    const availableForRest = Math.max(0, remainingSec - fixedOverheadSec);
    const idealPerRest = Math.floor(availableForRest / restSlots / 15) * 15;
    recommendedRestSec = Math.max(minRestSec, Math.min(defaultRestSec, idealPerRest));
  }

  const projectedRemainingSec = fixedOverheadSec + restSlots * recommendedRestSec;
  const restTrimmed = recommendedRestSec < defaultRestSec;

  let status: PaceStatus = 'on_pace';
  if (overtimeSec > 0) {
    status = 'overtime';
  } else if (projectedRemainingSec > remainingSec + 60) {
    status = 'behind';
  } else if (restTrimmed || projectedRemainingSec > remainingSec - 45) {
    status = 'tight';
  }

  const suggestTrimSet =
    coreSetsRemaining >= 3 &&
    (status === 'behind' || (status === 'overtime' && coreSetsRemaining >= 2));

  // Bonus lights up when core is complete and >= 4 min remain
  const bonusReady = coreSetsRemaining === 0 && remainingSec >= 240;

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
  week: number;
  weeklyAu: number;
  chronicAu: number | null;
  acwr: number | null;
  totalTonnage: number;
  sessionsCount: number;
  avgPain: number | null;
}

/**
 * Computes Weekly AU and ACWR (Acute:Chronic Workload Ratio = Current Week AU / prior 4-wk avg)
 * matching BBM's Analysis tab.
 */
export function computeWeeklyLoadMetrics(sessions: CompletedSession[]): WeeklyLoadMetrics[] {
  const byWeek = new Map<number, CompletedSession[]>();
  for (const s of sessions) {
    const arr = byWeek.get(s.week) ?? [];
    arr.push(s);
    byWeek.set(s.week, arr);
  }

  const weeks = Array.from(byWeek.keys()).sort((a, b) => a - b);
  const results: WeeklyLoadMetrics[] = [];

  for (let i = 0; i < weeks.length; i++) {
    const wk = weeks[i];
    const list = byWeek.get(wk) ?? [];
    const weeklyAu = list.reduce((sum, s) => sum + s.sessionAu, 0);
    const totalTonnage = list.reduce((sum, s) => sum + s.totalTonnage, 0);
    const avgPain =
      list.length > 0
        ? Math.round((list.reduce((sum, s) => sum + s.postPain, 0) / list.length) * 10) / 10
        : null;

    // Chronic = rolling average of up to 4 preceding logged weeks (or including current when < 4)
    const prior = results.slice(Math.max(0, results.length - 4));
    let chronicAu: number | null = null;
    let acwr: number | null = null;
    if (prior.length >= 2) {
      chronicAu = Math.round(
        prior.reduce((sum, r) => sum + r.weeklyAu, 0) / prior.length
      );
      acwr = chronicAu > 0 ? Math.round((weeklyAu / chronicAu) * 100) / 100 : null;
    }

    results.push({
      week: wk,
      weeklyAu,
      chronicAu,
      acwr,
      totalTonnage,
      sessionsCount: list.length,
      avgPain,
    });
  }

  return results;
}
