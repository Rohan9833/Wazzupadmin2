const mongoose = require("mongoose");


const MrSchema = new mongoose.Schema({
    MrId: String,
    MrName: String,
    Password: String,
    CompanyName: String,
    PhoneNo: String,
    sessionData: {
    loginTime: { type: Date, default: null },
    expiryTime: { type: Date, default: null },
    isActive: { type: Boolean, default: false }
    },
    DoctorDetails: [
    {
      doctorName: String,
      doctorCode: String,
      doctorPhoneNo: String,
      doctorSpeciality: String,
      doctorCity: String,
      active: { type: Boolean, default: true },
      submittedAt: {
         type: Date,
         default: Date.now,
      },
     
      data: [
        {
          type: {
            type: String, // e.g. "ascvd", etc. (so you can extend later)
            required: true,
          },
          submittedAt: {
            type: Date,
            default: Date.now,
          },
          timestamp: String, // WhatsApp message timestamp
          formData: mongoose.Schema.Types.Mixed, // store full form data
          patientPhoneNo: String,
          riskScore: Number,
          riskCategory: String,
          patientPhoneNo: String,
          riskScore: Number,
          riskCategory: String,
          patientId: String,
          calculationId: String,
          pdfUrl: String,
          pdfFileName: String,
          patientNotified: Boolean,
          doctorNotified: Boolean,
          status: String,
        },
      ],
    },
  ]
});

const MrModel = mongoose.model("Mr",MrSchema);

module.exports = MrModel;


