// webhook/nfm/signIn.js — SignIn nfm_reply handler, split from webhook.js (phase 2d).
// No behaviour change: the if-block below is the original code verbatim, except
// top-level returns now signal the dispatcher (bare return -> return 'exit';
// res.status().send() -> return ctx.respond()).
const m_doctorDetails = require("../../assessments/doctorDetails");
const m_gerdFssg = require("../../assessments/gerdFssg");
const m_session = require("../../doctor/session");
const m_signIn = require("../../assessments/signIn");
const m_waSend = require("../../lib/waSend");
const { updateFlowState } = require('../../Controllers/flowStateManager');

const handleSignIn = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, DoctorConsent, MrModel, flowToken, flowName, from, messages, mode, parsed , tenant, scope} = ctx;
if (flowToken === "SignIn" && flowName === "flow") {
  console.log("SignIn Flow Response Received (nfm_reply):", parsed);
  
  // 🔥 CHECK FOR INVALID CREDENTIALS FIRST
  let hasInvalidCredentials = false;
  if (global.tempSignInStore && global.tempSignInStore.length > 0) {
    // Get ALL unprocessed invalid attempts (not just the first one)
    const invalidAttempts = global.tempSignInStore.filter(
      (item) =>
        item.status === "invalid_credentials" &&
        Date.now() - new Date(item.timestamp).getTime() < 2 * 60 * 1000 // Within 2 minutes
    );
    
    if (invalidAttempts.length > 0) {
      hasInvalidCredentials = true;
      const recentInvalid = invalidAttempts[invalidAttempts.length - 1]; // Get the latest one
      console.log("❌ Invalid credentials detected:", recentInvalid.reason);
      
      // Mark ALL invalid attempts as processed
      invalidAttempts.forEach(attempt => {
        attempt.status = "processed_invalid";
      });
      
      // 🔥 SEND FLOW AGAIN - NO COOLDOWN BETWEEN DIFFERENT ATTEMPTS
      console.log("🔄 Sending SignIn flow again due to invalid credentials");
      
      setTimeout(async () => {
        await m_signIn.sendSignInFlow(from, "User");
      }, 2000);
      
      return 'exit';
    }
  }
  
  // 🔥 NOW CHECK FOR VALID SIGNIN DATA
  let signInData = null;
  let mrUser = null;
  
  if (global.tempSignInStore && global.tempSignInStore.length > 0) {
    const availableData = global.tempSignInStore.filter(
      (item) =>
        item.status === "data_submitted" &&
        Date.now() - new Date(item.timestamp).getTime() < 10 * 60 * 1000 // Within 10 minutes
    );
    
    if (availableData.length > 0) {
      const latestData = availableData[availableData.length - 1];
      console.log("📋 Latest valid data:", latestData);
      signInData = latestData.formData;
      mrUser = latestData.mrData;
      // Mark as processed
      latestData.status = "processed";
      console.log("✅ Retrieved SignIn data from global storage");
    }
  }

  // 🔥 ONLY SEND FLOW IF NO VALID DATA AND NO RECENT INVALID ATTEMPT
  if (!signInData || !mrUser) {
    console.error("❌ No valid SignIn session data found");
    
    // Don't send flow if we just processed invalid credentials
    if (hasInvalidCredentials) {
      console.log("⏭️ Skipping flow send - already handled invalid credentials");
      return 'exit';
    }
   
   // This case shouldn't happen in normal flow, but handle it gracefully
console.log("⚠️ Unexpected state - no data found and no invalid credentials");
return 'exit';
}

// 🔥 VALID LOGIN - PROCEED WITH NORMAL FLOW
await m_session.createSession(from, mode);
console.log("✅ SignIn successful for MR:", mrUser.MrName);
updateFlowState(from, 'DOCTOR_DETAILS', null, scope)
console.log("Mr details:", mrUser);

// Update MR's phone number
await MrModel.findByIdAndUpdate(mrUser._id, { PhoneNo: from });

// 🔥 ADD THIS - Check if any doctor is active AND has valid consent
const activeDoctorInMr = mrUser?.DoctorDetails?.find(doctor => doctor.active === true);

let hasValidDoctorWithConsent = false;
let activeDoctor = null;

if (activeDoctorInMr) {
  // Check if this doctor has approved consent in DoctorConsent collection
  const doctorConsent = await DoctorConsent.findOne({
    phoneNumber: activeDoctorInMr.doctorPhoneNo,
    mrPhoneNumber: from,
    consentStatus: 'approved',
    isActive: true
  });
  
  if (doctorConsent) {
    hasValidDoctorWithConsent = true;
    activeDoctor = activeDoctorInMr;
    console.log(`✅ Active doctor ${activeDoctorInMr.doctorName} has valid consent`);
  } else {
    // Doctor marked active but no consent - fix the inconsistency
    console.log(`⚠️ Doctor ${activeDoctorInMr.doctorName} has active=true but no valid consent. Fixing...`);
    activeDoctorInMr.active = false;
    await mrUser.save();
  }
}

if (!hasValidDoctorWithConsent) {
  console.log("❌ No active doctor with valid consent found, sending doctor details flow");
  updateFlowState(from, 'DOCTOR_DETAILS', null, scope)

  if (mrUser.DoctorDetails && mrUser.DoctorDetails.length > 0) {
    console.log("📋 Existing doctors (all inactive or no consent):");
    mrUser.DoctorDetails.forEach((doctor, index) => {
      console.log(`  ${index + 1}. ${doctor.doctorName} - Active: ${doctor.active}`);
    });
  } else {
    console.log("📋 No doctor details found at all");
  }

  setTimeout(async () => {
    await m_doctorDetails.sendDoctorDetailsFlow(from, mrUser.MrName,{
      mode,
      PHONE_ID: ACTIVE_PHONE_ID,
      SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
    });
  }, 2000);
} else {
  console.log("✅ Active doctor with valid consent found, proceeding to assessment menu");
  console.log("👨‍⚕️ Active doctor:", {
    name: activeDoctor.doctorName,
    speciality: activeDoctor.doctorSpeciality,
    code: activeDoctor.doctorCode
  });
  
  // Continue to assessment menu (your existing code continues here)
  updateFlowState(from, 'ASSESSMENT_MENU', null, scope)
  
  setTimeout(async () => {
    if (mode === 'company') {
      updateFlowState(from, 'ASSESSMENT_IN_PROGRESS', 'FSSG', scope)
      await m_gerdFssg.sendGerdFssgFlow(from, mrUser.MrName, {
        mode,
        PHONE_ID: ACTIVE_PHONE_ID,
        SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
      });
    } else {
      await m_waSend.sendAssessmentMenuList(from, mrUser.MrName, messages, {
        mode,
        PHONE_ID: ACTIVE_PHONE_ID,
        SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
      });
    }
  }, 3000);
}

  }
};

module.exports = handleSignIn;
