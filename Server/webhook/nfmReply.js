// webhook/nfmReply.js — generic interactive save + nfm_reply dispatch (phase 2d).
// The per-token if-blocks now live in webhook/nfm/*.js and are called in the original
// order; the session gate and SignInFlow branch stay here. No behaviour change:
// top-level returns signal the dispatcher ('exit' / ctx.respond()).
const m_session = require("../doctor/session");
const m_waSend = require("../lib/waSend");
const handleLesio = require("./nfm/lesio");
const handleSignIn = require("./nfm/signIn");
const handleDoctorDetails = require("./nfm/doctorDetails");
const handleAscvd = require("./nfm/ascvd");
const handleCopd = require("./nfm/copd");
const handleGerd = require("./nfm/gerd");
const handleGerdFssg = require("./nfm/gerdFssg");
const handleOsdi = require("./nfm/osdi");
const handleBfi = require("./nfm/bfi");
const handleIron = require("./nfm/iron");

const handleNfmReply = async (ctx) => {
  const { Whatsapp, io, messages, statuses, from, value, mode, ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, MrModel, DoctorConsent , tenant, scope} = ctx;
let existingDoc = await Whatsapp.findOne({ From: messages.from });
        const timestamp = messages?.timestamp;
        const userType = messages?.from === "919820770814" ? "Admin" : "User";
        let body = "**$$Interactive Message Reply$$**"; // default

        if (messages?.text) {
          // body = messages?.text?.body;
        } else if (messages?.interactive?.type === "button_reply") {
          body = "**$$Interactive Button Reply$$**";
        } else if (messages?.interactive?.type === "nfm_reply") {
          body = "**$$Interactive Flow Reply$$**";
        }
        
         

        const newMessage = {
          timestamp: timestamp,
          body,
          id: messages.id,
          statusId: (statuses && statuses?.id) || "",
          userType,
          ...(messages?.context && {
            interactiveMsg: {
              id: messages.context.id,
              reply: messages.interactive,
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

        // Continue with your existing NFM_REPLY handlers (SignIn, DoctorDetails, ASCVD, etc.)
        const flowName = messages?.interactive?.nfm_reply?.name;
        console.log("FLowName", flowName);
        const response = messages?.interactive?.nfm_reply?.response_json;
        let flowToken;
if (response) {
          try {
            const parsed = JSON?.parse(response);
            flowToken = parsed?.flow_token;
    ctx.flowName = flowName; ctx.flowToken = flowToken; ctx.parsed = parsed; ctx.response = response;




//lesio
	

		  // ==================== LESIO FLOW HANDLER (MUST BE FIRST) ====================
        { const r = await handleLesio(ctx); if (r) return r; }



		  //lesio
	





	               
		                if (flowToken !== "SignIn" && flowToken !== "DoctorDetails" &&
          flowToken !== "GERD" && flowToken !== "ASCVD" && flowToken !== "COPD" && flowToken !== "FSSG" && flowToken !== "OSDI") {
        const sessionValid = await m_session.requireActiveSession(from, messages, value, {
           mode,
           PHONE_ID: ACTIVE_PHONE_ID,
           SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds

	});
        if (!sessionValid) {
          return 'exit';
        }
      }

       
	
        // Handle other flows (your existing ASCVD flows)
                if (flowToken === "SignInFlow") {
          // Your existing sign-in flow logic
          return ctx.respond(200, "ASCVD Sign-In flow completed");
        }


		  // ======================SignIn Flow Start===========================

                     { const r = await handleSignIn(ctx); if (r) return r; }


		                // ====================SignIn Flow End ============================

            // ======================Doctor Details Flow Start ==========================

            // Add this in your nfm_reply handler
            // In your nfm_reply handler for DoctorDetails:
                    { const r = await handleDoctorDetails(ctx); if (r) return r; }


            // ================================== Doctor Details Flow End  ============================

            // ============ ASCVD FLOW HANDLER - NEW CODE ============

            // In your webHooksToSendMessages function, replace the ASCVD handler:
            // In your webhook nfm_reply handler for ASCVD:
                    { const r = await handleAscvd(ctx); if (r) return r; }


            // ============ END ASCVD FLOW HANDLER ============

            // ==================== COPD FLOW START ===================

            // Add this in your nfm_reply handler section:
                    { const r = await handleCopd(ctx); if (r) return r; }


            //  ==================== COPD FLOW END =====================

            // ==================== GERD FLOW START ===================

                    { const r = await handleGerd(ctx); if (r) return r; }


            // ==================== GERD FLOW END ===================



             // ==================== GERD FSSG FLOW START ===================
 
                    { const r = await handleGerdFssg(ctx); if (r) return r; }

 
            // ==================== GERD FSSG FLOW END ===================  
            




          


            // ==================== OSDI FLOW START ===================

        { const r = await handleOsdi(ctx); if (r) return r; }



// ==================== OSDI FLOW END ===================





   // ==================== BFI FLOW START ===================

        { const r = await handleBfi(ctx); if (r) return r; }



// ==================== BFI FLOW END ===================

 // ==================== COPD FLOW START ===================

            // Add this in your nfm_reply handler section:
                    { const r = await handleIron(ctx); if (r) return r; }


            //  ==================== COPD FLOW END =====================



            // EXISTING SIGNIN FLOW HANDLER
            /*else if (flowToken === "SignIn") {
              if (from) {
                try {
                  console.log("Trigger");
                  const flow = await FlowModel.findOne({
                    name: "Flow_1758872059755",
                    isActive: true,
                  });

                  if (!flow) {
                    console.warn("No flow found with name Flow_1758872059755");
                    return;
                  }

                  // 👇 Directly start the flow instead of handleFlowTrigger
                  await startFlow(flow, from, messages, value, statuses, io);
                } catch (flowError) {
                  console.error("Flow trigger error:", flowError);
                }
              }
              // ADD THIS FOR BUTTON RESPONSES
              else if (messages.type === "interactive" && from) {
                try {
                  console.log("Button response trigger");
                  console.log(
                    "Interactive message:",
                    JSON.stringify(messages.interactive, null, 2)
                  ); // Extract button ID correctly (NOT the title)
                  const buttonResponse = messages.interactive.button_reply?.id;
                  if (buttonResponse) {
                    console.log(
                      `Button clicked - ID: ${buttonResponse}, Title: ${messages.interactive.button_reply?.title}`
                    );
                    await handleFlowTrigger(
                      from,
                      buttonResponse,
                      messages,
                      value,
                      statuses,
                      io
                    ); // Pass the ID, not title
                  } else {
                    console.log("No button_reply found in interactive message");
                  }
                } catch (flowError) {
                  console.error("Flow button trigger error:", flowError);
                }
              }
            } */
          } catch (parseError) {
            console.error("Error parsing nfm_reply response_json:", parseError);
          }
        }
if (
          messages?.text?.body ===
          "Error: Either multiple or no human face detected. Please upload again. Attempt 2/3"
        ) {
          await m_waSend.sendWhatsAppMessage(messages, value, messages?.text?.body, { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds });
        }

        if (
          messages?.text?.body ===
          "Error: Either multiple or no human face detected. Attempt 3/3"
        ) {
          await m_waSend.sendWhatsAppMessage(messages, value, messages?.text?.body, { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds });
        }
};

module.exports = handleNfmReply;
