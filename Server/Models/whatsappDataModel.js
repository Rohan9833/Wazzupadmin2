const mongoose = require("mongoose");
 
const MessageSubSchema = new mongoose.Schema({
  timestamp: String,
  body: String,
  id: String,
  userType: String,
  statusId: String,
  status: String, // 🔥 REMOVE ENUM - just keep it as String
  // 🔥 PRICING FIELDS
  messageCategory: {
    type: String,
    default: null
  },
  conversationOrigin: {
    type: String,
    default: null
  },
  isBillable: {
    type: Boolean,
    default: null
  },
  conversationId: String,
  pricingModel: String,
  isFreeMessage: {
    type: Boolean,
    default: null
  },
  messageCharge: {
    type: Number,
    default: 0
  },
  pricingUpdated: {
    type: Boolean,
    default: false
//  }
 },
  sentVia: { type: String, default: null }
}, { _id: false });
 
const whatsappModel = new mongoose.Schema(
  {
    From: String,
    To: String,
    profile: String,
    lastTimeStamp: String,
    msgCount: [],
    adminReadLast: {
      type: Boolean,
      default: true,
    },
  Messages: [
  {
    _id: { type: mongoose.Schema.Types.ObjectId },
    timestamp: String,
    body: String,
    status: String,
    id: String,
    userType: String,
    statusId: String,
    replyId: String,
    messageCategory: String,
    conversationOrigin: String,
    isBillable: Boolean,
    conversationId: String,
    pricingModel: String,
    isFreeMessage: Boolean,
    messageCharge: { type: Number, default: 0 },
    pricingUpdated: { type: Boolean, default: false },
	      sentVia: { type: String, default: null }, // "mm_lite" | "cloud_api" | null
    msgType: [MessageSubSchema],
    interactiveMsg: {
      type: mongoose.Schema.Types.Mixed, // ✅ Allow any structure
      default: {}
    }
  }
],

    tags: [],
    Name: String,
    CompanyName: String,
    Designation: String,
    PersonalEmail: String,
    CompanyEmail: String,
    GroupName: [],
    CampaignDetails: [
      {
        campaignName: String,
        Templatename: String,
        status: {
          type: String,
          default: "sent",
        },
        statusId: String,
        timestamp: String,
        FailureReason: String,
        //FailureCount: Number
	FailureCount: Number,
        sentVia: { type: String, default: null }, // "mm_lite" | "cloud_api" | null
      },
    ],
  },
  { timestamps: true }
);


// ============================================================================
// DATABASE INDEXES FOR PERFORMANCE OPTIMIZATION
// These indexes speed up WhatsApp analytics queries from 50+ seconds to 2-5 seconds
// ============================================================================

// Index 1: Compound index for phone number filtering
whatsappModel.index({ From: 1, To: 1 }, { name: 'from_to_idx' });

// Index 2-6: Individual field indexes for message filtering
whatsappModel.index({ 'Messages.timestamp': 1 }, { name: 'messages_timestamp_idx' });
whatsappModel.index({ 'Messages.timestampNum': 1 }, { name: 'messages_timestampnum_idx' });
whatsappModel.index({ 'Messages.status': 1 }, { name: 'messages_status_idx' });
whatsappModel.index({ 'Messages.userType': 1 }, { name: 'messages_usertype_idx' });
whatsappModel.index({ 'Messages.isFreeMessage': 1 }, { name: 'messages_freemsg_idx' });

// Index 7: Compound index for analytics aggregation pipeline (most important)
whatsappModel.index(
  { 
    From: 1, 
    To: 1, 
    'Messages.timestamp': 1,
    'Messages.userType': 1 
  }, 
  { name: 'analytics_compound_idx' }
);




const Whatsapp = mongoose.model("whatsappModel", whatsappModel);
 
module.exports = Whatsapp;

