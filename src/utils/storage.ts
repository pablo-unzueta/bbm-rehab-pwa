import type {
  ActiveGppTimerState,
  ActiveWorkoutDraft,
  AppSettings,
  AppState,
  CompletedSession,
  ExerciseDef,
  GppCategory,
  GppLogEntry,
  LoadType,
  LoggedSet,
  MovementClass,
  PhaseNumber,
  ProgramCursor,
  SyncQueueItem,
  WarmupSetLog,
  WorkoutExerciseLog,
  WorkoutLocation,
} from '../types';
import { LOAD_TYPE_LABELS } from '../data/exercises';

const STORAGE_KEY = 'bbm_rehab_express_state_v1';
const DB_NAME = 'bbm_rehab_express_db';
const STORE_NAME = 'kv';
const STATE_RECORD_KEY = 'app_state';

const VALID_LOAD_TYPES = new Set<LoadType>([
  'plates_added',
  'db_per_hand',
  'stack',
  'bw',
  'bw_plus',
  'assisted',
]);

const VALID_MOVEMENT_CLASSES = new Set<MovementClass>([
  'squat',
  'hinge',
  'horizontal_press',
  'vertical_press',
  'upper_back',
  'spinal_flexion',
  'spinal_extension',
]);

const VALID_GPP_CATEGORIES = new Set<GppCategory>([
  'liss',
  'hiit',
  'upper_back',
  'trunk',
  'arms',
]);

