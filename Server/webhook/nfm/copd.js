// webhook/nfm/copd.js — COPD nfm_reply handler, split from webhook.js (phase 2d).
// No behaviour change: the if-block below is the original code verbatim, except
// top-level returns now signal the dispatcher (bare return -> return 'exit';
// res.status().send() -> return ctx.respond()).
const m_common = require("../../assessments/common");
const m_copd = require("../../assessments/copd");
const m_waSend = require("../../lib/waSend");
const { updateFlowState } = require('../../Controllers/flowStateManager');

const handleCopd = async (ctx) => {
  const { MrModel, flowToken, flowName, from, messages, statuses , scope} = ctx;
if (flowToken === "COPD" && flowName === "flow") {
              try {
                console.log("COPD Flow Response Received");

                let actualFormData = null;

                if (global.tempCopdStore) {
                  const availableData = global.tempCopdStore.filter(
                    (item) =>
                      item.status === "data_submitted" &&
                      Date.now() - new Date(item.timestamp).getTime() <
                        10 * 60 * 1000
                  );

                  if (availableData.length > 0) {
                    const latestData = availableData[availableData.length - 1];
                    actualFormData = latestData.formData;

                    global.tempCopdStore = global.tempCopdStore.filter(
                      (item) => item.sessionKey !== latestData.sessionKey
                    );

                    console.log("📦 Retrieved COPD form data:", actualFormData);
                  }
                }

                if (!actualFormData) {
                  console.error("❌ No COPD session data found");
                  return 'exit';
                }

                const mrUser = await MrModel.findOne({ PhoneNo: from });

                if (mrUser) {
                  const patientPhoneNo = actualFormData.phone_number;

                  const calculationResult = await m_copd.calculateAndSendCopdPdf(
                    actualFormData,
                    mrUser,
                    messages,
                    from,
                    patientPhoneNo
                  );

                  if (calculationResult.success) {
			  m_common.storeAssessmentContext(from, "COPD");
                    console.log(
                      "🎉 COPD calculation and PDF sent successfully"
                    );

                    // Save to active doctor's record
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
                          type: "copd",
                          submittedAt: new Date(),
                          timestamp: messages.timestamp,
                          patientPhoneNo: patientPhoneNo,
                          patientId: calculationResult.patientId,
                          formData: actualFormData,
                          riskScore: calculationResult.riskScore,
                          riskCategory: calculationResult.riskCategory,
                          calculationId: calculationResult.calculationId,
                          pdfFileName: calculationResult.pdfFileName,
                          pdfUrl: calculationResult.pdfUrl,
                          patientNotified: calculationResult.patientNotified,
                          doctorNotified: calculationResult.doctorNotified,
                          status: "completed",
                        });
                         updateFlowState(from, 'ASSESSMENT_COMPLETE', null, scope)
                         m_common.storeAssessmentContext(from, "COPD");
                        await mrUser.save();
                        console.log(
                          "✅ COPD assessment saved to active doctor's record"
                        );
                      }
                    }

                    setTimeout(async () => {
                      await m_waSend.sendAssessmentCompletionButtons(
                        from,
                        "COPD",
                        messages,
                        statuses,
                        calculationResult.patientId,
                        undefined, // no creds here — keep default, pdf args follow
                        calculationResult.pdfUrl,
                        calculationResult.pdfFileName
                      );
                    }, 3000);
                  } else {
                    console.log("  COPD calculation failed");

                    setTimeout(async () => {
                      await m_waSend.sendAssessmentCompletionButtons(
                        from,
                        "COPD",
                        messages,
                        statuses,
                        calculationResult.patientId
                      );
                    }, 2000);
                  }
                } else {
                  console.error("❌ MR user not found:", from);
                }
              } catch (error) {
                console.error("❌ Error processing COPD data:", error);
              }
            }
};

module.exports = handleCopd;
