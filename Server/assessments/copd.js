// assessments/copd — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_common = require("../assessments/common");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const createCopdFlow = async (req, res) => {
	console.log("Incoming encryptedddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd body:", req.body);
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

    if (flow_token === "COPD") {
      if (action === "INIT") {
        const response = m_flowCrypto.encryptResponse(
          {
            ...SCREEN_RESPONSES.USER_FORM,
            data: {
              ...SCREEN_RESPONSES.USER_FORM.data,
              is_location_enabled: false,
            },
          },
          aesKeyBuffer,
          initialVectorBuffer
        );
        return res.send(response);
      }

      if (action === "data_exchange") {
        const formData = decryptedBody.data;

        // Validation
        if (
          !formData?.cough ||
          !formData?.phlegm ||
          !formData?.chest_tightness ||
          !formData?.breathlessness ||
          !formData?.activities ||
          !formData?.confidence ||
          !formData?.sleep ||
          !formData?.energy
        ) {
          const errorResponse = m_flowCrypto.encryptResponse(
            {
              screen: "ERROR_SCREEN",
              data: { message: "All required fields must be completed" },
            },
            aesKeyBuffer,
            initialVectorBuffer
          );
          return res.status(400).send(errorResponse);
        }

        // Store in global storage
        if (!global.tempCopdStore) {
          global.tempCopdStore = [];
        }

        global.tempCopdStore.push({
          sessionKey: `copd_${Date.now()}_${Math.random()
            .toString(36)
            .substr(2, 9)}`,
          formData: formData,
          status: "data_submitted",
          timestamp: new Date(),
        });

        console.log("📦 COPD form data stored:", formData);

        const successResponse = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: {
              message: "You've successfully submitted the COPD assessment!",
            },
          },
          aesKeyBuffer,
          initialVectorBuffer
        );
        return res.status(200).send(successResponse);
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
      return res.send(errorResponse);
    }
  } catch (error) {
	  console.error("Decryptionnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn keys:", aesKeyBuffer, initialVectorBuffer);
    console.error("Error in COPD flow:", error);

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

const sendCopdFlow = async (
  recipientPhoneNumber,
  patientName,
  messages,
  statuses,
  creds = {}
) => {
  const COPD_FLOW_ID = creds.flowIds?.copd || "1305315813914004";
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  try {
    console.log(
      `🔄 Starting COPD assessment for ${patientName} (${recipientPhoneNumber})`
    );
    console.log("statusesssss", statuses);
    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipientPhoneNumber,
        type: "interactive",
        interactive: {
          type: "flow",
          body: {
            text: "COPD Risk Assessment Initiated.",
          },

          action: {
            name: "flow",
            parameters: {
              flow_message_version: "3",
              flow_token: "COPD",
              flow_id: COPD_FLOW_ID, // 🔥 You'll need to add this constant
              flow_cta: "Fill Participant Details",
              flow_action: "navigate",
              flow_action_payload: {
                screen: "USER_FORM", // Based on your SCREEN_RESPONSES.USER_FORM
                data: {
                  patient_name: patientName,
                  phone_number: recipientPhoneNumber.replace(/^91/, ""), // Remove country code
                  timestamp: Date.now(),
                },
              },
            },
          },
        },
      },
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );

    console.log("✅ COPD flow sent successfully");

    // Log the message send for tracking
    console.log(
      `📋 COPD assessment initiated for: ${patientName} at ${recipientPhoneNumber}`
    );

 const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 Flow message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `**$$Interactive Flow$$**`,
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
      "❌ Error sending COPD flow:",
      error.response?.data || error.message
    );

    // Send error message as fallback
    await m_waSend.sendWhatsAppMessage(
      messages,
      statuses,
      `❌ **COPD Assessment Error**\n\nUnable to start COPD assessment. Please try again later or contact support.`
    );

    throw error;
  }
};

