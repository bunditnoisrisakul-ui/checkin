/**
 * Menu.gs — เมนู "ระบบเข้างาน" ในชีต สำหรับคนดูแลระบบ
 */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('ระบบเข้างาน')
    .addItem('1) สร้าง/ซ่อมแท็บทั้งหมด', 'menuSetup')
    .addItem('2) ตั้งค่า LINE (token และ channel ID)', 'menuSecrets')
    .addItem('ตรวจการตั้งค่า', 'menuValidate')
    .addSeparator()
    .addItem('สร้างรหัสเชิญ (แถวที่เลือก)', 'menuInvite')
    .addItem('รีเซ็ตการผูก LINE (แถวที่เลือก)', 'menuResetBinding')
    .addSeparator()
    .addItem('แสดง / พิมพ์ QR ร้าน', 'menuShowQr')
    .addItem('สร้าง QR ใหม่ (QR เก่าใช้ไม่ได้)', 'menuRotateQr')
    .addItem('ทดสอบพิกัด', 'menuTestLocation')
    .addSeparator()
    .addItem('ออกรีพอร์ตเดือน', 'menuReport')
    .addItem('ปิดงวด', 'menuClose')
    .addSeparator()
    .addItem('ตั้งค่า Rich menu', 'menuRichMenu')
    .addItem('ติดตั้งงานตั้งเวลา (trigger)', 'menuTriggers')
    .addItem('ดูโควตาข้อความเดือนนี้', 'menuQuota')
    .addToUi();
}

function ui_() { return SpreadsheetApp.getUi(); }

function alert_(msg) { ui_().alert(msg); }

function confirm_(msg) {
  return ui_().alert(msg, ui_().ButtonSet.OK_CANCEL) === ui_().Button.OK;
}

function prompt_(title, hint, dflt) {
  var r = ui_().prompt(title, hint + (dflt ? '\n(เว้นว่าง = ' + dflt + ')' : ''), ui_().ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui_().Button.OK) return null;
  return r.getResponseText().trim() || dflt || '';
}

/* ---------- 1) สร้างแท็บ ---------- */

function menuSetup() {
  var ss = ss_();
  ss.setSpreadsheetTimeZone('Asia/Bangkok');
  Object.keys(HEADERS).forEach(function (name) { ensureSheet_(ss, name); });
  seedDefaults_();
  applyValidation_();
  ['Log', 'Leaves', 'Errors'].forEach(protectSheet_);
  ['Sheet1', 'ชีต1', 'แผ่นงาน1'].forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (sh && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
  ss.setActiveSheet(ss.getSheetByName('Settings'));
  alert_('สร้างแท็บเรียบร้อยแล้ว\n\nขั้นต่อไป:\n• ใส่พิกัดร้าน, liff_id, liff_page_url ในแท็บ Settings\n• ตรวจกะในแท็บ Shifts และสิทธิ์ลาในแท็บ LeaveTypes\n• เพิ่มพนักงานในแท็บ Employees\n• เมนู "2) ตั้งค่า LINE"');
}

function ensureSheet_(ss, name) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var want = HEADERS[name];
  var have = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0] : [];
  var missing = want.filter(function (h) { return have.indexOf(h) < 0; });
  if (have.filter(String).length === 0) {
    sh.getRange(1, 1, 1, want.length).setValues([want]);
  } else if (missing.length) {
    sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]); // เพิ่มคอลัมน์ใหม่ต่อท้าย ไม่ย้ายของเดิม
  }
  var hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  sh.getRange(1, 1, 1, hdr.length).setFontWeight('bold').setBackground('#e3f4ea');
  sh.setFrozenRows(1);
  var rows = Math.max(sh.getMaxRows(), 1000);
  if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows());
  (TEXT_COLS[name] || []).forEach(function (col) {
    var c = hdr.indexOf(col) + 1;
    if (c > 0) sh.getRange(2, c, rows - 1, 1).setNumberFormat('@');
  });
  sh.getRange(1, 1, rows, hdr.length).setFontFamily('Sarabun');
  _headerCache = {};
  return sh;
}

