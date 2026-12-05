// scripts/seed-portal-admin.js — create the first portal super admin (NEW, portal chunk 1).
// Run ONCE on the host, from the Server folder:
//   PORTAL_ADMIN_EMAIL=you@company.com PORTAL_ADMIN_PASSWORD='...' node scripts/seed-portal-admin.js
// Refuses to run if a super admin already exists (delete that record to re-seed).
// Uses the backend's own DB connection (MONGO_URL from .env).
require("dotenv").config();
require("colors"); // config/db.js logs with "...".bgYellow.black — needs colors loaded
const bcrypt = require("bcryptjs");
const connectDB = require("../config/db");
const PortalUser = require("../Models/PortalUser");

async function main() {
  const email = (process.env.PORTAL_ADMIN_EMAIL || "").toLowerCase().trim();
  const password = process.env.PORTAL_ADMIN_PASSWORD || "";
  const name = process.env.PORTAL_ADMIN_NAME || "Portal Admin";
  if (!email || !password || password.length < 8) {
    console.error("Set PORTAL_ADMIN_EMAIL and PORTAL_ADMIN_PASSWORD (min 8 chars) and re-run.");
    process.exit(1);
  }
  await connectDB();
  const existing = await PortalUser.findOne({ role: "super_admin" });
  if (existing) {
    console.log(`A super admin already exists (${existing.email}). Delete it first to re-seed.`);
    process.exit(0);
  }
  const user = await PortalUser.create({
    email,
    name,
    passwordHash: await bcrypt.hash(password, 10),
    role: "super_admin",
    companySlug: "demo",
    status: "active",
  });
  console.log(`Super admin created: ${user.email} (id ${user._id})`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});