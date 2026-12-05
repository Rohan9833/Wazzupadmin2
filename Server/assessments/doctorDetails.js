// assessments/doctorDetails — split from AdminController (phase 2, no behaviour change)
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");
const { generateSessionSummaryPdf } = require("../lib/sessionSummaryPdf");

const addDoctorDetails = async (req, res) => {
  console.log("Incoming encrypted body:", req.body);
  const { getModels } = require('../config/multidb');
  const tenant = await resolveTenantByMode(req.query.mode);
  const mode = tenant.slug === 'company' ? 'company' : 'demo'; // legacy compat
  const { MrModel, Whatsapp, DoctorConsent } = getModels(tenant);
  try {
    const tenant = await resolveTenantByMode(req.query.mode);
    const mode = tenant.slug === 'company' ? 'company' : 'demo'; // legacy compat
    const { decryptedBody, aesKeyBuffer, initialVectorBuffer } = m_flowCrypto.decryptRequest(
      req.body,
      m_flowCrypto.getPrivateKey(tenant)
    );
    const { version, action, flow_token } = decryptedBody;

    // Handle ping
    if (action === "ping") {
      const response = m_flowCrypto.encryptResponse(
        { version, data: { status: "active" } },
        aesKeyBuffer,
        initialVectorBuffer
      );
      return res.send(response);
    }

    if (flow_token === "DoctorDetails") {
      if (action === "INIT") {
        const response = m_flowCrypto.encryptResponse(
          {
            ...SCREEN_RESPONSES.DOCTOR_DETAILS,
            data: {
              ...SCREEN_RESPONSES.DOCTOR_DETAILS.data,
              is_location_enabled: false,
            },
          },
          aesKeyBuffer,
          initialVectorBuffer
        );
        return res.send(response);
      }

      // In addDoctorDetails function, replace storage section with:
      if (action === "data_exchange") {
        const formData = decryptedBody.data;

        // Validate doctor details (keep existing validation)
        if (
          !formData?.docName ||
          !formData?.docCode ||
          !formData?.docPhone ||
          !formData?.docSpec ||
          !formData?.docCity
        ) {
          const errorResponse = m_flowCrypto.encryptResponse(
            {
              screen: "ERROR_SCREEN",
              data: { message: "All fields are required" },
            },
            aesKeyBuffer,
            initialVectorBuffer
          );
          return res.send(errorResponse);
        }

        // 🔥 SIMPLIFIED STORAGE: Use global variable
        const sessionKey = `doctor_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`;

        console.log("📋 Storing Doctor details:", formData);

        // Store in global variable
        global.tempDoctorStore = global.tempDoctorStore || [];
        global.tempDoctorStore.push({
          sessionKey,
          formData,
          timestamp: new Date(),
          status: "data_submitted",
        });

        // Keep only last 10 entries
        if (global.tempDoctorStore.length > 10) {
          global.tempDoctorStore = global.tempDoctorStore.slice(-10);
        }

        console.log("✅ Doctor details stored successfully");

        // Return success response
        const successResponse = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: { message: "Doctor details saved successfully!" },
          },
          aesKeyBuffer,
          initialVectorBuffer
        );
        return res.send(successResponse);
      }
    }

    // fallback invalid
    const errorResponse = m_flowCrypto.encryptResponse(
      {
        screen: "ERROR_SCREEN",
        data: { message: "Invalid request" },
      },
      aesKeyBuffer,
      initialVectorBuffer
    );
    return res.send(errorResponse);
  } catch (error) {
	  console.error("Decryption keys:", aesKeyBuffer, initialVectorBuffer);
    console.error("Error in DoctorDetails:", error);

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
      return res.status(500).json({
        success: false,
        message: "Internal Server Error",
        error: encryptionError.message,
      });
    }

    return res.status(500).send(response);
  }
};

