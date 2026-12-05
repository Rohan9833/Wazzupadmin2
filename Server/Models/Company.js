// Models/Company — Phase 3 tenant registry.
// Stored on the DEFAULT mongoose connection (the main/demo DB). One record per
// pharma company. A company's assessment data lives in ITS OWN Mongo DB
// (mongoUri), never in this registry DB.
// expiresAt is stored only — Phase 3 NEVER enforces it (no blocking).
const mongoose = require("mongoose");

const companySchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, index: true, trim: true, lowercase: true },
    name: { type: String, required: true },
    phoneNumberId: { type: String, required: true, unique: true, index: true },
    wabaId: { type: String, default: null },
    displayPhoneNumber: { type: String, default: null },
    token: { type: String, default: null },
    systemToken: { type: String, default: null },
    // Plain string for now, matching the existing env-var pattern.
    // TODO (later phase): encrypt at rest. Do NOT invent an encryption scheme here.
    privateKey: { type: String, default: null },
    flowIds: {
      signIn: { type: String, default: null },
      doctorDetails: { type: String, default: null },
      ascvd: { type: String, default: null },
      copd: { type: String, default: null },
      gerd: { type: String, default: null },
      gerdFssg: { type: String, default: null },
      osdi: { type: String, default: null },
      bfi: { type: String, default: null },
      iron: { type: String, default: null },
      lesio: { type: String, default: null },
      lesioHindi: { type: String, default: null },
    },
    mongoUri: { type: String, required: true },
    dbName: { type: String, default: null },
    isActive: { type: Boolean, default: true },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Company || mongoose.model("Company", companySchema);
