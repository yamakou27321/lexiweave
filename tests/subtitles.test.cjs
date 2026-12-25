const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');
const S = require('../js/subtitles.js');
require('../js/api.js');

const ID = 'AAAAAAAAAAA'; // テスト用の形式だけ合う値

function withFetch(handler, run) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return handler(String(url), init); };
  return Promise.resolve(run(calls)).finally(() => { globalThis.fetch = real; });
}

test('貼り付け: YouTube文字起こし(交互・同一行・時間単位・読み上げラベル・折り返し)', () => {
  const alt = C.parseSubtitles('0:05\nfirst line\nwrapped part\n1:02:15\nlater line');
  assert.deepEqual(alt.map((c) => [c.start, c.text]), [[5, 'first line wrapped part'], [3735, 'later line']]);
  assert.equal(alt[0].end, 3735);
  const inline = C.parseSubtitles('0:05 first line\n0:09 second line');
  assert.deepEqual(inline.map((c) => [c.start, c.text]), [[5, 'first line'], [9, 'second line']]);
  const labeled = C.parseSubtitles('1:055 seconds... \n');
  assert.equal(labeled[0].start, 65);
  const ja = C.parseSubtitles('1:051分5秒hello there\n1:101 minute, 10 seconds\nbye');
  assert.deepEqual(ja.map((c) => [c.start, c.text]), [[65, 'hello there'], [70, 'bye']]);
});

test('貼り付け: SRT / VTT / 時刻なし英文', () => {
  assert.equal(C.parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\nhi')[0].start, 1);
  assert.equal(C.parseSubtitles('WEBVTT\n\n00:01.000 --> 00:02.000\nhi')[0].start, 1);
  const plain = C.parseSubtitles('This is one. This is two! Is it 3.5 km? Yes');
  assert.deepEqual(plain.map((c) => c.text), ['This is one.', 'This is two!', 'Is it 3.5 km?', 'Yes']);
  assert.ok(plain.every((c) => c.start === null));
});

test('字幕の検査: 壊れた時刻・逆順は使わない', () => {
  assert.equal(S.cleanSegments([{ start: null, text: 'a' }]), null);
  assert.equal(S.cleanSegments([{ start: 5, text: 'a' }, { start: 1, text: 'b' }]), null);
  assert.equal(S.cleanSegments([{ start: 1, text: 'a' }, { start: 4, text: 'b' }])[0].end, 4);
});

test('キャッシュ: 共有テーブルを読み、無ければ null', async () => {
  globalThis.SYNC_CONFIG = { url: 'https://db.example', anonKey: 'anon' };
  await withFetch(() => Response.json([{ title: 't', segments: [{ start: 1, text: 'hi' }] }]), async (calls) => {
    assert.equal((await S.fetchCached(ID)).cues[0].text, 'hi');
    assert.match(calls[0].url, /^https:\/\/db\.example\/rest\/v1\/video_subtitles\?/);
    assert.equal(await S.fetchCached('bad id&x=1'), null);
    assert.equal(calls.length, 1);
  });
  await withFetch(() => new Response('no table', { status: 404 }), async () => {
    assert.equal(await S.fetchCached(ID), null);
  });
});

test('ガード: おまかせAI・他社キー・キーなしでは生成せず、通信もしない', async () => {
  await withFetch(() => Response.json({}), async (calls) => {
    for (const s of [{ aiProvider: 'auto', geminiKey: 'k' }, { aiProvider: 'openai', geminiKey: 'k' }, { aiProvider: 'gemini', geminiKey: '' }]) {
      await assert.rejects(S.generate(ID, s), /APIキー/);
    }
    assert.equal(calls.length, 0);
  });
});

test('生成: 自分のキーで Google へ直接送る(運営Workerは通らない)', async () => {
  const text = JSON.stringify([{ s: '00:01', t: 'hi' }, { s: '01:02', t: 'bye' }]);
  await withFetch(() => Response.json({ candidates: [{ content: { parts: [{ text }] } }] }), async (calls) => {
    const cues = await S.generate(ID, { aiProvider: 'gemini', geminiKey: 'k' });
    assert.deepEqual(cues.map((c) => c.start), [1, 62]);
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0].url).hostname, 'generativelanguage.googleapis.com');
    assert.match(calls[0].init.body, new RegExp('watch\\?v=' + ID));
  });
  assert.throws(() => S.parseGenerated({ candidates: [{ finishReason: 'MAX_TOKENS' }] }), /長すぎ/);
});

test('公開Webでは字幕の自動取得をしない', async () => {
  await withFetch(() => Response.json({}), async (calls) => {
    assert.equal(globalThis.API.canAutoFetchCaptions(), false);
    await assert.rejects(globalThis.API.fetchYouTubeCaptions(ID), /自動取得はできません/);
    assert.equal(calls.length, 0);
  });
});
