// ============================================================
// UNUSED CODE quarantined from AdminController (phase 2).
// Nothing requires this file. It was never referenced by any route,
// webhook path or export (or is an older duplicate definition that was
// overridden by a later one). Delete once you are sure.
// ============================================================

const exec1 = require("util").promisify(require("child_process").exec);

async function sendWhatsAppButtonsWithFooter(to, bodyText, buttons) {
  const response = await axios.post(
    `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
    {
      messaging_product: "whatsapp",
      to,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: bodyText },
        action: { buttons },
        footer: {
          text: "_Digital Solutions for Pharma Marketeers_",
        },
      },
    },
    {
      headers: { Authorization: `Bearer ${systemToken}` },
    }
  );
  return response?.data?.messages[0]?.id;
}

const sendTemplateMessageText = async (to, tempName, langCode, messages) => {
  try {
    const io = socket.getIo();
    const payload = {
      name: `utility_image_${Date.now()}`, // Unique name
      category: "UTILITY",
      language: langCode,
      type: "template",
      messaging_product: "whatsapp",
      to: to,
      template: {
        name: tempName,
        language: {
          code: langCode,
        },
      },
    };

    // 3. Send message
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
    const existingDoc = await Whatsapp.findOne({ From: to });
    const timestamp = messages?.timestamp;
    const userType = "Admin";
    const newMessage = {
      timestamp: timestamp,
      body: "personalizedchatbotwhatsappv2_temp",
      id: messages.id,
      statusId: response?.data?.messages[0]?.id || "",
      userType,
    };
    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
    return true;
  } catch (error) {
    console.error(
      "Error sending template message:",
      error.response?.data || error.message
    );
    // throw error;
  }
};

const handleFlowTrigger = async (
  from,
  userInput,
  messages,
  value,
  statuses,
  io
) => {
  try {
    console.log(`Flow trigger - from: ${from}, userInput: ${userInput}`); // Add this log

    // Find active flows that might be triggered by this input
    const activeFlows = await FlowModel.find({ isActive: true });

    if (!activeFlows || activeFlows.length === 0) {
      return; // No active flows to process
    }

    // Check if user is currently in a flow session
    let userSession = await getUserFlowSession(from);
    console.log(`User session: ${userSession ? "exists" : "not exists"}`); // Add this log

    if (userSession) {
      // User is in an active flow, process the current step
      await processFlowStep(
        userSession,
        userInput,
        from,
        messages,
        value,
        statuses,
        io
      );
    } else {
      // No session: check if user input triggers any flow
      const triggeredFlow = await findTriggeredFlow(activeFlows, userInput);
      if (triggeredFlow) {
        await startFlow(triggeredFlow, from, messages, value, statuses, io);
      }
    }
  } catch (error) {
    console.error("Flow handling error:", error);
    throw error;
  }
};

const findTriggeredFlow = async (flows, userInput) => {
  const input = userInput;

  for (const flow of flows) {
    if (!flow?.isActive) continue;

    // Check flow-level triggers first
    if (flow?.triggerKeywords && flow?.triggerKeywords?.length > 0) {
      const keywords = flow?.triggerKeywords?.map((k) => k);
      if (keywords?.some((keyword) => input?.includes(keyword))) {
        return flow;
      }
    }

    // Check first message node text as trigger
    const firstMessageNode = getFirstMessageNode(flow);
    if (firstMessageNode && firstMessageNode.data?.text) {
      const triggerText = firstMessageNode.data.text;

      // Exact match
      if (input === triggerText) {
        return flow;
      }

      // Contains match (user input contains trigger text)
      if (input?.includes(triggerText)) {
        return flow;
      }

      // Trigger text contains user input (for short responses)
      if (triggerText?.includes(input)) {
        return flow;
      }
    }

    // Default triggers
    const defaultTriggers = ["ascvd"];
    if (defaultTriggers?.includes(input)) {
      return flow;
    }
  }

  return null;
};

const getFirstMessageNode = (flow) => {
  // Find the start node
  const startNode = flow.nodes.find((node) => node.type === "start");
  if (!startNode) return null;

  // Find the edge from start node
  const startEdge = flow.edges.find((edge) => edge.source === startNode.id);
  if (!startEdge) return null;

  // Find the target node of the start edge
  const firstNode = flow.nodes.find((node) => node.id === startEdge.target);

  // If it's a message node, return it
  if (firstNode && firstNode.type === "message") {
    return firstNode;
  }

  return null;
};

const checkTriggerMatch = (flow, userInput) => {
  const input = userInput;

  // Get the first message node text as trigger
  const firstMessageNode = getFirstMessageNode(flow);
  if (firstMessageNode && firstMessageNode.data?.text) {
    const triggerText = firstMessageNode.data.text;
    return input === triggerText || input.includes(triggerText);
  }

  // Default triggers
  const defaultTriggers = ["start", "begin", "help", "menu", "hi", "hello"];
  return defaultTriggers.includes(input);
};

const startFlow = async (flow, from, messages, value, statuses, io) => {
  try {
    // 1. Find the start node
    const startNode = flow.nodes.find((node) => node.type === "start");
    if (!startNode) {
      console.warn("No start node found for flow:", flow._id);
      return;
    }

    // 2. Find the first node after start
    const startEdge = flow.edges.find((edge) => edge.source === startNode.id);
    console.log("StartEdge", startEdge);

    let firstRealNode = null;
    if (startEdge) {
      firstRealNode = flow.nodes.find((node) => node.id === startEdge.target);
    }

    // 3. Create session pointing to the firstRealNode (not the start node)
    await createUserFlowSession(
      from,
      flow._id,
      firstRealNode?.id || startNode.id // fallback to startNode.id if no edge
    );

    // 4. Execute the first node normally
    if (firstRealNode) {
      await executeFlowNode(
        firstRealNode,
        from,
        messages,
        value,
        statuses,
        io,
        flow
      );
    } else {
      // No first node — just end session or send message
      await sendWhatsAppText(
        from,
        "No steps found in this flow.",
        messages,
        statuses
      );
    }
  } catch (error) {
    console.error("Error starting flow:", error);
    throw error;
  }
};

const findStartNode = (nodes, edges) => {
  // Find trigger node first
  const triggerNode = nodes.find(
    (node) => node.type === "trigger" || node.type === "start"
  );

  if (!triggerNode) return null;

  // Find the edge that connects from trigger node
  const outgoingEdge = edges.find((edge) => edge.source === triggerNode.id);

  if (!outgoingEdge) return null;

  // Find the target node
  return nodes.find((node) => node.id === outgoingEdge.target);
};

const executeFlowNode = async (
  node,
  from,
  messages,
  value,
  statuses,
  io,
  flow
) => {
  try {
    // SAFETY CHECK - handle undefined nodes
    if (!node || typeof node !== "object" || !node.type) {
      console.error("Invalid node received:", node);
      console.error("Current flow nodes:", flow.nodes);

      // Try to recover by ending session or finding a valid node
      await sendWhatsAppText(
        from,
        "Something went wrong. Restarting flow.",
        messages,
        statuses
      );
      await endUserFlowSession(from);
      return;
    }
    // Execute the current node
    switch (node.type) {
      case "message":
        await handleMessageNode(node, from, messages, statuses);
        break;
      case "wa_buttons":
        await handleWaButtonsNode(node, from, messages, statuses);
        break;
      case "wa_list":
        await handleWaListNode(node, from, messages, statuses);
        break;
      case "wa_media":
        await handleWaMediaNode(node, from, messages, statuses);
        break;
      case "wa_template":
        await handleWaTemplateNode(node, from, messages, statuses);
        break;
      case "input":
        await handleInputNode(node, from, messages, statuses);
        break;
      case "delay":
        await handleDelayNode(node, from, messages, value, statuses, io, flow);
        break;
      case "condition":
        await handleConditionNode(
          node,
          from,
          messages,
          value,
          statuses,
          io,
          flow
        );
        break;
      case "api":
        await handleApiNode(node, from, messages, value, statuses, io, flow);
        break;
      default:
        break;
        console.log(`Unknown node type: ${node.type}`);
    }

    // Update user session with current node
    await updateUserFlowSession(from, node.id);

    // For non-interactive nodes, automatically proceed to next node
    if (!isInteractiveNode(node)) {
      await proceedToNextNode(node, from, messages, value, statuses, io, flow);
    }
  } catch (error) {
    console.error(`Error executing node ${node.id}:`, error);
    throw error;
  }
};

const isInteractiveNode = (node) => {
  // End nodes don't require user interaction, they terminate the flow
  if (node.type === "end" || node.type === "end_session") {
    return false;
  }

  // These nodes expect user input and should re-prompt on invalid responses
  return ["wa_buttons", "wa_list", "input", "condition", "message"].includes(
    node.type
  );
};

const proceedToNextNode = async (
  currentNode,
  from,
  messages,
  value,
  statuses,
  io,
  flow
) => {
  console.log("inside proceed to next");
  const nextNode = await findNextNode(currentNode, flow.edges, flow.nodes);
  console.log("NextNode", nextNode);
  if (nextNode === "end") {
    // End of flow
    await sendWhatsAppText(
      from,
      "Thank you! Flow completed.",
      messages,
      statuses
    );
    let userSession = await getUserFlowSession(messages.from);
    const response = await axios.post(
      "https://risk.assessment1.digilateral.com/api/ASCVD/calculate-ascvd",
      {
        phone_number: messages.from.slice(2, 12),
        patient_name: userSession?.responses[0]?.answer,
        age: Number(userSession?.responses[1]?.answer),
        gender: userSession?.responses[2]?.answer,
        race: userSession?.responses[3]?.answer,
        total_cholesterol: Number(userSession?.responses[4]?.answer),
        hdl_cholesterol: Number(userSession?.responses[5]?.answer),
        systolic_bp: Number(userSession?.responses[6]?.answer),
        bp_treated: userSession?.responses[7]?.answer === "Yes" ? true : false,
        smoker: userSession?.responses[8]?.answer,
        diabetic: userSession?.responses[9]?.answer === "Yes" ? true : false,
      }
    );
    if (response.status === 201) {
      const pdfG = await axios.get(
        `https://risk.assessment1.digilateral.com/api/ASCVD/generatePdf?id=${response.data.id}`
      );
      console.log("pdf", pdfG.data.fileName);
      const response1 = await axios({
        url: `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
        method: "post",
        headers: {
          Authorization: `Bearer ${systemToken}`,
          "Content-Type": "application/json",
        },
        data: JSON.stringify({
          messaging_product: "whatsapp",
          to: messages.from,
          type: "document",
          document: {
            link: `https://trunk-ripe-refused-yorkshire.trycloudflare.com/pdfs/${pdfG.data.fileName}`,
            filename: pdfG.data.fileName,
          },
        }),
      });
    }
    console.log("SagarRespsThankyou", response);
    await endUserFlowSession(from);
  } else if (nextNode) {
    // Small delay for better user experience
    setTimeout(async () => {
      await executeFlowNode(
        nextNode,
        from,
        messages,
        value,
        statuses,
        io,
        flow
      );
    }, 500);
  } else {
    // No next node found, end session
    await endUserFlowSession(from);
  }
};

