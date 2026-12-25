/* ============================================================
 * core.js — 解析・SRS・集計の純粋ロジック（UI/APIに依存しない）
 * ブラウザでは window.AppCore、Node では module.exports で公開。
 * ============================================================ */
(function (global) {
  'use strict';

  var DAY = 86400000;
  var MIN = 60000;

  // 「○」を押したときの復習間隔（日）。streak に応じて伸びる。
  var LADDER = [0.5, 1, 3, 7, 14, 30, 60, 120];

  // 区切りとして扱う文字列。長いものから順に探す。
  var SEPARATORS = [
    ' -> ', ' ->', '->', '→', '⇒', '=>', '≫',
    '：', ':', ';', '＝', '=', '｜', '|', '／', ' / ', '\t',
    ' — ', ' – ', ' - '
  ];

  var JP_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff66-\uff9f]/;
  var EN_RE = /[A-Za-z]/;
  var EN_ONLY_RE = /^[A-Za-z][A-Za-z0-9\s'’\-\.\/&()]*$/;
  var FULLWIDTH_RE = /[\uff01-\uff5e]/g;

  /** 全角の英数字・記号を半角にそろえる（日本語IMEのまま入力しても解析できる） */
  function normalizeWidth(text) {
    return String(text).replace(FULLWIDTH_RE, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
    });
  }

  function uid() {
    var rand = Math.random().toString(36).slice(2, 8);
    return 'c_' + Date.now().toString(36) + '_' + rand;
  }

  function unique(arr) {
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var v = arr[i];
      if (!v || seen[v]) continue;
      seen[v] = true;
      out.push(v);
    }
    return out;
  }

  /** 行頭の箇条書き記号・番号を除去 */
  function stripListMarker(line) {
    return String(line)
      .replace(/^\s*(?:[-*•・●○□☐▢▪]|[\u2460-\u2473\u2474-\u2487]|(?:\d{1,2}[.)、]|\d{3}[.)]))\s*/, '')
      .trim();
  }

  /** 英単語・英語フレーズかどうか（日本語文字を含まない） */
  function isEnglishTerm(term) {
    var s = String(term || '').trim();
    return !!s && EN_RE.test(s) && !JP_RE.test(s);
  }

  /** カンマや空白区切りのタグ入力文字列を正規化 */
  function parseTagInput(str) {
    return unique(
      String(str || '')
        .split(/[,，、\s]+/)
        .map(function (t) { return t.replace(/^[#＃]+/, '').trim(); })
        .filter(Boolean)
    );
  }

  /** #タグ を抽出して本文から取り除く */
  function extractTags(text) {
    var tags = [];
    var cleaned = String(text).replace(/[#＃]([^\s#＃,，、;；]+)/g, function (_m, tag) {
      var t = tag.replace(/[.。]+$/, '').trim();
      if (t) tags.push(t);
      return ' ';
    });
    return {
      text: cleaned.replace(/[ \t\u3000]+/g, ' ').trim(),
      tags: unique(tags)
    };
  }

  /** 和訳側の先頭にある区切り記号・記号を落とす */
  function cleanMeaning(s) {
    return String(s || '')
      .replace(/^[\s:：;；=＝\-–—→⇒>、,，.。…|｜\/・·]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanTerm(s) {
    return String(s || '')
      .replace(/\s+/g, ' ')
      .replace(/[\s:：;；=＝\-–—→⇒>,，.。…|｜\/・·]+$/, '')
      .trim();
  }

  /** OCRが日本語の間に挿入する空白を詰める（例: 収容 する → 収容する） */
  function tidyJapanese(s) {
    return String(s || '').replace(
      /([\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff])\s+(?=[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff])/g,
      '$1'
    );
  }

  /**
   * 1行をカード候補に解析する。
   * 返り値: { term, meaning, tags, needsLookup, raw } または null
   */
  function parseLine(raw) {
    if (raw == null) return null;
    var original = normalizeWidth(String(raw).replace(/\u3000/g, ' ')).trim();
    if (!original || original.charAt(0) === '#' || /^https?:\/\//i.test(original)) return null;

    // 「 || 」より後ろは3択クイズの誤答（ひっかけ）
    var parts = stripListMarker(original).split(/\s+\|\|(?=\s|$)/);
    var extracted = extractTags(parts[0]);
    var line = extracted.text;
    var tags = extracted.tags;
    var choices = parts.slice(1).map(function (p) {
      var e = extractTags(p);
      tags = unique(tags.concat(e.tags));
      return e.text;
    }).filter(Boolean);
    if (!line) return null;

    var term = '';
    var meaning = '';

    // 1) word（意味） / word (meaning)
    var m = line.match(/^([A-Za-z][A-Za-z0-9\s'’\-\.]*?)\s*[（(]\s*([^（）()]+?)\s*[)）]\s*$/);
    if (m) {
      term = m[1];
      meaning = m[2];
    }

    // 2) 明示的な区切り文字
    if (!term) {
      for (var i = 0; i < SEPARATORS.length; i++) {
        var sep = SEPARATORS[i];
        var idx = line.indexOf(sep);
        if (idx <= 0) continue;
        var left = line.slice(0, idx).trim();
        var right = line.slice(idx + sep.length).trim();
        if (left && right) {
          term = left;
          meaning = right;
          break;
        }
      }
    }

    // 3) 日本語の開始位置で分割（英語 → 日本語）
    if (!term) {
      var jp = line.search(JP_RE);
      if (jp > 0) {
        var l = line.slice(0, jp).trim();
        var r = line.slice(jp).trim();
        if (EN_RE.test(l)) {
          term = l;
          meaning = r;
        }
      } else if (jp === 0) {
        // 4) 日本語 → 英語 の順（例: 収容する accommodate）
        var en = line.search(EN_RE);
        if (en > 0) {
          var jpPart = line.slice(0, en).trim();
          var enPart = line.slice(en).trim();
          if (EN_RE.test(enPart)) {
            term = enPart;
            meaning = jpPart;
          }
        }
      }
    }

    // 5) カンマ区切り（左が英単語1語のときだけ）
    if (!term) {
      var cm = line.match(/^([A-Za-z][A-Za-z'’\-\.]*)\s*[,，]\s*(.+)$/);
      if (cm) {
        term = cm[1];
        meaning = cm[2];
      }
    }

    // 6) 分割できなければ全体を単語として扱う
    if (!term) {
      term = line;
      meaning = '';
    }

    term = tidyJapanese(cleanTerm(term));
    meaning = tidyJapanese(cleanMeaning(meaning));
    // 数字・記号だけの行（OCRのページ番号や罫線ノイズ）や、意味が空の日本語行はカードにしない
    var hasWordChar = EN_RE.test(term) || JP_RE.test(term);
    if (!term || !hasWordChar) return null;
    if (!meaning && !EN_RE.test(term)) return null;
    if (term && meaning && term.toLowerCase() === meaning.toLowerCase()) meaning = '';

    var needsLookup = !meaning && EN_ONLY_RE.test(term);
    return {
      term: term,
      meaning: meaning,
      tags: tags,
      choices: unique(choices),
      needsLookup: needsLookup,
      raw: original
    };
  }

  /**
   * 3択を作る。カード固有の誤答を優先し、足りなければ他のカードの似た答えから補う。
   * 戻り値は { options: [3件まで], answer: 正解の位置 }。誤答が2つ作れなければ null。
   */
  function buildChoices(card, cards, reverse, rand) {
    var rnd = rand || Math.random;
    var key = reverse ? 'term' : 'meaning';
    var correct = String((card && card[key]) || '').trim();
    if (!correct || !String(card.term || '').trim() || !String(card.meaning || '').trim()) return null;
    var seen = Object.create(null);
    seen[correct.toLowerCase()] = true;
    function take(text) {
      var t = String(text || '').trim();
      if (!t || seen[t.toLowerCase()]) return '';
      seen[t.toLowerCase()] = true;
      return t;
    }
    function shuffle(list) {
      for (var i = list.length - 1; i > 0; i--) {
        var j = Math.floor(rnd() * (i + 1));
        var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
      }
      return list;
    }
    // 登録された誤答は「意味」側のものなので、裏→表では使わない
    var wrong = shuffle(((!reverse && card.choices) || []).slice()).map(take).filter(Boolean).slice(0, 2);
    if (wrong.length < 2) {
      var tags = card.tags || [];
      var near = shuffle((cards || []).filter(function (c) { return c && c.id !== card.id; })).map(function (c) {
        var score = (c.tags || []).some(function (t) { return tags.indexOf(t) !== -1; }) ? 4 : 0;
        if (card.subject && c.subject === card.subject) score += 2;
        if (card.pos && c.pos === card.pos) score += 3;
        return { text: c[key], score: score };
      }).sort(function (a, b) { return b.score - a.score; });
      var pool = near.map(function (n) { return take(n.text); }).filter(Boolean).slice(0, 6);
      wrong = wrong.concat(shuffle(pool)).slice(0, 2);
    }
    if (wrong.length < 2) return null;
    var options = shuffle([correct].concat(wrong));
    return { options: options, answer: options.indexOf(correct) };
  }

  /** 複数行テキストを行ごとに解析。重複（同じ単語）は除外。 */
  function parseText(text, opts) {
    var autoCat = !opts || opts.autoCategorize !== false;
    var lines = String(text || '').split(/\r?\n/);
    var items = [];
    var skipped = [];
    var seen = Object.create(null);

    for (var i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      var item = parseLine(lines[i]);
      if (!item) {
        skipped.push(lines[i].trim());
        continue;
      }
      if (!autoCat) item.tags = [];
      var key = item.term.toLowerCase();
      if (seen[key]) {
        // 既に同じ単語がある場合は、意味が空なら補完する
        if (!seen[key].meaning && item.meaning) seen[key].meaning = item.meaning;
        if (autoCat) seen[key].tags = unique(seen[key].tags.concat(item.tags));
        continue;
      }
      seen[key] = item;
      items.push(item);
    }
    return { items: items, skipped: skipped };
  }

  var SUBJECT_RULES = [
    { name: '物理', re: /抵抗|電圧|電流|起電力|オーム|キルヒホッフ|コンデンサー|電気容量|導体|不導体|絶縁体|半導体|ダイオード|トランジスタ|電球|フィラメント|自由電子|キャリア|加速度|運動方程式|力学|波動|磁場|電磁|熱力学|屈折|ドップラー/ },
    { name: '化学', re: /モル|原子量|分子量|酸化|還元|中和|滴定|電解質|有機化合物|アルカン|芳香族|周期表|化学反応|イオン化エネルギー|電気陰性度/ },
    { name: '生物', re: /細胞|DNA|RNA|光合成|呼吸|酵素|遺伝子|染色体|神経|ホルモン|免疫|生態系|進化|ATP|ミトコンドリア/ },
    { name: '数学', re: /微分|積分|ベクトル|数列|確率|三角関数|対数|指数|複素数|極限|行列|二次関数|余弦定理|正弦定理/ },
    { name: '日本史', re: /幕府|天皇|律令|摂関|戦国|江戸|明治|大正|昭和|一揆|荘園/ },
    { name: '世界史', re: /帝国|王朝|革命|ルネサンス|宗教改革|十字軍|植民地|共和国|冷戦/ },
    { name: '地理', re: /気候|赤道|偏西風|地形|扇状地|三角州|人口|貿易|緯度|経度/ },
    { name: '古文・漢文', re: /助動詞|係り結び|返り点|レ点|漢詩|枕詞|掛詞/ },
    { name: '情報', re: /アルゴリズム|2進数|データベース|プロトコル|IPアドレス|CPU|メモリ|暗号/ }
  ];

  /** パース結果から教科（大枠）を推定（オフライン判定） */
  function guessSubject(items) {
    if (!items || !items.length) return '';
    var enCount = 0;
    for (var i = 0; i < items.length; i++) {
      if (isEnglishTerm(items[i].term)) enCount++;
    }
    if (enCount / items.length >= 0.6) return '英語';

    var scores = Object.create(null);
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      var hay = (it.term || '') + ' ' + (it.meaning || '') + ' ' + ((it.tags || []).join(' '));
      for (var k = 0; k < SUBJECT_RULES.length; k++) {
        var rule = SUBJECT_RULES[k];
        if (rule.re.test(hay)) scores[rule.name] = (scores[rule.name] || 0) + 1;
      }
    }
    var best = '';
    var bestScore = 0;
    Object.keys(scores).forEach(function (name) {
      if (scores[name] > bestScore) {
        bestScore = scores[name];
        best = name;
      }
    });
    var minScore = items.length <= 2 ? 1 : 2;
    return bestScore >= minScore ? best : '';
  }

  function createCard(fields, now) {
    var f = fields || {};
    var t = now || Date.now();
    return {
      id: f.id || uid(),
      term: String(f.term || '').trim(),
      meaning: String(f.meaning || '').trim(),
      definition: String(f.definition || '').trim(),
      reading: String(f.reading || '').trim(),
      audioUrl: String(f.audioUrl || '').trim(),
      example: String(f.example || '').trim(),
      exampleJa: String(f.exampleJa || '').trim(),
      note: String(f.note || '').trim(),
      pos: String(f.pos || '').trim(),
      subject: String(f.subject || '').trim(),
      tags: unique(f.tags || []),
      choices: Array.isArray(f.choices) ? unique(f.choices.map(function (x) { return String(x).trim(); }).filter(Boolean)) : [],
      starred: !!f.starred,
      source: f.source || 'manual',
      status: f.status || 'new', // new | learning | known
      reps: f.reps || 0,
      lapses: f.lapses || 0,
      streak: f.streak || 0,
      interval: f.interval || 0,
      dueAt: f.dueAt || 0,
      createdAt: f.createdAt || t,
      updatedAt: t,
      lastReviewedAt: f.lastReviewedAt || 0
    };
  }

  /** 古いデータやインポートデータを安全な形に整える */
  function normalizeCard(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var term = String(raw.term || '').trim();
    if (!term) return null;
    var c = createCard(raw, raw.createdAt || Date.now());
    c.id = raw.id || c.id;
    c.updatedAt = raw.updatedAt || c.createdAt;
    if (['new', 'learning', 'known'].indexOf(raw.status) === -1) c.status = 'new';
    c.tags = unique(Array.isArray(raw.tags) ? raw.tags.map(String) : []);
    c.subject = String(raw.subject || '').trim();
    c.starred = !!raw.starred;
    // 旧バージョンは英定義を note に「英定義: …」で保存していたため移行する
    if (!c.definition) {
      var legacy = /^英定義[:：]\s*([\s\S]*)$/.exec(c.note);
      if (legacy) {
        c.definition = legacy[1].trim();
        c.note = '';
      }
    }
    return c;
  }

  /**
   * 簡易SRS。
   * grade: 'again'（×） | 'good'（○）
   */
  function schedule(card, grade, now) {
    var t = now || Date.now();
    var c = Object.assign({}, card);
    c.reps = (c.reps || 0) + 1;
    c.updatedAt = t;
    c.lastReviewedAt = t;

    if (grade === 'again') {
      c.lapses = (c.lapses || 0) + 1;
      c.streak = 0;
      c.interval = 0;
      c.status = 'learning';
      // 1回目は数分後、2回目以降は翌日に最優先で再出題
      c.dueAt = t + (c.lapses >= 2 ? DAY : 5 * MIN);
      c.lastGrade = 'again';
    } else {
      c.streak = (c.streak || 0) + 1;
      var days = LADDER[Math.min(c.streak - 1, LADDER.length - 1)];
      c.interval = days;
      c.status = c.streak >= 2 ? 'known' : 'learning';
      c.dueAt = t + Math.round(days * DAY);
      c.lastGrade = 'good';
    }
    return c;
  }

  function isDue(card, now) {
    return card.status !== 'new' && card.dueAt <= (now || Date.now());
  }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  function makeSubtagFilter(subjectKey, rawTag) {
    return 'subtag:' + encodeURIComponent(subjectKey || '__none__') + '/' + encodeURIComponent(rawTag || '__untagged__');
  }

  function parseFilter(filter) {
    var f = String(filter || 'all');
    if (!f || f === 'all') return { kind: 'all', label: 'すべてのカード' };
    if (f === '__starred__') return { kind: 'starred', label: '★ スター付き' };
    if (f === '__untagged__') return { kind: 'untagged', label: '未分類' };
    if (f.indexOf('subject:') === 0) {
      var subKey = f.slice(8) || '__none__';
      var isNone = subKey === '__none__';
      return {
        kind: 'subject',
        subject: isNone ? '' : subKey,
        subjectKey: subKey,
        label: isNone ? '未分類' : subKey
      };
    }
    if (f.indexOf('subtag:') === 0) {
      var body = f.slice(7);
      var slash = body.indexOf('/');
      var sKey = slash >= 0 ? safeDecode(body.slice(0, slash)) : '__none__';
      var tKey = slash >= 0 ? safeDecode(body.slice(slash + 1)) : '__untagged__';
      var subNone = sKey === '__none__' || !sKey;
      var tagNone = tKey === '__untagged__' || !tKey;
      var sLabel = subNone ? '未分類' : sKey;
      var tLabel = tagNone ? '単元なし' : '#' + tKey;
      return {
        kind: 'subtag',
        subject: subNone ? '' : sKey,
        subjectKey: subNone ? '__none__' : sKey,
        tag: tagNone ? '' : tKey,
        label: sLabel + ' / ' + tLabel
      };
    }
    return { kind: 'tag', tag: f, label: '#' + f };
  }

  function matchesTag(card, tag) {
    if (!tag || tag === 'all') return true;
    if (tag === '__untagged__') return !(card.tags && card.tags.length);
    if (tag === '__starred__') return !!card.starred;
    if (tag.indexOf('subject:') === 0) {
      var pSub = parseFilter(tag);
      return String(card.subject || '') === pSub.subject;
    }
    if (tag.indexOf('subtag:') === 0) {
      var p = parseFilter(tag);
      if (String(card.subject || '') !== p.subject) return false;
      if (!p.tag) return !(card.tags && card.tags.length);
      return (card.tags || []).indexOf(p.tag) !== -1;
    }
    return (card.tags || []).indexOf(tag) !== -1;
  }

  /** タグごとの統計（全タグ対象。副タグも含める） */
  function tagSummary(cards, now) {
    var t = now || Date.now();
    var map = Object.create(null);
    var untagged = { total: 0, known: 0, learning: 0, fresh: 0, ready: 0, latestAt: 0 };

    function addStat(bucket, c) {
      bucket.total++;
      if (c.status === 'known') bucket.known++;
      else if (c.status === 'learning') bucket.learning++;
      else bucket.fresh++;
      if (isDue(c, t) || c.status === 'new') bucket.ready++;
      if ((c.createdAt || 0) > bucket.latestAt) bucket.latestAt = c.createdAt || 0;
    }

    (cards || []).forEach(function (c) {
      var tags = c.tags || [];
      if (!tags.length) {
        addStat(untagged, c);
        return;
      }
      tags.forEach(function (tag) {
        if (!map[tag]) {
          map[tag] = { tag: tag, total: 0, known: 0, learning: 0, fresh: 0, ready: 0, latestAt: 0 };
        }
        addStat(map[tag], c);
      });
    });

    var list = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      if (b.latestAt !== a.latestAt) return b.latestAt - a.latestAt;
      return a.tag.localeCompare(b.tag, 'ja');
    });

    return { list: list, untagged: untagged };
  }

  /** カードをジャンル（タグ）ごとにまとめる。all指定時は各カードを主タグ（tags[0]）に1回だけ振り分ける */
  function groupCardsByTag(cards, opts) {
    var o = opts || {};
    var t = o.now || Date.now();
    var filterTag = o.tag || 'all';
    var uncatLabel = o.uncategorizedLabel || '未分類';

    function buildGroup(tagLabel, groupFilterTag, isUncat, list) {
      var sorted = list.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      var known = 0, learning = 0, fresh = 0, ready = 0, latestAt = 0;
      sorted.forEach(function (c) {
        if (c.status === 'known') known++;
        else if (c.status === 'learning') learning++;
        else fresh++;
        if (isDue(c, t) || c.status === 'new') ready++;
        if ((c.createdAt || 0) > latestAt) latestAt = c.createdAt || 0;
      });
      return {
        tag: tagLabel,
        filterTag: groupFilterTag,
        isUncategorized: isUncat,
        cards: sorted,
        total: sorted.length,
        known: known,
        learning: learning,
        fresh: fresh,
        ready: ready,
        latestAt: latestAt
      };
    }

    if (filterTag && filterTag !== 'all') {
      var filtered = (cards || []).filter(function (c) { return matchesTag(c, filterTag); });
      if (!filtered.length) return [];
      var isUncat = filterTag === '__untagged__';
      return [buildGroup(isUncat ? uncatLabel : filterTag, filterTag, isUncat, filtered)];
    }

    var buckets = Object.create(null);
    var order = [];
    (cards || []).forEach(function (c) {
      var hasTags = c.tags && c.tags.length;
      var key = hasTags ? c.tags[0] : '__untagged__';
      if (!buckets[key]) {
        buckets[key] = {
          tag: hasTags ? c.tags[0] : uncatLabel,
          filterTag: key,
          isUncategorized: !hasTags,
          cards: []
        };
        order.push(buckets[key]);
      }
      buckets[key].cards.push(c);
    });

    return order.map(function (b) {
      return buildGroup(b.tag, b.filterTag, b.isUncategorized, b.cards);
    }).sort(function (a, b) {
      if (a.isUncategorized !== b.isUncategorized) return a.isUncategorized ? 1 : -1;
      if (b.latestAt !== a.latestAt) return b.latestAt - a.latestAt;
      return a.tag.localeCompare(b.tag, 'ja');
    });
  }

  /** 教科（大枠）ごとの統計 */
  function subjectSummary(cards, now) {
    var t = now || Date.now();
    var map = Object.create(null);
    var uncategorized = { total: 0, known: 0, learning: 0, fresh: 0, ready: 0, latestAt: 0 };

    function addStat(bucket, c) {
      bucket.total++;
      if (c.status === 'known') bucket.known++;
      else if (c.status === 'learning') bucket.learning++;
      else bucket.fresh++;
      if (isDue(c, t) || c.status === 'new') bucket.ready++;
      if ((c.createdAt || 0) > bucket.latestAt) bucket.latestAt = c.createdAt || 0;
    }

    (cards || []).forEach(function (c) {
      var sub = String(c.subject || '').trim();
      if (!sub) {
        addStat(uncategorized, c);
        return;
      }
      if (!map[sub]) {
        map[sub] = {
          subject: sub,
          key: sub,
          filterTag: 'subject:' + sub,
          total: 0, known: 0, learning: 0, fresh: 0, ready: 0, latestAt: 0
        };
      }
      addStat(map[sub], c);
    });

    var list = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      if (b.latestAt !== a.latestAt) return b.latestAt - a.latestAt;
      return a.subject.localeCompare(b.subject, 'ja');
    });

    return { list: list, untagged: uncategorized, uncategorized: uncategorized };
  }

  /** 教科（大枠） ＞ 単元・ジャンル（tags[0]）の2階層でまとめる */
  function groupCardsBySubject(cards, opts) {
    var o = opts || {};
    var t = o.now || Date.now();
    var filter = o.filter || 'all';
    var uncatSubLabel = o.uncategorizedSubjectLabel || '未分類';
    var uncatUnitLabel = o.uncategorizedUnitLabel || '単元なし';

    var pool = (cards || []).filter(function (c) { return matchesTag(c, filter); });
    var subMap = Object.create(null);
    var subOrder = [];

    pool.forEach(function (c) {
      var sub = String(c.subject || '').trim();
      var key = sub || '__none__';
      if (!subMap[key]) {
        subMap[key] = {
          subject: sub || uncatSubLabel,
          rawSubject: sub,
          subjectKey: key,
          filterTag: 'subject:' + key,
          isUncategorized: !sub,
          cards: []
        };
        subOrder.push(subMap[key]);
      }
      subMap[key].cards.push(c);
    });

    function buildUnitList(subKey, subCards) {
      var unitMap = Object.create(null);
      var unitOrder = [];
      subCards.forEach(function (c) {
        var rawTag = (c.tags && c.tags.length) ? c.tags[0] : '';
        var uKey = rawTag || '__untagged__';
        if (!unitMap[uKey]) {
          unitMap[uKey] = {
            tag: rawTag || uncatUnitLabel,
            rawTag: rawTag,
            filterTag: makeSubtagFilter(subKey, uKey),
            isUncategorized: !rawTag,
            cards: []
          };
          unitOrder.push(unitMap[uKey]);
        }
        unitMap[uKey].cards.push(c);
      });

      return unitOrder.map(function (u) {
        var sorted = u.cards.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
        var known = 0, learning = 0, fresh = 0, ready = 0, starred = 0, latestAt = 0;
        sorted.forEach(function (c) {
          if (c.status === 'known') known++;
          else if (c.status === 'learning') learning++;
          else fresh++;
          if (isDue(c, t) || c.status === 'new') ready++;
          if (c.starred) starred++;
          if ((c.createdAt || 0) > latestAt) latestAt = c.createdAt || 0;
        });
        return {
          tag: u.tag,
          rawTag: u.rawTag,
          filterTag: u.filterTag,
          isUncategorized: u.isUncategorized,
          cards: sorted,
          total: sorted.length,
          known: known,
          learning: learning,
          fresh: fresh,
          ready: ready,
          starred: starred,
          latestAt: latestAt
        };
      }).sort(function (a, b) {
        if (a.isUncategorized !== b.isUncategorized) return a.isUncategorized ? 1 : -1;
        if (b.latestAt !== a.latestAt) return b.latestAt - a.latestAt;
        return a.tag.localeCompare(b.tag, 'ja');
      });
    }

    return subOrder.map(function (s) {
      var sorted = s.cards.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      var known = 0, learning = 0, fresh = 0, ready = 0, starred = 0, latestAt = 0;
      sorted.forEach(function (c) {
        if (c.status === 'known') known++;
        else if (c.status === 'learning') learning++;
        else fresh++;
        if (isDue(c, t) || c.status === 'new') ready++;
        if (c.starred) starred++;
        if ((c.createdAt || 0) > latestAt) latestAt = c.createdAt || 0;
      });
      return {
        subject: s.subject,
        rawSubject: s.rawSubject,
        subjectKey: s.subjectKey,
        filterTag: s.filterTag,
        isUncategorized: s.isUncategorized,
        cards: sorted,
        units: buildUnitList(s.subjectKey, sorted),
        total: sorted.length,
        known: known,
        learning: learning,
        fresh: fresh,
        ready: ready,
        starred: starred,
        latestAt: latestAt
      };
    }).sort(function (a, b) {
      if (a.isUncategorized !== b.isUncategorized) return a.isUncategorized ? 1 : -1;
      if (b.latestAt !== a.latestAt) return b.latestAt - a.latestAt;
      return a.subject.localeCompare(b.subject, 'ja');
    });
  }

  /**
   * 学習キューを作る。
   * mode: 'all' | 'review' | 'new'
   */
  function buildQueue(cards, opts) {
    var o = opts || {};
    var now = o.now || Date.now();
    var tag = o.tag || 'all';
    var limit = o.limit || 20;
    var mode = o.mode || 'all';

    var pool = cards.filter(function (c) {
      return !c.archived && matchesTag(c, tag);
    });

    var due = pool
      .filter(function (c) { return isDue(c, now); })
      .sort(function (a, b) {
        if ((b.lapses || 0) !== (a.lapses || 0)) return (b.lapses || 0) - (a.lapses || 0);
        return a.dueAt - b.dueAt;
      });

    var fresh = pool
      .filter(function (c) { return c.status === 'new'; })
      .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });

    var out;
    if (mode === 'review') out = due;
    else if (mode === 'new') out = fresh;
    else out = due.concat(fresh);

    return out.slice(0, limit);
  }

  /**
   * 紙併用モード用の問題セットを作る。
   * scope: 'all' | 'partial'
   * order: 'priority' | 'random' | 'sequence'
   */
  function buildPaperSet(cards, opts) {
    var o = opts || {};
    var now = o.now || Date.now();
    var filter = o.filter || 'all';
    var scope = o.scope || 'partial';
    var order = o.order || 'priority';
    var count = Math.max(1, Number(o.count) || 20);
    var rng = typeof o.rng === 'function' ? o.rng : Math.random;

    var pool = (cards || []).filter(function (c) {
      return !c.archived && matchesTag(c, filter);
    });

    var ordered;
    if (order === 'sequence') {
      ordered = pool.slice().sort(function (a, b) {
        return (a.createdAt || 0) - (b.createdAt || 0);
      });
    } else if (order === 'random') {
      ordered = pool.slice();
      for (var i = ordered.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var tmp = ordered[i];
        ordered[i] = ordered[j];
        ordered[j] = tmp;
      }
    } else {
      var due = pool.filter(function (c) { return isDue(c, now); }).sort(function (a, b) {
        if ((b.lapses || 0) !== (a.lapses || 0)) return (b.lapses || 0) - (a.lapses || 0);
        return (a.dueAt || 0) - (b.dueAt || 0);
      });
      var fresh = pool.filter(function (c) { return c.status === 'new'; }).sort(function (a, b) {
        return (a.createdAt || 0) - (b.createdAt || 0);
      });
      var rest = pool.filter(function (c) {
        return !isDue(c, now) && c.status !== 'new';
      }).sort(function (a, b) {
        return (a.dueAt || 0) - (b.dueAt || 0);
      });
      ordered = due.concat(fresh, rest);
    }

    return scope === 'all' ? ordered : ordered.slice(0, count);
  }

  function todayKey(ts) {
    var d = new Date(ts || Date.now());
    var mm = String(d.getMonth() + 1).padStart(2, '0');
    var dd = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + mm + '-' + dd;
  }

  function shiftDayKey(key, delta) {
    var parts = key.split('-').map(Number);
    var d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() + delta);
    return todayKey(d.getTime());
  }

  function computeStreak(history, now) {
    var h = history || {};
    var key = todayKey(now);
    var studied = function (k) { return h[k] && h[k].studied > 0; };
    var streak = 0;
    if (!studied(key)) key = shiftDayKey(key, -1);
    while (studied(key)) {
      streak++;
      key = shiftDayKey(key, -1);
    }
    return streak;
  }

  function computeStats(cards, history, now) {
    var t = now || Date.now();
    var stats = {
      total: cards.length, known: 0, learning: 0, fresh: 0,
      due: 0, tags: {}, todayStudied: 0, streak: 0
    };
    var tagSet = {};
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (c.status === 'known') stats.known++;
      else if (c.status === 'learning') stats.learning++;
      else stats.fresh++;
      if (isDue(c, t)) stats.due++;
      for (var j = 0; j < (c.tags || []).length; j++) tagSet[c.tags[j]] = true;
    }
    stats.tags = Object.keys(tagSet).sort();
    var today = (history || {})[todayKey(t)];
    stats.todayStudied = today ? today.studied : 0;
    stats.streak = computeStreak(history, t);
    return stats;
  }

  /** タグごとの「今すぐ学習できる枚数」（復習 + 新規） */
  function tagCounts(cards, now) {
    var t = now || Date.now();
    var out = {};
    cards.forEach(function (c) {
      var n = isDue(c, t) || c.status === 'new' ? 1 : 0;
      if (!n) return;
      var tags = (c.tags || []).length ? c.tags : ['タグなし'];
      tags.forEach(function (tag) {
        out[tag] = (out[tag] || 0) + 1;
      });
    });
    return out;
  }

  /** 例文の中の見出し語を <mark> で強調（HTMLエスケープ込み） */
  function highlight(example, term) {
    var esc = function (s) {
      return String(s).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
      });
    };
    var safe = esc(example || '');
    if (!term) return safe;
    var raw = String(term).trim();
    var pattern;
    if (/\s/.test(raw)) {
      pattern = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    } else {
      pattern = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (pattern.length < 3) return safe;
      pattern = pattern + '[a-z]{0,3}';
    }
    var re = new RegExp('\\b(' + pattern + ')\\b', 'gi');
    return safe.replace(re, '<mark>$1</mark>');
  }

  /** YouTube URL または動画IDから11文字のIDを抽出 */
  function extractYouTubeId(input) {
    var s = String(input || '').trim();
    if (!s) return '';
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    var m = s.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/);
    return m ? m[1] : '';
  }

  /** タイムスタンプ文字列を秒数に変換（例: 01:23.45 / 00:01:23,450 / 1:23） */
  function parseTimestamp(str) {
    var m = String(str || '').trim().match(/^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?$/);
    if (!m) return null;
    var h = m[1] ? Number(m[1]) : 0;
    var min = Number(m[2]);
    var sec = Number(m[3]);
    var ms = m[4] ? Number(String(m[4]).padEnd(3, '0')) : 0;
    return h * 3600 + min * 60 + sec + ms / 1000;
  }

  function splitBilingualLine(line) {
    var s = String(line || '').trim();
    var seps = [' -> ', ' ->', '->', '→', ' | ', '｜'];
    for (var i = 0; i < seps.length; i++) {
      var idx = s.indexOf(seps[i]);
      if (idx > 0) {
        var left = s.slice(0, idx).trim();
        var right = s.slice(idx + seps[i].length).trim();
        if (left && right) return { text: left, ja: right };
      }
    }
    return { text: s, ja: '' };
  }

  /** SRT / WebVTT / YouTube文字起こし / プレーン行を字幕キュー配列に解析 */
  function parseSubtitles(raw) {
    var norm = String(raw || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim();
    if (!norm) return [];

    // 1) SRT / VTT タイムレンジ行があるか確認
    var rangeRe = /^(?:(\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*(?:(\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;
    var lines = norm.split('\n');
    var hasRange = lines.some(function (l) { return rangeRe.test(l.trim()); });

    if (hasRange) {
      var cues = [];
      var cur = null;
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line) {
          if (cur && cur.text) cues.push(cur);
          cur = null;
          continue;
        }
        if (/^WEBVTT/i.test(line) || /^NOTE\b/i.test(line)) continue;
        if (/^\d+$/.test(line) && !cur) continue;
        var rm = line.match(/^((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/);
        if (rm) {
          if (cur && cur.text) cues.push(cur);
          cur = { start: parseTimestamp(rm[1]), end: parseTimestamp(rm[2]), text: '', ja: '' };
          continue;
        }
        if (cur) {
          var cleanLine = line.replace(/<[^>]+>/g, '').trim();
          if (!cleanLine) continue;
          if (!cur.text) {
            cur.text = cleanLine;
          } else if (!cur.ja && JP_RE.test(cleanLine) && !JP_RE.test(cur.text)) {
            cur.ja = cleanLine;
          } else {
            cur.text += ' ' + cleanLine;
          }
        }
      }
      if (cur && cur.text) cues.push(cur);
      return cues.map(function (c) {
        if (!c.ja) {
          var bi = splitBilingualLine(c.text);
          c.text = bi.text;
          c.ja = bi.ja;
        }
        return c;
      });
    }

    // 2) YouTube文字起こし / プレーン行
    var out = [];
    var pendingTime = null;
    var timed = lines.some(function (l) { return /^\s*(?:\d{1,2}:)?\d{1,3}:\d{2}(?!\d*:)/.test(l); });
    // 時刻の直後に付く読み上げ用ラベル(「1分5秒」「1 minute, 5 seconds」)
    var spoken = /^(?:(?:\d+\s*時間\s*)?(?:\d+\s*分\s*)?\d+\s*秒|(?:\d+\s*時間\s*)?\d+\s*分(?!\S*[ぁ-ん])|(?:\d+\s*(?:hours?|minutes?|seconds?)(?:,\s*)?)+)\s*/;
    function push(start, body) {
      var bi = splitBilingualLine(body);
      out.push({ start: start, end: null, text: bi.text, ja: bi.ja });
    }
    for (var j = 0; j < lines.length; j++) {
      var l = lines[j].trim();
      if (!l) continue;
      var tm = l.match(/^((?:\d{1,2}:)?\d{1,3}:\d{2})\s*(.*)$/);
      if (tm) {
        var rest = tm[2].replace(spoken, '').trim();
        pendingTime = parseTimestamp(tm[1]);
        if (rest) { push(pendingTime, rest); pendingTime = null; }
        continue;
      }
      if (!timed) {
        // 時刻なし: 長い段落は文ごとに分ける
        (splitBilingualLine(l).ja ? [l] : l.split(/(?<=[.!?])\s+/))
          .forEach(function (part) { if (part.trim()) push(null, part.trim()); });
        continue;
      }
      var last = out[out.length - 1];
      if (pendingTime !== null) { push(pendingTime, l); pendingTime = null; }
      else if (!last) push(null, l);
      else if (JP_RE.test(l) && !JP_RE.test(last.text)) last.ja = (last.ja + ' ' + l).trim();
      else last.text += ' ' + l;   // 折り返された続きの行
    }
    out.forEach(function (c, i) {
      var next = out[i + 1];
      if (c.start !== null && next && next.start !== null) c.end = next.start;
    });
    return out;
  }

  /** LRC形式またはプレーン歌詞を解析 */
  function parseLrc(raw) {
    var norm = String(raw || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim();
    if (!norm) return [];
    var lines = norm.split('\n');
    var tagRe = /\[(\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\]/g;
    var hasSynced = lines.some(function (l) {
      tagRe.lastIndex = 0;
      return tagRe.test(l);
    });

    if (hasSynced) {
      var out = [];
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line) continue;
        if (/^\[[a-z]+:[^\]]*\]$/i.test(line)) continue;
        tagRe.lastIndex = 0;
        var times = [];
        var m;
        while ((m = tagRe.exec(line)) !== null) {
          var ts = parseTimestamp(m[1]);
          if (ts !== null) times.push(ts);
        }
        var content = line.replace(tagRe, '').trim();
        if (!content) continue;
        var bi = splitBilingualLine(content);
        if (times.length) {
          times.forEach(function (t) {
            out.push({ time: t, text: bi.text, ja: bi.ja });
          });
        } else {
          out.push({ time: null, text: bi.text, ja: bi.ja });
        }
      }
      return out.sort(function (a, b) {
        if (a.time === null && b.time === null) return 0;
        if (a.time === null) return 1;
        if (b.time === null) return -1;
        return a.time - b.time;
      });
    }

    return lines.map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      var bi = splitBilingualLine(l);
      return { time: null, text: bi.text, ja: bi.ja };
    });
  }

  /** 英文を単語タップ可能なトークン列に分解 */
  function tokenizeSentence(text) {
    var s = String(text || '');
    if (!s) return [];
    var re = /([A-Za-z]+(?:['’-][A-Za-z]+)*)/g;
    var tokens = [];
    var last = 0;
    var m;
    while ((m = re.exec(s)) !== null) {
      if (m.index > last) {
        tokens.push({ text: s.slice(last, m.index), word: '', clickable: false });
      }
      var rawWord = m[1];
      var normWord = rawWord.replace(/’/g, "'").replace(/^'+|'+$/g, '');
      tokens.push({ text: rawWord, word: normWord, clickable: !!normWord });
      last = re.lastIndex;
    }
    if (last < s.length) {
      tokens.push({ text: s.slice(last), word: '', clickable: false });
    }
    return tokens;
  }

  /** XML/HTMLエンティティをデコードして余分な改行・空白を整形 */
  function decodeHtmlEntities(str) {
    var s = String(str || '');
    if (!s) return '';
    var decodeOnce = function (txt) {
      return txt
        .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
          var code = parseInt(hex, 16);
          return Number.isFinite(code) ? String.fromCodePoint(code) : '';
        })
        .replace(/&#(\d+);/g, function (_, dec) {
          var code = parseInt(dec, 10);
          return Number.isFinite(code) ? String.fromCodePoint(code) : '';
        })
        .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, function (m, name) {
          return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[name] || m;
        });
    };
    s = decodeOnce(decodeOnce(s));
    return s.replace(/[\u00a0\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  }

  /** YouTube timedtext XML (format="3" <p t d> または <transcript><text start dur>) を解析 */
  function parseYouTubeTimedTextXml(xml) {
    var raw = String(xml || '');
    if (!raw || raw.indexOf('<') === -1) return [];
    var cues = [];
    var m;

    // format="3": <p t="1440" d="1760">...</p>
    var pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    while ((m = pRe.exec(raw)) !== null) {
      var attrs = m[1] || '';
      var body = m[2] || '';
      var tm = attrs.match(/\bt="(\d+(?:\.\d+)?)"/i);
      if (!tm) continue;
      var dm = attrs.match(/\bd="(\d+(?:\.\d+)?)"/i);
      var start = Number(tm[1]) / 1000;
      var dur = dm ? Number(dm[1]) / 1000 : 3;
      var text = decodeHtmlEntities(body.replace(/<[^>]+>/g, ' '));
      if (!text || /^(?:\[[^\]]*\]|\([^)]*\)|♪|\s)+$/i.test(text)) continue;
      cues.push({
        start: Math.round(start * 1000) / 1000,
        end: Math.round((start + Math.max(0.4, dur)) * 1000) / 1000,
        text: text,
        ja: ''
      });
    }
    if (cues.length) {
      for (var i = 0; i < cues.length - 1; i++) {
        if (cues[i].end > cues[i + 1].start) {
          cues[i].end = cues[i + 1].start;
        }
      }
      return cues;
    }

    // legacy: <text start="1.44" dur="1.76">...</text>
    var tRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
    while ((m = tRe.exec(raw)) !== null) {
      var tAttrs = m[1] || '';
      var tBody = m[2] || '';
      var sm = tAttrs.match(/\bstart="(\d+(?:\.\d+)?)"/i);
      if (!sm) continue;
      var drm = tAttrs.match(/\bdur="(\d+(?:\.\d+)?)"/i);
      var st = Number(sm[1]);
      var dr = drm ? Number(drm[1]) : 3;
      var tx = decodeHtmlEntities(tBody.replace(/<[^>]+>/g, ' '));
      if (!tx || /^(?:\[[^\]]*\]|\([^)]*\)|♪|\s)+$/i.test(tx)) continue;
      cues.push({
        start: Math.round(st * 1000) / 1000,
        end: Math.round((st + Math.max(0.4, dr)) * 1000) / 1000,
        text: tx,
        ja: ''
      });
    }
    return cues;
  }

  /** YouTubeチャンネル公式 Atom RSS (<feed>) を解析して最新順の動画一覧を返す */
  function parseYouTubeChannelRss(xml) {
    var raw = String(xml || '');
    if (!raw || raw.indexOf('<entry>') === -1 && raw.indexOf('<feed') === -1) {
      return { channelId: '', title: '', videos: [] };
    }
    var head = raw.split('<entry>')[0] || raw;
    var linkCidMatch = head.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/i);
    var cidMatch = head.match(/<yt:channelId>([^<]+)<\/yt:channelId>/i);
    var chTitleMatch = head.match(/<title>([\s\S]*?)<\/title>/i);
    var rawCid = cidMatch ? cidMatch[1].trim() : '';
    if (rawCid && !/^UC/.test(rawCid) && rawCid.length === 22) rawCid = 'UC' + rawCid;
    var channelId = (linkCidMatch && linkCidMatch[1]) || rawCid;
    var channelTitle = chTitleMatch ? decodeHtmlEntities(chTitleMatch[1]) : '';

    var videos = [];
    var entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
    var m;
    while ((m = entryRe.exec(raw)) !== null) {
      var block = m[1] || '';
      var vidM = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i);
      if (!vidM) continue;
      var videoId = vidM[1].trim();
      var titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
      var pubM = block.match(/<published>([^<]+)<\/published>/i);
      var thumbM = block.match(/<media:thumbnail[^>]*\burl="([^"]+)"/i);
      var authorM = block.match(/<author>\s*<name>([\s\S]*?)<\/name>/i);
      videos.push({
        videoId: videoId,
        title: titleM ? decodeHtmlEntities(titleM[1]) : videoId,
        published: pubM ? pubM[1].trim() : '',
        channelId: channelId,
        author: authorM ? decodeHtmlEntities(authorM[1]) : channelTitle,
        thumbnail: thumbM ? thumbM[1] : ('https://i.ytimg.com/vi/' + videoId + '/mqdefault.jpg')
      });
    }

    videos.sort(function (a, b) {
      var ta = a.published ? Date.parse(a.published) : 0;
      var tb = b.published ? Date.parse(b.published) : 0;
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });

    return { channelId: channelId, title: channelTitle, videos: videos };
  }

  /** iTunes ランキングJSONを {title, artist, art} の配列にする */
  function parseItunesChart(data) {
    var entry = data && data.feed && data.feed.entry;
    return [].concat(entry || []).map(function (e) {
      var images = (e && e['im:image']) || [];
      return {
        title: (e && e['im:name'] && e['im:name'].label) || '',
        artist: (e && e['im:artist'] && e['im:artist'].label) || '',
        art: String((images[images.length - 1] || {}).label || '').replace(/\/\d+x\d+bb/, '/300x300bb')
      };
    }).filter(function (s) { return s.title; });
  }

  /** 複数チャンネルのショート一覧を重複なしの新着順にまとめる */
  function mergeShorts(lists) {
    var seen = Object.create(null);
    return [].concat.apply([], lists || []).filter(function (v) {
      if (!v || !v.videoId || seen[v.videoId]) return false;
      return (seen[v.videoId] = true);
    }).sort(function (a, b) {
      return (Date.parse(b.published) || 0) - (Date.parse(a.published) || 0);
    });
  }

  /** チャンネルURL / @ハンドル / UC... / 動画URL / 検索語を判定 */
  function extractYouTubeChannelInput(input) {
    var s = String(input || '').trim();
    if (!s) return { type: 'empty', value: '' };

    var cidUrl = s.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/i);
    if (cidUrl) return { type: 'channelId', value: cidUrl[1] };
    if (/^UC[A-Za-z0-9_-]{22}$/.test(s)) return { type: 'channelId', value: s };

    var vid = extractYouTubeId(s);
    if (vid && (/youtu\.be\/|youtube\.com\/|^[A-Za-z0-9_-]{11}$/.test(s))) {
      return { type: 'videoId', value: vid };
    }

    var handleUrl = s.match(/youtube\.com\/(@[A-Za-z0-9_.-]+)/i);
    if (handleUrl) return { type: 'handle', value: handleUrl[1] };
    if (/^@[A-Za-z0-9_.-]{2,}$/.test(s)) return { type: 'handle', value: s };

    var customUrl = s.match(/youtube\.com\/(?:c\/|user\/)?([A-Za-z0-9_.-]{2,})/i);
    if (customUrl && !/^(watch|shorts|live|embed|playlist|results|channel)$/i.test(customUrl[1])) {
      return { type: 'handle', value: '@' + customUrl[1].replace(/^@/, '') };
    }

    return { type: 'query', value: s };
  }

  /** YouTube音楽動画タイトルからLRCLIB用のクリーンな曲名クエリを生成 */
  function cleanMusicTitleQuery(title, channel) {
    var t = decodeHtmlEntities(title || '');
    t = t
      .replace(/【[^】]*】/g, ' ')
      .replace(/\[[^\]]*(?:official|lyric|lyrics|mv|pv|audio|video|hd|4k|和訳|日本語訳|sub)[^\]]*\]/gi, ' ')
      .replace(/\([^)]*(?:official|lyric|lyrics|mv|pv|audio|video|hd|4k|visuali[sz]er|live|ver\.?|version|feat\.?|ft\.?)[^)]*\)/gi, ' ')
      .replace(/\|.*$/g, ' ')
      .replace(/\s+(?:official\s+(?:music\s+)?(?:video|audio)|lyric\s+video|lyrics|mv)\b/gi, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    var ch = decodeHtmlEntities(channel || '')
      .replace(/\s*-\s*Topic$/i, '')
      .replace(/\b(?:VEVO|Official)\b/gi, '')
      .trim();

    if (!t) return ch;
    if (ch && t.toLowerCase().indexOf(ch.toLowerCase()) === -1 && ch.length <= 40 && !/(?:歌詞|和訳|lyrics)/i.test(ch)) {
      if (t.indexOf(' - ') === -1 && t.indexOf(' / ') === -1) {
        return (t + ' ' + ch).trim();
      }
    }
    return t.replace(/\s+-\s+/g, ' ').trim();
  }

  /** .env 形式や コピペ文字列から AI接続設定 (BASE_URL / API_KEY / MODEL) を抽出 */
  function parseAiEnvPaste(raw) {
    var text = String(raw || '').trim();
    var out = { matched: false, provider: '', baseUrl: '', apiKey: '', model: '' };
    if (!text) return out;

    function stripQuotes(v) {
      var s = String(v || '').trim().replace(/[;,\s]+$/, '');
      if ((s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') ||
          (s.charAt(0) === "'" && s.charAt(s.length - 1) === "'")) {
        s = s.slice(1, -1).trim();
      }
      return s;
    }

    function normalizeBaseUrl(u) {
      var s = stripQuotes(u).replace(/\s+/g, '');
      if (!s) return '';
      s = s.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '');
      return /^https?:\/\//i.test(s) ? s : '';
    }

    var rawLines = text.replace(/\r\n?/g, '\n').split('\n');
    var entries = [];
    rawLines.forEach(function (line) {
      var trimmed = line.trim();
      if (!trimmed || trimmed.charAt(0) === '#') return;
      var parts = trimmed.split(/\s+(?=(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=)/);
      parts.forEach(function (p) { entries.push(p.trim()); });
    });

    var keySourceName = '';
    entries.forEach(function (entry) {
      var m = entry.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|:)\s*(.+)$/);
      if (!m) return;
      var k = m[1].toUpperCase();
      var val = stripQuotes(m[2]);
      if (!val) return;
      if (k === 'BASE_URL' || k === 'OPENAI_BASE_URL' || k === 'FREELM_BASE_URL' ||
          k === 'FREELMAPI_BASE_URL' || k === 'API_BASE_URL' || k === 'ENDPOINT' || k === 'URL') {
        var normUrl = normalizeBaseUrl(val);
        if (normUrl) {
          out.baseUrl = normUrl;
          out.matched = true;
        }
      } else if (k === 'API_KEY' || k === 'OPENAI_API_KEY' || k === 'FREELM_API_KEY' ||
                 k === 'FREELMAPI_API_KEY' || k === 'GEMINI_API_KEY' || k === 'GOOGLE_API_KEY' ||
                 k === 'KEY' || k === 'TOKEN') {
        var cleanKey = val.replace(/^Bearer\s+/i, '').trim();
        if (cleanKey) {
          out.apiKey = cleanKey;
          keySourceName = k;
          out.matched = true;
        }
      } else if (k === 'MODEL' || k === 'OPENAI_MODEL' || k === 'FREELM_MODEL' || k === 'GEMINI_MODEL') {
        out.model = val;
        out.matched = true;
      }
    });

    if (!out.matched) {
      if (/^https?:\/\/\S+$/i.test(text)) {
        out.baseUrl = normalizeBaseUrl(text);
        out.matched = !!out.baseUrl;
      } else if (/^AIza[A-Za-z0-9_-]{10,}$/.test(text)) {
        out.apiKey = text;
        out.matched = true;
      } else if (/^(?:freellmapi-|sk-)[A-Za-z0-9_-]{8,}$/i.test(text)) {
        out.apiKey = text;
        out.matched = true;
      }
    }

    if (out.baseUrl || keySourceName === 'OPENAI_API_KEY' || keySourceName === 'FREELM_API_KEY' ||
        keySourceName === 'FREELMAPI_API_KEY' || /^(?:freellmapi-|sk-)/i.test(out.apiKey)) {
      out.provider = 'freellmapi';
    } else if (keySourceName === 'GEMINI_API_KEY' || keySourceName === 'GOOGLE_API_KEY' || /^AIza/.test(out.apiKey)) {
      out.provider = 'gemini';
    }

    return out;
  }

  var VOCAB_STOPWORDS = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'where', 'while',
    'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'onto', 'out', 'over',
    'to', 'up', 'with', 'without', 'about', 'after', 'before', 'between', 'through',
    'during', 'under', 'above', 'below', 'off', 'down', 'near', 'around', 'against',
    'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'yourself',
    'he', 'him', 'his', 'himself', 'she', 'her', 'hers', 'herself',
    'it', 'its', 'itself', 'we', 'us', 'our', 'ours', 'ourselves',
    'they', 'them', 'their', 'theirs', 'themselves',
    'this', 'that', 'these', 'those', 'who', 'whom', 'whose', 'which', 'what',
    'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'have', 'has', 'had', 'having', 'do', 'does', 'did', 'doing', 'done',
    'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
    'not', 'no', 'nor', 'yes', 'yeah', 'oh', 'ah', 'hey', 'well', 'okay', 'ok',
    'so', 'very', 'too', 'also', 'just', 'only', 'even', 'still', 'yet', 'already',
    'now', 'here', 'there', 'today', 'tomorrow', 'yesterday',
    'all', 'any', 'both', 'each', 'every', 'few', 'many', 'more', 'most', 'much',
    'other', 'another', 'some', 'such', 'than', 'own', 'same',
    'one', 'two', 'three', 'four', 'five', 'first', 'last', 'next', 'new', 'old',
    'good', 'bad', 'big', 'small', 'long', 'short', 'high', 'low', 'right', 'left',
    'get', 'got', 'go', 'goes', 'went', 'gone', 'going', 'come', 'came', 'coming',
    'make', 'made', 'making', 'take', 'took', 'taken', 'give', 'gave', 'given',
    'see', 'saw', 'seen', 'know', 'knew', 'known', 'think', 'thought',
    'say', 'said', 'tell', 'told', 'ask', 'want', 'need', 'like', 'love', 'feel',
    'look', 'use', 'used', 'find', 'found', 'way', 'day', 'time', 'man', 'men',
    'woman', 'women', 'thing', 'things', 'people', 'person', 'back', 'really',
    'maybe', 'always', 'never', 'often', 'sometimes', 'ever', 'let', 'put', 'keep',
    'because', 'cause', 'cos', 'until', 'till', 'since', 'though', 'although',
    'how', 'why', 'please', 'thank', 'thanks', 'sorry', 'hello', 'bye',
    "don't", "doesn't", "didn't", "won't", "wouldn't", "can't", "couldn't",
    "shouldn't", "isn't", "aren't", "wasn't", "weren't", "haven't", "hasn't",
    "hadn't", "i'm", "i've", "i'll", "i'd", "you're", "you've", "you'll", "you'd",
    "he's", "she's", "it's", "we're", "we've", "we'll", "they're", "they've",
    "that's", "there's", "here's", "what's", "who's", "let's", "ain't", "gonna", "wanna", "gotta"
  ]);

  var PHRASE_PARTICLES = new Set([
    'up', 'out', 'off', 'on', 'in', 'away', 'back', 'down', 'over', 'through',
    'around', 'along', 'into', 'for', 'after', 'with', 'about', 'to', 'from'
  ]);

  var PHRASE_BASE_VERBS = new Set([
    'give', 'get', 'go', 'come', 'make', 'take', 'look', 'put', 'keep', 'find', 'let'
  ]);

  /** AI未設定時・オフライン用のローカル単語/表現候補抽出（字幕・歌詞配列から重要語を抽出） */
  function extractLocalVocabCandidates(cues, opts) {
    var list = Array.isArray(cues) ? cues : [];
    var o = opts || {};
    var detail = o.detailLevel === 'detailed' ? 'detailed' : 'simple';
    var targetType = o.targetType === 'words' || o.targetType === 'phrases' ? o.targetType : 'both';
    var exclude = new Set();
    if (o.excludeTerms) {
      if (typeof o.excludeTerms.forEach === 'function') {
        o.excludeTerms.forEach(function (t) { exclude.add(String(t || '').trim().toLowerCase()); });
      } else if (Array.isArray(o.excludeTerms)) {
        o.excludeTerms.forEach(function (t) { exclude.add(String(t || '').trim().toLowerCase()); });
      }
    }

    var wordMap = Object.create(null);
    var phraseMap = Object.create(null);

    for (var i = 0; i < list.length; i++) {
      var cue = list[i];
      var sentence = String((cue && cue.text) || '').trim();
      var sentenceJa = String((cue && cue.ja) || '').trim();
      if (!sentence) continue;

      var rawWords = [];
      var tokens = tokenizeSentence(sentence);
      for (var t = 0; t < tokens.length; t++) {
        if (!tokens[t].clickable) continue;
        var w = tokens[t].word;
        var lower = w.toLowerCase();
        rawWords.push({ word: w, lower: lower });

        if (targetType === 'phrases') continue;
        if (lower.length < 3) continue;
        if (VOCAB_STOPWORDS.has(lower)) continue;
        if (exclude.has(lower)) continue;
        if (/^\d+$/.test(lower)) continue;

        if (!wordMap[lower]) {
          wordMap[lower] = {
            term: lower,
            count: 0,
            example: sentence,
            exampleJa: sentenceJa,
            isPhrase: false
          };
        }
        wordMap[lower].count++;
        if (!wordMap[lower].exampleJa && sentenceJa) wordMap[lower].exampleJa = sentenceJa;
      }

      if (targetType !== 'words' && rawWords.length >= 2) {
        for (var j = 0; j < rawWords.length - 1; j++) {
          var a = rawWords[j].lower;
          var b = rawWords[j + 1].lower;
          if (a.length < 2 || b.length < 2) continue;
          var isParticlePhrase = (!VOCAB_STOPWORDS.has(a) || PHRASE_BASE_VERBS.has(a)) && PHRASE_PARTICLES.has(b);
          var isContentCollocation = !VOCAB_STOPWORDS.has(a) && !VOCAB_STOPWORDS.has(b) && a !== b;
          if (!isParticlePhrase && !isContentCollocation) continue;
          var phr = a + ' ' + b;
          if (exclude.has(phr)) continue;
          if (!phraseMap[phr]) {
            phraseMap[phr] = {
              term: phr,
              count: 0,
              example: sentence,
              exampleJa: sentenceJa,
              isPhrase: true,
              isParticlePhrase: isParticlePhrase
            };
          }
          phraseMap[phr].count++;
        }
      }
    }

    var candidates = [];
    Object.keys(wordMap).forEach(function (k) {
      var item = wordMap[k];
      var lenBonus = Math.min(8, Math.max(0, item.term.length - 4)) * 1.4;
      var freqBonus = Math.min(4, item.count) * 1.1;
      item.score = lenBonus + freqBonus + (item.exampleJa ? 0.5 : 0);
      candidates.push(item);
    });
    Object.keys(phraseMap).forEach(function (k) {
      var item = phraseMap[k];
      if (targetType === 'phrases' || item.isParticlePhrase || item.count >= 2) {
        item.score = (item.isParticlePhrase ? 7.5 : 5.5) + Math.min(4, item.count) * 1.5;
        candidates.push(item);
      }
    });

    candidates.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.term.localeCompare(b.term);
    });

    var limit = detail === 'detailed' ? 35 : 12;
    return candidates.slice(0, limit).map(function (c) {
      return {
        term: c.term,
        meaning: '',
        reading: '',
        pos: c.isPhrase ? '表現' : '',
        example: c.example,
        exampleJa: c.exampleJa,
        note: ''
      };
    });
  }

  var api = {
    DAY: DAY, MIN: MIN, LADDER: LADDER,
    uid: uid, unique: unique,
    isEnglishTerm: isEnglishTerm, parseTagInput: parseTagInput,
    guessSubject: guessSubject,
    makeSubtagFilter: makeSubtagFilter, parseFilter: parseFilter,
    parseLine: parseLine, parseText: parseText,
    extractTags: extractTags,
    createCard: createCard, normalizeCard: normalizeCard,
    schedule: schedule, isDue: isDue, buildQueue: buildQueue, buildPaperSet: buildPaperSet,
    computeStats: computeStats, tagCounts: tagCounts, computeStreak: computeStreak,
    tagSummary: tagSummary, groupCardsByTag: groupCardsByTag,
    subjectSummary: subjectSummary, groupCardsBySubject: groupCardsBySubject,
    todayKey: todayKey, shiftDayKey: shiftDayKey, highlight: highlight,
    extractYouTubeId: extractYouTubeId, parseSubtitles: parseSubtitles, parseTimestamp: parseTimestamp,
    parseLrc: parseLrc, tokenizeSentence: tokenizeSentence,
    decodeHtmlEntities: decodeHtmlEntities,
    parseYouTubeTimedTextXml: parseYouTubeTimedTextXml,
    parseYouTubeChannelRss: parseYouTubeChannelRss,
    mergeShorts: mergeShorts,
    buildChoices: buildChoices,
    parseItunesChart: parseItunesChart,
    extractYouTubeChannelInput: extractYouTubeChannelInput,
    cleanMusicTitleQuery: cleanMusicTitleQuery,
    parseAiEnvPaste: parseAiEnvPaste,
    extractLocalVocabCandidates: extractLocalVocabCandidates,
    matchesTag: matchesTag
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AppCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
