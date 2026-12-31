'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = process.cwd();
loadEnvFile(path.join(ROOT, '.env'));

const apiRoutes = new Map([
  ['/api/timers', require('./api/timers')],
  ['/api/admin/login', require('./api/admin/login')],
  ['/api/admin/logout', require('./api/admin/logout')],
  ['/api/admin/session', require('./api/admin/session')],
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const STATIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/admin', 'admin.html'],
  ['/admin/', 'admin.html'],
  ['/admin.html', 'admin.html'],
  ['/styles.css', 'styles.css'],
  ['/admin.css', 'admin.css'],
  ['/app.js', 'app.js'],
  ['/admin.js', 'admin.js'],
  ['/favicon.svg', 'favicon.svg'],
]);

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  const apiHandler = apiRoutes.get(pathname);
  if (apiHandler) {
    try {
      await apiHandler(req, res);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
    return;
  }

  const staticName = STATIC_FILES.get(pathname);
  if (!staticName) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not found');
    return;
  }

  const filePath = path.join(ROOT, staticName);
  const ext = path.extname(staticName);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not found');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(data);
  });
});

const port = Number(process.env.PORT) || 4173;
server.listen(port, () => {
  console.log(`Until running at http://localhost:${port}`);
  console.log(`Admin panel at http://localhost:${port}/admin`);
});
