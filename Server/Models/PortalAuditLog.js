// Models/PortalAuditLog.js — audit trail for the admin portal (NEW, portal chunk 2d).
// Stored on the DEFAULT mongoose connection (registry DB), NOT in a tenant DB.
// Written by portal actions (login, user admin, consent revoke, ...); read by
// GET /api/audit. Nothing in the live WhatsApp flow writes here.
const mongoose = require("mongoose");

const portalAuditLogSchema = new mongoose.Schema(
  {
    companySlug: { type: String, default: "demo" },
    userId: { type: String, default: null },
    userName: { type: String, default: "system" },
    action: { type: String, required: true }, // e.g. auth.login, user.create
    entity: { type: String, default: null }, // e.g. user, consent
    entityId: { type: String, default: null },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    ip: { type: String, default: null },
  },
  { timestamps: true }
);

portalAuditLogSchema.index({ companySlug: 1, createdAt: -1 });
portalAuditLogSchema.index({ action: 1 });

module.exports = mongoose.models.PortalAuditLog || mongoose.model("PortalAuditLog", portalAuditLogSchema);
