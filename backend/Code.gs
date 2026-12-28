/**
 * MP-PATROL (formerly Van Prahari) — Google Drive backend (Google Apps Script)   v1.5
 * ------------------------------------------------------------------
 * Stores every entry from the Van Prahari app in ONE division Google Drive:
 *   • a Google Sheet "Van Prahari – Data" (one tab per module)
 *   • photos / KML files in Drive folders  Module / YYYY-MM / Range / Beat
 *
 * Roles (Users tab → Role column):
 *   beatguard  – field app (all modules)            deputy – same as beatguard
 *   ranger     – field app + dashboard of own Range sdo / dfo – dashboard, whole division
 *   admin      – dashboard, whole division + edit / delete data + manage staff and HQ
 *
 * First-time setup (see SETUP-GUIDE.md):
 *   1. Paste this file into a new Apps Script project (script.google.com) while
 *      logged in to the DIVISION Google account.
 *   2. Run  setup()  once and allow permissions.
 *   3. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 *   4. Paste the Web app URL into config.js of the app.
 *   5. Fill the "Users" (incl. HQ) and "Masters" tabs of the sheet.
 * Upgrading: paste the new code, run setup() once (adds new columns, keeps data),
 *   then Deploy → Manage deployments → Edit → New version.
 * ------------------------------------------------------------------
 */

const SESSION_DAYS = 60;          // stay logged in (offline field use)
const OTP_MINUTES = 10;
const OTP_MAX_SENDS = 3;          // per 15 minutes per user
const LOGIN_MAX_FAILS = 6;        // per 15 minutes per user
const HQ_RADIUS_DEFAULT = 500;    // metres

const INSPECTION_ITEMS = [
  ['patrol', 'Patrol'], ['katai', 'AvaidhKatai'], ['atikraman', 'AvaidhAtikraman'], ['mining', 'AvaidhMining'], ['munara', 'Munara']
];

/* ---- roles ---- */
const ROLE_ALIAS = {
  beatguard: 'beatguard', 'beat guard': 'beatguard', bg: 'beatguard', staff: 'beatguard', guard: 'beatguard', 'forest guard': 'beatguard', vanrakshak: 'beatguard',
  deputy: 'deputy', 'deputy ranger': 'deputy', dr: 'deputy',
  ranger: 'ranger', 'range officer': 'ranger', ro: 'ranger', rfo: 'ranger',
  sdo: 'sdo', acf: 'sdo', dfo: 'dfo', officer: 'dfo', admin: 'admin'
};
const FIELD_ROLES = ['beatguard', 'deputy', 'ranger'];          // put attendance, use field modules
const DASH_ROLES = ['ranger', 'sdo', 'dfo', 'admin'];           // can open the dashboard
const ROLE_LABEL = { beatguard: 'Beat Guard', deputy: 'Deputy Ranger', ranger: 'Range Officer', sdo: 'SDO', dfo: 'DFO', admin: 'Admin' };
function role_(u) { return ROLE_ALIAS[String(u.Role || '').trim().toLowerCase()] || 'beatguard'; }

const SHEETS = {
  Users: ['EmpID', 'Name', 'Designation', 'Mobile', 'Email', 'Range', 'Circle', 'Beat', 'Role', 'Active', 'PassHash', 'Salt', 'PasswordSetOn', 'HQName', 'HQLat', 'HQLng', 'HQRadius_m', 'MustChangePw'],
  Masters: ['Range', 'Circle', 'Beat'],
  Attendance: ['ClientID', 'ReceivedAt', 'PhotoTime', 'EmpID', 'Name', 'Designation', 'Range', 'Circle', 'Beat', 'AttendanceType', 'Latitude', 'Longitude', 'Elevation_m', 'Accuracy_m', 'GPSFrom', 'Teep', 'Source', 'PhotoURL',
    'HQName', 'HQDistance_m', 'AtHQ', 'OutReason', 'OutRemarks'],
  Patrols: ['ClientID', 'ReceivedAt', 'EmpID', 'Name', 'Range', 'Circle', 'Beat', 'PatrolType', 'Team', 'Purpose', 'Start', 'End', 'Duration_min', 'Distance_km', 'TrackPoints', 'Observations', 'KML_URL', 'Folder_URL', 'SelfieType', 'StartPhotoURLs'],
  PatrolObservations: ['PatrolID', 'ObsID', 'Time', 'EmpID', 'Name', 'Range', 'Circle', 'Beat', 'Category', 'Detail', 'Count', 'Remarks', 'Latitude', 'Longitude', 'Elevation_m', 'PhotoURLs', 'PORNo'],
  BeatInspections: ['ClientID', 'ReceivedAt', 'InspectionDate', 'EmpID', 'Name', 'Range', 'Circle', 'Beat']
    .concat([].concat.apply([], INSPECTION_ITEMS.map(function (i) { return [i[1] + '_Status', i[1] + '_Qty', i[1] + '_Remarks', i[1] + '_Photos']; })))
    .concat(['Remarks', 'Latitude', 'Longitude', 'Folder_URL']),
  InspectionEntries: ['ClientID', 'EntryID', 'InspectionDate', 'EmpID', 'Name', 'Range', 'Circle', 'Beat', 'Item', 'No', 'Status', 'Details', 'Quantity', 'Remarks', 'Compartment', 'Latitude', 'Longitude', 'Elevation_m', 'PhotoTime', 'PhotoURLs', 'PORNo'],
  PORs: ['ClientID', 'ReceivedAt', 'PORNo', 'PORDate', 'EmpID', 'Name', 'Designation', 'Range', 'Circle', 'Beat', 'Compartment', 'Latitude', 'Longitude',
    'Source', 'SourceID', 'OffenceType', 'ActSection', 'Accused', 'Seized', 'AreaAffected_ha', 'Amount_Rs', 'Description', 'PhotoURLs', 'Folder_URL',
    'Status', 'Stage', 'LastBy', 'LastOn', 'ReviewLog'],
  DailyWorks: ['ClientID', 'ReceivedAt', 'WorkDate', 'EmpID', 'Name', 'Range', 'Circle', 'Beat', 'WorkType', 'WorkName', 'Compartment', 'Quantity', 'Unit', 'Labourers', 'Remarks', 'Latitude', 'Longitude', 'PhotoCount', 'PhotoURLs'],
  Photos: ['ClientID', 'ReceivedAt', 'CapturedAt', 'EmpID', 'Name', 'Range', 'Circle', 'Beat', 'Category', 'Subject', 'Compartment', 'Remarks', 'Latitude', 'Longitude', 'PhotoCount', 'PhotoURLs', 'Folder_URL'],
  GIS: ['ClientID', 'ReceivedAt', 'EmpID', 'Name', 'Range', 'Circle', 'Beat', 'Title', 'Format', 'Layers', 'Features', 'Length_km', 'Area_ha', 'FileURL'],
  AuditLog: ['Time', 'ByEmpID', 'ByName', 'Action', 'Sheet', 'RecordID', 'Field', 'OldValue', 'NewValue'],
  OTP: ['EmpID', 'OtpHash', 'ExpiresAt', 'Attempts', 'SentAt'],
  Sessions: ['Token', 'EmpID', 'ExpiresAt', 'CreatedAt']
};