const sendDoctorDetailsFlow = async (recipientPhoneNumber, profile, creds = {}, bodyText = "Please fill doctor details to continue.") => {
   const { getModels } = require('../config/multidb');
  const isCompany = creds.mode === 'company';
  
  const FLOW_ID = creds.flowIds?.doctorDetails || (isCompany ? "4260300024228310" : "2026166641470679");
  const flowToken = "DoctorDetails";
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const SYSTEMTOKEN = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const { Whatsapp } = getModels(creds.tenant || (isCompany ? 'company' : 'demo')); // ← correct DB

  const messagePayload = {
    messaging_product: "whatsapp",
    to: recipientPhoneNumber,
    type: "interactive",
    interactive: {
      type: "flow",
      header: {
        type: "text",
        text: `Welcome ${profile}`
      },
      body: { text: bodyText },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_id: FLOW_ID,
          flow_cta: "Fill Doctor Details",
          flow_token: flowToken,
          flow_action: "navigate",
        },
      },
    },
  };

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      messagePayload,
      {
        headers: {
          Authorization: `Bearer ${SYSTEMTOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );

    console.log("✅ Flow sent successfully:", response.data);
    
    // 🔥 ADD THIS - Save flow message to database
    const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 Flow message sent - ID: ${whatsappMessageId}`);
    
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Flow: Doctor Details`,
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
      { From: recipientPhoneNumber },
      {
        $push: { Messages: newMessage, msgCount: newMessage },
        $set: { lastTimeStamp: newMessage.timestamp }
      },
      { upsert: true, new: true }
    );
    
    console.log(`💾 Flow message saved to database`);
    
    return response.data;
  } catch (error) {
    console.error(
      "❌ Error sending flow:",
      error.response?.data || error.message
    );
  }
};

const handleNewDoctorWorkflow = async (phoneNumber, messages, value, creds = {}) => {
  try {
    console.log(`🔄 Processing new doctor workflow for ${phoneNumber}`);
    const { getModels } = require('../config/multidb');
    const { MrModel, DoctorConsent } = getModels(creds.tenant || creds.mode);
    const mrUser = await MrModel.findOne({ PhoneNo: phoneNumber });

    if (!mrUser) {
      await m_waSend.sendWhatsAppMessage(
        messages,
        value,
        `❌ **Error**\n\nUser not found. Please send #ASCVD to start again.`,
	 creds
      );
      return;
    }

    // Find active doctor and calculate session stats
    let activeDoctor = null;
    let sessionStats = { screened: 0, atRisk: 0 };

    if (Array.isArray(mrUser.DoctorDetails)) {
      for (let i = 0; i < mrUser.DoctorDetails.length; i++) {
        if (mrUser.DoctorDetails[i].active === true) {
          activeDoctor = mrUser.DoctorDetails[i];

          // 🔥 CALCULATE SESSION STATISTICS
          sessionStats.screened = activeDoctor.data
            ? activeDoctor.data.length
            : 0;
          sessionStats.atRisk = activeDoctor.data
            ? activeDoctor.data.filter((assessment) => {
                // Check if risk score is high (≥20% or riskCategory is HIGH)
                return (
                  assessment.riskScore >= 20 ||
                  assessment.riskCategory === "HIGH"
                );
              }).length
            : 0;

          // 🔥 SET SESSION END TIME
          mrUser.DoctorDetails[i].active = false;
          mrUser.DoctorDetails[i].sessionEndTime = new Date();

          break;
        }
      }
    }

    if (!activeDoctor) {
      await m_waSend.sendWhatsAppMessage(
        messages,
        value,
        `⚠️ **No Active Doctor**\n\nNo active doctor session found.`,
	creds
      );
      return;
    }

    // 🔥 CALCULATE SESSION DURATION AND FORMAT TIMES
    const startTime =
      activeDoctor.submittedAt || activeDoctor.addedAt || new Date();
    const endTime = new Date();
    const sessionDate = startTime.toLocaleDateString("en-IN", { timeZone: 'Asia/Kolkata' });
    const sessionStartTimeFormatted = startTime.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    });
    const sessionEndTimeFormatted = endTime.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    });

    console.log(`📋 Session ended for doctor: ${activeDoctor.doctorName}`);
    console.log(
      `📊 Session stats - Screened: ${sessionStats.screened}, At Risk: ${sessionStats.atRisk}`
    );

    // Save the session end
    await mrUser.save();
     
  try {
  const consentUpdateResult = await DoctorConsent.updateMany(
    { mrPhoneNumber: phoneNumber, isActive: true },
    { isActive: false, deactivatedAt: new Date(), deactivatedReason: 'New doctor added' }
  );
  console.log(`🔒 Deactivated ${consentUpdateResult.modifiedCount} doctor consents for MR: ${phoneNumber}`);
} catch (consentError) {
  console.error(`❌ Error deactivating doctor consents:`, consentError);
}


 // 🔥 SEND DETAILED SESSION SUMMARY

