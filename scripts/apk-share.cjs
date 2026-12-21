/* ============================================================
 * scripts/apk-share.cjs — APKだけを同じWi-Fiのスマホに配るサーバー
 * 使い方: npm run share  （または「APKをスマホに配る.cmd」をダブルクリック）
 * 公開するのは「ダウンロードページ」と「VocabFlow.apk」の2つだけ。
 * ============================================================ */
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const APK = path.join(ROOT, 'VocabFlow.apk');
const argPort = process.argv.indexOf('--port');
const PORT = Number(argPort > -1 ? process.argv[argPort + 1] : process.env.PORT) || 8787;

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/^169\.254\./.test(a.address)) continue;
      if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|Loopback/i.test(name)) continue;
      out.push(a.address);
    }
  }
  return out;
}

function apkInfo() {
  if (!fs.existsSync(APK)) return null;
  const st = fs.statSync(APK);
  let version = '';
  try {
    const g = fs.readFileSync(path.join(ROOT, 'android', 'app', 'build.gradle'), 'utf8');
    const m = g.match(/versionName\s+"([^"]+)"/);
    if (m) version = m[1];
  } catch (e) { /* noop */ }
  const d = st.mtime;
  const pad = (n) => String(n).padStart(2, '0');
  return {
    size: (st.size / 1048576).toFixed(1) + ' MB',
    date: d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()),
    version
  };
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function page(isLocal) {
  const info = apkInfo();
  const urls = lanAddresses().map((ip) => 'http://' + ip + ':' + PORT + '/');
  const phoneUrl = urls[0] || '';
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>VocabFlow をダウンロード</title>
<style>
:root{--g:#1f6b57;--bg:#f4f0e6;--ink:#1b1f1c;--mut:#5d655f}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Hiragino Sans","Yu Gothic UI",sans-serif;display:flex;align-items:center;justify-content:center;padding:24px}
.card{width:100%;max-width:440px;background:#fffdf7;border-radius:22px;padding:32px 24px;box-shadow:0 10px 40px rgba(31,107,87,.15);text-align:center}
.icon{width:84px;height:84px;border-radius:20px}
h1{font-size:26px;margin:14px 0 4px}
.meta{color:var(--mut);font-size:14px;margin:0 0 24px}
.dl{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:64px;border-radius:16px;background:var(--g);color:#fff;font-size:20px;font-weight:700;text-decoration:none}
.dl:active{transform:scale(.98)}
.dl svg{width:26px;height:26px}
.none{padding:16px;border-radius:12px;background:#fde8e4;color:#8a1f12}
ol{text-align:left;color:var(--mut);font-size:14px;padding-left:1.3em;margin:22px 0 0}
.qr{margin:26px auto 8px;padding:14px;background:#fff;border-radius:14px;display:inline-block;border:1px solid #e4ddcc}
.qr img,.qr canvas{display:block}
.url{font-family:ui-monospace,Consolas,monospace;font-size:15px;word-break:break-all}
.pc{border-top:1px solid #e4ddcc;margin-top:26px;padding-top:10px}
.pc p{margin:6px 0;color:var(--mut);font-size:14px}
</style></head><body><main class="card">
<img class="icon" src="/icon-192.png" alt="">
<h1>VocabFlow</h1>
<p class="meta">${info ? 'バージョン ' + esc(info.version || '-') + '・' + esc(info.size) + '・' + esc(info.date) + ' 作成' : ''}</p>
${info ? `<a class="dl" href="/VocabFlow.apk" download="VocabFlow.apk">
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 19h16"/></svg>ダウンロード</a>
<ol>
<li>ダウンロードが終わったら通知または「ファイル」アプリから <b>VocabFlow.apk</b> を開く</li>
<li>「この提供元のアプリを許可」を求められたらオンにする</li>
<li>「更新」または「インストール」を押す（カードや設定はそのまま残ります）</li>
</ol>` : '<p class="none">VocabFlow.apk が見つかりません。先にAPKをビルドしてください。</p>'}
${isLocal ? `<div class="pc">
<p><b>スマホのカメラでこのQRコードを読み取ってください</b><br>（スマホとこのPCを同じWi-Fiにつないでください）</p>
${phoneUrl ? `<div class="qr" id="qr"></div><p class="url">${esc(phoneUrl)}</p>` : '<p class="none">Wi-Fiのアドレスが見つかりません。PCをWi-Fiに接続してください。</p>'}
${urls.length > 1 ? '<p>つながらない場合: ' + urls.slice(1).map(esc).join(' / ') + '</p>' : ''}
</div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<script>try{new QRCode(document.getElementById('qr'),{text:${JSON.stringify(phoneUrl)},width:200,height:200,correctLevel:QRCode.CorrectLevel.M})}catch(e){}</script>` : ''}
</main></body></html>`;
}

function isLocalReq(req) {
  const a = String(req.socket.remoteAddress || '');
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); return res.end();
  }
  if (urlPath === '/' || urlPath === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(page(isLocalReq(req)));
  }
  if (urlPath === '/icon-192.png') {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return fs.createReadStream(path.join(ROOT, 'icon-192.png')).pipe(res);
  }
  if (urlPath === '/VocabFlow.apk' && fs.existsSync(APK)) {
    const st = fs.statSync(APK);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': st.size,
      'Content-Disposition': 'attachment; filename="VocabFlow.apk"',
      'Cache-Control': 'no-store'
    });
    console.log('ダウンロード: ' + req.socket.remoteAddress + ' ' + new Date().toLocaleTimeString());
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(APK).pipe(res);
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}).listen(PORT, '0.0.0.0', () => {
  console.log('VocabFlow APK 配布中（終了するには Ctrl+C）');
  console.log('PCで開く: http://localhost:' + PORT + '/');
  for (const ip of lanAddresses()) console.log('スマホで開く: http://' + ip + ':' + PORT + '/');
  if (process.argv.includes('--open') && process.platform === 'win32') {
    require('node:child_process').exec('start "" "http://localhost:' + PORT + '/"');
  }
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error('ポート ' + PORT + ' は使用中です: node scripts/apk-share.cjs --port 8788');
  else console.error(err);
  process.exit(1);
});
