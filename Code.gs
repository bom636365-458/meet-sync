/**
 * 📅 약속 맞추기 (meet-sync) — Google Apps Script 백엔드 (Code.gs)
 * ------------------------------------------------------------------
 * ■ 붙이는 법
 *   1) 구글 시트 「클라이언트 약속 시간 조율」을 연 뒤 [확장 프로그램] → [Apps Script]
 *   2) 기본 코드를 지우고 이 파일 내용을 전부 붙여넣고 저장(💾)
 *   3) [배포] → [새 배포] → 웹앱
 *        - 실행 계정: 나
 *        - 액세스 권한: 모든 사용자   ← 클라이언트가 로그인 없이 저장하려면 꼭 '모든 사용자'
 *   4) 나온 웹앱 URL(…/exec)을 복사해 앱의 '연결 확인' 칸에 붙여넣기
 *
 * ■ 시트 구성 (처음 호출 때 ensureSheets_()가 자동으로 만들어 줍니다)
 *   - 약속방: roomId | title | hostName | durationMin | note | dates | slots | status | createdAt | updatedAt | confirmedSlot | confirmedAt
 *   - 응답  : responseId | roomId | clientName | clientContact | selectedSlots | memo | createdAt | updatedAt
 *   - dates / slots / selectedSlots 는 JSON 배열 문자열로 저장합니다. 예) ["2026-12-31 10:00","2026-12-31 11:00"]
 *     (시트가 날짜로 바꿔 버리지 않도록 대괄호로 시작하는 JSON 문자열을 씁니다)
 *
 * ■ API 모양
 *   POST <웹앱 URL>  Content-Type: text/plain;charset=utf-8   body: { "action": "...", "data": { ... } }
 *   GET  <웹앱 URL>?action=...&data=<JSON>            (같은 동작, 읽기는 주소창에서도 확인 가능)
 *   GET  <웹앱 URL>?action=...&data=<JSON>&callback=cb (JSONP — 브라우저 POST가 막힐 때 대체 경로)
 *   응답: { "ok": true, ... }  또는  { "ok": false, "error": "한국어 설명", "code": "..." }
 *
 *   action
 *     ping           연결 확인 → { version, roomCount, responseCount, spreadsheetName, serverTime }
 *     listRooms      약속방 목록(삭제된 방 제외) + 응답 수·최근 응답 시각·확정 시간
 *     getRoom        { roomId } → 방 정보 + responses 배열 전체
 *     createRoom     { title, hostName, durationMin, note, dates[], slots[] } → roomId
 *     updateRoom     { roomId, title?, hostName?, durationMin?, note?, dates?, slots?, status? }  (status: open | closed, 확정된 방에 open → 확정 취소)
 *     submitResponse { roomId, clientName, clientContact?, selectedSlots[], memo? } → responseId, createdAt
 *                    같은 방에 같은 이름으로 다시 저장하면 새 줄을 만들지 않고 그 사람의 응답을 고칩니다.
 *     confirmSlot    { roomId, confirmedSlot } → status 'confirmed'
 *     deleteRoom     { roomId } → status 'deleted' (목록·조회에서 숨김)
 *
 * ■ 보안 주의
 *   - '모든 사용자' 배포 + 이 URL을 아는 사람은 누구나 이 시트의 약속방을 읽고 쓸 수 있습니다.
 *     링크는 클라이언트에게만 보내고, 이 웹앱 주소는 공개 게시판에 올리지 마세요.
 *   - 코드를 고친 뒤에는 [배포] → [배포 관리] → ✏️ 수정 → [새 버전]으로 다시 배포해야 반영됩니다.
 */

/** 비워 두면 이 스크립트가 붙어 있는 스프레드시트를 씁니다. 별도 스크립트로 만들면 시트 ID를 넣으세요. */
var SPREADSHEET_ID = '';

var VERSION = '1.0.0';
var SHEET_ROOMS = '약속방';
var SHEET_RESP = '응답';
var ROOM_HEADERS = ['roomId', 'title', 'hostName', 'durationMin', 'note', 'dates', 'slots', 'status', 'createdAt', 'updatedAt', 'confirmedSlot', 'confirmedAt'];
var RESP_HEADERS = ['responseId', 'roomId', 'clientName', 'clientContact', 'selectedSlots', 'memo', 'createdAt', 'updatedAt'];
var MUTATING = ['createRoom', 'updateRoom', 'submitResponse', 'confirmSlot', 'deleteRoom'];
var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
var SLOT_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
var ID_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

