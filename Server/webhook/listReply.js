// listReply.js — split from webhook.js (phase 2d). No behaviour change: the block below
// is the original code verbatim, except top-level returns now signal the dispatcher
// (bare return -> return 'exit'; res.status().send() -> return ctx.respond()).
const m_ascvd = require("../assessments/ascvd");
const m_bfi = require("../assessments/bfi");
const m_copd = require("../assessments/copd");
const m_gerd = require("../assessments/gerd");
const m_gerdFssg = require("../assessments/gerdFssg");
const m_iron = require("../assessments/iron");
const m_osdi = require("../assessments/osdi");
const m_session = require("../doctor/session");
const m_waSend = require("../lib/waSend");
const { isActionAllowed, updateFlowState } = require('../Controllers/flowStateManager');

const handleListReply = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, MrModel, Whatsapp, from, io, messages, mode, statuses, value , tenant, scope} = ctx;
  const tenantCreds = { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds };
if (messages?.interactive?.type === "list_reply") {
  let existingDoc = await Whatsapp.findOne({ From: messages.from });
  const timestamp = messages?.timestamp;
  const userType = messages?.from === "919820770814" ? "Admin" : "User";
  const selectedId = messages.interactive.list_reply?.id;
  const selectedTitle = messages.interactive.list_reply?.title;
  const messageId = messages.id;

  console.log(`📋 Assessment selected - ID: ${selectedId}, Title: ${selectedTitle}, MessageID: ${messageId}`);

  // 🔥 STEP 1: CHECK FOR DUPLICATES FIRST
  if (existingDoc) {
    const alreadyProcessed = existingDoc.Messages.some(
      (msg) => msg.id === messageId
    );

    if (alreadyProcessed) {
      console.log(`⚠️ Message ${messageId} already processed, skipping...`);
      return ctx.respond(200, "Already processed"); // 🔥 IMPORTANT: Return to stop execution
    }
  }

  // 🔥 STEP 2: CHECK FLOW STATE (after duplicate check)
  if (!isActionAllowed(from, selectedId, scope)) {
    console.log(`❌ Blocked invalid list selection: ${selectedId}`);
    await m_waSend.sendInvalidActionMessage(from, selectedId, messages, value, {
  mode,
  PHONE_ID: ACTIVE_PHONE_ID,
  SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
});

    return ctx.respond(200, "Invalid action blocked");
  }

  // 🔥 STEP 3: SAVE MESSAGE (after both checks pass)
  const newMessage = {
    timestamp: timestamp,
    body: `**$$Selected: ${selectedTitle}$$**`,
    id: messages.id,
    statusId: (statuses && statuses?.id) || "",
    userType,
    ...(messages?.context && {
      interactiveMsg: {
        id: messages.context.id,
        reply: messages.interactive,
        selectedId: selectedId,
        selectedTitle: selectedTitle,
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
  }

	  const sessionValid = await m_session.requireActiveSession(from, messages, value, {
               mode,
               PHONE_ID: ACTIVE_PHONE_ID,
               SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
	  });
  if (!sessionValid) {
    return 'exit'; // Exit if session expired
  }

	updateFlowState(from, 'ASSESSMENT_IN_PROGRESS', selectedId.toUpperCase(), scope);

          // 🔥 DIRECT ASSESSMENT ROUTING
          const mrUser = await MrModel.findOne({ PhoneNo: from });
          


          switch (selectedId) {
            case "ascvd":
              console.log(
                `🔄 Starting ASCVD assessment for ${mrUser?.MrName} (${from})`
              );

              /* await sendWhatsAppMessage(
      messages,
      value,
      `🫀 **ASCVD Risk Assessment**\n\nStarting your 10-year cardiovascular disease risk assessment...`
    );*/

              setTimeout(async () => {
                try {
                  await m_ascvd.sendAscvdFlow(
                    from,
                    mrUser?.MrName || "ASCVD Assessment",
                    tenantCreds
                  );
                  console.log(`✅ ASCVD flow sent successfully to ${from}`);
                } catch (error) {
                  console.error(
                    `❌ Error sending ASCVD flow to ${from}:`,
                    error
                  );
                }
              }, 2000);
              break;

            case "copd_assessment": // 🔥 CORRECTED - Match the ID from your menu
              console.log(
                `🔄 Starting COPD assessment for ${mrUser?.MrName} (${from})`
              );

              /*await sendWhatsAppMessage(
                messages,
                value,
                `🫁 **COPD Assessment**\n\nStarting your chronic obstructive pulmonary disease evaluation...`
              );*/

              setTimeout(async () => {
                try {
                  await m_copd.sendCopdFlow(
                    from,
                    mrUser?.MrName || "COPD Assessment",
                    messages,
                    statuses,
                    tenantCreds
                  ); // 🔥 Pass messages and statuses
                  console.log(`✅ COPD flow sent successfully to ${from}`);
                } catch (error) {
                  console.error(
                    `❌ Error sending COPD flow to ${from}:`,
                    error
                  );
                }
              }, 2000);
              break;

            case "gerd":
              console.log(
                `🔄 Starting GERD assessment for ${mrUser?.MrName} (${from})`
              );

              /*await sendWhatsAppMessage(
                messages,
                value,
                `🧪 **GERD Assessment**\n\nStarting your gastroesophageal reflux disease assessment...`
              );*/

              setTimeout(async () => {
                try {
                  await m_gerd.sendGerdFlow(from, mrUser?.MrName || "GERD Assessment", tenantCreds);
                  console.log(`✅ GERD flow sent successfully to ${from}`);
                } catch (error) {
                  console.error(
                    `❌ Error sending GERD flow to ${from}:`,
                    error
                  );
                }
              }, 2000);
              break;
             
	      case "gerd-fssg":
              console.log(
                `🔄 Starting GERD-fssg assessment for ${mrUser?.MrName} (${from})`
              );
 
               
              setTimeout(async () => {
                try {

                        console.log(`🔍 GERD-FSSG creds being passeddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd:`, { 
        mode, 
        PHONE_ID: ACTIVE_PHONE_ID, 
        SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN?.slice(0,10) 
      });

                  await m_gerdFssg.sendGerdFssgFlow(from, mrUser?.MrName || "GERD FSSG Assessment", { 
	          mode,
                  PHONE_ID: ACTIVE_PHONE_ID,
                  SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds

		});
                  console.log(`✅ GERD-FSSG flow sent successfully to ${from}`);
                } catch (error) {
                  console.error(
                    `❌ Error sending GERD FSSG flow to ${from}:`,
                    error
                  );
                }
              }, 2000);
              break;

              case "osdi":
                console.log(
                  `🔄 Starting OSDI assessment for ${mrUser?.MrName} (${from})`
                );
   
                 
                setTimeout(async () => {
                  try {
                    await m_osdi.sendOsdiFlow(from, mrUser?.MrName || "OSDI Assessment", tenantCreds);
                    console.log(`✅ OSDI flow sent successfully to ${from}`);
                  } catch (error) {
                    console.error(
                      `❌ Error sending OSDI flow to ${from}:`,
                      error
                    );
                  }
                }, 2000);
                break;

 case "bfi":
                console.log(
                  `🔄 Starting BFI assessment for ${mrUser?.MrName} (${from})`
                );
   
                 
                setTimeout(async () => {
                  try {
                    await m_bfi.sendBfiFlow(from, mrUser?.MrName || "BFI Assessment", tenantCreds);
                    console.log(`✅ BFI flow sent successfully to ${from}`);
                  } catch (error) {
                    console.error(
                      `❌ Error sending BFI flow to ${from}:`,
                      error
                    );
                  }
                }, 2000);
                break;



        case "iron":
                console.log(
                  `🔄 Starting IRON assessment for ${mrUser?.MrName} (${from})`
                );
   
                 
                setTimeout(async () => {
                  try {
                    await m_iron.sendIronDefFlow(from, mrUser?.MrName || "IRON Def Assessment", tenantCreds);
                    console.log(`✅ IRON flow sent successfully to ${from}`);
                  } catch (error) {
                    console.error(
                      `❌ Error sending IRON flow to ${from}:`,
                      error
                    );
                  }
                }, 2000);
                break;

            case "abc_cardio":
            case "abc_cardio_disabled": // 🔥 Handle disabled version too
              await m_waSend.sendWhatsAppMessage(
                messages,
                value,
                `🫀 **ABC Risk Assessment**\n\nStarting your atrial fibrillation bleeding risk assessment...`,
                tenantCreds
              );
              setTimeout(async () => {
                await m_waSend.sendWhatsAppMessage(
                  messages,
                  value,
                  `⚠️ **Coming Soon**\nABC assessment is under development.`,
                  tenantCreds
                );
              }, 2000);
              break;

            case "stroke_risk":
            case "stroke_risk_disabled": // 🔥 Handle disabled version too
              await m_waSend.sendWhatsAppMessage(
                messages,
                value,
                `🧠 **Stroke Risk Assessment**\n\nStarting your CHA2DS2-VASc stroke risk calculation...`,
                tenantCreds
              );
              setTimeout(async () => {
                await m_waSend.sendWhatsAppMessage(
                  messages,
                  value,
                  `⚠️ **Coming Soon**\nStroke risk assessment is under development.`,
                  tenantCreds
                );
              }, 2000);
              break;

            case "heart_failure":
            case "heart_failure_disabled": // 🔥 Handle disabled version too
              await m_waSend.sendWhatsAppMessage(
                messages,
                value,
                `🫀 **Heart Failure Assessment**\n\nStarting your NYHA classification evaluation...`,
                tenantCreds
              );
              setTimeout(async () => {
                await m_waSend.sendWhatsAppMessage(
                  messages,
                  value,
                  `⚠️ **Coming Soon**\nThis assessment is under development.`,
                  tenantCreds
                );
              }, 2000);
              break;

            case "dementia_screen":
            case "dementia_screen_disabled": // 🔥 Handle disabled version too
              await m_waSend.sendWhatsAppMessage(
                messages,
                value,
                `🧠 **Dementia Screening**\n\nStarting your cognitive assessment...`,
                tenantCreds
              );
              setTimeout(async () => {
                await m_waSend.sendWhatsAppMessage(
                  messages,
                  value,
                  `⚠️ **Coming Soon**\nThis assessment is under development.`,
                  tenantCreds
                );
              }, 2000);
              break;

            case "diabetes_risk":
            case "diabetes_risk_disabled": // 🔥 Handle disabled version too
              await m_waSend.sendWhatsAppMessage(
                messages,
                value,
                `🩺 **Diabetes Risk Assessment**\n\nStarting your Type 2 diabetes screening...`,
                tenantCreds
              );
              setTimeout(async () => {
                await m_waSend.sendWhatsAppMessage(
                  messages,
                  value,
                  `⚠️ **Coming Soon**\nThis assessment is under development.`,
                  tenantCreds
                );
              }, 2000);
              break;

            case "kidney_function":
            case "kidney_function_disabled": // 🔥 Handle disabled version too
              await m_waSend.sendWhatsAppMessage(
                messages,
                value,
                `🩺 **Kidney Function Test**\n\nStarting your eGFR calculation...`,
                tenantCreds
              );
              setTimeout(async () => {
                await m_waSend.sendWhatsAppMessage(
                  messages,
                  value,
                  `⚠️ **Coming Soon**\nThis assessment is under development.`,
                  tenantCreds
                );
              }, 2000);
              break;

            default:
              console.log(`⚠️ Unknown assessment selection: ${selectedId}`);
              await m_waSend.sendWhatsAppMessage(
                messages,
                value,
                `❌ **Unknown Selection**\n\nI didn't understand your selection. Please send #ASCVD to start over.`,
                tenantCreds
              );
          }

          return 'exit'; // Exit early after handling list reply
        }
};

module.exports = handleListReply;
