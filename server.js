// CardOrbit price server
// Serves the website and forwards PriceCharting and PSA requests, so your private tokens never reach the browser.
// No dependencies: needs Node.js 18 or newer (built-in fetch). Start with:  npm start
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));

// ── load .env (KEY=value per line) ──
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const PORT = Number(process.env.PORT) || 3000;
const PC_TOKEN = process.env.PRICECHARTING_TOKEN || '';
const PSA_TOKEN = process.env.PSA_TOKEN || '';
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '*';

// ── small in-memory cache ──
const cache = new Map();
const cacheGet = k => { const e = cache.get(k); if (e && e.exp > Date.now()) return e.v; cache.delete(k); return undefined; };
const cacheSet = (k, v, ttlMs) => { cache.set(k, { v, exp: Date.now() + ttlMs }); if (cache.size > 5000) cache.delete(cache.keys().next().value); };
const DAY = 24 * 3600 * 1000;

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ── PriceCharting (paid subscription token; their limit is 1 call per second) ──
let pcNextSlot = 0;
async function pcThrottle() {
  const slot = Math.max(Date.now(), pcNextSlot);
  pcNextSlot = slot + 1100;
  const wait = slot - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
}
const PC_FIELDS = ['id', 'product-name', 'console-name', 'loose-price', 'graded-price', 'box-only-price', 'manual-only-price',
  'bgs-10-price', 'condition-17-price', 'condition-18-price', 'tcg-id', 'release-date'];
const pickPC = o => Object.fromEntries(PC_FIELDS.filter(k => k in o).map(k => [k, o[k]]));

async function priceCharting(path, params) {
  if (!PC_TOKEN) throw new HttpError(503, 'PriceCharting is not connected. Add PRICECHARTING_TOKEN to .env and restart the server.');
  const key = 'pc:' + path + JSON.stringify(params);
  const hit = cacheGet(key); if (hit) return hit;
  await pcThrottle();
  const url = new URL('https://www.pricecharting.com' + path);
  url.searchParams.set('t', PC_TOKEN);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.status === 'error') {
    throw new HttpError(res.ok ? 502 : res.status, json['error-message'] || `PriceCharting answered ${res.status}`);
  }
  cacheSet(key, json, DAY); // PriceCharting regenerates prices daily and encourages caching
  return json;
}

// ── PSA Public API (free account token) ──
async function psa(path) {
  if (!PSA_TOKEN) throw new HttpError(503, 'PSA is not connected. Add PSA_TOKEN to .env and restart the server.');
  const key = 'psa:' + path;
  const hit = cacheGet(key); if (hit) return hit;
  const res = await fetch('https://api.psacard.com/publicapi' + path, { headers: { Authorization: 'bearer ' + PSA_TOKEN } });
  if (res.status === 204) throw new HttpError(400, 'PSA needs a cert number.');
  if (res.status === 500) throw new HttpError(401, 'PSA rejected the token (or its server had an error). Check PSA_TOKEN in .env.');
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new HttpError(res.status || 502, `PSA answered ${res.status}`);
  if (json.IsValidRequest === false || /invalid|no data/i.test(json.ServerMessage || '')) throw new HttpError(404, json.ServerMessage || 'PSA found no cert with that number.');
  cacheSet(key, json, 7 * DAY);
  return json;
}

// ── static files ──
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp' };
async function serveStatic(pathname, res) {
  const rel = normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = join(ROOT, rel);
  if (!file.startsWith(ROOT) || /(^|[/\\])\.env/.test(rel) || /server\.js$/.test(rel) || !TYPES[extname(file)]) throw new HttpError(404, 'Not found');
  const body = await readFile(file).catch(() => { throw new HttpError(404, 'Not found'); });
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] });
  res.end(body);
}

const send = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Access-Control-Allow-Origin', ALLOW_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method === 'POST' && url.pathname === '/api/upload') {
    // saves a product picture from Admin → Inventory into images/products (local use; add a login before putting this online)
    try {
      const id = String(url.searchParams.get('id') || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 80);
      if (!id) throw new HttpError(400, 'Missing product id');
      const type = req.headers['content-type'] || '';
      const ext = type.includes('png') ? '.png' : type.includes('webp') ? '.webp' : type.includes('jpeg') || type.includes('jpg') ? '.jpg' : null;
      if (!ext) throw new HttpError(415, 'Send a JPG, PNG or WebP picture');
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 6 * 1024 * 1024) throw new HttpError(413, 'Picture is larger than 6 MB'); chunks.push(c); }
      const dir = join(ROOT, 'images', 'products'); await mkdir(dir, { recursive: true });
      await writeFile(join(dir, id + ext), Buffer.concat(chunks));
      return send(res, 200, { url: `images/products/${id}${ext}?v=${Date.now().toString(36)}` });
    } catch (err) { return send(res, err.status || 500, { error: err.message }); }
  }
  if (req.method !== 'GET') return send(res, 405, { error: 'Only GET is supported' });
  try {
    const p = url.pathname;
    if (p === '/api/health') return send(res, 200, { ok: true, pricecharting: !!PC_TOKEN, psa: !!PSA_TOKEN });

    if (p === '/api/pricecharting') {
      const id = url.searchParams.get('id'), q = url.searchParams.get('q');
      if (!id && !q) throw new HttpError(400, 'Pass ?id= or ?q=');
      return send(res, 200, pickPC(await priceCharting('/api/product', id ? { id } : { q })));
    }
    if (p === '/api/pricecharting/search') {
      const q = url.searchParams.get('q');
      if (!q) throw new HttpError(400, 'Pass ?q=');
      const json = await priceCharting('/api/products', { q });
      return send(res, 200, { products: (json.products || []).slice(0, 12).map(pickPC) });
    }
    let m;
    if ((m = p.match(/^\/api\/psa\/cert\/(\d{5,12})$/))) return send(res, 200, await psa('/cert/GetByCertNumber/' + m[1]));
    if ((m = p.match(/^\/api\/psa\/pop\/(\d{1,12})$/))) return send(res, 200, await psa('/pop/GetPSASpecPopulation/' + m[1]));
    if (p.startsWith('/api/')) throw new HttpError(404, 'Unknown API route');

    await serveStatic(p, res);
  } catch (err) {
    send(res, err.status || 500, { error: err.message || 'Server error' });
  }
});

server.listen(PORT, () => {
  console.log(`CardOrbit running at http://localhost:${PORT}`);
  console.log(`  PriceCharting: ${PC_TOKEN ? 'connected' : 'not connected (set PRICECHARTING_TOKEN in .env)'}`);
  console.log(`  PSA:           ${PSA_TOKEN ? 'connected' : 'not connected (set PSA_TOKEN in .env)'}`);
});
