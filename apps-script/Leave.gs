/**
 * Leave.gs — ลางาน ยอดวันลา ขอแก้เวลา และการอนุมัติ
 */

var MAX_FILE_BYTES = 5 * 1024 * 1024;

/* ---------- ยอดวันลา ---------- */

function quotaFor_(empCode, type, year, quotas) {
  var o = quotas.filter(function (q) { return q.emp_code === empCode && q.leave_type === type.leave_type && q.year === String(year); })[0];
  if (o) return parseNum_(o.quota_days, 0);
  return type.quota; // null = ไม่จำกัด
}

function balances_(empCode, year, leaves) {
  var types = getLeaveTypes_();
  var quotas = readTable_('LeaveQuota').map(function (q) { q.year = String(q.year).trim(); return q; });
  var y = String(year);
  return Object.keys(types).filter(function (k) { return types[k].active; }).map(function (k) {
    var t = types[k], used = 0, pending = 0;
    leaves.forEach(function (l) {
      if (l.emp_code !== empCode || l.leave_type !== k) return;
      var n = decodeByYear_(l.days_by_year)[y] || 0;
      if (l.status === 'approved') used += n;
      else if (l.status === 'pending') pending += n;
    });
    var q = quotaFor_(empCode, t, y, quotas);
    return {
      leave_type: k, name: t.name_th, quota: q, used: used, pending: pending,
      remaining: q === null ? null : round2_(q - used - pending),
      allowHalf: t.allow_half_day, requireFileOver: t.require_file_over_days,
      advanceDays: t.advance_days, backdateDays: t.backdate_days
    };
  });
}

function apiBalance_(data, ctx) {
  var year = Number(data.year) || Number(dateStr_(new Date()).slice(0, 4));
  return { year: year, note: getSettings_().leave_note, types: balances_(ctx.emp.emp_code, year, readLeaves_()) };
}

/* ---------- ตรวจคำขอลา (ใช้ทั้ง preview และ create) ---------- */

function evaluateLeave_(data, emp, leaves) {
  var types = getLeaveTypes_();
  var t = types[data.leave_type];
  if (!t || !t.active) throw new AppError('BAD_TYPE', 'ไม่พบประเภทการลานี้');
  var start = normDate_(data.start_date), end = normDate_(data.end_date || data.start_date);
  if (!start || !end || end < start) throw new AppError('BAD_DATE', 'วันที่ไม่ถูกต้อง');
  if (daysBetween_(start, end) > 60) throw new AppError('BAD_DATE', 'ลาได้ครั้งละไม่เกิน 60 วัน แยกส่งเป็นหลายใบ');
  var half = data.half === 'am' || data.half === 'pm' ? data.half : 'full';
  if (half !== 'full' && start !== end) throw new AppError('BAD_DATE', 'ลาครึ่งวันเลือกได้วันเดียว');
  if (half !== 'full' && !t.allow_half_day) throw new AppError('BAD_DATE', t.name_th + ' ลาครึ่งวันไม่ได้');

  var today = dateStr_(new Date());
  var dateErr = checkLeaveDate_(t, start, today);
  if (dateErr) throw new AppError(dateErr.code, dateErr.message);

  var shift = empShift_(emp);
  var cnt = leaveDays_(shift, start, end, half, getHolidays_());
  if (cnt.total === 0) throw new AppError('NO_WORKDAY', 'ช่วงที่เลือกไม่มีวันทำงาน จึงไม่ต้องลา');

  var mine = { start_date: start, end_date: end, half: half };
  var clash = leaves.filter(function (l) {
    return l.emp_code === emp.emp_code && (l.status === 'pending' || l.status === 'approved') && leavesConflict_(mine, l);
  })[0];
  if (clash) {
    throw new AppError('OVERLAP', 'มีใบลาวันที่ ' + fmtRange_(clash.start_date, clash.end_date, clash.half) + ' อยู่แล้ว');
  }

  // ยอดคงเหลือแยกตามปี
  var bals = {}, over = false, afterText = [];
  Object.keys(cnt.byYear).forEach(function (y) {
    var b = balances_(emp.emp_code, y, leaves).filter(function (x) { return x.leave_type === t.leave_type; })[0];
    bals[y] = b;
    var pre = Object.keys(cnt.byYear).length > 1 ? 'ปี ' + (+y + 543) + ': ' : '';
    if (b.remaining !== null) {
      var after = round2_(b.remaining - cnt.byYear[y]);
      if (after < 0) over = true;
      afterText.push(pre + 'เหลือ ' + after + ' วัน');
    } else {
      afterText.push(pre + 'รวมปีนี้ ' + round2_(b.used + b.pending + cnt.byYear[y]) + ' วัน');
    }
  });

  var warnings = [];
  var log = readLog_(HISTORY_TAIL_ROWS);
  var checked = cnt.dates.filter(function (d) {
    return log.some(function (e) { return e.emp_code === emp.emp_code && e.work_date === d; });
  });
  if (checked.length) {
    warnings.push(half === 'full'
      ? 'มีบันทึกเข้างานแล้วในวันที่ ' + checked.map(fmtDateTh_).join(', ') + ' ถ้าอนุมัติ วันนั้นจะนับเป็นวันลา'
      : 'มีบันทึกเข้างานแล้วในวันนั้น');
  }

  var unpaid = Object.keys(types).filter(function (k) {
    return types[k].active && types[k].quota === null && /unpaid|ไม่รับ/i.test(k + types[k].name_th);
  })[0] || null;

  return {
    type: t, start: start, end: end, half: half, days: cnt.total, byYear: cnt.byYear,
    requireFile: t.require_file_over_days > 0 && cnt.total > t.require_file_over_days,
    overQuota: over, afterText: afterText.join(' · ') || 'ไม่จำกัดจำนวนวัน',
    warnings: warnings, unpaidType: over && unpaid !== t.leave_type ? unpaid : null,
    unpaidName: unpaid && types[unpaid] ? types[unpaid].name_th : null
  };
}

