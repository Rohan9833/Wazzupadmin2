// marketing/campaigns — split from AdminController (phase 2, no behaviour change)
const AdminModel = require("../Models/AdminModel");
const Whatsapp = require("../Models/whatsappDataModel");
const TemplateModel = require("../Models/TemplateModel");
const MrModel = require("../Models/MrModel");
const socket = require("../WebSocket");
const fs = require("fs");
const path = require("path");
const systemToken = process.env.SYSTEMTOKEN;
const WABA_ID = process.env.WABA_ID;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const CampaignModel = require("../Models/CampaignModel");
const m_templates = require("../marketing/templates");

const handleCreateCampaign = async (req, res) => {
  try {
    const { adminId } = req.params;
    const {
      CampainName,
      TemplateName,
      // ScheduledDate,
      // ScheduledTime,
      ContactNo,
    } = req.body;
    const AdminExists = await AdminModel.findById(adminId);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    if (
      !CampainName ||
      !TemplateName ||
      // !ScheduledDate ||
      // !ScheduledTime ||
      !Array.isArray(ContactNo) ||
      ContactNo.length === 0
    ) {
      return res.status(404).json({
        success: false,
        message: "Fill All Details",
      });
    }
    const contactArray = Array.isArray(ContactNo)
      ? ContactNo.map((phone) =>
          phone.trim().startsWith("91") ? phone.trim() : `91${phone.trim()}`
        )
      : String(ContactNo)
          .split(",")
          .map((phone) => phone.trim())
          .filter((phone) => phone)
          .map((phone) => (phone.startsWith("91") ? phone : `91${phone}`));

    const checkCampaignPresent = await CampaignModel.find({
      CampainName: CampainName,
    });
    if (checkCampaignPresent.length > 0) {
      return res.status(404).json({
        success: false,
        message: "Campaign With This Name Already Exists",
      });
    }
    const createCampaign = await CampaignModel.create({
      CampainName: CampainName,
      TemplateName: TemplateName,
      // ScheduledDate: ScheduledDate,
      // ScheduledTime: ScheduledTime,
      ContactNo: contactArray,
      MessageFrom: "919820770814",
    });
    await createCampaign.save();
    checkCampaigns(CampainName);
    /*
    if(contactArray.length >= 1){
        await manageScaling(contactArray.length);
    }
    else{
      checkCampaigns(CampainName);
    }
*/
    return res.status(200).json({
      success: true,
      message: "Campaign Created Success",
    });
  } catch (error) {
    console.error(error);
    const err = error.message;
    res.status(500).json({
      error: err,
      err,
    });
  }
};

