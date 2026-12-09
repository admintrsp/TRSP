import { intakeCaller } from '../release/route.js'
import { confirmedReceipt, retryKeyPattern } from '../shared/application-receipt.js'
import {
  getClientKey,
  hasUnexpectedFields,
  isEmail,
  isRateLimited,
  publicError,
  sanitizeLongText,
  sanitizeText,
} from './_form-utils.js';

const allowedFields = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'city',
  'preferredContact',
  'cancerTreated',
  'clearanceStatus',
  'restorationGoal',
  'availability',
  'additionalNotes',
  'consent',
  'website',
];

const preferredContactOptions = ['Email', 'Phone', 'Text'];
const cancerTreatedOptions = ['Yes', 'No', 'Prefer to discuss'];
const clearanceOptions = [
  'I have medical clearance',
  'I can request medical clearance',
  'I am not sure yet',
];

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const paused = process.env.TRSP_INTAKE_PAUSED === 'true'
  if (req.method === 'HEAD') {
    let state = paused ? 'paused' : 'unavailable'
    const caller = intakeCaller(process.env, req.headers)
    if (!paused && caller) {
      try {
        const response = await fetch(caller.url, {
          method: 'HEAD', headers: caller.headers, redirect: 'error', signal: AbortSignal.timeout(5000),
        })
        if (response.status === 204 && response.headers.get('x-trsp-intake-receiver') === 'application-intake') state = 'open'
      } catch { /* An unverified receiver remains unavailable. */ }
    }
    res.setHeader('X-TRSP-Intake-State', state)
    return res.status(state === 'open' ? 204 : 503).end()
  }
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed",
    });
  }

  if (paused) {
    res.setHeader('Retry-After', '60')
    return res.status(503).json({ success: false, code: 'intake_paused',
      error: 'Applications are temporarily paused. Please keep this tab open and try again shortly.' })
  }

  const body = req.body || {};

  if (hasUnexpectedFields(body, allowedFields) || body.website) {
    return publicError(res);
  }

  if (isRateLimited(getClientKey(req))) {
    return res.status(429).json({
      success: false,
      error: 'Too many submissions. Please wait a few minutes and try again.',
    });
  }

  const payload = {
    firstName: sanitizeText(body.firstName, 80),
    lastName: sanitizeText(body.lastName, 80),
    email: sanitizeText(body.email, 120).toLowerCase(),
    phone: sanitizeText(body.phone, 40),
    city: sanitizeText(body.city, 80),
    preferredContact: sanitizeText(body.preferredContact, 40),
    cancerTreated: sanitizeText(body.cancerTreated, 40),
    clearanceStatus: sanitizeText(body.clearanceStatus, 80),
    restorationGoal: sanitizeLongText(body.restorationGoal, 1500),
    availability: sanitizeLongText(body.availability, 750),
    additionalNotes: sanitizeLongText(body.additionalNotes, 1000),
    consent: body.consent === true,
  };

  const hasRequiredFields =
    payload.firstName &&
    payload.lastName &&
    isEmail(payload.email) &&
    payload.phone &&
    payload.city &&
    preferredContactOptions.includes(payload.preferredContact) &&
    cancerTreatedOptions.includes(payload.cancerTreated) &&
    clearanceOptions.includes(payload.clearanceStatus) &&
    payload.restorationGoal &&
    payload.consent;

  if (!hasRequiredFields) {
    return publicError(res);
  }

  const caller = intakeCaller(process.env, req.headers)
  if (!caller) return publicError(res, 503)

  const submissionKey = req.headers['x-trsp-submission-key']
  if (typeof submissionKey !== 'string' || !retryKeyPattern.test(submissionKey)) return publicError(res)

  const headers = {
    ...caller.headers,
    'Content-Type': 'application/json',
    'X-TRSP-Submission-Key': submissionKey,
  }
  try {
    const response = await fetch(caller.url, {
      method: "POST",
      redirect: "error",
      headers,
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(payload),
    });

    if (response.status !== 201 || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return publicError(res, 502)
    }
    const data = await response.json()
    if (!confirmedReceipt(data, submissionKey)) return publicError(res, 502)
    const { id, applicationNumber, submittedAt } = data.application
    return res.status(200).json({ success: true, submissionKey, application: { id, applicationNumber, submittedAt } })
  } catch {
    return publicError(res, 502)
  }
}
