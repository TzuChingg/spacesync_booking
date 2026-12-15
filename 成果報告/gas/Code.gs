/**
 * @fileoverview 智慧空間預約管理系統 — Google Apps Script 後端 Web App API
 * 支援 GitHub Pages (Vue 3) 透過 GET 與 text/plain POST 跨網域呼叫
 */

const CACHE_TTL_SEC = 300;
const SESSION_TTL_SEC = 28800; // 8 小時
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 小時

// ============================================================================
// 1. Web App 入口 (doGet / doPost)
// ============================================================================

/**
 * 處理 GET 請求（公開資料查詢與版本號輪詢）
 * @param {GoogleAppsScript.Events.DoGet} e
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'getRev';
    if (action === 'getPublicData') {
      return jsonOut_({ ok: true, data: getPublicData_() });
    }
    if (action === 'getRev') {
      return jsonOut_({ ok: true, data: getRevInfo_() });
    }
    return jsonOut_({ ok: false, error: 'UNKNOWN_ACTION', message: '不支援的 GET 操作：' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: 'SERVER_ERROR', message: err.message || String(err) });
  }
}

/**
 * 處理 POST 請求（統一接收 text/plain JSON 字串以避開 CORS Preflight）
 * @param {GoogleAppsScript.Events.DoPost} e
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const req = JSON.parse(raw);
    const action = req.action || '';
    const payload = req.payload || {};
    const token = req.token || '';

    const result = routePostAction_(action, payload, token);
    return jsonOut_({ ok: true, data: result });
  } catch (err) {
    const code = err.code || 'BAD_REQUEST';
    return jsonOut_({ ok: false, error: code, message: err.message || String(err) });
  }
}

/**
 * 分派 POST 路由與權限檢核
 */
function routePostAction_(action, payload, token) {
  // 公開認證與相容端點
  switch (action) {
    case 'confirmApply': return withLock_(function () { return confirmApply_(payload); });
    case 'queryStatus': return queryStatus_(payload);
    case 'lookupStaffProfile': return lookupStaffProfile_(payload);
    case 'confirmCancel': return withLock_(function () { return confirmCancel_(payload); });
    case 'login': return login_(payload);
    case 'logout': return logout_(token);
    case 'sendSetupCode': return sendSetupCode_(payload);
    case 'setPassword': return setPassword_(payload);
  }

  // 需登入之一般員工端點 (user 以上)
  const userSession = requireAuth_(token, 'user');
  switch (action) {
    case 'getMe': return getMe_(userSession);
    case 'changePassword': return withLock_(function () { return changePassword_(payload, userSession); });
    case 'submitApply': return withLock_(function () { return submitApply_(payload, userSession); });
    case 'findApplies': return findApplies_(payload, userSession);
    case 'requestCancel': return withLock_(function () { return requestCancel_(payload, userSession); });
  }

  // 需登入之排程管理端點 (staff 以上)
  const session = requireAuth_(token, 'staff');
  switch (action) {
    case 'saveBooking': return withLock_(function () { return saveBooking_(payload, session); });
    case 'saveBatchBookings': return withLock_(function () { return saveBatchBookings_(payload, session); });
    case 'yieldBooking': return withLock_(function () { return yieldBooking_(payload, session); });
    case 'deleteBooking': return withLock_(function () { return setBookingStatus_(payload.bookingId, 'DELETED', session, 'DELETE'); });
    case 'restoreBooking': return withLock_(function () { return setBookingStatus_(payload.bookingId, 'APPROVED', session, 'RESTORE'); });
    case 'markUnused': return withLock_(function () { return markUnused_(payload, session); });
    case 'getUsageStats': return getUsageStats_(payload);
  }

  // 需 admin 以上權限
  requireAuth_(token, 'admin');
  switch (action) {
    case 'listPendingApplies': return listPendingApplies_();
    case 'approveApply': return withLock_(function () { return approveApply_(payload, session); });
    case 'rejectApply': return withLock_(function () { return rejectApply_(payload, session); });
    case 'rejectExpiredApplies': return withLock_(function () { return rejectExpiredApplies_(payload, session); });
    case 'checkImportConflicts': return checkImportConflicts_(payload);
    case 'commitImport': return withLock_(function () { return commitImport_(payload, session); });
    case 'syncCalendar': return withLock_(function () { return syncCalendar_(payload, session); });
    case 'checkCalendarChanges': return checkCalendarChanges_(payload);
    case 'manageClosedPeriods': return withLock_(function () { return manageClosedPeriods_(payload, session); });
    case 'updateSystemSettings': return withLock_(function () { return updateSystemSettings_(payload, session); });
  }

  // 需 superadmin 權限
  requireAuth_(token, 'superadmin');
  switch (action) {
    case 'manageStaff': return withLock_(function () { return manageStaff_(payload, session); });
    case 'getAuditLogs': return getAuditLogs_(payload);
    default: throw createError_('UNKNOWN_ACTION', '不支援的操作：' + action);
  }
}

// ============================================================================
// 2. 公開查詢與快取
// ============================================================================

function getRevInfo_() {
  const settings = getSettingsMap_();
  const bookings = getSheetRows_('Bookings');
  const pendingCount = bookings.filter(function (b) { return b.status === 'PENDING'; }).length;
  return {
    rev: settings.rev || '0',
    pendingCount: pendingCount
  };
}