const calculateAndSendCopdPdf = async (
  actualFormData,
  mrUser,
  messages,
  from,
  patientPhoneNo = null
) => {
  try {
    console.log("🫁 Starting COPD calculation and PDF generation...");

    // Prepare data for API call (adapt based on your COPD form fields)
    const calculationData = {
      phone_number: from.slice(2, 12), // Remove country code (91)
      patient_name: mrUser.MrName, // Use MR name from database
      // 🔥 MAP COPD FORM FIELDS TO API FIELDS
      cough: actualFormData.cough,
      phlegm: actualFormData.phlegm,
      chest_tightness: actualFormData.chest_tightness,
      breathlessness: actualFormData.breathlessness,
      activities: actualFormData.activities,
      confidence: actualFormData.confidence,
      sleep: actualFormData.sleep,
      energy: actualFormData.energy,
    };

    console.log("📊 Sending COPD calculation data:", calculationData);

    // Step 1: Calculate COPD Risk
    const calculationResponse = await axios.post(
      "https://risk.assessment2.digilateral.com/api/COPD/calculate",
      calculationData,
      {
        headers: {
          "Content-Type": "application/json",
        },
        timeout: 30000, // 30 seconds timeout
      }
    );

    if (calculationResponse.status === 201 && calculationResponse.data.id) {
      console.log(
        "✅ COPD calculation successful, ID:",
        calculationResponse.data.id
      );
      console.log("Getting COPD Risk Score", calculationResponse.data);

      const riskScore = calculationResponse.data.copd_total_score;
      const riskCategory = getCopdRiskCategory(riskScore); // You'll need this helper function
      const patientId = m_common.getPatientId(calculationResponse, null, patientPhoneNo);
      const activeDoctor = m_common.getActiveDoctor(mrUser);

      console.log(`📊 COPD Risk Score: ${riskScore} (${riskCategory})`);
      console.log(`👤 Patient ID: ${patientId}`);

      // Step 2: Generate Patient PDF (Always)
      console.log("📄 Generating patient COPD PDF report...");

      const pdfResponse = await axios.get(
        `https://risk.assessment2.digilateral.com/api/COPD/generatePdf?id=${calculationResponse.data.id}&logo=false`,
        {
          timeout: 30000, // 30 seconds for PDF generation
        }
      );

      if (pdfResponse.data && pdfResponse.data.fileName) {
        console.log(
          "✅ Patient COPD PDF generated successfully:",
          pdfResponse.data.fileName
        );

        const patientPdfUrl = `https://risk.assessment2.digilateral.com/pdfs/${pdfResponse.data.fileName}`;

        // Send patient PDF to MR
        await m_waSend.sendWhatsAppDocument(
          from,
          patientPdfUrl,
          pdfResponse.data.fileName,
          messages
        );

        // Send patient PDF to patient (if phone provided)
        if (patientPhoneNo && patientPhoneNo.length >= 10) {
          console.log(`📞 Sending COPD PDF to patient: ${patientPhoneNo}`);

          const patientSuccess = await sendTransactionalCopdPdfToPatient(
            // You'll need this function
            patientPhoneNo,
            patientPdfUrl,
            pdfResponse.data.fileName,
            patientId
          );

          if (patientSuccess.success) {
            console.log("Patient Notified!!")
          }
        } else {
          console.log(
            "📞 No patient phone provided, skipping COPD patient notification"
          );
        }

        // Step 3: Generate Doctor PDF (Only for High Risk)
        if (isCopdHighRisk(riskScore)) {
          // You'll need this helper function
          if (activeDoctor && activeDoctor.doctorPhoneNo) {
            console.log(
              `🚨 HIGH COPD RISK DETECTED - Generating doctor PDF...`
            );

            try {
              // 🔥 GENERATE SEPARATE DOCTOR PDF WITH LOGO
              const doctorPdfResponse = await axios.get(
                `https://risk.assessment2.digilateral.com/api/COPD/generatePdf?id=${calculationResponse.data.id}&logo=true`,
                {
                  timeout: 30000, // 30 seconds for doctor PDF generation
                }
              );

              if (doctorPdfResponse.data && doctorPdfResponse.data.fileName) {
                console.log(
                  "✅ Doctor COPD PDF generated successfully:",
                  doctorPdfResponse.data.fileName
                );

                const doctorPdfUrl = `https://risk.assessment2.digilateral.com/pdfs/${doctorPdfResponse.data.fileName}`;

                // Send doctor PDF via template
                console.log(
                  `🚨 Sending doctor COPD PDF to: ${activeDoctor.doctorPhoneNo}`
                );

                const doctorSuccess = await sendDoctorCopdHighRiskAlert(
                  // You'll need this function
                  activeDoctor.doctorPhoneNo,
                  doctorPdfUrl,
                  doctorPdfResponse.data.fileName,
                  patientId
                );

                if (doctorSuccess.success) {
                    console.log("Doctor Notified!!");
                } else {
                  console.error("❌ Failed to send COPD doctor PDF");
                }
              } else {
                console.error("❌ COPD Doctor PDF generation failed");
              }
            } catch (doctorPdfError) {
              console.error(
                "❌ Error generating COPD doctor PDF:",
                doctorPdfError.message
              );

              // Fallback: Send patient PDF to doctor if doctor PDF fails
              console.log("🔄 Fallback: Sending patient COPD PDF to doctor...");

              const doctorFallbackSuccess = await sendDoctorCopdHighRiskAlert(
                activeDoctor.doctorPhoneNo,
                patientPdfUrl,
                pdfResponse.data.fileName,
                patientId
              );

              if (doctorFallbackSuccess.success) {
                /*await sendWhatsAppMessage(
                  messages,
                  null,
                  `🚨 **Doctor Notified (Fallback)**\n\nCOPD Participant ${patientId} identified at HIGH RISK.\nPatient PDF sent to Dr. ${activeDoctor.doctorName}\n\n⚠️ Note: Doctor-specific PDF generation failed, sent patient PDF instead.`
                );*/
              }
            }
          } else {
            console.log("⚠️ No active doctor found for COPD high risk alert");
          }
        } else {
          console.log(
            `✅ Normal COPD risk level (${riskScore}) - no doctor PDF needed`
          );
        }

        console.log("✅ COPD process completed successfully");

        return {
          success: true,
          calculationId: calculationResponse.data.id,
          patientId: patientId,
          riskScore: riskScore,
          riskCategory: riskCategory,
          pdfFileName: pdfResponse.data.fileName,
          pdfUrl: patientPdfUrl,
          patientNotified: !!patientPhoneNo,
          doctorNotified: isCopdHighRisk(riskScore) && !!activeDoctor,
        };
      } else {
        throw new Error(
          "COPD Patient PDF generation failed - no filename returned"
        );
      }
    } else {
      throw new Error(
        `COPD Calculation failed with status: ${calculationResponse.status}`
      );
    }
  } catch (error) {
    console.error("❌ COPD calculation/PDF error:", error.message);

    // Send error message to user
    await m_waSend.sendWhatsAppMessage(
      messages,
      null,
      `❌ **COPD Assessment Error**\n\nUnknown error identified.\n Please try again later.`
    );

    return {
      success: false,
      error: error.message,
      patientId: patientPhoneNo ? `#${patientPhoneNo.slice(-4)}` : "#001",
    };
  }
};

