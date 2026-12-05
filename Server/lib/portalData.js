// lib/portalData.js — shared Wazzup-data aggregation for the admin portal (NEW, portal chunk 2a).
//
// The portal frontend expects per-assessment / per-doctor / per-message rows.
// Wazzup stores assessments nested inside Mr.DoctorDetails[].data[], consents
// in DoctorConsent, and messages in the Whatsapp inbox — so this module
// flattens those three collections into plain arrays once, and the dashboard /
// live / reports handlers all aggregate from the same shapes.
//
// Honest gaps (zeros, not guesses): no "started / abandoned / blocked"
// tracking (every stored assessment is a completed one), no QR-scan or
// report-view tracking, no message failure reasons, no patient age/gender
// unless the assessment formData carries it.
const { getFlowState } = require("../Controllers/flowStateManager");
const { LIVE_ASSESSMENT_TYPES } = require("./portalScope");

const MONTHLY_LIMIT = 18000; // same assumption as the old dashboard draft; no enforcement, alerts only
const DAY_MS = 24 * 60 * 60 * 1000;

// Provisional risk bands per assessment (score-based fallback). The bot's own
// stored riskCategory string wins when present; these bands only classify
// entries that lack one. Marked provisional on the Risk cut-offs page — the
// medical team has not approved ranges yet.
const RISK_CUTOFFS = {
  ASCVD: [
    { category: "low", from: null, to: 5 },
    { category: "moderate", from: 5, to: 20 },
    { category: "high", from: 20, to: null },
  ],
  COPD: [
    { category: "low", from: null, to: 10 },
    { category: "moderate", from: 10, to: 20 },
    { category: "high", from: 20, to: null },
  ],
  FSSG: [
    { category: "low", from: null, to: 8 },
    { category: "moderate", from: 8, to: 16 },
    { category: "high", from: 16, to: null },
  ],
  OSDI: [
    { category: "normal", from: null, to: 13 },
    { category: "low", from: 13, to: 23 },
    { category: "moderate", from: 23, to: 33 },
    { category: "high", from: 33, to: null },
  ],
  IRON: [
    { category: "low", from: null, to: 5 },
    { category: "moderate", from: 5, to: 20 },
    { category: "high", from: 20, to: null },
  ],
  BFI: [
    { category: "low", from: null, to: 4 },
    { category: "moderate", from: 4, to: 7 },
    { category: "high", from: 7, to: null },
  ],
};

// Stored riskCategory strings, as each assessment writes them.
const CATEGORY_MAP = {
  HIGH: "high",
  "VERY HIGH": "high",
  SEVERE: "high",
  INTERMEDIATE: "moderate",
  MODERATE: "moderate",
  MEDIUM: "moderate",
  BORDERLINE: "low",
  MILD: "low",
  LOW: "low",
  NORMAL: "normal",
};

function normType(raw) {
  const t = String(raw || "").trim().toUpperCase();
  if (t === "GERD-FSSG" || t === "GERD FSSG" || t === "GERDFSSG") return "FSSG";
  return t || "UNKNOWN";
}

function typeMeta(code) {
  const t = LIVE_ASSESSMENT_TYPES.find((x) => x.code === code);
  return t || { id: 0, code, name: code, therapy: "", color: "#64748b" };
}

// Parse the many timestamp shapes Wazzup stores (Date, ISO string, epoch
// seconds or millis as number/string). Returns ms since epoch, or null.
function parseTs(v) {
  if (v == null) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  const s = String(v).trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n < 1e12 ? n * 1000 : n;
  }
  const t = Date.parse(s);
  return isNaN(t) ? null : t;
}

// IST date parts for a ms timestamp, via Intl (no date lib on the server).
// The formatter is built ONCE at module load: constructing a new
// Intl.DateTimeFormat per call costs ~109us, and the dashboard calls this
// once per message/assessment (100k+ calls on the live data) — that alone
// was ~10-20s per dashboard load. Cached it is ~8us/call. Output identical.
const IST_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  weekday: "short",
  hour12: false,
});

function istParts(ms) {
  const p = IST_FORMATTER.formatToParts(new Date(ms));
  const get = (t) => (p.find((x) => x.type === t) || {}).value;
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday"));
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")) % 24,
    wd: wd < 0 ? 0 : wd, // Monday = 0
    stamp: `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`,
  };
}

