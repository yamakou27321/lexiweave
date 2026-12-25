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
