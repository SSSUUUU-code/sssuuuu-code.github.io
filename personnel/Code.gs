/**
 * 南工處 人員行程管理 — Google Apps Script 共用後端
 * 搭配 GitHub Pages /personnel/ 網站使用。
 *
 * 填寫表（共用紀錄，正式來源）：
 *   試算表 ID: 13a9bXzNBUgaQvYLoUwfwIec7l6N_dj1czVV_qKABS-k
 *   每週一個分頁，分頁名稱帶年份，例如 "2026/12/14-12/18 行程"；跨年度週次兩端都寫年份，
 *   例如週一 2026-12-28 那週是 "2026/12/28-2027/1/1 行程"（週一～週五，週六週日不排班）。
 *   舊版無年份分頁（如 "12/14-12/18 行程"）第一次被讀寫時會自動改名為新格式，資料不遺失。
 *   欄位: 姓名, 小組, 職位,
 *         週一上午, 週一下午, 週二上午, 週二下午, 週三上午, 週三下午,
 *         週四上午, 週四下午, 週五上午, 週五下午,
 *         週一地點, 週一事由, 週二地點, 週二事由, 週三地點, 週三事由,
 *         週四地點, 週四事由, 週五地點, 週五事由,
 *         本週備註（共 24 欄；每日備註分地點與事由兩欄）
 *   小組: 高一小組、高二小組、屏東小組、台南小組、綜合小組
 *
 * 呼叫方式：list / save 都可帶 week 參數（該週週一日期，例如 2026-12-21），
 * 沒有 week 時預設為 2026-12-14 那週。
 * 刪除：save 的某一列帶 deleted: true 時，
 * 會刪除試算表上該人員的那一列。整列空白只會寫入空白、不刪除（防舊版網站誤刪）。
 *
 * 共用名冊（所有人同步）：
 *   試算表裡的「名冊」分頁（姓名, 小組, 職位, 狀態, 密碼雜湊；狀態=在職/停用）是
 *   名冊的正式來源。action=roster（帶 token）回傳全部名冊，但絕不回傳密碼雜湊，
 *   只會附 hasPassword（是否已設定密碼）；
 *   action=rosterSave（帶 token、rows:[{name, group, position, status, deleted, passwordHash, keepPasswordFrom}]）
 *   按姓名新增/更新/停用，deleted:true 時刪除該人名冊列，並同時刪除
 *   所有以「 行程」結尾的週分頁上該人的列，讓刪除在全站同步生效，
 *   不會被其他瀏覽器殘留的本機名冊再同步回來。
 *   passwordHash 是網站端先算好的 SHA-256('personnel:' + 姓名 + ':' + 密碼)，
 *   明文密碼絕不會傳到後端；rosterSave 沒有收到 passwordHash 時保留原雜湊，
 *   改名時可用 keepPasswordFrom（舊姓名），新姓名的密碼會重設為預設 12345
 *   （雜湊公式綁姓名，不能直接沿用舊雜湊）。
 *
 * 每人登入密碼（與主管密碼分開）：
 *   每個人進網站填寫要先選自己的名字、輸入自己的密碼，後端用
 *   action=verifyPerson（帶 name、password）比對名冊分頁的密碼雜湊；
 *   雜湊公式是 SHA-256('personnel:' + 姓名 + ':' + 密碼)，預設密碼是 12345。
 *   沒有設定雜湊的人一律拒絕（'no password set'），請主管先設定密碼。
 *   登入成功發一組個人 session token（CacheService，最長 6 小時），
 *   action=verifyPersonToken（帶 token）檢查；action=changePersonPassword
 *   （帶 token、oldPassword、newPassword）讓本人更換密碼，新密碼至少 4 碼。
 *   若登入用的是預設密碼 12345，verifyPerson 會回傳 mustChange:true，
 *   提醒本人第一次登入後更改密碼。
 *
 * 主管密碼（後端驗證，非本機 PIN）：
 *   action=verify（帶 password）會把密碼做 SHA-256('personnel-admin:' + password)，
 *   與 Script Properties 裡 ADMIN_PASSWORD_HASH 的值比對。比對成功時發一組
 *   session token（存在 CacheService，見下方說明），回傳 {ok:true, token}；
 *   action=verifyToken（帶 token）只檢查該 token 是否還有效。
 *   ADMIN_PASSWORD_HASH 沒有設定時一律拒絕（fail closed），不會退回本機 PIN。
 *   密碼與雜湊值都不寫在這個檔案裡（repo 是公開的）；雜湊值只存在
 *   Script Properties，由主管透過 Apps Script 編輯器設定。
 *   注意：CacheService 單次 put 最長 21600 秒（6 小時），所以 session 實際
 *   有效期最長 6 小時，關閉瀏覽器分頁時網站端也會清除 token，須重新登入。
 *
 * 部署方式（見 README.md）：把這個檔案貼到填寫表的
 * 擴充功能 > Apps Script，部署為網頁應用程式，執行身分「我」，
 * 存取權「所有人」，再把部署網址貼到網站主管專區的同步設定。
 */