const handleMessageNode = async (node, from, messages, statuses) => {
  // CORRECT: Use node.data.text instead of node.data.message
  const messageText = node.data?.text; // Fallback to "Hello" instead of "Hello from flow!"

  if (node.data?.hasButtons) {
    // Send message with buttons
    await sendWhatsAppButtons(
      from,
      messageText,
      node.data.buttons || [],
      messages,
      statuses
    );
  } else {
    // Send simple text message (THIS WILL SEND YOUR ACTUAL FLOW MESSAGE)
    await sendWhatsAppText(from, messageText, messages, statuses);
  }
};

const handleWaButtonsNode = async (node, from, messages, statuses) => {
  const buttons = (node.data?.options || []).map((option) => ({
    type: "reply",
    reply: {
      id: option.id, // Use the actual button ID from your flow
      title: option.title,
    },
  }));

  await sendWhatsAppButtons(
    from,
    node.data?.prompt || "Choose:",
    buttons,
    messages,
    statuses
  );
};

const handleQuestionNode = async (node, from, messages, statuses) => {
  const questionText = node.data?.question || "Please provide your answer:";

  if (node.data?.options) {
    // Send as interactive list or buttons
    const buttons = node.data.options.map((option, index) => ({
      type: "reply",
      reply: {
        id: `option_${index}`,
        title: option.text,
      },
    }));

    await sendWhatsAppButtons(from, questionText, buttons, messages, statuses);
  } else {
    // Send as text question
    await sendWhatsAppText(from, questionText, messages, statuses);
  }
};

