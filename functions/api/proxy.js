// Cloudflare Pages Function: ブラウザは YouTube を直接読めない(CORS)ので同一オリジンで中継する。
// 守り: 自サイトからの POST のみ / www.youtube.com の使うパスのみ(誰でも使える踏み台にしない)。
// 字幕の取得(player / timedtext)は通さない: 利用者の端末か自分のキーで行う
const PATHS = /^\/(youtubei\/v1\/search|feeds\/videos\.xml|oembed|@[^/]+)$/;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';

export async function onRequestPost({ request }) {
  const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403, { error: 'forbidden' });

  let p, target;
  try {
    p = await request.json();
    target = new URL(p.url);
  } catch { return reply(400, { error: 'bad request' }); }
  if (target.protocol !== 'https:' || target.hostname !== 'www.youtube.com' || !PATHS.test(target.pathname)) {
    return reply(403, { error: 'URL not allowed' });
  }

  const headers = {
    'User-Agent': p.headers?.['User-Agent'] || UA,
    'Accept-Language': 'ja,en;q=0.8'
  };
  if (p.headers?.['Content-Type']) headers['Content-Type'] = p.headers['Content-Type'];
  const post = p.method === 'POST';
  try {
    if (target.pathname === '/youtubei/v1/search') return reply(200, await search(JSON.parse(p.body)));
    const res = await fetch(target, {
      method: post ? 'POST' : 'GET',
      headers,
      body: post ? String(p.body || '') : undefined,
      signal: AbortSignal.timeout(Math.min(Number(p.timeoutMs) || 15000, 30000))
    });
    return reply(200, { status: res.status, body: await res.text(), contentType: res.headers.get('content-type') || '' });
  } catch {
    return reply(502, { error: 'YouTube に接続できません' });
  }
}

// 検索 API は Cloudflare の IP だと 403 になるが、検索結果ページは通る。
// ページ内の ytInitialData は API の応答と同じ形なので、アプリ側の解析はそのまま使える。
async function search({ query, params }) {
  const url = new URL('https://www.youtube.com/results?hl=ja&gl=JP');
  url.searchParams.set('search_query', String(query || ''));
  if (params) url.searchParams.set('sp', decodeURIComponent(params));
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'ja,en;q=0.8', Cookie: 'SOCS=CAI' },
    signal: AbortSignal.timeout(15000)
  });
  const body = extractInitialData(await res.text());
  return { status: body ? res.status : 502, body, contentType: 'application/json' };
}

export function extractInitialData(html) {
  const m = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
  return m ? m[1] : '';
}
