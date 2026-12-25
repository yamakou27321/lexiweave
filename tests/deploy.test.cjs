const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { build } = require('../scripts/deploy.cjs');

test('dist は公開ファイルだけで、sw.js のキャッシュ対象が揃っている', () => {
  const dist = build();
  const top = fs.readdirSync(dist);
  for (const bad of ['.git', '.github', '.claude', 'worker', 'tests', 'scripts', 'node_modules', 'android', 'package.json', 'supabase_setup.sql']) {
    assert.ok(!top.includes(bad), bad);
  }
  const shell = fs.readFileSync(path.join(dist, 'sw.js'), 'utf8').match(/const SHELL = \[([\s\S]*?)\]/)[1];
  for (const [, f] of shell.matchAll(/'\.\/([^']*)'/g)) assert.ok(!f || fs.existsSync(path.join(dist, f)), f);
  // Pages は *.html を拡張子なしへ転送する。転送された応答はオフライン表示に使えない
  assert.ok(!/\.html'/.test(shell));
});

test('YouTube中継は自サイトからの YouTube 宛てだけ通す', async () => {
  const { onRequestPost } = await import('../functions/api/proxy.js');
  const call = (origin, url) => onRequestPost({ request: new Request('https://a.pages.dev/api/proxy', {
    method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ url }) }) });
  assert.strictEqual((await call('https://evil.example', 'https://www.youtube.com/oembed')).status, 403);
  for (const url of ['https://example.com/oembed', 'http://www.youtube.com/oembed', 'https://www.youtube.com/watch?v=x']) {
    assert.strictEqual((await call('https://a.pages.dev', url)).status, 403, url);
  }
});

test('検索結果ページから ytInitialData を取り出す', async () => {
  const { extractInitialData } = await import('../functions/api/proxy.js');
  const json = '{"a":"};x","b":1}';
  assert.strictEqual(extractInitialData('<script nonce="n">var ytInitialData = ' + json + ';</script>'), json);
  assert.strictEqual(extractInitialData('<title>Sorry...</title>'), '');
});