const VALID_SYNC_KINDS = new Set<SyncQueueItem['kind']>([
  'session',
  'gpp',
  'flare24h',
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

let dbPromise: Promise<IDBDatabase | null> | null = null;
let saveChain: Promise<void> = Promise.resolve();

export function createInitialState(): AppState {
  return {
    version: 1,
    updatedAt: 0,
    location: 'gym',
    cursor: {
      week: 1,
      day: 1,
      phase1WeeksCompleted: 0,
    },
    activeDraft: null,
    activeGppTimer: null,
    sessions: [],
    gppLogs: [],
    syncQueue: [],
    settings: {
      sheetsWebhookUrl: '',
      sheetsSecretToken: '',
      soundEnabled: true,
      phaseExerciseOverrides: {},
      customExercises: [],
    },
  };
}

export function hasLocalStorageState(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function finiteNum(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function nonNegNum(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : fallback;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.min(max, Math.max(min, n));
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = finiteNum(val, fallback);
  return Math.min(max, Math.max(min, n));
}

function asString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function asBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function sanitizeLocation(val: unknown): WorkoutLocation {
  if (typeof val === 'string' && val.trim().toLowerCase() === 'home') {
    return 'home';
  }
  return 'gym';
}

function sanitizePhase(val: unknown, week: number): PhaseNumber {
  if (val === 1 || val === 2 || val === 3) return val;
  if (week <= 3) return 1;
  if (week <= 8) return 2;
  return 3;
}

function sanitizeFlareStatus(val: unknown): CompletedSession['flare24h'] {
  if (typeof val !== 'string') return 'pending';
  const lower = val.trim().toLowerCase();
  if (lower === 'ok') return 'ok';
  if (lower === 'flared' || lower === 'flared_24h') return 'flared';
  if (lower === 'dismissed') return 'dismissed';
  return 'pending';
}

function sanitizeWarmupSetLog(raw: unknown, idx: number): WarmupSetLog | null {
  if (!isRecord(raw)) return null;
  const weight =
    typeof raw.weight === 'number' && Number.isFinite(raw.weight) && raw.weight >= 0
      ? raw.weight
      : null;
  return {
    id: asString(raw.id).trim() || `wu-${idx + 1}`,
    label: asString(raw.label, 'Warm-up'),
    weight,
    reps: clampInt(raw.reps, 0, 500, 5),
    completed: asBool(raw.completed, false),
  };
}

function sanitizeLoggedSet(raw: unknown, idx: number): LoggedSet | null {
  if (!isRecord(raw)) return null;
  const weight =
    typeof raw.weight === 'number' && Number.isFinite(raw.weight) && raw.weight >= 0
      ? raw.weight
      : null;
  const set: LoggedSet = {
    id: asString(raw.id).trim() || `set-${idx + 1}`,
    setNumber: clampInt(raw.setNumber, 1, 100, idx + 1),
    targetReps: clampInt(raw.targetReps, 1, 200, 8),
    targetRpe: clampNum(raw.targetRpe, 1, 10, 6),
    weight,
    reps: clampInt(raw.reps, 0, 500, 0),
    rpe: clampNum(raw.rpe, 1, 10, 6),
    completed: asBool(raw.completed, false),
  };

  if (typeof raw.skipped === 'boolean') {
    set.skipped = raw.skipped;
  }
  if (raw.suggestedWeight === null) {
    set.suggestedWeight = null;
  } else if (
    typeof raw.suggestedWeight === 'number' &&
    Number.isFinite(raw.suggestedWeight) &&
    raw.suggestedWeight >= 0
  ) {
    set.suggestedWeight = raw.suggestedWeight;
  }
  if (raw.e1rm === null) {
    set.e1rm = null;
  } else if (
    typeof raw.e1rm === 'number' &&
    Number.isFinite(raw.e1rm) &&
    raw.e1rm > 0
  ) {
    set.e1rm = raw.e1rm;
  }

  return set;
}

function sanitizeWorkoutExerciseLog(
  raw: unknown,
  idx: number
): WorkoutExerciseLog | null {
  if (!isRecord(raw)) return null;
  const exerciseId = asString(raw.exerciseId).trim();
  if (!exerciseId) return null;

  const exerciseName = asString(raw.exerciseName).trim() || exerciseId;
  const movementClass: MovementClass = VALID_MOVEMENT_CLASSES.has(
    raw.movementClass as MovementClass
  )
    ? (raw.movementClass as MovementClass)
    : 'squat';
  const loadType: LoadType = VALID_LOAD_TYPES.has(raw.loadType as LoadType)
    ? (raw.loadType as LoadType)
    : 'stack';

  const warmups = Array.isArray(raw.warmups)
    ? raw.warmups
        .map((w, i) => sanitizeWarmupSetLog(w, i))
        .filter((w): w is WarmupSetLog => w !== null)
    : [];
  const sets = Array.isArray(raw.sets)
    ? raw.sets
        .map((s, i) => sanitizeLoggedSet(s, i))
        .filter((s): s is LoggedSet => s !== null)
    : [];

  const ex: WorkoutExerciseLog = {
    slotId: asString(raw.slotId).trim() || `slot-${idx + 1}`,
    label: asString(raw.label).trim() || exerciseName,
    exerciseId,
    exerciseName,
    movementClass,
    loadType,
    isBonus: asBool(raw.isBonus, false),
    painFlag: asBool(raw.painFlag, false),
    warmups,
    sets,
  };

  if (typeof raw.isSupersetPair === 'boolean') {
    ex.isSupersetPair = raw.isSupersetPair;
  }
  if (typeof raw.pairedSlotId === 'string' && raw.pairedSlotId.trim()) {
    ex.pairedSlotId = raw.pairedSlotId.trim();
  }

  return ex;
}

function sanitizeCompletedSession(raw: unknown): CompletedSession | null {
  if (!isRecord(raw)) return null;
  const sessionId = asString(raw.sessionId).trim();
  if (!sessionId) return null;
  if (
    typeof raw.completedAt !== 'number' ||
    !Number.isFinite(raw.completedAt) ||
    raw.completedAt <= 0
  ) {
    return null;
  }

  const week = clampInt(raw.week, 1, 12, 1);
  const maxDay = week >= 9 ? 4 : 3;
  const day = clampInt(raw.day, 1, maxDay, 1);
  const phase = sanitizePhase(raw.phase, week);
  const durationMin = nonNegNum(raw.durationMin, 0);
  const sessionRpe = clampNum(raw.sessionRpe, 0, 10, 6);
  const sessionAu = nonNegNum(raw.sessionAu, durationMin * sessionRpe);

  const exercises = Array.isArray(raw.exercises)
    ? raw.exercises
        .map((ex, i) => sanitizeWorkoutExerciseLog(ex, i))
        .filter((ex): ex is WorkoutExerciseLog => ex !== null)
    : [];

  let computedTonnage = 0;
  let computedReps = 0;
  for (const ex of exercises) {
    for (const s of ex.sets) {
      if (!s.completed) continue;
      computedReps += s.reps;
      if (ex.loadType !== 'assisted') {
        computedTonnage += (s.weight ?? 0) * s.reps;
      }
    }
  }

  const totalTonnage =
    typeof raw.totalTonnage === 'number' &&
    Number.isFinite(raw.totalTonnage) &&
    raw.totalTonnage >= 0
      ? raw.totalTonnage
      : computedTonnage;
  const totalReps =
    typeof raw.totalReps === 'number' &&
    Number.isFinite(raw.totalReps) &&
    raw.totalReps >= 0
      ? Math.round(raw.totalReps)
      : computedReps;

  const session: CompletedSession = {
    sessionId,
    completedAt: raw.completedAt,
    phase,
    week,
    day,
    location: sanitizeLocation(raw.location),
    title: asString(raw.title).trim() || `Week ${week} · Day ${day}`,
    durationMin,
    sessionRpe,
    sessionAu,
    postPain: clampNum(raw.postPain, 0, 10, 0),
    functionOk: asBool(raw.functionOk, true),
    flare24h: sanitizeFlareStatus(raw.flare24h),
    notes: asString(raw.notes, ''),
    exercises,
    totalTonnage,
    totalReps,
  };

  if (
    typeof raw.flareCheckedAt === 'number' &&
    Number.isFinite(raw.flareCheckedAt) &&
    raw.flareCheckedAt > 0
  ) {
    session.flareCheckedAt = raw.flareCheckedAt;
  }
  if (typeof raw.synced === 'boolean') {
    session.synced = raw.synced;
  }

  return session;
}

function sanitizeGppLogEntry(raw: unknown): GppLogEntry | null {
  if (!isRecord(raw)) return null;
  const entryId = asString(raw.entryId).trim();
  if (!entryId) return null;
  if (
    typeof raw.completedAt !== 'number' ||
    !Number.isFinite(raw.completedAt) ||
    raw.completedAt <= 0
  ) {
    return null;
  }

  const week = clampInt(raw.week, 1, 12, 1);
  const phase = sanitizePhase(raw.phase, week);
  const category: GppCategory = VALID_GPP_CATEGORIES.has(
    raw.category as GppCategory
  )
    ? (raw.category as GppCategory)
    : 'liss';

  const entry: GppLogEntry = {
    entryId,
    completedAt: raw.completedAt,
    phase,
    week,
    prescriptionId: asString(raw.prescriptionId).trim() || 'gpp',
    category,
    title: asString(raw.title).trim() || 'GPP Session',
    durationMin: nonNegNum(raw.durationMin, 0),
    rpe: clampNum(raw.rpe, 0, 10, 6),
    notes: asString(raw.notes, ''),
  };

  if (raw.location !== undefined) {
    entry.location = sanitizeLocation(raw.location);
  }
  if (
    typeof raw.totalReps === 'number' &&
    Number.isFinite(raw.totalReps) &&
    raw.totalReps >= 0
  ) {
    entry.totalReps = Math.round(raw.totalReps);
  }
  if (typeof raw.synced === 'boolean') {
    entry.synced = raw.synced;
  }

  return entry;
}

function sanitizeActiveWorkoutDraft(raw: unknown): ActiveWorkoutDraft | null {
  if (!isRecord(raw)) return null;
  const sessionId = asString(raw.sessionId).trim();
  if (!sessionId) return null;

  const exercises = Array.isArray(raw.exercises)
    ? raw.exercises
        .map((ex, i) => sanitizeWorkoutExerciseLog(ex, i))
        .filter((ex): ex is WorkoutExerciseLog => ex !== null)
    : [];
  if (exercises.length === 0) return null;

  const week = clampInt(raw.week, 1, 12, 1);
  const maxDay = week >= 9 ? 4 : 3;
  const day = clampInt(raw.day, 1, maxDay, 1);
  const phase = sanitizePhase(raw.phase, week);

  const startedAt =
    typeof raw.startedAt === 'number' &&
    Number.isFinite(raw.startedAt) &&
    raw.startedAt > 0
      ? raw.startedAt
      : null;

  const draft: ActiveWorkoutDraft = {
    sessionId,
    phase,
    week,
    day,
    location: sanitizeLocation(raw.location),
    startedAt,
    exercises,
    bonusExpanded: asBool(raw.bonusExpanded, false),
  };

  if (typeof raw.bonusAccepted === 'boolean') {
    draft.bonusAccepted = raw.bonusAccepted;
  }

  if (raw.restEndMs === null) {
    draft.restEndMs = null;
  } else if (
    typeof raw.restEndMs === 'number' &&
    Number.isFinite(raw.restEndMs) &&
    raw.restEndMs > 0
  ) {
    draft.restEndMs = raw.restEndMs;
  }
  if (
    typeof raw.restTotalSec === 'number' &&
    Number.isFinite(raw.restTotalSec) &&
    raw.restTotalSec >= 0
  ) {
    draft.restTotalSec = raw.restTotalSec;
  }
  if (typeof raw.restLabel === 'string') {
    draft.restLabel = raw.restLabel;
  }
  if (typeof raw.budgetAlerted === 'boolean') {
    draft.budgetAlerted = raw.budgetAlerted;
  }

  return draft;
}

function sanitizeActiveGppTimer(raw: unknown): ActiveGppTimerState | null {
  if (!isRecord(raw)) return null;
  const prescriptionId = asString(raw.prescriptionId).trim();
  if (!prescriptionId) return null;

  const resumedAtMs =
    typeof raw.resumedAtMs === 'number' &&
    Number.isFinite(raw.resumedAtMs) &&
    raw.resumedAtMs > 0
      ? raw.resumedAtMs
      : null;
  const running = asBool(raw.running, false) && resumedAtMs !== null;

  return {
    prescriptionId,
    week: clampInt(raw.week, 1, 12, 1),
    running,
    elapsedBeforePauseSec: nonNegNum(raw.elapsedBeforePauseSec, 0),
    resumedAtMs,
    reps: clampInt(raw.reps, 0, 10000, 0),
    rpe: clampNum(raw.rpe, 1, 10, 7),
    notes: asString(raw.notes, ''),
    skippedWarmupSec: nonNegNum(raw.skippedWarmupSec, 0),
  };
}

function sanitizeSyncQueueItem(raw: unknown): SyncQueueItem | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id).trim();
  if (!id) return null;
  if (!VALID_SYNC_KINDS.has(raw.kind as SyncQueueItem['kind'])) return null;
  if (!isRecord(raw.payload)) return null;

  const createdAt =
    typeof raw.createdAt === 'number' &&
    Number.isFinite(raw.createdAt) &&
    raw.createdAt > 0
      ? raw.createdAt
      : Date.now();

  return {
    id,
    kind: raw.kind as SyncQueueItem['kind'],
    createdAt,
    payload: { ...raw.payload },
  };
}

function sanitizeExerciseDef(raw: unknown): ExerciseDef | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id).trim();
  const name = asString(raw.name).trim();
  if (!id || !name) return null;
  if (!VALID_MOVEMENT_CLASSES.has(raw.movementClass as MovementClass)) return null;
  if (!VALID_LOAD_TYPES.has(raw.loadType as LoadType)) return null;

  const setupCues = Array.isArray(raw.setupCues)
    ? raw.setupCues.filter((c): c is string => typeof c === 'string')
    : [];

  const def: ExerciseDef = {
    id,
    name,
    movementClass: raw.movementClass as MovementClass,
    threatRank: clampInt(raw.threatRank, 1, 100, 3),
    loadType: raw.loadType as LoadType,
    setupCues,
    youtubeQuery: asString(raw.youtubeQuery).trim() || name,
  };
  if (typeof raw.homeCompatible === 'boolean') {
    def.homeCompatible = raw.homeCompatible;
  }
  return def;
}

