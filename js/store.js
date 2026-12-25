/* ============================================================
 * store.js — localStorage 永続化（カード・設定・履歴）
 * ============================================================ */
(function (global) {
  'use strict';

  var KEY = 'vocabflow.v1';
  var Core = global.AppCore;

  var DEFAULT_SETTINGS = {
    aiProvider: 'auto',
    geminiKey: '',
    geminiModel: 'gemini-3.5-flash-lite',
    freeLlmBaseUrl: 'http://localhost:3001/v1',
    freeLlmKey: '',
    freeLlmModel: 'auto',
    autoEnrich: true,
    autoCategorize: true,
    autoAudio: true,
    studyDirection: 'normal',
    sessionSize: 20,
    showIpa: true,
    uiMode: 'normal',
    dopaPoints: 0,
    dopaHits: 0,
    dopaStyle: 'cards',
    quizSeconds: 8,
    dopaMuted: false
  };

  var DEFAULT_CHANNELS = [
    {
      channelId: 'UCHaHD477h-FeBbVh9Sh7syA',
      title: 'BBC Learning English',
      handle: '@bbclearningenglish',
      avatar: '',
      videos: [],
      fetchedAt: 0
    },
    {
      channelId: 'UCsooa4yRKGN_zEE8iknghZA',
      title: 'TED-Ed',
      handle: '@TEDEd',
      avatar: '',
      videos: [],
      fetchedAt: 0
    }
  ];

  function cloneDefaultChannels() {
    return DEFAULT_CHANNELS.map(function (c) {
      return Object.assign({}, c, { videos: [] });
    });
  }

  function blank() {
    return {
      version: 1,
      createdAt: Date.now(),
      cards: [],
      videos: [],
      songs: [],
      favorites: [],
      channels: cloneDefaultChannels(),
      videoHistory: [],
      settings: Object.assign({}, DEFAULT_SETTINGS),
      history: {},
      sessions: {}
    };
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return blank();
      var data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return blank();
      var out = blank();
      out.createdAt = data.createdAt || Date.now();
      out.cards = (Array.isArray(data.cards) ? data.cards : [])
        .map(Core.normalizeCard)
        .filter(Boolean);
      out.videos = Array.isArray(data.videos) ? data.videos.filter(function (v) { return v && v.id; }) : [];
      out.favorites = Array.isArray(data.favorites) ? data.favorites.filter(function (f) { return f && f.title; }) : [];
      out.songs = Array.isArray(data.songs) ? data.songs.filter(function (s) { return s && s.id; }) : [];
      out.channels = Array.isArray(data.channels)
        ? data.channels.filter(function (c) { return c && c.channelId; }).map(function (c) {
            return Object.assign({ handle: '', avatar: '', videos: [], fetchedAt: 0 }, c);
          })
        : cloneDefaultChannels();
      out.videoHistory = Array.isArray(data.videoHistory)
        ? data.videoHistory.filter(function (h) { return h && h.videoId; }).slice(0, 30)
        : [];
      out.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
      // キー未登録・旧FreeLLMAPIの人は「おまかせAI」へ
      if (out.settings.aiProvider === 'freellmapi' || (out.settings.aiProvider === 'gemini' && !out.settings.geminiKey)) out.settings.aiProvider = 'auto';
      // 旧スコアは100万点単位で桁が大きすぎたので1/10000に換算
      if (out.settings.dopaScore) out.settings.dopaPoints = Math.round(out.settings.dopaScore / 10000);
      delete out.settings.dopaScore;
      var m = String(out.settings.geminiModel || '').trim().replace(/^models\//, '');
      if (!m || ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash', 'gemini-1.5-pro'].indexOf(m) !== -1) {
        out.settings.geminiModel = DEFAULT_SETTINGS.geminiModel;
      } else {
        out.settings.geminiModel = m;
      }
      out.history = data.history && typeof data.history === 'object' ? data.history : {};
      out.sessions = data.sessions && typeof data.sessions === 'object' ? data.sessions : {};
      return out;
    } catch (err) {
      console.warn('読み込みに失敗しました', err);
      return blank();
    }
  }

  var state = load();
  var saveTimer = null;
  var lastError = null;

  function saveNow() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      lastError = null;
      if (global.onStoreSaved) global.onStoreSaved();
      return true;
    } catch (err) {
      lastError = err;
      console.error('保存に失敗しました', err);
      return false;
    }
  }

  function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 150);
  }

  function getLastError() { return lastError; }

  function findCard(id) {
    for (var i = 0; i < state.cards.length; i++) {
      if (state.cards[i].id === id) return state.cards[i];
    }
    return null;
  }

  function termExists(term) {
    var t = String(term || '').trim().toLowerCase();
    if (!t) return false;
    return state.cards.some(function (c) { return c.term.toLowerCase() === t; });
  }

  function addCards(cards) {
    var added = [];
    var seen = Object.create(null);
    state.cards.forEach(function (c) {
      var k = String(c.term || '').trim().toLowerCase();
      if (k) seen[k] = true;
    });
    (cards || []).forEach(function (c) {
      if (!c || !c.term) return;
      var k = String(c.term).trim().toLowerCase();
      if (!k || seen[k]) return;
      seen[k] = true;
      var card = Core.createCard(c);
      state.cards.push(card);
      added.push(card);
    });
    if (added.length) saveNow();
    return added;
  }

  /** 登録済みの単語に、貼り直した誤答（ひっかけ）だけを反映する。戻り値は更新枚数 */
  function mergeChoices(items) {
    var count = 0;
    (items || []).forEach(function (it) {
      if (!hasNewChoices(it)) return;
      var t = it.term.toLowerCase();
      state.cards.forEach(function (c) {
        if (c.term.toLowerCase() === t) { c.choices = it.choices.slice(); c.updatedAt = Date.now(); count++; }
      });
    });
    if (count) saveNow();
    return count;
  }

  function hasNewChoices(it) {
    if (!it || !it.choices || !it.choices.length) return false;
    var t = String(it.term || '').toLowerCase();
    return state.cards.some(function (c) {
      return c.term.toLowerCase() === t && (c.choices || []).join('\n') !== it.choices.join('\n');
    });
  }

  function songKey(s) {
    return (String((s && s.title) || '') + '|' + String((s && s.artist) || '')).toLowerCase();
  }

  function isFavorite(song) {
    return state.favorites.some(function (f) { return songKey(f) === songKey(song); });
  }

  /** お気に入りを切り替えて、登録されたら true */
  function toggleFavorite(song) {
    var on = !isFavorite(song);
    state.favorites = state.favorites.filter(function (f) { return songKey(f) !== songKey(song); });
    if (on) {
      state.favorites.unshift({ title: song.title, artist: song.artist || '', art: song.art || '', youtubeId: song.youtubeId || '' });
    }
    saveNow();
    return on;
  }

  function renameTag(oldTag, newTag) {
    var oldClean = String(oldTag || '').replace(/^[#＃]+/, '').trim();
    var newClean = String(newTag || '').replace(/^[#＃]+/, '').trim();
    if (!oldClean || !newClean || oldClean === newClean) return 0;
    var count = 0;
    var now = Date.now();
    state.cards.forEach(function (c) {
      var tags = c.tags || [];
      if (tags.indexOf(oldClean) === -1) return;
      c.tags = Core.unique(tags.map(function (t) { return t === oldClean ? newClean : t; }));
      c.updatedAt = now;
      count++;
    });
    if (count) saveNow();
    return count;
  }

  function renameSubject(oldSubjectKey, newSubject) {
    var isNone = !oldSubjectKey || oldSubjectKey === '__none__';
    var nextSub = String(newSubject || '').trim();
    var count = 0;
    var now = Date.now();
    state.cards.forEach(function (c) {
      var cur = String(c.subject || '').trim();
      var match = isNone ? !cur : cur === oldSubjectKey;
      if (!match || cur === nextSub) return;
      c.subject = nextSub;
      c.updatedAt = now;
      count++;
    });
    if (count) saveNow();
    return count;
  }

  function setTagSubject(tag, newSubject) {
    var nextSub = String(newSubject || '').trim();
    var count = 0;
    var now = Date.now();
    state.cards.forEach(function (c) {
      if (!Core.matchesTag(c, tag)) return;
      if (String(c.subject || '').trim() === nextSub) return;
      c.subject = nextSub;
      c.updatedAt = now;
      count++;
    });
    if (count) saveNow();
    return count;
  }

  function updateCard(id, patch) {
    var card = findCard(id);
    if (!card) return null;
    Object.assign(card, patch, { updatedAt: Date.now() });
    if (patch.tags) card.tags = Core.unique(patch.tags.map(String));
    save();
    return card;
  }

  function replaceCard(card) {
    for (var i = 0; i < state.cards.length; i++) {
      if (state.cards[i].id === card.id) {
        state.cards[i] = card;
        save();
        return card;
      }
    }
    return null;
  }

  function deleteCard(id) {
    var before = state.cards.length;
    state.cards = state.cards.filter(function (c) { return c.id !== id; });
    if (state.cards.length !== before) save();
    return state.cards.length !== before;
  }

  function deleteCards(ids) {
    var set = Object.create(null);
    (ids || []).forEach(function (id) { if (id) set[id] = true; });
    var before = state.cards.length;
    state.cards = state.cards.filter(function (c) { return !set[c.id]; });
    var removed = before - state.cards.length;
    if (removed > 0) saveNow();
    return removed;
  }

  function toggleStar(id) {
    var card = findCard(id);
    if (!card) return null;
    card.starred = !card.starred;
    card.updatedAt = Date.now();
    saveNow();
    return card;
  }

  function saveSession(key, session) {
    if (!key || !session) return;
    if (!state.sessions || typeof state.sessions !== 'object') state.sessions = {};
    state.sessions[key] = Object.assign({}, session, { updatedAt: Date.now() });
    saveNow();
  }

  function getSession(key) {
    if (!key || !state.sessions) return null;
    return state.sessions[key] || null;
  }

  function clearSession(key) {
    if (!key || !state.sessions || !state.sessions[key]) return;
    delete state.sessions[key];
    saveNow();
  }

  function getAllSessions() {
    return state.sessions || {};
  }

  function recordGrade(id, grade) {
    var card = findCard(id);
    if (!card) return null;
    var updated = Core.schedule(card, grade, Date.now());
    replaceCard(updated);

    var key = Core.todayKey();
    var h = state.history[key] || (state.history[key] = { studied: 0, good: 0, again: 0 });
    h.studied++;
    if (grade === 'good') h.good++;
    else h.again++;
    save();
    return updated;
  }

  function recordBulkGrades(entries) {
    var now = Date.now();
    var idxById = Object.create(null);
    for (var i = 0; i < state.cards.length; i++) {
      idxById[state.cards[i].id] = i;
    }
    var key = Core.todayKey(now);
    var h = state.history[key] || (state.history[key] = { studied: 0, good: 0, again: 0 });
    var summary = { total: 0, good: 0, again: 0 };

    (entries || []).forEach(function (entry) {
      if (!entry || !entry.id) return;
      var idx = idxById[entry.id];
      if (idx === undefined) return;
      var grade = entry.grade === 'again' ? 'again' : 'good';
      state.cards[idx] = Core.schedule(state.cards[idx], grade, now);
      h.studied++;
      summary.total++;
      if (grade === 'good') {
        h.good++;
        summary.good++;
      } else {
        h.again++;
        summary.again++;
      }
    });

    if (summary.total) saveNow();
    return summary;
  }

  function setSettings(patch) {
    Object.assign(state.settings, patch);
    save();
    return state.settings;
  }

  function addPreset() {
    var items = (global.AppPreset && global.AppPreset.items) || [];
    return addCards(items.map(function (it) {
      return {
        term: it.term,
        meaning: it.meaning,
        subject: '英語',
        tags: it.tags,
        source: 'preset'
      };
    }));
  }

  function saveVideo(video) {
    if (!video) return null;
    if (!Array.isArray(state.videos)) state.videos = [];
    var now = Date.now();
    var item = Object.assign({
      id: video.id || ('v_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      title: '無題の動画',
      youtubeId: '',
      url: '',
      cues: [],
      extracted: [],
      createdAt: now
    }, video, { updatedAt: now });
    var idx = -1;
    for (var i = 0; i < state.videos.length; i++) {
      if (state.videos[i].id === item.id) { idx = i; break; }
    }
    if (idx >= 0) state.videos[idx] = item;
    else state.videos.unshift(item);
    saveNow();
    return item;
  }

  function deleteVideo(id) {
    if (!Array.isArray(state.videos)) return false;
    var before = state.videos.length;
    state.videos = state.videos.filter(function (v) { return v.id !== id; });
    if (state.videos.length !== before) saveNow();
    return state.videos.length !== before;
  }

  function saveSong(song) {
    if (!song) return null;
    if (!Array.isArray(state.songs)) state.songs = [];
    var now = Date.now();
    var item = Object.assign({
      id: song.id || ('s_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      title: '無題の曲',
      artist: '',
      youtubeId: '',
      lines: [],
      extracted: [],
      createdAt: now
    }, song, { updatedAt: now });
    var idx = -1;
    for (var i = 0; i < state.songs.length; i++) {
      if (state.songs[i].id === item.id) { idx = i; break; }
    }
    if (idx >= 0) state.songs[idx] = item;
    else state.songs.unshift(item);
    saveNow();
    return item;
  }

  function deleteSong(id) {
    if (!Array.isArray(state.songs)) return false;
    var before = state.songs.length;
    state.songs = state.songs.filter(function (s) { return s.id !== id; });
    if (state.songs.length !== before) saveNow();
    return state.songs.length !== before;
  }

  function addChannel(ch) {
    if (!ch || !ch.channelId) return null;
    if (!Array.isArray(state.channels)) state.channels = [];
    var existingIdx = -1;
    for (var i = 0; i < state.channels.length; i++) {
      if (state.channels[i].channelId === ch.channelId) { existingIdx = i; break; }
    }
    var item = Object.assign({
      channelId: ch.channelId,
      title: ch.title || ch.channelId,
      handle: ch.handle || '',
      avatar: ch.avatar || '',
      videos: [],
      fetchedAt: 0
    }, existingIdx >= 0 ? state.channels[existingIdx] : {}, ch);
    if (existingIdx >= 0) state.channels[existingIdx] = item;
    else state.channels.unshift(item);
    saveNow();
    return item;
  }

  function removeChannel(channelId) {
    if (!Array.isArray(state.channels)) return false;
    var before = state.channels.length;
    state.channels = state.channels.filter(function (c) { return c.channelId !== channelId; });
    if (state.channels.length !== before) saveNow();
    return state.channels.length !== before;
  }

  function updateChannelVideos(channelId, videos, title) {
    if (!Array.isArray(state.channels)) return null;
    for (var i = 0; i < state.channels.length; i++) {
      if (state.channels[i].channelId === channelId) {
        state.channels[i].videos = Array.isArray(videos) ? videos.slice(0, 15) : [];
        if (title && (!state.channels[i].title || state.channels[i].title === channelId)) {
          state.channels[i].title = title;
        }
        state.channels[i].fetchedAt = Date.now();
        save();
        return state.channels[i];
      }
    }
    return null;
  }

  function recordVideoHistory(item) {
    if (!item || !item.videoId) return;
    if (!Array.isArray(state.videoHistory)) state.videoHistory = [];
    var entry = {
      videoId: item.videoId,
      title: item.title || item.videoId,
      author: item.author || '',
      thumbnail: item.thumbnail || ('https://i.ytimg.com/vi/' + item.videoId + '/mqdefault.jpg'),
      watchedAt: Date.now()
    };
    state.videoHistory = [entry].concat(
      state.videoHistory.filter(function (h) { return h.videoId !== item.videoId; })
    ).slice(0, 30);
    save();
  }

  function exportData() {
    var safeSettings = Object.assign({}, state.settings);
    delete safeSettings.geminiKey;
    delete safeSettings.freeLlmKey;
    return {
      app: 'LexiWeave',
      version: 1,
      exportedAt: new Date().toISOString(),
      cards: state.cards,
      videos: state.videos || [],
      songs: state.songs || [],
      favorites: state.favorites || [],
      channels: state.channels || [],
      videoHistory: state.videoHistory || [],
      settings: safeSettings,
      history: state.history
    };
  }

  /** mode: 'merge' | 'replace' */
  function importData(data, mode) {
    if (!data) throw new Error('データが空です');
    var cards = Array.isArray(data) ? data : data.cards;
    if (!Array.isArray(cards)) throw new Error('cards 配列が見つかりません');

    var normalized = cards.map(Core.normalizeCard).filter(Boolean);
    var result = { imported: 0, skipped: 0 };

    if (mode === 'replace') {
      state.cards = [];
    }

    normalized.forEach(function (c) {
      if (mode !== 'replace' && termExists(c.term)) {
        result.skipped++;
        return;
      }
      if (!c.id || findCard(c.id)) c.id = Core.uid();
      state.cards.push(c);
      result.imported++;
    });

    if (data && data.settings && mode === 'replace') {
      state.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings);
    }
    if (data && data.history && mode === 'replace') {
      state.history = data.history;
    }
    if (data && Array.isArray(data.videos) && mode === 'replace') {
      state.videos = data.videos;
    }
    if (data && Array.isArray(data.favorites) && mode === 'replace') {
      state.favorites = data.favorites.filter(function (f) { return f && f.title; });
    }
    if (data && Array.isArray(data.songs) && mode === 'replace') {
      state.songs = data.songs;
    }
    if (data && Array.isArray(data.channels) && mode === 'replace') {
      state.channels = data.channels;
    }
    if (data && Array.isArray(data.videoHistory) && mode === 'replace') {
      state.videoHistory = data.videoHistory.slice(0, 30);
    }
    saveNow();
    return result;
  }

  function resetAll() {
    var fresh = blank();
    Object.keys(state).forEach(function (k) { delete state[k]; });
    Object.assign(state, fresh);
    try { localStorage.removeItem('lexiweave.ai'); localStorage.removeItem(KEY); } catch (err) { /* noop */ }
    saveNow();
  }

  function storageBytes() {
    try {
      return new Blob([localStorage.getItem(KEY) || '']).size;
    } catch (err) {
      return 0;
    }
  }

  function countOtherImports() { return state.cards.length; }

  global.Store = {
    state: state,
    getState: function () { return state; },
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    save: save,
    saveNow: saveNow,
    getLastError: getLastError,
    findCard: findCard,
    termExists: termExists,
    addCards: addCards,
    renameTag: renameTag,
    renameSubject: renameSubject,
    setTagSubject: setTagSubject,
    updateCard: updateCard,
    replaceCard: replaceCard,
    deleteCard: deleteCard,
    deleteCards: deleteCards,
    toggleStar: toggleStar,
    saveSession: saveSession,
    getSession: getSession,
    clearSession: clearSession,
    getAllSessions: getAllSessions,
    recordGrade: recordGrade,
    isFavorite: isFavorite,
    toggleFavorite: toggleFavorite,
    mergeChoices: mergeChoices,
    hasNewChoices: hasNewChoices,
    recordBulkGrades: recordBulkGrades,
    setSettings: setSettings,
    addPreset: addPreset,
    saveVideo: saveVideo,
    deleteVideo: deleteVideo,
    saveSong: saveSong,
    deleteSong: deleteSong,
    addChannel: addChannel,
    removeChannel: removeChannel,
    updateChannelVideos: updateChannelVideos,
    recordVideoHistory: recordVideoHistory,
    exportData: exportData,
    importData: importData,
    resetAll: resetAll,
    storageBytes: storageBytes,
    countOtherImports: countOtherImports
  };
})(typeof window !== 'undefined' ? window : globalThis);
