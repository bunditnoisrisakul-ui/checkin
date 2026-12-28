/**
 * Triggers.gs — งานตั้งเวลา
 *   ทุก 15 นาที : เตือนยังไม่เข้างาน / ลืมกดออกงาน
 *                 + สรุป "เข้างานวันนี้" ให้ผู้อนุมัติ (รอบแรกหลัง daily_summary_time)
 *   ทุกชั่วโมง  : เตือนผู้อนุมัติถ้ามีคำขอค้าง
 *   จันทร์ 08:xx : สรุปสัปดาห์ให้ผู้อนุมัติ
 *   ทุกวัน 03:xx : ลบพิกัด/ไฟล์ที่เกินระยะเก็บ + แจ้ง error ให้คนดูแลระบบ
 */

var TRIGGER_HANDLERS = ['cronQuarter', 'cronHourly', 'cronWeekly', 'cronDaily'];

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (TRIGGER_HANDLERS.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('cronQuarter').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('cronHourly').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('cronWeekly').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
  ScriptApp.newTrigger('cronDaily').timeBased().everyDays(1).atHour(3).create();
}

function onceKey_(key, ttlSec) {
  var c = CacheService.getScriptCache();
  if (c.get(key)) return false;
  c.put(key, '1', Math.min(ttlSec || 21600, 21600));
  return true;
}

function cronQuarter() {
  runSafe_('dailySummary', sendDailySummary_);
  runSafe_('cronQuarter', function () {
    var s = getSettings_(), now = new Date(), shifts = getShifts_(), holidays = getHolidays_();
    var log = readLog_(LOG_TAIL_ROWS);
    var leaves = readLeaves_(), types = getLeaveTypes_();
    getEmployees_().forEach(function (emp) {
      if (emp.status !== 'active' || !emp.line_user_id) return;
      var shift = empShift_(emp, true);
      if (!shift) return;
      var ss = empSession_(log, emp.emp_code, now, s);
      var open = ss.state !== 'off' ? ss : null;

      // พักเกินเวลา
      if (ss.state === 'on_break') {
        var allow = allowedBreakMin_(shift, s);
        var back = new Date(ss.breakOutEv.ts.getTime() + allow * 60000);
        if (now >= back && onceKey_('rbrk_' + emp.emp_code + '_' + ss.workDate)) {
          pushStaff_(emp, '⏰ ครบเวลาพัก ' + allow + ' นาทีแล้วค่ะ\nออกไปพักเที่ยงตั้งแต่ ' + timeStr_(ss.breakOutEv.ts) + ' น.\n\nถึงร้านแล้ว อย่าลืมกด "กลับจากพักเที่ยง" นะคะ',
            '⏰ ထမင်းစားနားချိန် ' + allow + ' မိနစ် ပြည့်ပါပြီ\n' + timeStr_(ss.breakOutEv.ts) + ' မှာ စနားခဲ့သည်\n\nဆိုင်ပြန်ရောက်လျှင် "ထမင်းစားပြီး ပြန်ရောက်ပြီ" ကို နှိပ်ပါ', 'normal');
        }
      }

      // ลืมกดออกงาน
      if (open && s.remind_missing_out_min > 0) {
        var w = shiftWindow_(shift, open.workDate);
        var due = new Date(w.end.getTime() + s.remind_missing_out_min * 60000);
        if (now >= due && now < new Date(w.end.getTime() + 4 * 3600000) &&
            onceKey_('rout_' + emp.emp_code + '_' + open.workDate)) {
          pushStaff_(emp, '⏰ ลืมกดออกงานหรือเปล่าคะ\nเลิกงานตั้งแต่ ' + shift.end + ' น. แล้ว\n\nยังอยู่ร้าน: กดเมนู "เข้า/ออกงาน"\nกลับบ้านแล้ว: กดเมนู "ประวัติของฉัน" เพื่อขอแก้เวลา',
            '⏰ "အလုပ်ဆင်း" မနှိပ်ရသေးပါ\nအလုပ်ဆင်းချိန် ' + shift.end + '\n\nဆိုင်မှာ ရှိသေးလျှင် - မီနူး "အလုပ်ဝင် / ဆင်း" ကို နှိပ်ပါ\nအိမ်ပြန်ရောက်ပြီဆိုလျှင် - မီနူး "မှတ်တမ်း" မှာ အချိန်ပြင်ရန် တောင်းဆိုပါ', 'normal');
        }
      }

      // ยังไม่เข้างาน (สำคัญน้อยสุด)
      if (!open && s.remind_missing_in) {
        var today = dateStr_(now);
        // ผูกบัญชีไว้ก่อนวันเริ่มใช้จริงได้ ยังไม่ต้องเตือน
        if (today < [s.system_start_date, normDate_(emp.start_date)].filter(String).sort().pop()) return;
        if (!dayInfo_(shift, today, holidays).work) return;
        var lv = approvedLeavesOn_(leaves, types, emp.emp_code, today);
        if (lv.some(function (l) { return l.half === 'full'; })) return; // ลาเต็มวัน (ลาเช้า: เตือนหลังเวลาเริ่มครึ่งบ่าย)
        var ws = lv.some(function (l) { return l.half === 'am'; }) ? halfStarts_(shift, today).pmStart : shiftWindow_(shift, today).start;
        var hasIn = log.some(function (e) { return e.emp_code === emp.emp_code && e.work_date === today; });
        if (!hasIn && now >= new Date(ws.getTime() + 15 * 60000) && now < new Date(ws.getTime() + 60 * 60000) &&
            onceKey_('rin_' + emp.emp_code + '_' + today)) {
          pushStaff_(emp, '👋 วันนี้ยังไม่ได้กดเข้างานค่ะ\n\nถึงร้านแล้ว กดเมนู "เข้า/ออกงาน" ได้เลย',
            '👋 ယနေ့ "အလုပ်ဝင်" မနှိပ်ရသေးပါ\n\nဆိုင်ရောက်လျှင် မီနူး "အလုပ်ဝင် / ဆင်း" ကို နှိပ်ပါ', 'low');
        }
      }
    });
  });
}