function getPublicData_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('PUBLIC_DATA_V1');
  if (cached) {
    return JSON.parse(cached);
  }

  const settings = getSettingsMap_();
  const rooms = getSheetRows_('Rooms')
    .filter(function (r) { return toBool_(r.isActive); })
    .sort(function (a, b) { return Number(a.sortOrder) - Number(b.sortOrder); });

  const holidays = getSheetRows_('Holidays').map(function (h) {
    return {
      date: formatDateStr_(h.date),
      name: h.name,
      isHoliday: toBool_(h.isHoliday)
    };
  });
  const closedPeriods = getSheetRows_('ClosedPeriods').map(function (c) {
    return {
      closedId: c.closedId,
      roomId: c.roomId,
      startDate: formatDateStr_(c.startDate),
      endDate: formatDateStr_(c.endDate),
      startHour: Number(c.startHour),
      endHour: Number(c.endHour),
      reason: c.reason
    };
  });

  // 僅回傳公開必要欄位，嚴格過濾信箱、電話、員工編號與 Token
  const bookings = getSheetRows_('Bookings')
    .filter(function (b) { return b.status === 'APPROVED' || b.status === 'PENDING'; })
    .map(function (b) {
      return {
        bookingId: b.bookingId,
        roomId: b.roomId,
        subRooms: b.subRooms ? String(b.subRooms).split(',').map(Number).filter(Boolean) : [],
        date: formatDateStr_(b.date),
        startHour: Number(b.startHour),
        endHour: Number(b.endHour),
        title: b.title,
        unit: b.unit,
        borrowerName: b.borrowerName,
        status: b.status,
        keyRequired: toBool_(b.keyRequired),
        isUnused: toBool_(b.isUnused)
      };
    });

  const data = {
    rev: settings.rev || String(Date.now()),
    orgName: settings.orgName || '示範大學教學空間中心',
    openMonthsCount: Number(settings.openMonthsCount || 3),
    minLeadWorkdays: settings.minLeadWorkdays !== undefined && settings.minLeadWorkdays !== '' ? Number(settings.minLeadWorkdays) : 0,
    contactExt: String(settings.contactExt || ''),
    rooms: rooms,
    bookings: bookings,
    holidays: holidays,
    closedPeriods: closedPeriods
  };

  try {
    cache.put('PUBLIC_DATA_V1', JSON.stringify(data), CACHE_TTL_SEC);
  } catch (ignore) {
    // 超過單筆快取 100KB 上限時略過快取
  }
  return data;
}

function bumpRevAndClearCache_() {
  const rev = String(Date.now());
  upsertSetting_('rev', rev);
  CacheService.getScriptCache().remove('PUBLIC_DATA_V1');
  return rev;
}

// ============================================================================
// 3. 線上申請、兩階段信箱確認與取消流程
// ============================================================================

function submitApply_(payload, session) {
  validateBookingInput_(payload);
  const actorEmpId = session && session.empId ? String(session.empId).trim() : String(payload.empId || '').trim();
  if (!actorEmpId || !String(payload.phone || '').trim()) {
    throw createError_('VALIDATION_ERROR', '缺少必填欄位（員工編號／員代或聯絡分機）。');
  }

  const staff = findActiveStaffByEmpId_(actorEmpId);
  if (!staff) {
    throw createError_('STAFF_EMPID_REQUIRED', '僅限內部人員申請，查無此員工編號／員代（請確認是否輸入正確）。');
  }

  const settings = getSettingsMap_();
  const minLead = settings.minLeadWorkdays !== undefined && settings.minLeadWorkdays !== '' ? Number(settings.minLeadWorkdays) : 0;
  const todayStr = formatDateStr_(new Date());
  if (payload.date < todayStr) {
    throw createError_('LEAD_TIME_ERROR', '不可申請已過去的日期。');
  }
  if (minLead > 0 && !checkLeadWorkdays_(payload.date, minLead)) {
    throw createError_('LEAD_TIME_ERROR', '線上申請須於借用日前至少 ' + minLead + ' 天提出。');
  }

  const room = findRoomById_(payload.roomId);
  if (!room || !toBool_(room.allowOnline)) {
    throw createError_('ROOM_NOT_OPEN', '該空間目前不開放線上申請。');
  }

  assertNoConflict_(payload.roomId, payload.subRooms || [], payload.date, payload.startHour, payload.endHour, null);

  const now = new Date();
  const applyId = generateApplyId_(now);
  const keyRequired = isKeyRequired_(payload.date, payload.startHour, payload.endHour);

  const rowObj = {
    bookingId: 'BK-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
    applyId: applyId,
    roomId: payload.roomId,
    subRooms: (payload.subRooms || []).join(','),
    date: payload.date,
    startHour: Number(payload.startHour),
    endHour: Number(payload.endHour),
    title: String(payload.title).trim(),
    unit: String(payload.unit).trim(),
    borrowerName: String(staff.name || payload.borrowerName || '').trim(),
    empId: String(staff.empId || payload.empId || '').trim(),
    email: String(staff.email || payload.email).trim().toLowerCase(),
    phone: String(payload.phone || '').trim(),
    attendees: Number(payload.attendees || 0),
    note: String(payload.note || '').trim(),
    status: 'PENDING',
    confirmToken: '',
    tokenExpiresAt: '',
    keyRequired: keyRequired,
    isUnused: false,
    gcalEventId: '',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  };

  appendRowObj_('Bookings', rowObj);
  bumpRevAndClearCache_();
  writeAudit_('PUBLIC', 'APPLY', applyId, { roomId: payload.roomId, date: payload.date }, payload.clientMeta);

  return { applyId: applyId, keyRequired: keyRequired, status: 'PENDING' };
}

/**
 * @deprecated 舊兩階段申請確認流程（目前已改為免信箱確認、送出即為 PENDING）
 */
function confirmApply_(payload) {
  const applyId = String(payload.applyId || '').trim();
  const tokenHash = hashText_(String(payload.token || '').trim());
  const row = findBookingByApplyId_(applyId);

  if (!row || row.status !== 'UNCONFIRMED') {
    throw createError_('INVALID_STATE', '申請單不存在或已完成確認。');
  }
  if (row.confirmToken !== tokenHash || new Date(row.tokenExpiresAt).getTime() < Date.now()) {
    throw createError_('TOKEN_INVALID', '確認連結無效或已逾 24 小時有效期。');
  }

  const subRooms = row.subRooms ? String(row.subRooms).split(',').map(Number).filter(Boolean) : [];
  assertNoConflict_(row.roomId, subRooms, formatDateStr_(row.date), Number(row.startHour), Number(row.endHour), row.bookingId);

  updateRowByPk_('Bookings', 'bookingId', row.bookingId, {
    status: 'PENDING',
    confirmToken: '',
    updatedAt: new Date().toISOString()
  });

  bumpRevAndClearCache_();
  writeAudit_('PUBLIC', 'CONFIRM', applyId, { bookingId: row.bookingId }, '');
  return { applyId: applyId, status: 'PENDING' };
}

