// doctor/consent — split from AdminController (phase 2, no behaviour change)
const DoctorConsent = require("../Models/DoctorConsent.js");
const QRCode = require('qrcode');
const axios = require("axios");
const crypto = require("crypto");
const {
  getFlowState,
  updateFlowState,
  isActionAllowed,
  resetFlowState,
  initFlowState
} = require('../Controllers/flowStateManager');
const m_doctorDetails = require("../assessments/doctorDetails");
const m_waSend = require("../lib/waSend");
const m_gerdFssg = require("../assessments/gerdFssg");

const CONSENT_TEXT = "start lesiometer demo";

const generateWhatsAppConsentURL = () => {
  const phoneNumber = "919820770814"; // Your WhatsApp number (without +)
  
  const consentMessage = `I, Dr. {{Doctor Name}}, give my consent to {{Company Name}} for conducting patient assessment tests and for receiving patient assessment reports and related communication through WhatsApp.
I understand that these reports are for clinical awareness only and not for diagnostic or treatment purposes.
This message confirms my consent to receive such communication and reports on my registered WhatsApp number.`;

  // Encode the message for URL
  const encodedMessage = encodeURIComponent(consentMessage);
  
  // WhatsApp URL format
  const whatsappURL = `https://wa.me/${phoneNumber}?text=${encodedMessage}`;
  
  return whatsappURL;
};

