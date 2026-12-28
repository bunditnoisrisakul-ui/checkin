/**
 * Api.gs — ทางเข้าเดียวของหน้า LIFF (doPost) + ตรวจตัวตน + rate limit
 *
 * คำขอ:  { action, idToken, requestId, ua, data }
 * คำตอบ: { ok:true, data } หรือ { ok:false, code, message, next, data }
 *
 * ระบบนี้ไม่ใช้ webhook ของ LINE เลย (ไม่ต้องตั้ง Webhook URL ใน LINE Developers)
 */

// สร้างตอนเรียกใช้ (ไม่สร้างตอนโหลดไฟล์) เพราะ Apps Script โหลดไฟล์ตามลำดับ
// ฟังก์ชันในไฟล์ที่โหลดทีหลังจะยังไม่มีตัวตนตอนไฟล์นี้ถูกโหลด
function routes_() {
  return {
  'bind': apiBind_,
  'status': apiStatus_,
  'checkin': apiCheckin_,
  'history': apiHistory_,
  'balance': apiBalance_,
  'leave.preview': apiLeavePreview_,
  'leave.create': apiLeaveCreate_,
  'leave.cancel': apiLeaveCancel_,
  'adjust.create': apiAdjustCreate_,
  'approve.get': apiApproveGet_,
  'approve.file': apiApproveFile_,
  'approve.decide': apiApproveDecide_,
  'team.today': apiTeamToday_
  };
}

var RATE_PER_MIN = 30;

function doPost(e) {
  var ref = newRef_(), action = '', empCode = '', out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    action = String(body.action || '');
    var handler = Object.prototype.hasOwnProperty.call(routes_(), action) ? routes_()[action] : null;
    if (!handler) throw new AppError('BAD_ACTION', 'ไม่รู้จักคำสั่งนี้');
    _useCache = action !== 'bind'; // ผูกบัญชีต้องเห็นรหัสเชิญล่าสุดเสมอ
    var sub = verifyIdToken_(body.idToken);
    rateLimit_(sub);
    var ctx = { sub: sub, ref: ref, requestId: String(body.requestId || ''), ua: String(body.ua || '').slice(0, 300) };
    if (action !== 'bind') {
      ctx.emp = requireEmp_(sub);
      empCode = ctx.emp.emp_code;
      if (body.lang === 'my' || body.lang === 'th') setProp_('LANG_' + empCode, body.lang); // ส่งมาเฉพาะตอนเปลี่ยนภาษา
    }
    out = { ok: true, data: handler(body.data || {}, ctx) };
  } catch (err) {
    if (err && err.isApp) {
      out = { ok: false, code: err.code, message: err.message, next: err.next, data: err.data };
    } else {
      logError_(ref, action, empCode, err);
      out = { ok: false, code: 'SERVER', message: 'ระบบขัดข้อง ลองใหม่อีกครั้ง (รหัสอ้างอิง ' + ref + ')' };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** เปิด URL ของ Web app ในเบราว์เซอร์เพื่อเช็กว่า deploy แล้ว */
function doGet() {
  return ContentService.createTextOutput('ระบบเข้างาน: ทำงานปกติ');
}

/** วัดความเร็วเปิดหน้าลงเวลา: กด Run ในหน้า Apps Script แล้วดู Execution log (ไม่บันทึกอะไร) */
function speedTest() {
  var emp = getEmployees_().filter(function (e) { return e.status === 'active'; })[0];
  if (!emp) return console.log('ยังไม่มีพนักงาน');
  var run = function (label, cache) {
    _useCache = cache; clearMemo_();
    var t = Date.now();
    getEmployees_(); var a = Date.now();
    getSettings_(); getShifts_(); getHolidays_(); var b = Date.now();
    readLog_(LOG_TAIL_ROWS); var c = Date.now();
    apiStatus_({}, { emp: emp });
    console.log(label + ': พนักงาน ' + (a - t) + ' + ตั้งค่า ' + (b - a) + ' + เวลาเข้าออก ' + (c - b) + ' + สรุปหน้า ' + (Date.now() - c) + ' ms');
  };
  run('อ่านสด', false); run('เติมแคช', true); run('ใช้แคช', true); run('ใช้แคช', true);
}

/* ---------- ตัวตน ---------- */

/**
 * ตรวจ ID token กับ LINE แล้วคืน userId (sub)
 * แคชผลไว้ตามอายุ token (สูงสุด 10 นาที) เพื่อไม่ต้องเรียก LINE ทุกครั้ง
 */
function verifyIdToken_(token) {
  if (!token) throw new AppError('TOKEN_EXPIRED', 'กรุณาเปิดหน้าใหม่อีกครั้ง');
  var cache = CacheService.getScriptCache();
  var key = 'tok_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)).slice(0, 40);
  var hit = cache.get(key);
  if (hit) return hit;

  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post',
    payload: { id_token: token, client_id: requireProp_('LINE_LOGIN_CHANNEL_ID') },
    muteHttpExceptions: true
  });
  var body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) { /* ignore */ }
  if (res.getResponseCode() !== 200 || !body.sub) {
    if (/expired/i.test(body.error_description || '')) {
      throw new AppError('TOKEN_EXPIRED', 'หน้านี้เปิดค้างนานเกินไป กำลังโหลดใหม่…');
    }
    throw new AppError('AUTH', 'ยืนยันตัวตนกับ LINE ไม่สำเร็จ กรุณาเปิดหน้าใหม่');
  }
  var ttl = Math.min(600, Math.floor(body.exp - Date.now() / 1000) - 30);
  if (ttl > 30) cache.put(key, body.sub, ttl);
  return body.sub;
}