const handleConditionNode = async (
  node,
  from,
  messages,
  value,
  statuses,
  io,
  flow
) => {
  // Get user's last response
  const userSession = await getUserFlowSession(from);
  const lastResponse = userSession?.lastResponse;

  // Evaluate condition
  const conditionMet = evaluateCondition(node.data?.condition, lastResponse);

  // Find next node based on condition
  const nextNodeId = conditionMet ? node.data?.trueNext : node.data?.falseNext;
  const nextNode = flow.nodes.find((n) => n.id === nextNodeId);

  if (nextNode) {
    await executeFlowNode(nextNode, from, messages, value, statuses, io, flow);
  }
};

const handleActionNode = async (node, from, messages, value, statuses, io) => {
  const action = node.data?.action;

  switch (action?.type) {
    case "save_data":
      await saveUserData(from, action.data);
      break;
    case "send_notification":
      await sendNotification(action.recipient, action.message);
      break;
    case "trigger_webhook":
      await triggerExternalWebhook(action.webhookUrl, {
        from,
        data: action.data,
      });
      break;
    case "end_conversation":
      await endUserFlowSession(from);
      break;
  }
};

const handleDelayNode = async (
  node,
  from,
  messages,
  value,
  statuses,
  io,
  flow
) => {
  const delay = node.data?.delay || 1000; // Default 1 second

  setTimeout(async () => {
    // Find next node after delay
    const edges = flow.edges.filter((edge) => edge.source === node.id);
    if (edges.length > 0) {
      const nextNode = flow.nodes.find((n) => n.id === edges[0].target);
      if (nextNode) {
        await executeFlowNode(
          nextNode,
          from,
          messages,
          value,
          statuses,
          io,
          flow
        );
      }
    }
  }, delay);
};

