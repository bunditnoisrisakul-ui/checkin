/**
 * Logic.gs — ตรรกะล้วน ไม่แตะ Sheet / LINE / Drive
 * ทุกฟังก์ชันในไฟล์นี้รันได้ทั้งใน Apps Script และ Node (ดู tests/logic.test.js)
 * เวลาทั้งหมดคิดเป็นเวลาไทย (UTC+7 ไม่มี DST) โดยไม่พึ่ง timezone ของเครื่องที่รัน
 */

var TZ_OFFSET_MS = 7 * 3600 * 1000;
var DOW_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/* ---------- วันที่และเวลา ---------- */

function pad2_(n) { return (n < 10 ? '0' : '') + n; }

function bkkParts_(d) {
  var t = new Date(d.getTime() + TZ_OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(),
           hh: t.getUTCHours(), mi: t.getUTCMinutes(), ss: t.getUTCSeconds(), dow: t.getUTCDay() };
}

/** Date → 'YYYY-MM-DD' (เวลาไทย) */
function dateStr_(d) { var p = bkkParts_(d); return p.y + '-' + pad2_(p.m) + '-' + pad2_(p.d); }

/** Date → 'HH:MM' (เวลาไทย) */
function timeStr_(d) { var p = bkkParts_(d); return pad2_(p.hh) + ':' + pad2_(p.mi); }

/** Date → 'YYYY-MM-DD HH:MM:SS' (เวลาไทย) ใช้เก็บลงชีตเป็นข้อความ */
function tsStr_(d) { var p = bkkParts_(d); return dateStr_(d) + ' ' + pad2_(p.hh) + ':' + pad2_(p.mi) + ':' + pad2_(p.ss); }

/** 'YYYY-MM-DD HH:MM[:SS]' (เวลาไทย) → Date */
function parseTs_(s) {
  if (s instanceof Date) return s;
  var m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - TZ_OFFSET_MS);
}

/** วันที่ + 'HH:MM' (เวลาไทย) → Date */
function at_(dateS, hhmm) {
  var a = dateS.split('-'), b = hhmm.split(':');
  return new Date(Date.UTC(+a[0], +a[1] - 1, +a[2], +b[0], +b[1]) - TZ_OFFSET_MS);
}

function addDays_(dateS, n) {
  var a = dateS.split('-');
  var t = new Date(Date.UTC(+a[0], +a[1] - 1, +a[2] + n));
  return t.getUTCFullYear() + '-' + pad2_(t.getUTCMonth() + 1) + '-' + pad2_(t.getUTCDate());
}

function dowOf_(dateS) { var a = dateS.split('-'); return new Date(Date.UTC(+a[0], +a[1] - 1, +a[2])).getUTCDay(); }

/** จำนวนวันจาก a ถึง b (b - a) */
function daysBetween_(a, b) {
  var x = a.split('-'), y = b.split('-');
  return Math.round((Date.UTC(+y[0], +y[1] - 1, +y[2]) - Date.UTC(+x[0], +x[1] - 1, +x[2])) / 86400000);
}

/**
 * รับวันที่ได้หลายแบบ: Date, '2026-12-09', '9/12/2026', '9/12/2569' (พ.ศ.) → 'YYYY-MM-DD' หรือ ''
 */
function normDate_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : dateStr_(v);
  var s = String(v).trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) {
    var y = +m[1]; if (y > 2400) y -= 543;
    return y + '-' + pad2_(+m[2]) + '-' + pad2_(+m[3]);
  }
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) {
    var yy = +m[3]; if (yy > 2400) yy -= 543;
    return yy + '-' + pad2_(+m[2]) + '-' + pad2_(+m[1]);
  }
  return '';
}

/** '9:00' / '09:00' / '09:00:00' → '09:00' หรือ '' */
function normTime_(v) {
  var m = String(v === null || v === undefined ? '' : v).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m || +m[1] > 23 || +m[2] > 59) return '';
  return pad2_(+m[1]) + ':' + m[2];
}

function parseBool_(v) {
  if (v === true) return true;
  var s = String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  return ['true', '1', 'yes', 'y', 'ใช่', 'จริง', '✓'].indexOf(s) >= 0;
}