var SPREADSHEET_ID = '13a9bXzNBUgaQvYLoUwfwIec7l6N_dj1czVV_qKABS-k';
// 共用通行碼：請改成只有主管知道的一串字，並填到網站主管專區的同步設定。
// 這只是簡易通行碼，不是正式的身分驗證；不要把主管統計表分享給同仁。
var SHARED_TOKEN = '17be5ac447653b75fece1fe2';

var DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri'];
var WEEKDAY_CHARS = ['一', '二', '三', '四', '五', '六', '日'];
var KEYS = ['name', 'group', 'position',
  'monAm', 'monPm', 'tueAm', 'tuePm', 'wedAm', 'wedPm',
  'thuAm', 'thuPm', 'friAm', 'friPm',
  'monLocation', 'monReason', 'tueLocation', 'tueReason', 'wedLocation', 'wedReason',
  'thuLocation', 'thuReason', 'friLocation', 'friReason', 'note'];

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken(token) {
  return String(token || '') === String(SHARED_TOKEN);
}

// ---------- 主管密碼（後端驗證） ----------
// 雜湊值存在 Script Properties 的 ADMIN_PASSWORD_HASH，不寫在這個檔案。
// 未設定時一律拒絕（fail closed），絕不退回本機 PIN。
var ADMIN_HASH_KEY = 'ADMIN_PASSWORD_HASH';
var ADMIN_SESSION_PREFIX = 'admin-session-';
var ADMIN_SESSION_TTL_SECONDS = 21600; // CacheService 單次上限 6 小時，見檔案上方說明
function sha256Hex(str) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var v = bytes[i] & 0xFF;
    hex += (v < 16 ? '0' : '') + v.toString(16);
  }
  return hex;
}
function verifyAdminPassword(password) {
  try {
    var stored = PropertiesService.getScriptProperties().getProperty(ADMIN_HASH_KEY);
    if (!stored) return false;
    if (!password) return false;
    return sha256Hex('personnel-admin:' + String(password)) === String(stored);
  } catch (err) {
    return false;
  }
}
function issueAdminSession() {
  var token = Utilities.getUuid();
  try {
    CacheService.getScriptCache().put(ADMIN_SESSION_PREFIX + token, '1', ADMIN_SESSION_TTL_SECONDS);
  } catch (err) {
    return null;
  }
  return token;
}
function verifyAdminToken(token) {
  if (!token) return false;
  try {
    return CacheService.getScriptCache().get(ADMIN_SESSION_PREFIX + String(token)) !== null;
  } catch (err) {
    return false;
  }
}

// ---------- 每人登入密碼（與主管密碼分開） ----------
// 雜湊公式：SHA-256('personnel:' + 姓名 + ':' + 密碼)，存在名冊分頁第 5 欄。
// 預設密碼是 12345。action=roster 絕不回傳雜湊，只回傳 hasPassword。
var PERSON_SESSION_PREFIX = 'person-session-';
var PERSON_SESSION_TTL_SECONDS = 21600; // CacheService 單次上限 6 小時
var DEFAULT_PERSON_PASSWORD = '12345';
function personHash(name, password) {
  return sha256Hex('personnel:' + String(name) + ':' + String(password));
}
function getPersonHash(name) {
  var sheet = getRosterSheet();
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] && String(values[i][0]) === String(name)) return values[i][4] ? String(values[i][4]) : '';
  }
  return null; // 名冊裡沒有這個人
}
function setPersonHash(name, hash) {
  var sheet = getRosterSheet();
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] && String(values[i][0]) === String(name)) {
      sheet.getRange(i + 1, 5).setValue(hash);
      return true;
    }
  }
  return false;
}
// 回傳 {ok, error, defaultPassword}；defaultPassword 表示現在用的就是預設密碼 12345。
function verifyPersonPassword(name, password) {
  var stored = getPersonHash(name);
  if (stored === null) return { ok: false, error: 'no such person', defaultPassword: false };
  if (!stored) return { ok: false, error: 'no password set', defaultPassword: false };
  if (!password) return { ok: false, error: 'bad password', defaultPassword: false };
  var ok = personHash(name, password) === stored;
  return { ok: ok, error: ok ? '' : 'bad password', defaultPassword: ok && stored === personHash(name, DEFAULT_PERSON_PASSWORD) };
}
function issuePersonSession(name) {
  var token = Utilities.getUuid();
  try {
    CacheService.getScriptCache().put(PERSON_SESSION_PREFIX + token, String(name), PERSON_SESSION_TTL_SECONDS);
  } catch (err) {
    return null;
  }
  return token;
}
function verifyPersonToken(token) {
  if (!token) return null;
  try {
    return CacheService.getScriptCache().get(PERSON_SESSION_PREFIX + String(token));
  } catch (err) {
    return null;
  }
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
  var end = new Date(d.getTime()); end.setDate(end.getDate() + 4); // 週五
  var start = d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
  // 跨年度週次兩端都寫年份，避免與其他年份同月同日的週次撞名。
  var endLabel = (end.getFullYear() === d.getFullYear() ? '' : end.getFullYear() + '/') + (end.getMonth() + 1) + '/' + end.getDate();
  return start + '-' + endLabel + ' 行程';
}
// 舊版分頁名稱（無年份），僅供遷移時尋找舊分頁。
function legacySheetNameForWeek(week) {
  var d = parseWeek(week);
  var end = new Date(d.getTime()); end.setDate(end.getDate() + 4);
  return (d.getMonth() + 1) + '/' + d.getDate() + '-' + (end.getMonth() + 1) + '/' + end.getDate() + ' 行程';
}
function headersForWeek(week) {
  var d = parseWeek(week);
  var h = ['姓名', '小組', '職位'];
  for (var i = 0; i < 5; i++) {
    var day = new Date(d.getTime()); day.setDate(day.getDate() + i);
    var label = (day.getMonth() + 1) + '/' + day.getDate() + '(' + WEEKDAY_CHARS[i] + ')';
    h.push(label + '上午', label + '下午');
  }
  for (var j = 0; j < 5; j++) {
    var day2 = new Date(d.getTime()); day2.setDate(day2.getDate() + j);
    var label2 = (day2.getMonth() + 1) + '/' + day2.getDate() + '(' + WEEKDAY_CHARS[j] + ')';
    h.push(label2 + '地點', label2 + '事由');
  }
  h.push('本週備註');
  return h;
}

