// text.js — split from webhook.js (phase 2d). No behaviour change: the block below
// is the original code verbatim, except top-level returns now signal the dispatcher
// (bare return -> return 'exit'; res.status().send() -> return ctx.respond()).
const m_consent = require("../doctor/consent");
const m_signIn = require("../assessments/signIn");
const m_util = require("../lib/util");
const m_waSend = require("../lib/waSend");
const { resetFlowState, initFlowState, updateFlowState } = require('../Controllers/flowStateManager');

const handleText = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, MrModel, Whatsapp, io, messages, mode, statuses, value , tenant, scope} = ctx;
if (messages.type === "text") {
        const profile = value.contacts[0].profile.name;
        const from = messages.from;
        const timestamp = messages.timestamp;
        const body = messages?.text?.body || "";
        const id = messages.id;
        const status = statuses?.status || ""; // fallback if status not available
        const statusId = (statuses && statuses?.id) || "";
        const userType = messages.from === "919820770814" ? "Admin" : "User";
        const replyId = messages?.context?.id || "";
        
	const messageBody = messages.text?.body ? messages.text.body.trim() : "";
	      
	    if (messages.text?.body) {
      const messageBody = messages.text.body.trim();
      
      // Check if it's a doctor consent message
      const isConsentProcessed = await m_consent.processDoctorConsent(messages, from, messageBody);
      
      if (isConsentProcessed) {
        return ctx.respond(200, 'OK'); // 🔥 RETURN IMMEDIATELY - don't process further
      }
    
	 }


 //lesion
const normalizedText = m_util.normalizeText(messageBody);
console.log("texttttttttt",normalizedText)
if (normalizedText === m_consent.CONSENT_TEXT) {

  console.log("Consent text received. Starting Lesion Flow");

  // Prevent duplicate triggering

/*  if (!global.lesionFlowTriggered) {

    global.lesionFlowTriggered = new Set();

  }

  if (global.lesionFlowTriggered.has(from)) {

    console.log("Lesion flow already triggered for this user");

    return res.status(200).send("Already triggered");

  }

  global.lesionFlowTriggered.add(from);*/

  // Get patient name safely

  const patientName = value.contacts?.[0]?.profile?.name || "Patient";

  // Send acknowledgement message

  //await sendWhatsAppMessage(

    //messages,

    //value, // ✅ PASS VALUE, NOT STATUSES

    //"Consent received. Starting oral lesion assessment"

  //);

  await m_waSend.sendLanguageSelectionList(
  from,
  //profileName,
  patientName,
  messages,
  { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
);

  return ctx.respond(200, "Language selection sent");
}
/*
  // START LESION FLOW
 if (
  incomingMessage?.type === "interactive" &&
  incomingMessage?.interactive?.list_reply?.id?.startsWith("lang_")
) {
  const selectedId =
    incomingMessage.interactive?.list_reply?.id;

  const patientName =
    value.contacts?.[0]?.profile?.name || "Patient";

  if (selectedId === "lang_en") {
    console.log("English selected");

    setTimeout(async () => {
      await sendLesioEngFlow(from, patientName, messages, value);
    }, 500);

    return res.status(200).send("English Lesio flow started");
  }

  if (selectedId === "lang_hi") {
    console.log("Hindi selected");

    setTimeout(async () => {
      await sendLesioHindFlow(from, patientName, messages, value);
    }, 500);

    return res.status(200).send("Hindi Lesio flow started");
  }
}
*/
 
   //lesion

// 🔥 HANDLE BUTTON CLICKS
 

   
if (body === "#wazzuppapaug"  || body === "#wazzuppaparisto") {
  resetFlowState(from, scope);
  initFlowState(from, 'INITIAL', scope);

  const existingUser = await Whatsapp.findOne({ From: from });

  if (existingUser) {
    updateFlowState(from, 'SIGN_IN', null, scope);
    // Send SignIn flow instead of directly checking registration
    await m_signIn.sendSignInFlow(existingUser.From, profile, { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds });
  } else {
    await m_waSend.sendWhatsAppMessage(
      messages,
      value,
      "Number not registered in our system."
    ,{
       mode,
       PHONE_ID: ACTIVE_PHONE_ID,
       SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
      });
  }

  return ctx.respond(200, "Processed #ASCVD");
}


// ─── COMPANY GERD TRIGGER ────────────────────────────────
if (body === 'wazzupgerdddd') {
  resetFlowState(from, scope);
  initFlowState(from, 'INITIAL', scope);
  const existingUser = await MrModel.findOne({ PhoneNo: from });
  if (existingUser) {
    updateFlowState(from, 'SIGNIN', null, scope);
      await m_signIn.sendSignInFlow(from, existingUser.MrName || profile, {
      mode,
      PHONE_ID: ACTIVE_PHONE_ID,         // ✅ company phone id
      SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds    // ✅ company token
    });
  } else {
    await m_waSend.sendWhatsAppMessage(messages, value, "Number not registered in our system." ,{
       mode,
       PHONE_ID: ACTIVE_PHONE_ID,
       SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
      });
  }
  return ctx.respond(200, 'Processed');
}
// ─────────────────────────────────────────────────────────

// Try to find existing document with that sender
let existingDoc = await Whatsapp.findOne({ From: from });

const newMessage = {
  timestamp,
  body,
  status: statuses?.status || "",
  id,
  userType,
  statusId: (statuses && statuses?.id) || "",
  replyId: messages?.context?.id || "",
};

if (existingDoc) {
  // Push new message to existing doc
  existingDoc.lastTimeStamp = timestamp;
  if (userType === "User") existingDoc.adminReadLast = false;
  existingDoc.Messages.push(newMessage);
  existingDoc.msgCount.push(newMessage);
  existingDoc.profile = profile;

  const data = await existingDoc.save();
  io.emit("UpdateMsg", data);
  io.emit("StatusChange", data);
  io.emit("CampaignUpdated", data);
} else {
  // Create new doc
  const data = await Whatsapp.create({
    profile: profile,
    From: from,
    lastTimeStamp: timestamp,
    adminReadLast: userType === "User" ? false : "",
    To: value?.metadata?.display_phone_number || "",
    Messages: [newMessage],
    msgCount: [newMessage],
  });

  io.emit("UpdateMsg", data);
  io.emit("StatusChange", data);
}

/*if (messages?.button?.payload) {
  const payload = messages.button.payload;
  const buttonText = messages.button.text;
  const timestamp = messages.timestamp;
  const userType = messages.from === "919820770814" ? "Admin" : "User";

  console.log(`🔘 Template button clicked - Payload: ${payload}, Text: ${buttonText}`);

  console.log("📬 Raw payload received:", payload);
  console.log("📬 Checking for startsWith('consent_approve_'):", payload.startsWith("consent_approve_")); 

    // Save button message
    let existingDoc = await Whatsapp.findOne({ From: from });

    const newMessage = {
      timestamp: timestamp,
      body: `**$$Button: ${buttonText}$$**`,
      id: messages.id,
      statusId: (statuses && statuses?.id) || "",
      userType,
      ...(messages?.context && {
        interactiveMsg: {
          id: messages?.context?.id,
          payload: payload,
        },
      }),
    };

    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);

      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    } else {
      // Create new doc for doctor
      const data = await Whatsapp.create({
        profile: value.contacts[0].profile.name,
        From: from,
        lastTimeStamp: timestamp,
        To: value?.metadata?.display_phone_number || "",
        Messages: [newMessage],
        msgCount: [newMessage],
      });

      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }

    // 🔥 HANDLE CONSENT APPROVAL/DECLINE
    if (payload.startsWith("consent_approve_")) {
      const consentId = payload.replace("consent_approve_", "");
      console.log(`✅ Processing consent approval: ${consentId}`);
      await handleDoctorConsentApproval(consentId, from, messages, value);
      return res.status(200).send("Consent approved");
    } else if (payload.startsWith("consent_decline_")) {
      const consentId = payload.replace("consent_decline_", "");
      console.log(`❌ Processing consent decline: ${consentId}`);
      await handleDoctorConsentDecline(consentId, from, messages, value);
      return res.status(200).send("Consent declined");
    }

    // Other template button handlers
    return res.status(200).send("Template button processed");
  }*/
}
};

module.exports = handleText;