const handleGetAllCreatedCampaign = async (req, res) => {
  try {
    const { adminId } = req.params;

    const AdminExists = await AdminModel.findById(adminId).lean();
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    const campaigns = await CampaignModel.aggregate([
      {
        $project: {
          CampainName: 1,
          TemplateName: 1,
          MessageFrom: 1,
          createdAt: 1,
          CampainCompleted: 1,

          totalContacts: { $size: { $ifNull: ["$ContactNo", []] } },

          sentOnlyCount: {
            $size: {
              $filter: {
                input: "$CampaignDetails",
                as: "cd",
                cond: { $eq: ["$$cd.status", "sent"] },
              },
            },
          },
          deliveredOnlyCount: {
            $size: {
              $filter: {
                input: "$CampaignDetails",
                as: "cd",
                cond: { $eq: ["$$cd.status", "delivered"] },
              },
            },
          },
          readCount: {
            $size: {
              $filter: {
                input: "$CampaignDetails",
                as: "cd",
                cond: { $eq: ["$$cd.status", "read"] },
              },
            },
          },
          failed: {
            $size: {
              $filter: {
                input: "$CampaignDetails",
                as: "cd",
                cond: { $eq: ["$$cd.status", "failed"] },
              },
            },
          },
          replied: {
            $size: {
              $filter: {
                input: "$CampaignDetails",
                as: "cd",
                cond: { $eq: ["$$cd.status", "replied"] },
              },
            },
          },
        },
      },
      {
        $addFields: {
          Sent: {
            $add: [
              "$sentOnlyCount",
              { $add: ["$deliveredOnlyCount", "$readCount"] },
            ],
          },
          Delivered: { $add: ["$deliveredOnlyCount", "$readCount"] },
          Read: "$readCount",
        },
      },
      {
        $project: {
          CampainName: 1,
          TemplateName: 1,
          MessageFrom: 1,
          createdAt: 1,
          CampainCompleted: 1,
          totalContacts: 1,
          Sent: 1,
          Delivered: 1,
          Read: 1,
          Failed: "$failed",
          Replied: "$replied",
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      message: "Fetch All Campaign Details with counts",
      data: campaigns,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

const handleRetrySendingTemplates = async (req, res) => {
  try {
    const { adminId, campaignId } = req.params;
    const { FailedContactNo } = req.body;
    const AdminExists = await AdminModel.findById(adminId);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    const findCampaign = await CampaignModel.findById(campaignId);
    if (!findCampaign) {
      return res.status(404).json({
        success: false,
        message: "Campaign Not Found",
      });
    }
    findCampaign.RetryContacts.push(...FailedContactNo);
    findCampaign.save();
    if (
      !Array.isArray(FailedContactNo) ||
      FailedContactNo.length < 0 ||
      FailedContactNo.length === 0
    ) {
      return res.status(404).json({
        success: false,
        message: "Failed Contacts Not Found",
      });
    }
    retrySendingCampaigns(findCampaign?.CampainName, FailedContactNo);
    /*
      if(FailedContactNo.length >= 1){
      return res.status(200).json({
      success: true,
      message: "Retry Sending Message Success",
    });
    }
    else{
      retrySendingCampaigns(findCampaign?.CampainName, FailedContactNo);
    }
*/
    return res.status(200).json({
      success: true,
      message: "Retry Sending Message Success",
    });
  } catch (error) {
    console.error(error);
    const err = error.message;
    res.status(500).json({
      error: err,
      err,
    });
  }
};

// Ported from wazzup2 AdminController handleGetSingleCampaignDetails
// (demo-only). The frontend calls /SigleCampaignDetails/:adminId with
// ?campaignName=&templateName= — febutaz only had the
// /:adminId/:campaignId variant, so the campaign tab 404'd.
const handleGetSingleCampaignDetailsByName = async (req, res) => {
  try {
    const { adminId } = req.params;
    const { campaignName, templateName } = req.query;

    const adminExists = await AdminModel.findById(adminId).lean();
    if (!adminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    const whatsappEntries = await Whatsapp.aggregate([
      {
        $match: {
          "CampaignDetails.campaignName": campaignName,
          "CampaignDetails.Templatename": templateName,
        },
      },
      {
        $project: {
          From: 1,
          Name: 1,
          profile: 1,
          tags: 1,
          CompanyName: 1,
          Designation: 1,
          PersonalEmail: 1,
          CompanyEmail: 1,
          createdAt: 1,
          updatedAt: 1,
          CampaignDetails: {
            $filter: {
              input: "$CampaignDetails",
              as: "c",
              cond: {
                $and: [
                  { $eq: ["$$c.campaignName", campaignName] },
                  { $eq: ["$$c.Templatename", templateName] },
                ],
              },
            },
          },
        },
      },
    ]);

    if (!whatsappEntries.length) {
      return res.status(404).json({
        success: false,
        message: "Campaign Not Found",
      });
    }

    const phoneNumbers = whatsappEntries
      .map((doc) => doc.From?.replace(/^91/, ""))
      .filter(Boolean);

    const mrList = await MrModel.find(
      { PhoneNo: { $in: phoneNumbers } },
      { PhoneNo: 1, MrId: 1, MrName: 1, HQ: 1, Region: 1 }
    ).lean();

    const mrMap = new Map();
    mrList.forEach((mr) => {
      mrMap.set(mr.PhoneNo, mr);
    });

    const firstWhatsapp = whatsappEntries[0];

    const findCampaign = {
      CampainName: campaignName,
      TemplateName: templateName,
      createdAt: firstWhatsapp.createdAt,
      updatedAt: firstWhatsapp.updatedAt,
      CampaignDetails: [],
    };

    for (const contact of whatsappEntries) {
      const campaignDetail = contact.CampaignDetails[0];
      if (!campaignDetail) continue;
      const mr = mrMap.get(contact.From.replace(/^91/, ""));
      findCampaign.CampaignDetails.push({
        ...campaignDetail,
        ContactNo: contact.From,
        From: contact.From,
        Name: contact.Name || "",
        profile: contact.profile || "",
        tags: contact.tags || [],
        CompanyName: contact.CompanyName || "",
        Designation: contact.Designation || "",
        PersonalEmail: contact.PersonalEmail || "",
        CompanyEmail: contact.CompanyEmail || "",
        MrId: mr?.MrId || "",
        MrName: mr?.MrName || "",
        HQ: mr?.HQ || "",
        Region: mr?.Region || "",
        createdAt: contact.createdAt || null,
        updatedAt: contact.updatedAt || null,
        Replayed: campaignDetail.Replayed || false,
      });
    }

    return res.status(200).json(findCampaign);
  } catch (error) {
    console.error("handleGetSingleCampaignDetailsByName Error:", error);
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

const handleGetSingleCampaignDetails = async (req, res) => {
  try {
    const { adminId, campaignId } = req.params;

    const AdminExists = await AdminModel.findById(adminId);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    let findCampaign = await CampaignModel.findById(campaignId);
    if (!findCampaign) {
      return res.status(404).json({
        success: false,
        message: "Campaign Not Found",
      });
    }

    const templateName = findCampaign?.TemplateName;
    const templateExists = await TemplateModel.findOne({
      TemplateName: templateName,
    });

    const mediaUrl = templateExists?.MediaUrl;
    const campaignDate = Math.floor(
      new Date(findCampaign?.createdAt).getTime() / 1000
    ); // to epoch seconds

    if (!templateExists) {
      const templateResponse = await axios.get(
        `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
        {
          headers: {
            Authorization: `Bearer ${systemToken}`,
          },
          params: {
            name: `${templateName}`,
          },
        }
      );
      const bodyText = templateResponse?.data?.data[0]?.components[1]?.text;
      const updatedCampaignDetails = await Promise.all(
        (findCampaign.CampaignDetails || []).map(async (detail) => {
          const detailObj = detail.toObject(); // Convert to plain JS object
          const contact = detailObj.ContactNo;

          const whatsappEntry = await Whatsapp.findOne({ From: contact });

          if (whatsappEntry && Array.isArray(whatsappEntry.Messages)) {
            const messageArray = whatsappEntry.Messages;

            const mediaMsgIndex = messageArray.findIndex(
              (msg) =>
                msg.body === bodyText && Number(msg.timestamp) >= campaignDate
            );

            if (
              mediaMsgIndex !== -1 &&
              mediaMsgIndex < messageArray.length - 1
            ) {
              const hasAdminReply = messageArray
                .slice(mediaMsgIndex + 1)
                .some((msg) => msg.userType === "User");

              detailObj.Replayed = hasAdminReply;
              return detailObj;
            }
          }

          detailObj.Replayed = false;
          return detailObj;
        })
      );
      findCampaign = findCampaign.toObject();
      findCampaign.CampaignDetails = updatedCampaignDetails;

      return res.status(200).json(findCampaign);
    }

    const updatedCampaignDetails = await Promise.all(
      (findCampaign.CampaignDetails || []).map(async (detail) => {
        const detailObj = detail.toObject(); // Convert to plain JS object
        const contact = detailObj.ContactNo;

        const whatsappEntry = await Whatsapp.findOne({ From: contact });

        if (whatsappEntry && Array.isArray(whatsappEntry.Messages)) {
          const messageArray = whatsappEntry.Messages;

          const mediaMsgIndex = messageArray.findIndex(
            (msg) =>
              msg.body === mediaUrl && Number(msg.timestamp) >= campaignDate
          );

          if (mediaMsgIndex !== -1 && mediaMsgIndex < messageArray.length - 1) {
            const hasAdminReply = messageArray
              .slice(mediaMsgIndex + 1)
              .some((msg) => msg.userType === "User");

            detailObj.Replayed = hasAdminReply;
            return detailObj;
          }
        }

        detailObj.Replayed = false;
        return detailObj;
      })
    );
    findCampaign = findCampaign.toObject();
    findCampaign.CampaignDetails = updatedCampaignDetails;

    return res.status(200).json(findCampaign);
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      error: error.message,
    });
  }
};

async function checkCampaigns(CampainName) {
  try {
    const io = socket.getIo();
    const now = new Date();
    const processedContacts = new Set();

    // Conservative settings for limited resources
    const BATCH_SIZE = 50; // Smaller batches for 1 CPU
    const DELAY_BETWEEN_BATCHES = 2000; // 2 seconds between batches
    const DELAY_BETWEEN_MESSAGES = 200; // 200ms between individual messages
    const MAX_CONCURRENT_DB = 3; // Limit concurrent DB operations

    const campaigns = await CampaignModel.find({
      $or: [{ status: { $exists: false } }, { status: true }],
    }).lean();

    for (const campaign of campaigns) {
      console.log(`Triggering campaign: ${campaign.CampainName}`);

      // Update campaign status
      await CampaignModel.updateOne(
        { _id: campaign._id },
        { $set: { status: false } }
      );

      // Get template details once per campaign
      const templateDetails = await getTemplateDetailsOptimized(
        campaign.TemplateName
      );
      if (!templateDetails) {
        console.error(`Template not found: ${campaign.TemplateName}`);
        continue;
      }

      const languageCode = templateDetails?.language?.code || "en_US";
      const uniqueContacts = [...new Set(campaign.ContactNo)];

      // Pre-process media once per campaign
      const mediaInfo = await prepareMediaOptimized(campaign, templateDetails);

      // Process contacts in small batches
      const contactBatches = chunkArray(uniqueContacts, BATCH_SIZE);
      let totalProcessed = 0;

      for (let i = 0; i < contactBatches.length; i++) {
        const batch = contactBatches[i];
        console.log(
          `Processing batch ${i + 1}/${contactBatches.length} (${
            batch.length
          } contacts)`
        );

        // Process batch with limited concurrency
        await processBatchSequentially(
          batch,
          campaign,
          templateDetails,
          languageCode,
          mediaInfo,
          io
        );

        totalProcessed += batch.length;
        console.log(
          `Progress: ${totalProcessed}/${uniqueContacts.length} contacts processed`
        );

        // Longer delay between batches for server recovery
        if (i < contactBatches.length - 1) {
          await delay(DELAY_BETWEEN_BATCHES);

          // Force garbage collection hint (if available)
          if (global.gc) {
            global.gc();
          }
        }
      }

      // Update campaign completion
      await CampaignModel.findOneAndUpdate(
        { CampainName: campaign.CampainName },
        { CampainCompleted: new Date() }
      );

      console.log(`Campaign ${campaign.CampainName} completed successfully`);
    }
  } catch (error) {
    console.error("Error checking campaigns:", error);
  }
}

async function processBatchSequentially(
  batch,
  campaign,
  templateDetails,
  languageCode,
  mediaInfo,
  io
) {
  for (const contact of batch) {
    try {
      await processSingleContactOptimized(
        contact,
        campaign,
        templateDetails,
        languageCode,
        mediaInfo,
        io
      );
      // Small delay between messages to prevent overwhelming
      await delay(200);
    } catch (error) {
      console.error(`Error processing contact ${contact}:`, error.message);
    }
  }
}

const templateCache = new Map();

const MAX_CACHE_SIZE = 20;

async function getTemplateDetailsOptimized(templateName) {
  if (templateCache.has(templateName)) {
    return templateCache.get(templateName);
  }

  try {
    const templateResponse = await axios.get(
      `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
      {
        headers: { Authorization: `Bearer ${systemToken}` },
        params: { name: templateName },
        timeout: 10000,
      }
    );

    const templateDetails = templateResponse.data.data.find(
      (t) => t.name === templateName
    );

    if (templateDetails) {
      // Limit cache size to prevent memory issues
      if (templateCache.size >= MAX_CACHE_SIZE) {
        const firstKey = templateCache.keys().next().value;
        templateCache.delete(firstKey);
      }
      templateCache.set(templateName, templateDetails);
    }

    return templateDetails;
  } catch (error) {
    console.error(`Error fetching template ${templateName}:`, error.message);
    return null;
  }
}

async function prepareMediaOptimized(campaign, templateDetails) {
  const templateComp = templateDetails?.components?.[0];
  let mediaId = null;
  let imgKey = null;
  let tempName = null;

  if (templateComp?.type === "HEADER" && templateComp?.format) {
    const format = templateComp.format;

    if (["IMAGE", "VIDEO", "DOCUMENT"].includes(format)) {
      try {
        const response = await TemplateModel.findOne({
          TemplateName: campaign.TemplateName,
        }).lean(); // Use lean() for memory efficiency

        if (response) {
          imgKey = response.MediaUrl;
          const localPath = path.join(__dirname, "../s3_uploads", imgKey);
          const mimeTypes = {
            IMAGE: "image/jpeg",
            VIDEO: "video/mp4",
            DOCUMENT: "application/pdf",
          };
          tempName = `${response.TemplateName}_temp`;
          if (fs.existsSync(localPath)) {
            console.log(`Using existing file: ${imgKey}`);
            mediaId = await m_templates.uploadMediaWithVerification1(
              localPath,
              mimeTypes[format]
            );
          } else {
            console.log(`Downloading file: ${imgKey}`);
            const mediaUrl = `${"https://febutazchampions.digilateral.com"}/s3_uploads/${imgKey}`;
            const downloadedPath = await m_templates.downloadMediaToLocal1(
              mediaUrl,
              format.toLowerCase(),
              imgKey
            );
            mediaId = await m_templates.uploadMediaWithVerification1(
              downloadedPath,
              mimeTypes[format]
            );
          }
        }
      } catch (error) {
        console.error(`Error preparing media:`, error.message);
        tempName = `${campaign.TemplateName}_temp`;
      }
    } else {
      tempName = `${campaign.TemplateName}_temp`;
    }
  } else {
    tempName = `${campaign.TemplateName}_temp`;
  }

  return { mediaId, imgKey, tempName, format: templateComp?.format };
}

async function processSingleContactOptimized(
  contact,
  campaign,
  templateDetails,
  languageCode,
  mediaInfo,
  io
) {
  const { mediaId, imgKey, tempName, format } = mediaInfo;

  // Build minimal payload
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: contact,
    type: "template",
    template: {
      name: campaign.TemplateName,
      language: { code: languageCode },
      components: [],
    },
  };

  // Add header component if media exists
  if (mediaId && format) {
    const headerComponent = { type: "header", parameters: [] };

    switch (format) {
      case "IMAGE":
        headerComponent.parameters.push({
          type: "image",
          image: { id: mediaId },
        });
        break;
      case "VIDEO":
        headerComponent.parameters.push({
          type: "video",
          video: { id: mediaId },
        });
        break;
      case "DOCUMENT":
        headerComponent.parameters.push({
          type: "document",
          document: { id: mediaId, filename: "document.pdf" },
        });
        break;
    }
    payload.template.components.push(headerComponent);
  }

  let statusId = null;
  let messageStatus = "sent";
  let failureReason = null;

  try {
    // Send WhatsApp message with conservative timeout
    const response = await axios.post(
      `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      payload,
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
        timeout: 15000,
      }
    );

    statusId = response?.data?.messages[0]?.id;
    console.log(`✓ Message sent to ${contact}`);
  } catch (error) {
    console.log(`✗ Failed to send message to ${contact}: ${error.message}`);
    messageStatus = "failed";
    failureReason = "API Error";
  }

  // Update records sequentially to avoid DB overload
  try {
    await updateWhatsappRecordOptimized(
      contact,
      campaign,
      statusId,
      messageStatus,
      failureReason,
      io
    );
    await updateCampaignRecordOptimized(
      campaign,
      contact,
      statusId,
      messageStatus,
      failureReason
    );

    if (messageStatus === "sent") {
      await createMessageRecordOptimized(
        contact,
        campaign,
        imgKey,
        tempName,
        templateDetails,
        statusId,
        io
      );
    }
  } catch (dbError) {
    console.error(`Database error for ${contact}:`, dbError.message);
  }
}

async function updateWhatsappRecordOptimized(
  contact,
  campaign,
  statusId,
  messageStatus,
  failureReason,
  io
) {
  const normalizedContact = String(contact).startsWith("91")
    ? contact
    : `91${contact}`;

  const campaignDetail = {
    campaignName: campaign.CampainName,
    Templatename: campaign.TemplateName,
    timestamp: Math.floor(Date.now() / 1000).toString(),
    statusId: statusId,
  };

  if (messageStatus === "failed") {
    campaignDetail.status = "failed";
    campaignDetail.FailureReason = failureReason;
    campaignDetail.FailureCount = 1;
  }

  // Use findOneAndUpdate for atomic operation
  const updatedDoc = await Whatsapp.findOneAndUpdate(
    { From: normalizedContact },
    {
      $push: { CampaignDetails: campaignDetail },
      $set: { lastTimeStamp: Math.floor(Date.now() / 1000).toString() },
    },
    { new: true, upsert: false }
  );

  if (updatedDoc) {
    io.emit("UpdateMsg", updatedDoc);
    io.emit("StatusChange", updatedDoc);
  }
}

async function updateCampaignRecordOptimized(
  campaign,
  contact,
  statusId,
  messageStatus,
  failureReason
) {
  const campaignDetail = {
    ContactNo: contact,
    timestamp: Math.floor(Date.now() / 1000).toString(),
    statusId: statusId,
  };

  if (messageStatus === "failed") {
    campaignDetail.status = "failed";
    campaignDetail.FailureReason = failureReason;
    campaignDetail.FailureCount = 1;
  }

  await CampaignModel.findOneAndUpdate(
    { CampainName: campaign.CampainName },
    { $push: { CampaignDetails: campaignDetail } }
  );
}

async function createMessageRecordOptimized(
  contact,
  campaign,
  imgKey,
  tempName,
  templateDetails,
  statusId,
  io
) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const messageId = `local_${Date.now()}_${Math.random()
    .toString(36)
    .substr(2, 9)}`;
  console.log("tempName", tempName);
  console.log("imgKey", imgKey);
  let messageBody = tempName || imgKey || "";

  // Optimize message body creation
  if (!messageBody) {
    const bodyComponent = templateDetails.components.find(
      (comp) => comp.type === "BODY"
    );
    if (bodyComponent?.text) {
      messageBody = bodyComponent.text.replace(/\{\{\d+\}\}/g, ""); // Simple placeholder removal
    }
  }

  const newMessage = {
    timestamp: timestamp,
    body: messageBody,
    id: messageId,
    userType: "Admin",
    statusId: statusId,
  };

  const normalizedContact = String(contact).startsWith("91")
    ? contact
    : `91${contact}`;

  const updatedDoc = await Whatsapp.findOneAndUpdate(
    { From: normalizedContact },
    {
      $push: {
        Messages: newMessage,
        msgCount: newMessage,
      },
      $set: { lastTimeStamp: timestamp },
    },
    { new: true }
  );

  if (updatedDoc) {
    io.emit("UpdateMsg", updatedDoc);
    io.emit("StatusChange", updatedDoc);
    io.emit("CampaignUpdated", updatedDoc);
  }
}

async function retrySendingCampaigns(CampainName, FailedContactNo) {
  try {
    const io = socket.getIo();
    const processedContacts = new Set();
    let totalProcessed = 0;
    let totalSuccessful = 0;
    let totalFailed = 0;

    // Conservative settings for AWS 1 CPU, 2GB RAM
    const BATCH_SIZE = 50; // Small batches for retry
    const DELAY_BETWEEN_BATCHES = 20; // 2 seconds between batches

    const campaigns = await CampaignModel.find({
      CampainName: CampainName,
      CampaignDetails: {
        $elemMatch: { status: "failed" },
      },
    }).lean();

    if (campaigns.length === 0) {
      console.log(`No failed campaigns found for: ${CampainName}`);
      return { success: false, message: "No failed campaigns found" };
    }

    for (const campaign of campaigns) {
      console.log(
        `Retrying failed messages for campaign: ${campaign.CampainName}`
      );

      // Get template details once per campaign (with caching)
      const templateDetails = await getTemplateDetailsWithCache(
        campaign.TemplateName
      );
      if (!templateDetails) {
        console.error(`Template not found: ${campaign.TemplateName}`);
        continue;
      }

      const languageCode = templateDetails?.language?.code || "en_US";
      const uniqueContacts = [...new Set(FailedContactNo)];

      console.log(`Retrying ${uniqueContacts.length} failed contacts`);

      // Pre-process media once per campaign
      const mediaInfo = await prepareRetryMediaOptimized(
        campaign,
        templateDetails
      );

      // Process failed contacts in small batches
      const contactBatches = chunkArray(uniqueContacts, BATCH_SIZE);
      let totalProcessed = 0;

      for (let i = 0; i < contactBatches.length; i++) {
        const batch = contactBatches[i];
        console.log(
          `Processing retry batch ${i + 1}/${contactBatches.length} (${
            batch.length
          } contacts)`
        );

        // Process batch sequentially for better resource management
        const batchResults = await processRetryBatchSequentially(
          batch,
          campaign,
          templateDetails,
          languageCode,
          mediaInfo,
          processedContacts,
          io
        );

        totalProcessed += batch.length;
        totalSuccessful += batchResults.successful;
        totalFailed += batchResults.failed;

        console.log(
          `Retry batch ${i + 1} completed: ${
            batchResults.successful
          } successful, ${batchResults.failed} failed`
        );
        console.log(
          `Overall progress: ${totalProcessed}/${uniqueContacts.length} contacts processed`
        );

        // Delay between batches
        if (i < contactBatches.length - 1) {
          await delay(DELAY_BETWEEN_BATCHES);

          // Optional memory cleanup
          if (global.gc) {
            global.gc();
          }
        }
      }

      // Update campaign completion time
      await CampaignModel.findOneAndUpdate(
        { CampainName: campaign.CampainName },
        {
          CampainCompleted: new Date(),
          RetryCompleted: new Date(),
          RetryStats: {
            totalRetried: totalProcessed,
            successful: totalSuccessful,
            failed: totalFailed,
          },
        }
      );

      console.log(
        `Retry campaign ${campaign.CampainName} completed: ${totalSuccessful}/${totalProcessed} successful`
      );
      await CampaignModel.findOneAndUpdate(
        { CampainName: campaign.CampainName },
        { $set: { RetryContacts: [] } }
      );
    }

    return {
      success: true,
      message: "Retry campaign completed",
      stats: { totalProcessed, totalSuccessful, totalFailed },
    };
  } catch (error) {
    console.error("Error in retry campaigns:", error);
    return { success: false, message: "Error processing retry campaign" };
  }
}

async function processRetryBatchSequentially(
  batch,
  campaign,
  templateDetails,
  languageCode,
  mediaInfo,
  processedContacts,
  io
) {
  let successful = 0;
  let failed = 0;

  for (const contact of batch) {
    if (processedContacts.has(contact)) {
      continue;
    }
    processedContacts.add(contact);

    try {
      const result = await processRetryContactOptimized(
        contact,
        campaign,
        templateDetails,
        languageCode,
        mediaInfo,
        io
      );

      if (result.success) {
        successful++;
        console.log(`✓ Retry successful for ${contact}`);
      } else {
        failed++;
        console.log(`✗ Retry failed for ${contact}`);
      }

      // Small delay between individual messages
      await delay(300);
    } catch (error) {
      failed++;
      console.error(`Error processing retry for ${contact}:`, error.message);
    }
  }

  return { successful, failed };
}

async function processRetryContactOptimized(
  contact,
  campaign,
  templateDetails,
  languageCode,
  mediaInfo,
  io
) {
  const { mediaId, imgKey, tempName, format } = mediaInfo;

  // Build payload
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: contact,
    type: "template",
    template: {
      name: campaign.TemplateName,
      language: { code: languageCode },
      components: [],
    },
  };

  // Add header component if media exists
  if (mediaId && format) {
    const headerComponent = { type: "header", parameters: [] };

    switch (format) {
      case "IMAGE":
        headerComponent.parameters.push({
          type: "image",
          image: { id: mediaId },
        });
        break;
      case "VIDEO":
        headerComponent.parameters.push({
          type: "video",
          video: { id: mediaId },
        });
        break;
      case "DOCUMENT":
        headerComponent.parameters.push({
          type: "document",
          document: {
            id: mediaId,
            filename: "document.pdf",
          },
        });
        break;
    }
    payload.template.components.push(headerComponent);
  }

  // Add body components with variables
  const bodyComponent = templateDetails.components.find(
    (comp) => comp.type === "BODY"
  );
  if (bodyComponent) {
    const variableMatches = bodyComponent.text.match(/\{\{\d+\}\}/g) || [];
    const paramCount = variableMatches.length;
    const variableValues = bodyComponent.example?.body_text?.[0] || [];

    if (paramCount > 0 && variableValues.length >= paramCount) {
      const bodyParams = {
        type: "body",
        parameters: [],
      };

      for (let i = 0; i < paramCount; i++) {
        bodyParams.parameters.push({
          type: "text",
          text: variableValues[i],
        });
      }

      payload.template.components.push(bodyParams);
    }
  }

  // Add button components
  const buttonComponents = templateDetails.components.filter(
    (comp) => comp.type === "BUTTONS"
  );
  if (buttonComponents.length > 0) {
    let currentIndex = 0;
    for (const buttonComp of buttonComponents) {
      for (const button of buttonComp.buttons) {
        const subType = button.type.toLowerCase();
        let parameter = null;

        if (subType === "url") {
          if (button.url && button.url.includes("{{")) {
            const urlExample = button.example?.[0] || "";
            parameter = { type: "text", text: urlExample };
          } else {
            // 🚫 static URL button → don't push at all
            continue;
          }
        } else if (subType === "copy_code") {
          if (button.example?.[0]) {
            parameter = { type: "text", text: button.example[0] };
          } else {
            continue;
          }
        } else {
          // 🚫 skip quick_reply & phone_number → no parameters allowed
          continue;
        }

        // ✅ Only push if parameter is set
        if (parameter) {
          payload.template.components.push({
            type: "button",
            sub_type: subType,
            index: currentIndex.toString(),
            parameters: [parameter],
          });
          currentIndex += 1;
        }
      }
    }
  }

  let statusId = null;
  let messageStatus = "sent";
  let failureReason = null;

  try {
    // Send WhatsApp message with retry logic
    const response = await sendMessageWithRetry(payload, contact, 2);
    statusId = response?.data?.messages[0]?.id;
  } catch (error) {
    console.log("Error Which", error);
    console.log(`Failed to retry message for ${contact}: ${error.message}`);
    messageStatus = "failed";
    failureReason = "Retry failed - API Error";
  }

  // Update database records for retry
  try {
    await updateRetryRecordsOptimized(
      contact,
      campaign,
      statusId,
      messageStatus,
      failureReason,
      io
    );
    await createRetryMessageRecord(
      contact,
      campaign,
      imgKey,
      tempName,
      templateDetails,
      statusId,
      io
    );

    return { success: messageStatus === "sent" };
  } catch (dbError) {
    console.error(`Database error for retry ${contact}:`, dbError.message);
    return { success: false };
  }
}

async function sendMessageWithRetry(payload, contact, maxRetries = 2) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await axios.post(
        `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${systemToken}`,
            "Content-Type": "application/json",
          },
          timeout: 15000,
        }
      );
      return response;
    } catch (error) {
      console.log(
        `Retry attempt ${attempt}/${maxRetries} failed for ${contact}`
      );

      if (attempt === maxRetries) {
        throw error;
      }

      // Exponential backoff: 1s, 2s, 4s
      await delay(1000 * Math.pow(2, attempt - 1));
    }
  }
}

async function updateRetryRecordsOptimized(
  contact,
  campaign,
  statusId,
  messageStatus,
  failureReason,
  io
) {
  const contactNumber = String(contact).startsWith("91")
    ? contact
    : `91${contact}`;
  const timestamp = Math.floor(Date.now() / 1000).toString();

  // Update WhatsApp record
  const updateFields = {
    "CampaignDetails.$.statusId": statusId,
    lastTimeStamp: timestamp,
  };

  if (messageStatus === "failed") {
    updateFields["CampaignDetails.$.status"] = "failed";
    updateFields["CampaignDetails.$.FailureReason"] = failureReason;
    updateFields["$inc"] = { "CampaignDetails.$.FailureCount": 1 };
  } else {
    // Reset failure status on successful retry
    updateFields["CampaignDetails.$.status"] = "sent";
    updateFields["$unset"] = { "CampaignDetails.$.FailureReason": "" };
  }

  const updatedWhatsappDoc = await Whatsapp.findOneAndUpdate(
    {
      From: contactNumber,
      "CampaignDetails.campaignName": campaign.CampainName,
    },
    messageStatus === "failed"
      ? {
          $set: {
            "CampaignDetails.$.statusId": statusId,
            "CampaignDetails.$.status": "failed",
            "CampaignDetails.$.FailureReason": failureReason,
            lastTimeStamp: timestamp,
          },
          $inc: { "CampaignDetails.$.FailureCount": 1 },
        }
      : {
          $set: {
            "CampaignDetails.$.statusId": statusId,
            "CampaignDetails.$.status": "sent",
            lastTimeStamp: timestamp,
          },
          $unset: { "CampaignDetails.$.FailureReason": "" },
        },
    { new: true }
  );

  if (updatedWhatsappDoc) {
    io.emit("UpdateMsg", updatedWhatsappDoc);
    io.emit("StatusChange", updatedWhatsappDoc);
  }

  // Update Campaign record
  const campaignUpdate = {
    timestamp: timestamp,
    statusId: statusId,
  };

  if (messageStatus === "failed") {
    campaignUpdate.status = "failed";
    campaignUpdate.FailureReason = failureReason;
  } else {
    campaignUpdate.status = "sent";
  }

  await CampaignModel.findOneAndUpdate(
    {
      CampainName: campaign.CampainName,
      "CampaignDetails.ContactNo": contact,
    },
    {
      $set: {
        "CampaignDetails.$.timestamp": timestamp,
        "CampaignDetails.$.statusId": statusId,
        "CampaignDetails.$.status": messageStatus,
        ...(messageStatus === "failed"
          ? {
              "CampaignDetails.$.FailureReason": failureReason,
            }
          : {}),
      },
      ...(messageStatus === "failed"
        ? {
            $inc: { "CampaignDetails.$.FailureCount": 1 },
          }
        : {
            $unset: { "CampaignDetails.$.FailureReason": "" },
          }),
    }
  );
}

async function prepareRetryMediaOptimized(campaign, templateDetails) {
  const templateComp = templateDetails?.components?.[0];
  let mediaId = null;
  let imgKey = null;
  let tempName = null;

  if (templateComp?.type === "HEADER" && templateComp?.format) {
    const format = templateComp.format;

    if (["IMAGE", "VIDEO", "DOCUMENT"].includes(format)) {
      try {
        const response = await TemplateModel.findOne({
          TemplateName: campaign.TemplateName,
        }).lean();

        if (response) {
          imgKey = response.MediaUrl;
          const localPath = path.join(__dirname, "../s3_uploads", imgKey);
          const mimeTypes = {
            IMAGE: "image/jpeg",
            VIDEO: "video/mp4",
            DOCUMENT: "application/pdf",
          };
          tempName = `${response.TemplateName}_temp`;

          if (fs.existsSync(localPath)) {
            console.log(`Using existing file for retry: ${imgKey}`);
            mediaId = await m_templates.uploadMediaWithVerification1(
              localPath,
              mimeTypes[format]
            );
          } else {
            console.log(`Downloading file for retry: ${imgKey}`);
            const mediaResponse = await axios.get(
              `https://somprazquiz.digilateral.com/downloadObjectgc/${response.MediaUrl}`,
              {
                timeout: 30000,
                maxContentLength: 50 * 1024 * 1024, // 50MB limit
              }
            );
            const mediaUrl = mediaResponse.data.downloadUrl.url;
            const downloadedPath = await m_templates.downloadMediaToLocal1(
              mediaUrl,
              format.toLowerCase(),
              imgKey
            );
            mediaId = await m_templates.uploadMediaWithVerification1(
              downloadedPath,
              mimeTypes[format]
            );
          }
        }
      } catch (error) {
        console.error(`Error preparing retry media:`, error.message);
        tempName = `${campaign.TemplateName}_temp`;
      }
    } else {
      tempName = `${campaign.TemplateName}_temp`;
    }
  } else {
    tempName = `${campaign.TemplateName}_temp`;
  }

  return { mediaId, imgKey, tempName, format: templateComp?.format };
}

async function createRetryMessageRecord(
  contact,
  campaign,
  imgKey,
  tempName,
  templateDetails,
  statusId,
  io
) {
  if (!statusId) return; // Only create record for successful sends

  try {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const messageId = `retry_${Date.now()}_${Math.random()
      .toString(36)
      .substr(2, 9)}`;

    let messageBody = tempName || "";

    // Optimize message body creation
    if (!messageBody) {
      const bodyComponent = templateDetails.components.find(
        (comp) => comp.type === "BODY"
      );
      if (bodyComponent?.text) {
        const rawTemplateText = bodyComponent.text;
        const variableMatches = rawTemplateText.match(/\{\{\d+\}\}/g) || [];
        const variableValues = bodyComponent.example?.body_text?.[0] || [];

        let filledText = rawTemplateText;
        variableMatches.forEach((placeholder, index) => {
          filledText = filledText.replace(
            placeholder,
            variableValues[index] || ""
          );
        });

        messageBody = filledText;
      }
    }

    const newMessage = {
      timestamp: timestamp,
      body: messageBody,
      id: messageId,
      userType: "Admin",
      statusId: statusId,
      isRetry: true, // Mark as retry message
    };

    const normalizedContact = String(contact).startsWith("91")
      ? contact
      : `91${contact}`;

    const updatedDoc = await Whatsapp.findOneAndUpdate(
      { From: normalizedContact },
      {
        $push: {
          Messages: newMessage,
          msgCount: newMessage,
        },
        $set: { lastTimeStamp: timestamp },
      },
      { new: true }
    );

    if (updatedDoc) {
      io.emit("UpdateMsg", updatedDoc);
      io.emit("StatusChange", updatedDoc);
      io.emit("CampaignUpdated", updatedDoc);
    }
  } catch (error) {
    console.error(
      `Error creating retry message record for ${contact}:`,
      error.message
    );
  }
}

const retryTemplateCache = new Map();

const MAX_RETRY_CACHE_SIZE = 5;

async function getTemplateDetailsWithCache(templateName) {
  if (retryTemplateCache.has(templateName)) {
    return retryTemplateCache.get(templateName);
  }

  try {
    const templateResponse = await axios.get(
      `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
      {
        headers: { Authorization: `Bearer ${systemToken}` },
        params: { name: templateName },
        timeout: 10000,
      }
    );

    const templateDetails = templateResponse.data.data.find(
      (t) => t.name === templateName
    );

    if (templateDetails) {
      // Manage cache size for memory efficiency
      if (retryTemplateCache.size >= MAX_RETRY_CACHE_SIZE) {
        const firstKey = retryTemplateCache.keys().next().value;
        retryTemplateCache.delete(firstKey);
      }
      retryTemplateCache.set(templateName, templateDetails);
    }

    return templateDetails;
  } catch (error) {
    console.error(
      `Error fetching template for retry ${templateName}:`,
      error.message
    );
    return null;
  }
}

function chunkArray(array, size) {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Marketing retry as called by the wazzup2 frontend: POST /retrySendingTemplate/:adminId
// with { campaignName, templateName, FailedContactNo } in the body.
// Uses febutaz's own retrySendingCampaigns(CampainName, FailedContactNo).
// The existing /:adminId/:campaignId route + handler are left untouched.
const handleRetrySendingTemplatesByName = async (req, res) => {
  try {
    const { adminId } = req.params;
    const { campaignName, templateName, FailedContactNo } = req.body;

    const AdminExists = await AdminModel.findById(adminId);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    if (!Array.isArray(FailedContactNo) || FailedContactNo.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Failed Contacts Not Found",
      });
    }

    const campaignExists = await Whatsapp.exists({
      CampaignDetails: {
        $elemMatch: {
          campaignName,
          Templatename: templateName,
        },
      },
    });

    if (!campaignExists) {
      return res.status(404).json({
        success: false,
        message: "Campaign Not Found",
      });
    }

    const findCampaign = await CampaignModel.findOne({ CampainName: campaignName });
    if (findCampaign) {
      findCampaign.RetryContacts.push(...FailedContactNo);
      await findCampaign.save();
    }

    retrySendingCampaigns(campaignName, FailedContactNo);

    return res.status(200).json({
      success: true,
      message: "Retry Sending Message Success",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

Object.assign(module.exports, {
  handleCreateCampaign,
  handleGetAllCreatedCampaign,
  handleRetrySendingTemplates,
  handleRetrySendingTemplatesByName,
  handleGetSingleCampaignDetails,
  handleGetSingleCampaignDetailsByName,
  checkCampaigns,
  processBatchSequentially,
  templateCache,
  MAX_CACHE_SIZE,
  getTemplateDetailsOptimized,
  prepareMediaOptimized,
  processSingleContactOptimized,
  updateWhatsappRecordOptimized,
  updateCampaignRecordOptimized,
  createMessageRecordOptimized,
  retrySendingCampaigns,
  processRetryBatchSequentially,
  processRetryContactOptimized,
  sendMessageWithRetry,
  updateRetryRecordsOptimized,
  prepareRetryMediaOptimized,
  createRetryMessageRecord,
  retryTemplateCache,
  MAX_RETRY_CACHE_SIZE,
  getTemplateDetailsWithCache,
  chunkArray,
  delay
});
