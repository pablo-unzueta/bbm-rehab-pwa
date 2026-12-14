export type PhaseNumber = 1 | 2 | 3;

export type WorkoutLocation = 'gym' | 'home';

export type EffortRating = 'too_easy' | 'just_right' | 'too_hard';

export type LoadType =
  | 'plates_added'
  | 'db_per_hand'
  | 'stack'
  | 'bw'
  | 'bw_plus'
  | 'assisted';

export type MovementClass =
  | 'squat'
  | 'hinge'
  | 'horizontal_press'
  | 'vertical_press'
  | 'upper_back'
  | 'spinal_flexion'
  | 'spinal_extension';

export interface ExerciseDef {
  id: string;
  name: string;
  movementClass: MovementClass;
  /** 1 = lowest perceived back/movement threat, ascending */
  threatRank: number;
  loadType: LoadType;
  setupCues: string[];
  youtubeQuery: string;
  homeCompatible?: boolean;
}

export interface SetPrescription {
  targetReps: number;
  targetRpe: number;
}

export interface SlotPrescription {
  slotId: string;
  label: string;
  defaultExerciseId: string;
  movementClass: MovementClass;
  sets: SetPrescription[];
  isBonus?: boolean;
  isSupersetPair?: boolean;
  pairedSlotId?: string;
}

export interface DayPrescription {
  week: number;
  day: number;
  phase: PhaseNumber;
  title: string;
  estimatedMinutes: number;
  defaultRestSec: number;
  minRestSec: number;
  slots: SlotPrescription[];
}

export type GppCategory = 'liss' | 'hiit' | 'upper_back' | 'trunk' | 'arms';

export interface GppPrescription {
  id: string;
  category: GppCategory;
  title: string;
  description: string;
  targetPerWeek: number;
  durationMin: number;
  timerMode: 'liss' | 'hiit' | 'amrap' | 'sets';
  rpeTarget: string;
  suggestedExercises?: string[];
  /** For HIIT: warmup seconds, work seconds, rest seconds, rounds */
  hiitConfig?: {
    warmupSec: number;
    sprintSec: number;
    easySec: number;
    rounds: number;
  };
}

export interface WarmupSetLog {
  id: string;
  label: string;
  weight: number | null;
  reps: number;
  completed: boolean;
}

export interface LoggedSet {
  id: string;
  setNumber: number;
  targetReps: number;
  targetRpe: number;
  weight: number | null;
  reps: number;
  rpe: number;
  completed: boolean;
  skipped?: boolean;
  suggestedWeight?: number | null;
  e1rm?: number | null;
}

export interface WorkoutExerciseLog {
  slotId: string;
  label: string;
  exerciseId: string;
  exerciseName: string;
  movementClass: MovementClass;
  loadType: LoadType;
  isBonus: boolean;
  isSupersetPair?: boolean;
  pairedSlotId?: string;
  painFlag: boolean;
  warmups: WarmupSetLog[];
  sets: LoggedSet[];
}

export interface GuidedStep {
  stepId: string;
  kind: 'warmup' | 'set';
  exerciseIndex: number;
  warmupIndex?: number;
  setIndex?: number;
  isBonus: boolean;
  isSupersetRound?: boolean;
  supersetRoundNum?: number;
  supersetRoundsTotal?: number;
  stationSwitchBefore?: boolean;
}

export interface ActiveWorkoutDraft {
  sessionId: string;
  phase: PhaseNumber;
  week: number;
  day: number;
  location: WorkoutLocation;
  startedAt: number | null;
  exercises: WorkoutExerciseLog[];
  bonusExpanded: boolean;
  bonusAccepted?: boolean;
  restEndMs?: number | null;
  restTotalSec?: number;
  restLabel?: string;
  budgetAlerted?: boolean;
}

export interface ActiveGppTimerState {
  prescriptionId: string;
  week: number;
  running: boolean;
  elapsedBeforePauseSec: number;
  resumedAtMs: number | null;
  reps: number;
  rpe: number;
  notes: string;
  skippedWarmupSec: number;
}

export interface CompletedSession {
  sessionId: string;
  completedAt: number;
  phase: PhaseNumber;
  week: number;
  day: number;
  location?: WorkoutLocation;
  title: string;
  durationMin: number;
  sessionRpe: number;
  sessionAu: number;
  postPain: number;
  functionOk: boolean;
  flare24h: 'pending' | 'ok' | 'flared' | 'dismissed';
  flareCheckedAt?: number;
  notes: string;
  exercises: WorkoutExerciseLog[];
  totalTonnage: number;
  totalReps: number;
  synced?: boolean;
}

export interface GppLogEntry {
  entryId: string;
  completedAt: number;
  phase: PhaseNumber;
  week: number;
  location?: WorkoutLocation;
  prescriptionId: string;
  category: GppCategory;
  title: string;
  durationMin: number;
  totalReps?: number;
  rpe: number;
  notes: string;
  synced?: boolean;
}

export interface SyncQueueItem {
  id: string;
  kind: 'session' | 'gpp' | 'flare24h';
  createdAt: number;
  payload: Record<string, unknown>;
}

export interface ProgramCursor {
  week: number;
  day: number;
  phase1WeeksCompleted: number;
}

export interface AppSettings {
  sheetsWebhookUrl: string;
  sheetsSecretToken: string;
  soundEnabled: boolean;
  /** Custom exercise overrides per phase+slotKey (e.g. "p1:squat" -> exerciseId) */
  phaseExerciseOverrides: Record<string, string>;
  /** User-created custom exercises */
  customExercises: ExerciseDef[];
}

export interface AppState {
  version: number;
  updatedAt: number;
  location: WorkoutLocation;
  cursor: ProgramCursor;
  activeDraft: ActiveWorkoutDraft | null;
  activeGppTimer: ActiveGppTimerState | null;
  sessions: CompletedSession[];
  gppLogs: GppLogEntry[];
  syncQueue: SyncQueueItem[];
  settings: AppSettings;
}