function seedDefaults_() {
  var sh = ss_().getSheetByName('Settings');
  var have = readTable_('Settings').map(function (r) { return r.key; });
  DEFAULT_SETTINGS.forEach(function (row) { if (have.indexOf(row[0]) < 0) sh.appendRow(row); });
  sh.setColumnWidth(1, 190); sh.setColumnWidth(2, 260); sh.setColumnWidth(3, 520);

  if (!readTable_('Shifts').length) {
    sheet_('Shifts').appendRow(['S1', 'กะร้าน', '08:00', '17:00', 'FALSE', 'MON,TUE,WED,THU,FRI,SAT,SUN', '60', '13:00']);
  }
  if (!readTable_('LeaveTypes').length) {
    var lt = sheet_('LeaveTypes');
    // ร้านนี้: ลาทุกประเภทไม่ได้รับค่าจ้าง จึงไม่จำกัดจำนวนวัน (quota ว่าง) ระบบนับให้ว่าลาไปกี่วัน
    [['sick', 'ลาป่วย', '', '0', '3', '2', 'TRUE', 'TRUE'],
     ['personal', 'ลากิจ', '', '1', '0', '0', 'TRUE', 'TRUE']].forEach(function (r) { lt.appendRow(r); });
  }
}

function listRule_(values) {
  return SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(false).build();
}

function formulaRule_(f, help) {
  return SpreadsheetApp.newDataValidation().requireFormulaSatisfied(f).setAllowInvalid(false).setHelpText(help).build();
}

function colRange_(name, col) {
  var sh = sheet_(name), c = header_(name).indexOf(col) + 1;
  return sh.getRange(2, c, sh.getMaxRows() - 1, 1);
}

function colLetter_(name, col) {
  var n = header_(name).indexOf(col) + 1, s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function applyValidation_() {
  _headerCache = {};
  var tf = ['TRUE', 'FALSE'];
  colRange_('Employees', 'role').setDataValidation(listRule_(['staff', 'approver']));
  colRange_('Employees', 'day_off').setDataValidation(formulaRule_(
    '=OR(' + colLetter_('Employees', 'day_off') + '2="",REGEXMATCH(UPPER(TO_TEXT(' + colLetter_('Employees', 'day_off') + '2)),"^(MON|TUE|WED|THU|FRI|SAT|SUN)(,(MON|TUE|WED|THU|FRI|SAT|SUN))*$"))',
    'วันหยุดประจำสัปดาห์ เช่น MON หรือ MON,TUE (เว้นว่าง = ทำงานตามกะ)'));
  colRange_('Employees', 'status').setDataValidation(listRule_(['active', 'inactive']));
  colRange_('Employees', 'shift_id').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(sheet_('Shifts').getRange('A2:A'), true).setAllowInvalid(false).build());

  ['start', 'end'].forEach(function (c) {
    var L = colLetter_('Shifts', c);
    colRange_('Shifts', c).setDataValidation(formulaRule_(
      '=REGEXMATCH(TO_TEXT(' + L + '2),"^([01][0-9]|2[0-3]):[0-5][0-9]$")', 'เวลาแบบ 24 ชม. เช่น 09:00'));
  });
  colRange_('Shifts', 'crosses_midnight').setDataValidation(listRule_(tf));
  colRange_('Shifts', 'half_at').setDataValidation(formulaRule_(
    '=OR(' + colLetter_('Shifts', 'half_at') + '2="",REGEXMATCH(TO_TEXT(' + colLetter_('Shifts', 'half_at') + '2),"^([01][0-9]|2[0-3]):[0-5][0-9]$"))',
    'เวลาเริ่มงานครึ่งบ่าย เช่น 13:00 (เว้นว่าง = กึ่งกลางกะ)'));
  colRange_('Shifts', 'work_days').setDataValidation(formulaRule_(
    '=REGEXMATCH(UPPER(TO_TEXT(' + colLetter_('Shifts', 'work_days') + '2)),"^(MON|TUE|WED|THU|FRI|SAT|SUN)(,(MON|TUE|WED|THU|FRI|SAT|SUN))*$")',
    'เช่น MON,TUE,WED,THU,FRI,SAT'));
  colRange_('Shifts', 'break_min').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireNumberBetween(0, 240).setAllowInvalid(false).build());

  colRange_('Holidays', 'date').setDataValidation(formulaRule_(
    '=REGEXMATCH(TO_TEXT(' + colLetter_('Holidays', 'date') + '2),"^20[0-9]{2}-[01][0-9]-[0-3][0-9]$")', 'วันที่แบบ ค.ศ. เช่น 2026-12-31'));
  colRange_('Holidays', 'shop_closed').setDataValidation(listRule_(tf));

  ['allow_half_day', 'active'].forEach(function (c) { colRange_('LeaveTypes', c).setDataValidation(listRule_(tf)); });
  ['advance_days', 'backdate_days', 'require_file_over_days'].forEach(function (c) {
    colRange_('LeaveTypes', c).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireNumberBetween(0, 365).setAllowInvalid(false).build());
  });

  colRange_('Adjustments', 'action').setDataValidation(listRule_(['add_in', 'add_out', 'fix_in', 'fix_out', 'void', 'offsite']));
  colRange_('Adjustments', 'status').setDataValidation(listRule_(['pending', 'approved', 'rejected']));
}

