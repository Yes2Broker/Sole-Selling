// Vercel serverless function: POST /api/lead
// Receives the enquiry from the form, looks the project up in Supabase,
// and forwards the lead to the LeadPlus CRM. The CRM vendor key lives only
// here, in the LEADPLUS_VENDOR_KEY environment variable, never in the browser.

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://cehemsqrpwgvwxmdobuw.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_Usm6raIBl6GFfsfDMaqMVw_ag9OVcOY';
const CRM_ENDPOINT = 'https://yesbroker.leadpluss.com/Services/api/TenantLeads/Submit';

const PROPERTY_TYPES = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', '5 BHK', 'Other'];
const BUDGETS = {
  5000000: '₹50 L – ₹75 L',
  7500000: '₹75 L – ₹1 Cr',
  10000000: '₹1 Cr – ₹1.25 Cr',
  12500000: '₹1.25 Cr – ₹1.50 Cr',
  15000000: '₹1.50 Cr – ₹2 Cr',
  20000000: '₹2 Cr & Above'
};
const REFERENCES = ['Social Media', 'Hoardings', 'News Paper', 'Friends', 'CP/Broker', 'Other'];
const PHONE_RE = /^[6-9]\d{9}$/;

// Trim, strip control characters, cap length.
function clean(v, max = 100) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function loadProject(slug) {
  const url = SUPABASE_URL + '/rest/v1/projects?slug=eq.' + encodeURIComponent(slug) +
    '&active=eq.true&select=name,state,city,location,property_for,property,lead_source';
  const headers = { apikey: SUPABASE_KEY };
  if (SUPABASE_KEY.startsWith('eyJ')) headers.Authorization = 'Bearer ' + SUPABASE_KEY;
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error('Supabase HTTP ' + r.status);
  const rows = await r.json();
  return rows && rows[0];
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { ok: false, error: 'Method not allowed' });
  }

  const vendorKey = process.env.LEADPLUS_VENDOR_KEY;
  if (!vendorKey) {
    console.error('LEADPLUS_VENDOR_KEY is not set');
    return send(res, 500, { ok: false, error: 'Server is not configured. Please try again later.' });
  }

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (_) { b = null; } }
  if (!b || typeof b !== 'object') return send(res, 400, { ok: false, error: 'Invalid request.' });

  // Honeypot: real visitors never fill the hidden "website" field.
  if (clean(b.website)) return send(res, 200, { ok: true });

  const slug = clean(b.project, 80).toLowerCase().replace(/[^a-z0-9-]/g, '');
  const firstName = clean(b.firstName, 50);
  const lastName = clean(b.lastName, 50);
  const phone = clean(b.phone, 10);
  const propertyType = clean(b.propertyType, 20);
  const otherType = clean(b.otherType, 60);
  const budget = Number(b.budget);
  const reference = clean(b.reference, 20);
  const cpName = clean(b.cpName, 60);
  const cpPhone = clean(b.cpPhone, 10);
  const refOther = clean(b.refOther, 80);

  const bad = [];
  if (!slug) bad.push('project');
  if (!firstName) bad.push('firstName');
  if (!lastName) bad.push('lastName');
  if (!PHONE_RE.test(phone)) bad.push('phone');
  if (!PROPERTY_TYPES.includes(propertyType)) bad.push('propertyType');
  if (propertyType === 'Other' && !otherType) bad.push('otherType');
  if (!BUDGETS[budget]) bad.push('budget');
  if (!REFERENCES.includes(reference)) bad.push('reference');
  if (reference === 'CP/Broker' && (!cpName || !PHONE_RE.test(cpPhone))) bad.push('cp');
  if (reference === 'Other' && !refOther) bad.push('refOther');
  if (bad.length) return send(res, 400, { ok: false, error: 'Please complete the highlighted fields.', fields: bad });

  let project;
  try {
    project = await loadProject(slug);
  } catch (err) {
    console.error('Project lookup failed:', err);
    return send(res, 502, { ok: false, error: 'Could not reach the server. Please try again.' });
  }
  if (!project) return send(res, 404, { ok: false, error: 'Project not found.' });

  // CRM's PropertyType only accepts its fixed list, so "Other" is sent as the
  // marker and the typed value goes in the message.
  const msg = [];
  if (propertyType === 'Other') msg.push('Property Type: ' + otherType);
  msg.push('Budget: ' + BUDGETS[budget]);
  let refDetail = reference;
  if (reference === 'CP/Broker') refDetail += ' (Name: ' + cpName + ', Contact: ' + cpPhone + ')';
  if (reference === 'Other') refDetail += ' (' + refOther + ')';
  msg.push('Reference: ' + refDetail);

  const payload = {
    FirstName: firstName,
    LastName: lastName,
    ISD: '+91',
    Phone: phone,
    EmailId: '',
    State: project.state || '',
    City: project.city || '',
    Location: project.location || '',
    Project: project.name || '',
    PropertyFor: project.property_for || 'Buy',
    Property: project.property || 'Flat',
    PropertyType: propertyType,
    Budget: budget,
    Reference: (reference === 'CP/Broker' || reference === 'Other') ? '' : reference, // these go in Message only
    Message: msg.join(' | '),
    LeadSource: project.lead_source || 'Walk In',
    vendor_key: vendorKey
  };

  let crmStatus = 0, crmText = '';
  try {
    const r = await fetch(CRM_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    crmStatus = r.status;
    crmText = await r.text();
  } catch (err) {
    console.error('CRM request failed:', err);
    return send(res, 502, { ok: false, error: 'Could not submit right now. Please try again.' });
  }

  // LeadPlus answers {"statusCode":"Ok"} when the lead is saved.
  let crm = null;
  try { crm = JSON.parse(crmText); } catch (_) {}
  const crmCode = crm && crm.statusCode != null ? String(crm.statusCode).toLowerCase() : null;
  const crmOk = crmStatus >= 200 && crmStatus < 300 && (crmCode === null || crmCode === 'ok');
  if (!crmOk) {
    console.error('CRM rejected lead:', crmStatus, crmText.slice(0, 500));
    const m = (crm && (crm.Message || crm.message)) || '';
    return send(res, 502, { ok: false, error: m || 'Something went wrong (error ' + crmStatus + '). Please try again.' });
  }

  const debug = b.debug === true
    ? { sent: Object.assign({}, payload, { vendor_key: undefined }), crm: 'HTTP ' + crmStatus + ' ' + crmText.slice(0, 300) }
    : undefined;
  return send(res, 200, { ok: true, debug });
};
