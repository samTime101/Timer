'use strict';

const fs = require('fs/promises');
const path = require('path');

const DATA_KEY = 'until:site-data:v1';
const DATA_FILE = path.join(process.cwd(), 'data', 'timers.json');

function getKvConfig() {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).replace(/\/+$/, '');
  const token =
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    '';
  if (url && token) return { url, token };
  return null;
}

function getStorageMode() {
  if (getKvConfig()) return 'kv';
  if (process.env.VERCEL) return 'readonly-seed';
  return 'file';
}

function sanitizeTimer(item) {
  if (!item || typeof item !== 'object') return null;
  const id =
    typeof item.id === 'string' && item.id.trim()
      ? item.id.trim().slice(0, 80)
      : null;
  const target = Number(item.target);
  if (!id || !Number.isFinite(target)) return null;

  const title =
    typeof item.title === 'string' && item.title.trim()
      ? item.title.trim().replace(/\s+/g, ' ').slice(0, 60)
      : 'Untitled countdown';

  const createdRaw = Number(item.createdAt);
  const createdAt =
    Number.isFinite(createdRaw) && createdRaw > 0
      ? createdRaw
      : Math.min(Date.now(), target);

  const startRaw = Number(item.start);
  let start = Number.isFinite(startRaw) && startRaw > 0 ? startRaw : createdAt;
  if (!(start < target)) start = Math.min(createdAt, target - 1);
  if (!(start < target)) start = target - 1;

  return { id, title, start, target, createdAt };
}

function sanitizeSiteData(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const timers = [];
  const seen = new Set();

  if (Array.isArray(raw.timers)) {
    for (const item of raw.timers) {
      const clean = sanitizeTimer(item);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      timers.push(clean);
    }
  }

  let activeId = typeof raw.activeId === 'string' ? raw.activeId : null;
  if (activeId && !timers.some((t) => t.id === activeId)) {
    activeId = null;
  }
  if (!activeId && timers.length) {
    const now = Date.now();
    const upcoming = timers
      .filter((t) => t.target > now)
      .sort((a, b) => a.target - b.target);
    const finished = timers
      .filter((t) => t.target <= now)
      .sort((a, b) => b.target - a.target);
    activeId = (upcoming[0] || finished[0]).id;
  }

  const sound = typeof raw.sound === 'boolean' ? raw.sound : true;
  const updatedAt =
    Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
      ? Number(raw.updatedAt)
      : 0;

  return { timers, activeId, sound, updatedAt };
}

async function readLocalSeed() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    return sanitizeSiteData(JSON.parse(raw));
  } catch (err) {
    return sanitizeSiteData({});
  }
}

async function kvCommand(cfg, command) {
  const response = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!response.ok) {
    throw new Error(`KV request failed with status ${response.status}`);
  }
  const data = await response.json();
  if (data && data.error) {
    throw new Error(String(data.error));
  }
  return data ? data.result : null;
}

async function readSiteData() {
  const kv = getKvConfig();
  if (kv) {
    const result = await kvCommand(kv, ['GET', DATA_KEY]);
    if (typeof result === 'string' && result) {
      try {
        return sanitizeSiteData(JSON.parse(result));
      } catch (err) {
        return readLocalSeed();
      }
    }
    return readLocalSeed();
  }
  return readLocalSeed();
}

async function writeSiteData(input) {
  const clean = sanitizeSiteData({
    ...input,
    updatedAt: Date.now(),
  });

  const kv = getKvConfig();
  if (kv) {
    await kvCommand(kv, ['SET', DATA_KEY, JSON.stringify(clean)]);
    return { data: clean, storageMode: 'kv' };
  }

  if (process.env.VERCEL) {
    const err = new Error(
      'Permanent cloud storage is not configured on Vercel yet. Add KV_REST_API_URL and KV_REST_API_TOKEN (Upstash Redis / Vercel KV) in Vercel Project Settings → Environment Variables.'
    );
    err.code = 'STORAGE_NOT_CONFIGURED';
    throw err;
  }

  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(clean, null, 2) + '\n', 'utf8');
  return { data: clean, storageMode: 'file' };
}

module.exports = {
  getStorageMode,
  sanitizeTimer,
  sanitizeSiteData,
  readSiteData,
  writeSiteData,
};
