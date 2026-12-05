// webhook/nfm/gerdFssg.js — FSSG nfm_reply handler, split from webhook.js (phase 2d).
// No behaviour change: the if-block below is the original code verbatim, except
// top-level returns now signal the dispatcher (bare return -> return 'exit';
// res.status().send() -> return ctx.respond()).
const m_common = require("../../assessments/common");
const m_gerdFssg = require("../../assessments/gerdFssg");
const m_waSend = require("../../lib/waSend");
const FlowSessionModel = require("../../Models/FlowSessionModel");
const { updateFlowState } = require('../../Controllers/flowStateManager');

const handleGerdFssg = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, MrModel, flowToken, flowName, from, messages, mode, parsed, statuses , scope, tenant} = ctx;
if (flowToken === "FSSG" && flowName === "flow") {
              try {
                console.log("GERD Flow Response Received (nfm_reply):", parsed);
 
                let actualFormData = null;
                let sessionFound = false;
 
                // Step 1: Try to fetch from FlowSessionModel
                try {
                  const tempSession = await FlowSessionModel.findOne({
                    flowToken: "GERD",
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
 
                    console.log(
                      "📋 Retrieved GERD form data from FlowSessionModel"
                    );
                  }
                } catch (dbError) {
                  console.error("Database retrieval error:", dbError);
                }
 
                // Step 2: Fallback - Check global store
                if (!actualFormData && global.tempGerdStore) {
                  const availableData = global.tempGerdStore.filter(
                    (item) =>
                      item.status === "data_submitted" &&
                      Date.now() - new Date(item.timestamp).getTime() <
                        10 * 60 * 1000
                  );
 
                  if (availableData.length > 0) {
                    const latestData = availableData[availableData.length - 1];
                    actualFormData = latestData.formData;
                    sessionFound = true;
 
                    // Remove processed entry
                    global.tempGerdStore = global.tempGerdStore.filter(
                      (item) => item.sessionKey !== latestData.sessionKey
                    );
 
                    console.log(
                      "📦 Retrieved GERD form data from global storage"
                    );
                  }
                }
 
                if (!actualFormData) {
                  console.error(
                    "❌ No temporary session data found for GERD flow"
                  );
                  return 'exit';
                }
 
                console.log(
                  "📋 Retrieved GERD actual form data:",
                  actualFormData
                );
 
                // Step 3: Find MR by phone number
                const mrUser = await MrModel.findOne({ PhoneNo: from });
 
                if (mrUser) {
                 
	           const activeCreds = {
                    mode,
                    PHONE_ID: ACTIVE_PHONE_ID,
                    SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds
                  };

                  const patientPhoneNo =
                    actualFormData.phone_number ||
                    actualFormData.PhoneNo ||
                    null;
 
                  // Step 4: Calculate risk + send PDF
                  const calculationResult = await m_gerdFssg.calculateAndSendGerdFssgPdf(
                    actualFormData,
                    mrUser,
                    messages,
                    from,
                    patientPhoneNo,
		                activeCreds
                  );
 
                  const patientId = calculationResult.patientId || "#001";
 
                  if (calculationResult.success) {
                    console.log(
                      "🎉 GERD calculation and PDF sent successfully"
                    );
 
                    const riskScore = calculationResult.riskScore || 0;
                    const riskCategory =
                      calculationResult.riskCategory || "UNKNOWN";
 
                    // Save to active doctor record
                    const activeDoctor = m_common.getActiveDoctor(mrUser);
                    if (activeDoctor) {
                      const doctorIndex = mrUser.DoctorDetails.findIndex(
                        (doctor) => doctor.active === true
                      );
 
                      if (doctorIndex !== -1) {
                        if (!mrUser.DoctorDetails[doctorIndex].data) {
                          mrUser.DoctorDetails[doctorIndex].data = [];
                        }
 
                        mrUser.DoctorDetails[doctorIndex].data.push({
                          type: "gerd",
                          submittedAt: new Date(),
                          timestamp: messages.timestamp,
                          patientPhoneNo: patientPhoneNo,
                          patientId: calculationResult.patientId,
                          formData: actualFormData,
                          riskScore: calculationResult.total_score,
                          riskCategory: calculationResult.risk_status,
                          calculationId: calculationResult.calculationId,
                          pdfFileName: calculationResult.pdfFileName,
                          pdfUrl: calculationResult.pdfUrl,
                          patientNotified: calculationResult.patientNotified,
                          doctorNotified: calculationResult.doctorNotified,
                          status: "completed",
                        });
 
                        await mrUser.save();
			updateFlowState(from, 'ASSESSMENT_COMPLETE', null, scope)
                        m_common.storeAssessmentContext(from, "FSSG");
                        console.log(
                          "✅ GERD assessment saved to active doctor's record"
                        );
                      }
                    } else {
                      console.log(
                        "⚠️ No active doctor found to save GERD assessment"
                      );
                    }
 
                    setTimeout(async () => {
                      await m_waSend.sendAssessmentCompletionButtons(
                        from,
                        "FSSG",
                        messages,
                        statuses,
                        patientId,
			                  activeCreds,
                        calculationResult.pdfUrl,
                        calculationResult.pdfFileName
                      );
                    }, 3000);
                  } else {
                    console.log(
                      "⚠️ GERD calculation failed, but saving data for manual review"
                    );
 
                    setTimeout(async () => {
                      await m_waSend.sendAssessmentCompletionButtons(
                        from,
                        "FSSG",
                        messages,
                        statuses,
                        patientId,
			activeCreds
                      );
                    }, 2000);
                  }
                } else {
                  console.error(
                    "❌ MR user not found with phone number:",
                    from
                  );
                  await m_waSend.sendWhatsAppMessage(
                    messages,
                    null,
                    `❌ Error: Phone number ${from} is not registered in our system.\n\nPlease contact support for assistance.`
,
                    { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
                  );
                }
              } catch (error) {
                console.error("❌ Error processing GERD data:", error);
              }
            }
};

module.exports = handleGerdFssg;
