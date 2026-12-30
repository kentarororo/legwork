// Legwork's logbook: a Google Sheet that collects the play logs of players who said OK in the game.
// Paste this into the sheet: Extensions > Apps Script. Then Deploy > New deployment > Web app,
// "Execute as: Me", "Who has access: Anyone". Legwork can only add rows; nobody can read the sheet
// through this address. Only the people you share the sheet with can.
var COLUMNS = ['when', 'player', 'character', 'class', 'race', 'faction', 'level', 'version', 'event', 'goal', 'step', 'result', 'seconds', 'details'];
var MAX_ROWS = 1000;      // in one parcel
var MAX_TOTAL = 200000;   // in the whole sheet: it stops there instead of filling up
var MAX_TEXT = 300;

function sheet_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var s = book.getSheetByName('Logs');
  if (!s) {
    s = book.insertSheet('Logs', 0);
    s.getRange(1, 1, 1, COLUMNS.length + 1).setValues([['received'].concat(COLUMNS)]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}

function cell_(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  var t = v === null || v === undefined ? '' : String(v).slice(0, MAX_TEXT);
  return /^[=+\-@\t\r]/.test(t) ? "'" + t : t; // text stays text: never a formula
}

function answer_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet() { return answer_({ ok: true, what: 'Legwork logbook' }); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse(e.postData.contents);
    if (body.legwork !== 1 || !Array.isArray(body.rows) || !body.rows.length || body.rows.length > MAX_ROWS) return answer_({ ok: false, why: 'not a Legwork parcel' });
    var now = new Date();
    var rows = body.rows.map(function (r) {
      return [now].concat(COLUMNS.map(function (c) { return c === 'when' ? new Date(Number(r.when) * 1000 || 0) : cell_(r[c]); }));
    });
    lock.waitLock(20000);
    var s = sheet_(), last = s.getLastRow();
    if (last + rows.length > MAX_TOTAL) return answer_({ ok: false, why: 'full' });
    s.getRange(last + 1, 1, rows.length, rows[0].length).setValues(rows);
    SpreadsheetApp.flush();
    return answer_({ ok: true, rows: rows.length });
  } catch (err) {
    return answer_({ ok: false, why: 'error' });
  } finally {
    lock.releaseLock();
  }
}
