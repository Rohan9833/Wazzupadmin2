// templateButton.js — split from webhook.js (phase 2d). No behaviour change: the block below
// is the original code verbatim, except top-level returns now signal the dispatcher
// (bare return -> return 'exit'; res.status().send() -> return ctx.respond()).
const m_consent = require("../doctor/consent");
const m_buttonReply = require("./buttonReply");
const socket = require("../WebSocket");

const handleTemplateButton = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, Whatsapp, from, io, messages, mode, statuses, value , tenant} = ctx;
if (messages?.button?.payload) {
  const payload = messages.button.payload;
  const buttonText = messages.button.text;
  const timestamp = messages.timestamp;
  const userType = messages.from === "919820770814" ? "Admin" : "User";

  console.log(`🔘 Template button clicked - Payload: ${payload}, Text: ${buttonText}`);

  if (payload === "stop_camp" || payload === "select_assessment") {
  // Phase 4c fix: hand these to buttonReply BEFORE this file saves the
  // tap below. buttonReply's Step 1 drops any message whose id is
  // already in Whatsapp.Messages — and this file saves this tap twice
  // under messages.id, so delegating after the saves would always hit
  // "Already processed" and Stop Camp / Select Assessment would do nothing.
  console.log(`🔘 Template quick reply: ${payload}`);
  return m_buttonReply({
    ...ctx,
    messages: {
      ...messages,
      interactive: { type: "button_reply", button_reply: { id: payload, title: buttonText } },
    },
  });
}

      let buttonDoc = await Whatsapp.findOne({ From: from });
 const buttonMessage = {
  timestamp: timestamp,
  body: `$$Button: ${buttonText}$$`,  // ← Just the button text, no "Button: " prefix
  id: messages.id,
  statusId: (statuses && statuses?.id) || "",
  userType,
  type: "button",    // ← ADD THIS so frontend renders as button
  button: messages.button,  // ← ADD THIS for button payload/text
  ...(messages?.context && {
    interactiveMsg: { id: messages?.context?.id, payload: payload }
  })
};


  if (buttonDoc) {
     
      if (buttonDoc.Messages.some(m => m.id === messages.id)) {
    console.log("⚠️ Button message already saved, skipping:", messages.id);
    return ctx.respond(200, "Already processed");
  }

    buttonDoc.lastTimeStamp = Number(timestamp);
    if (userType === "User") buttonDoc.adminReadLast = false;
    buttonDoc.Messages.push(buttonMessage);  // ← CHANGED HERE TOO
    buttonDoc.msgCount.push(buttonMessage);   // ← CHANGED HERE TOO
    const data = await buttonDoc.save();
    const io = socket.getIo();
    io.emit("UpdateMsg", data);
    console.log("✅ Button reply UpdateMsg emitted:", from);
  }

  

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
      await m_consent.handleDoctorConsentApproval(consentId, from, messages, value,{
      mode,
      PHONE_ID: ACTIVE_PHONE_ID,
      SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds

      });
      return ctx.respond(200, "Consent approved");
    } else if (payload.startsWith("consent_decline_")) {
      const consentId = payload.replace("consent_decline_", "");
      console.log(`❌ Processing consent decline: ${consentId}`);
      await m_consent.handleDoctorConsentDecline(consentId, from, messages, value,{
      mode,
      PHONE_ID: ACTIVE_PHONE_ID,
      SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
      });
      return ctx.respond(200, "Consent declined");
    } else if (payload === "stop_camp" || payload === "select_assessment") {
  // Phase 4c: quick replies on the completion template arrive here as
  // messages.button (not as interactive button_reply), so hand them to
  // the buttonReply handlers — same Stop Camp / Select Assessment logic
  // as the old buttons message had.
  console.log(`🔘 Template quick reply: ${payload}`);
  return m_buttonReply({
    ...ctx,
    messages: {
      ...messages,
      interactive: { type: "button_reply", button_reply: { id: payload, title: buttonText } },
    },
  });
}

    // Other template button handlers
    return ctx.respond(200, "Template button processed");
  }
};

module.exports = handleTemplateButton;
