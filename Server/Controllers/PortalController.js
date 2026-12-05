// Controllers/PortalController.js — admin portal API on the Wazzup backend (NEW, portal chunk 1).
// Serves the wazzuppap-admin frontend: auth + meta + companies (read).
// Reads LIVE Wazzup data (Mr / DoctorConsent / Whatsapp) through the Phase 3
// tenant layer. The empty-safe extras (report schedules, risk cut-offs, bulk
// upload, audit log, quota top-ups, report QR) are NOT in this file — chunk 4.
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const PortalUser = require("../Models/PortalUser");
const PortalOtp = require("../Models/PortalOtp");
const { logPortalAction } = require("../lib/portalAudit");
const { issuePortalSession, clearPortalSession } = require("../lib/portalAuth");
const {
  LIVE_ASSESSMENT_TYPES,
  hqId,
  listPortalCompanies,
  portalCompanyById,
  portalSettingsFor,
  visibleCompanies,
  findMrForUser,
  listHqNodes,
  hqCityById,
  mrInTerritory,
  mrHq,
  resolvePortalScope,
} = require("../lib/portalScope");
const { resolveTenantBySlug } = require("../lib/tenant");
const PortalCompanySettings = require("../Models/PortalCompanySettings");
const PortalQrEvent = require("../Models/PortalQrEvent");
const { getPortalSettings, meSettingsShape, settingsShape, companyShape, FEATURE_KEYS } = require("../lib/portalSettings");
const { getModels } = require("../config/multidb");
const { sendWhatsAppMessage } = require("../lib/waSend");
const {
  RISK_CUTOFFS,
  istParts,
  istToday,
  istDayStartMs,
  addDaysStr,
  loadPortalData,
  kpisFor,
  totalsFor,
  quotaFor,
  quotaFromCount,
  emptyCounts,
} = require("../lib/portalData");

const DAY_MS = 24 * 60 * 60 * 1000;

const normMobile = (m) => {
  const d = String(m || "").replace(/\D/g, "");
  return d.length === 10 ? `91${d}` : d;
};

function publicCompany(c) {
  return { id: c.id, name: c.name, code: c.code, brand_color: c.brand_color, accent_color: c.accent_color, status: c.status };
}

async function getScope(req, res) {
  try {
    return await resolvePortalScope(req);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || "Something went wrong" });
    return null;
  }
}

// ---------------------------------------------------------------- auth

async function login(req, res) {
  const { identifier, password } = req.body || {};
  if (!identifier || !password) return res.status(400).json({ error: "Email / ID and password are required" });
  const id = String(identifier).trim();
  const or = [{ email: id.toLowerCase() }, { empCode: id }];
  const mobile = normMobile(id);
  if (mobile) or.push({ mobile });
  const u = await PortalUser.findOne({ $or: or });
  if (!u || !u.passwordHash || !(await bcrypt.compare(password, u.passwordHash))) {
    return res.status(401).json({ error: "Incorrect login or password" });
  }
  if (u.status !== "active") return res.status(403).json({ error: "Your account is inactive" });
  issuePortalSession(res, u);
  await PortalUser.updateOne({ _id: u._id }, { $set: { lastLoginAt: new Date() } });
  await logPortalAction(req, "auth.login", "user", u._id, {}, { userId: u._id, userName: u.name, companySlug: u.companySlug });
  res.json({ ok: true });
}

async function requestOtp(req, res) {
  const mobile = normMobile(req.body && req.body.mobile);
  const generic = { ok: true, message: "If this number is registered, a code has been sent on WhatsApp." };
  if (!mobile || mobile.length < 12) return res.json(generic);
  const u = await PortalUser.findOne({ mobile, role: { $in: ["manager", "mr", "company_admin"] } }).lean();
  if (!u || u.status !== "active") return res.json(generic);
  const code = String(Math.floor(100000 + Math.random() * 900000));
  await PortalOtp.create({
    mobile,
    codeHash: await bcrypt.hash(code, 8),
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    attempts: 0,
    used: false,
  });
  // Plain-text send: works inside the 24h window. Outside it Meta rejects
  // the send — an approved authentication template is the follow-up fix.
  try {
    const tenant = await resolveTenantBySlug(u.companySlug || "demo");
    await sendWhatsAppMessage(
      { from: mobile },
      {},
      `${code} is your WazzupPAP portal login code. It expires in 5 minutes.`,
      { PHONE_ID: tenant.phoneId, SYSTEMTOKEN: tenant.systemToken, tenant, mode: tenant.slug }
    );
  } catch (e) {
    console.log("⚠️ Portal OTP WhatsApp send failed:", e.message);
  }
  if (process.env.NODE_ENV !== "production") return res.json({ ...generic, dev_code: code });
  res.json(generic);
}

async function verifyOtp(req, res) {
  const mobile = normMobile(req.body && req.body.mobile);
  const code = String((req.body && req.body.code) || "");
  if (!/^\d{6}$/.test(code)) return res.status(401).json({ error: "Code expired. Request a new one." });
  const otp = await PortalOtp.findOne({ mobile, used: false }).sort({ _id: -1 });
  if (!otp || otp.expiresAt < new Date() || otp.attempts >= 5) {
    return res.status(401).json({ error: "Code expired. Request a new one." });
  }
  if (!(await bcrypt.compare(code, otp.codeHash))) {
    await PortalOtp.updateOne({ _id: otp._id }, { $inc: { attempts: 1 } });
    return res.status(401).json({ error: "Incorrect code" });
  }
  await PortalOtp.updateOne({ _id: otp._id }, { $set: { used: true } });
  const u = await PortalUser.findOne({ mobile, status: "active" });
  if (!u) return res.status(401).json({ error: "Account not found" });
  issuePortalSession(res, u);
  await PortalUser.updateOne({ _id: u._id }, { $set: { lastLoginAt: new Date() } });
  await logPortalAction(req, "auth.login", "user", u._id, { via: "otp" }, { userId: u._id, userName: u.name, companySlug: u.companySlug });
  res.json({ ok: true });
}

function logout(req, res) {
  clearPortalSession(res);
  res.json({ ok: true });
}

async function me(req, res) {
  const u = req.portalUser;
  const all = await listPortalCompanies();
  const companies = visibleCompanies(u, all);
  const own = companies.find((c) => c.slug === (u.companySlug || "demo")) || companies[0] || {};
  const settingsByCompany = {};
  for (const c of companies) settingsByCompany[c.id] = meSettingsShape(await getPortalSettings(c.slug, c.name));
  const tenant = await resolveTenantBySlug(u.companySlug || "demo");
  res.json({
    user: {
      id: String(u._id),
      name: u.name,
      email: u.email,
      role: u.role,
      designation: u.designation,
      company_id: own.id || null,
      company_name: own.name || null,
      territory_id: u.territoryCity ? hqId(u.territoryCity) : null,
      territory_name: u.territoryCity || null,
      territory_level: u.territoryCity ? "hq" : null,
    },
    companies: companies.map(publicCompany),
    settings: settingsByCompany,
    wa_mode: tenant.systemToken ? "live" : "demo",
  });
}

async function changePassword(req, res) {
  const { current, next } = req.body || {};
  if (!current || !next || String(next).length < 8) {
    return res.status(400).json({ error: "New password must be at least 8 characters" });
  }
  const u = await PortalUser.findById(req.portalUser._id);
  if (!u || !u.passwordHash || !(await bcrypt.compare(current, u.passwordHash))) {
    return res.status(400).json({ error: "Current password is incorrect" });
  }
  u.passwordHash = await bcrypt.hash(next, 10);
  await u.save();
  await logPortalAction(req, "auth.password", "user", u._id, {});
  res.json({ ok: true });
}

// ---------------------------------------------------------------- meta

function assessmentTypes(req, res) {
  res.json(LIVE_ASSESSMENT_TYPES);
}

async function territoriesTree(req, res) {
  const scope = await getScope(req, res);
  if (!scope) return;
  const onlyMr = scope.user.role === "mr" ? scope.user.mobile : null;
  const roots = await listHqNodes(scope.company.slug, onlyMr);
  res.json({ levels: ["region", "hq"], roots });
}

async function territoriesChildren(req, res) {
  const scope = await getScope(req, res);
  if (!scope) return;
  const onlyMr = scope.user.role === "mr" ? scope.user.mobile : null;
  const roots = await listHqNodes(scope.company.slug, onlyMr);
  const strip = ({ children, ...rest }) => rest;
  let node = null;
  let parent = null;
  for (const r of roots) {
    if (r.id === scope.territoryId) node = r;
    for (const h of r.children) if (h.id === scope.territoryId) { node = h; parent = r; }
  }
  const children = node ? (node.children || []).map(strip) : roots.map(strip);
  const breadcrumb = node ? [...(parent ? [{ id: parent.id, level: parent.level, name: parent.name }] : []), { id: node.id, level: node.level, name: node.name }] : [];
  res.json({
    node: node ? strip(node) : null,
    children,
    breadcrumb,
    levels: ["region", "hq"],
    can_go_root: true,
    is_leaf: node ? node.level === "hq" : false,
  });
}

