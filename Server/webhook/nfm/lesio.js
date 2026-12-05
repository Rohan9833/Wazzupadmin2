// webhook/nfm/lesio.js — LESIO nfm_reply handler, split from webhook.js (phase 2d).
// No behaviour change: the if-block below is the original code verbatim, except
// top-level returns now signal the dispatcher (bare return -> return 'exit';
// res.status().send() -> return ctx.respond()).
const m_lesio = require("../../assessments/lesio");

const handleLesio = async (ctx) => {
  const { flowToken, flowName, from, messages , scope} = ctx;
if (flowToken === "LESIO" && flowName === "flow") {
  try {
    console.log("🦷 LESIO Flow Response Received");

    let actualFormData = null;

    if (global.tempLesioStore) {
      const availableData = global.tempLesioStore.filter(
        item =>
          item.status === "data_submitted" &&
          Date.now() - new Date(item.timestamp).getTime() < 10 * 60 * 1000
      );

      if (availableData.length > 0) {
        const latestData = availableData[availableData.length - 1];
        actualFormData = latestData.formData;

        // cleanup
        global.tempLesioStore = global.tempLesioStore.filter(
          item => item.sessionKey !== latestData.sessionKey
        );

        console.log("📦 LESIO actual form data:", actualFormData);
      }
    }

    if (!actualFormData) {
      console.error("❌ LESIO form data missing");
      return ctx.respond(200, "LESIO data missing");
    }

// 🔥 FORCE-INJECT LANGUAGE AFTER FORM DATA IS LOADED

/*const lang =
  global.lesioLangStore?.[from] || "en";

actualFormData = {
  ...actualFormData,
  report_lang: lang,
};

console.log(
  "🦷 Final LESIO report_lang (forced):",
  actualFormData.report_lang
);
*/

const lang =
  actualFormData.report_lang ||
  global.lesioLangStore?.[from] ||
  "en";

actualFormData = {
  ...actualFormData,
  report_lang: lang,
};

console.log("🦷 Final LESIO report_lang:", lang);



console.log(
  "🦷 Final LESIO report_lang:",
  actualFormData.report_lang
);

    // 🔥 CALCULATE + SEND
    const result = await m_lesio.calculateAndSendLesioPdf(
      actualFormData,
      messages,
      from
    );

    if (result?.success) {
      console.log("✅ LESIO calculation + PDF sent");
    } else {
      console.error("❌ LESIO calculation failed", result);
    }

    return ctx.respond(200, "LESIO processed");
  } catch (err) {
    console.error("❌ LESIO error:", err);
    return ctx.respond(200, "LESIO error handled");
  }
}
};

module.exports = handleLesio;
