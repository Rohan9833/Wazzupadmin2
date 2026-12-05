// jobs/cron — Phase 3.
// FIX (Phase 3): resetAllDailyData / checkAllExpiredSessions used to run on
// require/start, wiping a tenant's daily data on every restart. They now run
// ONLY on schedule, looping over every tenant (registry companies, or legacy
// demo+company when the registry is empty). If no DB is connected at schedule
// time, log and skip — never throw at require time.
const cron = require("node-cron").default;
const m_session = require("../doctor/session");
const { listTenants } = require("../lib/tenant");

const runForAllTenants = async (label, fn) => {
  let tenants = [];
  try {
    tenants = await listTenants();
  } catch (e) {
    console.error(`❌ ${label}: could not list tenants:`, e.message);
    return;
  }
  if (!tenants.length) {
    console.log(`⚠️ ${label}: no tenants found, skipping`);
    return;
  }
  for (const tenant of tenants) {
    try {
      console.log(`🔍 ${label}: tenant ${tenant.slug}...`);
      await fn(tenant);
      console.log(`✅ ${label}: tenant ${tenant.slug} done`);
    } catch (e) {
      console.error(`❌ ${label}: tenant ${tenant.slug} failed:`, e.message);
    }
  }
};

cron.schedule('59 23 * * *', async () => {
  console.log('🌙 Running nightly data reset...');
  console.log('🔍 Current time:', new Date().toISOString());
  await runForAllTenants('Nightly reset', (tenant) => m_session.resetAllDailyData(tenant));
  console.log('🌙 Nightly reset cycle completed');
}, {
  timezone: "Asia/Kolkata"
});

cron.schedule('0 * * * *', async () => {
  console.log('🔄 Running hourly session cleanup...');
  await runForAllTenants('Session cleanup', (tenant) => m_session.checkAllExpiredSessions(tenant));
});

// NOTE: nothing runs at require/start time anymore (Phase 3 fix).

Object.assign(module.exports, {

});