async function mrs(req, res) {
  const scope = await getScope(req, res);
  if (!scope) return;
  const tenant = await resolveTenantBySlug(scope.company.slug);
  const { MrModel } = getModels(tenant);
  const search = String(req.query.search || "").trim().toLowerCase();
  let docs;
  if (scope.user.role === "mr") {
    const me = await findMrForUser(scope.user, tenant);
    docs = me ? [me] : [];
  } else {
    docs = await MrModel.find({}).lean();
  }
  let cityFilter = null;
  if (scope.territoryId) cityFilter = await hqCityById(scope.company.slug, scope.territoryId);
  const rows = [];
  for (const mr of docs) {
    if (!mrInTerritory(mr, cityFilter)) continue;
    if (
      search &&
      !(String(mr.MrName || "").toLowerCase().includes(search) || String(mr.MrId || "").toLowerCase().includes(search))
    ) {
      continue;
    }
    rows.push({ id: String(mr._id), name: mr.MrName || mr.PhoneNo || "MR", emp_code: mr.MrId || null, hq: mrHq(mr) });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  res.json(rows.slice(0, 100));
}

// Usage here is limit/action only; used=0 until a cheap month count exists (avoids the full data load that caused the 504).
function usageFromSettings(st) {
  const q = quotaFromCount(0, st.monthlyAssessmentLimit);
  return { ...q, action: st.limitAction, grace_percent: st.gracePercent, overage_rate: st.overageRate };
}

async function companyWithSettings(c) {
  const st = await getPortalSettings(c.slug, c.name);
  return { ...companyShape(c, st), usage: usageFromSettings(st) };
}

async function listCompanies(req, res) {
  const all = await listPortalCompanies();
  res.json(await Promise.all(visibleCompanies(req.portalUser, all).map(companyWithSettings)));
}

async function getCompanyOr404(req, res) {
  const company = await portalCompanyById(req.params.id);
  if (!company) return res.status(404).json({ error: "Company not found" }) && null;
  const all = await listPortalCompanies();
  if (!visibleCompanies(req.portalUser, all).some((c) => c.id === company.id)) return res.status(403).json({ error: "Forbidden" }) && null;
  return company;
}

async function getCompany(req, res) {
  const company = await getCompanyOr404(req, res);
  if (!company) return;
  const st = await getPortalSettings(company.slug, company.name);
  const admins = await PortalUser.find({ companySlug: company.slug, role: "company_admin", status: "active" }).select("name email").lean();
  res.json({
    company: companyShape(company, st),
    settings: settingsShape(company, st),
    usage: usageFromSettings(st),
    assessment_types: LIVE_ASSESSMENT_TYPES,
    admins: admins.map((a) => ({ id: String(a._id), name: a.name, email: a.email })),
  });
}

async function updateCompany(req, res) {
  if (req.portalUser.role !== "super_admin") return res.status(403).json({ error: "Forbidden" });
  const company = await getCompanyOr404(req, res);
  if (!company) return;
  const b = req.body || {};
  const set = {};
  const map = { name: "name", brand_color: "brandColor", accent_color: "accentColor", status: "status", contract_start: "contractStart", contract_end: "contractEnd" };
  for (const [k, f] of Object.entries(map)) if (b[k] !== undefined) set[f] = b[k] === "" ? null : b[k];
  if (b.logo_url !== undefined) set.logoUrl = b.logo_url || null;
  if (set.status && !["active", "paused", "inactive"].includes(set.status)) return res.status(400).json({ error: "Invalid status" });
  await getPortalSettings(company.slug, company.name);
  await PortalCompanySettings.updateOne({ companySlug: company.slug }, { $set: set });
  await logPortalAction(req, "company.update", "company", company.id, { fields: Object.keys(set) });
  res.json({ ok: true });
}

async function updateCompanySettings(req, res) {
  if (req.portalUser.role !== "super_admin") return res.status(403).json({ error: "Forbidden" });
  const company = await getCompanyOr404(req, res);
  if (!company) return;
  const b = req.body || {};
  const set = {};
  const num = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? undefined : Number(v));
  const map = { monthly_assessment_limit: "monthlyAssessmentLimit", grace_percent: "gracePercent", overage_rate: "overageRate", report_validity_days: "reportValidityDays", data_retention_days: "dataRetentionDays" };
  for (const [k, f] of Object.entries(map)) { const n = num(b[k]); if (n !== undefined) set[f] = n; }
  if (b.limit_action !== undefined) {
    if (!["block", "grace", "overage", "notify"].includes(b.limit_action)) return res.status(400).json({ error: "Invalid limit action" });
    set.limitAction = b.limit_action;
  }
  if (Array.isArray(b.alert_thresholds)) set.alertThresholds = b.alert_thresholds.map(Number).filter((n) => n > 0);
  if (Array.isArray(b.enabled_assessments)) set.enabledAssessments = b.enabled_assessments.filter((c) => LIVE_ASSESSMENT_TYPES.some((t) => t.code === c));
  if (Array.isArray(b.hierarchy_levels)) set.hierarchyLevels = b.hierarchy_levels.length ? b.hierarchy_levels : ["hq"];
  if (Array.isArray(b.consent_languages)) set.consentLanguages = b.consent_languages.length ? b.consent_languages : ["English"];
  for (const [k, f] of Object.entries({ alert_emails: "alertEmails", alert_whatsapp: "alertWhatsapp", consent_text: "consentText", consent_version: "consentVersion", wa_display_number: "waDisplayNumber", wa_phone_number_id: "waPhoneNumberId" })) if (b[k] !== undefined) set[f] = String(b[k] ?? "");
  for (const [k, f] of Object.entries({ rollover_enabled: "rolloverEnabled", zone_allocation_enabled: "zoneAllocationEnabled", mask_doctor_mobile: "maskDoctorMobile" })) if (b[k] !== undefined) set[f] = !!b[k];
  if (b.features && typeof b.features === "object") set.features = Object.fromEntries(FEATURE_KEYS.map((k) => [k, !!b.features[k]]));
  await getPortalSettings(company.slug, company.name);
  await PortalCompanySettings.updateOne({ companySlug: company.slug }, { $set: set });
  await logPortalAction(req, "company.settings", "company", company.id, { fields: Object.keys(set) });
  res.json({ ok: true });
}

async function createCompanyNotReady(req, res) {
  res.status(501).json({ error: "Creating a company needs WhatsApp number + database onboarding — not enabled yet" });
}

// Empty-safe report-schedule stubs (chunk 4) so the settings page renders.
const SCHED_LEVELS = ["mr", "manager", "company_admin"].map((key) => ({ key, label: { mr: "Medical reps", manager: "Managers", company_admin: "Company admins" }[key], enabled: false, frequency: "weekly", weekday: 1, month_day: 1, send_time: "09:00", recipients: { users: 0, with_email: 0 } }));
async function reportSchedule(req, res) {
  res.json({ schedule: { enabled: false, link_valid_days: 7 }, levels: SCHED_LEVELS, exceptions: [], mail_mode: "log", mail_from: null });
}
const reportScheduleDeliveries = (req, res) => res.json({ rows: [], total: 0, page: 1, size: 15 });
const reportScheduleNotReady = (req, res) => res.status(501).json({ error: "Scheduled reports are not enabled yet" });

async function companyBrand(req, res) {
  const company = await portalCompanyById(req.params.id);
  if (!company) return res.status(404).json({ error: "Company not found" });
  const all = await listPortalCompanies();
  if (req.portalUser.role !== "super_admin" && !visibleCompanies(req.portalUser, all).some((c) => c.id === company.id)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.json({ id: company.id, name: company.name, brand_color: company.brand_color, accent_color: company.accent_color, logo_url: null });
}

// ---------------------------------------------------------------- dashboard + live (chunk 2a)

// Scope + tenant models + territory city + MR filter for a data handler.
// MR-role users are forced to their own Mr document.
async function getDataScope(req, res) {
  const scope = await getScope(req, res);
  if (!scope) return null;
  const tenant = await resolveTenantBySlug(scope.company.slug);
  const models = getModels(tenant);
  let territoryCity = null;
  if (scope.territoryId) territoryCity = await hqCityById(scope.company.slug, scope.territoryId);
  let mrId = req.query.mr_id ? String(req.query.mr_id) : null;
  if (scope.user.role === "mr") {
    const me = await findMrForUser(scope.user, tenant);
    mrId = me ? String(me._id) : "__none__";
  }
  return { ...scope, tenant, models, territoryCity, mrId };
}

function portalRange(req) {
  const today = istToday();
  let to = String(req.query.to || today);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) to = today;
  let from = String(req.query.from || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) from = addDaysStr(to, -29);
  const fromMs = istDayStartMs(from);
  const toMs = istDayStartMs(to) + DAY_MS;
  const days = Math.max(1, Math.round((toMs - fromMs) / DAY_MS));
  return { from, to, days, fromMs, toMs, prevFromMs: fromMs - days * DAY_MS, prevToMs: fromMs };
}

async function loadScopedData(ds, extra) {
  return loadPortalData(ds.models, {
    companySlug: ds.company.slug,
    territoryCity: ds.territoryCity,
    mrId: ds.mrId,
    ...(extra || {}),
  });
}

// Monthly quota is company-wide, so a scoped view needs one unscoped load.
async function quotaForScope(ds, data) {
  let all = data.assessments;
  if (ds.territoryCity || ds.mrId) {
    const unscoped = await loadPortalData(ds.models, { companySlug: ds.company.slug, msgToMs: 1 });
    all = unscoped.assessments;
  }
  return quotaFor(data, all);
}

function rowMetrics(aList, cList, mList, perMrBase) {
  const counts = emptyCounts();
  for (const x of aList) counts[x.bucket] = (counts[x.bucket] || 0) + 1;
  counts.at_risk = counts.low + counts.moderate + counts.high;
  const completed = aList.length;
  const sent = mList.filter((m) => m.userType === "Admin");
  const failed = mList.filter((m) => m.status === "failed");
  return {
    consents_approved: cList.filter((c) => c.status === "approved").length,
    started: completed,
    completed,
    completion_rate: completed ? 100 : 0,
    ...(perMrBase ? { per_mr: +(completed / perMrBase).toFixed(1) } : {}),
    normal_risk: counts.normal,
    low_risk: counts.low,
    moderate_risk: counts.moderate,
    high_risk: counts.high,
    at_risk: counts.at_risk,
    at_risk_rate: completed ? (counts.at_risk / completed) * 100 : 0,
    blocked: 0,
    qr_scans: 0,
    msg_sent: sent.length,
    msg_received: mList.length - sent.length,
    failure_rate: sent.length ? (failed.length / sent.length) * 100 : 0,
  };
}