/* Fields an admin may edit from the dashboard (per sheet) and the ID column of each sheet. */
const EDITABLE = {
  Attendance: ['AttendanceType', 'Teep', 'AtHQ', 'OutReason', 'OutRemarks', 'Range', 'Circle', 'Beat'],
  Patrols: ['PatrolType', 'Team', 'Purpose', 'Duration_min', 'Distance_km', 'Range', 'Circle', 'Beat'],
  PatrolObservations: ['Category', 'Detail', 'Count', 'Remarks'],
  BeatInspections: ['InspectionDate', 'Remarks', 'Range', 'Circle', 'Beat'].concat([].concat.apply([], INSPECTION_ITEMS.map(function (i) { return [i[1] + '_Status', i[1] + '_Qty', i[1] + '_Remarks']; }))),
  DailyWorks: ['WorkDate', 'WorkType', 'WorkName', 'Compartment', 'Quantity', 'Unit', 'Labourers', 'Remarks', 'Range', 'Circle', 'Beat'],
  Photos: ['Category', 'Subject', 'Compartment', 'Remarks', 'Range', 'Circle', 'Beat'],
  InspectionEntries: ['No', 'Status', 'Details', 'Quantity', 'Remarks'],
  GIS: ['Title'],
  PORs: ['PORNo', 'PORDate', 'OffenceType', 'ActSection', 'Accused', 'Seized', 'AreaAffected_ha', 'Amount_Rs', 'Description', 'Compartment', 'Range', 'Circle', 'Beat', 'Status']
};
const ID_COL = { PatrolObservations: 'ObsID', InspectionEntries: 'EntryID' };   // all others: ClientID

/* =================== setup / upgrade =================== */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let folder;
  const fid = props.getProperty('ROOT_FOLDER_ID');
  if (fid) folder = DriveApp.getFolderById(fid);
  else { folder = DriveApp.createFolder('MP-Patrol Data'); props.setProperty('ROOT_FOLDER_ID', folder.getId()); }

  let ss;
  const sid = props.getProperty('SHEET_ID');
  if (sid) ss = SpreadsheetApp.openById(sid);
  else {
    ss = SpreadsheetApp.create('MP-Patrol – Data');
    DriveApp.getFileById(ss.getId()).moveTo(folder);
    props.setProperty('SHEET_ID', ss.getId());
  }
  SS_CACHE = ss;
  Object.keys(HDR_OK).forEach(function (k) { delete HDR_OK[k]; });   // always re-check columns when setup runs
  Object.keys(SHEETS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    ensureHeaders_(name);
    sh.getRange(1, 1, 1, sh.getLastColumn() || SHEETS[name].length).setFontWeight('bold').setBackground('#1b4d2e').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  });
  const def = ss.getSheetByName('Sheet1'); if (def && ss.getSheets().length > 1) ss.deleteSheet(def);

  const users = ss.getSheetByName('Users');
  users.getRange('A:A').setNumberFormat('@'); users.getRange('D:D').setNumberFormat('@');
  if (users.getLastRow() === 1) {
    appendObj_('Users', { EmpID: 'ADMIN1', Name: 'Admin (edit me)', Designation: 'Office', Mobile: '9999999999', Role: 'admin', Active: 'TRUE' });
    appendObj_('Users', { EmpID: 'BG001', Name: 'Sample Beat Guard (edit me)', Designation: 'Beat Guard', Mobile: '9999999998', Range: 'Sample Range', Circle: 'Sample Circle', Beat: 'Sample Beat', Role: 'beatguard', Active: 'TRUE', HQName: 'Sample HQ', HQLat: 21.9, HQLng: 77.9, HQRadius_m: 500 });
  }
  const m = ss.getSheetByName('Masters');
  if (m.getLastRow() === 1) m.getRange(2, 1, 3, 3).setValues([['Sample Range', 'Sample Circle', 'Sample Beat'], ['Sample Range', 'Sample Circle', 'Sample Beat 2'], ['Sample Range', 'Sample Circle 2', 'Sample Beat 3']]);
  ['OTP', 'Sessions'].forEach(function (n) { ss.getSheetByName(n).hideSheet(); });

  Logger.log('Setup done.\nData folder: ' + folder.getUrl() + '\nSheet: ' + ss.getUrl() +
    '\nNext: Deploy → New deployment (first time) or Manage deployments → New version (upgrade).');
}

/* =================== HTTP entry points =================== */
function doGet() {
  return json_({ ok: true, app: 'MP-Patrol API', version: '1.5', time: new Date().toISOString() });
}
function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const fn = ACTIONS[req.action];
    if (!fn) throw err_('Unknown action');
    out = Object.assign({ ok: true }, fn(req) || {});
  } catch (x) {
    out = { ok: false, error: (x && x.message) || String(x), code: (x && x.code) || '' };
  }
  return json_(out);
}
const ACTIONS = {
  login: login_, loginOtp: loginOtp_, requestOtp: requestOtp_, resetPassword: resetPassword_, logout: logout_, submit: submit_,
  me: function (r) { const u = auth_(r.token); return { user: publicUser_(u), masters: masters_() }; },
  masters: function (r) { auth_(r.token); return { masters: masters_() }; },
  dashboard: dashboard_, photo: photo_, porList: porList_, porReview: porReview_,
  changePassword: changePassword_, adminSetPasswords: adminSetPasswords_,
  adminUsers: adminUsers_, adminSaveUser: adminSaveUser_, adminUpdate: adminUpdate_, adminDelete: adminDelete_
};