function istToday() {
  return istParts(Date.now()).date;
}

// ms for 00:00 IST on a YYYY-MM-DD date.
function istDayStartMs(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d) - 5.5 * 60 * 60 * 1000;
}

function addDaysStr(dateStr, n) {
  return istParts(istDayStartMs(dateStr) + n * DAY_MS).date;
}

function classifyRisk(code, entry) {
  const cat = CATEGORY_MAP[String(entry.riskCategory || "").trim().toUpperCase()];
  if (cat) return cat;
  const score = Number(entry.riskScore);
  if (isNaN(score)) return "normal";
  const bands = RISK_CUTOFFS[code] || RISK_CUTOFFS.IRON;
  for (const b of bands) {
    if ((b.from == null || score >= b.from) && (b.to == null || score < b.to)) return b.category;
  }
  return "normal";
}

const emptyCounts = () => ({ normal: 0, low: 0, moderate: 0, high: 0, at_risk: 0 });

// Flatten one tenant's live collections into portal shapes, already filtered
// to the requested scope. opts: { companySlug, territoryCity, mrId }.
async function loadPortalDataRaw(models, opts) {
  const { MrModel, Whatsapp, DoctorConsent } = models;
  const { companySlug, territoryCity, mrId } = opts || {};
  const mrsRaw = await MrModel.find({}).lean();
  const consentsRaw = await DoctorConsent.find({}).lean();
  // Messages are the big collection (88MB live) and every dashboard load
  // pulled all of them — that full pull alone hangs on the host (a bare
  // find({}).toArray() on it never finishes there). When the caller passes
  // a message window (msgFromMs/msgToMs), filter server-side with an
  // aggregation so only in-window messages cross the wire, and only the
  // fields the dashboard needs (no bodies / interactive payloads).
  // Timestamps are stored as epoch-seconds strings; $convert handles
  // strings and numbers, millis values are divided back to seconds, and
  // anything unparseable is dropped (not the live format).
  const mrByPhone = new Map();
  const mrs = [];
  for (const mr of mrsRaw) {
    const phone = String(mr.PhoneNo || "");
    if (phone) mrByPhone.set(phone, mr);
    mrs.push({
      id: String(mr._id),
      name: mr.MrName || mr.PhoneNo || "MR",
      emp_code: mr.MrId || null,
      phone,
      region: String(mr.Region || "").trim() || "Unassigned",
      hq: String(mr.HQ || "").trim() || ((mr.DoctorDetails || [])[0] && String(mr.DoctorDetails[0].doctorCity || "").trim()) || "Unassigned",
      cities: [...new Set((mr.DoctorDetails || []).map((d) => (d.doctorCity || "").trim()).filter(Boolean))],
      last_active_at: null,
      _mr: mr,
    });
  }
  const mrById = new Map(mrs.map((m) => [m.id, m]));

  // Scope: one MR, or MRs with a doctor in the HQ city, or all MRs.
  let scopeMrs = mrs;
  if (mrId) scopeMrs = mrs.filter((m) => m.id === String(mrId));
  else if (territoryCity) scopeMrs = mrs.filter((m) => (territoryCity.startsWith("region:") ? m.region === territoryCity.slice(7) : m.hq === territoryCity));
  const scopeMrIds = new Set(scopeMrs.map((m) => m.id));
  const scopePhones = new Set();
  for (const m of scopeMrs) if (m.phone) scopePhones.add(m.phone);

  const doctors = [];
  const assessments = [];
  for (const m of scopeMrs) {
    const mrDoc = m._mr;
    for (const d of mrDoc.DoctorDetails || []) {
      const city = (d.doctorCity || "").trim();
      const doc = {
        name: d.doctorName || "Doctor",
        code: d.doctorCode || null,
        phone: String(d.doctorPhoneNo || ""),
        speciality: d.doctorSpeciality || null,
        city: city || null,
        hq: m.hq,
        active: d.active === true,
        mrId: m.id,
        mrName: m.name,
        mrPhone: m.phone,
        submittedAt: parseTs(d.submittedAt),
        _data: d.data || [],
      };
      doctors.push(doc);
      if (doc.phone) scopePhones.add(doc.phone);
      for (const a of d.data || []) {
        const ts = parseTs(a.submittedAt || a.timestamp);
        const code = normType(a.type);
        const entry = { riskScore: a.riskScore, riskCategory: a.riskCategory };
        const bucket = classifyRisk(code, entry);
        const p = ts ? istParts(ts) : null;
        assessments.push({
          code,
          typeName: typeMeta(code).name,
          color: typeMeta(code).color,
          ts,
          date: p ? p.date : null,
          hour: p ? p.hour : null,
          wd: p ? p.wd : null,
          riskScore: entry.riskScore == null ? null : Number(entry.riskScore),
          riskCategory: a.riskCategory || null,
          bucket,
          mrId: m.id,
          mrName: m.name,
          mrPhone: m.phone,
          hq: m.hq,
          doctorName: doc.name,
          doctorCode: doc.code,
          doctorPhone: doc.phone,
          patientId: a.patientId || null,
          patientPhoneNo: a.patientPhoneNo || null,
          pdfUrl: a.pdfUrl || null,
          pdfFileName: a.pdfFileName || null,
          calculationId: a.calculationId || null,
          formData: a.formData || {},
          status: "completed",
        });
        if (ts && (!m.last_active_at || ts > m.last_active_at)) m.last_active_at = ts;
      }
    }
  }

  const consents = [];
  for (const c of consentsRaw) {
    const mrPhone = String(c.mrPhoneNumber || "");
    const mr = mrByPhone.get(mrPhone);
    if (mrId && (!mr || String(mr._id) !== String(mrId))) continue;
    if (territoryCity) {
      if (!mr) continue;
      const mReg = String(mr.Region || "").trim() || "Unassigned";
      const mHq = String(mr.HQ || "").trim() || String(mr.DoctorDetails?.[0]?.doctorCity || "").trim() || "Unassigned";
      if (territoryCity.startsWith("region:") ? mReg !== territoryCity.slice(7) : mHq !== territoryCity) continue;
    }
    consents.push({
      id: String(c._id),
      doctor: c.doctorName || "Doctor",
      doctorPhone: String(c.phoneNumber || ""),
      mrPhone,
      mrName: mr ? mr.MrName || mrPhone : mrPhone,
      mrId: mr ? String(mr._id) : null,
      status: String(c.consentStatus || "pending").toLowerCase(),
      requested_at: parseTs(c.createdAt),
      responded_at: parseTs(c.consentGivenAt),
      uniqueConsentId: c.uniqueConsentId || null,
      consentMessage: c.consentMessage || null,
    });
  }

  // Never pull the whole 88MB inbox: every load is windowed server-side.
  // Default window = last 60 days. A per-number lookup (fromNumber + msgAll)
  // reads just that number's document with its full history.
  const o = opts || {};
  const explicitWindow = o.msgFromMs != null || o.msgToMs != null;
  const full = o.msgFull === true || !explicitWindow;
  let winFrom = o.msgFromMs;
  let winTo = o.msgToMs;
  if (!explicitWindow && !o.msgAll) winFrom = Date.now() - 60 * 24 * 60 * 60 * 1000;
  // Only read inbox docs for phones in scope (MRs + their doctors): a few hundred
  // docs instead of the whole collection.
  const phoneList = o.fromNumber ? [String(o.fromNumber)] : [...scopePhones];
  const fromMatch = { From: { $in: [...phoneList, ...phoneList.filter((x) => /^\d{1,15}$/.test(x)).map(Number)] } };
  let inboxRaw;
  if (winFrom != null || winTo != null) {
    const fromSec = winFrom != null ? Math.floor(winFrom / 1000) : 0;
    const toSec = winTo != null ? Math.ceil(winTo / 1000) : 4102444800;
    const light = { timestamp: "$$m.timestamp", userType: "$$m.userType", status: "$$m.status", id: "$$m.id" };
    const fullProj = { ...light, body: "$$m.body", interactiveMsg: "$$m.interactiveMsg", messageCategory: "$$m.messageCategory", isBillable: "$$m.isBillable" };
    inboxRaw = await Whatsapp.aggregate([
      { $match: fromMatch },
      {
        $project: {
          From: 1,
          profile: 1,
          Name: 1,
          Messages: {
            $map: {
              input: {
                $filter: {
                  input: "$Messages",
                  as: "m",
                  cond: {
                    $let: {
                      vars: {
                        ts: { $convert: { input: "$$m.timestamp", to: "long", onError: 0 } },
                      },
                      in: {
                        $and: [
                          { $gte: [{ $cond: [{ $gt: ["$$ts", 1000000000000] }, { $divide: ["$$ts", 1000] }, "$$ts"] }, fromSec] },
                          { $lt: [{ $cond: [{ $gt: ["$$ts", 1000000000000] }, { $divide: ["$$ts", 1000] }, "$$ts"] }, toSec] },
                        ],
                      },
                    },
                  },
                },
              },
              as: "m",
              in: full ? fullProj : light,
            },
          },
        },
      },
      { $match: { "Messages.0": { $exists: true } } },
    ]);
  } else {
    inboxRaw = await Whatsapp.find(fromMatch).lean();
  }

  const messages = [];
  for (const doc of inboxRaw) {
    const from = String(doc.From || "");
    if (!scopePhones.has(from)) continue;
    for (const m of doc.Messages || []) {
      const ts = parseTs(m.timestamp);
      const p = ts ? istParts(ts) : null;
      messages.push({
        ts,
        date: p ? p.date : null,
        hour: p ? p.hour : null,
        userType: m.userType || "User",
        status: String(m.status || "").toLowerCase(),
        body: m.body || "",
        id: m.id || null,
        from,
        profile: doc.profile || doc.Name || null,
        interactiveMsg: m.interactiveMsg || null,
        messageCategory: m.messageCategory || null,
        isBillable: m.isBillable === true,
      });
    }
  }

  // Sessions in progress: MRs with an active doctor whose in-memory flow
  // state is mid-flow and touched in the last 30 minutes.
  const inProgress = [];
  const now = Date.now();
  for (const m of scopeMrs) {
    const hasActive = (m._mr.DoctorDetails || []).some((d) => d.active === true);
    if (!hasActive) continue;
    let st = null;
    try {
      st = getFlowState(m.phone, companySlug || "demo");
    } catch (e) {
      st = null;
    }
    if (!st) continue;
    const mid = ["SIGN_IN", "DOCTOR_DETAILS", "WAITING_DOCTOR_CONSENT", "ASSESSMENT_MENU", "ASSESSMENT_IN_PROGRESS"];
    if (mid.includes(st.currentState) && now - (st.timestamp || 0) < 30 * 60 * 1000) {
      inProgress.push({
        mr: m.name,
        mrId: m.id,
        type: st.assessmentType || st.currentState,
        started_at: new Date(st.timestamp).toISOString(),
        state: st.currentState,
      });
    }
  }

  const plainMrs = scopeMrs.map(({ _mr, ...rest }) => ({
    ...rest,
    last_active_at: rest.last_active_at ? new Date(rest.last_active_at).toISOString() : null,
  }));
  return { assessments, doctors, consents, messages, mrs: plainMrs, inProgress, nowMs: now };
}

