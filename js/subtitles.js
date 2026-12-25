/* ============================================================
 * subtitles.js — 動画字幕の共有キャッシュと、自分のGeminiキーでの生成
 *  - 運営の Worker・中継サーバーは使わない(Supabase の公開テーブルと Google へ直接)
 *  - キャッシュは誰でも読める。書き込みはログイン中だけ(persist.js の CloudSync 経由)
 * ============================================================ */
(function (global) {
  'use strict';
  var GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/';
  var ID_RE = /^[A-Za-z0-9_-]{11}$/;
  var MAX_SEGMENTS = 3000, MAX_BYTES = 300000;   // supabase_setup.sql の制約と揃える

  function core() { return global.AppCore || require('./core.js'); }

  /** 字幕配列を検査して整える。使えなければ null */
  function cleanSegments(list) {
    if (!Array.isArray(list) || !list.length || list.length > MAX_SEGMENTS) return null;
    var out = [], prev = 0;
    for (var i = 0; i < list.length; i++) {
      var c = list[i] || {};
      var text = String(c.text || '').replace(/\s+/g, ' ').trim();
      var start = c.start;
      if (!text) continue;
      if (typeof start !== 'number' || !isFinite(start) || start < prev || start > 36000 || text.length > 500) return null;
      prev = start;
      out.push({ start: start, end: typeof c.end === 'number' && c.end > start ? c.end : null, text: text, ja: '' });
    }
    out.forEach(function (c, i) { if (c.end === null) c.end = out[i + 1] ? out[i + 1].start : c.start + 5; });
    return out.length ? out : null;
  }

  /* ---------- 共有キャッシュ(読み取りは未ログインでも可) ---------- */
  function rest(query) {
    var cfg = global.SYNC_CONFIG || {};
    if (!cfg.url || !cfg.anonKey) return Promise.resolve([]);
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 6000);
    return global.fetch(cfg.url + '/rest/v1/video_subtitles?' + query, { headers: { apikey: cfg.anonKey }, signal: ctl.signal })
      .then(function (r) { return r.ok ? r.json() : []; })
      .catch(function () { return []; })
      .finally(function () { clearTimeout(timer); });
  }

  function fetchCached(videoId) {
    if (!ID_RE.test(videoId)) return Promise.resolve(null);
    return rest('select=title,segments&video_id=eq.' + videoId).then(function (rows) {
      var cues = rows[0] && cleanSegments(rows[0].segments);
      return cues ? { title: rows[0].title || '', cues: cues } : null;
    });
  }

  function listCached(limit) {
    return rest('select=video_id,title&order=created_at.desc&limit=' + (limit || 12)).then(function (rows) {
      return rows.filter(function (r) { return ID_RE.test(r.video_id); });
    });
  }

  function share(videoId, title, cues) {
    var segments = cleanSegments(cues);
    if (!ID_RE.test(videoId) || !segments || !global.CloudSync || !global.CloudSync.saveSubtitles) return Promise.resolve(false);
    segments = segments.map(function (c) { return { start: c.start, end: c.end, text: c.text }; });
    if (new TextEncoder().encode(JSON.stringify(segments)).length > MAX_BYTES) return Promise.resolve(false);
    return global.CloudSync.saveSubtitles({
      video_id: videoId, title: String(title || '').slice(0, 200), language: 'en', segments: segments, source: 'gemini'
    }).catch(function () { return false; });
  }

  /* ---------- 自分の Gemini キーで生成 ---------- */
  /** 自分のGeminiキーを使う設定のときだけ true(おまかせAI・ローカルAI・他社キーは false) */
  function canGenerate(settings) {
    var local = global.AIClient && global.AIClient.isLocalOnly();
    return !!(settings && settings.aiProvider === 'gemini' && String(settings.geminiKey || '').trim() && !local);
  }

  function parseGenerated(data) {
    var cand = ((data && data.candidates) || [])[0] || {};
    if (cand.finishReason === 'MAX_TOKENS') throw new Error('動画が長すぎて字幕を作り切れませんでした（目安15分以内）。');
    var text = (((cand.content || {}).parts) || []).filter(function (p) { return !p.thought; })
      .map(function (p) { return p.text || ''; }).join('');
    var list;
    try { list = JSON.parse(text); } catch (e) { throw new Error('AIの字幕を読み取れませんでした。もう一度試すか、文字起こしを貼ってください。'); }
    var cues = cleanSegments((Array.isArray(list) ? list : []).map(function (c) {
      return { start: core().parseTimestamp(c && c.s), text: c && c.t };
    }));
    if (!cues) throw new Error('AIの字幕の時刻が正しくありませんでした。もう一度試すか、文字起こしを貼ってください。');
    return cues;
  }

  function generate(videoId, settings) {
    if (!canGenerate(settings)) return Promise.reject(new Error('自分のGemini APIキーの設定が必要です。'));
    if (!ID_RE.test(videoId)) return Promise.reject(new Error('動画IDが不正です。'));
    var key = String(settings.geminiKey).replace(/\s+/g, '');
    var model = String(settings.geminiModel || 'gemini-3.5-flash-lite').replace(/^models\//, '');
    var body = {
      contents: [{ parts: [
        { fileData: { fileUri: 'https://www.youtube.com/watch?v=' + videoId, mimeType: 'video/*' } },
        { text: 'Transcribe all spoken English in this video verbatim as subtitle cues. ' +
          's = start time as MM:SS (or H:MM:SS), t = one sentence or short phrase. Cover the whole video. Do not translate or invent words.' }
      ] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { s: { type: 'STRING' }, t: { type: 'STRING' } }, required: ['s', 't'] } },
        mediaResolution: 'MEDIA_RESOLUTION_LOW',
        maxOutputTokens: 65536
      }
    };
    function call(retried) {
      var ctl = new AbortController();
      var timer = setTimeout(function () { ctl.abort(); }, 240000);
      return global.fetch(GEMINI + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: ctl.signal
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (res.ok) return parseGenerated(data);
          // 低解像度に未対応なら外して1回だけ、混雑(5xx)も1回だけやり直す
          if (!retried && res.status === 400 && /resolution/i.test((data.error || {}).message || '')) {
            delete body.generationConfig.mediaResolution;
            return call(true);
          }
          if (!retried && res.status >= 500) return call(true);
          var why = res.status === 429 ? 'あなたのキーの利用上限に達しました。'
            : res.status === 401 || res.status === 403 ? 'APIキーが正しくないか、権限がありません。'
            : res.status === 404 ? '設定のモデルが使えません。'
            : 'この動画は処理できませんでした（非公開・限定公開・長すぎる動画など）。';
          throw new Error(why + '（HTTP ' + res.status + '）文字起こしの貼り付けも使えます。');
        });
      }, function (e) {
        throw new Error((e && e.name === 'AbortError' ? '時間がかかりすぎました。' : 'Geminiに接続できません。') + '文字起こしの貼り付けも使えます。');
      }).finally(function () { clearTimeout(timer); });
    }
    return call(false);
  }

  var api = {
    cleanSegments: cleanSegments, fetchCached: fetchCached, listCached: listCached, share: share,
    canGenerate: canGenerate, generate: generate, parseGenerated: parseGenerated
  };
  global.Subtitles = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
