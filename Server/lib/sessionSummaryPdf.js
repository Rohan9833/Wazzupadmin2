// lib/sessionSummaryPdf.js — NEW FILE
// Builds the doctor session summary PDF with puppeteer (already in
// package.json) and saves it under public/session-summaries/, which
// index.js serves statically at /. The returned url is what the
// session-end template sends as its Document header.
//
// Needs PUBLIC_BASE_URL in the host .env — the backend's public URL,
// same domain as the webhook URL, no trailing slash. Without it the
// file is still written but url is null and the caller falls back to
// the text summary (no PDF attached).
const fs = require("fs");
const path = require("path");

// NOTE: puppeteer is required lazily inside generateSessionSummaryPdf,
// not at the top — so a host without puppeteer installed only loses the
// PDF (caller falls back to the text summary) instead of crashing this
// module load and taking the whole server down.

const esc = (v) =>
  String(v ?? "-")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const generateSessionSummaryPdf = async ({
  doctor,
  sessionDate,
  startTime,
  endTime,
  screened,
  atRisk,
  patients,
}) => {
  const dir = path.join(__dirname, "..", "public", "session-summaries");
  fs.mkdirSync(dir, { recursive: true });

  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const safeCode = String(doctor.code || "DOC").replace(/[^A-Za-z0-9_-]/g, "");
  const fileName = `Session-Summary-${safeCode}-${stamp}.pdf`;
  const filePath = path.join(dir, fileName);

  const rows = (patients || [])
    .map(
      (p, i) =>
        `<tr><td>${i + 1}</td><td>${esc(p.patientId)}</td><td>${esc(
          (p.type || "").toUpperCase()
        )}</td><td>${esc(p.riskScore != null ? p.riskScore + "%" : "-")}</td><td>${esc(
          p.riskCategory || p.severity || "-"
        )}</td></tr>`
    )
    .join("");

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family:Arial,Helvetica,sans-serif;color:#111b21;margin:0;padding:0}
    h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px}
    p{font-size:13px;line-height:1.6;margin:4px 0}.muted{color:#667085;font-size:12px}
    table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:6px}
    th,td{border:1px solid #ddd;padding:6px 8px;text-align:left}
    th{background:#f0f2f5}.totals{font-size:14px}
  </style></head><body>
    <h1>Doctor Session Summary</h1>
    <p class="muted">Session ended ${esc(sessionDate)} · ${esc(endTime)}</p>
    <h2>Doctor Details</h2>
    <p><b>Name:</b> ${esc(doctor.name)}<br><b>Speciality:</b> ${esc(
    doctor.speciality
  )}<br><b>Mobile:</b> ${esc(doctor.phone)}<br><b>Code:</b> ${esc(doctor.code)}</p>
    <h2>Session Details</h2>
    <p><b>Date:</b> ${esc(sessionDate)}<br><b>Start Time:</b> ${esc(
    startTime
  )}<br><b>End Time:</b> ${esc(endTime)}</p>
    <p class="totals"><b>Total Screened:</b> ${esc(screened)} &nbsp;·&nbsp; <b>At Risk Patients:</b> ${esc(
    atRisk
  )}</p>
    <h2>Patients Screened</h2>
    <table><tr><th>#</th><th>Patient ID</th><th>Assessment</th><th>Risk Score</th><th>Category</th></tr>
    ${rows || '<tr><td colspan="5">No patients screened in this session.</td></tr>'}
    </table>
  </body></html>`;

  const browser = await require("puppeteer").launch({
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });
    await page.pdf({
      path: filePath,
      format: "A4",
      printBackground: true,
      margin: { top: "20mm", bottom: "20mm", left: "15mm", right: "15mm" },
    });
  } finally {
    await browser.close();
  }

  const base = (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
  return {
    fileName,
    filePath,
    url: base ? `${base}/session-summaries/${fileName}` : null,
  };
};

module.exports = { generateSessionSummaryPdf };