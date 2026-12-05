// lib/util — split from AdminController (phase 2, no behaviour change)



const normalizeText = (text = "") =>
  text.toLowerCase().replace(/\s+/g, " ").trim();

Object.assign(module.exports, {
  normalizeText
});
