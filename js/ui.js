/* ui.js — 設定画面のタブ切り替え（見た目だけ。各項目のIDと処理は app.js のまま） */
(function () {
  'use strict';
  var sheet = document.getElementById('settingsSheet');
  if (!sheet) return;
  var tabs = [].slice.call(sheet.querySelectorAll('[data-set-tab]'));
  var panes = [].slice.call(sheet.querySelectorAll('[data-set-pane]'));
  function show(name) {
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-set-tab') === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    panes.forEach(function (p) { p.classList.toggle('is-active', p.getAttribute('data-set-pane') === name); });
    var body = sheet.querySelector('.sheet-body');
    if (body) body.scrollTop = 0;
  }
  tabs.forEach(function (t) { t.addEventListener('click', function () { show(t.getAttribute('data-set-tab')); }); });
})();
