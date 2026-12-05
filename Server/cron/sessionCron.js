const cron = require("node-cron");
const UserSessionModel = require("../Models/UserSessionModel");
const { sendWhatsAppMessage } = require("../Controllers/AdminController");

const SESSION_DURATION = 24 * 60 * 60 * 1000; // 24 hours
const EXPIRY_THRESHOLD = 15 * 60 * 1000;      // send expired message 15 min before expiry

const runCron = async () => {
  try {
    console.log("Cron started at", new Date().toLocaleTimeString());

    const now = Date.now();

    // Fetch only active sessions
    const sessions = await UserSessionModel.find({ active: true });

    for (const session of sessions) {
      const timeLeft = new Date(session.expiresAt).getTime() - now;

      // Send expired message if session will expire in next 15 min or already expired
      if (timeLeft <= EXPIRY_THRESHOLD) {
        try {
          const fakeMessages = {
            from: session.phone,
            timestamp: new Date().toISOString(),
            id: `cron-${Date.now()}`,
          };

          const fakeValue = {
            contacts: [{ profile: { name: "User" } }],
            metadata: { display_phone_number: session.phone },
          };

          await sendWhatsAppMessage(
            fakeMessages,
            fakeValue,
            "Your session has expired. Sign in again to continue."
          );

          console.log(`[Session Cron] Expired session message sent to ${session.phone}`);

          // Mark session as inactive
          await UserSessionModel.updateOne(
            { _id: session._id },
            { $set: { active: false } }
          );
        } catch (msgError) {
          console.error(`[Session Cron] Error sending message for ${session.phone}:`, msgError);
        }
      }
    }
  } catch (err) {
    console.error("[Session Cron] Error fetching sessions:", err);
  }
};

// Run immediately on server start
runCron();

// Schedule cron every 15 minutes
cron.schedule("*/15 * * * *", runCron);



// const cron = require("node-cron");
// const UserSessionModel = require("../Models/UserSessionModel");
// const { sendWhatsAppMessage } = require("../Controllers/AdminController");

// // 5-minute session for test
// const SESSION_DURATION = 5 * 60 * 1000; // 5 minutes
// const CHECK_INTERVAL = 3 * 60 * 1000;  // 3 minutes

// const runCron = async () => {
//   try {
//      console.log("Cron started at", new Date().toLocaleTimeString());

//     const now = Date.now();
//     const sessions = await UserSessionModel.find({ lastSignIn: { $exists: true } }).lean();

//     for (const session of sessions) {
//       const elapsed = now - new Date(session.lastSignIn).getTime();
//       const timeLeft = SESSION_DURATION - elapsed;

//       // If session will expire in next CHECK_INTERVAL and hasn't expired yet
//       if (timeLeft <= CHECK_INTERVAL && timeLeft > 0) {
//         try {
//           const fakeMessages = {
//             from: session.phone,
//             timestamp: new Date().toISOString(),
//             id: `cron-${Date.now()}`,
//           };
//           const fakeValue = {
//             contacts: [{ profile: { name: "User" } }],
//             metadata: { display_phone_number: session.phone },
//           };

//           await sendWhatsAppMessage(
//             fakeMessages,
//             fakeValue,
//             "Your session has expired. Sign in again to continue."
//           );

//           console.log(`[Session Cron] Expired session message sent to ${session.phone}`);

//           // Delete session so it won’t send multiple times
//           await UserSessionModel.deleteOne({ phone: session.phone });
//         } catch (msgError) {
//           console.error(`[Session Cron] Error sending message for ${session.phone}:`, msgError);
//         }
//       }
//     }
//   } catch (err) {
//     console.error("[Session Cron] Error fetching sessions:", err);
//   }
// };

// // Run immediately on server start
// runCron();

// // Then schedule every 3 minutes
// cron.schedule("*/3 * * * *", runCron);