const generateDoctorConsentQR = async (req, res) => {
  try {
    const whatsappURL = generateWhatsAppConsentURL();
    
    console.log("📱 WhatsApp Consent URL:", whatsappURL);
    
    // Generate QR code
    const qrCodeOptions = {
      width: 300,
      height: 300,
      margin: 2,
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      }
    };
    
    // Generate QR code as base64 image
    const qrCodeImage = await QRCode.toDataURL(whatsappURL, qrCodeOptions);
    
    // Create HTML page with QR code
    const htmlPage = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Doctor Consent QR Code</title>
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body {
          font-family: Arial, sans-serif;
          text-align: center;
          padding: 40px 20px;
          background: #f5f5f5;
        }
        .container {
          max-width: 500px;
          margin: 0 auto;
          background: white;
          padding: 30px;
          border-radius: 15px;
          box-shadow: 0 5px 15px rgba(0,0,0,0.1);
        }
        .title {
          color: #333;
          font-size: 24px;
          margin-bottom: 10px;
        }
        .subtitle {
          color: #666;
          font-size: 16px;
          margin-bottom: 30px;
        }
        .qr-code {
          margin: 20px 0;
        }
        .instructions {
          background: #f8f9fa;
          padding: 10px;
          border-radius: 10px;
          margin-top: 20px;
          text-align: left;
        }
        .step {
          margin: 10px 0;
          padding: 5px 0;
        }
        .step-number {
          background: #007bff;
          color: white;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          display: inline-block;
          text-align: center;
          font-size: 12px;
          line-height: 20px;
          margin-right: 10px;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <h1 class="title">👨🏻‍⚕️ Doctor Consent Approval</h1>
        <p class="subtitle">Scan to register for Receiving Patient Assessment Reports on WhatsApp</p>
        
        <div class="qr-code">
          <img src="${qrCodeImage}" alt="Doctor Consent QR Code" />
        </div>
        
        <div class="instructions">
          <h3>📋 Instructions:</h3>
          <div class="step">
            <span class="step-number">1</span>
            Scan the QR code with your phone
          </div>
          <div class="step">
            <span class="step-number">2</span>
            Replace {{Doctor Name}} with your actual name
          </div>
          <div class="step">
            <span class="step-number">3</span>
            Replace {{Company Name}} with your company name
          </div>
          <div class="step">
            <span class="step-number">4</span>
            Send the message to complete registration
          </div>
        </div>
        
        <p style="margin-top: 20px; color: #888; font-size: 14px;">
          This will open WhatsApp with a pre-filled consent message
        </p>
      </div>
    </body>
    </html>`;
    
    res.send(htmlPage);
    
  } catch (error) {
    console.error('❌ Error generating doctor consent QR:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to generate QR code',
      error: error.message
    });
  }
};

const processDoctorConsent = async (messages, from, messageBody) => {
  try {
    // Check if message contains consent keywords
    const isConsentMessage = messageBody.includes("give my consent") &&
                           messageBody.includes("patient assessment tests") &&
                           messageBody.includes("WhatsApp");

    if (!isConsentMessage) {
      return false; // Not a consent message
    }

    console.log("📝 Doctor consent message received from:", from);
    console.log("📄 Message:", messageBody);

    // Extract doctor name using regex
    const doctorNameMatch = messageBody.match(/I,\s*Dr\.\s*([^,]+),/i);
    const companyNameMatch = messageBody.match(/to\s+([^,\s]+(?:\s+[^,\s]+)*)\s+for\s+conducting/i);

    const doctorName = doctorNameMatch ? doctorNameMatch[1].trim() : null;
    const companyName = companyNameMatch ? companyNameMatch[1].trim() : null;

    console.log("👨‍⚕️ Extracted Doctor Name:", doctorName);
    console.log("🏢 Extracted Company Name:", companyName);

    if (!doctorName || doctorName.includes("{{") || doctorName.includes("}}")) {
      // Doctor didn't replace the placeholder
      await m_waSend.sendWhatsAppMessage(
        messages,
        null,
        `❌ **Incomplete Registration**\n\nPlease replace {{Doctor Name}} with your actual name and {{Company Name}} with your company/hospital name, then send the message again.`
      );
      return true;
    }

    // Check if doctor is already registered
    let existingDoctor = await DoctorConsent.findOne({ phoneNumber: from });

    if (existingDoctor) {
      // Update existing doctor
      existingDoctor.doctorName = doctorName;
      existingDoctor.companyName = companyName;
      existingDoctor.consentGivenAt = new Date();
      existingDoctor.isActive = true;
      await existingDoctor.save();

      console.log("🔄 Updated existing doctor consent:", doctorName);
    } else {
      // Create new doctor consent record
      const newDoctorConsent = new DoctorConsent({
        phoneNumber: from,
        doctorName: doctorName,
        companyName: companyName,
        consentMessage: messageBody,
        consentGivenAt: new Date(),
        isActive: true
      });

      await newDoctorConsent.save();
      console.log("✅ New doctor consent registered:", doctorName);
    }

    // Send confirmation message
    const confirmationMessage = `Thank you, Dr. ${doctorName}.
Your consent to conduct patient assessment tests and receive reports on WhatsApp has been successfully recorded.`;

    await m_waSend.sendWhatsAppMessage(messages, null, confirmationMessage,{
       mode,
       PHONE_ID: ACTIVE_PHONE_ID,
       SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN
      });

    return true; // Consent message processed

  } catch (error) {
    console.error("❌ Error processing doctor consent:", error);

    await m_waSend.sendWhatsAppMessage(
      messages,
      null,
      `❌ **Registration Error**\n\nThere was an error processing your consent. Please try again or contact support.`
    );

    return true;
  }
};

// Phase 4: send the assessment to the MR straight away (what the old "Continue" button did).
// company tenant -> FSSG flow; everyone else -> assessment menu list.
const sendAssessmentToMr = async (mrPhoneNumber, mrUser, creds = {}) => {
  const scope = creds.tenant?.slug || creds.mode || 'demo';
  if (creds.mode === 'company') {
    updateFlowState(mrPhoneNumber, 'ASSESSMENT_IN_PROGRESS', 'FSSG', scope);
    await m_gerdFssg.sendGerdFssgFlow(mrPhoneNumber, mrUser.MrName, creds);
  } else {
    updateFlowState(mrPhoneNumber, 'ASSESSMENT_MENU', null, scope);
    await m_waSend.sendAssessmentMenuList(mrPhoneNumber, mrUser.MrName, { from: mrPhoneNumber }, creds);
  }
};

const handleDoctorConsentApproval = async (consentId, doctorPhoneNo, messages, statuses,  creds = {}) => {
  try {
    const { getModels } = require('../config/multidb');
    const isCompany = creds.mode === 'company';
    const { DoctorConsent, MrModel } = getModels(creds.tenant || (isCompany ? 'company' : 'demo'));
    console.log(`✅ Doctor consent approved: ${consentId} by ${doctorPhoneNo}`);
    
    // Find and update consent record
    const consentRecord = await DoctorConsent.findOne({
      uniqueConsentId: consentId,
      phoneNumber: doctorPhoneNo
    });
    
  

    if (!consentRecord) {
    console.log("❌ **Error** uniqueConsentId or phoneNumber ", uniqueConsentId, phoneNumber);
	
      await m_waSend.sendWhatsAppMessage(
        messages,
        statuses,
        `❌ **Error**\n\nConsent record not found. Please contact support.`
      );
      return;
    }

    // Update consent status
    if (consentRecord.consentStatus === 'approved') {
      return; // already approved (double tap) - stay silent, do not re-send the assessment
    }
    consentRecord.consentStatus = 'approved';
    consentRecord.isActive = true;
    consentRecord.consentGivenAt = new Date();
    await consentRecord.save();

    // Send thank you message to doctor
    // Phase 4: silent approval. No thank-you to the doctor, no "Consent Approved" /
    // "Session Initiated" messages to the MR - send the assessment straight away.
    const mrPhoneNumber = consentRecord.mrPhoneNumber;
    const mrUser = await MrModel.findOne({ PhoneNo: mrPhoneNumber });
    if (!mrUser) {
      return;
    }
    const normalizedPhone = doctorPhoneNo.startsWith("91")
      ? doctorPhoneNo.slice(2)
      : doctorPhoneNo;
    const activeDoctor = mrUser.DoctorDetails?.find(
      doctor => doctor.doctorPhoneNo === normalizedPhone && doctor.active === true
    );
    if (!activeDoctor) {
      return;
    }
    await sendAssessmentToMr(mrPhoneNumber, mrUser, creds);
  } catch (error) {
    console.error("❌ Error handling consent approval:", error);
    await m_waSend.sendWhatsAppMessage(
      messages,
      statuses,
      `❌ **Error**\n\nThere was an error processing your consent. Please try again.`
    );
  }
};

const handleDoctorConsentDecline = async (consentId, doctorPhoneNo, messages, statuses, creds = {}) => {
  try {

     const { getModels } = require('../config/multidb');

    const isCompany = creds.mode === 'company';
    const { DoctorConsent, MrModel } = getModels(creds.tenant || (isCompany ? 'company' : 'demo'));
    console.log(`❌ Doctor consent declined: ${consentId} by ${doctorPhoneNo}`);

    // Find consent record
    const consentRecord = await DoctorConsent.findOne({
      uniqueConsentId: consentId,
      phoneNumber: doctorPhoneNo
    });

    if (!consentRecord) {
      await m_waSend.sendWhatsAppMessage(
        messages,
        statuses,
        `❌ **Error**\n\nConsent record not found. Please contact support.`,
	 creds
      );
      return;
    }

    // Update consent status
    consentRecord.consentStatus = 'declined';
    consentRecord.isActive = false;
    await consentRecord.save();

    // 🔥 FIND MR AND DEACTIVATE THE DECLINED DOCTOR
    const mrPhoneNumber = consentRecord.mrPhoneNumber;
    const mrUser = await MrModel.findOne({ PhoneNo: mrPhoneNumber });
    
    if (mrUser && mrUser.DoctorDetails) {
      console.log(`🔍 Finding doctor to deactivate in MR ${mrPhoneNumber}'s records`);
      
      // Find and deactivate the doctor by phone number
      if (Array.isArray(mrUser.DoctorDetails)) {
        let doctorFound = false;
        
      mrUser.DoctorDetails.forEach((doctor, index) => {
  // 🔹 Helper function to normalize phone numbers
  const normalizePhone = (num) => {
    if (!num) return '';
    return num.toString().replace(/^(\+91|91)/, ''); // removes +91 or 91 from start
  };

  const normalizedInput = normalizePhone(doctorPhoneNo);

  if (
    normalizePhone(doctor.docPhoneNo) === normalizedInput ||
    normalizePhone(doctor.doctorPhoneNo) === normalizedInput ||
    normalizePhone(doctor.docPhone) === normalizedInput
  ) {
    console.log(`📋 Deactivating doctor at index ${index}: ${doctor.docName || doctor.doctorName}`);
    doctor.active = false;
    doctor.declinedAt = new Date(); // 🔥 ADD DECLINE TIMESTAMP
    doctor.declineReason = 'consent_declined'; // 🔥 ADD DECLINE REASON
    doctorFound = true;
  }
});

        
        if (doctorFound) {
          await mrUser.save();
          console.log(`✅ Doctor deactivated in MR ${mrPhoneNumber}'s records`);
        } else {
          console.log(`⚠️ Doctor with phone ${doctorPhoneNo} not found in MR's doctor list`);
        }
        
      } else {
        // Handle single doctor object
        if (mrUser.DoctorDetails.docPhoneNo === doctorPhoneNo || 
            mrUser.DoctorDetails.doctorPhoneNo === doctorPhoneNo ||
            mrUser.DoctorDetails.docPhone === doctorPhoneNo) {
          
          console.log(`📋 Deactivating single doctor: ${mrUser.DoctorDetails.docName || mrUser.DoctorDetails.doctorName}`);
          mrUser.DoctorDetails.active = false;
          mrUser.DoctorDetails.declinedAt = new Date();
          mrUser.DoctorDetails.declineReason = 'consent_declined';
          
          await mrUser.save();
          console.log(`✅ Single doctor deactivated in MR ${mrPhoneNumber}'s records`);
        }
      }
    } else {
      console.log(`⚠️ MR user or DoctorDetails not found for ${mrPhoneNumber}`);
    }

    // Send decline confirmation to doctor
    // Phase 4: silent decline. No message to the doctor, no text to the MR.
    // The Doctor Details flow below carries the "declined" notice in its own body.
    const scope = creds.tenant?.slug || creds.mode || 'demo';
    updateFlowState(mrPhoneNumber, 'DOCTOR_DETAILS', null, scope);
    await m_doctorDetails.sendDoctorDetailsFlow(
      mrPhoneNumber,
      mrUser?.MrName || "User",
      creds,
      `Dr. ${consentRecord.doctorName} declined consent.\nPlease fill details of another doctor to continue.`
    );

    console.log(`❌ Consent declined, doctor deactivated, and MR ${mrPhoneNumber} redirected to doctor details`);

  } catch (error) {
    console.error("❌ Error handling consent decline:", error);
    await m_waSend.sendWhatsAppMessage(
      messages,
      statuses,
      `❌ **Error**\n\nThere was an error processing your response. Please try again.`
    );
  }
};

