const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/sync-core.js');
require('../js/core.js');
const norm = globalThis.AppCore.normalizeCard;

const card = (term, createdAt, updatedAt = createdAt, meaning = '') => ({ term, meaning, createdAt, updatedAt });
const side = (cards, tombs = {}, history = {}) => ({ cards, tombs, history });

test('更新時刻は読み込み直しても保たれる', () => {
  assert.equal(norm(card('a', 1, 9)).updatedAt, 9);
});

test('ケースA/B: 片方が空でも消えない', () => {
  const a = S.merge(side([card('a', 1)]), {}, norm);
  assert.deepEqual([a.cards.length, a.changed], [1, false]);
  const b = S.merge(side([]), side([card('a', 1)]), norm);
  assert.deepEqual([b.cards.length, b.changed], [1, true]);
});

test('ケースC: 重複なく統合し、学習の進んだ方が残る', () => {
  const local = side([card('Apple', 500), card('only-local', 1)]);
  const remote = side([card('apple', 1, 100, 'studied'), card('only-remote', 1)]);
  const m = S.merge(local, remote, norm);
  assert.deepEqual(m.cards.map((c) => c.term).sort(), ['apple', 'only-local', 'only-remote']);
  assert.equal(m.cards[0].meaning, 'studied');
  assert.equal(S.merge(m, remote, norm).changed, false);
});

test('削除記録は伝わり、作り直しは残る', () => {
  assert.equal(S.merge(side([card('a', 1)]), side([], { a: 50 }), norm).cards.length, 0);
  assert.equal(S.merge(side([card('a', 90)]), side([], { a: 50 }), norm).cards.length, 1);
});

test('送るのは cards / history / tombs だけ(APIキーは入らない)', () => {
  const p = S.payload({ cards: [], history: {}, tombs: {}, settings: { geminiKey: 'SECRET' }, changed: true });
  assert.deepEqual(Object.keys(p), ['cards', 'history', 'tombs']);
});

test('入力チェックとエラー表示', () => {
  assert.match(S.validate('login', 'x', '123456'), /形式/);
  assert.match(S.validate('login', 'a@b.co', '123'), /6文字/);
  assert.match(S.validate('signup', 'a@b.co', '123456', '000000'), /一致/);
  assert.equal(S.validate('login', 'a@b.co', '123456'), '');
  assert.match(S.errorMessage({ code: 'user_already_exists' }), /登録済み/);
  assert.match(S.errorMessage({ message: 'Invalid login credentials' }), /違います/);
  assert.match(S.errorMessage(new TypeError('Failed to fetch')), /ネットワーク/);
});

test('戻り先URLと認証パラメータの除去', () => {
  const at = (pathname) => S.redirectUrl({ origin: 'https://u.github.io', pathname });
  for (const p of ['/lexiweave/', '/lexiweave', '/lexiweave/index.html']) assert.equal(at(p), 'https://u.github.io/lexiweave/');
  assert.equal(S.redirectUrl({ origin: 'https://lexiweave-app.pages.dev', pathname: '/' }), 'https://lexiweave-app.pages.dev/');
  assert.equal(S.cleanAuthUrl('https://u.github.io/lexiweave/?code=abc&v=1'), 'https://u.github.io/lexiweave/?v=1');
});