/* ------------------------------------------------------------------ */
/* 진입점 (구글 시트와 웹앱을 이어 주는 코드)                              */
/* ------------------------------------------------------------------ */

/** GET: 읽기·쓰기 모두 지원. callback이 있으면 JSONP로 감쌉니다. */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var cb = p.callback || '';
  try {
    var action = String(p.action || 'ping').trim();
    var data = {};
    if (p.data) {
      try {
        data = JSON.parse(p.data);
      } catch (err) {
        return jsonOut_(fail_('요청 데이터 형식이 올바르지 않아요.', 'bad_request'), cb);
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
    }
    for (var k in p) {
      if (!Object.prototype.hasOwnProperty.call(p, k)) continue;
      if (k === 'action' || k === 'data' || k === 'callback') continue;
      if (data[k] === undefined) data[k] = p[k];
    }
    return jsonOut_(handleAction_(action, data), cb);
  } catch (err) {
    return jsonOut_(fail_('처리 중 문제가 생겼어요: ' + errorMessage_(err), 'server_error'), cb);
  }
}

/** POST: text/plain JSON body { action, data } (CORS 프리플라이트를 피하려고 text/plain) */
function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) || '';
    if (!raw) return jsonOut_(fail_('요청 내용이 비어 있어요.', 'bad_request'), '');
    var body;
    try {
      body = JSON.parse(raw);
    } catch (err2) {
      return jsonOut_(fail_('요청 내용을 읽지 못했어요. JSON 형식인지 확인해 주세요.', 'bad_request'), '');
    }
    var action = String((body && body.action) || '').trim();
    if (!action) return jsonOut_(fail_('무엇을 할지(action) 알려 주지 않았어요.', 'bad_request'), '');
    var data = (body && (body.data || body.payload)) || {};
    return jsonOut_(handleAction_(action, data), '');
  } catch (err) {
    return jsonOut_(fail_('처리 중 문제가 생겼어요: ' + errorMessage_(err), 'server_error'), '');
  }
}

/* ------------------------------------------------------------------ */
/* 액션 처리                                                           */
/* ------------------------------------------------------------------ */