/* =================== auth =================== */
function login_(req) {
  const id = String(req.id || '').trim(), pw = String(req.password || '');
  if (!id || !pw) throw err_('Enter ID and password');
  const u = findUser_(id);
  if (!u) throw err_('User not found. Contact your office to be added.');
  if (!isActive_(u)) throw err_('Account is inactive. Contact your office.');
  const cache = CacheService.getScriptCache(), ck = 'lf_' + u.EmpID;
  const fails = Number(cache.get(ck) || 0);
  if (fails >= LOGIN_MAX_FAILS) throw err_('Too many wrong attempts. Try after 15 minutes or reset password with OTP.');
  if (!u.PassHash) throw err_('Password not set yet. Ask your office (Admin) for your starting password.');
  if (hashPw_(pw, u.Salt) !== u.PassHash) { cache.put(ck, String(fails + 1), 900); throw err_('Wrong password'); }
  cache.remove(ck);
  return newSession_(u, req.portal);
}
/** Login with a one-time code sent by SMS (or email) instead of a password. */
function loginOtp_(req) {
  const u = findUser_(String(req.id || '').trim());
  if (!u) throw err_('User not found. Contact your office to be added.');
  if (!isActive_(u)) throw err_('Account is inactive. Contact your office.');
  checkOtp_(u, req.otp);
  CacheService.getScriptCache().remove('lf_' + u.EmpID);
  const out = newSession_(u, req.portal);
  out.user.mustChange = false;   // OTP proves the phone; no forced password change
  return out;
}
function newSession_(u, portal) {
  const r = role_(u);
  if (portal === 'field' && FIELD_ROLES.indexOf(r) < 0 && r !== 'sdo' && r !== 'dfo' && r !== 'admin') throw err_('Not allowed', 'ROLE');
  if (portal === 'officer' && DASH_ROLES.indexOf(r) < 0) throw err_('You are registered as ' + ROLE_LABEL[r] + '. Use the Field staff login.', 'ROLE');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const exp = new Date(Date.now() + SESSION_DAYS * 864e5);
  sheet_('Sessions').appendRow([token, u.EmpID, exp, new Date()]);
  return { token: token, user: publicUser_(u), masters: masters_() };
}
function logout_(req) {
  const sh = sheet_('Sessions'); const cell = sh.createTextFinder(String(req.token || 'x')).matchEntireCell(true).findNext();
  if (cell) sh.deleteRow(cell.getRow());
  CacheService.getScriptCache().remove('tk_' + req.token);
  return {};
}
function auth_(token) {
  if (!token) throw err_('Please log in', 'AUTH');
  const cache = CacheService.getScriptCache();
  let empId = cache.get('tk_' + token);
  if (!empId) {
    const sh = sheet_('Sessions'); const cell = sh.createTextFinder(String(token)).matchEntireCell(true).findNext();
    if (!cell) throw err_('Session expired', 'AUTH');
    const row = sh.getRange(cell.getRow(), 1, 1, 3).getValues()[0];
    if (new Date(row[2]).getTime() < Date.now()) { sh.deleteRow(cell.getRow()); throw err_('Session expired', 'AUTH'); }
    empId = String(row[1]);
    cache.put('tk_' + token, empId, 21600);
  }
  const u = findUser_(empId);
  if (!u || !isActive_(u)) throw err_('Account inactive', 'AUTH');
  u._role = role_(u);
  return u;
}
function requestOtp_(req) {
  const u = findUser_(String(req.id || '').trim());
  if (!u) throw err_('User not found. Contact your office to be added.');
  if (!isActive_(u)) throw err_('Account is inactive. Contact your office.');
  const cache = CacheService.getScriptCache(), ck = 'os_' + u.EmpID;
  const n = Number(cache.get(ck) || 0);
  if (n >= OTP_MAX_SENDS) throw err_('Too many OTP requests. Try after 15 minutes.');
  cache.put(ck, String(n + 1), 900);
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  upsert_('OTP', u.EmpID, [u.EmpID, hashPw_(otp, 'otp' + u.EmpID), new Date(Date.now() + OTP_MINUTES * 60000), 0, new Date()]);
  return { sentTo: sendOtp_(u, otp) };
}
function resetPassword_(req) {
  const u = findUser_(String(req.id || '').trim());
  if (!u) throw err_('User not found');
  const pw = String(req.password || '');
  if (pw.length < 6) throw err_('Password must be at least 6 characters');
  checkOtp_(u, req.otp);
  const salt = Utilities.getUuid();
  ensureHeaders_('Users');
  setCells_('Users', u._row, { PassHash: hashPw_(pw, salt), Salt: salt, PasswordSetOn: new Date(), MustChangePw: '' });
  CacheService.getScriptCache().remove('lf_' + u.EmpID);
  return {};
}
function checkOtp_(u, otp) {
  const sh = sheet_('OTP'); const cell = sh.createTextFinder(u.EmpID).matchEntireCell(true).findNext();
  if (!cell || cell.getColumn() !== 1) throw err_('Please request a new OTP');
  const r = cell.getRow(); const row = sh.getRange(r, 1, 1, 5).getValues()[0];
  if (new Date(row[2]).getTime() < Date.now()) { sh.deleteRow(r); throw err_('OTP expired. Request a new one.'); }
  if (Number(row[3]) >= 5) { sh.deleteRow(r); throw err_('Too many wrong OTPs. Request a new one.'); }
  if (hashPw_(String(otp || '').trim(), 'otp' + u.EmpID) !== row[1]) { sh.getRange(r, 4).setValue(Number(row[3]) + 1); throw err_('Wrong OTP'); }
  sh.deleteRow(r);
}
/** Logged-in user changes own password (needs the current one). */
function changePassword_(req) {
  const u = auth_(req.token);
  const oldPw = String(req.oldPassword || ''), pw = String(req.password || '');
  if (pw.length < 6) throw err_('Password must be at least 6 characters');
  if (!u.PassHash || hashPw_(oldPw, u.Salt) !== u.PassHash) throw err_('Current password is wrong');
  if (pw === oldPw) throw err_('New password must be different from the current one');
  const salt = Utilities.getUuid();
  ensureHeaders_('Users');
  setCells_('Users', u._row, { PassHash: hashPw_(pw, salt), Salt: salt, PasswordSetOn: new Date(), MustChangePw: '' });
  return {};
}
/** Admin sets a starting password: one employee with a typed password, or many with generated 6-digit PINs.
 *  The employee is asked to change it at first login. Passwords are returned once and never stored in plain text. */
function adminSetPasswords_(req) {
  const a = adminAuth_(req.token);
  const ids = (req.empIds || []).map(function (x) { return String(x).trim().toUpperCase(); }).filter(String);
  if (!ids.length) throw err_('Select at least one employee');
  const custom = req.password ? String(req.password) : '';
  if (custom && ids.length !== 1) throw err_('A typed password can be set for one employee at a time');
  if (custom && custom.length < 6) throw err_('Password must be at least 6 characters');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    ensureHeaders_('Users');
    const cache = CacheService.getScriptCache(), out = [];
    rows_('Users').forEach(function (u) {
      const id = String(u.EmpID).trim(); if (!id || ids.indexOf(id.toUpperCase()) < 0) return;
      const pw = custom || String(Math.floor(100000 + Math.random() * 900000));
      const salt = Utilities.getUuid();
      setCells_('Users', u._row, { PassHash: hashPw_(pw, salt), Salt: salt, PasswordSetOn: new Date(), MustChangePw: 'TRUE' });
      cache.remove('lf_' + id);
      audit_(a, 'set password', 'Users', id, '', '', '');
      out.push({ EmpID: id, Name: String(u.Name || ''), Designation: String(u.Designation || ''), Mobile: String(u.Mobile || ''), Password: pw });
    });
    if (!out.length) throw err_('Employee not found');
    return { set: out };
  } finally { lock.releaseLock(); }
}
function sendOtp_(u, otp) {
  const props = PropertiesService.getScriptProperties();
  const msg = 'MP-Patrol OTP: ' + otp + '. Valid ' + OTP_MINUTES + ' min. Do not share.';
  const tmpl = props.getProperty('SMS_URL');
  const mobile = digits_(u.Mobile);
  let smsErr = '';
  if (tmpl && mobile.length === 10) {
    try {
      const url = tmpl.replace(/\{mobile\}/g, mobile).replace(/\{otp\}/g, otp).replace(/\{message\}/g, encodeURIComponent(msg));
      const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, method: (props.getProperty('SMS_METHOD') || 'get').toLowerCase() });
      const body = res.getContentText();
      let bad = false; try { const j = JSON.parse(body); bad = j && (j.return === false || j.status === 'error' || j.success === false); } catch (x) {}
      console.log('SMS gateway reply: ' + body.slice(0, 300));
      if (res.getResponseCode() >= 200 && res.getResponseCode() < 300 && !bad) return 'SMS ******' + mobile.slice(-4);
      smsErr = 'SMS gateway error ' + res.getResponseCode() + ': ' + body.slice(0, 200);
    } catch (x) { smsErr = String(x.message || x); }
    console.warn(smsErr);
  }
  if (u.Email) {
    MailApp.sendEmail(String(u.Email), 'MP-Patrol – OTP', msg);
    const em = String(u.Email); return 'Email ' + em.slice(0, 2) + '***' + em.slice(em.indexOf('@'));
  }
  throw err_(smsErr || 'SMS gateway not configured and no email registered. Contact your office.');
}
function hashPw_(pw, salt) {
  let h = String(salt) + '|' + pw;
  for (let i = 0; i < 300; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8));
  return h;
}

