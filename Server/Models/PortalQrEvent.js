const mongoose = require("mongoose");

// One row per QR-code PDF download hit, sent by the risk-assessment (MySQL) server.
// calculationId = the MySQL assessment id, which Mongo stores as data[].calculationId.
const schema = new mongoose.Schema(
  {
    assessment: { type: String, default: "" }, // ASCVD | FSSG | COPD | BFI | OSDI ...
    calculationId: { type: String, required: true },
    participantId: { type: String, default: "" },
    mrPhone: { type: String, default: "" },
    source: { type: String, default: "qr" },
    at: { type: Date, default: Date.now },
    ip: { type: String, default: "" },
    ua: { type: String, default: "" },
  },
  { timestamps: false }
);
schema.index({ calculationId: 1, at: 1 });
schema.index({ at: 1 });

module.exports = mongoose.models.PortalQrEvent || mongoose.model("PortalQrEvent", schema);