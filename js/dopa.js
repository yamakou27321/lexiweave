/* ============================================================
 * dopa.js — スーパードパガキモードの演出（パチンコ・ソシャゲ風）
 * 光は回転と色変化で見せ、画面全体の高速点滅（1秒3回超）はしない。
 * ============================================================ */
(function (global) {
  'use strict';

  var COLORS = ['#ffd700', '#ff2d95', '#00e5ff', '#7cff4d', '#ff8a00', '#ffffff'];
  var PER_LEVEL = 5; // 正解5回でレベルアップ

  /** 正解1回の報酬。rand は 0〜1（8%で超大当たり、17%でボーナス） */
  function reward(combo, charged, rand) {
    var tier = rand < 0.08 ? 'super' : rand < 0.25 ? 'bonus' : 'hit';
    var mul = (tier === 'super' ? 77 : tier === 'bonus' ? 7 : 1) * (charged ? 10 : 1);
    return { tier: tier, points: 100 * Math.min(10, Math.max(1, combo)) * mul };
  }

  function level(hits) {
    var n = Math.max(0, Number(hits) || 0);
    return { level: Math.floor(n / PER_LEVEL) + 1, left: PER_LEVEL - (n % PER_LEVEL), pct: (n % PER_LEVEL) / PER_LEVEL * 100 };
  }

  /** クイズの得点。残り時間の割合が多い（早い）ほど最大5倍 */
  function quizPoints(combo, remain) {
    var r = Math.min(1, Math.max(0, remain));
    return Math.round(100 * (1 + 4 * r)) * Math.min(10, Math.max(1, combo));
  }

  var layer = null;
  var raf = 0;
  var timer = null;
  var audio = null;
  var muted = false;

  function calm() {
    return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function tone(freq, at, len, type, vol, endFreq) {
    var osc = audio.createOscillator();
    var gain = audio.createGain();
    var t = audio.currentTime + at;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + len);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + len);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + len + 0.02);
  }

  function sound(kind, combo) {
    var Ctx = global.AudioContext || global.webkitAudioContext;
    if (muted || !Ctx) return;
    try {
      audio = audio || new Ctx();
      if (audio.state === 'suspended') audio.resume();
      if (kind === 'coin') { tone(1568, 0, 0.07, 'square', 0.05); tone(2093, 0.06, 0.16, 'square', 0.05); return; }
      if (kind === 'pinpon') { for (var p = 0; p < 3; p++) { tone(1319, p * 0.22, 0.12, 'sine', 0.22); tone(1047, p * 0.22 + 0.11, 0.14, 'sine', 0.22); } return; }
      if (kind === 'miss') { tone(220, 0, 0.3, 'sawtooth', 0.08, 70); return; }
      tone(150, 0, 0.35, 'sine', 0.4, 40); // 重低音ヒット
      var base = 523 * Math.pow(2, Math.min(combo - 1, 7) / 12); // 連チャンで音程アップ
      var notes = kind === 'super' ? [1, 1.26, 1.5, 2, 1.5, 2, 2.52, 3, 4] : [1, 1.26, 1.5, 2, 2.52];
      notes.forEach(function (m, i) { tone(base * m, i * 0.06, 0.18, 'square', 0.06); });
      for (var c = 0; c < 6; c++) tone(2093 + c * 130, 0.2 + c * 0.05, 0.06, 'triangle', 0.07);
    } catch (e) { /* 音が出せなくても演出は続ける */ }
  }

  function buzz(pattern) {
    if (navigator.vibrate) navigator.vibrate(pattern);
  }

  function clear() {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    if (layer) layer.remove();
    layer = null;
  }

  function burst(canvas, count) {
    var ctx = canvas.getContext('2d');
    var w = canvas.width = global.innerWidth;
    var h = canvas.height = global.innerHeight;
    var parts = [];
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = 5 + Math.random() * 16;
      var rain = i % 4 === 0; // 4個に1個は上から降るコイン
      parts.push({
        x: rain ? Math.random() * w : w / 2, y: rain ? -Math.random() * h : h * 0.45,
        vx: rain ? 0 : Math.cos(a) * v, vy: rain ? 6 : Math.sin(a) * v - 5,
        r: 4 + Math.random() * 9, c: COLORS[i % COLORS.length], coin: rain || i % 3 === 0, spin: Math.random() * 6
      });
    }
    (function frame() {
      ctx.clearRect(0, 0, w, h);
      parts.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.vy += 0.4; p.vx *= 0.99; p.spin += 0.2;
        ctx.save();
        ctx.translate(p.x, p.y);
        if (p.coin) {
          ctx.scale(Math.abs(Math.cos(p.spin)) + 0.1, 1);
          ctx.fillStyle = '#ffd700';
          ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 2; ctx.stroke();
        } else {
          ctx.rotate(p.spin);
          ctx.fillStyle = p.c;
          ctx.beginPath();
          for (var k = 0; k < 8; k++) {
            var rr = k % 2 ? p.r * 0.35 : p.r * 1.5;
            ctx.lineTo(Math.cos(k * Math.PI / 4) * rr, Math.sin(k * Math.PI / 4) * rr);
          }
          ctx.fill();
        }
        ctx.restore();
      });
      raf = requestAnimationFrame(frame);
    })();
  }

  /** 数字をパラパラ回しながら増やす */
  function countUp(el, from, to, prefix) {
    var start = Date.now();
    clearInterval(el._count);
    el._count = setInterval(function () {
      var p = calm() ? 1 : Math.min(1, (Date.now() - start) / 600);
      el.textContent = (prefix || '') + Math.round(from + (to - from) * p).toLocaleString('en-US');
      if (p >= 1) clearInterval(el._count);
    }, 30);
  }

  function shake(el, big) {
    if (!el || !el.animate || calm()) return;
    var d = big ? 16 : 8;
    var frames = [{ transform: 'none' }];
    for (var i = 0; i < 10; i++) {
      frames.push({ transform: 'translate(' + (Math.random() * 2 - 1) * d + 'px,' + (Math.random() * 2 - 1) * d + 'px)' });
    }
    frames.push({ transform: 'none' });
    el.animate(frames, { duration: big ? 650 : 380 });
  }

  function overlay(cls, html, ms) {
    clear();
    layer = document.createElement('div');
    layer.className = 'dopa-fx ' + cls;
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = html;
    document.body.appendChild(layer);
    timer = setTimeout(clear, ms);
  }

  function celebrate(combo, r) {
    var big = r.tier === 'super' || combo >= 5;
    var title = r.title ? r.title : r.tier === 'super' ? '超激アツ!!!' : combo >= 5 ? '確変フィーバー!!' : r.tier === 'bonus' ? 'ボーナス確定!' : '大当たり!';
    overlay(big ? 'is-fever' : '', '<div class="dopa-rays"></div><div class="dopa-lines"></div><div class="dopa-edge"></div><canvas></canvas>' +
      '<div class="dopa-banner">' +
      '<div class="dopa-reels"><span>7</span><span>7</span><span>7</span></div>' +
      '<div class="dopa-title">' + title + '</div>' +
      '<div class="dopa-points">+0</div>' +
      (combo > 1 ? '<div class="dopa-combo">' + combo + '連チャン</div>' : '') +
      '</div>', big ? 1600 : 1200);
    countUp(layer.querySelector('.dopa-points'), 0, r.points, '+');
    if (!calm()) burst(layer.querySelector('canvas'), big ? 320 : 180);
    sound(r.title ? 'pinpon' : r.tier === 'super' ? 'super' : 'hit', combo);
    buzz(big ? [60, 30, 60, 30, 150] : [40, 30, 80]);
  }

  function miss(title) {
    overlay('is-miss', '<div class="dopa-edge"></div><div class="dopa-banner"><div class="dopa-title">' + (title || '惜しい!!') + '</div><div class="dopa-combo">次こそ激アツ</div></div>', 600);
    sound('miss', 0);
    buzz(120);
  }

  /** 次のカードへ切り替わるときの虹色ワイプ */
  function wipe() {
    var el = document.createElement('div');
    el.className = 'dopa-wipe';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 450);
  }

  var api = {
    reward: reward, level: level, celebrate: celebrate, miss: miss, wipe: wipe, clear: clear,
    countUp: countUp, shake: shake, quizPoints: quizPoints,
    setMuted: function (v) { muted = !!v; }
  };
  global.Dopa = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