function sanitizeCursor(raw: unknown): ProgramCursor {
  if (!isRecord(raw)) return createInitialState().cursor;
  const week = clampInt(raw.week, 1, 12, 1);
  const maxDay = week >= 9 ? 4 : 3;
  return {
    week,
    day: clampInt(raw.day, 1, maxDay, 1),
    phase1WeeksCompleted: clampInt(raw.phase1WeeksCompleted, 0, 100, 0),
  };
}

function sanitizeSettings(raw: unknown): AppSettings {
  const initial = createInitialState().settings;
  if (!isRecord(raw)) return initial;

  const phaseExerciseOverrides: Record<string, string> = {};
  if (isRecord(raw.phaseExerciseOverrides)) {
    for (const [k, v] of Object.entries(raw.phaseExerciseOverrides)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (typeof v === 'string' && v.trim()) {
        phaseExerciseOverrides[k] = v.trim();
      }
    }
  }

  const customExercises = Array.isArray(raw.customExercises)
    ? raw.customExercises
        .map((ex) => sanitizeExerciseDef(ex))
        .filter((ex): ex is ExerciseDef => ex !== null)
    : [];

  return {
    sheetsWebhookUrl: asString(raw.sheetsWebhookUrl, ''),
    sheetsSecretToken: asString(raw.sheetsSecretToken, ''),
    soundEnabled: asBool(raw.soundEnabled, true),
    phaseExerciseOverrides,
    customExercises,
  };
}