/* =================== data submission =================== */
function submit_(req) {
  const u = auth_(req.token);
  const rec = req.record || {};
  if (!rec.uid || !rec.kind) throw err_('Bad record');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const target = { attendance: 'Attendance', patrol: 'Patrols', inspection: 'BeatInspections', works: 'DailyWorks', photo: 'Photos', gis: 'GIS', por: 'PORs' }[rec.kind];
    if (!target) throw err_('Unknown record type');
    ensureHeaders_(target);
    if (rec.kind === 'por') return savePor_(u, rec);
    if (sheet_(target).createTextFinder(rec.uid).matchEntireCell(true).findNext()) return { duplicate: true };
    const L = rec.loc || {}; const g = rec.gps || {};
    const now = new Date(); const month = fmt_(new Date(rec.capturedAt || now), 'yyyy-MM');
    const base = [L.range || '-', L.beat || '-'];
    const tag = fmt_(new Date(rec.capturedAt || now), 'yyyyMMdd_HHmmss') + '_' + u.EmpID;
    const who = { EmpID: u.EmpID, Name: u.Name, Range: L.range, Circle: L.circle, Beat: L.beat };

    if (rec.kind === 'attendance') {
      const f = folder_(['Attendance', month].concat(base));
      const urls = savePhotos_(f, rec.photos, tag + '_attendance_' + safe_(rec.attType));
      const p = (rec.photos || [])[0] || {};
      const hq = rec.hq || {};
      appendObj_(target, Object.assign({}, who, {
        ClientID: rec.uid, ReceivedAt: now, PhotoTime: p.time ? new Date(p.time) : '', Designation: u.Designation, AttendanceType: rec.attType,
        Latitude: num_(g.lat), Longitude: num_(g.lng), Elevation_m: num_(g.alt), Accuracy_m: num_(g.acc), GPSFrom: p.gpsFrom || '', Teep: rec.teep, Source: rec.source, PhotoURL: urls.join('\n'),
        HQName: hq.name || '', HQDistance_m: num_(hq.distance), AtHQ: hq.status || '', OutReason: hq.reason || '', OutRemarks: hq.remarks || ''
      }));
    }

    else if (rec.kind === 'patrol') {
      const P = rec.patrol || {};
      const f = folder_(['Patrol', month].concat(base, [fmt_(new Date(P.start || now), 'yyyy-MM-dd_HHmm') + '_' + u.EmpID]));
      const kmlName = 'Patrol_' + safe_(L.beat) + '_' + fmt_(new Date(P.start || now), 'yyyyMMdd_HHmm') + '_' + u.EmpID + '.kml';
      const kml = f.createFile(kmlName, rec.kml || '', 'application/vnd.google-earth.kml+xml');
      folder_(['Patrol KML (all)']).createFile(kmlName, rec.kml || '', 'application/vnd.google-earth.kml+xml');
      ensureHeaders_('PatrolObservations');
      (rec.observations || []).forEach(function (o, i) {
        const urls = savePhotos_(f, o.photos, tag + '_obs' + (i + 1) + '_' + safe_(o.catLabel));
        appendObj_('PatrolObservations', Object.assign({}, who, { PatrolID: rec.uid, ObsID: o.id, Time: o.time ? new Date(o.time) : '', Category: o.catLabel, Detail: o.detail, Count: o.count, Remarks: o.remarks,
          Latitude: num_(o.lat), Longitude: num_(o.lng), Elevation_m: num_(o.alt), PhotoURLs: urls.join('\n'), PORNo: o.porNo || '' }));
      });
      const selfie = savePhotos_(f, rec.startPhotos, tag + '_start_' + safe_(P.selfieType || 'selfie'));
      appendObj_(target, Object.assign({}, who, { SelfieType: P.selfieType || '', StartPhotoURLs: selfie.join('\n'), ClientID: rec.uid, ReceivedAt: now, PatrolType: P.typeLabel, Team: P.team, Purpose: P.purpose,
        Start: P.start ? new Date(P.start) : '', End: P.end ? new Date(P.end) : '', Duration_min: P.durationMin, Distance_km: P.distanceKm, TrackPoints: P.points,
        Observations: (rec.observations || []).length, KML_URL: kml.getUrl(), Folder_URL: f.getUrl() }));
    }

    else if (rec.kind === 'inspection') {
      const f = folder_(['Beat Inspection', month].concat(base, [(rec.date || fmt_(now, 'yyyy-MM-dd')) + '_' + u.EmpID]));
      const o = Object.assign({}, who, { ClientID: rec.uid, ReceivedAt: now, InspectionDate: rec.date, Remarks: rec.remarks, Latitude: num_(g.lat), Longitude: num_(g.lng), Folder_URL: f.getUrl() });
      INSPECTION_ITEMS.forEach(function (it) {
        const item = (rec.items || []).filter(function (x) { return x.key === it[0]; })[0] || {};
        let urls = savePhotos_(f, item.photos, tag + '_' + it[1]);
        (item.entries || []).forEach(function (e, i) {
          const eu = savePhotos_(f, e.photos, tag + '_' + it[1] + '_' + safe_(e.no || String(i + 1)));
          urls = urls.concat(eu);
          appendObj_('InspectionEntries', Object.assign({}, who, { ClientID: rec.uid, EntryID: e.id || (rec.uid + '-' + it[0] + '-' + (i + 1)), InspectionDate: rec.date, Item: it[1], No: e.no, Status: e.status,
            Details: e.details, Quantity: e.qty, Remarks: e.remarks, Compartment: e.comp || '', Latitude: num_(e.lat), Longitude: num_(e.lng), Elevation_m: num_(e.alt),
            PhotoTime: e.time ? new Date(e.time) : '', PhotoURLs: eu.join('\n'), PORNo: e.porNo || '' }));
        });
        o[it[1] + '_Status'] = item.status || ''; o[it[1] + '_Qty'] = item.qty || ''; o[it[1] + '_Remarks'] = item.remarks || ''; o[it[1] + '_Photos'] = urls.join('\n');
      });
      appendObj_(target, o);
    }

    else if (rec.kind === 'works') {
      const f = folder_(['Daily Works', rec.workType || 'Other', month].concat(base));
      const urls = savePhotos_(f, rec.photos, tag + '_' + safe_(rec.workType) + (rec.compartment ? '_C' + safe_(rec.compartment) : ''));
      appendObj_(target, Object.assign({}, who, { ClientID: rec.uid, ReceivedAt: now, WorkDate: rec.workDate, WorkType: rec.workType, WorkName: rec.workName, Compartment: rec.compartment,
        Quantity: rec.qty, Unit: rec.unit, Labourers: rec.labour, Remarks: rec.remarks, Latitude: num_(g.lat), Longitude: num_(g.lng), PhotoCount: urls.length, PhotoURLs: urls.join('\n') }));
    }

    else if (rec.kind === 'photo') {
      const f = folder_(['Photo Upload', rec.category || 'Other', month].concat(base));
      const urls = savePhotos_(f, rec.photos, tag + '_' + safe_(rec.category) + (rec.subject ? '_' + safe_(rec.subject) : ''));
      appendObj_(target, Object.assign({}, who, { ClientID: rec.uid, ReceivedAt: now, CapturedAt: rec.capturedAt ? new Date(rec.capturedAt) : '', Category: rec.category, Subject: rec.subject,
        Compartment: rec.compartment, Remarks: rec.remarks, Latitude: num_(g.lat), Longitude: num_(g.lng), PhotoCount: urls.length, PhotoURLs: urls.join('\n'), Folder_URL: f.getUrl() }));
    }

    else if (rec.kind === 'gis') {
      const f = folder_(['GIS', month].concat(base));
      const ext = rec.format === 'geojson' ? '.geojson' : '.kml';
      const mime = rec.format === 'geojson' ? 'application/geo+json' : 'application/vnd.google-earth.kml+xml';
      const file = f.createFile((safe_(rec.title) || 'GIS') + '_' + tag + ext, rec.content || '', mime);
      appendObj_(target, Object.assign({}, who, { ClientID: rec.uid, ReceivedAt: now, Title: rec.title, Format: (rec.format || 'kml').toUpperCase(), Layers: rec.layers,
        Features: rec.features, Length_km: num_(rec.lengthKm), Area_ha: num_(rec.areaHa), FileURL: file.getUrl() }));
    }
    return { saved: true };
  } finally { lock.releaseLock(); }
}
function savePhotos_(folder, photos, baseName) {
  const urls = [];
  (photos || []).forEach(function (p, i) {
    if (!p || !p.data) return;
    const b64 = String(p.data).indexOf(',') >= 0 ? String(p.data).split(',')[1] : String(p.data);
    const blob = Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', baseName + '_' + (i + 1) + '.jpg');
    const file = folder.createFile(blob);
    file.setDescription([p.teep || '', 'GPS: ' + (p.lat != null ? p.lat + ',' + p.lng : 'NA'), 'Elev: ' + (p.alt != null ? Math.round(p.alt) + ' m' : 'NA'), 'Time: ' + (p.time || ''), 'Source: ' + (p.src || '')].join(' | '));
    urls.push(file.getUrl());
    if (p.thumb) {   // small copy for the dashboard gallery
      try {
        const tb = String(p.thumb).split(',').pop();
        folder_(['_thumbs']).createFile(Utilities.newBlob(Utilities.base64Decode(tb), 'image/jpeg', file.getId() + '.jpg'));
      } catch (x) { console.warn('thumb: ' + x); }
    }
  });
  return urls;
}

