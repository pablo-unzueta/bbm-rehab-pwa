import type { AppState } from '../types';
import { LOAD_TYPE_LABELS } from '../data/exercises';

const STORAGE_KEY = 'bbm_rehab_express_state_v1';
const DB_NAME = 'bbm_rehab_express_db';
const STORE_NAME = 'kv';
const STATE_RECORD_KEY = 'app_state';

export function createInitialState(): AppState {
  return {
    version: 1,
    cursor: {
      week: 1,
      day: 1,
      phase1WeeksCompleted: 0,
    },
    activeDraft: null,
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

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function loadStateSync(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const initial = createInitialState();
    return {
      ...initial,
      ...parsed,
      cursor: { ...initial.cursor, ...(parsed.cursor ?? {}) },
      settings: { ...initial.settings, ...(parsed.settings ?? {}) },
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      gppLogs: Array.isArray(parsed.gppLogs) ? parsed.gppLogs : [],
      syncQueue: Array.isArray(parsed.syncQueue) ? parsed.syncQueue : [],
    };
  } catch {
    return createInitialState();
  }
}

export async function loadStateFromIndexedDb(): Promise<AppState | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(STATE_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result as Partial<AppState> | undefined;
        if (!val) {
          resolve(null);
          return;
        }
        const initial = createInitialState();
        resolve({
          ...initial,
          ...val,
          cursor: { ...initial.cursor, ...(val.cursor ?? {}) },
          settings: { ...initial.settings, ...(val.settings ?? {}) },
          sessions: Array.isArray(val.sessions) ? val.sessions : [],
          gppLogs: Array.isArray(val.gppLogs) ? val.gppLogs : [],
          syncQueue: Array.isArray(val.syncQueue) ? val.syncQueue : [],
        });
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveState(state: AppState): Promise<void> {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors if localStorage is tight; IDB is primary
  }

  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(state, STATE_RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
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
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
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
  ];

  const rows: string[] = [header.join(',')];

  for (const s of state.sessions) {
    const ts = new Date(s.completedAt).toISOString();
    for (const ex of s.exercises) {
      for (const set of ex.sets) {
        if (!set.completed) continue;
        const w = set.weight ?? 0;
        const tonnage = w * set.reps;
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
          ]
            .map(csvEscape)
            .join(',')
        );
      }
    }
  }

  return rows.join('\n');
}

export function parseImportedBackup(rawJson: string): AppState {
  const parsed = JSON.parse(rawJson) as Partial<AppState>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.sessions)) {
    throw new Error('Invalid backup file — expected a BBM Rehab JSON export.');
  }
  const initial = createInitialState();
  return {
    ...initial,
    ...parsed,
    cursor: { ...initial.cursor, ...(parsed.cursor ?? {}) },
    settings: { ...initial.settings, ...(parsed.settings ?? {}) },
    sessions: parsed.sessions,
    gppLogs: Array.isArray(parsed.gppLogs) ? parsed.gppLogs : [],
    syncQueue: Array.isArray(parsed.syncQueue) ? parsed.syncQueue : [],
  };
}
