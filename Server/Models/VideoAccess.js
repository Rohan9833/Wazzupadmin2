const mongoose = require('mongoose');

const VideoAccessSchema = new mongoose.Schema({
  phoneNumber: String,
  ipAddress: String,
  uniqueToken: String,
  deviceSessionToken: String, // NEW: Unique session for device
  viewCount: Number,
  maxViews: Number,
  isActive: Boolean,
    expiresAt: { 
    type: Date, 
    default: () => new Date(Date.now() + 24*60*60*1000) // 🔥 ADD DEFAULT: 24 hours from now
  },
  firstAccessTime: Date, // NEW: Track first access
  viewHistory: [{
    viewedAt: Date,
    ipAddress: String,
    userAgent: String
  }]
});// Auto-delete expired records

//VideoAccessSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const VideoAccess = mongoose.model('VideoAccess', VideoAccessSchema);
module.exports = VideoAccess;