/** ส่งสรุปวันละครั้ง ในรอบแรกหลังเวลาที่ตั้งไว้ (ช้าสุดไม่เกิน 1 ชม.) */
function sendDailySummary_() {
  var s = getSettings_(), now = new Date(), today = dateStr_(now);
  if (!s.daily_summary_time) return;
  var due = at_(today, s.daily_summary_time);
  if (now < due || now >= new Date(due.getTime() + 3600000)) return;
  var text = dailySummaryText_(today);
  if (!text || !onceKey_('dsum_' + today)) return;
  notifyApprovers_(text, 'normal');
}

/** '' = วันนี้ไม่มีใครต้องมา (ร้านปิด / ยังไม่เริ่มใช้ระบบ) */
function dailySummaryText_(today) {
  var days = computeRange_({ from: today, to: today, logTail: LOG_TAIL_ROWS });
  var came = [], missing = [], away = [];
  getEmployees_().forEach(function (e) {
    var r = (days[e.emp_code] || {})[today];
    if (e.status !== 'active' || !r) return;
    var name = e.nickname || e.name;
    if (r.first_in) {
      came.push({ t: r.first_in.getTime(), line: (r.late_min > 0 || r.half_absent ? '🟠 ' : '✅ ') + name + ' ' + timeStr_(r.first_in) +
        (r.half_absent ? ' (ไม่มาครึ่งเช้า)' : '') + (r.late_min > 0 ? ' (สาย ' + r.late_min + ' นาที)' : '') });
    } else if (r.code === 'leave') {
      away.push('🏖 ' + name + ' ' + r.leave_name);
    } else if (r.code === 'half') {
      away.push('🏖 ' + name + ' ' + r.leave_name + ' (ครึ่งเช้า)');
    } else if (e.role !== 'approver' && (r.code === 'not_yet' || r.code === 'absent')) {
      missing.push('❌ ' + name + ' ยังไม่เข้า'); // ผู้อนุมัติที่ไม่ได้ลงเวลาเอง ไม่ต้องขึ้นว่ายังไม่เข้า
    }
  });
  came.sort(function (a, b) { return a.t - b.t; });
  var lines = came.map(function (c) { return c.line; }).concat(missing, away);
  return lines.length ? '📋 เข้างานวันนี้ ' + fmtDateTh_(today) + '\n\n' + lines.join('\n') +
    '\n\nดูล่าสุดได้ที่เมนู "ทีมวันนี้"' : '';
}

