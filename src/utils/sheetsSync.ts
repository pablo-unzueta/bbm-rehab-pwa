import type {
  CompletedSession,
  GppLogEntry,
  SyncQueueItem,
  WorkoutLocation,
} from '../types';
import { LOAD_TYPE_LABELS } from '../data/exercises';
import CODE_GS_SCRIPT from '../../google-sheets/Code.gs?raw';

export { CODE_GS_SCRIPT };

const SYNC_REQUEST_TIMEOUT_MS = 15_000;

function formatFlare24hForSheets(
  status: CompletedSession['flare24h']
): 'PENDING' | 'OK' | 'FLARED_24H' {
  if (status === 'ok') return 'OK';
  if (status === 'flared') return 'FLARED_24H';
  return 'PENDING';
}

function formatLocationForSheets(location?: WorkoutLocation): 'Gym' | 'Home' {
  return location === 'home' ? 'Home' : 'Gym';
}

export function buildSessionSyncItem(session: CompletedSession): SyncQueueItem {
  const ts = new Date(session.completedAt).toISOString();
  const locationLabel = formatLocationForSheets(session.location);
  const workoutRows = session.exercises.flatMap((ex) =>
    ex.sets
      .filter((set) => set.completed)
      .map((set) => {
        const weightLbs =
          typeof set.weight === 'number' && Number.isFinite(set.weight)
            ? set.weight
            : 0;
        const tonnage = ex.loadType === 'assisted' ? 0 : weightLbs * set.reps;
        return {
          timestamp: ts,
          sessionId: session.sessionId,
          phase: session.phase,
          week: session.week,
          day: session.day,
          exercise: ex.exerciseName,
          loadType: LOAD_TYPE_LABELS[ex.loadType]?.short ?? ex.loadType,
          setNum: set.setNumber,
          weightLbs,
          reps: set.reps,
          targetRpe: set.targetRpe,
          actualRpe: set.rpe,
          e1rm: set.e1rm ?? '',
          tonnage,
          painFlag: ex.painFlag ? 'YES' : 'NO',
          location: locationLabel,
        };
      })
  );

  return {
    id: `sync-session-${session.sessionId}`,
    kind: 'session',
    createdAt: Date.now(),
    payload: {
      kind: 'session',
      session: {
        timestamp: ts,
        sessionId: session.sessionId,
        phase: session.phase,
        week: session.week,
        day: session.day,
        durationMin: session.durationMin,
        sessionRpe: session.sessionRpe,
        sessionAu: session.sessionAu,
        postPain: session.postPain,
        functionOk: session.functionOk ? 'YES' : 'LIMITED',
        flare24h: formatFlare24hForSheets(session.flare24h),
        notes: session.notes,
        location: locationLabel,
      },
      workoutRows,
    },
  };
}

export function buildFlare24hSyncItem(
  sessionId: string,
  flare24h: 'ok' | 'flared'
): SyncQueueItem {
  return {
    id: `sync-flare-${sessionId}-${Date.now()}`,
    kind: 'flare24h',
    createdAt: Date.now(),
    payload: {
      kind: 'flare24h',
      sessionId,
      flare24h: flare24h === 'ok' ? 'OK' : 'FLARED_24H',
      checkedAt: new Date().toISOString(),
    },
  };
}

export function buildGppSyncItem(entry: GppLogEntry): SyncQueueItem {
  return {
    id: `sync-gpp-${entry.entryId}`,
    kind: 'gpp',
    createdAt: Date.now(),
    payload: {
      kind: 'gpp',
      gpp: {
        timestamp: new Date(entry.completedAt).toISOString(),
        entryId: entry.entryId,
        phase: entry.phase,
        week: entry.week,
        category: entry.category.toUpperCase(),
        prescription: entry.title,
        durationMin: entry.durationMin,
        totalReps: entry.totalReps ?? '',
        rpe: entry.rpe,
        notes: entry.notes,
      },
    },
  };
}

export type AppsScriptPostResult =
  | { ok: true; message?: string }
  | { ok: false; error: string };

/**
 * Requires a strict JSON `{ ok: true }` envelope so HTML login/error pages or
 * malformed HTTP 200 responses from Apps Script are never treated as synced.
 */
export function parseAppsScriptResponse(text: string): AppsScriptPostResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error:
        'Expected JSON {ok:true} — verify Web App URL (/exec) and "Who has access: Anyone".',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Unexpected non-object response from Apps Script — verify Web App deployment.',
    };
  }

  const envelope = parsed as { ok?: unknown; message?: unknown; error?: unknown };
  if (envelope.ok !== true) {
    return {
      ok: false,
      error:
        typeof envelope.error === 'string' && envelope.error.trim()
          ? envelope.error
          : 'Apps Script rejected payload (ok !== true).',
    };
  }

  return {
    ok: true,
    message: typeof envelope.message === 'string' ? envelope.message : undefined,
  };
}

/**
 * POSTs a JSON payload as text/plain to Google Apps Script with an iOS 15-safe
 * AbortController timeout and strict `{ ok: true }` JSON validation.
 */
export async function postAppsScriptPayload(
  webhookUrl: string,
  payload: Record<string, unknown>,
  timeoutMs = SYNC_REQUEST_TIMEOUT_MS
): Promise<AppsScriptPostResult> {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }

    const text = await res.text();
    return parseAppsScriptResponse(text);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { ok: false, error: `Request timed out (${Math.round(timeoutMs / 1000)}s)` };
    }
    return { ok: false, error: (err as Error)?.message || 'Network error' };
  } finally {
    clearTimeout(timerId);
  }
}

export interface FlushSyncResult {
  syncedIds: string[];
  failedCount: number;
  error?: string;
}

function getPayloadSessionId(item: SyncQueueItem): string | null {
  if (item.kind === 'flare24h') {
    return typeof item.payload?.sessionId === 'string' ? item.payload.sessionId : null;
  }
  if (item.kind === 'session') {
    const sess = item.payload?.session;
    if (
      sess &&
      typeof sess === 'object' &&
      !Array.isArray(sess) &&
      typeof (sess as Record<string, unknown>).sessionId === 'string'
    ) {
      return (sess as Record<string, unknown>).sessionId as string;
    }
  }
  return null;
}

/**
 * Sends queued items as text/plain JSON to a Google Apps Script Web App URL
 * (avoids CORS preflight OPTIONS requests that Apps Script does not handle).
 */
export async function flushSyncQueue(
  webhookUrl: string,
  secretToken: string,
  queue: SyncQueueItem[]
): Promise<FlushSyncResult> {
  const trimmedUrl = webhookUrl.trim();
  if (!trimmedUrl || queue.length === 0) {
    return { syncedIds: [], failedCount: 0 };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { syncedIds: [], failedCount: queue.length, error: 'Offline — queued for later' };
  }

  const syncedIds: string[] = [];
  const failedSessionIds = new Set<string>();
  let lastError: string | undefined;

  for (const item of queue) {
    const sessionId = getPayloadSessionId(item);
    if (item.kind === 'flare24h' && sessionId && failedSessionIds.has(sessionId)) {
      lastError = lastError ?? 'Deferred 24h flare update until session syncs';
      continue;
    }

    const res = await postAppsScriptPayload(trimmedUrl, {
      token: secretToken.trim() || undefined,
      ...item.payload,
    });

    if (!res.ok) {
      lastError = res.error;
      if (item.kind === 'session' && sessionId) {
        failedSessionIds.add(sessionId);
      }
      continue;
    }

    syncedIds.push(item.id);
  }

  return {
    syncedIds,
    failedCount: queue.length - syncedIds.length,
    error: lastError,
  };
}
