// marketing/templates — split from AdminController (phase 2, no behaviour change)
const AdminModel = require("../Models/AdminModel");
const Whatsapp = require("../Models/whatsappDataModel");
const TemplateModel = require("../Models/TemplateModel");
const sharp = require("sharp");
const socket = require("../WebSocket");
const fs = require("fs");
const path = require("path");
const FormData = require("form-data");
const systemToken = process.env.SYSTEMTOKEN;
const WABA_ID = process.env.WABA_ID;
const PHONE_ID = process.env.PHONE_ID;
const axios = require("axios");


const FetchAllTemplates = async (req, res) => {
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
      url: `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
      method: "get",
      headers: {
        Authorization: `Bearer ${systemToken}`,
        "Content-Type": "application/json",
      },
    });
    //To Fetch Single Template then used
    // `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates?name=hello_world`

    // const templateResponse = await axios.get(
    //   `https://graph.facebook.com/v22.0/${PHONE_ID}/message_templates`,
    //   {
    //     headers: {
    //       Authorization: `Bearer ${systemToken}`,
    //     },
    //     params: {
    //       name: "front_video",
    //     }
    //   }
    // );
    return res.status(200).json({
      success: true,
      message: "Templates Fetch Success",
      data: response.data.data,
    });
  } catch (error) {
    console.error("Error fetching failed Templates:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const deleteTemplateByName = async (req, res) => {
  try {
    const response = await axios.delete(
      `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
        params: {
          name: req.params.name,
          hsm_id: req.params.id,
        },
      }
    );
    return res.status(200).json({
      message: "Template deleted successfully",
      response: response.data,
    });
  } catch (error) {
    const err = error.response?.data || error.message;
    res.status(500).json({ message: "Failed to delete template", error: err });
  }
};

const createTemplateWithImage = async (req, res) => {
  try {
    // 1. Get absolute file path
    const imagePath = path.resolve(
      __dirname,
      "../uploads/Translation_on_us_digiLATERAL (1).jpg"
    );

    // 2. Upload media with retry logic
    const mediaId = await uploadMediaWithVerification(imagePath, "image/jpeg");

    // 3. Create template with verified media
    const payload = {
      name: `utility_image_${Date.now()}`, // Unique name
      category: "UTILITY",
      language: "en_US",
      components: [
        {
          type: "HEADER",
          format: "IMAGE",
          example: {
            header_handle: [mediaId], // Must be array
          },
        },
        {
          type: "BODY",
          text: "Hi {{1}}, your request {{2}} is received.",
          example: {
            body_text: [["User", "12345"]],
          },
        },
      ],
    };

    // 4. Create template with delay
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const response = await createWhatsAppTemplate(payload);

    res.status(200).json(response.data);
  } catch (error) {
    console.error("Final Error:", error.response?.data || error.message);
    res.status(500).json({
      error: "Template creation failed",
      details: error.response?.data || error.message,
    });
  }
};

const uploadMediaForTemplate = async (filePath, mimeType) => {
  const form = new FormData();
  form.append("file", fs.createReadStream(filePath));
  form.append("type", mimeType);
  form.append("messaging_product", "whatsapp");

  const uploadRes = await axios.post(
    `https://graph.facebook.com/v22.0/${WABA_ID}/media`,
    form,
    {
      headers: {
        Authorization: `Bearer ${process.env.SYSTEMTOKEN}`,
        ...form.getHeaders(),
      },
    }
  );

  console.log("Uploaded Media:", uploadRes.data);
  return uploadRes.data.id;
};

const uploadMediaForTemplate1 = async (filePath, mimeType) => {
  try {
    const form = new FormData();
    form.append("file", fs.createReadStream(filePath));
    form.append("type", mimeType);
    form.append("messaging_product", "whatsapp");

    const uploadRes = await axios.post(
      `https://graph.facebook.com/v22.0/${PHONE_ID}/media`,
      form,
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          ...form.getHeaders(),
        },
      }
    );

    if (!uploadRes.data.id) {
      throw new Error("Media ID not found in response");
    }

    return uploadRes.data.id;
  } catch (error) {
    console.error(
      "Upload media failed:",
      error.response?.data || error.message
    );
    throw new Error("Failed to upload media to WhatsApp");
  }
};