function handleAction_(action, data) {
  action = String(action || '').trim();
  data = data || {};
  try {
    ensureSheets_();

    if (action === 'ping') return ping_();
    if (action === 'listRooms') return listRooms_();
    if (action === 'getRoom') return getRoom_(data);

    if (MUTATING.indexOf(action) < 0) {
      return fail_('알 수 없는 요청이에요: ' + action, 'unknown_action');
    }

    // 동시에 저장 요청이 들어와도 줄이 꼬이지 않게 잠금을 잡고 처리합니다.
    var lock = LockService.getScriptLock();
    var locked = false;
    try {
      locked = lock.tryLock(15000);
    } catch (e1) {
      locked = false;
    }
    if (!locked) {
      return fail_('저장 요청이 몰려 있어요. 잠시 뒤에 다시 눌러 주세요.', 'busy');
    }
    try {
      if (action === 'createRoom') return createRoom_(data);
      if (action === 'updateRoom') return updateRoom_(data);
      if (action === 'submitResponse') return submitResponse_(data);
      if (action === 'confirmSlot') return confirmSlot_(data);
      if (action === 'deleteRoom') return deleteRoom_(data);
      return fail_('알 수 없는 요청이에요: ' + action, 'unknown_action');
    } finally {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  } catch (err) {
    return fail_('처리 중 문제가 생겼어요: ' + errorMessage_(err), 'server_error');
  }
}

/* ------------------------------------------------------------------ */
/* ping / 목록 / 조회                                                   */
/* ------------------------------------------------------------------ */

function ping_() {
  var ss = getSpreadsheet_();
  var rooms = readRooms_();
  var resps = readResponses_('');
  var active = 0;
  for (var i = 0; i < rooms.length; i++) {
    if (rooms[i].status !== 'deleted') active++;
  }
  return {
    ok: true,
    version: VERSION,
    roomCount: active,
    responseCount: resps.length,
    spreadsheetId: ss.getId(),
    spreadsheetName: ss.getName(),
    serverTime: nowIso_()
  };
}

function listRooms_() {
  var rooms = readRooms_();
  var resps = readResponses_('');
  var stats = {};
  for (var i = 0; i < resps.length; i++) {
    var rid = resps[i].roomId;
    if (!stats[rid]) stats[rid] = { count: 0, last: '' };
    stats[rid].count++;
    if (resps[i].updatedAt > stats[rid].last) stats[rid].last = resps[i].updatedAt;
  }
  var out = [];
  // 뒤에 추가된 방이 위로 오도록 거꾸로 훑은 뒤, 만든 시각 최신순으로 정렬합니다.
  for (var j = rooms.length - 1; j >= 0; j--) {
    var room = rooms[j];
    if (room.status === 'deleted') continue;
    var st = stats[room.roomId] || { count: 0, last: '' };
    out.push(roomOut_(room, st.count, st.last));
  }
  out.sort(function (a, b) {
    if (a.createdAt === b.createdAt) return 0;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
  return { ok: true, rooms: out, serverTime: nowIso_() };
}

function getRoom_(data) {
  var roomId = str_(data.roomId).trim();
  if (!roomId) return fail_('어떤 약속방인지 알려 주세요.', 'room_required');
  var room = findRoom_(roomId);
  if (!room || room.status === 'deleted') {
    return fail_('약속방을 찾을 수 없어요. 링크가 바른지 확인해 주세요.', 'room_not_found');
  }
  var resps = readResponses_(roomId).map(respOut_);
  var last = '';
  for (var i = 0; i < resps.length; i++) {
    if (resps[i].updatedAt > last) last = resps[i].updatedAt;
  }
  return { ok: true, room: roomOut_(room, resps.length, last), responses: resps, serverTime: nowIso_() };
}

/* ------------------------------------------------------------------ */
/* 쓰기 액션                                                           */
/* ------------------------------------------------------------------ */

function createRoom_(data) {
  var title = str_(data.title).trim();
  if (!title) return fail_('약속 제목을 적어 주세요.', 'title_required');
  if (title.length > 80) return fail_('제목은 80자까지 적을 수 있어요.', 'title_too_long');

  var hostName = str_(data.hostName).trim();
  if (!hostName) hostName = '봄';
  if (hostName.length > 30) hostName = hostName.slice(0, 30);

  var durationMin = toInt_(data.durationMin, 60);
  if (durationMin < 15 || durationMin > 600 || durationMin % 15 !== 0) {
    return fail_('소요 시간은 15분 단위로 15~600분 사이에서 골라 주세요.', 'bad_duration');
  }

  var note = str_(data.note);
  if (note.length > 500) note = note.slice(0, 500);

  var dates = normalizeDates_(data.dates);
  if (!dates.length) return fail_('되는 날짜를 하나 이상 골라 주세요.', 'dates_required');
  if (dates.length > 31) return fail_('날짜는 한 번에 31일까지 고를 수 있어요.', 'too_many_dates');

  var ns = normalizeSlots_(data.slots, dates);
  if (!ns.ok) return fail_(ns.error, ns.code);
  if (!ns.list.length) return fail_('되는 시간을 하나 이상 골라 주세요.', 'slots_required');
  if (ns.list.length > 400) return fail_('시간 칸이 너무 많아요. 조금 줄여 주세요.', 'too_many_slots');

  var status = str_(data.status) || 'open';
  if (status !== 'open' && status !== 'closed') status = 'open';

  var id = '';
  for (var t = 0; t < 6; t++) {
    id = newId_('r');
    if (!findRoom_(id)) break;
  }

  var now = nowIso_();
  var room = {
    roomId: id,
    title: title,
    hostName: hostName,
    durationMin: durationMin,
    note: note,
    dates: dates,
    slots: ns.list,
    status: status,
    createdAt: now,
    updatedAt: now,
    confirmedSlot: '',
    confirmedAt: ''
  };

  var sh = getSheet_(SHEET_ROOMS, ROOM_HEADERS);
  var row = Math.max(sh.getLastRow() + 1, 2);
  sh.getRange(row, 1, 1, ROOM_HEADERS.length).setValues([roomToRow_(room)]);

  return { ok: true, roomId: id, room: roomOut_(room, 0, ''), serverTime: now };
}

function updateRoom_(data) {
  var roomId = str_(data.roomId).trim();
  if (!roomId) return fail_('어떤 약속방인지 알려 주세요.', 'room_required');
  var room = findRoom_(roomId);
  if (!room || room.status === 'deleted') return fail_('약속방을 찾을 수 없어요.', 'room_not_found');

  var next = {
    roomId: room.roomId,
    title: room.title,
    hostName: room.hostName,
    durationMin: room.durationMin,
    note: room.note,
    dates: room.dates.slice(),
    slots: room.slots.slice(),
    status: room.status,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    confirmedSlot: room.confirmedSlot,
    confirmedAt: room.confirmedAt
  };
  var wasConfirmed = room.status === 'confirmed';

  if (data.title !== undefined) {
    var title = str_(data.title).trim();
    if (!title) return fail_('약속 제목을 적어 주세요.', 'title_required');
    if (title.length > 80) return fail_('제목은 80자까지 적을 수 있어요.', 'title_too_long');
    next.title = title;
  }

  if (data.hostName !== undefined) {
    var hn = str_(data.hostName).trim();
    if (!hn) return fail_('주최자 이름을 적어 주세요.', 'host_required');
    next.hostName = hn.slice(0, 30);
  }

  if (data.durationMin !== undefined) {
    var dm = toInt_(data.durationMin, 0);
    if (dm < 15 || dm > 600 || dm % 15 !== 0) {
      return fail_('소요 시간은 15분 단위로 15~600분 사이에서 골라 주세요.', 'bad_duration');
    }
    next.durationMin = dm;
  }

  if (data.note !== undefined) {
    next.note = str_(data.note).slice(0, 500);
  }

  var wantDates = data.dates !== undefined;
  var wantSlots = data.slots !== undefined;
  if (wantDates || wantSlots) {
    if (wasConfirmed) {
      return fail_('이미 확정된 약속은 날짜와 시간을 바꿀 수 없어요. 먼저 "확정 취소"를 눌러 주세요.', 'room_confirmed');
    }
    var dates = wantDates ? normalizeDates_(data.dates) : next.dates;
    if (!dates.length) return fail_('되는 날짜를 하나 이상 골라 주세요.', 'dates_required');
    if (dates.length > 31) return fail_('날짜는 한 번에 31일까지 고를 수 있어요.', 'too_many_dates');

    var slotList = [];
    if (wantSlots) {
      var nsl = normalizeSlots_(data.slots, dates);
      if (!nsl.ok) return fail_(nsl.error, nsl.code);
      slotList = nsl.list;
      if (!slotList.length) return fail_('되는 시간을 하나 이상 골라 주세요.', 'slots_required');
    } else {
      var keep = {};
      for (var i = 0; i < dates.length; i++) keep[dates[i]] = true;
      for (var j = 0; j < next.slots.length; j++) {
        if (keep[next.slots[j].slice(0, 10)]) slotList.push(next.slots[j]);
      }
      if (!slotList.length) return fail_('남는 시간이 없어요. 시간도 다시 골라 주세요.', 'slots_required');
    }
    next.dates = dates;
    next.slots = slotList;
  }

  if (data.status !== undefined) {
    var st = str_(data.status).trim();
    if (st === 'open') {
      next.status = 'open';
      if (wasConfirmed) {
        // 확정 취소 → 다시 응답을 받습니다.
        next.confirmedSlot = '';
        next.confirmedAt = '';
      }
    } else if (st === 'closed') {
      if (wasConfirmed) {
        return fail_('확정된 약속은 바로 닫을 수 없어요. 먼저 확정을 취소해 주세요.', 'room_confirmed');
      }
      next.status = 'closed';
    } else {
      return fail_('바꿀 수 없는 상태예요.', 'bad_status');
    }
  }

  next.updatedAt = nowIso_();

  var sh = getSheet_(SHEET_ROOMS, ROOM_HEADERS);
  var row = findRow_(sh, roomId);
  if (!row) return fail_('약속방을 찾을 수 없어요.', 'room_not_found');
  sh.getRange(row, 1, 1, ROOM_HEADERS.length).setValues([roomToRow_(next)]);

  var resps = readResponses_(roomId).map(respOut_);
  var last = '';
  for (var k = 0; k < resps.length; k++) {
    if (resps[k].updatedAt > last) last = resps[k].updatedAt;
  }
  return { ok: true, room: roomOut_(next, resps.length, last), responses: resps, serverTime: next.updatedAt };
}

function submitResponse_(data) {
  var roomId = str_(data.roomId).trim();
  if (!roomId) return fail_('어떤 약속방인지 알려 주세요.', 'room_required');
  var room = findRoom_(roomId);
  if (!room || room.status === 'deleted') {
    return fail_('약속방을 찾을 수 없어요. 링크가 바른지 확인해 주세요.', 'room_not_found');
  }
  if (room.status === 'confirmed') {
    return fail_('이미 시간이 정해진 약속이에요. 확정된 시간을 확인해 주세요.', 'room_confirmed');
  }
  if (room.status === 'closed') {
    return fail_('지금은 응답을 받지 않는 약속이에요.', 'room_closed');
  }

  var clientName = str_(data.clientName).trim();
  if (!clientName) return fail_('이름을 적어 주세요.', 'name_required');
  if (clientName.length > 40) return fail_('이름은 40자까지 적을 수 있어요.', 'name_too_long');
  var contact = str_(data.clientContact).trim().slice(0, 80);
  var memo = str_(data.memo).slice(0, 300);

  var ns = normalizeSlots_(data.selectedSlots, room.dates);
  if (!ns.ok) return fail_(ns.error, ns.code);
  if (!ns.list.length) return fail_('되는 시간을 하나 이상 골라 주세요.', 'slots_required');

  var allowed = {};
  for (var a = 0; a < room.slots.length; a++) allowed[room.slots[a]] = true;
  for (var b = 0; b < ns.list.length; b++) {
    if (!allowed[ns.list[b]]) {
      return fail_('주최자가 고른 시간 중에서만 고를 수 있어요. 화면을 새로 고친 뒤 다시 골라 주세요.', 'slot_not_available');
    }
  }

  var sh = getSheet_(SHEET_RESP, RESP_HEADERS);
  var now = nowIso_();
  var existing = readResponses_(roomId);
  var key = nameKey_(clientName);
  var target = null;
  for (var i = 0; i < existing.length; i++) {
    if (nameKey_(existing[i].clientName) === key) { target = existing[i]; break; }
  }

  var resp;
  var wasUpdate = false;
  if (target) {
    // 같은 이름으로 다시 저장 → 앞서 고른 시간을 새 선택으로 고칩니다.
    resp = {
      responseId: target.responseId,
      roomId: roomId,
      clientName: clientName,
      clientContact: contact,
      selectedSlots: ns.list,
      memo: memo,
      createdAt: target.createdAt,
      updatedAt: now
    };
    var trow = findRow_(sh, target.responseId);
    if (trow) {
      sh.getRange(trow, 1, 1, RESP_HEADERS.length).setValues([respToRow_(resp)]);
      wasUpdate = true;
    }
  }
  if (!wasUpdate) {
    if (!target) {
      var rid = '';
      for (var t = 0; t < 6; t++) {
        rid = newId_('p');
        if (!findRow_(sh, rid)) break;
      }
      resp = {
        responseId: rid,
        roomId: roomId,
        clientName: clientName,
        clientContact: contact,
        selectedSlots: ns.list,
        memo: memo,
        createdAt: now,
        updatedAt: now
      };
    }
    var row = Math.max(sh.getLastRow() + 1, 2);
    sh.getRange(row, 1, 1, RESP_HEADERS.length).setValues([respToRow_(resp)]);
  }

  return {
    ok: true,
    responseId: resp.responseId,
    createdAt: resp.createdAt,
    updatedAt: now,
    updated: wasUpdate,
    response: respOut_(resp),
    serverTime: now
  };
}

function confirmSlot_(data) {
  var roomId = str_(data.roomId).trim();
  if (!roomId) return fail_('어떤 약속방인지 알려 주세요.', 'room_required');
  var room = findRoom_(roomId);
  if (!room || room.status === 'deleted') return fail_('약속방을 찾을 수 없어요.', 'room_not_found');

  var slot = normSlot_(data.confirmedSlot);
  if (!slot) return fail_('확정할 시간을 골라 주세요.', 'slot_required');
  if (room.slots.indexOf(slot) < 0) {
    return fail_('주최자가 가능하다고 고른 시간 중에서만 확정할 수 있어요.', 'slot_not_available');
  }

  var now = nowIso_();
  room.status = 'confirmed';
  room.confirmedSlot = slot;
  room.confirmedAt = now;
  room.updatedAt = now;

  var sh = getSheet_(SHEET_ROOMS, ROOM_HEADERS);
  var row = findRow_(sh, roomId);
  if (!row) return fail_('약속방을 찾을 수 없어요.', 'room_not_found');
  sh.getRange(row, 1, 1, ROOM_HEADERS.length).setValues([roomToRow_(room)]);

  var resps = readResponses_(roomId).map(respOut_);
  var last = '';
  for (var i = 0; i < resps.length; i++) {
    if (resps[i].updatedAt > last) last = resps[i].updatedAt;
  }
  return { ok: true, room: roomOut_(room, resps.length, last), confirmedSlot: slot, confirmedAt: now, serverTime: now };
}

function deleteRoom_(data) {
  var roomId = str_(data.roomId).trim();
  if (!roomId) return fail_('어떤 약속방인지 알려 주세요.', 'room_required');
  var room = findRoom_(roomId);
  if (!room) return fail_('약속방을 찾을 수 없어요.', 'room_not_found');
  var now = nowIso_();
  if (room.status !== 'deleted') {
    room.status = 'deleted';
    room.updatedAt = now;
    var sh = getSheet_(SHEET_ROOMS, ROOM_HEADERS);
    var row = findRow_(sh, roomId);
    if (row) sh.getRange(row, 1, 1, ROOM_HEADERS.length).setValues([roomToRow_(room)]);
  }
  return { ok: true, roomId: roomId, deleted: true, serverTime: now };
}

/* ------------------------------------------------------------------ */
/* 시트 읽기/쓰기                                                      */
/* ------------------------------------------------------------------ */

function ensureSheets_() {
  getSheet_(SHEET_ROOMS, ROOM_HEADERS);
  getSheet_(SHEET_RESP, RESP_HEADERS);
}

function getSpreadsheet_() {
  if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('스프레드시트를 찾지 못했어요. 시트에서 [확장 프로그램] → [Apps Script]로 연 스크립트인지 확인해 주세요.');
  }
  return active;
}

function getSheet_(name, headers) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);

  var first = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  var same = true;
  for (var i = 0; i < headers.length; i++) {
    if (String(first[i] === null || first[i] === undefined ? '' : first[i]).trim() !== headers[i]) {
      same = false;
      break;
    }
  }
  if (!same) sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  try { sh.setFrozenRows(1); } catch (ignore) {}
  return sh;
}

