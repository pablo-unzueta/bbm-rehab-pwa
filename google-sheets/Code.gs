/**
 * Barbell Medicine Low Back Rehab (30-Min Express) — Google Sheets Webhook
 *
 * SETUP (2 minutes):
 * 1. Open Google Sheets -> create a new spreadsheet (or open your existing workbook).
 * 2. Menu: Extensions -> Apps Script.
 * 3. Delete any sample code, paste this entire file, and press Save.
 * 4. Recommended (Security): Set SECRET_TOKEN below to a strong random string
 *    (24+ chars) — or store it under Project Settings -> Script Properties as
 *    SECRET_TOKEN — so only your device can write to this sheet.
 * 5. Click Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 *    (To update later: Deploy -> Manage deployments -> Edit -> New version.)
 * 6. Authorize, copy the Web App URL into the PWA's Program -> Sheets Sync & Backup,
 *    paste the same SECRET_TOKEN, and tap Test Connection.
 */

const SECRET_TOKEN = ''; // Recommended: set a strong random shared secret matching PWA Settings
const MAX_WORKOUT_ROWS = 200;

function getExpectedToken() {
  if (SECRET_TOKEN) return SECRET_TOKEN;
  try {
    const prop = PropertiesService.getScriptProperties().getProperty('SECRET_TOKEN');
    return prop || '';
  } catch (_err) {
    return '';
  }
}

