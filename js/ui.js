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

  var local = document.getElementById('setLocalAI');
  if (local && window.AIClient) {
    local.checked = window.AIClient.isLocalOnly();
    local.addEventListener('change', function () { window.AIClient.setLocalOnly(local.checked); });
  }

  var THEME_KEY = 'lexiweave.theme';
  var themes = [].slice.call(document.querySelectorAll('[data-theme-name]'));
  function setTheme(name) {
    document.documentElement.setAttribute('data-theme', name);
    themes.forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-theme-name') === name ? 'true' : 'false');
    });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  }
  themes.forEach(function (b) {
    b.addEventListener('click', function () {
      var name = b.getAttribute('data-theme-name');
      try { localStorage.setItem(THEME_KEY, name); } catch (e) { /* noop */ }
      setTheme(name);
    });
  });
  var saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* noop */ }
  setTheme(saved || 'green');

  [].forEach.call(document.querySelectorAll('[data-toggle-key]'), function (b) {
    b.addEventListener('click', function (e) {
      e.preventDefault();
      var input = document.getElementById(b.getAttribute('data-toggle-key'));
      input.type = input.type === 'password' ? 'text' : 'password';
      b.textContent = input.type === 'password' ? '表示' : '隠す';
    });
  });
})();
