/* ============================================================
 * app.js — 画面制御・入力・学習セッション
 * ============================================================ */
(function () {
  'use strict';

  var Core = window.AppCore;
  var Store = window.Store;
  var API = window.API;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function cfg() { return Store.state.settings; }
  function cards() { return Store.state.cards; }
  function isDopa() { return cfg().uiMode === 'dopa'; }

  var POS_JA = {
    noun: '名詞', verb: '動詞', adjective: '形容詞', adverb: '副詞',
    pronoun: '代名詞', preposition: '前置詞', conjunction: '接続詞',
    interjection: '間投詞', exclamation: '間投詞', determiner: '限定詞',
    'phrasal verb': '句動詞', 'proper noun': '固有名詞', 'auxiliary verb': '助動詞',
    article: '冠詞', numeral: '数詞', prefix: '接頭辞', suffix: '接尾辞',
    abbreviation: '略語', idiom: '慣用句'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  function posJa(pos) {
    if (!pos) return '';
    return POS_JA[String(pos).toLowerCase()] || String(pos);
  }

  /** 編集欄の全角英数字を半角にそろえる */
  function normalizeTermInput(s) {
    return String(s || '')
      .replace(/[\uff01-\uff5e]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xfee0); })
      .replace(/\u3000/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

  function fmtBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(2) + ' MB';
  }

  function tagsHtml(tags) {
    return (tags || []).map(function (t) { return '<span class="tag">#' + esc(t) + '</span>'; }).join('');
  }

  function ipaText(reading) {
    var r = String(reading || '').trim();
    if (!r) return '';
    r = r.replace(/^[/\[]+/, '').replace(/[/\]]+$/, '');
    return '/' + r + '/';
  }

  function statusOf(card) {
    if (card.status === 'known') return { cls: 'known', label: '習得済み' };
    if (card.status === 'learning') return { cls: 'learning', label: '学習中' };
    return { cls: 'new', label: '新規' };
  }

  function dueText(card) {
    if (card.status === 'new') return '未学習';
    var diff = card.dueAt - Date.now();
    if (diff <= 0) return '復習待ち';
    var mins = Math.ceil(diff / 60000);
    if (mins < 60) return mins + '分後';
    var hours = Math.round(mins / 60);
    if (hours < 24) return hours + '時間後';
    return Math.round(hours / 24) + '日後';
  }

  function todayLabel() {
    var d = new Date();
    var week = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()];
    return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + week + '）';
  }

  function pool(items, limit, fn) {
    return new Promise(function (resolve) {
      if (!items.length) return resolve([]);
      var results = new Array(items.length);
      var next = 0, active = 0, done = 0;
      function launch() {
        while (active < limit && next < items.length) {
          (function (idx) {
            active++;
            Promise.resolve()
              .then(function () { return fn(items[idx], idx); })
              .then(function (r) { results[idx] = r; })
              .catch(function (e) { results[idx] = { error: e }; })
              .then(function () {
                active--; done++;
                if (done === items.length) resolve(results);
                else launch();
              });
          })(next++);
        }
      }
      launch();
    });
  }

  /* ---------------- DOM ---------------- */
  var screenHome = $('#screen-home');
  var screenEditor = $('#screen-editor');
  var screenStudy = $('#screen-study');
  var bottomNav = $('#bottomNav');
  var backBtn = $('#backBtn');
  var brandHome = $('#brandHome');
  var settingsBtn = $('#settingsBtn');

  var dueCount = $('#dueCount');
  var newCount = $('#newCount');
  var allCount = $('#allCount');
  var heroKicker = $('#heroKicker');
  var heroTitle = $('#heroTitle');
  var heroStreak = $('#heroStreak');
  var startReview = $('#startReview');
  var startNew = $('#startNew');
  var startAll = $('#startAll');
  var statTotal = $('#statTotal');
  var statKnown = $('#statKnown');
  var statToday = $('#statToday');
  var statStreak = $('#statStreak');
  var tagChips = $('#tagChips');
  var deckBtn = $('#deckBtn');
  var recentBlock = $('#recentBlock');
  var recentList = $('#recentList');
  var recentCount = $('#recentCount');
  var emptyCta = $('#emptyCta');
  var emptyPreset = $('#emptyPreset');
  var emptyAdd = $('#emptyAdd');

  var editorInput = $('#editorInput');
  var editorAutoCat = $('#editorAutoCat');
  var editorSubject = $('#editorSubject');
  var subjectList = $('#subjectList');
  var editorGenre = $('#editorGenre');
  var genreList = $('#genreList');
  var ocrBtn = $('#ocrBtn');
  var textFileBtn = $('#textFileBtn');
  var editorAiCheckBtn = $('#editorAiCheckBtn');
  var editorAiProposalBox = $('#editorAiProposalBox');
  var textFileInput = $('#textFileInput');
  var parseCount = $('#parseCount');
  var clearBtn = $('#clearBtn');
  var preview = $('#preview');
  var addBtn = $('#addBtn');

  var studyHub = $('#studyHub');
  var dirToggle = $('#dirToggle');
  var studyDeckBtn = $('#studyDeckBtn');
  var openPaperBtn = $('#openPaperBtn');
  var studyResumeBox = $('#studyResumeBox');
  var studyFolderList = $('#studyFolderList');
  var studySession = $('#studySession');
  var quitStudy = $('#quitStudy');
  var studyProgress = $('#studyProgress');
  var studyDirBtn = $('#studyDirBtn');
  var studyCounter = $('#studyCounter');
  var cardStage = $('#cardStage');
  var studyCard = $('#studyCard');
  var cardFront = $('#cardFront');
  var cardBack = $('#cardBack');
  var studyHint = $('#studyHint');
  var againBtn = $('#againBtn');
  var flipBtn = $('#flipBtn');
  var goodBtn = $('#goodBtn');

  var paperSession = $('#paperSession');
  var quitPaper = $('#quitPaper');
  var paperDirBtn = $('#paperDirBtn');
  var paperSetup = $('#paperSetup');
  var paperTarget = $('#paperTarget');
  var paperScopeGroup = $('#paperScopeGroup');
  var paperCountRow = $('#paperCountRow');
  var paperCount = $('#paperCount');
  var paperOrder = $('#paperOrder');
  var paperSetupHint = $('#paperSetupHint');
  var paperStartBtn = $('#paperStartBtn');
  var paperSheet = $('#paperSheet');
  var paperSheetInfo = $('#paperSheetInfo');
  var paperBulkBtns = $('#paperBulkBtns');
  var paperAllGood = $('#paperAllGood');
  var paperAllAgain = $('#paperAllAgain');
  var paperList = $('#paperList');
  var paperRevealBtn = $('#paperRevealBtn');
  var paperSubmitRow = $('#paperSubmitRow');
  var paperLiveScore = $('#paperLiveScore');
  var paperSubmitBtn = $('#paperSubmitBtn');
  var paperSummary = $('#paperSummary');

  var openVideoBtn = $('#openVideoBtn');
  var openMusicBtn = $('#openMusicBtn');

  var videoSession = $('#videoSession');
  var quitVideo = $('#quitVideo');
  var videoHeaderTitle = $('#videoHeaderTitle');
  var videoBackListBtn = $('#videoBackListBtn');
  var videoListView = $('#videoListView');
  var videoLinkInput = $('#videoLinkInput');
  var videoGoBtn = $('#videoGoBtn');
  var videoHistoryBtn = $('#videoHistoryBtn');
  var videoSearchResultsBox = $('#videoSearchResultsBox');
  var videoHistoryBox = $('#videoHistoryBox');
  var openChannelMgrBtn = $('#openChannelMgrBtn');
  var quickAddChannelBtn = $('#quickAddChannelBtn');
  var refreshChannelsBtn = $('#refreshChannelsBtn');
  var videoChannelShelves = $('#videoChannelShelves');
  var videoSavedList = $('#videoSavedList');
  var videoChannelAllView = $('#videoChannelAllView');
  var videoChannelAllTitle = $('#videoChannelAllTitle');
  var videoChannelAllRefreshBtn = $('#videoChannelAllRefreshBtn');
  var videoChannelAllGrid = $('#videoChannelAllGrid');
  var videoPlayerView = $('#videoPlayerView');
  var videoEmbedWrap = $('#videoEmbedWrap');
  var videoScrollBody = $('#videoScrollBody');
  var videoBulkVocabBtn = $('#videoBulkVocabBtn');
  var videoJumpCurrentBtn = $('#videoJumpCurrentBtn');
  var videoPrevCueBtn = $('#videoPrevCueBtn');
  var videoRepeatCueBtn = $('#videoRepeatCueBtn');
  var videoNextCueBtn = $('#videoNextCueBtn');
  var videoSpeedBtn = $('#videoSpeedBtn');
  var videoToggleJaBtn = $('#videoToggleJaBtn');
  var videoStudyCardsBtn = $('#videoStudyCardsBtn');
  var videoTranslateBtn = $('#videoTranslateBtn');
  var videoExtractBtn = $('#videoExtractBtn');
  var videoCaptionStatus = $('#videoCaptionStatus');
  var videoSubInput = $('#videoSubInput');
  var videoSubFileBtn = $('#videoSubFileBtn');
  var videoSubFileInput = $('#videoSubFileInput');
  var videoSaveBtn = $('#videoSaveBtn');
  var videoExtractedBox = $('#videoExtractedBox');
  var videoTranscript = $('#videoTranscript');

  var musicSession = $('#musicSession');
  var quitMusic = $('#quitMusic');
  var musicHeaderTitle = $('#musicHeaderTitle');
  var musicBackListBtn = $('#musicBackListBtn');
  var musicListView = $('#musicListView');
  var musicSearchInput = $('#musicSearchInput');
  var musicSearchBtn = $('#musicSearchBtn');
  var musicSearchResults = $('#musicSearchResults');
  var musicSavedList = $('#musicSavedList');
  var musicManualTitle = $('#musicManualTitle');
  var musicManualArtist = $('#musicManualArtist');
  var musicManualYtUrl = $('#musicManualYtUrl');
  var musicManualLyrics = $('#musicManualLyrics');
  var musicFileBtn = $('#musicFileBtn');
  var musicFileInput = $('#musicFileInput');
  var musicSaveBtn = $('#musicSaveBtn');
  var musicPlayerView = $('#musicPlayerView');
  var musicMetaHead = $('#musicMetaHead');
  var musicEmbedWrap = $('#musicEmbedWrap');
  var musicScrollBody = $('#musicScrollBody');
  var musicBulkVocabBtn = $('#musicBulkVocabBtn');
  var musicJumpCurrentBtn = $('#musicJumpCurrentBtn');
  var musicPrevCueBtn = $('#musicPrevCueBtn');
  var musicRepeatCueBtn = $('#musicRepeatCueBtn');
  var musicNextCueBtn = $('#musicNextCueBtn');
  var musicSpeedBtn = $('#musicSpeedBtn');
  var musicToggleJaBtn = $('#musicToggleJaBtn');
  var musicStudyCardsBtn = $('#musicStudyCardsBtn');
  var musicTranslateBtn = $('#musicTranslateBtn');
  var musicExtractBtn = $('#musicExtractBtn');
  var musicLyricsStatus = $('#musicLyricsStatus');
  var musicExtractedBox = $('#musicExtractedBox');
  var musicLyricsList = $('#musicLyricsList');

  var quickWordBar = $('#quickWordBar');
  var qwTerm = $('#qwTerm');
  var qwIpa = $('#qwIpa');
  var qwAudioBtn = $('#qwAudioBtn');
  var qwMeaning = $('#qwMeaning');
  var qwQuickAddBtn = $('#qwQuickAddBtn');
  var qwDeepBtn = $('#qwDeepBtn');
  var qwDetailBtn = $('#qwDetailBtn');
  var qwCloseBtn = $('#qwCloseBtn');

  var settingsSheet = $('#settingsSheet');
  var setAiQuickPaste = $('#setAiQuickPaste');
  var applyAiPasteBtn = $('#applyAiPasteBtn');
  var aiQuickPasteStatus = $('#aiQuickPasteStatus');
  var setAiProvider = $('#setAiProvider');
  var geminiFields = $('#geminiFields');
  var freeLlmFields = $('#freeLlmFields');
  var setKey = $('#setKey');
  var setModel = $('#setModel');
  var setFreeLlmUrl = $('#setFreeLlmUrl');
  var setFreeLlmKey = $('#setFreeLlmKey');
  var setFreeLlmModel = $('#setFreeLlmModel');
  var testKey = $('#testKey');
  var setAutoEnrich = $('#setAutoEnrich');
  var setAutoCategorize = $('#setAutoCategorize');
  var setAutoAudio = $('#setAutoAudio');
  var setShowIpa = $('#setShowIpa');
  var setSessionSize = $('#setSessionSize');
  var addPresetBtn = $('#addPresetBtn');
  var enrichAllBtn = $('#enrichAllBtn');
  var exportBtn = $('#exportBtn');
  var importBtn = $('#importBtn');
  var importFile = $('#importFile');
  var storageInfo = $('#storageInfo');
  var resetBtn = $('#resetBtn');

  var deckSheet = $('#deckSheet');
  var deckSearch = $('#deckSearch');
  var deckGenreChips = $('#deckGenreChips');
  var deckSelectToggle = $('#deckSelectToggle');
  var deckViewToggle = $('#deckViewToggle');
  var deckSelectBar = $('#deckSelectBar');
  var deckSelectCount = $('#deckSelectCount');
  var deckSelectAll = $('#deckSelectAll');
  var deckSelectClear = $('#deckSelectClear');
  var deckDeleteSelected = $('#deckDeleteSelected');
  var deckList = $('#deckList');

  var editSheet = $('#editSheet');
  var editForm = $('#editForm');
  var editId = $('#editId');
  var editTerm = $('#editTerm');
  var editMeaning = $('#editMeaning');
  var editDefinition = $('#editDefinition');
  var editReading = $('#editReading');
  var editExample = $('#editExample');
  var editExampleJa = $('#editExampleJa');
  var editSubject = $('#editSubject');
  var editTags = $('#editTags');
  var editNote = $('#editNote');
  var editMeta = $('#editMeta');
  var editAiCheckBtn = $('#editAiCheckBtn');
  var editAiProposalBox = $('#editAiProposalBox');
  var editAudio = $('#editAudio');
  var editDelete = $('#editDelete');

  var ocrSheet = $('#ocrSheet');
  var ocrFile = $('#ocrFile');
  var ocrPreview = $('#ocrPreview');
  var ocrRun = $('#ocrRun');
  var ocrStatus = $('#ocrStatus');

  var wordLookupSheet = $('#wordLookupSheet');
  var wlForm = $('#wlForm');
  var wlTerm = $('#wlTerm');
  var wlAudioBtn = $('#wlAudioBtn');
  var wlStatus = $('#wlStatus');
  var wlIpa = $('#wlIpa');
  var wlMeaning = $('#wlMeaning');
  var wlDef = $('#wlDef');
  var wlNote = $('#wlNote');
  var wlSubject = $('#wlSubject');
  var wlTag = $('#wlTag');
  var wlContext = $('#wlContext');
  var wlContextJa = $('#wlContextJa');
  var wlDeepBtn = $('#wlDeepBtn');
  var wlAddBtn = $('#wlAddBtn');

  var channelManagerSheet = $('#channelManagerSheet');
  var chSearchInput = $('#chSearchInput');
  var chSearchBtn = $('#chSearchBtn');
  var chSearchResults = $('#chSearchResults');
  var chRegisteredList = $('#chRegisteredList');

  var bulkVocabSheet = $('#bulkVocabSheet');
  var bvSetupView = $('#bvSetupView');
  var bvSourceTitle = $('#bvSourceTitle');
  var bvTargetGroup = $('#bvTargetGroup');
  var bvSubjectChips = $('#bvSubjectChips');
  var bvSubject = $('#bvSubject');
  var bvDeckName = $('#bvDeckName');
  var bvExcludeExisting = $('#bvExcludeExisting');
  var bvModeHint = $('#bvModeHint');
  var bvGenerateBtn = $('#bvGenerateBtn');
  var bvResultView = $('#bvResultView');
  var bvResultStatus = $('#bvResultStatus');
  var bvSelectAllBtn = $('#bvSelectAllBtn');
  var bvDeselectAllBtn = $('#bvDeselectAllBtn');
  var bvBackSetupBtn = $('#bvBackSetupBtn');
  var bvCandidateList = $('#bvCandidateList');
  var bvSaveBtn = $('#bvSaveBtn');
  var bvSaveAndStudyBtn = $('#bvSaveAndStudyBtn');

  var aiExplainSheet = $('#aiExplainSheet');
  var aiExplainTitle = $('#aiExplainTitle');
  var aiExplainBody = $('#aiExplainBody');

  var toastEl = $('#toast');

  var setUiMode = $('#setUiMode');
  var stampGood = $('#stampGood');
  var stampAgain = $('#stampAgain');
  var openShortsBtn = $('#openShortsBtn');
  var videoShortsView = $('#videoShortsView');
  var shortsFeed = $('#shortsFeed');

  function syncMode() {
    document.body.classList.toggle('is-dopa', isDopa());
    if (!isDopa()) Dopa.clear();
    syncDopaHud();
    if (study.active && !study.locked) {
      againBtn.disabled = goodBtn.disabled = !(isDopa() || study.flipped);
      studyHint.textContent = studyHintText();
      if (study.queue[study.index] && (wantsQuiz() !== !!study.quiz || (study.quiz && !!study.quiz.total !== isDopa()))) renderStudyCard();
    }
    syncStyleButtons();
  }

  function syncDopaHud(fromScore) {
    var score = Number(cfg().dopaPoints) || 0;
    var lv = Dopa.level(cfg().dopaHits);
    if (fromScore === undefined) {
      clearInterval($('#dopaScore')._count);
      $('#dopaScore').textContent = score.toLocaleString('en-US');
    } else {
      Dopa.countUp($('#dopaScore'), fromScore, score);
    }
    $('#dopaLevelText').textContent = 'Lv.' + lv.level + '　あと' + lv.left + '問';
    $('#dopaGauge').style.width = lv.pct + '%';
    Dopa.setMuted(cfg().dopaMuted);
    $('#dopaMute').textContent = cfg().dopaMuted ? '🔇' : '🔊';
    $('#dopaMute').setAttribute('aria-pressed', String(!!cfg().dopaMuted));
  }

  /* ---- 3択クイズ（ドパガキ） ---- */
  var quizTimer = null;

  function wantsQuiz() {
    return cfg().dopaStyle === 'quiz' &&
      !!Core.buildChoices(study.queue[study.index], cards(), isReverse());
  }

  function syncStyleButtons() {
    $$('#dopaStyle [data-style]').forEach(function (b) {
      var on = b.getAttribute('data-style') === (cfg().dopaStyle === 'quiz' ? 'quiz' : 'cards');
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function stopQuizTimer() {
    clearInterval(quizTimer);
    quizTimer = null;
  }

  function paintQuizTime() {
    $('#quizBar').style.width = (study.quiz.left / study.quiz.total * 100) + '%';
    $('#quizTime').textContent = Math.ceil(study.quiz.left / 1000) + '秒';
    $('#quizBar').classList.toggle('is-low', study.quiz.left / study.quiz.total < 0.34);
  }

  /** いまのカードをクイズで出せるなら出して true */
  function renderQuiz(c) {
    stopQuizTimer();
    study.quiz = null;
    var q = cfg().dopaStyle === 'quiz' ? Core.buildChoices(c, cards(), isReverse()) : null;
    studySession.classList.toggle('is-quiz', !!q);
    if (!q) {
      if (cfg().dopaStyle === 'quiz') studyHint.textContent = '選択肢が作れないカードです。単語帳として採点してください';
      return false;
    }
    // 持ち時間はドパガキだけ（total=0 は時間無制限）
    var total = isDopa() ? clamp(parseInt(cfg().quizSeconds, 10) || 8, 3, 60) * 1000 : 0;
    study.quiz = { options: q.options, answer: q.answer, total: total, left: total };
    $('#quizQ').textContent = isReverse() ? c.meaning : c.term;
    $('#quizOptions').innerHTML = q.options.map(function (o, i) {
      return '<button type="button" class="quiz-option" data-option="' + i + '"><i>' + (i + 1) + '</i><span>' + esc(o) + '</span></button>';
    }).join('');
    if (!total) return true;
    paintQuizTime();
    var last = Date.now();
    quizTimer = setInterval(function () {
      var now = Date.now();
      var passed = now - last;
      last = now;
      // 画面を見ていない間は時間を止める
      if (document.hidden || current !== 'study' || document.querySelector('.sheet.is-open')) return;
      study.quiz.left = Math.max(0, study.quiz.left - passed);
      paintQuizTime();
      if (!study.quiz.left) answerQuiz(-1);
    }, 100);
    return true;
  }

  /** pick = -1 は時間切れ */
  function answerQuiz(pick) {
    if (!study.active || study.locked || !study.quiz) return;
    var c = study.queue[study.index];
    if (!c) return;
    stopQuizTimer();
    study.locked = true;
    var ok = pick === study.quiz.answer;
    $$('#quizOptions .quiz-option').forEach(function (b, i) {
      b.disabled = true;
      if (i === study.quiz.answer) b.classList.add('is-correct');
      else if (i === pick) b.classList.add('is-wrong');
    });
    Store.recordGrade(c.id, ok ? 'good' : 'again');
    if (ok) study.good++; else study.again++;
    study.combo = ok ? study.combo + 1 : 0;
    if (!isDopa()) {
      advanceStudy(ok ? 900 : 1800, false);
      return;
    }
    if (ok) {
      var remain = study.quiz.left / study.quiz.total;
      var points = Dopa.quizPoints(study.combo, remain);
      var before = Number(cfg().dopaPoints) || 0;
      Store.setSettings({ dopaPoints: before + points, dopaHits: (Number(cfg().dopaHits) || 0) + 1 });
      syncDopaHud(before);
      Dopa.celebrate(study.combo, {
        points: points,
        title: study.combo >= 5 ? '確変フィーバー!!' : remain > 0.6 ? '神速ピンポン!!' : 'ピンポーン!'
      });
    } else {
      Dopa.miss(pick < 0 ? '時間切れ!!' : 'ブブー!!');
    }
    Dopa.shake(studySession, ok);
    advanceStudy(ok ? 1100 : 1700, true);
  }

  function advanceStudy(delay, dopa) {
    var session = study;
    setTimeout(function () {
      if (session !== study || !study.active) return; // 切り替え中に終了した
      if (dopa) Dopa.wipe();
      study.index++;
      if (study.index < study.queue.length) persistStudyProgress();
      else Store.clearSession(study.tag);
      studyCard.classList.remove('is-out-left', 'is-out-right');
      renderStudyCard();
    }, delay);
  }

  function studyHintText() {
    if (isDopa()) return '← まだ ｜ タップで答え ｜ 言える →';
    if (study.flipped) return '言えたら ○ / まだなら ×';
    return isReverse() ? 'タップで答えを表示' : 'タップで意味を表示';
  }

  /* ---------------- toast ---------------- */
  var toastTimer = null;
  function toast(message, type, ms) {
    if (!message) return;
    toastEl.textContent = message;
    toastEl.className = 'toast is-show' + (type ? ' is-' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = 'toast'; }, ms || 2600);
  }

  /** シートを開いたときに前のトーストが操作ボタンへ重ならないように消す */
  function clearToast() {
    clearTimeout(toastTimer);
    toastEl.className = 'toast';
    toastEl.textContent = '';
  }

  /* ---------------- navigation ---------------- */
  var current = 'home';
  var study = { active: false, queue: [], index: 0, flipped: false, good: 0, again: 0, tag: 'all', mode: 'all', total: 0, locked: false };
  var paper = { active: false, phase: 'setup', filter: 'all', scope: 'partial', count: 20, order: 'priority', items: [], grades: {} };
  var video = {
    active: false,
    view: 'list',
    currentId: '',
    showJa: true,
    activeCueIdx: -1,
    repeatCueIdx: -1,
    playbackRate: 1,
    channelAllId: '',
    searchResults: [],
    showHistory: false,
    translateGen: 0,
    autoScrollPaused: false,
    programmaticScrollUntil: 0,
    lastUserScrollAt: 0,
    saveSubject: '英語',
    ytController: null
  };
  var music = {
    active: false,
    view: 'list',
    currentId: '',
    showJa: true,
    activeCueIdx: -1,
    repeatCueIdx: -1,
    playbackRate: 1,
    searchResults: [],
    translateGen: 0,
    autoScrollPaused: false,
    programmaticScrollUntil: 0,
    lastUserScrollAt: 0,
    saveSubject: '英語',
    ytController: null
  };
  var chSearchList = [];
  var handlingPopState = false;

  function syncMediaPlayerLayout() {
    var inVideoPlayer = current === 'study' && video.active && video.view === 'player';
    var inMusicPlayer = current === 'study' && music.active && music.view === 'player';
    document.body.classList.toggle('is-media-player', inVideoPlayer || inMusicPlayer);
    if (videoSession) videoSession.classList.toggle('is-player-open', inVideoPlayer);
    var videoTabs = $('#videoTabs');
    if (videoTabs) {
      videoTabs.hidden = inVideoPlayer;
      $('#videoHomeTab').classList.toggle('is-active', video.view !== 'shorts');
      openShortsBtn.classList.toggle('is-active', video.view === 'shorts');
    }
    if (musicSession) musicSession.classList.toggle('is-player-open', inMusicPlayer);
    if (!inVideoPlayer && videoJumpCurrentBtn) videoJumpCurrentBtn.hidden = true;
    if (!inMusicPlayer && musicJumpCurrentBtn) musicJumpCurrentBtn.hidden = true;
    if (!inVideoPlayer && !inMusicPlayer && quickWordBar) quickWordBar.hidden = true;
  }

  function hasAI() {
    return API.hasAIConfig(cfg());
  }

  function pushBackMarker() {
    if (handlingPopState) return;
    try {
      if (window.history && window.history.pushState) {
        window.history.pushState({ vfBack: true }, '');
      }
    } catch (e) { /* noop */ }
  }

  function handleAppBack() {
    if (wordLookupSheet && isOpen(wordLookupSheet)) {
      closeSheet(wordLookupSheet);
      return true;
    }
    var openSh = document.querySelector('.sheet.is-open');
    if (openSh) {
      closeSheet(openSh);
      return true;
    }
    if (quickWordBar && !quickWordBar.hidden) {
      closeQuickWordBar();
      return true;
    }
    if (study.active) {
      endStudy(false, 'study');
      return true;
    }
    if (paper.active) {
      if (paper.phase !== 'setup') openPaperMode(paper.filter);
      else closePaperMode();
      return true;
    }
    if (video.active) {
      if (video.view !== 'list') showVideoList();
      else closeVideoMode();
      return true;
    }
    if (music.active) {
      if (music.view === 'player') showMusicList();
      else closeMusicMode();
      return true;
    }
    if (current !== 'home') {
      go('home');
      return true;
    }
    return false;
  }

  window.__vocabFlowHandleBack = handleAppBack;
  window.addEventListener('popstate', function () {
    handlingPopState = true;
    try { handleAppBack(); } finally { handlingPopState = false; }
  });

  function isReverse() {
    return cfg().studyDirection === 'reverse';
  }

  function syncPaperDirLock() {
    if (!paperDirBtn) return;
    var locked = !!(paper.active && paper.phase === 'solve');
    paperDirBtn.disabled = locked;
    paperDirBtn.title = locked ? '解答中は表裏を切り替えられません' : '表裏を切り替え';
  }

  function syncDirectionUI() {
    var dir = isReverse() ? 'reverse' : 'normal';
    var shortLabel = isReverse() ? '裏→表' : '表→裏';
    if (dirToggle) {
      $$('[data-dir]', dirToggle).forEach(function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-dir') === dir);
      });
    }
    if (studyDirBtn) studyDirBtn.textContent = shortLabel;
    if (paperDirBtn) paperDirBtn.textContent = shortLabel;
    syncPaperDirLock();
  }

  function setStudyDirection(dir) {
    if (paper.active && paper.phase === 'solve') {
      toast('解答中は表裏を切り替えられません', null, 1800);
      return;
    }
    var next = dir === 'reverse' ? 'reverse' : 'normal';
    Store.setSettings({ studyDirection: next });
    syncDirectionUI();
    if (study.active && study.queue[study.index]) {
      paintCard(study.queue[study.index]);
      studyHint.textContent = studyHintText();
      if (study.quiz && !study.locked) renderStudyCard();
    }
    if (paper.active && paper.phase === 'grade') {
      renderPaperList();
    }
  }

  function go(name) {
    var navOrder = { home: 0, editor: 1, study: 2 };
    document.body.setAttribute('data-nav-dir', (navOrder[name] || 0) >= (navOrder[current] || 0) ? 'fwd' : 'back');
    current = name;
    if (name !== 'study' && video.view === 'shorts') showVideoList(); // 裏で再生し続けない
    if (name !== 'study') Dopa.clear();
    $$('.screen').forEach(function (s) {
      s.classList.toggle('is-active', s.id === 'screen-' + name);
    });
    $$('.nav-btn').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-nav') === name);
    });
    backBtn.hidden = name !== 'editor';
    document.body.classList.toggle('is-studying', name === 'study' && (study.active || paper.active || video.active || music.active));
    if (name !== 'home') pushBackMarker();
    if (name === 'home') renderHome();
    if (name === 'study') {
      syncDirectionUI();
      if (studyHub) studyHub.hidden = study.active || paper.active || video.active || music.active;
      if (studySession) studySession.hidden = !study.active;
      if (paperSession) paperSession.hidden = !paper.active;
      if (videoSession) videoSession.hidden = !video.active;
      if (musicSession) musicSession.hidden = !music.active;
      if (!study.active && !paper.active && !video.active && !music.active) renderStudyHub();
    }
    if (name === 'editor') {
      renderEditorPanel();
      setTimeout(function () {
        try { editorInput.focus({ preventScroll: true }); } catch (e) { editorInput.focus(); }
      }, 180);
    }
    syncMediaPlayerLayout();
    window.scrollTo(0, 0);
  }

  /* ---------------- sheets ---------------- */
  function openSheet(el) {
    closeAllSheets();
    clearToast();
    el.classList.add('is-open');
    el.setAttribute('aria-hidden', 'false');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    document.body.classList.add('is-locked');
    pushBackMarker();
  }
  function closeSheet(el) {
    el.classList.remove('is-open');
    el.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.sheet.is-open')) document.body.classList.remove('is-locked');
  }
  function closeAllSheets() {
    $$('.sheet').forEach(function (s) {
      s.classList.remove('is-open');
      s.setAttribute('aria-hidden', 'true');
    });
    document.body.classList.remove('is-locked');
  }
  function isOpen(el) { return el.classList.contains('is-open'); }

  /* ---------------- home ---------------- */
  function renderHome() {
    var stats = Core.computeStats(cards(), Store.state.history);
    var available = Core.buildQueue(cards(), { mode: 'all', limit: Math.max(cards().length, 1) }).length;
    var primary = stats.due > 0 ? stats.due : stats.fresh;

    dueCount.textContent = primary;
    newCount.textContent = stats.fresh;
    allCount.textContent = available;
    statTotal.textContent = stats.total;
    statKnown.textContent = stats.known;
    statToday.textContent = stats.todayStudied;
    statStreak.textContent = stats.streak;

    if (stats.streak > 0) {
      heroStreak.hidden = false;
      heroStreak.querySelector('b').textContent = stats.streak;
    } else {
      heroStreak.hidden = true;
    }

    heroKicker.textContent = todayLabel();

    if (!stats.total) {
      heroTitle.textContent = 'はじめよう';
    } else if (stats.due > 0) {
      heroTitle.textContent = '今日の復習';
    } else if (stats.fresh > 0) {
      heroTitle.textContent = '新しい単語';
    } else {
      heroTitle.textContent = '今日の分は完了';
    }

    var label = $('#startReview span');
    if (label) {
      label.textContent = stats.total === 0 ? 'はじめる'
        : stats.due > 0 ? '復習をはじめる'
          : stats.fresh > 0 ? '新しい単語をはじめる'
            : 'カードを追加する';
    }

    emptyCta.hidden = stats.total > 0;
    recentBlock.hidden = stats.total === 0;
    if (stats.total > 0) {
      var recent = cards().slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }).slice(0, 4);
      recentCount.textContent = '全' + stats.total + '枚';
      recentList.innerHTML = recent.map(function (c) {
        return '<li><button class="mini-item" data-id="' + esc(c.id) + '">' +
          '<span class="mini-main"><span class="mini-term">' + esc(c.term) + '</span>' +
          '<span class="mini-meaning">' + esc(c.meaning || '意味なし') + '</span></span>' +
          tagsHtml((c.tags || []).slice(0, 2)) + '</button></li>';
      }).join('');
    } else {
      recentList.innerHTML = '';
    }

    var counts = Core.tagCounts(cards(), Date.now());
    var subSummary = Core.subjectSummary(cards(), Date.now());
    var chipHtml = '<button class="chip" data-tag="all"><span>すべて</span><b>' + available + '</b></button>';
    subSummary.list.forEach(function (s) {
      chipHtml += '<button class="chip chip-subject' + (s.ready === 0 ? ' is-empty' : '') + '" data-tag="' + esc(s.filterTag) + '">' +
        '<span>' + esc(s.subject) + '</span><b>' + s.ready + '</b></button>';
    });
    (stats.tags.length ? stats.tags : []).forEach(function (tag) {
      var n = counts[tag] || 0;
      chipHtml += '<button class="chip' + (n === 0 ? ' is-empty' : '') + '" data-tag="' + esc(tag) + '">' +
        '<span>#' + esc(tag) + '</span><b>' + n + '</b></button>';
    });
    if (!stats.tags.length && !subSummary.list.length) {
      chipHtml += '<button class="chip chip-add" data-add-tag="1">＋ タグは自動で付きます</button>';
    }
    tagChips.innerHTML = chipHtml;

    if (subjectList) {
      subjectList.innerHTML = subSummary.list.map(function (s) {
        return '<option value="' + esc(s.subject) + '"></option>';
      }).join('');
    }
    if (genreList) {
      genreList.innerHTML = stats.tags.map(function (tag) {
        return '<option value="' + esc(tag) + '"></option>';
      }).join('');
    }
  }

  function startReviewSession() {
    var stats = Core.computeStats(cards(), Store.state.history);
    if (!stats.total) { toast('まずカードを追加しましょう'); go('editor'); return; }
    if (stats.due === 0 && stats.fresh === 0) {
      toast('新しいカードを追加しましょう', 'good');
      go('editor');
      return;
    }
    var mode = stats.due > 0 ? 'review' : 'new';
    startStudy({ mode: mode, tag: 'all' });
  }

  /* ---------------- editor ---------------- */
  var parsed = { items: [], skipped: [] };
  var parseTimer = null;
  var activity = []; // 登録直後の補完状況

  function scheduleParse() {
    clearTimeout(parseTimer);
    parseTimer = setTimeout(parseNow, 130);
  }

  function parseNow() {
    parsed = Core.parseText(editorInput.value, { autoCategorize: !!cfg().autoCategorize });
    renderEditorPanel();
  }

  function editorExtraTags() {
    return Core.parseTagInput(editorGenre ? editorGenre.value : '');
  }

  function editorResolvedSubject(items) {
    var manual = editorSubject ? editorSubject.value.trim() : '';
    if (manual) return { subject: manual, source: 'manual' };
    if (cfg().autoCategorize) {
      var guessed = Core.guessSubject(items);
      return { subject: guessed, source: guessed ? 'auto' : 'none' };
    }
    return { subject: '', source: 'off' };
  }

  function mergedParsedItems() {
    var extra = editorExtraTags();
    var subInfo = editorResolvedSubject(parsed.items);
    return parsed.items.map(function (it) {
      var tags = extra.length ? Core.unique((it.tags || []).concat(extra)) : (it.tags || []);
      return Object.assign({}, it, { subject: subInfo.subject, tags: tags });
    });
  }

  function renderEditorPanel() {
    var text = editorInput.value.trim();
    var items = mergedParsedItems();
    var pending = items.filter(function (it) { return !Store.termExists(it.term) || Store.hasNewChoices(it); });

    if (text) {
      var registered = items.length - pending.length;
      var countText = items.length + '枚';
      if (registered > 0) countText += '（登録済み ' + registered + '）';
      if (parsed.skipped.length > 0) countText += '（スキップ ' + parsed.skipped.length + '行）';
      parseCount.textContent = countText;
      addBtn.disabled = pending.length === 0;
    } else if (activity.length) {
      parseCount.textContent = activity.length + '枚を追加済み';
      addBtn.disabled = true;
    } else {
      parseCount.textContent = '0枚';
      addBtn.disabled = true;
    }

    if (text) renderPreview(items, pending);
    else if (activity.length) renderActivity();
    else renderIdlePreview();
  }

  function renderPreview(items, pending) {
    var skippedHtml = '';
    if (parsed.skipped.length > 0) {
      var samples = parsed.skipped.slice(0, 5).map(function (s) {
        return '<li>' + esc(s.length > 60 ? s.slice(0, 60) + '…' : s) + '</li>';
      }).join('');
      skippedHtml = '<div class="preview-skipped">' +
        '<b>' + parsed.skipped.length + '行をスキップしました</b>' +
        '<span>「問題 -> 答え」のように区切り記号（-> / ： / 空白）を入れるとカードになります。</span>' +
        '<ul>' + samples + '</ul>' +
        '</div>';
    }

    if (!items.length) {
      preview.innerHTML = skippedHtml + '<div class="preview-empty">解析できる行がありません。例: <code>available 空いている #接客</code> / <code>オームの法則 -> V = RI #物理</code></div>';
      return;
    }

    var subInfo = editorResolvedSubject(items);
    var subNote = subInfo.source === 'manual' ? '（手動）'
      : subInfo.source === 'auto' ? '（自動判定）'
        : subInfo.source === 'off' ? '（自動OFF）' : '';
    var subBadge = '<span class="tag is-subject">教科: ' + esc(subInfo.subject || '未分類') + subNote + '</span>';

    var genreCounts = {};
    var genreOrder = [];
    items.forEach(function (it) {
      var g = (it.tags && it.tags.length) ? it.tags[0] : '単元なし';
      if (!genreCounts[g]) { genreCounts[g] = 0; genreOrder.push(g); }
      genreCounts[g]++;
    });
    var genreBarHtml = '<div class="preview-genres">' + subBadge + genreOrder.map(function (g) {
      var label = g === '単元なし' ? '単元なし' : '#' + g;
      return '<span class="tag">' + esc(label) + ' ' + genreCounts[g] + '</span>';
    }).join('') + '</div>';

    var pendingSet = {};
    pending.forEach(function (it) { pendingSet[it.term.toLowerCase()] = true; });

    preview.innerHTML = genreBarHtml + skippedHtml + items.slice(0, 40).map(function (it) {
      var exists = !pendingSet[it.term.toLowerCase()];
      var isEn = Core.isEnglishTerm(it.term);
      var cls = 'is-ready';
      var note = '';
      if (exists) {
        cls = 'is-ready';
        note = '登録済み（スキップ）';
      } else if (Store.hasNewChoices(it)) {
        note = 'クイズの選択肢を追加';
      } else if (!it.meaning) {
        if (isEn) {
          cls = hasAI() && cfg().autoEnrich ? 'is-ai' : 'is-error';
          note = hasAI() && cfg().autoEnrich
            ? 'AIが意味・例文・タグを補完します'
            : (hasAI() ? '意味が空です（設定の自動補完がOFF）' : '意味が空です（設定でAIキーを登録すると自動補完）');
        } else {
          cls = 'is-error';
          note = '意味が空です';
        }
      }
      return '<div class="preview-item ' + cls + '">' +
        '<span class="dot"></span>' +
        '<div class="preview-body">' +
        '<div class="preview-term">' + esc(it.term) + tagsHtml(it.tags) + '</div>' +
        (it.meaning ? '<div class="preview-meaning">' + esc(it.meaning) + '</div>' : '') +
        (note ? '<div class="preview-note">' + esc(note) + '</div>' : '') +
        '</div></div>';
    }).join('') + (items.length > 40 ? '<div class="preview-empty">…ほか' + (items.length - 40) + '枚（登録時は全' + items.length + '枚がすべて追加されます）</div>' : '');
  }

  function renderIdlePreview() {
    preview.innerHTML = '<div class="preview-empty">' +
      '1行ごとにカードになります。<br>' +
      '例: <b>accommodate -&gt; 収容する #接客</b><br>' +
      '例: <b>available 空いている、対応できる</b><br>' +
      '例: <b>gratitude</b>（英単語だけならAIが補完）' +
      '</div>';
  }

  function renderActivity() {
    if (!activity.length) { renderIdlePreview(); return; }
    var labels = { busy: '処理中…', ready: '', ai: 'AI補完中…', error: '要確認' };
    preview.innerHTML = activity.map(function (a) {
      var note = a.note || labels[a.status] || '';
      return '<div class="preview-item is-' + esc(a.status) + '">' +
        '<span class="dot"></span>' +
        '<div class="preview-body">' +
        '<div class="preview-term">' + esc(a.term) + tagsHtml(a.tags) + '</div>' +
        (a.meaning ? '<div class="preview-meaning">' + esc(a.meaning) + '</div>' : '') +
        (note ? '<div class="preview-note">' + esc(note) + '</div>' : '') +
        '</div></div>';
    }).join('');
  }

  function setActivity(card, status, note) {
    var a = null;
    for (var i = 0; i < activity.length; i++) {
      if (activity[i].id === card.id) { a = activity[i]; break; }
    }
    if (!a) return;
    a.status = status;
    if (note !== undefined) a.note = note;
    a.meaning = card.meaning;
    a.tags = (card.tags || []).slice();
    if (!editorInput.value.trim()) renderActivity();
  }

  function addFromEditor() {
    var result = Core.parseText(editorInput.value, { autoCategorize: !!cfg().autoCategorize });
    var extra = editorExtraTags();
    var subInfo = editorResolvedSubject(result.items);
    var items = result.items.map(function (it) {
      var tags = extra.length ? Core.unique((it.tags || []).concat(extra)) : (it.tags || []);
      return Object.assign({}, it, { subject: subInfo.subject, tags: tags });
    });
    if (!items.length) { toast('解析できる行がありません', 'error'); return; }

    var fresh = items.filter(function (it) { return !Store.termExists(it.term); });
    var skipped = items.length - fresh.length;
    var updated = Store.mergeChoices(items);
    if (!fresh.length) {
      if (!updated) { toast('すべて登録済みです'); return; }
      editorInput.value = '';
      parsed = { items: [], skipped: [] };
      renderEditorPanel();
      toast(updated + '枚にクイズの選択肢を追加しました', 'good');
      return;
    }

    var added = Store.addCards(fresh.map(function (it) {
      return { term: it.term, meaning: it.meaning, subject: it.subject, tags: it.tags, choices: it.choices, source: 'editor' };
    }));
    if (!added.length) { toast('追加できませんでした', 'error'); return; }

    editorInput.value = '';
    parsed = { items: [], skipped: [] };
    activity = added.map(function (c) {
      var needsWork = !c.meaning || Core.isEnglishTerm(c.term);
      return {
        id: c.id,
        term: c.term,
        meaning: c.meaning,
        tags: (c.tags || []).slice(),
        status: needsWork ? 'busy' : 'ready',
        note: needsWork ? '情報を取得中…' : ''
      };
    });
    renderEditorPanel();
    renderHome();

    var err = Store.getLastError();
    if (err) toast('保存に失敗しました（空き容量を確認してください）', 'error', 4000);
    else toast(added.length + '枚を追加しました' + (skipped ? '（' + skipped + '枚は登録済み）' : ''), 'good');

    enrichCards(added, { overwriteExample: true, track: true });
  }

  function handleTextFile() {
    var file = textFileInput && textFileInput.files && textFileInput.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '').replace(/^\ufeff/, '').trim();
      if (!text) {
        toast('ファイルが空でした', 'error');
        textFileInput.value = '';
        return;
      }
      appendToEditor(text);
      parseNow();
      toast('「' + file.name + '」を読み込みました（' + parsed.items.length + '枚）', 'good');
      textFileInput.value = '';
    };
    reader.onerror = function () {
      toast('テキストファイルを読み込めませんでした', 'error');
      textFileInput.value = '';
    };
    reader.readAsText(file, 'utf-8');
  }

  /**
   * 追加直後のカードを補完する。
   * 1) Free Dictionary（無料・キー不要）で発音/音声/例文
   * 2) Gemini で意味/現場例文/和訳/タグ（キーがある場合）
   */
  function enrichCards(targets, opts) {
    opts = opts || {};
    var track = opts.track !== false;
    var useAI = !!(hasAI() && cfg().autoEnrich);
    var failures = 0;

    function mark(card, status, note) {
      if (!track) return;
      setActivity(card, status, note);
    }

    function dictOne(card) {
      if (!API.isSingleWord(card.term)) return Promise.resolve();
      mark(card, 'busy', '辞書を確認中…');
      return API.lookupDictionary(card.term).then(function (d) {
        if (d) {
          var patch = {};
          if (!card.reading && d.reading) patch.reading = d.reading;
          if (!card.audioUrl && d.audioUrl) patch.audioUrl = d.audioUrl;
          if (!card.pos && d.pos) patch.pos = posJa(d.pos);
          if (!card.example && d.example) patch.example = d.example;
          if (!card.definition && d.definition) patch.definition = d.definition;
          if (Object.keys(patch).length) {
            Store.updateCard(card.id, patch);
            refreshCurrentCard(card);
          }
        }
        mark(card, card.meaning ? 'ready' : 'ai', card.meaning ? '' : (useAI ? 'AIで意味を生成します' : '意味が空です'));
      }).catch(function () {
        failures++;
        mark(card, 'error', '辞書に接続できませんでした');
      });
    }

    var dictTargets = targets.filter(function (c) { return API.isSingleWord(c.term); });
    var ranEnrich = dictTargets.length > 0;

    targets.forEach(function (c) {
      if (c.meaning && !Core.isEnglishTerm(c.term)) {
        mark(c, 'ready', '');
      }
    });

    return pool(dictTargets, 4, dictOne).then(function () {
      if (!useAI) {
        if (track) {
          targets.forEach(function (c) {
            if (!c.meaning) {
              mark(c, 'error', hasAI()
                ? '意味が空です（設定の自動補完がOFF）'
                : '意味が空です（設定でAIを登録）');
            } else mark(c, 'ready', '');
          });
        }
        return;
      }

      var need = targets.filter(function (c) {
        if (!c.meaning) return true;
        if (!Core.isEnglishTerm(c.term)) return false;
        return !c.example || !c.exampleJa || !(c.tags && c.tags.length);
      });
      if (need.length) ranEnrich = true;
      var cursor = 0;

      function nextChunk() {
        if (cursor >= need.length) return Promise.resolve();
        var chunk = need.slice(cursor, cursor + 12);
        cursor += 12;
        chunk.forEach(function (c) { mark(c, 'busy', 'AIが例文を生成中…'); });

        return API.enrichCards(cfg(), chunk.map(function (c) {
          return { term: c.term, meaning: c.meaning, tags: c.tags };
        })).then(function (results) {
          var by = {};
          (results || []).forEach(function (r) {
            if (r && typeof r.index === 'number') by[r.index] = r;
          });
          chunk.forEach(function (c, idx) {
            var r = by[idx];
            if (!r) {
              failures++;
              mark(c, 'error', 'AIの応答に含まれませんでした');
              return;
            }
            var patch = {};
            if (!c.meaning && r.meaning) patch.meaning = r.meaning;
            if (!c.reading && r.reading) patch.reading = r.reading;
            if (!c.pos && r.pos) patch.pos = r.pos;
            if (r.example && (opts.overwriteExample || !c.example)) patch.example = r.example;
            if (r.exampleJa && (opts.overwriteExample || !c.exampleJa)) patch.exampleJa = r.exampleJa;
            if (cfg().autoCategorize && Array.isArray(r.tags) && r.tags.length) patch.tags = Core.unique((c.tags || []).concat(r.tags));
            if (Object.keys(patch).length) Store.updateCard(c.id, patch);
            var ok = !!c.meaning;
            if (!ok) failures++;
            mark(c, ok ? 'ready' : 'error', ok ? '' : '意味を取得できませんでした');
          });
        }).catch(function (err) {
          failures += chunk.length;
          chunk.forEach(function (c) { mark(c, 'error', 'AI: ' + err.message); });
        }).then(nextChunk);
      }

      return nextChunk();
    }).then(function () {
      renderHome();
      if (track && ranEnrich) {
        if (failures) toast('一部のカードを補完できませんでした。デッキから編集できます。', 'error', 4000);
        else toast('カードの補完が完了しました', 'good', 1800);
      }
      if (isOpen(settingsSheet)) updateStorageInfo();
    }).catch(function (err) {
      if (track) toast('補完に失敗: ' + err.message, 'error', 4000);
    });
  }

  function appendToEditor(text) {
    var cur = editorInput.value.trim();
    editorInput.value = (cur ? cur + '\n' : '') + text;
  }

  /* ---------------- 学習中の遅延補完（無料辞書のみ） ---------------- */
  var lazyTried = {};
  var lazyQueue = [];
  var lazyRunning = false;

  function ensureCardDetails(card) {
    if (!card || card.reading || card.example) return;
    if (!API.isSingleWord(card.term)) return;
    if (lazyTried[card.id]) return;
    lazyTried[card.id] = true;
    lazyQueue.push(card);
    runLazyQueue();
  }

  function runLazyQueue() {
    if (lazyRunning) return;
    var card = lazyQueue.shift();
    if (!card) return;
    lazyRunning = true;
    API.lookupDictionary(card.term).then(function (d) {
      if (!d) return;
      var patch = {};
      if (!card.reading && d.reading) patch.reading = d.reading;
      if (!card.audioUrl && d.audioUrl) patch.audioUrl = d.audioUrl;
      if (!card.pos && d.pos) patch.pos = posJa(d.pos);
      if (!card.example && d.example) patch.example = d.example;
      if (!card.definition && d.definition) patch.definition = d.definition;
      if (Object.keys(patch).length) {
        Store.updateCard(card.id, patch);
        refreshCurrentCard(card);
      }
    }).catch(function () { /* オフラインでも学習は続行 */ })
      .then(function () {
        lazyRunning = false;
        setTimeout(runLazyQueue, 180);
      });
  }

  /* ---------------- study ---------------- */
  function studyTagLabel(tag) {
    return Core.parseFilter(tag).label;
  }

  function validSavedSession(tag) {
    var saved = Store.getSession(tag);
    if (!saved || !Array.isArray(saved.queueIds)) return null;
    var queue = saved.queueIds.map(Store.findCard).filter(Boolean);
    var idx = Number(saved.index) || 0;
    if (!queue.length || idx >= queue.length) {
      Store.clearSession(tag);
      return null;
    }
    return { saved: saved, queue: queue, index: idx };
  }

  function persistStudyProgress() {
    if (!study.active || !study.queue.length || study.index >= study.queue.length) return;
    Store.saveSession(study.tag, {
      queueIds: study.queue.map(function (c) { return c.id; }),
      index: study.index,
      good: study.good,
      again: study.again,
      tag: study.tag,
      mode: study.mode
    });
  }

  function renderStudyHub() {
    if (!studyHub || !studyFolderList || !studyResumeBox) return;
    var allCards = cards();
    if (!allCards.length) {
      studyResumeBox.innerHTML = '';
      studyFolderList.innerHTML = '<div class="empty-cta" style="margin-top:0">' +
        '<h2>まだ単語がありません</h2>' +
        '<p>「追加」から単語や一問一答を登録すると、ジャンルごとのフォルダにまとまります。</p>' +
        '<button type="button" class="btn btn-primary" data-go-editor>単語を追加する</button>' +
        '</div>';
      return;
    }

    var sessions = Store.getAllSessions();
    var latestSession = null;
    Object.keys(sessions).forEach(function (k) {
      var v = validSavedSession(k);
      if (!v) return;
      if (!latestSession || (v.saved.updatedAt || 0) > (latestSession.saved.updatedAt || 0)) {
        latestSession = { key: k, saved: v.saved, queue: v.queue, index: v.index };
      }
    });

    if (latestSession) {
      studyResumeBox.innerHTML = '<div class="study-resume">' +
        '<div class="study-resume-info">' +
        '<span class="study-resume-kicker">途中の学習</span>' +
        '<b class="study-resume-title">' + esc(studyTagLabel(latestSession.key)) + '</b>' +
        '<span class="study-resume-meta">' + (latestSession.index + 1) + ' / ' + latestSession.queue.length + ' 枚目から再開できます</span>' +
        '</div>' +
        '<div class="study-resume-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-resume-tag="' + esc(latestSession.key) + '">つづきから</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-clear-session="' + esc(latestSession.key) + '">最初から</button>' +
        '</div></div>';
    } else {
      studyResumeBox.innerHTML = '';
    }

    var now = Date.now();
    var subjectGroups = Core.groupCardsBySubject(allCards, { now: now, filter: 'all' });
    var starredCards = allCards.filter(function (c) { return !!c.starred; });
    var html = '';

    function folderRowHtml(opts) {
      var paused = validSavedSession(opts.tag);
      var badge = paused
        ? '<span class="study-folder-badge is-paused">途中 ' + (paused.index + 1) + '/' + paused.queue.length + '</span>'
        : '<span class="study-folder-badge">' + opts.ready + '枚</span>';
      return '<button type="button" class="' + (opts.cls || 'study-folder') + '" data-folder-tag="' + esc(opts.tag) + '">' +
        '<span class="study-folder-icon' + (opts.isStar ? ' is-star' : '') + '">' +
        '<svg><use href="#' + (opts.isStar ? 'i-star' : 'i-folder') + '"/></svg>' +
        '</span>' +
        '<span class="study-folder-main">' +
        '<span class="study-folder-title">' + esc(opts.title) + '</span>' +
        '<span class="study-folder-meta">' + esc(opts.meta) + '</span>' +
        '</span>' +
        badge +
        '</button>';
    }

    if (starredCards.length) {
      var starReady = starredCards.filter(function (c) { return Core.isDue(c, now) || c.status === 'new'; }).length;
      html += folderRowHtml({
        tag: '__starred__',
        title: '★ スター付き',
        meta: '全' + starredCards.length + '枚 · 学習待ち ' + starReady,
        ready: starReady,
        isStar: true
      });
    }

    subjectGroups.forEach(function (s) {
      var pausedSub = validSavedSession(s.filterTag);
      var subMeta = '全' + s.total + '枚 · 習得 ' + s.known + ' · 学習待ち ' + s.ready + (s.starred ? ' · ★' + s.starred : '');
      var subBadge = pausedSub
        ? '<span class="study-folder-badge is-paused">途中 ' + (pausedSub.index + 1) + '/' + pausedSub.queue.length + '</span>'
        : '';
      var renameBtn = '<button type="button" class="deck-group-btn" data-rename-subject="' + esc(s.subjectKey) + '" data-subject-label="' + esc(s.rawSubject) + '">名前変更</button>';
      var studyBtn = '<button type="button" class="deck-group-btn is-primary" data-folder-tag="' + esc(s.filterTag) + '">学習</button>';

      var unitsHtml = '';
      var showUnits = s.units.length > 1 || (s.units.length === 1 && !s.units[0].isUncategorized);
      if (showUnits) {
        unitsHtml = '<div class="subject-folder-units">' + s.units.map(function (u) {
          var pausedU = validSavedSession(u.filterTag);
          var uMeta = '全' + u.total + '枚 · 習得 ' + u.known + ' · 学習待ち ' + u.ready + (u.starred ? ' · ★' + u.starred : '');
          var uBadge = pausedU
            ? '<span class="study-folder-badge is-paused">途中 ' + (pausedU.index + 1) + '/' + pausedU.queue.length + '</span>'
            : '<span class="study-folder-badge">' + u.ready + '枚</span>';
          return '<button type="button" class="unit-folder" data-folder-tag="' + esc(u.filterTag) + '">' +
            '<span class="unit-folder-main">' +
            '<span class="unit-folder-title">' + esc(u.isUncategorized ? u.tag : '#' + u.tag) + '</span>' +
            '<span class="unit-folder-meta">' + esc(uMeta) + '</span>' +
            '</span>' +
            uBadge +
            '</button>';
        }).join('') + '</div>';
      }

      html += '<details class="subject-folder" open>' +
        '<summary class="subject-folder-head">' +
        '<span class="study-folder-icon"><svg><use href="#i-folder"/></svg></span>' +
        '<span class="study-folder-main">' +
        '<span class="study-folder-title">' + esc(s.subject) + '</span>' +
        '<span class="study-folder-meta">' + esc(subMeta) + '</span>' +
        '</span>' +
        subBadge +
        '<span class="subject-folder-actions">' + renameBtn + studyBtn + '</span>' +
        '</summary>' +
        unitsHtml +
        '</details>';
    });

    var allReady = Core.buildQueue(allCards, { mode: 'all', limit: Math.max(allCards.length, 1), now: now }).length;
    var allKnown = allCards.filter(function (c) { return c.status === 'known'; }).length;
    html += folderRowHtml({
      tag: 'all',
      title: 'すべてのカード',
      meta: '全' + allCards.length + '枚 · 習得 ' + allKnown + ' · 学習待ち ' + allReady,
      ready: allReady,
      isStar: false
    });

    studyFolderList.innerHTML = html;
  }

  function startStudy(opts) {
    var o = opts || {};
    var tag = o.tag || 'all';
    var mode = o.mode || 'all';
    var size = clamp(parseInt(cfg().sessionSize, 10) || 20, 5, 100);

    var resumed = !o.fresh ? validSavedSession(tag) : null;
    var queue, startIndex = 0, good = 0, again = 0, activeMode = mode;

    if (resumed) {
      queue = resumed.queue;
      startIndex = resumed.index;
      good = resumed.saved.good || 0;
      again = resumed.saved.again || 0;
      activeMode = resumed.saved.mode || mode;
    } else {
      if (o.fresh) Store.clearSession(tag);
      queue = Core.buildQueue(cards(), { tag: tag, mode: mode, limit: size, now: Date.now() });
    }

    if (!queue.length) {
      if (!cards().length) {
        toast('カードがまだありません');
        go('editor');
      } else if (mode === 'review') {
        toast('今すぐ復習するカードはありません', 'good');
      } else {
        toast('学習するカードがありません', 'good');
      }
      return;
    }

    cleanupSummary();
    study = {
      active: true, queue: queue, index: startIndex, flipped: false,
      good: good, again: again, tag: tag, mode: activeMode, total: queue.length, locked: false, combo: 0
    };
    paper.active = false;
    if (studyHub) studyHub.hidden = true;
    if (paperSession) paperSession.hidden = true;
    if (studySession) studySession.hidden = false;
    document.body.classList.add('is-studying');
    screenStudy.classList.remove('is-finished');
    studyCard.style.display = '';
    go('study');
    renderStudyCard();
    syncDopaHud();
    if (resumed) {
      toast('前回の続きから再開（' + (startIndex + 1) + '/' + queue.length + '）', 'good', 2000);
    }
  }

  function frontHtml(c) {
    var tags = tagsHtml(c.tags);
    var rev = isReverse();
    var promptText = rev ? (c.meaning || '意味が未登録') : c.term;
    var len = String(promptText || '').length;
    var termCls = 'card-term' + (len >= 28 ? ' is-very-long' : len >= 14 ? ' is-long' : '');
    var showAudio = !rev && (Core.isEnglishTerm(c.term) || !!c.audioUrl);
    var dirTag = rev ? '<span class="tag is-subject">裏→表</span>' : '';
    return '<button type="button" class="card-star' + (c.starred ? ' is-starred' : '') + '" data-star aria-label="スター">' +
      '<svg><use href="#i-star"/></svg></button>' +
      ((tags || dirTag) ? '<div class="card-tags">' + dirTag + tags + '</div>' : '') +
      '<div class="' + termCls + '">' + esc(promptText) + '</div>' +
      (!rev && cfg().showIpa && c.reading ? '<div class="card-ipa">' + esc(ipaText(c.reading)) + '</div>' : '') +
      (!rev && c.pos ? '<div class="card-pos">' + esc(c.pos) + '</div>' : '') +
      (showAudio ? '<button class="card-audio" data-audio aria-label="発音を再生"><svg><use href="#i-sound"/></svg></button>' : '') +
      '<div class="card-foot">' + (c.reps ? c.reps + '回目の学習' : 'はじめてのカード') + '</div>';
  }

  function backHtml(c) {
    var tags = tagsHtml(c.tags);
    var isEn = Core.isEnglishTerm(c.term);
    var rev = isReverse();
    var enDef = String(c.definition || '').trim();
    if (!enDef) {
      // 旧データ（note に「英定義: …」）も表示できるようにフォールバック
      var legacy = /^英定義[:：]\s*([\s\S]*)$/.exec(String(c.note || ''));
      if (legacy) enDef = legacy[1].trim();
    }
    var memo = /^英定義[:：]/.test(String(c.note || '')) ? '' : c.note;

    var answerLabel;
    var answerHtml;
    var backExtra = '';
    if (rev) {
      answerLabel = isEn ? '英語（答え）' : '答え（表）';
      answerHtml = esc(c.term);
      var hasAudio = isEn || !!c.audioUrl;
      if ((cfg().showIpa && c.reading) || c.pos || hasAudio) {
        backExtra = '<div class="back-audio-row">' +
          (hasAudio ? '<button type="button" class="btn btn-ghost btn-sm" data-audio><svg><use href="#i-sound"/></svg>発音を再生</button>' : '') +
          (cfg().showIpa && c.reading ? '<span class="card-ipa">' + esc(ipaText(c.reading)) + '</span>' : '') +
          (c.pos ? '<span class="card-pos">' + esc(c.pos) + '</span>' : '') +
          '</div>';
      }
    } else {
      answerLabel = isEn ? '意味' : '答え';
      if (c.meaning) {
        answerHtml = esc(c.meaning);
      } else if (enDef) {
        answerHtml = '<span class="meaning-en">' + esc(enDef) + '</span>' +
          '<span class="meaning-note">英語定義のみ取得しています。設定でGeminiキーを登録すると和訳が追加されます。</span>';
      } else {
        answerHtml = '<span style="color:var(--muted)">意味が未登録</span>';
      }
    }

    var exampleSection = '';
    if (c.example) {
      exampleSection = '<div class="back-divider"></div>' +
        '<div class="back-label">例文</div>' +
        '<div class="back-example">' + Core.highlight(c.example, c.term) + '</div>' +
        (c.exampleJa ? '<div class="back-example-ja">' + esc(c.exampleJa) + '</div>' : '');
    } else if (isEn) {
      var aiButton = hasAI()
        ? '<button class="btn btn-ghost btn-sm" data-generate>' +
          (c.meaning ? '例文をAIで作る' : '意味と例文をAIで作る') + '</button>'
        : '<div class="hint">設定でGeminiまたはFreeLLMAPIを設定すると、この場で意味と例文を生成できます。</div>';
      exampleSection = '<div class="back-divider"></div>' +
        '<div class="back-label">例文</div>' +
        '<div class="example-empty">' +
        '<p class="muted" style="font-size:13px">例文はまだありません。</p>' +
        aiButton + '</div>';
    }

    var definitionHtml = (c.meaning && enDef)
      ? '<div class="back-divider"></div>' +
        '<div class="back-label">英語定義</div>' +
        '<div class="back-en-def">' + esc(enDef) + '</div>'
      : '';
    var memoHtml = memo
      ? '<div class="back-note"><b>メモ</b>' + esc(memo) + '</div>'
      : '';

    var meta = [];
    if (c.pos) meta.push('<span>' + esc(c.pos) + '</span>');
    if (c.status === 'new') {
      meta.push('<span>はじめての学習</span>');
    } else {
      meta.push('<span>○' + (c.streak || 0) + '回連続</span>');
      meta.push('<span>×' + (c.lapses || 0) + '回</span>');
      meta.push('<span>' + esc(dueText(c)) + '</span>');
    }

    return '<button type="button" class="card-star' + (c.starred ? ' is-starred' : '') + '" data-star aria-label="スター">' +
      '<svg><use href="#i-star"/></svg></button>' +
      (tags ? '<div class="card-tags" style="justify-content:flex-start;padding-right:34px">' + tags + '</div>' : '') +
      '<div class="back-label">' + answerLabel + '</div>' +
      '<div class="back-meaning">' + answerHtml + '</div>' +
      backExtra +
      exampleSection +
      definitionHtml +
      memoHtml +
      '<div class="back-meta">' + meta.join('') + '</div>';
  }

  function paintCard(c) {
    cardFront.innerHTML = frontHtml(c);
    cardBack.innerHTML = backHtml(c);
  }

  /** 遅延取得した発音・定義を、いま表示中のカードに即時反映する */
  function refreshCurrentCard(card) {
    if (!study.active || study.locked) return;
    if (study.queue[study.index] !== card) return;
    paintCard(card);
  }

  function renderStudyCard() {
    if (study.index >= study.queue.length) return renderSummary();

    var c = study.queue[study.index];
    study.flipped = false;
    study.locked = false;
    screenStudy.classList.remove('is-finished');
    cleanupSummary();
    studyCard.style.display = '';
    studyCard.classList.remove('is-flipped', 'is-out-left', 'is-out-right', 'is-in');
    void studyCard.offsetWidth;
    studyCard.classList.add('is-in');

    studyProgress.style.width = (study.index / study.queue.length * 100) + '%';
    studyCounter.textContent = (study.index + 1) + '/' + study.queue.length;
    studyHint.textContent = studyHintText();
    againBtn.disabled = !isDopa();
    goodBtn.disabled = !isDopa();
    flipBtn.textContent = 'めくる';

    paintCard(c);

    if (cfg().autoAudio && !isReverse() && Core.isEnglishTerm(c.term)) {
      playCurrentAudio();
    }
    renderQuiz(c);
    ensureCardDetails(c);
  }

  function generateExample() {
    if (!hasAI()) {
      toast('設定でGeminiまたはFreeLLMAPIを設定してください', 'error', 3500);
      return;
    }
    var c = study.queue[study.index];
    if (!c) return;
    var btn = $('[data-generate]', cardBack);
    if (btn) {
      btn.disabled = true;
      btn.textContent = '生成中…';
    }
    API.enrichCards(cfg(), [{ term: c.term, meaning: c.meaning, tags: c.tags }])
      .then(function (results) {
        var r = results && results[0];
        if (!r || (!r.example && !r.meaning)) throw new Error('生成結果が空でした');
        var patch = {};
        if (!c.meaning && r.meaning) patch.meaning = r.meaning;
        if (r.example) patch.example = r.example;
        if (r.exampleJa) patch.exampleJa = r.exampleJa;
        if (r.reading && !c.reading) patch.reading = r.reading;
        if (r.pos && !c.pos) patch.pos = r.pos;
        if (Array.isArray(r.tags) && r.tags.length) patch.tags = Core.unique((c.tags || []).concat(r.tags));
        Store.updateCard(c.id, patch);
        paintCard(c);
        toast('AIで追加しました', 'good', 1800);
      })
      .catch(function (err) {
        toast(err.message, 'error', 4500);
        if (btn) {
          btn.disabled = false;
          btn.textContent = c.meaning ? '例文をAIで作る' : '意味と例文をAIで作る';
        }
      });
  }

  function playCurrentAudio() {
    var c = study.queue[study.index];
    if (!c) return;
    var btn = $('[data-audio]', studyCard);
    if (btn) btn.classList.add('is-playing');
    var done = function () { if (btn) btn.classList.remove('is-playing'); };
    if (c.audioUrl) API.playAudio(c.audioUrl, c.term).then(done);
    else { API.speak(c.term); setTimeout(done, 900); }
  }

  function flipCard() {
    if (!study.active || study.locked || study.quiz) return;
    study.flipped = !study.flipped;
    studyCard.classList.toggle('is-flipped', study.flipped);
    againBtn.disabled = goodBtn.disabled = !(isDopa() || study.flipped);
    flipBtn.textContent = study.flipped ? '戻す' : 'めくる';
    studyHint.textContent = studyHintText();
    if (study.flipped && cfg().autoAudio && isReverse()) {
      var cur = study.queue[study.index];
      if (cur && Core.isEnglishTerm(cur.term)) playCurrentAudio();
    }
  }

  function grade(g, charged) {
    if (!study.active || study.locked || study.quiz || !(study.flipped || isDopa())) return;
    var c = study.queue[study.index];
    if (!c) return;
    study.locked = true;
    Store.recordGrade(c.id, g);
    if (g === 'good') study.good++; else study.again++;
    study.combo = g === 'good' ? study.combo + 1 : 0;
    var dopa = isDopa();
    if (dopa) {
      if (g === 'good') {
        var r = Dopa.reward(study.combo, charged, Math.random());
        var before = Number(cfg().dopaPoints) || 0;
        Store.setSettings({ dopaPoints: before + r.points, dopaHits: (Number(cfg().dopaHits) || 0) + 1 });
        syncDopaHud(before);
        Dopa.celebrate(study.combo, r);
      } else {
        Dopa.miss();
      }
      Dopa.shake(studySession, g === 'good');
    }

    studyCard.classList.add(g === 'good' ? 'is-out-right' : 'is-out-left');
    advanceStudy(dopa ? 650 : 280, dopa);
  }

  function cleanupSummary() {
    var el = $('#studySummary');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function renderSummary() {
    stopQuizTimer();
    study.quiz = null;
    studySession.classList.remove('is-quiz');
    Store.clearSession(study.tag);
    cleanupSummary();
    studyCard.style.display = 'none';
    screenStudy.classList.add('is-finished');
    studyProgress.style.width = '100%';
    studyCounter.textContent = study.total + '/' + study.total;

    var total = study.good + study.again;
    var mark = study.again === 0 ? '✓' : '—';
    var title = study.again === 0 ? '全問クリア' : (study.good >= study.again ? 'いい調子' : 'もう一息');
    var sub = studyTagLabel(study.tag);

    var el = document.createElement('div');
    el.className = 'summary';
    el.id = 'studySummary';
    el.innerHTML =
      '<div class="summary-mark">' + mark + '</div>' +
      '<h2>' + title + '</h2>' +
      '<p>' + esc(sub) + ' · ' + total + '枚</p>' +
      '<div class="summary-score">' +
      '<div class="g' + (study.good === 0 ? ' is-zero' : '') + '"><b>' + study.good + '</b><span>○ 言える</span></div>' +
      '<div class="a' + (study.again === 0 ? ' is-zero' : '') + '"><b>' + study.again + '</b><span>× まだ</span></div>' +
      '</div>' +
      (study.again > 0 ? '<p style="margin-bottom:14px">×のカードは数分後・翌日に最優先で出ます。</p>' : '') +
      '<div style="display:flex;gap:8px;width:100%;max-width:320px">' +
      '<button class="btn btn-ghost grow" data-summary="again">続けて学習</button>' +
      '<button class="btn btn-primary grow" data-summary="home">ホームへ</button>' +
      '</div>';

    cardStage.appendChild(el);
    studyHint.textContent = '';
    $$('[data-summary]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        var action = b.getAttribute('data-summary');
        if (action === 'home') endStudy(true, 'home');
        else {
          var prev = { tag: study.tag, mode: 'all', fresh: true };
          endStudy(true, 'study');
          startStudy(prev);
        }
      });
    });
  }

  function endStudy(quiet, dest) {
    // 採点済みのカードは、切り替え前に閉じても次から再開する
    if (study.active && study.locked) {
      study.index++;
      if (study.index >= study.queue.length) Store.clearSession(study.tag);
    }
    var summary = { good: study.good, again: study.again };
    var savedMid = false;
    var savedPos = study.index + 1;
    var savedTotal = study.queue.length;
    if (study.active && savedTotal && study.index < savedTotal) {
      persistStudyProgress();
      savedMid = true;
    }
    stopQuizTimer();
    study.quiz = null;
    study.active = false;
    study.queue = [];
    document.body.classList.remove('is-studying');
    screenStudy.classList.remove('is-finished');
    cleanupSummary();
    studyCard.style.display = '';
    go(dest || 'home');
    if (!quiet) {
      if (savedMid) toast('進捗を保存しました（' + savedPos + '/' + savedTotal + '）', 'good', 2400);
      else if (summary.good || summary.again) toast('おつかれさま。○' + summary.good + ' / ×' + summary.again, 'good', 2200);
    }
  }

  /* ---------------- paper companion mode ---------------- */
  function populatePaperTargets() {
    if (!paperTarget) return;
    var all = cards();
    var groups = Core.groupCardsBySubject(all, { now: Date.now() });
    var starredCnt = all.filter(function (c) { return !!c.starred; }).length;
    var opts = '<option value="all">すべてのカード（' + all.length + '問）</option>';
    if (starredCnt > 0) {
      opts += '<option value="__starred__">★ スター付き（' + starredCnt + '問）</option>';
    }
    groups.forEach(function (s) {
      opts += '<option value="' + esc(s.filterTag) + '">' + esc(s.subject) + '（' + s.total + '問）</option>';
      var showUnits = s.units.length > 1 || (s.units.length === 1 && !s.units[0].isUncategorized);
      if (showUnits) {
        s.units.forEach(function (u) {
          var uName = u.isUncategorized ? u.tag : '#' + u.tag;
          opts += '<option value="' + esc(u.filterTag) + '">　└ ' + esc(uName) + '（' + u.total + '問）</option>';
        });
      }
    });
    paperTarget.innerHTML = opts;
    paperTarget.value = paper.filter;
    if (paperTarget.value !== paper.filter) {
      paper.filter = 'all';
      paperTarget.value = 'all';
    }
  }

  function updatePaperSetup() {
    if (!paperSetup) return;
    var matched = cards().filter(function (c) { return !c.archived && Core.matchesTag(c, paper.filter); });
    if (paperScopeGroup) {
      $$('[data-paper-scope]', paperScopeGroup).forEach(function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-paper-scope') === paper.scope);
      });
    }
    if (paperCountRow) paperCountRow.hidden = paper.scope === 'all';
    if (paperCount) paperCount.value = paper.count;
    if (paperOrder) paperOrder.value = paper.order;

    var actual = paper.scope === 'all' ? matched.length : Math.min(matched.length, Math.max(1, paper.count));
    if (paperSetupHint) {
      paperSetupHint.textContent = '対象 ' + matched.length + '問中 ' + actual + '問を出題します（紙に答えを書いてまとめて丸付け）';
    }
    if (paperStartBtn) paperStartBtn.disabled = matched.length === 0;
  }

  function openPaperMode(initialFilter) {
    if (!cards().length) {
      toast('カードがまだありません');
      go('editor');
      return;
    }
    study.active = false;
    paper = {
      active: true,
      phase: 'setup',
      filter: initialFilter || 'all',
      scope: 'partial',
      count: clamp(parseInt(cfg().sessionSize, 10) || 20, 5, 100),
      order: 'priority',
      items: [],
      grades: {}
    };
    populatePaperTargets();
    updatePaperSetup();
    if (paperSetup) paperSetup.hidden = false;
    if (paperSheet) paperSheet.hidden = true;
    if (paperSummary) paperSummary.hidden = true;
    syncPaperDirLock();
    go('study');
  }

  function closePaperMode() {
    paper.active = false;
    paper.items = [];
    paper.grades = {};
    syncPaperDirLock();
    go('study');
  }

  function startPaperSheet(customItems) {
    var list = Array.isArray(customItems)
      ? customItems
      : Core.buildPaperSet(cards(), {
        filter: paper.filter,
        scope: paper.scope,
        count: paper.count,
        order: paper.order,
        now: Date.now()
      });
    if (!list.length) {
      toast('出題できるカードがありません', 'error');
      return;
    }
    paper.items = list;
    paper.grades = {};
    paper.phase = 'solve';
    if (paperSetup) paperSetup.hidden = true;
    if (paperSheet) paperSheet.hidden = false;
    if (paperSummary) paperSummary.hidden = true;
    syncPaperDirLock();
    renderPaperList();
  }

  function updatePaperLiveScore() {
    var good = 0, again = 0;
    paper.items.forEach(function (c) {
      if (paper.grades[c.id] === 'again') again++;
      else good++;
    });
    if (paperLiveScore) paperLiveScore.textContent = '○ ' + good + ' / × ' + again;
    if (paperSubmitBtn) paperSubmitBtn.textContent = '結果を記録する（' + paper.items.length + '問）';
  }

  function renderPaperList() {
    if (!paperList) return;
    var rev = isReverse();
    var isGrade = paper.phase === 'grade';
    if (paperSheetInfo) {
      paperSheetInfo.textContent = paper.items.length + '問' + (isGrade ? ' · 丸付け中' : ' · 紙に解いたら下のボタンへ');
    }
    if (paperBulkBtns) paperBulkBtns.hidden = !isGrade;
    if (paperRevealBtn) paperRevealBtn.hidden = isGrade;
    if (paperSubmitRow) paperSubmitRow.hidden = !isGrade;

    paperList.innerHTML = paper.items.map(function (c, i) {
      var promptText = rev ? (c.meaning || '意味が未登録') : c.term;
      var answerText = rev ? c.term : (c.meaning || '意味が未登録');
      var g = paper.grades[c.id] === 'again' ? 'again' : 'good';
      var showAudio = isGrade && (Core.isEnglishTerm(c.term) || !!c.audioUrl);

      var ansHtml = '';
      if (isGrade) {
        ansHtml = '<div class="paper-answer">' +
          '<span class="paper-answer-text">' + esc(answerText) + '</span>' +
          (showAudio ? '<button type="button" class="paper-audio-btn" data-paper-audio="' + esc(c.id) + '" aria-label="発音を再生"><svg><use href="#i-sound"/></svg></button>' : '') +
          '</div>' +
          '<div class="paper-grade-btns">' +
          '<button type="button" class="paper-grade-btn is-good' + (g === 'good' ? ' is-selected' : '') + '" data-paper-grade="good" data-id="' + esc(c.id) + '">○ 正解</button>' +
          '<button type="button" class="paper-grade-btn is-again' + (g === 'again' ? ' is-selected' : '') + '" data-paper-grade="again" data-id="' + esc(c.id) + '">× まだ</button>' +
          '</div>';
      }

      return '<div class="paper-item' + (isGrade ? ' is-' + g : '') + '">' +
        '<div class="paper-item-head">' +
        '<span class="paper-num">' + (i + 1) + '</span>' +
        '<span class="paper-prompt">' + esc(promptText) + '</span>' +
        '<button type="button" class="paper-star-btn' + (c.starred ? ' is-starred' : '') + '" data-paper-star="' + esc(c.id) + '" aria-label="スター">' +
        '<svg><use href="#i-star"/></svg></button>' +
        '</div>' +
        ansHtml +
        '</div>';
    }).join('');

    if (isGrade) updatePaperLiveScore();
  }

  function revealPaperAnswers() {
    paper.phase = 'grade';
    paper.items.forEach(function (c) {
      if (!paper.grades[c.id]) paper.grades[c.id] = 'good';
    });
    syncPaperDirLock();
    renderPaperList();
  }

  function submitPaperGrades() {
    var entries = paper.items.map(function (c) {
      return { id: c.id, grade: paper.grades[c.id] === 'again' ? 'again' : 'good' };
    });
    var missedItems = paper.items.filter(function (c) { return paper.grades[c.id] === 'again'; });
    var res = Store.recordBulkGrades(entries);
    paper.phase = 'done';
    paper._missedItems = missedItems;
    syncPaperDirLock();
    if (paperSheet) paperSheet.hidden = true;
    if (paperSummary) {
      var rate = res.total ? Math.round(res.good / res.total * 100) : 0;
      paperSummary.hidden = false;
      paperSummary.innerHTML =
        '<div class="summary-mark">' + (res.again === 0 ? '✓' : '—') + '</div>' +
        '<h2>' + (res.again === 0 ? '全問正解！' : '記録しました') + '</h2>' +
        '<p>紙併用モード · ' + res.total + '問（正答率 ' + rate + '%）</p>' +
        '<div class="summary-score">' +
        '<div class="g' + (res.good === 0 ? ' is-zero' : '') + '"><b>' + res.good + '</b><span>○ 正解</span></div>' +
        '<div class="a' + (res.again === 0 ? ' is-zero' : '') + '"><b>' + res.again + '</b><span>× まだ</span></div>' +
        '</div>' +
        '<div class="paper-summary-actions">' +
        (missedItems.length ? '<button type="button" class="btn btn-primary btn-block" data-paper-retry-missed>×だけもう一度解く（' + missedItems.length + '問）</button>' : '') +
        '<div class="btn-row">' +
        '<button type="button" class="btn btn-ghost grow" data-paper-setup>設定に戻る</button>' +
        '<button type="button" class="btn btn-ghost grow" data-paper-exit>学習トップへ</button>' +
        '</div></div>';
    }
    renderHome();
    toast('結果を記録しました（○' + res.good + ' / ×' + res.again + '）', 'good', 2600);
  }

  /* ---------------- word lookup sheet (Video & Music) ---------------- */
  var wlMeta = { sentence: '', sentenceJa: '', mediaTitle: '', source: 'media', reading: '', audioUrl: '', pos: '' };

  function renderClickableTokens(text) {
    return Core.tokenizeSentence(text).map(function (tok) {
      if (!tok.clickable) return esc(tok.text);
      var savedCls = Store.termExists(tok.word) ? ' is-saved' : '';
      return '<button type="button" class="tap-word' + savedCls + '" data-tap-word="' + esc(tok.word) + '">' + esc(tok.text) + '</button>';
    }).join('');
  }

  /* ---------------- quick word bar (1-tap word lookup & add) ---------------- */
  var qwState = { term: '', meaning: '', definition: '', reading: '', audioUrl: '', pos: '', sentence: '', sentenceJa: '', mediaTitle: '', source: 'media', gen: 0 };

  function syncQuickWordAddBtn(term) {
    if (!qwQuickAddBtn) return;
    var exists = term && Store.termExists(term);
    qwQuickAddBtn.disabled = !!exists;
    qwQuickAddBtn.textContent = exists ? '✓ 登録済' : '＋登録';
  }

  function closeQuickWordBar() {
    if (quickWordBar) quickWordBar.hidden = true;
  }

  function markSavedWordInDom(term) {
    var lower = String(term || '').trim().toLowerCase();
    if (!lower) return;
    $$('.tap-word').forEach(function (el) {
      if (String(el.getAttribute('data-tap-word') || '').trim().toLowerCase() === lower) {
        el.classList.add('is-saved');
      }
    });
  }

  function openQuickWordBar(opts) {
    if (!quickWordBar) { openWordLookup(opts); return; }
    var o = opts || {};
    var term = String(o.term || '').trim();
    if (!term) return;
    var myGen = ++qwState.gen;
    qwState = {
      term: term,
      meaning: '',
      definition: '',
      reading: '',
      audioUrl: '',
      pos: '',
      sentence: String(o.sentence || '').trim(),
      sentenceJa: String(o.sentenceJa || '').trim(),
      mediaTitle: String(o.mediaTitle || '').trim(),
      source: o.source || 'media',
      gen: myGen
    };
    if (qwTerm) qwTerm.textContent = term;
    if (qwIpa) qwIpa.textContent = '';
    if (qwMeaning) qwMeaning.textContent = '意味を取得中…';
    syncQuickWordAddBtn(term);
    quickWordBar.hidden = false;

    if (API.isSingleWord(term)) {
      API.lookupDictionary(term).then(function (d) {
        if (!d || qwState.gen !== myGen) return;
        qwState.reading = d.reading || '';
        qwState.audioUrl = d.audioUrl || '';
        qwState.pos = d.pos ? posJa(d.pos) : '';
        if (!qwState.definition && d.definition) qwState.definition = d.definition;
        if (qwIpa) qwIpa.textContent = d.reading ? ipaText(d.reading) : '';
        if (!qwState.meaning && d.definition && qwMeaning && qwMeaning.textContent === '意味を取得中…') {
          qwMeaning.textContent = d.definition;
        }
      }).catch(function () { /* noop */ });
    }

    API.translateWordFree(term).then(function (ja) {
      if (!ja || qwState.gen !== myGen) return;
      if (!qwState.meaning) {
        qwState.meaning = ja;
        if (qwMeaning) qwMeaning.textContent = ja;
      }
    }).catch(function () {
      if (qwState.gen === myGen && !qwState.meaning && qwMeaning && qwMeaning.textContent === '意味を取得中…') {
        qwMeaning.textContent = '（意味を入力するには「詳細」を押してください）';
      }
    });

    if (hasAI()) {
      API.explainWordInContext(cfg(), term, qwState.sentence).then(function (res) {
        if (!res || qwState.gen !== myGen) return;
        if (res.meaning) {
          qwState.meaning = res.meaning;
          if (qwMeaning) qwMeaning.textContent = res.meaning;
        }
        if (res.reading && !qwState.reading) {
          qwState.reading = res.reading;
          if (qwIpa) qwIpa.textContent = ipaText(res.reading);
        }
        if (res.pos && !qwState.pos) qwState.pos = res.pos;
      }).catch(function () { /* noop */ });
    }
  }

  /* ---------------- bulk vocab generator sheet ---------------- */
  var bvState = { mediaType: 'video', title: '', cues: [], candidates: [], targetType: 'both', busy: false };

  function collectSubjectSuggestions() {
    var list = [];
    cards().forEach(function (c) {
      var s = String(c.subject || '').trim();
      if (s && list.indexOf(s) === -1) list.push(s);
    });
    ['英語', '洋楽', '動画'].forEach(function (def) {
      if (list.indexOf(def) === -1) list.push(def);
    });
    return list;
  }

  function renderSubjectChips(containerEl, activeSubject) {
    if (!containerEl) return;
    var active = String(activeSubject || '').trim();
    var subs = collectSubjectSuggestions();
    containerEl.innerHTML = subs.map(function (s) {
      return '<button type="button" class="chip' + (s === active ? ' is-active' : '') + '" data-pick-subject="' + esc(s) + '">' + esc(s) + '</button>';
    }).join('');
  }

  function resolveMediaSubjectAndFilter(title, preferredSubject) {
    var cleanTitle = String(title || '').trim();
    var pref = String(preferredSubject || '').trim() || '英語';
    var matchPref = Core.makeSubtagFilter(pref, cleanTitle);
    if (cards().some(function (c) { return Core.matchesTag(c, matchPref); })) return matchPref;
    var anyMatch = cards().find(function (c) {
      return (c.tags || []).indexOf(cleanTitle) !== -1;
    });
    if (anyMatch) return Core.makeSubtagFilter(anyMatch.subject || '', cleanTitle);
    return matchPref;
  }

  function syncBvTargetButtons() {
    if (!bvTargetGroup) return;
    $$('[data-bv-target]', bvTargetGroup).forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-bv-target') === bvState.targetType);
    });
  }

  function renderBulkVocabCandidates() {
    if (!bvCandidateList) return;
    if (!bvState.candidates.length) {
      bvCandidateList.innerHTML = '<div class="deck-empty">追加できる新しい単語が見つかりませんでした（「登録済み除外」を外すか、設定を変えて試してください）。</div>';
      return;
    }
    bvCandidateList.innerHTML = bvState.candidates.map(function (it, idx) {
      var checkedAttr = it._checked !== false ? ' checked' : '';
      return '<label class="bv-candidate-item">' +
        '<input class="bv-sr-input" type="checkbox" data-bv-idx="' + idx + '"' + checkedAttr + '>' +
        '<div class="bv-candidate-main">' +
        '<div class="bv-candidate-top">' +
        '<span class="bv-candidate-term">' + esc(it.term) + '</span>' +
        (it.pos ? '<span class="bv-candidate-pos">' + esc(it.pos) + '</span>' : '') +
        (it.reading ? '<span class="muted" style="font-size:11px">' + esc(ipaText(it.reading)) + '</span>' : '') +
        '</div>' +
        (it.meaning ? '<div class="bv-candidate-meaning">' + esc(it.meaning) + '</div>' : '') +
        (it.example ? '<div class="bv-candidate-ex">' + esc(it.example) + (it.exampleJa ? ' — ' + esc(it.exampleJa) : '') + '</div>' : '') +
        '</div>' +
        '<span class="bv-check-dot" aria-hidden="true"><svg><use href="#i-check"/></svg></span>' +
        '</label>';
    }).join('');
  }

  function openBulkVocabModal(mediaType) {
    var src = mediaType === 'music' ? findSavedSong(music.currentId) : findSavedVideo(video.currentId);
    if (!src) return;
    var cues = mediaType === 'music' ? (src.lines || []) : (src.cues || []);
    if (!cues.length) {
      toast(mediaType === 'music' ? '歌詞がまだ読み込まれていません' : '字幕がまだ読み込まれていません', 'error');
      return;
    }
    bvState.mediaType = mediaType;
    bvState.title = src.title || (mediaType === 'music' ? '音楽' : '動画');
    bvState.cues = cues;
    bvState.candidates = [];
    bvState.targetType = 'both';
    bvState.busy = false;
    syncBvTargetButtons();
    var defSub = (mediaType === 'music' ? music.saveSubject : video.saveSubject) || '英語';
    if (bvSubject) bvSubject.value = defSub;
    renderSubjectChips(bvSubjectChips, defSub);
    if (bvSourceTitle) bvSourceTitle.textContent = (mediaType === 'music' ? '♪ ' : '▶ ') + bvState.title + '（' + cues.length + '行）';
    if (bvDeckName) bvDeckName.value = bvState.title;
    if (bvModeHint) {
      bvModeHint.textContent = hasAI()
        ? 'AI設定が有効です。文脈を踏まえた意味・品詞・発音記号付きで単語帳を作成します。'
        : 'AI未設定のため、無料辞書・自動抽出モードで作成します（設定でAIを繋ぐとさらに高精度になります）。';
    }
    if (bvSetupView) bvSetupView.hidden = false;
    if (bvResultView) bvResultView.hidden = true;
    openSheet(bulkVocabSheet);
  }

  function runBulkVocabGeneration() {
    if (bvState.busy) return;
    var detailInput = document.querySelector('input[name="bvDetail"]:checked');
    var detailLevel = detailInput ? detailInput.value : 'simple';
    var excludeExisting = bvExcludeExisting ? !!bvExcludeExisting.checked : true;
    var excludeTerms = excludeExisting ? cards().map(function (c) { return c.term; }) : [];

    bvState.busy = true;
    if (bvGenerateBtn) {
      bvGenerateBtn.disabled = true;
      bvGenerateBtn.textContent = '単語リストを作成中…';
    }
    if (bvSetupView) bvSetupView.hidden = true;
    if (bvResultView) bvResultView.hidden = false;
    if (bvResultStatus) {
      bvResultStatus.textContent = (detailLevel === 'detailed' ? 'しっかり細かく' : '重要なものを厳選して') + '作成中…';
    }
    if (bvCandidateList) bvCandidateList.innerHTML = '<div class="deck-empty">抽出と翻訳を実行しています。少々お待ちください…</div>';
    if (bvSaveBtn) bvSaveBtn.disabled = true;
    if (bvSaveAndStudyBtn) bvSaveAndStudyBtn.disabled = true;

    var fallbackErr = null;
    API.generateVocabDeck(cfg(), bvState.cues, {
      title: bvState.title,
      mediaType: bvState.mediaType,
      detailLevel: detailLevel,
      targetType: bvState.targetType,
      excludeTerms: excludeTerms,
      onFallback: function (err) { fallbackErr = err; }
    }).then(function (items) {
      bvState.candidates = (items || []).map(function (it) {
        return Object.assign({}, it, { _checked: true });
      });
      if (bvResultStatus) {
        if (fallbackErr) {
          bvResultStatus.innerHTML = 'AI接続に失敗したため無料自動抽出で <b>' + bvState.candidates.length + '件</b> 作成しました（' +
            esc((fallbackErr && fallbackErr.message) || '設定を確認') + '） ' +
            '<button type="button" class="link-btn" id="bvOpenSettingsBtn">AI設定を開く</button>';
        } else {
          bvResultStatus.textContent = bvState.candidates.length + '件の単語・表現を抽出しました';
        }
      }
      renderBulkVocabCandidates();
    }).catch(function (err) {
      if (bvResultStatus) bvResultStatus.textContent = '作成エラー: ' + (err && err.message ? err.message : '失敗');
      if (bvCandidateList) bvCandidateList.innerHTML = '<div class="deck-empty">エラーが発生しました。「設定に戻る」からやり直してください。</div>';
      toast((err && err.message) || '単語リスト作成に失敗しました', 'error', 4000);
    }).then(function () {
      bvState.busy = false;
      if (bvGenerateBtn) {
        bvGenerateBtn.disabled = false;
        bvGenerateBtn.textContent = '単語リストを作成';
      }
      if (bvSaveBtn) bvSaveBtn.disabled = !bvState.candidates.length;
      if (bvSaveAndStudyBtn) bvSaveAndStudyBtn.disabled = !bvState.candidates.length;
    });
  }

  function saveBulkVocabSelected(startNow) {
    var picked = bvState.candidates.filter(function (c) { return c._checked !== false; });
    if (!picked.length) { toast('登録する単語を1つ以上選んでください', 'error'); return; }
    var subject = (bvSubject && bvSubject.value.trim()) || '英語';
    var tag = (bvDeckName && bvDeckName.value.trim()) || bvState.title || 'メディア';
    if (bvState.mediaType === 'music') music.saveSubject = subject;
    else video.saveSubject = subject;
    var toAdd = picked.map(function (it) {
      return {
        term: it.term,
        meaning: it.meaning || '',
        reading: it.reading || '',
        pos: it.pos || '',
        example: it.example || '',
        exampleJa: it.exampleJa || '',
        note: it.note || '',
        subject: subject,
        tags: [tag],
        source: bvState.mediaType
      };
    });
    var added = Store.addCards(toAdd);
    closeSheet(bulkVocabSheet);
    renderHome();
    if (video.active && video.currentId) renderVideoTranscript();
    if (music.active && music.currentId) renderMusicLyrics();
    toast('「' + subject + ' / #' + tag + '」に' + added.length + '枚追加しました', 'good');
    if (startNow) {
      var filter = Core.makeSubtagFilter(subject, tag);
      if (video.active) { stopVideoSync(); video.active = false; }
      if (music.active) { stopMusicSync(); music.active = false; }
      syncMediaPlayerLayout();
      startStudy({ mode: 'all', tag: filter });
    }
  }

  /* ---------------- AI deep explain sheet & non-destructive AI check ---------------- */
  var aiExplainCache = Object.create(null);
  var aiExplainCtx = { mediaTitle: '', subject: '英語', source: 'media', items: [] };

  function renderAiExplainCardList(items) {
    return items.map(function (it, idx) {
      var term = String(it.term || '').trim();
      var exists = term && Store.termExists(term);
      return '<div class="ai-word-row">' +
        '<div class="ai-word-main">' +
        '<div class="ai-word-top">' +
        '<b>' + esc(it.displayTerm || term) + '</b>' +
        (it.pos ? '<span class="bv-candidate-pos">' + esc(it.pos) + '</span>' : '') +
        (it.reading ? '<span class="muted" style="font-size:11px">' + esc(ipaText(it.reading)) + '</span>' : '') +
        (term ? '<button type="button" class="qw-audio-btn" data-ex-audio="' + esc(term) + '" aria-label="発音"><svg><use href="#i-sound"/></svg></button>' : '') +
        '</div>' +
        (it.meaning ? '<div style="font-size:12.5px;color:var(--text-2)">' + esc(it.meaning) + '</div>' : '') +
        (it.note ? '<div style="font-size:11.5px;color:var(--muted)">' + esc(it.note) + '</div>' : '') +
        '</div>' +
        (term ? '<button type="button" class="btn btn-sm ' + (exists ? 'btn-ghost' : 'btn-primary') + '" data-ex-add="' + idx + '"' + (exists ? ' disabled' : '') + '>' + (exists ? '✓ 登録済' : '＋登録') + '</button>' : '') +
        '</div>';
    }).join('');
  }

  function renderLineExplainBody(lineText, res) {
    aiExplainCtx.items = [];
    var html = '<div class="ai-explain-lead">' +
      '<div class="ai-explain-en">' + esc(lineText) + '</div>' +
      (res.naturalJa ? '<div class="ai-explain-ja">' + esc(res.naturalJa) + '</div>' : '') +
      '</div>';

    if (res.overview) {
      html += '<div class="ai-explain-section">' +
        '<h3>表現のポイント・ニュアンス</h3>' +
        '<div class="ai-explain-text">' + esc(res.overview) + '</div>' +
        '</div>';
    }

    if (res.patterns && res.patterns.length) {
      html += '<div class="ai-explain-section"><h3>使われている表現パターン（〜○〜）</h3>';
      res.patterns.forEach(function (p) {
        var regTerm = String(p.registerableTerm || p.pattern || '').trim();
        var itemIdx = aiExplainCtx.items.length;
        aiExplainCtx.items.push({
          term: regTerm,
          meaning: p.meaning || '',
          reading: '',
          pos: '表現',
          example: lineText,
          exampleJa: res.naturalJa || '',
          note: p.explanation || ''
        });
        var exists = regTerm && Store.termExists(regTerm);
        html += '<div class="ai-pattern-card">' +
          '<div class="ai-pattern-head">' +
          '<span class="ai-pattern-title">' + esc(p.pattern) + '</span>' +
          (regTerm ? '<button type="button" class="btn btn-sm ' + (exists ? 'btn-ghost' : 'btn-primary') + '" data-ex-add="' + itemIdx + '"' + (exists ? ' disabled' : '') + '>' + (exists ? '✓ 登録済' : '＋登録') + '</button>' : '') +
          '</div>' +
          (p.meaning ? '<div class="ai-pattern-meaning">' + esc(p.meaning) + '</div>' : '') +
          (p.explanation ? '<div class="ai-pattern-note">' + esc(p.explanation) + '</div>' : '') +
          '</div>';
      });
      html += '</div>';
    }

    if (res.words && res.words.length) {
      var wordItems = [];
      res.words.forEach(function (w) {
        var itemIdx = aiExplainCtx.items.length;
        var entry = {
          term: w.word,
          displayTerm: w.word,
          meaning: w.meaning || '',
          reading: w.reading || '',
          pos: w.pos || '',
          example: lineText,
          exampleJa: res.naturalJa || '',
          note: w.nuance || ''
        };
        aiExplainCtx.items.push(entry);
        wordItems.push(Object.assign({}, entry, { _idx: itemIdx }));
      });
      html += '<div class="ai-explain-section"><h3>この行の重要語彙</h3>' +
        wordItems.map(function (it) {
          var exists = it.term && Store.termExists(it.term);
          return '<div class="ai-word-row">' +
            '<div class="ai-word-main">' +
            '<div class="ai-word-top">' +
            '<b>' + esc(it.term) + '</b>' +
            (it.pos ? '<span class="bv-candidate-pos">' + esc(it.pos) + '</span>' : '') +
            (it.reading ? '<span class="muted" style="font-size:11px">' + esc(ipaText(it.reading)) + '</span>' : '') +
            '<button type="button" class="qw-audio-btn" data-ex-audio="' + esc(it.term) + '" aria-label="発音"><svg><use href="#i-sound"/></svg></button>' +
            '</div>' +
            (it.meaning ? '<div style="font-size:12.5px;color:var(--text-2)">' + esc(it.meaning) + '</div>' : '') +
            (it.note ? '<div style="font-size:11.5px;color:var(--muted)">' + esc(it.note) + '</div>' : '') +
            '</div>' +
            '<button type="button" class="btn btn-sm ' + (exists ? 'btn-ghost' : 'btn-primary') + '" data-ex-add="' + it._idx + '"' + (exists ? ' disabled' : '') + '>' + (exists ? '✓ 登録済' : '＋登録') + '</button>' +
            '</div>';
        }).join('') +
        '</div>';
    }

    if (aiExplainBody) aiExplainBody.innerHTML = html;
  }

  function openLineExplainModal(mediaType, idx) {
    if (!hasAI()) {
      toast('詳細解説を使うには設定でAIを設定してください', 'error', 3500);
      return;
    }
    var src = mediaType === 'music' ? findSavedSong(music.currentId) : findSavedVideo(video.currentId);
    var list = src ? (mediaType === 'music' ? (src.lines || []) : (src.cues || [])) : [];
    var cue = list[idx];
    if (!cue || !cue.text) return;

    var ctxLines = list.slice(Math.max(0, idx - 2), Math.min(list.length, idx + 3)).map(function (c) { return c.text; });
    aiExplainCtx = {
      mediaTitle: src.title || '',
      subject: (mediaType === 'music' ? music.saveSubject : video.saveSubject) || '英語',
      source: mediaType
    };
    if (aiExplainTitle) aiExplainTitle.textContent = 'AI表現・ニュアンス解説';
    if (aiExplainBody) {
      aiExplainBody.innerHTML = '<div class="ai-explain-lead"><div class="ai-explain-en">' + esc(cue.text) + '</div>' +
        (cue.ja ? '<div class="ai-explain-ja">' + esc(cue.ja) + '</div>' : '') +
        '</div><div class="deck-empty">AIが文脈・〜○〜パターン・ニュアンスを解析しています…</div>';
    }
    openSheet(aiExplainSheet);

    var cacheKey = 'line:' + mediaType + ':' + cue.text + ':' + (src.title || '');
    var task = aiExplainCache[cacheKey]
      ? Promise.resolve(aiExplainCache[cacheKey])
      : API.explainLineInDepth(cfg(), cue.text, cue.ja || '', ctxLines, src.title || '', mediaType).then(function (r) {
        aiExplainCache[cacheKey] = r;
        return r;
      });

    task.then(function (res) {
      if (!isOpen(aiExplainSheet)) return;
      renderLineExplainBody(cue.text, res);
    }).catch(function (err) {
      if (aiExplainBody) {
        aiExplainBody.innerHTML = '<div class="deck-empty">解説を取得できませんでした: ' + esc((err && err.message) || 'エラー') + '</div>';
      }
    });
  }

  function renderDeepWordBody(res, sentence, sentenceJa) {
    aiExplainCtx.items = [];
    var mainItemIdx = 0;
    aiExplainCtx.items.push({
      term: res.term,
      meaning: res.contextMeaning || '',
      reading: res.reading || '',
      pos: res.pos || '',
      example: sentence || (res.examples[0] && res.examples[0].en) || '',
      exampleJa: sentenceJa || (res.examples[0] && res.examples[0].ja) || '',
      note: res.coreImage || ''
    });
    var mainExists = res.term && Store.termExists(res.term);

    var html = '<div class="ai-explain-lead">' +
      '<div class="ai-word-top">' +
      '<span class="ai-explain-en">' + esc(res.term) + '</span>' +
      (res.pos ? '<span class="bv-candidate-pos">' + esc(res.pos) + '</span>' : '') +
      (res.reading ? '<span class="muted" style="font-size:12px">' + esc(ipaText(res.reading)) + '</span>' : '') +
      '<button type="button" class="qw-audio-btn" data-ex-audio="' + esc(res.term) + '" aria-label="発音"><svg><use href="#i-sound"/></svg></button>' +
      '<button type="button" class="btn btn-sm ' + (mainExists ? 'btn-ghost' : 'btn-primary') + '" style="margin-left:auto" data-ex-add="' + mainItemIdx + '"' + (mainExists ? ' disabled' : '') + '>' + (mainExists ? '✓ 登録済' : '＋この語を登録') + '</button>' +
      '</div>' +
      (res.contextMeaning ? '<div class="ai-explain-ja" style="margin-top:4px">' + esc(res.contextMeaning) + '</div>' : '') +
      '</div>';

    if (res.coreImage) {
      html += '<div class="ai-explain-section"><h3>コアイメージ・覚え方のコツ</h3>' +
        '<div class="ai-explain-text">' + esc(res.coreImage) + '</div></div>';
    }

    if (res.patterns && res.patterns.length) {
      html += '<div class="ai-explain-section"><h3>よく使うパターン（〜○〜）</h3>';
      res.patterns.forEach(function (p) {
        var idx = aiExplainCtx.items.length;
        aiExplainCtx.items.push({
          term: p.pattern,
          meaning: p.meaning || '',
          reading: '',
          pos: '表現',
          example: p.example || sentence || '',
          exampleJa: sentenceJa || '',
          note: ''
        });
        var exists = Store.termExists(p.pattern);
        html += '<div class="ai-pattern-card">' +
          '<div class="ai-pattern-head">' +
          '<span class="ai-pattern-title">' + esc(p.pattern) + '</span>' +
          '<button type="button" class="btn btn-sm ' + (exists ? 'btn-ghost' : 'btn-primary') + '" data-ex-add="' + idx + '"' + (exists ? ' disabled' : '') + '>' + (exists ? '✓ 登録済' : '＋登録') + '</button>' +
          '</div>' +
          (p.meaning ? '<div class="ai-pattern-meaning">' + esc(p.meaning) + '</div>' : '') +
          (p.example ? '<div class="ai-pattern-note">' + esc(p.example) + '</div>' : '') +
          '</div>';
      });
      html += '</div>';
    }

    if (res.synonyms && res.synonyms.length) {
      html += '<div class="ai-explain-section"><h3>似た単語との違い</h3>' +
        res.synonyms.map(function (s) {
          return '<div class="ai-synonym-row"><div class="ai-word-main"><b>' + esc(s.word) + '</b>' +
            '<span style="font-size:12px;color:var(--text-2)">' + esc(s.diff || '') + '</span></div></div>';
        }).join('') +
        '</div>';
    }

    if (res.examples && res.examples.length) {
      html += '<div class="ai-explain-section"><h3>実用例文</h3>' +
        res.examples.map(function (ex) {
          return '<div class="ai-word-row"><div class="ai-word-main">' +
            '<div style="font-size:13px;font-weight:600">' + esc(ex.en) + '</div>' +
            (ex.ja ? '<div style="font-size:12px;color:var(--text-2)">' + esc(ex.ja) + '</div>' : '') +
            '</div><button type="button" class="qw-audio-btn" data-ex-audio="' + esc(ex.en) + '" aria-label="例文を発音"><svg><use href="#i-sound"/></svg></button></div>';
        }).join('') +
        '</div>';
    }

    if (aiExplainBody) aiExplainBody.innerHTML = html;
  }

  function openDeepWordModal(term, sentence, sentenceJa, mediaTitle, source) {
    var clean = String(term || '').trim();
    if (!clean) return;
    if (!hasAI()) {
      toast('詳しく調べるには設定でAIを設定してください', 'error', 3500);
      return;
    }
    aiExplainCtx = {
      mediaTitle: String(mediaTitle || '').trim(),
      subject: (source === 'music' ? music.saveSubject : video.saveSubject) || '英語',
      source: source || 'media'
    };
    if (aiExplainTitle) aiExplainTitle.textContent = '単語を詳しく調べる';
    if (aiExplainBody) {
      aiExplainBody.innerHTML = '<div class="ai-explain-lead"><div class="ai-explain-en">' + esc(clean) + '</div></div>' +
        '<div class="deck-empty">AIがコアイメージ・〜○〜パターン・類義語の違いを調べています…</div>';
    }
    openSheet(aiExplainSheet);

    var cacheKey = 'word:' + clean.toLowerCase() + ':' + (sentence || '');
    var task = aiExplainCache[cacheKey]
      ? Promise.resolve(aiExplainCache[cacheKey])
      : API.deepExplainWord(cfg(), clean, sentence || '', sentenceJa || '').then(function (r) {
        aiExplainCache[cacheKey] = r;
        return r;
      });

    task.then(function (res) {
      if (!isOpen(aiExplainSheet)) return;
      renderDeepWordBody(res, sentence || '', sentenceJa || '');
    }).catch(function (err) {
      if (aiExplainBody) {
        aiExplainBody.innerHTML = '<div class="deck-empty">詳細を取得できませんでした: ' + esc((err && err.message) || 'エラー') + '</div>';
      }
    });
  }

  function renderExtractedPhrases(items) {
    if (!items || !items.length) return '';
    return '<div class="extracted-box">' +
      '<div class="extracted-head"><b>AIが抽出した重要表現（タップで登録）</b></div>' +
      '<div class="extracted-list">' +
      items.map(function (it, idx) {
        var exists = Store.termExists(it.term);
        return '<div class="extracted-item">' +
          '<div class="extracted-main">' +
          '<div class="extracted-term">' + esc(it.term) + '</div>' +
          '<div class="extracted-meaning">' + esc(it.meaning) + '</div>' +
          (it.note ? '<div class="extracted-note">' + esc(it.note) + '</div>' : '') +
          '</div>' +
          '<button type="button" class="btn btn-sm ' + (exists ? 'btn-ghost' : 'btn-primary') + '" data-add-extracted="' + idx + '"' +
          (exists ? ' disabled' : '') + '>' + (exists ? '登録済み' : '＋登録') + '</button>' +
          '</div>';
      }).join('') +
      '</div></div>';
  }

  function refreshWordLookupStatus(term) {
    if (!wlStatus) return;
    if (term && Store.termExists(term)) {
      wlStatus.textContent = 'この表現はすでに登録済みです（単語を少し変えると別カードにできます）';
    } else {
      wlStatus.textContent = '英語カードとして「英語 / #' + (wlMeta.mediaTitle || 'メディア') + '」に保存されます';
    }
  }

  function fetchWordDetails(term) {
    var clean = String(term || '').trim();
    if (!clean) return;
    refreshWordLookupStatus(clean);
    if (API.isSingleWord(clean)) {
      API.lookupDictionary(clean).then(function (d) {
        if (!d || wlTerm.value.trim() !== clean) return;
        wlMeta.reading = d.reading || '';
        wlMeta.audioUrl = d.audioUrl || '';
        wlMeta.pos = d.pos ? posJa(d.pos) : '';
        if (wlIpa) wlIpa.textContent = d.reading ? ipaText(d.reading) : '';
        if (wlDef && !wlDef.value && d.definition) wlDef.value = d.definition;
      }).catch(function () { /* noop */ });
    }
    API.translateWordFree(clean).then(function (ja) {
      if (!ja || wlTerm.value.trim() !== clean) return;
      if (wlMeaning && !wlMeaning.value) wlMeaning.value = ja;
    }).catch(function () { /* noop */ });
    if (hasAI()) {
      if (wlStatus) wlStatus.textContent = 'AIと辞書で意味を取得中…';
      API.explainWordInContext(cfg(), clean, wlMeta.sentence).then(function (res) {
        if (!res || wlTerm.value.trim() !== clean) return;
        if (wlMeaning && res.meaning) wlMeaning.value = res.meaning;
        if (wlNote && !wlNote.value && res.note) wlNote.value = res.note;
        if (res.reading && !wlMeta.reading) {
          wlMeta.reading = res.reading;
          if (wlIpa) wlIpa.textContent = ipaText(res.reading);
        }
        if (res.pos && !wlMeta.pos) wlMeta.pos = res.pos;
        refreshWordLookupStatus(clean);
      }).catch(function () {
        refreshWordLookupStatus(clean);
      });
    }
  }

  function openWordLookup(opts) {
    var o = opts || {};
    var term = String(o.term || '').trim();
    var defaultSub = o.subject || (o.source === 'music' ? music.saveSubject : video.saveSubject) || '英語';
    wlMeta = {
      sentence: String(o.sentence || '').trim(),
      sentenceJa: String(o.sentenceJa || '').trim(),
      mediaTitle: String(o.mediaTitle || '').trim(),
      source: o.source || 'media',
      reading: '',
      audioUrl: '',
      pos: ''
    };
    wlTerm.value = term;
    wlMeaning.value = o.meaning || '';
    wlDef.value = '';
    wlNote.value = o.note || '';
    if (wlSubject) wlSubject.value = defaultSub;
    if (wlTag) wlTag.value = o.tag !== undefined ? o.tag : wlMeta.mediaTitle;
    if (wlIpa) wlIpa.textContent = '';
    if (wlContext) wlContext.textContent = wlMeta.sentence || '（例文なし）';
    if (wlContextJa) wlContextJa.textContent = wlMeta.sentenceJa || '';
    openSheet(wordLookupSheet);
    if (term) fetchWordDetails(term);
    else refreshWordLookupStatus('');
  }

  /* ---------------- video mode (Linglass clone + YouTube captions) ---------------- */
  function getSavedVideos() {
    return Array.isArray(Store.state.videos) ? Store.state.videos : [];
  }

  function findSavedVideo(id) {
    var list = getSavedVideos();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function findVideoByYouTubeId(ytId) {
    if (!ytId) return null;
    var list = getSavedVideos();
    for (var i = 0; i < list.length; i++) {
      if (list[i].youtubeId === ytId) return list[i];
    }
    return null;
  }

  function getRegisteredChannels() {
    return Array.isArray(Store.state.channels) ? Store.state.channels : [];
  }

  function findChannel(channelId) {
    var list = getRegisteredChannels();
    for (var i = 0; i < list.length; i++) {
      if (list[i].channelId === channelId) return list[i];
    }
    return null;
  }

  function stopVideoSync() {
    stopShorts();
    video.translateGen++;
    if (video.ytController) {
      video.ytController.destroy();
      video.ytController = null;
    }
    video.activeCueIdx = -1;
    video.repeatCueIdx = -1;
    video.playbackRate = 1;
    video.autoScrollPaused = false;
    if (videoJumpCurrentBtn) videoJumpCurrentBtn.hidden = true;
  }

  function stopMusicSync() {
    music.translateGen++;
    if (music.ytController) {
      music.ytController.destroy();
      music.ytController = null;
    }
    music.activeCueIdx = -1;
    music.repeatCueIdx = -1;
    music.playbackRate = 1;
    music.autoScrollPaused = false;
    if (musicJumpCurrentBtn) musicJumpCurrentBtn.hidden = true;
    if (musicEmbedWrap) musicEmbedWrap.innerHTML = '';
  }

  function mountYouTubeEmbed(container, ytId, onEvent) {
    if (!container) return null;
    if (!ytId) {
      container.hidden = true;
      container.innerHTML = '';
      return null;
    }
    container.hidden = false;
    var isCapNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    var baseSrc = isCapNative ? 'https://app.vocabflow.android/yt-player.html' : 'yt-player.html';
    var ifr = document.createElement('iframe');
    ifr.className = 'yt-bridge-frame';
    ifr.src = baseSrc + '?v=' + encodeURIComponent(ytId) + '&cc=1';
    ifr.title = 'YouTube video';
    ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    ifr.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share');
    ifr.setAttribute('allowfullscreen', '');
    container.innerHTML = '';
    container.appendChild(ifr);

    var sendCmd = function (cmd, value) {
      try {
        if (ifr.contentWindow) {
          ifr.contentWindow.postMessage({ type: 'yt-cmd', cmd: cmd, value: value }, '*');
        }
      } catch (e) { /* noop */ }
    };

    var msgHandler = function (ev) {
      if (!ev || ev.source !== ifr.contentWindow) return;
      var d = ev.data;
      if (!d || d.type !== 'yt-event') return;
      if (typeof onEvent === 'function') onEvent(d);
    };
    window.addEventListener('message', msgHandler);

    return {
      play: function () { sendCmd('play'); },
      pause: function () { sendCmd('pause'); },
      seekTo: function (sec) { sendCmd('seekTo', Number(sec || 0)); },
      setPlaybackRate: function (rate) { sendCmd('setPlaybackRate', Number(rate || 1)); },
      destroy: function () {
        window.removeEventListener('message', msgHandler);
        container.innerHTML = '';
      }
    };
  }

  function fmtPubDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function fmtSec(sec) {
    if (sec == null || isNaN(sec)) return '';
    var s = Math.max(0, Math.floor(sec));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + String(r).padStart(2, '0');
  }

  function renderVideoCardItem(item) {
    var vid = item.videoId || '';
    var thumb = item.thumbnail || ('https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg');
    var meta = [item.author || item.channel || '', fmtPubDate(item.published) || item.publishedText || '']
      .filter(Boolean).join(' · ');
    return '<button type="button" class="linglass-card" data-play-yt="' + esc(vid) + '" data-yt-title="' + esc(item.title || '') + '" data-yt-author="' + esc(item.author || item.channel || '') + '">' +
      '<div class="linglass-thumb-wrap">' +
      '<img src="' + esc(thumb) + '" alt="" loading="lazy">' +
      (item.duration ? '<span class="linglass-dur-badge">' + esc(item.duration) + '</span>' : '') +
      '</div>' +
      '<div class="linglass-card-title">' + esc(item.title || vid) + '</div>' +
      (meta ? '<div class="linglass-card-meta">' + esc(meta) + '</div>' : '') +
      '</button>';
  }

  function renderVideoChannelShelves() {
    if (!videoChannelShelves) return;
    var channels = getRegisteredChannels();
    if (!channels.length) {
      videoChannelShelves.innerHTML = '<div class="deck-empty">チャンネルがまだ登録されていません。「＋ YouTubeチャンネルを登録」から追加すると最新動画がここに並びます。</div>';
      return;
    }
    videoChannelShelves.innerHTML = channels.map(function (ch) {
      var vids = Array.isArray(ch.videos) ? ch.videos : [];
      var cardsHtml = vids.length
        ? vids.slice(0, 10).map(renderVideoCardItem).join('')
        : '<div class="hint" style="padding:10px 4px">最新動画を取得中または読み込みボタンで更新してください…</div>';
      return '<section class="linglass-shelf" data-channel-shelf="' + esc(ch.channelId) + '">' +
        '<div class="linglass-shelf-head">' +
        '<div class="linglass-shelf-title">' +
        (ch.avatar ? '<img class="linglass-ch-avatar" src="' + esc(ch.avatar) + '" alt="">' : '') +
        '<b>' + esc(ch.title || ch.channelId) + '</b>' +
        '</div>' +
        '<button type="button" class="linglass-more-link" data-channel-all="' + esc(ch.channelId) + '">すべて ›</button>' +
        '</div>' +
        '<div class="linglass-shelf-row">' + cardsHtml + '</div>' +
        '</section>';
    }).join('');
  }

  function refreshSingleChannel(channelId) {
    return API.fetchChannelLatestVideos(channelId).then(function (feed) {
      Store.updateChannelVideos(channelId, feed.videos || [], feed.title);
      renderVideoChannelShelves();
      if (video.active && video.view === 'channelAll' && video.channelAllId === channelId) {
        renderVideoChannelAll(channelId);
      }
      return feed;
    }).catch(function () { return null; });
  }

  function refreshAllChannels(force) {
    var channels = getRegisteredChannels();
    var now = Date.now();
    var targets = channels.filter(function (ch) {
      if (force) return true;
      return !ch.videos || !ch.videos.length || (now - Number(ch.fetchedAt || 0) > 5 * 60 * 1000);
    });
    if (!targets.length) return Promise.resolve();
    return Promise.all(targets.map(function (ch) { return refreshSingleChannel(ch.channelId); }));
  }

  function renderVideoSavedList() {
    if (!videoSavedList) return;
    var list = getSavedVideos();
    if (!list.length) {
      videoSavedList.innerHTML = '';
      return;
    }
    videoSavedList.innerHTML = '<div class="channel-mgr-subhead">学習した動画・字幕キャッシュ</div>' + list.slice(0, 8).map(function (v) {
      var unitCount = cards().filter(function (c) {
        return c.subject === '英語' && (c.tags || []).indexOf(v.title) !== -1;
      }).length;
      return '<div class="media-saved-item">' +
        '<button type="button" class="media-saved-main" data-open-video="' + esc(v.id) + '">' +
        '<b>' + esc(v.title) + '</b>' +
        '<span>字幕 ' + (v.cues || []).length + '行 · 登録単語 ' + unitCount + '枚</span>' +
        '</button>' +
        '<button type="button" class="icon-btn" data-del-video="' + esc(v.id) + '" aria-label="削除"><svg><use href="#i-trash"/></svg></button>' +
        '</div>';
    }).join('');
  }

  function renderVideoHistoryBox() {
    if (!videoHistoryBox) return;
    if (!video.showHistory) {
      videoHistoryBox.hidden = true;
      videoHistoryBox.innerHTML = '';
      return;
    }
    videoHistoryBox.hidden = false;
    var list = Array.isArray(Store.state.videoHistory) ? Store.state.videoHistory : [];
    if (!list.length) {
      videoHistoryBox.innerHTML = '<div class="hint">視聴履歴はまだありません。</div>';
      return;
    }
    videoHistoryBox.innerHTML = '<div class="linglass-section-head"><b>視聴履歴</b></div>' +
      list.slice(0, 8).map(function (h) {
        return '<div class="media-search-item">' +
          '<img class="yt-thumb-sm" src="' + esc(h.thumbnail || '') + '" alt="">' +
          '<div class="media-search-info"><b>' + esc(h.title || h.videoId) + '</b>' +
          (h.author ? '<span>' + esc(h.author) + '</span>' : '') + '</div>' +
          '<button type="button" class="btn btn-primary btn-sm" data-play-yt="' + esc(h.videoId) + '" data-yt-title="' + esc(h.title || '') + '" data-yt-author="' + esc(h.author || '') + '">開く</button>' +
          '</div>';
      }).join('');
  }

  function renderVideoChannelAll(channelId) {
    var ch = findChannel(channelId);
    if (!ch) return;
    if (videoChannelAllTitle) videoChannelAllTitle.textContent = ch.title || channelId;
    var vids = Array.isArray(ch.videos) ? ch.videos : [];
    if (videoChannelAllGrid) {
      videoChannelAllGrid.innerHTML = vids.length
        ? vids.map(renderVideoCardItem).join('')
        : '<div class="deck-empty">動画を読み込めませんでした。「再読込」を押してください。</div>';
    }
  }

  function showVideoChannelAll(channelId) {
    stopVideoSync();
    video.view = 'channelAll';
    video.channelAllId = channelId;
    var ch = findChannel(channelId);
    if (videoHeaderTitle) videoHeaderTitle.textContent = (ch && ch.title) || 'チャンネル動画';
    if (videoBackListBtn) videoBackListBtn.hidden = false;
    if (videoListView) videoListView.hidden = true;
    if (videoChannelAllView) videoChannelAllView.hidden = false;
    if (videoPlayerView) videoPlayerView.hidden = true;
    if (videoShortsView) videoShortsView.hidden = true;
    syncMediaPlayerLayout();
    pushBackMarker();
    renderVideoChannelAll(channelId);
    if (!ch || !ch.videos || !ch.videos.length) {
      refreshSingleChannel(channelId);
    }
  }

  function openVideoMode() {
    study.active = false;
    paper.active = false;
    music.active = false;
    video.active = true;
    showVideoList();
    go('study');
    refreshAllChannels(false);
  }

  function closeVideoMode() {
    stopVideoSync();
    video.active = false;
    syncMediaPlayerLayout();
    go('study');
  }

  function showVideoList() {
    stopVideoSync();
    video.view = 'list';
    if (videoHeaderTitle) videoHeaderTitle.textContent = '視聴・YouTube学習';
    if (videoBackListBtn) videoBackListBtn.hidden = true;
    if (videoListView) videoListView.hidden = false;
    if (videoChannelAllView) videoChannelAllView.hidden = true;
    if (videoPlayerView) videoPlayerView.hidden = true;
    if (videoShortsView) videoShortsView.hidden = true;
    syncMediaPlayerLayout();
    renderVideoReady();
    renderVideoChannelShelves();
    renderVideoHistoryBox();
    renderVideoSavedList();
  }

  function renderVideoControlsState() {
    if (videoToggleJaBtn) {
      videoToggleJaBtn.textContent = video.showJa ? '和訳 ON' : '和訳 OFF';
      videoToggleJaBtn.classList.toggle('is-on', !!video.showJa);
    }
    if (videoRepeatCueBtn) {
      videoRepeatCueBtn.classList.toggle('is-on', video.repeatCueIdx >= 0);
      videoRepeatCueBtn.textContent = video.repeatCueIdx >= 0 ? '🔁 リピート中' : '🔁 リピート';
    }
    if (videoSpeedBtn) {
      videoSpeedBtn.textContent = video.playbackRate + 'x';
    }
  }

  function renderVideoTranscript() {
    var v = findSavedVideo(video.currentId);
    if (!v || !videoTranscript) return;
    renderVideoControlsState();
    if (videoExtractedBox) videoExtractedBox.innerHTML = renderExtractedPhrases(v.extracted || []);

    var cues = v.cues || [];
    if (!cues.length) {
      videoTranscript.innerHTML = video.capLoading === v.id
        ? '<div class="deck-empty">字幕を確認中…</div>'
        : captionHelpCard(v);
      return;
    }
    videoTranscript.innerHTML = cues.map(function (c, i) {
      var timeLabel = fmtSec(c.start);
      var activeCls = video.activeCueIdx === i ? ' is-current' : '';
      return '<div class="cue-row' + activeCls + '" data-cue-idx="' + i + '">' +
        '<div class="cue-head">' +
        (timeLabel ? '<button type="button" class="cue-time" data-seek="' + esc(c.start) + '">' + timeLabel + '</button>' : '<span class="cue-num">' + (i + 1) + '</span>') +
        '<button type="button" class="link-btn cue-explain-btn" data-cue-explain="' + i + '">✨ 解説</button>' +
        '<button type="button" class="link-btn cue-add-expr" data-cue-phrase="' + i + '">+表現</button>' +
        '</div>' +
        '<div class="cue-en">' + renderClickableTokens(c.text) + '</div>' +
        (video.showJa && c.ja ? '<div class="cue-ja">' + esc(c.ja) + '</div>' : '') +
        '</div>';
    }).join('');
  }

  // 字幕がない動画: 文字起こしの貼り付けと、自分のキーでの自動生成
  function captionHelpCard(v) {
    var own = Subtitles.canGenerate(cfg());
    var busy = video.generating === v.youtubeId;
    return '<div class="media-card cap-help">' +
      '<b>YouTubeの文字起こしをそのまま貼る（おすすめ・無料）</b>' +
      '<ol><li>YouTubeで動画を開く</li><li>概要欄の「文字起こしを表示」を開いて全部コピー</li><li>ここに貼る</li></ol>' +
      '<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/watch?v=' + encodeURIComponent(v.youtubeId) + '">YouTubeでこの動画を開く</a>' +
      '<textarea class="cap-paste" rows="5" spellcheck="false" aria-label="文字起こしの貼り付け欄" placeholder="0:05&#10;Hello and welcome…"></textarea>' +
      '<button type="button" class="btn btn-primary btn-sm" data-cap="paste">字幕にする</button>' +
      '<hr><b>自分の無料Geminiキーで自動生成する</b>' +
      '<p class="hint">目安15分以内の公開動画。数分かかることがあります。ログイン中なら、作った字幕は共有され、他の人もすぐ使えます。</p>' +
      (own
        ? '<button type="button" class="btn btn-primary btn-sm" data-cap="generate"' + (busy ? ' disabled' : '') + '>' + (busy ? '生成中…' : 'AIで英語字幕を自動生成') + '</button>'
        : '<button type="button" class="btn btn-ghost btn-sm" data-cap="settings">自分の無料Geminiキーを設定して自動生成する</button>') +
      '</div>';
  }

  function applyCues(videoId, cues, title) {
    var v = findSavedVideo(videoId);
    if (!v) return;
    Store.saveVideo(Object.assign({}, v, { cues: cues, title: title && v.title === v.youtubeId ? title : v.title }));
    if (video.active && video.currentId === videoId) {
      renderVideoTranscript();
      autoTranslateVideoCues(videoId);
    }
  }

  function generateCaptions() {
    var v = findSavedVideo(video.currentId);
    if (!v || video.generating) return;
    var ytId = v.youtubeId;
    video.generating = ytId;
    renderVideoTranscript();
    if (videoCaptionStatus) videoCaptionStatus.textContent = 'Geminiで字幕を生成中…';
    Subtitles.generate(ytId, cfg()).then(function (cues) {
      video.generating = '';
      applyCues(v.id, cues);
      var cur = findSavedVideo(v.id);
      return Subtitles.share(ytId, cur && cur.title !== ytId ? cur.title : '', cues).then(function (shared) {
        toast(shared ? '字幕を作成し、共有しました' : '字幕を作成しました', 'good');
      });
    }).catch(function (err) {
      video.generating = '';
      if (video.currentId === v.id) {
        renderVideoTranscript();
        if (videoCaptionStatus) videoCaptionStatus.textContent = err.message;
      }
    });
  }

  function onCaptionCardClick(e) {
    var btn = e.target.closest('[data-cap]');
    if (!btn) return;
    var act = btn.getAttribute('data-cap');
    if (act === 'generate') generateCaptions();
    if (act === 'settings') {
      fillSettings();
      openSheet(settingsSheet);
      $('[data-set-tab="ai"]').click();
    }
    if (act === 'paste') {
      var cues = Core.parseSubtitles($('.cap-paste', videoTranscript).value);
      if (!cues.length) { toast('文字起こしを貼り付けてください', 'error'); return; }
      applyCues(video.currentId, cues);
      toast('字幕を反映しました', 'good');
    }
  }

  function renderVideoReady() {
    var box = $('#videoReadyBox');
    if (!box) return;
    Subtitles.listCached(12).then(function (rows) {
      box.innerHTML = rows.length
        ? '<div class="linglass-shelf-row">' + rows.map(function (r) {
            return renderVideoCardItem({ videoId: r.video_id, title: r.title });
          }).join('') + '</div>'
        : '<p class="hint">まだありません。動画を開いて、YouTubeの文字起こしを貼るか、自分のGeminiキーで字幕を作ると学習できます。</p>';
    });
  }

  function updateCueJaDom(listEl, keyAttr, idx, ja, showJa) {
    if (!listEl || !showJa || !ja) return;
    var row = listEl.querySelector('.cue-row[' + keyAttr + '="' + idx + '"]');
    if (!row) return;
    var jaEl = row.querySelector('.cue-ja');
    if (!jaEl) {
      jaEl = document.createElement('div');
      jaEl.className = 'cue-ja';
      row.appendChild(jaEl);
    }
    jaEl.textContent = ja;
  }

  function autoTranslateVideoCues(videoId) {
    var v = findSavedVideo(videoId);
    if (!v || !(v.cues || []).length) return Promise.resolve();
    var missingIdx = [];
    v.cues.forEach(function (c, i) { if (!c.ja && c.text) missingIdx.push(i); });
    if (!missingIdx.length) {
      if (videoCaptionStatus) videoCaptionStatus.textContent = '字幕・和訳あり（' + v.cues.length + '行）';
      return Promise.resolve();
    }
    if (videoCaptionStatus) videoCaptionStatus.textContent = '日本語訳を自動取得中…';
    var myGen = video.translateGen;
    var doneCount = 0;
    return API.translateFreeBatch(
      missingIdx.map(function (i) { return v.cues[i].text; }),
      {
        shouldCancel: function () { return !video.active || video.translateGen !== myGen || video.currentId !== videoId; },
        isPaused: function () { return !!(wordLookupSheet && isOpen(wordLookupSheet)); },
        onChunk: function (offset, slice) {
          if (!video.active || video.translateGen !== myGen) return;
          var cur = findSavedVideo(videoId);
          if (!cur) return;
          var updated = cur.cues.slice();
          for (var k = 0; k < slice.length; k++) {
            var cueIdx = missingIdx[offset + k];
            if (cueIdx !== undefined && slice[k]) {
              updated[cueIdx] = Object.assign({}, updated[cueIdx], { ja: slice[k] });
              doneCount++;
              if (video.active && video.currentId === videoId) {
                updateCueJaDom(videoTranscript, 'data-cue-idx', cueIdx, slice[k], video.showJa);
              }
            }
          }
          Store.saveVideo(Object.assign({}, cur, { cues: updated }));
          if (video.active && video.currentId === videoId && videoCaptionStatus) {
            videoCaptionStatus.textContent = '和訳取得中… (' + doneCount + '/' + missingIdx.length + '行)';
          }
        }
      }
    ).then(function () {
      var cur = findSavedVideo(videoId);
      if (cur && video.active && video.currentId === videoId && videoCaptionStatus) {
        videoCaptionStatus.textContent = '英語字幕＋日本語訳（' + cur.cues.length + '行）';
      }
    }).catch(function () {
      if (videoCaptionStatus && video.currentId === videoId) {
        videoCaptionStatus.textContent = '英語字幕 ' + v.cues.length + '行';
      }
    });
  }

  function scrollCueIntoContainer(scrollEl, rowEl, stateObj, instant) {
    if (!scrollEl || !rowEl) return;
    var targetTop = Math.max(0, rowEl.offsetTop - Math.max(20, (scrollEl.clientHeight - rowEl.offsetHeight) / 3));
    if (stateObj) stateObj.programmaticScrollUntil = Date.now() + 900;
    try {
      if (typeof scrollEl.scrollTo === 'function') {
        scrollEl.scrollTo({ top: targetTop, behavior: instant ? 'auto' : 'smooth' });
      } else {
        scrollEl.scrollTop = targetTop;
      }
    } catch (e) {
      scrollEl.scrollTop = targetTop;
    }
  }

  function updateJumpButton(scrollEl, listEl, keyAttr, stateObj, jumpBtn) {
    if (!jumpBtn) return;
    if (!stateObj.autoScrollPaused || stateObj.activeCueIdx < 0 || !listEl || !scrollEl) {
      jumpBtn.hidden = true;
      return;
    }
    var row = listEl.querySelector('.cue-row[' + keyAttr + '="' + stateObj.activeCueIdx + '"]');
    if (row) {
      var arrow = row.offsetTop < scrollEl.scrollTop ? '↑ ' : (row.offsetTop > scrollEl.scrollTop + scrollEl.clientHeight * 0.7 ? '↓ ' : '');
      jumpBtn.textContent = arrow + '現在地に戻る';
    } else {
      jumpBtn.textContent = '現在地に戻る';
    }
    jumpBtn.hidden = false;
  }

  function bindMediaScrollPause(scrollEl, listEl, keyAttr, stateObj, jumpBtn) {
    if (!scrollEl || scrollEl.dataset.boundPause) return;
    scrollEl.dataset.boundPause = '1';
    var markUser = function () { stateObj.lastUserScrollAt = Date.now(); };
    scrollEl.addEventListener('wheel', markUser, { passive: true });
    scrollEl.addEventListener('touchstart', markUser, { passive: true });
    scrollEl.addEventListener('touchmove', markUser, { passive: true });
    scrollEl.addEventListener('scroll', function () {
      var now = Date.now();
      var recentUserGesture = (now - stateObj.lastUserScrollAt) < 250;
      if (!recentUserGesture && now < stateObj.programmaticScrollUntil) return;
      if (stateObj.activeCueIdx >= 0) {
        stateObj.autoScrollPaused = true;
        updateJumpButton(scrollEl, listEl, keyAttr, stateObj, jumpBtn);
      }
    }, { passive: true });
  }

  function jumpToCurrentCue(scrollEl, listEl, keyAttr, stateObj, jumpBtn) {
    stateObj.autoScrollPaused = false;
    if (jumpBtn) jumpBtn.hidden = true;
    if (!listEl || stateObj.activeCueIdx < 0) return;
    var row = listEl.querySelector('.cue-row[' + keyAttr + '="' + stateObj.activeCueIdx + '"]');
    if (row) scrollCueIntoContainer(scrollEl, row, stateObj, false);
  }

  function handlePlayerCueSync(stateObj, scrollEl, listEl, cues, keyAttr, currentTime, jumpBtn) {
    if (!Array.isArray(cues) || !cues.length) return;
    if (stateObj.repeatCueIdx >= 0 && stateObj.repeatCueIdx < cues.length) {
      var rep = cues[stateObj.repeatCueIdx];
      var repStart = Number(rep.start != null ? rep.start : rep.time);
      var repEnd = Number(rep.end != null ? rep.end : (repStart + 4));
      if (!isNaN(repStart) && currentTime >= Math.max(repStart + 0.4, repEnd)) {
        if (stateObj.ytController) stateObj.ytController.seekTo(repStart);
        return;
      }
    }
    var found = -1;
    for (var i = 0; i < cues.length; i++) {
      var st = cues[i].start != null ? cues[i].start : cues[i].time;
      if (st !== null && st !== undefined && currentTime >= Number(st)) found = i;
    }
    if (found !== stateObj.activeCueIdx) {
      stateObj.activeCueIdx = found;
      $$('.cue-row', listEl).forEach(function (el) {
        var idx = Number(el.getAttribute(keyAttr));
        el.classList.toggle('is-current', idx === found);
      });
      if (found >= 0 && listEl) {
        var row = listEl.querySelector('.cue-row[' + keyAttr + '="' + found + '"]');
        if (row) {
          if (!stateObj.autoScrollPaused) {
            scrollCueIntoContainer(scrollEl, row, stateObj, false);
          } else {
            updateJumpButton(scrollEl, listEl, keyAttr, stateObj, jumpBtn);
          }
        }
      }
    }
  }

  function openVideoPlayer(id, autoFetchIfEmpty) {
    var v = findSavedVideo(id);
    if (!v) return;
    stopVideoSync();
    video.view = 'player';
    video.currentId = v.id;
    video.autoScrollPaused = false;
    if (videoHeaderTitle) videoHeaderTitle.textContent = v.title;
    if (videoBackListBtn) videoBackListBtn.hidden = false;
    if (videoListView) videoListView.hidden = true;
    if (videoChannelAllView) videoChannelAllView.hidden = true;
    if (videoPlayerView) videoPlayerView.hidden = false;
    if (videoShortsView) videoShortsView.hidden = true;
    syncMediaPlayerLayout();
    if (videoScrollBody) videoScrollBody.scrollTop = 0;
    pushBackMarker();

    Store.recordVideoHistory({ videoId: v.youtubeId, title: v.title, author: v.author || '' });

    video.ytController = mountYouTubeEmbed(videoEmbedWrap, v.youtubeId, function (ev) {
      if (!video.active || video.view !== 'player' || video.currentId !== v.id) return;
      if (ev.event === 'ready') {
        if (video.playbackRate !== 1 && video.ytController) {
          video.ytController.setPlaybackRate(video.playbackRate);
        }
      } else if (ev.event === 'autoplayBlocked') {
        toast('再生が始まらない場合は動画画面を直接タップしてください');
      } else if (ev.event === 'time' || ev.event === 'state') {
        var curVid = findSavedVideo(video.currentId);
        if (curVid && curVid.cues) {
          handlePlayerCueSync(video, videoScrollBody, videoTranscript, curVid.cues, 'data-cue-idx', Number(ev.currentTime || 0), videoJumpCurrentBtn);
        }
      } else if (ev.event === 'error' && videoCaptionStatus) {
        videoCaptionStatus.textContent = '動画埋め込み再生制限 (コード ' + ev.code + ') ※字幕学習はそのまま使えます';
      }
    });

    var needCaptions = v.youtubeId && (!(v.cues || []).length || autoFetchIfEmpty);
    video.capLoading = needCaptions ? v.id : '';
    renderVideoTranscript();

    if (needCaptions) {
      if (videoCaptionStatus) videoCaptionStatus.textContent = '字幕を確認中…';
      if (v.title === v.youtubeId) {
        API.fetchYouTubeTitle(v.youtubeId).then(function (title) {
          var cur = findSavedVideo(v.id);
          if (!title || !cur || cur.title !== cur.youtubeId) return;
          Store.saveVideo(Object.assign({}, cur, { title: title }));
          if (videoHeaderTitle && video.currentId === v.id && video.view === 'player') videoHeaderTitle.textContent = title;
        });
      }
      Subtitles.fetchCached(v.youtubeId).then(function (hit) {
        if (hit) return hit;
        return API.canAutoFetchCaptions() ? API.fetchYouTubeCaptions(v.youtubeId) : { cues: [] };
      }).then(function (cap) {
        video.capLoading = '';
        var cur = findSavedVideo(v.id);
        if (!cur) return;
        var nextTitle = (cap.title && (cur.title === cur.youtubeId || !cur.title || cur.title.indexOf('YouTube (') === 0))
          ? cap.title
          : (cap.title || cur.title);
        var saved = Store.saveVideo(Object.assign({}, cur, {
          title: nextTitle,
          author: cap.author || cur.author || '',
          cues: (cap.cues && cap.cues.length) ? cap.cues : (cur.cues || [])
        }));
        if (videoHeaderTitle && video.currentId === saved.id) videoHeaderTitle.textContent = saved.title;
        Store.recordVideoHistory({ videoId: saved.youtubeId, title: saved.title, author: saved.author });
        if (video.active && video.currentId === saved.id) {
          renderVideoTranscript();
          if (saved.cues && saved.cues.length) {
            autoTranslateVideoCues(saved.id);
          } else if (videoCaptionStatus) {
            videoCaptionStatus.textContent = '下の方法で字幕を追加できます';
          }
        }
      }).catch(function (err) {
        video.capLoading = '';
        if (videoCaptionStatus && video.currentId === v.id) {
          renderVideoTranscript();
          videoCaptionStatus.textContent = '字幕取得エラー: ' + (err && err.message ? err.message : '取得不可');
        }
      });
    } else if (v.cues && v.cues.length) {
      var needJa = v.cues.some(function (c) { return !c.ja; });
      if (needJa) autoTranslateVideoCues(v.id);
      else if (videoCaptionStatus) videoCaptionStatus.textContent = '字幕・和訳あり（' + v.cues.length + '行）';
    }
  }

  function openYouTubeVideoById(ytId, initialMeta) {
    if (!ytId) return;
    var meta = initialMeta || {};
    var existing = findVideoByYouTubeId(ytId);
    if (existing) {
      openVideoPlayer(existing.id, !(existing.cues && existing.cues.length));
      return;
    }
    var saved = Store.saveVideo({
      title: meta.title || ytId,
      author: meta.author || '',
      youtubeId: ytId,
      cues: []
    });
    openVideoPlayer(saved.id, true);
  }

  function renderVideoSearchResults(items) {
    if (!videoSearchResultsBox) return;
    videoSearchResultsBox.hidden = false;
    if (!items || !items.length) {
      videoSearchResultsBox.innerHTML = '<div class="hint">一致するYouTube動画が見つかりませんでした。</div>';
      return;
    }
    videoSearchResultsBox.innerHTML = '<div class="linglass-section-head"><b>YouTube検索結果</b>' +
      '<button type="button" class="link-btn" id="closeVideoSearchBtn">閉じる</button></div>' +
      items.slice(0, 8).map(function (it) {
        return '<div class="media-search-item">' +
          '<img class="yt-thumb-sm" src="' + esc(it.thumbnail || '') + '" alt="">' +
          '<div class="media-search-info"><b>' + esc(it.title) + '</b>' +
          '<span>' + esc(it.channel || '') + (it.duration ? ' · ' + esc(it.duration) : '') + '</span></div>' +
          '<button type="button" class="btn btn-primary btn-sm" data-play-yt="' + esc(it.videoId) + '" data-yt-title="' + esc(it.title) + '" data-yt-author="' + esc(it.channel || '') + '">視聴</button>' +
          '</div>';
      }).join('');
  }

  function handleVideoGo() {
    var raw = videoLinkInput ? videoLinkInput.value.trim() : '';
    if (!raw) { toast('YouTubeリンク・チャンネル・検索語を入力してください', 'error'); return; }
    var parsed = Core.extractYouTubeChannelInput(raw);
    if (parsed.type === 'videoId') {
      if (videoSearchResultsBox) videoSearchResultsBox.hidden = true;
      openYouTubeVideoById(parsed.value);
      return;
    }
    if (parsed.type === 'channelId' || parsed.type === 'handle') {
      toast('チャンネル情報を取得中…');
      API.resolveYouTubeChannel(raw).then(function (ch) {
        Store.addChannel(ch);
        renderVideoChannelShelves();
        toast('チャンネル「' + ch.title + '」を登録しました', 'good');
        return refreshSingleChannel(ch.channelId);
      }).catch(function (err) {
        toast(err.message || 'チャンネル取得に失敗しました', 'error');
      });
      return;
    }
    if (videoSearchResultsBox) {
      videoSearchResultsBox.hidden = false;
      videoSearchResultsBox.innerHTML = '<div class="hint">YouTubeで検索中…</div>';
    }
    API.searchYouTubeVideos(raw, 8).then(function (list) {
      renderVideoSearchResults(list);
    }).catch(function (err) {
      if (videoSearchResultsBox) {
        videoSearchResultsBox.hidden = false;
        videoSearchResultsBox.innerHTML = '<div class="hint">検索失敗: ' + esc(err.message) + '</div>';
      }
    });
  }

  function saveManualSubtitlesOnCurrentVideo() {
    var v = findSavedVideo(video.currentId);
    if (!v) return;
    var rawSub = videoSubInput ? videoSubInput.value.trim() : '';
    var cues = Core.parseSubtitles(rawSub);
    if (!cues.length) {
      toast('字幕テキストを入力してください', 'error');
      return;
    }
    Store.saveVideo(Object.assign({}, v, { cues: cues }));
    renderVideoTranscript();
    autoTranslateVideoCues(v.id);
    toast('字幕を反映しました', 'good');
  }

  function translateCurrentVideo() {
    var v = findSavedVideo(video.currentId);
    if (!v || !(v.cues || []).length) return;
    if (!hasAI()) {
      autoTranslateVideoCues(v.id);
      return;
    }
    var cues = v.cues.slice();
    var targetIdx = cues.map(function (_, i) { return i; });
    videoTranslateBtn.disabled = true;
    var prev = videoTranslateBtn.textContent;
    videoTranslateBtn.textContent = 'AI翻訳中…';
    var cursor = 0;

    function nextBatch() {
      if (cursor >= targetIdx.length) {
        Store.saveVideo(Object.assign({}, v, { cues: cues }));
        renderVideoTranscript();
        videoTranslateBtn.disabled = false;
        videoTranslateBtn.textContent = prev;
        toast('AI自然訳が完了しました', 'good');
        return;
      }
      var sliceIdx = targetIdx.slice(cursor, cursor + 25);
      cursor += 25;
      var texts = sliceIdx.map(function (i) { return cues[i].text; });
      API.translateLines(cfg(), texts, v.title).then(function (res) {
        (res || []).forEach(function (r) {
          var tIdx = sliceIdx[r.index];
          if (tIdx !== undefined && r.ja) cues[tIdx].ja = r.ja;
        });
        nextBatch();
      }).catch(function (err) {
        videoTranslateBtn.disabled = false;
        videoTranslateBtn.textContent = prev;
        toast(err.message, 'error', 4000);
      });
    }
    nextBatch();
  }

  function extractCurrentVideo() {
    var v = findSavedVideo(video.currentId);
    if (!v || !(v.cues || []).length) return;
    if (!hasAI()) {
      toast('重要表現のAI抽出は設定でGeminiまたはFreeLLMAPIを設定すると使えます', 'error', 3500);
      return;
    }
    videoExtractBtn.disabled = true;
    var prev = videoExtractBtn.textContent;
    videoExtractBtn.textContent = '抽出中…';
    API.extractUsefulPhrases(cfg(), v.cues.map(function (c) { return c.text; }), v.title)
      .then(function (items) {
        Store.saveVideo(Object.assign({}, v, { extracted: items }));
        renderVideoTranscript();
        toast(items.length + '件の重要表現を抽出しました', 'good');
      })
      .catch(function (err) { toast(err.message, 'error', 4000); })
      .then(function () {
        videoExtractBtn.disabled = false;
        videoExtractBtn.textContent = prev;
      });
  }

  /* ---------------- channel manager sheet ---------------- */
  function renderRegisteredChannels() {
    if (!chRegisteredList) return;
    var list = getRegisteredChannels();
    if (!list.length) {
      chRegisteredList.innerHTML = '<div class="deck-empty">登録チャンネルはありません。</div>';
      return;
    }
    chRegisteredList.innerHTML = list.map(function (ch) {
      return '<div class="media-saved-item">' +
        (ch.avatar ? '<img class="ch-avatar-sm" src="' + esc(ch.avatar) + '" alt="">' : '') +
        '<button type="button" class="media-saved-main" data-jump-channel="' + esc(ch.channelId) + '">' +
        '<b>' + esc(ch.title || ch.channelId) + '</b>' +
        '<span>' + esc(ch.handle || ch.channelId) + ' · 動画 ' + ((ch.videos || []).length) + '件</span>' +
        '</button>' +
        '<button type="button" class="icon-btn" data-remove-channel="' + esc(ch.channelId) + '" aria-label="削除"><svg><use href="#i-trash"/></svg></button>' +
        '</div>';
    }).join('');
  }

  function renderChannelSearchResults() {
    if (!chSearchResults) return;
    if (!chSearchList.length) {
      chSearchResults.innerHTML = '';
      return;
    }
    chSearchResults.innerHTML = chSearchList.map(function (ch, idx) {
      var exists = !!findChannel(ch.channelId);
      return '<div class="media-search-item">' +
        (ch.avatar ? '<img class="ch-avatar-sm" src="' + esc(ch.avatar) + '" alt="">' : '') +
        '<div class="media-search-info"><b>' + esc(ch.title) + '</b>' +
        '<span>' + esc([ch.handle, ch.subs].filter(Boolean).join(' · ')) + '</span></div>' +
        '<button type="button" class="btn btn-sm ' + (exists ? 'btn-ghost' : 'btn-primary') + '" data-add-channel-idx="' + idx + '"' + (exists ? ' disabled' : '') + '>' +
        (exists ? '登録済み' : '登録') + '</button>' +
        '</div>';
    }).join('');
  }

  function openChannelManager() {
    chSearchList = [];
    if (chSearchInput) chSearchInput.value = '';
    if (chSearchResults) chSearchResults.innerHTML = '';
    renderRegisteredChannels();
    openSheet(channelManagerSheet);
  }

  function handleChannelSearch() {
    var q = chSearchInput ? chSearchInput.value.trim() : '';
    if (!q) { toast('チャンネル名・@ハンドル・URLを入力してください', 'error'); return; }
    chSearchBtn.disabled = true;
    var prev = chSearchBtn.textContent;
    chSearchBtn.textContent = '検索中…';
    if (chSearchResults) chSearchResults.innerHTML = '<div class="hint">YouTubeからチャンネル検索中…</div>';

    var parsed = Core.extractYouTubeChannelInput(q);
    var task = (parsed.type === 'channelId' || parsed.type === 'handle' || parsed.type === 'videoId')
      ? API.resolveYouTubeChannel(q).then(function (ch) { return [ch]; })
      : API.searchYouTubeChannels(q, 8);

    task.then(function (list) {
      chSearchList = Array.isArray(list) ? list : [];
      if (!chSearchList.length) {
        chSearchResults.innerHTML = '<div class="hint">チャンネルが見つかりませんでした。@ハンドルやURLも試してください。</div>';
        return;
      }
      renderChannelSearchResults();
    }).catch(function (err) {
      if (chSearchResults) chSearchResults.innerHTML = '<div class="hint">検索エラー: ' + esc(err.message) + '</div>';
    }).then(function () {
      chSearchBtn.disabled = false;
      chSearchBtn.textContent = prev;
    });
  }

  /* ---------------- music mode (YouTube-first + Auto Lyrics & Translation) ---------------- */
  function getSavedSongs() {
    return Array.isArray(Store.state.songs) ? Store.state.songs : [];
  }

  function findSavedSong(id) {
    var list = getSavedSongs();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function findSongByYouTubeId(ytId) {
    if (!ytId) return null;
    var list = getSavedSongs();
    for (var i = 0; i < list.length; i++) {
      if (list[i].youtubeId === ytId) return list[i];
    }
    return null;
  }

  function renderMusicSavedList() {
    if (!musicSavedList) return;
    var list = getSavedSongs();
    if (!list.length) {
      musicSavedList.innerHTML = '<div class="deck-empty">上の検索バーから聴きたい曲やアーティスト名を入力してください。YouTube上の曲ならそのまま歌詞＋和訳付きで学習できます。</div>';
      return;
    }
    musicSavedList.innerHTML = '<div class="channel-mgr-subhead">保存済みの曲</div>' + list.map(function (s) {
      var unitCount = cards().filter(function (c) {
        return (c.tags || []).indexOf(s.title) !== -1;
      }).length;
      return '<div class="media-saved-item">' +
        (s.youtubeId
          ? '<button type="button" class="yt-thumb-play-btn" data-open-song="' + esc(s.id) + '" aria-label="再生">' +
            '<img class="yt-thumb-sm" src="https://i.ytimg.com/vi/' + esc(s.youtubeId) + '/mqdefault.jpg" alt="">' +
            '<span class="yt-thumb-play-ico" aria-hidden="true">▶</span></button>'
          : '') +
        '<button type="button" class="media-saved-main" data-open-song="' + esc(s.id) + '">' +
        '<b>' + esc(s.title) + (s.artist ? ' — ' + esc(s.artist) : '') + '</b>' +
        '<span>歌詞 ' + (s.lines || []).length + '行 · 登録単語 ' + unitCount + '枚</span>' +
        '</button>' +
        favButton(Store.isFavorite(s), 'data-fav-song="' + esc(s.id) + '"') +
        '<button type="button" class="icon-btn" data-del-song="' + esc(s.id) + '" aria-label="削除"><svg><use href="#i-trash"/></svg></button>' +
        '</div>';
    }).join('');
  }

  function openMusicMode() {
    study.active = false;
    paper.active = false;
    stopVideoSync();
    video.active = false;
    music.active = true;
    showMusicList();
    go('study');
  }

  function closeMusicMode() {
    stopMusicSync();
    music.active = false;
    syncMediaPlayerLayout();
    go('study');
  }

  function showMusicList() {
    stopMusicSync();
    music.view = 'list';
    if (musicHeaderTitle) musicHeaderTitle.textContent = '音楽モード（YouTube）';
    if (musicBackListBtn) musicBackListBtn.hidden = true;
    if (musicListView) musicListView.hidden = false;
    if (musicPlayerView) musicPlayerView.hidden = true;
    syncMediaPlayerLayout();
    renderMusicSavedList();
    showChart(chart.key);
  }

  /* ---- 曲一覧（Apple の公開ランキング。再生はYouTube） ---- */
  var CHARTS = [
    { key: 'fav', label: '★ お気に入り' },
    { key: 'top', label: '洋楽TOP', path: 'us/rss/topsongs/limit=24' },
    { key: 'pop', label: 'ポップ', path: 'us/rss/topsongs/limit=24/genre=14' },
    { key: 'hiphop', label: 'ヒップホップ', path: 'us/rss/topsongs/limit=24/genre=18' },
    { key: 'rock', label: 'ロック', path: 'us/rss/topsongs/limit=24/genre=21' },
    { key: 'rnb', label: 'R&B', path: 'us/rss/topsongs/limit=24/genre=15' },
    { key: 'jpop', label: 'J-POP', path: 'jp/rss/topsongs/limit=24/genre=27' }
  ];
  var chart = { key: 'top', cache: {}, busy: false };

  function showChart(key) {
    var def = CHARTS.filter(function (c) { return c.key === key; })[0] || CHARTS[1];
    var grid = $('#musicChartGrid');
    chart.key = def.key;
    $('#musicChartChips').innerHTML = CHARTS.map(function (c) {
      return '<button type="button" class="chip' + (c.key === def.key ? ' is-active' : '') + '" data-chart="' + c.key + '">' + esc(c.label) + '</button>';
    }).join('');
    if (def.key === 'fav') chart.cache.fav = Store.state.favorites.slice();
    var songs = chart.cache[def.key];
    if (songs && !songs.length) {
      grid.innerHTML = '<div class="hint">まだお気に入りがありません。曲の ☆ を押すとここに並びます。</div>';
      return;
    }
    if (songs) {
      grid.innerHTML = songs.map(function (song, i) {
        return '<div class="chart-item">' +
          '<button type="button" class="chart-card" data-song="' + i + '">' +
          '<img src="' + esc(song.art) + '" alt="" loading="lazy">' +
          '<b>' + esc(song.title) + '</b><span>' + esc(song.artist) + '</span></button>' +
          favButton(Store.isFavorite(song), 'data-fav="' + i + '"') +
          '</div>';
      }).join('');
      return;
    }
    grid.innerHTML = '<div class="hint">曲一覧を読み込み中…</div>';
    fetch('https://itunes.apple.com/' + def.path + '/json')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var list = Core.parseItunesChart(data);
        if (!list.length) throw new Error('empty');
        chart.cache[def.key] = list;
        if (chart.key === def.key) showChart(def.key);
      })
      .catch(function () {
        if (chart.key === def.key) grid.innerHTML = '<div class="hint">曲一覧を取得できませんでした。上の検索は使えます。</div>';
      });
  }

  function favButton(on, attr) {
    return '<button type="button" class="fav-btn' + (on ? ' is-on' : '') + '" ' + attr + ' aria-pressed="' + on + '" aria-label="お気に入り">' + (on ? '★' : '☆') + '</button>';
  }

  function savedAsFavorite(s) {
    return {
      title: s.title,
      artist: s.artist || '',
      youtubeId: s.youtubeId || '',
      art: s.youtubeId ? 'https://i.ytimg.com/vi/' + s.youtubeId + '/mqdefault.jpg' : ''
    };
  }

  function toggleFav(song) {
    var on = Store.toggleFavorite(song);
    toast(on ? '★ お気に入りに追加しました' : 'お気に入りから外しました', on ? 'good' : null, 1400);
    return on;
  }

  function playChartSong(song) {
    if (!song) return;
    if (song.youtubeId) {
      openMusicYouTubeVideo(song.youtubeId, { title: song.title, channel: song.artist });
      return;
    }
    if (chart.busy) return;
    chart.busy = true;
    toast('「' + song.title + '」を開いています…');
    API.searchYouTubeVideos(song.artist + ' ' + song.title + ' lyrics', 1).then(function (list) {
      if (!list.length) throw new Error('曲が見つかりませんでした');
      // 検索中に画面を離れたら開かない
      if (current === 'study' && music.active && music.view === 'list') {
        openMusicYouTubeVideo(list[0].videoId, { title: song.title, channel: song.artist });
      }
    }).catch(function (err) {
      toast(err.message, 'error');
    }).then(function () { chart.busy = false; });
  }

  function renderMusicControlsState() {
    if (musicToggleJaBtn) {
      musicToggleJaBtn.textContent = music.showJa ? '和訳 ON' : '和訳 OFF';
      musicToggleJaBtn.classList.toggle('is-on', !!music.showJa);
    }
    if (musicRepeatCueBtn) {
      musicRepeatCueBtn.classList.toggle('is-on', music.repeatCueIdx >= 0);
      musicRepeatCueBtn.textContent = music.repeatCueIdx >= 0 ? '🔁 リピート中' : '🔁 リピート';
    }
    if (musicSpeedBtn) {
      musicSpeedBtn.textContent = music.playbackRate + 'x';
    }
  }

  function renderMusicLyrics() {
    var s = findSavedSong(music.currentId);
    if (!s || !musicLyricsList) return;
    renderMusicControlsState();
    if (musicExtractedBox) musicExtractedBox.innerHTML = renderExtractedPhrases(s.extracted || []);

    var lines = s.lines || [];
    if (!lines.length) {
      musicLyricsList.innerHTML = '<div class="deck-empty">歌詞を読み込み中、または見つかりませんでした。「一覧へ」で手動LRC貼り付けも使えます。</div>';
      return;
    }
    musicLyricsList.innerHTML = lines.map(function (l, i) {
      var st = l.start != null ? l.start : l.time;
      var timeLabel = fmtSec(st);
      var activeCls = music.activeCueIdx === i ? ' is-current' : '';
      return '<div class="cue-row' + activeCls + '" data-lyric-idx="' + i + '">' +
        '<div class="cue-head">' +
        (timeLabel ? '<button type="button" class="cue-time" data-mseek="' + esc(st) + '">' + timeLabel + '</button>' : '<span class="cue-num">' + (i + 1) + '</span>') +
        '<button type="button" class="link-btn cue-explain-btn" data-lyric-explain="' + i + '">✨ 解説</button>' +
        '<button type="button" class="link-btn cue-add-expr" data-lyric-phrase="' + i + '">+表現</button>' +
        '</div>' +
        '<div class="cue-en">' + renderClickableTokens(l.text) + '</div>' +
        (music.showJa && l.ja ? '<div class="cue-ja">' + esc(l.ja) + '</div>' : '') +
        '</div>';
    }).join('');
  }

  function autoTranslateSongLines(songId) {
    var s = findSavedSong(songId);
    if (!s || !(s.lines || []).length) return Promise.resolve();
    var missingIdx = [];
    s.lines.forEach(function (l, i) { if (!l.ja && l.text) missingIdx.push(i); });
    if (!missingIdx.length) return Promise.resolve();
    if (musicLyricsStatus) musicLyricsStatus.textContent = '歌詞の和訳を取得中…';
    var myGen = music.translateGen;
    var doneCount = 0;
    return API.translateFreeBatch(
      missingIdx.map(function (i) { return s.lines[i].text; }),
      {
        shouldCancel: function () { return !music.active || music.translateGen !== myGen || music.currentId !== songId; },
        isPaused: function () { return !!(wordLookupSheet && isOpen(wordLookupSheet)); },
        onChunk: function (offset, slice) {
          if (!music.active || music.translateGen !== myGen) return;
          var cur = findSavedSong(songId);
          if (!cur) return;
          var updated = cur.lines.slice();
          for (var k = 0; k < slice.length; k++) {
            var idx = missingIdx[offset + k];
            if (idx !== undefined && slice[k]) {
              updated[idx] = Object.assign({}, updated[idx], { ja: slice[k] });
              doneCount++;
              if (music.active && music.currentId === songId) {
                updateCueJaDom(musicLyricsList, 'data-lyric-idx', idx, slice[k], music.showJa);
              }
            }
          }
          Store.saveSong(Object.assign({}, cur, { lines: updated }));
          if (music.active && music.currentId === songId && musicLyricsStatus) {
            musicLyricsStatus.textContent = '和訳取得中… (' + doneCount + '/' + missingIdx.length + '行)';
          }
        }
      }
    ).then(function () {
      var cur = findSavedSong(songId);
      if (cur && music.active && music.currentId === songId && musicLyricsStatus) {
        musicLyricsStatus.textContent = '歌詞・日本語訳あり（' + cur.lines.length + '行）';
      }
    }).catch(function () { /* noop */ });
  }

  function openMusicPlayer(id, autoFetchLyrics) {
    var s = findSavedSong(id);
    if (!s) return;
    stopMusicSync();
    music.view = 'player';
    music.currentId = s.id;
    music.autoScrollPaused = false;
    if (musicHeaderTitle) musicHeaderTitle.textContent = s.title;
    if (musicBackListBtn) musicBackListBtn.hidden = false;
    if (musicListView) musicListView.hidden = true;
    if (musicPlayerView) musicPlayerView.hidden = false;
    syncMediaPlayerLayout();
    if (musicScrollBody) musicScrollBody.scrollTop = 0;
    if (musicMetaHead) {
      musicMetaHead.innerHTML = '<b>' + esc(s.title) + '</b>' + (s.artist ? '<span>' + esc(s.artist) + '</span>' : '') +
        favButton(Store.isFavorite(s), 'data-fav-current');
    }
    music.ytController = mountYouTubeEmbed(musicEmbedWrap, s.youtubeId, function (ev) {
      if (!music.active || music.view !== 'player' || music.currentId !== s.id) return;
      if (ev.event === 'ready') {
        if (music.playbackRate !== 1 && music.ytController) {
          music.ytController.setPlaybackRate(music.playbackRate);
        }
      } else if (ev.event === 'autoplayBlocked') {
        toast('再生が始まらない場合は動画画面を直接タップしてください');
      } else if (ev.event === 'time' || ev.event === 'state') {
        var curSong = findSavedSong(music.currentId);
        if (curSong && curSong.lines) {
          handlePlayerCueSync(music, musicScrollBody, musicLyricsList, curSong.lines, 'data-lyric-idx', Number(ev.currentTime || 0), musicJumpCurrentBtn);
        }
      } else if (ev.event === 'error' && musicLyricsStatus) {
        musicLyricsStatus.textContent = '動画埋め込み制限 (コード ' + ev.code + ') ※歌詞の単語学習は利用できます';
      }
    });
    pushBackMarker();
    renderMusicLyrics();

    if (autoFetchLyrics || (s.youtubeId && !(s.lines || []).length)) {
      if (musicLyricsStatus) musicLyricsStatus.textContent = '歌詞と字幕を自動取得中…';
      API.fetchSmartMusicLyrics(s.youtubeId, s.title, s.artist).then(function (res) {
        var cur = findSavedSong(s.id);
        if (!cur) return;
        var nextLines = (res.cues && res.cues.length) ? res.cues : (cur.lines || []);
        var saved = Store.saveSong(Object.assign({}, cur, {
          title: cur.title === cur.youtubeId && res.title ? res.title : cur.title,
          artist: cur.artist || res.author || '',
          lines: nextLines
        }));
        if (musicHeaderTitle && music.currentId === saved.id) musicHeaderTitle.textContent = saved.title;
        if (music.active && music.currentId === saved.id) {
          renderMusicLyrics();
          var srcLabel = res.source === 'lrclib_synced' ? '同期歌詞' : (res.source === 'youtube_captions' ? 'YouTube字幕' : '歌詞');
          if (musicLyricsStatus) {
            musicLyricsStatus.textContent = nextLines.length ? (srcLabel + ' ' + nextLines.length + '行') : '歌詞が見つかりませんでした';
          }
          if (nextLines.length) autoTranslateSongLines(saved.id);
        }
      }).catch(function () {
        if (musicLyricsStatus && music.currentId === s.id) musicLyricsStatus.textContent = '歌詞を取得できませんでした';
      });
    } else if (s.lines && s.lines.length) {
      var needJa = s.lines.some(function (l) { return !l.ja; });
      if (needJa) autoTranslateSongLines(s.id);
      else if (musicLyricsStatus) musicLyricsStatus.textContent = '歌詞・和訳あり（' + s.lines.length + '行）';
    }
  }

  function openMusicYouTubeVideo(ytId, meta) {
    if (!ytId) return;
    var m = meta || {};
    var existing = findSongByYouTubeId(ytId);
    if (existing && existing.lines && existing.lines.length) {
      openMusicPlayer(existing.id, false);
      return;
    }
    var saved = Store.saveSong({
      id: existing ? existing.id : undefined,
      title: m.title || ytId,
      artist: m.channel || '',
      youtubeId: ytId,
      lines: []
    });
    openMusicPlayer(saved.id, true);
  }

  function handleMusicSearch() {
    var q = musicSearchInput ? musicSearchInput.value.trim() : '';
    if (!q) { toast('曲名やアーティスト名・YouTube URLを入力してください', 'error'); return; }
    var directVid = Core.extractYouTubeId(q);
    if (directVid && (/youtu\.be\/|youtube\.com\/|^[A-Za-z0-9_-]{11}$/.test(q))) {
      openMusicYouTubeVideo(directVid, { title: directVid, channel: '' });
      return;
    }
    musicSearchBtn.disabled = true;
    var prev = musicSearchBtn.textContent;
    musicSearchBtn.textContent = '検索中…';
    if (musicSearchResults) musicSearchResults.innerHTML = '<div class="hint">YouTubeから曲を検索中…</div>';

    API.searchYouTubeVideos(q, 12).then(function (list) {
      music.searchResults = Array.isArray(list) ? list : [];
      if (!music.searchResults.length) {
        musicSearchResults.innerHTML = '<div class="hint">見つかりませんでした。別の曲名や英語表記でも試してください。</div>';
        return;
      }
      musicSearchResults.innerHTML = music.searchResults.map(function (r, idx) {
        return '<div class="media-search-item">' +
          '<button type="button" class="yt-thumb-play-btn" data-pick-yt-music="' + idx + '" aria-label="聴く">' +
          '<img class="yt-thumb-sm" src="' + esc(r.thumbnail || '') + '" alt="">' +
          '<span class="yt-thumb-play-ico" aria-hidden="true">▶</span></button>' +
          '<div class="media-search-info"><b>' + esc(r.title) + '</b>' +
          '<span>' + esc(r.channel || '') + (r.duration ? ' · ' + esc(r.duration) : '') + '</span></div>' +
          '<button type="button" class="btn btn-primary btn-sm" data-pick-yt-music="' + idx + '">聴く</button>' +
          '</div>';
      }).join('');
    }).catch(function (err) {
      if (musicSearchResults) musicSearchResults.innerHTML = '<div class="hint">検索に失敗しました: ' + esc(err.message) + '</div>';
    }).then(function () {
      musicSearchBtn.disabled = false;
      musicSearchBtn.textContent = prev;
    });
  }

  function saveManualSong() {
    var raw = musicManualLyrics ? musicManualLyrics.value.trim() : '';
    var parsed = Core.parseLrc(raw);
    var lines = parsed.map(function (l, idx) {
      var next = parsed[idx + 1];
      return {
        start: l.time,
        end: next && typeof next.time === 'number' ? next.time : (typeof l.time === 'number' ? l.time + 5 : null),
        text: l.text,
        ja: l.ja || ''
      };
    });
    if (!lines.length) { toast('歌詞を入力してください', 'error'); return; }
    var title = (musicManualTitle && musicManualTitle.value.trim()) || '無題の曲';
    var artist = musicManualArtist ? musicManualArtist.value.trim() : '';
    var ytId = Core.extractYouTubeId(musicManualYtUrl ? musicManualYtUrl.value.trim() : '');
    var saved = Store.saveSong({ title: title, artist: artist, youtubeId: ytId, lines: lines });
    if (musicManualTitle) musicManualTitle.value = '';
    if (musicManualArtist) musicManualArtist.value = '';
    if (musicManualYtUrl) musicManualYtUrl.value = '';
    if (musicManualLyrics) musicManualLyrics.value = '';
    openMusicPlayer(saved.id, false);
    toast('曲を保存しました', 'good');
  }

  function translateCurrentSong() {
    var s = findSavedSong(music.currentId);
    if (!s || !(s.lines || []).length) return;
    if (!hasAI()) {
      autoTranslateSongLines(s.id);
      return;
    }
    var lines = s.lines.slice();
    var targetIdx = lines.map(function (_, i) { return i; });
    musicTranslateBtn.disabled = true;
    var prev = musicTranslateBtn.textContent;
    musicTranslateBtn.textContent = 'AI翻訳中…';
    var cursor = 0;

    function nextBatch() {
      if (cursor >= targetIdx.length) {
        Store.saveSong(Object.assign({}, s, { lines: lines }));
        renderMusicLyrics();
        musicTranslateBtn.disabled = false;
        musicTranslateBtn.textContent = prev;
        toast('AI自然訳が完了しました', 'good');
        return;
      }
      var sliceIdx = targetIdx.slice(cursor, cursor + 25);
      cursor += 25;
      var texts = sliceIdx.map(function (i) { return lines[i].text; });
      API.translateLines(cfg(), texts, s.title + (s.artist ? ' - ' + s.artist : '')).then(function (res) {
        (res || []).forEach(function (r) {
          var tIdx = sliceIdx[r.index];
          if (tIdx !== undefined && r.ja) lines[tIdx].ja = r.ja;
        });
        nextBatch();
      }).catch(function (err) {
        musicTranslateBtn.disabled = false;
        musicTranslateBtn.textContent = prev;
        toast(err.message, 'error', 4000);
      });
    }
    nextBatch();
  }

  function extractCurrentSong() {
    var s = findSavedSong(music.currentId);
    if (!s || !(s.lines || []).length) return;
    if (!hasAI()) {
      toast('重要表現のAI抽出は設定でGeminiまたはFreeLLMAPIを設定すると使えます', 'error', 3500);
      return;
    }
    musicExtractBtn.disabled = true;
    var prev = musicExtractBtn.textContent;
    musicExtractBtn.textContent = '抽出中…';
    API.extractUsefulPhrases(cfg(), s.lines.map(function (l) { return l.text; }), s.title)
      .then(function (items) {
        Store.saveSong(Object.assign({}, s, { extracted: items }));
        renderMusicLyrics();
        toast(items.length + '件の重要表現を抽出しました', 'good');
      })
      .catch(function (err) { toast(err.message, 'error', 4000); })
      .then(function () {
        musicExtractBtn.disabled = false;
        musicExtractBtn.textContent = prev;
      });
  }

  function stepMediaCue(stateObj, cues, dir) {
    if (!Array.isArray(cues) || !cues.length) return;
    var cur = stateObj.activeCueIdx >= 0 ? stateObj.activeCueIdx : 0;
    var next = Math.max(0, Math.min(cues.length - 1, stateObj.activeCueIdx < 0 ? 0 : cur + dir));
    stateObj.activeCueIdx = next;
    stateObj.autoScrollPaused = false;
    if (videoJumpCurrentBtn) videoJumpCurrentBtn.hidden = true;
    if (musicJumpCurrentBtn) musicJumpCurrentBtn.hidden = true;
    if (stateObj.repeatCueIdx >= 0) stateObj.repeatCueIdx = next;
    var st = cues[next].start != null ? cues[next].start : cues[next].time;
    if (stateObj.ytController && st != null && !isNaN(st)) {
      stateObj.ytController.seekTo(Number(st));
      stateObj.ytController.play();
    }
  }

  function cycleMediaSpeed(stateObj) {
    var speeds = [0.75, 1, 1.25, 0.5];
    var idx = speeds.indexOf(stateObj.playbackRate);
    var next = speeds[(idx + 1) % speeds.length];
    stateObj.playbackRate = next;
    if (stateObj.ytController) stateObj.ytController.setPlaybackRate(next);
  }

  function toggleMediaRepeat(stateObj, cues) {
    if (stateObj.repeatCueIdx >= 0) {
      stateObj.repeatCueIdx = -1;
      return;
    }
    if (!Array.isArray(cues) || !cues.length) return;
    var idx = stateObj.activeCueIdx >= 0 ? stateObj.activeCueIdx : 0;
    stateObj.repeatCueIdx = idx;
    var st = cues[idx].start != null ? cues[idx].start : cues[idx].time;
    if (stateObj.ytController && st != null && !isNaN(st)) {
      stateObj.ytController.seekTo(Number(st));
      stateObj.ytController.play();
    }
  }

  function syncProviderFields() {
    var own = $('#setAiMode').value === 'own';
    var p = setAiProvider.value || 'gemini';
    $('#providerRow').hidden = !own;
    if (geminiFields) geminiFields.hidden = !own || p !== 'gemini';
    $('#ownFields').hidden = !own || p === 'gemini';
    $('#testStatus').textContent = '';
    if (!own || p === 'gemini') return;
    var c = window.AIClient.getOwn(p);
    var def = window.AIClient.PROVIDERS[p].model;
    $('#ownBaseRow').hidden = p !== 'custom';
    $('#setOwnBase').value = c.baseUrl;
    $('#setOwnKey').value = c.key;
    $('#setOwnModel').value = c.model || def;
    $('#setOwnModel').placeholder = def || 'llama-3.3-70b-versatile など';
    $('#ownModelList').innerHTML = def ? '<option value="' + def + '"></option>' : '';
  }

  /* ---------------- shorts（縦スワイプ） ---------------- */
  var shorts = { gen: 0, observer: null, slide: null, ctrl: null, playing: false, slow: false, showJa: true, cues: {}, cue: -1, info: {} };

  function stopShortPlayer() {
    if (shorts.ctrl) shorts.ctrl.destroy();
    if (shorts.slide) shorts.slide.classList.remove('is-blocked');
    shorts.ctrl = shorts.slide = null;
    shorts.cue = -1;
    closeQuickWordBar();
  }

  /* ---- ショートの英語字幕（タップで単語を調べて登録） ---- */
  function shortCues() {
    return shorts.slide ? shorts.cues[shorts.slide.getAttribute('data-short')] : null;
  }

  function paintShortCue(idx) {
    var cues = shortCues();
    var cue = cues && cues[idx];
    if (!cue) return;
    shorts.cue = idx;
    $('.short-en', shorts.slide).innerHTML = renderClickableTokens(cue.text);
    $('.short-ja', shorts.slide).textContent = shorts.showJa ? (cue.ja || '') : '';
  }

  function syncShortCue(time) {
    var cues = shortCues();
    if (!cues || !cues.length) return;
    var idx = 0;
    while (idx + 1 < cues.length && cues[idx + 1].start <= time + 0.15) idx++;
    if (idx !== shorts.cue) paintShortCue(idx);
  }

  function shortCues(id) {
    return Subtitles.fetchCached(id).then(function (hit) {
      if (hit) return hit.cues;
      if (!API.canAutoFetchCaptions()) return [];
      return API.fetchYouTubeCaptions(id).then(function (cap) { return (cap && cap.cues) || []; });
    });
  }

  function loadShortCaptions(slide) {
    var id = slide.getAttribute('data-short');
    var en = $('.short-en', slide);
    function show() {
      if (shorts.slide !== slide) return;
      if (!shorts.cues[id].length) {
        // 字幕データが無い動画はタイトルと手入力で単語を拾う
        var title = (shorts.info[id] || {}).title || '';
        en.innerHTML = renderClickableTokens(title);
        $('.short-ja', slide).innerHTML = '字幕データなし。タイトルの単語をタップするか、聞こえた単語を入力:' +
          '<form class="short-lookup"><input type="text" lang="en" aria-label="調べる英単語" placeholder="英単語" autocomplete="off" autocapitalize="off"><button type="submit" class="ctrl-chip">調べる</button></form>';
        return;
      }
      paintShortCue(Math.max(0, shorts.cue));
    }
    if (!shorts.cues[id]) en.textContent = '英語字幕を取得中…';
    var got = shorts.cues[id]
      ? Promise.resolve(shorts.cues[id])
      : shortCues(id);
    got.then(function (cues) {
      shorts.cues[id] = cues;
      show();
      var missing = cues.filter(function (c) { return !c.ja && c.text; });
      if (!missing.length) return;
      return API.translateFreeBatch(missing.map(function (c) { return c.text; }), {
        shouldCancel: function () { return shorts.slide !== slide; },
        onChunk: function (offset, slice) {
          slice.forEach(function (ja, k) { if (ja && missing[offset + k]) missing[offset + k].ja = ja; });
          show();
        }
      });
    }).catch(function () {
      if (shorts.slide === slide && !shorts.cues[id]) en.textContent = '字幕を取得できませんでした';
    });
  }

  function stopShorts() {
    shorts.gen++;
    if (shorts.observer) shorts.observer.disconnect();
    shorts.observer = null;
    stopShortPlayer();
    if (shortsFeed) shortsFeed.innerHTML = '';
  }

  // iframeは表示中の1本だけ作る
  function playShort(slide) {
    if (shorts.slide === slide) return;
    stopShortPlayer();
    shorts.slide = slide;
    shorts.playing = false;
    var ctrl = mountYouTubeEmbed($('.short-player', slide), slide.getAttribute('data-short'), function (ev) {
      if (ev.currentTime !== undefined && ev.event !== 'ready') syncShortCue(Number(ev.currentTime) || 0);
      if (ev.event === 'ready') {
        ctrl.play();
        if (shorts.slow) ctrl.setPlaybackRate(0.75);
      } else if (ev.event === 'state') {
        shorts.playing = ev.state === 1;
        if (ev.state === 0) { ctrl.seekTo(0); ctrl.play(); }
      } else if (ev.event === 'autoplayBlocked' || ev.event === 'error') {
        slide.classList.add('is-blocked'); // プレーヤーを直接タップできるようにする
      }
    });
    shorts.ctrl = ctrl;
    syncShortButtons();
    loadShortCaptions(slide);
  }

  function syncShortButtons() {
    $$('[data-short-slow]', shortsFeed).forEach(function (b) { b.setAttribute('aria-pressed', String(shorts.slow)); });
    $$('[data-short-ja]', shortsFeed).forEach(function (b) { b.setAttribute('aria-pressed', String(shorts.showJa)); });
  }

  function renderShorts(list) {
    if (!list.length) {
      shortsFeed.innerHTML = '<div class="deck-empty">ショート動画を取得できませんでした。通信状況と登録チャンネルを確認してください。</div>';
      return;
    }
    list.forEach(function (v) { shorts.info[v.videoId] = v; });
    shortsFeed.innerHTML = list.map(function (v) {
      return '<article class="short-slide" data-short="' + esc(v.videoId) + '">' +
        '<div class="short-stage">' +
        '<img src="https://i.ytimg.com/vi/' + esc(v.videoId) + '/hqdefault.jpg" alt="" loading="lazy">' +
        '<div class="short-player"></div>' +
        '<button type="button" class="short-tap" aria-label="再生・一時停止"></button>' +
        '</div>' +
        '<div class="short-info">' +
        '<div class="short-caption"><p class="short-en" lang="en"></p><p class="short-ja"></p></div>' +
        '<div class="short-tools">' +
        '<button type="button" class="ctrl-chip" data-short-repeat>🔁 もう一度</button>' +
        '<button type="button" class="ctrl-chip" data-short-slow aria-pressed="false">🐢 ゆっくり</button>' +
        '<button type="button" class="ctrl-chip" data-short-ja aria-pressed="true">和訳</button>' +
        '<button type="button" class="ctrl-chip" data-short-study>📖 全文</button>' +
        '</div>' +
        '<b>' + esc(v.title) + '</b><span>' + esc(v.author || '') + '</span></div>' +
        '</article>';
    }).join('');
    shorts.observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.intersectionRatio >= 0.6) playShort(en.target); });
    }, { root: shortsFeed, threshold: 0.6 });
    $$('.short-slide', shortsFeed).forEach(function (s) { shorts.observer.observe(s); });
  }

  function showShorts() {
    stopVideoSync();
    video.view = 'shorts';
    if (videoHeaderTitle) videoHeaderTitle.textContent = 'ショート';
    if (videoBackListBtn) videoBackListBtn.hidden = false;
    videoListView.hidden = true;
    videoShortsView.hidden = false;
    syncMediaPlayerLayout();
    pushBackMarker();
    shortsFeed.innerHTML = '<div class="deck-empty">ショート動画を読み込み中…</div>';
    var gen = shorts.gen;
    Promise.all(getRegisteredChannels().map(function (ch) {
      return API.fetchChannelShorts(ch.channelId).catch(function () { return []; });
    })).then(function (lists) {
      if (gen !== shorts.gen) return;
      var list = Core.mergeShorts(lists);
      // 字幕がある動画を先に並べる（調べきれなくても6秒で表示する）
      var probe = pool(list, 6, function (v) {
        if (shorts.cues[v.videoId] || gen !== shorts.gen) return Promise.resolve();
        return shortCues(v.videoId).then(function (cues) {
          shorts.cues[v.videoId] = cues;
        }).catch(function () {});
      });
      Promise.race([probe, new Promise(function (done) { setTimeout(done, 6000); })]).then(function () {
        if (gen !== shorts.gen) return;
        function rank(v) { return (shorts.cues[v.videoId] || []).length ? 0 : 1; }
        renderShorts(list.slice().sort(function (a, b) { return rank(a) - rank(b); }));
      });
    });
  }

  /* ---------------- settings ---------------- */
  function applyAiQuickPaste(rawText, runTest) {
    var raw = String(rawText !== undefined ? rawText : (setAiQuickPaste ? setAiQuickPaste.value : '') || '').trim();
    if (!raw) {
      if (aiQuickPasteStatus) aiQuickPasteStatus.textContent = 'BASE_URL=... と API_KEY=... を貼り付けてください。';
      return false;
    }
    var parsed = Core.parseAiEnvPaste(raw);
    if (!parsed.matched) {
      if (aiQuickPasteStatus) aiQuickPasteStatus.textContent = '認識できませんでした（例: BASE_URL=http://127.0.0.1:31415/v1 / API_KEY=...）。';
      return false;
    }
    var curProvider = (setAiProvider && setAiProvider.value) || cfg().aiProvider || 'auto';
    var useGemini = parsed.provider === 'gemini' || (!parsed.provider && curProvider !== 'freellmapi');
    if (useGemini) {
      if (setAiProvider) setAiProvider.value = 'gemini';
      if (parsed.apiKey && setKey) setKey.value = parsed.apiKey;
      if (parsed.model && setModel) setModel.value = API.normalizeModel(parsed.model);
    } else {
      if (setAiProvider) setAiProvider.value = 'freellmapi';
      if (parsed.baseUrl && setFreeLlmUrl) setFreeLlmUrl.value = parsed.baseUrl;
      if (parsed.apiKey && setFreeLlmKey) setFreeLlmKey.value = parsed.apiKey;
      if (parsed.model && setFreeLlmModel) setFreeLlmModel.value = parsed.model;
    }
    syncProviderFields();
    readSettings();
    var summary = [];
    if (useGemini) summary.push('Gemini');
    else summary.push('FreeLLMAPI');
    if (parsed.baseUrl) summary.push('URL設定済');
    if (parsed.apiKey) summary.push('キー設定済');
    if (aiQuickPasteStatus) aiQuickPasteStatus.textContent = '反映しました: ' + summary.join(' / ');
    if (runTest) handleTestKey();
    return true;
  }

  function fillSettings() {
    var savedAi = cfg().aiProvider || 'auto';
    $('#setAiMode').value = savedAi === 'auto' ? 'auto' : 'own';
    setAiProvider.value = savedAi === 'auto' ? 'gemini' : savedAi;
    setKey.value = cfg().geminiKey || '';
    setModel.value = API.normalizeModel(cfg().geminiModel || API.DEFAULT_MODEL);
    if (setFreeLlmUrl) setFreeLlmUrl.value = cfg().freeLlmBaseUrl || API.DEFAULT_FREELM_URL;
    if (setFreeLlmKey) setFreeLlmKey.value = cfg().freeLlmKey || '';
    if (setFreeLlmModel) setFreeLlmModel.value = cfg().freeLlmModel || API.DEFAULT_FREELM_MODEL;
    if (aiQuickPasteStatus) aiQuickPasteStatus.textContent = '';
    syncProviderFields();
    setAutoEnrich.checked = !!cfg().autoEnrich;
    if (setAutoCategorize) setAutoCategorize.checked = !!cfg().autoCategorize;
    if (editorAutoCat) editorAutoCat.checked = !!cfg().autoCategorize;
    setAutoAudio.checked = !!cfg().autoAudio;
    setShowIpa.checked = !!cfg().showIpa;
    setSessionSize.value = cfg().sessionSize;
    setUiMode.value = isDopa() ? 'dopa' : 'normal';
    $('#setQuizSeconds').value = String(cfg().quizSeconds || 8);
    updateStorageInfo();
  }

  function readSettings() {
    var size = parseInt(setSessionSize.value, 10);
    if (!size) size = 20;
    size = clamp(size, 5, 100);
    setSessionSize.value = size;
    var autoCat = setAutoCategorize ? setAutoCategorize.checked : !!cfg().autoCategorize;
    if (editorAutoCat) editorAutoCat.checked = autoCat;
    var model = API.normalizeModel(setModel.value);
    setModel.value = model;
    var provider = $('#setAiMode').value === 'own' ? setAiProvider.value : 'auto';
    Store.setSettings({
      aiProvider: provider,
      geminiKey: setKey.value.trim(),
      geminiModel: model,
      freeLlmBaseUrl: setFreeLlmUrl ? (setFreeLlmUrl.value.trim() || API.DEFAULT_FREELM_URL) : cfg().freeLlmBaseUrl,
      freeLlmKey: setFreeLlmKey ? setFreeLlmKey.value.trim() : cfg().freeLlmKey,
      freeLlmModel: setFreeLlmModel ? (setFreeLlmModel.value.trim() || API.DEFAULT_FREELM_MODEL) : cfg().freeLlmModel,
      autoEnrich: setAutoEnrich.checked,
      autoCategorize: autoCat,
      autoAudio: setAutoAudio.checked,
      showIpa: setShowIpa.checked,
      sessionSize: size,
      uiMode: setUiMode.value === 'dopa' ? 'dopa' : 'normal',
      quizSeconds: parseInt($('#setQuizSeconds').value, 10) || 8
    });
    syncMode();
  }

  function updateStorageInfo() {
    if (!storageInfo) return;
    storageInfo.textContent = cards().length + '枚のカード / ' + fmtBytes(Store.storageBytes()) + ' をこの端末に保存中';
  }

  function handleTestKey() {
    readSettings();
    if (!hasAI()) {
      $('#testStatus').textContent = cfg().aiProvider === 'auto' ? 'おまかせAIは準備中です。' : 'APIキー（カスタムは Base URL とモデル名）を入力してください。';
      return;
    }
    testKey.disabled = true;
    var prev = testKey.textContent;
    testKey.textContent = 'テスト中…';
    $('#testStatus').textContent = '';
    API.testAI(cfg()).then(function (reply) {
      $('#testStatus').textContent = '✅ 接続OK（' + String(reply).slice(0, 40) + '）';
    }).catch(function (err) {
      $('#testStatus').textContent = '❌ ' + err.message;
    }).then(function () {
      testKey.disabled = false;
      testKey.textContent = prev;
    });
  }

  function handleAddPreset() {
    var added = Store.addPreset();
    renderHome();
    updateStorageInfo();
    if (added.length) toast(added.length + '枚の初期単語を追加しました', 'good');
    else toast('追加する単語はありません（すべて登録済み）');
  }

  function handleEnrichAll() {
    if (!hasAI()) {
      toast('設定でGeminiまたはFreeLLMAPIを設定してください', 'error', 4000);
      return;
    }
    var targets = cards().filter(function (c) {
      return !c.meaning || (Core.isEnglishTerm(c.term) && (!c.example || !c.exampleJa));
    });
    if (!targets.length) { toast('補完が必要なカードはありません', 'good'); return; }
    if (targets.length > 40 && !confirm(targets.length + '枚をAIで補完します。APIの無料枠を消費します。続行しますか？')) return;

    enrichAllBtn.disabled = true;
    var prev = enrichAllBtn.textContent;
    enrichAllBtn.textContent = '補完中…';
    toast(targets.length + '枚をAIで補完しています…', null, 4000);

    enrichCards(targets, { overwriteExample: false, track: false }).then(function () {
      enrichAllBtn.disabled = false;
      enrichAllBtn.textContent = prev;
      updateStorageInfo();
      toast('補完が完了しました。デッキで確認してください。', 'good', 3500);
    });
  }

  function handleExport() {
    var data = Store.exportData();
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'lexiweave-' + Core.todayKey() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('エクスポートしました', 'good');
  }

  function handleImportClick() { importFile.click(); }

  function handleImportFile() {
    var file = importFile.files && importFile.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var rawText = String(reader.result || '').replace(/^\ufeff/, '');
        var isJson = /\.json$/i.test(file.name) || /^[\s]*[\[{]/.test(rawText);
        if (isJson) {
          var data = JSON.parse(rawText);
          var list = Array.isArray(data) ? data : data.cards;
          if (!Array.isArray(list)) throw new Error('cards 配列が見つかりません');
          if (!confirm(list.length + '枚のカードを読み込みます（重複はスキップ）。よろしいですか？')) return;
          var res = Store.importData(data, 'merge');
          renderHome();
          updateStorageInfo();
          if (isOpen(deckSheet)) renderDeck();
          toast(res.imported + '枚をインポートしました（' + res.skipped + '枚スキップ）', 'good', 3500);
        } else {
          var autoCat = !!cfg().autoCategorize;
          var parsedText = Core.parseText(rawText, { autoCategorize: autoCat });
          if (!parsedText.items.length) throw new Error('読み込める行が見つかりませんでした');
          var guessedSub = autoCat ? Core.guessSubject(parsedText.items) : '';
          Store.mergeChoices(parsedText.items);
          var fresh = parsedText.items.filter(function (it) { return !Store.termExists(it.term); });
          var genreSet = Object.create(null);
          parsedText.items.forEach(function (it) {
            (it.tags || []).forEach(function (t) { genreSet[t] = true; });
          });
          var genreCount = Object.keys(genreSet).length;
          var msg = parsedText.items.length + '枚のカード' +
            (guessedSub ? '（教科: ' + guessedSub + '）' : '') +
            (genreCount ? '（単元 ' + genreCount + '件）' : '') +
            'を読み込みます（新規 ' + fresh.length + '枚）。よろしいですか？';
          if (!confirm(msg)) return;
          var added = Store.addCards(fresh.map(function (it) {
            return { term: it.term, meaning: it.meaning, subject: guessedSub, tags: it.tags, choices: it.choices, source: 'import' };
          }));
          renderHome();
          updateStorageInfo();
          if (isOpen(deckSheet)) renderDeck();
          var skippedCount = parsedText.items.length - added.length;
          toast(added.length + '枚をインポートしました' + (skippedCount ? '（' + skippedCount + '枚は登録済み）' : ''), 'good', 3500);
        }
      } catch (err) {
        toast('読み込めません: ' + err.message, 'error', 4500);
      } finally {
        importFile.value = '';
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function handleReset() {
    if (!confirm('この端末のカード・設定・学習履歴をすべて削除します(ログアウトします。クラウドの単語帳は残ります)。よろしいですか？')) return;
    if (window.CloudSync) window.CloudSync.onReset();
    Store.resetAll();
    if (study.active) endStudy(true);
    activity = [];
    parsed = { items: [], skipped: [] };
    editorInput.value = '';
    closeAllSheets();
    fillSettings();
    renderHome();
    go('home');
    toast('すべて削除しました', 'good');
  }

  /* ---------------- deck + edit ---------------- */
  var deckGenre = 'all';
  var deckGrouped = true;
  var deckShowAll = false;
  var deckSelecting = false;
  var deckSelected = Object.create(null);
  var lastDeckFilteredIds = [];
  var deckSubjectIds = Object.create(null);

  function selectedDeckIds() {
    var exists = Object.create(null);
    cards().forEach(function (c) { exists[c.id] = true; });
    return Object.keys(deckSelected).filter(function (id) { return deckSelected[id] && exists[id]; });
  }

  function updateDeckSelectBar() {
    if (deckSelectToggle) {
      deckSelectToggle.textContent = deckSelecting ? '選択を終了' : '選択して削除';
    }
    if (!deckSelectBar) return;
    deckSelectBar.hidden = !deckSelecting;
    if (!deckSelecting) return;
    var ids = selectedDeckIds();
    var count = ids.length;
    if (deckSelectCount) deckSelectCount.textContent = count + '件選択中';
    if (deckDeleteSelected) {
      deckDeleteSelected.disabled = count === 0;
      deckDeleteSelected.textContent = count ? '選択を削除（' + count + '）' : '選択を削除';
    }
  }

  function openDeckSheet() {
    deckSearch.value = '';
    deckGenre = 'all';
    deckShowAll = false;
    deckSelecting = false;
    deckSelected = Object.create(null);
    renderDeck();
    openSheet(deckSheet);
  }

  function renderDeckItem(c) {
    var st = statusOf(c);
    var star = c.starred ? '<span class="deck-star" aria-label="スター">★</span>' : '';
    var isSel = deckSelecting && !!deckSelected[c.id];
    var check = deckSelecting
      ? '<span class="deck-check" aria-hidden="true">' + (isSel ? '✓' : '') + '</span>'
      : '';
    return '<button class="deck-item' + (deckSelecting ? ' is-selecting' : '') + (isSel ? ' is-selected' : '') + '" data-id="' + esc(c.id) + '">' +
      check +
      star +
      '<span class="deck-item-main">' +
      '<span class="deck-item-term">' + esc(c.term) + '</span>' +
      '<span class="deck-item-meaning">' + esc(c.meaning || '意味なし') + '</span>' +
      '</span>' +
      '<span class="deck-item-tags">' + tagsHtml((c.tags || []).slice(0, 1)) + '</span>' +
      '<span class="status-badge ' + st.cls + '">' + st.label + '</span>' +
      '</button>';
  }

  function renderDeckGenreChips() {
    if (!deckGenreChips) return;
    var allCards = cards();
    var summary = Core.subjectSummary(allCards, Date.now());
    var starredCount = allCards.filter(function (c) { return !!c.starred; }).length;
    if (deckGenre !== 'all' && deckGenre !== '__starred__') {
      var parsedF = Core.parseFilter(deckGenre);
      if (parsedF.kind === 'subject') {
        var validSub = parsedF.subjectKey === '__none__'
          ? summary.uncategorized.total > 0
          : summary.list.some(function (s) { return s.subject === parsedF.subject; });
        if (!validSub) deckGenre = 'all';
      } else {
        deckGenre = 'all';
      }
    } else if (deckGenre === '__starred__' && starredCount === 0) {
      deckGenre = 'all';
    }

    var html = '<button type="button" class="chip' + (deckGenre === 'all' ? ' is-active' : '') + '" data-deck-tag="all">' +
      '<span>すべて</span><b>' + allCards.length + '</b></button>';
    if (starredCount > 0) {
      html += '<button type="button" class="chip' + (deckGenre === '__starred__' ? ' is-active' : '') + '" data-deck-tag="__starred__">' +
        '<span>★ スター</span><b>' + starredCount + '</b></button>';
    }
    summary.list.forEach(function (s) {
      html += '<button type="button" class="chip' + (deckGenre === s.filterTag ? ' is-active' : '') + '" data-deck-tag="' + esc(s.filterTag) + '">' +
        '<span>' + esc(s.subject) + '</span><b>' + s.total + '</b></button>';
    });
    if (summary.uncategorized.total > 0) {
      html += '<button type="button" class="chip' + (deckGenre === 'subject:__none__' ? ' is-active' : '') + '" data-deck-tag="subject:__none__">' +
        '<span>未分類</span><b>' + summary.uncategorized.total + '</b></button>';
    }
    deckGenreChips.innerHTML = html;
  }

  function renderDeck() {
    renderDeckGenreChips();
    if (deckViewToggle) {
      deckViewToggle.textContent = deckGrouped ? '新着順に切替' : '教科別に切替';
    }

    var q = deckSearch.value.trim().toLowerCase();
    var list = cards().filter(function (c) {
      if (!Core.matchesTag(c, deckGenre)) return false;
      if (!q) return true;
      var hay = (c.term + ' ' + c.meaning + ' ' + (c.subject || '') + ' ' + (c.tags || []).join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });

    if (!list.length) {
      lastDeckFilteredIds = [];
      deckSubjectIds = Object.create(null);
      deckList.innerHTML = '<div class="deck-empty">' + (cards().length ? '見つかりませんでした' : 'カードがまだありません') + '</div>';
      updateDeckSelectBar();
      return;
    }

    lastDeckFilteredIds = list.map(function (c) { return c.id; });
    deckSubjectIds = Object.create(null);

    var maxShow = deckShowAll ? list.length : 300;
    var html = '';

    if (deckGrouped) {
      var groups = Core.groupCardsBySubject(list, { now: Date.now(), filter: 'all' });
      var shown = 0;
      for (var i = 0; i < groups.length; i++) {
        if (shown >= maxShow) break;
        var s = groups[i];
        deckSubjectIds[s.subjectKey] = s.cards.map(function (c) { return c.id; });
        var selectSubBtn = deckSelecting
          ? '<button type="button" class="deck-group-btn" data-select-subject="' + esc(s.subjectKey) + '">全選択</button>'
          : '';
        var renameSubBtn = deckSelecting ? '' : '<button type="button" class="deck-group-btn" data-rename-subject="' + esc(s.subjectKey) + '" data-subject-label="' + esc(s.rawSubject) + '">名前変更</button>';
        var studySubBtn = deckSelecting ? '' : '<button type="button" class="deck-group-btn is-primary" data-study-tag="' + esc(s.filterTag) + '"' +
          (s.ready === 0 ? ' disabled' : '') + '>学習</button>';

        var showUnits = s.units.length > 1 || (s.units.length === 1 && !s.units[0].isUncategorized);
        var bodyHtml = '';
        if (showUnits) {
          for (var uIdx = 0; uIdx < s.units.length; uIdx++) {
            if (shown >= maxShow) break;
            var u = s.units[uIdx];
            var take = Math.min(u.cards.length, maxShow - shown);
            shown += take;
            var uRenameBtn = (deckSelecting || u.isUncategorized) ? '' :
              '<button type="button" class="deck-group-btn" data-rename-tag="' + esc(u.rawTag) + '">単元名変更</button>';
            var uStudyBtn = deckSelecting ? '' : '<button type="button" class="deck-group-btn is-primary" data-study-tag="' + esc(u.filterTag) + '"' +
              (u.ready === 0 ? ' disabled' : '') + '>学習</button>';
            bodyHtml += '<div class="deck-unit-head">' +
              '<span class="deck-unit-title">' + esc(u.isUncategorized ? u.tag : '#' + u.tag) + ' <small>(' + u.total + ')</small></span>' +
              '<span class="deck-group-actions">' + uRenameBtn + uStudyBtn + '</span>' +
              '</div>' +
              u.cards.slice(0, take).map(renderDeckItem).join('');
          }
        } else {
          var takeAll = Math.min(s.cards.length, maxShow - shown);
          shown += takeAll;
          bodyHtml = s.cards.slice(0, takeAll).map(renderDeckItem).join('');
        }

        html += '<details class="deck-group" open>' +
          '<summary class="deck-group-head">' +
          '<span class="deck-group-info">' +
          '<span class="deck-group-title">' + esc(s.subject) + '</span>' +
          '<span class="deck-group-meta">' + s.total + '枚 · 習得 ' + s.known + '</span>' +
          '</span>' +
          '<span class="deck-group-actions">' + selectSubBtn + renameSubBtn + studySubBtn + '</span>' +
          '</summary>' +
          '<div class="deck-group-body">' +
          bodyHtml +
          '</div></details>';
      }
    } else {
      html = list.slice(0, maxShow).map(renderDeckItem).join('');
    }

    if (list.length > maxShow) {
      html += '<button type="button" class="btn btn-ghost btn-sm btn-block deck-more-btn" data-deck-more>' +
        'すべて表示（全' + list.length + '枚）</button>';
    }
    deckList.innerHTML = html;
    updateDeckSelectBar();
  }

  function openEdit(id) {
    var c = Store.findCard(id);
    if (!c) return;
    closeSheet(deckSheet);
    editId.value = c.id;
    editTerm.value = c.term;
    editMeaning.value = c.meaning || '';
    editDefinition.value = c.definition || '';
    editReading.value = c.reading || '';
    editExample.value = c.example || '';
    editExampleJa.value = c.exampleJa || '';
    if (editSubject) editSubject.value = c.subject || '';
    editTags.value = (c.tags || []).join(', ');
    editNote.value = c.note || '';
    $('#editChoices').value = (c.choices || []).join('\n');
    var metaText = '状態: ' + statusOf(c).label;
    if (c.reps) {
      metaText += ' / 学習' + c.reps + '回 / ○' + (c.streak || 0) + ' / ×' + (c.lapses || 0);
    }
    editMeta.textContent = metaText + ' / 次回: ' + dueText(c);
    if (editAiProposalBox) { editAiProposalBox.hidden = true; editAiProposalBox.innerHTML = ''; }
    openSheet(editSheet);
  }

  var editProposalList = [];
  var editorProposalList = [];

  function runEditAiCheck() {
    if (!hasAI()) {
      toast('AIチェックを使うには設定でAIを設定してください', 'error', 3500);
      return;
    }
    if (!editTerm.value.trim()) { toast('表面（単語・問題）を入力してください', 'error'); return; }
    if (editAiCheckBtn) {
      editAiCheckBtn.disabled = true;
      editAiCheckBtn.textContent = 'AIで確認中…';
    }
    if (editAiProposalBox) {
      editAiProposalBox.hidden = false;
      editAiProposalBox.innerHTML = '<div class="hint">登録内容の正確さをチェックしています（自動変更はしません）…</div>';
    }
    API.reviewCard(cfg(), {
      term: editTerm.value,
      meaning: editMeaning.value,
      reading: editReading.value,
      example: editExample.value,
      exampleJa: editExampleJa.value,
      note: editNote.value
    }).then(function (res) {
      editProposalList = res.suggestions || [];
      if (!editAiProposalBox) return;
      if (!editProposalList.length) {
        editAiProposalBox.innerHTML = '<div class="ai-proposal-verdict">✓ ' + esc(res.verdict || '内容は正確で問題ありません') + '</div>';
        return;
      }
      editAiProposalBox.innerHTML =
        '<div class="ai-proposal-head">' +
        '<span class="ai-proposal-verdict">' + esc(res.verdict) + '</span>' +
        '<button type="button" class="btn btn-primary btn-sm" data-apply-edit-all>すべて反映</button>' +
        '</div>' +
        editProposalList.map(function (s, idx) {
          return '<div class="ai-proposal-item">' +
            '<span class="ai-proposal-label">' + esc(s.label) + '</span>' +
            '<div class="ai-proposal-diff">' +
            (s.current ? '<span class="ai-proposal-old">' + esc(s.current) + '</span>' : '<span class="muted">（現在空欄）</span>') +
            '<span class="ai-proposal-new">→ ' + esc(s.proposed) + '</span>' +
            '</div>' +
            (s.reason ? '<div class="ai-proposal-reason">' + esc(s.reason) + '</div>' : '') +
            '<div class="ai-proposal-actions"><button type="button" class="btn btn-ghost btn-sm" data-apply-edit-idx="' + idx + '">フォームに反映</button></div>' +
            '</div>';
        }).join('') +
        '<p class="hint">※「反映」を押しても「保存」を押すまで確定されません。</p>';
    }).catch(function (err) {
      if (editAiProposalBox) editAiProposalBox.innerHTML = '<div class="hint">確認失敗: ' + esc((err && err.message) || 'エラー') + '</div>';
    }).then(function () {
      if (editAiCheckBtn) {
        editAiCheckBtn.disabled = false;
        editAiCheckBtn.innerHTML = '<svg><use href="#i-spark"/></svg><span>AIで内容をチェック・提案</span>';
      }
    });
  }

  function applyEditSuggestion(s) {
    if (!s) return;
    if (s.field === 'term' && editTerm) editTerm.value = s.proposed;
    else if (s.field === 'meaning' && editMeaning) editMeaning.value = s.proposed;
    else if (s.field === 'reading' && editReading) editReading.value = s.proposed;
    else if (s.field === 'example' && editExample) editExample.value = s.proposed;
    else if (s.field === 'exampleJa' && editExampleJa) editExampleJa.value = s.proposed;
    else if (s.field === 'note' && editNote) editNote.value = s.proposed;
  }

  function runEditorAiCheck() {
    if (!hasAI()) {
      toast('AIチェックを使うには設定でAIを設定してください', 'error', 3500);
      return;
    }
    var items = mergedParsedItems();
    if (!items.length) {
      toast('チェックする行を上のメモ欄に入力してください', 'error');
      return;
    }
    if (editorAiCheckBtn) {
      editorAiCheckBtn.disabled = true;
      editorAiCheckBtn.textContent = '確認中…';
    }
    if (editorAiProposalBox) {
      editorAiProposalBox.hidden = false;
      editorAiProposalBox.innerHTML = '<div class="hint">入力内容に誤り・誤訳がないか確認しています（自動変更はしません）…</div>';
    }
    API.reviewParsedBatch(cfg(), items.slice(0, 20)).then(function (res) {
      editorProposalList = res.suggestions || [];
      if (!editorAiProposalBox) return;
      if (!editorProposalList.length) {
        editorAiProposalBox.innerHTML = '<div class="ai-proposal-verdict">✓ ' + esc(res.verdict || 'すべて正確です') + '</div>';
        return;
      }
      editorAiProposalBox.innerHTML =
        '<div class="ai-proposal-head"><span class="ai-proposal-verdict">' + esc(res.verdict) + '</span></div>' +
        editorProposalList.map(function (s, idx) {
          return '<div class="ai-proposal-item">' +
            '<span class="ai-proposal-label">' + esc(s.term) + '</span>' +
            '<div class="ai-proposal-diff">' +
            '<span class="ai-proposal-old">' + esc(s.term + ' -> ' + (s.currentMeaning || '（空欄）')) + '</span>' +
            '<span class="ai-proposal-new">→ ' + esc(s.proposedTerm + ' -> ' + s.proposedMeaning) + '</span>' +
            '</div>' +
            (s.reason ? '<div class="ai-proposal-reason">' + esc(s.reason) + '</div>' : '') +
            '<div class="ai-proposal-actions"><button type="button" class="btn btn-ghost btn-sm" data-apply-editor-idx="' + idx + '">メモに反映</button></div>' +
            '</div>';
        }).join('');
    }).catch(function (err) {
      if (editorAiProposalBox) editorAiProposalBox.innerHTML = '<div class="hint">確認失敗: ' + esc((err && err.message) || 'エラー') + '</div>';
    }).then(function () {
      if (editorAiCheckBtn) {
        editorAiCheckBtn.disabled = false;
        editorAiCheckBtn.innerHTML = '<svg><use href="#i-spark"/></svg><span>AIチェック</span>';
      }
    });
  }

  function saveEdit(ev) {
    if (ev) ev.preventDefault();
    var id = editId.value;
    var c = Store.findCard(id);
    if (!c) { closeSheet(editSheet); return; }
    var term = normalizeTermInput(editTerm.value);
    if (!term) { toast('表面（単語・問題）を入力してください', 'error'); return; }

    var dup = cards().some(function (x) {
      return x.id !== id && x.term.toLowerCase() === term.toLowerCase();
    });
    if (dup) { toast('同じ単語がすでに登録されています', 'error'); return; }

    var tags = Core.parseTagInput(editTags.value);

    Store.updateCard(id, {
      term: term,
      meaning: editMeaning.value.trim(),
      definition: editDefinition.value.trim(),
      reading: editReading.value.trim(),
      example: editExample.value.trim(),
      exampleJa: editExampleJa.value.trim(),
      subject: editSubject ? editSubject.value.trim() : c.subject,
      tags: tags,
      note: editNote.value.trim(),
      choices: $('#editChoices').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean)
    });

    closeSheet(editSheet);
    renderHome();
    toast('保存しました', 'good');
  }

  function deleteEdit() {
    var id = editId.value;
    var c = Store.findCard(id);
    if (!c) return;
    if (!confirm('「' + c.term + '」を削除します。よろしいですか？')) return;
    Store.deleteCard(id);
    closeSheet(editSheet);
    renderHome();
    toast('削除しました');
  }

  /* ---------------- OCR ---------------- */
  var ocrPayload = null;

  function resetOcr() {
    ocrPayload = null;
    ocrFile.value = '';
    ocrPreview.hidden = true;
    ocrPreview.removeAttribute('src');
    ocrRun.disabled = true;
    ocrStatus.textContent = '';
  }

  function handleOcrFile() {
    var file = ocrFile.files && ocrFile.files[0];
    if (!file) return;
    ocrStatus.textContent = '画像を準備中…';
    API.fileToBase64(file).then(function (p) {
      ocrPayload = { file: file, base64: p.base64, mimeType: p.mimeType, dataUrl: p.dataUrl };
      ocrPreview.src = p.dataUrl;
      ocrPreview.hidden = false;
      ocrRun.disabled = false;
      ocrStatus.textContent = '';
    }).catch(function (err) {
      ocrStatus.textContent = err.message;
    });
  }

  function handleOcrRun() {
    if (!ocrPayload) return;
    ocrRun.disabled = true;
    var useAI = hasAI() && cfg().aiProvider === 'gemini' && !window.AIClient.isLocalOnly(); // 画像は自分のGeminiキーのみ
    ocrStatus.textContent = useAI
      ? 'AIが画像を読み取り中…（10〜30秒）'
      : 'OCRエンジンを準備中…（初回は読み込みに時間がかかります）';

    var task;
    if (useAI) {
      task = API.extractFromImage(cfg(), ocrPayload.base64, ocrPayload.mimeType).then(function (items) {
        return items.map(function (it) {
          var line = it.term + ' -> ' + (it.meaning || '');
          if (it.tags && it.tags.length) line += ' #' + it.tags.join(' #');
          return line;
        }).join('\n');
      });
    } else {
      task = API.ocrWithTesseract(ocrPayload.file, function (p) {
        ocrStatus.textContent = '読み取り中… ' + Math.round((p || 0) * 100) + '%';
      });
    }

    task.then(function (text) {
      text = String(text || '').trim();
      if (!text) {
        ocrStatus.textContent = '文字を検出できませんでした。明るい場所で、まっすぐ撮り直してください。';
        ocrRun.disabled = false;
        return;
      }
      appendToEditor(text);
      closeSheet(ocrSheet);
      go('editor');
      parseNow();
      toast('読み取り結果を確認して登録してください', 'good', 3500);
    }).catch(function (err) {
      ocrStatus.textContent = err.message || '読み取りに失敗しました';
      ocrRun.disabled = false;
    });
  }

  /* ---------------- bindings ---------------- */
  $$('.nav-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      var target = b.getAttribute('data-nav');
      if (target === 'study') { go('study'); return; }
      if (target === 'home' && study.active) { endStudy(true, 'home'); return; }
      if (target === 'home' && paper.active) { paper.active = false; }
      if (target === 'home' && video.active) { stopVideoSync(); video.active = false; }
      if (target === 'home' && music.active) { if (musicEmbedWrap) musicEmbedWrap.innerHTML = ''; music.active = false; }
      go(target);
    });
  });

  if (dirToggle) {
    dirToggle.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dir]');
      if (!btn) return;
      setStudyDirection(btn.getAttribute('data-dir'));
    });
  }
  if (studyDirBtn) {
    studyDirBtn.addEventListener('click', function () {
      setStudyDirection(isReverse() ? 'normal' : 'reverse');
    });
  }
  if (paperDirBtn) {
    paperDirBtn.addEventListener('click', function () {
      setStudyDirection(isReverse() ? 'normal' : 'reverse');
    });
  }
  if (studyDeckBtn) {
    studyDeckBtn.addEventListener('click', openDeckSheet);
  }
  if (openVideoBtn) {
    openVideoBtn.addEventListener('click', openVideoMode);
  }
  if (openMusicBtn) {
    openMusicBtn.addEventListener('click', openMusicMode);
  }
  if (openPaperBtn) {
    openPaperBtn.addEventListener('click', function () { openPaperMode('all'); });
  }

  // Video mode bindings
  if (quitVideo) quitVideo.addEventListener('click', closeVideoMode);
  if (videoBackListBtn) videoBackListBtn.addEventListener('click', showVideoList);
  if (videoGoBtn) videoGoBtn.addEventListener('click', handleVideoGo);
  if (videoLinkInput) {
    videoLinkInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); handleVideoGo(); }
    });
  }
  if (videoHistoryBtn) {
    videoHistoryBtn.addEventListener('click', function () {
      video.showHistory = !video.showHistory;
      renderVideoHistoryBox();
    });
  }
  if (openChannelMgrBtn) openChannelMgrBtn.addEventListener('click', openChannelManager);
  if (quickAddChannelBtn) quickAddChannelBtn.addEventListener('click', openChannelManager);
  if (refreshChannelsBtn) {
    refreshChannelsBtn.addEventListener('click', function () {
      toast('チャンネルの最新動画を取得中…');
      refreshAllChannels(true).then(function () { toast('最新動画に更新しました', 'good'); });
    });
  }
  if (videoChannelAllRefreshBtn) {
    videoChannelAllRefreshBtn.addEventListener('click', function () {
      if (!video.channelAllId) return;
      refreshSingleChannel(video.channelAllId).then(function () { toast('更新しました', 'good'); });
    });
  }
  if (videoListView) {
    videoListView.addEventListener('click', function (e) {
      if (e.target.id === 'closeVideoSearchBtn') {
        if (videoSearchResultsBox) videoSearchResultsBox.hidden = true;
        return;
      }
      var allBtn = e.target.closest('[data-channel-all]');
      if (allBtn) {
        showVideoChannelAll(allBtn.getAttribute('data-channel-all'));
        return;
      }
      var playYt = e.target.closest('[data-play-yt]');
      if (playYt) {
        openYouTubeVideoById(playYt.getAttribute('data-play-yt'), {
          title: playYt.getAttribute('data-yt-title') || '',
          author: playYt.getAttribute('data-yt-author') || ''
        });
        return;
      }
      var del = e.target.closest('[data-del-video]');
      if (del) {
        if (confirm('この動画キャッシュを削除しますか？')) {
          Store.deleteVideo(del.getAttribute('data-del-video'));
          renderVideoSavedList();
        }
        return;
      }
      var openBtn = e.target.closest('[data-open-video]');
      if (openBtn) openVideoPlayer(openBtn.getAttribute('data-open-video'), false);
    });
  }
  if (videoChannelAllGrid) {
    videoChannelAllGrid.addEventListener('click', function (e) {
      var playYt = e.target.closest('[data-play-yt]');
      if (playYt) {
        openYouTubeVideoById(playYt.getAttribute('data-play-yt'), {
          title: playYt.getAttribute('data-yt-title') || '',
          author: playYt.getAttribute('data-yt-author') || ''
        });
      }
    });
  }
  if (videoSubFileBtn && videoSubFileInput) {
    videoSubFileBtn.addEventListener('click', function () { videoSubFileInput.click(); });
    videoSubFileInput.addEventListener('change', function () {
      var file = videoSubFileInput.files && videoSubFileInput.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        if (videoSubInput) videoSubInput.value = String(reader.result || '').replace(/^\ufeff/, '');
        videoSubFileInput.value = '';
        toast('字幕ファイルを読み込みました', 'good');
      };
      reader.readAsText(file, 'utf-8');
    });
  }
  if (videoTranscript) videoTranscript.addEventListener('click', onCaptionCardClick);
  if (videoSaveBtn) videoSaveBtn.addEventListener('click', saveManualSubtitlesOnCurrentVideo);
  if (videoTranslateBtn) videoTranslateBtn.addEventListener('click', translateCurrentVideo);
  if (videoExtractBtn) videoExtractBtn.addEventListener('click', extractCurrentVideo);
  if (videoBulkVocabBtn) videoBulkVocabBtn.addEventListener('click', function () { openBulkVocabModal('video'); });
  if (videoJumpCurrentBtn) {
    videoJumpCurrentBtn.addEventListener('click', function () {
      jumpToCurrentCue(videoScrollBody, videoTranscript, 'data-cue-idx', video, videoJumpCurrentBtn);
    });
  }
  bindMediaScrollPause(videoScrollBody, videoTranscript, 'data-cue-idx', video, videoJumpCurrentBtn);
  if (videoPrevCueBtn) {
    videoPrevCueBtn.addEventListener('click', function () {
      var v = findSavedVideo(video.currentId);
      stepMediaCue(video, v && v.cues, -1);
      renderVideoTranscript();
      jumpToCurrentCue(videoScrollBody, videoTranscript, 'data-cue-idx', video, videoJumpCurrentBtn);
    });
  }
  if (videoNextCueBtn) {
    videoNextCueBtn.addEventListener('click', function () {
      var v = findSavedVideo(video.currentId);
      stepMediaCue(video, v && v.cues, 1);
      renderVideoTranscript();
      jumpToCurrentCue(videoScrollBody, videoTranscript, 'data-cue-idx', video, videoJumpCurrentBtn);
    });
  }
  if (videoRepeatCueBtn) {
    videoRepeatCueBtn.addEventListener('click', function () {
      var v = findSavedVideo(video.currentId);
      toggleMediaRepeat(video, v && v.cues);
      renderVideoControlsState();
    });
  }
  if (videoSpeedBtn) {
    videoSpeedBtn.addEventListener('click', function () {
      cycleMediaSpeed(video);
      renderVideoControlsState();
    });
  }
  if (videoToggleJaBtn) {
    videoToggleJaBtn.addEventListener('click', function () {
      video.showJa = !video.showJa;
      renderVideoTranscript();
    });
  }
  if (videoStudyCardsBtn) {
    videoStudyCardsBtn.addEventListener('click', function () {
      var v = findSavedVideo(video.currentId);
      if (!v) return;
      var filter = resolveMediaSubjectAndFilter(v.title, video.saveSubject);
      var cnt = cards().filter(function (c) { return Core.matchesTag(c, filter); }).length;
      if (!cnt) { toast('まず字幕の単語をタップして登録しましょう'); return; }
      stopVideoSync();
      video.active = false;
      syncMediaPlayerLayout();
      startStudy({ mode: 'all', tag: filter });
    });
  }
  if (videoPlayerView) {
    videoPlayerView.addEventListener('click', function (e) {
      var seek = e.target.closest('[data-seek]');
      if (seek) {
        var t = Number(seek.getAttribute('data-seek'));
        if (video.ytController && !isNaN(t)) {
          video.ytController.seekTo(t);
          video.ytController.play();
        }
        return;
      }
      var explainBtn = e.target.closest('[data-cue-explain]');
      if (explainBtn) {
        if (video.ytController) video.ytController.pause();
        openLineExplainModal('video', Number(explainBtn.getAttribute('data-cue-explain')));
        return;
      }
      var tapWord = e.target.closest('[data-tap-word]');
      if (tapWord) {
        API.unlockAudio();
        var row = tapWord.closest('.cue-row');
        var idx = row ? Number(row.getAttribute('data-cue-idx')) : -1;
        var v = findSavedVideo(video.currentId);
        var cue = v && v.cues && v.cues[idx];
        openQuickWordBar({
          term: tapWord.getAttribute('data-tap-word'),
          sentence: cue ? cue.text : '',
          sentenceJa: cue ? cue.ja : '',
          mediaTitle: v ? v.title : '動画',
          source: 'video'
        });
        return;
      }
      var cuePhrase = e.target.closest('[data-cue-phrase]');
      if (cuePhrase) {
        if (video.ytController) video.ytController.pause();
        var pIdx = Number(cuePhrase.getAttribute('data-cue-phrase'));
        var pv = findSavedVideo(video.currentId);
        var pcue = pv && pv.cues && pv.cues[pIdx];
        openWordLookup({
          term: pcue ? pcue.text : '',
          sentence: pcue ? pcue.text : '',
          sentenceJa: pcue ? pcue.ja : '',
          mediaTitle: pv ? pv.title : '動画',
          source: 'video'
        });
        return;
      }
      var addEx = e.target.closest('[data-add-extracted]');
      if (addEx) {
        var ev = findSavedVideo(video.currentId);
        var item = ev && ev.extracted && ev.extracted[Number(addEx.getAttribute('data-add-extracted'))];
        if (!item) return;
        Store.addCards([{
          term: item.term, meaning: item.meaning, example: item.example || '',
          exampleJa: item.exampleJa || '', note: item.note || '',
          subject: video.saveSubject || '英語', tags: [ev.title], source: 'video'
        }]);
        renderVideoTranscript();
        renderHome();
        toast('「' + item.term + '」を登録しました', 'good');
      }
    });
  }

  // Channel Manager Sheet bindings
  if (chSearchBtn) chSearchBtn.addEventListener('click', handleChannelSearch);
  if (chSearchInput) {
    chSearchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); handleChannelSearch(); }
    });
  }
  if (chSearchResults) {
    chSearchResults.addEventListener('click', function (e) {
      var addBtnEl = e.target.closest('[data-add-channel-idx]');
      if (!addBtnEl) return;
      var ch = chSearchList[Number(addBtnEl.getAttribute('data-add-channel-idx'))];
      if (!ch) return;
      Store.addChannel(ch);
      renderChannelSearchResults();
      renderRegisteredChannels();
      renderVideoChannelShelves();
      toast('「' + ch.title + '」を登録しました', 'good');
      refreshSingleChannel(ch.channelId).then(function () {
        renderRegisteredChannels();
      });
    });
  }
  if (chRegisteredList) {
    chRegisteredList.addEventListener('click', function (e) {
      var del = e.target.closest('[data-remove-channel]');
      if (del) {
        var cid = del.getAttribute('data-remove-channel');
        Store.removeChannel(cid);
        renderRegisteredChannels();
        renderChannelSearchResults();
        renderVideoChannelShelves();
        toast('チャンネルを削除しました');
        return;
      }
      var jump = e.target.closest('[data-jump-channel]');
      if (jump) {
        var targetCid = jump.getAttribute('data-jump-channel');
        closeSheet(channelManagerSheet);
        showVideoChannelAll(targetCid);
      }
    });
  }

  // Music mode bindings
  if (quitMusic) quitMusic.addEventListener('click', closeMusicMode);
  if (musicBackListBtn) musicBackListBtn.addEventListener('click', showMusicList);
  if (musicSearchBtn) musicSearchBtn.addEventListener('click', handleMusicSearch);
  if (musicSearchInput) {
    musicSearchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); handleMusicSearch(); }
    });
  }
  if (musicSearchResults) {
    musicSearchResults.addEventListener('click', function (e) {
      var pick = e.target.closest('[data-pick-yt-music]');
      if (!pick) return;
      var r = music.searchResults[Number(pick.getAttribute('data-pick-yt-music'))];
      if (!r) return;
      openMusicYouTubeVideo(r.videoId, { title: r.title, channel: r.channel });
    });
  }
  if (musicFileBtn && musicFileInput) {
    musicFileBtn.addEventListener('click', function () { musicFileInput.click(); });
    musicFileInput.addEventListener('change', function () {
      var file = musicFileInput.files && musicFileInput.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        if (musicManualLyrics) musicManualLyrics.value = String(reader.result || '').replace(/^\ufeff/, '');
        if (musicManualTitle && !musicManualTitle.value.trim()) {
          musicManualTitle.value = file.name.replace(/\.[^.]+$/, '');
        }
        musicFileInput.value = '';
        toast('歌詞ファイルを読み込みました', 'good');
      };
      reader.readAsText(file, 'utf-8');
    });
  }
  if (musicSaveBtn) musicSaveBtn.addEventListener('click', saveManualSong);
  if (musicSavedList) {
    musicSavedList.addEventListener('click', function (e) {
      var star = e.target.closest('[data-fav-song]');
      if (star) {
        var favSong = findSavedSong(star.getAttribute('data-fav-song'));
        if (favSong) toggleFav(savedAsFavorite(favSong));
        renderMusicSavedList();
        showChart(chart.key);
        return;
      }
      var del = e.target.closest('[data-del-song]');
      if (del) {
        if (confirm('この曲を削除しますか？')) {
          Store.deleteSong(del.getAttribute('data-del-song'));
          renderMusicSavedList();
        }
        return;
      }
      var openBtn = e.target.closest('[data-open-song]');
      if (openBtn) openMusicPlayer(openBtn.getAttribute('data-open-song'), false);
    });
  }
  if (musicTranslateBtn) musicTranslateBtn.addEventListener('click', translateCurrentSong);
  if (musicExtractBtn) musicExtractBtn.addEventListener('click', extractCurrentSong);
  if (musicBulkVocabBtn) musicBulkVocabBtn.addEventListener('click', function () { openBulkVocabModal('music'); });
  if (musicJumpCurrentBtn) {
    musicJumpCurrentBtn.addEventListener('click', function () {
      jumpToCurrentCue(musicScrollBody, musicLyricsList, 'data-lyric-idx', music, musicJumpCurrentBtn);
    });
  }
  bindMediaScrollPause(musicScrollBody, musicLyricsList, 'data-lyric-idx', music, musicJumpCurrentBtn);
  if (musicPrevCueBtn) {
    musicPrevCueBtn.addEventListener('click', function () {
      var s = findSavedSong(music.currentId);
      stepMediaCue(music, s && s.lines, -1);
      renderMusicLyrics();
      jumpToCurrentCue(musicScrollBody, musicLyricsList, 'data-lyric-idx', music, musicJumpCurrentBtn);
    });
  }
  if (musicNextCueBtn) {
    musicNextCueBtn.addEventListener('click', function () {
      var s = findSavedSong(music.currentId);
      stepMediaCue(music, s && s.lines, 1);
      renderMusicLyrics();
      jumpToCurrentCue(musicScrollBody, musicLyricsList, 'data-lyric-idx', music, musicJumpCurrentBtn);
    });
  }
  if (musicRepeatCueBtn) {
    musicRepeatCueBtn.addEventListener('click', function () {
      var s = findSavedSong(music.currentId);
      toggleMediaRepeat(music, s && s.lines);
      renderMusicControlsState();
    });
  }
  if (musicSpeedBtn) {
    musicSpeedBtn.addEventListener('click', function () {
      cycleMediaSpeed(music);
      renderMusicControlsState();
    });
  }
  if (musicToggleJaBtn) {
    musicToggleJaBtn.addEventListener('click', function () {
      music.showJa = !music.showJa;
      renderMusicLyrics();
    });
  }
  if (musicStudyCardsBtn) {
    musicStudyCardsBtn.addEventListener('click', function () {
      var s = findSavedSong(music.currentId);
      if (!s) return;
      var filter = resolveMediaSubjectAndFilter(s.title, music.saveSubject);
      var cnt = cards().filter(function (c) { return Core.matchesTag(c, filter); }).length;
      if (!cnt) { toast('まず歌詞の単語をタップして登録しましょう'); return; }
      stopMusicSync();
      music.active = false;
      syncMediaPlayerLayout();
      startStudy({ mode: 'all', tag: filter });
    });
  }
  if (musicPlayerView) {
    musicPlayerView.addEventListener('click', function (e) {
      var seek = e.target.closest('[data-mseek]');
      if (seek) {
        var t = Number(seek.getAttribute('data-mseek'));
        if (music.ytController && !isNaN(t)) {
          music.ytController.seekTo(t);
          music.ytController.play();
        }
        return;
      }
      var explainBtn = e.target.closest('[data-lyric-explain]');
      if (explainBtn) {
        if (music.ytController) music.ytController.pause();
        openLineExplainModal('music', Number(explainBtn.getAttribute('data-lyric-explain')));
        return;
      }
      var tapWord = e.target.closest('[data-tap-word]');
      if (tapWord) {
        API.unlockAudio();
        var row = tapWord.closest('.cue-row');
        var idx = row ? Number(row.getAttribute('data-lyric-idx')) : -1;
        var s = findSavedSong(music.currentId);
        var line = s && s.lines && s.lines[idx];
        openQuickWordBar({
          term: tapWord.getAttribute('data-tap-word'),
          sentence: line ? line.text : '',
          sentenceJa: line ? line.ja : '',
          mediaTitle: s ? s.title : '音楽',
          source: 'music'
        });
        return;
      }
      var lyricPhrase = e.target.closest('[data-lyric-phrase]');
      if (lyricPhrase) {
        if (music.ytController) music.ytController.pause();
        var pIdx = Number(lyricPhrase.getAttribute('data-lyric-phrase'));
        var ps = findSavedSong(music.currentId);
        var pline = ps && ps.lines && ps.lines[pIdx];
        openWordLookup({
          term: pline ? pline.text : '',
          sentence: pline ? pline.text : '',
          sentenceJa: pline ? pline.ja : '',
          mediaTitle: ps ? ps.title : '音楽',
          source: 'music'
        });
        return;
      }
      var addEx = e.target.closest('[data-add-extracted]');
      if (addEx) {
        var es = findSavedSong(music.currentId);
        var item = es && es.extracted && es.extracted[Number(addEx.getAttribute('data-add-extracted'))];
        if (!item) return;
        Store.addCards([{
          term: item.term, meaning: item.meaning, example: item.example || '',
          exampleJa: item.exampleJa || '', note: item.note || '',
          subject: music.saveSubject || '英語', tags: [es.title], source: 'music'
        }]);
        renderMusicLyrics();
        renderHome();
        toast('「' + item.term + '」を登録しました', 'good');
      }
    });
  }

  // Quick Word Bar bindings
  if (qwAudioBtn) {
    qwAudioBtn.addEventListener('click', function () {
      API.unlockAudio();
      if (qwState.audioUrl) API.playAudio(qwState.audioUrl, qwState.term);
      else API.speak(qwState.term);
    });
  }
  if (qwQuickAddBtn) {
    qwQuickAddBtn.addEventListener('click', function () {
      var term = normalizeTermInput(qwState.term);
      if (!term) return;
      if (Store.termExists(term)) { syncQuickWordAddBtn(term); return; }
      var sub = (qwState.source === 'music' ? music.saveSubject : video.saveSubject) || '英語';
      var added = Store.addCards([{
        term: term,
        meaning: qwState.meaning || '',
        definition: qwState.definition || '',
        reading: qwState.reading || '',
        audioUrl: qwState.audioUrl || '',
        pos: qwState.pos || '',
        example: qwState.sentence || '',
        exampleJa: qwState.sentenceJa || '',
        note: '',
        subject: sub,
        tags: qwState.mediaTitle ? [qwState.mediaTitle] : [],
        source: qwState.source || 'media'
      }]);
      if (!added.length) { toast('登録できませんでした', 'error'); return; }
      syncQuickWordAddBtn(term);
      markSavedWordInDom(term);
      renderHome();
      toast('「' + term + '」を登録しました', 'good');
    });
  }
  if (qwDeepBtn) {
    qwDeepBtn.addEventListener('click', function () {
      if (video.active && video.ytController) video.ytController.pause();
      if (music.active && music.ytController) music.ytController.pause();
      openDeepWordModal(qwState.term, qwState.sentence, qwState.sentenceJa, qwState.mediaTitle, qwState.source);
    });
  }
  if (qwDetailBtn) {
    qwDetailBtn.addEventListener('click', function () {
      if (video.active && video.ytController) video.ytController.pause();
      if (music.active && music.ytController) music.ytController.pause();
      closeQuickWordBar();
      openWordLookup({
        term: qwState.term,
        meaning: qwState.meaning,
        sentence: qwState.sentence,
        sentenceJa: qwState.sentenceJa,
        mediaTitle: qwState.mediaTitle,
        source: qwState.source
      });
    });
  }
  if (qwCloseBtn) {
    qwCloseBtn.addEventListener('click', closeQuickWordBar);
  }

  // Bulk Vocab Sheet bindings
  if (bvSubjectChips) {
    bvSubjectChips.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-pick-subject]');
      if (!chip || !bvSubject) return;
      var val = chip.getAttribute('data-pick-subject') || '英語';
      bvSubject.value = val;
      renderSubjectChips(bvSubjectChips, val);
    });
  }
  if (bvSubject) {
    bvSubject.addEventListener('input', function () {
      renderSubjectChips(bvSubjectChips, bvSubject.value);
    });
  }
  if (bvTargetGroup) {
    bvTargetGroup.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-bv-target]');
      if (!btn) return;
      bvState.targetType = btn.getAttribute('data-bv-target') || 'both';
      syncBvTargetButtons();
    });
  }
  if (bvGenerateBtn) bvGenerateBtn.addEventListener('click', runBulkVocabGeneration);
  if (bvBackSetupBtn) {
    bvBackSetupBtn.addEventListener('click', function () {
      if (bvSetupView) bvSetupView.hidden = false;
      if (bvResultView) bvResultView.hidden = true;
    });
  }
  if (bvSelectAllBtn) {
    bvSelectAllBtn.addEventListener('click', function () {
      bvState.candidates.forEach(function (c) { c._checked = true; });
      renderBulkVocabCandidates();
    });
  }
  if (bvDeselectAllBtn) {
    bvDeselectAllBtn.addEventListener('click', function () {
      bvState.candidates.forEach(function (c) { c._checked = false; });
      renderBulkVocabCandidates();
    });
  }
  if (bvCandidateList) {
    bvCandidateList.addEventListener('change', function (e) {
      var cb = e.target.closest('[data-bv-idx]');
      if (!cb) return;
      var idx = Number(cb.getAttribute('data-bv-idx'));
      if (bvState.candidates[idx]) bvState.candidates[idx]._checked = !!cb.checked;
    });
  }
  if (bvSaveBtn) bvSaveBtn.addEventListener('click', function () { saveBulkVocabSelected(false); });
  if (bvSaveAndStudyBtn) bvSaveAndStudyBtn.addEventListener('click', function () { saveBulkVocabSelected(true); });

  // Word Lookup Sheet bindings
  if (wlAudioBtn) {
    wlAudioBtn.addEventListener('click', function () {
      API.unlockAudio();
      if (wlMeta.audioUrl) API.playAudio(wlMeta.audioUrl, wlTerm.value);
      else API.speak(wlTerm.value);
    });
  }
  if (wlDeepBtn) {
    wlDeepBtn.addEventListener('click', function () {
      var term = wlTerm ? wlTerm.value.trim() : '';
      if (!term) { toast('単語を入力してください', 'error'); return; }
      openDeepWordModal(term, wlMeta.sentence, wlMeta.sentenceJa, (wlTag && wlTag.value.trim()) || wlMeta.mediaTitle, wlMeta.source);
    });
  }
  if (wlTerm) {
    wlTerm.addEventListener('input', function () { refreshWordLookupStatus(wlTerm.value.trim()); });
  }
  if (wlForm) {
    wlForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var term = normalizeTermInput(wlTerm.value);
      if (!term) { toast('単語・表現を入力してください', 'error'); return; }
      if (Store.termExists(term)) { toast('すでに同じ単語が登録されています', 'error'); return; }
      var sub = (wlSubject && wlSubject.value.trim()) || '英語';
      var tagVal = (wlTag && wlTag.value.trim()) || wlMeta.mediaTitle;
      if (wlMeta.source === 'music') music.saveSubject = sub;
      else if (wlMeta.source === 'video') video.saveSubject = sub;
      var added = Store.addCards([{
        term: term,
        meaning: wlMeaning.value.trim(),
        definition: wlDef.value.trim(),
        reading: wlMeta.reading || '',
        audioUrl: wlMeta.audioUrl || '',
        pos: wlMeta.pos || '',
        example: wlMeta.sentence || '',
        exampleJa: wlMeta.sentenceJa || '',
        note: wlNote.value.trim(),
        subject: sub,
        tags: tagVal ? [tagVal] : [],
        source: wlMeta.source || 'media'
      }]);
      if (!added.length) { toast('登録できませんでした', 'error'); return; }
      closeSheet(wordLookupSheet);
      renderHome();
      if (video.active && video.currentId) renderVideoTranscript();
      if (music.active && music.currentId) renderMusicLyrics();
      toast('「' + term + '」をカードに登録しました', 'good');
    });
  }

  // AI Explain Sheet bindings
  if (aiExplainBody) {
    aiExplainBody.addEventListener('click', function (e) {
      var audioBtn = e.target.closest('[data-ex-audio]');
      if (audioBtn) {
        API.unlockAudio();
        API.speak(audioBtn.getAttribute('data-ex-audio'));
        return;
      }
      var addBtnEl = e.target.closest('[data-ex-add]');
      if (addBtnEl) {
        var idx = Number(addBtnEl.getAttribute('data-ex-add'));
        var item = aiExplainCtx.items && aiExplainCtx.items[idx];
        if (!item || !item.term) return;
        if (Store.termExists(item.term)) {
          addBtnEl.disabled = true;
          addBtnEl.textContent = '✓ 登録済';
          return;
        }
        var added = Store.addCards([{
          term: item.term,
          meaning: item.meaning || '',
          reading: item.reading || '',
          pos: item.pos || '',
          example: item.example || '',
          exampleJa: item.exampleJa || '',
          note: item.note || '',
          subject: aiExplainCtx.subject || '英語',
          tags: aiExplainCtx.mediaTitle ? [aiExplainCtx.mediaTitle] : [],
          source: aiExplainCtx.source || 'media'
        }]);
        if (added.length) {
          addBtnEl.disabled = true;
          addBtnEl.className = 'btn btn-sm btn-ghost';
          addBtnEl.textContent = '✓ 登録済';
          markSavedWordInDom(item.term);
          renderHome();
          toast('「' + item.term + '」を登録しました', 'good');
        }
      }
    });
  }
  if (quitPaper) {
    quitPaper.addEventListener('click', closePaperMode);
  }
  if (paperTarget) {
    paperTarget.addEventListener('change', function () {
      paper.filter = paperTarget.value || 'all';
      updatePaperSetup();
    });
  }
  if (paperScopeGroup) {
    paperScopeGroup.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-paper-scope]');
      if (!btn) return;
      paper.scope = btn.getAttribute('data-paper-scope') === 'all' ? 'all' : 'partial';
      updatePaperSetup();
    });
  }
  if (paperSetup) {
    paperSetup.addEventListener('click', function (e) {
      var preset = e.target.closest('[data-paper-preset]');
      if (!preset) return;
      paper.scope = 'partial';
      paper.count = Math.max(1, parseInt(preset.getAttribute('data-paper-preset'), 10) || 20);
      updatePaperSetup();
    });
  }
  if (paperCount) {
    paperCount.addEventListener('input', function () {
      paper.count = clamp(parseInt(paperCount.value, 10) || 20, 1, 500);
      var matched = cards().filter(function (c) { return !c.archived && Core.matchesTag(c, paper.filter); });
      var actual = paper.scope === 'all' ? matched.length : Math.min(matched.length, paper.count);
      if (paperSetupHint) {
        paperSetupHint.textContent = '対象 ' + matched.length + '問中 ' + actual + '問を出題します（紙に答えを書いてまとめて丸付け）';
      }
    });
  }
  if (paperOrder) {
    paperOrder.addEventListener('change', function () {
      paper.order = paperOrder.value || 'priority';
    });
  }
  if (paperStartBtn) {
    paperStartBtn.addEventListener('click', function () { startPaperSheet(); });
  }
  if (paperRevealBtn) {
    paperRevealBtn.addEventListener('click', revealPaperAnswers);
  }
  if (paperAllGood) {
    paperAllGood.addEventListener('click', function () {
      paper.items.forEach(function (c) { paper.grades[c.id] = 'good'; });
      renderPaperList();
    });
  }
  if (paperAllAgain) {
    paperAllAgain.addEventListener('click', function () {
      paper.items.forEach(function (c) { paper.grades[c.id] = 'again'; });
      renderPaperList();
    });
  }
  if (paperList) {
    paperList.addEventListener('click', function (e) {
      var starBtn = e.target.closest('[data-paper-star]');
      if (starBtn) {
        var c = Store.toggleStar(starBtn.getAttribute('data-paper-star'));
        if (c) {
          starBtn.classList.toggle('is-starred', !!c.starred);
          toast(c.starred ? '★ スターを付けました' : 'スターを外しました', c.starred ? 'good' : null, 1400);
        }
        return;
      }
      var audioBtn = e.target.closest('[data-paper-audio]');
      if (audioBtn) {
        var ac = Store.findCard(audioBtn.getAttribute('data-paper-audio'));
        if (ac) {
          if (ac.audioUrl) API.playAudio(ac.audioUrl, ac.term);
          else API.speak(ac.term);
        }
        return;
      }
      var gradeBtn = e.target.closest('[data-paper-grade]');
      if (gradeBtn) {
        var id = gradeBtn.getAttribute('data-id');
        var g = gradeBtn.getAttribute('data-paper-grade') === 'again' ? 'again' : 'good';
        paper.grades[id] = g;
        var row = gradeBtn.closest('.paper-item');
        if (row) {
          row.classList.toggle('is-good', g === 'good');
          row.classList.toggle('is-again', g === 'again');
          $$('[data-paper-grade]', row).forEach(function (b) {
            b.classList.toggle('is-selected', b.getAttribute('data-paper-grade') === g);
          });
        }
        updatePaperLiveScore();
      }
    });
  }
  if (paperSubmitBtn) {
    paperSubmitBtn.addEventListener('click', submitPaperGrades);
  }
  if (paperSummary) {
    paperSummary.addEventListener('click', function (e) {
      if (e.target.closest('[data-paper-retry-missed]')) {
        if (paper._missedItems && paper._missedItems.length) startPaperSheet(paper._missedItems);
        return;
      }
      if (e.target.closest('[data-paper-setup]')) {
        openPaperMode(paper.filter);
        return;
      }
      if (e.target.closest('[data-paper-exit]')) {
        closePaperMode();
      }
    });
  }

  if (studyHub) {
    studyHub.addEventListener('click', function (e) {
      var renameSub = e.target.closest('[data-rename-subject]');
      if (renameSub) {
        e.preventDefault();
        e.stopPropagation();
        var subKey = renameSub.getAttribute('data-rename-subject');
        var curLabel = renameSub.getAttribute('data-subject-label') || '';
        var nextSub = prompt('教科名を入力してください（空欄で未分類）', curLabel);
        if (nextSub === null) return;
        var cleanNext = nextSub.trim();
        if (cleanNext === curLabel) return;
        var changed = Store.renameSubject(subKey, cleanNext);
        if (changed > 0) {
          var oldFilter = 'subject:' + subKey;
          var newFilter = 'subject:' + (cleanNext || '__none__');
          var prevSess = Store.getSession(oldFilter);
          if (prevSess && oldFilter !== newFilter) {
            Store.saveSession(newFilter, Object.assign({}, prevSess, { tag: newFilter }));
            Store.clearSession(oldFilter);
          }
          renderStudyHub();
          renderHome();
          toast('教科名を「' + (cleanNext || '未分類') + '」に変更しました（' + changed + '枚）', 'good');
        }
        return;
      }
      var folder = e.target.closest('[data-folder-tag]');
      if (folder) {
        e.preventDefault();
        e.stopPropagation();
        startStudy({ mode: 'all', tag: folder.getAttribute('data-folder-tag') });
        return;
      }
      var resumeBtn = e.target.closest('[data-resume-tag]');
      if (resumeBtn) {
        startStudy({ mode: 'all', tag: resumeBtn.getAttribute('data-resume-tag') });
        return;
      }
      var clearSessionBtn = e.target.closest('[data-clear-session]');
      if (clearSessionBtn) {
        Store.clearSession(clearSessionBtn.getAttribute('data-clear-session'));
        renderStudyHub();
        toast('途中の記録をリセットしました');
        return;
      }
      if (e.target.closest('[data-go-editor]')) {
        go('editor');
      }
    });
  }

  backBtn.addEventListener('click', function () {
    if (current === 'study') endStudy(true);
    else go('home');
  });

  brandHome.addEventListener('click', function () {
    if (study.active) endStudy(true);
    else go('home');
  });

  settingsBtn.addEventListener('click', function () {
    fillSettings();
    openSheet(settingsSheet);
  });

  var copyPromptBtn = $('#copyPromptBtn');
  var aiPromptCode = $('#aiPromptCode');
  if (copyPromptBtn && aiPromptCode) {
    copyPromptBtn.addEventListener('click', function () {
      var text = aiPromptCode.textContent || '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          toast('プロンプトをコピーしました', 'good');
        }).catch(function () {
          fallbackCopy(text);
        });
      } else {
        fallbackCopy(text);
      }
    });
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast('プロンプトをコピーしました', 'good');
    } catch (err) {
      toast('コピーに失敗しました。長押しで選択してください', 'error');
    }
  }

  $$('[data-close]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      closeSheet(btn.closest('.sheet'));
    });
  });

  $$('.sheet').forEach(function (sheet) {
    sheet.addEventListener('click', function (e) {
      if (e.target === sheet) closeSheet(sheet);
    });
  });

  startReview.addEventListener('click', function () { API.unlockAudio(); startReviewSession(); });
  startNew.addEventListener('click', function () { API.unlockAudio(); startStudy({ mode: 'new', tag: 'all' }); });
  startAll.addEventListener('click', function () { API.unlockAudio(); startStudy({ mode: 'all', tag: 'all' }); });
  deckBtn.addEventListener('click', openDeckSheet);

  tagChips.addEventListener('click', function (e) {
    var chip = e.target.closest('.chip');
    if (!chip) return;
    if (chip.hasAttribute('data-add-tag')) { go('editor'); return; }
    var tag = chip.getAttribute('data-tag');
    startStudy({ mode: 'all', tag: tag });
  });

  recentList.addEventListener('click', function (e) {
    var item = e.target.closest('.mini-item');
    if (item) openEdit(item.getAttribute('data-id'));
  });

  emptyPreset.addEventListener('click', handleAddPreset);
  emptyAdd.addEventListener('click', function () { go('editor'); });

  // 「単語と答え」欄は1行のメモに変換して、同じ登録処理に通す
  function setEntryMode(mode) {
    var pair = mode === 'pair';
    $('#pairForm').hidden = !pair;
    editorInput.hidden = pair;
    $('#memoHint').hidden = pair;
    $('#addBtn').parentNode.hidden = pair;
    [].forEach.call(document.querySelectorAll('[data-entry]'), function (b) {
      var on = b.getAttribute('data-entry') === mode;
      b.classList.toggle('btn-primary', on);
      b.setAttribute('aria-pressed', String(on));
    });
    try { localStorage.setItem('lexiweave.entry', mode); } catch (e) { /* noop */ }
  }
  [].forEach.call(document.querySelectorAll('[data-entry]'), function (b) {
    b.addEventListener('click', function () { setEntryMode(b.getAttribute('data-entry')); });
  });
  $('#pairForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var term = $('#pairTerm').value.trim(), meaning = $('#pairMeaning').value.trim();
    if (!term) return;
    if (Store.termExists(term)) { toast('「' + term + '」は登録済みです'); return; }
    var draft = editorInput.value;
    editorInput.value = meaning ? term + ' -> ' + meaning : term;
    var before = Store.getState().cards.length;
    addFromEditor();
    editorInput.value = draft;
    if (Store.getState().cards.length > before) { $('#pairForm').reset(); $('#pairTerm').focus(); }
  });
  var entry = null;
  try { entry = localStorage.getItem('lexiweave.entry'); } catch (e) { /* noop */ }
  setEntryMode(entry === 'memo' ? 'memo' : 'pair');

  editorInput.addEventListener('input', scheduleParse);
  editorInput.addEventListener('paste', function () { setTimeout(parseNow, 30); });
  if (editorAutoCat) {
    editorAutoCat.addEventListener('change', function () {
      Store.setSettings({ autoCategorize: editorAutoCat.checked });
      if (setAutoCategorize) setAutoCategorize.checked = editorAutoCat.checked;
      parseNow();
    });
  }
  if (editorSubject) {
    editorSubject.addEventListener('input', renderEditorPanel);
  }
  if (editorGenre) {
    editorGenre.addEventListener('input', renderEditorPanel);
  }
  if (textFileBtn && textFileInput) {
    textFileBtn.addEventListener('click', function () { textFileInput.click(); });
    textFileInput.addEventListener('change', handleTextFile);
  }
  clearBtn.addEventListener('click', function () {
    editorInput.value = '';
    if (editorSubject) editorSubject.value = '';
    if (editorGenre) editorGenre.value = '';
    if (editorAiProposalBox) { editorAiProposalBox.hidden = true; editorAiProposalBox.innerHTML = ''; }
    activity = [];
    parsed = { items: [], skipped: [] };
    renderEditorPanel();
    editorInput.focus();
  });
  if (editorAiCheckBtn) editorAiCheckBtn.addEventListener('click', runEditorAiCheck);
  if (editorAiProposalBox) {
    editorAiProposalBox.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-apply-editor-idx]');
      if (!btn) return;
      var s = editorProposalList[Number(btn.getAttribute('data-apply-editor-idx'))];
      if (!s) return;
      var lines = editorInput.value.split(/\r?\n/);
      var replaced = false;
      for (var i = 0; i < lines.length; i++) {
        var p = Core.parseLine(lines[i]);
        if (p && p.term === s.term) {
          var tagsPart = (p.tags && p.tags.length) ? (' #' + p.tags.join(' #')) : '';
          lines[i] = s.proposedTerm + ' -> ' + s.proposedMeaning + tagsPart;
          replaced = true;
          break;
        }
      }
      if (replaced) {
        editorInput.value = lines.join('\n');
        parseNow();
        btn.disabled = true;
        btn.textContent = '✓ 反映済';
        toast('メモ欄に反映しました（「カードとして登録」で登録）', 'good');
      }
    });
  }
  addBtn.addEventListener('click', addFromEditor);
  ocrBtn.addEventListener('click', function () { resetOcr(); openSheet(ocrSheet); });

  againBtn.addEventListener('click', function () { API.unlockAudio(); grade('again'); });
  goodBtn.addEventListener('click', function () { API.unlockAudio(); grade('good'); });

  // ドパガキ: ○を長押しでゲージを溜めて、離すと10倍
  var chargeAt = 0;
  function endCharge() { chargeAt = 0; goodBtn.classList.remove('is-charging'); }
  goodBtn.addEventListener('pointerdown', function () {
    if (!isDopa() || goodBtn.disabled) return;
    chargeAt = Date.now();
    goodBtn.classList.add('is-charging');
  });
  goodBtn.addEventListener('pointerup', function () {
    var charged = chargeAt && Date.now() - chargeAt >= 700;
    endCharge();
    if (charged) { API.unlockAudio(); grade('good', true); }
  });
  goodBtn.addEventListener('pointercancel', endCharge);
  goodBtn.addEventListener('pointerleave', endCharge);
  goodBtn.addEventListener('contextmenu', function (e) { if (isDopa()) e.preventDefault(); });

  $('#quizOptions').addEventListener('click', function (e) {
    var b = e.target.closest('[data-option]');
    if (b) { API.unlockAudio(); answerQuiz(Number(b.getAttribute('data-option'))); }
  });
  $('#dopaStyle').addEventListener('click', function (e) {
    var b = e.target.closest('[data-style]');
    if (!b || study.locked) return;
    API.unlockAudio();
    Store.setSettings({ dopaStyle: b.getAttribute('data-style') });
    syncStyleButtons();
    if (study.active && study.queue[study.index]) renderStudyCard();
  });
  $('#dopaMute').addEventListener('click', function () {
    Store.setSettings({ dopaMuted: !cfg().dopaMuted });
    syncDopaHud();
  });
  flipBtn.addEventListener('click', function () { API.unlockAudio(); flipCard(); });
  quitStudy.addEventListener('click', function () { endStudy(false, 'study'); });

  var suppressClick = false;
  var pointerStart = null;

  function resetDrag() {
    studyCard.style.transform = '';
    studyCard.style.transition = '';
    stampGood.style.opacity = stampAgain.style.opacity = '';
  }

  cardStage.addEventListener('pointerdown', function (e) {
    if (e.target.closest('button')) return;
    pointerStart = { x: e.clientX, y: e.clientY, t: Date.now() };
  });

  // ドパガキ: カードが指についてくる（ティンダー風）
  cardStage.addEventListener('pointermove', function (e) {
    if (!pointerStart || !isDopa() || !study.active || study.locked || study.index >= study.queue.length) return;
    var dx = e.clientX - pointerStart.x;
    if (!pointerStart.dragging) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - pointerStart.y)) return;
      pointerStart.dragging = true;
      studyCard.classList.remove('is-in');
      try { cardStage.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    studyCard.style.transition = 'none';
    studyCard.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx / 18) + 'deg)' + (study.flipped ? ' rotateY(180deg)' : '');
    stampGood.style.opacity = clamp(dx / 90, 0, 1);
    stampAgain.style.opacity = clamp(-dx / 90, 0, 1);
  });

  cardStage.addEventListener('pointerup', function (e) {
    if (!pointerStart) return;
    var dx = e.clientX - pointerStart.x;
    var dy = e.clientY - pointerStart.y;
    var dragged = pointerStart.dragging;
    pointerStart = null;
    resetDrag();
    var miss = Math.abs(dx) < (isDopa() ? 80 : 55) || Math.abs(dx) < Math.abs(dy) * 1.3;
    if (miss && !dragged) return;

    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 350);
    if (miss) return;

    API.unlockAudio();
    if (!study.flipped && !isDopa()) { flipCard(); return; }
    grade(dx > 0 ? 'good' : 'again');
  });

  cardStage.addEventListener('pointercancel', function () { pointerStart = null; resetDrag(); });

  cardStage.addEventListener('click', function (e) {
    if (suppressClick) return;
    if (e.target.closest('[data-star]')) {
      e.stopPropagation();
      var currentCard = study.queue[study.index];
      if (!currentCard) return;
      Store.toggleStar(currentCard.id);
      paintCard(currentCard);
      toast(currentCard.starred ? '★ スターを付けました' : 'スターを外しました', currentCard.starred ? 'good' : null, 1400);
      return;
    }
    if (e.target.closest('[data-generate]')) {
      e.stopPropagation();
      generateExample();
      return;
    }
    if (e.target.closest('[data-audio]')) {
      e.stopPropagation();
      API.unlockAudio();
      playCurrentAudio();
      return;
    }
    if (e.target.closest('button')) return;
    API.unlockAudio();
    flipCard();
  });

  document.addEventListener('keydown', function (e) {
    if (current !== 'study' || !study.active) return;
    if (document.querySelector('.sheet.is-open')) return;
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    if (study.quiz) {
      if (/^[1-3]$/.test(e.key)) answerQuiz(Number(e.key) - 1);
      else if (e.key === 'Escape') endStudy(true);
      return;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!study.flipped) flipCard();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      grade('good');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      grade('again');
    } else if (e.key === 'Escape') {
      endStudy(true);
    }
  });

  openShortsBtn.addEventListener('click', function () { if (video.view !== 'shorts') showShorts(); });
  $('#videoHomeTab').addEventListener('click', showVideoList);
  shortsFeed.addEventListener('click', function (e) {
    if (!shorts.slide || !shorts.slide.contains(e.target)) return;
    var id = shorts.slide.getAttribute('data-short');
    var info = shorts.info[id] || {};
    var cue = (shortCues() || [])[shorts.cue];
    var word = e.target.closest('[data-tap-word]');
    if (word) {
      API.unlockAudio();
      if (shorts.ctrl) shorts.ctrl.pause();
      openQuickWordBar({
        term: word.getAttribute('data-tap-word'),
        sentence: cue ? cue.text : '',
        sentenceJa: cue ? cue.ja : '',
        mediaTitle: info.title || 'ショート',
        source: 'video'
      });
      return;
    }
    if (e.target.closest('[data-short-repeat]')) {
      if (cue && shorts.ctrl) { shorts.ctrl.seekTo(cue.start); shorts.ctrl.play(); }
      return;
    }
    if (e.target.closest('[data-short-slow]')) {
      shorts.slow = !shorts.slow;
      if (shorts.ctrl) shorts.ctrl.setPlaybackRate(shorts.slow ? 0.75 : 1);
      syncShortButtons();
      return;
    }
    if (e.target.closest('[data-short-ja]')) {
      shorts.showJa = !shorts.showJa;
      syncShortButtons();
      paintShortCue(shorts.cue);
      return;
    }
    if (e.target.closest('[data-short-study]')) {
      openYouTubeVideoById(id, { title: info.title || '', author: info.author || '' });
      return;
    }
    if (!e.target.closest('.short-tap') || !shorts.ctrl) return;
    if (shorts.playing) shorts.ctrl.pause();
    else shorts.ctrl.play();
  });
  syncMode();

  shortsFeed.addEventListener('submit', function (e) {
    e.preventDefault();
    var input = $('input', e.target);
    var term = input.value.trim();
    if (!term || !shorts.slide) return;
    if (shorts.ctrl) shorts.ctrl.pause();
    var info = shorts.info[shorts.slide.getAttribute('data-short')] || {};
    input.blur();
    openQuickWordBar({ term: term, sentence: '', sentenceJa: '', mediaTitle: info.title || 'ショート', source: 'video' });
  });
  $('#musicMetaHead').addEventListener('click', function (e) {
    var star = e.target.closest('[data-fav-current]');
    var s = star && findSavedSong(music.currentId);
    if (!s) return;
    var on = toggleFav(savedAsFavorite(s));
    star.classList.toggle('is-on', on);
    star.setAttribute('aria-pressed', String(on));
    star.textContent = on ? '★' : '☆';
  });
  $('#musicChartChips').addEventListener('click', function (e) {
    var chip = e.target.closest('[data-chart]');
    if (chip) showChart(chip.getAttribute('data-chart'));
  });
  $('#musicChartGrid').addEventListener('click', function (e) {
    var star = e.target.closest('[data-fav]');
    if (star) {
      toggleFav(chart.cache[chart.key][Number(star.getAttribute('data-fav'))]);
      showChart(chart.key);
      renderMusicSavedList();
      return;
    }
    var card = e.target.closest('[data-song]');
    if (card) playChartSong((chart.cache[chart.key] || [])[Number(card.getAttribute('data-song'))]);
  });

  // settings fields
  if (applyAiPasteBtn) {
    applyAiPasteBtn.addEventListener('click', function () {
      applyAiQuickPaste(setAiQuickPaste ? setAiQuickPaste.value : '', true);
    });
  }
  if (setAiQuickPaste) {
    var quickPasteTimer = null;
    setAiQuickPaste.addEventListener('paste', function () {
      setTimeout(function () {
        var parsed = Core.parseAiEnvPaste(setAiQuickPaste.value);
        if (parsed.matched) {
          applyAiQuickPaste(setAiQuickPaste.value, !!(parsed.baseUrl && parsed.apiKey) || (parsed.provider === 'gemini' && !!parsed.apiKey));
        }
      }, 20);
    });
    setAiQuickPaste.addEventListener('input', function () {
      clearTimeout(quickPasteTimer);
      quickPasteTimer = setTimeout(function () {
        var parsed = Core.parseAiEnvPaste(setAiQuickPaste.value);
        if (parsed.matched) {
          applyAiQuickPaste(setAiQuickPaste.value, false);
        }
      }, 300);
    });
  }
  if (bvResultStatus) {
    bvResultStatus.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'bvOpenSettingsBtn') {
        fillSettings();
        openSheet(settingsSheet);
      }
    });
  }
  [setFreeLlmUrl, setFreeLlmKey].filter(Boolean).forEach(function (el) {
    el.addEventListener('paste', function () {
      setTimeout(function () {
        if (/BASE_URL|API_KEY|OPENAI_/i.test(el.value)) {
          applyAiQuickPaste(el.value, false);
        }
      }, 20);
    });
  });
  $('#setAiMode').addEventListener('change', function () { syncProviderFields(); readSettings(); });
  [['#setOwnKey', 'key'], ['#setOwnModel', 'model'], ['#setOwnBase', 'baseUrl']].forEach(function (f) {
    $(f[0]).addEventListener('input', function () {
      var patch = {};
      patch[f[1]] = this.value.trim();
      window.AIClient.setOwn(setAiProvider.value, patch);
    });
  });
  if (setAiProvider) {
    setAiProvider.addEventListener('change', function () {
      syncProviderFields();
      readSettings();
    });
  }
  [setAutoEnrich, setAutoCategorize, setAutoAudio, setShowIpa, setSessionSize, setUiMode, $('#setQuizSeconds')].filter(Boolean).forEach(function (el) {
    el.addEventListener('change', readSettings);
  });
  var settingsTimer = null;
  [setKey, setModel, setFreeLlmUrl, setFreeLlmKey, setFreeLlmModel].filter(Boolean).forEach(function (el) {
    el.addEventListener('input', function () {
      clearTimeout(settingsTimer);
      settingsTimer = setTimeout(readSettings, 400);
    });
    el.addEventListener('change', readSettings);
  });

  testKey.addEventListener('click', handleTestKey);
  addPresetBtn.addEventListener('click', handleAddPreset);
  enrichAllBtn.addEventListener('click', handleEnrichAll);
  exportBtn.addEventListener('click', handleExport);
  importBtn.addEventListener('click', handleImportClick);
  importFile.addEventListener('change', handleImportFile);
  resetBtn.addEventListener('click', handleReset);

  // deck
  deckSearch.addEventListener('input', renderDeck);
  if (deckGenreChips) {
    deckGenreChips.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-deck-tag]');
      if (!chip) return;
      deckGenre = chip.getAttribute('data-deck-tag') || 'all';
      deckShowAll = false;
      renderDeck();
    });
  }
  if (deckSelectToggle) {
    deckSelectToggle.addEventListener('click', function () {
      deckSelecting = !deckSelecting;
      if (!deckSelecting) deckSelected = Object.create(null);
      renderDeck();
    });
  }
  if (deckSelectAll) {
    deckSelectAll.addEventListener('click', function () {
      lastDeckFilteredIds.forEach(function (id) { deckSelected[id] = true; });
      renderDeck();
    });
  }
  if (deckSelectClear) {
    deckSelectClear.addEventListener('click', function () {
      deckSelected = Object.create(null);
      renderDeck();
    });
  }
  if (deckDeleteSelected) {
    deckDeleteSelected.addEventListener('click', function () {
      var ids = selectedDeckIds();
      if (!ids.length) return;
      if (!confirm(ids.length + '枚のカードを削除します。元に戻せません。よろしいですか？')) return;
      var removed = Store.deleteCards(ids);
      deckSelected = Object.create(null);
      deckSelecting = false;
      renderDeck();
      renderHome();
      if (current === 'study' && !study.active && !paper.active) renderStudyHub();
      toast(removed + '枚を削除しました', 'good');
    });
  }
  if (deckViewToggle) {
    deckViewToggle.addEventListener('click', function () {
      deckGrouped = !deckGrouped;
      renderDeck();
    });
  }
  deckList.addEventListener('click', function (e) {
    var selectSubBtn = e.target.closest('[data-select-subject]');
    if (selectSubBtn) {
      e.preventDefault();
      e.stopPropagation();
      var sKey = selectSubBtn.getAttribute('data-select-subject');
      var subIds = deckSubjectIds[sKey] || [];
      if (subIds.length) {
        var allOn = subIds.every(function (id) { return !!deckSelected[id]; });
        subIds.forEach(function (id) {
          if (allOn) delete deckSelected[id];
          else deckSelected[id] = true;
        });
        renderDeck();
      }
      return;
    }
    var moreBtn = e.target.closest('[data-deck-more]');
    if (moreBtn) {
      deckShowAll = true;
      renderDeck();
      return;
    }
    var studyBtn = e.target.closest('[data-study-tag]');
    if (studyBtn) {
      e.preventDefault();
      e.stopPropagation();
      var tag = studyBtn.getAttribute('data-study-tag') || 'all';
      closeSheet(deckSheet);
      startStudy({ mode: 'all', tag: tag });
      return;
    }
    var renameSubBtn = e.target.closest('[data-rename-subject]');
    if (renameSubBtn) {
      e.preventDefault();
      e.stopPropagation();
      var subKey = renameSubBtn.getAttribute('data-rename-subject');
      var curLabel = renameSubBtn.getAttribute('data-subject-label') || '';
      var nextSub = prompt('教科名を入力してください（空欄で未分類）', curLabel);
      if (nextSub === null) return;
      var cleanSub = nextSub.trim();
      if (cleanSub === curLabel) return;
      var changedSub = Store.renameSubject(subKey, cleanSub);
      if (changedSub > 0) {
        if (deckGenre === 'subject:' + subKey) deckGenre = 'subject:' + (cleanSub || '__none__');
        renderDeck();
        renderHome();
        toast('教科名を「' + (cleanSub || '未分類') + '」に変更しました（' + changedSub + '枚）', 'good');
      }
      return;
    }
    var renameBtn = e.target.closest('[data-rename-tag]');
    if (renameBtn) {
      e.preventDefault();
      e.stopPropagation();
      var oldTag = renameBtn.getAttribute('data-rename-tag');
      var nextTag = prompt('新しいジャンル名を入力してください', oldTag);
      if (nextTag === null) return;
      var cleanNext = nextTag.replace(/^[#＃]+/, '').trim();
      if (!cleanNext || cleanNext === oldTag) return;
      var changed = Store.renameTag(oldTag, cleanNext);
      if (changed > 0) {
        if (deckGenre === oldTag) deckGenre = cleanNext;
        renderDeck();
        renderHome();
        toast('#' + oldTag + ' を #' + cleanNext + ' に変更しました（' + changed + '枚）', 'good');
      }
      return;
    }
    var item = e.target.closest('.deck-item');
    if (item) {
      var id = item.getAttribute('data-id');
      if (deckSelecting) {
        if (deckSelected[id]) delete deckSelected[id];
        else deckSelected[id] = true;
        var on = !!deckSelected[id];
        item.classList.toggle('is-selected', on);
        var chk = $('.deck-check', item);
        if (chk) chk.textContent = on ? '✓' : '';
        updateDeckSelectBar();
        return;
      }
      openEdit(id);
    }
  });

  // edit
  editForm.addEventListener('submit', saveEdit);
  editDelete.addEventListener('click', deleteEdit);
  if (editAiCheckBtn) editAiCheckBtn.addEventListener('click', runEditAiCheck);
  if (editAiProposalBox) {
    editAiProposalBox.addEventListener('click', function (e) {
      if (e.target.closest('[data-apply-edit-all]')) {
        editProposalList.forEach(applyEditSuggestion);
        $$('[data-apply-edit-idx]', editAiProposalBox).forEach(function (b) {
          b.disabled = true;
          b.textContent = '✓ 反映済';
        });
        toast('提案をフォームに反映しました（「保存」で確定）', 'good');
        return;
      }
      var btn = e.target.closest('[data-apply-edit-idx]');
      if (!btn) return;
      var s = editProposalList[Number(btn.getAttribute('data-apply-edit-idx'))];
      if (!s) return;
      applyEditSuggestion(s);
      btn.disabled = true;
      btn.textContent = '✓ 反映済';
      toast('フォームに反映しました（「保存」で確定）', 'good');
    });
  }
  editAudio.addEventListener('click', function () { API.unlockAudio(); API.speak(editTerm.value); });
  editTerm.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); editMeaning.focus(); }
  });

  // OCR
  ocrFile.addEventListener('change', handleOcrFile);
  ocrRun.addEventListener('click', handleOcrRun);

  // 永続化の保険
  window.addEventListener('pagehide', function () {
    persistStudyProgress();
    Store.saveNow();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      persistStudyProgress();
      Store.saveNow();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = document.querySelector('.sheet.is-open');
    if (open) closeSheet(open);
  });

  // boot
  syncDirectionUI();
  renderHome();
  fillSettings();
  renderEditorPanel();
  updateStorageInfo();

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    });
  }
})();