const createUserFlowSession = async (
  phoneNumber,
  flowId,
  currentNodeId = null
) => {
  const existingSession = await FlowSessionModel.findOne({ phoneNumber });

  if (existingSession) {
    // ✅ If a session exists, reset it
    existingSession.flowId = flowId;
    existingSession.currentNodeId = currentNodeId;
    existingSession.lastResponse = null;
    existingSession.isComplete = false;
    existingSession.responses = []; // clear old responses
    existingSession.lastActivity = new Date();
    await existingSession.save();
  } else {
    // ✅ Create new
    await FlowSessionModel.create({
      phoneNumber,
      flowId,
      currentNodeId,
      startedAt: new Date(),
      lastResponse: null,
      responses: [],
      isComplete: false,
    });
  }
};

const getUserFlowSession = async (phoneNumber) => {
  return await FlowSessionModel.findOne({ phoneNumber });
};

const updateUserFlowSession = async (phoneNumber, nodeId, response = null) => {
  const update = { currentNodeId: nodeId };
  if (response) {
    update.lastResponse = response;
  }

  await FlowSessionModel.findOneAndUpdate({ phoneNumber }, update);
};

const endUserFlowSession = async (phoneNumber) => {
  await FlowSessionModel.findOneAndUpdate(
    { phoneNumber },
    { isComplete: true }
  );
};

