// lib/portalScope.js — portal company ids, settings and territory scope (NEW, portal chunk 1).
//
// Companies: the portal frontend wants NUMERIC company ids. Wazzup companies
// are keyed by slug, so ids are derived and stable: demo (legacy tenant) is
// always 1; registry companies follow in created order (2, 3, ...).
// Append-only, so an id never shifts once assigned.
//
// Territories: Wazzup has NO territory tree — the only geography is the
// doctor's city. The portal therefore has ONE level, 'hq', where one HQ node
// = one distinct doctorCity. HQ node ids are 'hq:<city-slug>' strings; the
// frontend passes them back opaquely as territory_id.
const { listTenants, resolveTenantBySlug } = require("./tenant");
const { getModels } = require("../config/multidb");

const LIVE_ASSESSMENT_TYPES = [
  { id: 1, code: "ASCVD", name: "ASCVD Risk", therapy: "Cardiology", color: "#dc2626" },
  { id: 2, code: "COPD", name: "COPD", therapy: "Respiratory", color: "#0891b2" },
  { id: 3, code: "FSSG", name: "GERD (FSSG)", therapy: "Gastroenterology", color: "#ca8a04" },
  { id: 4, code: "OSDI", name: "OSDI Eye Dryness", therapy: "Ophthalmology", color: "#2563eb" },
  { id: 5, code: "IRON", name: "Iron Deficiency", therapy: "General", color: "#db2777" },
  { id: 6, code: "BFI", name: "Bowel Function (BFI)", therapy: "Gastroenterology", color: "#059669" },
];

const BRAND_COLOR = "#011549";
const ACCENT_COLOR = "#25D366";

function normCity(city) {
  return String(city || "").trim();
}
function citySlug(city) {
  return normCity(city).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "unknown";
}
const mrRegion = (mr) => normCity(mr && mr.Region) || "Unassigned";
const mrHq = (mr) => normCity(mr && mr.HQ) || normCity(mr && mr.DoctorDetails && mr.DoctorDetails[0] && mr.DoctorDetails[0].doctorCity) || "Unassigned";
// Does an MR document fall in the territory filter key from hqCityById?
function mrInTerritory(mr, key) {
  if (!key) return true;
  return key.startsWith("region:") ? mrRegion(mr) === key.slice(7) : mrHq(mr) === key;
}
function hqId(city) {
  return "hq:" + citySlug(city);
}

async function listPortalCompanies() {
  const tenants = await listTenants();
  const out = [];
  const demo = tenants.find((t) => t.slug === "demo") || tenants.find((t) => t.source === "legacy-env") || null;
  out.push({ id: 1, slug: "demo", name: "Demo", code: "demo", brand_color: BRAND_COLOR, accent_color: ACCENT_COLOR, status: "active", tenant: demo });
  tenants
    .filter((t) => t.source === "registry")
    .forEach((t, i) => {
      out.push({
        id: i + 2,
        slug: t.slug,
        name: t.name,
        code: t.slug,
        brand_color: BRAND_COLOR,
        accent_color: ACCENT_COLOR,
        status: t.isActive === false ? "inactive" : "active",
        tenant: t,
      });
    });
  return out;
}

async function portalCompanyById(id) {
  const list = await listPortalCompanies();
  return list.find((c) => c.id === Number(id)) || null;
}

function portalSettingsFor(/* companyId */) {
  return {
    hierarchy_levels: ["hq"],
    features: {},
    enabled_assessments: LIVE_ASSESSMENT_TYPES.map((t) => t.code),
    consent_languages: ["English"],
  };
}

function visibleCompanies(user, all) {
  if (user.role === "super_admin") return all;
  const own = all.find((c) => c.slug === (user.companySlug || "demo"));
  return own ? [own] : [];
}

// The Mr document that backs a portal user (matched by mobile). Null for staff.
async function findMrForUser(user, tenant) {
  if (!user || !user.mobile) return null;
  const { MrModel } = getModels(tenant);
  const clean = String(user.mobile).replace(/\D/g, "");
  const candidates = [user.mobile, clean, clean.length === 12 && clean.startsWith("91") ? clean.slice(2) : null].filter(Boolean);
  return MrModel.findOne({ PhoneNo: { $in: candidates } }).lean();
}

const regionId = (name) => "region:" + citySlug(name);

// Region > HQ tree built from the MR documents (mr.Region / mr.HQ).
// onlyMrPhone restricts the tree to one MR (MR users).
async function listHqNodes(companySlug, onlyMrPhone) {
  const tenant = await resolveTenantBySlug(companySlug);
  const { MrModel } = getModels(tenant);
  let mrs;
  if (onlyMrPhone) {
    const mr = await MrModel.findOne({ PhoneNo: onlyMrPhone }).select("Region HQ DoctorDetails.doctorCity").lean();
    mrs = mr ? [mr] : [];
  } else {
    mrs = await MrModel.find({}).select("Region HQ DoctorDetails.doctorCity").lean();
  }
  const regions = new Map();
  for (const mr of mrs) {
    const region = mrRegion(mr);
    const hq = mrHq(mr);
    if (!regions.has(region)) regions.set(region, { mrs: 0, hqs: new Map() });
    const r = regions.get(region);
    r.mrs++;
    r.hqs.set(hq, (r.hqs.get(hq) || 0) + 1);
  }
  return [...regions.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([region, r]) => ({
      id: regionId(region),
      level: "region",
      name: region,
      code: citySlug(region),
      state: null,
      parent_id: null,
      path: "/" + regionId(region) + "/",
      depth: 1,
      manager: null,
      mrs: r.mrs,
      children: [...r.hqs.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([hq, n]) => ({
          id: hqId(hq),
          level: "hq",
          name: hq,
          code: citySlug(hq),
          state: null,
          parent_id: regionId(region),
          path: "/" + regionId(region) + "/" + hqId(hq) + "/",
          depth: 2,
          manager: null,
          mrs: n,
          children: [],
        })),
    }));
}

// Territory id -> filter key. HQ id -> the HQ name; region id -> "region:<Name>".
async function hqCityById(companySlug, territoryId) {
  if (!territoryId) return null;
  const roots = await listHqNodes(companySlug);
  for (const r of roots) {
    if (r.id === String(territoryId)) return "region:" + r.name;
    const h = r.children.find((c) => c.id === String(territoryId));
    if (h) return h.name;
  }
  return null;
}

// Resolve ?company_id= and ?territory_id= against what the user may see.
// Throws { status } on 403; the controller turns it into the response.
async function resolvePortalScope(req) {
  const user = req.portalUser;
  const all = await listPortalCompanies();
  const visible = visibleCompanies(user, all);
  if (!visible.length) {
    const e = new Error("No company assigned to this account");
    e.status = 403;
    throw e;
  }
  let company = null;
  const q = Number(req.query.company_id);
  if (q) company = visible.find((c) => c.id === q) || null;
  if (!company) {
    company = visible.find((c) => c.slug === (user.companySlug || "demo")) || visible[0];
  }
  const territoryId = req.query.territory_id ? String(req.query.territory_id) : null;
  return { user, companyId: company.id, company, territoryId };
}

module.exports = {
  LIVE_ASSESSMENT_TYPES,
  BRAND_COLOR,
  ACCENT_COLOR,
  normCity,
  citySlug,
  hqId,
  regionId,
  mrRegion,
  mrHq,
  mrInTerritory,
  listPortalCompanies,
  portalCompanyById,
  portalSettingsFor,
  visibleCompanies,
  findMrForUser,
  listHqNodes,
  hqCityById,
  resolvePortalScope,
};