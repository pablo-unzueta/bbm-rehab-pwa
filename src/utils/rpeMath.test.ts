import { describe, expect, it } from 'vitest';
import {
  autoregulateRemainingSets,
  calculateE1RM,
  generateMachineWarmups,
  hasOvershotTopRpe,
  roundToNearest,
  suggestTargetWeight,
} from './rpeMath';
import {
  computeLivePacing,
  computeWeeklyLoadMetrics,
  findTrimmableSetTarget,
} from './pacing';
import { ALL_WORKOUT_DAYS, getGppForWeek } from '../data/program';
import {
  BUILTIN_EXERCISES,
  getExerciseById,
  getThreatLadder,
  LOAD_TYPE_LABELS,
  MOVEMENT_CLASS_LABELS,
} from '../data/exercises';
import {
  advanceCursorAfterSession,
  buildWorkoutDraft,
  findPending24hCheckSession,
  getLastUsedWeightForExercise,
  getLatestE1rmForExercise,
  shouldPromptPhase1Gate,
} from './workoutFactory';
import { createInitialState } from './storage';
import type {
  CompletedSession,
  GppLogEntry,
  LoggedSet,
  MovementClass,
} from '../types';

function mkSet(overrides: Partial<LoggedSet> = {}): LoggedSet {
  return {
    id: overrides.id ?? 's-1',
    setNumber: overrides.setNumber ?? 1,
    targetReps: overrides.targetReps ?? 8,
    targetRpe: overrides.targetRpe ?? 6,
    weight: overrides.weight !== undefined ? overrides.weight : 100,
    reps: overrides.reps ?? 8,
    rpe: overrides.rpe ?? 6,
    completed: overrides.completed ?? false,
    skipped: overrides.skipped,
    suggestedWeight: overrides.suggestedWeight,
    e1rm: overrides.e1rm,
  };
}

function mkCompletedSession(
  overrides: Partial<CompletedSession> = {}
): CompletedSession {
  return {
    sessionId: overrides.sessionId ?? 'sess-1',
    completedAt: overrides.completedAt ?? new Date(2026, 0, 5, 12, 0).getTime(),
    phase: overrides.phase ?? 1,
    week: overrides.week ?? 1,
    day: overrides.day ?? 1,
    title: overrides.title ?? 'Test Session',
    durationMin: overrides.durationMin ?? 25,
    sessionRpe: overrides.sessionRpe ?? 6,
    sessionAu: overrides.sessionAu ?? 150,
    postPain: overrides.postPain ?? 2,
    functionOk: overrides.functionOk ?? true,
    flare24h: overrides.flare24h ?? 'ok',
    notes: overrides.notes ?? '',
    exercises: overrides.exercises ?? [],
    totalTonnage: overrides.totalTonnage ?? 5000,
    totalReps: overrides.totalReps ?? 80,
  };
}

function mkGppLog(overrides: Partial<GppLogEntry> = {}): GppLogEntry {
  return {
    entryId: overrides.entryId ?? 'gpp-1',
    completedAt: overrides.completedAt ?? new Date(2026, 0, 6, 12, 0).getTime(),
    phase: overrides.phase ?? 1,
    week: overrides.week ?? 1,
    prescriptionId: overrides.prescriptionId ?? 'p1_liss',
    category: overrides.category ?? 'liss',
    title: overrides.title ?? 'LISS Conditioning',
    durationMin: overrides.durationMin ?? 20,
    rpe: overrides.rpe ?? 6,
    notes: overrides.notes ?? '',
  };
}