function readRooms_() {
  var sh = getSheet_(SHEET_ROOMS, ROOM_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var values = sh.getRange(2, 1, last - 1, ROOM_HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var id = str_(r[0]).trim();
    if (!id) continue;
    out.push({
      roomId: id,
      title: str_(r[1]),
      hostName: str_(r[2]),
      durationMin: toInt_(r[3], 60),
      note: str_(r[4]),
      dates: normalizeDates_(parseJsonArray_(r[5])),
      slots: parseJsonArray_(r[6]).map(function (s) { return normSlot_(s); }).filter(function (s) { return !!s; }),
      status: str_(r[7]) || 'open',
      createdAt: iso_(r[8]),
      updatedAt: iso_(r[9]),
      confirmedSlot: normSlot_(r[10]),
      confirmedAt: iso_(r[11])
    });
  }
  return out;
}

/** roomId를 주면 그 방의 응답만, 비우면 전체 응답 */
function readResponses_(roomId) {
  var sh = getSheet_(SHEET_RESP, RESP_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var values = sh.getRange(2, 1, last - 1, RESP_HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var id = str_(r[0]).trim();
    if (!id) continue;
    var rid = str_(r[1]).trim();
    if (roomId && rid !== roomId) continue;
    out.push({
      responseId: id,
      roomId: rid,
      clientName: str_(r[2]),
      clientContact: str_(r[3]),
      selectedSlots: parseJsonArray_(r[4]).map(function (s) { return normSlot_(s); }).filter(function (s) { return !!s; }),
      memo: str_(r[5]),
      createdAt: iso_(r[6]),
      updatedAt: iso_(r[7])
    });
  }
  return out;
}

function findRoom_(roomId) {
  if (!roomId) return null;
  var rooms = readRooms_();
  for (var i = 0; i < rooms.length; i++) {
    if (rooms[i].roomId === roomId) return rooms[i];
  }
  return null;
}

/** 첫 번째 열(id 열)에서 id가 있는 행 번호(1부터). 없으면 0 */
function findRow_(sh, id) {
  if (!id) return 0;
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (str_(ids[i][0]).trim() === String(id)) return i + 2;
  }
  return 0;
}

function roomToRow_(room) {
  return [
    room.roomId,
    room.title,
    room.hostName,
    room.durationMin,
    room.note,
    JSON.stringify(room.dates || []),
    JSON.stringify(room.slots || []),
    room.status,
    room.createdAt,
    room.updatedAt,
    room.confirmedSlot || '',
    room.confirmedAt || ''
  ];
}

function respToRow_(resp) {
  return [
    resp.responseId,
    resp.roomId,
    resp.clientName,
    resp.clientContact || '',
    JSON.stringify(resp.selectedSlots || []),
    resp.memo || '',
    resp.createdAt,
    resp.updatedAt
  ];
}

function roomOut_(room, responseCount, lastResponseAt) {
  return {
    roomId: room.roomId,
    title: room.title,
    hostName: room.hostName,
    durationMin: room.durationMin,
    note: room.note,
    dates: room.dates,
    slots: room.slots,
    status: room.status,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    confirmedSlot: room.confirmedSlot || '',
    confirmedAt: room.confirmedAt || '',
    responseCount: responseCount || 0,
    lastResponseAt: lastResponseAt || ''
  };
}

function respOut_(r) {
  return {
    responseId: r.responseId,
    roomId: r.roomId,
    clientName: r.clientName,
    clientContact: r.clientContact || '',
    selectedSlots: r.selectedSlots || [],
    memo: r.memo || '',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt
  };
}

/* ------------------------------------------------------------------ */
/* 값 정리 도우미                                                      */
/* ------------------------------------------------------------------ */

function fail_(message, code) {
  return { ok: false, error: message, code: code || 'error' };
}

function str_(v) {
  if (v === null || v === undefined) return '';
  return String(v);
}

function toInt_(v, fallback) {
  if (v === null || v === undefined || v === '') return fallback;
  var n = Number(v);
  if (!isFinite(n)) return fallback;
  return Math.round(n);
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

function nowIso_() {
  return new Date().toISOString();
}

/** 시트가 날짜를 Date 객체로 바꿔 놔도 ISO 문자열로 되돌립니다. */
function iso_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) return v.toISOString();
  return String(v);
}

