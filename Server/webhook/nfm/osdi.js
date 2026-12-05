// webhook/nfm/osdi.js — OSDI nfm_reply handler, split from webhook.js (phase 2d).
// No behaviour change: the if-block below is the original code verbatim, except
// top-level returns now signal the dispatcher (bare return -> return 'exit';
// res.status().send() -> return ctx.respond()).
const m_common = require("../../assessments/common");
const m_osdi = require("../../assessments/osdi");
const m_waSend = require("../../lib/waSend");
const { updateFlowState } = require('../../Controllers/flowStateManager');

const handleOsdi = async (ctx) => {
  const { MrModel, flowToken, flowName, from, messages, parsed, statuses , scope} = ctx;
if (flowToken === "OSDI" && flowName === "flow") {
  try {
    console.log("OSDI Flow Response Received (nfm_reply):", parsed);

    let actualFormData = null;


    if (global.tempOsdiStore) {
      const availableData = global.tempOsdiStore.filter(
        (item) =>
          item.status === "data_submitted" &&
          Date.now() - new Date(item.timestamp).getTime() <
            10 * 60 * 1000
      );

      if (availableData.length > 0) {
        const latestData = availableData[availableData.length - 1];
        actualFormData = latestData.formData;

        global.tempOsdiStore = global.tempOsdiStore.filter(
          (item) => item.sessionKey !== latestData.sessionKey
        );

        console.log("📦 Retrieved Osdi form data:", actualFormData);
      }
    }

    if (!actualFormData) {
      console.error("❌ No Osdi session data found");
      return 'exit';
    }

    const mrUser = await MrModel.findOne({ PhoneNo: from });

    if (mrUser) {
      const patientPhoneNo = actualFormData.phone_number;

      const calculationResult = await m_osdi.calculateAndSendOsdiPdf(
        actualFormData,
        mrUser,
        messages,
        from,
        patientPhoneNo
      );

console.log("OCIDdddd",calculationResult )
      if (calculationResult.success) {
m_common.storeAssessmentContext(from, "OSDI");
        console.log(
          "🎉 OSDI calculation and PDF sent successfully"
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
                        type: "osdi",
                        submittedAt: new Date(),
                        timestamp: messages.timestamp,
                        patientPhoneNo: patientPhoneNo,
                        patientId: calculationResult.patientId, // 🔥 ADD PATIENT ID
                        formData: {
				  consent: actualFormData.consent,
                          light_sensitivity: actualFormData.light_sensitivity,
                          gritty_eyes: actualFormData.gritty_eyes,
                          painful_eyes: actualFormData.painful_eyes,
                          blurred_vision: actualFormData.blurred_vision,
                          poor_vision: actualFormData.poor_vision,
                          reading_problems: actualFormData.reading_problems,
                          night_driving_problems: actualFormData.night_driving_problems,
                          computer_problems: actualFormData.computer_problems,
                          tv_problems: actualFormData.tv_problems,
                            windy_conditions: actualFormData.windy_conditions,
                          low_humidity: actualFormData.low_humidity,
                          air_conditioning: actualFormData.air_conditioning,
                        },
                        // 🔥 ALL CALCULATION RESULTS IN ONE ENTRY
                        riskScore: calculationResult.osdiScore,
                        riskCategory: calculationResult.osdiCategory,
                        calculationId: calculationResult.calculationId,
                        pdfFileName: calculationResult.pdfFileName,
                        pdfUrl: calculationResult.pdfUrl,
                        patientNotified: calculationResult.patientNotified,
                        doctorNotified: calculationResult.doctorNotified,
                        status: "completed",
                      });
             
	     updateFlowState(from, 'ASSESSMENT_COMPLETE', null, scope)
             m_common.storeAssessmentContext(from, "OSDI");
            await mrUser.save();
            console.log(
              "✅ OSDI assessment saved to active doctor's record"
            );
          }
        }

        setTimeout(async () => {
          await m_waSend.sendAssessmentCompletionButtons(
            from,
            "OSDI",
            messages,
            statuses,
            calculationResult.patientId,
            undefined, // no creds here — keep default, pdf args follow
            calculationResult.pdfUrl,
            calculationResult.pdfFileName

          );
        }, 3000);
      } else {
        console.log("  OSDI calculation failed");

        setTimeout(async () => {
          await m_waSend.sendAssessmentCompletionButtons(
            from,
            "OSDI",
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
    console.error("❌ Error processing OSDI data:", error);
  }
}
};

module.exports = handleOsdi;
