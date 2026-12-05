// lib/flowCrypto — split from AdminController (phase 2, no behaviour change)
const crypto = require("crypto");


// Phase 3: accepts a tenant object ({ privateKey }) or a legacy mode string.
const getPrivateKey = (modeOrTenant) => {
  if (modeOrTenant && typeof modeOrTenant === "object") {
    return modeOrTenant.privateKey || process.env.PRIVATE_KEY;
  }
  return modeOrTenant === "company" ? process.env.COMPANY_PRIVATE_KEY : process.env.PRIVATE_KEY;
};

const decryptRequest = (body, privatePem) => {
  const { encrypted_aes_key, encrypted_flow_data, initial_vector } = body;

  //console.log("Received encrypted data:", {
    //encrypted_aes_key_length: encrypted_aes_key.length,
    //encrypted_flow_data_length: encrypted_flow_data.length,
    //initial_vector_length: initial_vector.length,
  //});

  const privateKeyObject = crypto.createPrivateKey({
    key: privatePem,
    format: "pem",
    ...(privatePem.includes("ENCRYPTED") ? { passphrase: "digi@100" } : {}),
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

 // console.log("Decryption components:", {
   // iv: initialVectorBuffer.toString("hex"),
    //tag: encrypted_flow_data_tag.toString("hex"),
    //body_length: encrypted_flow_data_body.length,
  //});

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

  //console.log("Complete decrypted string:", decryptedJSONString);

  try {
    const decryptedBody = JSON.parse(decryptedJSONString);
    //console.log("Parsed decrypted body:", decryptedBody);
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

Object.assign(module.exports, {
  getPrivateKey,
  decryptRequest,
  encryptResponse
});
