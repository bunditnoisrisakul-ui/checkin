/**
 * Checkin.gs — สถานะวันนี้ เข้า/ออกงาน ประวัติ และทีมวันนี้
 */

var LOG_TAIL_ROWS = 800;     // พอสำหรับ ~2 สัปดาห์ของพนักงาน 20 คน
var HISTORY_TAIL_ROWS = 6000; // พอสำหรับ 60 วันย้อนหลังแบบเผื่อเหลือ

/* ---------- อ่าน Log ---------- */

function parseLogRow_(r) {
  return {
    _row: r._row, event_id: r.event_id, request_id: r.request_id, emp_code: r.emp_code,
    type: r.type, ts: parseTs_(r.server_ts), work_date: normDate_(r.work_date),
    lat: r.lat, lng: r.lng, ua: r.user_agent, result: r.result, flags: r.flags
  };
}

function readLog_(tail) {
  return readTable_('Log', tail ? { tail: tail } : null).map(parseLogRow_)
    .filter(function (e) { return e.ts && KIND_LABEL[e.type]; });
}

/** สถานะรอบทำงานปัจจุบันของพนักงาน: off | working | on_break */
function empSession_(log, empCode, now, s) {
  return sessionState_(log.filter(function (e) { return e.emp_code === empCode; }), now, s.checkout_pair_max_hr);
}

function allowedBreakMin_(shift, s) { return (shift.break_min || 0) + (s.break_grace_min || 0); }

/* ---------- QR ---------- */

function qrSecret_() {
  var sec = prop_('QR_SECRET');
  if (!sec) { sec = Utilities.getUuid() + Utilities.getUuid(); setProp_('QR_SECRET', sec); }
  return sec;
}

function staticQrToken_() {
  var bytes = Utilities.computeHmacSha256Signature('main:v1', qrSecret_());
  return base32_(bytes).slice(0, 8);
}

function qrStatus_(token, s) {
  if (s.qr_mode === 'off') return 'off';
  var t = String(token || '').trim().toUpperCase();
  if (!t) return 'none';
  return t === staticQrToken_() ? 'ok' : 'invalid';
}

function checkinUrl_(s) {
  return 'https://liff.line.me/' + s.liff_id + '?p=checkin&s=main&t=' + staticQrToken_();
}

/* ---------- ลาที่อนุมัติแล้วของวันหนึ่ง ---------- */

function approvedLeavesOn_(leaves, types, empCode, dateS) {
  return leaves.filter(function (l) {
    return l.emp_code === empCode && l.status === 'approved' &&
           l.start_date <= dateS && dateS <= l.end_date;
  }).map(function (l) {
    return { name_th: (types[l.leave_type] || {}).name_th || l.leave_type, half: l.half, leave_type: l.leave_type };
  });
}

function readLeaves_() {
  return readTable_('Leaves').map(function (r) {
    r.start_date = normDate_(r.start_date);
    r.end_date = normDate_(r.end_date);
    r.days = parseNum_(r.days, 0);
    return r;
  });
}

function readAdjustments_() {
  return readTable_('Adjustments').map(function (r) {
    r.work_date = normDate_(r.work_date);
    r.status = (r.status || '').toLowerCase();
    r.action = (r.action || '').toLowerCase();
    return r;
  });
}

/* ---------- status ---------- */

