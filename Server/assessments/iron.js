// assessments/iron — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const socket = require("../WebSocket");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_common = require("../assessments/common");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const createIronDefFlow = async (req, res) => {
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

    if (flow_token === "IRON") {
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

  console.log("📋 IRON-DEF form validation started:", formData);

  // Parse hemoglobin values
  const actualHb = parseFloat(formData?.actual_hb);
  const targetHb = parseFloat(formData?.target_hb);
  const weight = parseFloat(formData?.weight);

  // Basic validation
  if (!formData?.weight || !formData?.actual_hb || !formData?.target_hb) {
    const errorResponse = m_flowCrypto.encryptResponse(
      {
        screen: "ERROR_SCREEN",
        data: {
          message: "❌ All fields are required. Please fill in all information."
        }
      },
      aesKeyBuffer,
      initialVectorBuffer
    );
    return res.status(400).send(errorResponse);
  }

  // Validate numbers
  if (isNaN(actualHb) || isNaN(targetHb) || isNaN(weight)) {
    const errorResponse = m_flowCrypto.encryptResponse(
      {
        screen: "ERROR_SCREEN",
        data: {
          message: "❌ Please enter valid numbers for all fields."
        }
      },
      aesKeyBuffer,
      initialVectorBuffer
    );
    return res.status(400).send(errorResponse);
  }

  // Range validation
  if (actualHb < 1 || actualHb > 25 || targetHb < 1 || targetHb > 25) {
    const errorResponse = m_flowCrypto.encryptResponse(
      {
        screen: "ERROR_SCREEN",
        data: {
          message: "❌ Hemoglobin values must be between 1.0-25.0 g/dL."
        }
      },
      aesKeyBuffer,
      initialVectorBuffer
    );
    return res.status(400).send(errorResponse);
  }

  if (weight < 1 || weight > 500) {
    const errorResponse = m_flowCrypto.encryptResponse(
      {
        screen: "ERROR_SCREEN",
        data: {
          message: "❌ Weight must be between 1-500 kg."
        }
      },
      aesKeyBuffer,
      initialVectorBuffer
    );
    return res.status(400).send(errorResponse);
  }

  // 🔥 CRITICAL VALIDATION: Target must be higher than actual
  if (targetHb <= actualHb) {
    console.log(`❌ Validation failed: Target Hb (${targetHb}) must be > Actual Hb (${actualHb})`);
    
    const errorResponse = m_flowCrypto.encryptResponse(
      {
        ...SCREEN_RESPONSES.HB_VALIDATION_ERROR,
        data: {
          message: `❌ Target Hemoglobin (${targetHb}) must be HIGHER than Actual Hemoglobin (${actualHb}). Please correct and try again.`
        }
      },
      aesKeyBuffer,
      initialVectorBuffer
    );
    return res.status(400).send(errorResponse);
  }

  // 🔥 IF VALIDATION PASSES: Continue with success
  console.log(`✅ IRON-DEF validation passed - Actual: ${actualHb}, Target: ${targetHb}, Weight: ${weight}`);

  // Store in global storage
  if (!global.tempIronDefStore) {
    global.tempIronDefStore = [];
  }

  global.tempIronDefStore.push({
    sessionKey: `iron_def_${Date.now()}_${Math.random()
      .toString(36)
      .substr(2, 9)}`,
    formData: formData,
    status: "data_submitted",
    timestamp: new Date(),
  });

  console.log("📦 IRON-DEF form data stored:", formData);

  const successResponse = m_flowCrypto.encryptResponse(
    {
      screen: "COMPLETE",
      data: {
        message: "You've successfully submitted the IRON-DEF assessment!",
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
          data: {
            message: "Invalid request",
          },
        },
        aesKeyBuffer,
        initialVectorBuffer
      );
      return res.send(errorResponse);
    }
  } catch (error) {
    console.error("Error in IRON-DEF flow:", error);

    let response;
    try {
      response = m_flowCrypto.encryptResponse(
        {
          screen: "ERROR_SCREEN",
          data: {
            message: "Internal Server Error",
          },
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

const sendIronDefFlow = async (recipientPhoneNumber, profile, creds = {}) => {
  const io = socket.getIo();
  const FLOW_ID = creds.flowIds?.iron || "778649011890166"; // Replace with actual Flow ID
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const flowToken = "IRON";

  const messagePayload = {
    messaging_product: "whatsapp",
    to: recipientPhoneNumber,
    type: "interactive",
    interactive: {
      type: "flow",
      body: {
        text: "Iron Deficiency Risk Assessment Initiated.",
      },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_id: FLOW_ID,
          flow_cta: "Fill Participant Details",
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
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );

    console.log("✅ IRON-DEF Flow sent successfully:", response.data);

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const newMessage = {
      timestamp,
      body: "**$$Interactive Flow$$**",
      status: "",
      userType: "Admin",
      interactiveMsg: {
        type: "flow",
        body: {
          text: "Welcome to Iron Deficiency risk calculator.\n Fill the form to assess your risk!",
        },
        buttons: [{ text: "Start Assessment" }],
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

    const tenant = await resolveTenantByMode(req.query.mode);
    const mode = tenant.slug === 'company' ? 'company' : 'demo'; // legacy compat
    return response.data;
  } catch (error) {
    console.error(
      "❌ Error sending Iron Deficiency flow:",
      error.response?.data || error.message
    );
  }
};

const sendTransactionalIronPdfToPatient = async (
  patientPhone,
  pdfUrl,
  fileName,
  participantName = "001"
) => {
  let cleanPhone = patientPhone.replace(/[^\d]/g, "");
  if (cleanPhone.length === 10) cleanPhone = "91" + cleanPhone;
  else if (!cleanPhone.startsWith("91")) cleanPhone = "91" + cleanPhone;

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: cleanPhone,
        type: "template",
        template: {
          name: "iron_def_assessment_report", // 🔥 your approved patient template
          language: { code: "en_US" },
          components: [
            {
              type: "header",
              parameters: [
                {
                  type: "document",
                  document: { link: pdfUrl, filename: fileName },
                },
              ],
            },
            {
              type: "body",
              parameters: [{ type: "text", text: participantName }],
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

    console.log(`✅ Iron deficiency report sent to patient: ${cleanPhone}`);
    return { success: true, messageId: response.data.messages[0].id };
  } catch (error) {
    console.error(
      `❌ Error sending Iron Deficiency template to ${cleanPhone}:`,
      error.response?.data || error.message
    );
    return { success: false, error: error.message };
  }
};

const sendDoctorIronHighSeverityAlert = async (
  doctorPhone,
  pdfUrl,
  fileName,
  patientName = "001"
) => {
  let cleanPhone = doctorPhone.replace(/[^\d]/g, "");
  if (cleanPhone.length === 10) cleanPhone = "91" + cleanPhone;
  else if (!cleanPhone.startsWith("91")) cleanPhone = "91" + cleanPhone;

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: cleanPhone,
        type: "template",
        template: {
          name: "doctor_iron_def_high_risk_alert", // 🔥 your approved doctor alert template
          language: { code: "en_US" },
          components: [
            {
              type: "header",
              parameters: [
                {
                  type: "document",
                  document: { link: pdfUrl, filename: fileName },
                },
              ],
            },
            {
              type: "body",
              parameters: [{ type: "text", text: patientName }],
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

    console.log(`✅ Iron high-risk alert sent to doctor: ${cleanPhone}`);
    return { success: true, messageId: response.data.messages[0].id };
  } catch (error) {
    console.error(
      `❌ Error sending doctor iron alert to ${cleanPhone}:`,
      error.response?.data || error.message
    );
    return { success: false, error: error.message };
  }
};

const isIronHighSeverity = (severity) =>
  ["Severe", "Moderate"].includes(severity);

const calculateAndSendIronPdf = async (
  actualFormData,
  mrUser,
  messages,
  from,
  patientPhoneNo = null
) => {
  try {
    console.log("🩸 Starting Iron Deficiency calculation and PDF generation...");

    // --- Prepare Data for API ---
    const risk_category =
      actualFormData.actual_hb ; // default 12 g/dL

    const calculationData = {
  phone_number: from.slice(2, 12),
  weight: Number(actualFormData.weight),
  actual_hb: Number(actualFormData.actual_hb),
  target_hb: Number(actualFormData.target_hb),
  iron_stores: actualFormData.iron_stores
    ? Number(actualFormData.iron_stores)
    : 500,
};


    console.log("📊 Sending Iron Deficiency calculation data:", calculationData);

    // --- Step 1: Calculate Iron Deficiency ---
    const calculationResponse = await axios.post(
      "https://risk.assessment1.digilateral.com/api/preg-iron-def/calculate-preg-iron-def",
      calculationData,
      { headers: { "Content-Type": "application/json" }, timeout: 30000 }
    );
console.log("ironcalccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",calculationResponse)
    if (calculationResponse.status === 200 && calculationResponse.data.ok) {
      console.log("✅ Iron Deficiency calculation successful");

      const { id, participant_id, scores } = calculationResponse.data;

      // --- Step 1b: Determine Severity (gender-independent) ---
      let severity = "No anemia";
      if (risk_category < 7) severity = "Severe";
      else if (risk_category < 10) severity = "Moderate";
      else if (risk_category < 12) severity = "Mild";

      console.log(
        `🧮 Iron Hbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb: ${risk_category} g/dL | Severity: ${severity} | Participant: ${participant_id}`
      );

      const patientId = m_common.getPatientId(calculationResponse, null, patientPhoneNo);
      const activeDoctor = m_common.getActiveDoctor(mrUser);

      // --- Step 2: Generate Patient PDF ---
      const pdfResponse = await axios.get(
        `https://risk.assessment1.digilateral.com/api/preg-iron-def/generatePdf?id=${id}`,
        { timeout: 30000 }
      );

      if (pdfResponse.data && pdfResponse.data.pdfFileName) {
        const patientPdfUrl = `https://risk.assessment1.digilateral.com/pdfs/${pdfResponse.data.pdfFileName}`;
        console.log("✅ Iron PDF generated:", pdfResponse.data.pdfFileName);

        // Send to MR
  //       await m_waSend.sendWhatsAppDocument(
  //         from,
  //         patientPdfUrl,
  //         pdfResponse.data.pdfFileName,
	// messages
  //       );

        // Send to patient
        if (patientPhoneNo && patientPhoneNo.length >= 10) {
          const patientSuccess = await sendTransactionalIronPdfToPatient(
            patientPhoneNo,
            patientPdfUrl,
            pdfResponse.data.pdfFileName,
            patientId
          );

          if (patientSuccess.success) {
            console.log("Patient Notified!!")
          }
        } else {
          console.log("📞 No patient phone number provided.");
        }

        // --- Step 3: Notify Doctor if Moderate/Severe ---
        if (isIronHighSeverity(severity)) {
          if (activeDoctor && activeDoctor.doctorPhoneNo) {
            try {
              const doctorPdfResponse = await axios.get(
                `https://risk.assessment1.digilateral.com/api/preg-iron-def/generateDocPdf?id=${id}`,
                { timeout: 30000 }
              );

              const doctorPdfUrl =
                doctorPdfResponse?.data?.pdfFileName
                  ? `https://risk.assessment1.digilateral.com/pdfs/${doctorPdfResponse.data.pdfFileName}`
                  : patientPdfUrl;

              console.log("✅ Doctor Iron PDF generated.");
              await sendDoctorIronHighSeverityAlert(
                activeDoctor.doctorPhoneNo,
                doctorPdfUrl,
                doctorPdfResponse?.data?.pdfFileName || pdfResponse.data.pdfFileName,
                patientId
              );
            } catch (err) {
              console.error(
                "❌ Error in doctor iron PDF generation:",
                err.message
              );
            }
          } else {
            console.log("⚠️ No active doctor found for Iron risk alert.");
          }
        } else {
          console.log("✅ Iron severity is Low — no doctor alert required.");
        }

        console.log("✅ Iron Deficiency process completed successfully.");
        return {
          success: true,
          calculationId: id,
          patientId,
          severity,
          pdfFileName: pdfResponse.data.pdfFileName,
          pdfUrl: patientPdfUrl,
          patientNotified: !!patientPhoneNo,
          doctorNotified: isIronHighSeverity(severity) && !!activeDoctor,
        };
      } else {
        throw new Error("Iron Patient PDF generation failed - no filename returned");
      }
    } else {
      throw new Error(
        `Iron Calculation failed with status: ${calculationResponse.status}`
      );
    }
  } catch (error) {
    console.error("❌ Iron calculation/PDF error:", error.message);

    await m_waSend.sendWhatsAppMessage(
      messages,
      null,
      `❌ **Iron Deficiency Assessment Error**\n\nUnknown error occurred. Please try again later.`
    );

    return {
      success: false,
      error: error.message,
      patientId: patientPhoneNo ? `#${patientPhoneNo.slice(-4)}` : "#001",
    };
  }
};

Object.assign(module.exports, {
  createIronDefFlow,
  sendIronDefFlow,
  sendTransactionalIronPdfToPatient,
  sendDoctorIronHighSeverityAlert,
  isIronHighSeverity,
  calculateAndSendIronPdf
});