/** 시트가 날짜로 바꿔 놔도 'YYYY-MM-DD' 문자열로 되돌립니다. */
function dateStr_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    return v.getFullYear() + '-' + pad2_(v.getMonth() + 1) + '-' + pad2_(v.getDate());
  }
  var s = String(v).trim().replace(/^'/, '');
  var m = s.match(/^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
  if (m) return m[1] + '-' + pad2_(Number(m[2])) + '-' + pad2_(Number(m[3]));
  return s;
}

/** 'YYYY-MM-DD HH:MM' 꼴로 맞춥니다. 시트가 Date로 바꿔 둔 값도 살려 냅니다. */
function normSlot_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    return v.getFullYear() + '-' + pad2_(v.getMonth() + 1) + '-' + pad2_(v.getDate()) + ' ' +
      pad2_(v.getHours()) + ':' + pad2_(v.getMinutes());
  }
  var s = String(v).trim().replace(/^'/, '');
  var m = s.match(/^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})[ T]+(\d{1,2}):(\d{2})/);
  if (m) {
    return m[1] + '-' + pad2_(Number(m[2])) + '-' + pad2_(Number(m[3])) + ' ' +
      pad2_(Number(m[4])) + ':' + m[5];
  }
  return s;
}

/** ['2026-12-31', ...] → 정리된 'YYYY-MM-DD' 배열(중복 제거, 오름차순) */
function normalizeDates_(input) {
  if (Array.isArray(input)) {
    // 그대로
  } else if (typeof input === 'string' && input) {
    input = parseJsonArray_(input);
  } else {
    return [];
  }
  var out = [];
  var seen = {};
  for (var i = 0; i < input.length; i++) {
    var s = dateStr_(input[i]);
    var m = s.match(DATE_RE);
    if (!m) continue;
    var y = Number(m[1]);
    var mo = Number(m[2]);
    var d = Number(m[3]);
    if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    if (seen[s]) continue;
    seen[s] = true;
    out.push(s);
  }
  out.sort();
  return out;
}