function queryStatus_(payload) {
  const applyId = String(payload.applyId || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const row = findBookingByApplyId_(applyId);
  if (!row || String(row.email).toLowerCase() !== email) {
    throw createError_('NOT_FOUND', '查無相符的申請編號與信箱紀錄。');
  }
  return {
    applyId: row.applyId,
    roomId: row.roomId,
    subRooms: row.subRooms,
    date: formatDateStr_(row.date),
    startHour: Number(row.startHour),
    endHour: Number(row.endHour),
    title: row.title,
    status: row.status,
    keyRequired: toBool_(row.keyRequired),
    note: row.note,
    updatedAt: row.updatedAt
  };
}

function findApplies_(payload, session) {
  const actorEmpId = session && session.empId ? String(session.empId).trim() : String(payload.empId || '').trim();
  if (!actorEmpId) {
    throw createError_('UNAUTHORIZED', '請先登入系統。');
  }

  const targetEmp = actorEmpId.toLowerCase();
  const roomNameById = {};
  getSheetRows_('Rooms').forEach(function (r) {
    roomNameById[r.roomId] = r.name;
  });

  const matches = getSheetRows_('Bookings')
    .filter(function (b) {
      return String(b.empId || '').trim().toLowerCase() === targetEmp;
    })
    .map(function (b) {
      return {
        bookingId: b.bookingId,
        applyId: b.applyId || b.bookingId,
        roomId: b.roomId,
        roomName: roomNameById[b.roomId] || b.roomId,
        subRooms: b.subRooms ? String(b.subRooms).split(',').map(Number).filter(Boolean) : [],
        date: formatDateStr_(b.date),
        startHour: Number(b.startHour),
        endHour: Number(b.endHour),
        title: b.title,
        unit: b.unit,
        borrowerName: b.borrowerName,
        status: b.status,
        keyRequired: toBool_(b.keyRequired),
        note: b.note,
        updatedAt: b.updatedAt
      };
    })
    .sort(function (a, b) {
      return b.date.localeCompare(a.date) || a.startHour - b.startHour;
    });

  return { list: matches };
}

function requestCancel_(payload, session) {
  const targetId = String(payload.applyId || payload.bookingId || '').trim();
  const actorEmpId = session && session.empId ? String(session.empId).trim() : String(payload.empId || '').trim();
  if (!actorEmpId) {
    throw createError_('UNAUTHORIZED', '請先登入系統。');
  }
  const staffEmp = actorEmpId.toLowerCase();

  const row = getSheetRows_('Bookings').find(function (b) {
    const idMatch = String(b.applyId) === targetId || String(b.bookingId) === targetId;
    if (!idMatch) return false;
    return String(b.empId || '').trim().toLowerCase() === staffEmp;
  });

  if (!row) {
    throw createError_('NOT_FOUND', '查無相符的申請紀錄。');
  }
  if (row.status === 'PENDING') {
    throw createError_('INVALID_STATE', '審核中之申請不可自行取消，請待審核完成或聯繫管理單位。');
  }
  if (row.status !== 'APPROVED') {
    throw createError_('INVALID_STATE', '目前狀態無法取消：' + row.status);
  }

  if (row.gcalEventId) {
    deleteGcalEvent_(row.roomId, row.gcalEventId);
  }

  updateRowByPk_('Bookings', 'bookingId', row.bookingId, {
    status: 'CANCELLED',
    confirmToken: '',
    gcalEventId: '',
    updatedAt: new Date().toISOString()
  });

  bumpRevAndClearCache_();
  writeAudit_('PUBLIC', 'CANCEL', row.applyId || row.bookingId, { bookingId: row.bookingId }, '');
  return { cancelled: true, applyId: row.applyId || row.bookingId, bookingId: row.bookingId };
}

/**
 * @deprecated 舊兩階段取消確認流程（目前已改為 requestCancel_ 直接取消已核准預約）
 */
function confirmCancel_(payload) {
  const applyId = String(payload.applyId || '').trim();
  const tokenHash = hashText_(String(payload.token || '').trim());
  const row = findBookingByApplyId_(applyId);

  if (!row || (row.status !== 'PENDING' && row.status !== 'APPROVED')) {
    throw createError_('INVALID_STATE', '申請單狀態不允許取消。');
  }
  if (row.confirmToken !== tokenHash || new Date(row.tokenExpiresAt).getTime() < Date.now()) {
    throw createError_('TOKEN_INVALID', '取消確認連結無效或已過期。');
  }

  if (row.gcalEventId) {
    deleteGcalEvent_(row.roomId, row.gcalEventId);
  }

  updateRowByPk_('Bookings', 'bookingId', row.bookingId, {
    status: 'CANCELLED',
    confirmToken: '',
    gcalEventId: '',
    updatedAt: new Date().toISOString()
  });

  bumpRevAndClearCache_();
  writeAudit_('PUBLIC', 'CANCEL', applyId, { bookingId: row.bookingId }, '');
  return { applyId: applyId, status: 'CANCELLED' };
}

// ============================================================================
// 4. 認證與管理端審核模組
// ============================================================================

function verifyStaffPassword_(empId, password) {
  const cleanId = String(empId || '').trim();
  const pw = String(password || '');
  if (!cleanId || !pw) {
    throw createError_('AUTH_FAILED', '員工代號或密碼錯誤。');
  }

  const staff = findActiveStaffByEmpId_(cleanId);
  if (!staff) {
    throw createError_('AUTH_FAILED', '員工代號或密碼錯誤。');
  }

  const storedHash = String(staff.passwordHash || '').trim();
  if (!storedHash) {
    throw createError_('PASSWORD_NOT_SET', '此員工帳號尚未設定密碼，請洽管理員設定後再試。');
  }

  if (storedHash !== hashText_(staff.empId + ':' + pw)) {
    throw createError_('AUTH_FAILED', '員工代號或密碼錯誤。');
  }
  return staff;
}

function login_(payload) {
  const empId = String(payload.empId || '').trim();
  const password = String(payload.password || '');
  let staff;
  try {
    staff = verifyStaffPassword_(empId, password);
  } catch (err) {
    writeAudit_(empId || 'UNKNOWN', 'LOGIN_FAIL', empId, {}, payload.clientMeta);
    throw err;
  }

  const token = Utilities.getUuid().replace(/-/g, '');
  const session = {
    empId: staff.empId,
    name: staff.name,
    role: staff.role,
    unit: String(staff.unit || '').trim()
  };
  CacheService.getScriptCache().put('SESS_' + token, JSON.stringify(session), SESSION_TTL_SEC);
  writeAudit_(staff.empId, 'LOGIN', staff.empId, { role: staff.role }, payload.clientMeta);
  return { token: token, user: session };
}

function getMe_(session) {
  const staff = findActiveStaffByEmpId_(session.empId);
  if (!staff) {
    throw createError_('UNAUTHORIZED', '帳號不存在或已停用。');
  }
  return {
    empId: staff.empId,
    name: staff.name,
    role: staff.role,
    unit: String(staff.unit || '').trim()
  };
}

function changePassword_(payload, session) {
  const oldPassword = String(payload.oldPassword || '');
  const newPassword = String(payload.newPassword || '');
  if (!oldPassword || newPassword.length < 8) {
    throw createError_('VALIDATION_ERROR', '請輸入目前密碼，且新密碼長度至少需 8 碼。');
  }
  const staff = verifyStaffPassword_(session.empId, oldPassword);
  updateRowByPk_('Staff', 'empId', staff.empId, {
    passwordHash: hashText_(staff.empId + ':' + newPassword)
  });
  writeAudit_(staff.empId, 'CHANGE_PASSWORD', staff.empId, {}, '');
  return { updated: true };
}

function logout_(token) {
  if (token) CacheService.getScriptCache().remove('SESS_' + token);
  return { loggedOut: true };
}

/**
 * @deprecated 寄信功能已停用，僅保留端點相容性
 */
function sendSetupCode_(payload) {
  const empId = String(payload.empId || '').trim();
  const staff = findStaffByEmpId_(empId);
  if (!staff || !toBool_(staff.isActive)) {
    throw createError_('NOT_FOUND', '查無此有效人員帳號。');
  }
  return { sent: false, deprecated: true };
}

function setPassword_(payload) {
  const empId = String(payload.empId || '').trim();
  const code = String(payload.code || '').trim();
  const newPw = String(payload.newPassword || '');
  const cachedCode = CacheService.getScriptCache().get('SETUP_' + empId);

  if (!cachedCode || cachedCode !== code || newPw.length < 8) {
    throw createError_('INVALID_SETUP', '驗證碼錯誤／過期，或密碼長度不足 8 碼。');
  }

  updateRowByPk_('Staff', 'empId', empId, { passwordHash: hashText_(empId + ':' + newPw) });
  CacheService.getScriptCache().remove('SETUP_' + empId);
  writeAudit_(empId, 'SET_PASSWORD', empId, {}, '');
  return { updated: true };
}

function listPendingApplies_() {
  return getSheetRows_('Bookings')
    .filter(function (b) { return b.status === 'PENDING'; })
    .map(function (b) {
      return Object.assign({}, b, { date: formatDateStr_(b.date) });
    });
}

function approveApply_(payload, session) {
  const row = (payload.applyId ? findBookingByApplyId_(payload.applyId) : null) || findBookingById_(payload.bookingId);
  if (!row || row.status !== 'PENDING') {
    throw createError_('INVALID_STATE', '找不到待審核之申請單。');
  }

  const subRooms = row.subRooms ? String(row.subRooms).split(',').map(Number).filter(Boolean) : [];
  assertNoConflict_(row.roomId, subRooms, formatDateStr_(row.date), Number(row.startHour), Number(row.endHour), row.bookingId);

  const gcalId = upsertGcalEvent_(row);
  updateRowByPk_('Bookings', 'bookingId', row.bookingId, {
    status: 'APPROVED',
    gcalEventId: gcalId || '',
    note: payload.note ? (row.note ? row.note + ' | 審核備註：' + payload.note : payload.note) : row.note,
    updatedAt: new Date().toISOString()
  });

  bumpRevAndClearCache_();
  const auditId = row.applyId || row.bookingId;
  writeAudit_(session.empId, 'APPROVE', auditId, { bookingId: row.bookingId }, '');
  return { applyId: auditId, status: 'APPROVED' };
}

function rejectApply_(payload, session) {
  const row = (payload.applyId ? findBookingByApplyId_(payload.applyId) : null) || findBookingById_(payload.bookingId);
  if (!row || row.status !== 'PENDING') {
    throw createError_('INVALID_STATE', '找不到待審核之申請單。');
  }

  const reason = String(payload.reason || '未符合借用規定');
  updateRowByPk_('Bookings', 'bookingId', row.bookingId, {
    status: 'REJECTED',
    note: (row.note ? row.note + ' | ' : '') + '駁回原因：' + reason,
    updatedAt: new Date().toISOString()
  });

  bumpRevAndClearCache_();
  const auditId = row.applyId || row.bookingId;
  writeAudit_(session.empId, 'REJECT', auditId, { reason: reason }, '');
  return { applyId: auditId, status: 'REJECTED' };
}

function rejectExpiredApplies_(payload, session) {
  const now = new Date();
  const todayStr = formatDateStr_(now);
  const curHour = Number(Utilities.formatDate(now, 'Asia/Taipei', 'HH'));
  const nowIso = now.toISOString();
  const reason = '預約時段已過期，系統自動駁回';

  const expiredRows = getSheetRows_('Bookings').filter(function (b) {
    if (b.status !== 'PENDING') return false;
    const ds = formatDateStr_(b.date);
    if (!ds) return false;
    return ds < todayStr || (ds === todayStr && Number(b.endHour) <= curHour);
  });

  const rejectedIds = [];
  expiredRows.forEach(function (row) {
    updateRowByPk_('Bookings', 'bookingId', row.bookingId, {
      status: 'REJECTED',
      note: (row.note ? row.note + ' | ' : '') + '駁回原因：' + reason,
      updatedAt: nowIso
    });
    rejectedIds.push(row.applyId || row.bookingId);
  });

  if (rejectedIds.length > 0) {
    bumpRevAndClearCache_();
    writeAudit_(session.empId, 'REJECT_EXPIRED', 'BATCH', { count: rejectedIds.length, applyIds: rejectedIds }, '');
  }

  return { rejectedCount: rejectedIds.length, applyIds: rejectedIds };
}

// ============================================================================
// 5. 排程維護、批次匯入、統計報表與 Google Calendar 同步
// ============================================================================

function saveBooking_(payload, session) {
  validateBookingInput_(payload);
  if (!String(payload.borrowerName || '').trim()) {
    throw createError_('VALIDATION_ERROR', '缺少必填欄位（借用人）。');
  }
  assertNoConflict_(payload.roomId, payload.subRooms || [], payload.date, payload.startHour, payload.endHour, payload.bookingId || null);

  const now = new Date().toISOString();
  const keyRequired = isKeyRequired_(payload.date, payload.startHour, payload.endHour);

  if (payload.bookingId) {
    updateRowByPk_('Bookings', 'bookingId', payload.bookingId, {
      roomId: payload.roomId,
      subRooms: (payload.subRooms || []).join(','),
      date: payload.date,
      startHour: Number(payload.startHour),
      endHour: Number(payload.endHour),
      title: payload.title,
      unit: payload.unit,
      borrowerName: payload.borrowerName,
      note: payload.note || '',
      keyRequired: keyRequired,
      updatedAt: now
    });
    bumpRevAndClearCache_();
    writeAudit_(session.empId, 'EDIT_BOOKING', payload.bookingId, payload, '');
    return { bookingId: payload.bookingId };
  }

  const bookingId = 'BK-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  const rowObj = {
    bookingId: bookingId,
    applyId: '',
    roomId: payload.roomId,
    subRooms: (payload.subRooms || []).join(','),
    date: payload.date,
    startHour: Number(payload.startHour),
    endHour: Number(payload.endHour),
    title: payload.title,
    unit: payload.unit,
    borrowerName: payload.borrowerName,
    empId: payload.empId || session.empId,
    email: payload.email || '',
    phone: payload.phone || '',
    attendees: Number(payload.attendees || 0),
    note: payload.note || '',
    status: 'APPROVED',
    confirmToken: '',
    tokenExpiresAt: '',
    keyRequired: keyRequired,
    isUnused: false,
    gcalEventId: '',
    createdAt: now,
    updatedAt: now
  };
  rowObj.gcalEventId = upsertGcalEvent_(rowObj) || '';
  appendRowObj_('Bookings', rowObj);
  bumpRevAndClearCache_();
  writeAudit_(session.empId, 'CREATE_BOOKING', bookingId, { date: payload.date, roomId: payload.roomId }, '');
  return { bookingId: bookingId };
}

