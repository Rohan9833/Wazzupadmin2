// Models/PortalCompanySettings.js — per-company portal config (NEW, portal chunk 2e).
// Stored on the DEFAULT mongoose connection (registry DB), NOT in a tenant DB.
// Keyed by companySlug. Covers both live tenants (demo + registry) and draft
// companies created in the portal that have no WhatsApp number / DB yet.
// The live WhatsApp flow does NOT read this — it is portal display + limits.
// Two things it does NOT do: change the WhatsApp assessment menu (that is the
// Flow in Meta) or change the live doctor-consent text (hardcoded in
// doctor/consent.js). Those need separate wiring if ever wanted.
const mongoose = require("mongoose");

const portalCompanySettingsSchema = new mongoose.Schema(
  {
    companySlug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    // Display-name override (lets the demo company be renamed; registry
    // companies also keep their name in the Company record).
    name: { type: String, default: null },
    brandColor: { type: String, default: "#011549" },
    accentColor: { type: String, default: "#25D366" },
    logoUrl: { type: String, default: null },
    status: { type: String, enum: ["active", "paused", "inactive"], default: "active" },
    contractStart: { type: String, default: null }, // YYYY-MM-DD
    contractEnd: { type: String, default: null },
    monthlyAssessmentLimit: { type: Number, default: 18000 },
    limitAction: { type: String, enum: ["block", "grace", "overage", "notify"], default: "notify" },
    gracePercent: { type: Number, default: 10 },
    overageRate: { type: Number, default: 0 },
    alertThresholds: { type: [Number], default: [80, 100] },
    alertEmails: { type: String, default: "" },
    alertWhatsapp: { type: String, default: "" },
    rolloverEnabled: { type: Boolean, default: false },
    zoneAllocationEnabled: { type: Boolean, default: false },
    enabledAssessments: { type: [String], default: ["ASCVD", "COPD", "FSSG", "OSDI", "IRON", "BFI"] },
    hierarchyLevels: { type: [String], default: ["hq"] },
    consentText: { type: String, default: "" },
    consentVersion: { type: String, default: "1" },
    consentLanguages: { type: [String], default: ["English"] },
    waDisplayNumber: { type: String, default: "" },
    waPhoneNumberId: { type: String, default: "" },
    reportValidityDays: { type: Number, default: 30 },
    dataRetentionDays: { type: Number, default: 365 },
    maskDoctorMobile: { type: Boolean, default: false },
    features: {
      type: mongoose.Schema.Types.Mixed,
      default: {
        mr_portal: true,
        manager_portal: true,
        report_share_to_doctor: true,
        qr_on_report: false,
        weekly_digest: false,
        allow_excel_export: true,
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.models.PortalCompanySettings || mongoose.model("PortalCompanySettings", portalCompanySettingsSchema);
