// assessments/lesio — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const sendTransactionalLesioPdfToPatient = async (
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
          name: "lesio_eng_pdf", // 🔥 Your approved template name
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
      body: `LesioPatientPdf`,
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
    console.log(`💾 lesio pt pdf message saved to database`);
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

const LESIO_SUCCESS_TEXT =
  "Thank you, please connect with your doctor for more info on your health.";

const calculateAndSendLesioPdf = async (
  actualFormData,
  messages,
  from
) => {
  try {
    console.log("🦷 Starting LESIO calculation and PDF generation (lesiometer - 2026-01-22)...");

    // Prepare data for API call - map form fields to API expected format
    const calculationData = {
      pt_phone_number: from.slice(2, 12), // Remove country code (91)
      dryness: actualFormData.dryness,
      pain: actualFormData.pain,
      ulcers: actualFormData.ulcers,
      ulcer_size: actualFormData.ulcer_size,
      burning: actualFormData.burning,
      mouth_opening: actualFormData.mouth_opening,
      patches: actualFormData.patches,
      smoking: actualFormData.smoking,
      tobacco_years: actualFormData.tobacco_years,
      betel_nut: actualFormData.betel_nut,
      alcohol: actualFormData.alcohol,
	    report_lang: actualFormData.report_lang || "en",
    };

    console.log("📊 Sending LESIO calculation data (lesiometer - 2026-01-22):", calculationData);

    // Step 1: Calculate LESIO Risk
    const calculationResponse = await axios.post(
      "https://risk.assessment1.digilateral.com/api/lesio/calculate-lesio",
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
        "✅ LESIO calculation successful (lesiometer - 2026-01-22), ID:",
        calculationResponse.data.id
      );

      const calculationId = calculationResponse.data.id;

      // Step 2: Generate PDF
      console.log("📄 Generating LESIO PDF report (lesiometer - 2026-01-22)...");

      const pdfResponse = await axios.get(
        `https://risk.assessment1.digilateral.com/api/lesio/generatePdf?id=${calculationId}`,
        {
          timeout: 30000, // 30 seconds for PDF generation
        }
      );

      if (pdfResponse.data && pdfResponse.data.fileName) {
        console.log(
          "✅ LESIO PDF generated successfully (lesiometer - 2026-01-22):",
          pdfResponse.data.fileName
        );

        const pdfUrl = `https://risk.assessment1.digilateral.com/pdfs/${pdfResponse.data.fileName}`;

        // Send PDF to the user who completed the form
        //await sendWhatsAppDocument(
        //from,
        //pdfUrl,
        //pdfResponse.data.fileName,
        //messages
        //);

        // Send patient PDF to patient (if phone provided)
        if (from && from.length >= 10) {
          console.log(`📞 Sending PDF to patient: ${from}`);

          const patientSuccess = await sendTransactionalLesioPdfToPatient(
            from,
            pdfUrl,
            pdfResponse.data.fileName,
            //messages
	      calculationResponse.data.participant_id
          );

          await m_waSend.sendWhatsAppMessage(
  messages,
  null,
  LESIO_SUCCESS_TEXT
);


          // if (patientSuccess.success) {
          //   await sendWhatsAppMessage(
          //     messages,
          //     null,
          //     `👤 *Participant ${patientId} Notified*\n\nPDF report sent to mobile number: ${from}`
          //   );
          // }
        } else {
          console.log(
            "📞 No patient phone provided, skipping patient notification"
          );
        }


        return {
          success: true,
          calculationId: calculationId,
          // patientId: patientId,
          // riskScore: riskScore,
          // riskCategory: riskCategory,
          pdfFileName: pdfResponse.data.fileName,
          // patientNotified: !!patientPhoneNo,
          pdfUrl: pdfUrl,
        };
      } else {
        console.error("❌ PDF generation failed - no fileName in response (lesiometer - 2026-01-22)");
        await m_waSend.sendWhatsAppMessage(
  messages,
  null,
  "Something went wrong, please try again"
);

        return {
          success: false,
          error: "PDF generation failed - no fileName in response",
        };
      }
    } else {
      console.error("❌ LESIO calculation failed (lesiometer - 2026-01-22):", calculationResponse.data);
      await m_waSend.sendWhatsAppMessage(
  messages,
  null,
  "Something went wrong, please try again"
);

      return {
        success: false,
        error: calculationResponse.data?.message || "Calculation failed",
      };
    }
  } catch (error) {
    console.error("❌ Error in LESIO calculation (lesiometer - 2026-01-22):", error.message);
    if (error.response) {
      console.error("Response data:", error.response.data);
      console.error("Response status:", error.response.status);
    }
    await m_waSend.sendWhatsAppMessage(
  messages,
  null,
  "Something went wrong, please try again"
);


    return {
      success: false,
      error: error.message,
    };
  }
};