function apiStatus_(data, ctx) {
  var s = getSettings_(), emp = ctx.emp, now = new Date();
  var shift = empShift_(emp);
  var log = readLog_(LOG_TAIL_ROWS);
  var ss = empSession_(log, emp.emp_code, now, s);
  var open = ss.state !== 'off';
  var workDate = open ? ss.workDate : pickWorkDateForIn_(shift, now, s.checkin_window_min);
  var win = shiftWindow_(shift, workDate);
  var today = dropMistakenOut_(log.filter(function (e) { return e.emp_code === emp.emp_code && e.work_date === workDate; }))
    .sort(function (a, b) { return a.ts - b.ts; });
  var hasIn = today.some(function (e) { return e.type === 'in'; });
  var info = dayInfo_(shift, workDate, getHolidays_());
  var allowBreak = allowedBreakMin_(shift, s);
  // ลาครึ่งวันที่อนุมัติแล้ว: เลื่อนเวลาที่ต้องมา/เวลาที่กลับได้
  var amLeave = false, expEnd = win.end;
  approvedLeavesOn_(readLeaves_(), getLeaveTypes_(), emp.emp_code, workDate).forEach(function (l) {
    if (l.half === 'am') amLeave = true;
    if (l.half === 'pm') expEnd = halfStarts_(shift, workDate).amEnd;
  });

  var firstIn = today.filter(function (e) { return e.type === 'in'; })[0];

  return {
    emp: { name: emp.name, nickname: emp.nickname, role: emp.role },
    shop: s.shop_name,
    site: s.site,
    maxAccuracy: s.max_accuracy_m,
    qrMode: s.qr_mode,
    qrStatus: data.qrToken ? qrStatus_(data.qrToken, s) : (s.qr_mode === 'off' ? 'off' : 'none'),
    now: timeStr_(now),
    workDate: workDate,
    shift: { name: shift.name, start: shift.start, end: shift.end, breakMin: shift.break_min },
    dayOff: !info.work,
    holiday: info.holiday,
    state: ss.state,                         // off | working | on_break
    allowed: allowedKinds_(ss, shift),              // ปุ่มที่กดได้ตอนนี้
    next: ss.state === 'off' ? 'in' : ss.state === 'on_break' ? 'break_in' : 'out',
    openSince: ss.inEv ? timeStr_(ss.inEv.ts) : null,
    breakAllowMin: allowBreak,
    breakSince: ss.breakOutEv ? timeStr_(ss.breakOutEv.ts) : null,
    breakSinceMs: ss.breakOutEv ? ss.breakOutEv.ts.getTime() : null,
    serverMs: now.getTime(),
    suggestMissingIn: !open && !hasIn && now >= win.end,   // เลิกกะแล้วแต่ไม่มีเวลาเข้า → เสนอเวลาออก
    noInYet: !open && !hasIn && now > new Date(win.start.getTime() + win.durMin * 30000),   // เลยครึ่งกะ: ปุ่มหลักยังเป็นเข้างาน
    events: today.map(function (e) {
      var o = { type: e.type, time: timeStr_(e.ts), result: e.result, flagText: flagText_(splitList_(e.flags)) };
      if (e.type === 'in') { // เข้างานรอบสองของวันไม่นับสาย
        var arr = e === firstIn ? arrival_(shift, workDate, e.ts, s.late_grace_min, amLeave) : { late: 0, halfAbsent: false };
        o.lateMin = arr.late; o.halfAbsent = arr.halfAbsent && info.work;
      }
      if (e.type === 'out' && e.ts < expEnd) o.earlyMin = Math.floor((expEnd - e.ts) / 60000);
      if (e.type === 'break_in') {
        var bo = today.filter(function (x) { return x.type === 'break_out' && x.ts < e.ts; }).pop();
        if (bo) { o.breakMin = Math.floor((e.ts - bo.ts) / 60000); o.breakOver = Math.max(0, o.breakMin - allowBreak); }
      }
      return o;
    })
  };
}

/* ---------- checkin ---------- */

