/* หน้า LIFF ระบบเข้างาน — ไฟล์เดียว ไม่ใช้ framework
 * route จาก ?p=  : checkin (ค่าเริ่มต้น) | bind | leave | history | balance | approve&id= | team
 * โหมดดูตัวอย่างหน้าจอ (ไม่ต่อ LINE/ชีต): เปิดด้วย ?demo=1&p=checkin
 */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG || {};
  var I18N = window.I18N; // สลับภาษา (i18n.js) ถ้าโหลดไม่ได้ ใช้ภาษาไทยตามปกติ
  var app = document.getElementById('app');
  var modal = document.getElementById('modal');
  var DEMO = !!window.APP_DEMO || /[?&]demo=1/.test(location.search);
  var TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  var TH_D = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

  /* ---------- เครื่องมือเล็ก ๆ ---------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function nowHM() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fmtDate(iso, withDow) {
    if (!iso) return '';
    var a = iso.split('-'), d = new Date(+a[0], +a[1] - 1, +a[2]);
    return (withDow ? TH_D[d.getDay()] + ' ' : '') + (+a[2]) + ' ' + TH_M[+a[1] - 1];
  }
  function fmtDist(m) { return m == null ? '-' : m >= 1000 ? (Math.round(m / 100) / 10) + ' กม.' : Math.round(m) + ' ม.'; }
  function haversine(a, b) {
    var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  function params() {
    var q = new URLSearchParams(location.search);
    if (q.has('liff.state')) {
      var st = q.get('liff.state');
      var extra = new URLSearchParams(st.slice(st.indexOf('?') + 1));
      extra.forEach(function (v, k) { q.set(k, v); });
    }
    return q;
  }
  function go(p, extra) {
    var q = new URLSearchParams(extra || {});
    q.set('p', p);
    if (DEMO) q.set('demo', '1');
    history.pushState(null, '', '?' + q.toString());
    route();
  }
  window.addEventListener('popstate', function () { route(); });

  function render(html) { app.innerHTML = html; window.scrollTo(0, 0); }
  function loading(text) { render('<div class="loading"><div class="spin"></div>' + esc(text || 'กำลังโหลด…') + '</div>'); }
  function top(title, back) {
    return '<div class="top"><h1>' + esc(title) + '</h1>' +
      (back ? '<button class="back" data-go="' + back + '">‹ กลับ</button>' : '') + '</div>';
  }
  app.addEventListener('click', function (e) {
    var t = e.target.closest('[data-go]');
    if (t) { e.preventDefault(); go(t.getAttribute('data-go'), t.dataset.q ? JSON.parse(t.dataset.q) : null); }
  });

  function chip(text, kind) { return '<span class="chip ' + (kind || '') + '">' + esc(text) + '</span>'; }
  var CODE_CHIP = { on_break: 'a', ok: '', late: 'a', leave: 'n', half: 'n', off: 'n', closed: 'n', half_absent: 'a', absent: 'r', missing_out: 'a',
                    missing_in: 'a', working: '', not_yet: 'a', upcoming: 'n', offsite: 'n', offday_work: 'a' };

  function showModal(html) {
    modal.innerHTML = '<div class="sheet">' + html + '</div>';
    modal.hidden = false;
  }
  function closeModal() { modal.hidden = true; modal.innerHTML = ''; }
  modal.addEventListener('click', function (e) { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); });

  function confirmBox(msg, okText, cancelText) {
    return new Promise(function (resolve) {
      showModal('<p style="font-size:18px">' + esc(msg) + '</p>' +
        '<button class="btn" id="cfOk">' + esc(okText || 'ตกลง') + '</button>' +
        '<button class="btn ghost" id="cfNo">' + esc(cancelText || 'ยกเลิก') + '</button>');
      $('#cfOk').onclick = function () { closeModal(); resolve(true); };
      $('#cfNo').onclick = function () { closeModal(); resolve(false); };
    });
  }

  /** กด "ออกงาน" ก่อนเวลาเลิก: ถามก่อน เผื่อตั้งใจจะไปพักเที่ยง → 'break' | 'out' | null */
  function earlyOutBox(end, canBreak) {
    return new Promise(function (resolve) {
      showModal('<p style="font-size:22px"><b>' + (canBreak ? 'จะไปพักเที่ยง หรือกลับบ้านเลย' : 'จะกลับบ้านเลยใช่ไหม') + '</b></p>' +
        '<p>ยังไม่ถึงเวลาเลิกงาน (' + esc(end) + ' น.)</p>' +
        (canBreak ? '<button class="btn brk" id="eoBreak">' + ICON.cup + ' ออกไปพักเที่ยง</button>' : '') +
        '<button class="btn out" id="eoOut">ออกงาน กลับบ้านเลย</button>' +
        '<button class="btn ghost" id="eoNo">ยกเลิก</button>');
      var done = function (v) { return function () { closeModal(); resolve(v); }; };
      if (canBreak) $('#eoBreak').onclick = done('break');
      $('#eoOut').onclick = done('out');
      $('#eoNo').onclick = done(null);
    });
  }

  function errorCard(err) {
    return '<div class="card err"><b>' + esc(err.message || 'เกิดข้อผิดพลาด') + '</b></div>';
  }


  var TH_DAY = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสฯ', 'ศุกร์', 'เสาร์'];
  function fmtDateLong(iso) {
    var a = iso.split('-'), d = new Date(+a[0], +a[1] - 1, +a[2]);
    return TH_DAY[d.getDay()] + ' ' + (+a[2]) + ' ' + TH_M[+a[1] - 1] + ' ' + String(+a[0] + 543).slice(2);
  }
  function svgI(p) { return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>'; }
  var ICON = {
    clock: svgI('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    cal: svgI('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>'),
    leave: svgI('<path d="M4 20h16M6 20V9l6-5 6 5v11"/><path d="M10 20v-5h4v5"/>'),
    list: svgI('<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
    bars: svgI('<path d="M5 20V11M12 20V5M19 20v-6"/>'),
    team: svgI('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.8-3.6 3.2-5.5 6-5.5s5.2 1.9 6 5.5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.6c1.6.8 2.6 2.6 3 5.4"/>'),
    pin: svgI('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
    qr: svgI('<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h.01M18 14h2"/>'),
    cup: svgI('<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>'),
    check: svgI('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
    chev: svgI('<path d="m9 6 6 6-6 6"/>')
  };
  function actCard(p, icon, title, sub, q) {
    return '<button class="act" data-go="' + p + '"' + (q ? ' data-q=\'' + esc(JSON.stringify(q)) + '\'' : '') + '>' +
      '<span class="act-i">' + icon + '</span><span class="act-t"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span>' +
      '<span class="act-c">' + ICON.chev + '</span></button>';
  }
  function weekRow(d) {
    var a = d.date.split('-'), dt = new Date(+a[0], +a[1] - 1, +a[2]);
    return '<li class="wk"><span class="wk-d"><small>' + TH_D[dt.getDay()] + '</small><b>' + (+a[2]) + '</b></span>' +
      '<span class="wk-t">' + (d.in || '–') + ' → ' + (d.out || '–') +
        (d.lateMin || d.breakOver ? '<small>' + [d.lateMin ? 'สาย ' + d.lateMin + ' นาที' : '', d.breakOver ? 'พักเกิน ' + d.breakOver + ' นาที' : ''].filter(String).join(' · ') + '</small>' : '') + '</span>' +
      chip(d.status, CODE_CHIP[d.code]) + '</li>';
  }

  /* ---------- role (ใช้ซ่อน/แสดงลิงก์สำหรับผู้อนุมัติ) ---------- */
  var ROLE = null;
  try { ROLE = sessionStorage.getItem('role'); } catch (x) { /* ignore */ }
  function setRole(r) { ROLE = r; try { sessionStorage.setItem('role', r); } catch (x) { /* ignore */ } }

  /* ---------- เรียก Apps Script ---------- */

  function freshToken() {
    var d = liff.getDecodedIDToken && liff.getDecodedIDToken();
    if (d && d.exp * 1000 < Date.now() + 60000) return null;
    return liff.getIDToken();
  }

  function reloadOnce() {
    if (sessionStorage.getItem('reloaded')) return false;
    sessionStorage.setItem('reloaded', '1');
    location.reload();
    return true;
  }

  function api(action, data, requestId) {
    if (DEMO) return demoApi(action, data || {});
    var token = freshToken();
    if (!token && reloadOnce()) return new Promise(function () {});
    var body = { action: action, idToken: token, requestId: requestId || uuid(), ua: navigator.userAgent, data: data || {} };
    var sendLang = I18N && action !== 'bind' ? I18N.toSend() : null;
    if (sendLang) body.lang = sendLang;
    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // ไม่ให้เกิด CORS preflight
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); }, function () {
      var e = new Error('เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'); e.code = 'NETWORK'; throw e;
    }).then(function (j) {
      if (j.ok) {
        sessionStorage.removeItem('reloaded');
        if (I18N && action === 'bind') I18N.sent(null); // ผูกคนใหม่ ต้องบอกภาษาใหม่
        else if (sendLang) I18N.sent(sendLang);
        return j.data;
      }
      if ((j.code === 'TOKEN_EXPIRED' || j.code === 'AUTH') && reloadOnce()) return new Promise(function () {});
      var e = new Error(j.message || 'เกิดข้อผิดพลาด');
      e.code = j.code; e.next = j.next; e.data = j.data;
      if (j.code === 'NOT_BOUND') { pageBind(); e.handled = true; }
      throw e;
    });
  }

  function fail(err) {
    if (err && err.handled) return;
    render(top('ขออภัย') + errorCard(err) + '<button class="btn ghost" onclick="location.reload()">ลองใหม่</button>');
  }

  /* ---------- GPS ---------- */

  function readGps(onUpdate, maxMs) {
    if (DEMO) {
      return new Promise(function (resolve) {
        setTimeout(function () { var f = { lat: 13.75636, lng: 100.50186, accuracy: 12 }; onUpdate && onUpdate(f); resolve(f); }, 900);
      });
    }
    return new Promise(function (resolve) {
      if (!navigator.geolocation) { resolve({ denied: true }); return; }
      var best = null, done = false, id;
      var stop = function () { if (id !== undefined) navigator.geolocation.clearWatch(id); };
      var finish = function (v) {
        if (done) return; done = true;
        // ยังไม่ได้ตำแหน่ง (เช่น กำลังอ่านหน้าต่างขออนุญาต) → หาต่ออีก 1 นาที ได้เมื่อไรค่อยแจ้งหน้าเว็บผ่าน onUpdate
        if (v || best) stop(); else setTimeout(stop, 60000);
        resolve(v || best || { denied: false, none: true });
      };
      id = navigator.geolocation.watchPosition(function (p) {
        var fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
        if (!best || fix.accuracy < best.accuracy) { best = fix; onUpdate && onUpdate(best); }
        if (best.accuracy <= 15) { if (done) stop(); else setTimeout(function () { finish(); }, 600); }
      }, function (err) {
        if (err.code !== 1) return;
        if (done) { stop(); onUpdate && onUpdate({ denied: true }); } else finish({ denied: true });
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: maxMs });
      setTimeout(function () { finish(); }, maxMs);
    });
  }

  function gpsHelp() {
    var ios = /iPhone|iPad/i.test(navigator.userAgent);
    return '<div class="card warn"><b>วิธีเปิดตำแหน่งให้ LINE</b><ol class="help">' + (ios
      ? '<li>เปิด <b>การตั้งค่า</b> → <b>ความเป็นส่วนตัวและความปลอดภัย</b> → <b>บริการหาตำแหน่ง</b></li><li>เลือก <b>LINE</b> → <b>ขณะใช้แอป</b></li><li>เปิด <b>ตำแหน่งที่แม่นยำ</b> ด้วย</li>'
      : '<li>เปิด <b>การตั้งค่า</b> → <b>แอป</b> → <b>LINE</b> → <b>สิทธิ์</b> → <b>ตำแหน่ง</b></li><li>เลือก <b>อนุญาตขณะใช้แอปเท่านั้น</b></li><li>เปิด <b>ใช้ตำแหน่งที่แม่นยำ</b> และเปิด GPS ของเครื่อง</li>') +
      '</ol><p class="mute" style="margin-top:6px">ตั้งค่าแล้วกลับมากด "ลองใหม่"</p></div>';
  }

  /* ---------- หน้า: ผูกบัญชี ---------- */

  function pageBind() {
    if (I18N) I18N.page(true); // หน้าอื่นเด้งมาที่นี่ได้ ถ้ายังไม่ได้ผูกบัญชี
    render(top('ผูกบัญชีพนักงาน') +
      '<p>' + esc(CFG.SHOP_NAME || '') + ' · ทำครั้งเดียว ใช้รหัสที่ได้จากร้าน</p>' +
      '<label for="bEmp">รหัสพนักงาน</label><input id="bEmp" autocomplete="off" autocapitalize="characters" placeholder="เช่น E01">' +
      '<label for="bInv">รหัสเชิญ 6 หลัก</label><input id="bInv" inputmode="numeric" maxlength="6" placeholder="••••••">' +
      '<div class="card" style="margin-top:16px"><b>การเก็บข้อมูล</b>' +
      '<p style="margin-top:6px">ร้านจะเก็บ LINE ของคุณ เวลาเข้า–ออกงาน และตำแหน่ง GPS <b>เฉพาะตอนที่กดเข้างาน/ออกงาน</b> (ไม่ติดตามตำแหน่งตลอดเวลา) ' +
      'เพื่อบันทึกเวลาทำงานและวันลา พิกัดเก็บไม่เกิน 1 ปี ดูข้อมูลของตัวเองได้ที่เมนู "ประวัติของฉัน" และขอแก้ไขหรือลบได้โดยติดต่อร้าน</p>' +
      '<label class="check"><input type="checkbox" id="bOk"> ยอมรับ</label></div>' +
      '<div id="bErr"></div><button class="btn" id="bGo">ผูกบัญชี</button>');
    $('#bGo').onclick = function () {
      var btn = this;
      btn.disabled = true; btn.textContent = 'กำลังตรวจ…';
      api('bind', { emp_code: $('#bEmp').value.trim(), invite_code: $('#bInv').value.trim(), consent: $('#bOk').checked })
        .then(function (d) {
          setRole(d.role);
          render(top('เรียบร้อย') + '<div class="card ok"><b>สวัสดี ' + esc(d.nickname || d.name) + '</b><p>ผูกบัญชีเรียบร้อยแล้ว</p></div>' +
            '<p>ครั้งแรกที่เข้างาน LINE จะถามสิทธิ์ใช้ <b>ตำแหน่ง</b> ให้กด "อนุญาต"</p>' + gpsHelp() +
            '<button class="btn" data-go="checkin">ไปหน้าเข้า/ออกงาน</button>');
        }, function (e) {
          btn.disabled = false; btn.textContent = 'ผูกบัญชี';
          $('#bErr').innerHTML = errorCard(e);
        });
    };
  }

  /* ---------- หน้า: เข้า/ออกงาน ---------- */

  function pageCheckin() {
    var q = params();
    var state = { qr: q.get('t') || '', gps: null, gpsDone: false, st: null, busy: false, reqId: uuid() };
    loading('กำลังเตรียมหน้าเข้างาน…');

    var gpsP = readGps(function (fix) { state.gps = fix; paintGps(); if (state.gpsDone && !state.busy) paintButton(); }, 6000).then(function (fix) {
      state.gps = fix; state.gpsDone = true; paintGps(); paintButton();
    });
    api('status', { qrToken: state.qr }).then(function (st) {
      state.st = st; draw();
    }, fail);

    function draw() {
      var st = state.st;
      setRole(st.emp.role);
      state.skew = st.serverMs ? st.serverMs - Date.now() : 0;
      var ofType = function (t) { return st.events.filter(function (e) { return e.type === t; }); };
      var ins = ofType('in'), outs = ofType('out'), bos = ofType('break_out'), bis = ofType('break_in');
      var inEv = ins[0] || null, outEv = st.state === 'off' && outs.length ? outs[outs.length - 1] : null;
      var boEv = bos[0] || null, biEv = bis[0] || null;
      var inChip = !inEv ? chip('ยังไม่เข้างาน', 'n')
        : inEv.halfAbsent || inEv.lateMin > 0 ? (inEv.halfAbsent ? chip('ไม่มาครึ่งเช้า', 'a') : '') + (inEv.lateMin > 0 ? chip('สาย ' + inEv.lateMin + ' นาที', 'a') : '')
        : inEv.result === 'flagged' ? chip('รอตรวจ', 'a') : chip('ตรงเวลา');
      var outChip = outEv ? (outEv.earlyMin > 0 ? chip('ออกก่อน ' + outEv.earlyMin + ' นาที', 'a') : chip('บันทึกแล้ว', 'n'))
        : st.state === 'on_break' ? chip('พักอยู่', 'a') : st.state === 'working' ? chip('กำลังทำงาน') : '';
      var brkRow = '';
      if (boEv) {
        brkRow = '<div class="tc-break">' + ICON.cup + '<span>พักเที่ยง ' + boEv.time + ' – ' + (biEv ? biEv.time : '…') + '</span>' +
          (biEv ? (biEv.breakOver > 0 ? chip('เกิน ' + biEv.breakOver + ' นาที', 'a') : chip(biEv.breakMin + ' นาที', 'n')) : chip('พักอยู่', 'a')) + '</div>';
      } else if (st.state === 'working' && (st.allowed || []).indexOf('break_out') >= 0) {
        brkRow = '<div class="tc-break mute">' + ICON.cup + '<span>ยังไม่ได้พักเที่ยง · พักได้ ' + st.breakAllowMin + ' นาที</span></div>';
      }
      var scan = '';
      if (st.qrMode === 'static' && st.qrStatus !== 'ok' && liff.isApiAvailable && liff.isApiAvailable('scanCodeV2')) {
        scan = '<button class="btn line" id="scan">' + ICON.qr + ' สแกน QR ที่ร้าน</button>';
      }
      render('<div class="pg-head"><h1>ลงเวลาทำงาน</h1><p>สวัสดี ' + esc(st.emp.nickname || st.emp.name) + ' · เช็กเวลาแล้วเริ่มวันกันเลย</p></div>' +
        '<section class="card tc">' +
          '<div class="tc-top"><span class="date-chip">' + fmtDateLong(st.workDate) + '</span>' +
            (st.dayOff ? chip('วันหยุดของคุณ', 'n') : st.holiday ? chip(st.holiday, 'n') : '') + '</div>' +
          '<p class="tc-shift">' + esc(st.shift.name) + ' ' + st.shift.start + ' – ' + st.shift.end +
            (st.shift.breakMin ? ' · พัก ' + (st.shift.breakMin % 60 ? st.shift.breakMin + ' นาที' : st.shift.breakMin / 60 + ' ชม.') : '') + '</p>' +
          '<div class="tc-times">' +
            '<div><small>เข้างาน</small><b class="' + (inEv ? '' : 'empty') + '">' + (inEv ? inEv.time : '--:--') + '</b>' + inChip + '</div>' +
            '<div><small>ออกงาน</small><b class="' + (outEv ? '' : 'empty') + '">' + (outEv ? outEv.time : '--:--') + '</b>' + outChip + '</div>' +
          '</div>' + brkRow +
          '<div class="tc-checks" id="chips"></div>' +
        '</section>' +
        '<div id="msg"></div><div id="actions"></div>' + scan +
        '<div class="acts">' +
          actCard('history', ICON.cal, 'ขอแก้เวลา (ลืมลงเวลา)', 'ยื่นขอเพิ่มหรือแก้เวลาเข้า–ออกที่ลืมกด') +
          actCard('leave', ICON.leave, 'ลางาน', 'ลาป่วย ลากิจ · เต็มวันหรือครึ่งวัน') +
          (st.emp.role === 'approver' ? actCard('team', ICON.team, 'ทีมวันนี้', 'อนุมัติคำขอ · ดูว่าใครมาแล้ว ใครพักอยู่') : '') +
        '</div>' +
        '<h2>ประวัติสัปดาห์นี้</h2><div class="card list-card" id="week"><p class="mute">กำลังโหลด…</p></div>');
      var sc = $('#scan');
      if (sc) sc.onclick = scanQr;
      paintGps(); paintButton(); loadWeek();
    }

    function loadWeek() {
      api('history', {}).then(function (h) {
        var el = $('#week');
        if (!el) return;
        var days = h.days.slice(0, 7);
        el.innerHTML = days.length ? '<ul class="list">' + days.map(weekRow).join('') + '</ul>' +
          '<button class="link" data-go="history">ดูประวัติทั้งหมด ›</button>' : '<p class="mute">ยังไม่มีข้อมูล</p>';
      }, function () { var el = $('#week'); if (el) el.innerHTML = '<p class="mute">โหลดประวัติไม่ได้</p>'; });
    }

    function paintGps() {
      var el = $('#chips');
      if (!el || !state.st) return;
      var st = state.st, rows = [];
      var g = state.gps, gpsCls, gpsText, gpsSub = '';
      if (!g) { gpsCls = 'n'; gpsText = 'กำลังหาตำแหน่ง…'; }
      else if (g.denied) { gpsCls = 'r'; gpsText = 'ไม่ได้อนุญาตตำแหน่ง'; }
      else if (g.none) { gpsCls = 'a'; gpsText = 'หาตำแหน่งไม่ได้'; }
      else {
        var d = haversine(g, st.site), inside = d <= st.site.radius_m + Math.min(g.accuracy, 50), poor = g.accuracy > st.maxAccuracy;
        gpsCls = poor ? 'a' : inside ? 'g' : 'r';
        gpsText = inside ? 'อยู่ที่ร้าน' : 'ห่างร้าน ' + fmtDist(d);
        gpsSub = (inside ? fmtDist(d) + ' · ' : '') + 'GPS ±' + fmtDist(g.accuracy);
      }
      rows.push('<div class="chk ' + gpsCls + '">' + ICON.pin + '<span>' + gpsText + '</span><small>' + gpsSub + '</small></div>');
      if (st.qrMode !== 'off') {
        var qc = st.qrStatus === 'ok' ? ['g', 'สแกน QR ร้านแล้ว'] : st.qrStatus === 'invalid' ? ['r', 'QR นี้ใช้ไม่ได้'] : ['a', 'ยังไม่ได้สแกน QR ที่ร้าน'];
        rows.push('<div class="chk ' + qc[0] + '">' + ICON.qr + '<span>' + qc[1] + '</span></div>');
      }
      el.innerHTML = rows.join('');
      // บอกวิธีแก้ทันที ไม่ต้องรอให้กดแล้วไม่ผ่าน
      var msg = $('#msg'), stuck = g && (g.denied || g.none), help = $('#gpsHelp');
      if (stuck && msg && !msg.innerHTML) {
        msg.innerHTML = '<div id="gpsHelp">' + gpsHelp() + '<button class="btn ghost" onclick="location.reload()">ลองใหม่</button></div>';
      } else if (!stuck && help) { help.remove(); }
    }

    function breakClock() {
      var st = state.st;
      var mins = Math.floor((Date.now() + (state.skew || 0) - st.breakSinceMs) / 60000);
      var left = st.breakAllowMin - mins;
      return left >= 0 ? 'พักไป ' + mins + ' นาที · เหลือ ' + left + ' นาที'
        : '<span class="over">เกินเวลาพัก ' + (-left) + ' นาที</span>';
    }

    function paintButton() {
      var el = $('#actions');
      if (!el || !state.st) return;
      var st = state.st, ready = state.gpsDone || (state.gps && state.gps.accuracy <= st.maxAccuracy);
      var wait = ready ? '' : ' disabled';
      var label = ready ? '' : '<small>กำลังหาตำแหน่ง…</small>';
      var can = function (k) { return (st.allowed || []).indexOf(k) >= 0; };
      var done = st.state === 'off' && st.events.some(function (e) { return e.type === 'out'; }) && !state.again;
      var html;
      if (done) {
        el.innerHTML = '<button class="btn big done" disabled>' + ICON.check + ' เสร็จสิ้นวันนี้</button>' +
          '<button class="link center-link" id="again">' + (st.events.some(function (e) { return e.type === 'in'; }) ? 'ต้องการเข้างานอีกรอบ' : 'กดผิด ฉันเพิ่งมาเข้างาน') + '</button>';
        $('#again').onclick = function () { state.again = true; paintButton(); };
        return;
      }
      if (st.state === 'on_break') {
        html = '<button class="btn big brk" data-k="break_in"' + wait + '>' + ICON.cup + ' กลับจากพักเที่ยง ' + nowHM() +
          (label || '<small>' + breakClock() + '</small>') + '</button>' +
          '<button class="link center-link" data-k="out"' + wait + '>เลิกงานเลย (ไม่กลับมาทำต่อ)</button>';
      } else if (st.state === 'working') {
        var outBtn = '<button class="btn out' + (can('break_out') ? '' : ' big') + '" data-k="out"' + wait + '>ออกงาน ' + nowHM() +
          (label || '<small>เข้างานตั้งแต่ ' + (st.openSince || '-') + '</small>') + '</button>';
        if (can('break_out')) {
          var brkBtn = '<button class="btn big brk" data-k="break_out"' + wait + '>' + ICON.cup + ' ออกไปพักเที่ยง' +
            (label || '<small>พักได้ ' + st.breakAllowMin + ' นาที</small>') + '</button>';
          var late = new Date().getHours() >= 15;   // บ่ายแก่แล้ว เอาปุ่มเลิกงานขึ้นก่อน
          html = late ? outBtn.replace('class="btn out"', 'class="btn out big"') + brkBtn.replace(' big', '') : brkBtn + outBtn;
        } else {
          html = outBtn;
        }
      } else if (st.suggestMissingIn) {
        // เลิกกะแล้วเท่านั้นที่เวลาออกเป็นปุ่มหลัก (server เป็นคนบอก)
        html = '<div class="card warn">วันนี้ยังไม่ได้กดเข้างาน ถ้ากำลังจะกลับ ให้บันทึกเวลาออก แล้วขอแก้เวลาเข้าทีหลัง</div>' +
          '<button class="btn big out" data-k="out" data-force="1"' + wait + '>บันทึกเวลาออก ' + nowHM() + label + '</button>' +
          '<button class="btn ghost" data-k="in"' + wait + '>เพิ่งมาถึง · เข้างาน</button>';
      } else if (st.noInYet) {
        html = '<button class="btn big" data-k="in"' + wait + '>เข้างาน ' + nowHM() + label + '</button>' +
          '<button class="link center-link" data-k="out" data-force="1" data-ask="1"' + wait + '>มาตั้งแต่เช้าแต่ลืมกดเข้างาน และกำลังจะกลับ</button>';
      } else {
        html = '<button class="btn big" data-k="in"' + wait + '>เข้างาน ' + nowHM() + label + '</button>';
      }
      el.innerHTML = html;
      $$('#actions [data-k]').forEach(function (b) {
        b.onclick = function () {
          var x = { kind: b.dataset.k };
          if (b.dataset.force) x.forceOut = true;
          if (x.kind === 'out' && !x.forceOut && nowHM() < st.shift.end && st.shift.start < st.shift.end) {
            earlyOutBox(st.shift.end, can('break_out')).then(function (v) {
              // หน้าอาจวาดปุ่มใหม่ระหว่างที่ถามอยู่ จึงหาปุ่มจากหน้าปัจจุบัน
              if (v === 'break') submit({ kind: 'break_out' }, $('#actions [data-k="break_out"]'));
              else if (v === 'out') submit({ kind: 'out', confirmEarly: true }, $('#actions [data-k="out"]'));
            });
            return;
          }
          if (!b.dataset.ask) return submit(x, b);
          confirmBox('บันทึกเป็นเวลาออกงาน ใช้เมื่อมาทำงานแล้วแต่ลืมกดเข้างาน และกำลังจะกลับบ้าน', 'ใช่ บันทึกเวลาออก', 'ไม่ใช่').then(function (yes) {
            if (yes) submit(x, b);
          });
        };
      });
    }
    var tick = setInterval(function () { if (!state.busy && document.contains($('#actions'))) paintButton(); else if (!$('#actions')) clearInterval(tick); }, 15000);

    function scanQr() {
      liff.scanCodeV2().then(function (r) {
        var v = r && r.value || '', m = v.match(/[?&]t=([A-Z2-7]+)/i);
        if (!m) { $('#msg').innerHTML = errorCard({ message: 'QR นี้ไม่ใช่ QR เข้างานของร้าน' }); return; }
        state.qr = m[1];
        return api('status', { qrToken: state.qr }).then(function (st) { state.st = st; draw(); });
      }).catch(function () { $('#msg').innerHTML = errorCard({ message: 'สแกนไม่สำเร็จ ลองใช้กล้องมือถือสแกนแทน' }); });
    }

    function submit(extra, btn) {
      if (state.busy) return;
      state.busy = true;
      $$('#actions button').forEach(function (b) { b.disabled = true; });
      if (btn) btn.innerHTML = 'กำลังบันทึก…';
      var g = state.gps && !state.gps.denied && !state.gps.none ? state.gps : null;
      var data = Object.assign({ qrToken: state.qr, lat: g ? g.lat : null, lng: g ? g.lng : null,
                                 accuracy: g ? g.accuracy : null, clientTs: Date.now() }, extra);
      api('checkin', data, state.reqId).then(function (r) {
        stamp(r);
      }, function (e) {
        state.busy = false;
        if (e.code === 'NEED_CONFIRM') {
          confirmBox(e.message, 'ออกงานเลย', 'ยังไม่ออก').then(function (yes) {
            if (yes) submit(Object.assign({}, extra, { confirmEarly: true }), btn); else paintButton();
          });
          return;
        }
        if (e.code === 'STATE_CHANGED') { state.reqId = uuid(); api('status', { qrToken: state.qr }).then(function (st) { state.st = st; draw(); }); return; }
        if (e.code !== 'NETWORK') state.reqId = uuid(); // เน็ตหลุด: ส่งซ้ำด้วย id เดิมได้อย่างปลอดภัย
        var html = errorCard(e);
        if (e.next === 'gps_help') html += gpsHelp() + '<button class="btn ghost" onclick="location.reload()">ลองใหม่</button>';
        if (e.next === 'adjust') {
          html += '<button class="btn line" data-go="history" data-q=\'' + esc(JSON.stringify({ adjust: todayISO(),
            action: extra.kind === 'in' ? 'add_in' : 'add_out', time: nowHM() })) + '\'>ส่งคำขอบันทึกเวลาให้ผู้อนุมัติ</button>';
        }
        $('#msg').innerHTML = html;
        paintButton();
      });
    }

    function stamp(r) {
      var isIn = r.kind === 'in';
      var label = {
        in: r.lateMin > 0 ? 'สาย ' + r.lateMin + ' นาที' : r.halfAbsent ? 'ช่วงบ่าย' : 'ตรงเวลา',
        break_out: 'ออกไปพักเที่ยง',
        break_in: r.breakOver > 0 ? 'พักเกิน ' + r.breakOver + ' นาที' : 'พัก ' + (r.breakMin || 0) + ' นาที',
        out: 'ออกงาน'
      }[r.kind];
      var title = { in: 'เข้างานแล้ว', break_out: 'ออกไปพักเที่ยงแล้ว', break_in: 'กลับจากพักเที่ยงแล้ว', out: 'ออกงานแล้ว' }[r.kind];
      var amber = r.result === 'flagged' || r.lateMin > 0 || r.halfAbsent || r.breakOver > 0;
      render('<div class="center">' +
        '<div class="stamp' + (amber ? ' a' : r.kind.indexOf('break') === 0 ? ' gold' : '') + '"><b>' + r.time + '</b>' + esc(label) + '</div>' +
        '<h1>' + title + '</h1>' +
        (r.halfAbsent ? '<p class="chip a" style="margin:8px 0">ไม่มาครึ่งเช้า</p>' : '') +
        (r.kind === 'break_out' ? '<p style="font-size:19px">กลับมากด <b>"กลับจากพักเที่ยง"</b> ก่อน <b>' + esc(r.breakUntil) + ' น.</b></p>' : '') +
        (r.result === 'flagged' ? '<p class="chip a" style="margin:8px 0">บันทึกแล้ว · รอตรวจ: ' + esc(r.flagText) + '</p>' : '') +
        '<p class="mute">เลขอ้างอิง ' + esc(r.eventId) + '</p>' +
        '<button class="btn" id="close">กลับไปที่แชท</button><button class="btn ghost" id="back">ดูหน้าลงเวลา</button></div>');
      $('#close').onclick = function () { if (!DEMO) liff.closeWindow(); };
      $('#back').onclick = function () { pageCheckin(); };
      try {
        var ctx = liff.getContext && liff.getContext();
        if (!DEMO && ctx && ctx.type === 'utou') {
          liff.sendMessages([{ type: 'text', text: I18N ? I18N.chat(chatText(r)) : chatText(r) }])
            .catch(function () { /* ส่งข้อความไม่ได้ไม่เป็นไร ตราประทับคือหลักฐานหลัก */ });
        }
      } catch (x) { /* ignore */ }
    }
    return gpsP;
  }

  /** ข้อความที่ขึ้นในแชทหลังกดลงเวลา: บรรทัดแรก = ทำอะไร กี่โมง, บรรทัดสอง = สิ่งที่ต้องรู้ */
  function chatText(r) {
    var t = r.time + ' น.';
    if (r.kind === 'in') return '✅ เข้างาน ' + t + '\n' + ([r.halfAbsent ? 'ไม่มาครึ่งเช้า' : '', r.lateMin > 0 ? 'สาย ' + r.lateMin + ' นาที' : ''].filter(String).join(' · ') || 'ตรงเวลา');
    if (r.kind === 'break_out') return '🍚 ออกไปพักเที่ยง ' + t + (r.breakUntil ? '\nต้องกลับก่อน ' + r.breakUntil + ' น.' : '');
    if (r.kind === 'break_in') {
      return '💪 กลับจากพักเที่ยง ' + t + '\n' + (r.breakMin > 0 ? 'พักไป ' + r.breakMin + ' นาที' : 'พักไปไม่ถึง 1 นาที') +
        (r.breakOver > 0 ? ' (เกิน ' + r.breakOver + ' นาที)' : '');
    }
    return '🏠 ออกงาน ' + t;
  }

  /* ---------- หน้า: ลางาน ---------- */

  function pageLeave() {
    loading();
    api('balance', {}).then(function (bal) {
      var types = bal.types;
      var f = { type: types[0] && types[0].leave_type, start: todayISO(), end: todayISO(), half: 'full', file: null };
      render(top('ลางาน') + (bal.note ? '<p class="note">' + esc(bal.note) + '</p>' : '') +
        '<div class="types" id="types">' + types.map(function (t) {
          return '<button data-t="' + esc(t.leave_type) + '"><b>' + esc(t.name) + '</b><span>' +
            (t.remaining === null ? 'ปีนี้ลาแล้ว ' + (t.used + t.pending) + ' วัน' : 'เหลือ ' + t.remaining + ' วัน') + '</span></button>';
        }).join('') + '</div>' +
        '<div class="two"><div><label for="ls">ตั้งแต่</label><input type="date" id="ls" value="' + f.start + '"></div>' +
        '<div><label for="le">ถึง</label><input type="date" id="le" value="' + f.end + '"></div></div>' +
        '<div id="halfBox"><label>ช่วงเวลา</label><div class="seg" id="half">' +
        '<button data-h="full" aria-pressed="true">เต็มวัน</button><button data-h="am">ครึ่งเช้า</button><button data-h="pm">ครึ่งบ่าย</button></div></div>' +
        '<label for="lr">เหตุผล</label><textarea id="lr" placeholder="เช่น ไม่สบาย มีไข้"></textarea>' +
        '<label for="lf">แนบไฟล์ <span class="mute" id="fileHint">(ถ้ามี)</span></label><input type="file" id="lf" accept="image/*,application/pdf">' +
        '<div id="pv" style="margin-top:14px"></div>' +
        '<button class="btn" id="send" disabled>ส่งให้ผู้อนุมัติ</button>');

      var typeOf = function (k) { return types.filter(function (t) { return t.leave_type === k; })[0]; };
      var timer;
      function sync() {
        $$('#types button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.t === f.type)); });
        var t = typeOf(f.type), single = f.start === f.end;
        $('#halfBox').hidden = !(t && t.allowHalf && single);
        if ($('#halfBox').hidden) f.half = 'full';
        $$('#half button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.h === f.half)); });
        clearTimeout(timer);
        timer = setTimeout(preview, 350);
      }
      function preview() {
        if (!$('#send')) return; // ออกจากหน้านี้ไปแล้ว
        $('#send').disabled = true;
        $('#pv').innerHTML = '<p class="mute">กำลังคำนวณ…</p>';
        api('leave.preview', { leave_type: f.type, start_date: f.start, end_date: f.end, half: f.half }).then(function (p) {
          if (!$('#pv')) return; // ออกจากหน้านี้ไปแล้ว
          var html = '<div class="card ' + (p.overQuota ? 'err' : 'ok') + '"><b>' + esc(p.range) + ' · ลา ' + p.days + ' วัน</b><br>' + esc(p.afterText) + '</div>';
          p.warnings.forEach(function (w) { html += '<div class="card warn">' + esc(w) + '</div>'; });
          if (p.overQuota && p.unpaidType) {
            html += '<button class="btn line" id="toUnpaid">เปลี่ยนเป็น ' + esc(p.unpaidName) + '</button>';
          }
          $('#fileHint').textContent = p.requireFile ? '(ต้องแนบ เช่น ใบรับรองแพทย์)' : '(ถ้ามี)';
          $('#pv').innerHTML = html;
          var u = $('#toUnpaid');
          if (u) u.onclick = function () { f.type = p.unpaidType; sync(); };
          $('#send').disabled = p.overQuota || (p.requireFile && !f.file);
          f.requireFile = p.requireFile;
        }, function (e) { if ($('#pv')) $('#pv').innerHTML = errorCard(e); });
      }
      $('#types').onclick = function (e) { var b = e.target.closest('button'); if (b) { f.type = b.dataset.t; sync(); } };
      $('#half').onclick = function (e) { var b = e.target.closest('button'); if (b) { f.half = b.dataset.h; sync(); } };
      $('#ls').onchange = function () { f.start = this.value; if (f.end < f.start) { f.end = f.start; $('#le').value = f.end; } sync(); };
      $('#le').onchange = function () { f.end = this.value; if (f.end < f.start) { f.start = f.end; $('#ls').value = f.start; } sync(); };
      $('#lf').onchange = function () {
        var file = this.files[0];
        if (!file) { f.file = null; sync(); return; }
        $('#send').disabled = true;
        readFileForUpload(file).then(function (x) { f.file = x; $('#send').disabled = false; },
          function (e) { f.file = null; $('#pv').innerHTML = errorCard(e); });
      };
      var reqId = uuid();
      $('#send').onclick = function () {
        var btn = this;
        btn.disabled = true; btn.textContent = 'กำลังส่ง…';
        api('leave.create', { leave_type: f.type, start_date: f.start, end_date: f.end, half: f.half,
                              reason: $('#lr').value, file: f.file }, reqId).then(function (r) {
          render(top('ส่งแล้ว') + '<div class="card ok"><b>' + esc(r.range) + ' · ' + r.days + ' วัน</b><br>' +
            (r.status === 'approved' ? 'อนุมัติอัตโนมัติแล้ว' : 'ส่งให้ผู้อนุมัติแล้ว ระบบจะแจ้งผลทาง LINE') + '</div>' +
            '<button class="btn ghost" data-go="history">ดูสถานะใบลา</button>');
        }, function (e) {
          reqId = uuid();
          btn.disabled = false; btn.textContent = 'ส่งให้ผู้อนุมัติ';
          $('#pv').innerHTML = errorCard(e);
        });
      };
      sync();
    }, fail);
  }

  /** รูปย่อเหลือด้านยาว 1600px เป็น JPEG, PDF ส่งตามเดิม (ไม่เกิน 5 MB) */
  function readFileForUpload(file) {
    return new Promise(function (resolve, reject) {
      if (file.type === 'application/pdf') {
        if (file.size > 5 * 1024 * 1024) { reject(new Error('ไฟล์ PDF ใหญ่เกิน 5 MB')); return; }
        var fr = new FileReader();
        fr.onload = function () { resolve({ name: file.name, mime: file.type, b64: String(fr.result).split(',')[1] }); };
        fr.onerror = function () { reject(new Error('อ่านไฟล์ไม่ได้')); };
        fr.readAsDataURL(file);
        return;
      }
      if (!/^image\//.test(file.type)) { reject(new Error('แนบได้เฉพาะรูปภาพหรือ PDF')); return; }
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var s = Math.min(1, 1600 / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve({ name: file.name.replace(/\.\w+$/, '') + '.jpg', mime: 'image/jpeg', b64: c.toDataURL('image/jpeg', 0.82).split(',')[1] });
      };
      img.onerror = function () { reject(new Error('เปิดรูปนี้ไม่ได้ ลองถ่ายใหม่')); };
      img.src = url;
    });
  }

  /* ---------- หน้า: ประวัติ + ขอแก้เวลา ---------- */

  var ADJ = { add_in: 'เพิ่มเวลาเข้า', add_out: 'เพิ่มเวลาออก', fix_in: 'แก้เวลาเข้า', fix_out: 'แก้เวลาออก', void: 'ยกเลิกเวลา', offsite: 'นอกสถานที่' };
  var STATUS_TH = { pending: ['รออนุมัติ', 'a'], approved: ['อนุมัติแล้ว', ''], rejected: ['ไม่อนุมัติ', 'r'], cancelled: ['ยกเลิกแล้ว', 'n'] };

  function pageHistory() {
    var q = params();
    loading();
    api('history', {}).then(function (h) {
      var pend = {};
      h.adjustments.forEach(function (a) { if (a.status === 'pending') pend[a.date] = true; });
      var days = h.days.map(function (d) {
        var times = (d.in || '–') + ' → ' + (d.out || '–') + (d.halfAbsent && d.code !== 'half_absent' ? ' · ไม่มาครึ่งเช้า' : '') + (d.lateMin ? ' · สาย ' + d.lateMin + ' นาที' : '');
        return '<li><button class="day" data-day="' + d.date + '"><span><span class="d">' + fmtDate(d.date, true) + '</span><br>' +
          '<span class="t">' + times + '</span></span><span>' + chip(d.status, CODE_CHIP[d.code]) +
          (d.flags.length ? ' ' + chip('ติดธง', 'a') : '') + (pend[d.date] ? ' ' + chip('รอแก้', 'a') : '') + '</span></button>' +
          '<div class="detail" id="dt-' + d.date + '" hidden></div></li>';
      }).join('');
      var leaves = h.leaves.map(function (l) {
        var s = STATUS_TH[l.status] || [l.status, 'n'];
        return '<li><div class="row"><span><b>' + esc(l.type) + '</b> ' + fmtDate(l.start) + (l.end !== l.start ? ' – ' + fmtDate(l.end) : '') +
          (l.half !== 'full' ? (l.half === 'am' ? ' (เช้า)' : ' (บ่าย)') : '') + ' · ' + l.days + ' วัน' +
          (l.note ? '<br><small>' + esc(l.note) + '</small>' : '') + '</span><span>' + chip(s[0], s[1]) + '</span></div>' +
          (l.canCancel ? '<button class="btn ghost" data-cancel="' + esc(l.id) + '" style="min-height:44px;font-size:16px">ยกเลิกใบลานี้</button>' : '') + '</li>';
      }).join('');
      var adjs = h.adjustments.map(function (a) {
        var s = STATUS_TH[a.status] || [a.status, 'n'];
        return '<li><div class="row"><span>' + fmtDate(a.date) + ' · ' + esc(ADJ[a.action] || a.action) + ' ' + esc(a.time) +
          (a.note ? '<br><small>' + esc(a.note) + '</small>' : '') + '</span><span>' + chip(s[0], s[1]) + '</span></div></li>';
      }).join('');

      render(top('ประวัติของฉัน') +
        '<p class="mute">60 วันล่าสุด · แตะวันเพื่อดูรายละเอียดหรือขอแก้เวลา</p>' +
        '<div class="card list-card"><ul class="list">' + (days || '<li class="mute">ยังไม่มีข้อมูล</li>') + '</ul></div>' +
        (leaves ? '<h2>ใบลาของฉัน</h2><div class="card list-card"><ul class="list">' + leaves + '</ul></div>' : '') +
        (adjs ? '<h2>คำขอแก้เวลา</h2><div class="card list-card"><ul class="list">' + adjs + '</ul></div>' : '') +
        '<button class="btn ghost" data-go="leave">ลางาน</button>');

      var byDate = {};
      h.days.forEach(function (d) { byDate[d.date] = d; });
      function openDay(date, preset) {
        var d = byDate[date] || { date: date, in: null, out: null, status: '', flags: [] };
        var box = $('#dt-' + date);
        if (!box) return;
        if (!box.hidden && !preset) { box.hidden = true; return; }
        var canAdj = date <= h.today && (new Date(h.today) - new Date(date)) / 86400000 <= h.adjustBackdateDays;
        var actions = [];
        actions.push(d.in ? 'fix_in' : 'add_in');
        actions.push(d.out ? 'fix_out' : 'add_out');
        var sel = preset && preset.action && actions.indexOf(preset.action) < 0 ? actions[0] : (preset && preset.action) || (!d.in ? 'add_in' : 'add_out');
        box.innerHTML = '<div class="card">' +
          '<div class="row"><span>เข้า</span><b>' + (d.in || '–') + '</b></div>' +
          '<div class="row"><span>ออก</span><b>' + (d.out || '–') + '</b></div>' +
          (d.breakStart ? '<div class="row"><span>พักเที่ยง</span><b>' + d.breakStart + ' – ' + (d.breakEnd || '…') +
            (d.breakMin !== null && d.breakMin !== undefined ? ' (' + d.breakMin + ' นาที)' : '') + '</b></div>' : '') +
          (d.hours ? '<div class="row"><span>ชั่วโมงทำงาน</span><b>' + d.hours + '</b></div>' : '') +
          (d.flagText ? '<div class="row"><span>ติดธง</span><b>' + esc(d.flagText) + '</b></div>' : '') +
          (canAdj ? '<label>ขอแก้เวลา</label><select id="aAct-' + date + '">' + actions.map(function (a) {
              return '<option value="' + a + '"' + (a === sel ? ' selected' : '') + '>' + ADJ[a] + '</option>';
            }).join('') + '</select>' +
            '<label>เวลาที่ถูกต้อง</label><input type="time" id="aTime-' + date + '" value="' + esc((preset && preset.time) || '') + '">' +
            '<label>เหตุผล</label><input id="aWhy-' + date + '" placeholder="เช่น ลืมกดตอนเข้าร้าน">' +
            '<div id="aErr-' + date + '"></div><button class="btn" data-adj="' + date + '">ส่งคำขอ</button>'
            : '<p class="mute" style="margin-top:8px">ขอแก้ย้อนหลังได้ไม่เกิน ' + h.adjustBackdateDays + ' วัน ถ้าต้องแก้ ติดต่อผู้อนุมัติ</p>') +
          '</div>';
        box.hidden = false;
        if (preset) box.scrollIntoView({ block: 'center' });
      }
      app.onclick = function (e) {
        var day = e.target.closest('[data-day]');
        if (day) { openDay(day.dataset.day); return; }
        var adj = e.target.closest('[data-adj]');
        if (adj) {
          var date = adj.dataset.adj;
          adj.disabled = true; adj.textContent = 'กำลังส่ง…';
          api('adjust.create', { work_date: date, action: $('#aAct-' + date).value, time: $('#aTime-' + date).value,
                                 reason: $('#aWhy-' + date).value }).then(function () {
            pageHistory();
          }, function (er) {
            adj.disabled = false; adj.textContent = 'ส่งคำขอ';
            $('#aErr-' + date).innerHTML = errorCard(er);
          });
          return;
        }
        var c = e.target.closest('[data-cancel]');
        if (c) {
          confirmBox('ยกเลิกใบลานี้? ยอดวันลาจะคืนให้', 'ยกเลิกใบลา', 'ไม่ยกเลิก').then(function (yes) {
            if (!yes) return;
            api('leave.cancel', { leave_id: c.dataset.cancel }).then(pageHistory, fail);
          });
        }
      };
      var want = q.get('adjust');
      if (want) {
        if (!byDate[want]) {
          var ul = $('.list');
          ul.insertAdjacentHTML('afterbegin', '<li><div class="d">' + fmtDate(want, true) + '</div><div class="detail" id="dt-' + want + '" hidden></div></li>');
        }
        openDay(want, { action: q.get('action'), time: q.get('time') });
      }
    }, fail);
  }
  // คลิกทั่วไปของหน้าอื่น ๆ ยังใช้ data-go ได้ แต่หน้า history ตั้ง app.onclick เอง จึงล้างทิ้งเมื่อเปลี่ยนหน้า

  /* ---------- หน้า: ยอดวันลา ---------- */

  function pageBalance() {
    loading();
    api('balance', {}).then(function (b) {
      var anyQuota = b.types.some(function (t) { return t.quota !== null; });
      render(top('วันลาของฉัน · ปี ' + (b.year + 543)) + (b.note ? '<p class="note">' + esc(b.note) + '</p>' : '') +
        b.types.map(function (t) {
          var big, sub;
          if (t.quota === null) {
            big = t.used + '<small>วันที่ลาไปแล้ว</small>';
            sub = t.pending ? 'รออนุมัติอีก ' + t.pending + ' วัน' : 'ไม่มีใบลารออนุมัติ';
          } else {
            big = t.remaining + '<small>วันที่เหลือ</small>';
            sub = 'สิทธิ์ ' + t.quota + ' วัน · ใช้แล้ว ' + t.used + (t.pending ? ' · รออนุมัติ ' + t.pending : '');
          }
          return '<div class="card"><div class="row"><span><b style="font-size:19px">' + esc(t.name) + '</b><br><small>' + sub +
            '</small></span><span class="big-num">' + big + '</span></div></div>';
        }).join('') +
        (anyQuota ? '<p class="mute">วันที่เหลือหักใบที่รออนุมัติแล้ว</p>' : '') +
        '<button class="btn" data-go="leave">ลางาน</button>' +
        '<button class="btn ghost" data-go="history">ดูใบลาของฉัน</button>');
    }, fail);
  }

  /* ---------- หน้า: อนุมัติ ---------- */

  function pageApprove() {
    var id = params().get('id');
    if (!id) { go('team'); return; }
    loading();
    api('approve.get', { id: id }).then(function (r) {
      var done = r.status !== 'pending';
      var s = STATUS_TH[r.status] || [r.status, 'n'];
      render(top(r.title, 'team') +
        '<p><b style="font-size:20px">' + esc(r.name) + '</b> ' + chip(s[0], s[1]) + '</p>' +
        '<div class="card">' + r.lines.map(function (l) {
          return '<div class="row"><span>' + esc(l[0]) + '</span><b>' + esc(l[1]) + '</b></div>';
        }).join('') + '</div>' +
        (r.hasFile ? '<button class="btn line" id="file">📎 ดูไฟล์แนบ</button>' : '') +
        (done ? '<div class="card">ตัดสินแล้ว: ' + esc(r.decided || '') + '</div>'
          : '<label for="note">หมายเหตุ (ต้องใส่ถ้าไม่อนุมัติ)</label><textarea id="note"></textarea><div id="aErr"></div>' +
            '<button class="btn approve" id="ok">✓ อนุมัติ</button><button class="btn reject" id="no">ไม่อนุมัติ</button>'));
      var fb = $('#file');
      if (fb) fb.onclick = function () {
        fb.disabled = true; fb.textContent = 'กำลังเปิดไฟล์…';
        api('approve.file', { id: id }).then(function (f) {
          fb.disabled = false; fb.textContent = '📎 ดูไฟล์แนบ';
          var src = 'data:' + f.mime + ';base64,' + f.b64;
          if (/^image\//.test(f.mime)) showModal('<img src="' + src + '" alt="ไฟล์แนบ"><button class="btn ghost" data-close>ปิด</button>');
          else {
            var blob = new Blob([Uint8Array.from(atob(f.b64), function (c) { return c.charCodeAt(0); })], { type: f.mime });
            showModal('<p>' + esc(f.name) + '</p><a class="btn" href="' + URL.createObjectURL(blob) + '" download="' + esc(f.name) + '">เปิด PDF</a><button class="btn ghost" data-close>ปิด</button>');
          }
        }, function (e) { fb.disabled = false; fb.textContent = '📎 ดูไฟล์แนบ'; $('#aErr') ? $('#aErr').innerHTML = errorCard(e) : alert(e.message); });
      };
      function decide(d) {
        $('#ok').disabled = $('#no').disabled = true;
        api('approve.decide', { id: id, decision: d, note: $('#note').value }).then(function (x) {
          render(top(x.status === 'approved' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติแล้ว') +
            '<div class="card ok">แจ้ง ' + esc(r.name) + ' ทาง LINE แล้ว</div><button class="btn" data-go="team">กลับไปหน้าทีม</button>');
        }, function (e) { $('#ok').disabled = $('#no').disabled = false; $('#aErr').innerHTML = errorCard(e); });
      }
      if (!done) { $('#ok').onclick = function () { decide('approve'); }; $('#no').onclick = function () { decide('reject'); }; }
    }, fail);
  }

  /* ---------- หน้า: ทีมวันนี้ ---------- */

  var ORDER = { on_break: 4.5, absent: 0, not_yet: 1, missing_in: 2, missing_out: 3, half_absent: 3.5, late: 4, working: 5, ok: 6, half: 7, leave: 8, offsite: 9, offday_work: 10, upcoming: 11, off: 12, closed: 13 };

  function pageTeam() {
    loading();
    api('team.today', {}).then(function (t) {
      if (ROLE !== 'approver') setRole('approver');
      var pend = t.pending.map(function (p) {
        return '<li><button class="day" data-go="approve" data-q=\'' + esc(JSON.stringify({ id: p.id })) + '\'><span><span class="d">' + esc(p.name) + '</span><br>' +
          '<span class="t">' + esc(p.title) + ' · ' + esc(p.detail) + '</span></span>' + chip('ดู ›', 'a') + '</button></li>';
      }).join('');
      var mem = t.members.slice().sort(function (a, b) {
        var x = a.day ? ORDER[a.day.code] : 99, y = b.day ? ORDER[b.day.code] : 99;
        return x - y;
      }).map(function (m) {
        var d = m.day;
        var brk = !d || !d.breakStart ? ''
          : d.code === 'on_break' ? 'พักตั้งแต่ ' + d.breakStart + ' (' + d.breakNowMin + ' นาที' + (d.breakOver ? ' · เกิน ' + d.breakOver : '') + ')'
          : 'พัก ' + d.breakStart + '–' + (d.breakEnd || '…') + (d.breakMin !== null ? ' (' + d.breakMin + ' นาที)' : '');
        var parts = !d ? ['ยังไม่เริ่มใช้ระบบ'] : [d.in ? 'เข้า ' + d.in : '', brk, d.out ? 'ออก ' + d.out : '', d.halfAbsent && d.code !== 'half_absent' ? 'ไม่มาครึ่งเช้า' : '', d.lateMin ? 'สาย ' + d.lateMin + ' นาที' : ''];
        if (!m.bound) parts.push('ยังไม่ผูก LINE');
        var info = parts.filter(String).join(' · ');
        return '<li><div class="row"><span><b>' + esc(m.name) + '</b>' + (info ? '<br><small>' + info + '</small>' : '') + '</span><span>' + (d ? chip(d.status, CODE_CHIP[d.code]) : '') +
          (d && d.flags.length ? '<br>' + chip(d.flagText, 'a') : '') + '</span></div></li>';
      }).join('');
      render(top('ทีมวันนี้') + '<p class="mute">' + fmtDate(t.today, true) + '</p>' +
        '<h2>รออนุมัติ ' + (t.pending.length ? '(' + t.pending.length + ')' : '') + '</h2>' +
        '<div class="card list-card"><ul class="list">' + (pend || '<li class="mute">ไม่มีคำขอค้าง 👍</li>') + '</ul></div>' +
        '<h2>สถานะวันนี้</h2><div class="card list-card"><ul class="list">' + mem + '</ul></div>' +
        '<button class="btn ghost" onclick="location.reload()">รีเฟรช</button>');
    }, fail);
  }

  /* ---------- router ---------- */

  var PAGES = { bind: pageBind, checkin: pageCheckin, leave: pageLeave, history: pageHistory,
                balance: pageBalance, approve: pageApprove, team: pageTeam };

  function route() {
    closeModal();
    app.onclick = null;
    var p = params().get('p') || 'checkin';
    if (I18N) I18N.page(p !== 'team' && p !== 'approve'); // หน้าของผู้อนุมัติเป็นไทยอย่างเดียว
    (PAGES[p] || pageCheckin)();
  }

  function start() {
    var sn = document.getElementById('shopName');
    if (sn) sn.textContent = CFG.SHOP_NAME || '';
    if (I18N) I18N.start(route);
    if (DEMO) { window.liff = demoLiff(); window.__demoGo = go; route(); return; }
    if (!window.liff) { fail(new Error('โหลด LINE ไม่สำเร็จ ลองเปิดใหม่')); return; }
    liff.init({ liffId: CFG.LIFF_ID }).then(function () {
      if (!liff.isLoggedIn()) { liff.login({ redirectUri: location.href }); return; }
      route();
    }).catch(function (e) {
      fail(new Error('เปิดผ่าน LINE ไม่สำเร็จ (' + (e && e.message || e) + ')'));
    });
  }

  /* ---------- โหมดดูตัวอย่าง (?demo=1) ---------- */

  function demoLiff() {
    return { isApiAvailable: function () { return true; }, scanCodeV2: function () { return Promise.resolve({ value: '?t=ABCDEFGH' }); },
             getContext: function () { return { type: 'none' }; }, closeWindow: function () {} };
  }

  var demoEvents = [];
  function demoApi(action, data) {
    var t = todayISO();
    var lastT = demoEvents.length ? demoEvents[demoEvents.length - 1].type : null;
    var dState = !lastT || lastT === 'out' ? 'off' : lastT === 'break_out' ? 'on_break' : 'working';
    var dBreak = demoEvents.some(function (e) { return e.type === 'break_out'; });
    var dAllowed = dState === 'off' ? ['in'] : dState === 'on_break' ? ['break_in', 'out'] : dBreak ? ['out'] : ['break_out', 'out'];
    var bo = demoEvents.filter(function (e) { return e.type === 'break_out'; })[0];
    var wait = function (v) { return new Promise(function (r) { setTimeout(function () { r(v); }, 300); }); };
    var site = { lat: 13.7563, lng: 100.5018, radius_m: 100 };
    switch (action) {
      case 'status': return wait({ emp: { name: 'มาลี ใจดี', nickname: 'มาลี', role: 'staff' }, shop: CFG.SHOP_NAME || 'ร้าน', site: site,
        maxAccuracy: 100, qrMode: 'off', qrStatus: 'off', now: nowHM(), workDate: t,
        shift: { name: 'กะร้าน', start: '08:00', end: '17:00', breakMin: 60 }, dayOff: false, holiday: '',
        state: dState, allowed: dAllowed, next: dAllowed[0], breakAllowMin: 60,
        openSince: demoEvents.length && dState !== 'off' ? demoEvents[0].time : null,
        breakSince: dState === 'on_break' ? bo.time : null, breakSinceMs: dState === 'on_break' ? bo.ms : null, serverMs: Date.now(),
        suggestMissingIn: false, events: demoEvents.slice() });
      case 'checkin':
        var k = data.kind || dAllowed[0], ev = { type: k, time: nowHM(), ms: Date.now(), result: 'ok', lateMin: 0, earlyMin: 0 };
        if (k === 'break_in' && bo) { ev.breakMin = Math.floor((Date.now() - bo.ms) / 60000); ev.breakOver = 0; }
        demoEvents.push(ev);
        var until = new Date(Date.now() + 3600000);
        return wait({ eventId: 'CK-261209-8F2KQ', kind: k, time: nowHM(), workDate: t, result: 'ok', flags: [], flagText: '', lateMin: 0,
          breakAllowMin: 60, breakUntil: k === 'break_out' ? pad(until.getHours()) + ':' + pad(until.getMinutes()) : undefined,
          breakMin: ev.breakMin, breakOver: ev.breakOver });
      case 'balance': return wait({ year: 2026, note: 'วันลาทุกประเภทไม่ได้รับค่าจ้าง', types: [
        { leave_type: 'sick', name: 'ลาป่วย', quota: null, used: 2, pending: 0, remaining: null, allowHalf: true },
        { leave_type: 'personal', name: 'ลากิจ', quota: null, used: 1.5, pending: 1, remaining: null, allowHalf: true }] });
      case 'leave.preview': return wait({ days: data.half === 'full' ? 1 : 0.5, afterText: 'รวมปีนี้ ' + (data.half === 'full' ? 3 : 2.5) + ' วัน', requireFile: false, overQuota: false,
        warnings: [], range: fmtDate(data.start_date) });
      case 'history': return wait({ today: t, adjustBackdateDays: 7, days: [
        { date: t, code: 'working', status: 'กำลังทำงาน', in: '07:52', out: null, lateMin: 0, flags: [], flagText: '' },
        { date: '2026-12-08', code: 'late', status: 'สาย', in: '08:14', out: '17:05', lateMin: 14, hours: 7.68, breakStart: '12:01', breakEnd: '13:08', breakMin: 67, breakOver: 7, flags: ['no_qr', 'break_over'], flagText: 'ไม่ได้สแกน QR, พักเกินเวลา' },
        { date: '2026-12-07', code: 'ok', status: 'ปกติ', in: '07:47', out: '17:02', lateMin: 0, hours: 8.25, flags: [], flagText: '' },
        { date: '2026-12-05', code: 'leave', status: 'ลา-ลาป่วย', in: null, out: null, lateMin: 0, flags: [], flagText: '' }],
        leaves: [{ id: 'L-1', type: 'ลาป่วย', start: '2026-12-05', end: '2026-12-05', half: 'full', days: 1, status: 'approved', canCancel: false },
                 { id: 'L-2', type: 'ลากิจ', start: '2026-12-24', end: '2026-12-24', half: 'full', days: 1, status: 'pending', canCancel: true }],
        adjustments: [{ id: 'A-1', date: '2026-12-08', action: 'add_out', time: '17:05', status: 'approved' }] });
      case 'team.today': return wait({ today: t, pending: [
        { id: 'L-2', kind: 'leave', name: 'มาลี (มาลี ใจดี)', title: 'ลากิจ 1 วัน', detail: '24 ธ.ค. 69' },
        { id: 'A-2', kind: 'adjust', name: 'ชาย (สมชาย)', title: 'เพิ่มเวลาเข้า 07:55', detail: '8 ธ.ค. 69' }],
        members: [
          { code: 'E01', name: 'มาลี (มาลี ใจดี)', bound: true, day: { code: 'working', status: 'กำลังทำงาน', in: '07:52', flags: [], lateMin: 0 } },
          { code: 'E03', name: 'ชาย (สมชาย)', bound: true, day: { code: 'not_yet', status: 'ยังไม่เข้า', flags: [], lateMin: 0 } },
          { code: 'E06', name: 'แก้ว (แก้วตา)', bound: true, day: { code: 'on_break', status: 'พักอยู่', in: '07:55', breakStart: '12:02', breakNowMin: 64, breakOver: 4, flags: ['break_over'], flagText: 'พักเกินเวลา', lateMin: 0 } },
          { code: 'E04', name: 'ฝน (ฝนทิพย์)', bound: true, day: { code: 'late', status: 'สาย', in: '08:21', flags: ['gps_outside'], flagText: 'อยู่นอกพื้นที่', lateMin: 21 } },
          { code: 'E05', name: 'ต้น (ต้นกล้า)', bound: false, day: { code: 'leave', status: 'ลา-ลาป่วย', flags: [], lateMin: 0 } }] });
      case 'approve.get': return wait({ id: data.id, kind: 'leave', name: 'มาลี (มาลี ใจดี)', status: 'pending', title: 'ขอลากิจ', hasFile: false,
        lines: [['วันที่', '24 ธ.ค. 69'], ['จำนวน', '1 วัน'], ['เหตุผล', 'กลับบ้านต่างจังหวัด'], ['ปี 2569', 'ลากิจไปแล้ว 1.5 · รออนุมัติ 1'], ['ส่งเมื่อ', '2026-12-09 10:12:03']] });
      default: return wait({});
    }
  }

  start();
})();
