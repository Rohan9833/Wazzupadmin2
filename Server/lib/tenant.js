// lib/tenant — Phase 3 tenant resolution (per-company DB).
//
// How a message is routed to a company:
//   incoming phone_number_id -> Company record (registry, default DB)
//   -> tenant object { slug, phoneId, token, systemToken, privateKey, flowIds, mongoUri }
// If no Company record exists, fall back to the LEGACY env mapping so the
// existing deployment keeps working with zero migration:
//   COMPANY_PHONE_ID -> 'company' tenant, anything else -> 'demo' tenant.
//
// A tenant object is the single source of truth downstream: webhook ctx,
// creds passed to send*Flow functions, and getModels(tenant) for DB access.
// expiresAt / isActive are stored only — Phase 3 NEVER blocks on them.

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes — add a company, no restart needed
const cache = new Map(); // phoneNumberId -> { tenant, at }
const slugCache = new Map(); // slug -> { tenant, at }

// Legacy env mapping. No DB access, pure function of process.env — testable.
const legacyTenantFromEnv = (phoneNumberId) => {
  if (phoneNumberId && phoneNumberId === process.env.COMPANY_PHONE_ID) {
    return {
      slug: "company",
      name: "company",
      phoneNumberId,
      wabaId: process.env.COMPANY_WABA_ID || null,
      displayPhoneNumber: null,
      phoneId: process.env.COMPANY_PHONE_ID,
      token: process.env.COMPANY_TOKEN || null,
      systemToken: process.env.COMPANY_SYSTEMTOKEN || null,
      privateKey: process.env.COMPANY_PRIVATE_KEY || null,
      flowIds: {},
      mongoUri: process.env.COMPANY_MONGO_URL || null,
      dbName: null,
      isActive: true,
      expiresAt: null,
      source: "legacy-env",
    };
  }
  return {
    slug: "demo",
    name: "demo",
    phoneNumberId: phoneNumberId || process.env.PHONE_ID || null,
    wabaId: process.env.WABA_ID || null,
    displayPhoneNumber: null,
    phoneId: process.env.PHONE_ID || null,
    token: process.env.TOKEN || null,
    systemToken: process.env.SYSTEMTOKEN || null,
    privateKey: process.env.PRIVATE_KEY || null,
    flowIds: {},
    mongoUri: process.env.MONGO_URL || null,
    dbName: null,
    isActive: true,
    expiresAt: null,
    source: "legacy-env",
  };
};

// Normalise a Company document (plain object or mongoose doc) to a tenant.
const tenantFromCompany = (doc) => {
  const d = doc && typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    slug: d.slug,
    name: d.name,
    phoneNumberId: d.phoneNumberId,
    wabaId: d.wabaId || null,
    displayPhoneNumber: d.displayPhoneNumber || null,
    phoneId: d.phoneNumberId,
    token: d.token || null,
    systemToken: d.systemToken || null,
    privateKey: d.privateKey || null,
    flowIds: d.flowIds || {},
    mongoUri: d.mongoUri,
    dbName: d.dbName || null,
    isActive: d.isActive !== false,
    expiresAt: d.expiresAt || null,
    source: "registry",
  };
};

const warnIfInactive = (tenant) => {
  // Phase 3: log only, NEVER block. Enforcement is a later decision.
  if (tenant && tenant.isActive === false) {
    console.log(`⚠️ Tenant ${tenant.slug} isActive=false — NOT blocking (Phase 3 stores this only)`);
  }
  if (tenant && tenant.expiresAt) {
    console.log(`ℹ️ Tenant ${tenant.slug} expiresAt=${tenant.expiresAt} — stored only, NOT enforced (Phase 3)`);
  }
};

const resolveTenantByPhoneId = async (phoneNumberId) => {
  if (!phoneNumberId) return legacyTenantFromEnv(phoneNumberId);
  const hit = cache.get(phoneNumberId);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.tenant;
  let tenant = null;
  try {
    // Lazy require: this file must stay loadable without a DB connection.
    const Company = require("../Models/Company");
    const doc = await Company.findOne({ phoneNumberId }).maxTimeMS(3000).lean();
    if (doc) tenant = tenantFromCompany(doc);
  } catch (e) {
    console.log(`⚠️ Tenant lookup failed for ${phoneNumberId}, using legacy env mapping:`, e.message);
  }
  if (!tenant) tenant = legacyTenantFromEnv(phoneNumberId);
  warnIfInactive(tenant);
  cache.set(phoneNumberId, { tenant, at: Date.now() });
  return tenant;
};

// For Flow data-exchange endpoints (?mode=<slug>) and cron.
// 'demo' / 'company' / missing -> legacy tenants; any other slug -> registry.
const resolveTenantBySlug = async (slug) => {
  const key = slug || "demo";
  if (key === "demo") return legacyTenantFromEnv(process.env.PHONE_ID);
  if (key === "company") return legacyTenantFromEnv(process.env.COMPANY_PHONE_ID);
  const hit = slugCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.tenant;
  let tenant = null;
  try {
    const Company = require("../Models/Company");
    const doc = await Company.findOne({ slug: key }).maxTimeMS(3000).lean();
    if (doc) tenant = tenantFromCompany(doc);
  } catch (e) {
    console.log(`⚠️ Tenant lookup failed for slug ${key}, using legacy env mapping:`, e.message);
  }
  if (!tenant) {
    console.log(`⚠️ No Company record for slug ${key} — falling back to demo tenant`);
    tenant = legacyTenantFromEnv(process.env.PHONE_ID);
  }
  warnIfInactive(tenant);
  slugCache.set(key, { tenant, at: Date.now() });
  return tenant;
};

// Backwards-compatible alias for ?mode= query params on Flow endpoints.
const resolveTenantByMode = (modeParam) => resolveTenantBySlug(modeParam);

// All tenants for scheduled jobs: registry companies, or legacy demo+company
// when the registry is still empty. Never throws.
const listTenants = async () => {
  try {
    const Company = require("../Models/Company");
    const docs = await Company.find({}).maxTimeMS(3000).lean();
    if (docs && docs.length) return docs.map(tenantFromCompany);
  } catch (e) {
    console.log("⚠️ Tenant list failed, using legacy tenants:", e.message);
  }
  const legacy = [
    legacyTenantFromEnv(process.env.PHONE_ID),
    legacyTenantFromEnv(process.env.COMPANY_PHONE_ID),
  ].filter((t) => t.mongoUri);
  return legacy;
};

const clearTenantCache = () => {
  cache.clear();
  slugCache.clear();
};

module.exports = {
  resolveTenantByPhoneId,
  resolveTenantBySlug,
  resolveTenantByMode,
  legacyTenantFromEnv,
  tenantFromCompany,
  listTenants,
  clearTenantCache,
  CACHE_TTL_MS,
};
