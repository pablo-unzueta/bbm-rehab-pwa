import type {
  DayPrescription,
  GppPrescription,
  PhaseNumber,
  SetPrescription,
  WorkoutLocation,
} from '../types';

export const PHASE_META: Record<
  PhaseNumber,
  {
    name: string;
    weeksLabel: string;
    daysPerWeek: number;
    goal: string;
    restLabel: string;
    defaultRestSec: number;
    minRestSec: number;
  }
> = {
  1: {
    name: 'Phase 1 · Calm & Desensitize',
    weeksLabel: 'Weeks 1–3 (repeat 1–3 wks as needed)',
    daysPerWeek: 3,
    goal: 'Decrease pain and rebuild active range of motion with gentle, low-threat machine & floor loading.',
    restLabel: '1:15 target (45s–1:30)',
    defaultRestSec: 75,
    minRestSec: 45,
  },
  2: {
    name: 'Phase 2 · Build Capacity',
    weeksLabel: 'Weeks 4–8 (5 weeks)',
    daysPerWeek: 3,
    goal: 'Increase loading capacity with moderate-rep machine & upper-DB progressions up to RPE 7–8.',
    restLabel: '1:30 target (1:00–1:45)',
    defaultRestSec: 90,
    minRestSec: 60,
  },
  3: {
    name: 'Phase 3 · Return to Strength',
    weeksLabel: 'Weeks 9–12 (4 weeks · 4 days/wk)',
    daysPerWeek: 4,
    goal: 'Push heavier 5–8 rep sets on machines & upper-body DBs with 4-day split and Express GPP.',
    restLabel: '1:45 target (1:15–2:00)',
    defaultRestSec: 105,
    minRestSec: 75,
  },
};

function sets(reps: number, rpes: number[]): SetPrescription[] {
  return rpes.map((targetRpe) => ({ targetReps: reps, targetRpe }));
}