const uploadMediaWithVerification = async (filePath, mimeType) => {
  try {
    // 1. Upload media
    const mediaId = await uploadMediaForTemplate(filePath, mimeType);

    // 2. Verify media is ready (important!)
    await verifyMediaReady(mediaId);

    return mediaId;
  } catch (error) {
    console.log(error.response.data.error);
  }
};

const uploadMediaWithVerification1 = async (filePath, mimeType) => {
  try {
    // 1. Upload media
    const mediaId = await uploadMediaForTemplate1(filePath, mimeType);

    // 2. Verify media is ready (important!)
    await verifyMediaReady(mediaId);

    return mediaId;
  } catch (error) {
    console.log(error.response.data.error);
  }
};

const verifyMediaReady = async (mediaId) => {
  let attempts = 0;
  const maxAttempts = 5;

  while (attempts < maxAttempts) {
    try {
      const response = await axios.get(
        `https://graph.facebook.com/v22.0/${mediaId}`,
        {
          headers: {
            Authorization: `Bearer ${systemToken}`,
          },
        }
      );

      if (response.data && response.data.url) {
        return true;
      }
    } catch (error) {
      attempts++;
      if (attempts >= maxAttempts) {
        throw new Error(`Media not ready after ${maxAttempts} attempts`);
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
};

const createWhatsAppTemplate = async (payload) => {
  return await axios.post(
    `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
    payload,
    {
      headers: {
        Authorization: `Bearer ${systemToken}`,
        "Content-Type": "application/json",
      },
    }
  );
};

const uploadTemplateMediaToS3Uploads = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "No file uploaded"
      });
    }

    const filePath = req.file.path;
    const stats = fs.statSync(filePath);

    console.log("Original size:", stats.size);

    // 🔥 If image and size > 5MB → compress
    if (req.file.mimetype.startsWith("image/") && stats.size > 5242880) {

      const compressedPath = filePath.replace(/\.(png|jpg|jpeg)$/i, "_compressed.jpg");

      await sharp(filePath)
        .resize({ width: 1200 })     // Resize safely
        .jpeg({ quality: 80 })       // Compress quality
        .toFile(compressedPath);

      const newStats = fs.statSync(compressedPath);

      console.log("Compressed size:", newStats.size);

      if (newStats.size > 5242880) {
        return res.status(400).json({
          success: false,
          message: "Image exceeds WhatsApp 5MB limit even after compression"
        });
      }

      // Replace original file
      fs.unlinkSync(filePath);
      fs.renameSync(compressedPath, filePath);
    }

    res.status(200).json({
      success: true,
      message: "File uploaded successfully",
      filename: req.file.filename,
      path: req.file.path
    });

  } catch (error) {
    console.error('Error uploading file:', error);
    res.status(500).json({
      success: false,
      message: "Failed to upload file",
      error: error.message
    });
  }
};

const uploadMediaSimple = async (filePath, mimeType) => {
  const fileName = path.basename(filePath);
  const content = fs.readFileSync(filePath);
  const fileLength = content.length;

  const url = `https://graph.facebook.com/v22.0/app/uploads?file_length=${fileLength}&file_name=${fileName}&file_type=${mimeType}`;

  const sessionRes = await axios.post(url, null, {
    headers: {
      Authorization: `Bearer ${systemToken}`,
    },
  });

  const uploadSessionId = sessionRes.data.id;

  // Upload whole file at once
  const uploadRes = await axios.post(
    `https://graph.facebook.com/v22.0/${uploadSessionId}`,
    content,
    {
      headers: {
        "Content-Type": mimeType,
        file_offset: "0",
        Authorization: `OAuth ${systemToken}`,
      },
    }
  );

  const mediaHandle = uploadRes.data.h;
  console.log("Media handle:", mediaHandle);
  return mediaHandle;
};

const downloadMediaToLocal = async (mediaUrl, format) => {
  try {
    const extension = {
      image: "jpg",
      video: "mp4",
      document: "pdf",
    }[format];
    const uploadDir = path.join(__dirname, "../s3_uploads");
    const filename = `media_${Date.now()}.${extension}`;
    const filePath = path.join(uploadDir, filename);

    const response = await axios({
      method: "get",
      url: mediaUrl,
      responseType: "stream",
    });

    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    await new Promise((resolve, reject) => {
      writer.on("finish", resolve);
      writer.on("error", reject);
    });

    return filePath;
  } catch (error) {
    console.error("Failed to download media:", error);
    throw new Error("Media download failed");
  }
};

const downloadMediaToLocal1 = async (mediaUrl, format, imgKey) => {
  try {
    const extension = {
      image: "jpg",
      video: "mp4",
      document: "pdf",
    }[format];
    const uploadDir = path.join(__dirname, "../s3_uploads");
    const filename = imgKey;
    const filePath = path.join(uploadDir, filename);

    const response = await axios({
      method: "get",
      url: mediaUrl,
      responseType: "stream",
    });

    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    await new Promise((resolve, reject) => {
      writer.on("finish", resolve);
      writer.on("error", reject);
    });

    return filePath;
  } catch (error) {
    console.error("Failed to download media:", error);
    throw new Error("Media download failed");
  }
};

const sendAnyTemplates = async (req, res) => {
  try {
    const io = socket.getIo();
    const adminId = req.params.adminId;
    const adminExists = await AdminModel.findById(adminId);
    let mediaId = null;
    let imgKey = null;
    let tempName = null;

    if (!adminExists) {
      return res
        .status(404)
        .json({ success: false, message: "Admin Not Found" });
    }

    if (
      !req.body.filteredTemplates ||
      req.body.filteredTemplates.length === 0
    ) {
      return res
        .status(400)
        .json({ success: false, message: "No templates provided" });
    }

    const templateRequest = req.body.filteredTemplates[0];

    if (
      !templateRequest.tempName ||
      !templateRequest.langCode ||
      !templateRequest.to
    ) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields (tempName, langCode, or to)",
      });
    }

    tempName = `${templateRequest.tempName}_temp`;

    // 1. Fetch template details from WhatsApp
    const templateResponse = await axios.get(
      `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
      {
        headers: { Authorization: `Bearer ${systemToken}` },
        params: { name: templateRequest.tempName },
      }
    );

    const templateDetails = templateResponse.data.data.find(
      (t) => t.name === templateRequest.tempName
    );

    if (!templateDetails) {
      return res
        .status(404)
        .json({ success: false, message: "Template not found in WhatsApp" });
    }

    // 2. Base payload
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: templateRequest.to,
      type: "template",
      template: {
        name: templateRequest.tempName,
        language: { code: templateRequest.langCode },
        components: [],
      },
    };

    // 3. Handle body variables
    const bodyComponent = templateDetails.components.find(
      (c) => c.type === "BODY"
    );
    if (bodyComponent) {
      const variableMatches = bodyComponent.text.match(/\{\{\d+\}\}/g) || [];
      const variableValues = bodyComponent.example?.body_text?.[0] || [];

      if (variableMatches.length > 0) {
        if (variableValues.length < variableMatches.length) {
          return res.status(400).json({
            success: false,
            message: `Template expects ${variableMatches.length} body variables, but found ${variableValues.length}`,
          });
        }
        payload.template.components.push({
          type: "body",
          parameters: variableMatches.map((_, i) => ({
            type: "text",
            text: variableValues[i],
          })),
        });
      }
    }

    // 4. Handle buttons - CORRECT FORMAT FROM DOCS
    const buttonComponents = templateDetails.components.filter(
      (c) => c.type === "BUTTONS"
    );
    const templateDb = await TemplateModel.find({
      TemplateName: templateRequest.tempName,
    });

    // const headerComponent = templateDetails.components.find(
    //   (c) => c.type === "HEADER"
    // );
    // if (headerComponent) {
    //   const format = headerComponent.format; // IMAGE, VIDEO, DOCUMENT, TEXT
    //   const hasVariable =
    //     headerComponent.example?.header_handle ||
    //     headerComponent.example?.header_text ||
    //     headerComponent.text?.includes("{{");

    //   if (hasVariable) {
    //     const headerParam = { type: "header", parameters: [] };
    //     const fileLink = `https://febutazchampions.digilateral.com/s3_uploads/${templateDb[0]?.MediaUrl}`;

    //     if (format === "IMAGE") {
    //       headerParam.parameters.push({
    //         type: "image",
    //         image: { link: fileLink },
    //       });
    //     } else if (format === "VIDEO") {
    //       headerParam.parameters.push({
    //         type: "video",
    //         video: { link: fileLink },
    //       });
    //     } else if (format === "DOCUMENT") {
    //       headerParam.parameters.push({
    //         type: "document",
    //         document: { link: fileLink },
    //       });
    //     } else if (format === "TEXT") {
    //       headerParam.parameters.push({
    //         type: "text",
    //         text: templateRequest.headerText,
    //       });
    //     }

    //     payload.template.components.push(headerParam);
    //   }
    //   // else do nothing: static header already in template
    // }
    // ================= HEADER HANDLING (FIXED VERSION) =================

const headerComponent = templateDetails.components.find(
  (c) => c.type === "HEADER"
);

if (headerComponent) {
  const format = headerComponent.format; // IMAGE, VIDEO, DOCUMENT, TEXT

  // MEDIA HEADERS (ALWAYS REQUIRE PARAMETER)
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(format)) {
    const templateDb = await TemplateModel.findOne({
      TemplateName: templateRequest.tempName,
    });

    if (!templateDb?.MediaUrl) {
      return res.status(400).json({
        success: false,
        message: `${format} header requires MediaUrl but none found in DB`,
      });
    }

    const fileLink = `https://febutazchampions.digilateral.com/s3_uploads/${templateDb.MediaUrl}`;

    const headerParam = {
      type: "header",
      parameters: [],
    };

    if (format === "IMAGE") {
      headerParam.parameters.push({
        type: "image",
        image: { link: fileLink },
      });
    }

    if (format === "VIDEO") {
      headerParam.parameters.push({
        type: "video",
        video: { link: fileLink },
      });
    }

    if (format === "DOCUMENT") {
      headerParam.parameters.push({
        type: "document",
        document: { link: fileLink },
      });
    }

    payload.template.components.push(headerParam);
  }

  // TEXT HEADER
  if (format === "TEXT") {
    const hasVariable = headerComponent.text?.includes("{{");

    if (hasVariable) {
      if (!templateRequest.headerText) {
        return res.status(400).json({
          success: false,
          message: "TEXT header requires headerText value",
        });
      }

      payload.template.components.push({
        type: "header",
        parameters: [
          {
            type: "text",
            text: templateRequest.headerText,
          },
        ],
      });
    }
    // If TEXT without variable → do nothing
  }
}

// Remove empty components array
if (payload.template.components.length === 0) {
  delete payload.template.components;
}

    if (buttonComponents.length > 0) {
      for (const buttonComp of buttonComponents) {
        for (let i = 0; i < buttonComp.buttons.length; i++) {
          const button = buttonComp.buttons[i];
          const buttonType = button.type.toLowerCase();

          const buttonComponent = {
            type: "button",
            sub_type: buttonType,
            index: i,
          };

          // Handle different button types
          if (buttonType === "quick_reply") {
            buttonComponent.parameters = [
              {
                type: "payload",
                payload: button.text,
              },
            ];
          } else if (buttonType === "url") {
            // For URL buttons, only add parameters if URL has variables
            if (button.url && button.url.includes("{{")) {
              const urlExample = button.example?.[0] || "";
              buttonComponent.parameters = [
                {
                  type: "text",
                  text: urlExample,
                },
              ];
              payload.template.components.push(buttonComponent);
            }
            // 🚫 For static URL (no {{}}) => don't push anything
            continue;
            // Static URL buttons don't get parameters
          } else if (buttonType === "copy_code") {
            const codeExample =
              button.example && button.example.length > 0
                ? button.example[0]
                : "";
            if (codeExample) {
              buttonComponent.parameters = [
                {
                  type: "text",
                  text: codeExample,
                },
              ];
            }
          }
          // phone_number buttons don't need parameters

          payload.template.components.push(buttonComponent);
        }
      }
    }
    console.log("FINAL PAYLOAD:", JSON.stringify(payload, null, 2));

    // 5. Send the template message
    const response = await axios.post(
      `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      payload,
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );

    // 6. Save to DB
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const messageId = `local_${Date.now()}`;
    const messageBody = imgKey || tempName;

    const newMessage = {
      timestamp,
      body: messageBody,
      id: messageId,
      userType: "Admin",
      statusId: response?.data?.messages[0]?.id,
    };

    let existingDoc = await Whatsapp.findOne({ From: templateRequest.to });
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
        To: templateRequest.to,
        Messages: [newMessage],
        lastTimeStamp: timestamp,
        msgCount: [newMessage],
      });
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }

    return res.status(200).json({
      success: true,
      message: "Template sent successfully",
      data: response.data,
    });
  } catch (error) {
    console.error(
      "Error sending template:",
      error.response?.data || error.message
    );
    return res.status(500).json({
      success: false,
      message: "Failed to send template",
      error: error.response?.data || error.message,
    });
  }
};

const createTemplate = async (req, res) => {
  try {
    const Id = req.params.adminId;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    const templateData = req.body.templateData;
    const mediaKey = req.body.key;
    let mediaId = null;

    // Handle media upload if mediaKey exists and header is media type
    if (mediaKey && templateData.components.header?.format) {
      await TemplateModel.create({
        TemplateName: templateData.name,
        languageCode: templateData.language,
        MediaUrl: mediaKey,
      });
      const format = templateData.components.header.format.toLowerCase();

      const mimeTypes = {
        image: "image/jpeg",
        video: "video/mp4",
        document: "application/pdf",
      };

      if (mimeTypes[format]) {
        // Get media URL from S3
        // const mediaResponse = await axios.get(
        //   `https://somprazquiz.digilateral.com/downloadObjectgc/${mediaKey}`
        // );
        // const mediaUrl = mediaResponse.data.downloadUrl.url;
        const mediaUrl = `${"https://febutazchampions.digilateral.com"}/s3_uploads/${mediaKey}`;

        // Download to local uploads folder
        const localPath = await downloadMediaToLocal(mediaUrl, format);

        // Upload to WhatsApp and get media ID
        mediaId = await uploadMediaSimple(localPath, mimeTypes[format]);
        try {
          fs.unlinkSync(localPath);
          console.log("File deleted successfully");
        } catch (err) {
          console.error("Error deleting file:", err);
        }
      }
    }

    // Prepare components array
    const components = [];

    // Add header if exists
    if (
      templateData.components.header?.format &&
      (templateData.components.header?.text || mediaId)
    ) {
      const headerComponent = {
        type: "HEADER",
        format: templateData.components.header.format,
      };

      if (templateData.components.header.format === "text") {
        headerComponent.text = templateData.components.header.text;
      } else if (mediaId) {
        headerComponent.example = {
          header_handle: [mediaId],
        };
      }

      components.push(headerComponent);
    }

    // Handle body component
    const bodyComponent = {
      text: templateData.components.body.text,
      type: "BODY",
    };

    if (
      templateData.components.body.example &&
      /\{\{\d+\}\}/.test(templateData.components.body.text)
    ) {
      bodyComponent.example = templateData.components.body.example;
    }

    components.push(bodyComponent);

    // Add footer if exists
    if (templateData.components.footer?.text) {
      components.push(templateData.components.footer);
    }

    if (templateData.components.buttons?.length > 0) {
      const buttonComponents = {
        type: "BUTTONS",
        buttons: [],
      };

      templateData.components.buttons.forEach((btn, idx) => {
        const button = {
          type: btn.type, // e.g., QUICK_REPLY, URL, PHONE_NUMBER, COPY_CODE
          text: btn.text,
        };

        if (btn.type === "URL") {
          button.url = btn.url;
        }

        if (btn.type === "PHONE_NUMBER") {
          button.phone_number = btn.phone_number;
        }

        if (btn.type === "COPY_CODE") {
          button.example = [btn.example];
        }

        buttonComponents.buttons.push(button);
      });

      components.push(buttonComponents);
    }

    // Create template using form-data if media exists, otherwise JSON
    let response;
    if (mediaId) {
      const templateFormData = new FormData();
      templateFormData.append("name", templateData.name);
      templateFormData.append("category", templateData.category);
      templateFormData.append("language", templateData.language);
      templateFormData.append("components", JSON.stringify(components));

      response = await axios.post(
        `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
        templateFormData,
        {
          headers: {
            ...templateFormData.getHeaders(),
            Authorization: `Bearer ${systemToken}`,
          },
        }
      );
    } else {
      response = await axios.post(
        `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
        {
          name: templateData.name,
          category: templateData.category,
          language: templateData.language,
          components: components,
        },
        {
          headers: {
            Authorization: `Bearer ${systemToken}`,
            "Content-Type": "application/json",
          },
        }
      );
    }

    res.status(200).json({
      success: true,
      message: "Template created successfully",
      data: response.data,
    });
  } catch (error) {
    console.error(
      "Error creating template:",
      error.response?.data || error.message
    );
    res.status(500).json({
      success: false,
      message: "Failed to create template",
      error: error.response?.data || error.message,
    });
  }
};