describe('BBM exact RPE & e1RM math', () => {
  it('matches BBM spreadsheet sample calculations exactly', () => {
    // From Week 8 Day 1 sample: 350 lb x 8 @ RPE 8 -> 478 lb
    expect(calculateE1RM(350, 8, 8)).toBe(478);
    // From Week 9 Day 1 sample: 390 lb x 5 @ RPE 8 -> 482 lb
    expect(calculateE1RM(390, 5, 8)).toBe(482);
  });

  it('handles 1 @ 10 = 100%, guards non-finite inputs, and excludes bw/assisted e1RM (V36, V4)', () => {
    expect(calculateE1RM(300, 1, 10)).toBe(300);
    expect(suggestTargetWeight(300, 1, 10, 'plates_added')).toBe(300);

    // Non-finite guards
    expect(calculateE1RM(Number.NaN, 8, 8)).toBeNull();
    expect(calculateE1RM(Number.POSITIVE_INFINITY, 8, 8)).toBeNull();
    expect(calculateE1RM(200, Number.NaN, 8)).toBeNull();
    expect(calculateE1RM(200, 8, Number.NaN)).toBeNull();
    expect(suggestTargetWeight(Number.NaN, 8, 7, 'stack')).toBeNull();
    expect(suggestTargetWeight(Number.POSITIVE_INFINITY, 8, 7, 'stack')).toBeNull();
    expect(suggestTargetWeight(300, Number.NaN, 7, 'stack')).toBeNull();
    expect(suggestTargetWeight(300, 8, Number.NaN, 'stack')).toBeNull();
    expect(roundToNearest(Number.NaN)).toBe(0);
    expect(roundToNearest(Number.POSITIVE_INFINITY)).toBe(0);

    // Bodyweight and counterweight-assisted never emit e1RM
    expect(calculateE1RM(20, 15, 6, 'bw')).toBeNull();
    expect(calculateE1RM(80, 8, 8, 'assisted')).toBeNull();
    expect(suggestTargetWeight(400, 8, 7, 'assisted')).toBeNull();
  });

  it('suggests weights rounded to nearest 5 lb, returns 0 for BW, and allows 0 on bw_plus (V37)', () => {
    const w = suggestTargetWeight(400, 8, 7, 'plates_added');
    expect(w).not.toBeNull();
    expect((w as number) % 5).toBe(0);
    expect(suggestTargetWeight(400, 15, 6, 'bw')).toBe(0);

    // roundToNearest allowZero flag
    expect(roundToNearest(2.4, 5, false)).toBe(5);
    expect(roundToNearest(2.4, 5, true)).toBe(0);
    expect(roundToNearest(2.5, 5, true)).toBe(5);

    // bw_plus can autoregulate small added plates down to 0 (bodyweight only)
    expect(suggestTargetWeight(3, 12, 5, 'bw_plus')).toBe(0);
    expect(suggestTargetWeight(3, 12, 5, 'plates_added')).toBe(5);
  });

  it('autoregulates unlogged sets downward when lifter overshoots RPE', () => {
    const sets = [
      mkSet({
        id: '1',
        setNumber: 1,
        targetReps: 8,
        targetRpe: 6,
        weight: 180,
        reps: 8,
        rpe: 8, // overshot! felt like RPE 8 instead of 6
        completed: true,
        suggestedWeight: 180,
      }),
      mkSet({
        id: '2',
        setNumber: 2,
        targetReps: 8,
        targetRpe: 7,
        weight: 190,
        reps: 8,
        rpe: 7,
        completed: false,
        suggestedWeight: 190,
      }),
      mkSet({
        id: '3',
        setNumber: 3,
        targetReps: 8,
        targetRpe: 8,
        weight: 200,
        reps: 8,
        rpe: 8,
        completed: false,
        suggestedWeight: 200,
      }),
    ];

    const res = autoregulateRemainingSets(sets, 0, 'plates_added');
    expect(res.overshotTopRpe).toBe(true);
    expect(res.sets[1].weight).toBeLessThan(180); // RPE 7 should be lighter than 180@8
    expect(res.sets[2].weight).toBe(180); // RPE 8 matches what just felt like RPE 8
  });

  it('skips inverted weight math for assisted machines while preserving overshoot detection (V4)', () => {
    expect(LOAD_TYPE_LABELS.assisted.short).toBe('Assist Pin');
    expect(getExerciseById('assisted_dip').loadType).toBe('assisted');
    expect(getExerciseById('assisted_pullup').loadType).toBe('assisted');

    const sets = [
      mkSet({
        id: '1',
        setNumber: 1,
        targetReps: 8,
        targetRpe: 6,
        weight: 80,
        reps: 8,
        rpe: 9, // overshot top RPE 8!
        completed: true,
        suggestedWeight: 80,
      }),
      mkSet({
        id: '2',
        setNumber: 2,
        targetReps: 8,
        targetRpe: 7,
        weight: 80,
        reps: 8,
        rpe: 7,
        completed: false,
        suggestedWeight: 80,
      }),
      mkSet({
        id: '3',
        setNumber: 3,
        targetReps: 8,
        targetRpe: 8,
        weight: 80,
        reps: 8,
        rpe: 8,
        completed: false,
        suggestedWeight: 80,
      }),
    ];

    const res = autoregulateRemainingSets(sets, 0, 'assisted');
    expect(res.liveE1rm).toBeNull();
    expect(res.overshotTopRpe).toBe(true);
    // Must NOT drop assistance pin downward (making it harder!)
    expect(res.sets[1].weight).toBe(80);
    expect(res.sets[2].weight).toBe(80);
  });

  it('computes hasOvershotTopRpe over non-skipped sets with trailing active checks (V38)', () => {
    // Trailing sets all skipped -> false (do not tell user to skip a non-existent set)
    expect(
      hasOvershotTopRpe([
        mkSet({ targetRpe: 6, rpe: 8, completed: true }),
        mkSet({ targetRpe: 7, rpe: 7, completed: false, skipped: true }),
        mkSet({ targetRpe: 8, rpe: 8, completed: false, skipped: true }),
      ])
    ).toBe(false);

    // Trailing set completed -> false
    expect(
      hasOvershotTopRpe([
        mkSet({ targetRpe: 6, rpe: 8, completed: true }),
        mkSet({ targetRpe: 7, rpe: 7, completed: true }),
        mkSet({ targetRpe: 8, rpe: 8, completed: true }),
      ])
    ).toBe(false);

    // Skipped top set excluded from maxPrescribedRpe: active max is now 7, Set 1 @ 7 overshoots!
    expect(
      hasOvershotTopRpe([
        mkSet({ targetRpe: 6, rpe: 7, completed: true }),
        mkSet({ targetRpe: 7, rpe: 7, completed: false }),
        mkSet({ targetRpe: 8, rpe: 8, completed: false, skipped: true }),
      ])
    ).toBe(true);

    // Editing mislogged Set 1 back down to target clears overshoot
    expect(
      hasOvershotTopRpe([
        mkSet({ targetRpe: 6, rpe: 6, completed: true }),
        mkSet({ targetRpe: 7, rpe: 7, completed: false }),
        mkSet({ targetRpe: 8, rpe: 8, completed: false }),
      ])
    ).toBe(false);
  });

  it('generates rapid modality-accurate warm-ups for machines, DBs, bw_plus, and assisted (V4, V37)', () => {
    const wuPh1 = generateMachineWarmups(100, 15, 1, 'plates_added');
    expect(wuPh1).toHaveLength(1);
    expect(wuPh1[0].weight).toBe(55);
    expect(wuPh1[0].label).toContain('Pin/Sled Prep');

    const wuPh3 = generateMachineWarmups(200, 5, 3, 'plates_added');
    expect(wuPh3).toHaveLength(2);
    expect(wuPh3[0].weight).toBe(100);
    expect(wuPh3[1].weight).toBe(150);

    const wuBw = generateMachineWarmups(0, 15, 1, 'bw');
    expect(wuBw).toHaveLength(0);

    // DB per hand uses DB Prep + lb/hand
    const wuDb = generateMachineWarmups(40, 8, 2, 'db_per_hand');
    expect(wuDb).toHaveLength(1);
    expect(wuDb[0].label).toContain('DB Prep');
    expect(wuDb[0].label).toContain('lb/hand');
    expect(wuDb[0].label).not.toContain('Pin/Sled');

    // bw_plus: BW x 8 when null or < 35 lb; adds 50% plate ramp only when >= 35 lb
    const wuBwPlusNull = generateMachineWarmups(null, 8, 3, 'bw_plus');
    expect(wuBwPlusNull).toHaveLength(1);
    expect(wuBwPlusNull[0].weight).toBe(0);
    expect(wuBwPlusNull[0].label).toContain('BW × 8');

    const wuBwPlusLight = generateMachineWarmups(20, 8, 3, 'bw_plus');
    expect(wuBwPlusLight).toHaveLength(1);
    expect(wuBwPlusLight[0].weight).toBe(0);

    const wuBwPlusHeavy = generateMachineWarmups(45, 8, 3, 'bw_plus');
    expect(wuBwPlusHeavy).toHaveLength(2);
    expect(wuBwPlusHeavy[0].weight).toBe(0);
    expect(wuBwPlusHeavy[1].weight).toBe(25);

    // Assisted: higher-assistance feeler (+20 lb pin = easier), NEVER lighter pin
    const wuAssistedKnown = generateMachineWarmups(80, 8, 3, 'assisted', true);
    expect(wuAssistedKnown).toHaveLength(1);
    expect(wuAssistedKnown[0].weight).toBe(100);
    expect(wuAssistedKnown[0].weight as number).toBeGreaterThan(80);

    const wuAssistedUnknown = generateMachineWarmups(null, 8, 3, 'assisted', true);
    expect(wuAssistedUnknown).toHaveLength(1);
    expect(wuAssistedUnknown[0].weight).toBeNull();
    expect(wuAssistedUnknown[0].label).toContain('+15–20 lb pin');
  });
});