function apiCheckin_(data, ctx) {
  if (!ctx.requestId) throw new AppError('BAD_REQUEST', 'คำขอไม่สมบูรณ์ ลองเปิดหน้าใหม่');
  var cache = CacheService.getScriptCache();
  var cacheKey = 'req_' + ctx.requestId;
  var prev = cache.get(cacheKey);
  if (prev) return JSON.parse(prev);

  return withLock_(function () {
    var s = getSettings_(), emp = ctx.emp, now = new Date();
    var shift = empShift_(emp);
    var log = readLog_(LOG_TAIL_ROWS);

    var dup = log.filter(function (e) { return e.request_id === ctx.requestId; })[0];
    if (dup) return resultFromEvent_(dup, s, shift);

    var ss = empSession_(log, emp.emp_code, now, s);
    var allowed = allowedKinds_(ss, shift);
    var flags = [];
    // ปุ่มที่ผู้ใช้กด (kind) ถ้าไม่ส่งมา = ปุ่มหลักของสถานะนั้น
    var kind = data.kind || data.expectKind || (ss.state === 'off' ? 'in' : ss.state === 'on_break' ? 'break_in' : 'out');
    if (data.forceOut && ss.state === 'off') { kind = 'out'; allowed = ['out']; flags.push('missing_in'); }
    if (!KIND_LABEL[kind]) throw new AppError('BAD_REQUEST', 'คำสั่งไม่ถูกต้อง');
    if (allowed.indexOf(kind) < 0) {
      var why = ss.state === 'off' ? 'ยังไม่ได้กดเข้างาน'
        : ss.state === 'on_break' ? 'ตอนนี้พักอยู่ (ออกไปพักเที่ยงเมื่อ ' + timeStr_(ss.breakOutEv.ts) + ')'
        : kind === 'break_out' ? (ss.breakTaken ? 'วันนี้พักไปแล้ว' : 'เข้างานช่วงบ่าย ไม่มีพักเที่ยง') : 'คุณกดเข้างานไปแล้วเมื่อ ' + timeStr_(ss.inEv ? ss.inEv.ts : ss.last.ts);
      throw new AppError('STATE_CHANGED', why, null, { state: ss.state, allowed: allowed });
    }
    var open = ss.state !== 'off' ? (ss.inEv || ss.last) : null;

    var workDate;
    if (kind === 'in') {
      workDate = pickWorkDateForIn_(shift, now, s.checkin_window_min);
      var w = shiftWindow_(shift, workDate);
      var opens = new Date(w.start.getTime() - s.checkin_window_min * 60000);
      if (now < opens) {
        throw new AppError('TOO_EARLY', 'ยังเข้างานไม่ได้ เข้างานได้ตั้งแต่ ' + timeStr_(opens));
      }
    } else if (open) {
      workDate = ss.workDate;
      var mins = Math.floor((now - open.ts) / 60000);
      if (kind === 'out' && mins < s.min_work_min && !data.confirmEarly) {
        throw new AppError('NEED_CONFIRM', 'คุณเพิ่งกดเข้างานเมื่อ ' + timeStr_(open.ts) + ' (' + mins + ' นาทีที่แล้ว) จะออกงานเลยไหม',
          null, { since: timeStr_(open.ts) });
      }
    } else {
      workDate = pickWorkDateForOut_(shift, now);
    }

    var info = dayInfo_(shift, workDate, getHolidays_());
    if (kind === 'in' && !info.work) flags.push('off_day');

    var qr = qrStatus_(data.qrToken, s);
    var loc = data.lat === null || data.lat === undefined ? null
      : { lat: Number(data.lat), lng: Number(data.lng), accuracy: Number(data.accuracy) };
    var site = s.site;
    if (kind === 'break_in' && s.break_in_radius_m > 0 && s.break_in_radius_m < site.radius_m) {
      site = { lat: site.lat, lng: site.lng, radius_m: s.break_in_radius_m }; // กลับจากพักเที่ยงต้องอยู่ในร้านจริง
    }
    var gps = gpsStatus_(loc, site, s.max_accuracy_m);
    var dec = decide_(qr, gps.status, s);

    if (dec.result === 'block') throw blockError_(dec.code, gps, loc);
    if (dec.flag) flags.push(dec.flag);

    // สัญญาณผิดปกติ (ติดธง ไม่บล็อก)
    if (loc && loc.accuracy > 0 && loc.accuracy < 2) flags.push('gps_suspect');
    var clientTs = Number(data.clientTs);
    if (clientTs && Math.abs(clientTs - now.getTime()) > 5 * 60000) flags.push('clock_skew');
    if (loc && ctx.ua) {
      var key = loc.lat.toFixed(6) + ',' + loc.lng.toFixed(6);
      var same = log.some(function (e) {
        return e.emp_code !== emp.emp_code && now - e.ts < 2 * 60000 && e.ua === ctx.ua &&
               e.lat && (Number(e.lat).toFixed(6) + ',' + Number(e.lng).toFixed(6)) === key;
      });
      if (same) flags.push('same_device');
    }

    if (kind === 'break_in' && ss.breakOutEv) {
      var took = Math.floor((now - ss.breakOutEv.ts) / 60000);
      if (took > allowedBreakMin_(shift, s)) flags.push('break_over');
      if (s.break_short_min > 0 && took < s.break_short_min) flags.push('break_short');
    }
    var row = {
      event_id: newId_('CK'), request_id: ctx.requestId, emp_code: emp.emp_code, line_user_id: ctx.sub,
      type: kind, server_ts: tsStr_(now), client_ts: clientTs ? tsStr_(new Date(clientTs)) : '',
      work_date: workDate, shift_id: shift.shift_id,
      lat: loc ? loc.lat.toFixed(6) : '', lng: loc ? loc.lng.toFixed(6) : '',
      accuracy_m: loc ? Math.round(loc.accuracy) : '', distance_m: gps.distance === null ? '' : gps.distance,
      qr_status: qr, gps_status: gps.status, result: flags.length ? 'flagged' : 'ok',
      flags: flags.join(','), user_agent: ctx.ua
    };
    appendRow_('Log', row);

    var resp = resultFromEvent_(parseLogRow_(row), s, shift);
    cache.put(cacheKey, JSON.stringify(resp), 21600);
    return resp;
  });
}