/* =================== dashboard =================== */
function dashAuth_(token) {
  const u = auth_(token);
  if (DASH_ROLES.indexOf(u._role) < 0) throw err_('Dashboard is only for Range Officer, SDO, DFO and Admin (Role column in the Users tab).', 'ROLE');
  return u;
}
function adminAuth_(token) {
  const u = auth_(token);
  if (u._role !== 'admin') throw err_('Only Admin can edit data.', 'ROLE');
  return u;
}
function dashboard_(req) {
  const u = dashAuth_(req.token);
  const from = String(req.from || ''), to = String(req.to || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw err_('Bad date range');
  if ((new Date(to) - new Date(from)) / 864e5 > 92) throw err_('Choose at most 3 months at a time');
  const scope = u._role === 'ranger' ? String(u.Range || '').trim() : '';
  const inScope = function (r) { return !scope || String(r.Range || '').trim() === scope; };
  function take(sheet, keys, fn) {
    const out = [];
    if (!sheet_(sheet)) return out;
    rows_(sheet).forEach(function (r) {
      if (!inScope(r)) return;
      let d = ''; for (let i = 0; i < keys.length && !d; i++) d = day_(r[keys[i]]);
      if (d && d >= from && d <= to) out.push(fn(r, d));
    });
    return out;
  }
  const s = function (v) { return v === null || v === undefined ? '' : String(v); };
  const n = function (v) { return v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v); };
  const base = function (r, d) { return { day: d, empId: s(r.EmpID), name: s(r.Name), range: s(r.Range), circle: s(r.Circle), beat: s(r.Beat) }; };
  const data = {
    users: rows_('Users').filter(function (x) { return String(x.EmpID).trim() && isActive_(x) && inScope(x) && FIELD_ROLES.indexOf(role_(x)) >= 0; }).map(function (x) {
      return { empId: s(x.EmpID).trim(), name: s(x.Name), designation: s(x.Designation), range: s(x.Range), circle: s(x.Circle), beat: s(x.Beat), role: role_(x), hq: s(x.HQName) };
    }),
    attendance: take('Attendance', ['PhotoTime', 'ReceivedAt'], function (r, d) {
      return Object.assign(base(r, d), { id: s(r.ClientID), time: r.PhotoTime || r.ReceivedAt, type: s(r.AttendanceType), lat: n(r.Latitude), lng: n(r.Longitude), elev: n(r.Elevation_m), teep: s(r.Teep), photos: ids_(r.PhotoURL),
        hqName: s(r.HQName), hqDist: n(r.HQDistance_m), atHQ: s(r.AtHQ), outReason: s(r.OutReason), outRemarks: s(r.OutRemarks) });
    }),
    patrols: take('Patrols', ['Start', 'ReceivedAt'], function (r, d) {
      return Object.assign(base(r, d), { id: s(r.ClientID), type: s(r.PatrolType), team: s(r.Team), purpose: s(r.Purpose), start: r.Start, end: r.End, minutes: n(r.Duration_min), km: n(r.Distance_km), points: n(r.TrackPoints), obs: n(r.Observations), kml: s(r.KML_URL), folder: s(r.Folder_URL),
        selfie: s(r.SelfieType), startPhotos: ids_(r.StartPhotoURLs) });
    }),
    observations: take('PatrolObservations', ['Time'], function (r, d) {
      return Object.assign(base(r, d), { patrolId: s(r.PatrolID), id: s(r.ObsID), time: r.Time, category: s(r.Category), detail: s(r.Detail), count: s(r.Count), remarks: s(r.Remarks), lat: n(r.Latitude), lng: n(r.Longitude), photos: ids_(r.PhotoURLs) });
    }),
    inspections: (function () {
      const ents = {};
      rows_('InspectionEntries').forEach(function (e) { const k = String(e.ClientID) + '|' + String(e.Item); (ents[k] = ents[k] || []).push({ id: s(e.EntryID), no: s(e.No), status: s(e.Status), details: s(e.Details), qty: s(e.Quantity), remarks: s(e.Remarks), comp: s(e.Compartment), lat: n(e.Latitude), lng: n(e.Longitude), time: e.PhotoTime, photos: ids_(e.PhotoURLs) }); });
      return take('BeatInspections', ['InspectionDate', 'ReceivedAt'], function (r, d) {
      return Object.assign(base(r, d), { id: s(r.ClientID), time: '', remarks: s(r.Remarks), lat: n(r.Latitude), lng: n(r.Longitude), folder: s(r.Folder_URL),
        items: INSPECTION_ITEMS.map(function (it) { const en = ents[s(r.ClientID) + '|' + it[1]] || []; const inEnt = {}; en.forEach(function (e) { e.photos.forEach(function (x) { inEnt[x] = 1; }); });
          return { key: it[0], label: it[1], status: s(r[it[1] + '_Status']), qty: s(r[it[1] + '_Qty']), remarks: s(r[it[1] + '_Remarks']), photos: ids_(r[it[1] + '_Photos']).filter(function (x) { return !inEnt[x]; }), entries: en }; }) });
      });
    })(),
    works: take('DailyWorks', ['WorkDate', 'ReceivedAt'], function (r, d) {
      return Object.assign(base(r, d), { id: s(r.ClientID), time: '', workType: s(r.WorkType), workName: s(r.WorkName), compartment: s(r.Compartment), qty: s(r.Quantity), unit: s(r.Unit), labour: s(r.Labourers), remarks: s(r.Remarks), lat: n(r.Latitude), lng: n(r.Longitude), photos: ids_(r.PhotoURLs) });
    }),
    photos: take('Photos', ['CapturedAt', 'ReceivedAt'], function (r, d) {
      return Object.assign(base(r, d), { id: s(r.ClientID), time: r.CapturedAt || r.ReceivedAt, category: s(r.Category), subject: s(r.Subject), compartment: s(r.Compartment), remarks: s(r.Remarks), lat: n(r.Latitude), lng: n(r.Longitude), folder: s(r.Folder_URL), photos: ids_(r.PhotoURLs) });
    }),
    gis: take('GIS', ['ReceivedAt'], function (r, d) {
      return Object.assign(base(r, d), { id: s(r.ClientID), time: r.ReceivedAt, title: s(r.Title), format: s(r.Format), layers: s(r.Layers), features: n(r.Features), km: n(r.Length_km), ha: n(r.Area_ha), file: s(r.FileURL) });
    })
  };
  return { data: data, from: from, to: to, scope: scope, me: { name: u.Name, role: u._role, canEdit: u._role === 'admin' }, generatedAt: new Date().toISOString() };
}
/** Returns photos as data URLs: small thumbnails (default) or full size (full:true). */
function photo_(req) {
  const pu = auth_(req.token);
  if (DASH_ROLES.indexOf(pu._role) < 0 && pu._role !== 'deputy') throw err_('Not allowed', 'ROLE');
  const ids = (req.ids || []).slice(0, 12), out = {};
  let tf = null;
  ids.forEach(function (id) {
    try {
      let blob = null;
      if (!req.full) {
        if (!tf) tf = folder_(['_thumbs']);
        const it = tf.getFilesByName(id + '.jpg');
        if (it.hasNext()) blob = it.next().getBlob();
      }
      if (!blob) { const f = DriveApp.getFileById(id); if (String(f.getMimeType()).indexOf('image/') !== 0) return; blob = f.getBlob(); }
      out[id] = 'data:image/jpeg;base64,' + Utilities.base64Encode(blob.getBytes());
    } catch (x) { out[id] = ''; }
  });
  return { images: out };
}

