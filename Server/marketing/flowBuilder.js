// marketing/flowBuilder — split from AdminController (phase 2, no behaviour change)
const AdminModel = require("../Models/AdminModel");
const FlowModel = require("../Models/FlowModel");


function validateFlow(nodes, edges) {
  const warnings = [];
  const startNodes = nodes.filter((n) => n.type === "start");
  if (startNodes.length !== 1)
    warnings.push(
      `Flow should have exactly one Start node (found ${startNodes.length}).`
    );

  // Reachability
  const startId = startNodes[0]?.id;
  if (startId) {
    const adj = new Map();
    for (const e of edges) {
      if (!adj.has(e.source)) adj.set(e.source, []);
      adj.get(e.source).push(e.target);
    }
    const seen = new Set([startId]);
    const q = [startId];
    while (q.length) {
      const v = q.shift();
      for (const w of adj.get(v) || [])
        if (!seen.has(w)) {
          seen.add(w);
          q.push(w);
        }
    }
    const unreachable = nodes.filter((n) => !seen.has(n.id));
    if (unreachable.length)
      warnings.push(
        `Unreachable nodes: ${unreachable
          .map((n) => `${n.type}(${n.id})`)
          .join(", ")}`
      );
  }

  // WA specific
  for (const n of nodes) {
    if (n.type === "wa_buttons") {
      const opts = n.data?.options || [];
      if (opts.length === 0 || opts.length > 3)
        warnings.push(`WA Buttons ${n.id} must have 1–3 options.`);
      for (const o of opts) {
        if ((o.title || "").length > 20)
          warnings.push(`Button title too long in ${n.id}: "${o.title}"`);
        const has = edges.some(
          (e) => e.source === n.id && e.sourceHandle === o.id
        );
        if (!has)
          warnings.push(
            `Buttons ${n.id} option "${o.title}" is not connected.`
          );
      }
    }
    if (n.type === "wa_list") {
      const btn = n.data?.buttonText || "";
      if (!btn || btn.length > 20)
        warnings.push(`WA List ${n.id} button text required (≤20 chars).`);
      for (const s of n.data?.sections || [])
        if ((s.rows || []).length > 10)
          warnings.push(`WA List section "${s.title}" exceeds 10 rows.`);
    }
    if (n.type === "wa_template") {
      if (!n.data?.name) warnings.push(`Template ${n.id} needs a name.`);
      const buttons = n.data?.buttons || [];
      if (buttons.length > 3) warnings.push(`Template ${n.id} max 3 buttons.`);
    }
  }

  return warnings;
}

const handleAddFlows = async (req, res) => {
  try {
    const { adminId } = req.params;
    const adminExists = await AdminModel.findById(adminId);

    if (!adminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    const { name, description, nodes, edges, webhookUrl } = req.body;

    // Validate flow structure
    const validationWarnings = validateFlow(nodes, edges);

    const flow = await FlowModel.create({
      name,
      description,
      nodes,
      edges,
      adminId,
      webhookUrl,
      isActive: true,
      metadata: { validationWarnings },
    });

    return res.status(200).json({
      success: true,
      message: "Flow Saved Successfully",
      data: flow,
      warnings: validationWarnings,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

Object.assign(module.exports, {
  validateFlow,
  handleAddFlows
});