const processFlowStep = async (
  userSession,
  userInput,
  from,
  messages,
  value,
  statuses,
  io
) => {
  try {
    console.log("inside process step");
    if (
      userSession.isComplete === true &&
      userSession.currentNodeId.startsWith("end")
    ) {
      return;
    }

    if (userInput && userInput === "exit") {
      await endUserFlowSession(from);
      return;
    }

    const flow = await FlowModel.findById(userSession.flowId);
    if (!flow) {
      await endUserFlowSession(from);
      return;
    }

    const currentNode = flow.nodes.find(
      (node) => node.id === userSession.currentNodeId
    );
    if (!currentNode) {
      await endUserFlowSession(from);
      return;
    }

    // ✅ for wa_buttons store button id not title
    let storedAnswer = userInput;
    let storedLastResponse;
    if (currentNode.type === "wa_buttons") {
      const matchedOption = currentNode.data.options?.find(
        (opt) => opt.id === userInput
      );

      if (matchedOption) {
        // ✅ store the option title (your own stored title)
        storedAnswer = matchedOption.title;
        storedLastResponse = matchedOption.id;
      }
    }
    console.log("currentNode", currentNode);
    console.log("btn", userInput);
    await FlowSessionModel.findOneAndUpdate(
      { phoneNumber: from },
      {
        currentNodeId: currentNode.id,
        lastResponse: storedLastResponse,
        lastActivity: new Date(),
        $push: {
          responses: {
            nodeId: currentNode.id,
            question: currentNode.data?.text || currentNode.data?.prompt || "",
            answer: storedLastResponse || storedAnswer, // ✅ store ID here
          },
        },
      }
    );

    const nextNode = await findNextNode(
      currentNode,
      flow.edges,
      flow.nodes,
      storedLastResponse
    );
    console.log("NextNode", nextNode);
    if (nextNode === "end") {
      await sendWhatsAppText(
        from,
        "Thank you! Flow completed.",
        messages,
        statuses
      );
      const response = await axios.post(
        "https://trunk-ripe-refused-yorkshire.trycloudflare.com/api/ASCVD/calculate-ascvd",
        {
          phone_number: messages.from.slice(2, 12),
          patient_name: userSession?.responses[0]?.answer,
          age: Number(userSession?.responses[1]?.answer),
          gender: userSession?.responses[2]?.answer,
          race: userSession?.responses[3]?.answer,
          total_cholesterol: Number(userSession?.responses[4]?.answer),
          hdl_cholesterol: Number(userSession?.responses[5]?.answer),
          systolic_bp: Number(userSession?.responses[6]?.answer),
          bp_treated:
            userSession?.responses[7]?.answer === "Yes" ? true : false,
          smoker: userSession?.responses[8]?.answer,
          diabetic: userSession?.responses[9]?.answer === "Yes" ? true : false,
        }
      );
      if (response.status === 201) {
        const pdfG = await axios.get(
          `https://trunk-ripe-refused-yorkshire.trycloudflare.com/api/ASCVD/generatePdf?id=${response.data.id}`
        );
        console.log("pdf", pdfG.data.fileName);
        const response1 = await axios({
          url: `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`,
          method: "post",
          headers: {
            Authorization: `Bearer ${systemToken}`,
            "Content-Type": "application/json",
          },
          data: JSON.stringify({
            messaging_product: "whatsapp",
            to: messages.from,
            type: "document",
            document: {
              link: `https://trunk-ripe-refused-yorkshire.trycloudflare.com/pdfs/${pdfG.data.fileName}`,
              filename: pdfG.data.fileName,
            },
          }),
        });
      }
      await endUserFlowSession(from);
    } else if (nextNode) {
      await executeFlowNode(
        nextNode,
        from,
        messages,
        value,
        statuses,
        io,
        flow
      );
    } else {
      await executeFlowNode(
        currentNode,
        from,
        messages,
        value,
        statuses,
        io,
        flow
      );
    }
  } catch (error) {
    console.error("Error processing flow step:", error);
    await endUserFlowSession(from);
  }
};

const findNextNode = async (currentNode, edges, nodes, userInput = null) => {
  // Find edges that originate from current node
  const outgoingEdges = edges.filter((edge) => edge.source === currentNode.id);

  if (outgoingEdges.length === 0) {
    return "end"; // End of flow
  }

  // SPECIAL HANDLING FOR INTERACTIVE NODES
  if (currentNode.type === "wa_buttons" && userInput) {
    // Look for edge with sourceHandle matching the button ID
    const buttonEdge = outgoingEdges.find(
      (edge) => edge.sourceHandle === userInput
    );

    if (buttonEdge) {
      return nodes.find((node) => node.id === buttonEdge.target);
    }

    // NO MATCHING BUTTON FOUND - return null to trigger re-send
    return null;
  }

  if (currentNode.type === "condition" && userInput) {
    // Handle condition nodes based on user input
    for (const edge of outgoingEdges) {
      if (edge.data?.condition) {
        if (evaluateCondition(edge.data.condition, userInput)) {
          return nodes.find((node) => node.id === edge.target);
        }
      }
    }

    // NO CONDITION MATCHED - return null to trigger re-send
    return null;
  }

  // For input nodes, always take the first edge (any input is valid)
  if (currentNode.type === "input" && outgoingEdges.length === 1) {
    return nodes.find((node) => node.id === outgoingEdges[0].target);
  }

  // For non-interactive nodes, just take the first edge
  if (outgoingEdges.length === 1) {
    return nodes.find((node) => node.id === outgoingEdges[0].target);
  }

  // Default to first edge if no conditions match
  return nodes.find((node) => node.id === outgoingEdges[0].target);
};