function buildPhase1Week(week: number): DayPrescription[] {
  const rest = PHASE_META[1].defaultRestSec;
  const minRest = PHASE_META[1].minRestSec;

  return [
    {
      week,
      day: 1,
      phase: 1,
      title: 'Leg Press · Chest Press · Floor',
      estimatedMinutes: 26,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p1_squat',
          label: 'Station 1 · Knee-Dominant',
          defaultExerciseId: 'leg_press_45',
          movementClass: 'squat',
          sets: sets(15, [4, 5, 6]),
        },
        {
          slotId: 'p1_press',
          label: 'Station 2 · Horizontal Press',
          defaultExerciseId: 'machine_chest_press',
          movementClass: 'horizontal_press',
          sets: sets(15, [4, 5, 6]),
        },
        {
          slotId: 'p1_d1_flex',
          label: 'Floor Superset A · Flexion',
          defaultExerciseId: 'crunch',
          movementClass: 'spinal_flexion',
          sets: sets(15, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d1_ext',
        },
        {
          slotId: 'p1_d1_ext',
          label: 'Floor Superset B · Extension',
          defaultExerciseId: 'superman',
          movementClass: 'spinal_extension',
          sets: sets(15, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d1_flex',
        },
        {
          slotId: 'p1_hinge',
          label: 'Bonus (If Time Remains) · Hinge',
          defaultExerciseId: 'cable_pull_through',
          movementClass: 'hinge',
          sets: sets(15, [4, 5, 6]),
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 2,
      phase: 1,
      title: 'Pull-Through · Chest Press · Floor',
      estimatedMinutes: 26,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p1_hinge',
          label: 'Station 1 · Hip-Hinge',
          defaultExerciseId: 'cable_pull_through',
          movementClass: 'hinge',
          sets: sets(12, [4, 5, 6]),
        },
        {
          slotId: 'p1_press',
          label: 'Station 2 · Horizontal Press',
          defaultExerciseId: 'machine_chest_press',
          movementClass: 'horizontal_press',
          sets: sets(12, [4, 5, 6]),
        },
        {
          slotId: 'p1_d2_flex',
          label: 'Floor Superset A · Flexion',
          defaultExerciseId: 'ab_mat_situp',
          movementClass: 'spinal_flexion',
          sets: sets(12, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d2_ext',
        },
        {
          slotId: 'p1_d2_ext',
          label: 'Floor Superset B · Extension',
          defaultExerciseId: 'back_ext_45_supp',
          movementClass: 'spinal_extension',
          sets: sets(12, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d2_flex',
        },
        {
          slotId: 'p1_squat',
          label: 'Bonus (If Time Remains) · Squat',
          defaultExerciseId: 'leg_press_45',
          movementClass: 'squat',
          sets: sets(12, [4, 5, 6]),
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 3,
      phase: 1,
      title: 'Leg Press · Pull-Through · Floor',
      estimatedMinutes: 27,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p1_squat',
          label: 'Station 1 · Knee-Dominant',
          defaultExerciseId: 'leg_press_45',
          movementClass: 'squat',
          sets: sets(10, [4, 5, 6, 7]),
        },
        {
          slotId: 'p1_hinge',
          label: 'Station 2 · Hip-Hinge',
          defaultExerciseId: 'cable_pull_through',
          movementClass: 'hinge',
          sets: sets(10, [4, 5, 6, 7]),
        },
        {
          slotId: 'p1_d3_flex',
          label: 'Floor Superset A · Flexion',
          defaultExerciseId: 'seated_ab_machine',
          movementClass: 'spinal_flexion',
          sets: sets(10, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d3_ext',
        },
        {
          slotId: 'p1_d3_ext',
          label: 'Floor Superset B · Extension',
          defaultExerciseId: 'sphinx_cobra',
          movementClass: 'spinal_extension',
          sets: sets(10, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d3_flex',
        },
        {
          slotId: 'p1_press',
          label: 'Bonus (If Time Remains) · Press',
          defaultExerciseId: 'machine_chest_press',
          movementClass: 'horizontal_press',
          sets: sets(10, [4, 5, 6, 7]),
          isBonus: true,
        },
      ],
    },
  ];
}

function buildPhase2Week(week: number): DayPrescription[] {
  const rest = PHASE_META[2].defaultRestSec;
  const minRest = PHASE_META[2].minRestSec;

  // Week 4: 10 @ 4, 5, 6, 7
  // Weeks 5-6: 8 @ 5, 6, 7, 7 (RPE 4 folded into warm-up)
  // Weeks 7-8: 8 @ 5, 6, 7, 8
  const scheme =
    week === 4
      ? sets(10, [4, 5, 6, 7])
      : week <= 6
      ? sets(8, [5, 6, 7, 7])
      : sets(8, [5, 6, 7, 8]);

  const bonusScheme = week === 4 ? sets(10, [5, 6, 7]) : sets(8, [6, 7, 7]);

  return [
    {
      week,
      day: 1,
      phase: 2,
      title: 'Leg Press · Shoulder Press',
      estimatedMinutes: 26,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p2_primary_squat',
          label: 'Station 1 · Primary Lower',
          defaultExerciseId: 'leg_press_45',
          movementClass: 'squat',
          sets: scheme,
        },
        {
          slotId: 'p2_primary_vpress',
          label: 'Station 2 · Primary Vertical Press',
          defaultExerciseId: 'machine_shoulder_press',
          movementClass: 'vertical_press',
          sets: scheme,
        },
        {
          slotId: 'p2_d1_bonus_ext',
          label: 'Bonus (If Time Remains) · Back Ext',
          defaultExerciseId: 'back_ext_45_bw',
          movementClass: 'hinge',
          sets: bonusScheme,
          isBonus: true,
        },
        {
          slotId: 'p2_d1_bonus_curl',
          label: 'Bonus (If Time Remains) · Hamstrings',
          defaultExerciseId: 'seated_leg_curl',
          movementClass: 'hinge',
          sets: bonusScheme,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 2,
      phase: 2,
      title: 'Chest Press · DB Incline',
      estimatedMinutes: 26,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p2_primary_hpress',
          label: 'Station 1 · Primary Horizontal Press',
          defaultExerciseId: 'machine_chest_press',
          movementClass: 'horizontal_press',
          sets: scheme,
        },
        {
          slotId: 'p2_supp_press',
          label: 'Station 2 · Secondary Incline Press',
          defaultExerciseId: 'db_incline_15',
          movementClass: 'horizontal_press',
          sets: scheme,
        },
        {
          slotId: 'p2_d2_bonus_core',
          label: 'Bonus (If Time Remains) · Trunk',
          defaultExerciseId: 'seated_ab_machine',
          movementClass: 'spinal_flexion',
          sets: bonusScheme,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 3,
      phase: 2,
      title: 'Hip Thrust · Incline Machine',
      estimatedMinutes: 27,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p2_primary_hinge',
          label: 'Station 1 · Primary Hip-Hinge',
          defaultExerciseId: 'hip_thrust_machine',
          movementClass: 'hinge',
          sets: scheme,
        },
        {
          slotId: 'p2_supp_bench',
          label: 'Station 2 · Secondary Press',
          defaultExerciseId: 'incline_machine_press',
          movementClass: 'horizontal_press',
          sets: scheme,
        },
        {
          slotId: 'p2_supp_squat',
          label: 'Bonus (If Time Remains) · Single-Leg',
          defaultExerciseId: 'single_leg_press',
          movementClass: 'squat',
          sets: bonusScheme,
          isBonus: true,
        },
      ],
    },
  ];
}

function buildPhase3Week(week: number): DayPrescription[] {
  const rest = PHASE_META[3].defaultRestSec;
  const minRest = PHASE_META[3].minRestSec;

  const isLate = week >= 11; // Weeks 11-12 shift secondary slots to 6s
  const mainFive = sets(5, [6, 7, 8, 8]);
  const singleTopFive = week <= 10 ? sets(5, [5, 6, 7, 8]) : sets(5, [6, 7, 8, 8]);
  const squatFive = week === 10 ? sets(5, [5, 6, 7, 8]) : sets(5, [6, 7, 8, 8]);
  const eights = sets(8, [6, 7, 8, 8]);
  const sixOrEight = isLate ? sets(6, [6, 7, 8, 8]) : sets(8, [6, 7, 8, 8]);
  const bonusEights = sets(8, [6, 7, 8]);

  return [
    {
      week,
      day: 1,
      phase: 3,
      title: 'Leg Press · Shoulder Press',
      estimatedMinutes: 28,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p3_primary_squat',
          label: 'Station 1 · Primary Lower',
          defaultExerciseId: 'leg_press_45',
          movementClass: 'squat',
          sets: squatFive,
        },
        {
          slotId: 'p3_primary_vpress',
          label: 'Station 2 · Primary Vertical Press',
          defaultExerciseId: 'machine_shoulder_press',
          movementClass: 'vertical_press',
          sets: mainFive,
        },
        {
          slotId: 'p3_assist_press2',
          label: 'Bonus (If Time Remains) · DB Incline',
          defaultExerciseId: 'db_incline_15',
          movementClass: 'horizontal_press',
          sets: bonusEights,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 2,
      phase: 3,
      title: 'Chest Press · Back Extension',
      estimatedMinutes: 28,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p3_primary_hpress',
          label: 'Station 1 · Primary Horizontal Press',
          defaultExerciseId: 'machine_chest_press',
          movementClass: 'horizontal_press',
          sets: mainFive,
        },
        {
          slotId: 'p3_supp_hinge',
          label: 'Station 2 · Posterior Chain',
          defaultExerciseId: 'back_ext_45_weighted',
          movementClass: 'hinge',
          sets: eights,
        },
        {
          slotId: 'p3_assist_lower',
          label: 'Bonus (If Time Remains) · Hamstrings',
          defaultExerciseId: 'seated_leg_curl',
          movementClass: 'hinge',
          sets: bonusEights,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 3,
      phase: 3,
      title: 'Hip Thrust · DB Flat Bench',
      estimatedMinutes: 28,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p3_primary_hinge',
          label: 'Station 1 · Primary Hip-Hinge',
          defaultExerciseId: 'hip_thrust_machine',
          movementClass: 'hinge',
          sets: singleTopFive,
        },
        {
          slotId: 'p3_supp_bench1',
          label: 'Station 2 · Secondary Bench',
          defaultExerciseId: 'db_flat_bench',
          movementClass: 'horizontal_press',
          sets: sixOrEight,
        },
        {
          slotId: 'p3_assist_press1',
          label: 'Bonus (If Time Remains) · Assisted Dip',
          defaultExerciseId: 'assisted_dip',
          movementClass: 'horizontal_press',
          sets: bonusEights,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 4,
      phase: 3,
      title: 'Single-Leg Press · DB Incline',
      estimatedMinutes: 28,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p3_supp_squat',
          label: 'Station 1 · Supplemental Lower',
          defaultExerciseId: 'single_leg_press',
          movementClass: 'squat',
          sets: sixOrEight,
        },
        {
          slotId: 'p3_supp_bench2',
          label: 'Station 2 · Incline Press',
          defaultExerciseId: 'db_incline_15',
          movementClass: 'horizontal_press',
          sets: sixOrEight,
        },
        {
          slotId: 'p3_assist_pull',
          label: 'Bonus (If Time Remains) · Upper Back',
          defaultExerciseId: 'chest_supported_row',
          movementClass: 'upper_back',
          sets: bonusEights,
          isBonus: true,
        },
      ],
    },
  ];
}