/** 시간 목록을 검사하고 'YYYY-MM-DD HH:MM' 배열로 정리합니다. { ok, list } 또는 { ok:false, code, error } */
function normalizeSlots_(input, dates) {
  if (!Array.isArray(input)) {
    return { ok: false, code: 'bad_slots', error: '시간 목록 형식이 올바르지 않아요.' };
  }
  var dateSet = {};
  for (var i = 0; i < dates.length; i++) dateSet[dates[i]] = true;
  var out = [];
  var seen = {};
  for (var j = 0; j < input.length; j++) {
    var s = normSlot_(input[j]);
    var m = s.match(SLOT_RE);
    if (!m) {
      return { ok: false, code: 'bad_slot', error: '시간 형식이 올바르지 않아요: ' + str_(input[j]) };
    }
    var hh = Number(m[4]);
    var mm = Number(m[5]);
    if (hh > 23 || mm > 59) {
      return { ok: false, code: 'bad_slot', error: '시간 형식이 올바르지 않아요: ' + str_(input[j]) };
    }
    var d = m[1] + '-' + m[2] + '-' + m[3];
    if (!dateSet[d]) {
      return { ok: false, code: 'slot_not_in_dates', error: '고르지 않은 날짜의 시간이 들어 있어요: ' + s };
    }
    if (seen[s]) continue;
    seen[s] = true;
    out.push(s);
  }
  out.sort();
  return { ok: true, list: out };
}