const getTemplateDataFromMediaUrl = async (req, res) => {
  try {
    const adminId = req.params.adminId;
    const mediaKey = req.params.mediaUrl;

    const adminExists = await AdminModel.findById(adminId);
    if (!adminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    let templateName;

    if (mediaKey.endsWith("_temp")) {
      // If it's a _temp key, extract template name
      templateName = mediaKey.replace("_temp", "");
    } else {
      // Otherwise, find in database
      const response = await TemplateModel.findOne({ MediaUrl: mediaKey });
      if (!response) {
        return res.status(404).json({
          success: false,
          message: "Template not found for given mediaKey",
        });
      }
      templateName = response.TemplateName;
    }

    // Now fetch template from Facebook using templateName
    const templateResponse = await axios.get(
      `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
        },
        params: {
          name: templateName,
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: "Template Fetch Success",
      data: templateResponse.data.data[0],
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch template",
      error: error.response?.data || error.message,
    });
  }
};

const handleGetSingleTemplateDetails = async (req, res) => {
  try {
    const { adminId: Id, templateName } = req.params;

    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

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

    if (!templateResponse?.data?.data?.length) {
      return res.status(404).json({
        success: false,
        message: "Template Not Found",
      });
    }

    const component = templateResponse.data.data[0]?.components[0];

    if (component?.format === "VIDEO" || component?.format === "IMAGE") {
      const findTemplate = await TemplateModel.findOne({
        TemplateName: templateName,
      });

      if (findTemplate?.MediaUrl) {
        // Add MediaUrl to the first component
        component.MediaUrl = findTemplate.MediaUrl;
      }

      return res.status(200).json(templateResponse.data.data);
    }

    // For non-video/image, just return as-is
    return res.status(200).json(templateResponse.data.data);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: error.message,
    });
  }
};

Object.assign(module.exports, {
  FetchAllTemplates,
  deleteTemplateByName,
  createTemplateWithImage,
  uploadMediaForTemplate,
  uploadMediaForTemplate1,
  uploadMediaWithVerification,
  uploadMediaWithVerification1,
  verifyMediaReady,
  createWhatsAppTemplate,
  uploadTemplateMediaToS3Uploads,
  uploadMediaSimple,
  downloadMediaToLocal,
  downloadMediaToLocal1,
  sendAnyTemplates,
  createTemplate,
  getTemplateDataFromMediaUrl,
  handleGetSingleTemplateDetails
});
