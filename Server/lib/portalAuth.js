// lib/portalAuth.js — JWT cookie sessions for the admin portal (NEW, portal chunk 1).
// Cookie name matches the portal frontend's same-origin fetch (credentials: 'same-origin').
// JWT_SECRET must be set in the backend .env; login fails loudly without it
// instead of crashing the whole server at startup.
const jwt = require("jsonwebtoken");
const PortalUser = require("../Models/PortalUser");

const COOKIE = "wp_session";

function jwtSecret() {
  const s = process.env.JWT_SECRET || process.env.PORTAL_JWT_SECRET;
  if (!s) throw new Error("Portal auth is not configured: set JWT_SECRET in the backend .env");
  return s;
}

function issuePortalSession(res, user) {
  const token = jwt.sign(
    { id: String(user._id), role: user.role, companySlug: user.companySlug || "demo" },
    jwtSecret(),
    { expiresIn: "7d" }
  );
  res.cookie(COOKIE, token, {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearPortalSession(res) {
  res.clearCookie(COOKIE, { path: "/" });
}

async function loadPortalUser(id) {
  const u = await PortalUser.findById(id).lean();
  if (!u || u.status !== "active") return null;
  return u;
}

async function portalAuthRequired(req, res, next) {
  try {
    const token = req.cookies && req.cookies[COOKIE];
    if (!token) return res.status(401).json({ error: "Not signed in" });
    const payload = jwt.verify(token, jwtSecret());
    const user = await loadPortalUser(payload.id);
    if (!user) return res.status(401).json({ error: "Not signed in" });
    req.portalUser = user;
    next();
  } catch (e) {
    return res.status(401).json({ error: "Not signed in" });
  }
}

module.exports = { COOKIE, issuePortalSession, clearPortalSession, loadPortalUser, portalAuthRequired };