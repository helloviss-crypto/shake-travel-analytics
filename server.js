/**
 * 摇一摇去旅行 · 访问统计服务
 * 零依赖 Node 服务：接收页面埋点、聚合统计、提供看板。
 * 启动：node server.js   （读取 PORT 环境变量，默认 3000）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const HITS = path.join(DATA_DIR, 'hits.jsonl');
const DASH_KEY = process.env.DASH_KEY || 'sw-7f3a91c2';
const SALT = 'shake-travel-2027';

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(HITS)) fs.writeFileSync(HITS, '');

const visitorHash = s => crypto.createHash('sha256').update(s + SALT).digest('hex').slice(0, 16);

/* ---------------- 记录 ---------------- */
function record(req, raw) {
  let body = {};
  try { body = JSON.parse(raw || '{}'); } catch (e) { return; }
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const ua = req.headers['user-agent'] || '';
  const ev = {
    t: Date.now(),
    k: String(body.t || 'view').slice(0, 16),
    p: String(body.p || '/').slice(0, 120),
    d: body.d ? String(body.d).slice(0, 40) : null,
    l: body.l === 'en' ? 'en' : 'zh',
    r: String(body.r || '').slice(0, 120),
    u: visitorHash(ip + '|' + ua)
  };
  try { fs.appendFileSync(HITS, JSON.stringify(ev) + '\n'); }
  catch (e) { console.error('write failed:', e.message); }
}

/* ---------------- 聚合 ---------------- */
let cache = { at: 0, data: null };
function readHits() {
  if (!fs.existsSync(HITS)) return [];
  const txt = fs.readFileSync(HITS, 'utf8');
  const out = [];
  for (const line of txt.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch (e) { /* 跳过坏行 */ }
  }
  return out;
}

const dayKey = ts => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function stats() {
  if (Date.now() - cache.at < 3000 && cache.data) return cache.data;
  const hits = readHits();
  const views = hits.filter(h => h.k === 'view');
  const rolls = hits.filter(h => h.k === 'roll');
  const today = dayKey(Date.now());

  const series = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = dayKey(d.getTime());
    series.push({
      day: key.slice(5),
      pv: views.filter(h => dayKey(h.t) === key).length,
      uv: new Set(views.filter(h => dayKey(h.t) === key).map(h => h.u)).size
    });
  }

  const byDest = {};
  rolls.forEach(h => { if (h.d) byDest[h.d] = (byDest[h.d] || 0) + 1; });
  const topDest = Object.entries(byDest).sort((a, b) => b[1] - a[1]).slice(0, 12)
    .map(([name, n]) => ({ name, n }));

  const byRef = {};
  views.forEach(h => {
    let host = '直接访问';
    if (h.r) { try { host = new URL(h.r).hostname.replace(/^www\./, '') || '直接访问'; } catch (e) { host = h.r.slice(0, 30); } }
    byRef[host] = (byRef[host] || 0) + 1;
  });

  const data = {
    total: views.length,
    uniques: new Set(views.map(h => h.u)).size,
    today: views.filter(h => dayKey(h.t) === today).length,
    todayUniques: new Set(views.filter(h => dayKey(h.t) === today).map(h => h.u)).size,
    rolls: rolls.length,
    zh: views.filter(h => h.l === 'zh').length,
    en: views.filter(h => h.l === 'en').length,
    series,
    topDest,
    topRef: Object.entries(byRef).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) => ({ name, n })),
    recent: hits.slice(-18).reverse().map(h => ({ t: h.t, k: h.k, d: h.d, l: h.l, p: h.p }))
  };
  cache = { at: Date.now(), data };
  return data;
}

/* ---------------- HTTP ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  if (p === '/api/hit' && req.method === 'POST') {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 4096) req.destroy(); });
    req.on('end', () => { record(req, raw); res.writeHead(204, { 'Access-Control-Allow-Origin': '*' }); res.end(); });
    return;
  }

  if (p === '/api/stats') {
    if (url.searchParams.get('k') !== DASH_KEY) return send(res, 401, JSON.stringify({ error: 'bad key' }), 'application/json; charset=utf-8');
    return send(res, 200, JSON.stringify(stats()), 'application/json; charset=utf-8');
  }

  // 静态：只放行两个页面
  if (p === '/' || p === '/dashboard' || p === '/dashboard.html') {
    const file = path.join(ROOT, 'dashboard.html');
    if (!fs.existsSync(file)) return send(res, 404, 'dashboard.html missing');
    return send(res, 200, fs.readFileSync(file), MIME['.html']);
  }

  send(res, 404, 'Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`analytics on :${PORT}  dashboard key: ${DASH_KEY}`);
});
