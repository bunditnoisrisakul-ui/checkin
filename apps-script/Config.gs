/**
 * Config.gs — โครงแท็บ อ่าน/เขียนชีต และอ่านค่าตั้งค่า
 * ทุกแท็บเก็บค่าเป็นข้อความ (Plain text) เพื่อไม่ให้ชีตแปลงวันที่เป็น พ.ศ. หรือตัดเลข 0 หน้าเบอร์โทร
 */

var HEADERS = {
  Settings: ['key', 'value', 'description'],
  Employees: ['emp_code', 'name', 'nickname', 'phone', 'shift_id', 'day_off', 'role', 'status', 'start_date', 'end_date',
              'invite_code', 'invite_expires', 'line_user_id', 'bound_at', 'consent_at'],
  Shifts: ['shift_id', 'name', 'start', 'end', 'crosses_midnight', 'work_days', 'break_min', 'half_at'],
  Holidays: ['date', 'name', 'shop_closed'],
  LeaveTypes: ['leave_type', 'name_th', 'quota_days_per_year', 'advance_days', 'backdate_days',
               'require_file_over_days', 'allow_half_day', 'active'],
  LeaveQuota: ['year', 'emp_code', 'leave_type', 'quota_days', 'note'],
  Log: ['event_id', 'request_id', 'emp_code', 'line_user_id', 'type', 'server_ts', 'client_ts',
        'work_date', 'shift_id', 'lat', 'lng', 'accuracy_m', 'distance_m', 'qr_status',
        'gps_status', 'result', 'flags', 'user_agent'],
  Leaves: ['leave_id', 'emp_code', 'leave_type', 'start_date', 'end_date', 'half', 'days',
           'days_by_year', 'reason', 'file_id', 'status', 'requested_at', 'decided_at',
           'decided_by', 'decision_note'],
  Adjustments: ['adj_id', 'emp_code', 'work_date', 'action', 'time', 'reason', 'requested_by',
                'status', 'approved_by', 'created_at', 'decided_at', 'decision_note'],
  Errors: ['ts', 'ref', 'action', 'emp_code', 'message', 'stack']
};