function protectSheet_(name) {
  var sh = sheet_(name);
  if (sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) return;
  var p = sh.protect().setDescription('สคริปต์เขียนเท่านั้น');
  p.removeEditors(p.getEditors());
  if (p.canDomainEdit()) p.setDomainEdit(false);
}

/* ---------- 2) secret ---------- */

function menuSecrets() {
  var token = prompt_('Channel access token', 'จาก LINE Developers → Messaging API channel → แท็บ Messaging API → Channel access token (long-lived)');
  if (token === null) return;
  var cid = prompt_('LINE Login channel ID', 'จาก LINE Developers → LINE Login channel (ตัวที่มี LIFF) → แท็บ Basic settings → Channel ID');
  if (cid === null) return;
  if (token) setProp_('LINE_CHANNEL_ACCESS_TOKEN', token);
  if (cid) setProp_('LINE_LOGIN_CHANNEL_ID', cid.replace(/\D/g, ''));
  try {
    var bot = lineFetch_('/info', { method: 'get' });
    alert_('บันทึกแล้ว ✅ เชื่อมกับ OA "' + bot.displayName + '" ได้');
  } catch (e) {
    alert_('บันทึกแล้ว แต่ทดสอบ token ไม่ผ่าน: ' + e.message);
  }
}

/* ---------- ตรวจการตั้งค่า ---------- */