function saveBatchBookings_(payload, session) {
  const items = payload.items || [];
  items.forEach(function (item) {
    validateBookingInput_(item);
    if (!String(item.borrowerName || '').trim()) {
      throw createError_('VALIDATION_ERROR', '缺少必填欄位（借用人）。');
    }
    assertNoConflict_(item.roomId, item.subRooms || [], item.date, item.startHour, item.endHour, null);
  });
  const createdIds = items.map(function (item) {
    return saveBooking_(item, session).bookingId;
  });
  return { createdCount: createdIds.length, bookingIds: createdIds };
}

function yieldBooking_(payload, session) {
  const row = findBookingById_(payload.bookingId);
  if (!row || row.status !== 'APPROVED') throw createError_('NOT_FOUND', '找不到可讓渡之排程。');

  const newStart = Number(payload.startHour);
  const newEnd = Number(payload.endHour);
  if (newStart >= newEnd || newStart < Number(row.startHour) || newEnd > Number(row.endHour)) {
    throw createError_('INVALID_RANGE', '讓渡後時段必須位於原登記時段內。');
  }

  updateRowByPk_('Bookings', 'bookingId', row.bookingId, {
    startHour: newStart,
    endHour: newEnd,
    updatedAt: new Date().toISOString()
  });
  bumpRevAndClearCache_();
  writeAudit_(session.empId, 'YIELD', row.bookingId, { startHour: newStart, endHour: newEnd }, '');
  return { bookingId: row.bookingId, startHour: newStart, endHour: newEnd };
}

