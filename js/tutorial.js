/* tutorial.js — 初回と「?」ボタンで出る使い方ガイド。絵は画面の縮小版をHTMLで描く(テーマ色に追従) */
(function () {
  'use strict';
  var KEY = 'lexiweave.tutorial';

  function icon(id) { return '<svg><use href="#i-' + id + '"/></svg>'; }
  // 縮小した画面。active は下のナビで指している場所
  function phone(body, active) {
    var nav = [['home', 'ホーム'], ['plus', '追加'], ['cards', '学習']].map(function (n) {
      return '<span class="' + (n[0] === active ? 'on tu-tap' : '') + '">' + icon(n[0]) + n[1] + '</span>';
    }).join('');
    return '<div class="tu-phone"><div class="tu-screen">' + body + '</div>' + (active ? '<div class="tu-nav">' + nav + '</div>' : '') + '</div>';
  }
  function field(label, value) { return '<small>' + label + '</small><div class="tu-field">' + value + '</div>'; }

  var STEPS = [
    ['ようこそ LexiWeave へ', '自分だけの単語帳を作って覚えるアプリです。30秒で使い方を紹介します。',
      '<div class="tu-hello"><i style="--r:-10deg">apple<b>りんご</b></i><i style="--r:8deg">gratitude<b>感謝</b></i><i style="--r:-2deg">weave<b>織る</b></i></div>'],
    ['単語を入れる', '下の「追加」を開いて、単語と答えを入れます。まとめて入れたいときは「爆速メモ」に切り替えます。',
      phone(field('単語欄', 'accommodate') + field('答え欄', '収容する') + '<div class="tu-btn tu-tap">この単語を追加</div>', 'plus')],
    ['覚える', '「学習」でカードをめくります。できた・できないに合わせて、次に出すタイミングが変わります。',
      phone('<div class="tu-card">accommodate<b>収容する</b></div><div class="tu-two"><div class="tu-btn is-bad">まだ</div><div class="tu-btn">できた</div></div>', 'cards')],
    ['動画モード', '「学習」画面の動画モードで、YouTubeを見ながら単語を登録できます。字幕が取れない動画は、文字起こしを貼れます。',
      phone('<div class="tu-video">' + icon('video') + '</div><p class="tu-line">I am so <mark class="tu-tap">grateful</mark> for this.</p><p class="tu-sub">本当に感謝しています。</p>')],
    ['音楽モード', '同じ画面の音楽モードでは、洋楽の歌詞から気になる単語を登録できます。',
      phone('<div class="tu-song">' + icon('music') + '<span>Song Title<b>Artist</b></span></div><p class="tu-line">Under the <mark class="tu-tap">moonlight</mark></p><p class="tu-line">we dance tonight</p>')],
    ['単語帳を守る', '単語はこの端末に保存されます。右上の歯車 →「データ・同期」でログインすると、別の端末でも使えます。',
      phone('<div class="tu-top"><span class="tu-tap">' + icon('gear') + '</span></div><div class="tu-btn">Googleでログイン</div><div class="tu-field">メールアドレス</div><div class="tu-field">パスワード</div>')]
  ];

  var dlg = document.createElement('dialog');
  dlg.className = 'tutorial';
  dlg.setAttribute('aria-labelledby', 'tutorialTitle');
  dlg.innerHTML = '<div class="tu-art" aria-hidden="true"></div><div class="tu-text"><h2 id="tutorialTitle"></h2><p></p></div>' +
    '<div class="tu-dots" role="status"></div><div class="tu-foot">' +
    '<button type="button" class="btn btn-ghost" data-tu="back"></button>' +
    '<button type="button" class="btn btn-primary" data-tu="next"></button></div>';
  document.body.appendChild(dlg);
  var art = dlg.querySelector('.tu-art'), title = dlg.querySelector('h2'), text = dlg.querySelector('.tu-text p');
  var dots = dlg.querySelector('.tu-dots'), back = dlg.querySelector('[data-tu="back"]'), next = dlg.querySelector('[data-tu="next"]');
  var i = 0;

  function show(n) {
    i = n;
    art.innerHTML = STEPS[i][2];
    title.textContent = STEPS[i][0];
    text.textContent = STEPS[i][1];
    dots.innerHTML = STEPS.map(function (_, k) { return '<i class="' + (k === i ? 'on' : '') + '"></i>'; }).join('');
    dots.setAttribute('aria-label', (i + 1) + ' / ' + STEPS.length);
    back.textContent = i ? '戻る' : 'スキップ';
    next.textContent = i === STEPS.length - 1 ? 'はじめる' : '次へ';
  }
  function open() { show(0); if (!dlg.open) dlg.showModal(); }
  back.onclick = function () { if (i) show(i - 1); else dlg.close(); };
  next.onclick = function () { if (i < STEPS.length - 1) show(i + 1); else dlg.close(); };
  dlg.addEventListener('close', function () { try { localStorage.setItem(KEY, '1'); } catch (e) { /* noop */ } });

  ['showTutorial', 'helpBtn'].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.addEventListener('click', open);
  });
  var seen = null;
  try { seen = localStorage.getItem(KEY); } catch (e) { /* noop */ }
  if (!seen) open();
})();