function getSheet(week) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var name = sheetNameForWeek(week);
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    // 遷移：新格式分頁不存在但舊格式（無年份）分頁存在時，直接改名沿用，
    // 既有行程資料完整保留；改名後主管統計表 IMPORTRANGE 需指向新名稱。
    var legacy = ss.getSheetByName(legacySheetNameForWeek(week));
    if (legacy) { legacy.setName(name); sheet = legacy; }
  }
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
  // 同時多人儲存時排隊執行，避免 appendRow/刪列互相干擾造成遺失。
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return saveRowsLocked(rows, week); } finally { lock.releaseLock(); }
}
function saveRowsLocked(rows, week) {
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
    if (r.deleted === true || r.deleted === 'true') // 空白列不再當刪除：舊版網站送全名冊時，空白列會誤刪別人已填的資料；清除請明確帶 deleted:true {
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

// ---------- 共用名冊（「名冊」分頁是正式來源，所有人同步） ----------
var ROSTER_SHEET_NAME = '名冊';
var ROSTER_HEADERS = ['姓名', '小組', '職位', '狀態', '密碼雜湊'];
function getRosterSheet() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(ROSTER_SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(ROSTER_SHEET_NAME);
  if (sheet.getLastRow() === 0) sheet.appendRow(ROSTER_HEADERS);
  return sheet;
}
function listRoster() {
  var sheet = getRosterSheet();
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var v = values[i];
    if (!v[0]) continue;
    rows.push({ name: String(v[0]), group: v[1] ? String(v[1]) : '', position: v[2] ? String(v[2]) : '', status: v[3] ? String(v[3]) : '在職', hasPassword: !!(v[4]) });
  }
  return rows;
}
// 刪除某人在所有週分頁（名稱以「 行程」結尾）的列，避免被其他瀏覽器殘留資料拉回。
function deletePersonFromAllWeekSheets(name) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheets = ss.getSheets();
  sheets.forEach(function (sheet) {
    var title = sheet.getName();
    if (title === ROSTER_SHEET_NAME) return;
    if (title.slice(-3) !== ' 行程') return;
    var values = sheet.getDataRange().getValues();
    var toDelete = [];
    for (var i = 1; i < values.length; i++) {
      if (values[i][0] && String(values[i][0]) === String(name)) toDelete.push(i + 1);
    }
    toDelete.sort(function (a, b) { return b - a; });
    toDelete.forEach(function (rowNum) { sheet.deleteRow(rowNum); });
  });
}
function saveRoster(rows) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return saveRosterLocked(rows); } finally { lock.releaseLock(); }
}
function saveRosterLocked(rows) {
  var sheet = getRosterSheet();
  var values = sheet.getDataRange().getValues();
  var indexByName = {};
  var hashByName = {};
  for (var i = 1; i < values.length; i++) {
    if (values[i][0]) { indexByName[String(values[i][0])] = i + 1; hashByName[String(values[i][0])] = values[i][4] ? String(values[i][4]) : ''; } // 1-based row
  }
  var updated = 0;
  var toDelete = [];
  rows.forEach(function (r) {
    if (!r || !r.name) return;
    var status = r.status === '停用' ? '停用' : '在職';
    if (r.deleted === true || r.deleted === 'true') {
      if (indexByName[r.name]) toDelete.push(indexByName[r.name]);
      deletePersonFromAllWeekSheets(r.name);
      updated++;
      return;
    }
    // 密碼雜湊：有送新的就用新的，沒送就保留原本的（不會被清空）。
    // 改名時雜湊不能直接沿用（雜湊公式綁姓名），所以 keepPasswordFrom（舊姓名）
    // 會把新姓名的密碼重設為預設密碼 12345，請提醒該人重新登入後更改密碼。
    var hash = r.passwordHash ? String(r.passwordHash) : (hashByName[r.name] || '');
    if (!r.passwordHash && r.keepPasswordFrom) hash = personHash(r.name, DEFAULT_PERSON_PASSWORD);
    var arr = [r.name, r.group || '', r.position || '', status, hash];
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
    if (params.action === 'roster') {
      if (!checkToken(params.token)) return jsonOut({ ok: false, error: 'bad token' });
      return jsonOut({ ok: true, roster: listRoster() });
    }
    if (params.action === 'verifyPerson') {
      var vp = verifyPersonPassword(params.name, params.password);
      if (!vp.ok) return jsonOut({ ok: false, error: vp.error });
      var pToken = issuePersonSession(params.name);
      if (!pToken) return jsonOut({ ok: false, error: 'session failed' });
      return jsonOut({ ok: true, token: pToken, name: params.name, mustChange: !!vp.defaultPassword });
    }
    if (params.action === 'verifyPersonToken') {
      var ptName = verifyPersonToken(params.token);
      if (!ptName) return jsonOut({ ok: false, error: 'bad token' });
      return jsonOut({ ok: true, name: ptName });
    }
    if (params.action === 'verify') {
      if (!verifyAdminPassword(params.password)) return jsonOut({ ok: false, error: 'bad password' });
      var token = issueAdminSession();
      if (!token) return jsonOut({ ok: false, error: 'session failed' });
      return jsonOut({ ok: true, token: token });
    }
    if (params.action === 'verifyToken') {
      if (!verifyAdminToken(params.token)) return jsonOut({ ok: false, error: 'bad token' });
      return jsonOut({ ok: true });
    }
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
    if (body.action === 'verify') {
      if (!verifyAdminPassword(body.password)) return jsonOut({ ok: false, error: 'bad password' });
      var vToken = issueAdminSession();
      if (!vToken) return jsonOut({ ok: false, error: 'session failed' });
      return jsonOut({ ok: true, token: vToken });
    }
    if (body.action === 'verifyToken') {
      if (!verifyAdminToken(body.token)) return jsonOut({ ok: false, error: 'bad token' });
      return jsonOut({ ok: true });
    }
    if (body.action === 'verifyPerson') {
      var vp2 = verifyPersonPassword(body.name, body.password);
      if (!vp2.ok) return jsonOut({ ok: false, error: vp2.error });
      var pToken2 = issuePersonSession(body.name);
      if (!pToken2) return jsonOut({ ok: false, error: 'session failed' });
      return jsonOut({ ok: true, token: pToken2, name: body.name, mustChange: !!vp2.defaultPassword });
    }
    if (body.action === 'verifyPersonToken') {
      var ptName2 = verifyPersonToken(body.token);
      if (!ptName2) return jsonOut({ ok: false, error: 'bad token' });
      return jsonOut({ ok: true, name: ptName2 });
    }
    if (body.action === 'changePersonPassword') {
      var cpName = verifyPersonToken(body.token);
      if (!cpName) return jsonOut({ ok: false, error: 'bad token' });
      if (!body.newPassword || String(body.newPassword).length < 4) return jsonOut({ ok: false, error: 'password too short' });
      var cp = verifyPersonPassword(cpName, body.oldPassword);
      if (!cp.ok) return jsonOut({ ok: false, error: 'bad password' });
      if (!setPersonHash(cpName, personHash(cpName, body.newPassword))) return jsonOut({ ok: false, error: 'save failed' });
      return jsonOut({ ok: true });
    }
    if (body.action === 'roster') {
      if (!checkToken(body.token)) return jsonOut({ ok: false, error: 'bad token' });
      return jsonOut({ ok: true, roster: listRoster() });
    }
    if (body.action === 'rosterSave') {
      if (!checkToken(body.token)) return jsonOut({ ok: false, error: 'bad token' });
      if (!Array.isArray(body.rows)) return jsonOut({ ok: false, error: 'rows must be an array' });
      var rUpdated = saveRoster(body.rows);
      return jsonOut({ ok: true, updated: rUpdated });
    }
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
