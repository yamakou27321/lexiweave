/* sync-core.js — 同期と認証の判断だけ(画面も通信もなし。tests/sync.test.cjs で確認) */
(function (global) {
  'use strict';

  function key(c) { return String(c.term).trim().toLowerCase(); }
  function ts(c) { return c.updatedAt || c.createdAt || 0; }
  // 一度も学習・編集していないカード(別端末で入れたばかりの初期単語など)は、進捗のあるカードに勝たせない
  function rank(c) { return c.updatedAt > c.createdAt ? c.updatedAt : 0; }

  /** 端末とクラウドを統合する。どちらか片方を丸ごと捨てない。changed は端末側が変わったか */
  function merge(local, remote, normalize) {
    var tombs = Object.assign({}, local.tombs), rt = remote.tombs || {};
    Object.keys(rt).forEach(function (k) { if (rt[k] > (tombs[k] || 0)) tombs[k] = rt[k]; });
    var cards = local.cards.filter(function (c) { var t = tombs[key(c)]; return !(t && t > ts(c)); });
    var changed = cards.length !== local.cards.length;
    var at = new Map(cards.map(function (c, i) { return [key(c), i]; }));
    (remote.cards || []).map(normalize).filter(Boolean).forEach(function (c) {
      var k = key(c), t = tombs[k];
      if (t && t >= ts(c)) return;          // 削除済み
      if (t) delete tombs[k];               // 削除後に作り直された
      var i = at.get(k);
      if (i === undefined) { at.set(k, cards.push(c) - 1); changed = true; }
      else if (rank(c) > rank(cards[i])) { cards[i] = c; changed = true; }
    });
    var history = Object.assign({}, local.history);
    Object.keys(remote.history || {}).forEach(function (d) {
      var r = remote.history[d], l = history[d];
      if (!l || r.studied > l.studied) { history[d] = r; changed = true; }
    });
    return { cards: cards, history: history, tombs: tombs, changed: changed };
  }

  /** クラウドへ送るのはこの3つだけ。設定やAPIキーは入れない */
  function payload(d) { return { cards: d.cards, history: d.history, tombs: d.tombs }; }

  function validate(mode, email, password, confirm) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'メールアドレスの形式が正しくありません';
    if (password.length < 6) return 'パスワードは6文字以上にしてください';
    if (mode === 'signup' && password !== confirm) return '確認用パスワードが一致しません';
    return '';
  }

  function errorMessage(err) {
    var s = String((err && err.code) || '') + ' ' + String((err && err.message) || err || '');
    if (/already.?(registered|exists)/i.test(s)) return 'このメールアドレスは登録済みです。「ログイン」を使ってください';
    if (/invalid.?(login.)?credentials/i.test(s)) return 'メールアドレスかパスワードが違います';
    if (/weak.?password/i.test(s)) return 'パスワードが簡単すぎます。別のものにしてください';
    if (/rate.?limit/i.test(s)) return '回数が多すぎます。しばらく待ってからお試しください';
    if (/fetch|network/i.test(s)) return 'ネットワークに接続できません';
    return 'エラー: ' + ((err && err.message) || err);
  }

  /** GitHub Pages のサブパスに戻す(末尾スラッシュつき) */
  function redirectUrl(loc) { return loc.origin + loc.pathname.replace(/index\.html$/, '').replace(/\/?$/, '/'); }

  /** 認証で付いた ?code= などを消したURL */
  function cleanAuthUrl(href) {
    var u = new URL(href);
    ['code', 'state', 'error', 'error_code', 'error_description'].forEach(function (p) { u.searchParams.delete(p); });
    if (/access_token=|error=/.test(u.hash)) u.hash = '';
    return u.toString();
  }

  var api = { key: key, merge: merge, payload: payload, validate: validate, errorMessage: errorMessage, redirectUrl: redirectUrl, cleanAuthUrl: cleanAuthUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.SyncCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