function menuValidate() {
  clearMemo_();
  var problems = []; // [sheet, row, col, msg]
  var raw = {}, rowOf = {};
  readTable_('Settings').forEach(function (r) { raw[r.key] = r.value; rowOf[r.key] = r._row; });
  validateSettings_(parseSettings_(raw)).forEach(function (m) {
    var key = (m.match(/(site_lat|site_lng|site_radius_m|max_accuracy_m|qr_mode|qr_fail_mode|outside_mode|late_grace_min|checkin_window_min|checkout_pair_max_hr|liff_id)/) || [])[1];
    if (/พิกัด/.test(m)) key = 'site_lat';
    problems.push(['Settings', rowOf[key] || 0, 2, m]);
  });

  var shifts = readTable_('Shifts');
  shifts.forEach(function (r) {
    if (!normTime_(r.start)) problems.push(['Shifts', r._row, 3, 'กะ ' + r.shift_id + ': เวลาเริ่มไม่ถูก (ใช้ HH:MM)']);
    if (!normTime_(r.end)) problems.push(['Shifts', r._row, 4, 'กะ ' + r.shift_id + ': เวลาเลิกไม่ถูก (ใช้ HH:MM)']);
    if (!splitList_(r.work_days).length) problems.push(['Shifts', r._row, 6, 'กะ ' + r.shift_id + ': ยังไม่ได้ใส่วันทำงาน']);
  });
  var shiftIds = shifts.map(function (r) { return r.shift_id; });

  var seen = {}, approvers = 0;
  readTable_('Employees').forEach(function (r) {
    if (seen[r.emp_code]) problems.push(['Employees', r._row, 1, 'รหัสพนักงาน ' + r.emp_code + ' ซ้ำ']);
    seen[r.emp_code] = 1;
    if (!r.name) problems.push(['Employees', r._row, 2, r.emp_code + ': ยังไม่มีชื่อ']);
    if (shiftIds.indexOf(r.shift_id) < 0) problems.push(['Employees', r._row, 5, r.emp_code + ': ไม่พบกะ "' + r.shift_id + '"']);
    if (splitList_(String(r.day_off || '').toUpperCase()).some(function (d) { return DOW_CODES.indexOf(d) < 0; })) {
      problems.push(['Employees', r._row, 6, r.emp_code + ': day_off ใช้ตัวย่อ MON,TUE,WED,THU,FRI,SAT,SUN']);
    }
    if (['staff', 'approver'].indexOf((r.role || '').toLowerCase()) < 0) problems.push(['Employees', r._row, 7, r.emp_code + ': role ต้องเป็น staff หรือ approver']);
    if ((r.role || '').toLowerCase() === 'approver' && (r.status || 'active') === 'active') approvers++;
  });
  if (!approvers) problems.push(['Employees', 0, 0, 'ยังไม่มีผู้อนุมัติ (role = approver) อย่างน้อย 1 คน']);

  readTable_('Holidays').forEach(function (r) {
    if (!normDate_(r.date)) problems.push(['Holidays', r._row, 1, 'วันหยุด "' + r.name + '": วันที่ไม่ถูก (ใช้ 2026-12-31)']);
  });
  if (!prop_('LINE_CHANNEL_ACCESS_TOKEN') || !prop_('LINE_LOGIN_CHANNEL_ID')) {
    problems.push(['', 0, 0, 'ยังไม่ได้ตั้งค่า LINE (เมนู 2)']);
  }

  ['Settings', 'Shifts', 'Employees', 'Holidays'].forEach(function (n) {
    var sh = sheet_(n);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).setBackground(null);
  });
  problems.forEach(function (p) {
    if (p[0] && p[1] && p[2]) sheet_(p[0]).getRange(p[1], p[2]).setBackground('#f8c9c9');
  });
  alert_(problems.length
    ? 'พบ ' + problems.length + ' จุดที่ต้องแก้ (ช่องสีแดง):\n\n' + problems.map(function (p) { return '• ' + p[3]; }).join('\n')
    : 'การตั้งค่าถูกต้องทั้งหมด ✅');
}

/* ---------- รหัสเชิญ ---------- */

function selectedEmployeeRows_() {
  var sh = ss_().getActiveSheet();
  if (sh.getName() !== 'Employees') throw new Error('ไปที่แท็บ Employees แล้วเลือกแถวของพนักงานก่อน');
  var rows = {};
  var list = sh.getActiveRangeList() ? sh.getActiveRangeList().getRanges() : [sh.getActiveRange()];
  list.forEach(function (r) {
    for (var i = r.getRow(); i < r.getRow() + r.getNumRows(); i++) if (i > 1) rows[i] = 1;
  });
  return getEmployees_().filter(function (e) { return rows[e._row]; });
}

function newInviteCode_() {
  return ('000000' + (parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 1000000)).slice(-6);
}

