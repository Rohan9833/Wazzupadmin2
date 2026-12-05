// buttonReply.js — split from webhook.js (phase 2d). No behaviour change: the block below
// is the original code verbatim, except top-level returns now signal the dispatcher
// (bare return -> return 'exit'; res.status().send() -> return ctx.respond()).
const axios = require("axios");
const m_ascvd = require("../assessments/ascvd");
const m_bfi = require("../assessments/bfi");
const m_common = require("../assessments/common");
const m_copd = require("../assessments/copd");
const m_doctorDetails = require("../assessments/doctorDetails");
const m_gerd = require("../assessments/gerd");
const m_gerdFssg = require("../assessments/gerdFssg");
const m_iron = require("../assessments/iron");
const m_osdi = require("../assessments/osdi");
const m_session = require("../doctor/session");
const m_signIn = require("../assessments/signIn");
const m_waSend = require("../lib/waSend");
const { getFlowState, isActionAllowed, updateFlowState } = require('../Controllers/flowStateManager');

const handleButtonReply = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, MrModel, Whatsapp, from, io, messages, mode, statuses, value , tenant, scope} = ctx;
if (messages?.interactive?.type === "button_reply") {
  let existingDoc = await Whatsapp.findOne({ From: messages.from });
  const timestamp = messages?.timestamp;
  const userType = messages?.from === "919820770814" ? "Admin" : "User";
  const buttonId = messages.interactive.button_reply?.id;
  const buttonTitle = messages.interactive.button_reply?.title;
  const messageId = messages.id;

  console.log(`🔘 Button clicked - ID: ${buttonId}, Title: ${buttonTitle}, MessageID: ${messageId}`);

  // 🔥 STEP 1: CHECK FOR DUPLICATES FIRST
  if (existingDoc) {
    const alreadyProcessed = existingDoc.Messages.some(msg => msg.id === messageId);
    
    if (alreadyProcessed) {
      console.log(`⚠️ Button message ${messageId} already processed, skipping...`);
      return ctx.respond(200, "Already processed"); // 🔥 IMPORTANT: Return to stop execution
    }
  }


  // 🔥 STEP 2: CHECK FLOW STATE (after duplicate check)
  if (!isActionAllowed(from, buttonId, scope)) {
    console.log(`❌ Blocked invalid button click: ${buttonId}`);
    await m_waSend.sendInvalidActionMessage(from, buttonId, messages, value, {
  mode,
  PHONE_ID: ACTIVE_PHONE_ID,
  SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
});

    return ctx.respond(200, "Invalid action blocked");
  }

  // 🔥 STEP 3: SAVE MESSAGE (after both checks pass)
  const newMessage = {
    timestamp: timestamp,
    body: `**$$Button: ${buttonTitle}$$**`,
    id: messages.id,
    statusId: (statuses && statuses?.id) || "",
    userType,
    ...(messages?.context && {
      interactiveMsg: {
        id: messages?.context?.id,
        reply: messages?.interactive,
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

          // 🔥 HANDLE ASSESSMENT COMPLETION BUTTONS
	  
    const sessionValid = await m_session.requireActiveSession(from, messages, value, {
     mode,
     PHONE_ID: ACTIVE_PHONE_ID,
     SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds

    });
  if (!sessionValid) {
    return 'exit'; // Exit if session expired
  }

const activeCreds = {
  mode,
  PHONE_ID: ACTIVE_PHONE_ID,
  SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
};

if (buttonId.startsWith("next_patient_")) {
  const assessmentType = buttonId.replace("next_patient_", "").toUpperCase();

  console.log(`🔄 Continuing ${assessmentType} assessment for next patient`);

  updateFlowState(from, 'ASSESSMENT_IN_PROGRESS', assessmentType, scope);

  /*await sendWhatsAppMessage(
    messages,
    value,
    `👥 **Next Patient**\n\nStarting ${assessmentType} assessment for the next patient...`
  );*/

  setTimeout(async () => {
    const mrUser = await MrModel.findOne({ PhoneNo: from });

      const activeCreds = {
      mode,
      PHONE_ID: ACTIVE_PHONE_ID,
      SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
    };

    switch (assessmentType) {
      case "ASCVD":
        await m_ascvd.sendAscvdFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
        break;
      case "COPD":
      case "COPD_ASSESSMENT":
        await m_copd.sendCopdFlow(from, mrUser?.MrName || "Next Patient", messages, statuses, activeCreds);
        break;
      case "GERD":
        await m_gerd.sendGerdFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
        break;
        case "GERD-FSSG":
        case "FSSG":
        await m_gerdFssg.sendGerdFssgFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
        break;
      case "OSDI":
          await m_osdi.sendOsdiFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
          break;
       case "BFI":
          await m_bfi.sendBfiFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
          break;
       case "IRON":
          await m_iron.sendIronDefFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
          break;
      default:
        console.log(`❌ Unknown assessment type: ${assessmentType}`);
        await m_waSend.sendAssessmentMenuList(from, mrUser?.MrName || "User", messages, activeCreds);
    }
  }, 2000);

  return 'exit'; // ✅ YOU HAVE THIS

} else if (buttonId === "stop_camp") {
  updateFlowState(from, 'CAMP_STOPPED', null, scope);
  await m_waSend.sendStopCampConfirmationButtons(from, messages, statuses, {

    mode,
    PHONE_ID: ACTIVE_PHONE_ID,
    SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds

  });
  return 'exit'; // 🔥 ADD MISSING RETURN

} else if (buttonId === "select_assessment") {
  /*await sendWhatsAppMessage(
    messages,
    value,
    `📋 **Assessment Menu**\n\nChoose your assessment type...`
  );*/
  updateFlowState(from, 'ASSESSMENT_MENU', null, scope);
  setTimeout(async () => {
    const mrUser = await MrModel.findOne({ PhoneNo: from });
    await m_waSend.sendAssessmentMenuList(from, mrUser?.MrName, messages, { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds });
  }, 2000);
  
  return 'exit'; // 🔥 ADD MISSING RETURN

} else if (buttonId === "continue_next_patient") {
   const state = getFlowState(from, scope);
   const lastAssessmentType = m_common.getAssessmentContext(from);
   const assessmentType = state.assessmentType || "ASCVD";

    
  
  console.log(`🔄 Continuing with ${assessmentType} assessment for next patient`);
  updateFlowState(from, 'ASSESSMENT_IN_PROGRESS', assessmentType, scope);

  await m_waSend.sendWhatsAppMessage(
    messages,
    value,
    `👥 *Continuing with Next Patient*\n\nStarting ${assessmentType} assessment for the next patient...`,
    activeCreds
  );

  setTimeout(async () => {
    const mrUser = await MrModel.findOne({ PhoneNo: from });
    
    // 🔥 CONTINUE WITH STORED ASSESSMENT TYPE
    switch (assessmentType) {
      case "ASCVD":

         case "COPD":
         case "COPD_ASSESSMENT":
        await m_copd.sendCopdFlow(from, mrUser?.MrName || "Next Patient", messages, statuses, activeCreds);
        break;
	
	case "GERD":
        await m_gerd.sendGerdFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
        break;
        case "GERD-FSSG":
        case "FSSG":
        await m_gerdFssg.sendGerdFssgFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
        break;
      case "OSDI":
          await m_osdi.sendOsdiFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
          break;
       case "BFI":
          await m_bfi.sendBfiFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
          break;
       case "IRON":
          await m_iron.sendIronDefFlow(from, mrUser?.MrName || "Next Patient", activeCreds);
          break;
      default:
        console.log(`❌ Unknown assessment type: ${assessmentType}, defaulting to menu`);
        await m_waSend.sendAssessmentMenuList(from, mrUser?.MrName || "User", messages, activeCreds);
    }
  }, 2000);

  return 'exit'; 
} else if (buttonId === "new_doctor") {
  updateFlowState(from, 'DOCTOR_DETAILS', null, scope);
  await m_doctorDetails.handleNewDoctorWorkflow(from, messages, value, activeCreds)
  return 'exit'; // 🔥 ADD MISSING RETURN

}else if(buttonId === "logout_session"){
   await m_signIn.handleLogout(from, messages, statuses, activeCreds);
    return 'exit';


} else if (buttonId === "reenter_doctor") {
  console.log("🔄 Re-entering doctor details");
  updateFlowState(from, 'DOCTOR_DETAILS', null, scope);
  // Find and deactivate current active doctor
	
  const { getModels } = require('../config/multidb');
  const { MrModel, DoctorConsent } = getModels(mode === 'company' ? 'company' : 'demo'); // ✅


  const mrUser = await MrModel.findOne({ PhoneNo: from });
  
  if (mrUser) {
    // Set all doctors to inactive
    mrUser.DoctorDetails.forEach(doctor => {
      if (doctor.active === true) {
        doctor.active = false;
        console.log(`❌ Deactivated doctor: ${doctor.doctorName}`);
      }
    });
    
    await mrUser.save();
    
    /*await sendWhatsAppMessage(
      messages,
      value,
      `🔄 **Re-entering Doctor Details**\n\nPrevious doctor session has been cleared.\nPlease enter new doctor details...`
    );*/
  
    await DoctorConsent.updateMany(
      { mrPhoneNumber: from, isActive: true },
      { isActive: false, deactivatedAt: new Date(), deactivatedReason: 'MR re-entered doctor' }
    );
    console.log(`🔒 Doctor consents deactivated for MR: ${from}`);
 

    // Re-trigger doctor details flow after 2 seconds
    setTimeout(async () => {
      await m_doctorDetails.sendDoctorDetailsFlow(from, mrUser?.MrName || "User",{
       mode,
       PHONE_ID: ACTIVE_PHONE_ID,
       SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
 
      });
    }, 2000);
  }
  
  return 'exit';
  
} else if (buttonId === "continue_assessment") {
  console.log("📋 User clicked Continue - sending assessment menu");

  updateFlowState(from, 'ASSESSMENT_MENU', null, scope);

  const mrUser = await MrModel.findOne({ PhoneNo: from });

  if (mrUser) {

       const activeCreds = { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }

      setTimeout(async () => {
      // ─── ADD THIS CHECK ──────────────────────────────
      if (mode === 'company') {
        updateFlowState(from, 'ASSESSMENTINPROGRESS', 'FSSG', scope);
        await m_gerdFssg.sendGerdFssgFlow(from, mrUser.MrName, activeCreds);
        console.log(`✅ GERD flow sent directly to ${from}`);
      } else {
        await m_waSend.sendAssessmentMenuList(from, mrUser.MrName, messages, activeCreds);
        console.log(`✅ Assessment menu sent to ${from}`);
      }
      // ─────────────────────────────────────────────────

    }, 2000);
  } else {
    console.log(`⚠️ MR user not found for ${from}`);
  }

  return ctx.respond(200, "Assessment menu sent");
}
else if (buttonId === "demo_video") {
   updateFlowState(from, 'ASSESSMENT_MENU', null, scope);
  try {
    // Generate demo video link
    const response = await axios.post('https://febutazchampions.digilateral.com/api/admin/generate-demo-link', {
      phoneNumber: from
    });
    
    if (response.data.success) {
      await m_waSend.sendWhatsAppMessage(
        messages,
        value,
        `🎬 **Demo Video Ready**\n\n📱 Your personalized demo video link:\n${response.data.videoUrl}\n\n⚠️ **Important:**\n• Link works only on your device\n• Maximum ${response.data.remainingViews} views\n• Expires in 24 hours\n• Cannot be shared or forwarded\n\n🎯 Click the link to watch our WhatsApp Flow demo!`,
        { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
      );
    } else {
      throw new Error('Failed to generate video link');
    }
    
  } catch (error) {
    console.error('❌ Error generating demo video:', error);
    
    await m_waSend.sendWhatsAppMessage(
      messages,
      value,
      `❌ **Demo Video Error**\n\nSorry, we couldn't generate your demo video link right now. Please try again later or contact support.`,
      { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
    );
  }
  
  return 'exit';
} /*else if(buttonId.startsWith('consent_approve_')){
     const consentId = buttonId.replace('consent_approve_', '');
    await handleDoctorConsentApproval(consentId, from, messages, statuses);
    return;

}*/ /*else if(buttonId.startsWith('consent_decline_')){
   const consentId = buttonId.replace('consent_decline_', '');
    await handleDoctorConsentDecline(consentId, from, messages, statuses);
    return;

}*/
  else {
  console.log(`📝 Other button: ${buttonId} - will be handled by existing logic`);
  return 'exit'; // 🔥 ADD MISSING RETURN
}

        
}
};

module.exports = handleButtonReply;
