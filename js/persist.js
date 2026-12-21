/* ============================================================
 * persist.js — 単語帳を消えにくくする + 任意のクラウド同期(Supabase)
 *  - ブラウザに「自動削除しないで」と要求(storage.persist)
 *  - config.js に url/anonKey があれば、メールリンクログインで cards/history を同期
 *  - 同期するのは cards と history のみ(設定・APIキーは送らない)
 * ============================================================ */
(function () {
  'use strict';
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  var cfg = window.SYNC_CONFIG || {};
  if (!cfg.url || !cfg.anonKey) return; // 未設定なら何もしない(ローカル保存のみ)

  var s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  s.onload = init;
  document.head.appendChild(s);

  function init() {
    var sb = window.supabase.createClient(cfg.url, cfg.anonKey);
    var uid = null, last = '';
    var btn = document.createElement('button');
    btn.textContent = '☁ 同期';
    btn.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;padding:6px 10px;border-radius:16px;opacity:.8';
    document.body.appendChild(btn);

    btn.onclick = async function () {
      if (uid) { alert('同期中です（30秒ごと／閉じる時に自動保存）'); return; }
      var email = prompt('メールアドレス（ログイン用リンクを送ります）');
      if (!email) return;
      var r = await sb.auth.signInWithOtp({ email: email, options: { emailRedirectTo: location.origin + location.pathname } });
      alert(r.error ? r.error.message : 'メールのリンクを開くとログインできます');
    };

    function snap() { var st = Store.getState(); return { cards: st.cards, history: st.history }; }

    // shortcut: 削除は同期されない(別端末で消した単語は戻る)。安全側。必要になったら墓標を追加
    async function pull() {
      var r = await sb.from('user_words').select('data').maybeSingle();
      if (r.error || !r.data) return;
      var d = r.data.data || {}, st = Store.getState(), changed = false;
      var byTerm = new Map(st.cards.map(function (c) { return [c.term.toLowerCase(), c]; }));
      (d.cards || []).map(AppCore.normalizeCard).filter(Boolean).forEach(function (c) {
        var l = byTerm.get(c.term.toLowerCase());
        if (!l) { st.cards.push(c); changed = true; }
        else if ((c.updatedAt || 0) > (l.updatedAt || 0)) { Object.assign(l, c); changed = true; }
      });
      Object.keys(d.history || {}).forEach(function (k) {
        if (!(k in st.history)) { st.history[k] = d.history[k]; changed = true; }
      });
      if (changed) { Store.saveNow(); location.reload(); }
    }

    async function push() {
      if (!uid) return;
      var j = JSON.stringify(snap());
      if (j === last) return;
      var r = await sb.from('user_words').upsert({ user_id: uid, data: JSON.parse(j), updated_at: new Date().toISOString() });
      if (!r.error) last = j;
    }

    setInterval(push, 30000);
    addEventListener('visibilitychange', function () { if (document.hidden) push(); });
    sb.auth.onAuthStateChange(async function (_e, sess) {
      uid = sess && sess.user ? sess.user.id : null;
      btn.textContent = uid ? '☁ 同期中' : '☁ 同期';
      if (uid) { await pull(); await push(); }
    });
  }
})();
