// assessments/common — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_flowCrypto = require("../lib/flowCrypto");

const handleCreateFraminghamRiskScore = async (req, res) => {
  try {
    const tenant = await resolveTenantByMode(req.query.mode);
    const mode = tenant.slug === 'company' ? 'company' : 'demo'; // legacy compat
    const { decryptedBody, aesKeyBuffer, initialVectorBuffer } = m_flowCrypto.decryptRequest(
      req.body,
      m_flowCrypto.getPrivateKey(tenant)
    );
    const { version, action, flow_token } = decryptedBody;

    // Handle ping request
    if (action === "ping") {
      const response = m_flowCrypto.encryptResponse(
        { version, data: { status: "active" } },
        aesKeyBuffer,
        initialVectorBuffer
      );
      return res.send(response);
    }

    // fallback invalid request
    const errorResponse = m_flowCrypto.encryptResponse(
      {
        screen: "ERROR_SCREEN",
        data: { message: "Invalid request" },
      },
      aesKeyBuffer,
      initialVectorBuffer
    );
    return res.status(400).send(errorResponse);
  } catch (error) {
    console.error("Error in CreateImage:", error);

    let response;
    try {
      response = m_flowCrypto.encryptResponse(
        {
          screen: "ERROR_SCREEN",
          data: { message: "Internal Server Error" },
        },
        aesKeyBuffer,
        initialVectorBuffer
      );
    } catch (encryptionError) {
      // fallback if encryption itself fails
      return res.status(500).json({
        success: false,
        message: "Internal Server Error",
        error: encryptionError.message,
      });
    }

    return res.status(500).send(response);
  }
};

const sendTransactionalPdfToPatient = async (
  patientPhone,
  pdfUrl,
  fileName,
  participantName = "001"
) => {
  // Clean phone number - ensure proper format
  let cleanPhone = patientPhone.replace(/[^\d]/g, "");
  if (cleanPhone.length === 10) {
    cleanPhone = "91" + cleanPhone;
  } else if (!cleanPhone.startsWith("91")) {
    cleanPhone = "91" + cleanPhone;
  }

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: cleanPhone,
        type: "template",
        template: {
          name: "patient_medical_report", // 🔥 Your approved template name
          language: {
            code: "en_US",
          },
          components: [
            {
              type: "header",
              parameters: [
                {
                  type: "document",
                  document: {
                    link: pdfUrl,
                    filename: fileName,
                  },
                },
              ],
            },
            {
              type: "body",
              parameters: [
                {
                  type: "text",
                  text: participantName, // 🔥 This replaces {{1}} in your template
                },
              ],
            },
          ],
        },
      },
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );

     const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 Flow message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `AscvdPatientPdf`,
      id: whatsappMessageId,
      userType: "Admin",
      statusId: whatsappMessageId,
      status: "sent",
      messageCategory: null,
      conversationOrigin: null,
      isBillable: null,
      conversationId: null,
      pricingModel: null,
      isFreeMessage: null,
      messageCharge: 0,
      pricingUpdated: false
    };
    await Whatsapp.findOneAndUpdate(
      { From: cleanPhone },
      {
        $push: { Messages: newMessage, msgCount: newMessage },
        $set: { lastTimeStamp: newMessage.timestamp }
      },
      { upsert: true, new: true }
    );
    console.log(`💾 ascvd pt pdf message saved to database`);	  
    console.log(`✅ Template message sent to patient: ${cleanPhone}`);
    return { success: true, messageId: response.data.messages[0].id };
  } catch (error) {
    console.error(
      `❌ Error sending template to patient ${cleanPhone}:`,
      error.response?.data || error.message
    );
    return { success: false, error: error.message };
  }
};

