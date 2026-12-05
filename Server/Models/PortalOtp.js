// Models/PortalOtp.js — one-time login codes for the admin portal (NEW, portal chunk 1).
// Hashed at rest, 5-minute expiry, max 5 attempts, single use.
const mongoose = require("mongoose");

const portalOtpSchema = new mongoose.Schema(
  {
    mobile: { type: String, required: true, index: true },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    used: { type: Boolean, default: false },
  },
  { timestamps: true }
);

portalOtpSchema.index({ mobile: 1, createdAt: -1 });

module.exports = mongoose.models.PortalOtp || mongoose.model("PortalOtp", portalOtpSchema);