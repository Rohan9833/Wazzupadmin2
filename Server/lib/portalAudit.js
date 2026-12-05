// lib/portalAudit.js — best-effort audit writes for the admin portal (NEW, chunk 2d).
// Logging must never break the action it records, so every failure is swallowed.
const PortalAuditLog = require("../Models/PortalAuditLog");

async function logPortalAction(req, action, entity, entityId, details, who) {
  try {
    const u = who || req.portalUser || {};
    await PortalAuditLog.create({
      companySlug: u.companySlug || "demo",
      userId: u._id ? String(u._id) : u.userId ? String(u.userId) : null,
      userName: u.name || u.userName || "system",
      action,
      entity: entity || null,
      entityId: entityId ? String(entityId) : null,
      details: details || {},
      ip: (req.headers && req.headers["x-forwarded-for"]) || req.ip || null,
    });
  } catch (e) {
    // Audit is observability, not the action — never throw.
  }
}

module.exports = { logPortalAction };
