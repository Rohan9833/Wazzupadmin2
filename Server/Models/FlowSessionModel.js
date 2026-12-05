// models/FlowSession.js
const mongoose = require("mongoose");

const flowSessionSchema = new mongoose.Schema({
  isComplete: { type: Boolean, default: false },
  phoneNumber: {
    type: String,
    required: true,
    unique: true
  },
  flowId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Flow",
    required: true
  },
  currentNodeId: {
    type: String, // Node ID from the flow
  },
  lastResponse: {
    type: String, // Last user response
  },
  sessionData: {
    type: Map, // Store any session-specific data
    of: mongoose.Schema.Types.Mixed,
    default: new Map()
  },
  responses: [
    {
      nodeId: String,
      question: String,
      answer: String,
      respondedAt: { type: Date, default: Date.now }
    }
  ],
  startedAt: {
    type: Date,
    default: Date.now
  },
  lastActivity: {
    type: Date,
    default: Date.now,
    index: { expires: 86400 } 
  },
  isActive: {
    type: Boolean,
    default: true
  },
  
  // 🔥 NEW FIELDS FOR ASCVD FLOW SUPPORT (without breaking existing logic)
  flowToken: {
    type: String, // For WhatsApp Flow identification (ASCVD, COPD, etc.)
    sparse: true  // Allows null values and doesn't require uniqueness
  },
  status: {
    type: String,
    enum: ['initiated', 'data_submitted', 'processed', 'active', 'completed'],
    default: 'active' // Keep existing default behavior
  },
  actualFormData: {
    type: mongoose.Schema.Types.Mixed, // Store actual form submission data
    default: null
  },
  submittedAt: {
    type: Date,
    default: null
  },
  expiresAt: {
    type: Date,
    default: null // Optional expiration for temporary data
  }
}, { 
  timestamps: true,
  // TTL index to automatically clean up old sessions (24 hours)
  expireAfterSeconds: 86400
});

// Index for efficient queries (keeping existing indexes)
flowSessionSchema.index({ phoneNumber: 1 }, { unique: true });
flowSessionSchema.index({ flowId: 1 });
flowSessionSchema.index({ lastActivity: 1 });

// 🔥 NEW INDEXES for ASCVD flow queries
flowSessionSchema.index({ flowToken: 1 });
flowSessionSchema.index({ status: 1 });
flowSessionSchema.index({ phoneNumber: 1, flowToken: 1 });

// Update lastActivity on save (keeping existing pre-save logic)
flowSessionSchema.pre('save', function(next) {
  this.lastActivity = new Date();
  next();
});

module.exports = mongoose.model("FlowSession", flowSessionSchema);