function cronHourly() {
  runSafe_('cronHourly', function () {
    var s = getSettings_(), now = new Date();
    var old = pendingRequests_().filter(function (p) {
      var at = parseTs_(p.at);
      return at && now - at >= s.request_remind_hr * 3600000;
    });
    if (!old.length) return;
    var hour = bkkParts_(now).hh;
    if (hour < 9 || hour > 20) return;
    if (!onceKey_('rpend_' + dateStr_(now), 21600)) return; // เตือนรวมทุก 6 ชม. ในช่วง 09–20 น.
    notifyApprovers_('📌 มี ' + old.length + ' คำขอรออนุมัติ\n\n' +
      old.slice(0, 5).map(function (p) { return '• ' + p.name + ': ' + p.title; }).join('\n') +
      '\n\nกดเมนู "ทีมวันนี้" เพื่อดูและอนุมัติ', 'normal');
  });
}

function cronWeekly() {
  runSafe_('cronWeekly', function () {
    var today = dateStr_(new Date());
    var from = addDays_(today, -7), to = addDays_(today, -1);
    var data = computeRange_({ from: from, to: to });
    var lines = [];
    getEmployees_().forEach(function (e) {
      if (e.status !== 'active' || !data[e.emp_code]) return;
      var late = 0, absent = 0, miss = 0, flag = 0;
      Object.keys(data[e.emp_code]).forEach(function (d) {
        var r = data[e.emp_code][d];
        if (r.late_min > 0) late++;
        if (r.code === 'absent') absent += 1 - r.leave_days;
        else if (r.half_absent) absent += 0.5;
        if (r.code === 'missing_out' || r.code === 'missing_in') miss++;
        if (r.flags.length) flag++;
      });
      var parts = [];
      if (late) parts.push('สาย ' + late + ' วัน');
      if (absent) parts.push('ขาด ' + absent + ' วัน');
      if (miss) parts.push('ลืมกดเวลา ' + miss + ' วัน');
      if (flag) parts.push('ต้องตรวจ ' + flag + ' วัน');
      if (parts.length) lines.push('• ' + displayName_(e) + ': ' + parts.join(', '));
    });
    notifyApprovers_('📊 สรุปสัปดาห์ที่แล้ว\n' + fmtDateTh_(from) + ' – ' + fmtDateTh_(to) + '\n\n' +
      (lines.length ? lines.join('\n') : 'ทุกคนมาตรงเวลาครบทุกวัน 🎉'), 'normal');
  });
}

function cronDaily() {
  runSafe_('cronDaily', function () {
    var s = getSettings_(), now = new Date();
    // 1) ลบพิกัดดิบที่เก่ากว่ากำหนด (PDPA)
    var cutoff = addDays_(dateStr_(now), -s.gps_retention_days);
    var sh = sheet_('Log'), hdr = header_('Log');
    var cLat = hdr.indexOf('lat') + 1, cLng = hdr.indexOf('lng') + 1;
    readTable_('Log').forEach(function (r) {
      if (r.lat && normDate_(r.work_date) && normDate_(r.work_date) < cutoff) {
        sh.getRange(r._row, cLat).setValue('');
        sh.getRange(r._row, cLng).setValue('');
      }
    });
    // 2) ไฟล์แนบที่เก่ากว่ากำหนด → ถังขยะ
    var fcut = addDays_(dateStr_(now), -s.file_retention_days);
    readLeaves_().forEach(function (l) {
      if (l.file_id && l.end_date && l.end_date < fcut) {
        try { DriveApp.getFileById(l.file_id).setTrashed(true); } catch (e) { /* ไฟล์ถูกลบไปแล้ว */ }
        updateRow_('Leaves', l._row, { file_id: '' });
      }
    });
    // 3) error เมื่อวาน → คนดูแลระบบ
    var y = addDays_(dateStr_(now), -1);
    var errs = readTable_('Errors').filter(function (r) { return String(r.ts).slice(0, 10) === y; });
    if (errs.length && s.admin_line_user_ids.length) {
      s.admin_line_user_ids.forEach(function (id) {
        pushText_(id, '⚠️ ระบบเข้างาน: มี error เมื่อวาน ' + errs.length + ' รายการ ดูแท็บ Errors ในชีต\nล่าสุด: ' + errs[errs.length - 1].message.slice(0, 200), 'normal');
      });
    }
  });
}

function runSafe_(name, fn) {
  try { fn(); } catch (e) { logError_('CRON', name, '', e); }
}