const sendDoctorConsentRequest = async (doctorPhoneNo, doctorName, companyName, mrPhoneNumber, creds = {}) => {
  try {
      const { getModels } = require('../config/multidb');
    const isCompany = creds.mode === 'company';
    const { DoctorConsent } = getModels(creds.tenant || (isCompany ? 'company' : 'demo')); // ← correct DB
    //const formattedPhone = doctorPhoneNo.startsWith("91") ? doctorPhoneNo : `91${doctorPhoneNo}`;

        let cleanPhone = doctorPhoneNo.toString().replace(/\D/g, ''); // Remove non-digits
    
    // Take last 10 digits and add 91 prefix - this handles ALL cases
    const last10Digits = cleanPhone.slice(-10);
    const formattedPhone = `91${last10Digits}`;

    console.log(`📞 Checking existing consent for doctor: ${formattedPhone}`);

    // 🔥 CHECK IF DOCTOR HAS ACTIVE CONSENT RECORD
    const activeConsent = await DoctorConsent.findOne({
      phoneNumber: formattedPhone,
      mrPhoneNumber: mrPhoneNumber,
      isActive: true,
      consentStatus: 'approved'
    });

    if (activeConsent) {
      console.log(`✅ Doctor already has active consent - no need to ask again`);
      return {
        success: true,
        message: "Doctor already has active consent",
        consentId: activeConsent.uniqueConsentId,
        existing: true
      };
    }

    // 🔥 CHECK FOR PENDING CONSENT
    const pendingConsent = await DoctorConsent.findOne({
      phoneNumber: formattedPhone,
      mrPhoneNumber: mrPhoneNumber,
      consentStatus: 'pending'
    });

    if (pendingConsent) {
      console.log(`⏳ Consent already pending - resending template`);
      await sendConsentTemplate(doctorPhoneNo, doctorName, companyName, pendingConsent.uniqueConsentId, creds);

      return {
        success: true,
        message: "Consent already pending - template resent",
        consentId: pendingConsent.uniqueConsentId,
        existing: true
      };
    }

    // 🔥 IF NO ACTIVE/PENDING CONSENT - CREATE NEW RECORD
    console.log(`📝 Creating NEW consent record for doctor (keeping old records)`);

    const uniqueConsentId = crypto.randomBytes(16).toString('hex');
    const consentMessage = `I, Dr. ${doctorName}, give my consent to ${companyName} for conducting patient assessment tests and for receiving patient assessment reports and related communication through WhatsApp.
I understand that these reports are for clinical awareness only and not for diagnostic or treatment purposes.
This message confirms my consent to receive such communication and reports on my registered WhatsApp number.`;

    const newDoctorConsent = new DoctorConsent({
      phoneNumber: formattedPhone,
      doctorName: doctorName,
      companyName: companyName,
      consentMessage: consentMessage,
      mrPhoneNumber: mrPhoneNumber,
      consentStatus: 'pending',
      uniqueConsentId: uniqueConsentId,
      isActive: false // Will be activated when approved
    });

    await newDoctorConsent.save();
    console.log(`📝 NEW consent record created with ID: ${uniqueConsentId}`);

    // Send consent template
  await sendConsentTemplate(doctorPhoneNo, doctorName, companyName, uniqueConsentId, creds);


    return {
      success: true,
      message: "New consent request sent to doctor",
      consentId: uniqueConsentId,
      existing: false
    };

  } catch (error) {
    console.error("❌ Error in doctor consent request:", error);
    throw error;
  }
};

