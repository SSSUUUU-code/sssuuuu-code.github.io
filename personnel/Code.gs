/**
 * 南工處 人員行程管理 — Google Apps Script 共用後端
 * 搭配 GitHub Pages /personnel/ 網站使用。
 *
 * 填寫表（共用紀錄，正式來源）：
 *   試算表 ID: 13a9bXzNBUgaQvYLoUwfwIec7l6N_dj1czVV_qKABS-k
 *   分頁: 12/14-12/18 行程
 *   欄位: 姓名, 小組, 職位, 12/14(一)上午, 12/14(一)下午, 12/15(二)上午, 12/15(二)下午,
 *         12/16(三)上午, 12/16(三)下午, 12/17(四)上午, 12/17(四)下午,
 *         12/18(五)上午, 12/18(五)下午, 備註
 *   小組: 高一小組、高二小組、屏東小組、台南小組、綜合小組
 *
 * 部署方式（見 README.md）：把這個檔案貼到填寫表的
 * 擴充功能 > Apps Script，部署為網頁應用程式，執行身分「我」，
 * 存取權「所有人」，再把部署網址貼到網站主管專區的同步設定。
 */

var SPREADSHEET_ID = '13a9bXzNBUgaQvYLoUwfwIec7l6N_dj1czVV_qKABS-k';
var SHEET_NAME = '12/14-12/18 行程';
// 共用通行碼：請改成只有主管知道的一串字，並填到網站主管專區的同步設定。
// 這只是簡易通行碼，不是正式的身分驗證；不要把主管統計表分享給同仁。
var SHARED_TOKEN = '17be5ac447653b75fece1fe2';

var HEADERS = ['姓名', '小組', '職位', '12/14(一)上午', '12/14(一)下午', '12/15(二)上午', '12/15(二)下午',
  '12/16(三)上午', '12/16(三)下午', '12/17(四)上午', '12/17(四)下午',
  '12/18(五)上午', '12/18(五)下午',
  '12/14(一)備註', '12/15(二)備註', '12/16(三)備註', '12/17(四)備註', '12/18(五)備註', '本週備註'];
var KEYS = ['name', 'group', 'position', 'monAm', 'monPm', 'tueAm', 'tuePm', 'wedAm', 'wedPm',
  'thuAm', 'thuPm', 'friAm', 'friPm',
  'monNote', 'tueNote', 'wedNote', 'thuNote', 'friNote', 'note'];

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken(token) {
  // SHARED_TOKEN 留空或為預設值時，仍要求呼叫端帶上相同字串；
  // 正式使用前請先改掉 CHANGE_ME。
  return String(token || '') === String(SHARED_TOKEN);
}

function getSheet() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS);
  return sheet;
}

function listRows() {
  var sheet = getSheet();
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

function saveRows(rows) {
  var sheet = getSheet();
  var values = sheet.getDataRange().getValues();
  var indexByName = {};
  for (var i = 1; i < values.length; i++) {
    if (values[i][0]) indexByName[String(values[i][0])] = i + 1; // 1-based row
  }
  var updated = 0;
  rows.forEach(function (r) {
    if (!r || !r.name) return;
    var arr = KEYS.map(function (k) { return r[k] || ''; });
    if (indexByName[r.name]) {
      sheet.getRange(indexByName[r.name], 1, 1, arr.length).setValues([arr]);
    } else {
      sheet.appendRow(arr);
      indexByName[r.name] = sheet.getLastRow();
    }
    updated++;
  });
  return updated;
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (params.action !== 'list') return jsonOut({ ok: false, error: 'unknown action' });
    if (!checkToken(params.token)) return jsonOut({ ok: false, error: 'bad token' });
    return jsonOut({ ok: true, rows: listRows() });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);
    if (body.action === 'list') {
      if (!checkToken(body.token)) return jsonOut({ ok: false, error: 'bad token' });
      return jsonOut({ ok: true, rows: listRows() });
    }
    if (body.action !== 'save') return jsonOut({ ok: false, error: 'unknown action' });
    if (!checkToken(body.token)) return jsonOut({ ok: false, error: 'bad token' });
    if (!Array.isArray(body.rows)) return jsonOut({ ok: false, error: 'rows must be an array' });
    var updated = saveRows(body.rows);
    return jsonOut({ ok: true, updated: updated });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
