// assessments/bfi — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const socket = require("../WebSocket");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_common = require("../assessments/common");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const createBfiFlow = async (req, res) => {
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
 
    if (flow_token === "BFI") {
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
  !formData?.ageRange ||
  !formData?.bmdCategory 
)  {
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
        if (!global.tempBfiStore) {
          global.tempBfiStore = [];
        }
 
        global.tempBfiStore.push({
          sessionKey: `bfi_${Date.now()}_${Math.random()
            .toString(36)
            .substr(2, 9)}`,
          formData: formData,
          status: "data_submitted",
          timestamp: new Date(),
        });
 
        console.log("📦 Body Fracture Index form data stored:", formData);
 
        const successResponse = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: {
              message: "You've successfully submitted the Body Fracture Index assessment!",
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
    console.error("Error in BFI flow:", error);
 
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

const sendBfiFlow = async (recipientPhoneNumber, profile, creds = {}) => {
  const io = socket.getIo();
  const FLOW_ID = creds.flowIds?.bfi || "812786597871713"; // Replace with actual Flow ID
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const flowToken = "BFI";
 
  const messagePayload = {
    messaging_product: "whatsapp",
    to: recipientPhoneNumber,
    type: "interactive",
    interactive: {
      type: "flow",
      body: {
        text: "BFI Risk Assessment Initiated.",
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
 
    console.log("✅ BFI Flow sent successfully:", response.data);
 
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const newMessage = {
      timestamp,
      body: "**$$Interactive Flow$$**",
      status: "",
      userType: "Admin",
      interactiveMsg: {
        type: "flow",
        body: {
          text: "Welcome to Body Fracture Index risk calculator.\n Sign in to proceed!",
        },
        buttons: [{ text: "Sign in" }],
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
      "❌ Error sending Body Fracture Index flow:",
      error.response?.data || error.message
    );
  }
};

const sendTransactionalBfiPdfToPatient = async (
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
          name: "bfi_assessment_report", // 🔥 Your approved template name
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

const sendDoctorBfiHighSeverityAlert = async (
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
          name: "doctor_bfi_high_risk_alert", // 🔥 Your approved template name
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

const isBfiHighSeverity = (riskMessage) =>
  ["High", "Moderate"].includes(riskMessage);

const calculateAndSendBfiPdf = async (
  actualFormData,
  mrUser,
  messages,
  from,
  patientPhoneNo = null
) => {
  try {
    console.log("🦴 Starting BFI calculation and PDF generation...");

    // --- Prepare data for API call ---
    const calculationData = {
      phone_number: from.slice(2, 12), // remove 91
      ageRange:
        actualFormData.ageRange ||
        actualFormData.q1_ageRange ||
        "<65",
      bmdCategory:
        actualFormData.bmdCategory ||
        actualFormData.q2_bmdCategory ||
        ">=-1",
      riskFactors:
        actualFormData.riskFactors ||
        actualFormData.q3_riskFactors ||
        [],
    };

    console.log("📊 Sending BFI calculation data:", calculationData);

    // --- Step 1: Calculate BFI ---
    const calculationResponse = await axios.post(
      "https://risk.assessment1.digilateral.com/api/bfi/calculate-bfi",
      calculationData,
      { headers: { "Content-Type": "application/json" }, timeout: 30000 }
    );
console.log("CAAAALLLLCULAAAATEEEEE",calculationResponse)
    if (calculationResponse.status === 200 && calculationResponse.data.ok) {
      console.log("✅ BFI calculation successful");
      const { id, participant_id, scores } = calculationResponse.data;

      const {
        total_bfi,
        fracture_nonvertebral,
        fracture_hip,
        fracture_vertebral,
      } = scores;
console.log("CALCRESPONSEE", calculationResponse.data)
      const bfiRiskMessage =
        calculationResponse.data?.scores?.bfi_risk_message ||
        calculationResponse.data?.bfi_risk_message ||
        "Low";
       const patientId = m_common.getPatientId(calculationResponse, null, patientPhoneNo);
      const activeDoctor = m_common.getActiveDoctor(mrUser);

      console.log(
        `🧮 Total BFI: ${total_bfi} (${bfiRiskMessage}) | Participant: ${participant_id}`
      );

      // --- Step 2: Generate Patient PDF ---
      console.log("📄 Generating BFI PDF report for patient...");

      const pdfResponse = await axios.get(
        `https://risk.assessment1.digilateral.com/api/bfi/generatePdf?id=${id}`,
        { timeout: 30000 }
      );
console.log("FILENAMEE",pdfResponse.data)
      if (pdfResponse.data && pdfResponse.data.pdfFileName) {
        const patientPdfUrl = `https://risk.assessment1.digilateral.com/pdfs/${pdfResponse.data.pdfFileName}`;

        console.log("✅ BFI PDF generated successfully:", pdfResponse.data.fileName);

        // --- Send patient PDF to MR ---
        // await m_waSend.sendWhatsAppDocument(
        //   from,
        //   patientPdfUrl,
        //   pdfResponse.data.pdfFileName,
        //   messages
        // );

        // --- Send patient PDF to participant ---
        if (patientPhoneNo && patientPhoneNo.length >= 10) {
          console.log(`📞 Sending BFI PDF to patient: ${patientPhoneNo}`);


           const patientSuccess = await sendTransactionalBfiPdfToPatient(
            patientPhoneNo,
            patientPdfUrl,
            pdfResponse.data.pdfFileName,
            patientId
          );

          if (patientSuccess.success) {
           console.log("Patient Notified!!")
        }
        } else {
          console.log("📞 No patient phone number provided, skipping BFI patient notification.");
        }

        // --- Step 3: Notify Doctor (Moderate or High Risk Only) ---
        if (isBfiHighSeverity(bfiRiskMessage)) {
           if (activeDoctor && activeDoctor.doctorPhoneNo) {
            console.log(
              `🚨 High/Moderate BFI detected - Generating doctor PDF...`
            );

             try {
              // 🔥 GENERATE SEPARATE DOCTOR PDF WITH LOGO
              const doctorPdfResponse = await axios.get(
                `https://risk.assessment1.digilateral.com/api/bfi/generateDocPdf?id=${calculationResponse.data.id}`,
                {
                  timeout: 30000, // 30 seconds for doctor PDF generation
                }
              );

              if (doctorPdfResponse.data && doctorPdfResponse.data.pdfFileName) {
                console.log(
                  "✅ Doctor BFI PDF generated successfully:",
                  doctorPdfResponse.data.pdfFileName
                );

                const doctorPdfUrl = `https://risk.assessment1.digilateral.com/pdfs/${doctorPdfResponse.data.pdfFileName}`;

                // Send doctor PDF via template
                console.log(
                  `🚨 Sending doctor BFI PDF to: ${activeDoctor.doctorPhoneNo}`
                );

                const doctorSuccess = await sendDoctorBfiHighSeverityAlert(
                  activeDoctor.doctorPhoneNo,
                  doctorPdfUrl,
                  doctorPdfResponse.data.pdfFileName,
                  patientId
                );

                if (doctorSuccess.success) {
                  /*await sendWhatsAppMessage(
                    messages,
                    null,
                    `🚨 **Doctor Notified**\n\nOSDI Participant ${patientId} identified with HIGH SEVERITY.\nDoctor PDF sent to Dr. ${activeDoctor.doctorName} on ${activeDoctor.doctorPhoneNo}\n\n📋 Patient PDF: ${pdfResponse.data.fileName}\n📋 Doctor PDF: ${doctorPdfResponse.data.fileName}`
                  );*/
                } else {
                  console.error("❌ Failed to send bfi doctor PDF");
                }
              } else {
                console.error("❌ bfi Doctor PDF generation failed");
              }
            } catch (doctorPdfError) {
              console.error(
                "❌ Error generating bfi doctor PDF:",
                doctorPdfError.message
              );

              // Fallback: Send patient PDF to doctor if doctor PDF fails
              console.log("🔄 Fallback: Sending patient bfi PDF to doctor...");

              const doctorFallbackSuccess = await sendDoctorBfiHighSeverityAlert(
                activeDoctor.doctorPhoneNo,
                patientPdfUrl,
                pdfResponse.data.pdfFileName,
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
            console.log("⚠️ No active doctor found for BFI high severity alert");
          }
        } else {
          console.log(
            `✅ Normal BFI severity level - no doctor PDF needed`
          );
        }

        console.log("✅ BFI process completed successfully");

        return {
          success: true,
          calculationId: calculationResponse.data.id,
          patientId: patientId,
          bfiRiskMessage: calculationResponse.data.bfi_risk_message,
          bfiScore: calculationResponse.data.scores.total_bfi,
          pdfFileName: pdfResponse.data.pdfFileName,
          pdfUrl: patientPdfUrl,
          patientNotified: !!patientPhoneNo,
          doctorNotified: isBfiHighSeverity(bfiRiskMessage) && !!activeDoctor,
        };
      } else {
        throw new Error(
          "BFI Patient PDF generation failed - no filename returned"
        );
      }
    } else {
      throw new Error(
        `BFI Calculation failed with status: ${calculationResponse.status}`
      );
    }
  } catch (error) {
    console.error("❌ BFI calculation/PDF error:", error.message);

    // Send error message to user
    await m_waSend.sendWhatsAppMessage(
      messages,
      null,
      `❌ **BFI Assessment Error**\n\nUnknown error identified.\n Please try again later.`
    );

    return {
      success: false,
      error: error.message,
      patientId: patientPhoneNo ? `#${patientPhoneNo.slice(-4)}` : "#001",
    };
  }
};

Object.assign(module.exports, {
  createBfiFlow,
  sendBfiFlow,
  sendTransactionalBfiPdfToPatient,
  sendDoctorBfiHighSeverityAlert,
  isBfiHighSeverity,
  calculateAndSendBfiPdf
});