async function dashboard(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  const range = portalRange(req);
  const msgFromMs = Math.min(range.prevFromMs, Date.now() - 7 * DAY_MS);
  const data = await loadScopedData(ds, { msgFromMs, msgToMs: range.toMs });
  const inWin = (ts) => ts != null && ts >= range.fromMs && ts < range.toMs;
  const aWin = data.assessments.filter((x) => inWin(x.ts));
  const mWin = data.messages.filter((m) => inWin(m.ts));
  const cur = kpisFor(data, range.fromMs, range.toMs);
  const prev = kpisFor(data, range.prevFromMs, range.prevToMs);
  const totals = totalsFor(data);
  const quota = await quotaForScope(ds, data);

  // daily trend
  const dates = [];
  for (let d = range.from; d <= range.to; d = addDaysStr(d, 1)) dates.push(d);
  const trend = dates.map((date) => {
    const a = aWin.filter((x) => x.date === date);
    const counts = emptyCounts();
    for (const x of a) counts[x.bucket] = (counts[x.bucket] || 0) + 1;
    counts.at_risk = counts.low + counts.moderate + counts.high;
    const m = mWin.filter((x) => x.date === date);
    return {
      date,
      started: a.length,
      completed: a.length,
      normal_risk: counts.normal,
      low_risk: counts.low,
      moderate_risk: counts.moderate,
      high_risk: counts.high,
      at_risk: counts.at_risk,
      consents_approved: data.consents.filter((c) => c.status === "approved" && c.responded_at && istParts(c.responded_at).date === date).length,
      msg_sent: m.filter((x) => x.userType === "Admin").length,
      msg_received: m.filter((x) => x.userType !== "Admin").length,
      msg_failed: m.filter((x) => x.status === "failed").length,
      link_views: 0,
      qr_scans: 0,
    };
  });

  // assessment mix
  const byTypeMap = new Map();
  for (const x of aWin) {
    if (!byTypeMap.has(x.code)) {
      byTypeMap.set(x.code, { code: x.code, name: x.typeName, color: x.color, total: 0, normal: 0, low: 0, moderate: 0, high: 0, at_risk: 0 });
    }
    const t = byTypeMap.get(x.code);
    t.total += 1;
    t[x.bucket] += 1;
    if (x.bucket !== "normal") t.at_risk += 1;
  }
  const byType = [...byTypeMap.values()].sort((a, b) => b.total - a.total);

  // age / gender from formData when present
  const ageOrder = ["<30", "30–39", "40–49", "50–59", "60+"];
  const ageMap = new Map();
  const genderMap = new Map();
  for (const x of aWin) {
    const f = x.formData || {};
    const age = Number(f.age ?? f.patientAge ?? f.patient_age);
    if (!isNaN(age)) {
      const band = age < 30 ? "<30" : age < 40 ? "30–39" : age < 50 ? "40–49" : age < 60 ? "50–59" : "60+";
      const b = ageMap.get(band) || { band, total: 0, high: 0, at_risk: 0 };
      b.total += 1;
      if (x.bucket === "high") b.high += 1;
      if (x.bucket !== "normal") b.at_risk += 1;
      ageMap.set(band, b);
    }
    const gRaw = String(f.gender ?? f.patientGender ?? f.sex ?? "").toLowerCase();
    if (gRaw) {
      const g = gRaw.startsWith("f") ? "F" : gRaw.startsWith("m") ? "M" : "O";
      const row = genderMap.get(g) || { g, total: 0 };
      row.total += 1;
      genderMap.set(g, row);
    }
  }
  const ageBands = ageOrder.filter((b) => ageMap.has(b)).map((b) => ageMap.get(b));
  const gender = [...genderMap.values()];

  // geography: city as "state" (Wazzup stores city only; the map tiles will
  // not light up, the table still works)
  const stateMap = new Map();
  for (const x of aWin) {
    const s = stateMap.get(x.hq || "Unknown") || { state: x.hq || "Unknown", completed: 0, high_risk: 0, at_risk: 0 };
    s.completed += 1;
    if (x.bucket === "high") s.high_risk += 1;
    if (x.bucket !== "normal") s.at_risk += 1;
    stateMap.set(s.state, s);
  }
  const byState = [...stateMap.values()].sort((a, b) => b.completed - a.completed);

  // weekday x hour
  const hourMap = new Map();
  for (const x of aWin) {
    if (x.wd == null || x.hour == null) continue;
    const k = `${x.wd}|${x.hour}`;
    hourMap.set(k, (hourMap.get(k) || 0) + 1);
  }
  const hourly = [...hourMap.entries()].map(([k, total]) => {
    const [wd, h] = k.split("|").map(Number);
    return { wd, h, total };
  });

  // breakdown rows: territory (HQ) -> mr -> doctor
  let kind;
  let label;
  let rows = [];
  if (ds.mrId) {
    kind = "doctor";
    label = "Doctor";
    const docs = data.doctors.filter((d) => d.mrId === ds.mrId);
    rows = docs.map((d) => ({
      id: d.phone || d.code || d.name,
      name: d.name,
      sub: d.speciality,
      ...rowMetrics(
        aWin.filter((x) => x.doctorPhone === d.phone),
        data.consents.filter((c) => c.doctorPhone === d.phone),
        mWin.filter((m) => m.from === d.phone)
      ),
    }));
  } else if (ds.territoryCity) {
    kind = "mr";
    label = "MR";
    rows = data.mrs.map((m) => {
      const docPhones = new Set(data.doctors.filter((d) => d.mrId === m.id).map((d) => d.phone));
      return {
        id: m.id,
        name: m.name,
        sub: m.emp_code,
        doctors: docPhones.size,
        ...rowMetrics(
          aWin.filter((x) => x.mrId === m.id),
          data.consents.filter((c) => c.mrId === m.id),
          mWin.filter((x) => x.from === m.phone || docPhones.has(x.from))
        ),
      };
    });
  } else {
    kind = "territory";
    label = "HQ";
    const cities = [...new Set(data.mrs.map((m) => m.hq).filter(Boolean))].sort();
    rows = cities.map((city) => {
      const cityMrs = data.mrs.filter((m) => m.hq === city);
      const cityPhones = new Set();
      for (const m of cityMrs) if (m.phone) cityPhones.add(m.phone);
      for (const d of data.doctors.filter((d) => d.hq === city)) if (d.phone) cityPhones.add(d.phone);
      const activeMrs = new Set(aWin.filter((x) => x.hq === city).map((x) => x.mrId)).size;
      return {
        id: `hq:${city.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`,
        name: city,
        sub: null,
        mrs: cityMrs.length,
        active_mrs: activeMrs,
        doctors: data.doctors.filter((d) => d.hq === city).length,
        ...rowMetrics(
          aWin.filter((x) => x.hq === city),
          data.consents.filter((c) => cityMrs.some((m) => m.id === c.mrId)),
          mWin.filter((x) => cityPhones.has(x.from)),
          cityMrs.length || 1
        ),
      };
    });
  }

  // heatmap: one value per breakdown row per day bucket
  const weekly = range.days > 31;
  const buckets = [];
  for (const d of dates) {
    const b = weekly ? addDaysStr(d, -istParts(istDayStartMs(d)).wd) : d;
    if (!buckets.includes(b)) buckets.push(b);
  }
  const heatmap = {
    buckets,
    weekly,
    rows: rows.map((r) => {
      const values = buckets.map(() => 0);
      const idOf = (x) => {
        if (kind === "territory") return x.hq;
        if (kind === "mr") return x.mrId;
        return x.doctorPhone;
      };
      for (const x of aWin) {
        if (idOf(x) !== (kind === "territory" ? r.name : r.id)) continue;
        const b = weekly ? addDaysStr(x.date, -x.wd) : x.date;
        const i = buckets.indexOf(b);
        if (i >= 0) values[i] += 1;
      }
      return { id: r.id, name: r.name, values };
    }),
  };

  // leaderboard + exceptions
  const weekAgoMs = Date.now() - 7 * DAY_MS;
  const threeDaysAgoMs = Date.now() - 3 * DAY_MS;
  const lb = data.mrs
    .map((m) => {
      const a = aWin.filter((x) => x.mrId === m.id);
      return {
        id: m.id,
        name: m.name,
        emp_code: m.emp_code,
        hq: m.hq,
        completed: a.length,
        doctors: new Set(a.map((x) => x.doctorPhone).filter(Boolean)).size,
        last_active_at: m.last_active_at,
      };
    })
    .sort((a, b) => b.completed - a.completed || a.name.localeCompare(b.name));
  const inactive = data.mrs
    .filter((m) => !m.last_active_at || new Date(m.last_active_at).getTime() < weekAgoMs)
    .sort((a, b) => String(a.last_active_at || "").localeCompare(String(b.last_active_at || "")))
    .map((m) => ({ id: m.id, name: m.name, emp_code: m.emp_code, hq: m.hq, last_active_at: m.last_active_at }));
  const pendingOld = data.consents
    .filter((c) => c.status === "pending" && c.requested_at && c.requested_at < threeDaysAgoMs)
    .sort((a, b) => (a.requested_at || 0) - (b.requested_at || 0));
  const failed7d = data.messages.filter((m) => m.status === "failed" && m.ts && m.ts >= weekAgoMs).length;
  const failedInRange = mWin.filter((m) => m.status === "failed").length;

  const funnel = {
    doctors: [
      { stage: "Doctors on list", value: totals.doctors },
      { stage: "Consent approved", value: totals.doctors_consented },
      { stage: "Active in period", value: cur.active_doctors },
    ],
    assessments: [
      { stage: "Assessments started", value: cur.started },
      { stage: "Reports generated", value: cur.completed },
      { stage: "Reports opened", value: cur.reports_viewed },
    ],
  };

  res.json({
    range: { from: range.from, to: range.to, days: range.days },
    scope: {
      company_id: ds.companyId,
      node: ds.territoryCity ? { id: ds.territoryId, level: ds.territoryCity.startsWith("region:") ? "region" : "hq", name: ds.territoryCity.replace(/^region:/, "") } : null,
      mr_id: ds.mrId && ds.mrId !== "__none__" ? ds.mrId : null,
    },
    levels: ["hq"],
    kpis: cur,
    previous: prev,
    totals,
    funnel,
    trend,
    by_type: byType,
    age_bands: ageBands,
    gender,
    by_state: byState,
    hourly,
    breakdown: { kind, label, level: kind === "territory" ? "hq" : kind, rows },
    heatmap,
    leaderboard: { top: lb.slice(0, 10), bottom: lb.length > 10 ? [...lb].reverse().slice(0, 10) : [], total: lb.length },
    exceptions: {
      inactive_mrs: { count: inactive.length, items: inactive.slice(0, 10) },
      pending_consents: {
        count: pendingOld.length,
        items: pendingOld.slice(0, 10).map((c) => ({
          id: c.id,
          doctor: c.doctor,
          mr: c.mrName,
          requested_at: c.requested_at ? new Date(c.requested_at).toISOString() : null,
        })),
      },
      failed_messages_7d: failed7d,
      fail_reasons: failedInRange ? [{ reason: "Delivery failed", n: failedInRange }] : [],
      unviewed_reports: 0,
    },
    quota,
    generated_at: istParts(Date.now()).stamp,
  });
}

// ---------------------------------------------------------------- live (chunk 2a)

async function liveStatus(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  const data = await loadScopedData(ds);
  const today = istToday();
  const fromMs = istDayStartMs(today);
  const toMs = fromMs + DAY_MS;
  const k = kpisFor(data, fromMs, toMs);
  const quota = await quotaForScope(ds, data);
  const cutoff = Date.now() - 30 * 60 * 1000;

  const phoneToMr = new Map(data.mrs.map((m) => [m.phone, m.id]));
  const active30 = new Set(data.inProgress.map((p) => p.mrId));
  for (const a of data.assessments) if (a.ts && a.ts >= cutoff) active30.add(a.mrId);
  for (const m of data.messages) {
    if (m.ts && m.ts >= cutoff && phoneToMr.has(m.from)) active30.add(phoneToMr.get(m.from));
  }
  for (const c of data.consents) {
    if (c.responded_at && c.responded_at >= cutoff && c.mrId) active30.add(c.mrId);
  }

  const hours = [];
  for (let h = 0; h < 24; h++) {
    hours.push({
      hour: h,
      today: data.assessments.filter((a) => a.date === today && a.hour === h).length,
      yesterday: data.assessments.filter((a) => a.date === addDaysStr(today, -1) && a.hour === h).length,
    });
  }

  const inbound = data.messages.filter((m) => m.userType !== "Admin" && m.ts);
  const lastInbound = inbound.length ? Math.max(...inbound.map((m) => m.ts)) : null;
  const allTs = [
    ...data.assessments.map((a) => a.ts),
    ...data.messages.map((m) => m.ts),
    ...data.consents.map((c) => c.responded_at || c.requested_at),
  ].filter((t) => t != null);
  const lastEvent = allTs.length ? Math.max(...allTs) : null;
  const failed30 = data.messages.filter((m) => m.status === "failed" && m.ts && m.ts >= cutoff).length;

  res.json({
    today: {
      completed: k.completed,
      at_risk: k.at_risk,
      high_risk: k.high_risk,
      in_progress: data.inProgress.length,
      active_mrs: k.active_mrs,
      consents_approved: k.consents_approved,
      consents_requested: k.consents_requested,
      qr_scans: 0,
      link_views: 0,
      msg_sent: k.msg_sent,
      msg_received: k.msg_received,
      msg_failed: k.msg_failed,
      blocked: 0,
    },
    active_mrs_30m: active30.size,
    health: {
      whatsapp_mode: ds.tenant.systemToken ? "live" : "demo",
      webhook_last_received: lastInbound ? new Date(lastInbound).toISOString() : null,
      last_event_at: lastEvent ? new Date(lastEvent).toISOString() : null,
      delivery_rate_today: k.delivery_rate,
      failed_last_30m: failed30,
    },
    quota,
    hours,
    in_progress: data.inProgress.map((p) => ({ mr: p.mr, type: p.type, started_at: p.started_at })),
    now: istParts(Date.now()).stamp,
  });
}

const drName = (n) => {
  const s = String(n || "Doctor");
  return /^dr\.?\s/i.test(s) ? s : `Dr. ${s}`;
};

