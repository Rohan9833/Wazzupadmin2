// scripts/seed-companies.js — Phase 3 tenant registry seed (idempotent).
//
// Creates Company records for the two existing tenants (demo + company)
// FROM ENV VARS ONLY. Never hardcodes values, never prints secrets:
// --dry-run prints slugs + phoneNumberIds only, and does NOT touch any DB.
//
// Usage (from Server/):
//   node scripts/seed-companies.js --dry-run   # print what WOULD be created
//   node scripts/seed-companies.js             # upsert into MONGO_URL
//
// A new company is NOT added here — add it with a Company insert (see REPORT.md).
// This script only migrates the two tenants that already exist in .env.

// Load .env BEFORE reading env vars (both dry-run and real run).
require("dotenv").config();

const DRY_RUN = process.argv.includes("--dry-run");

const planned = () => {
  const list = [];
  if (process.env.MONGO_URL && process.env.PHONE_ID) {
    list.push({
      slug: "demo",
      name: "demo",
      phoneNumberId: process.env.PHONE_ID,
      wabaId: process.env.WABA_ID || null,
      mongoUri: process.env.MONGO_URL,
    });
  }
  if (process.env.COMPANY_MONGO_URL && process.env.COMPANY_PHONE_ID) {
    list.push({
      slug: "company",
      name: "company",
      phoneNumberId: process.env.COMPANY_PHONE_ID,
      wabaId: process.env.COMPANY_WABA_ID || null,
      mongoUri: process.env.COMPANY_MONGO_URL,
    });
  }
  return list;
};

const main = async () => {
  const companies = planned();
  if (DRY_RUN) {
    console.log("DRY RUN — nothing will be written. Would upsert:");
    for (const c of companies) {
      console.log(`  slug=${c.slug} phoneNumberId=${c.phoneNumberId} wabaId=${c.wabaId || "(none)"}`);
    }
    if (!companies.length) console.log("  (nothing — set PHONE_ID/MONGO_URL and COMPANY_PHONE_ID/COMPANY_MONGO_URL first)");
    return;
  }

  // Non-dry-run only: load mongoose + connect. Keep secrets out of logs.
  const mongoose = require("mongoose");
  const Company = require("../Models/Company");

  if (!process.env.MONGO_URL) {
    console.error("MONGO_URL is not set — aborting.");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URL);
  console.log("Connected to registry DB (MONGO_URL).");

  for (const c of planned()) {
    const update = {
      slug: c.slug,
      name: c.name,
      phoneNumberId: c.phoneNumberId,
      wabaId: c.wabaId,
      token: c.slug === "company" ? process.env.COMPANY_TOKEN || null : process.env.TOKEN || null,
      systemToken:
        c.slug === "company" ? process.env.COMPANY_SYSTEMTOKEN || null : process.env.SYSTEMTOKEN || null,
      privateKey:
        c.slug === "company" ? process.env.COMPANY_PRIVATE_KEY || null : process.env.PRIVATE_KEY || null,
      mongoUri: c.mongoUri,
      isActive: true,
    };
    const doc = await Company.findOneAndUpdate({ slug: c.slug }, update, {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    });
    console.log(`Upserted Company slug=${doc.slug} phoneNumberId=${doc.phoneNumberId}`);
  }

  await mongoose.disconnect();
  console.log("Done. Restart is NOT required — tenant cache TTL is 5 minutes.");
};

main().catch((e) => {
  console.error("Seed failed:", e.message);
  process.exit(1);
});
