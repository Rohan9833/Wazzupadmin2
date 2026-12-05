const mongoose = require('mongoose');

const DoctorConsentSchema = new mongoose.Schema({
  phoneNumber: {
    type: String,
    required: true,
   
  },
  doctorName: {
    type: String,
    required: true
  },
  companyName: {
    type: String,
    required: true
  },
  consentMessage: {
    type: String,
    required: true
  },
  consentGivenAt: {
    type: Date,
    default: Date.now
  },
  isActive: {
    type: Boolean,
    default: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  // NEW FIELDS FOR MR CONTEXT
  mrPhoneNumber: {
    type: String,
    required: true,
    index: true
  },
  consentStatus: {
    type: String,
    enum: ['pending', 'approved', 'declined'],
    default: 'pending'
  },
  uniqueConsentId: {
    type: String,
    required: true,
    unique: true,
    index: true
  }
});

// Index for finding consent by doctor + MR combination


const DoctorConsent = mongoose.model('DoctorConsent', DoctorConsentSchema);
module.exports = DoctorConsent;

