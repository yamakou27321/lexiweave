/* ============================================================
 * api.js — Free Dictionary / Gemini / OCR / 音声
 * 外部キーは端末の localStorage にのみ保存される（サーバー送信なし）。
 * ============================================================ */
(function (global) {
  'use strict';

  var DICT_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
  var GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  var DEFAULT_MODEL = 'gemini-3.5-flash-lite';
  var DEFAULT_FREELM_URL = 'http://localhost:3001/v1';
  var DEFAULT_FREELM_MODEL = 'auto';
  var LRCLIB_URL = 'https://lrclib.net/api/search';
  var DEPRECATED_MODELS = {
    'gemini-2.5-flash': DEFAULT_MODEL,
    'gemini-2.5-flash-lite': DEFAULT_MODEL,
    'gemini-2.0-flash': DEFAULT_MODEL,
    'gemini-2.0-flash-lite': DEFAULT_MODEL,
    'gemini-1.5-flash': DEFAULT_MODEL,
    'gemini-1.5-pro': DEFAULT_MODEL
  };

  function normalizeModel(model) {
    var m = String(model || '').trim().replace(/^models\//, '');
    if (!m) return DEFAULT_MODEL;
    return DEPRECATED_MODELS[m] || m;
  }

  function fetchJSON(url, options, timeoutMs) {
    var opts = Object.assign({}, options || {});
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 15000);
    opts.signal = ctrl.signal;
    return fetch(url, opts)
      .then(function (res) {
        return res.text().then(function (text) {
          var body = null;
          try { body = text ? JSON.parse(text) : null; } catch (err) { body = text; }
          if (!res.ok) {
            var msg = body && body.error && (body.error.message || body.error.status);
            if (!msg && body && body.title) msg = body.title;
            var e = new Error(msg || ('HTTP ' + res.status));
            e.status = res.status;
            e.body = body;
            throw e;
          }
          return body;
        });
      })
      .finally(function () { clearTimeout(timer); });
  }

  /** Android Native YouTubeBridge -> localhost /api/proxy -> direct fetch */
  function bridgeFetchText(url, opts) {
    var o = opts || {};
    var method = String(o.method || 'GET').toUpperCase();
    var headers = Object.assign({}, o.headers || {});
    var body = o.body !== undefined && o.body !== null ? String(o.body) : null;
    var timeoutMs = o.timeoutMs || 15000;

    var ytBridge = global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.YouTubeBridge;
    if (ytBridge && typeof ytBridge.fetchText === 'function') {
      return ytBridge.fetchText({
        url: url,
        method: method,
        headers: headers,
        body: body,
        timeoutMs: timeoutMs
      }).then(function (res) {
        var st = Number(res && res.status || 0);
        if (!o.allowErrorStatus && (st < 200 || st >= 300)) {
          var e = new Error('HTTP ' + st);
          e.status = st;
          e.body = res && res.body;
          throw e;
        }
        return {
          status: st,
          body: String((res && res.body) || ''),
          contentType: String((res && res.contentType) || '')
        };
      });
    }

    var isLocalDev = typeof location !== 'undefined'
      && location.protocol.indexOf('http') === 0
      && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');

    // 公開版(Cloudflare Pages)は functions/api/proxy.js が YouTube を中継する
    var isPagesYt = typeof location !== 'undefined'
      && /\.pages\.dev$/.test(location.hostname)
      && url.indexOf('https://www.youtube.com/') === 0;

    if (isLocalDev || isPagesYt) {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs + 2000);
      return fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url, method: method, headers: headers, body: body, timeoutMs: timeoutMs }),
        signal: ctrl.signal
      }).then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error((data && data.error) || ('Proxy HTTP ' + res.status));
          var st = Number(data && data.status || 0);
          if (!o.allowErrorStatus && (st < 200 || st >= 300)) {
            var e = new Error('HTTP ' + st);
            e.status = st;
            e.body = data && data.body;
            throw e;
          }
          return {
            status: st,
            body: String((data && data.body) || ''),
            contentType: String((data && data.contentType) || '')
          };
        });
      }).finally(function () { clearTimeout(timer); });
    }

    var directCtrl = new AbortController();
    var directTimer = setTimeout(function () { directCtrl.abort(); }, timeoutMs);
    return fetch(url, {
      method: method,
      headers: headers,
      body: body && (method === 'POST' || method === 'PUT') ? body : undefined,
      signal: directCtrl.signal
    }).then(function (res) {
      return res.text().then(function (text) {
        if (!o.allowErrorStatus && !res.ok) {
          var e = new Error('HTTP ' + res.status);
          e.status = res.status;
          e.body = text;
          throw e;
        }
        return {
          status: res.status,
          body: text,
          contentType: res.headers.get('content-type') || ''
        };
      });
    }).finally(function () { clearTimeout(directTimer); });
  }

  function isSingleWord(term) {
    return /^[A-Za-z][A-Za-z'’-]*$/.test(String(term || '').trim());
  }

  function normalizeAudio(url) {
    if (!url) return '';
    var s = String(url).trim();
    if (s.indexOf('//') === 0) s = 'https:' + s;
    else if (s.indexOf('http://') === 0) s = 'https://' + s.slice(7);
    return /^https:\/\//i.test(s) ? s : '';
  }

  /**
   * Free Dictionary API（キー不要・CORS可）
   * @returns {Promise<null|{reading,audioUrl,pos,definition,example,sourceUrl}>}
   */
  function lookupDictionary(term, timeoutMs) {
    var word = String(term || '').trim().toLowerCase();
    if (!isSingleWord(word)) return Promise.resolve(null);

    return fetchJSON(DICT_URL + encodeURIComponent(word), {}, timeoutMs || 12000)
      .then(function (data) {
        if (!Array.isArray(data) || !data.length) return null;
        var entry = data[0];
        var phonetics = Array.isArray(entry.phonetics) ? entry.phonetics : [];

        var withAudio = phonetics.filter(function (p) { return p && p.audio; })[0];
        var withText = phonetics.filter(function (p) { return p && p.text; })[0];
        var reading = (withAudio && withAudio.text) || (withText && withText.text) || entry.phonetic || '';
        reading = String(reading).replace(/^[/\[]+/, '').replace(/[/\]]+$/, '').trim();

        var meanings = Array.isArray(entry.meanings) ? entry.meanings : [];
        var allDefs = [];
        meanings.forEach(function (m) {
          (Array.isArray(m && m.definitions) ? m.definitions : []).forEach(function (d) {
            if (d && d.definition) allDefs.push({ def: d, pos: m.partOfSpeech || '' });
          });
        });
        var withExample = allDefs.filter(function (x) { return x.def.example; })[0];
        var picked = withExample || allDefs[0] || { def: {}, pos: (meanings[0] || {}).partOfSpeech || '' };

        return {
          reading: reading,
          audioUrl: normalizeAudio((withAudio && withAudio.audio) || ''),
          pos: picked.pos,
          definition: picked.def.definition || '',
          example: picked.def.example || '',
          sourceUrl: (entry.sourceUrls && entry.sourceUrls[0]) || ''
        };
      })
      .catch(function (err) {
        if (err && (err.status === 404 || err.status === 400)) return null;
        throw err;
      });
  }

  function geminiError(err) {
    var status = err && err.status;
    var detail = err && err.message && !/^HTTP \d+$/.test(err.message) ? String(err.message).slice(0, 160) : '';
    if (status === 400) {
      if (/api key|API_KEY/i.test(detail) || !detail) return new Error('Gemini APIキーが正しくありません（400）。Google AI Studioで発行したキー（AIza…）を貼り直してください。');
      return new Error('Gemini APIへのリクエストが拒否されました（400）: ' + detail);
    }
    if (status === 401) return new Error('Gemini APIキーが正しくありません（401）。キーを貼り直してください。');
    if (status === 403) return new Error('Gemini APIが許可されていません（403）。キーの制限・Generative Language APIの有効化を確認してください。' + (detail ? '（' + detail + '）' : ''));
    if (status === 404) return new Error('指定されたモデルが利用できません（404）。設定のモデルを gemini-3.5-flash-lite などに変更してください。');
    if (status === 429) return new Error('Gemini APIの利用上限に達しました（429）。少し待って再試行してください。');
    if (status >= 500) return new Error('Gemini APIが一時的に利用できません（' + status + '）。');
    if (err && err.name === 'AbortError') return new Error('Gemini APIがタイムアウトしました。');
    if (err && err.name === 'TypeError') return new Error('Gemini APIに接続できません。ネット接続を確認してください。' + (err.message && err.message !== 'Failed to fetch' ? '（' + err.message + '）' : ''));
    return err instanceof Error ? err : new Error(String(err));
  }

  /** 「GEMINI_API_KEY=AIza…」「"AIza…"」や改行・空白混じりの貼り付けを補正 */
  function sanitizeGeminiKey(raw) {
    var s = String(raw || '').trim().replace(/^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*[=:]\s*/, '');
    s = s.replace(/^["'`]+|["'`]+$/g, '');
    s = s.replace(/^Bearer\s+/i, '');
    return s.replace(/\s+/g, '');
  }

  function requireKey(settings) {
    var key = sanitizeGeminiKey(settings && settings.geminiKey);
    if (!key) throw new Error('設定でGemini APIキーを登録してください。');
    return key;
  }

  function hasNativeBridge() {
    var b = global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.YouTubeBridge;
    return !!(b && typeof b.fetchText === 'function');
  }

  /** Androidアプリ内でWebViewの通信が失敗した場合、ネイティブ通信で再試行する */
  function geminiViaBridge(url, key, payload, timeoutMs) {
    return bridgeFetchText(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(payload),
      timeoutMs: timeoutMs,
      allowErrorStatus: true
    }).then(function (res) {
      var body = null;
      try { body = res.body ? JSON.parse(res.body) : null; } catch (e) { body = res.body; }
      if (res.status < 200 || res.status >= 300) {
        var msg = body && body.error && (body.error.message || body.error.status);
        var e2 = new Error(msg || ('HTTP ' + res.status));
        e2.status = res.status;
        e2.body = body;
        throw e2;
      }
      return body;
    }, function (err) {
      var e3 = new Error((err && err.message) || 'Network error');
      e3.name = 'TypeError';
      throw e3;
    });
  }

  function callGemini(settings, payload, timeoutMs) {
    // Gemini(自分のキー)以外と、ローカルAIモードは ai-client.js へ
    var p = settings && settings.aiProvider;
    if (global.AIClient && p && (p !== 'gemini' || global.AIClient.isLocalOnly())) return global.AIClient.asGemini(payload, timeoutMs, p);
    var key;
    try { key = requireKey(settings); } catch (e) { return Promise.reject(e); }
    var model = normalizeModel(settings && settings.geminiModel);
    var url = GEMINI_BASE + encodeURIComponent(model) + ':generateContent';
    var ms = timeoutMs || 60000;
    return fetchJSON(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key
      },
      body: JSON.stringify(payload)
    }, ms)
      .catch(function (err) {
        if (err && err.name === 'TypeError' && hasNativeBridge()) {
          return geminiViaBridge(url, key, payload, ms);
        }
        throw err;
      })
      .catch(function (err) {
        throw geminiError(err);
      });
  }

  function parseJSONFromText(text) {
    var raw = String(text || '').trim();
    if (!raw) throw new Error('AIの応答が空でした。');
    var stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    try {
      return JSON.parse(stripped);
    } catch (err) {
      var m = stripped.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
      if (m) {
        try { return JSON.parse(m[0]); } catch (e2) { /* fallthrough */ }
      }
      throw new Error('AIの応答をJSONとして解析できませんでした。');
    }
  }

  function hasAIConfig(settings) {
    if (!settings) return false;
    var p = settings.aiProvider;
    if (global.AIClient) {
      if (global.AIClient.isLocalOnly()) return true;
      if (p === 'auto') return global.AIClient.isReady();
      if (p && p !== 'gemini' && p !== 'freellmapi') return global.AIClient.isConfigured(p);
    }
    if (settings.aiProvider === 'freellmapi') {
      return !!String(settings.freeLlmBaseUrl || '').trim();
    }
    return !!String(settings.geminiKey || '').trim();
  }

  function freeLlmError(err) {
    var status = err && err.status;
    if (status === 401 || status === 403) return new Error('FreeLLMAPIの認証に失敗しました（' + status + '）。APIキーを確認してください。');
    if (status === 404) return new Error('FreeLLMAPIのURLまたはモデルが見つかりません（404）。Base URLを確認してください。');
    if (status === 429) return new Error('FreeLLMAPIの利用上限に達しました（429）。少し待って再試行してください。');
    if (status >= 500) return new Error('FreeLLMAPIサーバーエラー（' + status + '）。');
    if (err && err.name === 'AbortError') return new Error('FreeLLMAPIがタイムアウトしました。');
    if (err && err.name === 'TypeError') return new Error('FreeLLMAPIに接続できません。サーバー起動状態・URL・CORS設定を確認してください。');
    var m = String((err && err.message) || '');
    if (!status && /failed to connect|ECONNREFUSED|refused|timed? ?out|timeout|unable to resolve|unreachable|EHOSTUNREACH|ENOTFOUND|接続できません/i.test(m)) {
      return new Error('FreeLLMAPIサーバーに接続できません。PCでサーバーが起動しているか、スマホとPCが同じWi-Fiか、URLのIPアドレス・ポートが正しいか確認してください。（' + m.slice(0, 120) + '）');
    }
    if (/Cleartext HTTP traffic/i.test(m)) {
      return new Error('http:// の通信がブロックされました。アプリを最新版に更新してください。（' + m.slice(0, 80) + '）');
    }
    return err instanceof Error ? err : new Error(String(err));
  }

  function sanitizeFreeLlmUrl(raw) {
    var s = String(raw || '').trim().replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, '').replace(/^["']|["']$/g, '').trim();
    s = s.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '');
    return s;
  }

  function sanitizeFreeLlmKey(raw) {
    var s = String(raw || '').trim().replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, '').replace(/^["']|["']$/g, '').trim();
    return s.replace(/^Bearer\s+/i, '').trim();
  }

  function isLoopbackUrl(u) {
    return /^https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i.test(String(u || ''));
  }

  function callFreeLlm(settings, messages, opts) {
    var o = opts || {};
    var base = sanitizeFreeLlmUrl((settings && settings.freeLlmBaseUrl) || DEFAULT_FREELM_URL);
    if (!base) return Promise.reject(new Error('設定でFreeLLMAPIのBase URLを入力してください。'));
    if (!/^https?:\/\//i.test(base)) {
      return Promise.reject(new Error('Base URLは http:// または https:// から入力してください（例: http://192.168.1.10:3001/v1）。'));
    }
    // スマホアプリ内の localhost / 127.0.0.1 は「スマホ自身」を指すため、PCで動くサーバーには届かない
    if (hasNativeBridge() && isLoopbackUrl(base)) {
      return Promise.reject(new Error(
        'スマホアプリでは ' + base.replace(/\/v1$/i, '') + ' に接続できません（localhost はスマホ自身を指します）。' +
        'PCと同じWi-Fiにつなぎ、Base URLを「http://PCのIPアドレス:ポート/v1」（例: http://192.168.1.10:3001/v1）に変更してください。' +
        'PC側のサーバーは 0.0.0.0 で待ち受けるよう起動し、ファイアウォールでポートを許可してください。'
      ));
    }
    var url = /\/chat\/completions$/i.test(base) ? base : (base + '/chat/completions');
    var headers = { 'Content-Type': 'application/json' };
    var key = sanitizeFreeLlmKey((settings && settings.freeLlmKey) || '');
    if (key) headers.Authorization = 'Bearer ' + key;

    var body = {
      model: String((settings && settings.freeLlmModel) || DEFAULT_FREELM_MODEL).trim() || DEFAULT_FREELM_MODEL,
      messages: messages,
      temperature: typeof o.temperature === 'number' ? o.temperature : 0.3,
      max_tokens: o.maxTokens || 4096
    };

    return bridgeFetchText(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
      timeoutMs: o.timeoutMs || 60000,
      allowErrorStatus: true
    })
      .then(function (res) {
        var data = null;
        try { data = res && res.body ? JSON.parse(res.body) : null; } catch (e) { data = null; }
        var st = Number(res && res.status || 0);
        if (st < 200 || st >= 300) {
          var errMsg = (data && data.error && (data.error.message || data.error)) || (data && data.message) || ('HTTP ' + st);
          var err = new Error(typeof errMsg === 'string' ? errMsg : ('HTTP ' + st));
          err.status = st;
          err.body = data || (res && res.body);
          throw err;
        }
        var choice = data && data.choices && data.choices[0];
        var content = choice && choice.message && choice.message.content;
        if (Array.isArray(content)) {
          content = content.map(function (p) { return (p && p.text) || ''; }).join('');
        }
        var out = String(content || '').trim();
        if (!out) throw new Error('FreeLLMAPIの応答が空でした。');
        return out;
      })
      .catch(function (err) {
        throw freeLlmError(err);
      });
  }

  function callAIText(settings, systemPrompt, userPrompt, opts) {
    var o = opts || {};
    if (settings && settings.aiProvider === 'freellmapi') {
      var msgs = [];
      if (systemPrompt) msgs.push({ role: 'system', content: systemPrompt });
      msgs.push({ role: 'user', content: userPrompt });
      return callFreeLlm(settings, msgs, o);
    }
    var payload = {
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: typeof o.temperature === 'number' ? o.temperature : 0.3,
        maxOutputTokens: o.maxTokens || 4096
      }
    };
    if (systemPrompt) payload.systemInstruction = { parts: [{ text: systemPrompt }] };
    if (o.json) payload.generationConfig.responseMimeType = 'application/json';
    if (o.schema) payload.generationConfig.responseSchema = o.schema;
    return callGemini(settings, payload, o.timeoutMs || 60000).then(function (res) {
      var candidate = res && res.candidates && res.candidates[0];
      if (!candidate) {
        var block = res && res.promptFeedback && res.promptFeedback.blockReason;
        throw new Error('Geminiが応答を返しませんでした' + (block ? '（' + block + '）' : '') + '。');
      }
      var parts = (candidate.content && candidate.content.parts) || [];
      var out = parts.filter(function (p) { return p && !p.thought; })
        .map(function (p) { return p.text || ''; }).join('').trim();
      if (!out) throw new Error('Geminiの応答が空でした。');
      return out;
    });
  }

  function readGeminiJSON(response) {
    var candidate = response && response.candidates && response.candidates[0];
    if (!candidate) {
      var block = response && response.promptFeedback && response.promptFeedback.blockReason;
      throw new Error('Geminiが応答を返しませんでした' + (block ? '（' + block + '）' : '') + '。');
    }
    var parts = (candidate.content && candidate.content.parts) || [];
    var text = parts.filter(function (p) { return p && !p.thought; })
      .map(function (p) { return p.text || ''; }).join('');
    return parseJSONFromText(text);
  }

  var ENRICH_SCHEMA = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        index: { type: 'INTEGER' },
        term: { type: 'STRING' },
        meaning: { type: 'STRING' },
        reading: { type: 'STRING' },
        pos: { type: 'STRING' },
        example: { type: 'STRING' },
        exampleJa: { type: 'STRING' },
        tags: { type: 'ARRAY', items: { type: 'STRING' } }
      },
      required: ['index', 'term', 'meaning', 'example', 'exampleJa', 'tags'],
      propertyOrdering: ['index', 'term', 'meaning', 'reading', 'pos', 'example', 'exampleJa', 'tags']
    }
  };

  var ENRICH_PROMPT = [
    'あなたは英単語カード作成の専門家です。',
    '入力は {term, meaning, tags} の配列です。各項目について次を生成してください。',
    '',
    '- meaning: 入力に意味があれば尊重して簡潔な日本語に整える（最大3つ、読点区切り）。空なら自然で実用的な訳。',
    '- reading: 発音記号（IPA、スラッシュなし）。不明なら空文字。',
    '- pos: 品詞（名詞／動詞／形容詞／副詞／句など、日本語）。',
    '- example: 学習者が「接客・仕事・ボランティア」で出会う自然な短い英文（8〜14語）。必ず term を含める。',
    '- exampleJa: example の自然な和訳。',
    '- tags: 次から1〜2個だけ選ぶ: 接客, 仕事, ボランティア, 日常, 旅行, 学校。入力タグがあれば必ず含める。',
    '',
    '必ず入力と同じ index を返し、余計な説明は一切書かないでください。'
  ].join('\n');

  /**
   * カード情報をGeminiで一括補完（最大20件ずつ推奨）
   * @param {Array<{term,meaning,tags}>} items
   * @returns {Promise<Array>} index付きの補完結果
   */
  function enrichCards(settings, items, timeoutMs) {
    if (!items || !items.length) return Promise.resolve([]);
    var input = items.map(function (it, i) {
      return { index: i, term: it.term, meaning: it.meaning || '', tags: it.tags || [] };
    });

    var task;
    if (settings && settings.aiProvider === 'freellmapi') {
      var sys = ENRICH_PROMPT + '\n出力はJSON配列のみ（[{ "index":0, "term":"...", "meaning":"...", "reading":"...", "pos":"...", "example":"...", "exampleJa":"...", "tags":["..."] }]）。';
      task = callFreeLlm(settings, [
        { role: 'system', content: sys },
        { role: 'user', content: JSON.stringify(input) }
      ], { temperature: 0.4, maxTokens: 4096, timeoutMs: timeoutMs || 60000 })
        .then(parseJSONFromText);
    } else {
      var payload = {
        systemInstruction: { parts: [{ text: ENRICH_PROMPT }] },
        contents: [{
          role: 'user',
          parts: [{ text: JSON.stringify(input) }]
        }],
        generationConfig: {
          temperature: 0.45,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
          responseSchema: ENRICH_SCHEMA
        }
      };
      task = callGemini(settings, payload, timeoutMs).then(readGeminiJSON);
    }

    return task.then(function (data) {
      if (!Array.isArray(data)) {
        if (data && Array.isArray(data.cards)) data = data.cards;
        else if (data && Array.isArray(data.items)) data = data.items;
        else return [];
      }
      return data.map(function (d) {
        if (!d || typeof d !== 'object') return null;
        return Object.assign({}, d, { index: Number(d.index) });
      }).filter(function (d) {
        return d && Number.isInteger(d.index) && d.index >= 0;
      });
    });
  }

  var OCR_SCHEMA = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        term: { type: 'STRING' },
        meaning: { type: 'STRING' },
        tags: { type: 'ARRAY', items: { type: 'STRING' } }
      },
      required: ['term', 'meaning'],
      propertyOrdering: ['term', 'meaning', 'tags']
    }
  };

  var OCR_PROMPT = [
    'この画像は単語帳・問題集・ノート・プリントの写真です。',
    '写っている「単語・用語・問題（term）」と「意味・答え（meaning）」のペアをすべて抽出してください。',
    '',
    'ルール:',
    '- 英単語だけでなく、理科・社会などの一問一答（日本語の問題と答え）も抽出する。',
    '- 手書き・印刷・表形式のどれでも対応する。',
    '- 単語だけ書かれていて意味がない場合は meaning を空文字にする。',
    '- 例文や補足説明は無視し、見出し語・問題と意味・答えだけを取る。',
    '- 読めない文字は推測せず除外する。',
    '- 見出しや章タイトルがわかる場合は tags に短いジャンル名を入れてもよい。',
    '- 出力はJSON配列のみ。余計な説明は書かない。'
  ].join('\n');

  /** 画像（base64）から単語と意味を抽出 */
  function extractFromImage(settings, base64, mimeType, timeoutMs) {
    var task;
    if (settings && settings.aiProvider === 'freellmapi') {
      var dataUri = 'data:' + (mimeType || 'image/jpeg') + ';base64,' + base64;
      task = callFreeLlm(settings, [
        { role: 'system', content: OCR_PROMPT + '\n出力はJSON配列のみ（[{ "term":"...", "meaning":"...", "tags":[] }]）。' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'この画像から単語と意味のペアを抽出してください。' },
            { type: 'image_url', image_url: { url: dataUri } }
          ]
        }
      ], { temperature: 0.1, maxTokens: 4096, timeoutMs: timeoutMs || 90000 })
        .then(parseJSONFromText);
    } else {
      var payload = {
        systemInstruction: { parts: [{ text: OCR_PROMPT }] },
        contents: [{
          role: 'user',
          parts: [
            { text: 'この画像から単語と意味のペアを抽出してください。' },
            { inlineData: { mimeType: mimeType || 'image/jpeg', data: base64 } }
          ]
        }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
          responseSchema: OCR_SCHEMA
        }
      };
      task = callGemini(settings, payload, timeoutMs || 90000).then(readGeminiJSON);
    }
    return task.then(function (data) {
      if (!Array.isArray(data)) {
        if (data && Array.isArray(data.cards)) data = data.cards;
        else if (data && Array.isArray(data.items)) data = data.items;
        else return [];
      }
      return data.filter(function (d) { return d && d.term; });
    });
  }

  /** 設定の接続テスト（Gemini / FreeLLMAPI 両対応） */
  function testAI(settings) {
    if (settings && settings.aiProvider === 'freellmapi') {
      return callAIText(settings, '', 'Reply with exactly: OK', {
        temperature: 0,
        maxTokens: 512,
        timeoutMs: 30000
      });
    }
    // Gemini 3系は思考トークンも出力上限に数えるため、余裕を持たせる。
    // 応答本文が空でも（上限到達など）APIから正常応答が返れば接続は成功とみなす。
    var payload = {
      contents: [{ role: 'user', parts: [{ text: 'Reply with exactly: OK' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 2048 }
    };
    return callGemini(settings, payload, 30000).then(function (res) {
      var candidate = res && res.candidates && res.candidates[0];
      var parts = (candidate && candidate.content && candidate.content.parts) || [];
      var out = parts.filter(function (p) { return p && !p.thought; })
        .map(function (p) { return p.text || ''; }).join('').trim();
      if (out) return out.slice(0, 40);
      if (res && (res.candidates || res.usageMetadata)) return 'OK';
      var block = res && res.promptFeedback && res.promptFeedback.blockReason;
      throw new Error('Geminiから想定外の応答が返りました' + (block ? '（' + block + '）' : '') + '。');
    });
  }

  var TRANSLATE_SCHEMA = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        index: { type: 'INTEGER' },
        ja: { type: 'STRING' }
      },
      required: ['index', 'ja'],
      propertyOrdering: ['index', 'ja']
    }
  };

  /** 歌詞・字幕の行配列を自然な日本語に一括翻訳 */
  function translateLines(settings, lines, title) {
    if (!lines || !lines.length) return Promise.resolve([]);
    var input = lines.map(function (t, i) { return { index: i, text: String(t || '') }; });
    var sys = [
      'あなたは英語の歌詞・動画字幕の翻訳者です。',
      '入力は {index, text} の配列です。各行を文脈を踏まえて自然で簡潔な日本語に訳してください。',
      (title ? '作品・動画タイトル: ' + title : ''),
      '出力は JSON配列のみ: [{"index": 0, "ja": "..."}]。説明は書かないでください。'
    ].filter(Boolean).join('\n');

    return callAIText(settings, sys, JSON.stringify(input), {
      temperature: 0.3,
      maxTokens: 4096,
      json: true,
      schema: TRANSLATE_SCHEMA,
      timeoutMs: 60000
    }).then(parseJSONFromText).then(function (data) {
      if (!Array.isArray(data)) {
        if (data && Array.isArray(data.items)) data = data.items;
        else if (data && Array.isArray(data.lines)) data = data.lines;
        else return [];
      }
      return data.map(function (d) {
        return d && typeof d === 'object' ? { index: Number(d.index), ja: String(d.ja || '').trim() } : null;
      }).filter(function (d) {
        return d && Number.isInteger(d.index) && d.index >= 0;
      });
    });
  }

  var EXPLAIN_SCHEMA = {
    type: 'OBJECT',
    properties: {
      meaning: { type: 'STRING' },
      pos: { type: 'STRING' },
      reading: { type: 'STRING' },
      note: { type: 'STRING' }
    },
    required: ['meaning'],
    propertyOrdering: ['meaning', 'pos', 'reading', 'note']
  };

  /** 文脈中の単語・表現の意味とニュアンスを解説 */
  function explainWordInContext(settings, word, sentence) {
    var sys = [
      'あなたは英語学習の解説者です。',
      '指定された語句が、その文・歌詞の中でどういう意味で使われているかを日本語で端的に教えてください。',
      '出力は JSONオブジェクトのみ: {"meaning":"日本語の意味","pos":"品詞","reading":"IPA(スラッシュなし)","note":"文脈上のニュアンスや文法補足(1文)"}'
    ].join('\n');
    var prompt = '語句: ' + word + '\n文・歌詞: ' + (sentence || '');
    return callAIText(settings, sys, prompt, {
      temperature: 0.25,
      maxTokens: 1024,
      json: true,
      schema: EXPLAIN_SCHEMA,
      timeoutMs: 30000
    }).then(parseJSONFromText);
  }

  var EXTRACT_SCHEMA = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        term: { type: 'STRING' },
        meaning: { type: 'STRING' },
        example: { type: 'STRING' },
        exampleJa: { type: 'STRING' },
        note: { type: 'STRING' }
      },
      required: ['term', 'meaning', 'example', 'exampleJa'],
      propertyOrdering: ['term', 'meaning', 'example', 'exampleJa', 'note']
    }
  };

  /** 歌詞や字幕から覚えたい重要表現・熟語・単語を抽出 */
  function extractUsefulPhrases(settings, lines, title) {
    var joined = (lines || []).slice(0, 80).join('\n');
    var sys = [
      'あなたは英語学習のコーチです。',
      '与えられた英語の歌詞・動画字幕から、学習者が覚える価値の高いイディオム・表現・単語を6〜12個抽出してください。',
      (title ? 'タイトル: ' + title : ''),
      '出力は JSON配列のみ: [{"term":"英語表現","meaning":"日本語の意味","example":"登場した元の文","exampleJa":"元の文の和訳","note":"使い方のコツ"}]'
    ].filter(Boolean).join('\n');
    return callAIText(settings, sys, joined, {
      temperature: 0.35,
      maxTokens: 4096,
      json: true,
      schema: EXTRACT_SCHEMA,
      timeoutMs: 60000
    }).then(parseJSONFromText).then(function (data) {
      if (!Array.isArray(data)) {
        if (data && Array.isArray(data.items)) data = data.items;
        else if (data && Array.isArray(data.phrases)) data = data.phrases;
        else return [];
      }
      return data.filter(function (d) { return d && d.term && d.meaning; });
    });
  }

  var BULK_VOCAB_SCHEMA = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        term: { type: 'STRING' },
        meaning: { type: 'STRING' },
        reading: { type: 'STRING' },
        pos: { type: 'STRING' },
        example: { type: 'STRING' },
        exampleJa: { type: 'STRING' },
        note: { type: 'STRING' }
      },
      required: ['term', 'meaning', 'example', 'exampleJa'],
      propertyOrdering: ['term', 'meaning', 'reading', 'pos', 'example', 'exampleJa', 'note']
    }
  };

  /** 動画字幕・歌詞からまとめて単語帳候補を生成（AI / ローカルフォールバック両対応） */
  function generateVocabDeck(settings, cues, opts) {
    var o = opts || {};
    var rawCues = Array.isArray(cues) ? cues : [];
    var detailLevel = o.detailLevel === 'detailed' ? 'detailed' : 'simple';
    var targetType = o.targetType === 'words' || o.targetType === 'phrases' ? o.targetType : 'both';
    var mediaLabel = o.mediaType === 'music' ? '洋楽の歌詞' : '英語動画の字幕';
    var excludeSet = new Set();
    if (Array.isArray(o.excludeTerms)) {
      o.excludeTerms.forEach(function (t) { excludeSet.add(String(t || '').trim().toLowerCase()); });
    }

    var uniqueCues = [];
    var seenCueText = new Set();
    for (var i = 0; i < rawCues.length; i++) {
      var c = rawCues[i];
      var txt = String((c && c.text) || '').trim();
      if (!txt) continue;
      var key = txt.toLowerCase().replace(/\s+/g, ' ');
      if (seenCueText.has(key)) continue;
      seenCueText.add(key);
      uniqueCues.push({ text: txt, ja: String((c && c.ja) || '').trim() });
    }
    if (!uniqueCues.length) return Promise.resolve([]);

    function dedupeAndFilter(items) {
      var out = [];
      var seenTerm = new Set();
      (items || []).forEach(function (it) {
        if (!it || !it.term) return;
        var cleanTerm = String(it.term).trim();
        var lower = cleanTerm.toLowerCase();
        if (!cleanTerm || seenTerm.has(lower) || excludeSet.has(lower)) return;
        seenTerm.add(lower);
        out.push({
          term: cleanTerm,
          meaning: String(it.meaning || '').trim(),
          reading: String(it.reading || '').replace(/^[/\[]+|[/\]]+$/g, '').trim(),
          pos: String(it.pos || '').trim(),
          example: String(it.example || '').trim(),
          exampleJa: String(it.exampleJa || '').trim(),
          note: String(it.note || '').trim()
        });
      });
      return out;
    }

    function runLocalFallback() {
      var Core = global.AppCore;
      if (!Core || typeof Core.extractLocalVocabCandidates !== 'function') return Promise.resolve([]);
      var candidates = Core.extractLocalVocabCandidates(uniqueCues, {
        detailLevel: detailLevel,
        targetType: targetType,
        excludeTerms: excludeSet
      });
      if (!candidates.length) return Promise.resolve([]);
      return translateFreeBatch(candidates.map(function (c) { return c.term; })).then(function (means) {
        candidates.forEach(function (c, idx) {
          c.meaning = (means && means[idx]) ? String(means[idx]).trim() : '';
        });
        return dedupeAndFilter(candidates);
      }).catch(function () {
        return dedupeAndFilter(candidates);
      });
    }

    if (!hasAIConfig(settings) || o.forceLocal) {
      return runLocalFallback();
    }

    var focusRule = targetType === 'words'
      ? '・抽出対象は「重要な英単語」を中心に選ぶ。'
      : (targetType === 'phrases'
        ? '・抽出対象は「熟語・句動詞・日常で使えるフレーズ表現」を中心に選ぶ。'
        : '・抽出対象は「覚えたい英単語」と「実用的な熟語・フレーズ表現」をバランスよく選ぶ。');

    var countRule = detailLevel === 'detailed'
      ? '・【しっかり細かくまとめる】モードです。基本的な超基礎語（I, you, is, the等）を除き、学習価値のある単語・熟語・表現をできるだけ網羅的に（このパートから15〜28個程度）抽出してください。'
      : '・【簡単に重要なものだけまとめる】モードです。特に覚える価値の高い重要語彙・キーフレーズだけを厳選して（8〜15個程度）抽出してください。';

    var sys = [
      'あなたは英語学習の単語帳編集者です。',
      mediaLabel + 'から学習者が復習しやすい高品質な単語帳データを作成してください。',
      (o.title ? 'タイトル: ' + o.title : ''),
      countRule,
      focusRule,
      '・重複した語や同じ単語の変化形だけの重複は避ける。',
      '・meaning は簡潔で自然な日本語の意味（最大3つ、読点区切り）。',
      '・reading はIPA発音記号（スラッシュなし、不明なら空文字）。',
      '・pos は日本語の品詞（名詞/動詞/形容詞/副詞/句など）。',
      '・example は元の文/歌詞からそのまま引用し、exampleJa にその自然な日本語訳を入れる。',
      '出力は JSON配列のみ: [{"term":"...","meaning":"...","reading":"...","pos":"...","example":"...","exampleJa":"...","note":"ニュアンス補足(短く)"}]'
    ].filter(Boolean).join('\n');

    function callBatch(sliceCues) {
      var promptText = sliceCues.map(function (c, idx) {
        return (idx + 1) + '. ' + c.text + (c.ja ? ' | ' + c.ja : '');
      }).join('\n');
      return callAIText(settings, sys, promptText, {
        temperature: 0.3,
        maxTokens: 6144,
        json: true,
        schema: BULK_VOCAB_SCHEMA,
        timeoutMs: 90000
      }).then(parseJSONFromText).then(function (data) {
        if (!Array.isArray(data)) {
          if (data && Array.isArray(data.items)) data = data.items;
          else if (data && Array.isArray(data.cards)) data = data.cards;
          else if (data && Array.isArray(data.phrases)) data = data.phrases;
          else if (data && Array.isArray(data.vocabulary)) data = data.vocabulary;
          else return [];
        }
        return data;
      });
    }

    var capped = uniqueCues.slice(0, 160);
    var batches = (detailLevel === 'detailed' && capped.length > 90)
      ? [capped.slice(0, 80), capped.slice(80, 160)]
      : [capped];

    var chain = Promise.resolve([]);
    batches.forEach(function (batch) {
      chain = chain.then(function (acc) {
        return callBatch(batch).then(function (res) {
          return acc.concat(res || []);
        });
      });
    });

    return chain.then(function (allItems) {
      var filtered = dedupeAndFilter(allItems);
      if (!filtered.length) {
        if (typeof o.onFallback === 'function') o.onFallback(new Error('AIから有効な候補を取得できませんでした'));
        return runLocalFallback();
      }
      return filtered;
    }).catch(function (err) {
      if (o.allowFallback === false) throw err;
      if (typeof o.onFallback === 'function') o.onFallback(err);
      return runLocalFallback();
    });
  }

  /** 登録済み・編集中のカード内容をAIで校正チェックし、修正提案のみを返す（自動変更なし） */
  function reviewCard(settings, card) {
    var c = card || {};
    var sys = [
      'あなたは厳密な英語・学習カード校正アシスタントです。',
      '入力された単語・問題カードの情報が正しいか検証してください。',
      '【重要ルール】',
      '- すでに正しく自然な内容は絶対に変更提案しない（suggestions を空配列 [] にして ok: true とする）。',
      '- スペルミス、誤訳、不正確な意味、明らかな発音記号(IPA)の誤り、不自然な例文/和訳、または空欄を埋める明確な改善点がある場合のみ suggestions に追加する。',
      '- 勝手に確定せず提案のみ返す。field は "term" | "meaning" | "reading" | "example" | "exampleJa" | "note" のいずれか。',
      '出力は JSONオブジェクトのみ: {"ok":true/false,"verdict":"総評（1文）","suggestions":[{"field":"meaning","label":"意味","current":"現在の値","proposed":"提案値","reason":"理由"}]}'
    ].join('\n');
    var payload = {
      term: String(c.term || '').trim(),
      meaning: String(c.meaning || '').trim(),
      reading: String(c.reading || '').trim(),
      pos: String(c.pos || '').trim(),
      example: String(c.example || '').trim(),
      exampleJa: String(c.exampleJa || '').trim(),
      note: String(c.note || '').trim()
    };
    return callAIText(settings, sys, JSON.stringify(payload), {
      temperature: 0.15,
      maxTokens: 2048,
      json: true,
      timeoutMs: 45000
    }).then(parseJSONFromText).then(function (data) {
      var list = Array.isArray(data && data.suggestions) ? data.suggestions : [];
      var allowed = { term: '表面（単語・問題）', meaning: '裏面（意味・答え）', reading: '発音記号', example: '例文（英語）', exampleJa: '例文の和訳', note: 'メモ' };
      var clean = list.filter(function (s) {
        return s && allowed[s.field] && s.proposed && String(s.proposed).trim() !== String(payload[s.field] || '').trim();
      }).map(function (s) {
        return {
          field: s.field,
          label: String(s.label || allowed[s.field]),
          current: String(payload[s.field] || ''),
          proposed: String(s.proposed).trim(),
          reason: String(s.reason || '').trim()
        };
      });
      return {
        ok: clean.length === 0 ? true : !!(data && data.ok),
        verdict: String((data && data.verdict) || (clean.length ? '確認・修正の提案があります' : '内容は正確で問題ありません')).trim(),
        suggestions: clean
      };
    });
  }

  /** 爆速メモの複数行をAIでチェックし、誤り・誤訳の修正提案を返す */
  function reviewParsedBatch(settings, items) {
    var list = Array.isArray(items) ? items.slice(0, 20) : [];
    if (!list.length) return Promise.resolve({ ok: true, verdict: 'チェック対象がありません', suggestions: [] });
    var input = list.map(function (it, idx) {
      return { index: idx, term: String(it.term || ''), meaning: String(it.meaning || '') };
    });
    var sys = [
      'あなたは英語・学習メモの校正アシスタントです。',
      '入力は {index, term, meaning} の配列です。誤字、明らかな誤訳、意味が曖昧すぎるものだけを見つけて修正案を出してください。',
      '正しい行については提案に入れないでください。すべて正しければ suggestions は空配列 [] にしてください。',
      '出力は JSONオブジェクトのみ: {"ok":true/false,"verdict":"総評（1文）","suggestions":[{"index":0,"term":"元の語","currentMeaning":"元の意味","proposedTerm":"修正後の語(変更なければ元のまま)","proposedMeaning":"修正後の意味","reason":"理由"}]}'
    ].join('\n');
    return callAIText(settings, sys, JSON.stringify(input), {
      temperature: 0.15,
      maxTokens: 3072,
      json: true,
      timeoutMs: 60000
    }).then(parseJSONFromText).then(function (data) {
      var rawSug = Array.isArray(data && data.suggestions) ? data.suggestions : [];
      var clean = rawSug.filter(function (s) {
        return s && Number.isInteger(Number(s.index)) && Number(s.index) >= 0 && Number(s.index) < list.length;
      }).map(function (s) {
        var idx = Number(s.index);
        var orig = list[idx];
        return {
          index: idx,
          term: String(orig.term || ''),
          currentMeaning: String(orig.meaning || ''),
          proposedTerm: String(s.proposedTerm || orig.term || '').trim(),
          proposedMeaning: String(s.proposedMeaning !== undefined ? s.proposedMeaning : (orig.meaning || '')).trim(),
          reason: String(s.reason || '').trim()
        };
      }).filter(function (s) {
        return s.proposedTerm !== s.term || s.proposedMeaning !== s.currentMeaning;
      });
      return {
        ok: clean.length === 0,
        verdict: String((data && data.verdict) || (clean.length ? clean.length + '件の確認・改善提案があります' : 'すべて正確です')).trim(),
        suggestions: clean
      };
    });
  }

  /** 動画字幕・歌詞の1行を「表現パターン（〜○〜）・ニュアンス・語彙」まで深く解説 */
  function explainLineInDepth(settings, lineText, lineJa, contextLines, title, mediaType) {
    var ctx = Array.isArray(contextLines) ? contextLines.filter(Boolean).slice(0, 5).join('\n') : '';
    var kind = mediaType === 'music' ? '洋楽の歌詞' : '英語動画のセリフ';
    var sys = [
      'あなたは英語のニュアンス・表現に精通した講師です。',
      '与えられた' + kind + 'の1行について、単なる直訳ではなく「なぜその訳になるのか」「どの表現パターン（〜○〜）が使われているか」を日本語でわかりやすく解説してください。',
      (title ? '作品名: ' + title : ''),
      '出力は JSONオブジェクトのみ:',
      '{',
      '  "naturalJa": "文脈を踏まえた自然な和訳",',
      '  "overview": "この行がどういうニュアンス・状況・スラング/比喩/省略でこう言っているかの解説（2〜3文）",',
      '  "patterns": [{"pattern":"that kind of 〜 / keep 〜ing のような構文・決まり文句","meaning":"〜の意味","explanation":"どう使うかのポイント","registerableTerm":"単語帳に登録しやすい英語表現"}],',
      '  "words": [{"word":"重要語","reading":"IPA(スラッシュなし)","pos":"品詞","meaning":"この文脈での意味","nuance":"一言ニュアンス"}]',
      '}'
    ].filter(Boolean).join('\n');
    var prompt = '対象の行: ' + String(lineText || '') +
      (lineJa ? '\n現在の和訳: ' + lineJa : '') +
      (ctx ? '\n前後の文脈:\n' + ctx : '');
    return callAIText(settings, sys, prompt, {
      temperature: 0.3,
      maxTokens: 3072,
      json: true,
      timeoutMs: 60000
    }).then(parseJSONFromText).then(function (d) {
      return {
        naturalJa: String((d && d.naturalJa) || lineJa || '').trim(),
        overview: String((d && d.overview) || '').trim(),
        patterns: Array.isArray(d && d.patterns) ? d.patterns.filter(function (p) { return p && p.pattern; }) : [],
        words: Array.isArray(d && d.words) ? d.words.filter(function (w) { return w && w.word; }) : []
      };
    });
  }

  /** わからない単語・表現をコアイメージ・〜○〜パターン・類義語比較まで詳しく調べる */
  function deepExplainWord(settings, word, sentence, sentenceJa) {
    var sys = [
      'あなたは英語学習者の疑問を徹底的に解消する講師です。',
      '指定された単語・表現について、辞書の意味だけでなく「コアイメージ」「この文での使われ方」「〜○〜の使い方パターン」「似た単語との違い」「実用例文」を日本語で整理してください。',
      '出力は JSONオブジェクトのみ:',
      '{',
      '  "term": "単語/表現",',
      '  "reading": "IPA(スラッシュなし)",',
      '  "pos": "品詞",',
      '  "coreImage": "語源やコアイメージ（なぜその意味になるかの納得感）",',
      '  "contextMeaning": "登場した文・歌詞の中でどういうニュアンスで使われているか",',
      '  "patterns": [{"pattern":"〜○〜 形式のよく使う組み合わせ","meaning":"意味","example":"短い例文"}],',
      '  "synonyms": [{"word":"似た単語","diff":"この語との違い（1文）"}],',
      '  "examples": [{"en":"実用的な例文","ja":"和訳"}]',
      '}'
    ].join('\n');
    var prompt = '調べたい語句: ' + String(word || '') +
      (sentence ? '\n登場した文・歌詞: ' + sentence : '') +
      (sentenceJa ? '\nその和訳: ' + sentenceJa : '');
    return callAIText(settings, sys, prompt, {
      temperature: 0.3,
      maxTokens: 3072,
      json: true,
      timeoutMs: 60000
    }).then(parseJSONFromText).then(function (d) {
      return {
        term: String((d && d.term) || word || '').trim(),
        reading: String((d && d.reading) || '').replace(/^[/\[]+|[/\]]+$/g, '').trim(),
        pos: String((d && d.pos) || '').trim(),
        coreImage: String((d && d.coreImage) || '').trim(),
        contextMeaning: String((d && d.contextMeaning) || '').trim(),
        patterns: Array.isArray(d && d.patterns) ? d.patterns.filter(function (p) { return p && p.pattern; }) : [],
        synonyms: Array.isArray(d && d.synonyms) ? d.synonyms.filter(function (s) { return s && s.word; }) : [],
        examples: Array.isArray(d && d.examples) ? d.examples.filter(function (e) { return e && e.en; }) : []
      };
    });
  }

  /** LRCLIB（無料・キー不要）で同期歌詞を検索 */
  function searchLyrics(query, timeoutMs) {
    var q = String(query || '').trim();
    if (!q) return Promise.resolve([]);
    var url = LRCLIB_URL + '?q=' + encodeURIComponent(q);
    return bridgeFetchText(url, {
      headers: { 'Lrclib-Client': 'LexiWeave/0.2.0' },
      timeoutMs: timeoutMs || 15000
    }).then(function (res) {
      var data = null;
      try { data = res && res.body ? JSON.parse(res.body) : []; } catch (e) { data = []; }
      return Array.isArray(data) ? data : [];
    });
  }

  /** YouTube oEmbed で動画タイトルを取得（失敗時は空文字） */
  function fetchYouTubeTitle(videoId) {
    if (!videoId) return Promise.resolve('');
    var url = 'https://www.youtube.com/oembed?url=' +
      encodeURIComponent('https://www.youtube.com/watch?v=' + videoId) + '&format=json';
    return bridgeFetchText(url, { timeoutMs: 8000 }).then(function (res) {
      var d = JSON.parse(res.body || '{}');
      return (d && d.title) ? String(d.title).trim() : '';
    }).catch(function () { return ''; });
  }

  function pickTrack(tracks, langs) {
    if (!Array.isArray(tracks) || !tracks.length) return null;
    for (var i = 0; i < langs.length; i++) {
      var prefix = langs[i];
      var exact = tracks.find(function (t) { return t && t.languageCode === prefix && t.kind !== 'asr'; });
      if (exact) return exact;
      var prefixMatch = tracks.find(function (t) { return t && String(t.languageCode || '').toLowerCase().indexOf(prefix) === 0 && t.kind !== 'asr'; });
      if (prefixMatch) return prefixMatch;
      var asrExact = tracks.find(function (t) { return t && t.languageCode === prefix; });
      if (asrExact) return asrExact;
      var asrPrefix = tracks.find(function (t) { return t && String(t.languageCode || '').toLowerCase().indexOf(prefix) === 0; });
      if (asrPrefix) return asrPrefix;
    }
    return null;
  }

  function alignJapaneseCues(enCues, jaCues) {
    if (!Array.isArray(enCues) || !enCues.length || !Array.isArray(jaCues) || !jaCues.length) return;
    for (var i = 0; i < enCues.length; i++) {
      var en = enCues[i];
      if (en.ja) continue;
      var s = Number(en.start || 0);
      var e = Number(en.end || s + 3);
      var mid = (s + e) / 2;
      var best = null;
      var bestDist = 2.6;
      for (var j = 0; j < jaCues.length; j++) {
        var jc = jaCues[j];
        var jm = (Number(jc.start || 0) + Number(jc.end || jc.start || 0)) / 2;
        var dist = Math.abs(jm - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = jc;
        }
      }
      if (best && best.text) en.ja = best.text;
    }
  }

  /** 利用者自身の端末から取れる環境(Androidアプリ・開発用PC)だけ true。公開Webでは運営サーバー経由の字幕取得をしない */
  function canAutoFetchCaptions() {
    return hasNativeBridge() || (typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
  }

  /** YouTube公式 Innertube(Android) から英語・日本語字幕XMLと動画メタ情報を取得 */
  function fetchYouTubeCaptions(videoId) {
    var vid = String(videoId || '').trim();
    if (!vid) return Promise.reject(new Error('動画IDが不正です'));
    var Core = global.AppCore;
    if (!canAutoFetchCaptions()) return Promise.reject(new Error('この環境では字幕の自動取得はできません'));
    return bridgeFetchText('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14; en_US; Pixel 8)'
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion: '20.10.38',
            hl: 'ja',
            gl: 'JP',
            androidSdkVersion: 34
          }
        },
        videoId: vid
      }),
      timeoutMs: 15000
    }).then(function (res) {
      var data = JSON.parse(res.body || '{}');
      // bot 判定などで拒否された応答は字幕ゼロに見える。「字幕なし」と区別する
      if (data.playabilityStatus && data.playabilityStatus.status === 'LOGIN_REQUIRED') {
        throw new Error('YouTubeが自動取得を拒否しました。下の欄に字幕を貼ると学習できます');
      }
      var vd = data.videoDetails || {};
      var tracks = (data.captions && data.captions.playerCaptionsTracklistRenderer && data.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
      var enTrack = pickTrack(tracks, ['en']) || tracks.find(function (t) { return t && t.languageCode !== 'ja'; }) || tracks[0] || null;
      var jaTrack = pickTrack(tracks, ['ja']);

      var enPromise = enTrack && enTrack.baseUrl
        ? bridgeFetchText(enTrack.baseUrl, { timeoutMs: 15000 }).then(function (r) { return Core.parseYouTubeTimedTextXml(r.body); }).catch(function () { return []; })
        : Promise.resolve([]);
      var jaPromise = jaTrack && jaTrack.baseUrl
        ? bridgeFetchText(jaTrack.baseUrl, { timeoutMs: 15000 }).then(function (r) { return Core.parseYouTubeTimedTextXml(r.body); }).catch(function () { return []; })
        : Promise.resolve([]);

      return Promise.all([enPromise, jaPromise]).then(function (pair) {
        var cues = pair[0] || [];
        var jaCues = pair[1] || [];
        if (cues.length && jaCues.length) {
          alignJapaneseCues(cues, jaCues);
        } else if (!cues.length && jaCues.length) {
          cues = jaCues.map(function (c) { return { start: c.start, end: c.end, text: c.text, ja: '' }; });
        }
        return {
          videoId: vid,
          title: (Core && Core.decodeHtmlEntities ? Core.decodeHtmlEntities(vd.title || '') : (vd.title || '')) || '',
          author: (Core && Core.decodeHtmlEntities ? Core.decodeHtmlEntities(vd.author || '') : (vd.author || '')) || '',
          channelId: vd.channelId || '',
          lengthSeconds: Number(vd.lengthSeconds || 0),
          cues: cues,
          hasNativeJa: cues.some(function (c) { return !!c.ja; }),
          trackLang: enTrack ? enTrack.languageCode : ''
        };
      });
    });
  }

  /** Google Translate 無料エンドポイント (gtx) によるバッチ翻訳（APIキー不要・低コスト） */
  function translateFreeChunk(chunk) {
    var cleaned = chunk.map(function (l) { return String(l || '').replace(/\r?\n+/g, ' ').trim(); });
    var q = cleaned.join('\n');
    if (!q.trim()) return Promise.resolve(cleaned.map(function () { return ''; }));
    var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ja&dt=t&q=' + encodeURIComponent(q);
    return bridgeFetchText(url, { timeoutMs: 15000 }).then(function (res) {
      var json = JSON.parse(res.body || '[]');
      var segs = Array.isArray(json && json[0]) ? json[0] : [];
      var full = segs.map(function (s) { return (s && s[0]) || ''; }).join('');
      var parts = full.split(/\n/);
      if (parts.length === cleaned.length) {
        return parts.map(function (p) { return p.trim(); });
      }
      var out = [];
      for (var i = 0; i < cleaned.length; i++) {
        out.push(parts[i] ? parts[i].trim() : '');
      }
      return out;
    });
  }

  function translateFreeBatch(lines, optsOrCb) {
    var list = Array.isArray(lines) ? lines : [];
    if (!list.length) return Promise.resolve([]);
    var onChunk = typeof optsOrCb === 'function' ? optsOrCb : (optsOrCb && optsOrCb.onChunk);
    var shouldCancel = typeof optsOrCb === 'object' && optsOrCb ? optsOrCb.shouldCancel : null;
    var isPaused = typeof optsOrCb === 'object' && optsOrCb ? optsOrCb.isPaused : null;
    var chunks = [];
    var cur = [];
    var curLen = 0;
    var curStart = 0;
    for (var i = 0; i < list.length; i++) {
      var line = String(list[i] || '').replace(/\r?\n+/g, ' ').trim();
      if (cur.length >= 25 || (cur.length > 0 && curLen + line.length > 1600)) {
        chunks.push({ start: curStart, lines: cur });
        cur = [];
        curLen = 0;
        curStart = i;
      }
      cur.push(line);
      curLen += line.length + 1;
    }
    if (cur.length) chunks.push({ start: curStart, lines: cur });

    var results = new Array(list.length);
    for (var k = 0; k < results.length; k++) results[k] = '';

    var nextIdx = 0;
    function waitPause() {
      if (!isPaused || !isPaused()) return Promise.resolve();
      return new Promise(function (r) { setTimeout(r, 250); }).then(function () {
        return (shouldCancel && shouldCancel()) ? null : waitPause();
      });
    }
    function runNext() {
      if (shouldCancel && shouldCancel()) return Promise.resolve();
      if (nextIdx >= chunks.length) return Promise.resolve();
      return waitPause().then(function () {
        if (shouldCancel && shouldCancel()) return;
        var ch = chunks[nextIdx++];
        return translateFreeChunk(ch.lines).then(function (translated) {
          if (shouldCancel && shouldCancel()) return;
          for (var j = 0; j < ch.lines.length; j++) {
            results[ch.start + j] = translated[j] || '';
          }
          if (typeof onChunk === 'function') onChunk(ch.start, translated);
        }).catch(function () {
          /* ignore chunk failure and continue */
        }).then(function () {
          return new Promise(function (r) { setTimeout(r, 140); });
        }).then(runNext);
      });
    }

    return runNext().then(function () { return results; });
  }

  function translateWordFree(word) {
    var w = String(word || '').trim();
    if (!w) return Promise.resolve('');
    var gtxUrl = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ja&dt=t&dt=bd&q=' + encodeURIComponent(w);
    var myMemUrl = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(w) + '&langpair=en|ja';

    var tryGtx = function () {
      return bridgeFetchText(gtxUrl, { timeoutMs: 5500 }).then(function (res) {
        var json = JSON.parse(res.body || '[]');
        var dictMeanings = [];
        if (Array.isArray(json && json[1])) {
          json[1].forEach(function (group) {
            if (Array.isArray(group && group[1])) {
              group[1].slice(0, 2).forEach(function (term) {
                if (term && dictMeanings.indexOf(term) === -1) dictMeanings.push(term);
              });
            }
          });
        }
        if (dictMeanings.length) return dictMeanings.slice(0, 3).join('、');
        var segs = Array.isArray(json && json[0]) ? json[0] : [];
        var txt = segs.map(function (s) { return (s && s[0]) || ''; }).join('').trim();
        if (!txt) throw new Error('Empty GTX');
        return txt;
      });
    };

    var tryMyMemory = function () {
      return bridgeFetchText(myMemUrl, { timeoutMs: 7000 }).then(function (res) {
        var data = JSON.parse(res.body || '{}');
        var txt = (data && data.responseData && data.responseData.translatedText) ? String(data.responseData.translatedText).trim() : '';
        return txt;
      }).catch(function () { return ''; });
    };

    return tryGtx().catch(tryMyMemory);
  }

  function extractRendererRuns(obj) {
    if (!obj) return '';
    if (obj.simpleText) return String(obj.simpleText);
    if (Array.isArray(obj.runs)) return obj.runs.map(function (r) { return (r && r.text) || ''; }).join('');
    return '';
  }

  /** YouTube 内検索（動画） */
  function searchYouTubeVideos(query, limit) {
    var q = String(query || '').trim();
    if (!q) return Promise.resolve([]);
    var max = limit || 12;
    return bridgeFetchText('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'ja', gl: 'JP' } },
        query: q
      }),
      timeoutMs: 15000
    }).then(function (res) {
      var data = JSON.parse(res.body || '{}');
      var sections = (data.contents && data.contents.twoColumnSearchResultsRenderer &&
        data.contents.twoColumnSearchResultsRenderer.primaryContents &&
        data.contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer &&
        data.contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents) || [];
      var out = [];
      for (var i = 0; i < sections.length && out.length < max; i++) {
        var items = (sections[i] && sections[i].itemSectionRenderer && sections[i].itemSectionRenderer.contents) || [];
        for (var j = 0; j < items.length && out.length < max; j++) {
          var v = items[j] && items[j].videoRenderer;
          if (!v || !v.videoId) continue;
          var thumbs = (v.thumbnail && v.thumbnail.thumbnails) || [];
          var thumb = (thumbs[thumbs.length - 1] && thumbs[thumbs.length - 1].url) || ('https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg');
          out.push({
            videoId: v.videoId,
            title: extractRendererRuns(v.title),
            channel: extractRendererRuns(v.ownerText),
            duration: extractRendererRuns(v.lengthText),
            publishedText: extractRendererRuns(v.publishedTimeText),
            thumbnail: thumb.indexOf('//') === 0 ? ('https:' + thumb) : thumb
          });
        }
      }
      return out;
    });
  }

  /** YouTube 内検索（チャンネル） */
  function searchYouTubeChannels(query, limit) {
    var q = String(query || '').trim();
    if (!q) return Promise.resolve([]);
    var max = limit || 8;
    return bridgeFetchText('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'ja', gl: 'JP' } },
        query: q,
        params: 'EgIQAg%3D%3D'
      }),
      timeoutMs: 15000
    }).then(function (res) {
      var data = JSON.parse(res.body || '{}');
      var sections = (data.contents && data.contents.twoColumnSearchResultsRenderer &&
        data.contents.twoColumnSearchResultsRenderer.primaryContents &&
        data.contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer &&
        data.contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents) || [];
      var out = [];
      for (var i = 0; i < sections.length && out.length < max; i++) {
        var items = (sections[i] && sections[i].itemSectionRenderer && sections[i].itemSectionRenderer.contents) || [];
        for (var j = 0; j < items.length && out.length < max; j++) {
          var ch = items[j] && items[j].channelRenderer;
          if (!ch || !ch.channelId) continue;
          var thumbs = (ch.thumbnail && ch.thumbnail.thumbnails) || [];
          var av = (thumbs[thumbs.length - 1] && thumbs[thumbs.length - 1].url) || '';
          if (av.indexOf('//') === 0) av = 'https:' + av;
          var baseUrl = (ch.navigationEndpoint && ch.navigationEndpoint.browseEndpoint && ch.navigationEndpoint.browseEndpoint.canonicalBaseUrl) || '';
          out.push({
            channelId: ch.channelId,
            title: extractRendererRuns(ch.title) || ch.channelId,
            handle: baseUrl.replace(/^\//, ''),
            subs: extractRendererRuns(ch.subscriberCountText) || extractRendererRuns(ch.videoCountText),
            avatar: av
          });
        }
      }
      return out;
    });
  }

  /** YouTube公式 Atom RSS からチャンネルの最新動画一覧を取得 */
  function fetchChannelLatestVideos(channelId) {
    var cid = String(channelId || '').trim();
    if (!cid) return Promise.reject(new Error('チャンネルIDが指定されていません'));
    var Core = global.AppCore;
    return bridgeFetchText('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(cid), {
      timeoutMs: 15000
    }).then(function (res) {
      return Core.parseYouTubeChannelRss(res.body);
    });
  }

  /** チャンネルのショート一覧（YouTubeの UUSH プレイリストRSS） */
  function fetchChannelShorts(channelId) {
    var list = 'UUSH' + String(channelId || '').replace(/^UC/, '');
    return bridgeFetchText('https://www.youtube.com/feeds/videos.xml?playlist_id=' + encodeURIComponent(list), {
      timeoutMs: 15000
    }).then(function (res) {
      return global.AppCore.parseYouTubeChannelRss(res.body).videos;
    });
  }

  /** @ハンドル / URL / UC... / 動画URL / チャンネル名 からチャンネルを特定 */
  function resolveYouTubeChannel(input) {
    var Core = global.AppCore;
    var parsed = Core.extractYouTubeChannelInput(input);
    if (parsed.type === 'empty') return Promise.reject(new Error('チャンネル名・@ハンドル・URLを入力してください'));

    if (parsed.type === 'channelId') {
      return fetchChannelLatestVideos(parsed.value).then(function (feed) {
        return {
          channelId: parsed.value,
          title: feed.title || parsed.value,
          handle: '',
          avatar: '',
          videos: feed.videos || []
        };
      });
    }

    if (parsed.type === 'videoId' && !canAutoFetchCaptions()) {
      // 公開Web: oEmbed の投稿者URL(@ハンドル)からチャンネルを特定する
      return bridgeFetchText('https://www.youtube.com/oembed?url=' +
        encodeURIComponent('https://www.youtube.com/watch?v=' + parsed.value) + '&format=json').then(function (res) {
        var m = String(JSON.parse(res.body || '{}').author_url || '').match(/\/(@[^/?#]+)$/);
        if (!m) throw new Error('この動画からチャンネルを特定できませんでした');
        return resolveYouTubeChannel(decodeURIComponent(m[1]));
      });
    }

    if (parsed.type === 'videoId') {
      return fetchYouTubeCaptions(parsed.value).then(function (info) {
        if (!info.channelId) throw new Error('この動画からチャンネルIDを取得できませんでした');
        return {
          channelId: info.channelId,
          title: info.author || info.channelId,
          handle: '',
          avatar: ''
        };
      });
    }

    if (parsed.type === 'handle') {
      return bridgeFetchText('https://www.youtube.com/' + encodeURI(parsed.value), {
        timeoutMs: 15000,
        allowErrorStatus: true
      }).then(function (res) {
        var html = res.body || '';
        var m = html.match(/"externalId":"(UC[A-Za-z0-9_-]{22})"/) || html.match(/channel_id=(UC[A-Za-z0-9_-]{22})/);
        if (m) {
          var tm = html.match(/<meta property="og:title" content="([^"]+)"/i);
          var im = html.match(/<meta property="og:image" content="([^"]+)"/i);
          return {
            channelId: m[1],
            title: tm ? Core.decodeHtmlEntities(tm[1]) : parsed.value,
            handle: parsed.value,
            avatar: im ? im[1] : ''
          };
        }
        return searchYouTubeChannels(parsed.value, 1).then(function (list) {
          if (!list.length) throw new Error('チャンネルが見つかりませんでした');
          return list[0];
        });
      });
    }

    return searchYouTubeChannels(parsed.value, 1).then(function (list) {
      if (!list.length) throw new Error('チャンネルが見つかりませんでした');
      return list[0];
    });
  }

  /** YouTube音楽動画に対して LRCLIB(同期) -> YouTube字幕 -> LRCLIB(プレーン) の順で歌詞を自動取得 */
  function fetchSmartMusicLyrics(videoId, title, channel) {
    var Core = global.AppCore;
    var cleanQ = Core.cleanMusicTitleQuery(title, channel);
    var lrcSearch = cleanQ ? searchLyrics(cleanQ, 12000).catch(function () { return []; }) : Promise.resolve([]);
    var ytCaps = videoId ? fetchYouTubeCaptions(videoId).catch(function () { return { cues: [] }; }) : Promise.resolve({ cues: [] });

    return Promise.all([lrcSearch, ytCaps]).then(function (pair) {
      var lrcList = pair[0] || [];
      var yt = pair[1] || { cues: [] };

      var synced = lrcList.find(function (r) { return r && r.syncedLyrics; });
      if (synced) {
        var parsed = Core.parseLrc(synced.syncedLyrics).filter(function (c) { return c.text; });
        var cues = parsed.map(function (c, idx) {
          var next = parsed[idx + 1];
          return {
            start: c.time,
            end: next && typeof next.time === 'number' ? next.time : (typeof c.time === 'number' ? c.time + 5 : null),
            text: c.text,
            ja: c.ja || ''
          };
        });
        if (cues.length) {
          return {
            cues: cues,
            source: 'lrclib_synced',
            hasNativeJa: cues.some(function (c) { return !!c.ja; }),
            title: title || synced.trackName || '',
            author: channel || synced.artistName || ''
          };
        }
      }

      if (yt.cues && yt.cues.length) {
        return {
          cues: yt.cues,
          source: 'youtube_captions',
          hasNativeJa: !!yt.hasNativeJa,
          title: title || yt.title || '',
          author: channel || yt.author || ''
        };
      }

      var plain = lrcList.find(function (r) { return r && r.plainLyrics; });
      if (plain) {
        var pCues = Core.parseLrc(plain.plainLyrics).filter(function (c) { return c.text; }).map(function (c) {
          return { start: null, end: null, text: c.text, ja: c.ja || '' };
        });
        return {
          cues: pCues,
          source: 'lrclib_plain',
          hasNativeJa: false,
          title: title || plain.trackName || '',
          author: channel || plain.artistName || ''
        };
      }

      return {
        cues: [],
        source: 'none',
        hasNativeJa: false,
        title: title || yt.title || '',
        author: channel || yt.author || ''
      };
    });
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        var comma = dataUrl.indexOf(',');
        resolve({
          dataUrl: dataUrl,
          base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
          mimeType: (dataUrl.match(/^data:([^;]+);/) || [])[1] || file.type || 'image/jpeg'
        });
      };
      reader.onerror = function () { reject(new Error('画像の読み込みに失敗しました。')); };
      reader.readAsDataURL(file);
    });
  }

  var tesseractPromise = null;
  function loadTesseract() {
    if (global.Tesseract) return Promise.resolve(global.Tesseract);
    if (tesseractPromise) return tesseractPromise;
    tesseractPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      s.crossOrigin = 'anonymous';
      s.async = true;
      s.onload = function () {
        if (global.Tesseract) resolve(global.Tesseract);
        else {
          tesseractPromise = null;
          reject(new Error('OCRエンジンの読み込みに失敗しました。'));
        }
      };
      s.onerror = function () {
        tesseractPromise = null;
        reject(new Error('OCRエンジンを読み込めません（オフライン？）。'));
      };
      document.head.appendChild(s);
    });
    return tesseractPromise;
  }

  /** 無料OCR（Tesseract.js）。手書きより活字向き。 */
  function ocrWithTesseract(file, onProgress) {
    return loadTesseract().then(function (Tesseract) {
      return Tesseract.createWorker(['eng', 'jpn'], 1, {
        logger: function (m) {
          if (onProgress && m && typeof m.progress === 'number') {
            onProgress(m.progress, m.status);
          }
        }
      }).then(function (worker) {
        return worker.recognize(file)
          .then(function (res) { return (res.data && res.data.text) || ''; })
          .finally(function () { worker.terminate(); });
      });
    });
  }

  var SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
  var sharedAudio = null;
  var audioUnlocked = false;

  function getSharedAudio() {
    if (typeof Audio === 'undefined') return null;
    if (!sharedAudio) {
      sharedAudio = new Audio();
      sharedAudio.playsInline = true;
      sharedAudio.preload = 'auto';
      sharedAudio.setAttribute('playsinline', '');
      sharedAudio.setAttribute('webkit-playsinline', '');
    }
    return sharedAudio;
  }

  function unlockAudio() {
    try {
      if (global.speechSynthesis && typeof global.speechSynthesis.getVoices === 'function') {
        global.speechSynthesis.getVoices();
      }
    } catch (e) { /* noop */ }
    if (audioUnlocked) return;
    var a = getSharedAudio();
    if (!a) return;
    try {
      var prevSrc = a.src;
      if (!prevSrc || prevSrc === SILENT_WAV) {
        a.muted = true;
        a.src = SILENT_WAV;
        var p = a.play();
        if (p && p.then) {
          p.then(function () {
            audioUnlocked = true;
            // その間に発音の再生が始まっていたら止めない
            try { if (a.src === SILENT_WAV) a.pause(); a.muted = false; } catch (e) { /* noop */ }
          }).catch(function () {
            try { a.muted = false; } catch (e) { /* noop */ }
          });
        } else {
          audioUnlocked = true;
          if (a.src === SILENT_WAV) a.pause();
          a.muted = false;
        }
      } else {
        audioUnlocked = true;
      }
    } catch (err) { /* noop */ }
  }

  if (typeof document !== 'undefined') {
    var onFirstGesture = function () { unlockAudio(); };
    document.addEventListener('pointerdown', onFirstGesture, { passive: true, capture: true });
    document.addEventListener('touchstart', onFirstGesture, { passive: true, capture: true });
    document.addEventListener('click', onFirstGesture, { passive: true, capture: true });
  }

  function buildTtsUrl(text, isJa) {
    var q = String(text || '').trim().slice(0, 200);
    if (!q) return '';
    var tl = isJa ? 'ja' : 'en';
    var isLocalDev = typeof location !== 'undefined'
      && location.protocol.indexOf('http') === 0
      && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
    if (isLocalDev) {
      return '/api/tts?tl=' + tl + '&q=' + encodeURIComponent(q);
    }
    return 'https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' + tl + '&q=' + encodeURIComponent(q);
  }

  function playTtsAudioFallback(text, isJa) {
    var url = buildTtsUrl(text, isJa);
    var a = getSharedAudio();
    if (!url || !a) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var settled = false;
      var finish = function (ok) {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      try {
        a.pause();
        a.muted = false;
        a.volume = 1;
        a.referrerPolicy = 'no-referrer';
        a.onended = function () { finish(true); };
        a.onerror = function () { finish(false); };
        a.src = url;
        var p = a.play();
        if (p && p.catch) p.catch(function () { finish(false); });
        setTimeout(function () { finish(false); }, 8000);
      } catch (err) {
        finish(false);
      }
    });
  }

  function pickSpeechVoice(langPrefix) {
    try {
      if (!global.speechSynthesis || typeof global.speechSynthesis.getVoices !== 'function') return null;
      var voices = global.speechSynthesis.getVoices() || [];
      var target = langPrefix.toLowerCase();
      var short = target.split('-')[0];
      return voices.find(function (v) { return v && String(v.lang || '').toLowerCase() === target; }) ||
        voices.find(function (v) { return v && String(v.lang || '').toLowerCase().indexOf(short) === 0; }) ||
        null;
    } catch (e) {
      return null;
    }
  }

  function speak(text) {
    var s = String(text || '').trim();
    if (!s) return Promise.resolve(false);
    var isJa = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff66-\uff9f]/.test(s);
    var lang = isJa ? 'ja-JP' : 'en-US';

    var ytBridge = global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.YouTubeBridge;
    if (ytBridge && typeof ytBridge.speak === 'function') {
      return ytBridge.speak({ text: s, lang: lang, rate: 0.92 })
        .then(function () { return true; })
        .catch(function () { return playTtsAudioFallback(s, isJa); });
    }

    if (!global.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      return playTtsAudioFallback(s, isJa);
    }

    return new Promise(function (resolve) {
      var settled = false;
      var started = false;
      var watchdog = null;
      var finish = function (ok) {
        if (settled) return;
        settled = true;
        if (watchdog) { clearTimeout(watchdog); watchdog = null; }
        resolve(ok);
      };

      var startSpeech = function () {
        try {
          if (typeof global.speechSynthesis.resume === 'function') {
            global.speechSynthesis.resume();
          }
          var u = new SpeechSynthesisUtterance(s);
          u.lang = lang;
          u.rate = 0.92;
          u.volume = 1;
          var voice = pickSpeechVoice(lang);
          if (voice) u.voice = voice;

          u.onstart = function () {
            started = true;
            if (watchdog) { clearTimeout(watchdog); watchdog = null; }
          };
          u.onend = function () { finish(true); };
          u.onerror = function () {
            try { global.speechSynthesis.cancel(); } catch (e) { /* noop */ }
            playTtsAudioFallback(s, isJa).then(finish);
          };

          watchdog = setTimeout(function () {
            if (!started && !settled) {
              try { global.speechSynthesis.cancel(); } catch (e) { /* noop */ }
              playTtsAudioFallback(s, isJa).then(finish);
            }
          }, 750);

          global.speechSynthesis.speak(u);
        } catch (err) {
          playTtsAudioFallback(s, isJa).then(finish);
        }
      };

      try {
        if (global.speechSynthesis.speaking || global.speechSynthesis.pending) {
          global.speechSynthesis.cancel();
          setTimeout(startSpeech, 40);
        } else {
          startSpeech();
        }
      } catch (err) {
        playTtsAudioFallback(s, isJa).then(finish);
      }
    });
  }

  // 辞書APIの音声ファイルが取得できないURL（404/403）を記憶し、毎回の失敗待ちを避ける
  var deadAudioUrls = {};
  var dictAudioDead = false;

  function isDictMediaUrl(url) {
    return /^https:\/\/api\.dictionaryapi\.dev\/media\//i.test(String(url || ''));
  }

  function playAudio(url, fallbackText) {
    if (!url || deadAudioUrls[url] || (dictAudioDead && isDictMediaUrl(url))) {
      return speak(fallbackText);
    }
    var a = getSharedAudio();
    if (!a) return speak(fallbackText);
    return new Promise(function (resolve) {
      var settled = false;
      var fellBack = false;
      var started = false;
      var finish = function (ok) {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      // onerror と play() の reject が両方来ても読み上げは1回だけ
      var fallback = function () {
        if (fellBack || settled) return;
        fellBack = true;
        if (!started) {
          deadAudioUrls[url] = true;
          if (isDictMediaUrl(url)) dictAudioDead = true;
        }
        try { a.pause(); } catch (e) { /* noop */ }
        a.onended = null;
        a.onerror = null;
        a.onplaying = null;
        speak(fallbackText).then(function () { finish(false); });
      };
      try {
        a.pause();
        a.muted = false;
        a.volume = 1;
        a.referrerPolicy = 'no-referrer';
        a.onplaying = function () { started = true; };
        a.onended = function () { finish(true); };
        a.onerror = fallback;
        a.src = url;
        var p = a.play();
        if (p && p.catch) {
          p.catch(function (err) {
            // 別の再生で中断された（AbortError）場合は読み上げに切り替えない
            if (err && err.name === 'AbortError') { finish(false); return; }
            fallback();
          });
        }
        // 読み込みが止まったまま応答がない場合も読み上げに切り替える
        setTimeout(function () { if (!started) fallback(); }, 4000);
      } catch (err) {
        fallback();
      }
    });
  }

  global.API = {
    DEFAULT_MODEL: DEFAULT_MODEL,
    DEFAULT_FREELM_URL: DEFAULT_FREELM_URL,
    DEFAULT_FREELM_MODEL: DEFAULT_FREELM_MODEL,
    normalizeModel: normalizeModel,
    hasAIConfig: hasAIConfig,
    isSingleWord: isSingleWord,
    lookupDictionary: lookupDictionary,
    enrichCards: enrichCards,
    extractFromImage: extractFromImage,
    testAI: testAI,
    testGemini: testAI,
    translateLines: translateLines,
    explainWordInContext: explainWordInContext,
    extractUsefulPhrases: extractUsefulPhrases,
    generateVocabDeck: generateVocabDeck,
    reviewCard: reviewCard,
    reviewParsedBatch: reviewParsedBatch,
    explainLineInDepth: explainLineInDepth,
    deepExplainWord: deepExplainWord,
    searchLyrics: searchLyrics,
    fetchYouTubeTitle: fetchYouTubeTitle,
    canAutoFetchCaptions: canAutoFetchCaptions,
    fetchYouTubeCaptions: fetchYouTubeCaptions,
    translateFreeBatch: translateFreeBatch,
    translateWordFree: translateWordFree,
    searchYouTubeVideos: searchYouTubeVideos,
    searchYouTubeChannels: searchYouTubeChannels,
    fetchChannelLatestVideos: fetchChannelLatestVideos,
    fetchChannelShorts: fetchChannelShorts,
    resolveYouTubeChannel: resolveYouTubeChannel,
    fetchSmartMusicLyrics: fetchSmartMusicLyrics,
    fileToBase64: fileToBase64,
    ocrWithTesseract: ocrWithTesseract,
    unlockAudio: unlockAudio,
    speak: speak,
    playAudio: playAudio
  };
})(typeof window !== 'undefined' ? window : globalThis);
