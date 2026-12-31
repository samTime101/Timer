'use strict';

const { sendJson, readJsonBody } = require('../_http');
const {
  isAuthConfigured,
  verifyCredentials,
  createSessionToken,
  buildSessionCookie,
} = require('../_auth');
const { getStorageMode } = require('../_store');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
  }

  if (!isAuthConfigured()) {
    return sendJson(res, 500, {
      error: 'Admin credentials are not configured. Set ADMIN_EMAIL and ADMIN_PASSWORD in environment variables.',
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: 'Invalid JSON request body' });
  }

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    return sendJson(res, 400, { error: 'Email and password are required.' });
  }

  if (!verifyCredentials(email, password)) {
    return sendJson(res, 401, { error: 'Invalid email or password.' });
  }

  const token = createSessionToken(email);
  return sendJson(
    res,
    200,
    {
      ok: true,
      email: email.toLowerCase(),
      storageMode: getStorageMode(),
    },
    { 'Set-Cookie': buildSessionCookie(token, req) }
  );
};
