const express = require("express");
const multer = require("multer");

const fs = require("fs");
const path = require("path");

const upload = multer({ dest: "uploads/" });

const wazzupUploadImages = path.join(__dirname, "../s3_uploads");

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, wazzupUploadImages);
  },
  filename: (req, file, cb) => {
    cb(null, file.originalname); // keep exactly what frontend sent
  },
});
// const upload = multer();
const s3_uploads = multer({storage});


const {
  createAdmin,
  adminLogin,
  getAllUserData,
  GetAllUsersNo,
  getEachUserMessages,
  ReplyToMessages,
  webHooksToSendMessages,
  getAllWebhooks,
  ReplyParticularMessage,
  SendMediaToNumber,
  FailedMessages,
  TotalUnreadMessages,
  FetchAllTemplates,
  deleteTemplateByName,
  createTemplateWithImage,
  sendAnyTemplates,
  createTemplate,
  getTemplateDataFromMediaUrl,
  handleGetAllUserContacts,
  handleAddContactListByAdmin,
  handleUpdateUserDetails,
  handleCreateNewContact,
  handleDeleteParticularContactDetails,
  handleCreateCampaign,
  handleGetAllCreatedCampaign,
  handleAddGroupContactListByAdmin,
  handleGetContactDetailsUsingMobile,
  handleRetrySendingTemplates,
  handleGetSingleCampaignDetails,
  handleGetSingleCampaignDetailsByName,
  handleGetSingleTemplateDetails,
  handleGetAllContactsWithoutPagination,
  handleGetAllContactNumbers,
  handleAddFlows,
  handleDeleteParticularGroup,
  handleAddQuestions,
  handleGetQuizReports,
  GetRecentContacts,
  handleAddReplyMessagesClient,
  handleGetAllReplyMessges,
  handleCreateFraminghamRiskScore,
  getDistinctGroups,
  getAllUniqueDesignations,
  getAllUniqueCompanyNames,
  getAllUniqueCampaigns,
  addMr,
  createSignIn,
  createAscvdFlow,
  createCopdFlow,
  addDoctorDetails,
  createGerdFlow,
  createGerdFssgFlow,
  createOsdiFlow,
  createBfiFlow,
  createIronDefFlow,
  generateDemoVideoLink,
  serveDemoVideoPage,
  serveDemoVideo,
  generateDoctorConsentQR,
  uploadTemplateMediaToS3Uploads,
  papdemo,
  getWhatsAppAnalytics,
  getWhatsAppAnalyticsSummary,
  getDoctorDetailsCount,
  getAllWhatsAppPhoneNumbers,
  getAllPhoneNumbers,
  createLesioFlow,
  handleAddTagToContacts,
  handleGetAllUniqueTags,
  deleteSelectedContacts,
  getDistinctCampaignsWithStatus,
  getConsentByPhone,
  handleRetrySendingTemplatesByName
} = require("../Controllers/AdminController");
const router = express.Router();

router.post("/createAdmin", createAdmin);

router.post("/login-admin", adminLogin);

router.get("/allUserData/:adminId", getAllUserData);

router.get("/allUsersNo/:adminId", GetAllUsersNo);

router.patch("/userMessages/:adminId/:msgId", getEachUserMessages);

router.post("/replyToMessages/:adminId", ReplyToMessages);

router.post("/replyParticularMessage/:adminId", ReplyParticularMessage);

router.post("/webhook", webHooksToSendMessages);

router.get("/webhook", getAllWebhooks);

router.post("/sendMediaToNumber/:adminId",s3_uploads.single("file"),SendMediaToNumber);

router.get("/FaliedMessages/:adminId",FailedMessages);

router.get("/totalUnreadMessages/:adminId",TotalUnreadMessages);

router.get("/fetchAllTemplates/:adminId",FetchAllTemplates);

router.delete("/delete-template/:name/:id",deleteTemplateByName);

router.post("/create-utility-template",createTemplateWithImage);

router.post("/send-Template/:adminId",sendAnyTemplates);

router.post("/create-template/:adminId",createTemplate);

router.post("/upload-media", s3_uploads.single('file'), uploadTemplateMediaToS3Uploads);

router.get("/getTemplateData/:adminId/:mediaUrl", getTemplateDataFromMediaUrl);



//Get Contact List Present in Database 
router.get("/getAllUserContacts/:adminId",handleGetAllUserContacts);

//Get All Contact Details
router.get("/getAllUserContactsFull/:userId", handleGetAllContactsWithoutPagination);

//Get All Contact Numbers Only (fast path for Select All)
router.get("/getAllContactNumbers/:userId", handleGetAllContactNumbers);



//Upload Contact List Using Excel
router.post("/addContactListByAdmin/:adminId",upload.single("file"),handleAddContactListByAdmin);

//Update Contact List Data
router.patch("/updateUserDetails/:adminId/:userId",handleUpdateUserDetails);

//Create New Contact
router.post("/CreateNewContact/:adminId",handleCreateNewContact);

