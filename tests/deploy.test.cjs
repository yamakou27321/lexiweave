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