/* =================== POR (वन अपराध प्रकरण) register & review =================== */
const POR_REVIEWERS = ['deputy', 'ranger', 'sdo', 'dfo', 'admin'];
const POR_RANK = { beatguard: 1, deputy: 2, ranger: 3, sdo: 4, dfo: 5, admin: 5 };
const STAGE_RANK = { 'Beat Guard': 1, 'Deputy Ranger': 2, 'Range Officer': 3, 'SDO': 4, 'DFO': 5, 'Admin': 5 };
function circles_(v) { return String(v || '').split(/[,;\/]/).map(function (x) { return x.trim().toLowerCase(); }).filter(String); }
/** Which PORs a user may see: own; deputy – own circle(s) (or range if no circle); ranger – own range; SDO/DFO/Admin – all. */
function porVisible_(u, r) {
  if (String(r.EmpID).trim().toUpperCase() === String(u.EmpID).trim().toUpperCase()) return true;
  const ro = u._role, sameRange = String(r.Range || '').trim().toLowerCase() === String(u.Range || '').trim().toLowerCase();
  if (ro === 'sdo' || ro === 'dfo' || ro === 'admin') return true;
  if (ro === 'ranger') return !String(u.Range || '').trim() || sameRange;
  if (ro === 'deputy') { const cs = circles_(u.Circle); return cs.length ? (sameRange || !String(u.Range || '').trim()) && cs.indexOf(String(r.Circle || '').trim().toLowerCase()) >= 0 : sameRange; }
  return false;
}
function porOut_(r, u) {
  const s = function (v) { return v === null || v === undefined ? '' : String(v); };
  const n = function (v) { return v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v); };
  const own = String(r.EmpID).trim().toUpperCase() === String(u.EmpID).trim().toUpperCase();
  const st = s(r.Status), closed = st === 'Closed';
  return { id: s(r.ClientID), porNo: s(r.PORNo), porDate: r.PORDate ? fmt_(new Date(r.PORDate), 'yyyy-MM-dd') : '', receivedAt: r.ReceivedAt, empId: s(r.EmpID), name: s(r.Name), designation: s(r.Designation),
    range: s(r.Range), circle: s(r.Circle), beat: s(r.Beat), comp: s(r.Compartment), lat: n(r.Latitude), lng: n(r.Longitude), source: s(r.Source), sourceId: s(r.SourceID),
    offence: s(r.OffenceType), act: s(r.ActSection), accused: s(r.Accused), seized: s(r.Seized), area: s(r.AreaAffected_ha), amount: s(r.Amount_Rs), desc: s(r.Description),
    photos: ids_(r.PhotoURLs), folder: s(r.Folder_URL), status: st, stage: s(r.Stage), lastBy: s(r.LastBy), lastOn: r.LastOn, log: s(r.ReviewLog),
    own: own, canReview: !own && !closed && POR_REVIEWERS.indexOf(u._role) >= 0, canClose: !own && !closed && POR_RANK[u._role] >= 3, canEdit: own && st === 'Returned',
    pending: !own && !closed && POR_REVIEWERS.indexOf(u._role) >= 0 && (st === 'Submitted' || st === 'Resubmitted' || (st.indexOf('Verified') === 0 && (STAGE_RANK[s(r.Stage)] || 1) < POR_RANK[u._role])) };
}
function savePor_(u, rec) {
  const P = rec.por || {}, L = rec.loc || {}, g = rec.gps || {};
  if (!String(P.porNo || '').trim()) throw err_('POR number is required');
  const now = new Date(), month = fmt_(new Date(rec.capturedAt || now), 'yyyy-MM');
  const old = findRow_('PORs', rec.uid);
  if (old && !rec.resubmit) return { duplicate: true };
  if (old && (String(old.EmpID).trim().toUpperCase() !== String(u.EmpID).trim().toUpperCase() || String(old.Status) !== 'Returned')) throw err_('Only a returned POR can be corrected, by the person who registered it');
  const f = folder_(['POR', month, L.range || '-', L.beat || '-', safe_(P.porNo) + '_' + u.EmpID]);
  const urls = savePhotos_(f, rec.photos, 'POR_' + safe_(P.porNo) + '_' + fmt_(now, 'yyyyMMdd_HHmmss'));
  const o = { PORNo: String(P.porNo).trim(), PORDate: P.porDate ? new Date(P.porDate) : now, Range: L.range, Circle: L.circle, Beat: L.beat, Compartment: P.comp || '',
    Latitude: num_(g.lat), Longitude: num_(g.lng), OffenceType: P.offenceLabel || P.offence || '', ActSection: P.act || '', Accused: P.accused || '', Seized: P.seized || '',
    AreaAffected_ha: num_(P.area), Amount_Rs: num_(P.amount), Description: P.desc || '' };
  if (old) {
    if (urls.length) o.PhotoURLs = [old.PhotoURLs].concat(urls).filter(String).join('\n');
    o.Status = 'Resubmitted'; o.Stage = 'Beat Guard'; o.LastBy = u.Name + ' (' + ROLE_LABEL[u._role] + ')'; o.LastOn = now;
    o.ReviewLog = [String(old.ReviewLog || ''), fmt_(now, 'dd-MM-yyyy HH:mm') + ' · ' + u.Name + ' (' + ROLE_LABEL[u._role] + '): Corrected and resubmitted' + (P.note ? ' — ' + P.note : '')].filter(String).join('\n');
    setCells_('PORs', old._row, o);
    return { saved: true, resubmitted: true };
  }
  appendObj_('PORs', Object.assign(o, { ClientID: rec.uid, ReceivedAt: now, EmpID: u.EmpID, Name: u.Name, Designation: u.Designation, Source: rec.source || 'Direct', SourceID: rec.sourceId || '',
    PhotoURLs: urls.join('\n'), Folder_URL: f.getUrl(), Status: 'Submitted', Stage: ROLE_LABEL[u._role], LastBy: '', LastOn: '',
    ReviewLog: fmt_(now, 'dd-MM-yyyy HH:mm') + ' · ' + u.Name + ' (' + ROLE_LABEL[u._role] + '): Registered' }));
  return { saved: true };
}
function porList_(req) {
  const u = auth_(req.token);
  ensureHeaders_('PORs');
  const mode = String(req.mode || 'all');   // mine | review | all
  let rows = rows_('PORs').filter(function (r) { return String(r.ClientID).trim() && porVisible_(u, r); }).map(function (r) { return porOut_(r, u); });
  if (mode === 'mine') rows = rows.filter(function (r) { return r.own; });
  if (mode === 'review') rows = rows.filter(function (r) { return r.pending; });
  rows.sort(function (a, b) { return String(b.porDate + b.id) < String(a.porDate + a.id) ? -1 : 1; });
  return { pors: rows.slice(0, 500), role: u._role, total: rows.length };
}
/** decision: verify | return | close */
function porReview_(req) {
  const u = auth_(req.token);
  if (POR_REVIEWERS.indexOf(u._role) < 0) throw err_('Only Deputy Ranger, Range Officer, SDO, DFO or Admin can review PORs', 'ROLE');
  const dec = String(req.decision || ''), remark = String(req.remark || '').trim();
  if (['verify', 'return', 'close'].indexOf(dec) < 0) throw err_('Bad decision');
  if (dec === 'return' && !remark) throw err_('Write what needs to be corrected');
  if (dec === 'close' && POR_RANK[u._role] < 3) throw err_('Only Range Officer, SDO, DFO or Admin can close a POR');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    ensureHeaders_('PORs');
    const r = findRow_('PORs', req.id); if (!r) throw err_('POR not found');
    if (!porVisible_(u, r)) throw err_('This POR is outside your area', 'ROLE');
    if (String(r.EmpID).trim().toUpperCase() === String(u.EmpID).trim().toUpperCase()) throw err_('You cannot review your own POR');
    if (String(r.Status) === 'Closed') throw err_('This POR is already closed');
    const now = new Date(), lab = ROLE_LABEL[u._role];
    const status = dec === 'verify' ? 'Verified by ' + lab : dec === 'return' ? 'Returned' : 'Closed';
    const word = dec === 'verify' ? 'Verified' : dec === 'return' ? 'Returned for correction' : 'Closed';
    setCells_('PORs', r._row, { Status: status, Stage: dec === 'return' ? 'Beat Guard' : lab, LastBy: u.Name + ' (' + lab + ')', LastOn: now,
      ReviewLog: [String(r.ReviewLog || ''), fmt_(now, 'dd-MM-yyyy HH:mm') + ' · ' + u.Name + ' (' + lab + '): ' + word + (remark ? ' — ' + remark : '')].filter(String).join('\n') });
    audit_(u, 'POR ' + dec, 'PORs', r.ClientID, 'Status', r.Status, status);
    return { status: status };
  } finally { lock.releaseLock(); }
}