const sendConsentTemplate = async (doctorPhoneNo, doctorName, companyName, uniqueConsentId, creds = {}) => {
 
   const { getModels } = require('../config/multidb');
  const isCompany = creds.mode === 'company';
  const PHONE_ID = creds.PHONE_ID || process.env.PHONE_ID;
  const SYSTEMTOKEN = creds.SYSTEMTOKEN || process.env.SYSTEMTOKEN;
  const { Whatsapp } = getModels(creds.tenant || (isCompany ? 'company' : 'demo'));
  const formattedPhone = doctorPhoneNo.startsWith("91") ? doctorPhoneNo : `91${doctorPhoneNo}`;
  const templateName = isCompany ? "doctor_consent_aristo" : "doctor_consent";

  const templatePayload = {
    messaging_product: "whatsapp",
    to: formattedPhone,
    type: "template",
    template: {
      name: templateName,
      language: {
        code: "en_US"
      },
      components: [
        {
          type: "body",
          parameters: [
            {
              type: "text",
              text: doctorName
            },
            {
              type: "text",
              text: companyName
            }
          ]
        },
        {
          type: "button",
          sub_type: "quick_reply",
          index: "0",
          parameters: [
            {
              type: "payload",
              payload: `consent_approve_${uniqueConsentId}`
            }
          ]
        },
        {
          type: "button",
          sub_type: "quick_reply",
          index: "1",
          parameters: [
            {
              type: "payload",
              payload: `consent_decline_${uniqueConsentId}`
            }
          ]
        }
      ]
    }
  };

  const response = await axios.post(
    `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
    templatePayload,
    {
      headers: {
        Authorization: `Bearer ${SYSTEMTOKEN}`,
        "Content-Type": "application/json",
      },
    }
  );

  console.log(`✅ Doctor consent template sent to ${doctorPhoneNo}`);

  // 🔥 ADD THIS - Save template message to database
  const whatsappMessageId = response.data.messages[0].id;
  console.log(`📤 Template message sent - ID: ${whatsappMessageId}`);
  
  const newMessage = {
    timestamp: Math.floor(Date.now() / 1000).toString(),
    body: `Template: doctor_consent`,
    id: whatsappMessageId,
    userType: "Admin",
    statusId: whatsappMessageId,
    status: "sent",
    messageCategory: null,
    conversationOrigin: null,
    isBillable: null,
    conversationId: null,
    pricingModel: null,
    isFreeMessage: null,
    messageCharge: 0,
    pricingUpdated: false
  };


 //const formattedPhone = doctorPhoneNo.startsWith('91') ? doctorPhoneNo : `91${doctorPhoneNo}`;
	console.log("DOCTORRRRR PHONEEEE", formattedPhone);
  await Whatsapp.findOneAndUpdate(
    { From: formattedPhone },
    {
      $push: { Messages: newMessage, msgCount: newMessage },
      $set: { lastTimeStamp: newMessage.timestamp }
    },
    { upsert: true, new: true }
  );
  
  console.log(`💾 Template message saved to database`);

  return response.data;
};

Object.assign(module.exports, {
  sendAssessmentToMr,
  CONSENT_TEXT,
  generateWhatsAppConsentURL,
  generateDoctorConsentQR,
  processDoctorConsent,
  handleDoctorConsentApproval,
  handleDoctorConsentDecline,
  sendDoctorConsentRequest,
  sendConsentTemplate
});