function setBookingStatus_(bookingId, targetStatus, session, auditAction) {
  const row = findBookingById_(bookingId);
  if (!row) throw createError_('NOT_FOUND', '找不到指定排程。');
  if (targetStatus === 'DELETED' && row.gcalEventId) {
    deleteGcalEvent_(row.roomId, row.gcalEventId);
  }
  updateRowByPk_('Bookings', 'bookingId', bookingId, {
    status: targetStatus,
    updatedAt: new Date().toISOString()
  });
  bumpRevAndClearCache_();
  writeAudit_(session.empId, auditAction, bookingId, {}, '');
  return { bookingId: bookingId, status: targetStatus };
}

function markUnused_(payload, session) {
  updateRowByPk_('Bookings', 'bookingId', payload.bookingId, {
    isUnused: Boolean(payload.isUnused),
    updatedAt: new Date().toISOString()
  });
  bumpRevAndClearCache_();
  writeAudit_(session.empId, 'MARK_UNUSED', payload.bookingId, { isUnused: Boolean(payload.isUnused) }, '');
  return { updated: true };
}

function checkImportConflicts_(payload) {
  const rows = payload.rows || [];
  return rows.map(function (r, idx) {
    try {
      validateBookingInput_(r);
      assertNoConflict_(r.roomId, r.subRooms || [], r.date, r.startHour, r.endHour, null);
      return { index: idx, ok: true };
    } catch (err) {
      return { index: idx, ok: false, message: err.message };
    }
  });
}

function commitImport_(payload, session) {
  const check = checkImportConflicts_(payload);
  const bad = check.filter(function (c) { return !c.ok; });
  if (bad.length > 0) {
    throw createError_('IMPORT_CONFLICT', '匯入資料存在 ' + bad.length + ' 筆衝突，請修正後再試。');
  }
  return saveBatchBookings_({ items: payload.rows }, session);
}