/* =================== admin: staff & data editing =================== */
const USER_FIELDS = ['EmpID', 'Name', 'Designation', 'Mobile', 'Email', 'Range', 'Circle', 'Beat', 'Role', 'Active', 'HQName', 'HQLat', 'HQLng', 'HQRadius_m'];
function adminUsers_(req) {
  const u = dashAuth_(req.token);   // officers can view, only admin can save
  const scope = u._role === 'ranger' ? String(u.Range || '').trim() : '';
  ensureHeaders_('Users');
  return {
    users: rows_('Users').filter(function (x) { return String(x.EmpID).trim() && (!scope || String(x.Range).trim() === scope); }).map(function (x) {
      const o = {}; USER_FIELDS.forEach(function (k) { o[k] = x[k] === undefined || x[k] === null ? '' : String(x[k]); });
      o.Role = role_(x); o.Active = isActive_(x) ? 'TRUE' : 'FALSE'; o.PasswordSet = !!x.PassHash; return o;
    }), canEdit: u._role === 'admin'
  };
}
function adminSaveUser_(req) {
  const a = adminAuth_(req.token);
  const v = req.user || {}; const id = String(v.EmpID || '').trim();
  if (!id) throw err_('Employee ID is required');
  if (!v.Name) throw err_('Name is required');
  if (v.Role && !ROLE_ALIAS[String(v.Role).toLowerCase()]) throw err_('Unknown role');
  ['HQLat', 'HQLng', 'HQRadius_m'].forEach(function (k) { if (v[k] !== '' && v[k] != null && isNaN(Number(v[k]))) throw err_(k + ' must be a number'); });
  if (v.HQLat !== '' && v.HQLat != null && (Math.abs(Number(v.HQLat)) > 90 || Math.abs(Number(v.HQLng)) > 180)) throw err_('HQ latitude / longitude out of range');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    ensureHeaders_('Users');
    const ex = rows_('Users').filter(function (x) { return String(x.EmpID).trim().toUpperCase() === id.toUpperCase(); })[0];
    const o = {}; USER_FIELDS.forEach(function (k) { if (v[k] !== undefined) o[k] = (k === 'HQLat' || k === 'HQLng' || k === 'HQRadius_m') && v[k] !== '' ? Number(v[k]) : String(v[k]); });
    o.EmpID = id;
    if (ex) {
      if (req.isNew) throw err_('Employee ID ' + id + ' already exists');
      USER_FIELDS.forEach(function (k) { if (o[k] !== undefined && String(ex[k]) !== String(o[k])) audit_(a, 'edit', 'Users', id, k, ex[k], o[k]); });
      if (req.resetPassword) { o.PassHash = ''; o.Salt = ''; o.PasswordSetOn = ''; audit_(a, 'reset password', 'Users', id, '', '', ''); }
      setCells_('Users', ex._row, o);
    } else {
      if (!o.Active) o.Active = 'TRUE';
      appendObj_('Users', o); audit_(a, 'add', 'Users', id, '', '', JSON.stringify(o));
    }
    return { saved: true };
  } finally { lock.releaseLock(); }
}
function adminUpdate_(req) {
  const a = adminAuth_(req.token);
  const name = String(req.sheet || ''), allowed = EDITABLE[name];
  if (!allowed) throw err_('This sheet cannot be edited');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const row = findRow_(name, req.id); if (!row) throw err_('Record not found (it may have been deleted)');
    const changes = {}, ch = req.changes || {};
    Object.keys(ch).forEach(function (k) {
      if (allowed.indexOf(k) < 0) throw err_('Field ' + k + ' cannot be edited');
      if (String(row[k] === undefined ? '' : row[k]) !== String(ch[k])) { changes[k] = ch[k]; audit_(a, 'edit', name, req.id, k, row[k], ch[k]); }
    });
    if (Object.keys(changes).length) setCells_(name, row._row, changes);
    return { changed: Object.keys(changes).length };
  } finally { lock.releaseLock(); }
}
function adminDelete_(req) {
  const a = adminAuth_(req.token);
  const name = String(req.sheet || '');
  if (!EDITABLE[name]) throw err_('This sheet cannot be edited');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const row = findRow_(name, req.id); if (!row) throw err_('Record not found');
    const copy = {}; Object.keys(row).forEach(function (k) { if (k !== '_row') copy[k] = row[k]; });
    audit_(a, 'delete', name, req.id, '', JSON.stringify(copy), '');
    sheet_(name).deleteRow(row._row);
    if (name === 'BeatInspections') {   // remove its entries too
      const ie = sheet_('InspectionEntries'); if (ie) { const v = ie.getDataRange().getValues(); for (let r = v.length - 1; r >= 1; r--) if (String(v[r][0]) === String(req.id)) ie.deleteRow(r + 1); }
    }
    if (name === 'Patrols') {   // remove its observations too
      const obs = sheet_('PatrolObservations'); const v = obs.getDataRange().getValues();
      for (let r = v.length - 1; r >= 1; r--) if (String(v[r][0]) === String(req.id)) obs.deleteRow(r + 1);
    }
    return { deleted: true };
  } finally { lock.releaseLock(); }
}
function audit_(by, action, sheet, id, field, oldV, newV) {
  appendObj_('AuditLog', { Time: new Date(), ByEmpID: by.EmpID, ByName: by.Name, Action: action, Sheet: sheet, RecordID: id, Field: field,
    OldValue: oldV === undefined || oldV === null ? '' : String(oldV).slice(0, 4000), NewValue: newV === undefined || newV === null ? '' : String(newV).slice(0, 4000) });
}