describe('30-Minute Express pacing & workload metrics', () => {
  it('auto-tightens rest and suggests trimming a set when behind schedule', () => {
    const initial = createInitialState();
    const draft = buildWorkoutDraft(4, 1, [], initial.settings);
    const now = Date.now();
    // Simulate 23 minutes already elapsed with all 8 core sets still unlogged
    const startedAt = now - 23 * 60 * 1000;
    const pacing = computeLivePacing(draft.exercises, 2, startedAt, now);
    expect(pacing.restTrimmed).toBe(true);
    expect(pacing.recommendedRestSec).toBe(60); // Phase 2 safe floor
    expect(pacing.suggestTrimSet).toBe(true);
    expect(pacing.status).toBe('behind');
  });

  it('prices Phase 1 Day 3 accurately at t=1s without false trim or dropped floor station (V17)', () => {
    const initial = createInitialState();
    const draft = buildWorkoutDraft(1, 3, [], initial.settings);
    const now = Date.now();
    const pacingAtStart = computeLivePacing(draft.exercises, 1, now - 1000, now);

    // 2 warmups (100) + 14 sets (560) + 2 transitions (210) + 5 superset switches (175) + 6 std rests (450) = 1495s
    expect(pacingAtStart.projectedRemainingSec).toBe(1495);
    expect(pacingAtStart.status).toBe('on_pace');
    expect(pacingAtStart.restTrimmed).toBe(false);
    expect(pacingAtStart.recommendedRestSec).toBe(75);
    expect(pacingAtStart.suggestTrimSet).toBe(false);

    // Completing all _flex sets while _ext sets remain must STILL count the floor station transition
    const afterFlexDone = draft.exercises.map((ex) =>
      ex.slotId === 'p1_d3_flex'
        ? { ...ex, sets: ex.sets.map((s) => ({ ...s, completed: true })) }
        : ex
    );
    const afterBothFloorDone = afterFlexDone.map((ex) =>
      ex.slotId === 'p1_d3_ext'
        ? { ...ex, sets: ex.sets.map((s) => ({ ...s, completed: true })) }
        : ex
    );
    const pacingWithExtLeft = computeLivePacing(afterFlexDone, 1, null, now);
    const pacingNoFloorLeft = computeLivePacing(afterBothFloorDone, 1, null, now);
    // Difference = 3 ext sets (120) + 2 superset rests (70) + 1 station transition (105) = 295s
    expect(pacingWithExtLeft.projectedRemainingSec - pacingNoFloorLeft.projectedRemainingSec).toBe(
      295
    );
  });

  it('clamps penultimate-set rest in overtime/behind and gates suggestTrimSet on findTrimmableSetTarget (V18)', () => {
    const initial = createInitialState();
    const p3Draft = buildWorkoutDraft(9, 1, [], initial.settings);
    const now = Date.now();

    // Complete all warmups and 7 of 8 core sets -> only final set remains (standardRestSlots === 0)
    const oneSetLeft = p3Draft.exercises.map((ex, idx) => {
      if (ex.isBonus) return ex;
      const warmups = ex.warmups.map((w) => ({ ...w, completed: true }));
      const sets = ex.sets.map((s, sIdx) => ({
        ...s,
        completed: idx === 0 || sIdx < ex.sets.length - 1,
      }));
      return { ...ex, warmups, sets };
    });

    const overtimePacing = computeLivePacing(
      oneSetLeft,
      3,
      now - 31 * 60 * 1000,
      now
    );
    expect(overtimePacing.coreSetsRemaining).toBe(1);
    expect(overtimePacing.status).toBe('overtime');
    expect(overtimePacing.recommendedRestSec).toBe(75); // Phase 3 minRestSec, NOT 105!
    expect(overtimePacing.restTrimmed).toBe(true);

    // At 28:30 (90s remaining), pending rest before final set should also tighten to 75s
    const tightFinalPacing = computeLivePacing(
      oneSetLeft,
      3,
      now - (28 * 60 + 30) * 1000,
      now
    );
    expect(tightFinalPacing.recommendedRestSec).toBe(75);
    expect(tightFinalPacing.restTrimmed).toBe(true);

    // Phase 1 with 3 exercises each having ONLY their lone top-RPE set left (coreSetsRemaining === 3)
    const p1Draft = buildWorkoutDraft(1, 1, [], initial.settings);
    const loneTopSetsOnly = p1Draft.exercises.map((ex, idx) => {
      if (ex.isBonus) return ex;
      const warmups = ex.warmups.map((w) => ({ ...w, completed: true }));
      const sets = ex.sets.map((s, sIdx) => ({
        ...s,
        // Leave only the last set (@6) unlogged on exercises 0, 1, 2; complete exercise 3 fully
        completed: idx === 3 || sIdx < ex.sets.length - 1,
      }));
      return { ...ex, warmups, sets };
    });

    expect(findTrimmableSetTarget(loneTopSetsOnly)).toBeNull();
    const deadTrimCheck = computeLivePacing(
      loneTopSetsOnly,
      1,
      now - 31 * 60 * 1000,
      now
    );
    expect(deadTrimCheck.coreSetsRemaining).toBe(3);
    expect(deadTrimCheck.suggestTrimSet).toBe(false);
  });

  it('findTrimmableSetTarget prefers duplicate RPE, protects lone top RPE, and keeps P1 supersets balanced (V18)', () => {
    const initial = createInitialState();

    // Week 5 Day 1 has [5, 6, 7, 7]: must pick the duplicate 2nd @7 (index 3)
    const w5Draft = buildWorkoutDraft(5, 1, [], initial.settings);
    const dupTarget = findTrimmableSetTarget(w5Draft.exercises);
    expect(dupTarget).toEqual({ exerciseIndex: 1, setIndex: 3 });

    // Week 4 Day 1 has ascending [4, 5, 6, 7]: must pick earliest light set (@4, index 0), NEVER lone @7
    const w4Draft = buildWorkoutDraft(4, 1, [], initial.settings);
    const lightTarget = findTrimmableSetTarget(w4Draft.exercises);
    expect(lightTarget).toEqual({ exerciseIndex: 1, setIndex: 0 });
    expect(w4Draft.exercises[1].sets[lightTarget!.setIndex].targetRpe).toBe(4);

    // Phase 1 Day 1 when only the balanced floor superset has unlogged sets -> returns pairedTarget
    const p1Draft = buildWorkoutDraft(1, 1, [], initial.settings);
    const onlySupersetLeft = p1Draft.exercises.map((ex) =>
      ex.isBonus || ex.isSupersetPair
        ? ex
        : { ...ex, sets: ex.sets.map((s) => ({ ...s, completed: true })) }
    );
    const pairedTrim = findTrimmableSetTarget(onlySupersetLeft);
    expect(pairedTrim).not.toBeNull();
    expect(pairedTrim?.pairedTarget).toBeDefined();
    expect(pairedTrim?.setIndex).toBe(0);
    expect(pairedTrim?.pairedTarget?.setIndex).toBe(0);

    // When superset is unbalanced (flex has 2 unlogged, ext has 3 unlogged) -> trims ext only to rebalance
    const unbalancedSuperset = onlySupersetLeft.map((ex) =>
      ex.slotId === 'p1_d1_flex'
        ? {
            ...ex,
            sets: ex.sets.map((s, i) => (i === 0 ? { ...s, completed: true } : s)),
          }
        : ex
    );
    const rebalanceTrim = findTrimmableSetTarget(unbalancedSuperset);
    expect(rebalanceTrim).not.toBeNull();
    expect(rebalanceTrim?.pairedTarget).toBeUndefined();
    expect(unbalancedSuperset[rebalanceTrim!.exerciseIndex].slotId).toBe('p1_d1_ext');
  });

  it('gates bonusReady on bonusSetsRemaining > 0 (V42)', () => {
    const initial = createInitialState();
    const draft = buildWorkoutDraft(4, 1, [], initial.settings);
    const now = Date.now();
    const startedAt = now - 15 * 60 * 1000; // 15 min left (>= 4 min)

    const coreDoneBonusOpen = draft.exercises.map((ex) =>
      ex.isBonus
        ? ex
        : {
            ...ex,
            warmups: ex.warmups.map((w) => ({ ...w, completed: true })),
            sets: ex.sets.map((s) => ({ ...s, completed: true })),
          }
    );
    expect(computeLivePacing(coreDoneBonusOpen, 2, startedAt, now).bonusReady).toBe(true);

    const allBonusDone = coreDoneBonusOpen.map((ex) =>
      ex.isBonus
        ? { ...ex, sets: ex.sets.map((s) => ({ ...s, completed: true })) }
        : ex
    );
    expect(computeLivePacing(allBonusDone, 2, startedAt, now).bonusReady).toBe(false);
  });

  it('computes Weekly AU and ACWR across multiple weeks', () => {
    const mkSession = (week: number, au: number): CompletedSession => ({
      sessionId: `s-${week}`,
      completedAt: Date.now() - (5 - week) * 7 * 86400_000,
      phase: 1,
      week,
      day: 1,
      title: 'Test',
      durationMin: 25,
      sessionRpe: au / 25,
      sessionAu: au,
      postPain: 2,
      functionOk: true,
      flare24h: 'ok',
      notes: '',
      exercises: [],
      totalTonnage: 5000,
      totalReps: 80,
    });
    const metrics = computeWeeklyLoadMetrics([
      mkSession(1, 500),
      mkSession(2, 500),
      mkSession(3, 600),
    ]);
    expect(metrics[2].weeklyAu).toBe(600);
    expect(metrics[2].chronicAu).toBe(500);
    expect(metrics[2].acwr).toBe(1.2);
  });

  it('includes GPP AU, buckets by Sunday calendar week, inserts 0-AU layoffs, and caps corrupt gaps at 52 (V19)', () => {
    // Dec 8, 2024 is a Sunday
    const sun1 = new Date(2024, 11, 8, 12, 0).getTime(); // Dec 8
    const tue1 = new Date(2024, 11, 10, 12, 0).getTime(); // same Sunday week (Dec 8)
    const mon2 = new Date(2024, 11, 16, 12, 0).getTime(); // Sunday Dec 15 week
    // 3-week layoff (Dec 22, Dec 29, Jan 5) -> return Mon Jan 13, 2025 (Sunday Jan 12 week)
    const monReturn = new Date(2025, 0, 13, 12, 0).getTime();

    const sessions: CompletedSession[] = [
      // Repeat program week 1 in two different calendar weeks -> must NOT sum into one bucket
      mkCompletedSession({ sessionId: 'w1a', completedAt: sun1, week: 1, sessionAu: 360 }),
      mkCompletedSession({ sessionId: 'w1b', completedAt: mon2, week: 1, sessionAu: 500 }),
      mkCompletedSession({ sessionId: 'ret', completedAt: monReturn, week: 2, sessionAu: 500 }),
    ];
    const gppLogs: GppLogEntry[] = [
      // 20 min * RPE 7 = 140 AU added to Dec 8 calendar week (360 + 140 = 500 AU)
      mkGppLog({ entryId: 'g1', completedAt: tue1, durationMin: 20, rpe: 7 }),
    ];

    const metrics = computeWeeklyLoadMetrics(sessions, gppLogs);
    // Dec 8, Dec 15, Dec 22 (0), Dec 29 (0), Jan 5 (0), Jan 12 (500) = 6 calendar weeks
    expect(metrics).toHaveLength(6);
    expect(metrics[0].weekKey).toBe('2024-12-08');
    expect(metrics[0].weekLabel).toBe('Dec 8');
    expect(metrics[0].weeklyAu).toBe(500);
    expect(metrics[0].gppCount).toBe(1);
    expect(metrics[1].weekKey).toBe('2024-12-15');
    expect(metrics[1].weeklyAu).toBe(500);
    expect(metrics[2].weeklyAu).toBe(0);
    expect(metrics[3].weeklyAu).toBe(0);
    expect(metrics[4].weeklyAu).toBe(0);

    // Returning after 3-wk layoff: prior 4 weeks = [500, 0, 0, 0] -> chronicAu = 125 -> ACWR = 4.0
    const returnWk = metrics[5];
    expect(returnWk.weekKey).toBe('2025-01-12');
    expect(returnWk.weekLabel).toBe('Jan 12');
    expect(returnWk.weeklyAu).toBe(500);
    expect(returnWk.chronicAu).toBe(125);
    expect(returnWk.acwr).toBe(4);

    // Corrupt multi-year gap must be capped at 52 inserted gap weeks
    const corrupt = computeWeeklyLoadMetrics([
      mkCompletedSession({
        sessionId: 'old',
        completedAt: new Date(2015, 0, 5, 12, 0).getTime(),
        sessionAu: 300,
      }),
      mkCompletedSession({
        sessionId: 'now',
        completedAt: new Date(2026, 0, 5, 12, 0).getTime(),
        sessionAu: 300,
      }),
    ]);
    expect(corrupt).toHaveLength(2 + 52);
    expect(corrupt[corrupt.length - 1].chronicAu).toBe(0);
    expect(corrupt[corrupt.length - 1].acwr).toBeNull();
  });
});