/*
await sendWhatsAppMessage(
  messages,
  value,
  `👨🏻‍⚕️ *Doctor Session Ended*\n\n📋 *Doctor Details:*\n• Name: ${activeDoctor.doctorName}\n• Speciality: ${activeDoctor.doctorSpeciality?.replace(/_/g, ' ').split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ')}\n• Mobile: ${activeDoctor.doctorPhoneNo}\n• Code: ${activeDoctor.doctorCode}\n\n 🗓️ *Session Details:*\n• Date: ${new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}\n• Start Time: ${new Date(activeDoctor.submittedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true })}\n• End Time: ${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true })}\n\n📊 *Assessment Summary:*\n• Screened: ${sessionStats.screened}\n• At Risk: ${sessionStats.atRisk}`,
creds
);*/
  // Text summary — used as the fallback if the PDF cannot be made, and
// its numbers feed the template body params.
   const summaryDetails = `📋 *Doctor Details:*\n• Name: ${activeDoctor.docName || activeDoctor.doctorName}\n• Speciality: ${(activeDoctor.docSpec || activeDoctor.doctorSpeciality)?.replace(/_/g, ' ').split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ') || 'Not Specified'}\n• Mobile: ${activeDoctor.docPhoneNo || activeDoctor.doctorPhoneNo}\n• Code: ${activeDoctor.docCode || activeDoctor.doctorCode}\n\n📅 *Session Details:*\n• Date: ${sessionDate}\n• Start Time: ${sessionStartTimeFormatted}\n• End Time: ${sessionEndTimeFormatted}\n\n📊 *Assessment Summary:*\n• Total Screened: ${sessionStats.screened}\n• At Risk Patients: ${sessionStats.atRisk}`;
   // Continue with new doctor flow — build the summary PDF first, then
   // send the session-end template (PDF header + Doctor Details flow
   // button), same pattern as the completion template.
   setTimeout(async () => {
     let pdf = null;
     try {
       pdf = await generateSessionSummaryPdf({
         doctor: {
           name: activeDoctor.docName || activeDoctor.doctorName,
           speciality: (activeDoctor.docSpec || activeDoctor.doctorSpeciality || "Not Specified").replace(/_/g, " "),
           phone: activeDoctor.docPhoneNo || activeDoctor.doctorPhoneNo,
           code: activeDoctor.docCode || activeDoctor.doctorCode,
         },
         sessionDate,
         startTime: sessionStartTimeFormatted,
         endTime: sessionEndTimeFormatted,
         screened: sessionStats.screened,
         atRisk: sessionStats.atRisk,
         patients: (activeDoctor.data || []).map((a) => ({
           patientId: a.patientId,
           type: a.type,
           riskScore: a.riskScore,
           riskCategory: a.riskCategory,
           severity: a.severity,
         })),
       });
       console.log(`✅ Session summary PDF ready: ${pdf.fileName}`);
     } catch (pdfError) {
       console.error("❌ Session summary PDF failed, falling back to text:", pdfError);
     }
     await m_waSend.sendSessionEndTemplate(phoneNumber, mrUser.MrName, {
       pdfUrl: pdf?.url || null,
       pdfFileName: pdf?.fileName || null,
       doctorName: activeDoctor.docName || activeDoctor.doctorName,
       screened: sessionStats.screened,
       atRisk: sessionStats.atRisk,
       summaryDetails,
     }, creds);
   }, 3000);
  } catch (error) {
    console.error("❌ Error in new doctor workflow:", error);

    await m_waSend.sendWhatsAppMessage(
      messages,
      value,
      `❌ **Error**\n\nSomething went wrong while ending doctor session. Please try again.`
    );
  }
};

Object.assign(module.exports, {
  addDoctorDetails,
  sendDoctorDetailsFlow,
  handleNewDoctorWorkflow
});
