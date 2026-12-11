/**
 * 南工處 人員行程管理 — Google Apps Script 共用後端
 * 搭配 GitHub Pages /personnel/ 網站使用。
 *
 * 填寫表（共用紀錄，正式來源）：
 *   試算表 ID: 13a9bXzNBUgaQvYLoUwfwIec7l6N_dj1czVV_qKABS-k
 *   每週一個分頁，分頁名稱例如 "12/14-12/20 行程"（週一～週日）
 *   欄位: 姓名, 小組, 職位,
 *         週一上午, 週一下午, 週二上午, 週二下午, 週三上午, 週三下午,
 *         週四上午, 週四下午, 週五上午, 週五下午, 週六上午, 週六下午,
 *         週日上午, 週日下午,
 *         週一備註, 週二備註, 週三備註, 週四備註, 週五備註, 週六備註, 週日備註,
 *         本週備註
 *   小組: 高一小組、高二小組、屏東小組、台南小組、綜合小組
 *
 * 呼叫方式：list / save 都可帶 week 參數（該週週一日期，例如 2026-12-21），
 * 沒有 week 時預設為 2026-12-14 那週。
 * 刪除：save 的某一列帶 deleted: true，或整列狀態/備註全部空白時，
 * 會刪除試算表上該人員的那一列，而不是留一列空白。
 *
 * 部署方式（見 README.md）：把這個檔案貼到填寫表的
 * 擴充功能 > Apps Script，部署為網頁應用程式，執行身分「我」，
 * 存取權「所有人」，再把部署網址貼到網站主管專區的同步設定。
 */

var SPREADSHEET_ID = '13a9bXzNBUgaQvYLoUwfwIec7l6N_dj1czVV_qKABS-k';
// 共用通行碼：請改成只有主管知道的一串字，並填到網站主管專區的同步設定。
// 這只是簡易通行碼，不是正式的身分驗證；不要把主管統計表分享給同仁。
var SHARED_TOKEN = '17be5ac447653b75fece1fe2';

var DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
var WEEKDAY_CHARS = ['一', '二', '三', '四', '五', '六', '日'];
var KEYS = ['name', 'group', 'position',
  'monAm', 'monPm', 'tueAm', 'tuePm', 'wedAm', 'wedPm',
  'thuAm', 'thuPm', 'friAm', 'friPm', 'satAm', 'satPm', 'sunAm', 'sunPm',
  'monNote', 'tueNote', 'wedNote', 'thuNote', 'friNote', 'satNote', 'sunNote', 'note'];

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken(token) {
  return String(token || '') === String(SHARED_TOKEN);
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }

// week 參數是週一日期 "YYYY-MM-DD"；缺省或不合法時用 2026-12-14。
// 若給的不是週一，會往前推到該週的週一。
function parseWeek(week) {
  var d = null;
  if (week) {
    var p = String(week).split('-');
    if (p.length === 3) d = new Date(+p[0], +p[1] - 1, +p[2]);
  }
  if (!d || isNaN(d.getTime())) d = new Date(2026, 11, 14);
  var dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return d;
}
function weekMondayStr(week) {
  var d = parseWeek(week);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function sheetNameForWeek(week) {
  var d = parseWeek(week);
  var fri = new Date(d.getTime()); fri.setDate(fri.getDate() + 6);
  return (d.getMonth() + 1) + '/' + d.getDate() + '-' + (fri.getMonth() + 1) + '/' + fri.getDate() + ' 行程';
}
function headersForWeek(week) {
  var d = parseWeek(week);
  var h = ['姓名', '小組', '職位'];
  for (var i = 0; i < 7; i++) {
    var day = new Date(d.getTime()); day.setDate(day.getDate() + i);
    var label = (day.getMonth() + 1) + '/' + day.getDate() + '(' + WEEKDAY_CHARS[i] + ')';
    h.push(label + '上午', label + '下午');
  }
  for (var j = 0; j < 7; j++) {
    var day2 = new Date(d.getTime()); day2.setDate(day2.getDate() + j);
    h.push((day2.getMonth() + 1) + '/' + day2.getDate() + '(' + WEEKDAY_CHARS[j] + ')備註');
  }
  h.push('本週備註');
  return h;
}

function getSheet(week) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var name = sheetNameForWeek(week);
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) sheet.appendRow(headersForWeek(week));
  return sheet;
}

function listRows(week) {
  var sheet = getSheet(week);
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var v = values[i];
    if (!v[0]) continue;
    var row = {};
    for (var j = 0; j < KEYS.length; j++) row[KEYS[j]] = v[j] ? String(v[j]) : '';
    rows.push(row);
  }
  return rows;
}

function isRowEmpty(r) {
  for (var i = 0; i < KEYS.length; i++) {
    var k = KEYS[i];
    if (k === 'name' || k === 'group' || k === 'position') continue;
    if (r[k]) return false;
  }
  return true;
}

function saveRows(rows, week) {
  var sheet = getSheet(week);
  var values = sheet.getDataRange().getValues();
  var indexByName = {};
  for (var i = 1; i < values.length; i++) {
    if (values[i][0]) indexByName[String(values[i][0])] = i + 1; // 1-based row
  }
  var updated = 0;
  var toDelete = [];
  rows.forEach(function (r) {
    if (!r || !r.name) return;
    if (r.deleted === true || r.deleted === 'true' || isRowEmpty(r)) {
      if (indexByName[r.name]) toDelete.push(indexByName[r.name]);
      updated++;
      return;
    }
    var arr = KEYS.map(function (k) { return r[k] || ''; });
    if (indexByName[r.name]) {
      sheet.getRange(indexByName[r.name], 1, 1, arr.length).setValues([arr]);
    } else {
      sheet.appendRow(arr);
      indexByName[r.name] = sheet.getLastRow();
    }
    updated++;
  });
  toDelete.sort(function (a, b) { return b - a; });
  toDelete.forEach(function (rowNum) { sheet.deleteRow(rowNum); });
  return updated;
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (params.action !== 'list') return jsonOut({ ok: false, error: 'unknown action' });
    if (!checkToken(params.token)) return jsonOut({ ok: false, error: 'bad token' });
    var week = weekMondayStr(params.week);
    return jsonOut({ ok: true, week: week, sheet: sheetNameForWeek(week), rows: listRows(week) });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);
    var week = weekMondayStr(body.week);
    if (body.action === 'list') {
      if (!checkToken(body.token)) return jsonOut({ ok: false, error: 'bad token' });
      return jsonOut({ ok: true, week: week, sheet: sheetNameForWeek(week), rows: listRows(week) });
    }
    if (body.action !== 'save') return jsonOut({ ok: false, error: 'unknown action' });
    if (!checkToken(body.token)) return jsonOut({ ok: false, error: 'bad token' });
    if (!Array.isArray(body.rows)) return jsonOut({ ok: false, error: 'rows must be an array' });
    var updated = saveRows(body.rows, week);
    return jsonOut({ ok: true, week: week, sheet: sheetNameForWeek(week), updated: updated });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