export function sanitizeAppState(raw: unknown): AppState {
  if (!isRecord(raw)) return createInitialState();

  const version =
    typeof raw.version === 'number' && Number.isFinite(raw.version) && raw.version >= 1
      ? Math.floor(raw.version)
      : 1;
  const updatedAt =
    typeof raw.updatedAt === 'number' &&
    Number.isFinite(raw.updatedAt) &&
    raw.updatedAt >= 0
      ? raw.updatedAt
      : 0;

  return {
    version,
    updatedAt,
    location: sanitizeLocation(raw.location),
    cursor: sanitizeCursor(raw.cursor),
    activeDraft: sanitizeActiveWorkoutDraft(raw.activeDraft),
    activeGppTimer: sanitizeActiveGppTimer(raw.activeGppTimer),
    sessions: Array.isArray(raw.sessions)
      ? raw.sessions
          .map((s) => sanitizeCompletedSession(s))
          .filter((s): s is CompletedSession => s !== null)
      : [],
    gppLogs: Array.isArray(raw.gppLogs)
      ? raw.gppLogs
          .map((g) => sanitizeGppLogEntry(g))
          .filter((g): g is GppLogEntry => g !== null)
      : [],
    syncQueue: Array.isArray(raw.syncQueue)
      ? raw.syncQueue
          .map((q) => sanitizeSyncQueueItem(q))
          .filter((q): q is SyncQueueItem => q !== null)
      : [],
    settings: sanitizeSettings(raw.settings),
  };
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      if (!db) {
        dbPromise = null;
      }
      resolve(db);
    };

    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        if (settled) {
          try {
            db.close();
          } catch {
            // ignore
          }
          return;
        }
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        finish(db);
      };
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });

  return dbPromise;
}