function apiLeavePreview_(data, ctx) {
  var ev = evaluateLeave_(data, ctx.emp, readLeaves_());
  return {
    days: ev.days, afterText: ev.afterText, requireFile: ev.requireFile, overQuota: ev.overQuota,
    warnings: ev.warnings, unpaidType: ev.unpaidType, unpaidName: ev.unpaidName,
    range: fmtRange_(ev.start, ev.end, ev.half)
  };
}

function apiLeaveCreate_(data, ctx) {
  var emp = ctx.emp;
  if (!String(data.reason || '').trim() && data.leave_type !== 'sick') {
    throw new AppError('NEED_REASON', 'ใส่เหตุผลสั้น ๆ ด้วย');
  }
  var cache = CacheService.getScriptCache(), cacheKey = 'req_' + ctx.requestId;
  var prev = ctx.requestId && cache.get(cacheKey);
  if (prev) return JSON.parse(prev);
  return withLock_(function () {
    var leaves = readLeaves_();
    var ev = evaluateLeave_(data, emp, leaves);
    if (ev.overQuota) {
      throw new AppError('OVER_QUOTA', 'วันลาไม่พอ (' + ev.afterText + ')' +
        (ev.unpaidName ? ' เปลี่ยนเป็น "' + ev.unpaidName + '" ได้' : ''), ev.unpaidType ? 'unpaid' : null,
        { unpaidType: ev.unpaidType });
    }
    if (ev.requireFile && !data.file) {
      throw new AppError('NEED_FILE', ev.type.name_th + ' เกิน ' + ev.type.require_file_over_days + ' วัน ต้องแนบไฟล์ (เช่น ใบรับรองแพทย์)');
    }
    var fileId = data.file ? saveAttachment_(data.file, emp, ev.start) : '';
    var auto = emp.role === 'approver';
    var now = tsStr_(new Date());
    var row = {
      leave_id: newId_('L'), emp_code: emp.emp_code, leave_type: ev.type.leave_type,
      start_date: ev.start, end_date: ev.end, half: ev.half, days: ev.days,
      days_by_year: encodeByYear_(ev.byYear), reason: String(data.reason || '').slice(0, 500),
      file_id: fileId, status: auto ? 'approved' : 'pending', requested_at: now,
      decided_at: auto ? now : '', decided_by: auto ? 'อนุมัติอัตโนมัติ (ผู้อนุมัติส่งเอง)' : '', decision_note: ''
    };
    appendRow_('Leaves', row);
    if (!auto) {
      notifyRequest_(row.leave_id, '📝 ' + displayName_(emp) + ' ขอ' + ev.type.name_th,
        [fmtRange_(ev.start, ev.end, ev.half), ev.days + ' วัน · ' + ev.afterText, row.reason ? 'เหตุผล: ' + row.reason : '',
         fileId ? '📎 มีไฟล์แนบ' : ''].filter(String));
    }
    var resp = { leave_id: row.leave_id, days: ev.days, status: row.status, range: fmtRange_(ev.start, ev.end, ev.half) };
    if (ctx.requestId) cache.put(cacheKey, JSON.stringify(resp), 21600);
    return resp;
  });
}

