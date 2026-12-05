// webhook/pricing.js — updateMessagePricing + cleanProcessedMessages, moved verbatim
// from webhook.js (phase 2d). No behaviour change. Uses the module-scope Whatsapp
// model (Models/whatsappDataModel), exactly as the originals did.
const Whatsapp = require("../Models/whatsappDataModel");
const socket = require("../WebSocket");

const updateMessagePricing = async (status) => {
  try {
    const messageId = status.id;
    const recipientId = status.recipient_id;
    const messageStatus = status.status;

    console.log(`📊 Processing status for message ${messageId}:`, {
      status: messageStatus,
      recipient: recipientId,
      hasConversation: !!status.conversation,
      hasPricing: !!status.pricing
    });

    // Extract pricing information if available
    const pricingInfo = {
      messageCategory: status.pricing?.category || null,
      isBillable: status.pricing?.billable || false,
      pricingModel: status.pricing?.pricing_model || null,
      conversationOrigin: status.conversation?.origin?.type || null,
      conversationId: status.conversation?.id || null,
      status: messageStatus,
      pricingUpdated: true
    };

    // Determine if message is free
    if (pricingInfo.messageCategory === 'service' ||
        pricingInfo.conversationOrigin === 'user_initiated' ||
        !pricingInfo.isBillable) {
      pricingInfo.isFreeMessage = true;
      pricingInfo.messageCharge = 0;
    } else {
      pricingInfo.isFreeMessage = false;
      // Calculate charge based on category (India pricing)
      switch(pricingInfo.messageCategory) {
        case 'marketing':
          pricingInfo.messageCharge = 0.85;
          break;
        case 'utility':
          pricingInfo.messageCharge = 0.25;
          break;
        case 'authentication':
          pricingInfo.messageCharge = 0.35;
          break;
        default:
          pricingInfo.messageCharge = 0;
      }
    }

    //console.log(`💰 Pricing info:`, pricingInfo);

    // 🔥 UPDATE MESSAGE IN DATABASE
    const updateResult = await Whatsapp.findOneAndUpdate(
      {
        'Messages.id': messageId
      },
      {
        $set: {
          'Messages.$[msg].status': pricingInfo.status,
          'Messages.$[msg].messageCategory': pricingInfo.messageCategory,
          'Messages.$[msg].isBillable': pricingInfo.isBillable,
          'Messages.$[msg].conversationOrigin': pricingInfo.conversationOrigin,
          'Messages.$[msg].conversationId': pricingInfo.conversationId,
          'Messages.$[msg].pricingModel': pricingInfo.pricingModel,
          'Messages.$[msg].isFreeMessage': pricingInfo.isFreeMessage,
          'Messages.$[msg].messageCharge': pricingInfo.messageCharge,
          'Messages.$[msg].pricingUpdated': pricingInfo.pricingUpdated
        }
      },
      {
        arrayFilters: [{ 'msg.id': messageId }],
        new: true
      }
    );

    if (updateResult) {
      console.log(`✅ Message ${messageId} updated with pricing info`);

      // 🔥 EMIT SOCKET EVENT TO UPDATE FRONTEND
      const io = socket.getIo();
      io.emit("MessagePricingUpdated", {
        messageId: messageId,
        recipientId: recipientId,
        pricing: pricingInfo
      });
      io.emit("UpdateMsg", updateResult);
    } else {
      console.log(`⚠️ Message ${messageId} not found in database`);
    }

  } catch (error) {
    console.error(`❌ Error updating message pricing for ${status?.id}:`, error);
  }
};

const cleanProcessedMessages = () => {
  if (global.processedMessages.size > 100) {
    const entries = Array.from(global.processedMessages);
    entries.slice(0, entries.length - 50).forEach(entry =>
      global.processedMessages.delete(entry)
    );
  }
};

module.exports = { updateMessagePricing, cleanProcessedMessages };