function getUsageStats_(payload) {
  const monthPrefix = String(payload.yearMonth || ''); // e.g. '2026-12'
  const approved = getSheetRows_('Bookings').filter(function (b) {
    return b.status === 'APPROVED' && (!monthPrefix || formatDateStr_(b.date).indexOf(monthPrefix) === 0);
  });

  const statsByRoom = {};
  approved.forEach(function (b) {
    const hours = Number(b.endHour) - Number(b.startHour);
    if (!statsByRoom[b.roomId]) {
      statsByRoom[b.roomId] = { roomId: b.roomId, count: 0, totalHours: 0, unusedCount: 0 };
    }
    statsByRoom[b.roomId].count += 1;
    statsByRoom[b.roomId].totalHours += hours;
    if (toBool_(b.isUnused)) statsByRoom[b.roomId].unusedCount += 1;
  });

  return Object.keys(statsByRoom).map(function (k) { return statsByRoom[k]; });
}

function syncCalendar_(payload, session) {
  const bookings = getSheetRows_('Bookings').filter(function (b) {
    return b.status === 'APPROVED' && (!payload.date || formatDateStr_(b.date) === payload.date);
  });
  let synced = 0;
  bookings.forEach(function (b) {
    const gcalId = upsertGcalEvent_(b);
    if (gcalId && gcalId !== b.gcalEventId) {
      updateRowByPk_('Bookings', 'bookingId', b.bookingId, { gcalEventId: gcalId });
      synced++;
    }
  });
  writeAudit_(session.empId, 'SYNC_CALENDAR', payload.date || 'ALL', { synced: synced }, '');
  return { synced: synced };
}

function checkCalendarChanges_(payload) {
  const rooms = getSheetRows_('Rooms').filter(function (r) { return Boolean(r.calendarId); });
  const targetDate = payload.date ? new Date(payload.date + 'T00:00:00+08:00') : new Date();
  const endDate = new Date(targetDate.getTime() + 7 * 86400000);
  const summary = [];

  rooms.forEach(function (r) {
    const cal = CalendarApp.getCalendarById(r.calendarId);
    if (!cal) return;
    const events = cal.getEvents(targetDate, endDate);
    summary.push({ roomId: r.roomId, eventCount: events.length });
  });
  return summary;
}

function manageClosedPeriods_(payload, session) {
  if (payload.op === 'list') return getSheetRows_('ClosedPeriods');
  if (payload.op === 'add') {
    const closedId = 'CL-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    appendRowObj_('ClosedPeriods', {
      closedId: closedId,
      roomId: payload.roomId,
      startDate: payload.startDate,
      endDate: payload.endDate,
      startHour: Number(payload.startHour),
      endHour: Number(payload.endHour),
      reason: payload.reason || '維護暫停開放'
    });
    bumpRevAndClearCache_();
    writeAudit_(session.empId, 'ADD_CLOSED', closedId, payload, '');
    return { closedId: closedId };
  }
  if (payload.op === 'delete') {
    const closedId = String(payload.closedId || '').trim();
    if (!closedId) throw createError_('VALIDATION_ERROR', '缺少休館編號 closedId。');
    const deleted = deleteRowByPk_('ClosedPeriods', 'closedId', closedId);
    if (!deleted) throw createError_('NOT_FOUND', '找不到該休館／維護時段。');
    bumpRevAndClearCache_();
    writeAudit_(session.empId, 'DELETE_CLOSED', closedId, payload, '');
    return { deleted: true, closedId: closedId };
  }
  throw createError_('INVALID_OP', '不支援的操作類型');
}

function updateSystemSettings_(payload, session) {
  const minLead = Number(payload.minLeadWorkdays);
  if (isNaN(minLead) || minLead < 0 || !Number.isInteger(minLead) || minLead > 30) {
    throw createError_('VALIDATION_ERROR', '提前工作天數須為 0 至 30 之間的整數。');
  }
  const contactExt = String(payload.contactExt || '').trim();

  upsertSetting_('minLeadWorkdays', String(minLead));
  upsertSetting_('contactExt', contactExt);
  bumpRevAndClearCache_();
  writeAudit_(session.empId, 'UPDATE_SETTINGS', 'Settings', { minLeadWorkdays: minLead, contactExt: contactExt }, '');

  return { minLeadWorkdays: minLead, contactExt: contactExt };
}

function manageStaff_(payload, session) {
  const validRoles = ['user', 'staff', 'admin', 'superadmin'];
  if (payload.op === 'list') {
    return getSheetRows_('Staff').map(function (s) {
      return {
        empId: s.empId,
        name: s.name,
        email: s.email,
        role: s.role,
        isActive: toBool_(s.isActive),
        unit: s.unit || ''
      };
    });
  }
  if (payload.op === 'add') {
    const empId = String(payload.empId || '').trim();
    const name = String(payload.name || '').trim();
    const role = String(payload.role || 'user').trim();
    if (!empId || !name) {
      throw createError_('VALIDATION_ERROR', '員工編號與姓名為必填欄位。');
    }
    if (validRoles.indexOf(role) === -1) {
      throw createError_('VALIDATION_ERROR', '無效的角色類型：' + role);
    }
    const existing = getSheetRows_('Staff').some(function (s) {
      return String(s.empId || '').trim().toUpperCase() === empId.toUpperCase();
    });
    if (existing) {
      throw createError_('DUPLICATE_STAFF', '員工編號已存在：' + empId);
    }
    const pw = String(payload.password || '').trim();
    appendRowObj_('Staff', {
      empId: empId,
      name: name,
      email: String(payload.email || '').trim(),
      role: role,
      passwordHash: pw ? hashText_(empId + ':' + pw) : '',
      isActive: true,
      createdAt: new Date().toISOString(),
      unit: String(payload.unit || '').trim()
    });
    writeAudit_(session.empId, 'ADD_STAFF', empId, { role: role, unit: payload.unit || '' }, '');
    return { added: empId };
  }
  if (payload.op === 'updateRole') {
    const empId = String(payload.empId || '').trim();
    const role = String(payload.role || '').trim();
    if (!empId || validRoles.indexOf(role) === -1) {
      throw createError_('VALIDATION_ERROR', '請提供有效的員工編號與角色。');
    }
    if (empId === session.empId && role !== 'superadmin') {
      throw createError_('FORBIDDEN', '不可變更目前登入中最高管理員（本人）的權限。');
    }
    updateRowByPk_('Staff', 'empId', empId, { role: role });
    writeAudit_(session.empId, 'UPDATE_STAFF_ROLE', empId, { role: role }, '');
    return { empId: empId, role: role };
  }
  if (payload.op === 'toggle') {
    const empId = String(payload.empId || '').trim();
    if (empId === session.empId && !Boolean(payload.isActive)) {
      throw createError_('FORBIDDEN', '不可停用目前登入中最高管理員（本人）帳號。');
    }
    updateRowByPk_('Staff', 'empId', empId, { isActive: Boolean(payload.isActive) });
    writeAudit_(session.empId, 'TOGGLE_STAFF', empId, { isActive: Boolean(payload.isActive) }, '');
    return { updated: true };
  }
  throw createError_('INVALID_OP', '不支援的操作類型');
}