describe('Workout factory, cursor safety, and 24h flare checks', () => {
  it('pre-fills assisted exercises from last used pin weight rather than e1RM (V4)', () => {
    const initial = createInitialState();
    const priorSession = mkCompletedSession({
      sessionId: 'prev-p3d3',
      phase: 3,
      week: 9,
      day: 3,
      exercises: [
        {
          slotId: 'p3_assist_press1',
          label: 'Bonus · Assisted Dip',
          exerciseId: 'assisted_dip',
          exerciseName: 'Assisted Dip Machine',
          movementClass: 'horizontal_press',
          loadType: 'assisted',
          isBonus: true,
          painFlag: false,
          warmups: [],
          sets: [
            mkSet({ weight: 70, reps: 8, rpe: 6, completed: true, e1rm: 103 }),
            mkSet({ weight: 60, reps: 8, rpe: 7, completed: true, e1rm: 90 }),
          ],
        },
      ],
    });

    expect(getLatestE1rmForExercise('assisted_dip', [priorSession])).toBeNull();
    expect(getLastUsedWeightForExercise('assisted_dip', [priorSession])).toBe(70);

    const nextDraft = buildWorkoutDraft(10, 3, [priorSession], initial.settings);
    const dipEx = nextDraft.exercises.find((e) => e.exerciseId === 'assisted_dip');
    expect(dipEx).toBeDefined();
    expect(dipEx?.loadType).toBe('assisted');
    expect(dipEx?.sets.every((s) => s.weight === 70 && s.suggestedWeight === 70)).toBe(true);
    // Warm-up must be HIGHER assistance (90 lb pin > 70 lb working pin)
    expect(dipEx?.warmups).toHaveLength(1);
    expect(dipEx?.warmups[0].weight).toBe(90);
  });

  it('handles Phase 1 Repeat vs Advance and guards backward cursor replays (V20)', () => {
    const start = { week: 1, day: 3, phase1WeeksCompleted: 0 };
    expect(advanceCursorAfterSession(start, 1, 3, 'advance_phase2').week).toBe(4);
    expect(advanceCursorAfterSession(start, 1, 3, 'repeat').week).toBe(2);

    // Phase 1 gate only fires while cursor is still in Phase 1 (cursorWeek <= 3)
    expect(shouldPromptPhase1Gate(1, 3, 1)).toBe(true);
    expect(shouldPromptPhase1Gate(2, 3, 2)).toBe(true);
    expect(shouldPromptPhase1Gate(3, 3, 3)).toBe(false);
    expect(shouldPromptPhase1Gate(1, 3, 8)).toBe(false);
    expect(shouldPromptPhase1Gate(2, 3, 4)).toBe(false);

    // Backward replay never clobbers cursor (different week, same week earlier day, or with phase1Decision)
    const wk6d2 = { week: 6, day: 2, phase1WeeksCompleted: 2 };
    expect(advanceCursorAfterSession(wk6d2, 5, 3)).toEqual(wk6d2);
    expect(advanceCursorAfterSession(wk6d2, 6, 1)).toEqual(wk6d2);
    expect(advanceCursorAfterSession(wk6d2, 1, 3, 'advance_phase2')).toEqual(wk6d2);
    expect(advanceCursorAfterSession(wk6d2, 1, 3, 'repeat')).toEqual(wk6d2);
  });

  it('evaluates only latest session for 24h flare check with 18h-96h window (V21)', () => {
    const HOUR = 60 * 60 * 1000;
    const now = new Date(2026, 2, 16, 12, 0).getTime();

    // Latest is 14h ago (too fresh), older is 62h ago (would have triggered stale bug before)
    const staleAndFresh = [
      mkCompletedSession({
        sessionId: 'mon',
        completedAt: now - 62 * HOUR,
        flare24h: 'pending',
      }),
      mkCompletedSession({
        sessionId: 'wed',
        completedAt: now - 14 * HOUR,
        flare24h: 'pending',
      }),
    ];
    expect(findPending24hCheckSession(staleAndFresh, now)).toBeNull();

    // Mon/Wed/Fri weekend gap: 75h ago (Fri 7 AM -> Mon 10 AM) IS eligible up to 96h
    const friSession = mkCompletedSession({
      sessionId: 'fri',
      completedAt: now - 75 * HOUR,
      flare24h: 'pending',
    });
    expect(findPending24hCheckSession([friSession], now)?.sessionId).toBe('fri');

    // Exact 96h boundary still eligible; 97h expired
    expect(
      findPending24hCheckSession(
        [mkCompletedSession({ sessionId: 'b96', completedAt: now - 96 * HOUR, flare24h: 'pending' })],
        now
      )?.sessionId
    ).toBe('b96');
    expect(
      findPending24hCheckSession(
        [mkCompletedSession({ sessionId: 'b97', completedAt: now - 97 * HOUR, flare24h: 'pending' })],
        now
      )
    ).toBeNull();

    // Dismissed / answered sessions do not surface
    expect(
      findPending24hCheckSession(
        [mkCompletedSession({ sessionId: 'dis', completedAt: now - 24 * HOUR, flare24h: 'dismissed' })],
        now
      )
    ).toBeNull();
  });
});