/* =================== helpers =================== */
function ids_(cell) {
  const out = []; const re = /\/d\/([\w-]{10,})/g; let m;
  while ((m = re.exec(String(cell || '')))) out.push(m[1]);
  return out;
}
function day_(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : fmt_(v, 'yyyy-MM-dd');
  const t = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const d = new Date(t); return isNaN(d.getTime()) ? '' : fmt_(d, 'yyyy-MM-dd');
}
function ss_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')); }
let SS_CACHE = null;
const HDR_OK = {};
function sheet_(name) { if (!SS_CACHE) SS_CACHE = ss_(); return SS_CACHE.getSheetByName(name); }
/** Makes sure a tab exists and has every column this version needs (new columns are added at the end). */
function ensureHeaders_(name) {
  if (HDR_OK[name]) return;
  if (!SS_CACHE) SS_CACHE = ss_();
  let sh = SS_CACHE.getSheetByName(name);
  if (!sh) sh = SS_CACHE.insertSheet(name);
  const want = SHEETS[name] || [];
  const lastCol = sh.getLastColumn();
  const have = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  const missing = want.filter(function (h) { return have.indexOf(h) < 0; });
  if (missing.length) sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
  HDR_OK[name] = true;
}
function headers_(name) { const sh = sheet_(name); return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String); }
function appendObj_(name, obj) {
  ensureHeaders_(name);
  const h = headers_(name);
  sheet_(name).appendRow(h.map(function (k) { return obj[k] === undefined || obj[k] === null ? '' : obj[k]; }));
}
function setCells_(name, row, obj) {
  const h = headers_(name), sh = sheet_(name);
  Object.keys(obj).forEach(function (k) { const c = h.indexOf(k); if (c >= 0) sh.getRange(row, c + 1).setValue(obj[k]); });
}
function findRow_(name, id) {
  const col = ID_COL[name] || 'ClientID';
  return rows_(name).filter(function (r) { return String(r[col]) === String(id); })[0] || null;
}
function root_() { return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID')); }
function folder_(parts) {
  let f = root_();
  parts.forEach(function (p) { const name = String(p || '-').trim() || '-'; const it = f.getFoldersByName(name); f = it.hasNext() ? it.next() : f.createFolder(name); });
  return f;
}
function rows_(name) {
  const sh = sheet_(name); if (!sh) return [];
  const v = sh.getDataRange().getValues(); const h = v.shift() || [];
  return v.map(function (r, i) { const o = { _row: i + 2 }; h.forEach(function (k, j) { o[k] = r[j]; }); return o; });
}
function findUser_(id) {
  id = String(id || '').trim(); if (!id) return null;
  const d = digits_(id); const idU = id.toUpperCase();
  const all = rows_('Users');
  for (let i = 0; i < all.length; i++) {
    const u = all[i]; u.EmpID = String(u.EmpID).trim();
    if (!u.EmpID) continue;
    if (u.EmpID.toUpperCase() === idU || (d.length === 10 && digits_(u.Mobile) === d)) return u;
  }
  return null;
}
function isActive_(u) { const a = String(u.Active).trim().toLowerCase(); return a === 'true' || a === 'yes' || a === 'y' || a === '1' || a === 'हाँ'; }
function publicUser_(u) {
  const lat = Number(u.HQLat), lng = Number(u.HQLng);
  const hasHQ = u.HQLat !== '' && u.HQLat != null && u.HQLng !== '' && u.HQLng != null && !isNaN(lat) && !isNaN(lng);
  return { empId: u.EmpID, name: u.Name, designation: u.Designation, mobile: '******' + digits_(u.Mobile).slice(-4), range: u.Range, circle: u.Circle, beat: u.Beat,
    role: role_(u), roleLabel: ROLE_LABEL[role_(u)], mustChange: isActive_({ Active: u.MustChangePw }),
    hq: hasHQ ? { name: String(u.HQName || 'HQ'), lat: lat, lng: lng, radius: Number(u.HQRadius_m) || HQ_RADIUS_DEFAULT } : null };
}
function masters_() {
  return rows_('Masters').filter(function (r) { return r.Range && r.Circle && r.Beat; })
    .map(function (r) { return { range: String(r.Range).trim(), circle: String(r.Circle).trim(), beat: String(r.Beat).trim() }; });
}
function upsert_(name, key, values) {
  const sh = sheet_(name); const cell = sh.createTextFinder(String(key)).matchEntireCell(true).findNext();
  if (cell && cell.getColumn() === 1) sh.getRange(cell.getRow(), 1, 1, values.length).setValues([values]); else sh.appendRow(values);
}
function digits_(s) { const d = String(s || '').replace(/\D/g, ''); return d.slice(-10); }
function num_(v) { return (v === null || v === undefined || v === '') ? '' : Number(v); }
function safe_(s) { return String(s || '').replace(/[^\wऀ-ॿ-]+/g, '_').slice(0, 40); }
function fmt_(d, f) { return Utilities.formatDate(d, Session.getScriptTimeZone() || 'Asia/Kolkata', f); }
function err_(m, code) { const e = new Error(m); if (code) e.code = code; return e; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* =================== admin utilities (run from editor) =================== */
/** Sends a test OTP SMS to the first user in the Users tab. */
/** Run from the editor: sends a test OTP (123456) to the first person in the Users tab and logs the gateway's reply. */
function testSms() {
  const u = rows_('Users')[0];
  if (!PropertiesService.getScriptProperties().getProperty('SMS_URL')) Logger.log('SMS_URL is not set in Project Settings → Script Properties.');
  try { Logger.log('Result: ' + sendOtp_(Object.assign({}, u, { Email: '' }), '123456')); } catch (e) { Logger.log('FAILED: ' + e.message); }
}
/** Removes expired sessions/OTPs. Optional: add a daily time trigger for this. */
function cleanup() {
  ['Sessions', 'OTP'].forEach(function (n) {
    const sh = sheet_(n); const v = sh.getDataRange().getValues();
    for (let r = v.length - 1; r >= 1; r--) if (new Date(v[r][2]).getTime() < Date.now()) sh.deleteRow(r + 1);
  });
}