function issueInvites_(emps) {
  var s = getSettings_(), out = [];
  var exp = new Date(Date.now() + 72 * 3600000);
  emps.forEach(function (e) {
    if (e.line_user_id) { out.push({ emp: e, skipped: 'ผูก LINE แล้ว' }); return; }
    var code = newInviteCode_();
    updateRow_('Employees', e._row, { invite_code: code, invite_expires: tsStr_(exp) });
    out.push({
      emp: e, code: code,
      text: 'สวัสดี ' + (e.nickname || e.name) + ' 👋 ระบบเข้างาน' + s.shop_name + '\n' +
        (s.oa_add_friend_url ? '1) เพิ่มเพื่อน LINE ร้าน: ' + s.oa_add_friend_url + '\n' : '1) เพิ่มเพื่อน LINE ของร้าน\n') +
        '2) เปิดลิงก์: https://liff.line.me/' + s.liff_id + '?p=bind\n' +
        '3) กรอกรหัสพนักงาน ' + e.emp_code + ' และรหัสเชิญ ' + code + '\n' +
        '(รหัสเชิญใช้ได้ถึง ' + fmtDateTh_(dateStr_(exp)) + ' ' + timeStr_(exp) + ' น.)'
    });
  });
  return out;
}

function showInvites_(list) {
  var html = '<div style="font-family:Sarabun,sans-serif;font-size:14px">' + list.map(function (x) {
    if (x.skipped) return '<p><b>' + esc_(x.emp.name) + '</b>: ข้าม (' + x.skipped + ')</p>';
    return '<p><b>' + esc_(x.emp.name) + '</b> — รหัสเชิญ <b style="font-size:20px">' + x.code + '</b></p>' +
      '<textarea style="width:100%;height:120px;font-family:inherit" onclick="this.select()">' + esc_(x.text) + '</textarea>';
  }).join('<hr>') + '<p style="color:#666">คัดลอกข้อความไปส่งให้พนักงานทาง LINE ส่วนตัว</p></div>';
  ui_().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(520).setHeight(480), 'รหัสเชิญ');
}

function esc_(s) {
  return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

function menuInvite() {
  try {
    var emps = selectedEmployeeRows_();
    if (!emps.length) return alert_('เลือกแถวพนักงานในแท็บ Employees ก่อน');
    showInvites_(issueInvites_(emps));
  } catch (e) { alert_(e.message); }
}

function menuResetBinding() {
  try {
    var emps = selectedEmployeeRows_();
    if (!emps.length) return alert_('เลือกแถวพนักงานในแท็บ Employees ก่อน');
    if (!confirm_('รีเซ็ตการผูก LINE ของ ' + emps.map(function (e) { return e.name; }).join(', ') +
      '?\nคนนี้จะเช็กอินไม่ได้จนกว่าจะผูกใหม่ด้วยรหัสเชิญ')) return;
    emps.forEach(function (e) {
      if (e.line_user_id) { try { linkRichMenuForRole_(e.line_user_id, 'staff'); } catch (x) { /* ignore */ } }
      updateRow_('Employees', e._row, { line_user_id: '', bound_at: '', consent_at: '' });
    });
    clearMemo_();
    showInvites_(issueInvites_(selectedEmployeeRows_()));
  } catch (e) { alert_(e.message); }
}

/* ---------- QR ---------- */

function menuShowQr() {
  var s;
  try { s = getSettings_(); } catch (e) { return alert_(e.message); }
  if (s.qr_mode === 'off') return alert_('ตอนนี้ qr_mode = off (ใช้ GPS อย่างเดียว) จึงไม่ต้องใช้ QR');
  var url = checkinUrl_(s);
  var html =
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"></script>' +
    '<div id="p" style="font-family:Sarabun,sans-serif;text-align:center">' +
    '<div style="font-size:28px;font-weight:700">' + esc_(s.shop_name) + '</div>' +
    '<div style="font-size:20px;margin:4px 0 10px">สแกนเพื่อ เข้า / ออก งาน</div>' +
    '<div id="q"></div>' +
    '<div style="font-size:13px;color:#666;margin-top:8px">ใช้กล้องมือถือหรือกล้องใน LINE ก็ได้</div></div>' +
    '<p style="text-align:center"><button onclick="window.print()">พิมพ์</button> <a id="dl" download="qr-checkin.png">ดาวน์โหลดรูป</a></p>' +
    '<script>var q=qrcode(0,"M");q.addData(' + JSON.stringify(url) + ');q.make();' +
    'document.getElementById("q").innerHTML=q.createSvgTag({cellSize:7,margin:2});' +
    'document.getElementById("dl").href=q.createDataURL(12,4);</script>';
  ui_().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(460).setHeight(560), 'QR เข้างาน');
}