describe('Barbell-free program integrity', () => {
  it('contains zero barbell exercises, matching movementClass, and monotonic threat ladders (V43)', () => {
    for (const ex of BUILTIN_EXERCISES) {
      expect(ex.name.toLowerCase()).not.toContain('barbell');
      expect(ex.name.toLowerCase()).not.toContain('pendlay');
      expect(ex.name.toLowerCase()).not.toContain('rack pull');
      expect(ex.name.toLowerCase()).not.toContain('smith');
      expect(ex.name.toLowerCase()).not.toContain('hack squat');
      expect(ex.name.toLowerCase()).not.toContain('belt squat');
    }

    expect(ALL_WORKOUT_DAYS.length).toBe(3 * 3 + 5 * 3 + 4 * 4); // 9 + 15 + 16 = 40 days
    for (const day of ALL_WORKOUT_DAYS) {
      for (const slot of day.slots) {
        const def = getExerciseById(slot.defaultExerciseId);
        expect(def.id).toBe(slot.defaultExerciseId);
        expect(slot.movementClass).toBe(def.movementClass);
        expect(def.setupCues.length).toBeGreaterThanOrEqual(2);
      }
    }

    // Verify strictly monotonic threatRank across all 7 movement class ladders
    const classes = Object.keys(MOVEMENT_CLASS_LABELS) as MovementClass[];
    expect(classes).toHaveLength(7);
    for (const mc of classes) {
      const ladder = getThreatLadder(mc);
      expect(ladder.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < ladder.length; i++) {
        expect(ladder[i].threatRank).toBeGreaterThan(ladder[i - 1].threatRank);
      }
    }
  });

  it('sizes all Express GPP blocks under 30 min and trims Phase 3 AMRAPs to 6 min', () => {
    for (let wk = 1; wk <= 12; wk++) {
      const gpp = getGppForWeek(wk);
      for (const g of gpp) {
        expect(g.durationMin).toBeLessThanOrEqual(25);
        if (g.timerMode === 'amrap') {
          expect(g.durationMin).toBe(6);
        }
      }
    }
  });
});