/** [key, ค่าเริ่มต้น, คำอธิบาย] */
var DEFAULT_SETTINGS = [
  ['shop_name', 'ร้านบัณฑิตน้อย', 'ชื่อร้านที่แสดงในหน้าเข้างานและข้อความ'],
  ['system_start_date', '', 'วันแรกที่เริ่มใช้ระบบ เช่น 2027-01-01 (ก่อนหน้านั้นไม่นับว่าขาด)'],
  ['site_lat', '', 'ละติจูดของร้าน (คัดลอกจาก Google Maps ตัวเลขแรก เช่น 18.79)'],
  ['site_lng', '', 'ลองจิจูดของร้าน (ตัวเลขที่สอง เช่น 98.98)'],
  ['site_radius_m', '100', 'รัศมีรอบร้านที่นับว่าอยู่ที่ร้าน (เมตร, 30–2000)'],
  ['max_accuracy_m', '100', 'GPS คลาดเคลื่อนเกินกี่เมตรให้ถือว่าไม่แม่น'],
  ['qr_mode', 'off', 'off = ใช้ GPS อย่างเดียว (ไม่ต้องสแกน), static = ต้องสแกน QR ที่ติดไว้ที่ร้านด้วย'],
  ['qr_fail_mode', 'flag', 'GPS ผ่านแต่ไม่ได้สแกน QR: flag = บันทึกแต่ติดธง, block = ไม่ให้บันทึก'],
  ['outside_mode', 'block', 'ใช้เมื่อ qr_mode = off: อยู่นอกรัศมี/GPS ไม่แม่น/ไม่อนุญาตตำแหน่ง → block = ไม่ให้บันทึก, flag = บันทึกแต่ติดธง, off = ไม่ตรวจ'],
  ['late_grace_min', '0', 'เข้าช้ากว่าเวลาเริ่มกะเกินกี่นาทีจึงนับว่าสาย (0 = เลยเวลาเริ่มกะ 1 นาทีก็นับสาย)'],
  ['leave_note', 'วันลาทุกประเภทไม่ได้รับค่าจ้าง', 'ข้อความที่แสดงในหน้าลางาน (เว้นว่าง = ไม่แสดง)'],
  ['checkin_window_min', '120', 'เข้างานก่อนเริ่มกะได้กี่นาที'],
  ['break_short_min', '20', 'พักสั้นกว่านี้ (นาที) ติดธง "พักสั้นผิดปกติ" ใช้ดักคนที่ออกไปก่อนแล้วค่อยมากดพัก (0 = ไม่ตรวจ)'],
  ['break_in_radius_m', '60', 'รัศมีตอนกด "กลับจากพักเที่ยง" (เมตร) แคบกว่ารัศมีปกติ เพื่อกันกดจากร้านข้าวใกล้ ๆ'],
  ['break_grace_min', '0', 'พักเที่ยงเกินเวลาพักของกะได้อีกกี่นาทีก่อนนับว่าพักเกิน'],
  ['require_break_punch', 'TRUE', 'ต้องลงเวลาออกไปพักเที่ยง/กลับจากพักเที่ยง ถ้าไม่ลงจะติดธง "ไม่ได้ลงเวลาพัก" (TRUE/FALSE)'],
  ['min_work_min', '30', 'กดออกงานเร็วกว่านี้หลังเข้างาน ระบบจะถามยืนยันก่อน (นาที)'],
  ['checkout_pair_max_hr', '16', 'ขาออกจับคู่กับขาเข้าได้ภายในกี่ชั่วโมง'],
  ['ot_min_after_shift', '30', 'อยู่หลังเลิกกะเกินกี่นาทีจึงนับ OT'],
  ['remind_missing_in', 'TRUE', 'เตือนคนที่ยังไม่เข้างานหลังเริ่มกะ 15 นาที (TRUE/FALSE)'],
  ['remind_missing_out_min', '30', 'เตือนลืมกดออกงานหลังเลิกกะกี่นาที (0 = ไม่เตือน)'],
  ['daily_summary_time', '09:00', 'เวลาส่งสรุป "เข้างานวันนี้" ให้ผู้อนุมัติทาง LINE เช่น 09:00 (เว้นว่าง = ไม่ส่ง)'],
  ['adjust_backdate_days', '7', 'ขอแก้เวลาย้อนหลังได้กี่วัน'],
  ['request_remind_hr', '24', 'คำขอค้างกี่ชั่วโมงแล้วเตือนผู้อนุมัติซ้ำ'],
  ['push_quota', '300', 'จำนวนข้อความ push ต่อเดือนของแพ็กเกจ LINE OA'],
  ['gps_retention_days', '365', 'เก็บพิกัดดิบกี่วัน เกินแล้วระบบลบพิกัดออกจาก Log'],
  ['file_retention_days', '730', 'เก็บไฟล์แนบกี่วัน เกินแล้วระบบย้ายไฟล์ลงถังขยะ'],
  ['liff_id', '', 'LIFF ID จาก LINE Developers (เช่น 2001234567-AbCdEfGh)'],
  ['liff_page_url', '', 'URL หน้า LIFF ที่โฮสต์ไว้ (เช่น https://xxx.github.io/checkin/)'],
  ['oa_add_friend_url', '', 'ลิงก์เพิ่มเพื่อน OA (เช่น https://lin.ee/xxxx)'],
  ['admin_line_user_ids', '', 'LINE userId ของคนดูแลระบบ รับแจ้ง error รายวัน (คั่นด้วยจุลภาค)']
];