function saveAttachment_(file, emp, dateS) {
  var b64 = String(file.b64 || '').replace(/^data:[^,]+,/, '');
  if (b64.length * 0.75 > MAX_FILE_BYTES) throw new AppError('FILE_TOO_BIG', 'ไฟล์ใหญ่เกิน 5 MB');
  var mime = String(file.mime || '');
  if (!/^image\/|^application\/pdf$/.test(mime)) throw new AppError('FILE_TYPE', 'แนบได้เฉพาะรูปภาพหรือ PDF');
  var bytes = Utilities.base64Decode(b64);
  var name = dateS + '_' + emp.emp_code + '_' + String(file.name || 'file').replace(/[^\w.\-ก-๙]/g, '_').slice(-60);
  var blob = Utilities.newBlob(bytes, mime, name);
  return attachmentFolder_(dateS.slice(0, 4)).createFile(blob).getId();
}

/** โฟลเดอร์ Drive ของไฟล์แนบ: <ชื่อร้าน> ไฟล์แนบระบบเข้างาน/<ปี> (ไม่แชร์ใคร) */
function attachmentFolder_(year) {
  var rootId = prop_('ATTACH_FOLDER_ID'), root;
  try { root = rootId ? DriveApp.getFolderById(rootId) : null; } catch (e) { root = null; }
  if (!root) {
    root = DriveApp.createFolder(getSettings_().shop_name + ' – ไฟล์แนบระบบเข้างาน');
    setProp_('ATTACH_FOLDER_ID', root.getId());
  }
  var it = root.getFoldersByName(year);
  return it.hasNext() ? it.next() : root.createFolder(year);
}

function canCancelLeave_(l, today) {
  if (l.status === 'pending') return true;
  return l.status === 'approved' && l.start_date > today;
}

function apiLeaveCancel_(data, ctx) {
  return withLock_(function () {
    var l = readLeaves_().filter(function (x) { return x.leave_id === data.leave_id && x.emp_code === ctx.emp.emp_code; })[0];
    if (!l) throw new AppError('NOT_FOUND', 'ไม่พบใบลานี้');
    if (!canCancelLeave_(l, dateStr_(new Date()))) {
      throw new AppError('CANNOT_CANCEL', 'ยกเลิกเองไม่ได้แล้ว (เลยวันลาหรือถูกตัดสินแล้ว) ติดต่อผู้อนุมัติ');
    }
    var wasApproved = l.status === 'approved';
    updateRow_('Leaves', l._row, { status: 'cancelled', decided_at: tsStr_(new Date()), decision_note: 'ผู้ขอยกเลิกเอง' });
    if (wasApproved && ctx.emp.role !== 'approver') {
      notifyApprovers_('↩️ ' + displayName_(ctx.emp) + '\nยกเลิกวันลา ' + fmtRange_(l.start_date, l.end_date, l.half) + ' แล้ว', 'normal');
    }
    return { leave_id: l.leave_id, status: 'cancelled' };
  });
}

/* ---------- ขอแก้เวลา ---------- */

