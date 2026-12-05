// marketing/inbox — split from AdminController (phase 2, no behaviour change)
const AdminModel = require("../Models/AdminModel");
const UserModel = require("../Models/UsersModel");
const Whatsapp = require("../Models/whatsappDataModel");
const socket = require("../WebSocket");
const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const mytoken = process.env.MYTOKEN;
const systemToken = process.env.SYSTEMTOKEN;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");
const ReplyModel = require("../Models/ReplyMessageModel");
const BlockModel = require("../Models/BlockNumModel");
const DoctorConsent = require("../Models/DoctorConsent");
const MrModel = require("../Models/MrModel");


const createAdmin = async (req, res) => {
  try {
    const { AdminId, AdminName, role, CompanyName, Password } = req.body;
    if (!AdminId || !AdminName || !role || !CompanyName) {
      return res.status(404).json({
        success: false,
        message: "Please fill all the details",
      });
    }
    const AdminExists = await AdminModel.findOne({ AdminName: AdminName });

    if (AdminExists) {
      return res.status(403).json({
        success: false,
        message: "Admin Already Registered",
      });
    }
    const AdminData = await AdminModel.create({
      AdminId,
      AdminName,
      role,
      CompanyName,
      Password,
    });
    await AdminData.save();
    return res.status(200).json({
      success: true,
      message: "Admin Created Success",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const adminLogin = async (req, res) => {
  try {
    const { AdminId, Password } = req.body;
    if (!AdminId || !Password) {
      return res.status(404).json({
        success: false,
        message: "Please Fill all the Data",
      });
    }
    const checkAdmin = await AdminModel.findOne({ AdminId: AdminId });
    if (checkAdmin && checkAdmin.Password === Password) {
      return res.status(200).json({
        success: true,
        message: "Login Success",
        data: checkAdmin,
      });
    } else {
      return res.status(405).json({
        success: false,
        message: "Invalid Credentials",
      });
    }
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const getAllUserData = async (req, res) => {
  try {
    const Id = req.params.adminId;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    const UserData = await UserModel.find({});
    return res.status(200).json({
      success: true,
      message: "Data Fetch Success",
      data: UserData,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

// Ported from wazzup2 AdminController GetAllUsersNo (demo-only).
// The split version had dropped the GroupName filter and fetched full
// Messages arrays: 47s / 4.8MB per page load -> nginx 504. The old
// version selects no Messages, filters to grouped contacts, and enriches
// the page with doctor/MR names: ~1.5s / ~110KB.
const GetAllUsersNo = async (req, res) => {
  try {
    const Id = req.params.adminId;
    const {
      page = 1,
      limit = 30,
      search,
      lessThan24,
      repliedChats,
      tagsPresent,
      unread,
    } = req.query;

    const skip = (page - 1) * limit;

    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res
        .status(404)
        .json({ success: false, message: "Admin Not Found" });
    }

    const excludedNumber = "919820770814";

    const sevenDaysAgo = Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 1000);

    const query = {
      From: { $ne: excludedNumber },
    };

    // Demo DB: only grouped contacts (same as wazzup2)
    query["GroupName.0"] = { $exists: true };

    if (search) {
      const searchRegex = new RegExp(search, "i");
      query.$or = [
        { profile: searchRegex },
        { From: searchRegex },
        { Name: searchRegex },
        { tags: { $elemMatch: { $regex: searchRegex } } },
        { "Messages.body": searchRegex },
      ];
    }

    if (lessThan24 === "true") {
      const twentyFourHoursAgo = Math.floor(
        (Date.now() - 24 * 60 * 60 * 1000) / 1000
      );
      query.lastTimeStamp = { $gte: twentyFourHoursAgo };
    }

    if (repliedChats === "true") {
      query["Messages.userType"] = "User";
    }

    if (tagsPresent === "true") {
      query.tags = { $exists: true, $not: { $size: 0 } };
    }

    if (unread === "true") {
      query.adminReadLast = false;
    }

    const [data, total, unreadCount] = await Promise.all([
      Whatsapp.find(query)
        .select(
          "From _id profile lastTimeStamp adminReadLast msgCount tags Name GroupName CompanyName Designation"
        )
        .sort({ lastTimeStamp: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),

      Whatsapp.countDocuments(query),

      Whatsapp.countDocuments({
        adminReadLast: false,
        lastTimeStamp: { $gte: sevenDaysAgo },
      }),
    ]);

    const phoneNumbers = data.map((item) => item.From);

    const consentData = await DoctorConsent.find({
      phoneNumber: { $in: phoneNumbers },
    })
      .select("phoneNumber doctorName")
      .lean();

    const mrData = await MrModel.find({
      PhoneNo: { $in: phoneNumbers },
    })
      .select("PhoneNo MrName")
      .lean();

    const doctorMap = {};
    consentData.forEach((item) => {
      doctorMap[item.phoneNumber] = item.doctorName;
    });

    const mrMap = {};
    mrData.forEach((item) => {
      mrMap[item.PhoneNo] = item.MrName;
    });

    data.forEach((item) => {
      item.doctorName = doctorMap[item.From] || null;
      item.mrName = mrMap[item.From] || null;
      item.companyName = item.CompanyName || null;
      item.designation = item.Designation || null;
    });

    return res.status(200).json({
      success: true,
      dbType: "demo",
      data,
      total,
      currentPage: Number(page),
      totalPages: Math.ceil(total / limit),
      message: "Numbers Fetch Success",
      unreadCount,
    });
  } catch (error) {
    console.log(error);
    return res
      .status(500)
      .json({ success: false, message: "Internal Server Error" });
  }
};

const getEachUserMessages = async (req, res) => {
  try {
    const io = socket.getIo();
    const Id = req.params.adminId;
    const msgId = req.params.msgId;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    // const getMessages = await Whatsapp.findById(msgId);

    const updatedMessage = await Whatsapp.findByIdAndUpdate(
      msgId,
      { adminReadLast: true, msgCount: [] },
      { new: true } // Return the updated document
    );
    io.emit("UpdateRead", updatedMessage);
    //console.log('Updated',updatedMessage)

    return res.status(200).json({
      success: true,
      message: "Fetch Success",
      data: updatedMessage,
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const ReplyToMessages = async (req, res) => {
  try {
    const io = socket.getIo();
    const Id = req.params.adminId;

    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    // Send message to WhatsApp
    const response = await axios({
      url: `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      method: "post",
      headers: {
        Authorization: `Bearer ${systemToken}`,
        "Content-Type": "application/json",
      },
      data: JSON.stringify({
        messaging_product: "whatsapp",
        to: req.body.to,
        type: "text",
        text: {
          body: req.body.message,
        },
      }),
    });

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const whatsappMessageId = response?.data?.messages[0]?.id; // 🔥 Use WhatsApp's ID

    const newMessage = {
      timestamp: timestamp,
      body: req.body.message,
      id: whatsappMessageId, // 🔥 Store WhatsApp's message ID
      userType: "Admin",
      statusId: whatsappMessageId,
      status: "sent", // Initial status

      // 🔥 ADD PRICING FIELDS (will be updated by webhook)
      messageCategory: null, // Will be updated from webhook
      conversationOrigin: null,
      isBillable: null,
      conversationId: null,
      pricingModel: null,
      isFreeMessage: null,
      messageCharge: 0,
      pricingUpdated: false // Track if pricing info received
    };

    // Save to database
    let existingDoc = await Whatsapp.findOne({ From: req.body.to });

    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    } else {
      const data = await Whatsapp.create({
        From: req.body.to,
        To: PHONE_ID,
        Messages: [newMessage],
        lastTimeStamp: timestamp,
        msgCount: [newMessage],
      });
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }

    return res.status(200).json({
      success: true,
      message: "Message Sent Success",
      messageId: whatsappMessageId
    });

  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const getAllWebhooks = async (req, res) => {
  //console.log("get All Req",req)
  let mode = req.query["hub.mode"];
  let challenge = req.query["hub.challenge"];
  let token = req.query["hub.verify_token"];

  if (mode && token === mytoken) {
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
};

const ReplyParticularMessage = async (req, res) => {
  try {
    const io = socket.getIo();
    const Id = req.params.adminId;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    const response = await axios({
      url: `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      method: "post",
      headers: {
        Authorization: `Bearer ${systemToken}`,
        "Content-Type": "application/json",
      },
      data: JSON.stringify({
        messaging_product: "whatsapp",
        to: req.body.to,
        type: "text",
        text: {
          body: req.body.message,
        },
        context: {
          message_id: req.body.messageId,
        },
      }),
    });

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const messageId = `local_${Date.now()}`;

    const newMessage = {
      timestamp: timestamp,
      body: req.body.message,
      id: messageId,
      userType: "Admin",
      statusId: response?.data?.messages[0]?.id,
      replyId: req.body.messageId,
    };

    // Check if a record already exists for this recipient
    let existingDoc = await Whatsapp.findOne({ From: req.body.to });

    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    } else {
      const data = await Whatsapp.create({
        From: req.body.from,
        To: req.body.to,
        Messages: [newMessage],
        lastTimeStamp: timestamp,
        msgCount: [newMessage],
      });
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
    return res.status(200).json({
      success: true,
      message: "Message Sent Success",
    });
  } catch (error) {
    console.log(error.message);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

async function downloadMedia(mediaId, messageData, value) {
  try {
    const io = socket.getIo();
    // 1. Get media URL
    const mediaRes = await axios.get(
      `https://graph.facebook.com/v22.0/${mediaId}`,
      {
        headers: { Authorization: `Bearer ${systemToken}` },
      }
    );

    // console.log("MediaResponse", mediaRes.data);

    const mediaUrl = mediaRes.data.url;

    // 2. Download media with headers
    const mediaStream = await axios.get(mediaUrl, {
      responseType: "arraybuffer",
      headers: { Authorization: `Bearer ${systemToken}` },
    });

    // 3. Get content type (e.g. image/jpeg)
    const contentType = mediaStream.headers["content-type"];

    // 4. Get file extension
    const extension = contentType.split("/")[1]; // e.g. "jpeg"

    // 5. Get filename from Content-Disposition if available
    let filename = `image_${mediaId}_.${extension}`;
    const savePath = path.join(__dirname, "../s3_uploads", filename);
    // 5. Save to disk
    fs.writeFileSync(savePath, mediaStream.data);
    console.log(`✅ Saved media to ${savePath}`);

    // let existingDoc = await Whatsapp.findOne({ From: messageData?.from });
    let existingDoc = await Whatsapp.findOne({
      From: String(messageData?.from).startsWith("91")
        ? messageData?.from
        : `91${messageData?.from}`,
    });

    const userType = messageData?.from === "919820770814" ? "Admin" : "User";

    const newMessage = {
      timestamp: messageData.timestamp,
      body: filename,
      id: messageData.id,
      userType: messageData.from === "919820770814" ? "Admin" : "User",
    };

    if (existingDoc) {
      // Push new message to existing doc
      existingDoc.lastTimeStamp = messageData.timestamp;
      userType === "User" ? (existingDoc.adminReadLast = false) : "";
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    } else {
      // Create new doc
      const data = await Whatsapp.create({
        profile: value?.contacts[0]?.profile?.name,
        From: messageData.from,
        To: value?.metadata?.display_phone_number || "",
        Messages: [newMessage],
        //adminReadLast: userType === "User" ? true : "",
        lastTimeStamp: messageData.timestamp,
        msgCount: [newMessage],
      });
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
      //io.emit("UpdateMsg", data);
      // console.log("EmitSuccess", data);
    }

    // 6. Save to disk
    // const filePath = path.join(__dirname, '../uploads', filename);
    // fs.writeFileSync(filePath, mediaStream.data);
    // console.log(`✅ Saved: ${filename} (${contentType})`);
    // return { buffer: mediaStream.data, filename, contentType };
    let fileName1 = `${messageData.from}_${uuidv4()}.${extension}`;
    const filePath = path.join(__dirname, "../s3_uploads", filename);

    fs.writeFileSync(filePath, mediaStream.data);

  } catch (err) {
    console.error("downloadMedia error:", err.message);
  }
}

const SendMediaToNumber = async (req, res) => {
  try {
    const io = socket.getIo();
    const Id = req.params.adminId;
    const Type = req.body.type;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    const filePath = req.file.path;
    // build a public URL (if you serve s3_uploads statically)
    const fileName = path.basename(filePath);
    const fileUrl = `${"https://febutazchampions.digilateral.com"}/s3_uploads/${encodeURIComponent(
      fileName
    )}`;

    let response;
    if (Type === "video") {
      response = await axios({
        url: `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
        method: "post",
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
        data: JSON.stringify({
          messaging_product: "whatsapp",
          to: req.body.to,
          type: Type,
          video: {
            link: fileUrl,
          },
        }),
      });
    } else if (Type === "image") {
      response = await axios({
        url: `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
        method: "post",
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
        data: JSON.stringify({
          messaging_product: "whatsapp",
          to: req.body.to,
          type: Type,
          image: {
            link: fileUrl,
          },
        }),
      });
    } else if (Type === "Document") {
      response = await axios({
        url: `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
        method: "post",
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
        data: JSON.stringify({
          messaging_product: "whatsapp",
          to: req.body.to,
          type: "document",
          document: {
            link: fileUrl,
            filename: fileName,
          },
        }),
      });
    }

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const messageId = `local_${Date.now()}`;

    const newMessage = {
      timestamp: timestamp,
      body: fileName,
      id: messageId,
      userType: "Admin",
      statusId: response?.data?.messages[0]?.id,
    };

    // Check if a record already exists for this recipient
    let existingDoc = await Whatsapp.findOne({ From: req.body.to });

    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    } else {
      const data = await Whatsapp.create({
        From: req.body.from,
        To: req.body.to,
        Messages: [newMessage],
        lastTimeStamp: timestamp,
        msgCount: [newMessage],
      });
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
    return res.status(200).json({
      success: true,
      message: "Message Sent Success",
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const FailedMessages = async (req, res) => {
  try {
    const Id = req.params.adminId;
    const AdminExists = await AdminModel.findById(Id);

    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    // Get all users with at least one message
    const allUsers = await Whatsapp.find({ "Messages.0": { $exists: true } });

    // Process and filter messages
    const processedData = allUsers
      .map((user) => {
        // Get the last message (most recent)
        const lastMessage = user.Messages[user.Messages.length - 1];
        return {
          profile: user.profile,
          phoneNumber: user.From,
          timestamp: lastMessage.timestamp,
          messageId: lastMessage.statusId,
          status: lastMessage.status,
        };
      })
      // .filter(item => item.status === 'failed') // Only failed messages
      .sort((a, b) => b.timestamp - a.timestamp); // Newest first

    return res.status(200).json({
      success: true,
      message: "Failed messages fetched successfully",
      data: processedData,
      count: processedData.length,
    });
  } catch (error) {
    console.error("Error fetching failed messages:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const TotalUnreadMessages = async (req, res) => {
  try {
    const io = socket.getIo();
    const Id = req.params.adminId;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    const CountUnreadMessages = await Whatsapp.find({ adminReadLast: false });
    return res.status(200).json({
      success: true,
      message: "Count Fetched Success",
      count: CountUnreadMessages.length,
    });
  } catch (error) {
    console.error("Error fetching failed messages:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

// Ported from wazzup2 AdminController GetRecentContacts (demo-only).
// The split version loaded every contact with full Messages arrays into
// JS memory and never finished (>120s -> nginx 504). The old version
// does the whole thing as one Atlas aggregation: ~0.15s.
const GetRecentContacts = async (req, res) => {
  try {
    const io = socket.getIo();
    const Id = req.params.adminId;

    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res
        .status(404)
        .json({ success: false, message: "Admin Not Found" });
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const twentyFourHoursAgoSeconds = nowSeconds - 24 * 60 * 60;

    const excludedNumber = "919820770814";

    const matchStage = {
      From: { $ne: excludedNumber },
    };

    // Demo DB: only grouped contacts (same as wazzup2)
    matchStage["GroupName.0"] = { $exists: true };

    const contacts = await Whatsapp.aggregate([
      { $match: matchStage },
      {
        $project: {
          profile: 1,
          Name: 1,
          From: 1,
          lastUserMessage: {
            $arrayElemAt: [
              {
                $filter: {
                  input: "$Messages",
                  as: "msg",
                  cond: { $eq: ["$$msg.userType", "User"] },
                },
              },
              -1,
            ],
          },
        },
      },
      {
        $match: {
          "lastUserMessage.timestamp": {
            $gte: String(twentyFourHoursAgoSeconds),
          },
        },
      },
      {
        $project: {
          _id: 0,
          profile: 1,
          Name: 1,
          From: 1,
          lastTimeStamp: "$lastUserMessage.timestamp",
        },
      },
      { $sort: { lastTimeStamp: -1 } },
    ]);

    io.emit("UpdateRecentContact", contacts);

    return res.status(200).json({
      success: true,
      data: contacts,
      count: contacts.length,
      message: "Recent contacts fetched successfully",
    });
  } catch (error) {
    console.error("Error fetching recent contacts:", error);
    return res
      .status(500)
      .json({ success: false, message: "Internal Server Error" });
  }
};

const handleAddReplyMessagesClient = async (req, res) => {
  try {
    const io = socket.getIo();
    const Id = req.params.adminId;
    // Validate admin exists
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res
        .status(404)
        .json({ success: false, message: "Admin Not Found" });
    }
    const { ReplyText } = req.body;
    let replyDoc = await ReplyModel.findOne(); // assuming only one doc exists

    if (!replyDoc) {
      // Create new doc with first reply
      replyDoc = new ReplyModel({ ReplyMessages: [ReplyText] });
      await replyDoc.save();
    } else {
      // Check if reply already exists in array
      if (!replyDoc.ReplyMessages.includes(ReplyText)) {
        replyDoc.ReplyMessages.push(ReplyText);
        await replyDoc.save();
      }
    }
    io.emit("replyTxt", replyDoc);
    res.json({ success: true, data: replyDoc });
  } catch (error) {
    console.error("Error fetching recent Reply Messages:", error);
    return res
      .status(500)
      .json({ success: false, message: "Internal Server Error" });
  }
};

const handleGetAllReplyMessges = async (req, res) => {
  try {
    const Id = req.params.adminId;

    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res
        .status(404)
        .json({ success: false, message: "Admin Not Found" });
    }

    const response = await ReplyModel.find({});
    return res.status(200).json({ data: response[0].ReplyMessages });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Internal Server Error" });
  }
};

const handleAddNumberToBlackList = async (req, res) => {
  try {
    const Id = req.params.adminId;

    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res
        .status(404)
        .json({ success: false, message: "Admin Not Found" });
    }
    const { BlockNo } = req.body;

    // Find the blacklist doc (only one for whole system)
    let blockDoc = await BlockModel.findOne();
    if (!blockDoc) {
      blockDoc = new BlockModel({ BlockNumber: [] });
    }

    // Check if number already exists
    const exists = blockDoc.BlockNumber.find((b) => b.MobileNo === BlockNo);

    if (exists) {
      return res.status(400).json({
        success: false,
        message: "Number Already Blacklisted",
      });
    }

    // Add new number
    blockDoc.BlockNumber.push({
      MobileNo: BlockNo,
      isBlock: true,
    });

    await blockDoc.save();

    return res.status(200).json({
      success: true,
      message: "Number Blocked Successfully",
    });
  } catch (error) {
    console.error(error);
    return res
      .status(500)
      .json({ success: false, message: "Internal Server Error" });
  }
};

const handleCheckBlackListed = async (req, res) => {
  try {
    const Id = req.params.adminId;

    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res
        .status(404)
        .json({ success: false, message: "Admin Not Found" });
    }
    const { mobileNo } = req.params;
    // Find the blacklist doc (only one for whole system)
    let blockDoc = await BlockModel.findOne();
    if (!blockDoc) {
      blockDoc = new BlockModel({ BlockNumber: [] });
    }
    // Check if number already exists
    const exists = blockDoc.BlockNumber.find((b) => b?.MobileNo === mobileNo);
    if (exists?.isBlock === true) {
      return res.status(200).json({
        success: true,
        message: "No is BlackListed",
        blockListed: true,
      });
    } else {
      return res.status(200).json({
        success: true,
        message: "No is NOT BlackListed",
        blockListed: false,
      });
    }
  } catch (error) {
    console.error(error);
    return res
      .status(500)
      .json({ success: false, message: "Internal Server Error" });
  }
};

// Ported from wazzup2 AdminController (demo-only).
const getConsentByPhone = async (req, res) => {
  try {
    const phoneNumber = req.params.phoneNumber;

    const consent = await DoctorConsent.findOne({
      phoneNumber: phoneNumber,
    }).sort({ createdAt: -1 });

    if (!consent) {
      return res.status(404).json({
        success: false,
        message: "No consent found for this phone number",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        doctorName: consent.doctorName,
        companyName: consent.companyName,
        consentMessage: consent.consentMessage,
        consentStatus: consent.consentStatus,
        uniqueConsentId: consent.uniqueConsentId,
        createdAt: consent.createdAt,
      },
    });
  } catch (error) {
    console.error("Error fetching consent by phone:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: error.message,
    });
  }
};

Object.assign(module.exports, {
  createAdmin,
  adminLogin,
  getAllUserData,
  GetAllUsersNo,
  getEachUserMessages,
  ReplyToMessages,
  getAllWebhooks,
  ReplyParticularMessage,
  downloadMedia,
  SendMediaToNumber,
  FailedMessages,
  TotalUnreadMessages,
  GetRecentContacts,
  handleAddReplyMessagesClient,
  handleGetAllReplyMessges,
  handleAddNumberToBlackList,
  handleCheckBlackListed,
  getConsentByPhone
});