function rateLimit_(sub) {
  var cache = CacheService.getScriptCache();
  var key = 'rl_' + sub + '_' + Math.floor(Date.now() / 60000);
  var n = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(n), 120);
  if (n > RATE_PER_MIN) throw new AppError('RATE_LIMIT', 'กดถี่เกินไป รอสักครู่แล้วลองใหม่');
}

function findEmpByLine_(sub) {
  return getEmployees_().filter(function (e) { return e.line_user_id === sub; })[0] || null;
}

function requireEmp_(sub) {
  var emp = findEmpByLine_(sub);
  if (!emp && _useCache) { forgetRows_('Employees'); delete _memo.employees; emp = findEmpByLine_(sub); } // เผื่อเพิ่งผูกบัญชี
  if (!emp) throw new AppError('NOT_BOUND', 'ยังไม่ได้ผูกบัญชีพนักงาน', 'bind');
  if (emp.status !== 'active') throw new AppError('INACTIVE', 'บัญชีนี้ปิดการใช้งานแล้ว ติดต่อร้าน');
  return emp;
}

function requireApprover_(emp) {
  if (emp.role !== 'approver') throw new AppError('FORBIDDEN', 'หน้านี้สำหรับผู้อนุมัติเท่านั้น');
}

/* ---------- ผูกบัญชี ---------- */

function apiBind_(data, ctx) {
  var failKey = 'bindfail_' + ctx.sub;
  var cache = CacheService.getScriptCache();
  if (Number(cache.get(failKey) || 0) >= 5) {
    throw new AppError('RATE_LIMIT', 'กรอกผิดหลายครั้ง รอ 1 ชั่วโมงแล้วลองใหม่ หรือขอรหัสเชิญใหม่จากร้าน');
  }
  var fail = function (msg) {
    cache.put(failKey, String(Number(cache.get(failKey) || 0) + 1), 3600);
    throw new AppError('BIND_FAILED', msg);
  };
  if (data.consent !== true) throw new AppError('NEED_CONSENT', 'ต้องกดยอมรับการเก็บข้อมูลก่อน');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new AppError('BUSY', 'ระบบกำลังยุ่ง ลองใหม่อีกครั้ง');
  try {
    var already = findEmpByLine_(ctx.sub);
    if (already) {
      if (already.status !== 'active') throw new AppError('INACTIVE', 'บัญชีนี้ปิดการใช้งานแล้ว ติดต่อร้าน');
      return { name: already.name, nickname: already.nickname, role: already.role, already: true };
    }
    var code = String(data.emp_code || '').trim().toUpperCase();
    var invite = String(data.invite_code || '').replace(/\D/g, '');
    var emp = getEmployees_().filter(function (e) { return e.emp_code.toUpperCase() === code; })[0];
    if (!emp || !invite || emp.invite_code !== invite) fail('รหัสพนักงานหรือรหัสเชิญไม่ถูกต้อง');
    if (emp.status !== 'active') fail('รหัสพนักงานนี้ปิดการใช้งานแล้ว');
    if (emp.line_user_id) fail('รหัสพนักงานนี้ผูกกับ LINE อื่นแล้ว ติดต่อร้านเพื่อรีเซ็ต');
    var exp = parseTs_(emp.invite_expires);
    if (!exp || exp < new Date()) fail('รหัสเชิญหมดอายุแล้ว ขอรหัสใหม่จากร้าน');

    var now = tsStr_(new Date());
    updateRow_('Employees', emp._row, {
      line_user_id: ctx.sub, bound_at: now, consent_at: now, invite_code: '', invite_expires: ''
    });
    clearMemo_();
    cache.remove(failKey);
    try { linkRichMenuForRole_(ctx.sub, emp.role); } catch (e) { logError_(ctx.ref, 'bind.richmenu', emp.emp_code, e); }
    notifyApprovers_('✅ ' + displayName_(emp) + '\nเข้าใช้ระบบเข้างานได้แล้ว\n\nถ้าเจ้าตัวไม่ได้ทำเอง ให้รีบแจ้งคนดูแลระบบ', 'normal');
    return { name: emp.name, nickname: emp.nickname, role: emp.role };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- ทั่วไป ---------- */

function newRef_() {
  return 'R' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'MMddHHmm') + '-' +
         Utilities.getUuid().slice(0, 4).toUpperCase();
}

function newId_(prefix) {
  return prefix + '-' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyMMdd') + '-' +
         Utilities.getUuid().replace(/-/g, '').slice(0, 5).toUpperCase();
}

function logError_(ref, action, empCode, err) {
  try {
    appendRow_('Errors', {
      ts: tsStr_(new Date()), ref: ref, action: action, emp_code: empCode,
      message: String(err && err.message || err).slice(0, 500),
      stack: String(err && err.stack || '').slice(0, 1500)
    });
  } catch (e) { console.error(err); }
}

/** การกระทำที่ต้องเขียนข้อมูล ห่อด้วย lock เดียวกัน */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new AppError('BUSY', 'มีคนกดพร้อมกันหลายคน ลองใหม่อีกครั้ง');
  try {
    var out = fn();
    SpreadsheetApp.flush(); // เขียนลงชีตให้เสร็จก่อนปล่อยคิวให้คนถัดไป
    return out;
  } finally { lock.releaseLock(); }
}