async function liveFeed(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (req.query.format === "xlsx") {
    return res.status(501).json({ error: "Excel export for the live feed is not built yet" });
  }
  const data = await loadScopedData(ds);
  const today = istToday();
  const fromMs = istDayStartMs(today);
  const toMs = fromMs + DAY_MS;
  const inToday = (ts) => ts != null && ts >= fromMs && ts < toMs;
  const limit = Math.min(200, Number(req.query.limit) || 60);
  const typeFilter = req.query.type ? String(req.query.type).split(",").map((s) => s.trim()).filter(Boolean) : null;
  const events = [];
  for (const a of data.assessments) {
    if (!inToday(a.ts)) continue;
    events.push({
      id: `assessment_completed:${a.calculationId || a.ts}:${a.patientId || ""}`,
      type: "assessment_completed",
      title: `${a.typeName} report for ${a.patientId || "patient"} — ${a.bucket} risk · ${a.mrName}`,
      created_at: istParts(a.ts).stamp,
      _ts: a.ts,
    });
  }
  for (const d of data.doctors) {
    if (!d.submittedAt || !inToday(d.submittedAt)) continue;
    events.push({
      id: `doctor_added:${d.phone}:${d.submittedAt}`,
      type: "doctor_added",
      title: `${drName(d.name)} added by ${d.mrName}`,
      created_at: istParts(d.submittedAt).stamp,
      _ts: d.submittedAt,
    });
  }
  for (const c of data.consents) {
    if (inToday(c.requested_at)) {
      events.push({
        id: `consent_requested:${c.id}`,
        type: "consent_requested",
        title: `Consent requested from ${drName(c.doctor)} (${c.mrName})`,
        created_at: istParts(c.requested_at).stamp,
        _ts: c.requested_at,
      });
    }
    if (c.status === "approved" && inToday(c.responded_at)) {
      events.push({
        id: `consent_approved:${c.id}`,
        type: "consent_approved",
        title: `${drName(c.doctor)} gave consent (${c.mrName})`,
        created_at: istParts(c.responded_at).stamp,
        _ts: c.responded_at,
      });
    }
    if (c.status === "declined" && inToday(c.responded_at)) {
      events.push({
        id: `consent_declined:${c.id}`,
        type: "consent_declined",
        title: `${drName(c.doctor)} declined consent (${c.mrName})`,
        created_at: istParts(c.responded_at).stamp,
        _ts: c.responded_at,
      });
    }
  }
  for (const m of data.messages) {
    if (m.status === "failed" && inToday(m.ts)) {
      events.push({
        id: `message_failed:${m.id || m.ts}`,
        type: "message_failed",
        title: `Message to ${m.from} failed`,
        created_at: istParts(m.ts).stamp,
        _ts: m.ts,
      });
    }
  }
  let out = events.sort((a, b) => b._ts - a._ts);
  if (typeFilter) out = out.filter((e) => typeFilter.includes(e.type));
  res.json(out.slice(0, limit).map(({ _ts, ...rest }) => rest));
}

// SSE: heartbeat only for now. The webhook runs in-process but no event bus
// pushes activity yet, so the feed loads on mount and the badge shows Live
// while this stream stays open.
function liveStream(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(": ok\n\n");
  const timer = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch (e) {
      clearInterval(timer);
    }
  }, 25000);
  req.on("close", () => clearInterval(timer));
}

// ---------------------------------------------------------------- risk cut-offs + alerts (chunk 2a stubs)

function riskCutoffs(req, res) {
  res.json({
    any_provisional: true,
    types: LIVE_ASSESSMENT_TYPES.map((t) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      color: t.color,
      config: {
        provisional: true,
        approved_by: null,
        approved_on: null,
        measures: [
          {
            name: "Risk score",
            unit: "",
            direction: "higher_worse",
            bands: (RISK_CUTOFFS[t.code] || []).map((b) => ({
              category: b.category,
              from: b.from == null ? "" : b.from,
              to: b.to == null ? "" : b.to,
            })),
          },
        ],
        advice: {},
      },
      counts: {},
    })),
  });
}

function riskCutoffNotReady(req, res) {
  return res.status(501).json({ error: "Cut-off editing is not wired yet — the medical team has not approved ranges" });
}

function usageAlerts(req, res) {
  res.json([]);
}

function usageAlertAck(req, res) {
  res.json({ ok: true });
}

// ---------------------------------------------------------------- consents / doctors / reports (chunk 2b)

function pageOf(req, defSize) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const size = Math.min(200, Math.max(1, Number(req.query.size) || defSize));
  return { page, size, offset: (page - 1) * size };
}

function isoOrNull(ts) {
  return ts ? new Date(ts).toISOString() : null;
}

// Phone -> contact info (MR / doctor) for the message centre and lookups.
function contactMaps(data) {
  const byPhone = new Map();
  for (const m of data.mrs) {
    if (!m.phone) continue;
    byPhone.set(m.phone, { type: "mr", name: m.name, emp_code: m.emp_code, hq: m.hq, mrId: m.id, last_active_at: m.last_active_at });
  }
  const consentByPhone = new Map();
  for (const c of data.consents) {
    const cur = consentByPhone.get(c.doctorPhone);
    if (!cur || (c.requested_at || 0) > (cur.requested_at || 0)) consentByPhone.set(c.doctorPhone, c);
  }
  for (const d of data.doctors) {
    if (!d.phone) continue;
    const c = consentByPhone.get(d.phone);
    byPhone.set(d.phone, {
      type: "doctor",
      name: d.name,
      speciality: d.speciality,
      city: d.city,
      mr: d.mrName,
      mrId: d.mrId,
      consent_status: c ? c.status : null,
    });
  }
  return { byPhone, consentByPhone };
}

function consentRow(c, data) {
  const doc =
    data.doctors.find((d) => d.phone === c.doctorPhone && d.mrId === c.mrId) ||
    data.doctors.find((d) => d.phone === c.doctorPhone) ||
    null;
  const mr = c.mrId ? data.mrs.find((m) => m.id === c.mrId) : null;
  return {
    id: c.id,
    status: c.status,
    consent_version: "1",
    language: "English",
    channel: "whatsapp",
    requested_at: isoOrNull(c.requested_at),
    responded_at: isoOrNull(c.responded_at),
    response_minutes: c.requested_at && c.responded_at ? Math.round((c.responded_at - c.requested_at) / 60000) : null,
    doctor_id: doc ? `${doc.mrId}:${doc.phone}` : null,
    doctor: c.doctor,
    reg_no: null,
    speciality: doc ? doc.speciality : null,
    doctor_mobile: c.doctorPhone,
    city: doc ? doc.city : null,
    mr: c.mrName,
    mr_code: mr ? mr.emp_code : null,
    hq: doc ? doc.city : null,
  };
}

async function listConsents(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (req.query.format === "xlsx") return res.status(501).json({ error: "Excel export is not built yet" });
  const range = portalRange(req);
  const data = await loadScopedData(ds);
  let rows = data.consents.map((c) => consentRow(c, data));
  rows = rows.filter((r) => {
    const ts = r.requested_at ? Date.parse(r.requested_at) : null;
    return ts == null || (ts >= range.fromMs && ts < range.toMs);
  });
  if (req.query.search) {
    const q = String(req.query.search).toLowerCase();
    rows = rows.filter((r) => [r.doctor, r.doctor_mobile, r.mr, r.mr_code].some((v) => String(v || "").toLowerCase().includes(q)));
  }
  // summary over the status-unfiltered set
  const agg = {};
  for (const r of rows) {
    const a = (agg[r.status] ||= { status: r.status, n: 0, mins: 0, k: 0 });
    a.n += 1;
    if (r.response_minutes != null) {
      a.mins += r.response_minutes;
      a.k += 1;
    }
  }
  const summary = Object.values(agg).map((a) => ({ status: a.status, n: a.n, avg_min: a.k ? Math.round(a.mins / a.k) : null }));
  if (req.query.status) {
    const st = String(req.query.status).split(",");
    rows = rows.filter((r) => st.includes(r.status));
  }
  rows.sort((a, b) => String(b.requested_at || "").localeCompare(String(a.requested_at || "")));
  const { page, size, offset } = pageOf(req, 25);
  const consentText =
    (data.consents.find((c) => c.consentMessage) || {}).consentMessage ||
    "Consent is requested on WhatsApp when a doctor is added. The doctor replies to approve or decline.";
  res.json({
    rows: rows.slice(offset, offset + size),
    total: rows.length,
    page,
    size,
    summary,
    consent_text: consentText,
    consent_version: "1",
    languages: ["English"],
  });
}

function consentNotReady(req, res) {
  return res.status(501).json({ error: "Re-sending a consent request from the portal is not wired yet — use the live WhatsApp flow for now" });
}

// Revoke is DB-only (no WhatsApp send): consent -> revoked + the doctor's
// entry under that MR goes inactive, so assessments stop.
async function revokeConsent(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (!["super_admin", "company_admin"].includes(ds.user.role)) {
    return res.status(403).json({ error: "Only admins can revoke consent" });
  }
  const { DoctorConsent, MrModel } = ds.models;
  const c = await DoctorConsent.findById(req.params.id);
  if (!c) return res.status(404).json({ error: "Consent not found" });
  if (c.consentStatus === "revoked") return res.json({ ok: true });
  c.consentStatus = "revoked";
  c.isActive = false;
  await c.save();
  const mr = await MrModel.findOne({ PhoneNo: c.mrPhoneNumber });
  if (mr) {
    const d = (mr.DoctorDetails || []).find((x) => String(x.doctorPhoneNo || "") === String(c.phoneNumber || ""));
    if (d && d.active) {
      d.active = false;
      await mr.save();
    }
  }
  await logPortalAction(req, "consent.revoke", "consent", c._id, { doctor: c.doctorName });
  res.json({ ok: true });
}