async function withDb<T>(
  op: (db: IDBDatabase) => Promise<T>,
  fallback: T
): Promise<T> {
  const db = await openDb();
  if (!db) return fallback;
  try {
    return await op(db);
  } catch {
    // Connection may have been closed by iOS Safari; drop cached handle and retry once
    dbPromise = null;
    const retryDb = await openDb();
    if (!retryDb) return fallback;
    try {
      return await op(retryDb);
    } catch {
      dbPromise = null;
      return fallback;
    }
  }
}

export function loadStateSync(): AppState {
  try {
    if (typeof localStorage === 'undefined') return createInitialState();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed: unknown = JSON.parse(raw);
    return sanitizeAppState(parsed);
  } catch {
    return createInitialState();
  }
}

export async function loadStateFromIndexedDb(): Promise<AppState | null> {
  return withDb<AppState | null>(
    (db) =>
      new Promise<AppState | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(STATE_RECORD_KEY);
        req.onsuccess = () => {
          const val: unknown = req.result;
          if (!isRecord(val)) {
            resolve(null);
            return;
          }
          resolve(sanitizeAppState(val));
        };
        req.onerror = () => resolve(null);
        tx.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      }),
    null
  );
}

export function saveState(state: AppState): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore quota errors if localStorage is tight; IDB is primary
  }

  const writeOp = async (): Promise<void> => {
    await withDb<void>(
      (db) =>
        new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(state, STATE_RECORD_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        }),
      undefined
    );
  };

  // Serialize IDB writes so earlier snapshots never commit out of order after newer ones
  saveChain = saveChain.then(writeOp, writeOp);
  return saveChain;
}