function apiAdjustCreate_(data, ctx) {
  var s = getSettings_(), emp = ctx.emp;
  var action = String(data.action || '');
  if (['add_in', 'add_out', 'fix_in', 'fix_out'].indexOf(action) < 0) throw new AppError('BAD_ACTION', 'เลือกสิ่งที่ต้องการแก้');
  var date = normDate_(data.work_date), time = normTime_(data.time);
  if (!date || !time) throw new AppError('BAD_DATE', 'วันหรือเวลาไม่ถูกต้อง');
  var today = dateStr_(new Date());
  if (date > today) throw new AppError('BAD_DATE', 'แก้เวลาล่วงหน้าไม่ได้');
  if (daysBetween_(date, today) > s.adjust_backdate_days) {
    throw new AppError('TOO_LATE', 'ขอแก้ย้อนหลังได้ไม่เกิน ' + s.adjust_backdate_days + ' วัน ติดต่อผู้อนุมัติ');
  }
  var reason = String(data.reason || '').trim();
  if (reason.length < 3) throw new AppError('NEED_REASON', 'ใส่เหตุผลด้วย เช่น "ลืมกดตอนเข้าร้าน"');

  return withLock_(function () {
    var dupe = readAdjustments_().filter(function (a) {
      return a.emp_code === emp.emp_code && a.work_date === date && a.action === action && a.status === 'pending';
    })[0];
    if (dupe) throw new AppError('DUPLICATE', 'มีคำขอแบบนี้ของวันนั้นรออนุมัติอยู่แล้ว');
    var auto = emp.role === 'approver';
    var now = tsStr_(new Date());
    var row = {
      adj_id: newId_('A'), emp_code: emp.emp_code, work_date: date, action: action, time: time,
      reason: reason.slice(0, 300), requested_by: emp.emp_code, status: auto ? 'approved' : 'pending',
      approved_by: auto ? 'อนุมัติอัตโนมัติ (ผู้อนุมัติส่งเอง)' : '', created_at: now, decided_at: auto ? now : ''
    };
    appendRow_('Adjustments', row);
    if (!auto) {
      notifyRequest_(row.adj_id, '🕘 ' + displayName_(emp) + ' ขอ' + ADJ_LABEL[action],
        [fmtDateTh_(date) + ' เวลา ' + time, 'เหตุผล: ' + row.reason]);
    }
    return { adj_id: row.adj_id, status: row.status };
  });
}

/* ---------- อนุมัติ ---------- */

function findRequest_(id) {
  if (/^L-/.test(id)) {
    var l = readLeaves_().filter(function (x) { return x.leave_id === id; })[0];
    return l ? { kind: 'leave', row: l, sheet: 'Leaves', emp_code: l.emp_code } : null;
  }
  if (/^A-/.test(id)) {
    var a = readAdjustments_().filter(function (x) { return x.adj_id === id; })[0];
    return a ? { kind: 'adjust', row: a, sheet: 'Adjustments', emp_code: a.emp_code } : null;
  }
  return null;
}

function apiApproveGet_(data, ctx) {
  requireApprover_(ctx.emp);
  var req = findRequest_(String(data.id || ''));
  if (!req) throw new AppError('NOT_FOUND', 'ไม่พบคำขอนี้');
  var emp = empByCode_(req.emp_code) || { name: req.emp_code, emp_code: req.emp_code };
  var r = req.row, out = { id: data.id, kind: req.kind, name: displayName_(emp), status: r.status };
  if (req.kind === 'leave') {
    var types = getLeaveTypes_();
    var year = r.start_date.slice(0, 4);
    var bal = balances_(r.emp_code, year, readLeaves_()).filter(function (b) { return b.leave_type === r.leave_type; })[0];
    out.title = 'ขอ' + ((types[r.leave_type] || {}).name_th || r.leave_type);
    out.lines = [
      ['วันที่', fmtRange_(r.start_date, r.end_date, r.half)],
      ['จำนวน', r.days + ' วัน'],
      ['เหตุผล', r.reason || '-'],
      ['ปี ' + (+year + 543), bal ? (bal.quota === null ? 'ลาไปแล้ว ' + bal.used + ' วัน · รออนุมัติ ' + bal.pending + ' วัน'
        : 'ใช้แล้ว ' + bal.used + ' · รออนุมัติ ' + bal.pending + ' · เหลือ ' + bal.remaining) : '-'],
      ['ส่งเมื่อ', r.requested_at]
    ];
    out.hasFile = !!r.file_id;
  } else {
    var dayLog = readLog_(HISTORY_TAIL_ROWS).filter(function (e) { return e.emp_code === r.emp_code && e.work_date === r.work_date; })
      .map(function (e) { return (e.type === 'in' ? 'เข้า ' : 'ออก ') + timeStr_(e.ts) + (e.flags ? ' (' + flagText_(splitList_(e.flags)) + ')' : ''); });
    out.title = ADJ_LABEL[r.action];
    out.lines = [
      ['วันที่', fmtDateTh_(r.work_date)],
      ['เวลาที่ขอ', r.time],
      ['เหตุผล', r.reason || '-'],
      ['บันทึกเดิมของวันนั้น', dayLog.length ? dayLog.join(' · ') : 'ไม่มี'],
      ['ส่งเมื่อ', r.created_at]
    ];
  }
  if (r.status !== 'pending') out.decided = (r.decided_by || r.approved_by || '') + ' ' + (r.decided_at || '');
  return out;
}

