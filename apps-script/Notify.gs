/**
 * Notify.gs — ส่งข้อความ LINE (push) นับโควตา และ Rich menu
 *
 * ความสำคัญ (priority):
 *   low    = เตือนยังไม่เข้างาน → หยุดส่งเมื่อใช้โควตาถึง 80%
 *   normal = เรื่องอื่นทั้งหมด → หยุดเมื่อถึง 100%
 */

var LINE_API = 'https://api.line.me/v2/bot';

function lineFetch_(path, opts) {
  opts = opts || {};
  var params = {
    method: opts.method || 'post',
    headers: { Authorization: 'Bearer ' + requireProp_('LINE_CHANNEL_ACCESS_TOKEN') },
    muteHttpExceptions: true
  };
  if (opts.retryKey) params.headers['X-Line-Retry-Key'] = opts.retryKey;
  if (opts.json !== undefined) { params.contentType = 'application/json'; params.payload = JSON.stringify(opts.json); }
  if (opts.blob) { params.contentType = opts.blob.getContentType(); params.payload = opts.blob.getBytes(); }
  var host = opts.data ? 'https://api-data.line.me/v2/bot' : LINE_API;
  var res = UrlFetchApp.fetch(host + path, params);
  var code = res.getResponseCode();
  if (code >= 300 && code !== 409) throw new Error('LINE API ' + path + ' → ' + code + ' ' + res.getContentText().slice(0, 300));
  var txt = res.getContentText();
  return txt ? JSON.parse(txt) : {};
}

function pushKey_() { return 'PUSH_' + dateStr_(new Date()).slice(0, 7); }
function pushCount_() { return Number(prop_(pushKey_()) || 0); }

/** ส่ง push ถ้ายังมีโควตา คืน true เมื่อส่งสำเร็จ */
function push_(to, messages, priority) {
  if (!to) return false;
  var s = getSettings_(), used = pushCount_();
  var limit = priority === 'low' ? s.push_quota * 0.8 : s.push_quota;
  if (used >= limit) return false;
  try {
    lineFetch_('/message/push', { json: { to: to, messages: messages }, retryKey: Utilities.getUuid() });
    setProp_(pushKey_(), String(used + 1));
    return true;
  } catch (e) {
    logError_('PUSH', 'push', '', e);
    return false;
  }
}

function pushText_(to, text, priority) {
  return push_(to, [{ type: 'text', text: text.slice(0, 4900) }], priority);
}

/** ข้อความถึงพนักงาน: คนที่เลือกภาษาพม่าได้พม่าก่อน แล้วตามด้วยไทย (คนอื่นจะได้ช่วยอ่านให้ได้) */
function pushStaff_(emp, th, my, priority) {
  return pushText_(emp.line_user_id, prop_('LANG_' + emp.emp_code) === 'my' ? my + '\n\n' + th : th, priority);
}

function approverIds_() {
  return getEmployees_().filter(function (e) { return e.role === 'approver' && e.status === 'active' && e.line_user_id; })
    .map(function (e) { return e.line_user_id; });
}

function notifyApprovers_(text, priority) {
  approverIds_().forEach(function (id) { pushText_(id, text, priority); });
}

function liffUrl_(query) {
  return 'https://liff.line.me/' + getSettings_().liff_id + (query ? '?' + query : '');
}

/** Flex message คำขอใหม่ พร้อมปุ่มเปิดหน้าอนุมัติใน LIFF (ไม่ใช้ postback เพราะไม่มี webhook) */
function notifyRequest_(id, title, lines) {
  var bubble = {
    type: 'bubble',
    body: {
      type: 'box', layout: 'vertical', spacing: 'sm',
      contents: [{ type: 'text', text: title, weight: 'bold', size: 'md', wrap: true }].concat(
        lines.map(function (l) { return { type: 'text', text: l, size: 'sm', color: '#555555', wrap: true }; }))
    },
    footer: {
      type: 'box', layout: 'vertical',
      contents: [{ type: 'button', style: 'primary', color: '#0b8a52', height: 'sm',
                   action: { type: 'uri', label: 'ดูและอนุมัติ', uri: liffUrl_('p=approve&id=' + encodeURIComponent(id)) } }]
    }
  };
  var msg = [{ type: 'flex', altText: title, contents: bubble }];
  approverIds_().forEach(function (to) { push_(to, msg, 'normal'); });
}

/* ---------- Rich menu ---------- */

function richMenuBody_(kind, s) {
  var uri = function (p) { return { type: 'uri', uri: 'https://liff.line.me/' + s.liff_id + '?p=' + p }; };
  var last = kind === 'approver'
    ? uri('team')
    : { type: 'message', text: 'ติดต่อร้าน' };
  return {
    size: { width: 2500, height: 1686 },
    selected: true,
    name: 'checkin-' + kind,
    chatBarText: 'เมนูพนักงาน',
    areas: [
      { bounds: { x: 0, y: 0, width: 1000, height: 1686 }, action: uri('checkin') },
      { bounds: { x: 1000, y: 0, width: 750, height: 843 }, action: uri('leave') },
      { bounds: { x: 1750, y: 0, width: 750, height: 843 }, action: uri('history') },
      { bounds: { x: 1000, y: 843, width: 750, height: 843 }, action: uri('balance') },
      { bounds: { x: 1750, y: 843, width: 750, height: 843 }, action: last }
    ]
  };
}

/** สร้าง Rich menu 2 แบบ อัปโหลดรูปจากโฟลเดอร์ richmenu ของหน้า LIFF ตั้งแบบพนักงานเป็นค่าเริ่มต้น */
function setupRichMenus_() {
  var s = getSettings_();
  if (!s.liff_page_url || s.liff_page_url === '/') throw new Error('ใส่ liff_page_url ในแท็บ Settings ก่อน');
  ['RICHMENU_STAFF', 'RICHMENU_APPROVER'].forEach(function (k) {
    var old = prop_(k);
    if (old) { try { lineFetch_('/richmenu/' + old, { method: 'delete' }); } catch (e) { /* ลบไม่ได้ก็ข้าม */ } }
  });
  var ids = {};
  ['staff', 'approver'].forEach(function (kind) {
    var created = lineFetch_('/richmenu', { json: richMenuBody_(kind, s) });
    var img = UrlFetchApp.fetch(s.liff_page_url + 'richmenu/' + kind + '.png').getBlob().setContentType('image/png');
    lineFetch_('/richmenu/' + created.richMenuId + '/content', { blob: img, data: true });
    ids[kind] = created.richMenuId;
  });
  setProp_('RICHMENU_STAFF', ids.staff);
  setProp_('RICHMENU_APPROVER', ids.approver);
  lineFetch_('/user/all/richmenu/' + ids.staff);
  var n = 0;
  getEmployees_().forEach(function (e) {
    if (e.line_user_id && e.status === 'active') { linkRichMenuForRole_(e.line_user_id, e.role); n++; }
  });
  return n;
}

function linkRichMenuForRole_(userId, role) {
  var approverMenu = prop_('RICHMENU_APPROVER');
  if (role === 'approver' && approverMenu) {
    lineFetch_('/user/' + userId + '/richmenu/' + approverMenu);
  } else {
    // ไม่มีเมนูเฉพาะคน = ใช้เมนูพนักงาน (ค่าเริ่มต้น) — ถ้ายังไม่เคยผูก LINE จะตอบ 404 ซึ่งไม่เป็นไร
    try { lineFetch_('/user/' + userId + '/richmenu', { method: 'delete' }); } catch (e) { /* ignore */ }
  }
}