function blockError_(code, gps, loc) {
  var msg = {
    OUTSIDE_AREA: 'อยู่ห่างร้าน ' + fmtDistance_(gps.distance) + ' ต้องอยู่ที่ร้านจึงจะลงเวลาได้',
    GPS_POOR: 'GPS ยังไม่แม่นพอ (คลาดเคลื่อน ±' + fmtDistance_(loc ? loc.accuracy : null) + ') ลองออกมาใกล้หน้าร้าน แล้วกดใหม่ ถ้าเป็น iPhone ให้เปิด "ตำแหน่งที่แม่นยำ" ของ LINE',
    GPS_DENIED: 'ยังไม่ได้อนุญาตให้ LINE ใช้ตำแหน่ง',
    NEED_QR: 'ต้องสแกน QR ที่ร้านก่อนเข้างาน',
    QR_INVALID: 'QR นี้ใช้ไม่ได้แล้ว ให้สแกน QR ที่ติดอยู่ที่ร้าน'
  }[code] || 'เข้างานไม่ได้';
  return new AppError(code, msg, code === 'GPS_DENIED' || code === 'GPS_POOR' ? 'gps_help' : 'adjust');
}

function fmtDistance_(m) {
  if (m === null || m === undefined || isNaN(m)) return '-';
  return m >= 1000 ? (Math.round(m / 100) / 10) + ' กม.' : Math.round(m) + ' ม.';
}

function resultFromEvent_(e, s, shift) {
  var r = { eventId: e.event_id, kind: e.type, time: timeStr_(e.ts), workDate: e.work_date,
            result: e.result, flags: splitList_(e.flags), flagText: flagText_(splitList_(e.flags)), lateMin: 0,
            breakAllowMin: allowedBreakMin_(shift, s) };
  if (e.type === 'break_out') r.breakUntil = timeStr_(new Date(e.ts.getTime() + r.breakAllowMin * 60000));
  if (e.type === 'break_in') {
    var bo = readLog_(LOG_TAIL_ROWS).filter(function (x) {
      return x.emp_code === e.emp_code && x.type === 'break_out' && x.work_date === e.work_date && x.ts < e.ts;
    }).sort(function (a, b) { return a.ts - b.ts; }).pop();
    if (bo) { r.breakMin = Math.floor((e.ts - bo.ts) / 60000); r.breakOver = Math.max(0, r.breakMin - r.breakAllowMin); }
  }
  if (e.type === 'in') {
    var again = readLog_(LOG_TAIL_ROWS).some(function (x) {
      return x.emp_code === e.emp_code && x.type === 'in' && x.work_date === e.work_date && x.ts < e.ts;
    });
    if (!again) {
      var am = approvedLeavesOn_(readLeaves_(), getLeaveTypes_(), e.emp_code, e.work_date).some(function (l) { return l.half === 'am'; });
      var arr = arrival_(shift, e.work_date, e.ts, s.late_grace_min, am);
      r.lateMin = arr.late;
      r.halfAbsent = arr.halfAbsent && r.flags.indexOf('off_day') < 0;
    }
  }
  return r;
}

