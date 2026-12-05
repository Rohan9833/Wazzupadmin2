// models/Flow.js
const mongoose = require("mongoose");

const flowSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    default: "Untitled Flow"
  },
  description: String,
  nodes: Array,
  edges: Array,
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Admin",
    required: true
  },
  isActive: {
    type: Boolean,
    default: false
  },
  webhookUrl: String,
  metadata: {
    lastExported: Date,
    validationWarnings: [String]
  }
}, { timestamps: true });

module.exports = mongoose.model("Flow", flowSchema);
