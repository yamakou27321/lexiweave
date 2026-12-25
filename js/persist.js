/* ============================================================
 * persist.js — 単語帳を消えにくくする + 任意のクラウド同期(Supabase)
 *  - localStorage(store.js) + storage.persist() の要求。JSONの書き出し/読み込みは設定画面
 *  - 同期は Google か メール+パスワードでログインした時だけ。未ログインはこの端末内だけ
 *  - 送るのは cards / history / tombs(削除記録)のみ。毎回「取得→統合→保存」の順で、
 *    取得できない時は保存しない(クラウドを古い内容で上書きしないため)
 * ============================================================ */
(function () {
  'use strict';
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  var box = document.getElementById('syncBox');
  var cfg = window.SYNC_CONFIG || {};
  if (!box) return;
  if (!cfg.url || !cfg.anonKey) { box.textContent = '同期は未設定です(この端末内にだけ保存します)'; return; }

  var C = window.SyncCore;
  var TOMB = 'vocabflow.sync.tomb', SEEN = 'vocabflow.sync.seen', OWNER = 'vocabflow.sync.owner', AT = 'vocabflow.sync.at';
  function ls(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
  function sv(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* noop */ } }
  function ts(c) { return c.updatedAt || c.createdAt || 0; }

  var sb = null, user = null, google = false, mode = 'login', msg = '', status = '', busy = false, again = false, timer = null;

  // 前回から消えた単語 = 削除。時刻つきで記録。消した後に再登録(新しい時刻)なら記録を外す
  function track() {
    var cards = Store.getState().cards, tombs = ls(TOMB, {}), seen = ls(SEEN, {}), now = {};
    cards.forEach(function (c) { now[C.key(c)] = 1; });
    Object.keys(seen).forEach(function (k) { if (!now[k]) tombs[k] = Date.now(); });
    cards.forEach(function (c) { if (tombs[C.key(c)] && ts(c) > tombs[C.key(c)]) delete tombs[C.key(c)]; });
    sv(TOMB, tombs); sv(SEEN, now);
    return tombs;
  }

  // クラウドを読んで統合し、誰も先に書き換えていなければ保存する。端末側が変わったら true
  async function syncOnce() {
    var changed = false;
    for (var i = 0; i < 3; i++) {
      var r = await sb.from('user_words').select('data,updated_at').eq('user_id', user.id).maybeSingle();
      if (r.error) throw r.error;
      var st = Store.getState();
      var m = C.merge({ cards: st.cards, history: st.history, tombs: track() }, (r.data && r.data.data) || {}, AppCore.normalizeCard);
      if (m.changed) {
        st.cards = m.cards; st.history = m.history; changed = true;
        if (!Store.saveNow()) throw Store.getLastError();
      }
      sv(TOMB, m.tombs); track();
      var row = { user_id: user.id, data: C.payload(m), updated_at: new Date().toISOString() };
      var w = r.data
        ? await sb.from('user_words').update(row).eq('user_id', user.id).eq('updated_at', r.data.updated_at).select('user_id')
        : await sb.from('user_words').insert(row).select('user_id');
      if (w.error && w.error.code !== '23505') throw w.error;
      if (!w.error && w.data.length) return changed;
    }
    throw new Error('別の端末と同時に保存されました。もう一度お試しください');
  }

  async function sync() {
    if (!user) return;
    if (busy) { again = true; return; }
    if (!navigator.onLine) { status = 'オフライン'; render(); return; }
    busy = true; status = '同期中'; msg = ''; render();
    var changed = false;
    try {
      changed = await syncOnce();
      status = '同期済み'; sv(AT, Date.now());
    } catch (e) {
      status = 'エラー'; msg = C.errorMessage(e);
    }
    busy = false;
    if (changed) { location.reload(); return; }   // 画面を取り込んだ内容で作り直す
    render();
    if (again) { again = false; schedule(); }
  }
  function schedule() { if (user) { clearTimeout(timer); timer = setTimeout(sync, 3000); } }

  function forget() { [TOMB, SEEN, OWNER, AT].forEach(function (k) { localStorage.removeItem(k); }); }

  function onUser(u) {
    if (u && u.is_anonymous) { sb.auth.signOut({ scope: 'local' }); return; } // 旧・匿名同期は終了(端末のデータは残る)
    var same = (u && u.id) === (user && user.id);
    user = u || null;
    if (!user) { status = ''; render(); return; }
    var owner = ls(OWNER, null);
    if (owner && owner !== user.id) {
      if (Store.getState().cards.length && !confirm('この端末の単語帳は、前に別のアカウントで使ったものです。\nこのアカウントにも統合しますか？(キャンセルするとログインをやめます。単語帳は消えません)')) {
        user = null; sb.auth.signOut({ scope: 'local' }); return;
      }
      localStorage.removeItem(TOMB); localStorage.removeItem(SEEN); // 前のアカウントの削除記録は持ち込まない
    }
    sv(OWNER, user.id);
    render();
    if (!same) sync();
  }

  function el(tag, props, kids) {
    var e = Object.assign(document.createElement(tag), props || {});
    (kids || []).forEach(function (k) { e.append(k); });
    return e;
  }
  function button(text, cls, onclick) {
    return el('button', { type: 'button', textContent: text, className: 'btn btn-sm btn-block ' + cls, onclick: onclick });
  }

  // 入力欄は作り直さない(状態が変わるたびに入力が消えないように)
  var email = el('input', { type: 'email', autocomplete: 'email', id: 'syncEmail' });
  var pass = el('input', { type: 'password', autocomplete: 'current-password', id: 'syncPass' });
  var pass2 = el('input', { type: 'password', autocomplete: 'new-password', id: 'syncPass2' });
  var peek = button('表示', 'btn-ghost', function () {
    var show = pass.type === 'password';
    pass.type = pass2.type = show ? 'text' : 'password';
    peek.textContent = show ? '隠す' : '表示';
  });
  peek.classList.remove('btn-block');

  async function submit(e) {
    e.preventDefault();
    var bad = C.validate(mode, email.value.trim(), pass.value, pass2.value);
    if (bad) { msg = bad; render(); return; }
    msg = '送信中…'; render();
    try {
      var cred = { email: email.value.trim(), password: pass.value };
      var r = mode === 'signup' ? await sb.auth.signUp(cred) : await sb.auth.signInWithPassword(cred);
      if (r.error) throw r.error;
      msg = r.data.session ? '' : '登録できませんでした。サーバーの設定を確認してください';
      if (r.data.session) { pass.value = pass2.value = ''; }
    } catch (err) { msg = C.errorMessage(err); }
    render();
  }

  function render() {
    var kids = [];
    if (!user) {
      kids.push(el('p', { className: 'hint', textContent: 'ログインすると、別の端末からも同じ単語帳を使えます。' }));
      var g = button(google ? 'Googleでログイン' : 'Googleでログイン(準備中)', 'btn-primary', async function () {
        var r = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: C.redirectUrl(location) } });
        if (r.error) { msg = C.errorMessage(r.error); render(); }
      });
      g.disabled = !google;
      var tab = function (name, label) {
        var b = button(label, mode === name ? 'btn-primary' : 'btn-ghost', function () { mode = name; msg = ''; render(); });
        b.setAttribute('aria-pressed', String(mode === name));
        return b;
      };
      var form = el('form', { noValidate: true, onsubmit: submit }, [
        el('label', { className: 'field' }, ['メールアドレス', email]),
        el('label', { className: 'field' }, ['パスワード(6文字以上)', el('div', { className: 'key-row' }, [pass, peek])])
      ]);
      if (mode === 'signup') form.append(el('label', { className: 'field' }, ['パスワード(確認)', pass2]));
      var send = button(mode === 'signup' ? '新規登録' : 'ログイン', 'btn-primary'); send.type = 'submit';
      form.append(send);
      kids.push(g,
        el('div', { className: 'btn-row' }, [tab('login', 'メールでログイン'), tab('signup', '新規登録')]),
        form,
        el('p', { className: 'hint', textContent: '※確認メール・パスワード再発行はありません。忘れにくいパスワードを使うか、Googleログインをおすすめします。' }));
    } else {
      var at = ls(AT, 0);
      var how = user.app_metadata && user.app_metadata.provider === 'google' ? 'Google' : 'メール';
      var now = button('今すぐ同期', 'btn-primary', sync); now.disabled = busy;
      kids.push(
        el('p', { textContent: how + 'でログイン中: ' + user.email }),
        el('p', { className: 'hint', textContent: '状態: ' + (status || '待機中') + ' / 最終同期: ' + (at ? new Date(at).toLocaleString() : 'まだ') }),
        now,
        button('ログアウト', 'btn-ghost', async function () {
          if (!confirm('ログアウトします。この端末の単語帳は消さずに残します。続けますか？')) return;
          await sync();
          if (status !== '同期済み' && !confirm('まだクラウドに保存できていない変更があるかもしれません。それでもログアウトしますか？')) return;
          await sb.auth.signOut({ scope: 'local' });
          msg = 'ログアウトしました';
          render();
        }));
    }
    var p = el('p', { className: 'hint', textContent: msg });
    p.setAttribute('role', 'status');
    kids.push(p);
    box.replaceChildren.apply(box, kids);
  }

  // 全削除は「この端末だけ」。ログアウトするのでクラウドの単語帳は残る
  window.CloudSync = {
    // ログイン中だけ共有キャッシュへ登録(既にあれば何もしない)。登録できたら true
    saveSubtitles: async function (row) {
      if (!user || !sb) return false;
      var w = await sb.from('video_subtitles').insert(row);
      return !w.error;
    },
    onReset: function () { user = null; clearTimeout(timer); forget(); if (sb) sb.auth.signOut({ scope: 'local' }); }
  };

  async function init() {
    var url = new URL(location.href);
    var authError = url.searchParams.get('error_description');
    sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { flowType: 'pkce' } });
    // コールバック内でSupabase呼び出しをawaitするとデッドロックし得るので setTimeout で外す
    sb.auth.onAuthStateChange(function (_e, sess) { setTimeout(function () { onUser(sess && sess.user); }, 0); });
    await sb.auth.getSession();   // ?code= の交換が終わるのを待ってから消す
    var clean = C.cleanAuthUrl(location.href);
    if (clean !== location.href) history.replaceState(null, '', clean);
    if (authError) msg = 'ログインできませんでした: ' + authError;
    render();
    fetch(cfg.url + '/auth/v1/settings', { headers: { apikey: cfg.anonKey } })
      .then(function (r) { return r.json(); })
      .then(function (s) { google = !!(s.external && s.external.google); render(); })
      .catch(function () { /* オフライン */ });
    window.onStoreSaved = schedule;
    addEventListener('visibilitychange', sync);
    addEventListener('online', sync);
  }

  box.textContent = '読み込み中…';
  var s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  s.onload = init;
  s.onerror = function () { box.textContent = 'ネットワークに接続できないため、同期は使えません(単語帳はこの端末で使えます)'; };
  document.head.appendChild(s);
})();