// Full KPI object for one date window [fromMs, toMs). Undated assessments
// count only in the all-time totals, never in a window.
function kpisFor(data, fromMs, toMs) {
  const inWin = (ts) => ts != null && ts >= fromMs && ts < toMs;
  const a = data.assessments.filter((x) => inWin(x.ts));
  const counts = emptyCounts();
  for (const x of a) {
    counts[x.bucket] = (counts[x.bucket] || 0) + 1;
  }
  counts.at_risk = counts.low + counts.moderate + counts.high;
  const completed = a.length;
  const withPdf = a.filter((x) => x.pdfUrl).length;
  const consApproved = data.consents.filter((c) => c.status === "approved" && inWin(c.responded_at));
  const consPending = data.consents.filter((c) => c.status === "pending");
  const activeDoctorPhones = new Set(a.map((x) => x.doctorPhone).filter(Boolean));
  const activeMrs = new Set(a.map((x) => x.mrId));
  const added = data.doctors.filter((d) => inWin(d.submittedAt));
  const sent = data.messages.filter((m) => m.userType === "Admin" && inWin(m.ts));
  const recv = data.messages.filter((m) => m.userType !== "Admin" && inWin(m.ts));
  const delivered = sent.filter((m) => m.status === "delivered" || m.status === "read");
  const read = sent.filter((m) => m.status === "read");
  const failed = data.messages.filter((m) => inWin(m.ts) && m.status === "failed");
  const pct = (n, d) => (d ? (n / d) * 100 : 0);
  return {
    started: completed,
    completed,
    abandoned: 0,
    blocked: 0,
    normal_risk: counts.normal,
    low_risk: counts.low,
    moderate_risk: counts.moderate,
    high_risk: counts.high,
    at_risk: counts.at_risk,
    at_risk_rate: pct(counts.at_risk, completed),
    completion_rate: completed ? 100 : 0,
    consents_approved: consApproved.length,
    consents_pending: consPending.length,
    consents_requested: data.consents.filter((c) => inWin(c.requested_at)).length,
    active_doctors: activeDoctorPhones.size,
    active_mrs: activeMrs.size,
    doctors_added: added.length,
    doctors_added_by_mr: added.length,
    qr_scans: 0,
    link_views: 0,
    reports: withPdf,
    reports_viewed: 0,
    view_rate: 0,
    msg_sent: sent.length,
    msg_received: recv.length,
    msg_delivered: delivered.length,
    msg_read: read.length,
    msg_failed: failed.length,
    delivery_rate: sent.length ? pct(delivered.length, sent.length) : null,
    read_rate: sent.length ? pct(read.length, sent.length) : null,
  };
}