function getAuditLogs_(payload) {
  const limit = Number(payload.limit || 100);
  const logs = getSheetRows_('AuditLogs');
  return logs.slice(-limit).reverse();
}

/**
 * 每日排程清理逾期未確認（UNCONFIRMED 超過 24 小時）之申請單
 */
function dailyCleanupJob() {
  withLock_(function () {
    const nowMs = Date.now();
    const rows = getSheetRows_('Bookings');
    let expiredCount = 0;

    rows.forEach(function (r) {
      if (r.status === 'UNCONFIRMED' && r.tokenExpiresAt && new Date(r.tokenExpiresAt).getTime() < nowMs) {
        updateRowByPk_('Bookings', 'bookingId', r.bookingId, {
          status: 'CANCELLED',
          confirmToken: '',
          updatedAt: new Date().toISOString()
        });
        expiredCount++;
      }
    });

    if (expiredCount > 0) {
      bumpRevAndClearCache_();
      writeAudit_('SYSTEM', 'DAILY_CLEANUP', 'BATCH', { expiredCount: expiredCount }, '');
    }
  });
}

// ============================================================================
// 6. 共用業務驗證、ORM 與工具函式
// ============================================================================

function validateBookingInput_(p) {
  if (!p.roomId || !p.date || !p.title || !p.unit) {
    throw createError_('VALIDATION_ERROR', '缺少必填欄位（空間、日期、活動名稱或單位）。');
  }
  const sh = Number(p.startHour);
  const eh = Number(p.endHour);
  if (isNaN(sh) || isNaN(eh) || sh < 7 || eh > 24 || sh >= eh) {
    throw createError_('VALIDATION_ERROR', '借用時段必須介於 07:00 至 24:00 且結束時間大於開始時間。');
  }
}

function assertNoConflict_(roomId, subRooms, dateStr, startHour, endHour, excludeBookingId) {
  const closed = getSheetRows_('ClosedPeriods').some(function (c) {
    return (c.roomId === '*' || c.roomId === roomId) &&
      dateStr >= formatDateStr_(c.startDate) &&
      dateStr <= formatDateStr_(c.endDate) &&
      Number(c.startHour) < endHour &&
      Number(c.endHour) > startHour;
  });
  if (closed) throw createError_('ROOM_CLOSED', '該時段為空間維護或休館期間，無法預約。');

  const bookings = getSheetRows_('Bookings');
  const conflict = bookings.find(function (b) {
    if (excludeBookingId && b.bookingId === excludeBookingId) return false;
    if (b.status !== 'APPROVED' && b.status !== 'PENDING') return false;
    if (b.roomId !== roomId || formatDateStr_(b.date) !== dateStr) return false;
    if (!(Number(b.startHour) < endHour && Number(b.endHour) > startHour)) return false;

    if (subRooms && subRooms.length > 0 && b.subRooms) {
      const existingSubs = String(b.subRooms).split(',').map(Number);
      return subRooms.some(function (id) { return existingSubs.indexOf(id) !== -1; });
    }
    return true;
  });

  if (conflict) {
    throw createError_('TIME_CONFLICT', '時段與既有預約「' + conflict.title + '」衝突。');
  }
}

function checkLeadWorkdays_(targetDateStr, minLead) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const minDate = new Date(today.getTime());
  minDate.setDate(minDate.getDate() + Number(minLead || 0));
  const minDateStr = Utilities.formatDate(minDate, 'Asia/Taipei', 'yyyy-MM-dd');
  return String(targetDateStr || '').slice(0, 10) >= minDateStr;
}

function isKeyRequired_(dateStr, startHour, endHour) {
  const d = new Date(dateStr + 'T00:00:00');
  const day = d.getDay();
  if (day === 0 || day === 6 || Number(startHour) === 7 || Number(endHour) > 17) return true;
  const hol = getSheetRows_('Holidays').find(function (h) { return formatDateStr_(h.date) === dateStr; });
  return hol ? toBool_(hol.isHoliday) : false;
}

function upsertGcalEvent_(booking) {
  const room = findRoomById_(booking.roomId);
  if (!room || !room.calendarId) return '';
  try {
    const cal = CalendarApp.getCalendarById(room.calendarId);
    if (!cal) return '';
    const start = new Date(formatDateStr_(booking.date) + 'T' + pad2_(booking.startHour) + ':00:00+08:00');
    const end = new Date(formatDateStr_(booking.date) + 'T' + pad2_(booking.endHour) + ':00:00+08:00');
    const title = '[' + booking.unit + '] ' + booking.title;

    if (booking.gcalEventId) {
      const existing = cal.getEventById(booking.gcalEventId);
      if (existing) {
        existing.setTime(start, end);
        existing.setTitle(title);
        return existing.getId();
      }
    }
    const ev = cal.createEvent(title, start, end, { description: '借用人：' + booking.borrowerName });
    return ev.getId();
  } catch (ignore) {
    return '';
  }
}

function deleteGcalEvent_(roomId, eventId) {
  const room = findRoomById_(roomId);
  if (!room || !room.calendarId || !eventId) return;
  try {
    const cal = CalendarApp.getCalendarById(room.calendarId);
    const ev = cal ? cal.getEventById(eventId) : null;
    if (ev) ev.deleteEvent();
  } catch (ignore) {}
}

// --- Sheet ORM Helpers ---

function getSpreadsheet_() {
  return SpreadsheetApp.openById(CONFIG_SPREADSHEET_ID);
}

