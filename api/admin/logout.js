'use strict';

const { sendJson } = require('../_http');
const { buildClearCookie } = require('../_auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
  }

  return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearCookie(req) });
};