//Delete Any Contact Details
router.delete("/deleteParticularContactDetails/:adminId/:userId",handleDeleteParticularContactDetails);



//Campaign Routes 
router.post("/create-Campaign/:adminId",handleCreateCampaign);

//Get All Campaign 
router.get('/getAll-createdCampaign/:adminId',handleGetAllCreatedCampaign);


//Upload Group Contact List Using Excel
router.post("/addGroupContactListByAdmin/:adminId",upload.single("file"),handleAddGroupContactListByAdmin);


//Get Contact Details Using Mobile No
router.get("/getContactDetailsUsingMobile/:adminId/:mobileNo",handleGetContactDetailsUsingMobile);

//Retry Sending Message Again
router.post("/retrySendingTemplate/:adminId/:campaignId",handleRetrySendingTemplates);
router.post("/retrySendingTemplate/:adminId", handleRetrySendingTemplatesByName);
router.post("/addTagToContacts/:adminId", handleAddTagToContacts);
router.get("/getAllUniqueTags/:adminId", handleGetAllUniqueTags);
router.delete("/deleteSelectedContacts/:adminId", deleteSelectedContacts);
router.get("/getDistinctCampaignsWithStatus/:id", getDistinctCampaignsWithStatus);
router.get("/getConsentByPhone/:phoneNumber", getConsentByPhone);


//Get Single Campaign Details
router.get("/SigleCampaignDetails/:adminId",handleGetSingleCampaignDetailsByName);
router.get("/SigleCampaignDetails/:adminId/:campaignId",handleGetSingleCampaignDetails);


//Get Single Template From Whatsapp Official Api
router.get("/getSingleTemplateDetails/:adminId/:templateName",handleGetSingleTemplateDetails);

//Store Flow Details IN DB
router.post("/addFlows/:adminId",handleAddFlows);


//Delete Particular GroupName From Whatsapp
router.delete("/deleteParticularGroup/:adminId",handleDeleteParticularGroup);




//Add Question Route
router.post("/questionAdd/:adminId",handleAddQuestions);


//Get Quiz Reports
router.get("/getQuizReports/:adminId",handleGetQuizReports);



//Get Recent Contact Details
router.get("/getRecentContactDetails/:adminId",GetRecentContacts);

//Reply message to the Client Add
router.post("/addReplyMessagesClient/:adminId",handleAddReplyMessagesClient);

//Getting All Reply Messages 
router.get("/getAllReplyMessages/:adminId",handleGetAllReplyMessges);






//Whatsapp api Framingham
router.post("/framingham_riskScores", handleCreateFraminghamRiskScore);


//Get All Groups From Contacts
router.get("/getDistinctGroups", getDistinctGroups);


//Get Unique Company Names
router.get("/getAllUniqueCompanyNames/:id", getAllUniqueCompanyNames);


//Get Unique Company Designations
router.get("/getAllUniqueDesignations/:id", getAllUniqueDesignations);

router.get("/getDistinctCampaigns/:id", getAllUniqueCampaigns);

router.post("/add-mr", addMr);
//router.post("/create-sign-in",createSignIn );
router.post("/create-sign-in", (req, res, next) => {
  console.log("🚨 /create-sign-in ROUTE HIT at", new Date().toISOString());
  next();
}, createSignIn);

//Whatsapp api for Ascvd-flow
router.post("/ascvdFlow", createAscvdFlow);

//Whatsapp api for COPD-Flow
router.post("/copdFlow", createCopdFlow);

router.post("/gerdFlow", createGerdFlow);

router.post("/gerdFssgFlow", createGerdFssgFlow);

//Add Doctor in Mrs
router.post("/add-doc-details",addDoctorDetails);

router.post("/osdiFlow", createOsdiFlow);
router.post("/bfiFlow",createBfiFlow)
router.post("/ironFlow",createIronDefFlow)



router.post("/generate-demo-link", generateDemoVideoLink);
router.get("/demo/:token/stream", serveDemoVideo);
router.get("/demo/:token", serveDemoVideoPage);

router.get('/wazzuppap/doctorconsent', generateDoctorConsentQR);





router.get("/papdemo", papdemo);

//Preeti - Admin Dasboard & campaigns
//Get WhatsApp Analytics
router.get("/whatsapp-analytics/:adminId", getWhatsAppAnalytics);

//Get WhatsApp Analytics Summary (Aggregated with filters and phone number filtering)
router.get("/whatsapp-analytics-summary/:adminId", getWhatsAppAnalyticsSummary);

//Get Doctor Details Count (with same filters as WhatsApp analytics)
router.get("/doctor-details-count/:adminId", getDoctorDetailsCount);

//Get All MR Phone Numbers (for filtering analytics)
router.get("/whatsapp-phone-numbers/:adminId", getAllWhatsAppPhoneNumbers);

//Get All Phone Numbers from MrModel
router.get("/getAllPhoneNumbers", getAllPhoneNumbers);


//======================doctor dashboard ===================



//=================lesiometer=================
router.post("/lesioFlow", createLesioFlow);


module.exports = router;
