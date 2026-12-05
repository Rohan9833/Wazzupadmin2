// lib/waSend — split from AdminController (phase 2, no behaviour change)
const Whatsapp = require("../Models/whatsappDataModel");
const socket = require("../WebSocket");
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const {
  getFlowState,
  updateFlowState,
  isActionAllowed,
  resetFlowState,
  initFlowState
} = require('../Controllers/flowStateManager');
const m_ascvd = require("../assessments/ascvd");
const m_bfi = require("../assessments/bfi");
const m_copd = require("../assessments/copd");
const m_doctorDetails = require("../assessments/doctorDetails");
const m_gerd = require("../assessments/gerd");
const m_gerdFssg = require("../assessments/gerdFssg");
const m_iron = require("../assessments/iron");
const m_osdi = require("../assessments/osdi");
const m_signIn = require("../assessments/signIn");

async function sendWhatsAppMessage(messages, value, text, creds = {}) {
  try {

  const { getModels } = require('../config/multidb');
  const isCompany = creds.mode === 'company';
  const _phoneId = creds.PHONE_ID || process.env.PHONE_ID;         // ← rename to _phoneId
  const _token = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;     // ← rename to _token
  const { Whatsapp } = getModels(creds.tenant || (isCompany ? 'company' : 'demo'));

    const io = socket.getIo();


    const response = await axios.post(
      `https://graph.facebook.com/v22.0/${_phoneId}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: messages?.from,
        type: "text",
        text: { body: text },
      },
      {
        headers: {
          Authorization: `Bearer ${_token}`,
          "Content-Type": "application/json",
        },
      }
    );

    const profile = value?.contacts[0]?.profile?.name;
    const whatsappMessageId = response.data.messages[0].id;
    const timestamp = Math.floor(Date.now() / 1000).toString();

    console.log(`📤 Text message sent - ID: ${whatsappMessageId}`);

    // ✅ Store actual message text, not placeholder
    const newMessage = {
      timestamp,
      body: text, // ✅ Store the actual message text
      id: whatsappMessageId,
      userType: "Admin",
      statusId: whatsappMessageId,
      status: "sent",
      replyId: messages?.context?.id || "",
      messageCategory: null,
      conversationOrigin: null,
      isBillable: null,
      conversationId: null,
      pricingModel: null,
      isFreeMessage: null,
      messageCharge: 0,
      pricingUpdated: false
    };

    let existingDoc = await Whatsapp.findOne({ From: messages?.from });

    if (existingDoc) {
      // Push new message to existing doc
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    } else {
      // Create new doc
      const data = await Whatsapp.create({
        profile: profile,
        From: messages?.from,
        lastTimeStamp: timestamp,
        To: value?.metadata?.display_phone_number || "",
        Messages: [newMessage],
        msgCount: [newMessage],
      });
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }

    return response.data;
  } catch (error) {
    console.error(
      "Error sending message:",
      error.response?.data || error.message
    );
    throw error;
  }
}

async function sendWhatsAppButtons(to, bodyText, buttons, messages, statuses, creds = {}) {
  let cleanPhone = messages?.from?.replace(/[^\d]/g, "");
    const { getModels } = require('../config/multidb');
    const isCompany = creds.mode === 'company';
    const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
    const SYSTEMTOKEN = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
    const { Whatsapp } = getModels(creds.tenant || (isCompany ? 'company' : 'demo'));
  if (!cleanPhone.startsWith("91")) {
    cleanPhone = "91" + cleanPhone;
  }

  const response = await axios.post(
    `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
    {
      messaging_product: "whatsapp",
      to,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: bodyText },
        action: { buttons },
      },
    },
    {
      headers: { Authorization: `Bearer ${SYSTEMTOKEN}` },
    }
  );

  const whatsappMessageId = response.data.messages[0].id;
  console.log(`📤 Button message sent - ID: ${whatsappMessageId}`);
  
  // ✅ Define timestamp here!
  const timestamp = Math.floor(Date.now() / 1000).toString();
  
  const newMessage = {
    timestamp,
    body: bodyText, // ✅ Store the actual body text
    id: whatsappMessageId,
    userType: "Admin",
    statusId: whatsappMessageId,
    status: "sent",
    messageCharge: 0,
    pricingUpdated: false,
    interactiveMsg: {
      type: "button",
      body: {
        text: bodyText // Store actual text here too
      },
      buttons: buttons.map(btn => ({
        id: btn.reply.id,
        title: btn.reply.title
      }))
    }
  };

  console.log("📝 Saving message to DB:", newMessage); // Debug log

  await Whatsapp.findOneAndUpdate(
    { From: cleanPhone },
    {
      $push: { Messages: newMessage, msgCount: newMessage },
      $set: { lastTimeStamp: timestamp } // ✅ Use the timestamp variable
    },
    { upsert: true, new: true }
  );
  
  return response?.data?.messages[0]?.id;
}