var TEXT_COLS = {
  Settings: ['value'],
  Employees: ['emp_code', 'phone', 'shift_id', 'day_off', 'start_date', 'end_date', 'invite_code', 'invite_expires', 'line_user_id', 'bound_at', 'consent_at'],
  Shifts: ['shift_id', 'start', 'end', 'crosses_midnight', 'work_days', 'half_at'],
  Holidays: ['date', 'shop_closed'],
  LeaveTypes: ['leave_type', 'allow_half_day', 'active'],
  LeaveQuota: ['year', 'emp_code', 'leave_type'],
  Log: HEADERS.Log,
  Leaves: HEADERS.Leaves,
  Adjustments: HEADERS.Adjustments,
  Errors: HEADERS.Errors
};

function AppError(code, message, next, data) {
  this.code = code;
  this.message = message;
  this.next = next || null;
  this.data = data || null;
  this.isApp = true;
}

/* ---------- ชีต ---------- */

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new AppError('CONFIG', 'ระบบยังไม่ได้ตั้งค่า (ไม่พบแท็บ ' + name + ')');
  return sh;
}

var _headerCache = {};
function header_(name) {
  if (!_headerCache[name]) {
    var sh = sheet_(name);
    _headerCache[name] = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(String);
  }
  return _headerCache[name];
}

/**
 * อ่านทั้งแท็บเป็น array ของ object (ทุกค่าเป็นข้อความตามที่เห็นในชีต)
 * opts.tail = อ่านเฉพาะ n แถวท้าย
 */
function readTable_(name, opts) {
  opts = opts || {};
  var hit = cachedRows_(name);
  if (hit) return hit;
  var sh = sheet_(name), last = sh.getLastRow();
  if (last < 2) { rememberRows_(name, []); return []; }
  var start, vals, hdr;
  if (opts.tail && last - 1 > opts.tail) {
    hdr = header_(name);
    start = last - opts.tail + 1;
    vals = sh.getRange(start, 1, last - start + 1, hdr.length).getDisplayValues();
  } else { // อ่านหัวตารางกับข้อมูลในครั้งเดียว
    vals = sh.getRange(1, 1, last, sh.getLastColumn()).getDisplayValues();
    hdr = _headerCache[name] = vals.shift().map(String);
    start = 2;
  }
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (vals[i].join('') === '') continue; // ข้ามเฉพาะแถวว่างทั้งแถว (แถวที่ admin กรอกเองอาจไม่มี id)
    var o = { _row: start + i };
    for (var j = 0; j < hdr.length; j++) o[hdr[j]] = String(vals[i][j]).trim();
    out.push(o);
  }
  rememberRows_(name, out);
  return out;
}

/* ---------- จำแท็บที่ไม่ค่อยเปลี่ยน (ให้หน้าในมือถือโหลดเร็วขึ้น) ----------
 * ใช้เฉพาะคำขอจากหน้า LIFF (เปิดด้วย _useCache ใน doPost) เมนูในชีต งานตั้งเวลา และการผูกบัญชีอ่านสดเสมอ
 * ล้างทันทีเมื่อแก้ในชีต (onEdit) หรือสคริปต์เขียนแท็บนั้น ถ้าพลาดทั้งสองทาง หมดอายุเองใน 5 นาที
 * เวลาเข้า–ออก ใบลา และคำขอแก้เวลา ไม่ถูกจำ */
var CACHED_TABS = ['Settings', 'Employees', 'Shifts', 'Holidays', 'LeaveTypes'];
var CACHE_SEC = 300;
var _useCache = false, _cached = null;

function cacheKey_(name) { return 'tab1_' + name; }

function cachedRows_(name) {
  if (!_useCache || CACHED_TABS.indexOf(name) < 0) return null;
  if (!_cached) {
    try { _cached = CacheService.getScriptCache().getAll(CACHED_TABS.map(cacheKey_)) || {}; } catch (e) { _cached = {}; }
  }
  var v = _cached[cacheKey_(name)];
  return v ? JSON.parse(v) : null;
}

function rememberRows_(name, rows) {
  if (!_useCache || CACHED_TABS.indexOf(name) < 0) return;
  try { CacheService.getScriptCache().put(cacheKey_(name), JSON.stringify(rows), CACHE_SEC); } catch (e) { /* ใหญ่เกินแคช: อ่านสดต่อไป */ }
}

