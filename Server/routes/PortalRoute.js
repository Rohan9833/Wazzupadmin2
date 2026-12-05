// routes/PortalRoute.js — admin portal API (NEW, portal chunk 1).
// Mounted at /api in index.js: /api/auth/*, /api/meta/*, /api/companies*.
// Chunk 1 only: auth + meta + companies (read). Dashboard / live / consents /
// doctors / reports / messages / usage + the empty-safe extras land in later chunks.
// Do NOT also mount the old AdminDashboardRoute — it defines GET /api/dashboard
// with a different shape, and the two would collide.
const express = require("express");
const router = express.Router();
const C = require("../Controllers/PortalController");
const { portalAuthRequired } = require("../lib/portalAuth");

const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.post("/auth/login", ah(C.login));
router.post("/auth/otp/request", ah(C.requestOtp));
router.post("/auth/otp/verify", ah(C.verifyOtp));
router.post("/auth/logout", C.logout);
router.get("/auth/me", portalAuthRequired, ah(C.me));
router.post("/auth/password", portalAuthRequired, ah(C.changePassword));

router.get("/meta/assessment-types", portalAuthRequired, ah(C.assessmentTypes));
router.get("/meta/territories/tree", portalAuthRequired, ah(C.territoriesTree));
router.get("/meta/territories/children", portalAuthRequired, ah(C.territoriesChildren));
router.get("/meta/mrs", portalAuthRequired, ah(C.mrs));
router.get("/meta/companies", portalAuthRequired, ah(C.listCompanies));
router.get("/meta/company/:id/brand", portalAuthRequired, ah(C.companyBrand));

router.get("/companies", portalAuthRequired, ah(C.listCompanies));
router.post("/portal-hooks/qr", ah(C.qrHook));
router.post("/companies", portalAuthRequired, ah(C.createCompanyNotReady));
router.get("/companies/:id", portalAuthRequired, ah(C.getCompany));
router.put("/companies/:id", portalAuthRequired, ah(C.updateCompany));
router.put("/companies/:id/settings", portalAuthRequired, ah(C.updateCompanySettings));
router.get("/report-schedule", portalAuthRequired, ah(C.reportSchedule));
router.get("/report-schedule/deliveries", portalAuthRequired, ah(C.reportScheduleDeliveries));
router.put("/report-schedule", portalAuthRequired, ah(C.reportScheduleNotReady));
router.post("/report-schedule/test", portalAuthRequired, ah(C.reportScheduleNotReady));
router.put("/report-schedule/exceptions", portalAuthRequired, ah(C.reportScheduleNotReady));
router.delete("/report-schedule/exceptions/:userId", portalAuthRequired, ah(C.reportScheduleNotReady));

// Chunk 2a: dashboard + live (read from live Wazzup data) + empty-safe stubs.
router.get("/dashboard", portalAuthRequired, ah(C.dashboard));
router.get("/live/status", portalAuthRequired, ah(C.liveStatus));
router.get("/live/feed", portalAuthRequired, ah(C.liveFeed));
router.get("/live/stream", portalAuthRequired, C.liveStream);
router.get("/risk-cutoffs", portalAuthRequired, ah(C.riskCutoffs));
router.put("/risk-cutoffs/:code", portalAuthRequired, ah(C.riskCutoffNotReady));
router.post("/risk-cutoffs/:code/reset", portalAuthRequired, ah(C.riskCutoffNotReady));
router.get("/risk-cutoffs/template", portalAuthRequired, ah(C.riskCutoffNotReady));
router.get("/usage/alerts", portalAuthRequired, ah(C.usageAlerts));
router.post("/usage/alerts/:id/ack", portalAuthRequired, ah(C.usageAlertAck));

// Chunk 2b: consents / doctors / reports (read from live Wazzup data).
// Revoke is real (DB-only); resend + doctor add + ask-consent are chunk 3.
router.get("/consents", portalAuthRequired, ah(C.listConsents));
router.post("/consents/:id/resend", portalAuthRequired, ah(C.consentNotReady));
router.post("/consents/:id/revoke", portalAuthRequired, ah(C.revokeConsent));
router.get("/doctors", portalAuthRequired, ah(C.listDoctors));
router.post("/doctors", portalAuthRequired, ah(C.doctorNotReady));
router.post("/doctors/:id/consent", portalAuthRequired, ah(C.doctorNotReady));
router.get("/reports/qr-summary", portalAuthRequired, ah(C.qrSummary));
router.get("/reports", portalAuthRequired, ah(C.listReports));
router.get("/reports/:id", portalAuthRequired, ah(C.getReport));
router.get("/reports/:id/qr.png", portalAuthRequired, ah(C.reportQrPng));

// Chunk 2c: messages + usage (read from live Wazzup data).
// Sending a reply is chunk 3; top-ups are chunk 4.
router.get("/messages/stats", portalAuthRequired, ah(C.messageStats));
router.get("/messages/contacts", portalAuthRequired, ah(C.listMessageContacts));
router.get("/messages/thread", portalAuthRequired, ah(C.messageThread));
router.get("/messages", portalAuthRequired, ah(C.listMessages));
router.post("/messages/send", portalAuthRequired, ah(C.messageSendNotReady));
router.get("/usage/all", portalAuthRequired, ah(C.usageAll));
router.get("/usage", portalAuthRequired, ah(C.usage));
router.post("/usage/topup", portalAuthRequired, ah(C.usageTopupNotReady));

// Chunk 2d: users + audit. Upload stays a 501 (chunk 4).
router.get("/users/template", portalAuthRequired, ah(C.uploadNotReady));
router.post("/users/upload/preview", portalAuthRequired, ah(C.uploadNotReady));
router.post("/users/upload/commit", portalAuthRequired, ah(C.uploadNotReady));
router.get("/users/uploads", portalAuthRequired, ah(C.uploadNotReady));
router.get("/users", portalAuthRequired, ah(C.listUsers));
router.post("/users", portalAuthRequired, ah(C.createUser));
router.get("/users/:id", portalAuthRequired, ah(C.getUser));
router.put("/users/:id", portalAuthRequired, ah(C.updateUser));
router.post("/users/:id/status", portalAuthRequired, ah(C.setUserStatus));
router.post("/users/:id/reset-password", portalAuthRequired, ah(C.resetUserPassword));
router.get("/audit", portalAuthRequired, ah(C.listAudit));

module.exports = router;