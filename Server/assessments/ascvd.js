// assessments/ascvd — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const FlowSessionModel = require("../Models/FlowSessionModel");
const MrModel = require("../Models/MrModel");
const socket = require("../WebSocket");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_common = require("../assessments/common");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const sendAscvdFlow = async (recipientPhoneNumber, profile, creds = {}) => {
  const io = socket.getIo();
  const FLOW_ID = creds.flowIds?.ascvd || "813011474521191"; // Replace with actual Flow ID
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const flowToken = "ASCVD";

  const messagePayload = {
    messaging_product: "whatsapp",
    to: recipientPhoneNumber,
    type: "interactive",
    interactive: {
      type: "flow",

      body: {
        text: "ASCVD Risk Assessment Initiated.",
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

    console.log("✅ Flow sent successfully:", response.data);

	      const whatsappMessageId = response.data.messages[0].id;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const newMessage = {
      timestamp,
      body: "**$$Interactive Flow$$**",
      interactiveMsg: {
        type: "flow",
        body: {
          text: "ASCVD 10 year risk calculator initiated.",
        },
        buttons: [{ text: "Fill Participant Details" }],
      },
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
      "❌ Error sending flow:",
      error.response?.data || error.message
    );
  }
};

const createAscvdFlow = async (req, res) => {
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

    if (flow_token === "ASCVD") {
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

      // Replace your createAscvdFlow data storage section with this:
      if (action === "data_exchange") {
        const formData = decryptedBody.data;

        // Validation (keep your existing validation)
        if (
          !formData?.age ||
          !formData?.gender ||
          !formData?.race ||
          !formData?.total_cholesterol ||
          !formData?.hdl_cholesterol ||
          !formData?.systolic_bp ||
          !formData?.bp_treatment ||
          !formData?.smoker ||
          !formData?.diabetic
        ) {
          const errorResponse = m_flowCrypto.encryptResponse(
            {
              screen: "ERROR_SCREEN",
              data: { message: "All fields are required" },
            },
            aesKeyBuffer,
            initialVectorBuffer
          );
          return res.status(400).send(errorResponse);
        }

        // 🔥 SIMPLIFIED APPROACH: Use timestamp-based storage
        const sessionKey = `ascvd_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`;

        const patientPhoneNo = formData.PhoneNo
          ? formData.PhoneNo.trim()
          : null;

        console.log("📋 Storing ASCVD form data:", formData);
        console.log("🔑 Session key:", sessionKey);

        try {
          // Store in FlowSessionModel with proper fields
          const newSession = new FlowSessionModel({
            phoneNumber: sessionKey, // Unique identifier
            flowId:
              new FlowSessionModel.schema.paths.flowId.instance() === "ObjectID"
                ? new require("mongoose").Types.ObjectId()
                : "temp_flow_id", // Handle ObjectId requirement
            flowToken: "ASCVD",
            currentNodeId: "data_exchange",
            sessionData: new Map([
              ["actualFormData", formData],
              ["submittedAt", new Date().toISOString()],
              ["status", "data_submitted"],
            ]),
            responses: [
              {
                nodeId: "form_submission",
                question: "ASCVD Form Data",
                answer: JSON.stringify(formData),
                respondedAt: new Date(),
              },
            ],
            lastResponse: "form_submitted",
            isActive: true,
            lastActivity: new Date(),
          });

          await newSession.save();
          console.log(
            "✅ ASCVD form data stored with session key:",
            sessionKey
          );
        } catch (error) {
          console.error("❌ Error storing ASCVD data:", error);

          // Fallback: Use global variable storage
          global.tempAscvdStore = global.tempAscvdStore || [];
          global.tempAscvdStore.push({
            sessionKey,
            formData: {
              ...formData,
              patientPhoneNo: patientPhoneNo, // 🔥 Add patient phone
            },
            timestamp: new Date(),
            status: "data_submitted",
          });

          console.log("📦 Stored in global fallback storage");
        }

        const successResponse = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: { message: "You've successfully Submitted Form!" },
          },
          aesKeyBuffer,
          initialVectorBuffer
        );
        return res.status(200).send(successResponse);
      }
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
  } catch (error) {
    console.error("Error in ASCVD:", error);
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

const calculateAndSendAscvdPdf = async (
  actualFormData,
  mrUser,
  messages,
  from,
  patientPhoneNo = null
) => {
  try {
    console.log("🧮 Starting ASCVD calculation and PDF generation...");

    // Prepare data for API call
    const calculationData = {
      phone_number: from.slice(2, 12), // Remove country code (91)
      patient_name: mrUser.MrName, // Use MR name from database
      age: Number(actualFormData.age),
      gender: actualFormData.gender === "1" ? "Male" : "Female",
      race: getRaceString(actualFormData.race),
      total_cholesterol: Number(actualFormData.total_cholesterol),
      hdl_cholesterol: Number(actualFormData.hdl_cholesterol),
      systolic_bp: Number(actualFormData.systolic_bp),
      bp_treated: actualFormData.bp_treatment === "1" ? true : false,
      smoker: getSmokerString(actualFormData.smoker),
      diabetic: actualFormData.diabetic === "1" ? true : false,
    };

    console.log("📊 Sending calculation data:", calculationData);

    // Step 1: Calculate ASCVD Risk
    const calculationResponse = await axios.post(
      "https://risk.assessment1.digilateral.com/api/ASCVD/calculate-ascvd",
      calculationData,
      {
        headers: {
          "Content-Type": "application/json",
        },
        timeout: 15000, // 15 seconds timeout
      }
    );

    if (calculationResponse.status === 201 && calculationResponse.data.id) {
      console.log(
        "✅ ASCVD calculation successful, ID:",
        calculationResponse.data.id
      );
      console.log("Getting Risk Score", calculationResponse);

      const riskScore = calculationResponse.data.risk_percent || 0;
      const riskCategory = m_common.getRiskCategory(riskScore);
      const patientId = m_common.getPatientId(calculationResponse, null, patientPhoneNo);

      const activeDoctor = m_common.getActiveDoctor(mrUser);

      console.log(`📊 Risk Score: ${riskScore}% (${riskCategory})`);
      console.log(`👤 Patient ID: ${patientId}`);

      // Step 2: Generate Patient PDF (Always)
      console.log("📄 Generating patient PDF report...");

      const pdfResponse = await axios.get(
        `https://risk.assessment1.digilateral.com/api/ASCVD/generatePdf?id=${calculationResponse.data.id}`,
        {
          timeout: 20000, // 20 seconds for PDF generation
        }
      );

      if (pdfResponse.data && pdfResponse.data.fileName) {
        console.log(
          "✅ Patient PDF generated successfully:",
          pdfResponse.data.fileName
        );

        const patientPdfUrl = `https://risk.assessment1.digilateral.com/pdfs/${pdfResponse.data.fileName}`;

        // Send patient PDF to MR
        // await m_waSend.sendWhatsAppDocument(
        //   from,
        //   patientPdfUrl,
        //   pdfResponse.data.fileName,
        //   messages
        // );

        // Send patient PDF to patient (if phone provided)
        if (patientPhoneNo && patientPhoneNo.length >= 10) {
          console.log(`📞 Sending PDF to patient: ${patientPhoneNo}`);

          const patientSuccess = await m_common.sendTransactionalPdfToPatient(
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
            "📞 No patient phone provided, skipping patient notification"
          );
        }

        // Step 3: Generate Doctor PDF (Only for High Risk)
        if (m_common.isHighRisk(riskScore)) {
          if (activeDoctor && activeDoctor.doctorPhoneNo) {
            console.log(`🚨 HIGH RISK DETECTED - Generating doctor PDF...`);

            try {
              // 🔥 GENERATE SEPARATE DOCTOR PDF
              const doctorPdfResponse = await axios.get(
                `https://risk.assessment1.digilateral.com/api/ASCVD/generateDocPdf?id=${calculationResponse.data.id}`,
                {
                  timeout: 20000, // 20 seconds for doctor PDF generation
                }
              );

              if (doctorPdfResponse.data && doctorPdfResponse.data.fileName) {
                console.log(
                  "✅ Doctor PDF generated successfully:",
                  doctorPdfResponse.data.fileName
                );

                const doctorPdfUrl = `https://risk.assessment1.digilateral.com/pdfs/${doctorPdfResponse.data.fileName}`;

                // Send doctor PDF via template
                console.log(
                  `🚨 Sending doctor PDF to: ${activeDoctor.doctorPhoneNo}`
                );

                const doctorSuccess = await m_common.sendTransactionalPdfToDoctor(
                  activeDoctor.doctorPhoneNo,
                  doctorPdfUrl,
                  doctorPdfResponse.data.fileName,
                  patientId
                );

                if (doctorSuccess.success) {
                  console.log("Doctor Notified!!");
                } else {
                  console.error("❌ Failed to send doctor PDF");
                }
              } else {
                console.error("❌ Doctor PDF generation failed");
              }
            } catch (doctorPdfError) {
              console.error(
                "❌ Error generating doctor PDF:",
                doctorPdfError.message
              );

              // Fallback: Send patient PDF to doctor if doctor PDF fails
              console.log("🔄 Fallback: Sending patient PDF to doctor...");

              const doctorFallbackSuccess = await m_common.sendTransactionalPdfToDoctor(
                activeDoctor.doctorPhoneNo,
                patientPdfUrl,
                pdfResponse.data.fileName,
                patientId
              );

              if (doctorFallbackSuccess.success) {
                /*await sendWhatsAppMessage(
                  messages,
                  null,
                  `🚨 *Doctor Notified (Fallback)*\n\nParticipant ${patientId} identified at HIGH RISK.\nPatient PDF sent to Dr. ${activeDoctor.doctorName}\n\n⚠️ Note: Doctor-specific PDF generation failed, sent patient PDF instead.`
                );*/
              }
            }
          } else {
            console.log("⚠️ No active doctor found for high risk alert");
          }
        } else {
          console.log(
            `✅ Normal risk level (${riskScore}%) - no doctor PDF needed`
          );
        }

        // Step 4: Update database with calculation results
        await MrModel.findOneAndUpdate(
          {
            PhoneNo: from,
            "ascvdData.timestamp": messages.timestamp,
          },
          {
            $set: {
              "ascvdData.$.calculationId": calculationResponse.data.id,
              "ascvdData.$.riskScore": riskScore,
              "ascvdData.$.riskCategory": riskCategory,
              "ascvdData.$.patientId": patientId,
              "ascvdData.$.pdfFileName": pdfResponse.data.fileName,
              "ascvdData.$.pdfUrl": patientPdfUrl,
              "ascvdData.$.calculatedAt": new Date(),
              "ascvdData.$.status": "completed",
            },
          }
        );

        console.log("✅ ASCVD process completed successfully");

        return {
          success: true,
          calculationId: calculationResponse.data.id,
          patientId: patientId,
          riskScore: riskScore,
          riskCategory: riskCategory,
          pdfFileName: pdfResponse.data.fileName,
          pdfUrl: patientPdfUrl,
          patientNotified: !!patientPhoneNo,
          doctorNotified: m_common.isHighRisk(riskScore) && !!activeDoctor,
        };
      } else {
        throw new Error("Patient PDF generation failed - no filename returned");
      }
    } else {
      throw new Error(
        `Calculation failed with status: ${calculationResponse.status}`
      );
    }
  } catch (error) {
    console.error("❌ ASCVD calculation/PDF error:", error.message);

    // Send error message to user
    await m_waSend.sendWhatsAppMessage(
      messages,
      null,
      `❌ **Error**\n\nUnknown error identified.\n Please try again later.`
    );

    // Update database with error status
    await MrModel.findOneAndUpdate(
      {
        PhoneNo: from,
        "ascvdData.timestamp": messages.timestamp,
      },
      {
        $set: {
          "ascvdData.$.status": "error",
          "ascvdData.$.error": error.message,
          "ascvdData.$.errorAt": new Date(),
        },
      }
    );

    return {
      success: false,
      error: error.message,
      patientId: patientPhoneNo ? `#${patientPhoneNo.slice(-4)}` : "#001",
    };
  }
};

const getRaceString = (raceCode) => {
  switch (raceCode) {
    case "1":
      return "White";
    case "2":
      return "Black";
    case "3":
      return "Other";
    default:
      return "Other";
  }
};

const getSmokerString = (smokerCode) => {
  switch (smokerCode) {
    case "1":
      return "Never";
    case "2":
      return "Current";
    case "3":
      return "Former";
    default:
      return "Never";
  }
};

Object.assign(module.exports, {
  sendAscvdFlow,
  createAscvdFlow,
  calculateAndSendAscvdPdf,
  getRaceString,
  getSmokerString
});
