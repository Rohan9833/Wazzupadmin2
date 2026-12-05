// config/multidb — Phase 3: per-company DBs.
//
// Two ways to get models:
//   getModels(mode)            — LEGACY, unchanged: 'demo' | 'company' (env DBs).
//   getTenantModels(tenant)    — Phase 3: any tenant object { slug, mongoUri }.
// getModels() also accepts a tenant object and delegates to getTenantModels,
// so every existing call site that passes creds.tenant works unchanged.
//
// Connections are cached per mongoUri. The two legacy DBs keep using the
// connections opened by connectDatabases(); a new tenant gets a lazy
// connection on first use (operations buffer until it is ready).
const mongoose = require('mongoose');

let demoDb = null;
let companyDb = null;

const connectDatabases = async () => {
  await mongoose.connect(process.env.MONGO_URL);
  demoDb = mongoose.connection;
  console.log('✅ Demo DB connected');

  companyDb = await mongoose.createConnection(process.env.COMPANY_MONGO_URL).asPromise();
  console.log('✅ Company DB connected');
};

// NO requires of MrModel or Whatsapp here at all
const modelCache = {};
const tenantConnections = new Map(); // mongoUri -> mongoose Connection

const getTenantConnection = (mongoUri) => {
  if (!mongoUri) return null;
  // Reuse the connections connectDatabases() already opened.
  if (mongoUri === process.env.MONGO_URL && demoDb) return demoDb;
  if (mongoUri === process.env.COMPANY_MONGO_URL && companyDb) return companyDb;
  if (!tenantConnections.has(mongoUri)) {
    const conn = mongoose.createConnection(mongoUri);
    conn.asPromise().then(
      () => console.log(`✅ Tenant DB connected`),
      (e) => console.error(`❌ Tenant DB connection failed:`, e.message)
    );
    tenantConnections.set(mongoUri, conn);
  }
  return tenantConnections.get(mongoUri);
};

const buildTenantModels = (conn) => {
  const mrSchema = mongoose.model('Mr').schema;
  const whatsappSchema = mongoose.model('whatsappModel').schema;
  const doctorConsentSchema = mongoose.model('DoctorConsent').schema;
  return {
    MrModel: conn.models['Mr'] || conn.model('Mr', mrSchema),
    Whatsapp: conn.models['whatsappModel'] || conn.model('whatsappModel', whatsappSchema),
    DoctorConsent: conn.models['DoctorConsent'] || conn.model('DoctorConsent', doctorConsentSchema),
  };
};

// tenant: { slug, mongoUri } or a mongoUri string. Falls back to legacy
// demo/company when there is no usable mongoUri.
const getTenantModels = (tenant) => {
  const slug = tenant && typeof tenant === 'object' ? tenant.slug : null;
  const mongoUri = tenant && typeof tenant === 'object' ? tenant.mongoUri : tenant;
  if (!mongoUri) {
    if (slug === 'company') return getModels('company');
    return getModels('demo');
  }
  const cacheKey = `tenant:${mongoUri}`;
  if (!modelCache[cacheKey]) {
    const conn = getTenantConnection(mongoUri);
    if (!conn) return getModels('demo');
    modelCache[cacheKey] = buildTenantModels(conn);
  }
  return modelCache[cacheKey];
};

const getModels = (mode = 'demo') => {
  // Phase 3: a tenant object delegates to getTenantModels.
  if (mode && typeof mode === 'object') return getTenantModels(mode);
  if (mode === 'company') {
    // Startup race guard (Phase 2 bug): companyDb may still be null when
    // the first request/cron runs. Fall back to a lazy tenant connection.
    if (!companyDb) return getTenantModels({ slug: 'company', mongoUri: process.env.COMPANY_MONGO_URL });
    if (!modelCache['company']) {
      const mrSchema = mongoose.model('Mr').schema;
      const whatsappSchema = mongoose.model('whatsappModel').schema;
      const doctorConsentSchema = mongoose.model('DoctorConsent').schema;

      modelCache['company'] = {
        MrModel: companyDb.models['Mr'] || companyDb.model('Mr', mrSchema),
        Whatsapp: companyDb.models['whatsappModel'] || companyDb.model('whatsappModel', whatsappSchema),
        DoctorConsent: companyDb.models['DoctorConsent'] || companyDb.model('DoctorConsent', doctorConsentSchema),
      };
    }
    return modelCache['company'];
  }

  return {
    MrModel: mongoose.model('Mr'),
    Whatsapp: mongoose.model('whatsappModel'),
    DoctorConsent: mongoose.model('DoctorConsent'),
  };
};

module.exports = { connectDatabases, getModels, getTenantModels, getTenantConnection };