function forgetRows_(name) {
  if (CACHED_TABS.indexOf(name) < 0) return;
  if (_cached) delete _cached[cacheKey_(name)];
  try { CacheService.getScriptCache().remove(cacheKey_(name)); } catch (e) { /* หมดอายุเอง */ }
}

/** แก้ค่าในชีตด้วยมือ → ใช้ค่าใหม่ทันที */
function onEdit(e) {
  try { forgetRows_(e.range.getSheet().getName()); } catch (x) { /* หมดอายุเอง */ }
}

function toRow_(name, obj) {
  return header_(name).map(function (h) {
    var v = obj[h];
    return v === undefined || v === null ? '' : String(v);
  });
}

function appendRow_(name, obj) {
  writeNewRow_(name, toRow_(name, obj));
}

/**
 * เพิ่มแถวใหม่โดยตั้งรูปแบบเซลล์ก่อนเขียน
 * ห้ามใช้ sheet.appendRow() เพราะ Google จะแปลง '08:00' เป็นเวลา และ '2026-12-09' เป็นวันที่
 * แม้คอลัมน์ตั้งเป็น Plain text ไว้แล้ว
 */
function writeNewRow_(name, vals) {
  var sh = sheet_(name), hdr = header_(name), text = TEXT_COLS[name] || [];
  var row = sh.getLastRow() + 1;
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 500);
  var full = hdr.map(function (h, i) { return vals[i] === undefined ? '' : vals[i]; });
  var rng = sh.getRange(row, 1, 1, hdr.length);
  rng.setNumberFormats([hdr.map(function (h) { return text.indexOf(h) >= 0 ? '@' : 'General'; })]);
  rng.setValues([full]);
  forgetRows_(name);
}

/** แก้เฉพาะคอลัมน์ที่ส่งมา */
function updateRow_(name, rowNum, patch) {
  var sh = sheet_(name), hdr = header_(name);
  var rng = sh.getRange(rowNum, 1, 1, hdr.length);
  var cur = rng.getDisplayValues()[0];
  Object.keys(patch).forEach(function (k) {
    var j = hdr.indexOf(k);
    if (j >= 0) cur[j] = patch[k] === null || patch[k] === undefined ? '' : String(patch[k]);
  });
  rng.setValues([cur]);
  forgetRows_(name);
}

/* ---------- Script Properties ---------- */

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, v); }

function requireProp_(k) {
  var v = prop_(k);
  if (!v) throw new AppError('CONFIG', 'ระบบยังไม่ได้ตั้งค่า ' + k + ' (เมนู ระบบเข้างาน → ตั้งค่า LINE)');
  return v;
}

/* ---------- Settings ---------- */

var _settings = null;

function getSettings_() {
  if (_settings) return _settings;
  var raw = {}, known = !!cachedRows_('Settings'); // เคยตรวจแล้ว ไม่ต้องเทียบค่าสำรองซ้ำ
  try {
    readTable_('Settings').forEach(function (r) { raw[r.key] = r.value; });
  } catch (e) { raw = null; }
  var s = raw ? parseSettings_(raw) : null;
  var errs = s ? validateSettings_(s) : ['อ่านแท็บ Settings ไม่ได้'];
  if (errs.length) {
    var good = prop_('LAST_GOOD_SETTINGS');
    noteConfigProblem_(errs);
    if (good) { _settings = JSON.parse(good); return _settings; }
    throw new AppError('CONFIG', 'การตั้งค่าในชีตไม่ถูกต้อง: ' + errs[0]);
  }
  var json = JSON.stringify(s);
  if (!known && prop_('LAST_GOOD_SETTINGS') !== json) setProp_('LAST_GOOD_SETTINGS', json);
  _settings = s;
  return s;
}

