// Production server for Render: serves the built app (dist/) and provides the same
// same-origin proxies as vite.config.js (/api/openai, /api/gemini). No dependencies.
// Requests are forwarded as-is; nothing is logged or stored.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(fileURLToPath(new URL('.', import.meta.url)), 'dist');
const PORT = process.env.PORT || 3000;

const PROXIES = {
  '/api/openai': 'https://api.openai.com',
  '/api/gemini': 'https://generativelanguage.googleapis.com',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// Headers that must not be forwarded to the upstream API.
const DROP_REQ = new Set(['host', 'origin', 'referer', 'cookie', 'connection', 'content-length', 'accept-encoding']);
const DROP_RES = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie']);

async function proxy(req, res, prefix, target) {
  const url = target + req.url.slice(prefix.length);
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!DROP_REQ.has(k)) headers[k] = v;

  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;

  try {
    const upstream = await fetch(url, { method: req.method, headers, body });
    const out = {};
    upstream.headers.forEach((v, k) => { if (!DROP_RES.has(k)) out[k] = v; });
    res.writeHead(upstream.status, out);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Upstream request failed.' } }));
  }
}

async function serveStatic(req, res) {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, path);
  if (!file.startsWith(DIST)) file = join(DIST, 'index.html');
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
  } catch {
    file = join(DIST, 'index.html'); // SPA fallback
  }
  try {
    const data = await readFile(file);
    const cache = file.includes(`${DIST}/assets/`) ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': cache });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

http
  .createServer((req, res) => {
    for (const [prefix, target] of Object.entries(PROXIES)) {
      if (req.url === prefix || req.url.startsWith(prefix + '/')) return proxy(req, res, prefix, target);
    }
    return serveStatic(req, res);
  })
  .listen(PORT, () => console.log(`Listening on ${PORT}`));
