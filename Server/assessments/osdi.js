// assessments/osdi — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const socket = require("../WebSocket");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_common = require("../assessments/common");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const createOsdiFlow = async (req, res) => {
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
 
    if (flow_token === "OSDI") {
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
  !formData?.light_sensitivity ||
  !formData?.gritty_eyes ||
  !formData?.painful_eyes ||
  !formData?.blurred_vision ||
  !formData?.poor_vision ||
  !formData?.reading_problems ||
  !formData?.night_driving_problems ||
  !formData?.computer_problems ||
  !formData?.tv_problems ||
  !formData?.windy_conditions ||
  !formData?.low_humidity ||
  !formData?.air_conditioning
)
 {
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
 
        // Store in global storage (like COPD)
        if (!global.tempOsdiStore) {
        global.tempOsdiStore = [];
      }

      global.tempOsdiStore.push({
        sessionKey: `osdi_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`,
        formData: formData,
        status: "data_submitted",
        timestamp: new Date(),
      });

      console.log("📦 OSDI form data stored:", formData);

      const successResponse = m_flowCrypto.encryptResponse(
        {
          screen: "COMPLETE",
          data: {
            message: "You've successfully submitted the OSDI assessment!",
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
    console.error("Error in OSDI flow:", error);
 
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

const sendOsdiFlow = async (recipientPhoneNumber, profile, creds = {}) => {
  const io = socket.getIo();
  const FLOW_ID = creds.flowIds?.osdi || "1571557380891476"; // Replace with actual Flow ID
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const flowToken = "OSDI";
 
  const messagePayload = {
    messaging_product: "whatsapp",
    to: recipientPhoneNumber,
    type: "interactive",
    interactive: {
      type: "flow",
      body: {
        text: "OSDI Risk Assessment Initiated.",
      },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_id: FLOW_ID,
          flow_cta: "Fill Participant Details",
          flow_token: flowToken,
          flow_action: "navigate", // 👈 string, not object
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
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );
 
    console.log("✅ OSDI Flow sent successfully:", response.data);
     const whatsappMessageId = response.data.messages[0].id;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const newMessage = {
      timestamp,
      body: "**$$Interactive Flow$$**",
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
      pricingUpdated: false,
      interactiveMsg: {
        type: "flow",
        body: {
          text: "OSDI risk calculator initiated.",
        },
        buttons: [{ text: "Fill particiapnt details" }],
      },
    };
 
    let existingDoc = await Whatsapp.findOne({ From: recipientPhoneNumber });
    if (existingDoc) {
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    } else {
      const data = await Whatsapp.create({
        profile,
        From: recipientPhoneNumber,
        lastTimeStamp: timestamp,
        To: recipientPhoneNumber,
        Messages: [newMessage],
        msgCount: [newMessage],
      });
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
 
    return response.data;
  } catch (error) {
    console.error(
      "❌ Error sending OSDI flow:",
      error.response?.data || error.message
    );
  }
};

const sendTransactionalOsdiPdfToPatient = async (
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
          name: "osdi_assessment_report ", // 🔥 Your approved template name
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

const sendDoctorOsdiHighSeverityAlert = async (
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
          name: "doctor_osdi_high_risk_alert", // 🔥 Your approved template name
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

const calculateAndSendOsdiPdf = async (
  actualFormData,
  mrUser,
  messages,
  from,
  patientPhoneNo = null
) => {
  try {
    console.log("👁️ Starting OSDI calculation and PDF generation...");

    // Prepare data for API call
    const calculationData = {
      phone_number: from.slice(2, 12), // Remove country code (91)
      // Individual OSDI scores (0-4)
      light_sensitivity: Number(actualFormData.light_sensitivity || actualFormData.q1_light_sensitivity),
      gritty_eyes: Number(actualFormData.gritty_eyes || actualFormData.q2_gritty_eyes),
      painful_eyes: Number(actualFormData.painful_eyes || actualFormData.q3_painful_eyes),
      blurred_vision: Number(actualFormData.blurred_vision || actualFormData.q4_blurred_vision),
      poor_vision: Number(actualFormData.poor_vision || actualFormData.q5_poor_vision),
      reading_problems: Number(actualFormData.reading_problems || actualFormData.q6_reading),
      night_driving_problems: Number(actualFormData.night_driving_problems || actualFormData.q7_driving_night),
      computer_problems: Number(actualFormData.computer_problems || actualFormData.q8_computer),
      tv_problems: Number(actualFormData.tv_problems || actualFormData.q9_watching_tv),
      windy_conditions: Number(actualFormData.windy_conditions || actualFormData.q10_windy),
      low_humidity: Number(actualFormData.low_humidity || actualFormData.q11_low_humidity),
      air_conditioning: Number(actualFormData.air_conditioning || actualFormData.q12_air_conditioned),
    };

    console.log("📊 Sending OSDI calculation data:", calculationData);

    // Step 1: Calculate OSDI Score
    const calculationResponse = await axios.post(
      "https://risk.assessment2.digilateral.com/api/OSDI/calculate",
      calculationData,
      {
        headers: {
          "Content-Type": "application/json",
        },
        timeout: 30000, // 30 seconds timeout
      }
    );

	  console.log("OSDI CALCULATION RESPONSEEE",calculationResponse )
    if (calculationResponse.status === 201 && calculationResponse.data.id) {
      console.log(
        "✅ OSDI calculation successful, ID:",
        calculationResponse.data.id
      );
      console.log("Getting OSDI Score", calculationResponse.data);

      const osdiScore = calculationResponse.data.osdi_overall_score;
      const osdiCategory = getOsdiSeverityCategory(osdiScore);
      const patientId = m_common.getPatientId(calculationResponse, null, patientPhoneNo);
      const activeDoctor = m_common.getActiveDoctor(mrUser);

      console.log(`📊 OSDI Score: ${osdiScore} (${osdiCategory})`);
      console.log(`👤 Patient ID: ${patientId}`);

      // Step 2: Generate Patient PDF (Always)
      console.log("📄 Generating patient OSDI PDF report...");

      const pdfResponse = await axios.get(
        `https://risk.assessment2.digilateral.com/api/OSDI/generatePdf?id=${calculationResponse.data.id}`,
        {
          timeout: 30000, // 30 seconds for PDF generation
        }
      );

      if (pdfResponse.data && pdfResponse.data.fileName) {
        console.log(
          "✅ Patient OSDI PDF generated successfully:",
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
          console.log(`📞 Sending OSDI PDF to patient: ${patientPhoneNo}`);

          const patientSuccess = await sendTransactionalOsdiPdfToPatient(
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
            "📞 No patient phone provided, skipping OSDI patient notification"
          );
        }

        // Step 3: Generate Doctor PDF (Only for Moderate to Severe Dry Eye)
        if (isOsdiHighSeverity(osdiScore)) {
          if (activeDoctor && activeDoctor.doctorPhoneNo) {
            console.log(
              `🚨 HIGH OSDI SEVERITY DETECTED - Generating doctor PDF...`
            );

            try {
              // 🔥 GENERATE SEPARATE DOCTOR PDF WITH LOGO
              const doctorPdfResponse = await axios.get(
                `https://risk.assessment2.digilateral.com/api/OSDI/generateDocPdf?id=${calculationResponse.data.id}`,
                {
                  timeout: 30000, // 30 seconds for doctor PDF generation
                }
              );

              if (doctorPdfResponse.data && doctorPdfResponse.data.fileName) {
                console.log(
                  "✅ Doctor OSDI PDF generated successfully:",
                  doctorPdfResponse.data.fileName
                );

                const doctorPdfUrl = `https://risk.assessment2.digilateral.com/pdfs/${doctorPdfResponse.data.fileName}`;

                // Send doctor PDF via template
                console.log(
                  `🚨 Sending doctor OSDI PDF to: ${activeDoctor.doctorPhoneNo}`
                );

                const doctorSuccess = await sendDoctorOsdiHighSeverityAlert(
                  activeDoctor.doctorPhoneNo,
                  doctorPdfUrl,
                  doctorPdfResponse.data.fileName,
                  patientId
                );

                if (doctorSuccess.success) {
                  /*await sendWhatsAppMessage(
                    messages,
                    null,
                    `🚨 **Doctor Notified**\n\nOSDI Participant ${patientId} identified with HIGH SEVERITY.\nDoctor PDF sent to Dr. ${activeDoctor.doctorName} on ${activeDoctor.doctorPhoneNo}\n\n📋 Patient PDF: ${pdfResponse.data.fileName}\n📋 Doctor PDF: ${doctorPdfResponse.data.fileName}`
                  );*/
                } else {
                  console.error("❌ Failed to send OSDI doctor PDF");
                }
              } else {
                console.error("❌ OSDI Doctor PDF generation failed");
              }
            } catch (doctorPdfError) {
              console.error(
                "❌ Error generating OSDI doctor PDF:",
                doctorPdfError.message
              );

              // Fallback: Send patient PDF to doctor if doctor PDF fails
              console.log("🔄 Fallback: Sending patient OSDI PDF to doctor...");

              const doctorFallbackSuccess = await sendDoctorOsdiHighSeverityAlert(
                activeDoctor.doctorPhoneNo,
                patientPdfUrl,
                pdfResponse.data.fileName,
                patientId
              );

              if (doctorFallbackSuccess.success) {
                /*await sendWhatsAppMessage(
                  messages,
                  null,
                  `🚨 **Doctor Notified (Fallback)**\n\nOSDI Participant ${patientId} identified with HIGH SEVERITY.\nPatient PDF sent to Dr. ${activeDoctor.doctorName}\n\n⚠️ Note: Doctor-specific PDF generation failed, sent patient PDF instead.`
                );*/
              }
            }
          } else {
            console.log("⚠️ No active doctor found for OSDI high severity alert");
          }
        } else {
          console.log(
            `✅ Normal OSDI severity level (${osdiScore}) - no doctor PDF needed`
          );
        }

        console.log("✅ OSDI process completed successfully");

        return {
          success: true,
          calculationId: calculationResponse.data.id,
          patientId: patientId,
          osdiScore: osdiScore,
          osdiCategory: osdiCategory,
          pdfFileName: pdfResponse.data.fileName,
          pdfUrl: patientPdfUrl,
          patientNotified: !!patientPhoneNo,
          doctorNotified: isOsdiHighSeverity(osdiScore) && !!activeDoctor,
        };
      } else {
        throw new Error(
          "OSDI Patient PDF generation failed - no filename returned"
        );
      }
    } else {
      throw new Error(
        `OSDI Calculation failed with status: ${calculationResponse.status}`
      );
    }
  } catch (error) {
    console.error("❌ OSDI calculation/PDF error:", error.message);

    // Send error message to user
    await m_waSend.sendWhatsAppMessage(
      messages,
      null,
      `❌ **OSDI Assessment Error**\n\nUnknown error identified.\n Please try again later.`
    );

    return {
      success: false,
      error: error.message,
      patientId: patientPhoneNo ? `#${patientPhoneNo.slice(-4)}` : "#001",
    };
  }
};

const OSDI_SEVERITY_TABLE = [
  {
    min: 0,
    max: 12,
    category: "normal",
    description: "Normal ocular surface"
  },
  {
    min: 13,
    max: 22,
    category: "mild",
    description: "Mild dry eye disease"
  },
  {
    min: 23,
    max: 32,
    category: "moderate",
    description: "Moderate dry eye disease"
  },
  {
    min: 33,
    max: 100,
    category: "severe",
    description: "Severe dry eye disease"
  }
];

const getOsdiSeverityCategory = (osdiScore) => {
  for (const severity of OSDI_SEVERITY_TABLE) {
    if (osdiScore >= severity.min && osdiScore <= severity.max) {
      return severity.category.toUpperCase();
    }
  }
  return "UNKNOWN"; // Fallback for scores outside range
};

const isOsdiHighSeverity = (osdiScore) => {
  const category = getOsdiSeverityCategory(osdiScore);
  return category === "MODERATE" || category === "SEVERE"; // 🔥 MODERATE AND SEVERE GO TO DOCTOR
};

Object.assign(module.exports, {
  createOsdiFlow,
  sendOsdiFlow,
  sendTransactionalOsdiPdfToPatient,
  sendDoctorOsdiHighSeverityAlert,
  calculateAndSendOsdiPdf,
  OSDI_SEVERITY_TABLE,
  getOsdiSeverityCategory,
  isOsdiHighSeverity
});