const COPD_IMPACT_TABLE = [
  {
    max: 10,
    category: "low",
    recommendation:
      "Smoking cessation, preventive care, reduced exposure to exacerbation risk factors, LAMA, LABA, and rescue inhalers. ICS can be considered in Group E patients with elevated blood eosinophils.",
  },
  {
    max: 20,
    category: "medium",
    recommendation:
      "Smoking cessation, preventive care, reduced exposure to exacerbation risk factors, LAMA, LABA, and rescue inhalers. ICS can be considered in Group E patients with elevated blood eosinophils. Consider referrals for pulmonary rehab and possible lung transplant evaluation.",
  },
  {
    max: 30,
    category: "high",
    recommendation:
      "Smoking cessation, preventive care, reduced exposure to exacerbation risk factors, LABA, LAMA, and rescue inhalers. ICS can be considered in Group E patients with elevated blood eosinophils. O2 supplementation if appropriate. Consider referrals for pulmonary rehab and possible lung transplant evaluation.",
  },
  {
    max: 40,
    category: "very high",
    recommendation:
      "Smoking cessation, preventive care, reduced exposure to exacerbation risk factors, LABA, LAMA, and rescue inhalers. ICS can be considered in Group E patients with elevated blood eosinophils. O2 supplementation if appropriate. Consider referrals for pulmonary rehab and possible lung transplant evaluation.",
  },
];

const getCopdRiskCategory = (riskScore) => {
  for (const impact of COPD_IMPACT_TABLE) {
    if (riskScore <= impact.max) {
      return impact.category.toUpperCase();
    }
  }
  return "VERY HIGH"; // Fallback for scores > 40
};

const isCopdHighRisk = (riskScore) => {
  const category = getCopdRiskCategory(riskScore);
  return category !== "LOW"; // 🔥 ONLY LOW RISK DOESN'T GO TO DOCTOR
};

const sendTransactionalCopdPdfToPatient = async (
  patientPhone,
  pdfUrl,
  fileName,
  participantName = "#001"
) => {
  // Clean phone number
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
          name: "copd_assessment_report", // 🔥 You'll need to create this template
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
                  text: participantName,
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
    console.log(`📤 template message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Template: Copd_patient_pdf`,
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
    console.log(`💾 copd patient pdf template message saved to database`);
    console.log(`✅ COPD template message sent to patient: ${cleanPhone}`);
    return { success: true, messageId: response.data.messages[0].id };
  } catch (error) {
    console.error(
      `❌ Error sending COPD template to patient ${cleanPhone}:`,
      error.response?.data || error.message
    );
    return { success: false, error: error.message };
  }
};

const sendDoctorCopdHighRiskAlert = async (
  doctorPhone,
  pdfUrl,
  fileName,
  patientName = "#001"
) => {
  // Clean phone number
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
		name: "doctor_copd_risk_alert", // 🔥 You'll need to create this template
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
                  text: patientName,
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
    console.log(`📤 template message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Template: Copd_doctor_pdf`,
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
    console.log(`💾 copd doctor pdf template message saved to database`);

    console.log(`✅ COPD doctor alert sent to: ${cleanPhone}`);
    return { success: true, messageId: response.data.messages[0].id };
  } catch (error) {
    console.error(
      `❌ Error sending COPD doctor alert to ${cleanPhone}:`,
      error.response?.data || error.message
    );
    return { success: false, error: error.message };
  }
};

Object.assign(module.exports, {
  createCopdFlow,
  sendCopdFlow,
  calculateAndSendCopdPdf,
  COPD_IMPACT_TABLE,
  getCopdRiskCategory,
  isCopdHighRisk,
  sendTransactionalCopdPdfToPatient,
  sendDoctorCopdHighRiskAlert
});
