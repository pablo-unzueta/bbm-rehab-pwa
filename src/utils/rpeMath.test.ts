import { describe, expect, it } from 'vitest';
import {
  autoregulateRemainingSets,
  calculateE1RM,
  generateMachineWarmups,
  suggestTargetWeight,
} from './rpeMath';
import { computeLivePacing, computeWeeklyLoadMetrics } from './pacing';
import { ALL_WORKOUT_DAYS, getGppForWeek } from '../data/program';
import { BUILTIN_EXERCISES, getExerciseById } from '../data/exercises';
import { buildWorkoutDraft, advanceCursorAfterSession } from './workoutFactory';
import { createInitialState } from './storage';
import type { CompletedSession } from '../types';

describe('BBM exact RPE & e1RM math', () => {
  it('matches BBM spreadsheet sample calculations exactly', () => {
    // From Week 8 Day 1 sample: 350 lb x 8 @ RPE 8 -> 478 lb
    expect(calculateE1RM(350, 8, 8)).toBe(478);
    // From Week 9 Day 1 sample: 390 lb x 5 @ RPE 8 -> 482 lb
    expect(calculateE1RM(390, 5, 8)).toBe(482);
  });

  it('suggests weights rounded to nearest 5 lb and returns 0 for BW', () => {
    const w = suggestTargetWeight(400, 8, 7, 'plates_added');
    expect(w).not.toBeNull();
    expect((w as number) % 5).toBe(0);
    expect(suggestTargetWeight(400, 15, 6, 'bw')).toBe(0);
  });

  it('autoregulates unlogged sets downward when lifter overshoots RPE', () => {
    const sets = [
      {
        id: '1',
        setNumber: 1,
        targetReps: 8,
        targetRpe: 6,
        weight: 180,
        reps: 8,
        rpe: 8, // overshot! felt like RPE 8 instead of 6
        completed: true,
        suggestedWeight: 180,
      },
      {
        id: '2',
        setNumber: 2,
        targetReps: 8,
        targetRpe: 7,
        weight: 190,
        reps: 8,
        rpe: 7,
        completed: false,
        suggestedWeight: 190,
      },
      {
        id: '3',
        setNumber: 3,
        targetReps: 8,
        targetRpe: 8,
        weight: 200,
        reps: 8,
        rpe: 8,
        completed: false,
        suggestedWeight: 200,
      },
    ];

    const res = autoregulateRemainingSets(sets, 0, 'plates_added');
    expect(res.overshotTopRpe).toBe(true);
    expect(res.sets[1].weight).toBeLessThan(180); // RPE 7 should be lighter than 180@8
    expect(res.sets[2].weight).toBe(180); // RPE 8 matches what just felt like RPE 8
  });

  it('generates rapid machine warm-ups without empty 45 lb barbell assumptions', () => {
    const wuPh1 = generateMachineWarmups(100, 15, 1, 'plates_added');
    expect(wuPh1).toHaveLength(1);
    expect(wuPh1[0].weight).toBe(55);

    const wuPh3 = generateMachineWarmups(200, 5, 3, 'plates_added');
    expect(wuPh3).toHaveLength(2);
    expect(wuPh3[0].weight).toBe(100);
    expect(wuPh3[1].weight).toBe(150);

    const wuBw = generateMachineWarmups(0, 15, 1, 'bw');
    expect(wuBw).toHaveLength(0);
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
});

describe('Barbell-free program integrity', () => {
  it('contains zero barbell exercises anywhere in builtin catalog or 12-week defaults', () => {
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
        expect(def.setupCues.length).toBeGreaterThanOrEqual(2);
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

  it('handles Phase 1 Repeat vs Advance cursor transitions cleanly', () => {
    const start = { week: 1, day: 3, phase1WeeksCompleted: 0 };
    expect(advanceCursorAfterSession(start, 1, 3, 'advance_phase2').week).toBe(4);
    expect(advanceCursorAfterSession(start, 1, 3, 'repeat').week).toBe(2);
  });
});