export const ALL_WORKOUT_DAYS: DayPrescription[] = [
  ...buildPhase1Week(1),
  ...buildPhase1Week(2),
  ...buildPhase1Week(3),
  ...buildPhase2Week(4),
  ...buildPhase2Week(5),
  ...buildPhase2Week(6),
  ...buildPhase2Week(7),
  ...buildPhase2Week(8),
  ...buildPhase3Week(9),
  ...buildPhase3Week(10),
  ...buildPhase3Week(11),
  ...buildPhase3Week(12),
];

function buildHomePhase1Week(week: number): DayPrescription[] {
  const rest = PHASE_META[1].defaultRestSec;
  const minRest = PHASE_META[1].minRestSec;

  return [
    {
      week,
      day: 1,
      phase: 1,
      title: 'Box Squat · DB Bench · Floor',
      estimatedMinutes: 25,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p1_squat',
          label: 'Station 1 · Knee-Dominant',
          defaultExerciseId: 'plyo_box_squat_bw',
          movementClass: 'squat',
          sets: sets(15, [4, 5, 6]),
        },
        {
          slotId: 'p1_press',
          label: 'Station 2 · Horizontal Press',
          defaultExerciseId: 'db_flat_bench',
          movementClass: 'horizontal_press',
          sets: sets(15, [4, 5, 6]),
        },
        {
          slotId: 'p1_d1_flex',
          label: 'Floor Superset A · Flexion',
          defaultExerciseId: 'crunch',
          movementClass: 'spinal_flexion',
          sets: sets(15, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d1_ext',
        },
        {
          slotId: 'p1_d1_ext',
          label: 'Floor Superset B · Extension',
          defaultExerciseId: 'superman',
          movementClass: 'spinal_extension',
          sets: sets(15, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d1_flex',
        },
        {
          slotId: 'p1_hinge',
          label: 'Bonus (If Time Remains) · Back Ext',
          defaultExerciseId: 'back_ext_45_bw',
          movementClass: 'hinge',
          sets: sets(15, [4, 5, 6]),
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 2,
      phase: 1,
      title: 'Back Ext · DB Bench · Floor',
      estimatedMinutes: 25,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p1_hinge',
          label: 'Station 1 · Hip-Hinge',
          defaultExerciseId: 'back_ext_45_bw',
          movementClass: 'hinge',
          sets: sets(12, [4, 5, 6]),
        },
        {
          slotId: 'p1_press',
          label: 'Station 2 · Horizontal Press',
          defaultExerciseId: 'db_flat_bench',
          movementClass: 'horizontal_press',
          sets: sets(12, [4, 5, 6]),
        },
        {
          slotId: 'p1_d2_flex',
          label: 'Floor Superset A · Flexion',
          defaultExerciseId: 'ab_mat_situp',
          movementClass: 'spinal_flexion',
          sets: sets(12, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d2_ext',
        },
        {
          slotId: 'p1_d2_ext',
          label: 'Floor Superset B · Extension',
          defaultExerciseId: 'sphinx_cobra',
          movementClass: 'spinal_extension',
          sets: sets(12, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d2_flex',
        },
        {
          slotId: 'p1_squat',
          label: 'Bonus (If Time Remains) · Box Squat',
          defaultExerciseId: 'plyo_box_squat_bw',
          movementClass: 'squat',
          sets: sets(12, [4, 5, 6]),
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 3,
      phase: 1,
      title: 'Box Squat · Back Ext · Floor',
      estimatedMinutes: 26,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p1_squat',
          label: 'Station 1 · Knee-Dominant',
          defaultExerciseId: 'plyo_box_squat_bw',
          movementClass: 'squat',
          sets: sets(10, [4, 5, 6, 7]),
        },
        {
          slotId: 'p1_hinge',
          label: 'Station 2 · Hip-Hinge',
          defaultExerciseId: 'back_ext_45_bw',
          movementClass: 'hinge',
          sets: sets(10, [4, 5, 6, 7]),
        },
        {
          slotId: 'p1_d3_flex',
          label: 'Floor Superset A · Flexion',
          defaultExerciseId: 'crunch',
          movementClass: 'spinal_flexion',
          sets: sets(10, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d3_ext',
        },
        {
          slotId: 'p1_d3_ext',
          label: 'Floor Superset B · Glute Bridge',
          defaultExerciseId: 'bench_glute_bridge',
          movementClass: 'hinge',
          sets: sets(10, [4, 5, 6]),
          isSupersetPair: true,
          pairedSlotId: 'p1_d3_flex',
        },
        {
          slotId: 'p1_press',
          label: 'Bonus (If Time Remains) · DB Bench',
          defaultExerciseId: 'db_flat_bench',
          movementClass: 'horizontal_press',
          sets: sets(10, [4, 5, 6, 7]),
          isBonus: true,
        },
      ],
    },
  ];
}

function buildHomePhase2Week(week: number): DayPrescription[] {
  const rest = PHASE_META[2].defaultRestSec;
  const minRest = PHASE_META[2].minRestSec;

  const scheme =
    week === 4
      ? sets(10, [4, 5, 6, 7])
      : week <= 6
      ? sets(8, [5, 6, 7, 7])
      : sets(8, [5, 6, 7, 8]);

  const bonusScheme = week === 4 ? sets(10, [5, 6, 7]) : sets(8, [6, 7, 7]);

  return [
    {
      week,
      day: 1,
      phase: 2,
      title: 'Goblet Box Squat · DB OHP',
      estimatedMinutes: 26,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p2_primary_squat',
          label: 'Station 1 · Primary Lower',
          defaultExerciseId: 'goblet_box_squat',
          movementClass: 'squat',
          sets: scheme,
        },
        {
          slotId: 'p2_primary_vpress',
          label: 'Station 2 · Primary Vertical Press',
          defaultExerciseId: 'db_seated_ohp',
          movementClass: 'vertical_press',
          sets: scheme,
        },
        {
          slotId: 'p2_d1_bonus_ext',
          label: 'Bonus (If Time Remains) · Back Ext',
          defaultExerciseId: 'back_ext_45_bw',
          movementClass: 'hinge',
          sets: bonusScheme,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 2,
      phase: 2,
      title: 'DB Flat Bench · DB Incline',
      estimatedMinutes: 26,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p2_primary_hpress',
          label: 'Station 1 · Primary Horizontal Press',
          defaultExerciseId: 'db_flat_bench',
          movementClass: 'horizontal_press',
          sets: scheme,
        },
        {
          slotId: 'p2_supp_press',
          label: 'Station 2 · Secondary Incline Press',
          defaultExerciseId: 'db_incline_15',
          movementClass: 'horizontal_press',
          sets: scheme,
        },
        {
          slotId: 'p2_d2_bonus_core',
          label: 'Bonus (If Time Remains) · Trunk',
          defaultExerciseId: 'ab_mat_situp',
          movementClass: 'spinal_flexion',
          sets: bonusScheme,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 3,
      phase: 2,
      title: 'Weighted Back Ext · DB High-Incline',
      estimatedMinutes: 26,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p2_primary_hinge',
          label: 'Station 1 · Primary Hip-Hinge',
          defaultExerciseId: 'back_ext_45_weighted',
          movementClass: 'hinge',
          sets: scheme,
        },
        {
          slotId: 'p2_supp_vpress',
          label: 'Station 2 · High-Incline Press',
          defaultExerciseId: 'db_high_incline',
          movementClass: 'vertical_press',
          sets: scheme,
        },
        {
          slotId: 'p2_supp_squat',
          label: 'Bonus (If Time Remains) · Single-Leg',
          defaultExerciseId: 'plyo_box_step_up',
          movementClass: 'squat',
          sets: bonusScheme,
          isBonus: true,
        },
      ],
    },
  ];
}

function buildHomePhase3Week(week: number): DayPrescription[] {
  const rest = PHASE_META[3].defaultRestSec;
  const minRest = PHASE_META[3].minRestSec;

  const isLate = week >= 11;
  const mainFive = sets(5, [6, 7, 8, 8]);
  const singleTopFive = week <= 10 ? sets(5, [5, 6, 7, 8]) : sets(5, [6, 7, 8, 8]);
  const squatFive = week === 10 ? sets(5, [5, 6, 7, 8]) : sets(5, [6, 7, 8, 8]);
  const eights = sets(8, [6, 7, 8, 8]);
  const sixOrEight = isLate ? sets(6, [6, 7, 8, 8]) : sets(8, [6, 7, 8, 8]);
  const bonusEights = sets(8, [6, 7, 8]);

  return [
    {
      week,
      day: 1,
      phase: 3,
      title: 'Goblet Box Squat · DB OHP',
      estimatedMinutes: 27,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p3_primary_squat',
          label: 'Station 1 · Primary Lower',
          defaultExerciseId: 'goblet_box_squat',
          movementClass: 'squat',
          sets: squatFive,
        },
        {
          slotId: 'p3_primary_vpress',
          label: 'Station 2 · Primary Vertical Press',
          defaultExerciseId: 'db_seated_ohp',
          movementClass: 'vertical_press',
          sets: mainFive,
        },
        {
          slotId: 'p3_assist_press2',
          label: 'Bonus (If Time Remains) · DB Incline',
          defaultExerciseId: 'db_incline_15',
          movementClass: 'horizontal_press',
          sets: bonusEights,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 2,
      phase: 3,
      title: 'DB Flat Bench · Back Extension',
      estimatedMinutes: 27,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p3_primary_hpress',
          label: 'Station 1 · Primary Horizontal Press',
          defaultExerciseId: 'db_flat_bench',
          movementClass: 'horizontal_press',
          sets: mainFive,
        },
        {
          slotId: 'p3_supp_hinge',
          label: 'Station 2 · Posterior Chain',
          defaultExerciseId: 'back_ext_45_weighted',
          movementClass: 'hinge',
          sets: eights,
        },
        {
          slotId: 'p3_assist_lower',
          label: 'Bonus (If Time Remains) · Glute Bridge',
          defaultExerciseId: 'bench_glute_bridge',
          movementClass: 'hinge',
          sets: bonusEights,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 3,
      phase: 3,
      title: 'Bench Glute Bridge · DB Incline',
      estimatedMinutes: 27,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p3_primary_hinge',
          label: 'Station 1 · Primary Hip-Hinge',
          defaultExerciseId: 'bench_glute_bridge',
          movementClass: 'hinge',
          sets: singleTopFive,
        },
        {
          slotId: 'p3_supp_bench1',
          label: 'Station 2 · Secondary Bench',
          defaultExerciseId: 'db_incline_15',
          movementClass: 'horizontal_press',
          sets: sixOrEight,
        },
        {
          slotId: 'p3_assist_press1',
          label: 'Bonus (If Time Remains) · Push-Up',
          defaultExerciseId: 'incline_pushup',
          movementClass: 'horizontal_press',
          sets: bonusEights,
          isBonus: true,
        },
      ],
    },
    {
      week,
      day: 4,
      phase: 3,
      title: 'Plyo Step-Up · DB High-Incline',
      estimatedMinutes: 27,
      defaultRestSec: rest,
      minRestSec: minRest,
      slots: [
        {
          slotId: 'p3_supp_squat',
          label: 'Station 1 · Supplemental Lower',
          defaultExerciseId: 'plyo_box_step_up',
          movementClass: 'squat',
          sets: sixOrEight,
        },
        {
          slotId: 'p3_supp_vpress',
          label: 'Station 2 · High-Incline Press',
          defaultExerciseId: 'db_high_incline',
          movementClass: 'vertical_press',
          sets: sixOrEight,
        },
        {
          slotId: 'p3_assist_pull',
          label: 'Bonus (If Time Remains) · Upper Back',
          defaultExerciseId: 'db_row_supported',
          movementClass: 'upper_back',
          sets: bonusEights,
          isBonus: true,
        },
      ],
    },
  ];
}