const sendTransactionalPdfToDoctor = async (
  doctorPhone,
  pdfUrl,
  fileName,
  patientName = "001"
) => {
  // Clean phone number - ensure proper format
  let cleanPhone = doctorPhone.replace(/[^\d]/g, "");
  if (cleanPhone.length === 10) {
    cleanPhone = "91" + cleanPhone;
  } else if (!cleanPhone.startsWith("91")) {
    cleanPhone = "91" + cleanPhone;
  }

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: cleanPhone,
        type: "template",
        template: {
          name: "doctor_high_risk_alert", // 🔥 Your approved template name
          language: {
            code: "en_US", // Same as patient template
          },
          components: [
            {
              type: "header",
              parameters: [
                {
                  type: "document",
                  document: {
                    link: pdfUrl,
                    filename: fileName,
                  },
                },
              ],
            },
            {
              type: "body",
              parameters: [
                {
                  type: "text",
                  text: patientName, // 🔥 This replaces {{1}} in your doctor template
                },
              ],
            },
          ],
        },
      },
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );
  const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 Flow message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `AscvdDoctorPdf`,
      id: whatsappMessageId,
      userType: "Admin",
      statusId: whatsappMessageId,
      status: "sent",
      messageCategory: null,
      conversationOrigin: null,
      isBillable: null,
      conversationId: null,
      pricingModel: null,
      isFreeMessage: null,
      messageCharge: 0,
      pricingUpdated: false
    };
    await Whatsapp.findOneAndUpdate(
      { From: cleanPhone },
      {
        $push: { Messages: newMessage, msgCount: newMessage },
        $set: { lastTimeStamp: newMessage.timestamp }
      },
      { upsert: true, new: true }
    );
    console.log(`💾 ascvd doc pdf message saved to database`);
    console.log(`✅ Doctor high risk alert sent to: ${cleanPhone}`);
    return { success: true, messageId: response.data.messages[0].id };
  } catch (error) {
    console.error(
      `❌ Error sending doctor alert to ${cleanPhone}:`,
      error.response?.data || error.message
    );
    return { success: false, error: error.message };
  }
};

const isHighRisk = (riskScore) => {
  return riskScore >= 20; // High risk threshold
};

const getRiskCategory = (riskScore) => {
  if (riskScore < 5) return "LOW";
  if (riskScore < 7.5) return "BORDERLINE";
  if (riskScore < 20) return "INTERMEDIATE";
  return "HIGH";
};

const getActiveDoctor = (mrUser) => {
  if (!mrUser.DoctorDetails) return null;

  if (Array.isArray(mrUser.DoctorDetails)) {
    return mrUser.DoctorDetails.find((doctor) => doctor.active === true);
  } else {
    return mrUser.DoctorDetails.active === true ? mrUser.DoctorDetails : null;
  }
};

const getPatientId = (
  calculationResponse,
  pdfResponse,
  patientPhoneNo = null
) => {
  // Priority 1: From calculation response
  if (calculationResponse?.data?.participant_id) {
    console.log(
      `👤 Using Patient ID from calculation: ${calculationResponse.data.participant_id}`
    );
    return calculationResponse.data.participant_id;
  }

  // Priority 2: From PDF filename
  if (pdfResponse?.data?.fileName) {
    const extractedId = extractPatientIdFromPdfName(pdfResponse.data.fileName);
    if (extractedId && extractedId !== "#001") {
      console.log(`👤 Using Patient ID from PDF name: ${extractedId}`);
      return extractedId;
    }
  }

  // Priority 3: From phone number
  if (patientPhoneNo && patientPhoneNo.length >= 10) {
    const phoneBasedId = `#${patientPhoneNo.slice(-4)}`;
    console.log(`👤 Using Patient ID from phone: ${phoneBasedId}`);
    return phoneBasedId;
  }

  // Priority 4: Fallback
  console.log(`👤 Using fallback Patient ID: #001`);
  return "#001";
};

const storeAssessmentContext = (phoneNumber, assessmentType) => {
  if (!global.assessmentContext) {
    global.assessmentContext = new Map();
  }
  global.assessmentContext.set(phoneNumber, {
    type: assessmentType,
    timestamp: new Date()
  });
  console.log(`📝 Stored assessment context: ${phoneNumber} -> ${assessmentType}`);
};

const getAssessmentContext = (phoneNumber) => {
  if (!global.assessmentContext) {
    return null;
  }
  const context = global.assessmentContext.get(phoneNumber);
  console.log(`📖 Retrieved assessment context: ${phoneNumber} -> ${context?.type || 'none'}`);
  return context?.type || null;
};

Object.assign(module.exports, {
  handleCreateFraminghamRiskScore,
  sendTransactionalPdfToPatient,
  sendTransactionalPdfToDoctor,
  isHighRisk,
  getRiskCategory,
  getActiveDoctor,
  getPatientId,
  storeAssessmentContext,
  getAssessmentContext
});
