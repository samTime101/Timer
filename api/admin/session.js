'use strict';

const { sendJson } = require('../_http');
const { isAuthConfigured, verifySession } = require('../_auth');
const { getStorageMode } = require('../_store');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET' });
  }

  const configured = isAuthConfigured();
  const session = configured ? verifySession(req) : null;
  return sendJson(res, 200, {
    configured,
    authenticated: Boolean(session),
    email: session ? session.email : null,
    storageMode: getStorageMode(),
  });
};
