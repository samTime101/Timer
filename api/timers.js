'use strict';

const crypto = require('crypto');
const { sendJson, readJsonBody, getQueryParam } = require('./_http');
const { verifySession } = require('./_auth');
const {
  getStorageMode,
  sanitizeTimer,
  readSiteData,
  writeSiteData,
} = require('./_store');

function makeId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function handleWriteError(res, err) {
  if (err && err.code === 'STORAGE_NOT_CONFIGURED') {
    return sendJson(res, 503, { error: err.message, code: err.code });
  }
  return sendJson(res, 500, { error: 'Could not save site data.' });
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      const data = await readSiteData();
      return sendJson(res, 200, {
        ...data,
        storageMode: getStorageMode(),
      });
    } catch (err) {
      return sendJson(res, 500, { error: 'Could not load site data.' });
    }
  }

  // All mutating routes require an authenticated admin session.
  const session = verifySession(req);
  if (!session) {
    return sendJson(res, 401, { error: 'Admin sign-in required.' });
  }

  if (req.method === 'PUT') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { error: 'Invalid JSON request body.' });
    }

    try {
      const current = await readSiteData();
      const nextInput = {
        timers: Array.isArray(body.timers) ? body.timers : current.timers,
        activeId:
          body.activeId !== undefined ? body.activeId : current.activeId,
        sound: typeof body.sound === 'boolean' ? body.sound : current.sound,
      };
      const result = await writeSiteData(nextInput);
      return sendJson(res, 200, { ...result.data, storageMode: result.storageMode });
    } catch (err) {
      return handleWriteError(res, err);
    }
  }

  if (req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { error: 'Invalid JSON request body.' });
    }

    const now = Date.now();
    const timer = sanitizeTimer({
      id: typeof body.id === 'string' && body.id.trim() ? body.id : makeId(),
      title: body.title,
      start: body.start ?? now,
      target: body.target,
      createdAt: body.createdAt ?? now,
    });
    if (!timer) {
      return sendJson(res, 400, { error: 'Please provide a valid timer start and end time.' });
    }

    try {
      const current = await readSiteData();
      const nextTimers = current.timers.filter((t) => t.id !== timer.id);
      nextTimers.push(timer);
      const activeId = body.setActive === false && current.activeId ? current.activeId : timer.id;
      const result = await writeSiteData({
        ...current,
        timers: nextTimers,
        activeId,
      });
      return sendJson(res, 201, {
        ...result.data,
        timer,
        storageMode: result.storageMode,
      });
    } catch (err) {
      return handleWriteError(res, err);
    }
  }

  if (req.method === 'DELETE') {
    const clearFinished = getQueryParam(req, 'clearFinished');
    const id = getQueryParam(req, 'id');

    try {
      const current = await readSiteData();
      const now = Date.now();
      let nextTimers;

      if (clearFinished === '1' || clearFinished === 'true') {
        nextTimers = current.timers.filter((t) => t.target > now);
      } else if (id) {
        nextTimers = current.timers.filter((t) => t.id !== id);
        if (nextTimers.length === current.timers.length) {
          return sendJson(res, 404, { error: 'Timer not found.' });
        }
      } else {
        return sendJson(res, 400, { error: 'Provide ?id=... or ?clearFinished=1.' });
      }

      const activeId = nextTimers.some((t) => t.id === current.activeId)
        ? current.activeId
        : null;
      const result = await writeSiteData({
        ...current,
        timers: nextTimers,
        activeId,
      });
      return sendJson(res, 200, { ...result.data, storageMode: result.storageMode });
    } catch (err) {
      return handleWriteError(res, err);
    }
  }

  return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET, POST, PUT, DELETE' });
};