/* ---------- สรุปรายวัน (ใช้ร่วมกัน: ประวัติ ทีมวันนี้ รีพอร์ต การเตือน) ---------- */

/**
 * คืน { [emp_code]: { [date]: dayRecord } }
 * opts = { from, to, empCodes?: [], logTail?: n }
 */
function computeRange_(opts) {
  var s = getSettings_(), shifts = getShifts_(), holidays = getHolidays_(), types = getLeaveTypes_();
  var now = new Date();
  var emps = getEmployees_().filter(function (e) { return !opts.empCodes || opts.empCodes.indexOf(e.emp_code) >= 0; });
  var log = readLog_(opts.logTail);
  var adjs = readAdjustments_().filter(function (a) { return a.status === 'approved'; });
  var leaves = readLeaves_();

  var idx = {};
  var put = function (k, v) { (idx[k] = idx[k] || []).push(v); };
  log.forEach(function (e) {
    if (e.work_date >= opts.from && e.work_date <= opts.to) put('L|' + e.emp_code + '|' + e.work_date, e);
  });
  adjs.forEach(function (a) { put('A|' + a.emp_code + '|' + a.work_date, a); });

  var out = {};
  emps.forEach(function (emp) {
    var shift = empShift_(emp, true);
    out[emp.emp_code] = {};
    // ไม่ประเมินวันก่อนเริ่มใช้ระบบ / ก่อนเริ่มงาน / หลังวันสุดท้ายของพนักงาน
    var from = [opts.from, s.system_start_date, normDate_(emp.start_date)].filter(String).sort().pop();
    var to = [opts.to, normDate_(emp.end_date)].filter(String).sort()[0];
    var n = daysBetween_(from, to);
    for (var i = 0; i <= n; i++) {
      var d = addDays_(from, i);
      out[emp.emp_code][d] = computeDay_({
        date: d, now: now, shift: shift, holidays: holidays, s: s,
        events: idx['L|' + emp.emp_code + '|' + d] || [],
        adjustments: idx['A|' + emp.emp_code + '|' + d] || [],
        leaves: approvedLeavesOn_(leaves, types, emp.emp_code, d)
      });
    }
  });
  return out;
}

function dayForClient_(r) {
  return {
    date: r.work_date, code: r.code, status: r.status,
    in: r.first_in ? timeStr_(r.first_in) : null, out: r.last_out ? timeStr_(r.last_out) : null,
    lateMin: r.late_min, halfAbsent: r.half_absent, earlyMin: r.early_leave_min, hours: r.work_hours, ot: r.ot_hours,
    holiday: r.holiday, flags: r.flags, flagText: flagText_(r.flags), adjusted: r.adjusted,
    breakStart: r.break_start ? timeStr_(r.break_start) : null, breakEnd: r.break_end ? timeStr_(r.break_end) : null,
    breakMin: r.break_min, breakOver: r.break_over_min,
    breakNowMin: r.break_start && !r.break_end ? Math.floor((new Date() - r.break_start) / 60000) : null
  };
}

/* ---------- history ---------- */

function apiHistory_(data, ctx) {
  var s = getSettings_(), emp = ctx.emp;
  var today = dateStr_(new Date());
  var from = addDays_(today, -59);
  var days = computeRange_({ from: from, to: today, empCodes: [emp.emp_code], logTail: HISTORY_TAIL_ROWS })[emp.emp_code];
  var list = Object.keys(days).sort().reverse().map(function (d) { return dayForClient_(days[d]); })
    .filter(function (d) { return d.code !== 'off' && d.code !== 'closed' && d.code !== 'upcoming'; });

  var types = getLeaveTypes_();
  var myLeaves = readLeaves_().filter(function (l) { return l.emp_code === emp.emp_code && l.end_date >= from; })
    .sort(function (a, b) { return a.start_date < b.start_date ? 1 : -1; })
    .map(function (l) {
      return { id: l.leave_id, type: (types[l.leave_type] || {}).name_th || l.leave_type,
               start: l.start_date, end: l.end_date, half: l.half, days: l.days, status: l.status,
               note: l.decision_note, canCancel: canCancelLeave_(l, today) };
    });
  var myAdjs = readAdjustments_().filter(function (a) { return a.emp_code === emp.emp_code && a.work_date >= from; })
    .map(function (a) {
      return { id: a.adj_id, date: a.work_date, action: a.action, time: a.time, status: a.status, note: a.decision_note };
    });
  return { days: list, leaves: myLeaves, adjustments: myAdjs, adjustBackdateDays: s.adjust_backdate_days, today: today };
}