function parseNum_(v, dflt) {
  var s = String(v === null || v === undefined ? '' : v).replace(/,/g, '').trim();
  if (s === '') return dflt;
  var n = Number(s);
  return isNaN(n) ? dflt : n;
}

function splitList_(v) {
  return String(v || '').split(/[,\s]+/).map(function (x) { return x.trim(); }).filter(String);
}

function round2_(n) { return Math.round(n * 100) / 100; }

/* ---------- กะ ---------- */

/**
 * shift = { shift_id, start:'09:00', end:'18:00', crosses_midnight:bool, work_days:['MON',...], break_min }
 * คืน { start:Date, end:Date, durMin }
 */
function shiftWindow_(shift, workDate) {
  var start = at_(workDate, shift.start);
  var end = at_(workDate, shift.end);
  if (shift.crosses_midnight || end <= start) end = new Date(end.getTime() + 86400000);
  return { start: start, end: end, durMin: Math.round((end - start) / 60000) };
}

/**
 * วันนี้เป็นวันทำงานของกะนี้ไหม
 * holidays = { 'YYYY-MM-DD': { name, shop_closed } }
 */
function dayInfo_(shift, dateS, holidays) {
  var h = holidays && holidays[dateS];
  var closed = !!(h && h.shop_closed);
  var inDays = !!shift && shift.work_days.indexOf(DOW_CODES[dowOf_(dateS)]) >= 0;
  return { work: inDays && !closed, closed: closed, holiday: h ? h.name : '' };
}

/**
 * วันทำงานของการเข้างาน: เลือกกะ (เมื่อวาน / วันนี้ / พรุ่งนี้) ที่ now อยู่ในช่วง
 * [เริ่มกะ - windowMin, เลิกกะ] โดยเลือกกะที่เริ่มทีหลังสุด ถ้าไม่มีให้ถือเป็นวันนี้
 */
function pickWorkDateForIn_(shift, now, windowMin) {
  var today = dateStr_(now);
  var cands = [addDays_(today, 1), today, addDays_(today, -1)];
  for (var i = 0; i < cands.length; i++) {
    var w = shiftWindow_(shift, cands[i]);
    if (now >= new Date(w.start - windowMin * 60000) && now <= w.end) return cands[i];
  }
  return today;
}

/** วันทำงานของการออกงานที่ไม่มีขาเข้า: กะที่เริ่มแล้วและยังไม่เลยเวลาเลิก + 6 ชม. */
function pickWorkDateForOut_(shift, now) {
  var today = dateStr_(now);
  var cands = [today, addDays_(today, -1)];
  for (var i = 0; i < cands.length; i++) {
    var w = shiftWindow_(shift, cands[i]);
    if (now >= w.start && now <= new Date(w.end.getTime() + 6 * 3600000)) return cands[i];
  }
  return today;
}

/** เวลา 'HH:MM' ของวันทำงาน → Date (กะข้ามเที่ยงคืน: เวลาที่ก่อนเริ่มกะเกิน 6 ชม. คือของวันถัดไป) */
function timeOnWorkDate_(workDate, hhmm, shift) {
  var t = at_(workDate, hhmm);
  if (shift) {
    var w = shiftWindow_(shift, workDate);
    if (w.end - w.start > 0 && dateStr_(w.end) !== workDate && t < new Date(w.start - 6 * 3600000)) {
      t = new Date(t.getTime() + 86400000);
    }
  }
  return t;
}

/**
 * ลาครึ่งวัน: ลาเช้า → ต้องเข้างานตอนเริ่มครึ่งบ่าย, ลาบ่าย → เลิกงานตอนจบครึ่งเช้า
 * ถ้ากะกำหนด half_at (เช่น 13:00) ครึ่งเช้าจบที่ half_at − เวลาพัก ไม่งั้นใช้กึ่งกลางกะ
 */
function halfStarts_(shift, workDate) {
  var w = shiftWindow_(shift, workDate);
  if (shift.half_at) {
    var pm = timeOnWorkDate_(workDate, shift.half_at, shift);
    return { pmStart: pm, amEnd: new Date(pm.getTime() - (shift.break_min || 0) * 60000) };
  }
  var mid = new Date(w.start.getTime() + w.durMin * 30000);
  return { pmStart: mid, amEnd: mid };
}