function totalsFor(data) {
  const consentedPhones = new Set(
    data.consents.filter((c) => c.status === "approved").map((c) => c.doctorPhone).filter(Boolean)
  );
  return {
    doctors: data.doctors.length,
    doctors_consented: data.doctors.filter((d) => consentedPhones.has(d.phone)).length,
    mrs: data.mrs.length,
  };
}

// Quota shape from a plain this-month count (no assessment arrays needed).
// Used by the lightweight company summary so the Companies list never loads
// the full collections.
function quotaFromCount(used, limit) {
  const effLimit = Number(limit) > 0 ? Number(limit) : MONTHLY_LIMIT;
  const month = istToday().slice(0, 7);
  const [y, mo] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const daysElapsed = Number(istToday().slice(8, 10));
  const projected = daysElapsed ? Math.round((used / daysElapsed) * daysInMonth) : used;
  return {
    month,
    days_elapsed: daysElapsed,
    days_in_month: daysInMonth,
    used,
    effective_limit: effLimit,
    percent: (used / effLimit) * 100,
    projected,
    projected_percent: (projected / effLimit) * 100,
    remaining: Math.max(0, effLimit - used),
    action: "notify",
    grace_percent: 0,
    overage_rate: 0,
    overage: 0,
    overage_amount: 0,
    blocked: 0,
    scope_used: used,
  };
}

