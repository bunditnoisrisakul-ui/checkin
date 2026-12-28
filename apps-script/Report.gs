/**
 * Report.gs — รีพอร์ตรายเดือน และปิดงวด
 * รันซ้ำได้: ถ้าแท็บเดือนนั้นยังไม่ปิดงวด จะเขียนทับ ถ้าปิดแล้วจะสร้างฉบับใหม่ _r2, _r3 …
 */

var REPORT_FONT = 'Sarabun';

function monthRange_(ym) {
  var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  var from = ym + '-01';
  var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: from, to: ym + '-' + pad2_(last) };
}

function reportSheetsFor_(ym) {
  return ss_().getSheets().filter(function (sh) {
    return sh.getName() === 'Report_' + ym || sh.getName().indexOf('Report_' + ym + '_r') === 0;
  });
}

function isClosed_(sh) { return String(sh.getRange('B2').getValue()).indexOf('ปิดงวดแล้ว') === 0; }

function buildMonthlyReport_(ym) {
  clearMemo_();
  var range = monthRange_(ym);
  var today = dateStr_(new Date());
  var to = range.to < today ? range.to : today;
  if (range.from > today) throw new Error('เดือนนี้ยังไม่เริ่ม');

  var emps = getEmployees_();
  var types = getLeaveTypes_();
  var data = computeRange_({ from: range.from, to: to });

  // เลือกแท็บที่จะเขียน
  var existing = reportSheetsFor_(ym).sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  var latest = existing[existing.length - 1];
  var sh;
  if (latest && !isClosed_(latest)) {
    sh = latest;
    sh.clear();
  } else {
    var name = latest ? 'Report_' + ym + '_r' + (existing.length + 1) : 'Report_' + ym;
    sh = ss_().insertSheet(name);
  }

  var empRows = emps.filter(function (e) {
    var days = data[e.emp_code];
    return e.status === 'active' || Object.keys(days).some(function (d) { return days[d].first_in || days[d].last_out; });
  });

  // ตารางรายวัน
  var daily = [['วันที่', 'รหัส', 'ชื่อ', 'กะ', 'เข้า', 'ออกไปพักเที่ยง', 'กลับจากพักเที่ยง', 'ออก', 'สาย (นาที)', 'พัก (นาที)', 'พักเกิน (นาที)',
                'ออกก่อน (นาที)', 'ชั่วโมงทำงาน', 'OT (ชม.)', 'สถานะ', 'วันหยุดพิเศษ', 'ติดธง', 'แก้เวลา']];
  var summary = {};
  var leaveCols = Object.keys(types);
  empRows.forEach(function (e) {
    var sm = summary[e.emp_code] = { worked: 0, lateN: 0, lateMin: 0, absent: 0, halfN: 0, missing: 0, ot: 0, offday: 0, flagged: 0, leave: {}, brkN: 0, brkMin: 0 };
    Object.keys(data[e.emp_code]).sort().forEach(function (d) {
      var r = data[e.emp_code][d];
      var show = r.scheduled || r.first_in || r.last_out || r.code === 'leave';
      if (show) {
        daily.push([d, e.emp_code, displayName_(e), e.shift_id,
          r.first_in ? timeStr_(r.first_in) : '', r.break_start ? timeStr_(r.break_start) : '',
          r.break_end ? timeStr_(r.break_end) : '', r.last_out ? timeStr_(r.last_out) : '',
          r.late_min || '', r.break_min === null ? '' : r.break_min, r.break_over_min || '',
          r.early_leave_min || '', r.work_hours || '', r.ot_hours || '',
          r.status, r.holiday, flagText_(r.flags), r.adjusted ? 'Y' : '']);
      }
      // มาครึ่งวันนับ 0.5 เพื่อให้ มาทำงาน + ขาด + ลา = 1 วันเสมอ
      if (r.first_in || r.last_out) sm.worked += r.half_absent ? 0.5 : r.code === 'leave' ? 0 : 1 - r.leave_days;
      if (r.late_min > 0) { sm.lateN++; sm.lateMin += r.late_min; }
      if (r.break_over_min > 0) { sm.brkN++; sm.brkMin += r.break_over_min; }
      if (r.code === 'absent') sm.absent += 1 - r.leave_days;
      if (r.half_absent) { sm.absent += 0.5; sm.halfN++; }
      if (r.code === 'missing_out' || r.code === 'missing_in') sm.missing++;
      if (r.code === 'offday_work') sm.offday++;
      if (r.flags.length) sm.flagged++;
      sm.ot = round2_(sm.ot + r.ot_hours);
      if (r.leave_days) {
        var lt = leaveTypeOfDay_(r, types);
        if (lt) sm.leave[lt] = (sm.leave[lt] || 0) + r.leave_days;
      }
    });
  });

  var shop = getSettings_().shop_name;
  sh.getRange('A1').setValue(shop + ' — รีพอร์ตเข้างาน ' + thMonthName_(ym)).setFontSize(14).setFontWeight('bold');
  sh.getRange('A2').setValue('สถานะ');
  sh.getRange('B2').setValue('ยังไม่ปิดงวด · สร้างเมื่อ ' + tsStr_(new Date()) + (to < range.to ? ' (ข้อมูลถึง ' + to + ')' : ''));

  var r0 = 4;
  sh.getRange(r0, 1).setValue('สรุปรายคน').setFontWeight('bold');
  var sumHead = ['รหัส', 'ชื่อ', 'วันที่มาทำงาน', 'มาสาย (ครั้ง)', 'สายรวม (นาที)', 'พักเกิน (ครั้ง)', 'พักเกินรวม (นาที)', 'ขาด (วัน)', 'ไม่มาครึ่งเช้า (ครั้ง)', 'ลืมเข้า/ออก (ครั้ง)']
    .concat(leaveCols.map(function (k) { return types[k].name_th + ' (วัน)'; }))
    .concat(['รวมวันลา (วัน)'])
    .concat(['ทำงานวันหยุด (วัน)', 'OT (ชม.)', 'วันที่ติดธง']);
  var sumRows = [sumHead].concat(empRows.map(function (e) {
    var sm = summary[e.emp_code];
    return [e.emp_code, displayName_(e), sm.worked, sm.lateN, sm.lateMin, sm.brkN, sm.brkMin, sm.absent, sm.halfN, sm.missing]
      .concat(leaveCols.map(function (k) { return sm.leave[k] || 0; }))
      .concat([leaveCols.reduce(function (t, k) { return t + (sm.leave[k] || 0); }, 0)])
      .concat([sm.offday, sm.ot, sm.flagged]);
  }));
  sh.getRange(r0 + 1, 1, sumRows.length, sumHead.length).setValues(sumRows);
  styleHeader_(sh.getRange(r0 + 1, 1, 1, sumHead.length));

  var r1 = r0 + sumRows.length + 3;
  sh.getRange(r1, 1).setValue('รายวัน').setFontWeight('bold');
  // ตั้งเป็นข้อความก่อนเขียน กันวันที่/เวลาถูกแปลงรูปแบบ
  sh.getRange(r1 + 1, 1, daily.length, 2).setNumberFormat('@');
  sh.getRange(r1 + 1, 5, daily.length, 4).setNumberFormat('@');
  sh.getRange(r1 + 1, 1, daily.length, daily[0].length).setValues(daily);
  styleHeader_(sh.getRange(r1 + 1, 1, 1, daily[0].length));

  sh.getDataRange().setFontFamily(REPORT_FONT);
  sh.autoResizeColumns(1, Math.max(sumHead.length, daily[0].length));
  sh.setFrozenRows(0);
  ss_().setActiveSheet(sh);
  return sh.getName();
}

function leaveTypeOfDay_(r, types) {
  var name = r.leave_name;
  return Object.keys(types).filter(function (k) { return types[k].name_th === name; })[0] || null;
}

function styleHeader_(rng) {
  rng.setFontWeight('bold').setBackground('#e3f4ea').setWrap(true);
}

function thMonthName_(ym) {
  return TH_MONTHS[+ym.slice(5, 7) - 1].replace('.', '').replace('.', '') + ' ' + (+ym.slice(0, 4) + 543);
}

function closeReport_(ym) {
  var list = reportSheetsFor_(ym).sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  var sh = list.pop();
  if (!sh) throw new Error('ยังไม่มีรีพอร์ตเดือน ' + ym + ' ให้ออกรีพอร์ตก่อน');
  if (isClosed_(sh)) throw new Error(sh.getName() + ' ปิดงวดไปแล้ว');
  sh.getRange('B2').setValue('ปิดงวดแล้ว · closed_at ' + tsStr_(new Date()) + ' โดย ' + Session.getActiveUser().getEmail());
  var p = sh.protect().setDescription('ปิดงวด ' + ym);
  p.removeEditors(p.getEditors());
  if (p.canDomainEdit()) p.setDomainEdit(false);
  return sh.getName();
}