export const ALL_HOME_WORKOUT_DAYS: DayPrescription[] = [
  ...buildHomePhase1Week(1),
  ...buildHomePhase1Week(2),
  ...buildHomePhase1Week(3),
  ...buildHomePhase2Week(4),
  ...buildHomePhase2Week(5),
  ...buildHomePhase2Week(6),
  ...buildHomePhase2Week(7),
  ...buildHomePhase2Week(8),
  ...buildHomePhase3Week(9),
  ...buildHomePhase3Week(10),
  ...buildHomePhase3Week(11),
  ...buildHomePhase3Week(12),
];

export function getPhaseForWeek(week: number): PhaseNumber {
  if (week <= 3) return 1;
  if (week <= 8) return 2;
  return 3;
}

export function getDaysInWeek(
  week: number,
  location: WorkoutLocation = 'gym'
): DayPrescription[] {
  const source = location === 'home' ? ALL_HOME_WORKOUT_DAYS : ALL_WORKOUT_DAYS;
  return source.filter((d) => d.week === week);
}

export function getDayPrescription(
  week: number,
  day: number,
  location: WorkoutLocation = 'gym'
): DayPrescription {
  const source = location === 'home' ? ALL_HOME_WORKOUT_DAYS : ALL_WORKOUT_DAYS;
  return source.find((d) => d.week === week && d.day === day) || source[0];
}