const saveUserData = async (phoneNumber, data) => {
  // Implement based on your data model
  // Could save to user profile, session data, etc.
  console.log(`Saving data for ${phoneNumber}:`, data);
};

const sendNotification = async (recipient, message) => {
  // Implement notification logic
  console.log(`Notification to ${recipient}: ${message}`);
};

const triggerExternalWebhook = async (webhookUrl, data) => {
  if (!webhookUrl) return;

  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  } catch (error) {
    console.error("Webhook trigger error:", error);
  }
};

const sendTemplateMessage = async (to, tempName, langCode) => {
  try {
    const payload = {
      name: `utility_image_${Date.now()}`, // Unique name
      category: "UTILITY",
      language: langCode,
      type: "template",
      messaging_product: "whatsapp",
      to: to,
      template: {
        name: tempName,
        language: {
          code: langCode,
        },
        // components: [
        //   {
        //     type: "body",
        //     parameters: [
        //       { type: "text", text: "User" }, // {{1}}
        //       { type: "text", text: "12345" }, // {{2}}
        //     ],
        //   },
        // ],
      },
    };

    // 3. Send message
    const response = await axios.post(
      `https://graph.facebook.com/v22.0/${PHONE_ID}/messages`,
      payload,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      }
    );

    console.log("Response", response?.data?.messages[0]);
    return true;
  } catch (error) {
    console.error(
      "Error sending template message:",
      error.response?.data || error.message
    );
    // throw error;
  }
};

function exportToMetaMessages(nodes, edges) {
  // Simple linear traversal for demo (first outgoing edge). For branches, include edge labels in your runtime.
  const start = nodes.find((n) => n.type === "start");
  if (!start) return { messages: [], schema: {} };
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source).push(e);
  }
  const ordered = [];
  let cur = start.id;
  const seen = new Set();
  let guard = 0;
  while (cur && guard++ < 999) {
    const node = nodes.find((n) => n.id === cur);
    if (!node) break;
    if (seen.has(cur) && node.type !== "end_session") break;
    seen.add(cur);
    ordered.push(node);
    const e = (adj.get(cur) || [])[0];
    cur = e?.target;
  }

  const messages = [];
  for (const n of ordered) {
    if (n.type === "message")
      messages.push({ type: "text", text: { body: n.data.text || "" } });
    if (n.type === "wa_buttons")
      messages.push({
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: n.data.prompt || "" },
          action: {
            buttons: (n.data.options || []).slice(0, 3).map((o) => ({
              type: "reply",
              reply: { id: o.id, title: (o.title || "").slice(0, 20) },
            })),
          },
        },
      });
    if (n.type === "wa_list")
      messages.push({
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: n.data.body || "" },
          action: {
            button: n.data.buttonText || "View",
            sections: (n.data.sections || []).map((s) => ({
              title: s.title,
              rows: (s.rows || [])
                .slice(0, 10)
                .map((r) => ({ id: r.id, title: r.title })),
            })),
          },
        },
      });
    if (n.type === "wa_media")
      messages.push({
        type: n.data.mediaType || "image",
        [n.data.mediaType || "image"]: {
          link: n.data.url,
          caption: n.data.caption,
        },
      });
    if (n.type === "wa_template")
      messages.push({
        type: "template",
        template: {
          name: n.data.name,
          language: { code: n.data.language || "en_US" },
          components: [
            ...(n.data.headerType && n.data.headerType !== "none"
              ? [{ type: "header", format: n.data.headerType.toUpperCase() }]
              : []),
            {
              type: "body",
              parameters: (n.data.bodyParams || []).map((p) => ({
                type: "text",
                text: `{{${p}}}`,
              })),
            },
            ...((n.data.buttons || []).length
              ? [{ type: "button", sub_type: "quick_reply", index: 0 }]
              : []),
          ],
        },
      });
    if (n.type === "end_session")
      messages.push({ type: "text", text: { body: "[Session Ended]" } });
  }

  const schema = {
    nodes: nodes.map((n) => ({ id: n.id, type: n.type, data: n.data })),
    edges,
  };
  return { messages, schema };
}

