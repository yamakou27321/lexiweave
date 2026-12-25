/* tutorial.js — 初回だけ出る使い方ガイド(設定 > 情報 からもう一度見られる) */
(function () {
  'use strict';
  var KEY = 'lexiweave.tutorial';
  var STEPS = [
    ['ようこそ LexiWeave へ', '自分だけの単語帳を作って覚えるアプリです。30秒で使い方を紹介します。'],
    ['1. 単語を入れる', '下の「追加」を開きます。「単語と答え」は欄に1語ずつ、「爆速メモ」は1行に1枚ずつまとめて入力できます。'],
    ['2. 覚える', '下の「学習」で教科や単元を選ぶと始まります。できた・できないに合わせて、次に出すタイミングが変わります。'],
    ['3. 動画モード', '「学習」の上にある動画モードでは、YouTubeを字幕つきで見ながら、気になった単語を登録できます。字幕が取れない動画では、文字起こしを貼れます。'],
    ['4. 音楽モード', '同じく「学習」の音楽モードでは、洋楽の歌詞から単語を登録できます。'],
    ['5. 単語帳を守る', '単語はこの端末に保存されます。設定の「データ・同期」でログインすると、別の端末でも同じ単語帳を使えます。']
  ];
  var dlg = document.createElement('dialog');
  dlg.className = 'tutorial';
  dlg.setAttribute('aria-labelledby', 'tutorialTitle');
  dlg.innerHTML = '<h2 id="tutorialTitle"></h2><p></p><small></small><div class="btn-row">' +
    '<button type="button" class="btn btn-ghost btn-sm">スキップ</button>' +
    '<button type="button" class="btn btn-primary btn-sm">次へ</button></div>';
  document.body.appendChild(dlg);
  var title = dlg.querySelector('h2'), text = dlg.querySelector('p'), count = dlg.querySelector('small');
  var btns = dlg.querySelectorAll('button'), i = 0;

  function show(n) {
    i = n;
    title.textContent = STEPS[i][0];
    text.textContent = STEPS[i][1];
    count.textContent = (i + 1) + ' / ' + STEPS.length;
    btns[1].textContent = i === STEPS.length - 1 ? 'はじめる' : '次へ';
    btns[0].hidden = i === STEPS.length - 1;
  }
  function open() { show(0); if (!dlg.open) dlg.showModal(); }
  btns[0].onclick = function () { dlg.close(); };
  btns[1].onclick = function () { if (i < STEPS.length - 1) show(i + 1); else dlg.close(); };
  dlg.addEventListener('close', function () { try { localStorage.setItem(KEY, '1'); } catch (e) { /* noop */ } });

  var again = document.getElementById('showTutorial');
  if (again) again.addEventListener('click', open);
  var seen = null;
  try { seen = localStorage.getItem(KEY); } catch (e) { /* noop */ }
  if (!seen) open();
})();
