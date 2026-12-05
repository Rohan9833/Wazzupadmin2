// Models/PortalUser.js — admin-portal login accounts (NEW, portal chunk 1).
// Stored on the DEFAULT mongoose connection (registry DB), NOT in a tenant DB.
// Roles mirror the portal frontend: super_admin | company_admin | manager | mr.
// companySlug: 'demo' for the legacy tenant, or a Company registry slug.
// Staff sign in with email/empCode + password; MR/manager accounts sign in
// with mobile + WhatsApp OTP (see PortalOtp).
const mongoose = require("mongoose");

const portalUserSchema = new mongoose.Schema(
  {
    email: { type: String, default: null, lowercase: true, trim: true },
    empCode: { type: String, default: null, trim: true },
    name: { type: String, required: true },
    mobile: { type: String, default: null, trim: true },
    passwordHash: { type: String, default: null },
    role: { type: String, enum: ["super_admin", "company_admin", "manager", "mr"], required: true },
    companySlug: { type: String, default: "demo" },
    territoryCity: { type: String, default: null }, // HQ city this user is restricted to (manager/mr)
    designation: { type: String, default: null },
    reportsTo: { type: String, default: null }, // portal user id (pu:...) this user reports to
    joinedOn: { type: String, default: null }, // YYYY-MM-DD
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

portalUserSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: "string" } } });
portalUserSchema.index({ empCode: 1 }, { unique: true, partialFilterExpression: { empCode: { $type: "string" } } });
portalUserSchema.index({ mobile: 1 }, { unique: true, partialFilterExpression: { mobile: { $type: "string" } } });

module.exports = mongoose.models.PortalUser || mongoose.model("PortalUser", portalUserSchema);