function formatDate(date) {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}

function formatTime(date) {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

// [superseded duplicate]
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
          imgKey = response.TemplateName;
          const localPath = path.join(__dirname, "../s3_uploads", imgKey);
          const mimeTypes = {
            IMAGE: "image/jpeg",
            VIDEO: "video/mp4",
            DOCUMENT: "application/pdf",
          };

          if (fs.existsSync(localPath)) {
            console.log(`Using existing file for retry: ${imgKey}`);
            mediaId = await uploadMediaWithVerification1(
              localPath,
              mimeTypes[format]
            );
          } else {
            console.log(`Downloading file for retry: ${imgKey}`);
            const mediaUrl = `${"https://febutazchampions.digilateral.com"}/s3_uploads/${
              response.MediaUrl
            }`;
            const downloadedPath = await downloadMediaToLocal1(
              mediaUrl,
              format.toLowerCase(),
              imgKey
            );
            mediaId = await uploadMediaWithVerification1(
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

// [superseded duplicate]
function chunkArray(array, size) {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

// [superseded duplicate]
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function logMemoryUsage() {
  const used = process.memoryUsage();
  console.log(
    `Memory Usage: RSS: ${Math.round(
      used.rss / 1024 / 1024
    )}MB, Heap: ${Math.round(used.heapUsed / 1024 / 1024)}MB`
  );
}

async function processRetryContact(
  contact,
  campaign,
  templateDetails,
  languageCode,
  mediaInfo,
  io
) {
  let statusId = null;
  let messageStatus = "sent";
  let failureReason = null;

  // Build payload (same as processSingleContactOptimized)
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

  // Add header media if exists
  if (mediaInfo.mediaId && mediaInfo.format) {
    const headerComponent = { type: "header", parameters: [] };
    switch (mediaInfo.format) {
      case "IMAGE":
        headerComponent.parameters.push({
          type: "image",
          image: { id: mediaInfo.mediaId },
        });
        break;
      case "VIDEO":
        headerComponent.parameters.push({
          type: "video",
          video: { id: mediaInfo.mediaId },
        });
        break;
      case "DOCUMENT":
        headerComponent.parameters.push({
          type: "document",
          document: { id: mediaInfo.mediaId, filename: "document.pdf" },
        });
        break;
    }
    payload.template.components.push(headerComponent);
  }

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
    statusId = response?.data?.messages[0]?.id;
    console.log(`✓ Retry sent to ${contact}`);
  } catch (err) {
    console.log(`✗ Retry failed for ${contact}:`, err.message);
    messageStatus = "failed";
    failureReason = "API Error";
  }

  // ✅ Update existing campaign record instead of pushing duplicate
  await CampaignModel.updateOne(
    { CampainName: campaign.CampainName, "CampaignDetails.ContactNo": contact },
    {
      $set: {
        "CampaignDetails.$.status": messageStatus,
        "CampaignDetails.$.FailureReason": failureReason,
        "CampaignDetails.$.statusId": statusId,
        "CampaignDetails.$.timestamp": Math.floor(Date.now() / 1000).toString(),
      },
    }
  );

  // Also update Whatsapp & Messages collections
  await updateWhatsappRecordOptimized(
    contact,
    campaign,
    statusId,
    messageStatus,
    failureReason,
    io
  );

  if (messageStatus === "sent") {
    await createMessageRecordOptimized(
      contact,
      campaign,
      mediaInfo.imgKey,
      mediaInfo.tempName,
      templateDetails,
      statusId,
      io
    );
  }
}

function logRetryMemoryUsage(operation = "") {
  const used = process.memoryUsage();
  console.log(
    `${operation} Memory Usage: RSS: ${Math.round(
      used.rss / 1024 / 1024
    )}MB, Heap: ${Math.round(used.heapUsed / 1024 / 1024)}MB`
  );
}

async function retrySendingCampaignsWithTracking(
  CampainName,
  FailedContactNo,
  maxRetryAttempts = 3
) {
  console.log(
    `Starting retry for campaign: ${CampainName} with ${FailedContactNo.length} failed contacts`
  );
  logRetryMemoryUsage("Retry Start");

  try {
    const result = await retrySendingCampaigns(CampainName, FailedContactNo);
    logRetryMemoryUsage("Retry Complete");
    return result;
  } catch (error) {
    console.error("Retry campaign failed:", error);
    logRetryMemoryUsage("Retry Error");
    throw error;
  }
}

async function sendBulkWhatsAppMessages() {
  try {
    const io = socket.getIo();
    // 1. Load Excel file
    const workbook = XLSX.readFile("Test1.xlsx");
    const contacts = XLSX.utils.sheet_to_json(
      workbook.Sheets[workbook.SheetNames[0]]
    );

    // 2. Process each contact
    for (const [index, contact] of contacts.entries()) {
      try {
        const payload = {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: `91${contact.Phone}`, // Assuming 'Phone' column exists
          type: "template",
          template: {
            name: "translate11_languages",
            language: { code: "en_US" },
            components: [
              {
                type: "header",
                parameters: [
                  {
                    type: "image",
                    image: {
                      link: "https://digilateral.com/images/translate_on_us.jpg", // default image URL here
                    },
                  },
                ],
              },
            ],
          },
        };

        // 3. Send message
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

        console.log("Response", response?.data?.messages[0]);

        const timestamp = Math.floor(Date.now() / 1000).toString();
        const messageId = `local_${Date.now()}`;

        const newMessage = {
          timestamp: timestamp,
          body: "translate11_languages Template",
          id: messageId,
          userType: "Admin",
          statusId: response?.data?.messages[0]?.id,
        };

        console.log("Replay", newMessage);

        // Check if a record already exists for this recipient
        let existingDoc = await Whatsapp.findOne({
          From: `${contact.Phone}`,
        });

        if (existingDoc) {
          existingDoc.lastTimeStamp = timestamp;
          existingDoc.Messages.push(newMessage);
          existingDoc.adminReadLast = true;
          //  existingDoc.msgCount.push(newMessage);
          const data = await existingDoc.save();
          io.emit("UpdateMsg", data);
          io.emit("StatusChange", data);
        } else {
          const data = await Whatsapp.create({
            From: `${contact.Phone}`,
            To: "919820770814",
            Messages: [newMessage],
            lastTimeStamp: timestamp,
            // msgCount: [newMessage]
          });
          io.emit("UpdateMsg", data);
          io.emit("StatusChange", data);
        }

        console.log(
          `Sent to ${contact.Phone} (${index + 1}/${contacts.length})`
        );

        // 4. Respect rate limits (~50 messages/second)
        if ((index + 1) % 50 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      } catch (error) {
        console.error(
          `Failed to send to ${contact.Phone}:`,
          error.response?.data || error.message
        );
      }
    }
  } catch (error) {
    console.error("Error processing Excel file:", error);
  }
}

const saveHierarchicalListMessage = async (
  recipientPhoneNumber,
  profile,
  bodyText,
  statusId
) => {
  try {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const newMessage = {
      timestamp,
      body: "**$$Interactive Assessment Menu$$**",
      status: "",
      userType: "Admin",
      statusId: statusId || "",
      interactiveMsg: {
        type: "list",
        body: { text: bodyText },
        listType: "assessment_menu",
      },
    };

    let existingDoc = await Whatsapp.findOne({ From: recipientPhoneNumber });
    if (existingDoc) {
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      existingDoc.profile = profile;
      const data = await existingDoc.save();
      socket.getIo().emit("UpdateMsg", data);
      socket.getIo().emit("StatusChange", data);
    } else {
      const data = await Whatsapp.create({
        profile,
        From: recipientPhoneNumber,
        lastTimeStamp: timestamp,
        To: recipientPhoneNumber,
        Messages: [newMessage],
        msgCount: [newMessage],
      });
      socket.getIo().emit("UpdateMsg", data);
      socket.getIo().emit("StatusChange", data);
    }
  } catch (error) {
    console.error("Error saving hierarchical list message:", error);
  }
};

const LESIO_ERROR_TEXT =
  "Something went wrong, please try again.";