function parseSettings_(raw) {
  var n = function (k, d) { return parseNum_(raw[k], d); };
  return {
    shop_name: raw.shop_name || 'ร้าน',
    system_start_date: normDate_(raw.system_start_date),
    site: { lat: n('site_lat', NaN), lng: n('site_lng', NaN), radius_m: n('site_radius_m', 100) },
    max_accuracy_m: n('max_accuracy_m', 100),
    qr_mode: (raw.qr_mode || 'off').toLowerCase(),
    qr_fail_mode: (raw.qr_fail_mode || 'flag').toLowerCase(),
    outside_mode: (raw.outside_mode || 'block').toLowerCase(),
    late_grace_min: n('late_grace_min', 0),
    leave_note: raw.leave_note === undefined ? '' : raw.leave_note,
    checkin_window_min: n('checkin_window_min', 120),
    min_work_min: n('min_work_min', 30),
    break_grace_min: n('break_grace_min', 0),
    break_short_min: n('break_short_min', 20),
    break_in_radius_m: n('break_in_radius_m', 60),
    require_break_punch: raw.require_break_punch === undefined ? true : parseBool_(raw.require_break_punch),
    checkout_pair_max_hr: n('checkout_pair_max_hr', 16),
    ot_min_after_shift: n('ot_min_after_shift', 30),
    remind_missing_in: raw.remind_missing_in === undefined ? true : parseBool_(raw.remind_missing_in),
    remind_missing_out_min: n('remind_missing_out_min', 30),
    daily_summary_time: raw.daily_summary_time === undefined ? '09:00' : normTime_(raw.daily_summary_time) || '',
    adjust_backdate_days: n('adjust_backdate_days', 7),
    request_remind_hr: n('request_remind_hr', 24),
    push_quota: n('push_quota', 300),
    gps_retention_days: n('gps_retention_days', 365),
    file_retention_days: n('file_retention_days', 730),
    liff_id: raw.liff_id || '',
    liff_page_url: (raw.liff_page_url || '').replace(/\/?$/, '/'),
    oa_add_friend_url: raw.oa_add_friend_url || '',
    admin_line_user_ids: splitList_(raw.admin_line_user_ids)
  };
}

function validateSettings_(s) {
  var e = [];
  if (isNaN(s.site.lat) || isNaN(s.site.lng)) e.push('ยังไม่ได้ใส่พิกัดร้าน (site_lat, site_lng)');
  else if (s.site.lat < 5 || s.site.lat > 21 || s.site.lng < 97 || s.site.lng > 106) {
    e.push('พิกัดร้านไม่อยู่ในประเทศไทย อาจใส่ lat กับ lng สลับกัน');
  }
  if (!(s.site.radius_m >= 30 && s.site.radius_m <= 2000)) e.push('site_radius_m ต้องอยู่ระหว่าง 30–2000');
  if (!(s.max_accuracy_m >= 10 && s.max_accuracy_m <= 1000)) e.push('max_accuracy_m ต้องอยู่ระหว่าง 10–1000');
  if (['static', 'off'].indexOf(s.qr_mode) < 0) e.push('qr_mode ต้องเป็น static หรือ off');
  if (['flag', 'block'].indexOf(s.qr_fail_mode) < 0) e.push('qr_fail_mode ต้องเป็น flag หรือ block');
  if (['flag', 'block', 'off'].indexOf(s.outside_mode) < 0) e.push('outside_mode ต้องเป็น flag, block หรือ off');
  if (!(s.late_grace_min >= 0 && s.late_grace_min <= 60)) e.push('late_grace_min ต้องอยู่ระหว่าง 0–60');
  if (!(s.checkin_window_min >= 0 && s.checkin_window_min <= 600)) e.push('checkin_window_min ต้องอยู่ระหว่าง 0–600');
  if (!(s.checkout_pair_max_hr >= 4 && s.checkout_pair_max_hr <= 24)) e.push('checkout_pair_max_hr ต้องอยู่ระหว่าง 4–24');
  if (!/^\d{6,}-\w+$/.test(s.liff_id)) e.push('liff_id ยังไม่ได้ใส่ หรือรูปแบบไม่ถูก');
  return e;
}