/** นาทีที่สาย: นับจากเวลาเริ่มกะ เมื่อเลยช่วงผ่อนผันแล้ว (เข้า 09:14, grace 5 → สาย 14) */
function lateMinutes_(firstIn, expectedStart, graceMin) {
  var diff = Math.floor((firstIn - expectedStart) / 60000);
  return diff > graceMin ? diff : 0;
}

/* ---------- ตำแหน่ง และ QR ---------- */

function haversineM_(lat1, lng1, lat2, lng2) {
  var R = 6371000, toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad, dLng = (lng2 - lng1) * toRad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * loc = { lat, lng, accuracy } (null = ไม่ได้อนุญาตตำแหน่ง)
 * site = { lat, lng, radius_m }, maxAccuracy
 * คืน { status: ok|outside|poor|denied, distance }
 */
function gpsStatus_(loc, site, maxAccuracy) {
  if (!loc || loc.lat === null || loc.lat === undefined || loc.lat === '' || isNaN(Number(loc.lat))) {
    return { status: 'denied', distance: null };
  }
  var acc = Number(loc.accuracy) || 9999;
  var d = Math.round(haversineM_(Number(loc.lat), Number(loc.lng), site.lat, site.lng));
  if (acc > maxAccuracy) return { status: 'poor', distance: d };
  if (d > site.radius_m + Math.min(acc, 50)) return { status: 'outside', distance: d };
  return { status: 'ok', distance: d };
}

/**
 * ตัดสินผลจาก QR + GPS (ร้านสาขาเดียว)
 *   qr: ok | none | invalid | off
 *   gps: ok | outside | poor | denied
 *   s: { outside_mode: flag|block|off, qr_fail_mode: flag|block }
 * คืน { result: ok|flagged|block, flag?, code? }
 */
function decide_(qr, gps, s) {
  if (qr === 'off') {
    if (gps === 'ok') return { result: 'ok' };
    if (s.outside_mode === 'off') return { result: 'ok' };
    if (s.outside_mode === 'block') return { result: 'block', code: gpsCode_(gps) };
    return { result: 'flagged', flag: 'gps_' + gps };
  }
  if (qr === 'ok') {
    // ตึกแถว: สแกน QR ที่ร้านได้แปลว่าอยู่ที่ร้าน GPS ไม่แม่นจึงไม่ติดธง
    if (gps === 'ok' || gps === 'poor') return { result: 'ok' };
    return { result: 'flagged', flag: 'gps_' + gps };
  }
  // ไม่มี QR หรือ QR ใช้ไม่ได้
  if (gps === 'ok') {
    if (s.qr_fail_mode === 'block') return { result: 'block', code: qr === 'invalid' ? 'QR_INVALID' : 'NEED_QR' };
    return { result: 'flagged', flag: qr === 'invalid' ? 'qr_invalid' : 'no_qr' };
  }
  return { result: 'block', code: qr === 'invalid' ? 'QR_INVALID' : gpsCode_(gps) };
}

function gpsCode_(gps) {
  return { outside: 'OUTSIDE_AREA', poor: 'GPS_POOR', denied: 'GPS_DENIED' }[gps] || 'GPS_POOR';
}

var B32_ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** bytes (Apps Script คืนเลข -128..127) → base32 ไม่มี padding */
function base32_(bytes) {
  var bits = 0, value = 0, out = '';
  for (var i = 0; i < bytes.length; i++) {
    value = (value << 8) | (bytes[i] & 0xff);
    bits += 8;
    while (bits >= 5) { out += B32_[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32_[(value << (5 - bits)) & 31];
  return out;
}

/* ---------- การลา ---------- */

/**
 * นับวันลา: นับเฉพาะวันทำงานของกะ ไม่นับวันที่ร้านปิด ครึ่งวัน = 0.5 (ใช้ได้กับวันเดียว)
 * คืน { total, byYear: { '2026': 2 }, dates: [...] }
 */
function leaveDays_(shift, startDate, endDate, half, holidays) {
  var out = { total: 0, byYear: {}, dates: [] };
  var n = daysBetween_(startDate, endDate);
  if (n < 0 || n > 366) return out;
  for (var i = 0; i <= n; i++) {
    var d = addDays_(startDate, i);
    if (!dayInfo_(shift, d, holidays).work) continue;
    var v = (half === 'am' || half === 'pm') ? 0.5 : 1;
    out.total += v;
    var y = d.slice(0, 4);
    out.byYear[y] = (out.byYear[y] || 0) + v;
    out.dates.push(d);
  }
  return out;
}

/** '2026:2;2027:1' ↔ { '2026': 2, '2027': 1 } */
function encodeByYear_(obj) {
  return Object.keys(obj).sort().map(function (k) { return k + ':' + obj[k]; }).join(';');
}
function decodeByYear_(s) {
  var o = {};
  String(s || '').split(';').forEach(function (p) {
    var kv = p.split(':');
    if (kv.length === 2 && kv[0]) o[kv[0].trim()] = Number(kv[1]) || 0;
  });
  return o;
}

/**
 * ตรวจว่าวันเริ่มลาอยู่ในช่วงที่ส่งได้
 * type = { advance_days, backdate_days }
 * คืน null ถ้าผ่าน หรือ { code, message }
 */
function checkLeaveDate_(type, startDate, today) {
  var diff = daysBetween_(today, startDate); // บวก = อนาคต
  if (diff < 0) {
    if (-diff > (type.backdate_days || 0)) {
      return { code: 'TOO_LATE', message: type.backdate_days
        ? 'ส่งย้อนหลังได้ไม่เกิน ' + type.backdate_days + ' วัน'
        : 'ลาประเภทนี้ส่งย้อนหลังไม่ได้' };
    }
    return null;
  }
  if (diff < (type.advance_days || 0)) {
    return { code: 'TOO_SOON', message: 'ต้องส่งล่วงหน้าอย่างน้อย ' + type.advance_days + ' วัน' };
  }
  return null;
}

function rangesOverlap_(aStart, aEnd, bStart, bEnd) { return aStart <= bEnd && bStart <= aEnd; }

/** ครึ่งวันชนกันได้ถ้าเป็นเช้ากับบ่ายในวันเดียวกัน */
function leavesConflict_(a, b) {
  if (!rangesOverlap_(a.start_date, a.end_date, b.start_date, b.end_date)) return false;
  var ah = a.half || 'full', bh = b.half || 'full';
  if (ah !== 'full' && bh !== 'full' && ah !== bh) return false;
  return true;
}

/* ---------- สถานะรอบทำงาน (เข้า → พัก → กลับ → ออก) ---------- */

/**
 * events: event ของพนักงานคนเดียว [{ type, ts, work_date }]
 * คืน { state: off|working|on_break, workDate, inEv, breakOutEv, breakTaken, last }
 */
function sessionState_(events, now, pairMaxHr) {
  var sorted = events.slice().sort(function (a, b) { return a.ts - b.ts; });
  var last = sorted[sorted.length - 1] || null;
  if (!last || last.type === 'out' || now - last.ts > pairMaxHr * 3600000) return { state: 'off', last: last };
  var lastOutIdx = -1;
  sorted.forEach(function (e, i) { if (e.type === 'out') lastOutIdx = i; });
  var sess = sorted.slice(lastOutIdx + 1).filter(function (e) { return e.work_date === last.work_date; });
  var inEv = sess.filter(function (e) { return e.type === 'in'; })[0] || null;
  return {
    state: last.type === 'break_out' ? 'on_break' : 'working',
    workDate: last.work_date, inEv: inEv, last: last,
    breakOutEv: last.type === 'break_out' ? last : null,
    breakTaken: sess.some(function (e) { return e.type === 'break_out'; })
  };
}

/**
 * กดเวลาออกโดยไม่มีเวลาเข้า แล้วค่อยกดเข้างานทีหลังในวันเดียวกัน = กดผิด (เช่น มาตอนเที่ยง)
 * ไม่เอาเวลาออกนั้นมาคิด แต่ยังเก็บไว้ใน Log
 */
function dropMistakenOut_(events) {
  return events.filter(function (e) {
    return !(e.type === 'out' && splitList_(e.flags).indexOf('missing_in') >= 0 &&
      events.some(function (x) { return x.type === 'in' && x.ts > e.ts; }));
  });
}

/** ปุ่มที่กดได้ในแต่ละสถานะ */
function allowedKinds_(ss, shift) {
  if (ss.state === 'off') return ['in'];
  if (ss.state === 'on_break') return ['break_in', 'out'];
  return ss.breakTaken || (ss.inEv && isAfternoonIn_(shift, ss.workDate, ss.inEv.ts)) ? ['out'] : ['break_out', 'out'];
}

/**
 * เวลาเข้าครั้งแรกของวัน → สายกี่นาที และไม่มาครึ่งเช้าหรือเปล่า
 * มาตั้งแต่ 12:00: ตัดเป็นช่วงบ่าย นับสายจาก 13:00 (ลาครึ่งเช้าแล้ว = ไม่ถือว่าไม่มา)
 */
function arrival_(shift, workDate, ts, graceMin, amLeave) {
  var pm = isAfternoonIn_(shift, workDate, ts);
  var from = amLeave || pm ? halfStarts_(shift, workDate).pmStart : shiftWindow_(shift, workDate).start;
  return { late: lateMinutes_(ts, from, graceMin), halfAbsent: pm && !amLeave };
}

/** เข้างานตั้งแต่ครึ่งเช้าจบ (กะร้าน = 12:00) → ทำแค่ช่วงบ่าย ไม่มีพักเที่ยง */
function isAfternoonIn_(shift, workDate, ts) {
  return !!shift && ts >= halfStarts_(shift, workDate).amEnd;
}

var KIND_LABEL = { in: 'เข้างาน', out: 'ออกงาน', break_out: 'ออกไปพักเที่ยง', break_in: 'กลับจากพักเที่ยง' };

/* ---------- สรุปรายวัน ---------- */

var STATUS_LABEL = {
  ok: 'ปกติ', late: 'สาย', leave: 'ลา', half: 'ลาครึ่งวัน', half_absent: 'ไม่มาครึ่งเช้า', off: 'วันหยุด', closed: 'ร้านปิด',
  absent: 'ขาด', missing_out: 'ลืมออก', on_break: 'พักอยู่', missing_in: 'ลืมเข้า', working: 'กำลังทำงาน',
  not_yet: 'ยังไม่เข้า', upcoming: 'ยังไม่ถึงเวลา', offsite: 'นอกสถานที่', offday_work: 'ทำงานวันหยุด'
};

var FLAG_LABEL = {
  gps_outside: 'อยู่นอกพื้นที่', gps_denied: 'ไม่ได้อนุญาตตำแหน่ง', gps_poor: 'GPS ไม่แม่น',
  no_qr: 'ไม่ได้สแกน QR', qr_invalid: 'QR ใช้ไม่ได้', off_day: 'เข้างานวันหยุด',
  missing_in: 'ไม่มีขาเข้า', gps_suspect: 'GPS ผิดปกติ', clock_skew: 'เวลามือถือไม่ตรง',
  same_device: 'เครื่องเดียวกันหลายคน', break_over: 'พักเกินเวลา', no_break: 'ไม่ได้ลงเวลาพัก', break_short: 'พักสั้นผิดปกติ'
};

function flagText_(flags) {
  return flags.map(function (f) { return FLAG_LABEL[f] || f; }).join(', ');
}

/**
 * p = {
 *   date, now:Date, shift, holidays,
 *   events: [{ type:'in'|'out', ts:Date, flags:'a,b' }],
 *   adjustments: [{ action, time }]  (เฉพาะที่อนุมัติแล้ว)
 *   leaves: [{ name_th, half }]       (เฉพาะที่อนุมัติแล้ว ที่ครอบวันนี้)
 *   s: { late_grace_min, ot_min_after_shift, checkout_pair_max_hr }
 * }
 */
function computeDay_(p) {
  var s = p.s, shift = p.shift, date = p.date, now = p.now;
  var info = dayInfo_(shift, date, p.holidays);
  var win = shift ? shiftWindow_(shift, date) : null;
  var adjs = p.adjustments || [];
  var voided = adjs.some(function (a) { return a.action === 'void'; });
  var offsite = adjs.some(function (a) { return a.action === 'offsite'; });
  var ins = [], outs = [], bOuts = [], bIns = [], flags = {};

  if (!voided) {
    dropMistakenOut_(p.events || []).forEach(function (e) {
      ({ in: ins, out: outs, break_out: bOuts, break_in: bIns }[e.type] || []).push(e.ts);
      splitList_(e.flags).forEach(function (f) { flags[f] = 1; });
    });
  }
  var fixIn = null, fixOut = null;
  adjs.forEach(function (a) {
    var hhmm = normTime_(a.time);
    if (!hhmm) return;
    var t = timeOnWorkDate_(date, hhmm, shift);
    if (a.action === 'add_in' || a.action === 'fix_in') fixIn = t;
    if (a.action === 'add_out' || a.action === 'fix_out') fixOut = t;
  });
  if (fixIn) delete flags.missing_in;

  var minOf = function (arr) { return arr.length ? new Date(Math.min.apply(null, arr)) : null; };
  var maxOf = function (arr) { return arr.length ? new Date(Math.max.apply(null, arr)) : null; };
  var firstIn = fixIn || minOf(ins);
  var lastOut = fixOut || maxOf(outs);
  if (firstIn && lastOut && lastOut <= firstIn && !fixOut) lastOut = null;

  var leaves = p.leaves || [];
  var full = null, halfL = null;
  leaves.forEach(function (l) { if (l.half === 'am' || l.half === 'pm') halfL = l; else full = l; });

  // พักเที่ยง: ออกไปพักเที่ยงครั้งแรก กับกลับจากพักเที่ยงครั้งแรกหลังจากนั้น
  var bOut = minOf(bOuts), bIn = null;
  if (bOut) bIn = minOf(bIns.filter(function (t) { return t > bOut; }));
  var allowedBreak = (shift ? shift.break_min || 0 : 0) + (s.break_grace_min || 0);

  var r = {
    work_date: date, scheduled: info.work, closed: info.closed, holiday: info.holiday,
    first_in: firstIn, last_out: lastOut, late_min: 0, early_leave_min: 0,
    work_hours: 0, ot_hours: 0, code: '', status: '', leave_name: '',
    leave_days: 0, flags: [], adjusted: adjs.length > 0,
    half_absent: false, break_start: bOut, break_end: bIn, break_min: null, break_over_min: 0
  };
  if (bOut && bIn) {
    r.break_min = Math.floor((bIn - bOut) / 60000);
    if (s.break_short_min > 0 && r.break_min < s.break_short_min) flags.break_short = 1;
    if (r.break_min > allowedBreak) { r.break_over_min = r.break_min - allowedBreak; flags.break_over = 1; }
  } else if (bOut && !bIn && now - bOut > allowedBreak * 60000 && !lastOut) {
    r.break_over_min = Math.floor((now - bOut) / 60000) - allowedBreak; // ยังพักอยู่และเกินแล้ว
    flags.break_over = 1;
  }

  var expStart = win ? win.start : null, expEnd = win ? win.end : null;
  if (win && halfL) {
    var hs = halfStarts_(shift, date);
    if (halfL.half === 'am') expStart = hs.pmStart; else expEnd = hs.amEnd;
  }

  if (info.work && !full && firstIn && expStart) {
    var arr = arrival_(shift, date, firstIn, s.late_grace_min, !!halfL && halfL.half === 'am');
    r.late_min = arr.late;
    r.half_absent = arr.halfAbsent && !halfL; // ลาครึ่งบ่ายแล้วมาบ่าย: ไม่ตัดซ้ำ
  }
  if (info.work && !full && lastOut && expEnd && lastOut < expEnd) {
    r.early_leave_min = Math.floor((expEnd - lastOut) / 60000);
  }
  if (firstIn && lastOut) {
    // ออกไปพักเที่ยงแล้วไม่กลับ แต่มีเวลาออก → นับงานถึงตอนออกไปพักเที่ยง
    var workEnd = bOut && !bIn && bOut < lastOut ? bOut : lastOut;
    var spanH = (workEnd - firstIn) / 3600000;
    var brk;
    if (r.break_min !== null) brk = r.break_min / 60;                 // หักตามเวลาพักจริง
    else if (bOut) brk = 0;
    else brk = (shift && spanH > 5 && !isAfternoonIn_(shift, date, firstIn)) ? (shift.break_min || 0) / 60 : 0; // ไม่ได้ลงเวลาพัก → หักตามกะ
    if (!bOut && shift && shift.break_min && spanH > 5 && !isAfternoonIn_(shift, date, firstIn) && !halfL && !adjs.length && s.require_break_punch) flags.no_break = 1;
    r.work_hours = round2_(Math.max(0, spanH - brk));
    if (!info.work) {
      r.ot_hours = r.work_hours;
    } else if (win && lastOut > new Date(win.end.getTime() + s.ot_min_after_shift * 60000)) {
      r.ot_hours = round2_((lastOut - win.end) / 3600000);
    }
  }

  var pairMaxMs = (s.checkout_pair_max_hr || 16) * 3600000;
  var code;
  if (full) {
    code = 'leave'; r.leave_name = full.name_th; r.leave_days = info.work ? 1 : 0;
  } else if (!firstIn && !lastOut) {
    if (!info.work) code = info.closed ? 'closed' : 'off';
    else if (offsite) code = 'offsite';
    else if (!win || now < expStart) code = halfL ? 'half' : 'upcoming';
    else if (now < expEnd) code = 'not_yet';
    else code = 'absent';
  } else if (firstIn && !lastOut) {
    var stillOpen = now - firstIn < pairMaxMs && (!win || now < new Date(win.end.getTime() + 3 * 3600000));
    code = !stillOpen ? 'missing_out' : bOut && !bIn ? 'on_break' : 'working';
  } else if (!firstIn && lastOut) {
    code = 'missing_in';
  } else if (!info.work) {
    code = 'offday_work';
  } else if (halfL) {
    code = 'half';
  } else if (r.half_absent) {
    code = 'half_absent';
  } else {
    code = r.late_min > 0 ? 'late' : 'ok';
  }
  if (halfL && !full) { r.leave_name = halfL.name_th; r.leave_days = info.work ? 0.5 : 0; }

  r.code = code;
  r.status = code === 'leave' ? 'ลา-' + r.leave_name
           : code === 'half' && r.late_min > 0 ? 'ลาครึ่งวัน·สาย'
           : code === 'half_absent' && r.late_min > 0 ? 'ไม่มาครึ่งเช้า·สาย'
           : STATUS_LABEL[code];
  r.flags = Object.keys(flags);
  return r;
}

/* Node export สำหรับเทสต์ (Apps Script ไม่มี module จึงข้ามบรรทัดนี้) */
if (typeof module !== 'undefined') {
  module.exports = {
    dateStr_: dateStr_, timeStr_: timeStr_, tsStr_: tsStr_, parseTs_: parseTs_, at_: at_,
    addDays_: addDays_, daysBetween_: daysBetween_, normDate_: normDate_, normTime_: normTime_,
    parseBool_: parseBool_, parseNum_: parseNum_, shiftWindow_: shiftWindow_, dayInfo_: dayInfo_,
    pickWorkDateForIn_: pickWorkDateForIn_, pickWorkDateForOut_: pickWorkDateForOut_,
    timeOnWorkDate_: timeOnWorkDate_, lateMinutes_: lateMinutes_, halfStarts_: halfStarts_, haversineM_: haversineM_,
    gpsStatus_: gpsStatus_, decide_: decide_, base32_: base32_, leaveDays_: leaveDays_,
    encodeByYear_: encodeByYear_, decodeByYear_: decodeByYear_, checkLeaveDate_: checkLeaveDate_,
    leavesConflict_: leavesConflict_, computeDay_: computeDay_, sessionState_: sessionState_, allowedKinds_: allowedKinds_
  };
}