/* ---------- team.today ---------- */

function apiTeamToday_(data, ctx) {
  requireApprover_(ctx.emp);
  var today = dateStr_(new Date());
  var emps = getEmployees_().filter(function (e) { return e.status === 'active'; });
  var days = computeRange_({ from: today, to: today, logTail: LOG_TAIL_ROWS });
  var members = emps.map(function (e) {
    var r = (days[e.emp_code] || {})[today]; // ไม่มี = ยังไม่ถึงวันเริ่มใช้ระบบ หรือวันเริ่มงานของคนนี้
    var d = r ? dayForClient_(r) : null;
    return { code: e.emp_code, name: displayName_(e), day: d, bound: !!e.line_user_id };
  });
  return { today: today, members: members, pending: pendingRequests_() };
}

function pendingRequests_() {
  var emps = {};
  getEmployees_().forEach(function (e) { emps[e.emp_code] = e; });
  var types = getLeaveTypes_();
  var out = [];
  readLeaves_().forEach(function (l) {
    if (l.status !== 'pending') return;
    out.push({ id: l.leave_id, kind: 'leave', name: emps[l.emp_code] ? displayName_(emps[l.emp_code]) : l.emp_code,
               title: ((types[l.leave_type] || {}).name_th || l.leave_type) + ' ' + l.days + ' วัน',
               detail: fmtRange_(l.start_date, l.end_date, l.half), at: l.requested_at });
  });
  readAdjustments_().forEach(function (a) {
    if (a.status !== 'pending') return;
    out.push({ id: a.adj_id, kind: 'adjust', name: emps[a.emp_code] ? displayName_(emps[a.emp_code]) : a.emp_code,
               title: ADJ_LABEL[a.action] + ' ' + a.time, detail: fmtDateTh_(a.work_date), at: a.created_at });
  });
  return out.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
}

var ADJ_LABEL = { add_in: 'เพิ่มเวลาเข้า', add_out: 'เพิ่มเวลาออก', fix_in: 'แก้เวลาเข้า', fix_out: 'แก้เวลาออก',
                  void: 'ยกเลิกเวลาทั้งวัน', offsite: 'ทำงานนอกสถานที่' };

var ADJ_LABEL_MY = { add_in: 'အလုပ်ဝင်ချိန် ထည့်ခြင်း', add_out: 'အလုပ်ဆင်းချိန် ထည့်ခြင်း', fix_in: 'အလုပ်ဝင်ချိန် ပြင်ခြင်း', fix_out: 'အလုပ်ဆင်းချိန် ပြင်ခြင်း',
                     void: 'အချိန် ပယ်ဖျက်ခြင်း', offsite: 'ဆိုင်ပြင်ပ အလုပ်' };

/** วันที่แบบ 28/12/2026 สำหรับข้อความภาษาพม่า */
function fmtRangeMy_(start, end, half) {
  var f = function (d) { return d.split('-').reverse().join('/'); };
  return (start === end ? f(start) : f(start) + ' – ' + f(end)) + (half === 'am' ? ' (မနက်ပိုင်း)' : half === 'pm' ? ' (နေ့လယ်ပိုင်း)' : '');
}

var TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function fmtDateTh_(d) {
  if (!d) return '';
  var a = d.split('-');
  return (+a[2]) + ' ' + TH_MONTHS[+a[1] - 1] + ' ' + String(+a[0] + 543).slice(2);
}

function fmtRange_(start, end, half) {
  var h = half === 'am' ? ' (ครึ่งเช้า)' : half === 'pm' ? ' (ครึ่งบ่าย)' : '';
  return (start === end ? fmtDateTh_(start) : fmtDateTh_(start) + ' – ' + fmtDateTh_(end)) + h;
}
