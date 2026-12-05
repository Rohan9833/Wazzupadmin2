// assessments/gerd — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const socket = require("../WebSocket");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_common = require("../assessments/common");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const createGerdFlow = async (req, res) => {
  try {
    const tenant = await resolveTenantByMode(req.query.mode);
    const mode = tenant.slug === 'company' ? 'company' : 'demo'; // legacy compat
    const { decryptedBody, aesKeyBuffer, initialVectorBuffer } = m_flowCrypto.decryptRequest(
      req.body,
      m_flowCrypto.getPrivateKey(tenant)
    );
    const { version, action, flow_token } = decryptedBody;
    console.log("Decrypted", decryptedBody);

    // Handle ping request
    if (action === "ping") {
      const response = m_flowCrypto.encryptResponse(
        { version, data: { status: "active" } },
        aesKeyBuffer,
        initialVectorBuffer
      );
      return res.send(response);
    }

    if (flow_token === "GERD") {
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

        // 🔥 FIXED VALIDATION - Match your actual GERD fields
        if (
          !formData?.age ||
          !formData?.bmi ||
          !formData?.smoking_status ||
          !formData?.alcohol_score ||
          !formData?.diet_score ||
          !formData?.stress_score ||
          !formData?.sleep_score
        ) {
          console.log("❌ GERD validation failed:", formData);
          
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

        console.log("✅ GERD validation passed:", formData);

        // 🔥 SIMPLIFIED STORAGE - Use global storage like COPD
        if (!global.tempGerdStore) {
          global.tempGerdStore = [];
        }

        global.tempGerdStore.push({
          sessionKey: `gerd_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          formData: formData,
          status: 'data_submitted',
          timestamp: new Date()
        });

        console.log("📦 GERD form data stored:", formData);

        // 🔥 SEND SUCCESS RESPONSE
        const successResponse = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: { message: "You've successfully submitted the GERD assessment!" },
          },
          aesKeyBuffer,
          initialVectorBuffer
        );
        return res.status(200).send(successResponse);
      }

      if (action === "complete") {
        console.log("✅ GERD flow completed successfully");
        
        const response = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: { status: "completed" },
          },
          aesKeyBuffer,
          initialVectorBuffer
        );
        return res.send(response);
      }
    }

    // fallback invalid request
    console.log("❌ Invalid GERD flow request:", { action, flow_token });
    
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
    console.error("Error in GERD flow:", error);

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

const sendGerdFlow = async (recipientPhoneNumber, profile, creds = {}) => {
  const io = socket.getIo();
  const FLOW_ID = creds.flowIds?.gerd || "2301317186968781"; // Replace with actual Flow ID
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const flowToken = "GERD";

  const messagePayload = {
    messaging_product: "whatsapp",
    to: recipientPhoneNumber,
    type: "interactive",
    interactive: {
      type: "flow",
      body: {
        text: "GERD Assessment Initiated.\nFill the details below to check your GERD risk!",
      },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_id: FLOW_ID,
          flow_cta: "Enter Participant Details",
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

    console.log("✅ GERD Flow sent successfully:", response.data);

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
          text: "GERD risk calculator initiated.",
        },
        buttons: [{ text: "Fill participant details" }],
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
      "❌ Error sending GERD flow:",
      error.response?.data || error.message
    );
  }
};

const sendTransactionalGerdPdfToPatient = async (
  patientPhone,
  pdfUrl,
  fileName,
  participantName = "001",
  creds = {}
) => {
  
  const PHONE_ID = creds.PHONE_ID || process.env.COMPANY_PHONE_ID || process.env.PHONE_ID;
  const SYSTEMTOKEN = creds.SYSTEMTOKEN || process.env.COMPANY_SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const { getModels } = require('../config/multidb');
  const { Whatsapp } = getModels(creds.tenant || creds.mode);

  // ✅ Template name based on mode
  const templateName = creds.mode === 'company'
    ? "gerd_assessment_report"   // your company template name
    : "gerd_assessment_report";

  // Clean phone number - ensure proper format
  let cleanPhone = patientPhone.replace(/[^\d]/g, "");
  if (cleanPhone.length === 10) {
    cleanPhone = "91" + cleanPhone;
  } else if (!cleanPhone.startsWith("91")) {
    cleanPhone = "91" + cleanPhone;
  }

    console.log(`💾 in patient pdf`);
	
  try {
    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: cleanPhone,
        type: "template",
        template: {
          name: templateName, // 🔥 Your approved template name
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
          Authorization: `Bearer ${SYSTEMTOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );

 const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 template message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Template: gerd_fssg_patient_pdf`,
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
    console.log(`💾 gerdfssg doctor pdf template message saved to database`);

    console.log(`✅ (GERD)Template message sent to patient: ${cleanPhone}`);
    return { success: true, messageId: response.data.messages[0].id };
  } catch (error) {
    console.error(
      `❌ Error sending template(GERD) to patient ${cleanPhone}:`,
      error.response?.data || error.message
    );
    return { success: false, error: error.message };
  }
};

const sendTransactionalGerdPdfToDoctor = async (
  doctorPhone,
  pdfUrl,
  fileName,
  patientName = "001",
  creds = {}
) => {
  
  const PHONE_ID = creds.PHONE_ID || process.env.COMPANY_PHONE_ID || process.env.PHONE_ID;
  const SYSTEMTOKEN = creds.SYSTEMTOKEN || process.env.COMPANY_SYSTEMTOKEN || process.env.SYSTEMTOKEN;	
  const { getModels } = require('../config/multidb');
  const { Whatsapp } = getModels(creds.tenant || creds.mode);

  // ✅ Template name based on mode
  const templateName = creds.mode === 'company'
    ? "doctor_gerd_risk_assessment"  // your company template name
    : "doctor_gerd_high_risk_assessment";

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
          name: templateName, // 🔥 Your approved template name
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
          Authorization: `Bearer ${SYSTEMTOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );

 const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 template message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Template: gerd_fssg_doctor_pdf`,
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
    console.log(`💾 gerdfssg doctor pdf template message saved to database`);
	  
    console.log(`✅ Doctor high risk alert(GERD) sent to: ${cleanPhone}`);
    return { success: true, messageId: response.data.messages[0].id };
  } catch (error) {
    console.error(
      `❌ Error sending doctor alert(GERD) to ${cleanPhone}:`,
      error.response?.data || error.message
    );
    return { success: false, error: error.message };
  }
};

const calculateAndSendGerdPdf = async (
  actualFormData,
  mrUser,
  messages,
  from,
  patientPhoneNo = null,
  creds = {}
) => {
  try {
    console.log("🧮 Starting GERD calculation and PDF generation...");

    // Prepare data for API call (map GERD form fields)
    const calculationData = {
      phone_number: from.slice(2, 12), // remove +91
      patient_name: mrUser.MrName,
      age: Number(actualFormData.age),
      bmi: Number(actualFormData.bmi),
      smoking_status: actualFormData.smoking_status,
      alcohol_score: Number(actualFormData.alcohol_score),
      diet_score: Number(actualFormData.diet_score),
      stress_score: Number(actualFormData.stress_score),
      sleep_score: Number(actualFormData.sleep_score),
    };

    console.log("📊 Sending GERD calculation data:", calculationData);

    // Step 1: Call GERD Calculation API
    const calculationResponse = await axios.post(
      "https://risk.assessment2.digilateral.com/api/GERDRiskAssessment/calculate",
      calculationData,
      {
        headers: { "Content-Type": "application/json" },
        timeout: 30000,
      }
    );

    if (calculationResponse.status === 201 && calculationResponse.data.id) {
      console.log(
        "✅ GERD calculation successful, ID:",
        calculationResponse.data.id
      );

      const gerdPercent = Number(calculationResponse.data.gerd_risk_percent);
      const gerdCategory = getGerdRiskCategory(gerdPercent);
      const patientId = m_common.getPatientId(calculationResponse, null, patientPhoneNo);
      const activeDoctor = m_common.getActiveDoctor(mrUser);

      console.log(`📊 GERD Risk: ${gerdPercent}% (${gerdCategory})`);
      console.log(`👤 Patient ID: ${patientId}`);

      // Step 2: Generate Patient PDF (Always)
      console.log("📄 Generating GERD patient PDF report...");
      const pdfResponse = await axios.get(
        `https://risk.assessment2.digilateral.com/api/GERDRiskAssessment/generatePdf?id=${calculationResponse.data.id}&logo=false`,
        { timeout: 30000 }
      );

      if (pdfResponse.data && pdfResponse.data.fileName) {
        console.log(
          "✅ GERD patient PDF generated:",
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

        // Send patient PDF to patient (if number available)
        if (patientPhoneNo && patientPhoneNo.length >= 10) {
          console.log(`📞 Sending GERD PDF to patient: ${patientPhoneNo}`);

          const patientSuccess = await sendTransactionalGerdPdfToPatient(
            patientPhoneNo,
            patientPdfUrl,
            pdfResponse.data.fileName,
            patientId,
	    creds
          );

          if (patientSuccess.success) {
            console.log("Patient Notified!!")
          }
        } else {
          console.log(
            "📞 No patient phone provided, skipping GERD patient notification"
          );
        }

        // Step 3: Generate Doctor PDF (Only for High Risk ≥ 50%)
        if (gerdPercent >= 50) {
          if (activeDoctor && activeDoctor.doctorPhoneNo) {
            console.log(
              `🚨 HIGH GERD RISK DETECTED - Generating doctor PDF...`
            );

            try {
              const doctorPdfResponse = await axios.get(
                `https://risk.assessment2.digilateral.com/api/GERDRiskAssessment/generatePdf?id=${calculationResponse.data.id}&logo=true`,
                { timeout: 30000 }
              );

              if (doctorPdfResponse.data && doctorPdfResponse.data.fileName) {
                console.log(
                  "✅ GERD doctor PDF generated:",
                  doctorPdfResponse.data.fileName
                );

                const doctorPdfUrl = `https://risk.assessment2.digilateral.com/pdfs/${doctorPdfResponse.data.fileName}`;

                const doctorSuccess = await sendTransactionalGerdPdfToDoctor(
                  activeDoctor.doctorPhoneNo,
                  doctorPdfUrl,
                  doctorPdfResponse.data.fileName,
                  patientId,
	          creds
                );

                if (doctorSuccess.success) {
                  console.log("Doctor Notified!!");
                }
              } else {
                throw new Error("GERD doctor PDF generation failed");
              }
            } catch (err) {
              console.error(
                "❌ Error generating GERD doctor PDF:",
                err.message
              );

              // Fallback: Send patient PDF to doctor
              if (activeDoctor && activeDoctor.doctorPhoneNo) {
                console.log(
                  "🔄 Fallback: Sending GERD patient PDF to doctor..."
                );

                await sendTransactionalGerdPdfToDoctor(
                  activeDoctor.doctorPhoneNo,
                  patientPdfUrl,
                  pdfResponse.data.fileName,
                  patientId,
		  creds
                );

                /*await sendWhatsAppMessage(
                  messages,
                  null,
                  `🚨 **Doctor Notified (Fallback)**\n\nGERD Participant ${patientId} identified at HIGH RISK.\n⚠️ Doctor-specific PDF failed, sent patient PDF instead.`
                );*/
              }
            }
          } else {
            console.log("⚠️ No active doctor found for GERD high risk alert");
          }
        } else {
          console.log(
            `✅ GERD risk normal (${gerdPercent}%) - no doctor PDF needed`
          );
        }

        console.log("✅ GERD process completed successfully");
        return {
          success: true,
          calculationId: calculationResponse.data.id,
          patientId: patientId,
          riskScore: gerdPercent,
          riskCategory: gerdCategory,
          pdfFileName: pdfResponse.data.fileName,
          pdfUrl: patientPdfUrl,
          patientNotified: !!patientPhoneNo,
          doctorNotified: gerdPercent >= 50 && !!activeDoctor,
        };
      } else {
        throw new Error("GERD PDF generation failed - no filename returned");
      }
    } else {
      throw new Error(
        `GERD calculation failed, status: ${calculationResponse.status}`
      );
    }
  } catch (error) {
    console.error("❌ GERD calculation/PDF error:", error.message);

    await m_waSend.sendWhatsAppMessage(
      messages,
      null,
      `❌ **GERD Assessment Error**\n\nPlease try again later.`
    );

    return {
      success: false,
      error: error.message,
      patientId: patientPhoneNo ? `#${patientPhoneNo.slice(-4)}` : "#001",
    };
  }
};

function getGerdRiskCategory(percent) {
  if (percent < 20) return "Low";
  if (percent < 50) return "Medium";
  return "High";
}

Object.assign(module.exports, {
  createGerdFlow,
  sendGerdFlow,
  sendTransactionalGerdPdfToPatient,
  sendTransactionalGerdPdfToDoctor,
  calculateAndSendGerdPdf,
  getGerdRiskCategory
});
