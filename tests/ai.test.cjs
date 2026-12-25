const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('AIClient: 成功はクラウド、429はローカルへ、403はエラー', async () => {
  globalThis.AI_CONFIG = { endpoint: 'https://w.example' };
  const AI = require('../js/ai-client.js');
  AI.callTransformers = async () => 'local';
  globalThis.confirm = () => true;
  const realFetch = globalThis.fetch;
  const respond = (status) => { globalThis.fetch = async () => new Response(JSON.stringify({ text: 'cloud' }), { status }); };
  try {
    respond(200); assert.equal(await AI.generateAIResponse('hi'), 'cloud');
    respond(429); assert.equal(await AI.generateAIResponse('hi'), 'local');
    respond(503); assert.equal(await AI.generateAIResponse('hi'), 'local');
    respond(403); await assert.rejects(AI.generateAIResponse('hi'), /403/);
    respond(200); assert.equal(await AI.generateAIResponse('x'.repeat(2001)), 'local');
    await assert.rejects(AI.asGemini({ contents: [{ parts: [{ inlineData: {} }] }] }), /画像/);
  } finally { globalThis.fetch = realFetch; }
});

test('Worker: オリジン・レート制限・文字数・中継', async () => {
  const { default: worker } = await import(pathToFileURL(path.join(__dirname, '../worker/src/index.js')));
  let allow = true;
  const env = { ALLOWED_ORIGINS: 'https://ok.example', GEMINI_API_KEY: 'k', LIMITER: { limit: async () => ({ success: allow }) } };
  const call = (origin, body) => worker.fetch(new Request('https://w', { method: 'POST', headers: { Origin: origin }, body: JSON.stringify(body) }), env);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] });
  try {
    assert.equal((await call('https://evil.example', { prompt: 'a' })).status, 403);
    assert.equal((await call('https://ok.example', { prompt: 'a'.repeat(2001) })).status, 413);
    const ok = await call('https://ok.example', { prompt: 'a' });
    assert.deepEqual([ok.status, (await ok.json()).text], [200, 'OK']);
    allow = false;
    assert.equal((await call('https://ok.example', { prompt: 'a' })).status, 429);
  } finally { globalThis.fetch = realFetch; }
});

const AIC = require('../js/ai-client.js');

test('各プロバイダーのリクエストとヘッダー', () => {
  const build = (p, extra) => AIC.buildRequest(p, { key: 'KEY', ...extra }, 'hi', { system: 's' });
  assert.match(build('gemini').url, /gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(build('gemini').headers['x-goog-api-key'], 'KEY');
  assert.equal(build('openai').headers.Authorization, 'Bearer KEY');
  assert.ok(build('openai').body.max_completion_tokens);
  const a = build('anthropic');
  assert.equal(a.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(a.headers['x-api-key'], 'KEY');
  assert.equal(a.body.system, 's');
  assert.match(build('openrouter').url, /openrouter\.ai/);
  assert.equal(build('custom', { baseUrl: 'http://localhost:11434/v1/', model: 'm' }).url, 'http://localhost:11434/v1/chat/completions');
  assert.throws(() => build('custom', { baseUrl: 'http://evil.example/v1', model: 'm' }), /https/);
  assert.throws(() => AIC.buildRequest('openai', { key: '' }, 'hi', {}), /APIキー/);
});

test('応答の読み取り・エラー表示(キーは伏せる)・Workerに自分のキーを送らない', async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  const answer = (status, body) => { globalThis.fetch = async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify(body), { status }); }; };
  const opts = { provider: 'anthropic', key: 'SECRET' };
  try {
    answer(200, { content: [{ type: 'thinking' }, { type: 'text', text: 'ok' }] });
    assert.equal(await AIC.generateAIResponse('hi', opts), 'ok');
    answer(200, { choices: [{ message: { content: 'ok2' } }] });
    assert.equal(await AIC.generateAIResponse('hi', { provider: 'openai', key: 'SECRET' }), 'ok2');
    answer(401, { error: { message: 'bad key SECRET' } });
    await assert.rejects(AIC.generateAIResponse('hi', opts), (e) => /401/.test(e.message) && !e.message.includes('SECRET'));
    seen.length = 0;
    answer(200, { text: 'cloud' });
    assert.equal(await AIC.generateAIResponse('hi', { provider: 'auto', key: 'SECRET' }), 'cloud');
    assert.ok(!JSON.stringify(seen[0].init).includes('SECRET'));
  } finally { globalThis.fetch = realFetch; }
});

test('既存キーの互換性・エクスポートにキーを含めない', () => {
  const mem = new Map([['vocabflow.v1', JSON.stringify({ cards: [], settings: { aiProvider: 'gemini', geminiKey: 'OLDKEY' } })]]);
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  globalThis.AppCore = require('../js/core.js');
  require('../js/store.js');
  const S = globalThis.Store;
  assert.equal(S.getState().settings.aiProvider, 'gemini');
  assert.equal(S.getState().settings.geminiKey, 'OLDKEY');
  assert.equal(AIC.getOwn('gemini').key, 'OLDKEY');
  AIC.setOwn('openai', { key: 'SECRET2' });
  const dump = JSON.stringify(S.exportData());
  assert.ok(!dump.includes('OLDKEY') && !dump.includes('SECRET2'));
  S.resetAll();
  assert.equal(mem.get('lexiweave.ai'), undefined);
});