export function getGppForWeek(
  week: number,
  location: WorkoutLocation = 'gym'
): GppPrescription[] {
  const phase = getPhaseForWeek(week);
  const isHome = location === 'home';

  if (phase === 1) {
    return [
      {
        id: 'p1_liss',
        category: 'liss',
        title: 'LISS Conditioning',
        description: isHome
          ? '20 min steady-state cardio @ RPE 6–7 (conversational pace: brisk outdoor walk or steady plyo box step-ups). 1–2×/wk.'
          : '20 min steady-state cardio @ RPE 6–7 (conversational pace: incline walk, bike, elliptical, or rower). 1–2×/wk.',
        targetPerWeek: 2,
        durationMin: 20,
        timerMode: 'liss',
        rpeTarget: 'RPE 6–7',
      },
    ];
  }

  if (phase === 2) {
    const setsCount = week <= 5 ? 2 : 3;
    const rpeText = week === 8 ? 'RPE 8' : 'RPE 7';
    return [
      {
        id: 'p2_liss',
        category: 'liss',
        title: 'LISS Conditioning',
        description: isHome
          ? '25 min steady-state cardio @ RPE 6–7 (brisk outdoor walk or steady plyo box step-ups). Fits easily inside 30 min on non-lifting days.'
          : '25 min steady-state cardio @ RPE 6–7 (HR 60–70% max). Fits easily inside 30 min on non-lifting days.',
        targetPerWeek: 2,
        durationMin: 25,
        timerMode: 'liss',
        rpeTarget: 'RPE 6–7',
      },
      {
        id: 'p2_upper_back',
        category: 'upper_back',
        title: 'Upper Back Work',
        description: `${setsCount} submaximal sets of 10–15 reps @ ${rpeText} (~5 min; can tack onto one LISS day).`,
        targetPerWeek: 1,
        durationMin: 6,
        timerMode: 'sets',
        rpeTarget: rpeText,
        suggestedExercises: isHome
          ? ['1-Arm DB Row (Bench Supported)', 'Chest-Supported Incline DB Row']
          : [
              'Lat Pulldown',
              'Chest-Supported Machine Row',
              'Seated Cable Row',
              'Assisted Pull-Up Machine',
            ],
      },
    ];
  }

  // Phase 3 Express GPP (6-min AMRAPs per BBM time-crunch modification guide)
  const late = week >= 11;
  return [
    {
      id: 'p3_liss',
      category: 'liss',
      title: 'LISS Conditioning',
      description: isHome
        ? '25 min steady-state cardio @ RPE 6–7 (brisk outdoor walk, hill walk, or steady plyo box step-ups).'
        : '25 min steady-state cardio @ RPE 6–7 (bike, incline walk, elliptical).',
      targetPerWeek: 1,
      durationMin: 25,
      timerMode: 'liss',
      rpeTarget: 'RPE 6–7',
    },
    {
      id: 'p3_hiit',
      category: 'hiit',
      title: 'Express HIIT Intervals',
      description: isHome
        ? '4-min easy warm-up + 16-min intervals (8 rounds × 20s brisk effort @ RPE 9–10 / 100s easy) via plyo box step-up intervals or uphill walk/jog. 20 min total.'
        : '4-min easy warm-up + 16-min intervals (8 rounds × 20s sprint @ RPE 9–10 / 100s easy) on bike or rower. 20 min total.',
      targetPerWeek: 1,
      durationMin: 20,
      timerMode: 'hiit',
      rpeTarget: 'RPE 9–10 sprints',
      hiitConfig: {
        warmupSec: 240,
        sprintSec: 20,
        easySec: 100,
        rounds: 8,
      },
    },
    {
      id: 'p3_upper_back',
      category: 'upper_back',
      title: '6-Min Upper Back AMRAP',
      description:
        'Submaximal sets of 8–15 reps @ RPE 7–8 (leave 2 reps in tank, minimize rest). Beat last week’s rep total.',
      targetPerWeek: 2,
      durationMin: 6,
      timerMode: 'amrap',
      rpeTarget: 'RPE 7–8',
      suggestedExercises: isHome
        ? ['1-Arm DB Row (Bench Supported)', 'Chest-Supported Incline DB Row']
        : ['Seated Cable Row', 'Lat Pulldown', 'Chest-Supported Row'],
    },
    {
      id: 'p3_trunk',
      category: 'trunk',
      title: '6-Min Trunk AMRAP',
      description: isHome
        ? 'Predominantly isometric or controlled core work for 6 minutes (planks, crunches, Ab Mat sit-ups).'
        : 'Predominantly isometric or controlled core work for 6 minutes (planks, seated ab machine, cable crunch).',
      targetPerWeek: late ? 2 : 1,
      durationMin: 6,
      timerMode: 'amrap',
      rpeTarget: 'RPE 7–8',
      suggestedExercises: isHome
        ? ['Plank', 'Crunch', 'Ab Mat Sit-Up (Lumbar Support)']
        : ['Plank', 'Seated Ab Crunch Machine', 'Cable Crunch'],
    },
    {
      id: 'p3_arms',
      category: 'arms',
      title: '6-Min Arms Superset AMRAP',
      description:
        'Alternate 1 biceps exercise + 1 triceps exercise back-to-back (12–15 reps @ RPE 7–8 each) for 6 minutes.',
      targetPerWeek: late ? 2 : 1,
      durationMin: 6,
      timerMode: 'amrap',
      rpeTarget: 'RPE 7–8',
      suggestedExercises: isHome
        ? ['DB Curl ↔ DB Overhead Triceps Extension']
        : ['DB Biceps Curl ↔ Cable Triceps Pressdown'],
    },
  ];
}

