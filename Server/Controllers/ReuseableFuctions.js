const axios = require("axios");
const crypto = require("crypto");
const Whatsapp = require("../Models/whatsappDataModel");

async function sendWhatsAppMessage(messages, value, text) {
  try {
    const io = socket.getIo();

    const response = await axios.post(
      `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: messages?.from,
        type: "text",
        text: { body: text },
      },
      {
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
      }
    );
    const profile = value?.contacts[0]?.profile?.name;
    const timestamp = messages?.timestamp;
    const statusId = response?.data?.messages[0]?.id;
    const body = text || "";
    const userType = "Admin";
    const replyId = messages?.context?.id || "";
    const status = "";
    const id = messages?.id;
    let existingDoc = await Whatsapp.findOne({ From: messages?.from });

    /* const newMessage = {
      timestamp,
      body,
      status,
      id,
      userType,
      statusId,
      replyId,
    }; */

    const whatsappMessageId = response.data.messages[0].id;
    console.log(`📤 Flow message sent - ID: ${whatsappMessageId}`);
    const newMessage = {
      timestamp: Math.floor(Date.now() / 1000).toString(),
      body: `Whatsapp Message`,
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
      pricingUpdated: false,
    };

    if (existingDoc) {
      // Push new message to existing doc
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      //  io.emit("UpdateMsg", data);
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    } else {
      // Create new doc
      const data = await Whatsapp.create({
        profile: profile,
        From: messages?.from,
        lastTimeStamp: timestamp,
        To: value?.metadata?.display_phone_number || "",
        Messages: [newMessage],
        msgCount: [newMessage],
      });
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
      //const data = await existingDoc.save();
      //io.emit("UpdateMsg", data);
      //console.log("EmitSuccess", data);
    }
    return response.data;
  } catch (error) {
    console.error(
      "Error sending message:",
      error.response?.data || error.message
    );
    throw error;
  }
}

const decryptRequest = (body, privatePem) => {
  const { encrypted_aes_key, encrypted_flow_data, initial_vector } = body;

  console.log("Received encrypted data:", {
    encrypted_aes_key_length: encrypted_aes_key.length,
    encrypted_flow_data_length: encrypted_flow_data.length,
    initial_vector_length: initial_vector.length,
  });

  const privateKeyObject = crypto.createPrivateKey({
    key: privatePem,
    format: "pem",
    passphrase: "digi@100",
  });

  const decryptedAesKey = crypto.privateDecrypt(
    {
      key: privateKeyObject,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    Buffer.from(encrypted_aes_key, "base64")
  );

  const flowDataBuffer = Buffer.from(encrypted_flow_data, "base64");
  const initialVectorBuffer = Buffer.from(initial_vector, "base64");

  const TAG_LENGTH = 16;
  const encrypted_flow_data_body = flowDataBuffer.subarray(0, -TAG_LENGTH);
  const encrypted_flow_data_tag = flowDataBuffer.subarray(-TAG_LENGTH);

  console.log("Decryption components:", {
    iv: initialVectorBuffer.toString("hex"),
    tag: encrypted_flow_data_tag.toString("hex"),
    body_length: encrypted_flow_data_body.length,
  });

  const decipher = crypto.createDecipheriv(
    "aes-128-gcm",
    decryptedAesKey,
    initialVectorBuffer
  );
  decipher.setAuthTag(encrypted_flow_data_tag);

  const decryptedJSONString = Buffer.concat([
    decipher.update(encrypted_flow_data_body),
    decipher.final(),
  ]).toString("utf-8");

  console.log("Complete decrypted string:", decryptedJSONString);

  try {
    const decryptedBody = JSON.parse(decryptedJSONString);
    console.log("Parsed decrypted body:", decryptedBody);
    return {
      decryptedBody,
      aesKeyBuffer: decryptedAesKey,
      initialVectorBuffer,
    };
  } catch (error) {
    console.error("JSON parsing error:", error);
    throw new Error("Failed to parse decrypted data");
  }
};

const encryptResponse = (response, aesKeyBuffer, initialVectorBuffer) => {
  // Flip the initialization vector
  const flipped_iv = [];
  for (const pair of initialVectorBuffer.entries()) {
    flipped_iv.push(~pair[1]);
  }
  // Encrypt the response data
  const cipher = crypto.createCipheriv(
    "aes-128-gcm",
    aesKeyBuffer,
    Buffer.from(flipped_iv)
  );
  return Buffer.concat([
    cipher.update(JSON.stringify(response), "utf-8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
};

module.exports = { 
    encryptResponse,
    decryptRequest,
    sendWhatsAppMessage, 
};
 