async function sendWhatsAppList(to, bodyText, rows, messages, statuses) {
 
let cleanPhone = messages?.from?.replace(/[^\d]/g, "");
    if (!cleanPhone.startsWith("91")) {
      cleanPhone = "91" + cleanPhone;
    }

	const response = await axios.post(
    `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
    {
      messaging_product: "whatsapp",
      to,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: bodyText },
        action: {
          button: "Select",
          sections: [
            {
              title: "Options",
              rows,
            },
          ],
        },
      },
    },
    {
      headers: { Authorization: `Bearer ${systemToken}` },
    }
  );

 const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 Flow message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Whatsapp list`,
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


  return response?.data?.messages[0]?.id;
}

async function sendWhatsAppText(to, text, messages, statuses) {
let cleanPhone = messages?.from?.replace(/[^\d]/g, "");
    if (!cleanPhone.startsWith("91")) {
      cleanPhone = "91" + cleanPhone;
    }

	const response = await axios.post(
    `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
    {
      messaging_product: "whatsapp",
      to,
      text: { body: text },
    },
    {
      headers: { Authorization: `Bearer ${systemToken}` },
    }
  );

const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 Flow message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Whatsapp Test`,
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

  return response?.data?.messages[0]?.id;
}

const sendInvalidActionMessage = async (from, expectedAction, messages, value, creds = {}) => {
  const state = getFlowState(from, creds.tenant?.slug || creds.mode || 'demo');
  let message = `⚠️ *Invalid Input*`;
  const { getModels } = require('../config/multidb');
  const { MrModel, DoctorConsent } = getModels(creds.tenant || creds.mode);
  // Helper function to check cooldown
  const canResendFlow = (phoneNumber, flowType) => {
    const cooldownKey = `${phoneNumber}_${flowType}`;
    const lastSent = global.flowResendCooldown.get(cooldownKey);
    const COOLDOWN_MS = 30000; // 30 seconds

    if (lastSent && (Date.now() - lastSent) < COOLDOWN_MS) {
      console.log(`⏳ Flow ${flowType} on cooldown for ${phoneNumber}`);
      return false;
    }

    global.flowResendCooldown.set(cooldownKey, Date.now());
    
    // Clean up old entries (keep only last 20)
    if (global.flowResendCooldown.size > 20) {
      const entries = Array.from(global.flowResendCooldown.entries());
      entries.slice(0, entries.length - 20).forEach(([key]) => 
        global.flowResendCooldown.delete(key)
      );
    }

    return true;
  };

  switch (state.currentState) {
    case 'INITIAL':
      await sendWhatsAppMessage(messages, value, message, creds);
      break;

    case 'SIGN_IN':
      await sendWhatsAppMessage(messages, value, message, creds);

      // ✅ Check cooldown before resending
      if (!canResendFlow(from, 'SIGN_IN')) {
        console.log(`⚠️ SignIn flow already sent recently to ${from} - skipping resend`);
        break;
      }

      // 🔥 Resend sign-in flow after 2 seconds
      setTimeout(async () => {
        try {
const mrUser = await MrModel.findOne({ PhoneNo: from });
          if (mrUser) {
            await m_signIn.sendSignInFlow(from, mrUser?.MrName || 'User', creds);
            console.log(`✅ Resent SignIn flow to ${from}`);
          } else {
            console.log(`⚠️ MR user not found for ${from}`);
          }
        } catch (error) {
          console.error(`❌ Error resending SignIn flow:`, error);
        }
      }, 2000);
      break;

    case 'DOCTOR_DETAILS':
      await sendWhatsAppMessage(messages, value, message, creds);

      // ✅ Check cooldown before resending
      if (!canResendFlow(from, 'DOCTOR_DETAILS')) {
        console.log(`⚠️ DoctorDetails flow already sent recently to ${from} - skipping resend`);
        break;
      }

      setTimeout(async () => {
        try {
const mrUser = await MrModel.findOne({ PhoneNo: from });
          if (mrUser) {
            await m_doctorDetails.sendDoctorDetailsFlow(from, mrUser?.MrName || 'User', creds);
            console.log(`✅ Resent DoctorDetails flow to ${from}`);
          } else {
            console.log(`⚠️ MR user not found for ${from}`);
          }
        } catch (error) {
          console.error(`❌ Error resending DoctorDetails flow:`, error);
        }
      }, 2000);
      break;

    case 'ASSESSMENT_MENU':
      await sendWhatsAppMessage(messages, value, message ,{
       mode,
       PHONE_ID: ACTIVE_PHONE_ID,
       SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN
      });

      // ✅ Check cooldown before resending
      if (!canResendFlow(from, 'ASSESSMENT_MENU')) {
        console.log(`⚠️ Assessment Menu already sent recently to ${from} - skipping resend`);
        break;
      }

      setTimeout(async () => {
        try {
          const mrUser = await MrModel.findOne({ PhoneNo: from });
          if (mrUser) {
            await sendAssessmentMenuList(from, mrUser?.MrName || 'User', messages);
            console.log(`✅ Resent Assessment Menu to ${from}`);
          } else {
            console.log(`⚠️ MR user not found for ${from}`);
          }
        } catch (error) {
          console.error(`❌ Error resending Assessment Menu:`, error);
        }
      }, 2000);
      break;

    case 'ASSESSMENT_IN_PROGRESS':
      await sendWhatsAppMessage(messages, value, message, creds);

      // ✅ Check cooldown before resending
      const assessmentType = state.assessmentType || 'ASCVD';
      if (!canResendFlow(from, `ASSESSMENT_${assessmentType}`)) {
        console.log(`⚠️ ${assessmentType} flow already sent recently to ${from} - skipping resend`);
        break;
      }

      setTimeout(async () => {
        try {
          const mrUser = await MrModel.findOne({ PhoneNo: from });
          if (mrUser) {
            switch (assessmentType.toUpperCase()) {
              case 'ASCVD':
                await m_ascvd.sendAscvdFlow(from, mrUser?.MrName || 'User', creds);
                console.log(`✅ Resent ASCVD flow to ${from}`);
                break;
              case 'COPD_ASSESSMENT':
              case 'COPD':
                await m_copd.sendCopdFlow(from, mrUser?.MrName || 'User', messages, null, creds);
                console.log(`✅ Resent COPD flow to ${from}`);
                break;
              case 'GERD':
                await m_gerd.sendGerdFlow(from, mrUser?.MrName || 'User', creds);
                console.log(`✅ Resent GERD flow to ${from}`);
                break;
              case 'GERD-FSSG':
              case 'FSSG':
                await m_gerdFssg.sendGerdFssgFlow(from, mrUser?.MrName || 'User', creds);
                console.log(`✅ Resent FSSG flow to ${from}`);
                break;
              case 'OSDI':
                await m_osdi.sendOsdiFlow(from, mrUser?.MrName || 'User', creds);
                console.log(`✅ Resent OSDI flow to ${from}`);
                break;
              case 'BFI':
                await m_bfi.sendBfiFlow(from, mrUser?.MrName || 'User', creds);
                console.log(`✅ Resent BFI flow to ${from}`);
                break;
              case 'IRON':
                await m_iron.sendIronDefFlow(from, mrUser?.MrName || 'User', creds);
                console.log(`✅ Resent IRON flow to ${from}`);
                break;
              default:
                await sendAssessmentMenuList(from, mrUser?.MrName || 'User', messages, creds);
                console.log(`⚠️ Unknown assessment type, sent menu to ${from}`);
            }
          } else {
            console.log(`⚠️ MR user not found for ${from}`);
          }
        } catch (error) {
          console.error(`❌ Error resending assessment flow:`, error);
        }
      }, 2000);
      break;

    case 'ASSESSMENT_COMPLETE':
      await sendWhatsAppMessage(messages, value, message, creds);

      // ✅ Check cooldown before resending
      if (!canResendFlow(from, 'COMPLETION_BUTTONS')) {
        console.log(`⚠️ Completion buttons already sent recently to ${from} - skipping resend`);
        break;
      }

      setTimeout(async () => {
        try {
          const assessmentType = state.assessmentType || 'ASCVD';
          await sendAssessmentCompletionButtons(
            from,
            assessmentType,
            messages,
            null,
            '#001',
             creds
          );
          console.log(`✅ Resent Assessment Completion Buttons to ${from}`);
        } catch (error) {
          console.error(`❌ Error resending completion buttons:`, error);
        }
      }, 2000);
      break;

    case 'CAMP_STOPPED':
      await sendWhatsAppMessage(messages, value, message, creds);

      // ✅ Check cooldown before resending
      if (!canResendFlow(from, 'STOP_CAMP')) {
        console.log(`⚠️ Stop camp buttons already sent recently to ${from} - skipping resend`);
        break;
      }

      setTimeout(async () => {
        try {
          await sendStopCampConfirmationButtons(from, messages, null, creds);
          console.log(`✅ Resent Stop Camp Confirmation to ${from}`);
        } catch (error) {
          console.error(`❌ Error resending stop camp buttons:`, error);
        }
      }, 2000);
      break;

    default:
      await sendWhatsAppMessage(messages, value, message, creds);
  }
};

const sendWhatsAppDocument = async (
  recipientPhoneNumber,
  documentUrl,
  fileName,
  messages,
  creds = {}
) => {

  const _phoneId = creds.PHONE_ID || process.env.PHONE_ID;
  const _token = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;

  // ✅ also pick correct DB model
  const { getModels } = require('../config/multidb');
  const { Whatsapp } = getModels(creds.tenant || creds.mode);

  try {
    const response = await axios({
      url: `https://graph.facebook.com/v23.0/${_phoneId}/messages`,
      method: "post",
      headers: {
        Authorization: `Bearer ${_token}`,
        "Content-Type": "application/json",
      },
      data: {
        messaging_product: "whatsapp",
        to: recipientPhoneNumber,
        type: "document",
        document: {
          link: documentUrl,
          filename: fileName,
        },
      },
    });

    console.log("✅ PDF document sent successfully");

 const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 WhatsappDocument message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Whatsapp Document`,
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
    console.log(`💾 Whatsapp Document message saved to database`);


    return response.data;
  } catch (error) {
    console.error("❌ Error sending PDF document:", error.message);
    throw error;
  }
};

const sendLanguageSelectionList = async (
  recipientPhoneNumber,
  profile,
  messages,
  creds = {}
) => {
  // Phase 3: tenant creds override the demo defaults.
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const bodyText = `Please select your preferred language:`;

  const sections = [
    {
      title: "🌐 Language Options",
      rows: [
        {
          id: "lang_en",
          title: "English",
          description: "Continue in English",
        },
        {
          id: "lang_hi",
          title: "हिंदी",
          description: "हिंदी में जारी रखें",
        },
      ],
    },
  ];

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: recipientPhoneNumber,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: bodyText },
          action: {
            button: "Select Language",
            sections: sections,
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

    const whatsappMessageId = response.data.messages[0].id;
    const timestamp = Math.floor(Date.now() / 1000).toString();

    console.log(`📤 Language selection list sent - ID: ${whatsappMessageId}`);

    const newMessage = {
      timestamp,
      body: bodyText,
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
        type: "list",
        body: {
          text: bodyText,
        },
        action: {
          button: "Select Language",
          sections: sections.map(section => ({
            title: section.title,
            rows: section.rows.map(row => ({
              id: row.id,
              title: row.title,
              description: row.description,
            })),
          })),
        },
      },
    };

    await Whatsapp.findOneAndUpdate(
      { From: recipientPhoneNumber },
      {
        $push: { Messages: newMessage, msgCount: newMessage },
        $set: { lastTimeStamp: timestamp },
      },
      { upsert: true, new: true }
    );

    console.log("✅ Language selection menu sent successfully");
    return response.data;
  } catch (error) {
    console.error("❌ WhatsApp API Error (Language Menu):");
    console.error("Status:", error.response?.status);
    console.error("Error:", JSON.stringify(error.response?.data, null, 2));
    throw error;
  }
};

const sendAssessmentMenuList = async (
  recipientPhoneNumber,
  profile,
  messages,
  creds = {}
) => {
  // Phase 3: tenant creds override the demo defaults.
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const bodyText = `Hey *${profile}*\n\nSelect Risk Assessment Test:`;

  const sections = [
    {
      title: "🫀 Cardiology",
      rows: [
        {
          id: "ascvd",
          title: "ASCVD Risk Calculator",
          description: "10-year cardiovascular disease risk",
        },
      ],
    },
    {
      title: "🫁 Respiratory",
      rows: [
        {
          id: "copd_assessment",
          title: "COPD Assessment",
          description: "Pulmonary disease evaluation",
        },
      ],
    },
    {
      title: "🫀 Gastroenterology",
      rows: [
        {
          id: "gerd-fssg",
          title: "GERD FSSG",
          description: "Gastroesophageal reflux disease risk",
        },
      ],
    },
    {
      title: "👁️ Ophthalmology",
      rows: [
        {
          id: "osdi",
          title: "OSDI",
          description: "Ocular Surface Disease Index",
        },
      ],
    },
    /*{
      title: "Gynaecology",
      rows: [
        {
          id: "iron",
          title: "Iron Deficiency",
          description: "Iron Deficiency Calculator",
        },
      ],
    },*/
    {
      title: "🦴 Ortho/Osteo",
      rows: [
        {
          id: "bfi",
          title: "BFI",
          description: "Bone Fracture Index with Bone Mineral Density",
        },
      ],
    },
  ];

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: recipientPhoneNumber,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: bodyText },
          action: {
            button: "Select Assessment",
            sections: sections,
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

    const whatsappMessageId = response.data.messages[0].id;
    const timestamp = Math.floor(Date.now() / 1000).toString();

    console.log(`📤 Assessment menu list sent - ID: ${whatsappMessageId}`);

    // ✅ Store actual message content with list details
    const newMessage = {
      timestamp,
      body: bodyText, // ✅ Store the actual body text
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
        type: "list",
        body: {
          text: bodyText
        },
        action: {
          button: "Select Assessment",
          sections: sections.map(section => ({
            title: section.title,
            rows: section.rows.map(row => ({
              id: row.id,
              title: row.title,
              description: row.description
            }))
          }))
        }
      }
    };

    await Whatsapp.findOneAndUpdate(
      { From: recipientPhoneNumber },
      {
        $push: { Messages: newMessage, msgCount: newMessage },
        $set: { lastTimeStamp: timestamp }
      },
      { upsert: true, new: true }
    );

    console.log("✅ Assessment menu sent successfully");
    return response.data;
  } catch (error) {
    console.error("❌ WhatsApp API Error Details:");
    console.error("Status:", error.response?.status);
    console.error("Error:", JSON.stringify(error.response?.data, null, 2));
    throw error;
  }
};

// Phase 4c: completion goes out as a template, not interactive buttons.
// One template per assessment (demo only). Each template carries its own
// assessment Flow on the "Next Patient" button, so one tap opens the flow
// directly with no second message. Stop Camp / Select Assessment are
// quick replies, same on every template. Types with no template (e.g.
// old GERD) fall back to the previous interactive buttons, and so does
// a failed template send (e.g. template not approved yet).
const COMPLETION_TEMPLATES = {
  ASCVD:'complete_ascvd',
  COPD: 'assessment_complete_copd',
  FSSG: 'assessment_complete_fssg',
  OSDI: 'assessment_complete_osdi',
  IRON: 'assessment_complete_iron',
  BFI: 'assessment_complete_bfi',
};

// Language per template: only ASCVD was created as English (US);
// the rest are plain English. Default is "en".
const COMPLETION_TEMPLATE_LANGUAGES = { ASCVD: "en_US" };

const sendAssessmentCompletionButtons = async (
  recipientPhoneNumber, assessmentType, messages, statuses, patientId, creds = {}, pdfUrl = null, pdfFileName = null
) => {

const bodyText = patientId
? `✅ *Participant ${patientId} Assessment Complete*\n\nWhat would you like to do next?`
: `✅ *${assessmentType} Assessment Complete*\n\nWhat would you like to do next?`;

  // Previous behaviour, kept as the fallback.
  const sendLegacyButtons = async () => {
    const buttons = [
      {
        type: "reply",
        reply: {
          id: `next_patient_${assessmentType.toLowerCase()}`,
          title: "Next Patient"
        }
      },
      {
        type: "reply",
        reply: {
          id: "stop_camp",
          title: "Stop Camp"
        }
      },
      // ✅ Only add for demo
      ...(creds.mode !== 'company' ? [{
        type: "reply",
        reply: {
          id: "select_assessment",
          title: "Select Assessment"
        }
      }] : [])
    ];

    try {
      const statusId = await sendWhatsAppButtons(
        recipientPhoneNumber,
        bodyText,
        buttons,
        messages,
        statuses,
        creds  // ✅ pass creds so it uses company phone
      );

      console.log(`✅ Assessment completion buttons sent for ${assessmentType}`);
      return statusId;
    } catch (error) {
      console.error("❌ Error sending assessment completion buttons:", error);
    }
  };

  const key = String(assessmentType || '').toUpperCase().replace('GERD-FSSG', 'FSSG');
  const templateName = COMPLETION_TEMPLATES[key];

  if (!templateName || !pdfUrl) return sendLegacyButtons();


  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: recipientPhoneNumber,
        type: "template",
        template: {
          name: templateName,
          language: { code: COMPLETION_TEMPLATE_LANGUAGES[key] || "en" },
          components: [
            {
    type: "header",
    parameters: [{ type: "document", document: { link: pdfUrl, filename: pdfFileName || "Report.pdf" } }]
  },
            {
              type: "body",
              parameters: [{ type: "text", text: patientId || String(assessmentType) }]
            },
            // Button 0: Flow button "Next Patient" — opens this assessment's
            // flow directly. flow_token is the static type string, same as
            // the interactive flow sends use (e.g. "ASCVD").
            {
              type: "button",
              sub_type: "flow",
              index: "0",
              parameters: [
               { type: "action", action: { flow_token: key } }
              ]
            },
            // Button 1: quick reply "Stop Camp"
            {
              type: "button",
              sub_type: "quick_reply",
              index: "1",
              parameters: [{ type: "payload", payload: "stop_camp" }]
            },
            // Button 2: quick reply "Select Assessment"
            {
              type: "button",
              sub_type: "quick_reply",
              index: "2",
              parameters: [{ type: "payload", payload: "select_assessment" }]
            }
          ]
        }
      },
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );

    const whatsappMessageId = response.data.messages[0].id;
    console.log(`✅ Assessment completion template ${templateName} sent for ${assessmentType}`);

    // Save to inbox history, same shape as the other template sends.
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const newMessage = {
      timestamp,
      body: `Template: ${templateName}`,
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
        $set: { lastTimeStamp: timestamp }
      },
      { upsert: true, new: true }
    );

    return whatsappMessageId;
  } catch (error) {
    console.error("❌ Error sending assessment completion template:", error?.response?.data || error);
    return sendLegacyButtons();
  }
};

const sendStopCampConfirmationButtons = async (
  recipientPhoneNumber,
  messages,
  statuses,
  creds = {}
) => {
  try {

      const { getModels } = require('../config/multidb');
      const { MrModel } = getModels(creds.tenant || creds.mode);

      // 🔥 GET MR USER AND CALCULATE SESSION STATS
    const mrUser = await MrModel.findOne({ PhoneNo: recipientPhoneNumber });

    if (!mrUser) {
      await sendWhatsAppMessage(
        messages,
        statuses,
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
                  assessment.riskCategory === "HIGH" ||
                  assessment.severity === "HIGH" || // For other assessment types
                  assessment.severity === "High"
                );
              }).length
            : 0;

          // 🔥 SET SESSION END TIME
        //  mrUser.DoctorDetails[i].active = false;
        //  mrUser.DoctorDetails[i].sessionEndTime = new Date();

          break;
        }
      }
    }

    if (!activeDoctor) {
      await sendWhatsAppMessage(
        messages,
        statuses,
        `⚠️ **No Active Doctor**\n\nNo active doctor session found.`,
	creds
      );
      return;
    }

    // 🔥 CALCULATE SESSION DURATION AND FORMAT TIMES
    // const startTime = activeDoctor.data[0].submittedAt  || activeDoctor.addedAt || new Date();
    // const endTime = new Date();
    // const sessionDate = startTime.toLocaleDateString("en-IN", { timeZone: 'Asia/Kolkata' });
    // const sessionStartTimeFormatted = startTime.toLocaleTimeString("en-IN", {
    //   timeZone: 'Asia/Kolkata',
    //   hour: "2-digit",
    //   minute: "2-digit",
    //   hour12: true
    // });
    // const sessionEndTimeFormatted = endTime.toLocaleTimeString("en-IN", {
    //   timeZone: 'Asia/Kolkata',
    //   hour: "2-digit",
    //   minute: "2-digit",
    //   hour12: true
    // });

    console.log(`📋 Session ended for doctor: ${activeDoctor.docName || activeDoctor.doctorName}`);
    console.log(`📊 Session stats - Screened: ${sessionStats.screened}, At Risk: ${sessionStats.atRisk}`);

    // Save the session end
    await mrUser.save();

    // 🔥 SEND DETAILED SESSION SUMMARY FIRST
//     await sendWhatsAppMessage(
//       messages,
//       statuses,
//       `👨🏻‍⚕️ *Doctor Session Ended*\n\n📋 *Doctor Details:*\n• Name: ${activeDoctor.docName || activeDoctor.doctorName}\n• Speciality: ${(activeDoctor.docSpec || activeDoctor.doctorSpeciality)?.replace(/_/g, ' ').split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ') || 'Not Specified'}\n• Mobile: ${activeDoctor.docPhoneNo || activeDoctor.doctorPhoneNo}\n• Code: ${activeDoctor.docCode || activeDoctor.doctorCode}\n\n📅 *Session Details:*\n• Date: ${sessionDate}\n• Start Time: ${sessionStartTimeFormatted}\n• End Time: ${sessionEndTimeFormatted}\n\n📊 *Assessment Summary:*\n• Total Screened: ${sessionStats.screened}\n• At Risk Patients: ${sessionStats.atRisk}`,
// creds
//     );

    // Session ends here: end the doctor session and send the session-end
    // template with the Doctor Details flow attached — the same pattern
    // as the completion template's Next Patient button. This is the same
    // thing tapping "New Doctor" did.
    updateFlowState(recipientPhoneNumber, 'DOCTOR_DETAILS', null, creds.tenant?.slug || 'demo');
    await m_doctorDetails.handleNewDoctorWorkflow(recipientPhoneNumber, messages, statuses, creds);
    console.log(`✅ Session end template sent after session end`);

  } catch (error) {
    console.error("❌ Error sending stop camp confirmation with session summary:", error);

    // 🔥 FALLBACK: session summary failed — still try to end the session
    // and send the session-end template (no buttons).
    try {
      updateFlowState(recipientPhoneNumber, 'DOCTOR_DETAILS', null, creds.tenant?.slug || 'demo');
      await m_doctorDetails.handleNewDoctorWorkflow(recipientPhoneNumber, messages, statuses, creds);
      console.log(`✅ Fallback session end template sent`);
    } catch (fallbackError) {
      console.error("❌ Error sending fallback session end template:", fallbackError);
    }
  }
};

const SESSION_END_TEMPLATE = 'doctor_session_ended';

// Session end, same pattern as the completion template: a Document header
// (the session summary PDF) + a Flow button (Doctor Details). The body is
// short — doctor name, screened, at-risk — the full summary lives in the
// PDF. Falls back to the direct flow message (text summary in its body)
// when there is no PDF (generation failed / PUBLIC_BASE_URL unset) or the
// template send fails — e.g. the template is not approved yet.
const sendSessionEndTemplate = async (recipientPhoneNumber, profile, opts, creds = {}) => {
  const { pdfUrl, pdfFileName, doctorName, screened, atRisk, summaryDetails } = opts || {};
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const systemToken = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const fullText = `👨🏻‍⚕️ *Doctor Session Ended*\n\n${summaryDetails}\n\nPlease fill doctor details to continue.`;

  // No PDF to attach — the template has a Document header, which Meta
  // requires on every send. Send the flow directly with the text summary.
  if (!pdfUrl) {
    console.log(`⚠️ No session summary PDF, sending direct flow instead of template`);
    return m_doctorDetails.sendDoctorDetailsFlow(recipientPhoneNumber, profile, creds, fullText);
  }

  try {
    const response = await axios.post(
      `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: recipientPhoneNumber,
        type: "template",
        template: {
          name: SESSION_END_TEMPLATE,
          language: { code: "en_US" },
          components: [
            // Header FIRST: the session summary PDF. Same shape as the
            // completion template's report PDF header.
            {
              type: "header",
              parameters: [{ type: "document", document: { link: pdfUrl, filename: pdfFileName || "Session-Summary.pdf" } }]
            },
            {
              type: "body",
              parameters: [
                { type: "text", text: doctorName || "-" },
                { type: "text", text: String(screened ?? "-") },
                { type: "text", text: String(atRisk ?? "-") },
              ]
            },
            // Flow button "Fill Doctor Details" — flow_token only, never
            // flow_action (Meta rejects it on template sends).
            {
              type: "button",
              sub_type: "flow",
              index: "0",
              parameters: [
                { type: "action", action: { flow_token: "DoctorDetails" } }
              ]
            }
          ]
        }
      },
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );

    const whatsappMessageId = response.data.messages[0].id;
    console.log(`✅ Session end template ${SESSION_END_TEMPLATE} sent`);

    // Save to inbox history, same shape as the other template sends.
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const newMessage = {
      timestamp,
      body: `Template: ${SESSION_END_TEMPLATE}`,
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
        $set: { lastTimeStamp: timestamp }
      },
      { upsert: true, new: true }
    );

    return whatsappMessageId;
  } catch (error) {
    console.error("❌ Error sending session end template:", error?.response?.data || error);
    // Fallback: direct flow message with the full summary in its body.
    return m_doctorDetails.sendDoctorDetailsFlow(recipientPhoneNumber, profile, creds, fullText);
  }
};

Object.assign(module.exports, {
  sendWhatsAppMessage,
  sendWhatsAppButtons,
  sendWhatsAppList,
  sendWhatsAppText,
  sendInvalidActionMessage,
  sendWhatsAppDocument,
  sendLanguageSelectionList,
  sendAssessmentMenuList,
  sendAssessmentCompletionButtons,
  sendStopCampConfirmationButtons,
  sendSessionEndTemplate
});