export const BBM_RPE_GUIDE = [
  { rpe: 10, rir: '0 reps left', desc: 'Maximal effort — could not do another rep or add weight.' },
  { rpe: 9.5, rir: '0–1 left', desc: 'Could maybe add a tiny bit of weight, definitely not another rep.' },
  { rpe: 9, rir: '1 rep left', desc: 'Could DEFINITELY do 1 more clean rep.' },
  { rpe: 8.5, rir: '1–2 left', desc: 'Could MAYBE do 2 more reps.' },
  { rpe: 8, rir: '2 reps left', desc: 'Could DEFINITELY do 2 more clean reps.' },
  { rpe: 7.5, rir: '2–3 left', desc: 'Could MAYBE do 3 more reps.' },
  { rpe: 7, rir: '3 reps left', desc: 'Moves fairly fast, like an easy opener (3 reps in reserve).' },
  { rpe: 6, rir: '4 reps left', desc: 'Feels fairly easy — borderline warm-up weight.' },
  { rpe: 5, rir: '5+ left', desc: 'Light, smooth movement prep / early rehab loading.' },
  { rpe: 4, rir: 'Very light', desc: 'Very light active motion — builds confidence with zero strain.' },
];

export const BBM_TWO_RULES = [
  'Symptoms should NOT increase to the point where you lose function (debilitated).',
  'If symptoms increase during or after training, they should NOT last more than 24 hours.',
];

export const BBM_RED_FLAGS =
  'If progressive neurological symptoms occur (loss of sensation, loss of movement/strength in legs, loss of bowel/bladder control, or groin numbness), stop training and seek medical consultation immediately.';

export const BBM_ASSESSMENT_LINKS = [
  {
    name: 'STaRT Back Screening Tool',
    url: 'https://startback.hfac.keele.ac.uk/patients/questionnaire/',
    when: 'Baseline · Week 5 · End',
  },
  {
    name: 'Oswestry Disability Index (ODI)',
    url: 'https://www.orthotoolkit.com/oswestry/',
    when: 'Baseline · Week 5 · End',
  },
  {
    name: 'Tampa Scale of Kinesiophobia',
    url: 'https://www.orthotoolkit.com/tampa/',
    when: 'Baseline · Week 5 · End',
  },
];
