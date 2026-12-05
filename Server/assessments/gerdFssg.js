// assessments/gerdFssg — split from AdminController (phase 2, no behaviour change)
const socket = require("../WebSocket");
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_common = require("../assessments/common");
const m_gerd = require("../assessments/gerd");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const createGerdFssgFlow = async (req, res) => {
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
 
    if (flow_token === "FSSG") {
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
          !formData?.q1_heartburn ||
          !formData?.q2_bloated_stomach ||
          !formData?.q3_heavy_after_meals ||
          !formData?.q4_rub_chest_hand ||
          !formData?.q5_sick_after_meals ||
          !formData?.q6_heartburn_after_meals ||
          !formData?.q7_burning_throat_sensation ||
          !formData?.q8_full_while_eating ||
          !formData?.q9_things_stuck_swallow ||
          !formData?.q10_bitter_liquid_throat ||
          !formData?.q11_burp_a_lot ||
          !formData?.q12_heartburn_lean_over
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
 
        // Store in global storage (like COPD)
        if (!global.tempGerdStore) {
          global.tempGerdStore = [];
        }
 
        global.tempGerdStore.push({
          sessionKey: `fssg_${Date.now()}_${Math.random()
            .toString(36)
            .substr(2, 9)}`,
          formData: formData,
          status: "data_submitted",
          timestamp: new Date(),
        });
 
        console.log("📦 GERD-FSSG form data stored:", formData);
 
        const successResponse = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: {
              message: "You've successfully submitted the GERD-FSSG assessment!",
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
    console.error("Error in GERD-FSSG flow:", error);
 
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

const sendGerdFssgFlow = async (recipientPhoneNumber, profile, creds = {}) => {
  const io = socket.getIo();

  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const SYSTEMTOKEN = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const { getModels } = require('../config/multidb');
  const { Whatsapp } = getModels(creds.tenant || creds.mode);

  const FLOW_ID = creds.flowIds?.gerdFssg || (creds.mode === 'company' ? "1400932558457753" : "1323585012500638"); // Replace with actual Flow ID
  const flowToken = "FSSG";
 
  const messagePayload = {
    messaging_product: "whatsapp",
    to: recipientPhoneNumber,
    type: "interactive",
    interactive: {
      type: "flow",
      body: {
        text: "GERD-FSSG Risk Assessment Initiated.",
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
          Authorization: `Bearer ${SYSTEMTOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );
 
    console.log("✅ GERD-FSSG Flow sent successfully:", response.data);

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
          text: "GERD-FSSG risk calculator initiated.",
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
      "❌ Error sending GERD-FSSG flow:",
      error.response?.data || error.message
    );
  }
};

const calculateAndSendGerdFssgPdf = async (
  actualFormData,
  mrUser,
  messages,
  from,
  patientPhoneNo = null,
  creds = {}
) => {
  try {
    console.log("🧮 Starting GERD-FSSG calculation and PDF generation...");

    // Step 1️⃣ Prepare request data
    const calculationData = {
      phone_number: from.slice(2, 12),
      q1_heartburn: Number(actualFormData.q1_heartburn),
      q2_bloated_stomach: Number(actualFormData.q2_bloated_stomach),
      q3_heavy_after_meals: Number(actualFormData.q3_heavy_after_meals),
      q4_rub_chest_hand: Number(actualFormData.q4_rub_chest_hand),
      q5_sick_after_meals: Number(actualFormData.q5_sick_after_meals),
      q6_heartburn_after_meals: Number(actualFormData.q6_heartburn_after_meals),
      q7_burning_throat_sensation: Number(
        actualFormData.q7_burning_throat_sensation
      ),
      q8_full_while_eating: Number(actualFormData.q8_full_while_eating),
      q9_things_stuck_swallow: Number(actualFormData.q9_things_stuck_swallow),
      q10_bitter_liquid_throat: Number(actualFormData.q10_bitter_liquid_throat),
      q11_burp_a_lot: Number(actualFormData.q11_burp_a_lot),
      q12_heartburn_lean_over: Number(actualFormData.q12_heartburn_lean_over),
    };

    console.log("📊 Sending FSSG calculation data:", calculationData);

    // Step 2️⃣ Call FSSG Calculation API
    const calculationResponse = await axios.post(
      "https://risk.assessment1.digilateral.com/api/gerd-fssg/calculate-gerd-fssg",
      calculationData,
      {
        headers: { "Content-Type": "application/json" },
        timeout: 30000,
      }
    );

    if (calculationResponse.status === 200 && calculationResponse.data.ok) {
      console.log("✅ FSSG calculation successful:", calculationResponse.data);

      const { id, participant_id, scores } = calculationResponse.data;
      const { total_score, reflux_score, dysmotility_score, risk_status } =
        scores;

      const patientId = participant_id || m_common.getPatientId(null, null, patientPhoneNo);
      const activeDoctor = m_common.getActiveDoctor(mrUser);

      console.log(`📊 FSSG Total Score: ${total_score}`);
      console.log(`🩺 Risk Status: ${risk_status}`);
      console.log(`👤 Participant ID: ${patientId}`);

      // Step 3️⃣ Generate Patient PDF (Always)
      console.log("📄 Generating FSSG patient PDF report...");
      const pdfResponse = await axios.get(
        `https://risk.assessment1.digilateral.com/api/gerd-fssg/generatePdf?id=${id}&doctorName=${encodeURIComponent(activeDoctor?.doctorName || '')}&doctorSpecialty=${encodeURIComponent(activeDoctor?.doctorSpeciality || '')}`,
        { timeout: 30000 }
      );

      if (pdfResponse.data && pdfResponse.data.fileName) {
        console.log(
          "✅ FSSG patient PDF generated:",
          pdfResponse.data.fileName
        );

        const patientPdfUrl = `https://risk.assessment1.digilateral.com/pdfs/${pdfResponse.data.fileName}`;

        // Send patient PDF to MR
    //     await m_waSend.sendWhatsAppDocument(
    //       from,
    //       patientPdfUrl,
    //       pdfResponse.data.fileName,
    //       messages,
	  // creds
    //     );

        // Send patient PDF to patient (if available)
        if (patientPhoneNo && patientPhoneNo.length >= 10) {
          console.log(`📞 Sending FSSG PDF to patient: ${patientPhoneNo}`);

          const patientSuccess = await m_gerd.sendTransactionalGerdPdfToPatient(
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
          console.log("📞 No patient phone provided, skipping notification");
        }

        // Step 4️⃣ Generate Doctor PDF if Positive (risk_status = positive_for_gerd)
        if (risk_status === "positive_for_gerd") {
          if (activeDoctor && activeDoctor.doctorPhoneNo) {
            console.log(`🚨 Positive FSSG detected - Generating doctor PDF...`);

            try {
              const doctorPdfResponse = await axios.get(
                `https://risk.assessment1.digilateral.com/api/gerd-fssg/generateDocPdf?id=${id}&doctorName=${encodeURIComponent(activeDoctor?.doctorName || '')}&doctorSpecialty=${encodeURIComponent(activeDoctor?.doctorSpeciality || '')}`,
                { timeout: 30000 }
              );

              if (
                doctorPdfResponse.data &&
                doctorPdfResponse.data.fileName
              ) {
                console.log(
                  "✅ FSSG doctor PDF generated:",
                  doctorPdfResponse.data.fileName
                );

                const doctorPdfUrl = `https://risk.assessment1.digilateral.com/pdfs/${doctorPdfResponse.data.fileName}`;

                const doctorSuccess = await m_gerd.sendTransactionalGerdPdfToDoctor(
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
                throw new Error("FSSG doctor PDF generation failed");
              }
            } catch (err) {
              console.error("❌ Error generating FSSG doctor PDF:", err.message);

              // Fallback: Send patient PDF to doctor
              console.log("🔄 Fallback: Sending FSSG patient PDF to doctor...");
              await m_gerd.sendTransactionalGerdPdfToDoctor(
                activeDoctor.doctorPhoneNo,
                patientPdfUrl,
                pdfResponse.data.fileName,
                patientId,
		creds
              );

              /*await sendWhatsAppMessage(
                messages,
                null,
                `🚨 *Doctor Notified (Fallback)*\n\nFSSG Participant ${patientId} identified as POSITIVE.\n⚠️ Doctor-specific PDF failed, sent patient PDF instead.`
              );*/
            }
          } else {
            console.log("⚠️ No active doctor found for positive FSSG alert");
          }
        } else {
          console.log(`✅ FSSG normal result - no doctor PDF needed`);
        }

        console.log("✅ FSSG process completed successfully");
        return {
          success: true,
          id,
          patientId,
          risk_status,
          total_score,
          reflux_score,
          dysmotility_score,
          pdfFileName: pdfResponse.data.fileName,
          pdfUrl: patientPdfUrl,
          patientNotified: !!patientPhoneNo,
          doctorNotified:
            risk_status === "positive_for_gerd" && !!activeDoctor,
        };
      } else {
        throw new Error("FSSG PDF generation failed - no filename returned");
      }
    } else {
      throw new Error(
        `FSSG calculation failed, status: ${calculationResponse.status}`
      );
    }
  } catch (error) {
    console.error("❌ FSSG calculation/PDF error:", error.message);

    await m_waSend.sendWhatsAppMessage(
      messages,
      null,
      `❌ **FSSG Assessment Error**\n\nPlease try again later.`
    );

    return {
      success: false,
      error: error.message,
      patientId: patientPhoneNo ? `#${patientPhoneNo.slice(-4)}` : "#001",
    };
  }
};

Object.assign(module.exports, {
  createGerdFssgFlow,
  sendGerdFssgFlow,
  calculateAndSendGerdFssgPdf
});
