/* ============================================================
 * scripts/serve.cjs — 依存なしの静的サーバー
 * 使い方: npm start → http://localhost:4173
 * Service Worker / モジュール検証のため file:// ではなく http で開く。
 * ============================================================ */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const argPort = process.argv.indexOf('--port');
const PORT = Number(argPort > -1 ? process.argv[argPort + 1] : process.env.PORT) || 4173;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

const PROXY_ALLOW_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
  'translate.googleapis.com',
  'api.mymemory.translated.net',
  'lrclib.net'
]);

function isPrivateOrLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m = h.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return false;
}

function isAllowedProxyTarget(target) {
  if (!target || (target.protocol !== 'http:' && target.protocol !== 'https:')) return false;
  if (PROXY_ALLOW_HOSTS.has(target.hostname)) return true;
  if (isPrivateOrLoopbackHost(target.hostname)) return true;
  const p = target.pathname || '';
  if (/\/(?:chat\/completions|models)\/?$/i.test(p)) return true;
  return false;
}

function readReqBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleProxy(req, res) {
  try {
    const raw = await readReqBody(req);
    const payload = JSON.parse(raw || '{}');
    const target = new URL(String(payload.url || ''));
    if (!isAllowedProxyTarget(target)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ error: 'Host not allowed: ' + target.hostname }));
    }
    const method = String(payload.method || 'GET').toUpperCase();
    const hdrs = Object.assign({}, payload.headers || {});
    if (!hdrs['user-agent'] && !hdrs['User-Agent']) {
      hdrs['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), Math.max(3000, Math.min(120000, Number(payload.timeoutMs) || 15000)));
    try {
      const upstream = await fetch(target.toString(), {
        method,
        headers: hdrs,
        body: payload.body && (method === 'POST' || method === 'PUT') ? String(payload.body) : undefined,
        signal: ctrl.signal
      });
      const body = await upstream.text();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({
        status: upstream.status,
        body,
        contentType: upstream.headers.get('content-type') || ''
      }));
    } catch (fetchErr) {
      const code = fetchErr && fetchErr.cause && fetchErr.cause.code;
      let msg = (fetchErr && fetchErr.cause && fetchErr.cause.message) || fetchErr.message || 'Proxy error';
      if (code === 'ECONNREFUSED') {
        msg = `接続先（${target.origin}）に接続できません（サーバー未起動またはURLを確認してください）`;
      } else if (code === 'ENOTFOUND') {
        msg = `ホスト（${target.hostname}）が見つかりません`;
      } else if (fetchErr && fetchErr.name === 'AbortError') {
        msg = `接続先（${target.origin}）がタイムアウトしました`;
      }
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ error: msg }));
    } finally {
      clearTimeout(t);
    }
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ error: err.message || 'Proxy error' }));
  }
}

async function handleTts(req, res) {
  try {
    const reqUrl = new URL(req.url || '/api/tts', 'http://localhost');
    const q = String(reqUrl.searchParams.get('q') || '').trim().slice(0, 200);
    if (!q) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Missing q');
    }
    const tlRaw = String(reqUrl.searchParams.get('tl') || 'en').toLowerCase();
    const tl = tlRaw.startsWith('ja') ? 'ja' : 'en';
    const ttsUrl = 'https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' +
      encodeURIComponent(tl) + '&q=' + encodeURIComponent(q);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12000);
    try {
      const upstream = await fetch(ttsUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          'Referer': 'https://translate.google.com/'
        },
        signal: ctrl.signal
      });
      if (!upstream.ok) {
        res.writeHead(upstream.status, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('TTS upstream error: ' + upstream.status);
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400'
      });
      return res.end(buf);
    } finally {
      clearTimeout(t);
    }
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end(err.message || 'TTS error');
  }
}

http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (req.method === 'POST' && urlPath === '/api/proxy') {
    return handleProxy(req, res);
  }
  if (req.method === 'GET' && urlPath === '/api/tts') {
    return handleTts(req, res);
  }
  let filePath = path.join(ROOT, urlPath);

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found: ' + urlPath);
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    'Service-Worker-Allowed': '/'
  });
  fs.createReadStream(filePath).pipe(res);
}).listen(PORT, () => {
  console.log(`VocabFlow: http://localhost:${PORT}`);
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`ポート ${PORT} は使用中です。別のポートで起動してください: node scripts/serve.cjs --port 4180`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