function parseJsonArray_(v) {
  if (Array.isArray(v)) return v.slice();
  var s = str_(v).trim().replace(/^'/, '');
  if (!s) return [];
  if (s.charAt(0) === '[') {
    try {
      var a = JSON.parse(s);
      if (Array.isArray(a)) return a;
    } catch (err) {}
  }
  var parts = s.split(/[,\n]+/);
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var t = parts[i].trim();
    if (t) out.push(t);
  }
  return out;
}

/** 같은 이름인지 비교할 때 쓰는 열쇠값: 공백 제거 + 소문자 */
function nameKey_(name) {
  return str_(name).replace(/\s+/g, '').toLowerCase();
}

function newId_(prefix) {
  var s = '';
  for (var i = 0; i < 7; i++) s += ID_CHARS.charAt(Math.floor(Math.random() * ID_CHARS.length));
  return prefix + s;
}

function errorMessage_(err) {
  if (!err) return '알 수 없는 오류';
  return String(err.message || err);
}

function jsonOut_(obj, callback) {
  var json = JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  var cb = typeof callback === 'string' && /^[A-Za-z_$][\w$]*$/.test(callback) ? callback : '';
  if (cb) {
    return ContentService.createTextOutput(cb + '(' + json + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* 편의 함수: Apps Script 편집기에서 ▶ 실행해 연결해 볼 수 있어요          */
/* ------------------------------------------------------------------ */

/** 편집기에서 실행 → 시트 탭·헤더가 제대로 있는지 만들고 결과를 보여 줍니다. */
function testPing() {
  return handleAction_('ping', {});
}

/** 편집기에서 실행 → 약속방/응답 탭과 1행 헤더를 자동으로 만듭니다. */
function setupSheets() {
  ensureSheets_();
  return '탭과 헤더 준비 완료';
}
