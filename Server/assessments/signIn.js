// assessments/signIn — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const MrModel = require("../Models/MrModel");
const socket = require("../WebSocket");
const axios = require("axios");
const { resolveTenantByMode } = require("../lib/tenant");
const {
  getFlowState,
  updateFlowState,
  isActionAllowed,
  resetFlowState,
  initFlowState
} = require('../Controllers/flowStateManager');
const m_flowCrypto = require("../lib/flowCrypto");
const m_waSend = require("../lib/waSend");

const addMr = async (req, res) => {
  try {
    const { MrId, MrName, Password, CompanyName } = req.body;

    if (!MrId || !MrName || !Password || !CompanyName) {
      return res.status(400).json({ message: "All fields are required." });
    }

    const existingMr = await MrModel.findOne({ MrId });
    if (existingMr) {
      return res
        .status(409)
        .json({ message: "MR with this ID already exists." });
    }

    const newMr = new MrModel({
      MrId,
      MrName,
      Password,
      CompanyName,
    });

    await newMr.save();

    return res
      .status(201)
      .json({ message: "MR added successfully", mr: newMr });
  } catch (error) {
    console.error("Error adding MR:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

const sendSignInFlow = async (recipientPhoneNumber, profile, creds = {}) => {
  const io = socket.getIo();
  const isCompany = creds.mode === 'company';
  const FLOW_ID = creds.flowIds?.signIn || (isCompany ? "2099764604141765" : "1500476707520673");
  const flowToken = "SignIn";
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const SYSTEMTOKEN = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;

  const messagePayload = {
    messaging_product: "whatsapp",
    to: recipientPhoneNumber,
    type: "interactive",
    interactive: {
      type: "flow",
      body: {
        text: "Welcome to digiLATERAL’s Risk Assessments Test.\nSign-in with your User ID & Password to proceed.",
      },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_id: FLOW_ID,
          flow_cta: "Sign in",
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

    console.log("✅ Flow sent successfully:", response.data);

     const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 Flow message sent - ID: ${whatsappMessageId}`);

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const newMessage = {
      timestamp,
      body: "**$$Interactive Flow$$**",
	     id: whatsappMessageId,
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
      userType: "Admin",
      interactiveMsg: {
        type: "flow",
        body: {
          text: "Welcome to ASCVD 10 year risk calculator.\n Sign in to proceed!",
        },
        buttons: [{ text: "Sign in" }],
      },
    };
     console.log("SIGNiN DATATTTT",newMessage);
     console.log("Numberrrrr", recipientPhoneNumber)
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

const createSignIn = async (req, res) => {
  let aesKeyBuffer, initialVectorBuffer;
  try {
   
     // ─── DB mode detection ───────────────────────────
    const { getModels } = require('../config/multidb');
    const tenant = await resolveTenantByMode(req.query.mode);
    const mode = tenant.slug === 'company' ? 'company' : 'demo'; // legacy compat
    const { MrModel, Whatsapp, DoctorConsent } = getModels(tenant);
    console.log('🔍 createSignIn mode:', mode); // verify this logs 'company'
    // ────────────────────────────────────────────────

    if (!req.body || typeof req.body !== "object") {
      return res.status(400).json({
        success: false,
        message: "Request body is required",
      });
    }
    const { encrypted_aes_key, encrypted_flow_data, initial_vector } = req.body;
    if (!encrypted_aes_key || !encrypted_flow_data || !initial_vector) {
      return res.status(400).json({
        success: false,
        message: "Invalid request: missing encrypted payload fields",
      });
    }
    const decrypted = m_flowCrypto.decryptRequest(req.body, m_flowCrypto.getPrivateKey(tenant));
    const { decryptedBody } = decrypted;
    aesKeyBuffer = decrypted.aesKeyBuffer;
    initialVectorBuffer = decrypted.initialVectorBuffer;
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

    if (flow_token === "SignIn") {
      if (action === "INIT") {
        const response = m_flowCrypto.encryptResponse(
          {
            ...SCREEN_RESPONSES.SIGN_IN,
            data: {
              ...SCREEN_RESPONSES.SIGN_IN.data,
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
        if (!formData?.mrid || !formData?.password) {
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

        // Step 1: Check if MRID exists
        const existingMR = await MrModel.findOne({ MrId: formData.mrid });

        if (!existingMR) {
          // 🔥 MARK AS INVALID CREDENTIALS
          const sessionKey = `signin_invalid_${Date.now()}`;
          global.tempSignInStore = global.tempSignInStore || [];
          global.tempSignInStore.push({
            sessionKey,
            formData,
            timestamp: new Date(),
            status: "invalid_credentials", // 👈 Special status
            reason: "user_not_found",
            mrid: formData.mrid,
          });

          const errorResponse = m_flowCrypto.encryptResponse(
            {
              screen: "ERROR_SCREEN",
              data: {
                message:
                  "User not found. Please contact your company head office.",
              },
            },
            aesKeyBuffer,
            initialVectorBuffer
          );
          return res.send(errorResponse);
        }

        // Step 2: Check password
        if (existingMR.Password !== formData.password) {
          // 🔥 MARK AS INVALID CREDENTIALS
          const sessionKey = `signin_invalid_${Date.now()}`;
          global.tempSignInStore = global.tempSignInStore || [];
          global.tempSignInStore.push({
            sessionKey,
            formData,
            timestamp: new Date(),
            status: "invalid_credentials", // 👈 Special status
            reason: "wrong_password",
            mrid: formData.mrid,
            mrData: existingMR,
          });

          const errorResponse = m_flowCrypto.encryptResponse(
            {
              screen: "ERROR_SCREEN",
              data: { message: "Invalid credentials. Please try again." },
            },
            aesKeyBuffer,
            initialVectorBuffer
          );
          return res.send(errorResponse);
        }

        // 🔥 VALID CREDENTIALS - Store success data
        const sessionKey = `signin_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`;

        console.log("📋 Storing SignIn data:", formData);
        console.log("🔑 Session key:", sessionKey);

        try {
          global.tempSignInStore = global.tempSignInStore || [];
          global.tempSignInStore.push({
            sessionKey,
            formData,
            timestamp: new Date(),
            status: "data_submitted", // 👈 Success status
            mrid: formData.mrid,
            mrData: existingMR,
          });

          // Keep only last 10 entries
          if (global.tempSignInStore.length > 10) {
            global.tempSignInStore = global.tempSignInStore.slice(-10);
          }

          console.log("✅ SignIn data stored successfully");
        } catch (error) {
          console.error("❌ Error storing SignIn data:", error);
        }

        // Send success response
        const successResponse = m_flowCrypto.encryptResponse(
          {
            screen: "COMPLETE",
            data: { message: "You've successfully signed in!" },
          },
          aesKeyBuffer,
          initialVectorBuffer
        );
        return res.send(successResponse);
      }
    }

    // Fallback invalid request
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
    console.error("Error in SignIn:", error);
    // If decryption failed, aesKeyBuffer/initialVectorBuffer are never set — return plain JSON
    const hasEncryptionKeys =
      typeof aesKeyBuffer !== "undefined" &&
      typeof initialVectorBuffer !== "undefined";
    if (!hasEncryptionKeys) {
      return res.status(500).json({
        success: false,
        message: "Internal Server Error",
        error: error.message,
      });
    }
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

const handleLogout = async (phoneNumber, messages, statuses, creds = {}) => {
  try {
    
    const { getModels } = require('../config/multidb');
  const { MrModel, DoctorConsent } = getModels(creds.tenant || creds.mode);
    console.log(`🚪 Logout requested for: ${phoneNumber}`);

    // Find MR user
    const mrUser = await MrModel.findOne({ PhoneNo: phoneNumber });

    if (!mrUser) {
      await m_waSend.sendWhatsAppMessage(
        messages,
        statuses,
        `❌ **Error**\n\nUser not found.`
      );
      return;
    }

    // 🔥 DEACTIVATE SESSION
    if (mrUser.sessionData) {
      mrUser.sessionData.isActive = false;
      mrUser.sessionData.logoutTime = new Date(); // Optional: Track logout time
    }

    // Deactivate any active doctors (safety measure)
    if (Array.isArray(mrUser.DoctorDetails)) {
      mrUser.DoctorDetails.forEach(doctor => {
        if (doctor.active === true) {
          doctor.active = false;
          doctor.sessionEndTime = new Date();
        }
      });
    }

    // 🔥 DEACTIVATE ALL DOCTOR CONSENTS FOR THIS MR
    try {
      const consentUpdateResult = await DoctorConsent.updateMany(
        { 
          mrPhoneNumber: phoneNumber,
          isActive: true,
          consentStatus: 'approved'
        },
        { 
          isActive: false,
          deactivatedAt: new Date(),
          deactivatedReason: 'MR logout'
        }
      );
      
      console.log(`🔒 Deactivated ${consentUpdateResult.modifiedCount} doctor consents for MR: ${phoneNumber}`);
      
      if (consentUpdateResult.modifiedCount > 0) {
        console.log(`📋 Doctor consents deactivated due to MR logout`);
      }
    } catch (consentError) {
      console.error(`❌ Error deactivating doctor consents:`, consentError);
      // Don't fail the logout process, just log the error
    }

    // Save changes
    await mrUser.save();

    console.log(`✅ User ${phoneNumber} logged out successfully`);

    // 🔥 SEND LOGOUT CONFIRMATION WITH GREY TEXT STYLE
    await m_waSend.sendWhatsAppMessage(
      messages,
      statuses,
      `👋 *Signed Out Successfully*\n\nYou have been signed out of your session.\n\n_If you want to login again, send_ *wazzupgerd*`,
      creds
    );

    // Clear any flow states
    updateFlowState(phoneNumber, 'LOGGED_OUT', null, creds.tenant?.slug || creds.mode || 'demo');

  } catch (error) {
    console.error(`❌ Error handling logout for ${phoneNumber}:`, error);

    await m_waSend.sendWhatsAppMessage(
      messages,
      statuses,
      `❌ **Logout Error**\n\nThere was an error logging you out. Please try again.`
    );
  }
};

Object.assign(module.exports, {
  addMr,
  sendSignInFlow,
  createSignIn,
  handleLogout
});
