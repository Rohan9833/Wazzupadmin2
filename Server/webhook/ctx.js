// webhook/ctx.js — the single context object passed to every webhook handler (phase 2d).
// No behaviour change: it only carries values the old giant function had in scope.
// Handlers return 'exit' (bare return in the old code: leave the webhook, no HTTP
// response) or 'responded' (a res.status().send() in the old code). Anything else
// (undefined) means fall through to the next handler, exactly as the old code did.
const EXIT = 'exit';
const RESPONDED = 'responded';

const makeCtx = ({ req, res, io, value, messages, statuses, from, mode, isCompany,
  ACTIVE_PHONE_ID, ACTIVE_TOKEN, ACTIVE_SYSTEMTOKEN, MrModel, Whatsapp, DoctorConsent, tenant }) => ({
  req, res, io, value, messages, statuses, from, mode, isCompany,
  ACTIVE_PHONE_ID, ACTIVE_TOKEN, ACTIVE_SYSTEMTOKEN,
  MrModel, Whatsapp, DoctorConsent,
  // Phase 3 tenant: resolved by incoming phone_number_id (see lib/tenant.js).
  // companySlug/scope are the tenant slug ('demo' | 'company' | <new slug>).
  tenant,
  companySlug: tenant?.slug || 'demo',
  scope: tenant?.slug || 'demo',
  // set by nfmReply.js before dispatching to a per-token handler
  flowName: undefined, flowToken: undefined, parsed: undefined, response: undefined,
  respond(status, body) { this.res.status(status).send(body); return RESPONDED; },
  respondStatus(status) { this.res.sendStatus(status); return RESPONDED; }
});

module.exports = { makeCtx, EXIT, RESPONDED };