async function listDoctors(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (req.query.format === "xlsx") return res.status(501).json({ error: "Excel export is not built yet" });
  const data = await loadScopedData(ds);
  const statsByKey = new Map();
  for (const a of data.assessments) {
    const k = `${a.mrId}:${a.doctorPhone}`;
    const s = statsByKey.get(k) || { n: 0, last: null };
    s.n += 1;
    if (a.ts && (!s.last || a.ts > s.last)) s.last = a.ts;
    statsByKey.set(k, s);
  }
  let rows = data.doctors.map((d) => {
    const c = data.consents
      .filter((x) => x.doctorPhone === d.phone && x.mrId === d.mrId)
      .sort((x, y) => (y.requested_at || 0) - (x.requested_at || 0))[0] || null;
    const st = statsByKey.get(`${d.mrId}:${d.phone}`) || { n: 0, last: null };
    const mr = data.mrs.find((m) => m.id === d.mrId);
    return {
      id: `${d.mrId}:${d.phone}`,
      name: d.name,
      reg_no: null,
      speciality: d.speciality,
      mobile: d.phone,
      city: d.city,
      created_at: d.submittedAt ? new Date(d.submittedAt).toISOString() : null,
      source: "mr_whatsapp",
      source_label: "MR on WhatsApp",
      added_by_name: d.mrName,
      mr: d.mrName,
      mr_code: mr ? mr.emp_code : null,
      hq: d.city,
      consent_status: c ? c.status : null,
      assessments: st.n,
      last_assessment_at: st.last ? new Date(st.last).toISOString() : null,
    };
  });
  const last30 = Date.now() - 30 * DAY_MS;
  const bySource = [
    {
      source: "mr_whatsapp",
      n: data.doctors.length,
      last30: data.doctors.filter((d) => d.submittedAt && d.submittedAt >= last30).length,
    },
  ];
  if (req.query.search) {
    const q = String(req.query.search).toLowerCase();
    rows = rows.filter((r) => [r.name, r.reg_no, r.city, r.mr, r.mobile].some((v) => String(v || "").toLowerCase().includes(q)));
  }
  if (req.query.speciality) rows = rows.filter((r) => r.speciality === req.query.speciality);
  if (req.query.source) {
    const ss = String(req.query.source).split(",");
    rows = rows.filter((r) => ss.includes(r.source));
  }
  if (req.query.consent) {
    const v = req.query.consent;
    rows = rows.filter((r) => (v === "none" ? !r.consent_status : r.consent_status === v));
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const specialities = [...new Set(data.doctors.map((d) => d.speciality).filter(Boolean))].sort();
  const { page, size, offset } = pageOf(req, 25);
  res.json({ rows: rows.slice(offset, offset + size), total: rows.length, page, size, specialities, by_source: bySource });
}

function doctorNotReady(req, res) {
  return res.status(501).json({ error: "Adding doctors and sending consent from the portal is not wired yet — use the live WhatsApp flow for now" });
}

// ---------------------------------------------------------------- reports (chunk 2b)

function reportIdFor(a) {
  if (a.calculationId) return `calc:${a.calculationId}`;
  return `local-${a.mrId}-${a.doctorPhone}-${a.ts || 0}`;
}

function findReport(data, id) {
  const s = String(id || "");
  if (s.startsWith("calc:")) {
    return data.assessments.find((a) => a.calculationId && `calc:${a.calculationId}` === s) || null;
  }
  if (s.startsWith("local-")) {
    const [, mrId, phone, ts] = s.split("-");
    return data.assessments.find((a) => a.mrId === mrId && a.doctorPhone === phone && String(a.ts || 0) === ts) || null;
  }
  return null;
}

function reportRow(a, data) {
  const f = a.formData || {};
  const age = Number(f.age ?? f.patientAge ?? f.patient_age);
  const gRaw = String(f.gender ?? f.patientGender ?? f.sex ?? "").toLowerCase();
  const doc = data.doctors.find((d) => d.mrId === a.mrId && d.phone === a.doctorPhone) || null;
  const mr = data.mrs.find((m) => m.id === a.mrId) || null;
  return {
    id: reportIdFor(a),
    patient_ref: a.patientId || a.patientPhoneNo || "—",
    patient_age: isNaN(age) ? null : age,
    patient_gender: gRaw ? (gRaw.startsWith("f") ? "F" : gRaw.startsWith("m") ? "M" : "O") : null,
    type_code: a.code,
    type: a.typeName,
    type_color: a.color,
    score: a.riskScore,
    risk_level: a.bucket,
    status: "completed",
    is_overage: false,
    started_at: a.ts ? new Date(a.ts).toISOString() : null,
    completed_at: a.ts ? new Date(a.ts).toISOString() : null,
    doctor: a.doctorName,
    speciality: doc ? doc.speciality : null,
    mr: a.mrName,
    mr_code: mr ? mr.emp_code : null,
    hq: a.hq,
    report_id: a.calculationId || reportIdFor(a),
    token: null,
    link_views: 0,
    qr_scans: 0,
    first_viewed_at: null,
    expires_at: null,
    report_url: a.pdfUrl || null,
  };
}

async function listReports(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (req.query.format === "xlsx") return res.status(501).json({ error: "Excel export is not built yet" });
  const range = portalRange(req);
  const data = await loadScopedData(ds);
  let list = data.assessments.filter((a) => a.ts != null && a.ts >= range.fromMs && a.ts < range.toMs);
  if (req.query.type) {
    const ts = String(req.query.type).split(",").map((s) => s.trim().toUpperCase());
    list = list.filter((a) => ts.includes(a.code));
  }
  if (req.query.risk) {
    const r = req.query.risk;
    list = list.filter((a) => (r === "at_risk" ? a.bucket !== "normal" : a.bucket === r));
  }
  if (req.query.status) {
    const ss = String(req.query.status).split(",");
    list = list.filter(() => ss.includes("completed"));
  }
  if (req.query.viewed === "yes") list = [];
  if (req.query.search) {
    const q = String(req.query.search).toLowerCase();
    list = list.filter((a) => [a.patientId, a.patientPhoneNo, a.doctorName, a.mrName].some((v) => String(v || "").toLowerCase().includes(q)));
  }
  list.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const sum = { completed: list.length, normal: 0, low: 0, moderate: 0, high: 0, at_risk: 0, viewed: 0, qr_scans: 0, link_views: 0, scanned_reports: 0 };
  for (const a of list) {
    sum[a.bucket] += 1;
    if (a.bucket !== "normal") sum.at_risk += 1;
  }
  const { page, size, offset } = pageOf(req, 25);
  res.json({
    rows: list.slice(offset, offset + size).map((a) => reportRow(a, data)),
    total: list.length,
    page,
    size,
    summary: sum,
  });
}

function answersFor(a) {
  const f = a.formData || {};
  return Object.entries(f).map(([key, value]) => {
    const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    return { key, label: key.replace(/_/g, " "), answer: text.length > 200 ? text.slice(0, 200) + "…" : text };
  });
}

async function getReport(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  const data = await loadScopedData(ds);
  const a = findReport(data, req.params.id);
  if (!a) return res.status(404).json({ error: "Report not found" });
  const row = reportRow(a, data);
  let qrDataUrl = null;
  if (a.pdfUrl) {
    try {
      const QRCode = require("qrcode");
      qrDataUrl = await QRCode.toDataURL(a.pdfUrl, { margin: 1, width: 360, color: { dark: "#011549" } });
    } catch (e) {
      qrDataUrl = null;
    }
  }
  res.json({
    ...row,
    answers: answersFor(a),
    advice: null,
    report_url: a.pdfUrl || null,
    qr_url: a.pdfUrl || null,
    qr_data_url: qrDataUrl,
    views: [],
    messages: [],
  });
}

async function reportQrPng(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  const data = await loadScopedData(ds);
  const a = findReport(data, req.params.id);
  if (!a || !a.pdfUrl) return res.status(404).json({ error: "No report for this assessment" });
  try {
    const QRCode = require("qrcode");
    const buf = await QRCode.toBuffer(a.pdfUrl, { margin: 2, width: 800, color: { dark: "#011549" } });
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Disposition", `attachment; filename="WazzupPAP_QR_${a.patientId || "report"}.png"`);
    res.send(buf);
  } catch (e) {
    res.status(501).json({ error: "QR generation is not available on this server" });
  }
}

// QR analytics: no scan tracking exists in Wazzup, so scans are all zero.
// Reports count is real; this keeps the QR page from erroring.
// Public hook called by the risk-assessment server when a QR/PDF link is downloaded.
async function qrHook(req, res) {
  const secret = process.env.QR_HOOK_SECRET;
  if (!secret || req.get("x-qr-secret") !== secret) return res.status(401).json({ error: "Unauthorized" });
  const b = req.body || {};
  const id = String(b.id || "").trim();
  if (!id) return res.status(400).json({ error: "id is required" });
  await PortalQrEvent.create({
    assessment: String(b.assessment || "").toUpperCase(),
    calculationId: id,
    participantId: String(b.participant_id || ""),
    mrPhone: String(b.phone_number || ""),
    source: "qr",
    at: new Date(),
    ip: String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim(),
    ua: String(req.get("user-agent") || "").slice(0, 200),
  });
  res.json({ ok: true });
}

async function qrSummary(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  const range = portalRange(req);
  const data = await loadScopedData(ds, { msgToMs: 1 });
  const byCalc = new Map();
  for (const a of data.assessments) if (a.calculationId) byCalc.set(String(a.calculationId), a);
  const inRange = data.assessments.filter((a) => a.pdfUrl && a.ts != null && a.ts >= range.fromMs && a.ts < range.toMs);
  const events = (await PortalQrEvent.find({ at: { $gte: new Date(range.fromMs), $lt: new Date(range.toMs) } }).sort({ at: -1 }).lean()).filter((e) => byCalc.has(e.calculationId));

  const scannedIds = new Set(events.map((e) => e.calculationId));
  const firstAt = new Map();
  for (const e of events) {
    const t = new Date(e.at).getTime();
    if (!firstAt.has(e.calculationId) || t < firstAt.get(e.calculationId)) firstAt.set(e.calculationId, t);
  }
  const gaps = [];
  for (const [id, t] of firstAt) {
    const a = byCalc.get(id);
    if (a && a.ts && t >= a.ts) gaps.push((t - a.ts) / 60000);
  }
  const avgFirst = gaps.length ? Math.round(gaps.reduce((x, y) => x + y, 0) / gaps.length) : 0;

  const daily = [];
  const perDay = new Map();
  for (const e of events) {
    const d = istParts(new Date(e.at).getTime()).date;
    perDay.set(d, (perDay.get(d) || 0) + 1);
  }
  for (let d = range.from; d <= range.to; d = addDaysStr(d, 1)) daily.push({ date: d, qr: perDay.get(d) || 0, link: 0 });

  const hqMap = new Map();
  for (const e of events) {
    const hq = byCalc.get(e.calculationId).hq || "Unassigned";
    hqMap.set(hq, (hqMap.get(hq) || 0) + 1);
  }
  const typeMap = new Map();
  for (const a of inRange) {
    const t = typeMap.get(a.code) || { type: a.typeName, reports: 0, scanned: 0 };
    t.reports += 1;
    if (a.calculationId && scannedIds.has(String(a.calculationId))) t.scanned += 1;
    typeMap.set(a.code, t);
  }

  res.json({
    totals: { reports: inRange.length, scanned: scannedIds.size, opened: 0, scans: events.length, views: 0, avg_first_view_min: avgFirst },
    daily,
    by_hq: [...hqMap.entries()].map(([hq, scans]) => ({ hq, scans })).sort((a, b) => b.scans - a.scans).slice(0, 15),
    by_type: [...typeMap.values()],
    recent: events.slice(0, 20).map((e) => {
      const a = byCalc.get(e.calculationId);
      return { viewed_at: new Date(e.at).toISOString(), source: "qr", patient_ref: a.patientId || e.participantId || null, type: a.typeName, hq: a.hq || null };
    }),
  });
}

// ---------------------------------------------------------------- messages + usage (chunk 2c)

function templateNameOf(body) {
  const m = String(body || "").match(/^Template:\s*(.+)$/);
  return m ? m[1].trim() : null;
}

function msgTypeOf(m) {
  if (m.body === "Whatsapp Document") return "document";
  if (templateNameOf(m.body)) return "template";
  if (m.interactiveMsg) return m.userType === "Admin" ? "interactive" : "button_reply";
  return "text";
}

function buttonsOf(m) {
  const im = m.interactiveMsg || {};
  const list = im.action?.buttons || im.buttons || [];
  return list
    .map((b) => b?.reply?.title || b?.title || b?.text || null)
    .filter(Boolean);
}

function messageStatus(m) {
  const s = String(m.status || "").toLowerCase();
  if (["sent", "delivered", "read", "failed"].includes(s)) return s;
  return m.userType === "Admin" ? "sent" : "received";
}

function messageCategory(m) {
  if (m.messageCategory) return m.messageCategory;
  if (m.userType !== "Admin") return null;
  return templateNameOf(m.body) ? "utility" : "service";
}

// One flattened inbox message -> the admin's message shape.
function messageRow(m, contacts) {
  const c = contacts.byPhone.get(m.from) || null;
  return {
    id: m.id || `${m.from}:${m.ts || 0}`,
    created_at: m.ts ? istParts(m.ts).stamp : null,
    direction: m.userType === "Admin" ? "out" : "in",
    contact_name: c ? c.name : m.profile || m.from,
    contact_number: m.from,
    contact_type: c ? c.type : "other",
    msg_type: msgTypeOf(m),
    template_name: templateNameOf(m.body),
    category: messageCategory(m),
    body: m.body || "",
    status: messageStatus(m),
    error_code: null,
    error_title: null,
    buttons: buttonsOf(m),
    media_url: null,
    hq: c ? c.hq || c.city || null : null,
    _ts: m.ts,
  };
}

async function messageStats(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  const range = portalRange(req);
  const data = await loadScopedData(ds, { msgFromMs: Math.min(range.prevFromMs, range.fromMs), msgToMs: Math.max(range.prevToMs, range.toMs), msgFull: true });
  const contacts = contactMaps(data);
  const inWin = (ts) => ts != null && ts >= range.fromMs && ts < range.toMs;
  const rows = data.messages.map((m) => messageRow(m, contacts)).filter((r) => inWin(r._ts));
  const prevRows = data.messages.map((m) => messageRow(m, contacts)).filter((r) => r._ts != null && r._ts >= range.prevFromMs && r._ts < range.prevToMs);
  const sent = rows.filter((r) => r.direction === "out");
  const recv = rows.filter((r) => r.direction === "in");
  const delivered = sent.filter((r) => r.status === "delivered" || r.status === "read");
  const read = sent.filter((r) => r.status === "read");
  const failed = rows.filter((r) => r.status === "failed");
  const dates = [];
  for (let d = range.from; d <= range.to; d = addDaysStr(d, 1)) dates.push(d);
  const daily = dates.map((date) => ({
    date,
    sent: rows.filter((r) => r.created_at && r.created_at.slice(0, 10) === date && r.direction === "out").length,
    received: rows.filter((r) => r.created_at && r.created_at.slice(0, 10) === date && r.direction === "in").length,
    failed: rows.filter((r) => r.created_at && r.created_at.slice(0, 10) === date && r.status === "failed").length,
    read: rows.filter((r) => r.created_at && r.created_at.slice(0, 10) === date && r.status === "read").length,
  }));
  const groupCount = (keyFn) => {
    const map = new Map();
    for (const r of rows) {
      const k = keyFn(r);
      if (k == null) continue;
      map.set(k, (map.get(k) || 0) + 1);
    }
    return [...map.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n);
  };
  const byCat = groupCount((r) => (r.direction === "out" ? r.category : null));
  const byTplMap = new Map();
  for (const r of sent) {
    const k = r.template_name || "(session message)";
    const e = byTplMap.get(k) || { k, n: 0, read: 0, failed: 0 };
    e.n += 1;
    if (r.status === "read") e.read += 1;
    if (r.status === "failed") e.failed += 1;
    byTplMap.set(k, e);
  }
  const byContactMap = new Map();
  for (const r of rows) {
    const e = byContactMap.get(r.contact_type) || { k: r.contact_type, sent: 0, received: 0 };
    if (r.direction === "out") e.sent += 1;
    else e.received += 1;
    byContactMap.set(r.contact_type, e);
  }
  const hours = [];
  for (let h = 0; h < 24; h++) {
    hours.push({
      h,
      sent: rows.filter((r) => r._ts && istParts(r._ts).hour === h && r.direction === "out").length,
      received: rows.filter((r) => r._ts && istParts(r._ts).hour === h && r.direction === "in").length,
    });
  }
  const pct1 = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
  res.json({
    range: { from: range.from, to: range.to, days: range.days },
    totals: {
      total: rows.length,
      sent: sent.length,
      received: recv.length,
      delivered: delivered.length,
      read: read.length,
      failed: failed.length,
      pending: sent.filter((r) => r.status === "sent").length,
      contacts: new Set(rows.map((r) => r.contact_number)).size,
      delivery_rate: pct1(delivered.length, sent.length),
      read_rate: pct1(read.length, sent.length),
      failure_rate: pct1(failed.length, sent.length),
      avg_read_minutes: null,
      prev_sent: prevRows.filter((r) => r.direction === "out").length,
      prev_received: prevRows.filter((r) => r.direction === "in").length,
    },
    by_category: byCat,
    by_template: [...byTplMap.values()].sort((a, b) => b.n - a.n),
    by_type: groupCount((r) => r.msg_type),
    by_contact: [...byContactMap.values()],
    daily,
    hourly: hours,
    fail_reasons: failed.length ? [{ reason: "Delivery failed", code: null, n: failed.length }] : [],
  });
}

async function listMessages(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (req.query.format === "xlsx") return res.status(501).json({ error: "Excel export is not built yet" });
  const range = portalRange(req);
  const data = await loadScopedData(ds, { msgFromMs: range.fromMs, msgToMs: range.toMs, msgFull: true });
  const contacts = contactMaps(data);
  let rows = data.messages.map((m) => messageRow(m, contacts));
  rows = rows.filter((r) => r._ts == null || (r._ts >= range.fromMs && r._ts < range.toMs));
  if (req.query.direction) rows = rows.filter((r) => r.direction === req.query.direction);
  if (req.query.status) {
    const ss = String(req.query.status).split(",");
    rows = rows.filter((r) => ss.includes(r.status));
  }
  if (req.query.contact_type) rows = rows.filter((r) => r.contact_type === req.query.contact_type);
  if (req.query.category) rows = rows.filter((r) => r.category === req.query.category);
  if (req.query.template) rows = rows.filter((r) => r.template_name === req.query.template);
  if (req.query.search) {
    const q = String(req.query.search).toLowerCase();
    rows = rows.filter((r) => [r.contact_name, r.contact_number, r.body].some((v) => String(v || "").toLowerCase().includes(q)));
  }
  rows.sort((a, b) => (b._ts || 0) - (a._ts || 0));
  const { page, size, offset } = pageOf(req, 50);
  res.json({
    rows: rows.slice(offset, offset + size).map(({ _ts, ...rest }) => rest),
    total: rows.length,
    page,
    size,
  });
}

async function listMessageContacts(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  const data = await loadScopedData(ds);
  const contacts = contactMaps(data);
  const byNumber = new Map();
  for (const m of data.messages) {
    const e = byNumber.get(m.from) || { number: m.from, list: [] };
    e.list.push(m);
    byNumber.set(m.from, e);
  }
  let rows = [...byNumber.values()].map(({ number, list }) => {
    const c = contacts.byPhone.get(number) || null;
    const sorted = [...list].sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const last = sorted[0] || {};
    const sent = list.filter((m) => m.userType === "Admin").length;
    return {
      number,
      name: c ? c.name : last.profile || number,
      type: c ? c.type : "other",
      display_number: number,
      total: list.length,
      sent,
      received: list.length - sent,
      failed: list.filter((m) => String(m.status || "").toLowerCase() === "failed").length,
      last_at: last.ts ? istParts(last.ts).stamp : null,
      last_id: last.id || null,
      last_body: last.body || "",
      last_direction: last.userType === "Admin" ? "out" : "in",
      last_status: messageStatus(last),
      last_type: msgTypeOf(last),
      _lastTs: last.ts || 0,
    };
  });
  if (req.query.type) rows = rows.filter((r) => r.type === req.query.type);
  if (req.query.search) {
    const q = String(req.query.search).toLowerCase();
    rows = rows.filter((r) => [r.name, r.number].some((v) => String(v || "").toLowerCase().includes(q)));
  }
  if (req.query.failed === "1") rows = rows.filter((r) => r.failed > 0);
  rows.sort((a, b) => b._lastTs - a._lastTs);
  const { page, size, offset } = pageOf(req, 40);
  const slice = rows.slice(offset, offset + size);
  res.json({
    rows: slice.map(({ _lastTs, ...rest }) => rest),
    page,
    more: offset + size < rows.length,
  });
}

async function messageThread(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  const number = String(req.query.number || "").replace(/\D/g, "");
  if (!number) return res.status(400).json({ error: "number is required" });
  const data = await loadScopedData(ds, { fromNumber: number, msgAll: true, msgFull: true });
  const contacts = contactMaps(data);
  let list = data.messages.filter((m) => m.from === number);
  if (!list.length && !req.query.before_id) return res.status(404).json({ error: "No messages for this number" });
  list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  if (req.query.before_id) {
    const idx = list.findIndex((m) => (m.id || `${m.from}:${m.ts || 0}`) === String(req.query.before_id));
    if (idx > 0) list = list.slice(Math.max(0, idx - 50), idx);
    else if (idx === 0) list = [];
    else list = list.slice(-50);
  } else {
    list = list.slice(-50);
  }
  const c = contacts.byPhone.get(number) || null;
  const consent = c && c.type === "doctor" ? contacts.consentByPhone.get(number) : null;
  const contact = {
    number,
    display_number: number,
    name: c ? c.name : list[0]?.profile || number,
    type: c ? c.type : "other",
    ...(c && c.type === "mr" ? { emp_code: c.emp_code, hq: c.hq, last_active_at: c.last_active_at } : {}),
    ...(c && c.type === "doctor" ? { speciality: c.speciality, city: c.city, mr: c.mr, consent_status: consent ? consent.status : null } : {}),
  };
  const inbound = data.messages.filter((m) => m.from === number && m.userType !== "Admin" && m.ts);
  const lastIn = inbound.length ? Math.max(...inbound.map((m) => m.ts)) : null;
  const totalForNumber = data.messages.filter((m) => m.from === number).length;
  res.json({
    contact,
    window_open: lastIn ? lastIn > Date.now() - 24 * 60 * 60 * 1000 : false,
    last_inbound_at: lastIn ? new Date(lastIn).toISOString() : null,
    has_more: !req.query.before_id && totalForNumber > 50,
    messages: list.map((m) => {
      const r = messageRow(m, contacts);
      return {
        id: r.id,
        created_at: r.created_at,
        direction: r.direction,
        body: r.body,
        status: r.status,
        template_name: r.template_name,
        category: r.category,
        msg_type: r.msg_type,
        media_url: r.media_url,
        buttons: r.buttons,
        error_title: r.error_title,
        error_code: r.error_code,
      };
    }),
  });
}

function messageSendNotReady(req, res) {
  return res.status(501).json({ error: "Sending WhatsApp replies from the portal is not wired yet" });
}

// ---------------------------------------------------------------- usage (chunk 2c)

async function usage(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (req.query.format === "xlsx") return res.status(501).json({ error: "Excel export is not built yet" });
  // Usage is company-wide (the page passes only company_id).
  const month = /^\d{4}-\d{2}$/.test(req.query.month || "") ? req.query.month : istToday().slice(0, 7);
  const [y, mo] = month.split("-").map(Number);
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const monthStart = istDayStartMs(`${month}-01`);
  const monthEnd = istDayStartMs(addDaysStr(`${month}-01`, dim));
  const data = await loadPortalData(ds.models, { companySlug: ds.company.slug, msgFromMs: monthStart, msgToMs: monthEnd, msgFull: true });
  const status = quotaFor(data, data.assessments);
  const inMonth = data.assessments.filter((a) => a.ts != null && a.ts >= monthStart && a.ts < monthEnd);
  let cum = 0;
  const burn = [];
  for (let d = 1; d <= dim; d++) {
    const day = `${month}-${String(d).padStart(2, "0")}`;
    const usedToday = inMonth.filter((a) => a.date === day).length;
    const isFuture = month === istToday().slice(0, 7) && d > status.days_elapsed;
    cum += usedToday;
    burn.push({ date: day, day: d, used: isFuture ? null : cum, daily: isFuture ? null : usedToday, ideal: Math.round((status.effective_limit / dim) * d) });
  }
  const six = [];
  {
    const [cy, cm] = istToday().slice(0, 7).split("-").map(Number);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(cy, cm - 1 - i, 1));
      six.push(d.toISOString().slice(0, 7));
    }
  }
  const history = six.map((m) => {
    const ms = istDayStartMs(`${m}-01`);
    const me = istDayStartMs(addDaysStr(`${m}-01`, new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()));
    const used = data.assessments.filter((a) => a.ts != null && a.ts >= ms && a.ts < me).length;
    const sent = data.messages.filter((x) => x.userType === "Admin" && x.ts != null && x.ts >= ms && x.ts < me).length;
    const recv = data.messages.filter((x) => x.userType !== "Admin" && x.ts != null && x.ts >= ms && x.ts < me).length;
    return { month: m, used, overage: 0, limit: status.effective_limit, blocked: 0, msg_sent: sent, msg_received: recv };
  });
  const zoneMap = new Map();
  for (const a of inMonth) {
    const k = a.hq || "Unknown";
    zoneMap.set(k, (zoneMap.get(k) || 0) + 1);
  }
  const byZone = [...zoneMap.entries()]
    .map(([name, used]) => ({ id: `hq:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name, used }))
    .sort((a, b) => b.used - a.used);
  const typeMap = new Map();
  for (const a of inMonth) {
    const e = typeMap.get(a.code) || { name: a.typeName, color: a.color, used: 0 };
    e.used += 1;
    typeMap.set(a.code, e);
  }
  res.json({
    status,
    burn,
    history,
    by_zone: byZone,
    by_type: [...typeMap.values()].sort((a, b) => b.used - a.used),
    topups: [],
    alerts: [],
  });
}

async function usageAll(req, res) {
  const scope = await getScope(req, res);
  if (!scope) return;
  if (scope.user.role !== "super_admin") return res.status(403).json({ error: "Only super admins can see all companies" });
  const { listPortalCompanies } = require("../lib/portalScope");
  const all = await listPortalCompanies();
  const out = [];
  for (const c of all) {
    const tenant = await resolveTenantBySlug(c.slug);
    const models = getModels(tenant);
    const data = await loadPortalData(models, { companySlug: c.slug, msgToMs: 1 });
    const st = quotaFor(data, data.assessments);
    const monthStart = istDayStartMs(`${st.month}-01`);
    const monthEnd = istDayStartMs(addDaysStr(`${st.month}-01`, st.days_in_month));
    const sent = data.messages.filter((x) => x.userType === "Admin" && x.ts != null && x.ts >= monthStart && x.ts < monthEnd).length;
    const recv = data.messages.filter((x) => x.userType !== "Admin" && x.ts != null && x.ts >= monthStart && x.ts < monthEnd).length;
    out.push({
      id: c.id,
      name: c.name,
      code: c.code,
      brand_color: c.brand_color,
      status: c.status,
      ...st,
      msg_sent: sent,
      msg_received: recv,
    });
  }
  res.json(out);
}

function usageTopupNotReady(req, res) {
  return res.status(501).json({ error: "Top-ups are not wired yet — there is no top-up store" });
}

// ---------------------------------------------------------------- users + audit (chunk 2d)

// Merge PortalUser accounts + live Mr docs into one user list.
// An MR with both a portal account and a field record appears once.
function mergedUserRows(portalUsers, data) {
  const key10 = (p) => {
    const d = String(p || "").replace(/\D/g, "");
    return d.length >= 10 ? d.slice(-10) : null;
  };
  const byMobile = new Map();
  for (const m of data.mrs) {
    const city = m.hq && m.hq !== "Unassigned" ? m.hq : null;
    const row = {
      id: `mr:${m.id}`,
      kind: "mr",
      emp_code: m.emp_code || null,
      name: m.name,
      email: null,
      mobile: m.phone || null,
      role: "mr",
      designation: "MR",
      status: "active",
      joined_on: null,
      last_login_at: null,
      last_active_at: m.last_active_at || null,
      territory_id: city ? hqId(city) : null,
      territory: city,
      territory_level: city ? "hq" : null,
      manager: null,
      manager_code: null,
      reports_to: null,
      chain: city ? { hq: city } : {},
    };
    const k = key10(m.phone);
    if (k) byMobile.set(k, row);
  }
  for (const u of portalUsers) {
    const k = key10(u.mobile);
    const existing = k ? byMobile.get(k) : null;
    if (existing && u.role === "mr") {
      existing.email = u.email || existing.email;
      existing.status = u.status || existing.status;
      existing.last_login_at = u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null;
      existing.reports_to = u.reportsTo || existing.reports_to;
      existing._portalId = `pu:${u._id}`;
      existing._portal = u;
      continue;
    }
    const row = {
      id: `pu:${u._id}`,
      kind: "pu",
      emp_code: u.empCode || null,
      name: u.name,
      email: u.email || null,
      mobile: u.mobile || null,
      role: u.role,
      designation: u.designation || null,
      status: u.status || "active",
      joined_on: u.joinedOn || null,
      last_login_at: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
      last_active_at: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
      territory_id: u.territoryCity ? hqId(u.territoryCity) : null,
      territory: u.territoryCity || null,
      territory_level: u.territoryCity ? "hq" : null,
      manager: null,
      manager_code: null,
      reports_to: u.reportsTo || null,
      chain: u.territoryCity ? { hq: u.territoryCity } : {},
      _portal: u,
    };
    byMobile.set(k || `pu:${u._id}`, row);
  }
  const rows = [...byMobile.values()];
  const byAnyId = new Map();
  for (const r of rows) {
    byAnyId.set(r.id, r);
    if (r._portalId) byAnyId.set(r._portalId, r);
  }
  // Compare user refs tolerantly: "pu:<id>" and a bare "<id>" are the same user.
  const sameRef = (a, b) => {
    if (!a || !b) return false;
    const strip = (s) => String(s).replace(/^(mr|pu):/, "");
    return strip(a) === strip(b);
  };
  for (const r of rows) {
    if (r.reports_to) {
      const mgr = [...byAnyId.values()].find((x) => sameRef(x.id, r.reports_to) || (x._portalId && sameRef(x._portalId, r.reports_to)));
      if (mgr) {
        r.manager = mgr.name;
        r.manager_code = mgr.emp_code;
      }
    }
  }
  return rows;
}

const stripUserRow = (r) => {
  const { kind, _portal, _portalId, ...rest } = r;
  return rest;
};

async function listUsers(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (ds.user.role === "mr") return res.status(403).json({ error: "Not available" });
  if (req.query.format === "xlsx") return res.status(501).json({ error: "Excel export is not built yet" });
  const data = await loadScopedData(ds);
  const portalUsers = await PortalUser.find({ companySlug: ds.company.slug }).lean();
  let rows = mergedUserRows(portalUsers, data);
  // Territory scope for portal accounts (field MRs are already scoped by loadScopedData).
  if (ds.territoryCity && !ds.territoryCity.startsWith("region:")) {
    rows = rows.filter(
      (r) =>
        r.kind === "mr" ||
        ["super_admin", "company_admin"].includes(r.role) ||
        !r.territory ||
        r.territory === ds.territoryCity
    );
  }
  if (ds.mrId) {
    rows = ds.mrId === "__none__" ? [] : rows.filter((r) => r.id === `mr:${ds.mrId}`);
  }
  const counts = {};
  for (const r of rows) {
    const k = `${r.role}|${r.status}`;
    counts[k] = (counts[k] || 0) + 1;
  }
  const countsArr = Object.entries(counts).map(([k, n]) => {
    const [role, status] = k.split("|");
    return { role, status, n };
  });
  if (req.query.role) {
    const rs = String(req.query.role).split(",");
    rows = rows.filter((r) => rs.includes(r.role));
  }
  if (req.query.status) rows = rows.filter((r) => r.status === req.query.status);
  if (req.query.search) {
    const q = String(req.query.search).toLowerCase();
    rows = rows.filter((r) => [r.name, r.emp_code, r.mobile, r.email].some((v) => String(v || "").toLowerCase().includes(q)));
  }
  if (req.query.inactive_days) {
    const cutoff = Date.now() - Number(req.query.inactive_days) * DAY_MS;
    rows = rows.filter((r) => !r.last_active_at || new Date(r.last_active_at).getTime() < cutoff);
  }
  const order = { super_admin: 0, company_admin: 0, manager: 1, mr: 2 };
  rows.sort((a, b) => (order[a.role] ?? 3) - (order[b.role] ?? 3) || a.name.localeCompare(b.name));
  const { page, size, offset } = pageOf(req, 25);
  res.json({
    rows: rows.slice(offset, offset + size).map(stripUserRow),
    total: rows.length,
    page,
    size,
    counts: countsArr,
    levels: ["hq"],
  });
}

async function getUser(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (ds.user.role === "mr") return res.status(403).json({ error: "Not available" });
  const data = await loadScopedData(ds);
  const portalUsers = await PortalUser.find({ companySlug: ds.company.slug }).lean();
  const rows = mergedUserRows(portalUsers, data);
  const id = String(req.params.id || "");
  let row = rows.find((r) => r.id === id) || rows.find((r) => r._portalId === id) || null;
  if (!row && !id.includes(":")) {
    // Bare ObjectId: try the portal account, then the field record.
    const pu = await PortalUser.findById(id).catch(() => null);
    if (pu && pu.companySlug === ds.company.slug) {
      const extra = mergedUserRows([pu.toObject()], { mrs: [], doctors: [], consents: [], messages: [], inProgress: [] });
      row = extra[0] || null;
    }
    if (!row) {
      const mr = await ds.models.MrModel.findById(id).lean().catch(() => null);
      if (mr) {
        const extra = mergedUserRows([], { mrs: [{ id: String(mr._id), name: mr.MrName, emp_code: mr.MrId, phone: mr.PhoneNo, cities: [...new Set((mr.DoctorDetails || []).map((d) => (d.doctorCity || "").trim()).filter(Boolean))], last_active_at: null }], doctors: [], consents: [], messages: [], inProgress: [] });
        row = extra[0] || null;
      }
    }
  }
  if (!row) return res.status(404).json({ error: "User not found" });
  const out = stripUserRow(row);
  if (row.kind === "mr") {
    const aList = data.assessments.filter((a) => a.mrId === row.id.slice(3));
    const docs = data.doctors.filter((d) => d.mrId === row.id.slice(3));
    const last30 = Date.now() - 30 * DAY_MS;
    out.stats = {
      total: aList.length,
      completed: aList.length,
      last30: aList.filter((a) => a.ts && a.ts >= last30).length,
      doctors: docs.length,
    };
    const byCity = new Map();
    for (const d of docs) {
      const cur = byCity.get(d.city);
      if (!cur || (d.submittedAt && d.submittedAt < cur)) byCity.set(d.city, d.submittedAt);
    }
    out.history = [...byCity.entries()].map(([city, from]) => ({
      from_date: from ? new Date(from).toISOString().slice(0, 10) : null,
      to_date: null,
      territory: city,
      level: "hq",
      manager: null,
    }));
    out.team = [];
  } else {
    out.stats = null;
    out.history = [];
    const sameRef = (a, b) => {
      if (!a || !b) return false;
      const strip = (s) => String(s).replace(/^(mr|pu):/, "");
      return strip(a) === strip(b);
    };
    out.team = rows
      .filter((r) => sameRef(r.reports_to, row.id) || (row._portalId && sameRef(r.reports_to, row._portalId)))
      .map((r) => ({ name: r.name, designation: r.designation || r.role, status: r.status }));
  }
  res.json(out);
}

async function parseUserBody(ds, b) {
  const name = String(b.name || "").trim();
  const empCode = String(b.emp_code || "").trim();
  const mobile = normMobile(b.mobile);
  const role = String(b.role || "");
  if (name.length < 2) return { error: "Enter the user's full name", status: 400 };
  if (!empCode) return { error: "Emp code is required", status: 400 };
  if (!mobile || !/^91[6-9]\d{9}$/.test(mobile)) return { error: "Enter a 10-digit Indian mobile number", status: 400 };
  if (!["company_admin", "manager", "mr"].includes(role)) return { error: "Role must be MR, Manager or Company admin", status: 400 };
  let territoryCity = null;
  if (b.territory_id) {
    const raw = String(b.territory_id);
    territoryCity = await hqCityById(ds.company.slug, raw);
    if (territoryCity && territoryCity.startsWith("region:")) return { error: "Pick an HQ, not a region", status: 400 };
    if (!territoryCity) {
      if (raw.startsWith("hq:")) return { error: "Territory not found", status: 400 };
      territoryCity = raw;
    }
  }
  if (role === "mr" && !territoryCity) return { error: "An MR must be mapped to an HQ", status: 400 };
  let reportsTo = null;
  if (b.reports_to) {
    const ref = String(b.reports_to).replace(/^pu:/, "");
    const mgr = await PortalUser.findOne({ _id: ref, companySlug: ds.company.slug, role: { $in: ["manager", "company_admin"] } })
      .lean()
      .catch(() => null);
    if (!mgr) return { error: "Manager not found", status: 400 };
    reportsTo = `pu:${mgr._id}`;
  }
  return {
    values: {
      name,
      empCode,
      mobile,
      role,
      territoryCity,
      reportsTo,
      email: b.email ? String(b.email).trim().toLowerCase() : null,
      designation: b.designation ? String(b.designation).trim() : null,
      joinedOn: b.joined_on ? String(b.joined_on).slice(0, 10) : null,
      status: b.status === "inactive" ? "inactive" : "active",
    },
  };
}

async function createUser(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (!["super_admin", "company_admin"].includes(ds.user.role)) return res.status(403).json({ error: "Only admins can add users" });
  const parsed = await parseUserBody(ds, req.body || {});
  if (parsed.error) return res.status(parsed.status).json({ error: parsed.error });
  const v = parsed.values;
  try {
    const created = await PortalUser.create({
      empCode: v.empCode,
      name: v.name,
      email: v.email,
      mobile: v.mobile,
      role: v.role,
      designation: v.designation,
      territoryCity: v.territoryCity,
      reportsTo: v.reportsTo,
      joinedOn: v.joinedOn,
      status: v.status,
      companySlug: ds.company.slug,
    });
    await logPortalAction(req, "user.create", "user", created._id, { emp_code: v.empCode, role: v.role });
    res.json({ id: `pu:${created._id}` });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: "Emp code, email or mobile already exists" });
    throw e;
  }
}

async function updateUser(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (!["super_admin", "company_admin"].includes(ds.user.role)) return res.status(403).json({ error: "Only admins can edit users" });
  const id = String(req.params.id || "");
  const b = req.body || {};
  if (id.startsWith("mr:")) {
    // Field MR: only name / mobile / emp code live on the Mr document.
    // Territory and reports-to are not stored on field records.
    const mr = await ds.models.MrModel.findById(id.slice(3)).catch(() => null);
    if (!mr) return res.status(404).json({ error: "User not found" });
    if (b.name && String(b.name).trim().length >= 2) mr.MrName = String(b.name).trim();
    if (b.mobile) {
      const m = normMobile(b.mobile);
      if (!m || !/^91[6-9]\d{9}$/.test(m)) return res.status(400).json({ error: "Enter a 10-digit Indian mobile number" });
      mr.PhoneNo = m;
    }
    if (b.emp_code) mr.MrId = String(b.emp_code).trim();
    await mr.save();
    await logPortalAction(req, "user.update", "user", mr._id, { emp_code: mr.MrId });
    return res.json({ ok: true });
  }
  const u = await PortalUser.findById(id.replace(/^pu:/, "")).catch(() => null);
  if (!u || u.companySlug !== ds.company.slug) return res.status(404).json({ error: "User not found" });
  const parsed = await parseUserBody(ds, b);
  if (parsed.error) return res.status(parsed.status).json({ error: parsed.error });
  const v = parsed.values;
  u.empCode = v.empCode;
  u.name = v.name;
  u.email = v.email;
  u.mobile = v.mobile;
  u.role = v.role;
  u.designation = v.designation;
  u.territoryCity = v.territoryCity;
  u.reportsTo = v.reportsTo;
  u.joinedOn = v.joinedOn;
  u.status = v.status;
  try {
    await u.save();
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: "Emp code, email or mobile already exists" });
    throw e;
  }
  await logPortalAction(req, "user.update", "user", u._id, { emp_code: v.empCode });
  res.json({ ok: true });
}

async function setUserStatus(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (!["super_admin", "company_admin"].includes(ds.user.role)) return res.status(403).json({ error: "Only admins can change a user's status" });
  const status = req.body && req.body.status;
  if (!["active", "inactive"].includes(status)) return res.status(400).json({ error: "Status must be active or inactive" });
  const id = String(req.params.id || "");
  if (id.startsWith("mr:")) {
    return res.status(501).json({ error: "Deactivating field MRs is not wired yet — MRs have no status field; blocking their WhatsApp sessions is a separate change" });
  }
  const u = await PortalUser.findById(id.replace(/^pu:/, "")).catch(() => null);
  if (!u || u.companySlug !== ds.company.slug) return res.status(404).json({ error: "User not found" });
  if (String(u._id) === String(req.portalUser._id)) return res.status(400).json({ error: "You cannot deactivate yourself" });
  u.status = status;
  await u.save();
  await logPortalAction(req, status === "active" ? "user.activate" : "user.deactivate", "user", u._id, {});
  res.json({ ok: true });
}

async function resetUserPassword(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (!["super_admin", "company_admin"].includes(ds.user.role)) return res.status(403).json({ error: "Only admins can reset passwords" });
  const id = String(req.params.id || "");
  let u = null;
  if (id.startsWith("mr:")) {
    const mr = await ds.models.MrModel.findById(id.slice(3)).lean().catch(() => null);
    if (!mr) return res.status(404).json({ error: "User not found" });
    u = await PortalUser.findOne({ mobile: mr.PhoneNo, companySlug: ds.company.slug, role: "mr" });
    if (!u) return res.status(404).json({ error: "This MR has no portal account yet — create one first" });
  } else {
    u = await PortalUser.findById(id.replace(/^pu:/, "")).catch(() => null);
    if (!u || u.companySlug !== ds.company.slug) return res.status(404).json({ error: "User not found" });
  }
  const temp = `Wp-${crypto.randomBytes(5).toString("base64url")}9`;
  u.passwordHash = await bcrypt.hash(temp, 10);
  await u.save();
  await logPortalAction(req, "user.reset_password", "user", u._id, {});
  res.json({ temporary_password: temp });
}

function uploadNotReady(req, res) {
  return res.status(501).json({ error: "Bulk hierarchy upload is not wired yet" });
}

// ---------------------------------------------------------------- audit (chunk 2d)

async function listAudit(req, res) {
  const ds = await getDataScope(req, res);
  if (!ds) return;
  if (!["super_admin", "company_admin"].includes(ds.user.role)) return res.status(403).json({ error: "Only admins can see the audit log" });
  if (req.query.format === "xlsx") return res.status(501).json({ error: "Excel export is not built yet" });
  const range = portalRange(req);
  const PortalAuditLog = require("../Models/PortalAuditLog");
  const companies = await listPortalCompanies();
  const nameBySlug = new Map(companies.map((c) => [c.slug, c.name]));
  const f = { createdAt: { $gte: new Date(range.fromMs), $lt: new Date(range.toMs) } };
  if (ds.user.role === "company_admin") f.companySlug = ds.company.slug;
  else if (req.query.company_id) {
    const c = await portalCompanyById(req.query.company_id);
    if (c) f.companySlug = c.slug;
  }
  if (req.query.action) {
    const esc = String(req.query.action).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    f.action = { $regex: new RegExp(`^${esc}`) };
  }
  if (req.query.search) {
    const q = String(req.query.search);
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    f.$or = [{ userName: re }, { action: re }, { entity: re }, { entityId: re }];
  }
  const { page, size, offset } = pageOf(req, 50);
  const auditScope = ds.user.role === "company_admin" ? { companySlug: ds.company.slug } : {};
  const [list, total, actionNames] = await Promise.all([
    PortalAuditLog.find(f).sort({ createdAt: -1 }).skip(offset).limit(size).lean(),
    PortalAuditLog.countDocuments(f),
    PortalAuditLog.distinct("action", auditScope),
  ]);
  res.json({
    rows: list.map((x) => ({
      id: String(x._id),
      created_at: x.createdAt ? new Date(x.createdAt).toISOString() : null,
      company: nameBySlug.get(x.companySlug) || x.companySlug,
      user_name: x.userName,
      action: x.action,
      entity: x.entity,
      entity_id: x.entityId,
      details: x.details || {},
      ip: x.ip,
    })),
    total,
    page,
    size,
    actions: [...new Set(actionNames.map((a) => String(a).split(".")[0]))].sort(),
  });
}

module.exports = {
  qrHook,
  updateCompany, updateCompanySettings, createCompanyNotReady, reportSchedule, reportScheduleDeliveries, reportScheduleNotReady,
  login,
  requestOtp,
  verifyOtp,
  logout,
  me,
  changePassword,
  assessmentTypes,
  territoriesTree,
  territoriesChildren,
  mrs,
  listCompanies,
  getCompany,
  companyBrand,
  dashboard,
  liveStatus,
  liveFeed,
  liveStream,
  riskCutoffs,
  riskCutoffNotReady,
  usageAlerts,
  usageAlertAck,
  listConsents,
  consentNotReady,
  revokeConsent,
  listDoctors,
  doctorNotReady,
  listReports,
  getReport,
  reportQrPng,
  qrSummary,
  messageStats,
  listMessages,
  listMessageContacts,
  messageThread,
  messageSendNotReady,
  usage,
  usageAll,
  usageTopupNotReady,
  listUsers,
  getUser,
  createUser,
  updateUser,
  setUserStatus,
  resetUserPassword,
  uploadNotReady,
  listAudit,
};