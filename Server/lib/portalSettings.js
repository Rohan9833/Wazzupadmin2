// lib/portalSettings.js — stored per-company portal settings (NEW, chunk 2e).
// The live doctor-consent text (doctor/consent.js) is the default here, with
// the company name filled in. Editing it in Settings stores the new text; it
// does NOT change what the bot sends — that text is hardcoded in
// doctor/consent.js and needs separate wiring to become dynamic.
const PortalCompanySettings = require("../Models/PortalCompanySettings");
const { LIVE_ASSESSMENT_TYPES } = require("./portalScope");

const CONSENT_TEXT_DEFAULT =
  "I, Dr. {{Doctor Name}}, give my consent to {{Company Name}} for conducting patient assessment tests and for receiving patient assessment reports and related communication through WhatsApp.\n" +
  "I understand that these reports are for clinical awareness only and not for diagnostic or treatment purposes.\n" +
  "This message confirms my consent to receive such communication and reports on my registered WhatsApp number.";

const FEATURE_KEYS = ["mr_portal", "manager_portal", "report_share_to_doctor", "qr_on_report", "weekly_digest", "allow_excel_export"];

// Read-or-create: a company with no settings row gets the defaults.
async function getPortalSettings(companySlug, companyName) {
  const slug = String(companySlug || "demo").toLowerCase();
  let s = await PortalCompanySettings.findOne({ companySlug: slug }).lean();
  if (!s) {
    const created = await PortalCompanySettings.create({
      companySlug: slug,
      consentText: CONSENT_TEXT_DEFAULT.replace("{{Company Name}}", companyName || "the company"),
    });
    s = created.toObject();
  }
  return s;
}

// Full snake_case shape the CompanySettings page reads.
function settingsShape(company, s) {
  return {
    company_id: company.id,
    monthly_assessment_limit: s.monthlyAssessmentLimit,
    limit_action: s.limitAction,
    grace_percent: s.gracePercent,
    overage_rate: s.overageRate,
    alert_thresholds: [...(s.alertThresholds || [])],
    alert_emails: s.alertEmails || "",
    alert_whatsapp: s.alertWhatsapp || "",
    rollover_enabled: !!s.rolloverEnabled,
    zone_allocation_enabled: !!s.zoneAllocationEnabled,
    enabled_assessments: [...(s.enabledAssessments || [])],
    hierarchy_levels: [...(s.hierarchyLevels || ["hq"])],
    consent_text: s.consentText || "",
    consent_version: s.consentVersion || "1",
    consent_languages: [...(s.consentLanguages || ["English"])],
    wa_display_number: s.waDisplayNumber || "",
    wa_phone_number_id: s.waPhoneNumberId || "",
    report_validity_days: s.reportValidityDays,
    data_retention_days: s.dataRetentionDays,
    mask_doctor_mobile: !!s.maskDoctorMobile,
    features: { ...(s.features || {}) },
    updated_at: s.updatedAt ? new Date(s.updatedAt).toISOString() : null,
  };
}

// Minimal shape the auth /me response carries per company.
function meSettingsShape(s) {
  return {
    hierarchy_levels: [...(s.hierarchyLevels || ["hq"])],
    features: { ...(s.features || {}) },
    enabled_assessments: [...(s.enabledAssessments || LIVE_ASSESSMENT_TYPES.map((t) => t.code))],
    consent_languages: [...(s.consentLanguages || ["English"])],
  };
}

// Company profile as the Companies table + Settings page read it.
function companyShape(company, s) {
  return {
    id: company.id,
    name: s.name || company.name,
    code: company.code,
    brand_color: s.brandColor || company.brand_color,
    accent_color: s.accentColor || company.accent_color,
    logo_url: s.logoUrl || null,
    status: s.status || company.status || "active",
    contract_start: s.contractStart || null,
    contract_end: s.contractEnd || null,
  };
}

module.exports = { getPortalSettings, settingsShape, meSettingsShape, companyShape, CONSENT_TEXT_DEFAULT, FEATURE_KEYS };
