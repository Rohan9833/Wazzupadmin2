// webhook/webhook.js — thin dispatcher (phase 2d). The old 3,517-line
// webHooksToSendMessages is now split by message type / assessment; this file keeps
// the preamble, the dispatch order, and the trailing status/media handling verbatim.
// No behaviour change. A handler returning 'exit' or 'responded' ends the webhook
// exactly where the old bare return / res.status().send() did.
const socket = require("../WebSocket");
const CampaignModel = require("../Models/CampaignModel");
const m_inbox = require("../marketing/inbox");
const m_waSend = require("../lib/waSend");
const m_lesio = require("../assessments/lesio");
const { makeCtx } = require("./ctx");
const { updateMessagePricing, cleanProcessedMessages } = require("./pricing");
const handleTemplateButton = require("./templateButton");
const handleText = require("./text");
const handleListReply = require("./listReply");
const handleButtonReply = require("./buttonReply");
const handleNfmReply = require("./nfmReply");
const handleTrailing = require("./trailing");

if (!global.flowResendCooldown) {
  global.flowResendCooldown = new Map();
}

if (!global.processedMessages) {
  global.processedMessages = new Set();
}

const webHooksToSendMessages = async (req, res) => {
  try {
console.log("WEBHOOKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK STATUSSSSSSSSSSSSSSSSSSSSSSSSs:", JSON.stringify(req.body, null, 2));
    const io = socket.getIo();
    const { entry } = req.body;

    if (!entry || entry.length === 0) {
      return res.status(400).send("Invalid Request");
    }

    const changes = entry[0].changes;

    if (!changes || changes.length === 0) {
      return res.status(400).send("Invalid Request");
    }

    const value = changes[0].value;
   

   // ─── Phase 3: tenant resolution ────────────────────────
    // One Company per pharma company, resolved by incoming phone_number_id.
    // No Company record yet -> legacy env mapping (demo / company), so the
    // existing deployment works with zero migration.
    const { resolveTenantByPhoneId } = require('../lib/tenant');
    const { getTenantModels } = require('../config/multidb');
    const incomingPhoneId = value?.metadata?.phone_number_id;
    const tenant = await resolveTenantByPhoneId(incomingPhoneId);
    const isCompany = tenant.slug === 'company';
    const mode = tenant.slug === 'company' ? 'company' : 'demo'; // legacy compat only
    const ACTIVE_PHONE_ID = tenant.phoneId || (isCompany ? process.env.COMPANY_PHONE_ID : process.env.PHONE_ID);
    const ACTIVE_TOKEN = tenant.token || (isCompany ? process.env.COMPANY_TOKEN : process.env.TOKEN);
    const ACTIVE_SYSTEMTOKEN = tenant.systemToken || (isCompany ? process.env.COMPANY_SYSTEMTOKEN : process.env.SYSTEMTOKEN);
    const { MrModel, Whatsapp, DoctorConsent } = getTenantModels(tenant);
    // ─────────────────────────────────────────────────────────


        const statuses = value.statuses ? value.statuses[0] : null;
    
    // 🔥 ALSO PROCESS PRICING FROM ALL STATUSES
    if (value.statuses && Array.isArray(value.statuses)) {
      console.log(`📊 Received ${value.statuses.length} status update(s)`);
      
      for (const status of value.statuses) {
        await updateMessagePricing(status);
      }
    }
    
    const messages = value.messages ? value.messages[0] : null;
    

        if (messages && messages.id) {
      // Check if we've already processed this message
      if (global.processedMessages.has(messages.id)) {
        console.log(`⚠️ Duplicate message detected: ${messages.id} - Ignoring`);
        return res.sendStatus(200); // ← IMPORTANT: Return 200 to acknowledge
      }
      
      // Mark as processed
      global.processedMessages.add(messages.id);
      
      // Clean old entries periodically
      cleanProcessedMessages();
      
      console.log(`✅ Processing new message: ${messages.id}`);
    }

    if (messages) {
      const from = messages.from;

      console.log("Messages_Flow", messages);

      const ctx = makeCtx({ req, res, io, value, messages, statuses, from, mode, isCompany,
        ACTIVE_PHONE_ID, ACTIVE_TOKEN, ACTIVE_SYSTEMTOKEN, MrModel, Whatsapp, DoctorConsent, tenant });

      let r;
      r = await handleTemplateButton(ctx); if (r) return;
      r = await handleText(ctx); if (r) return;
if (messages && !res.headersSent) {
  const io = socket.getIo();
  const from = messages.from;
  let existingDoc = await Whatsapp.findOne({ From: from });
  if (existingDoc) {
    existingDoc.lastTimeStamp = Number(messages.timestamp);
    if (messages.from !== "919820770814") existingDoc.adminReadLast = false;
    await existingDoc.save();
    io.emit("UpdateMsg", existingDoc);
    console.log("✅ Button reply UpdateMsg emitted:", from);
  }
}

     //---------------Save users Response start -------------------
if (
        messages?.interactive?.type === "list_reply" ||
        messages?.interactive?.type === "button_reply" ||
        messages?.interactive?.type === "nfm_reply"
      ) {
if (messages.type === "button" && messages?.button?.payload) {
  console.log("⏭ Skipping generic interactive handler for template button:", messages.id);
  return;  // do NOT save or emit here
}

if (
  messages?.interactive?.type === "list_reply" &&
  messages.interactive.list_reply?.id?.startsWith("lang_")
) {
  const selectedId = messages.interactive.list_reply.id;
  const patientName = value.contacts?.[0]?.profile?.name || "Patient";

  console.log(`🦷 LESIO Language selected: ${selectedId}`);

  // ❌ DO NOT CALL isActionAllowed()
  // ❌ DO NOT UPDATE assessment flow state

 // 🔥 STORE LANGUAGE
  global.lesioLangStore ??= {};
  global.lesioLangStore[from] =
    selectedId === "lang_hi" ? "hi" : "en";

  console.log(
    "🦷 Stored LESIO language:",
    global.lesioLangStore[from],
    "for",
    from
  );


  if (selectedId === "lang_en") {
    setTimeout(async () => {
      await m_lesio.sendLesioEngFlow(from, patientName, messages, value, { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant.flowIds });
    }, 500);
  }

  if (selectedId === "lang_hi") {
    setTimeout(async () => {
      await m_lesio.sendLesioHindFlow(from, patientName, messages, value, { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant.flowIds });
    }, 500);
  }

  return res.status(200).send("LESIO language handled");
}

        r = await handleListReply(ctx); if (r) return;
        r = await handleButtonReply(ctx); if (r) return;
        r = await handleNfmReply(ctx); if (r) return;
      }
      //---------------Save users Response End -------------------

      r = await handleTrailing(ctx); if (r) return;
    }

if (statuses) {
      const updatedDoc = await Whatsapp.findOneAndUpdate(
        { "Messages.statusId": statuses.id },
        { $set: { "Messages.$.status": statuses.status } },
        { new: true }
      );
      const updateQuery = {
        $set: {
          "CampaignDetails.$.status": statuses.status,
        },
      };

      if (statuses.status === "failed") {
        updateQuery.$set["CampaignDetails.$.FailureReason"] =
          statuses?.errors[0]?.message;
        updateQuery.$inc = { "CampaignDetails.$.FailureCount": 1 };
      }

      const updatedDoc1 = await Whatsapp.findOneAndUpdate(
        { "CampaignDetails.statusId": statuses.id },
        updateQuery,
        { new: true }
      );

      const updatedDoc2 = await CampaignModel.findOneAndUpdate(
        { "CampaignDetails.statusId": statuses.id },
        updateQuery,
        { new: true }
      );

      io.emit("StatusChange", updatedDoc);
      io.emit("StatusChange", updatedDoc1);
      io.emit("StatusChange", updatedDoc2);
    }


    if (messages) {
      if (messages.type === "image") {
        m_inbox.downloadMedia(messages?.image?.id, messages, value);
      }
      if (messages.type === "video") {
        m_inbox.downloadMedia(messages?.video?.id, messages, value);
      }
      if (messages.type === "document") {
        m_inbox.downloadMedia(messages?.document?.id, messages, value);
      }
    }

    if (messages?.button?.payload === "I'm Interested") {
      await m_waSend.sendWhatsAppMessage(
        messages,
        value,
        `Our team will reach out to you shortly.`,
        { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
      );
    }

    if (messages?.button?.payload === "Let's Connect") {
      await m_waSend.sendWhatsAppMessage(
        messages,
        value,
        `Our team will reach out to you shortly.`,
        { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
      );
    }

    if (messages?.button?.payload === "Let's Discuss Activity") {
      await m_waSend.sendWhatsAppMessage(
        messages,
        value,
        `Our team will reach out to you shortly.`,
        { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
      );
    }

    res.status(200).send("Webhook processed");
  } catch (error) {
    console.error("Webhook Error:", error);
    res.status(500).send("Internal Server Error");
  }
};

Object.assign(module.exports, {
  updateMessagePricing,
  cleanProcessedMessages,
  webHooksToSendMessages
});