function apiApproveFile_(data, ctx) {
  var req = findRequest_(String(data.id || ''));
  if (!req || req.kind !== 'leave' || !req.row.file_id) throw new AppError('NOT_FOUND', 'ไม่พบไฟล์แนบ');
  if (ctx.emp.role !== 'approver' && ctx.emp.emp_code !== req.emp_code) throw new AppError('FORBIDDEN', 'ไม่มีสิทธิ์ดูไฟล์นี้');
  var f = DriveApp.getFileById(req.row.file_id);
  var blob = f.getBlob();
  return { name: f.getName(), mime: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) };
}

function apiApproveDecide_(data, ctx) {
  requireApprover_(ctx.emp);
  var decision = data.decision === 'approve' ? 'approved' : data.decision === 'reject' ? 'rejected' : '';
  if (!decision) throw new AppError('BAD_REQUEST', 'เลือกอนุมัติหรือไม่อนุมัติ');
  var note = String(data.note || '').trim().slice(0, 300);
  if (decision === 'rejected' && !note) throw new AppError('NEED_REASON', 'ใส่เหตุผลที่ไม่อนุมัติด้วย');

  return withLock_(function () {
    var req = findRequest_(String(data.id || ''));
    if (!req) throw new AppError('NOT_FOUND', 'ไม่พบคำขอนี้');
    if (req.row.status !== 'pending') throw new AppError('ALREADY', 'คำขอนี้ถูกตัดสินไปแล้ว (' + req.row.status + ')');
    if (req.emp_code === ctx.emp.emp_code) throw new AppError('FORBIDDEN', 'อนุมัติคำขอของตัวเองไม่ได้');
    var now = tsStr_(new Date()), by = displayName_(ctx.emp);
    if (req.kind === 'leave') {
      updateRow_('Leaves', req.row._row, { status: decision, decided_at: now, decided_by: by, decision_note: note });
    } else {
      updateRow_('Adjustments', req.row._row, { status: decision, approved_by: by, decided_at: now, decision_note: note });
    }
    var emp = empByCode_(req.emp_code);
    if (emp && emp.line_user_id) {
      var what = req.kind === 'leave'
        ? 'ลา ' + fmtRange_(req.row.start_date, req.row.end_date, req.row.half)
        : ADJ_LABEL[req.row.action] + ' ' + fmtDateTh_(req.row.work_date) + ' ' + req.row.time;
      var whatMy = req.kind === 'leave'
        ? 'ခွင့် ' + fmtRangeMy_(req.row.start_date, req.row.end_date, req.row.half)
        : ADJ_LABEL_MY[req.row.action] + ' ' + fmtRangeMy_(req.row.work_date, req.row.work_date) + ' ' + req.row.time;
      pushStaff_(emp, (decision === 'approved' ? '✅ อนุมัติแล้ว\n' : '❌ ไม่อนุมัติ\n') + what +
        (note ? '\n' + (decision === 'approved' ? 'หมายเหตุ: ' : 'เหตุผล: ') + note : ''),
        (decision === 'approved' ? '✅ ခွင့်ပြုပြီး\n' : '❌ ခွင့်မပြုပါ\n') + whatMy, 'normal');
    }
    return { id: data.id, status: decision };
  });
}
