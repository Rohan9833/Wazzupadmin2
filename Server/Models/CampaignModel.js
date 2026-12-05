const mongoose = require("mongoose");

const CampaignData = new mongoose.Schema(
  {
    CampainName: String,
    TemplateName: String,
    ScheduledDate: String,
    ScheduledTime: String,
    MessageFrom: String,
    ContactNo: [],
    status: {
      type: Boolean,
      default: true,
    },
    CampaignDetails: [
      {
        ContactNo: String,
        status: {
          type: String,
          default: "sent",
        },
        timestamp: String,
        statusId: String,
        FailureReason: String,
        //FailureCount: Number
	 FailureCount: Number,
        sentVia: { type: String, default: null }, // "mm_lite" | "cloud_api" | null
      },
    ],
    RetryContacts:[],
    CampainCompleted: String,
    ModifiedCampaignCompleted: String
  },
  { timestamps: true }
);

module.exports = mongoose.model("Campaign", CampaignData);