function tokensMatch(expected, provided) {
  if (typeof provided !== 'string') return false;
  const a = String(expected);
  const b = provided;
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/**
 * Neutralizes spreadsheet formula prefixes strictly on string cells while
 * preserving numeric columns as numbers.
 */
function safeCell(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return isFinite(val) ? val : '';
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    if (/^[\s]*[=+\-@]|^[\t\r]/.test(val)) {
      return "'" + val;
    }
    return val;
  }
  const str = String(val);
  if (/^[\s]*[=+\-@]|^[\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function normalizeFlare24h(val) {
  if (typeof val !== 'string') return null;
  const upper = val.trim().toUpperCase();
  if (upper === 'PENDING') return 'PENDING';
  if (upper === 'OK') return 'OK';
  if (upper === 'FLARED_24H' || upper === 'FLARED') return 'FLARED_24H';
  return null;
}

function doPost(e) {
  let lock = null;
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const data = JSON.parse(raw);

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return jsonOut({ ok: false, error: 'Invalid JSON payload' });
    }

    const expectedToken = getExpectedToken();
    if (expectedToken && !tokensMatch(expectedToken, data.token)) {
      return jsonOut({ ok: false, error: 'Invalid secret token' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (data.kind === 'ping') {
      return jsonOut({ ok: true, message: 'Connected to ' + ss.getName() });
    }

    if (
      data.kind !== 'session' &&
      data.kind !== 'gpp' &&
      data.kind !== 'flare24h'
    ) {
      return jsonOut({ ok: false, error: 'Unknown payload kind: ' + data.kind });
    }

    lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      return jsonOut({ ok: false, error: 'Sheet busy — please retry shortly' });
    }

    let result = { ok: true };
    if (data.kind === 'session') {
      result = handleSession(ss, data.session, data.workoutRows);
    } else if (data.kind === 'gpp') {
      result = handleGpp(ss, data.gpp);
    } else if (data.kind === 'flare24h') {
      result = handleFlare24h(ss, data.sessionId, data.flare24h);
    }

    return jsonOut(result);
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function findHeaderColumn(sheet, headerName) {
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return -1;
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const target = String(headerName).trim().toLowerCase();
  for (let i = 0; i < headers.length; i++) {
    if (String(headers[i]).trim().toLowerCase() === target) {
      return i + 1;
    }
  }
  return -1;
}

function columnContainsId(sheet, colIndex, targetId) {
  if (colIndex < 1) return false;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  const values = sheet.getRange(2, colIndex, lastRow - 1, 1).getValues();
  const needle = String(targetId);
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]) === needle) {
      return true;
    }
  }
  return false;
}

function handleSession(ss, s, rawWorkoutRows) {
  if (!s || typeof s !== 'object' || Array.isArray(s) || !s.sessionId) {
    return { ok: false, error: 'Missing session payload or sessionId' };
  }
  if (rawWorkoutRows !== undefined && !Array.isArray(rawWorkoutRows)) {
    return { ok: false, error: 'workoutRows must be an array' };
  }
  const workoutRows = Array.isArray(rawWorkoutRows) ? rawWorkoutRows : [];
  if (workoutRows.length > MAX_WORKOUT_ROWS) {
    return { ok: false, error: 'Too many workoutRows (max ' + MAX_WORKOUT_ROWS + ')' };
  }

  const sessionId = String(s.sessionId);
  const flareStatus = normalizeFlare24h(s.flare24h) || 'PENDING';

  // 1. Independently check & append to Sessions (supports partial failure recovery)
  const sessionSheet = getOrCreateSheet(ss, 'Sessions', [
    'Timestamp',
    'SessionId',
    'Phase',
    'Week',
    'Day',
    'DurationMin',
    'SessionRPE',
    'SessionAU',
    'PostPain',
    'FunctionOK',
    'Flare24h',
    'Notes',
  ]);

  const sessionIdCol = findHeaderColumn(sessionSheet, 'SessionId');
  if (!columnContainsId(sessionSheet, sessionIdCol > 0 ? sessionIdCol : 2, sessionId)) {
    sessionSheet.appendRow([
      safeCell(s.timestamp),
      safeCell(sessionId),
      safeCell(s.phase),
      safeCell(s.week),
      safeCell(s.day),
      safeCell(s.durationMin),
      safeCell(s.sessionRpe),
      safeCell(s.sessionAu),
      safeCell(s.postPain),
      safeCell(s.functionOk),
      flareStatus,
      safeCell(s.notes || ''),
    ]);
  }

  // 2. Independently check & append to Workout Log
  if (workoutRows.length > 0) {
    const logSheet = getOrCreateSheet(ss, 'Workout Log', [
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
    ]);

    const logSessionIdCol = findHeaderColumn(logSheet, 'SessionId');
    if (!columnContainsId(logSheet, logSessionIdCol > 0 ? logSessionIdCol : 2, sessionId)) {
      const rows = [];
      for (let i = 0; i < workoutRows.length; i++) {
        const r = workoutRows[i];
        if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
        rows.push([
          safeCell(r.timestamp),
          safeCell(sessionId),
          safeCell(r.phase),
          safeCell(r.week),
          safeCell(r.day),
          safeCell(r.exercise),
          safeCell(r.loadType),
          safeCell(r.setNum),
          safeCell(r.weightLbs),
          safeCell(r.reps),
          safeCell(r.targetRpe),
          safeCell(r.actualRpe),
          safeCell(r.e1rm),
          safeCell(r.tonnage),
          safeCell(r.painFlag),
        ]);
      }

      if (rows.length > 0) {
        logSheet
          .getRange(logSheet.getLastRow() + 1, 1, rows.length, rows[0].length)
          .setValues(rows);
      }
    }
  }

  return { ok: true };
}

function handleGpp(ss, g) {
  if (!g || typeof g !== 'object' || Array.isArray(g) || !g.entryId) {
    return { ok: false, error: 'Missing gpp payload or entryId' };
  }

  const entryId = String(g.entryId);
  const gppSheet = getOrCreateSheet(ss, 'GPP Log', [
    'Timestamp',
    'EntryId',
    'Phase',
    'Week',
    'Category',
    'Prescription',
    'DurationMin',
    'TotalReps',
    'RPE',
    'Notes',
  ]);

  const entryIdCol = findHeaderColumn(gppSheet, 'EntryId');
  if (!columnContainsId(gppSheet, entryIdCol > 0 ? entryIdCol : 2, entryId)) {
    gppSheet.appendRow([
      safeCell(g.timestamp),
      safeCell(entryId),
      safeCell(g.phase),
      safeCell(g.week),
      safeCell(g.category),
      safeCell(g.prescription),
      safeCell(g.durationMin),
      safeCell(g.totalReps),
      safeCell(g.rpe),
      safeCell(g.notes || ''),
    ]);
  }

  return { ok: true };
}

function handleFlare24h(ss, sessionId, flareStatus) {
  if (!sessionId) {
    return { ok: false, error: 'Missing sessionId' };
  }

  const normalizedStatus = normalizeFlare24h(flareStatus);
  if (!normalizedStatus) {
    return { ok: false, error: 'Invalid flare24h status' };
  }

  const sheet = ss.getSheetByName('Sessions');
  if (!sheet) {
    return { ok: false, error: 'SessionId not found' };
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return { ok: false, error: 'SessionId not found' };
  }

  const sessionIdCol = findHeaderColumn(sheet, 'SessionId');
  const flareCol = findHeaderColumn(sheet, 'Flare24h');
  if (sessionIdCol < 1 || flareCol < 1) {
    return { ok: false, error: 'Sessions sheet missing SessionId or Flare24h header' };
  }

  const ids = sheet.getRange(2, sessionIdCol, lastRow - 1, 1).getValues();
  const needle = String(sessionId);
  let updated = 0;

  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === needle) {
      sheet.getRange(i + 2, flareCol).setValue(normalizedStatus);
      updated++;
    }
  }

  if (updated === 0) {
    return { ok: false, error: 'SessionId not found' };
  }

  return { ok: true, updated: updated };
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
