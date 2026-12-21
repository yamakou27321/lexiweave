/* 一時的なE2E検証スクリプト（CDP / Chrome headless） */
const fs = require('node:fs');
const path = require('node:path');

const PORT = 9333;
const BASE = 'http://127.0.0.1:4173/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wsUrl() {
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) { /* retry */ }
    await sleep(300);
  }
  throw new Error('CDP unavailable');
}

(async () => {
  const ws = new WebSocket(await wsUrl());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let seq = 0;
  const pending = new Map();
  const logs = [];

  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (p) { pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); }
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      logs.push('EXCEPTION: ' + (d.exception?.description || d.text));
    }
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      logs.push('CONSOLE ' + msg.params.type + ': ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      logs.push('LOG: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
    }
  };

  function send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }

  async function ev(expression, awaitPromise = false) {
    const r = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise, userGesture: true
    });
    if (r.exceptionDetails) {
      throw new Error('EVAL: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result.value;
  }

  async function shot(name) {
    const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const file = path.join(__dirname, '..', '.tmp', name);
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
    screenWidth: 390, screenHeight: 844
  });

  await send('Page.navigate', { url: BASE });
  await sleep(1200);

  // 開発用: 事前にオリジンの保存データを消してクリーンな状態から
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(250);
  await send('Storage.clearDataForOrigin', {
    origin: 'http://127.0.0.1:4173',
    storageTypes: 'local_storage,cache_storage,service_workers'
  });
  await send('Page.navigate', { url: BASE });
  await sleep(1600);

  for (let i = 0; i < 20; i++) {
    const ok = await ev('typeof AppCore !== "undefined" && typeof Store !== "undefined" && document.readyState === "complete"');
    if (ok) break;
    await sleep(250);
  }

  const out = {};
  out.boot = await ev(`({
    core: typeof AppCore, store: typeof Store, api: typeof API,
    screens: document.querySelectorAll('.screen').length,
    navs: document.querySelectorAll('.nav-btn').length,
    active: document.querySelector('.screen.is-active')?.id,
    cards: Store.state.cards.length,
    storageKey: Object.keys(localStorage)
  })`);

  // 1) preset
  await ev(`document.querySelector('#emptyPreset').click()`);
  await sleep(700);
  out.preset = await ev(`({
    cards: Store.state.cards.length,
    due: document.querySelector('#dueCount').textContent,
    all: document.querySelector('#allCount').textContent,
    total: document.querySelector('#statTotal').textContent,
    emptyHidden: document.querySelector('#emptyCta').hidden,
    chips: document.querySelectorAll('#tagChips .chip').length
  })`);
  out.theme = await ev(`({
    bodyBg: getComputedStyle(document.body).backgroundColor,
    heroTop: getComputedStyle(document.querySelector('.hero')).borderTopColor,
    countFont: getComputedStyle(document.querySelector('#dueCount')).fontFamily,
    navBg: getComputedStyle(document.querySelector('#bottomNav')).backgroundColor,
    tagBg: getComputedStyle(document.querySelector('#tagChips .chip')).backgroundColor
  })`);
  await shot('01-home.png');

  // 2) editor
  await ev(`document.querySelector('[data-nav="editor"]').click()`);
  await sleep(450);
  await ev(`(() => {
    const t = document.querySelector('#editorInput');
    t.value = 'negotiate -> 交渉する #仕事\\nitinerary 旅程 #旅行\\nresilient\\ntake care of（世話する）';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(500);
  out.parse = await ev(`({
    count: document.querySelector('#parseCount').textContent,
    addDisabled: document.querySelector('#addBtn').disabled,
    rows: document.querySelectorAll('.preview-item').length,
    terms: [...document.querySelectorAll('.preview-term')].map(e => e.textContent)
  })`);
  await shot('02-editor.png');

  await ev(`document.querySelector('#addBtn').click()`);
  await sleep(7000);
  out.added = await ev(`({
    cards: Store.state.cards.length,
    rows: document.querySelectorAll('.preview-item').length,
    toast: document.querySelector('#toast').textContent,
    detail: Store.state.cards.filter(c => ['negotiate','itinerary','resilient','take care of'].includes(c.term)).map(c => ({
      term: c.term, meaning: c.meaning, definition: (c.definition || '').slice(0, 60), reading: c.reading, pos: c.pos,
      hasExample: !!c.example, note: (c.note || '').slice(0, 50), legacyNote: /^英定義/.test(c.note || ''), audio: !!c.audioUrl
    })),
    statuses: [...document.querySelectorAll('.preview-item')].map(e => e.className)
  })`);

  // 3) home + study
  await ev(`document.querySelector('[data-nav="home"]').click()`);
  await sleep(400);
  out.home = await ev(`({
    due: document.querySelector('#dueCount').textContent,
    newCount: document.querySelector('#newCount').textContent,
    all: document.querySelector('#allCount').textContent,
    known: document.querySelector('#statKnown').textContent,
    streak: document.querySelector('#statStreak').textContent
  })`);

  await ev(`document.querySelector('#startReview').click()`);
  await sleep(600);
  out.study1 = await ev(`({
    active: document.querySelector('#screen-study').classList.contains('is-active'),
    counter: document.querySelector('#studyCounter').textContent,
    term: document.querySelector('.card-term')?.textContent,
    goodDisabled: document.querySelector('#goodBtn').disabled,
    bodyStudying: document.body.classList.contains('is-studying'),
    navHidden: getComputedStyle(document.querySelector('#bottomNav')).display,
    queue: document.querySelector('#cardStage').querySelector('.study-card') ? 'card' : 'none'
  })`);

  await ev(`document.querySelector('#flipBtn').click()`);
  await sleep(700);
  out.studyFlipped = await ev(`({
    flipped: document.querySelector('#studyCard').classList.contains('is-flipped'),
    goodDisabled: document.querySelector('#goodBtn').disabled,
    meaning: document.querySelector('.back-meaning')?.textContent,
    hasExample: !!document.querySelector('.back-example'),
    meta: document.querySelector('.back-meta')?.textContent
  })`);

  await ev(`document.querySelector('#goodBtn').click()`);
  await sleep(800);
  out.studyAfterGood = await ev(`({
    counter: document.querySelector('#studyCounter').textContent,
    studied: Store.state.history[AppCore.todayKey()]?.studied,
    good: Store.state.history[AppCore.todayKey()]?.good
  })`);

  // 4) swipe: 表面を右スワイプ → めくれる / 裏面を左スワイプ → まだ
  const cardBox = await ev(`(() => { const r = document.querySelector('#cardStage').getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2}; })()`);
  async function drag(fromX, toX) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fromX, y: cardBox.y, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fromX + (toX - fromX) / 2, y: cardBox.y, button: 'left', buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: toX, y: cardBox.y, button: 'left', buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: toX, y: cardBox.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(700);
  }
  await drag(cardBox.x - 80, cardBox.x + 80);
  out.swipeFlip = await ev(`({
    counter: document.querySelector('#studyCounter').textContent,
    flipped: document.querySelector('#studyCard').classList.contains('is-flipped')
  })`);

  await sleep(300);
  await shot('03-study-back.png');
  out.screenshotStudy = '03-study-back.png';

  await drag(cardBox.x + 80, cardBox.x - 80);
  out.swipeGrade = await ev(`({
    counter: document.querySelector('#studyCounter').textContent,
    studied: Store.state.history[AppCore.todayKey()]?.studied,
    again: Store.state.history[AppCore.todayKey()]?.again
  })`);

  await ev(`document.querySelector('#quitStudy').click()`);
  await sleep(500);
  out.afterQuit = await ev(`({
    active: document.querySelector('.screen.is-active')?.id,
    bodyStudying: document.body.classList.contains('is-studying'),
    toast: document.querySelector('#toast').textContent
  })`);

  // 5) deck + edit
  await ev(`document.querySelector('#deckBtn').click()`);
  await sleep(400);
  out.deck = await ev(`({
    open: document.querySelector('#deckSheet').classList.contains('is-open'),
    rows: document.querySelectorAll('#deckList .deck-item').length
  })`);
  await shot('05-deck.png');
  await ev(`(() => { const s = document.querySelector('#deckSearch'); s.value='resilient'; s.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
  await sleep(300);
  out.deckSearch = await ev(`({
    rows: document.querySelectorAll('#deckList .deck-item').length,
    first: document.querySelector('#deckList .deck-item-term')?.textContent
  })`);
  await ev(`document.querySelector('#deckList .deck-item').click()`);
  await sleep(400);
  out.editOpen = await ev(`({
    open: document.querySelector('#editSheet').classList.contains('is-open'),
    term: document.querySelector('#editTerm').value,
    definition: document.querySelector('#editDefinition').value,
    meta: document.querySelector('#editMeta').textContent
  })`);
  await shot('06-edit.png');
  await ev(`(() => {
    document.querySelector('#editMeaning').value = '立ち直りが早い、しなやかな';
    document.querySelector('#editForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return true;
  })()`);
  await sleep(400);
  out.editSaved = await ev(`({
    open: document.querySelector('#editSheet').classList.contains('is-open'),
    meaning: Store.state.cards.find(c => c.term === 'resilient')?.meaning,
    toast: document.querySelector('#toast').textContent
  })`);

  // 6) settings error path
  await ev(`document.querySelector('#settingsBtn').click()`);
  await sleep(300);
  out.settings = await ev(`({
    open: document.querySelector('#settingsSheet').classList.contains('is-open'),
    size: document.querySelector('#setSessionSize').value,
    autoAudio: document.querySelector('#setAutoAudio').checked,
    storage: document.querySelector('#storageInfo').textContent
  })`);
  await shot('07-settings.png');
  await ev(`document.querySelector('#testKey').click()`);
  await sleep(500);
  out.testKeyNoKey = await ev(`document.querySelector('#toast').textContent`);

  // 6.5) Gemini補完パスをモックFetchで検証（実キーなしでロジックだけ）
  await ev(`(() => {
    const key = document.querySelector('#setKey');
    const auto = document.querySelector('#setAutoEnrich');
    key.value = 'test-key';
    auto.checked = true;
    key.dispatchEvent(new Event('change', { bubbles: true }));
    auto.dispatchEvent(new Event('change', { bubbles: true }));
    window.__origFetch = window.fetch;
    window.fetch = function (url, opts) {
      if (String(url).indexOf('generativelanguage.googleapis.com') !== -1) {
        const body = JSON.parse(opts.body);
        const parts = body.contents[0].parts;
        if (parts.some(p => p.inlineData)) {
          const ocr = [{ term: 'invoice', meaning: '請求書', tags: ['仕事'] }];
          return Promise.resolve(new Response(JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(ocr) }] } }]
          }), { status: 200, headers: { 'content-type': 'application/json' } }));
        }
        const input = JSON.parse(parts[0].text);
        const out = input.map((it, i) => ({
          index: i, term: it.term, meaning: 'モック訳', reading: 'mɒk', pos: '形容詞',
          example: 'Please ' + it.term + ' at the counter.',
          exampleJa: 'カウンターで ' + it.term + ' してください。', tags: ['接客']
        }));
        return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }), {
          status: 200, headers: { 'content-type': 'application/json' }
        }));
      }
      return window.__origFetch(url, opts);
    };
    document.querySelector('#settingsSheet [data-close]').click();
    return true;
  })()`);

  await ev(`document.querySelector('[data-nav="editor"]').click()`);
  await sleep(300);
  await ev(`(() => {
    const t = document.querySelector('#editorInput');
    t.value = 'meticulous';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(350);
  await ev(`document.querySelector('#addBtn').click()`);
  await sleep(2200);
  out.geminiMock = await ev(`(() => {
    const c = Store.state.cards.find(x => x.term === 'meticulous');
    return { cards: Store.state.cards.length, card: c && {
      meaning: c.meaning, reading: c.reading, pos: c.pos,
      example: c.example, exampleJa: c.exampleJa, tags: c.tags
    }, rows: document.querySelectorAll('.preview-item').length };
  })()`);

  // 6.6) 学習画面の「例文をAIで作る」を検証
  await ev(`(() => {
    const c = Store.state.cards.find(x => x.term === 'meticulous');
    Store.updateCard(c.id, { example: '', exampleJa: '', tags: ['テスト'] });
    return true;
  })()`);
  await ev(`document.querySelector('[data-nav="home"]').click()`);
  await sleep(400);
  await ev(`document.querySelector('#tagChips .chip[data-tag="テスト"]').click()`);
  await sleep(500);
  await ev(`document.querySelector('#flipBtn').click()`);
  await sleep(700);
  out.generateButton = await ev(`({
    counter: document.querySelector('#studyCounter').textContent,
    has: !!document.querySelector('[data-generate]'),
    label: document.querySelector('[data-generate]')?.textContent || null,
    flipped: document.querySelector('#studyCard').classList.contains('is-flipped')
  })`);
  await ev(`document.querySelector('[data-generate]').click()`);
  await sleep(1400);
  out.generateResult = await ev(`(() => {
    const c = Store.state.cards.find(x => x.term === 'meticulous');
    return {
      example: c.example, exampleJa: c.exampleJa,
      backHasExample: !!document.querySelector('.back-example'),
      flipped: document.querySelector('#studyCard').classList.contains('is-flipped'),
      toast: document.querySelector('#toast').textContent
    };
  })()`);
  await ev(`document.querySelector('#quitStudy').click()`);
  await sleep(400);

  // 6.6b) 1枚だけ学習してサマリー→「続けて学習」の挙動を確認
  await ev(`document.querySelector('[data-nav="home"]').click()`);
  await sleep(500);
  await ev(`document.querySelector('#tagChips .chip[data-tag="テスト"]').click()`);
  await sleep(500);
  out.summaryStart = await ev(`({
    active: document.querySelector('#screen-study').classList.contains('is-active'),
    counter: document.querySelector('#studyCounter').textContent,
    term: document.querySelector('.card-term')?.textContent
  })`);
  await ev(`document.querySelector('#flipBtn').click()`);
  await sleep(500);
  await ev(`document.querySelector('#goodBtn').click()`);
  await sleep(800);
  out.summary = await ev(`({
    shown: !!document.querySelector('#studySummary'),
    title: document.querySelector('#studySummary h2')?.textContent,
    score: document.querySelector('#studySummary .summary-score')?.textContent,
    buttons: [...document.querySelectorAll('#studySummary [data-summary]')].map(b => b.textContent),
    finished: document.querySelector('#screen-study').classList.contains('is-finished')
  })`);
  await shot('09-summary.png');
  await ev(`document.querySelector('[data-summary="again"]').click()`);
  await sleep(700);
  out.summaryContinue = await ev(`({
    active: document.querySelector('.screen.is-active')?.id,
    toast: document.querySelector('#toast').textContent
  })`);

  // 6.7) OCR（Geminiモック）→ メモ欄へ反映
  await ev(`document.querySelector('[data-nav="editor"]').click()`);
  await sleep(300);
  await ev(`document.querySelector('#ocrBtn').click()`);
  await sleep(300);
  await ev(`(async () => {
    const blob = await (await window.__origFetch('icon-192.png')).blob();
    const file = new File([blob], 'note.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const inp = document.querySelector('#ocrFile');
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`, true);
  await sleep(700);
  out.ocrReady = await ev(`({
    runEnabled: !document.querySelector('#ocrRun').disabled,
    previewShown: !document.querySelector('#ocrPreview').hidden
  })`);
  await shot('08-ocr.png');
  await ev(`document.querySelector('#ocrRun').click()`);
  await sleep(1400);
  out.ocr = await ev(`({
    sheetOpen: document.querySelector('#ocrSheet').classList.contains('is-open'),
    screen: document.querySelector('.screen.is-active')?.id,
    value: document.querySelector('#editorInput').value,
    count: document.querySelector('#parseCount').textContent,
    status: document.querySelector('#ocrStatus').textContent
  })`);

  // 7) persistence
  await send('Page.reload');
  await sleep(1500);
  for (let i = 0; i < 20; i++) {
    const ok = await ev('typeof Store !== "undefined" && document.readyState === "complete"');
    if (ok) break;
    await sleep(250);
  }
  out.afterReload = await ev(`({
    cards: Store.state.cards.length,
    resilient: Store.state.cards.find(c => c.term === 'resilient')?.meaning,
    resilientDefinition: Store.state.cards.find(c => c.term === 'resilient')?.definition,
    meticulous: Store.state.cards.find(c => c.term === 'meticulous')?.meaning,
    legacyNote: Store.state.cards.some(c => /^英定義/.test(c.note || '')),
    studied: Store.state.history[AppCore.todayKey()]?.studied
  })`);
  await ev(`document.querySelector('[data-nav="home"]').click()`);
  await sleep(500);
  await shot('04-home-after.png');

  // 8) Service Worker オフライン起動
  out.sw = await ev(`(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { controller: !!navigator.serviceWorker.controller, scope: reg.scope };
  })()`, true);
  await send('Network.enable');
  await send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
  });
  await send('Page.reload');
  await sleep(1800);
  out.offlineReload = await ev(`({
    ready: document.readyState,
    core: typeof AppCore,
    cards: typeof Store !== 'undefined' ? Store.state.cards.length : null,
    online: navigator.onLine,
    active: document.querySelector('.screen.is-active')?.id
  })`);
  await send('Network.emulateNetworkConditions', {
    offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
  });

  out.logs = logs;
  fs.writeFileSync(path.join(__dirname, '..', '.tmp', 'e2e-result.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log(JSON.stringify(out, null, 2));
  ws.close();
})().catch((e) => {
  console.error('E2E FAILED:', e && e.stack || e);
  process.exit(1);
});
