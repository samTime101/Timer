'use strict';

const crypto = require('crypto');

const COOKIE_NAME = 'until_admin';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getConfig() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const secret = process.env.SESSION_SECRET || '';
  return { email, password, secret };
}

function isAuthConfigured() {
  const cfg = getConfig();
  return Boolean(cfg.email && cfg.password);
}

function getSigningKey() {
  const cfg = getConfig();
  if (cfg.secret) return cfg.secret;
  // Derive a stable fallback key from the configured credentials when
  // SESSION_SECRET is omitted so sessions still validate across instances.
  return crypto
    .createHash('sha256')
    .update(`until-session:${cfg.email}:${cfg.password}`)
    .digest('hex');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyCredentials(email, password) {
  const cfg = getConfig();
  if (!cfg.email || !cfg.password) return false;
  const normalized = String(email || '').trim().toLowerCase();
  const emailOk = safeEqual(normalized, cfg.email);
  const passOk = safeEqual(String(password || ''), cfg.password);
  return emailOk && passOk;
}

function sign(payloadBase64) {
  return crypto
    .createHmac('sha256', getSigningKey())
    .update(payloadBase64)
    .digest('base64url');
}

function createSessionToken(email) {
  const payload = {
    email: String(email).trim().toLowerCase(),
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

function parseCookies(header) {
  const out = {};
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch (err) {
        out[key] = val;
      }
    }
  }
  return out;
}

function verifySession(req) {
  if (!isAuthConfigured()) return null;
  const cookies = parseCookies(req.headers && req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expected = sign(encoded);
  if (!safeEqual(sig, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || typeof payload.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    const cfg = getConfig();
    if (!safeEqual(String(payload.email || '').toLowerCase(), cfg.email)) return null;
    return { email: payload.email, exp: payload.exp };
  } catch (err) {
    return null;
  }
}

function isSecureRequest(req) {
  const proto = req.headers && req.headers['x-forwarded-proto'];
  if (proto) return String(proto).split(',')[0].trim() === 'https';
  return Boolean(req.connection && req.connection.encrypted);
}

function buildSessionCookie(token, req) {
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isSecureRequest(req)) attrs.push('Secure');
  return attrs.join('; ');
}

function buildClearCookie(req) {
  const attrs = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) attrs.push('Secure');
  return attrs.join('; ');
}

module.exports = {
  isAuthConfigured,
  verifyCredentials,
  createSessionToken,
  verifySession,
  buildSessionCookie,
  buildClearCookie,
};