function getSheetRows_(sheetName) {
  const sheet = getSpreadsheet_().getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  return values.slice(1).map(function (row) {
    const obj = {};
    headers.forEach(function (h, i) { obj[h] = row[i]; });
    return obj;
  });
}

function appendRowObj_(sheetName, obj) {
  const sheet = getSpreadsheet_().getSheetByName(sheetName);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const row = headers.map(function (h) { return obj.hasOwnProperty(h) ? obj[h] : ''; });
  sheet.appendRow(row);
}

function updateRowByPk_(sheetName, pkCol, pkVal, patchObj) {
  const sheet = getSpreadsheet_().getSheetByName(sheetName);
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const pkIdx = headers.indexOf(pkCol);
  if (pkIdx === -1) throw new Error('找不到主鍵欄位：' + pkCol);

  for (let r = 1; r < values.length; r++) {
    if (String(values[r][pkIdx]) === String(pkVal)) {
      Object.keys(patchObj).forEach(function (key) {
        const cIdx = headers.indexOf(key);
        if (cIdx !== -1) values[r][cIdx] = patchObj[key];
      });
      sheet.getRange(r + 1, 1, 1, headers.length).setValues([values[r]]);
      return true;
    }
  }
  return false;
}

function deleteRowByPk_(sheetName, pkCol, pkVal) {
  const sheet = getSpreadsheet_().getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return false;
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const pkIdx = headers.indexOf(pkCol);
  if (pkIdx === -1) throw new Error('找不到主鍵欄位：' + pkCol);

  for (let r = 1; r < values.length; r++) {
    if (String(values[r][pkIdx]) === String(pkVal)) {
      sheet.deleteRow(r + 1);
      return true;
    }
  }
  return false;
}

function getSettingsMap_() {
  const map = {};
  getSheetRows_('Settings').forEach(function (s) { map[s.key] = s.value; });
  return map;
}

function upsertSetting_(key, value) {
  const updated = updateRowByPk_('Settings', 'key', key, { value: value, updatedAt: new Date().toISOString() });
  if (!updated) appendRowObj_('Settings', { key: key, value: value, updatedAt: new Date().toISOString() });
}

function findRoomById_(roomId) {
  return getSheetRows_('Rooms').find(function (r) { return r.roomId === roomId; });
}

function findBookingById_(bookingId) {
  return getSheetRows_('Bookings').find(function (b) { return b.bookingId === bookingId; });
}

function findBookingByApplyId_(applyId) {
  return getSheetRows_('Bookings').find(function (b) { return b.applyId === applyId; });
}

function findStaffByEmpId_(empId) {
  return getSheetRows_('Staff').find(function (s) { return s.empId === empId; });
}

function requireAuth_(token, minRole) {
  if (!token) throw createError_('UNAUTHORIZED', '請先登入系統。');
  const raw = CacheService.getScriptCache().get('SESS_' + token);
  if (!raw) throw createError_('SESSION_EXPIRED', '登入已逾時，請重新登入。');
  const session = JSON.parse(raw);
  const rank = { user: 1, staff: 2, admin: 3, superadmin: 4 };
  if ((rank[session.role] || 0) < (rank[minRole] || 1)) {
    throw createError_('FORBIDDEN', '權限不足，需要 ' + minRole + ' 以上權限。');
  }
  return session;
}

function writeAudit_(actor, action, targetId, detailObj, clientMeta) {
  appendRowObj_('AuditLogs', {
    logId: 'LOG-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
    timestamp: new Date().toISOString(),
    actor: actor,
    action: action,
    targetId: targetId,
    detail: JSON.stringify(detailObj || {}),
    clientMeta: String(clientMeta || '')
  });
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw createError_('LOCK_TIMEOUT', '系統忙碌中，請稍後再試。');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function lookupStaffProfile_(payload) {
  const staff = findActiveStaffByEmpId_(payload.empId);
  if (!staff) {
    throw createError_('STAFF_EMPID_REQUIRED', '僅限內部人員申請，查無此員工編號／員代（請確認是否輸入正確）。');
  }

  const targetEmp = String(staff.empId || '').trim().toLowerCase();
  const targetEmail = String(staff.email || '').trim().toLowerCase();
  const rows = getSheetRows_('Bookings');
  let lastUnit = '';
  let lastPhone = '';
  for (let i = rows.length - 1; i >= 0; i--) {
    const rEmp = String(rows[i].empId || '').trim().toLowerCase();
    const rEmail = String(rows[i].email || '').trim().toLowerCase();
    if (rEmp === targetEmp || (targetEmail && rEmail === targetEmail)) {
      if (!lastUnit && rows[i].unit) lastUnit = String(rows[i].unit).trim();
      if (!lastPhone && rows[i].phone) lastPhone = String(rows[i].phone).trim();
      if (lastUnit && lastPhone) break;
    }
  }

  return {
    empId: staff.empId,
    name: staff.name,
    email: staff.email,
    unit: String(staff.unit || '').trim(),
    lastUnit: lastUnit || String(staff.unit || '').trim(),
    lastPhone: lastPhone
  };
}

function findActiveStaffByEmpId_(empId) {
  const target = String(empId || '').trim().toLowerCase();
  if (!target) return null;
  return getSheetRows_('Staff').find(function (s) {
    return toBool_(s.isActive) && String(s.empId || '').trim().toLowerCase() === target;
  }) || null;
}

function findActiveStaffByEmail_(email) {
  const target = String(email || '').trim().toLowerCase();
  if (!target) return null;
  return getSheetRows_('Staff').find(function (s) {
    return toBool_(s.isActive) && String(s.email || '').trim().toLowerCase() === target;
  }) || null;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function createError_(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function generateApplyId_(dateObj) {
  const ymd = Utilities.formatDate(dateObj, 'Asia/Taipei', 'yyMMdd');
  const rand = Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
  return 'A' + ymd + '-' + rand;
}

function hashText_(str) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function formatDateStr_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Taipei', 'yyyy-MM-dd');
  }
  return String(val || '').slice(0, 10);
}

function pad2_(n) {
  const s = String(n);
  return s.length < 2 ? '0' + s : s;
}

function toBool_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE';
}
