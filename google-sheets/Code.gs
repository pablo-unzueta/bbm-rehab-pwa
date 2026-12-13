/**
 * Barbell Medicine Low Back Rehab (30-Min Express) — Google Sheets Webhook
 *
 * SETUP (2 minutes):
 * 1. Open Google Sheets -> create a new spreadsheet (or open your existing workbook).
 * 2. Menu: Extensions -> Apps Script.
 * 3. Delete any sample code, paste this entire file, and press Save.
 * 4. (Optional) Set SECRET_TOKEN below to match your PWA Settings token.
 * 5. Click Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 6. Authorize and copy the Web App URL into the PWA's Program -> Sync & Settings -> Google Sheets Sync.
 */

const SECRET_TOKEN = ''; // Optional shared secret (leave empty to allow any POST to your private URL)

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const data = JSON.parse(raw);

    if (SECRET_TOKEN && data.token !== SECRET_TOKEN) {
      return jsonOut({ ok: false, error: 'Invalid secret token' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (data.kind === 'session') {
      handleSession(ss, data.session, data.workoutRows || []);
    } else if (data.kind === 'gpp') {
      handleGpp(ss, data.gpp);
    } else if (data.kind === 'flare24h') {
      handleFlare24h(ss, data.sessionId, data.flare24h);
    } else if (data.kind === 'ping') {
      return jsonOut({ ok: true, message: 'Connected to ' + ss.getName() });
    } else {
      return jsonOut({ ok: false, error: 'Unknown payload kind: ' + data.kind });
    }

    return jsonOut({ ok: true });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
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

function handleSession(ss, s, workoutRows) {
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

  sessionSheet.appendRow([
    s.timestamp,
    s.sessionId,
    s.phase,
    s.week,
    s.day,
    s.durationMin,
    s.sessionRpe,
    s.sessionAu,
    s.postPain,
    s.functionOk,
    s.flare24h,
    s.notes || '',
  ]);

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

    const rows = workoutRows.map(function (r) {
      return [
        r.timestamp,
        r.sessionId,
        r.phase,
        r.week,
        r.day,
        r.exercise,
        r.loadType,
        r.setNum,
        r.weightLbs,
        r.reps,
        r.targetRpe,
        r.actualRpe,
        r.e1rm,
        r.tonnage,
        r.painFlag,
      ];
    });

    logSheet.getRange(logSheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  }
}

function handleGpp(ss, g) {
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

  gppSheet.appendRow([
    g.timestamp,
    g.entryId,
    g.phase,
    g.week,
    g.category,
    g.prescription,
    g.durationMin,
    g.totalReps,
    g.rpe,
    g.notes || '',
  ]);
}

function handleFlare24h(ss, sessionId, flareStatus) {
  const sheet = ss.getSheetByName('Sessions');
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const ids = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(sessionId)) {
      sheet.getRange(i + 2, 11).setValue(flareStatus);
      return;
    }
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
