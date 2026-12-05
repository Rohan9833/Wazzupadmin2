// webhook/nfm/ascvd.js — ASCVD nfm_reply handler, split from webhook.js (phase 2d).
// No behaviour change: the if-block below is the original code verbatim, except
// top-level returns now signal the dispatcher (bare return -> return 'exit';
// res.status().send() -> return ctx.respond()).
const m_ascvd = require("../../assessments/ascvd");
const m_common = require("../../assessments/common");
const m_waSend = require("../../lib/waSend");
const FlowSessionModel = require("../../Models/FlowSessionModel");
const { updateFlowState } = require('../../Controllers/flowStateManager');

const handleAscvd = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, MrModel, flowToken, flowName, from, messages, mode, parsed, statuses, value , scope, tenant} = ctx;
if (flowToken === "ASCVD" && flowName === "flow") {
              console.log("ASCVD Flow Response Received (nfm_reply):", parsed);

              let actualFormData = null;
              let sessionFound = false;

              // Try to get data from FlowSessionModel first
              try {
                const tempSession = await FlowSessionModel.findOne({
                  flowToken: "ASCVD",
                  isActive: true,
                  "sessionData.status": "data_submitted",
                }).sort({ createdAt: -1 });

                if (
                  tempSession &&
                  tempSession.sessionData &&
                  tempSession.sessionData.get("actualFormData")
                ) {
                  actualFormData =
                    tempSession.sessionData.get("actualFormData");
                  sessionFound = true;

                  // Mark as processed
                  tempSession.sessionData.set("status", "processed");
                  tempSession.sessionData.set("phoneNumber", from);
                  tempSession.isActive = false;
                  await tempSession.save();

                  console.log("📋 Retrieved form data from FlowSessionModel");
                }
              } catch (dbError) {
                console.error("Database retrieval error:", dbError);
              }

              // Fallback: Check global storage
              if (!actualFormData && global.tempAscvdStore) {
                const availableData = global.tempAscvdStore.filter(
                  (item) =>
                    item.status === "data_submitted" &&
                    Date.now() - new Date(item.timestamp).getTime() <
                      10 * 60 * 1000 // Within 10 minutes
                );

                if (availableData.length > 0) {
                  const latestData = availableData[availableData.length - 1];
                  actualFormData = latestData.formData;
                  sessionFound = true;

                  // Remove processed data
                  global.tempAscvdStore = global.tempAscvdStore.filter(
                    (item) => item.sessionKey !== latestData.sessionKey
                  );

                  console.log("📦 Retrieved form data from global storage");
                }
              }

              if (!actualFormData) {
                console.error(
                  "❌ No temporary session data found for ASCVD flow"
                );

                return 'exit';
              }

              console.log("📋 Retrieved actual form data:", actualFormData);

              // Find MR by phone number
              const mrUser = await MrModel.findOne({ PhoneNo: from });

              if (mrUser) {
                const patientPhoneNo =
                  actualFormData.patientPhoneNo ||
                  actualFormData.PhoneNo ||
                  null;

                /* const ascvdEntry = {
    type: "ASCVD",
    submittedAt: new Date(),
    timestamp: messages.timestamp,
    patientPhoneNo: patientPhoneNo,
    formData: {
      age: actualFormData.age,
      gender: actualFormData.gender,
      race: actualFormData.race,
      total_cholesterol: actualFormData.total_cholesterol,
      hdl_cholesterol: actualFormData.hdl_cholesterol,
      systolic_bp: actualFormData.systolic_bp,
      bp_treatment: actualFormData.bp_treatment,
      smoker: actualFormData.smoker,
      diabetic: actualFormData.diabetic,
    },
  };

  // Find the active doctor inside DoctorDetails
  const activeDoctor = mrUser.DoctorDetails.find(d => d.active === true);

  if (activeDoctor) {
    if (!activeDoctor.data) {
      activeDoctor.data = [];
    }

    // Push the ASCVD entry
    activeDoctor.data.push(ascvdEntry);

    await mrUser.save();

    console.log("✅ ASCVD data saved for active doctor of MR:", mrUser.MrName);
    console.log("💾 Saved data:", ascvdEntry.formData);
  } else {
    console.log("⚠️ No active doctor found for MR:", mrUser.MrName);
  }*/

                const calculationResult = await m_ascvd.calculateAndSendAscvdPdf(
                  actualFormData,
                  mrUser,
                  messages,
                  from,
                  patientPhoneNo
                );

                const patientId = calculationResult.patientId || "#001";

                if (calculationResult.success) {
		  m_common.storeAssessmentContext(from, "ASCVD");
                  console.log("🎉 ASCVD calculation and PDF sent successfully");

                  const riskScore = calculationResult.riskScore || 0;
                  const riskCategory =
                    calculationResult.riskCategory || "UNKNOWN";

                  const activeDoctor = m_common.getActiveDoctor(mrUser);
                  if (activeDoctor) {
                    console.log(
                      "📊 Saving assessment data to active doctor's record..."
                    );

                    // Find the active doctor in the array and add assessment data
                    const doctorIndex = mrUser.DoctorDetails.findIndex(
                      (doctor) => doctor.active === true
                    );

                    if (doctorIndex !== -1) {
                      // Initialize data array if it doesn't exist
                      if (!mrUser.DoctorDetails[doctorIndex].data) {
                        mrUser.DoctorDetails[doctorIndex].data = [];
                      }

                      // Add assessment to active doctor's data
                      mrUser.DoctorDetails[doctorIndex].data.push({
                        type: "ascvd",
                        submittedAt: new Date(),
                        timestamp: messages.timestamp,
                        patientPhoneNo: patientPhoneNo,
                        patientId: calculationResult.patientId, // 🔥 ADD PATIENT ID
                        formData: {
				  consent: actualFormData.consent,
                          age: actualFormData.age,
                          gender: actualFormData.gender,
                          race: actualFormData.race,
                          total_cholesterol: actualFormData.total_cholesterol,
                          hdl_cholesterol: actualFormData.hdl_cholesterol,
                          systolic_bp: actualFormData.systolic_bp,
                          bp_treatment: actualFormData.bp_treatment,
                          smoker: actualFormData.smoker,
                          diabetic: actualFormData.diabetic,
                        },
                        // 🔥 ALL CALCULATION RESULTS IN ONE ENTRY
                        riskScore: calculationResult.riskScore,
                        riskCategory: calculationResult.riskCategory,
                        calculationId: calculationResult.calculationId,
                        pdfFileName: calculationResult.pdfFileName,
                        pdfUrl: calculationResult.pdfUrl,
                        patientNotified: calculationResult.patientNotified,
                        doctorNotified: calculationResult.doctorNotified,
                        status: "completed",
                      });
                      await mrUser.save();
		      updateFlowState(from, 'ASSESSMENT_COMPLETE', null, scope)
                      m_common.storeAssessmentContext(from, "ASCVD");
                      console.log(
                        "✅ Assessment data saved to active doctor's record"
                      );
                      console.log(
                        `📈 Doctor now has ${mrUser.DoctorDetails[doctorIndex].data.length} assessments`
                      );
                    }
                  } else {
                    console.log(
                      "⚠️ No active doctor found to save assessment data"
                    );
                  }

                  setTimeout(async () => {
                    await m_waSend.sendAssessmentCompletionButtons(
                      from,
                      "ASCVD",
                      messages,
                      statuses,
                      patientId,
                      undefined, // no creds here — keep default, pdf args follow
                      calculationResult.pdfUrl,
                      calculationResult.pdfFileName
                    );
                  }, 3000);
                } else {
                  console.log(
                    "⚠️ ASCVD calculation failed, but data saved for manual processing"
                  );

                  setTimeout(async () => {
                    await m_waSend.sendAssessmentCompletionButtons(
                      from,
                      "ASCVD",
                      messages,
                      statuses,
                      patientId
                    );
                  }, 2000);
                }

                // Create confirmation message with actual data
                const age = parseInt(actualFormData.age);
                const gender =
                  actualFormData.gender === "1" ? "Male" : "Female";
                const race =
                  actualFormData.race === "1"
                    ? "White"
                    : actualFormData.race === "2"
                    ? "Black"
                    : "Other";
                const smoking =
                  actualFormData.smoker === "1"
                    ? "Never"
                    : actualFormData.smoker === "2"
                    ? "Current"
                    : "Former";
                const diabetes = actualFormData.diabetic === "1" ? "Yes" : "No";
                const bpTreatment =
                  actualFormData.bp_treatment === "1" ? "Yes" : "No";

                /*await sendWhatsAppMessage(
      messages,
      value,
      `✅ Thank you, ${mrUser.MrName}!\n\n🏥 *ASCVD Assessment Completed Successfully*`
    );*/
              } else {
                console.error("❌ MR user not found with phone number:", from);

                await m_waSend.sendWhatsAppMessage(
                  messages,
                  value,
                  `❌ Error: Phone number ${from} is not registered in our system.\n\nPlease contact support for assistance.`,
                  { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
                );
              }
            }
};

module.exports = handleAscvd;
