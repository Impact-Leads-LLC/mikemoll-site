// Generic Vercel serverless function: registers a lead from ANY site form into
// the CRM. One endpoint serves every form. Each form passes a `formId`, which
// is also its form slug in the CRM, so the id IS the route and no mapping
// table is needed.
//
// GoHighLevel was the original destination and ran the lead-magnet sequences.
// Those sequences now live in the CRM, so GHL has been removed rather than
// left running alongside: two systems holding the same people is how they
// drift apart, and a contact record nobody reads is worse than none.
//
// What the CRM owns that this file used to: tags (per form, in the CRM's own
// form configuration) and custom fields (mapped from answers). This file no
// longer decides either. It validates the visitor, shapes the answers, and
// hands them over.

const CRM_URL = (process.env.CRM_URL || 'https://coaching-crm-tau.vercel.app').replace(/\/+$/, '');

// The forms this endpoint will accept. The CRM holds the same slugs and owns
// what each one tags; this list exists so an unknown id is refused here rather
// than travelling. 'linkedin-leads' and 'podcast-guesting' were retired in
// September 2026 -- their pages are gone and both paths redirect, so the ids
// are deliberately absent.
const FORM_IDS = new Set([
  'podcast-workshop',
  'workshop-recording',
  'consulting-application',
  'podcast-guest',
  'newsletter',
  'training-library',
  'training-engagement',
  'claude-basics',
  'mastermind-application',
]);

// Only keys shaped like a CRM answer key can be answers at all; the CRM drops
// any key the form does not define, so sending a few extra is harmless.
const ANSWER_KEY = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const NOT_AN_ANSWER = new Set([
  'formid', 'email', 'name', 'first_name', 'phone', 'website_url', 'renderedat',
  'visitorid', 'utm', 'operationkey',
]);

function answersFrom(body) {
  const answers = {};
  for (const [key, value] of Object.entries(body)) {
    if (NOT_AN_ANSWER.has(key.toLowerCase()) || !ANSWER_KEY.test(key)) continue;
    if (value == null || String(value).trim() === '') continue;
    answers[key] = String(value).trim().slice(0, 5000);
  }
  return answers;
}

// The browser's site-visit key from /visits.js, so the CRM can attach the
// pages this visitor read to the contact the form creates. Anything that is
// not a UUID is dropped rather than sent: the CRM refuses the whole request
// over a malformed key, and a lost lead is worse than a lost history.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function visitorFrom(value) {
  return typeof value === 'string' && UUID.test(value) ? value : null;
}

// The campaign the visitor landed with, as the CRM stores it: the five utm_*
// keys and nothing else.
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
function campaignFrom(utm) {
  const campaign = {};
  if (!utm || typeof utm !== 'object') return campaign;
  for (const key of UTM_KEYS) {
    const value = utm[key];
    if (typeof value === 'string' && value.trim() !== '') campaign[key] = value.trim().slice(0, 200);
  }
  return campaign;
}

// The CRM only accepts E.164. A number it would reject is dropped rather than
// guessed at -- a wrong country code is worse than no number.
function e164(phone) {
  const digits = String(phone || '').replace(/[\s().-]/g, '');
  return /^\+[0-9]{8,15}$/.test(digits) ? digits : null;
}

// Persistence is confirmed only by the documented typed submission receipt.
// Network failures or malformed acknowledgements are UNKNOWN, not proof of a
// rejected write. No upstream response text or submitted values are logged.
async function sendToCrm(formId, body, { email, firstName, phone, clientIp, userAgent }) {
  const response = await fetch(`${CRM_URL}/api/forms/${encodeURIComponent(formId)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // So the CRM rate-limits the visitor, not this function.
      ...(clientIp ? { 'X-Forwarded-For': clientIp } : {}),
    },
    body: JSON.stringify({
      ...(body.operationKey ? { operationKey: body.operationKey } : {}),
      name: firstName || email.split('@')[0],
      email,
      phone: e164(phone),
      answers: answersFrom(body),
      sourceUrl: String(body.sourceUrl || body.source_url || '').trim() || null,
      utm: campaignFrom(body.utm),
      visitorId: visitorFrom(body.visitorId),
      clientIp: clientIp || null,
      userAgent: userAgent || null,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error('crm response unconfirmed');
  }
  // HTTP200 alone cannot establish persistence. The CRM's documented
  // success envelope is {ok:true,result:{...}}. Refuse an ambiguous body.
  const data = await response.json().catch(() => null);
  if (!data || Array.isArray(data) || data.ok !== true || !data.result || Array.isArray(data.result) || typeof data.result !== 'object') throw new Error('crm acknowledgement invalid');
  if (body.operationKey && data.result.operationKey !== body.operationKey) throw new Error('crm operation mismatch');
  const eventId = data.result.eventId;
  if (typeof eventId !== 'string' || !UUID.test(eventId)) throw new Error('crm receipt invalid');
  return eventId;
}

export function createHandler(defaultFormId) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(200).json({protocol:'form-operation-v1',operationKeys:process.env.CRM_OPERATION_KEYS==='true'});
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ ok: false, error: 'Method not allowed' });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    body = body || {};

    if (body.operationKey !== undefined && (typeof body.operationKey !== 'string' || !UUID.test(body.operationKey))) return res.status(400).json({ok:false,error:'Invalid operation key'});
    if (body.operationKey !== undefined && process.env.CRM_OPERATION_KEYS !== 'true') return res.status(409).json({ok:false,error:'Operation keys are not enabled'});

    const formId = String(body.formId || defaultFormId || '').trim();
    if (!FORM_IDS.has(formId)) {
      return res.status(400).json({ ok: false, error: 'Unknown form' });
    }

    // Anti-spam: honeypot field bots tend to auto-fill, plus a minimum
    // render-to-submit time real users can't beat. Respond 200 without
    // actually registering the lead, so bots don't learn to adapt.
    // `stored: false` is for the site's own scripts: they show the same
    // success either way but only count a lead in analytics when one was
    // actually sent on. Before this, every trapped bot was a conversion.
    if (String(body.website_url || '').trim() !== '') {
      return res.status(200).json({ ok: true, stored: false });
    }
    const renderedAt = Number(body.renderedAt);
    if (!renderedAt || Date.now() - renderedAt < 1500) {
      return res.status(200).json({ ok: true, stored: false });
    }

    const email = String(body.email || '').trim();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!emailOk) {
      return res.status(400).json({ ok: false, error: 'Valid email required' });
    }

    // We only collect a first name. Take the first token defensively and store
    // it as firstName only (no last name, no combined name field) so the CRM
    // stays clean for first-name personalization.
    const firstName = String(body.first_name || body.name || '').trim().split(/\s+/)[0] || '';
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();

    try {
      const eventId = await sendToCrm(formId, body, {
        email,
        firstName,
        phone: String(body.phone || '').trim(),
        clientIp: forwarded || String(req.headers['x-real-ip'] || '').trim(),
        userAgent: String(req.headers['user-agent'] || '').trim().slice(0, 512),
      });
      return res.status(200).json({ ok: true, stored: true, eventId, ...(body.operationKey ? {operationKey:body.operationKey} : {}) });
    } catch (err) {
      console.error('lead confirmation unavailable', formId);
      return res.status(502).json({ ok: false, state: 'unknown', error: 'Registration confirmation unavailable' });
    }
  };
}

export default createHandler(null);