const createLesioFlow = async (req, res) => {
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

    if (flow_token === "LESIO") {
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
          !formData?.dryness ||
          !formData?.pain ||
          !formData?.ulcers ||
          !formData?.ulcer_size ||
          !formData?.burning ||
          !formData?.mouth_opening ||
          !formData?.patches ||
          !formData?.smoking ||
           !formData?.tobacco_years ||
          !formData?.betel_nut ||
          !formData?.alcohol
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

        // Store in global storage for lesiometer - 2026-01-22
        if (!global.tempLesioStore) {
          global.tempLesioStore = [];
        }

        global.tempLesioStore.push({
          sessionKey: `lesio_${Date.now()}_${Math.random()
            .toString(36)
            .substr(2, 9)}`,
          formData: formData,
          status: "data_submitted",
          timestamp: new Date(),
        });

        console.log("📦 LESIO form data stored (lesiometer - 2026-01-22):", formData);

        const successResponse = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: {
              message: "You've successfully submitted the assessment!",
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
    console.error("Error in LESIO flow:", error);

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

const sendLesioHindFlow = async (

  recipientPhoneNumber,

  patientName,

  messages,

  value,  // ✅ RENAME FROM 'statuses' TO 'value'
  creds = {}

) => {

  const LESIO_FLOW_ID = creds.flowIds?.lesioHindi || creds.flowIds?.lesio || "1558175968824129";
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;

  try {

    console.log(

      `🦷 Starting Hindi Oral Lesion assessment for ${patientName} (${recipientPhoneNumber})`

    );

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

            text: "Hindi Oral Lesion Risk Assessment Initiated.",

          },

          action: {

            name: "flow",

            parameters: {

              flow_message_version: "3",

              flow_token: "LESIO",

              flow_id: LESIO_FLOW_ID,

              flow_cta: "Start Assessment",

              flow_action: "navigate",

              flow_action_payload: {

                screen: "USER_FORM",

                data: {

                  patient_name: patientName,

                  phone_number: recipientPhoneNumber.replace(/^91/, ""),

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

    console.log("✅ Hindi Lesion flow sent successfully");

    const whatsappMessageId = response.data.messages[0].id;

    console.log(`📤 Hindi Lesion flow message sent - ID: ${whatsappMessageId}`);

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

      pricingUpdated: false,

    };

    await Whatsapp.findOneAndUpdate(

      { From: recipientPhoneNumber },

      {

        $push: { Messages: newMessage, msgCount: newMessage },

        $set: { lastTimeStamp: newMessage.timestamp },

      },

      { upsert: true, new: true }

    );

    console.log("💾 Hindi Lesion flow message saved to database");

    return response.data;

  } catch (error) {

    console.error(

      "❌ Error sending Lesion flow:",

      error.response?.data || error.message

    );

    // Fallback message - now with correct 'value' parameter

    await m_waSend.sendWhatsAppMessage(

      messages,

      value,  // ✅ NOW THIS IS THE FULL VALUE OBJECT

      `❌ **Oral Lesion Assessment Error**\n\nUnable to start the oral lesion assessment right now. Please try again later or contact support.`

    );

    throw error;

  }

};

const sendLesioEngFlow = async (

  recipientPhoneNumber,

  patientName,

  messages,

  value,  // ✅ RENAME FROM 'statuses' TO 'value'
  creds = {}

) => {

  const LESIO_FLOW_ID = creds.flowIds?.lesio || "1405685061027338";
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;

  try {

    console.log(

      `🦷 Starting Oral Lesion assessment for ${patientName} (${recipientPhoneNumber})`

    );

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

            text: "Oral Lesion Risk Assessment Initiated.",

          },

          action: {

            name: "flow",

            parameters: {

              flow_message_version: "3",

              flow_token: "LESIO",

              flow_id: LESIO_FLOW_ID,

              flow_cta: "Start Assessment",

              flow_action: "navigate",

              flow_action_payload: {

                screen: "USER_FORM",

                data: {

                  patient_name: patientName,

                  phone_number: recipientPhoneNumber.replace(/^91/, ""),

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

    console.log("✅ Lesion flow sent successfully");

    const whatsappMessageId = response.data.messages[0].id;

    console.log(`📤 Lesion flow message sent - ID: ${whatsappMessageId}`);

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

      pricingUpdated: false,

    };

    await Whatsapp.findOneAndUpdate(

      { From: recipientPhoneNumber },

      {

        $push: { Messages: newMessage, msgCount: newMessage },

        $set: { lastTimeStamp: newMessage.timestamp },

      },

      { upsert: true, new: true }

    );

    console.log("💾 Lesion flow message saved to database");

    return response.data;

  } catch (error) {

    console.error(

      "❌ Error sending Lesion flow:",

      error.response?.data || error.message

    );

    // Fallback message - now with correct 'value' parameter

    await m_waSend.sendWhatsAppMessage(

      messages,

      value,  // ✅ NOW THIS IS THE FULL VALUE OBJECT

      `❌ **Oral Lesion Assessment Error**\n\nUnable to start the oral lesion assessment right now. Please try again later or contact support.`

    );

    throw error;

  }

};

Object.assign(module.exports, {
  sendTransactionalLesioPdfToPatient,
  LESIO_SUCCESS_TEXT,
  calculateAndSendLesioPdf,
  createLesioFlow,
  sendLesioHindFlow,
  sendLesioEngFlow
});
