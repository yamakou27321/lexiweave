/* ============================================================
 * persist.js — 単語帳を消えにくくする + 任意のクラウド同期(Supabase)
 *  1) localStorage(既存 store.js) + storage.persist() の要求
 *  2) JSONバックアップ/復元は既存の「設定」画面の書き出し/読み込みを使う
 *  3) config.js に url/anonKey があれば同期。ログインは2方式:
 *       A) メールのリンク  B) 匿名ログイン(後からメール紐付けで引き継ぎ)
 *  同期するのは cards / history / tombs(削除記録)のみ。設定・APIキーは送らない。
 *  競合解決: カードの更新時刻(updatedAt||createdAt)が新しい方を採用。
 *  削除: 端末で消えた単語を検知して tombs[term]=時刻 を記録(論理削除)し、同期で他端末にも反映。
 * ============================================================ */
(function () {
  'use strict';
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  var cfg = window.SYNC_CONFIG || {};
  var openBtn = document.getElementById('openSyncBtn');
  if (!cfg.url || !cfg.anonKey) { // 未設定ならローカル保存のみで動く
    if (openBtn) { openBtn.disabled = true; openBtn.textContent = '同期は未設定です'; }
    return;
  }

  var s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  s.onload = init;
  document.head.appendChild(s);

  var TOMB_KEY = 'vocabflow.sync.tomb', SEEN_KEY = 'vocabflow.sync.seen';
  function ls(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
  function sv(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* noop */ } }
  function key(c) { return String(c.term).trim().toLowerCase(); }
  function ts(c) { return c.updatedAt || c.createdAt || 0; }

  // 前回から消えた単語 = 削除。時刻つきで記録。消した後に再登録(新しい時刻)なら記録を外す
  function track() {
    var st = Store.getState(), tombs = ls(TOMB_KEY, {}), seen = ls(SEEN_KEY, {}), now = {};
    st.cards.forEach(function (c) { now[key(c)] = 1; });
    Object.keys(seen).forEach(function (k) { if (!now[k]) tombs[k] = Date.now(); });
    st.cards.forEach(function (c) { if (tombs[key(c)] && ts(c) > tombs[key(c)]) delete tombs[key(c)]; });
    sv(TOMB_KEY, tombs); sv(SEEN_KEY, now);
    return tombs;
  }
  function markSeen() {
    var now = {};
    Store.getState().cards.forEach(function (c) { now[key(c)] = 1; });
    sv(SEEN_KEY, now);
  }

  function merge(d) {
    var st = Store.getState(), tombs = track(), changed = false;
    var rt = d.tombs || {};
    Object.keys(rt).forEach(function (k) { if (rt[k] > (tombs[k] || 0)) tombs[k] = rt[k]; });
    var before = st.cards.length;
    st.cards = st.cards.filter(function (c) { var t = tombs[key(c)]; return !(t && t > ts(c)); });
    if (st.cards.length !== before) changed = true;
    var by = new Map(st.cards.map(function (c) { return [key(c), c]; }));
    (d.cards || []).map(AppCore.normalizeCard).filter(Boolean).forEach(function (c) {
      var k = key(c), t = tombs[k];
      if (t && t >= ts(c)) return;          // 削除済み
      if (t) delete tombs[k];               // 削除後に作り直された
      var l = by.get(k);
      if (!l) { st.cards.push(c); changed = true; }
      else if (ts(c) > ts(l)) { Object.assign(l, c); changed = true; }
    });
    Object.keys(d.history || {}).forEach(function (k) {
      if (!(k in st.history)) { st.history[k] = d.history[k]; changed = true; }
    });
    sv(TOMB_KEY, tombs);
    if (changed) { Store.saveNow(); markSeen(); location.reload(); }
  }

  function init() {
    var sb = window.supabase.createClient(cfg.url, cfg.anonKey);
    var user = null, last = '', msg = '';
    var back = location.origin + location.pathname;

    var btn = document.createElement('button');
    btn.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;padding:6px 10px;border-radius:16px;opacity:.85';
    document.body.appendChild(btn);
    var dlg = document.createElement('dialog');
    dlg.style.cssText = 'max-width:380px;width:90%;border-radius:12px;padding:16px;line-height:1.5';
    document.body.appendChild(dlg);
    btn.onclick = function () { render(); dlg.showModal(); };
    if (openBtn) openBtn.onclick = function () { var sh = document.getElementById('settingsSheet'); var cl = sh && sh.querySelector('[data-close]'); if (cl) cl.click(); btn.onclick(); };

    function el(tag, text, props) { var e = document.createElement(tag); if (text) e.textContent = text; return Object.assign(e, props || {}); }
    function say(t) { msg = t; render(); }

    function render() {
      btn.textContent = user ? '☁ 同期中' : '☁ 同期';
      var kids = [el('h3', 'クラウド同期')];
      var email = el('input', '', { type: 'email', placeholder: 'メールアドレス' });
      email.style.cssText = 'width:100%;box-sizing:border-box;margin:4px 0';
      if (!user) {
        kids.push(el('b', 'A) メールでログイン'),
          el('p', 'ログイン用リンクをメールで送ります。別端末でも同じメールでログインすれば単語帳が引き継げます。'),
          email,
          el('button', 'ログインリンクを送る', { onclick: async function () {
            if (!email.value) return;
            var r = await sb.auth.signInWithOtp({ email: email.value, options: { emailRedirectTo: back } });
            say(r.error ? 'エラー: ' + r.error.message : 'メールのリンクを開いてください');
          } }),
          el('hr'),
          el('b', 'B) メアドなしで今すぐ同期'),
          el('p', 'ボタン1つで同期を開始します。あとからメールを紐付けると別端末へ引き継げます（紐付け前にブラウザのデータを消すと復元できません）。'),
          el('button', '匿名で同期を始める', { onclick: async function () {
            var r = await sb.auth.signInAnonymously();
            say(r.error ? 'エラー: ' + r.error.message : '同期を開始しました');
          } }));
      } else {
        var anon = user.is_anonymous;
        kids.push(el('p', anon ? '匿名で同期中（メール未紐付け）' : 'ログイン中: ' + user.email));
        if (anon) {
          kids.push(el('b', 'メールを紐付ける（引き継ぎ・復元用）'),
            el('p', '確認メールのリンクを開くと、同じデータのままメールでログインできるようになります。'),
            email,
            el('button', 'メールを紐付ける', { onclick: async function () {
              if (!email.value) return;
              var r = await sb.auth.updateUser({ email: email.value }, { emailRedirectTo: back });
              say(r.error ? 'エラー: ' + r.error.message : '確認メールを送りました。リンクを開くと完了します');
            } }));
        }
        kids.push(el('hr'),
          el('button', '今すぐ同期', { onclick: function () { sync(); } }),
          el('button', 'ログアウト', { onclick: async function () {
            if (anon && !confirm('匿名のままログアウトすると、クラウドのデータに二度とアクセスできません。続けますか？')) return;
            await sb.auth.signOut(); say('ログアウトしました');
          } }));
      }
      kids.push(el('p', msg, { style: 'color:#888;font-size:.9em' }), el('button', '閉じる', { onclick: function () { dlg.close(); } }));
      dlg.replaceChildren.apply(dlg, kids);
    }

    async function pull() {
      var r = await sb.from('user_words').select('data').maybeSingle();
      if (r.error) { msg = '取得エラー: ' + r.error.message; return; }
      if (r.data) merge(r.data.data || {});
    }
    async function push() {
      if (!user) return;
      var tombs = track(), st = Store.getState();
      var payload = { cards: st.cards, history: st.history, tombs: tombs };
      var j = JSON.stringify(payload);
      if (j === last) return;
      var r = await sb.from('user_words').upsert({ user_id: user.id, data: payload, updated_at: new Date().toISOString() });
      if (r.error) msg = '保存エラー: ' + r.error.message;
      else { last = j; msg = '最終同期: ' + new Date().toLocaleTimeString(); }
    }
    async function sync() { await pull(); await push(); render(); }

    setInterval(push, 30000);
    addEventListener('visibilitychange', function () { if (document.hidden) push(); });
    // コールバック内でSupabase呼び出しをawaitするとデッドロックし得るので setTimeout で外す
    sb.auth.onAuthStateChange(function (_e, sess) {
      user = sess && sess.user ? sess.user : null;
      render();
      if (user) setTimeout(sync, 0);
    });
    render();
  }
})();
