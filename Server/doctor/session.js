// doctor/session — split from AdminController (phase 2, no behaviour change)

const m_signIn = require("../assessments/signIn");
const m_waSend = require("../lib/waSend");

// Phase 3: mode may be 'demo' | 'company' (legacy) or a tenant object.
const modelsFor = (modeOrTenant) => {
  const { getModels } = require('../config/multidb');
  return getModels(modeOrTenant);
};

const createSession = async (phoneNumber, mode) => {

  const { MrModel } = modelsFor(mode);

  const loginTime = new Date();
  const expiryTime = new Date(loginTime.getTime() + 24 * 60 * 60 * 1000);
  
  try {
    // 🔥 FIND FIRST, THEN UPDATE
    const mrUser = await MrModel.findOne({ PhoneNo: phoneNumber });
    
    if (!mrUser) {
      console.log(`❌ User not found: ${phoneNumber}`);
      return null;
    }
    
    // 🔥 UPDATE THE OBJECT DIRECTLY
    if (!mrUser.sessionData) {
      mrUser.sessionData = {};
    }
    
    mrUser.sessionData.loginTime = loginTime;
    mrUser.sessionData.expiryTime = expiryTime;
    mrUser.sessionData.isActive = true;
    
    // 🔥 SAVE THE DOCUMENT
    const savedUser = await mrUser.save();
    
    console.log(`✅ Session created for ${phoneNumber}`);
    console.log(`📅 New Login Time: ${loginTime}`);
    console.log(`⏰ New Expiry Time: ${expiryTime}`);
    console.log(`🔄 Saved Session Data:`, savedUser.sessionData);
    
    return { loginTime, expiryTime };
  } catch (error) {
    console.error("❌ Error creating session:", error);
    return null;
  }
};

const isSessionValid = async (phoneNumber, mode) => {
 
  const { MrModel } = modelsFor(mode);	

  const mrUser = await MrModel.findOne({ PhoneNo: phoneNumber });

  if (!mrUser || !mrUser.sessionData || !mrUser.sessionData.isActive) {
    return false;
  }

  const now = new Date();
  const expiryTime = new Date(mrUser.sessionData.expiryTime);

  if (now > expiryTime) {
    // Session expired - deactivate
    await expireSession(phoneNumber, mode);
    return false;
  }

  return true;
};

// Phase 3: was `async (phoneNumber)` while using bare `mode` inside (ReferenceError
// whenever an expired session was actually found). Now takes mode/tenant.
const expireSession = async (phoneNumber, mode = 'demo') => {
    const { MrModel } = modelsFor(mode);	
  const mrUser = await MrModel.findOne({ PhoneNo: phoneNumber });

  if (mrUser) {
    // Deactivate session
    mrUser.sessionData.isActive = false;

    // Deactivate all doctors
    mrUser.DoctorDetails.forEach(doctor => {
      if (doctor.active === true) {
        doctor.active = false;
      }
    });

    await mrUser.save();
    console.log(`❌ Session expired for ${phoneNumber} - All doctors deactivated`);
  }
};

const checkAllExpiredSessions = async (mode) => {
  const { MrModel } = modelsFor(mode);
  const now = new Date();

  const expiredUsers = await MrModel.find({
    'sessionData.isActive': true,
    'sessionData.expiryTime': { $lt: now }
  });

  for (const user of expiredUsers) {
    await expireSession(user.PhoneNo, mode);
  }

  console.log(`🔄 Checked sessions - Found ${expiredUsers.length} expired sessions`);
};

const requireActiveSession = async (phoneNumber, messages, value, creds = {}) => {
  const sessionValid = await isSessionValid(phoneNumber, creds.tenant || creds.mode);
  
  if (!sessionValid) {
    await m_waSend.sendWhatsAppMessage(
      messages,
      value,
      `⚠️ *Session Expired*\n\nYour session has expired. Please sign in again to continue.`
    );
    
    // Send sign-in flow after 2 seconds
    setTimeout(async () => {
      await m_signIn.sendSignInFlow(phoneNumber, "User");
    }, 2000);
    
    return false;
  }
  
  return true;
};

const resetAllDailyData = async (mode = 'demo') => {
  // Phase 3: mode may be a tenant object — never log the object (it holds tokens).
  const modeLabel = mode && typeof mode === 'object' ? mode.slug : mode;
  try {
    console.log(`🌙 [${modeLabel}] Starting nightly reset...`);
    console.log(`🔍 [${modeLabel}] Mode received:`, modeLabel);

    const { getModels } = require('../config/multidb');
    console.log(`🔍 [${modeLabel}] getModels imported successfully`);

    const models = modelsFor(mode);
    console.log(`🔍 [${modeLabel}] Models retrieved:`, Object.keys(models));

    const { MrModel, DoctorConsent } = models;
    console.log(`🔍 [${modeLabel}] MrModel:`, !!MrModel);
    console.log(`🔍 [${modeLabel}] DoctorConsent:`, !!DoctorConsent);

    // 1. Deactivate all doctors in all MRs
    const query = {
      $or: [
        { 'DoctorDetails.active': true },
        { 'sessionData.isActive': true }
      ]
    };

    console.log(`🔍 [${modeLabel}] Query:`, JSON.stringify(query));

    const mrs = await MrModel.find(query);
    console.log(`🔍 [${modeLabel}] Found ${mrs.length} MRs with active doctors or sessions`);

    let deactivatedCount = 0;
    for (const mr of mrs) {
      let doctorChanged = false;
      if (Array.isArray(mr.DoctorDetails)) {
        mr.DoctorDetails.forEach(doctor => {
          if (doctor.active === true) {
            doctor.active = false;
            doctorChanged = true;
          }
        });
      }

      // 2. Clear session data
      if (mr.sessionData && mr.sessionData.isActive) {
        mr.sessionData = {
          loginTime: null,
          expiryTime: null,
          isActive: false
        };
        await mr.save();
        deactivatedCount++;
        console.log(`✅ [${modeLabel}] Deactivated MR: ${mr.MrName || mr.MrId} (${mr.PhoneNo})`);
      } else if (doctorChanged) {
        await mr.save();
        deactivatedCount++;
        console.log(`✅ [${modeLabel}] Deactivated doctors for MR: ${mr.MrName || mr.MrId}`);
      }
    }

    console.log(`✅ [${modeLabel}] Deactivated ${deactivatedCount} MRs with active sessions/doctors`);

    // 3. Deactivate all doctor consents
    console.log(`🔍 [${modeLabel}] Deactivating doctor consents...`);
    const consentResult = await DoctorConsent.updateMany(
      { isActive: true },
      {
        isActive: false,
        deactivatedAt: new Date(),
        deactivatedReason: 'nightly_reset'
      }
    );

    console.log(`✅ [${modeLabel}] Deactivated ${consentResult.modifiedCount} doctor consents`);
    console.log(`✅ [${modeLabel}] Matched ${consentResult.matchedCount} doctor consents`);

    console.log(`🌙 [${modeLabel}] Nightly reset complete`);

  } catch (error) {
    console.error(`❌ [${modeLabel}] Error in nightly reset:`, error);
    console.error(`❌ [${modeLabel}] Error stack:`, error.stack);
    // Re-throw to make it visible in the cron job
    throw error;
  }
};

Object.assign(module.exports, {
  createSession,
  isSessionValid,
  expireSession,
  checkAllExpiredSessions,
  requireActiveSession,
  resetAllDailyData
});
