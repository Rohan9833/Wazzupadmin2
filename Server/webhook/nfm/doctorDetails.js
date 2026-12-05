// webhook/nfm/doctorDetails.js — DoctorDetails nfm_reply handler, split from webhook.js (phase 2d).
// No behaviour change: the if-block below is the original code verbatim, except
// top-level returns now signal the dispatcher (bare return -> return 'exit';
// res.status().send() -> return ctx.respond()).
const m_common = require("../../assessments/common");
const m_consent = require("../../doctor/consent");
const m_doctorDetails = require("../../assessments/doctorDetails");
const m_session = require("../../doctor/session");
const m_waSend = require("../../lib/waSend");
const { updateFlowState } = require('../../Controllers/flowStateManager');

const handleDoctorDetails = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, MrModel, flowToken, flowName, from, messages, mode, parsed, value , tenant, scope} = ctx;
if (flowToken === "DoctorDetails" && flowName === "flow") {
	      const { getModels } = require('../../config/multidb');
              const { MrModel: MrModelLocal } = getModels(tenant);
              console.log(
                "DoctorDetails Flow Response Received (nfm_reply):",
                parsed
              );

              // Get data from global storage
              let doctorData = null;

              if (global.tempDoctorStore && global.tempDoctorStore.length > 0) {
                const availableData = global.tempDoctorStore.filter(
                  (item) =>
                    item.status === "data_submitted" &&
                    Date.now() - new Date(item.timestamp).getTime() <
                      10 * 60 * 1000
                );

                if (availableData.length > 0) {
                  const latestData = availableData[availableData.length - 1];
                  doctorData = latestData.formData;

                  // Remove processed data
                  global.tempDoctorStore = global.tempDoctorStore.filter(
                    (item) => item.sessionKey !== latestData.sessionKey
                  );

                  console.log(
                    "📋 Retrieved Doctor details from global storage"
                  );
                }
              }

              if (!doctorData) {
                console.error("❌ No DoctorDetails session data found");
                /*await sendWhatsAppMessage(
                  messages,
                  value,
                  `❌ Doctor details session expired. Please send #ASCVD to start again.`
                );*/
                return 'exit';
              }

              // Find MR by phone number
              const mrUser = await MrModel.findOne({ PhoneNo: from });

              if (!mrUser) {
                await m_waSend.sendWhatsAppMessage(
                  messages,
                  value,
                  `❌ User session expired. Please send #ASCVD to start again.`,
                  { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
                );
                return 'exit';
              }


              // 🔥🔥🔥 ADD THIS VALIDATION 🔥🔥🔥
  // Check if MR is trying to add themselves as a doctor
  const mrPhone = from.replace(/^91/, ''); // Remove 91 if present
  const doctorPhone = doctorData.docPhone.replace(/\D/g, ''); // Remove non-digits
  
  // Normalize both numbers for comparison
  const normalizedMrPhone = mrPhone.length === 10 ? mrPhone : mrPhone.slice(-10);
  const normalizedDoctorPhone = doctorPhone.length === 10 ? doctorPhone : doctorPhone.slice(-10);
  
  console.log(`🔍 Comparing MR phone: ${normalizedMrPhone} with Doctor phone: ${normalizedDoctorPhone}`);
  
  if (normalizedMrPhone === normalizedDoctorPhone) {
    console.log(`❌ MR ${from} tried to add themselves as a doctor!`);
    
    // Send error message to MR
    await m_waSend.sendWhatsAppMessage(
      messages,
      value,
      `❌ **Invalid Doctor Details**\n\nYou cannot add yourself as a doctor. Please enter a valid doctor's phone number.\n\n⚠️ Note: MR and Doctor phone numbers cannot be the same.`, {
        mode,
        PHONE_ID: ACTIVE_PHONE_ID,
        SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds

      }
    );
    
    // 🔥 Send doctor details flow again
    setTimeout(async () => {
      await m_doctorDetails.sendDoctorDetailsFlow(from, mrUser.MrName, {
        mode,
        PHONE_ID: ACTIVE_PHONE_ID,
        SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
      });
    }, 3000);
    
    return 'exit'; // Stop further processing
  }
             

	    const sessionValid = await m_session.isSessionValid(from, mode);
           if (!sessionValid) {
           await m_session.createSession(from, mode); // Create new session if expired during doctor entry
          }
         
              console.log("🔍 DEBUG - Values for consent request:");
  console.log("   doctorData.docPhone:", doctorData.docPhone);
  console.log("   doctorData.docName:", doctorData.docName);
  console.log("   doctorData.docSpec:", doctorData.docSpec);
  console.log("   from (MR phone):", from);
              

              const newDoctorDetails = {
                doctorName: doctorData.docName,
                doctorCode: doctorData.docCode,
                doctorPhoneNo: doctorData.docPhone,
                doctorSpeciality: doctorData.docSpec,
                doctorCity: doctorData.docCity,
                active: true,
                addedAt: new Date(),
                sessionStartTime: new Date(), // 🔥 TRACK SESSION START
                data: [], // Initialize empty data array
              };

              // Check if DoctorDetails is array or needs to become array
              if (!mrUser.DoctorDetails) {
                // First doctor
                mrUser.DoctorDetails = [newDoctorDetails];
              } else if (Array.isArray(mrUser.DoctorDetails)) {
                // Add to existing array
                mrUser.DoctorDetails.push(newDoctorDetails);
              } else {
                // Convert single doctor to array and add new one
                const existingDoctor = {
                  ...mrUser.DoctorDetails,
                  active: false,
                };
                mrUser.DoctorDetails = [existingDoctor, newDoctorDetails];
              }

              await mrUser.save();
	      //updateFlowState(from, 'ASSESSMENT_MENU');

              console.log("✅ New doctor details saved for MR:", mrUser.MrName);
              
	      const activeDoctor = m_common.getActiveDoctor(mrUser);

             if (activeDoctor) {
             const doctorPhoneNo = activeDoctor.doctorPhoneNo;
  const doctorName = activeDoctor.doctorName;
  const companyName = mrUser?.CompanyName || 'Healthcare Provider';      

           if (!doctorPhoneNo) {
    console.error("❌ Doctor phone number is missing!");
    console.error("❌ doctorData:", doctorData);
    return 'exit';
  }  
	  if (!doctorName) {
    console.error("❌ Doctor name is missing!");
    console.error("❌ doctorData:", doctorData);
    return 'exit';
  }
      console.log("🔍 Final values for consent request:");
  console.log("   doctorPhoneNo:", doctorPhoneNo);
  console.log("   doctorName:", doctorName);
  console.log("   companyName:", companyName);
  console.log("   mrPhoneNumber:", from);


        // Send consent request to doctor
        const consentResult = await m_consent.sendDoctorConsentRequest(doctorPhoneNo, doctorName, companyName, from,{
        mode,
        PHONE_ID: ACTIVE_PHONE_ID,
        SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
});
        // Phase 4: doctor already has an active approved consent for this MR -> no template will be
        // sent and nobody would approve, so go straight to the assessment instead of waiting silently.
        if (consentResult?.existing && consentResult.message === "Doctor already has active consent") {
          await m_consent.sendAssessmentToMr(from, mrUser, { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds });
        } else {

        // Phase 4: no "Doctor Consent Awaited" message to the MR (saves a message).
        // Set flow state to waiting for doctor consent
        updateFlowState(from, 'WAITING_DOCTOR_CONSENT', null, scope);
        }

        console.log(`✅ Doctor consent request sent to ${doctorPhoneNo} for MR ${from}`);
      }	    
            
	  /*   const reenterButtons = [
  {
    type: "reply",
    reply: {
      id: "reenter_doctor",
      title: "Re-enter Doctor"
    },
   
   },
   
    {
    type: "reply",
    reply: {
      id: "continue_assessment",
      title: "Continue"
    },
  },

];

await sendWhatsAppButtons(
  from,
  `👨🏻‍⚕️ *Doctor Session Initiated Successfully*\n\n📋 *Doctor Details:*\n• Dr. Name: ${doctorData.docName}\n• Speciality: ${doctorData.docSpec?.replace(/_/g, ' ').split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ') || 'Not Specified'}\n• MCL Code: ${doctorData.docCode}\n`, // 🔥 ADD MISSING COMMA HERE
  reenterButtons,
  messages,
  statuses
);*/
 

           }
};

module.exports = handleDoctorDetails;