function quotaFor(data, allAssessments, limit) {
  const month = istToday().slice(0, 7);
  const monthStart = istDayStartMs(`${month}-01`);
  const [y, mo] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const monthEnd = istDayStartMs(addDaysStr(`${month}-01`, daysInMonth));
  const used = allAssessments.filter((a) => a.ts != null && a.ts >= monthStart && a.ts < monthEnd).length;
  const scopeUsed = data.assessments.filter((a) => a.ts != null && a.ts >= monthStart && a.ts < monthEnd).length;
  const q = quotaFromCount(used, limit);
  q.scope_used = scopeUsed;
  return q;
}

// Short-lived cache + in-flight de-dupe so a page that fires several calls
// (or scrolls through pages) does not recompute the same load repeatedly.
const LOAD_TTL_MS = 15000;
const loadCache = new Map();
function loadPortalData(models, opts) {
  const o = opts || {};
  const minute = (v) => (v == null ? "" : Math.floor(v / 60000));
  const key = [o.companySlug, o.territoryCity, o.mrId, minute(o.msgFromMs), minute(o.msgToMs), o.msgFull ? 1 : 0, o.msgAll ? 1 : 0, o.fromNumber || ""].join("|");
  const hit = loadCache.get(key);
  if (hit && Date.now() - hit.at < LOAD_TTL_MS) return hit.promise;
  const promise = loadPortalDataRaw(models, opts);
  loadCache.set(key, { at: Date.now(), promise });
  promise.catch(() => loadCache.delete(key));
  if (loadCache.size > 40) for (const [k, v] of loadCache) if (Date.now() - v.at > LOAD_TTL_MS) loadCache.delete(k);
  return promise;
}

module.exports = {
  MONTHLY_LIMIT,
  RISK_CUTOFFS,
  normType,
  typeMeta,
  parseTs,
  istParts,
  istToday,
  istDayStartMs,
  addDaysStr,
  classifyRisk,
  emptyCounts,
  loadPortalData,
  kpisFor,
  totalsFor,
  quotaFor,
  quotaFromCount,
};