function menuRotateQr() {
  if (!confirm_('สร้าง QR ใหม่?\nQR ที่พิมพ์ติดไว้ตอนนี้จะใช้ไม่ได้ทันที ต้องพิมพ์ใบใหม่ไปติดแทน')) return;
  PropertiesService.getScriptProperties().deleteProperty('QR_SECRET');
  menuShowQr();
}

function menuTestLocation() {
  var s;
  try { s = getSettings_(); } catch (e) { return alert_(e.message); }
  var v = prompt_('ทดสอบพิกัด', 'วางพิกัดจาก Google Maps เช่น 18.7883, 98.9853');
  if (!v) return;
  var m = v.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return alert_('รูปแบบไม่ถูก ใส่เป็น lat, lng');
  var d = Math.round(haversineM_(+m[1], +m[2], s.site.lat, s.site.lng));
  alert_('ห่างจากร้าน ' + fmtDistance_(d) + '\nรัศมีที่ตั้งไว้ ' + s.site.radius_m + ' ม. → ' +
    (d <= s.site.radius_m ? 'อยู่ในพื้นที่ ✅' : 'อยู่นอกพื้นที่'));
}

/* ---------- รีพอร์ต ---------- */

function defaultReportMonth_() {
  var today = dateStr_(new Date());
  if (+today.slice(8, 10) <= 7) {
    var a = today.split('-'), y = +a[0], m = +a[1] - 1;
    if (m === 0) { y--; m = 12; }
    return y + '-' + pad2_(m);
  }
  return today.slice(0, 7);
}

function askMonth_(title) {
  var v = prompt_(title, 'ใส่เดือนแบบ ค.ศ. เช่น 2026-12', defaultReportMonth_());
  if (v === null) return null;
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) { alert_('รูปแบบเดือนไม่ถูก ใช้ เช่น 2026-12'); return null; }
  return v;
}

function menuReport() {
  var ym = askMonth_('ออกรีพอร์ตเดือน');
  if (!ym) return;
  try {
    var name = buildMonthlyReport_(ym);
    alert_('สร้างแท็บ ' + name + ' แล้ว\nดาวน์โหลดได้ที่ ไฟล์ → ดาวน์โหลด → Microsoft Excel (.xlsx)');
  } catch (e) { alert_('ออกรีพอร์ตไม่สำเร็จ: ' + e.message); }
}

function menuClose() {
  var ym = askMonth_('ปิดงวด');
  if (!ym) return;
  if (!confirm_('ปิดงวด ' + ym + '?\nแท็บรีพอร์ตจะถูกล็อก ถ้าต้องแก้ทีหลัง ระบบจะสร้างฉบับใหม่ (_r2) และเก็บฉบับนี้ไว้')) return;
  try { alert_('ปิดงวด ' + closeReport_(ym) + ' แล้ว'); } catch (e) { alert_(e.message); }
}

/* ---------- LINE ---------- */

function menuRichMenu() {
  try {
    var n = setupRichMenus_();
    alert_('ตั้งค่า Rich menu แล้ว ✅\nผูกเมนูให้คนที่ผูกบัญชีแล้ว ' + n + ' คน\n(ถ้าใน LINE ยังเห็นเมนูเก่า ให้ปิดแล้วเปิดห้องแชทใหม่)');
  } catch (e) { alert_('ตั้งค่า Rich menu ไม่สำเร็จ: ' + e.message); }
}

function menuTriggers() {
  installTriggers();
  alert_('ติดตั้งงานตั้งเวลาแล้ว ✅ (เตือนทุก 15 นาที, ทุกชั่วโมง, สรุปวันจันทร์, งานประจำวันตี 3)');
}

function menuQuota() {
  var s = getSettings_();
  alert_('ข้อความ push เดือนนี้: ' + pushCount_() + ' / ' + s.push_quota +
    '\n(เมื่อถึง 80% ระบบจะหยุดเตือน "ยังไม่เข้างาน" ก่อน)');
}