/** แจ้งปัญหา config ไม่เกินชั่วโมงละครั้ง */
function noteConfigProblem_(errs) {
  var c = CacheService.getScriptCache();
  if (c.get('cfg_warned')) return;
  c.put('cfg_warned', '1', 3600);
  try {
    appendRow_('Errors', { ts: tsStr_(new Date()), ref: 'CONFIG', action: 'settings', message: errs.join(' | ') });
  } catch (e) { /* ignore */ }
}

/* ---------- ตารางตั้งค่าอื่น (อ่านครั้งเดียวต่อคำขอ) ---------- */

var _memo = {};
function memo_(key, fn) {
  if (!(key in _memo)) _memo[key] = fn();
  return _memo[key];
}
function clearMemo_() { _memo = {}; _settings = null; _headerCache = {}; _cached = null; }

function getShifts_() { return memo_('shifts', readShifts_); }
function getHolidays_() { return memo_('holidays', readHolidays_); }
function getLeaveTypes_() { return memo_('leaveTypes', readLeaveTypes_); }
function getEmployees_() { return memo_('employees', readEmployees_); }

function readShifts_() {
  var o = {};
  readTable_('Shifts').forEach(function (r) {
    o[r.shift_id] = {
      shift_id: r.shift_id, name: r.name || r.shift_id,
      start: normTime_(r.start), end: normTime_(r.end),
      crosses_midnight: parseBool_(r.crosses_midnight),
      work_days: splitList_(r.work_days.toUpperCase()),
      break_min: parseNum_(r.break_min, 0),
      half_at: normTime_(r.half_at)
    };
  });
  return o;
}

function getShift_(id) {
  var sh = getShifts_()[id];
  if (!sh || !sh.start || !sh.end) throw new AppError('CONFIG', 'ยังไม่ได้ตั้งกะ "' + id + '" ในแท็บ Shifts');
  return sh;
}

/** กะของพนักงาน โดยตัดวันหยุดประจำสัปดาห์ของคนนั้น (คอลัมน์ day_off เช่น MON หรือ MON,TUE) ออก */
function empShift_(emp, safe) {
  var base = getShifts_()[emp.shift_id];
  if (!base || !base.start || !base.end) {
    if (safe) return null;
    throw new AppError('CONFIG', 'ยังไม่ได้ตั้งกะ "' + emp.shift_id + '" ในแท็บ Shifts');
  }
  var off = splitList_(String(emp.day_off || '').toUpperCase());
  if (!off.length) return base;
  var sh = {};
  Object.keys(base).forEach(function (k) { sh[k] = base[k]; });
  sh.work_days = base.work_days.filter(function (d) { return off.indexOf(d) < 0; });
  return sh;
}

function readHolidays_() {
  var o = {};
  readTable_('Holidays').forEach(function (r) {
    var d = normDate_(r.date);
    if (d) o[d] = { name: r.name, shop_closed: parseBool_(r.shop_closed) };
  });
  return o;
}

function readLeaveTypes_() {
  var o = {};
  readTable_('LeaveTypes').forEach(function (r) {
    o[r.leave_type] = {
      leave_type: r.leave_type, name_th: r.name_th || r.leave_type,
      quota: r.quota_days_per_year === '' ? null : parseNum_(r.quota_days_per_year, 0),
      advance_days: parseNum_(r.advance_days, 0),
      backdate_days: parseNum_(r.backdate_days, 0),
      require_file_over_days: parseNum_(r.require_file_over_days, 0),
      allow_half_day: parseBool_(r.allow_half_day),
      active: r.active === '' ? true : parseBool_(r.active)
    };
  });
  return o;
}

function readEmployees_() {
  return readTable_('Employees').map(function (r) {
    r.role = (r.role || 'staff').toLowerCase();
    r.status = (r.status || 'active').toLowerCase();
    return r;
  });
}

function empByCode_(code) {
  return getEmployees_().filter(function (e) { return e.emp_code === code; })[0] || null;
}

function displayName_(emp) {
  return emp.nickname ? emp.nickname + ' (' + emp.name + ')' : emp.name;
}
