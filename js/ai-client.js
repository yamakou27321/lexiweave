/* ============================================================
 * ai-client.js — キー不要のハイブリッドAI
 *  1) Cloudflare Worker 経由のクラウドLLM
 *  2) 失敗/429/5xx/オフライン/ローカルモード時はブラウザ内AI
 *       Chrome組み込みAI → Transformers.js(Qwen2.5-0.5B, 必要時のみ読込)
 * 呼び出し側は generateAIResponse(prompt, options) だけ使う。
 * ============================================================ */
(function (global) {
  'use strict';

  var PREF_KEY = 'lexiweave.ai';
  var LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
  var MODEL = 'onnx-community/Qwen2.5-0.5B-Instruct';
  var MAX_PROMPT = 2000;
  var LM_OPTS = {
    expectedInputs: [{ type: 'text', languages: ['en', 'ja'] }],
    expectedOutputs: [{ type: 'text', languages: ['ja'] }]
  };

  function prefs() {
    try { return JSON.parse(global.localStorage.getItem(PREF_KEY)) || {}; } catch (e) { return {}; }
  }
  function setPref(k, v) {
    var p = prefs(); p[k] = v;
    try { global.localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* noop */ }
  }
  function endpoint() { return String((global.AI_CONFIG && global.AI_CONFIG.endpoint) || '').trim(); }

  /* ---------- 状態バッジ ---------- */
  var hideTimer = null;
  function status(label, reason, percent) {
    var doc = global.document;
    if (!doc || !doc.body) return;
    var el = doc.getElementById('aiBadge');
    if (!el) {
      el = doc.createElement('div');
      el.id = 'aiBadge';
      el.setAttribute('role', 'status');
      el.appendChild(doc.createElement('span'));
      el.appendChild(doc.createElement('progress')).max = 100;
      doc.body.appendChild(el);
    }
    el.firstChild.textContent = label + (reason ? '（' + reason + '）' : '') +
      (percent != null ? ' ' + Math.round(percent) + '%' : '');
    el.lastChild.hidden = percent == null;
    if (percent != null) el.lastChild.value = percent;
    el.classList.add('is-show');
    clearTimeout(hideTimer);
    if (percent == null) hideTimer = setTimeout(function () { el.classList.remove('is-show'); }, 5000);
  }

  /* ---------- クラウド ---------- */
  function callCloud(prompt, o) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, o.timeoutMs || 60000);
    return global.fetch(endpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: prompt, system: o.system || '', json: !!o.json, schema: o.schema, temperature: o.temperature, maxTokens: o.maxTokens }),
      signal: ctl.signal
    }).then(function (res) {
      if (!res.ok) { var e = new Error('クラウドAIエラー（HTTP ' + res.status + '）'); e.status = res.status; throw e; }
      return res.json();
    }).then(function (data) {
      if (!data || !data.text) throw new Error('クラウドAIの応答が空でした。');
      return data.text;
    }).finally(function () { clearTimeout(timer); });
  }

  // 429/5xx/413/通信失敗はローカルへ。403などの設定ミスは隠さずエラーにする
  function fallbackReason(err) {
    var s = err && err.status;
    if (s === 429) return 'クラウドが混雑・上限';
    if (s === 413) return '長文のためクラウド上限超え';
    if (s >= 500) return 'クラウドのエラー';
    if (!s) return 'クラウドに接続できません';
    return null;
  }

  /* ---------- ブラウザ内AI ---------- */
  function askDownload() {
    if (prefs().downloadOk) return;
    var ok = global.confirm('ブラウザ内AIを使うには、初回だけAIモデル（数百MB以上）のダウンロードが必要です。Wi-Fiをおすすめします。ダウンロードしますか？');
    if (!ok) throw new Error('ブラウザ内AIのダウンロードをキャンセルしました。');
    setPref('downloadOk', true);
  }

  function withJsonHint(o) {
    return (o.system || '') + (o.json ? '\n出力は有効なJSONのみ。説明やコードブロックは書かない。' +
      (o.schema ? '次のスキーマに従う: ' + JSON.stringify(o.schema) : '') : '');
  }

  function callBuiltin(prompt, o, reason) {
    var LM = global.LanguageModel;
    if (!LM) return Promise.reject(new Error('組み込みAIなし'));
    return LM.availability(LM_OPTS).then(function (a) {
      if (a === 'unavailable') throw new Error('組み込みAIなし');
      if (a !== 'available') askDownload();
      var sys = withJsonHint(o);
      return LM.create(Object.assign({}, LM_OPTS, {
        initialPrompts: sys ? [{ role: 'system', content: sys }] : [],
        monitor: function (m) {
          m.addEventListener('downloadprogress', function (e) { if (e.loaded < 1) status('⚡ Browser AI 準備中', reason, e.loaded * 100); });
        }
      }));
    }).then(function (session) {
      status('⚡ Browser AI', reason);
      return session.prompt(prompt).finally(function () { if (session.destroy) session.destroy(); });
    });
  }

  var generatorPromise = null;
  function loadGenerator(reason) {
    if (generatorPromise) return generatorPromise;
    status('📦 Local Model 読み込み中', reason, 0);
    generatorPromise = import(LIB).then(function (lib) {
      var load = function (device) {
        return lib.pipeline('text-generation', MODEL, {
          dtype: 'q4', device: device,
          progress_callback: function (p) {
            if (p && p.status === 'progress_total') status('📦 Local Model 読み込み中', reason, p.progress);
          }
        });
      };
      return global.navigator.gpu ? load('webgpu').catch(function () { return load('wasm'); }) : load('wasm');
    });
    generatorPromise.catch(function () { generatorPromise = null; });
    return generatorPromise;
  }

  function callTransformers(prompt, o, reason) {
    askDownload();
    return loadGenerator(reason).then(function (gen) {
      status('📦 Local Model 生成中', reason);
      var sys = withJsonHint(o);
      var messages = (sys ? [{ role: 'system', content: sys }] : []).concat({ role: 'user', content: prompt });
      return gen(messages, { max_new_tokens: Math.min(o.maxTokens || 512, 1024), do_sample: false });
    }).then(function (out) {
      var text = String(out[0].generated_text.at(-1).content || '').trim();
      if (!text) throw new Error('ブラウザ内AIの応答が空でした。');
      status('📦 Local Model', reason);
      return text;
    });
  }

  var queue = Promise.resolve();   // ローカル推論は同時に1つだけ
  function callLocal(prompt, o, reason) {
    var run = queue.then(function () {
      return callBuiltin(prompt, o, reason).catch(function (err) {
        if (/キャンセル/.test(err.message)) throw err;
        return (api.callTransformers || callTransformers)(prompt, o, reason);
      });
    });
    queue = run.catch(function () { });
    return run;
  }

  /* ---------- 自分のAPIキー ---------- */
  // キーは localStorage だけ(Gemini は従来どおり Store の設定、他は PREF_KEY)。Worker・同期・エクスポートには含めない
  var PROVIDERS = {
    gemini: { label: 'Gemini', model: 'gemini-3.5-flash-lite', url: 'https://generativelanguage.googleapis.com/v1beta/models/' },
    openai: { label: 'OpenAI', model: 'gpt-5.6-luna', url: 'https://api.openai.com/v1/chat/completions' },
    anthropic: { label: 'Anthropic', model: 'claude-haiku-5-5', url: 'https://api.anthropic.com/v1/messages' },
    openrouter: { label: 'OpenRouter', model: 'openrouter/auto', url: 'https://openrouter.ai/api/v1/chat/completions' },
    custom: { label: 'カスタムAPI', model: '', url: '' }
  };

  function settings() { return (global.Store && global.Store.getState().settings) || {}; }
  function getOwn(p) {
    if (p === 'gemini') return { key: settings().geminiKey || '', model: settings().geminiModel || '' };
    var all = prefs().own || {};
    return Object.assign({ key: '', model: '', baseUrl: '' }, all[p]);
  }
  function setOwn(p, patch) {
    var all = prefs().own || {};
    all[p] = Object.assign({}, all[p], patch);
    setPref('own', all);
  }
  function isConfigured(p) {
    var c = getOwn(p);
    if (p === 'custom') return !!(c.baseUrl && c.model); // Ollama などはキー不要
    return !!(PROVIDERS[p] && c.key);
  }

  function customUrl(base) {
    var u = String(base || '').trim().replace(/\/+$/, '');
    // 平文でキーを送らない: http はこの端末内だけ
    if (!/^https:\/\//i.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(u)) {
      throw new Error('Base URL は https:// で入力してください（http は localhost のみ）。');
    }
    return /\/chat\/completions$/i.test(u) ? u : u + '/chat/completions';
  }

  function buildRequest(p, conf, prompt, o) {
    var def = PROVIDERS[p];
    if (!def) throw new Error('不明なプロバイダーです。');
    var key = String(conf.key || '').replace(/\s+/g, '');
    var model = String(conf.model || def.model).trim();
    if (!key && p !== 'custom') throw new Error(def.label + 'のAPIキーを入力してください。');
    if (!model) throw new Error('モデル名を入力してください。');
    var sys = withJsonHint(o);
    var max = o.maxTokens || 4096;
    var headers = { 'Content-Type': 'application/json' };
    var url = def.url;
    var body;
    if (p === 'gemini') {
      headers['x-goog-api-key'] = key;
      url += encodeURIComponent(model.replace(/^models\//, '')) + ':generateContent';
      body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: max } };
      if (sys) body.systemInstruction = { parts: [{ text: sys }] };
    } else if (p === 'anthropic') {
      headers['x-api-key'] = key;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      body = { model: model, max_tokens: max, messages: [{ role: 'user', content: prompt }] };
      if (sys) body.system = sys;
    } else {
      if (p === 'custom') url = customUrl(conf.baseUrl);
      if (key) headers.Authorization = 'Bearer ' + key;
      body = { model: model, messages: (sys ? [{ role: 'system', content: sys }] : []).concat({ role: 'user', content: prompt }) };
      body[p === 'openai' ? 'max_completion_tokens' : 'max_tokens'] = max;
    }
    return { url: url, headers: headers, body: body };
  }

  function readText(p, data) {
    var parts;
    if (p === 'gemini') {
      parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
      parts = parts.filter(function (x) { return !x.thought; });
    } else if (p === 'anthropic') {
      parts = (data.content || []).filter(function (x) { return x.type === 'text'; });
    } else {
      var c = (((data.choices || [])[0] || {}).message || {}).content;
      parts = Array.isArray(c) ? c : [{ text: c }];
    }
    return parts.map(function (x) { return x.text || ''; }).join('').trim();
  }

  function providerError(label, status, detail) {
    var msg = status === 401 || status === 403 ? 'APIキーが正しくないか、権限がありません'
      : status === 404 ? 'モデル名か Base URL が見つかりません'
      : status === 429 ? '利用上限に達しました（残高・レートを確認）'
      : status >= 500 ? 'サーバー側のエラーです'
      : 'リクエストが拒否されました';
    var e = new Error(label + ': ' + msg + '（HTTP ' + status + '）' + (detail ? ' ' + detail.slice(0, 160) : ''));
    e.status = status;
    return e;
  }

  function callOwn(p, prompt, o) {
    var req, conf = getOwn(p);
    if (o.key != null) conf.key = o.key;
    if (o.model) conf.model = o.model;
    try { req = buildRequest(p, conf, prompt, o); } catch (e) { return Promise.reject(e); }
    var label = PROVIDERS[p].label;
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, o.timeoutMs || 60000);
    return global.fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: ctl.signal })
      .catch(function (e) {
        throw new Error(label + (e && e.name === 'AbortError' ? ': タイムアウトしました。' : ': 接続できません（通信状態・URL・CORS設定を確認）。'));
      })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            var d = String((data.error && (data.error.message || data.error)) || '');
            if (conf.key) d = d.split(conf.key).join('***');
            throw providerError(label, res.status, d);
          }
          var text = readText(p, data);
          if (!text) throw new Error(label + ': 応答が空でした。');
          status('🔑 ' + label);
          return text;
        });
      })
      .finally(function () { clearTimeout(timer); });
  }

  /* ---------- 公開インターフェース ---------- */
  function generateAIResponse(prompt, options) {
    var o = options || {};
    var reason = null;
    var provider = o.provider || settings().aiProvider || 'auto';
    if (!prefs().localOnly && provider !== 'auto') return callOwn(provider, prompt, o); // 自分のキー: エラーは隠さず表示
    if (prefs().localOnly) reason = 'ローカルAIモード';
    else if (!endpoint()) reason = 'クラウド未設定';
    else if (global.navigator && global.navigator.onLine === false) reason = 'オフライン';
    else if (prompt.length > MAX_PROMPT) reason = '長文のためクラウド上限超え';
    if (reason) return callLocal(prompt, o, reason);
    return callCloud(prompt, o).then(function (text) {
      status('☁️ Cloud AI');
      return text;
    }, function (err) {
      var why = fallbackReason(err);
      if (!why) throw err;
      return callLocal(prompt, o, why);
    });
  }

  /** api.js 向け: Gemini形式のpayloadを受けて、Gemini形式で返す */
  function asGemini(payload, timeoutMs, provider) {
    var parts = (payload.contents || []).reduce(function (all, c) { return all.concat(c.parts || []); }, []);
    if (parts.some(function (p) { return p.inlineData; })) {
      return Promise.reject(new Error('画像の読み取りは、自分のGemini APIキーを使う設定のときだけ使えます。'));
    }
    var cfg = payload.generationConfig || {};
    return generateAIResponse(parts.map(function (p) { return p.text || ''; }).join('\n'), {
      system: ((payload.systemInstruction && payload.systemInstruction.parts) || []).map(function (p) { return p.text; }).join('\n'),
      json: cfg.responseMimeType === 'application/json',
      schema: cfg.responseSchema,
      temperature: cfg.temperature,
      maxTokens: cfg.maxOutputTokens,
      timeoutMs: timeoutMs,
      provider: provider
    }).then(function (text) { return { candidates: [{ content: { parts: [{ text: text }] } }] }; });
  }

  // Workerも組み込みAIもなく、ローカルも未同意なら「AIなし」として今までどおり動く
  function isReady() {
    var p = prefs();
    return !!(endpoint() || p.localOnly || p.downloadOk);
  }

  var api = {
    generateAIResponse: generateAIResponse,
    asGemini: asGemini,
    isReady: isReady,
    PROVIDERS: PROVIDERS,
    buildRequest: buildRequest,
    getOwn: getOwn,
    setOwn: setOwn,
    isConfigured: isConfigured,
    isLocalOnly: function () { return !!prefs().localOnly; },
    setLocalOnly: function (on) { setPref('localOnly', !!on); }
  };
  global.AIClient = api;
  global.generateAIResponse = generateAIResponse;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