export function requestPersistentStorage(): void {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }
}

export async function shareOrDownloadFile(
  filename: string,
  content: string,
  mimeType: string
): Promise<'shared' | 'downloaded'> {
  const blob = new Blob([content], { type: mimeType });

  // Prefer iOS Share Sheet when supported so user can drop straight to iCloud Drive / Files
  if (typeof navigator !== 'undefined' && 'share' in navigator) {
    try {
      const file = new File([blob], filename, { type: mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'shared';
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

function csvEscape(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }
  if (typeof val === 'boolean') {
    return String(val);
  }

  let s = String(val);
  // Neutralize spreadsheet formula triggers on string cells without altering numbers
  if (/^[\s]*[=+\-@]|^[\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (
    s.includes(',') ||
    s.includes('"') ||
    s.includes('\n') ||
    s.includes('\r')
  ) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildWorkoutCsv(state: AppState): string {
  const header = [
    'Timestamp',
    'SessionId',
    'Phase',
    'Week',
    'Day',
    'Exercise',
    'LoadType',
    'SetNum',
    'WeightLbs',
    'Reps',
    'TargetRPE',
    'ActualRPE',
    'E1RM',
    'Tonnage',
    'PainFlag',
    'DurationMin',
    'SessionRPE',
    'SessionAU',
    'PostPain',
    'FunctionOK',
    'Flare24h',
    'Notes',
    'Location',
  ];

  const rows: string[] = [header.join(',')];

  for (const s of state.sessions) {
    const ts = Number.isFinite(s.completedAt)
      ? new Date(s.completedAt).toISOString()
      : '';
    const locationLabel = s.location === 'home' ? 'Home' : 'Gym';
    for (const ex of s.exercises) {
      for (const set of ex.sets) {
        if (!set.completed) continue;
        const w =
          typeof set.weight === 'number' && Number.isFinite(set.weight)
            ? set.weight
            : 0;
        const tonnage = ex.loadType === 'assisted' ? 0 : w * set.reps;
        rows.push(
          [
            ts,
            s.sessionId,
            s.phase,
            s.week,
            s.day,
            ex.exerciseName,
            LOAD_TYPE_LABELS[ex.loadType]?.short ?? ex.loadType,
            set.setNumber,
            w,
            set.reps,
            set.targetRpe,
            set.rpe,
            set.e1rm ?? '',
            tonnage,
            ex.painFlag ? 'YES' : 'NO',
            s.durationMin,
            s.sessionRpe,
            s.sessionAu,
            s.postPain,
            s.functionOk ? 'YES' : 'LIMITED',
            s.flare24h,
            s.notes,
            locationLabel,
          ]
            .map(csvEscape)
            .join(',')
        );
      }
    }
  }

  return rows.join('\n');
}

export function parseImportedBackup(
  rawJson: string,
  currentSettings?: AppSettings
): AppState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid backup file — could not parse JSON.');
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.sessions)) {
    throw new Error('Invalid backup file — expected a BBM Rehab JSON export.');
  }

  const sanitized = sanitizeAppState(parsed);
  return {
    ...sanitized,
    updatedAt: Date.now(),
    syncQueue: [],
    settings: {
      ...sanitized.settings,
      sheetsWebhookUrl: currentSettings?.sheetsWebhookUrl ?? '',
      sheetsSecretToken: currentSettings?.sheetsSecretToken ?? '',
    },
  };
}
