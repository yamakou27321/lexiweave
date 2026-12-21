const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');

test('parse: 矢印区切り', () => {
  const r = C.parseLine('accommodate -> 収容する、要望に応える');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '収容する、要望に応える');
  assert.equal(r.needsLookup, false);
});

test('parse: 全角コロン区切り', () => {
  const r = C.parseLine('accommodate：収容する');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '収容する');
});

test('parse: 空白のみ（英語→日本語の境界を自動判定）', () => {
  const r = C.parseLine('available 空いている、対応できる #接客 #仕事');
  assert.equal(r.term, 'available');
  assert.equal(r.meaning, '空いている、対応できる');
  assert.deepEqual(r.tags, ['接客', '仕事']);
});

test('parse: 英単語だけ → 自動補完フラグ', () => {
  const r = C.parseLine('accommodate');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '');
  assert.equal(r.needsLookup, true);
});

test('parse: 箇条書きマーカーと番号を除去', () => {
  assert.equal(C.parseLine('- accommodate 収容する').term, 'accommodate');
  assert.equal(C.parseLine('1. accommodate 収容する').term, 'accommodate');
  assert.equal(C.parseLine('・accommodate 収容する').term, 'accommodate');
});

test('parse: 句動詞は複数語のまま保持', () => {
  const r = C.parseLine('take care of 世話する');
  assert.equal(r.term, 'take care of');
  assert.equal(r.meaning, '世話する');
});

test('parse: 括弧形式', () => {
  const r = C.parseLine('accommodate（収容する） #仕事');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '収容する');
  assert.deepEqual(r.tags, ['仕事']);
});

test('parse: カンマ区切り', () => {
  const r = C.parseLine('accommodate, 収容する');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '収容する');
});

test('parse: 日本語→英語の順も反転して解釈', () => {
  const r = C.parseLine('収容する accommodate');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '収容する');
});

test('parse: 英語の意味も保持（辞書コピペ）', () => {
  const r = C.parseLine('accommodate: to provide room for');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, 'to provide room for');
  assert.equal(r.needsLookup, false);
});

test('parse: ハイフンを含む語を壊さない', () => {
  const r = C.parseLine('well-being -> 幸福');
  assert.equal(r.term, 'well-being');
  assert.equal(r.meaning, '幸福');
});

test('parse: タグだけの行は無視', () => {
  assert.equal(C.parseLine('#接客'), null);
  assert.equal(C.parseLine('   '), null);
});

test('parseText: 重複をまとめ、意味を補完', () => {
  const r = C.parseText('apple\napple -> りんご\nbanana #日常');
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].meaning, 'りんご');
  assert.deepEqual(r.items[0].tags, []);
  assert.deepEqual(r.items[1].tags, ['日常']);
});

test('parseText: 空行とゴミ行をスキップ', () => {
  const r = C.parseText('\n\n  \n#メモ\n# 見出し');
  assert.equal(r.items.length, 0);
  assert.equal(r.skipped.length, 2);
});

test('parse: 全角の英数字・記号も半角に正規化して解析', () => {
  const r = C.parseLine('ａｃｃｏｍｍｏｄａｔｅ：収容する ＃接客');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '収容する');
  assert.deepEqual(r.tags, ['接客']);
});

test('parse: 丸数字の箇条書き記号を除去', () => {
  assert.equal(C.parseLine('① accommodate 収容する').term, 'accommodate');
  assert.equal(C.parseLine('⑩ itinerary 旅程').term, 'itinerary');
});

test('card: 英語定義は definition に保存され、メモと混ざらない', () => {
  const c = C.createCard({ term: 'resilient', definition: 'returning quickly', note: '自分用メモ' });
  assert.equal(c.definition, 'returning quickly');
  assert.equal(c.note, '自分用メモ');
});

test('card: 旧データの「英定義:」メモを definition に移行', () => {
  const c = C.normalizeCard({ term: 'resilient', note: '英定義: returning quickly' });
  assert.equal(c.definition, 'returning quickly');
  assert.equal(c.note, '');
  const kept = C.normalizeCard({ term: 'resilient', note: '現場ではこう使う' });
  assert.equal(kept.definition, '');
  assert.equal(kept.note, '現場ではこう使う');
});

test('parse: セミコロン区切りと数字・記号だけの行を除外', () => {
  const r = C.parseLine('apple; りんご');
  assert.equal(r.term, 'apple');
  assert.equal(r.meaning, 'りんご');
  assert.equal(C.parseLine('2026'), null);
  assert.equal(C.parseLine('---'), null);
  assert.equal(C.parseLine('12:34'), null);
});

test('parse: OCRが日本語の間に入れた空白を詰める', () => {
  const r = C.parseLine('accommodate 収容 する');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '収容する');
  const r2 = C.parseLine('available 空い て いる');
  assert.equal(r2.meaning, '空いている');
});

test('parse: URL行の除外とスラッシュ・中黒区切り', () => {
  assert.equal(C.parseLine('https://example.com'), null);
  assert.equal(C.parseLine('収容する'), null);
  const r = C.parseLine('accommodate/収容する');
  assert.equal(r.term, 'accommodate');
  assert.equal(r.meaning, '収容する');
  const r2 = C.parseLine('accommodate・収容する');
  assert.equal(r2.meaning, '収容する');
});

test('preset: 117語・重複なし・意味とタグが揃っている', () => {
  require('../js/preset.js');
  const items = globalThis.AppPreset.items;
  assert.equal(items.length, 117);
  assert.equal(new Set(items.map((i) => i.term)).size, items.length);
  assert.ok(items.every((i) => i.term && i.meaning && i.tags.length));
});

test('srs: 1回目の×は5分後', () => {
  const now = 1700000000000;
  const c = C.schedule({ reps: 0, lapses: 0, streak: 0 }, 'again', now);
  assert.equal(c.status, 'learning');
  assert.equal(c.lapses, 1);
  assert.equal(c.dueAt, now + 5 * 60000);
});

test('srs: 2回目の×は翌日', () => {
  const now = 1700000000000;
  const c = C.schedule({ reps: 1, lapses: 1, streak: 0 }, 'again', now);
  assert.equal(c.dueAt, now + 86400000);
});

test('srs: ○を重ねると習得済みになり間隔が伸びる', () => {
  let now = 1700000000000;
  let c = C.createCard({ term: 'x' }, now);
  c = C.schedule(c, 'good', now);
  assert.equal(c.status, 'learning');
  assert.equal(c.dueAt, now + 0.5 * 86400000);

  now += 1000;
  c = C.schedule(c, 'good', now);
  assert.equal(c.status, 'known');
  assert.equal(c.streak, 2);
  assert.equal(c.dueAt, now + 86400000);

  now += 1000;
  c = C.schedule(c, 'good', now);
  assert.equal(c.dueAt, now + 3 * 86400000);
});

test('srs: ×で連勝がリセットされる', () => {
  const now = 1700000000000;
  let c = C.createCard({ term: 'x' }, now);
  c = C.schedule(c, 'good', now);
  c = C.schedule(c, 'good', now + 1);
  assert.equal(c.status, 'known');
  c = C.schedule(c, 'again', now + 2);
  assert.equal(c.streak, 0);
  assert.equal(c.status, 'learning');
});

test('queue: 復習は lapses が多い順、新規は後ろ', () => {
  const now = 1700000000000;
  const cards = [
    C.createCard({ term: 'new1' }, now),
    Object.assign(C.createCard({ term: 'due1' }, now), { status: 'learning', dueAt: now - 100, lapses: 1 }),
    Object.assign(C.createCard({ term: 'due2' }, now), { status: 'learning', dueAt: now - 900, lapses: 3 }),
    Object.assign(C.createCard({ term: 'future' }, now), { status: 'known', dueAt: now + 99999 })
  ];
  const q = C.buildQueue(cards, { now, mode: 'all', limit: 10 });
  assert.deepEqual(q.map(c => c.term), ['due2', 'due1', 'new1']);

  const reviewOnly = C.buildQueue(cards, { now, mode: 'review' });
  assert.deepEqual(reviewOnly.map(c => c.term), ['due2', 'due1']);
});

test('queue: タグ絞り込み', () => {
  const now = 1700000000000;
  const cards = [
    C.createCard({ term: 'a', tags: ['接客'] }, now),
    C.createCard({ term: 'b', tags: ['仕事'] }, now)
  ];
  const q = C.buildQueue(cards, { now, tag: '接客' });
  assert.deepEqual(q.map(c => c.term), ['a']);
});

test('stats: 件数とタグ一覧', () => {
  const now = 1700000000000;
  const cards = [
    C.createCard({ term: 'a', tags: ['接客'] }, now),
    Object.assign(C.createCard({ term: 'b', tags: ['仕事'] }, now), { status: 'known', dueAt: now + 999999 }),
    Object.assign(C.createCard({ term: 'c', tags: ['接客'] }, now), { status: 'learning', dueAt: now - 1 })
  ];
  const s = C.computeStats(cards, {}, now);
  assert.equal(s.total, 3);
  assert.equal(s.known, 1);
  assert.equal(s.learning, 1);
  assert.equal(s.fresh, 1);
  assert.equal(s.due, 1);
  assert.deepEqual(s.tags, ['仕事', '接客'].sort());
});

test('streak: 連続日数を数える', () => {
  const now = new Date(2026, 11, 2, 12).getTime();
  const history = {};
  history[C.todayKey(now)] = { studied: 3 };
  history[C.shiftDayKey(C.todayKey(now), -1)] = { studied: 1 };
  history[C.shiftDayKey(C.todayKey(now), -2)] = { studied: 5 };
  assert.equal(C.computeStreak(history, now), 3);
});

test('highlight: 見出し語を強調しつつHTMLを無害化', () => {
  const out = C.highlight('We can accommodate <script> you.', 'accommodate');
  assert.ok(out.includes('<mark>accommodate</mark>'));
  assert.ok(!out.includes('<script>'));
});

test('highlight: 句動詞はフレーズ全体を強調', () => {
  const out = C.highlight('Please take care of the guest.', 'take care of');
  assert.ok(out.includes('<mark>take care of</mark>'));
});

test('parseText: 日本語一問一答65行をすべて認識しジャンル別に集計できる', () => {
  const input = [
    '回路上の2点間に複数の抵抗があるときの、その2点間の抵抗の値 -> 合成抵抗 #抵抗の接続',
    '直列接続で、各抵抗に流れる電流の関係 -> 等しい #抵抗の接続',
    '直列接続で、全体に加わる電圧の関係 -> 各抵抗に加わる電圧の和 #抵抗の接続',
    '並列接続で、各抵抗に加わる電圧の関係 -> 等しい #抵抗の接続',
    '並列接続で、全体に流れる電流の関係 -> 各抵抗に流れる電流の和 #抵抗の接続',
    '回路中の任意の分岐点に流れこむ電流の総和は、流れ出る電流の総和に等しいという法則 -> キルヒホッフの第1法則 #抵抗の接続',
    '回路内の任意の閉じた経路に沿って見ると、起電力の和は電圧降下の和に等しいという法則 -> キルヒホッフの第2法則 #抵抗の接続',
    'オームの法則の公式 -> V = RI #抵抗の接続',
    '抵抗の直列接続における合成抵抗の公式 -> R = R1 + R2 #抵抗の接続',
    '抵抗の並列接続における合成抵抗の公式 -> 1/R = 1/R1 + 1/R2 #抵抗の接続',
    '電気を通しやすい物質 -> 導体 #白熱電球',
    '電気を通さない物質 -> 不導体・絶縁体 #白熱電球',
    '金属は導体と不導体のどちらか -> 導体 #白熱電球',
    'アクリルやガラスは導体と不導体のどちらか -> 不導体 #白熱電球',
    'ケイ素SiやゲルマニウムGeのように、抵抗が絶縁体と導体の中間である物質 -> 半導体 #白熱電球',
    '金属内で原子を離れて自由に動きまわれる電子 -> 自由電子 #白熱電球',
    '電子が離れて正の電荷をもつ金属原子 -> 金属イオン #白熱電球',
    '金属内を電流が流れているとき、自由電子が動く向きは電流に対してどちらか -> 逆向き #白熱電球',
    '金属の抵抗の主な原因となる、自由電子の移動を妨げる原子の運動 -> 熱運動 #白熱電球',
    '金属に電流が流れると熱が発生し、温度はどうなるか -> 上昇する #白熱電球',
    '金属の温度が上昇すると、金属イオンの熱運動はどうなるか -> 激しくなる #白熱電球',
    '金属（白熱電球のフィラメント）は温度が高くなると抵抗の値はどうなるか -> 大きくなる #白熱電球',
    '起電力E、抵抗R、白熱電球を直列につないだときの電球の電圧Vと電流Iの関係式 -> E = V + RI #白熱電球',
    '2枚の極板上に電荷を蓄える装置 -> コンデンサー #コンデンサー',
    'コンデンサーに直流電圧を加えたとき、電子が集まった極板は何に帯電するか -> 負 #コンデンサー',
    'コンデンサーに直流電圧を加えたとき、電子が不足状態になった極板は何に帯電するか -> 正 #コンデンサー',
    '直流電圧を取り去ってもコンデンサーの極板上に電荷が維持される原因となる力 -> 静電気力 #コンデンサー',
    'コンデンサーに電荷をたくわえること -> 充電 #コンデンサー',
    'コンデンサーにたくわえられた電荷が電流として流れること -> 放電 #コンデンサー',
    'コンデンサーの充電中、回路の電流はどうなるか -> 流れる #コンデンサー',
    'コンデンサーの充電が終わると、回路の電流はどうなるか -> とまる #コンデンサー',
    'コンデンサーにたくわえられる電気量Qと極板間の電位差Vの関係 -> 比例する #コンデンサー',
    'コンデンサーの電気量Q、電気容量C、電位差Vの関係式 -> Q = CV #コンデンサー',
    'Q = CV における比例定数Cの名称 -> 電気容量 #コンデンサー',
    '電気容量の単位 -> F（ファラド） #コンデンサー',
    '起電力E、抵抗R、電気容量Cの回路でスイッチを閉じた直後にコンデンサーにかかる電圧 -> 0 #コンデンサー',
    '起電力E、抵抗R、電気容量Cの回路でスイッチを閉じた直後に抵抗にかかる電圧 -> E #コンデンサー',
    '起電力E、抵抗R、電気容量Cの回路でスイッチを閉じた直後に抵抗に流れる電流 -> E/R #コンデンサー',
    '起電力E、抵抗R、電気容量Cの回路で十分な時間が経過した後に抵抗を流れる電流 -> 0 #コンデンサー',
    '起電力E、抵抗R、電気容量Cの回路で十分な時間が経過した後にコンデンサーにかかる電圧 -> E #コンデンサー',
    '起電力E、抵抗R、電気容量Cの回路で十分な時間が経過した後にコンデンサーに蓄えられる電荷 -> CE #コンデンサー',
    'コンデンサーの放電にかかる時間を短くするには、回路の抵抗をどう変えればよいか -> 小さくする #コンデンサー',
    'ケイ素やゲルマニウムの単体からなる半導体 -> 真性半導体 #ダイオード・トランジスタ',
    '半導体に微量のリンやアルミニウムなど不純物をまぜた半導体 -> 不純物半導体 #ダイオード・トランジスタ',
    '金属や半導体で電流を運ぶもの -> キャリア #ダイオード・トランジスタ',
    '金属のキャリアは何か -> 自由電子 #ダイオード・トランジスタ',
    '電子がキャリアになる半導体 -> n型半導体 #ダイオード・トランジスタ',
    '半導体で電子が不足した部分にできる、正の電荷のように振る舞うもの -> ホール #ダイオード・トランジスタ',
    'ホールがキャリアになる半導体 -> p型半導体 #ダイオード・トランジスタ',
    '半導体は温度が高くなるとキャリアが増加し、抵抗はどうなるか -> 小さくなる #ダイオード・トランジスタ',
    '4個の価電子をもつケイ素に、5個の価電子をもつリンを微量混ぜると何型半導体になるか -> n型半導体 #ダイオード・トランジスタ',
    '4個の価電子をもつケイ素に、3個の価電子をもつアルミニウムを微量混ぜると何型半導体になるか -> p型半導体 #ダイオード・トランジスタ',
    '1つの面を境にして一方がp型半導体、他方がn型半導体を接合すること -> pn接合 #ダイオード・トランジスタ',
    '一方向にのみ電流を流すはたらき -> 整流作用 #ダイオード・トランジスタ',
    '整流作用を示す素子（p型半導体とn型半導体を接合したもの） -> ダイオード #ダイオード・トランジスタ',
    'ダイオードのp型側に正、n型側に負の電圧をかけ、電流が流れる接続の方向 -> 順方向 #ダイオード・トランジスタ',
    'ダイオードのp型側に負、n型側に正の電圧をかけ、電流が流れない接続の方向 -> 逆方向 #ダイオード・トランジスタ',
    '電池をダイオードの逆方向に接続したとき、ホールと電子が接合面から遠ざかって接合面にできる層 -> 空乏層 #ダイオード・トランジスタ',
    '微弱な電流の変化を大きな電流の変化に変えることができる素子 -> トランジスタ #ダイオード・トランジスタ',
    'n型半導体中に、p型の薄い領域をつくったトランジスタ -> npn型トランジスタ #ダイオード・トランジスタ',
    'トランジスタにある3つの端子（E、B、C）の名称 -> エミッタ、ベース、コレクタ #ダイオード・トランジスタ',
    'npn型トランジスタでベースからエミッタに少しの電流を流すと、コレクタからエミッタに流れる電流はどれくらいになるか -> 数百倍 #ダイオード・トランジスタ',
    'npn型トランジスタで大きな電流が流れる向き -> コレクタからエミッタ #ダイオード・トランジスタ',
    'エミッターベース間に流れる小さな電流を入力すると、コレクターエミッタ間に大きな電流が流れる働き -> 増幅作用 #ダイオード・トランジスタ',
    'エミッターベース間に入力があった時だけ、コレクターエミッタ間に大きな電流が流れる働き -> スイッチ作用 #ダイオード・トランジスタ'
  ].join('\n');

  const r = C.parseText(input);
  assert.equal(r.items.length, 65);
  assert.equal(r.skipped.length, 0);

  const cards = r.items.map((it, i) => C.createCard(it, 1000 + i));
  const summary = C.tagSummary(cards, 2000);
  const byTag = Object.fromEntries(summary.list.map((s) => [s.tag, s.total]));
  assert.deepEqual(byTag, {
    '抵抗の接続': 10,
    '白熱電球': 13,
    'コンデンサー': 19,
    'ダイオード・トランジスタ': 23
  });

  const qCv = r.items.find((it) => it.term.includes('Q = CV における'));
  assert.equal(qCv.meaning, '電気容量');
  const zeroV = r.items.find((it) => it.term.includes('スイッチを閉じた直後にコンデンサーにかかる電圧'));
  assert.equal(zeroV.meaning, '0');
  const er = r.items.find((it) => it.term.includes('スイッチを閉じた直後に抵抗に流れる電流'));
  assert.equal(er.meaning, 'E/R');
  const parallel = r.items.find((it) => it.term.includes('並列接続における合成抵抗の公式'));
  assert.equal(parallel.meaning, '1/R = 1/R1 + 1/R2');
});

test('isEnglishTerm と parseTagInput', () => {
  assert.equal(C.isEnglishTerm('accommodate'), true);
  assert.equal(C.isEnglishTerm('take care of'), true);
  assert.equal(C.isEnglishTerm('ケイ素Si'), false);
  assert.equal(C.isEnglishTerm('オームの法則'), false);
  assert.equal(C.isEnglishTerm(''), false);

  assert.deepEqual(C.parseTagInput('#物理, 抵抗の接続、 #物理  テスト'), ['物理', '抵抗の接続', 'テスト']);
});

test('groupCardsByTag: ジャンルごとにまとめ、未分類を末尾に置き、重複表示しない', () => {
  const cards = [
    C.createCard({ term: 'q1', meaning: 'a1', tags: ['抵抗の接続'] }, 100),
    C.createCard({ term: 'q2', meaning: 'a2', tags: ['コンデンサー', '物理'] }, 300),
    C.createCard({ term: 'q3', meaning: 'a3', tags: [] }, 400),
    C.createCard({ term: 'q4', meaning: 'a4', tags: ['抵抗の接続'] }, 200)
  ];

  const groups = C.groupCardsByTag(cards, { now: 500, tag: 'all' });
  assert.deepEqual(groups.map((g) => g.tag), ['コンデンサー', '抵抗の接続', '未分類']);
  assert.equal(groups[0].cards.length, 1);
  assert.equal(groups[1].cards.length, 2);
  assert.equal(groups[2].isUncategorized, true);
  assert.equal(groups.reduce((n, g) => n + g.cards.length, 0), 4);

  const sub = C.groupCardsByTag(cards, { now: 500, tag: '物理' });
  assert.equal(sub.length, 1);
  assert.equal(sub[0].cards[0].term, 'q2');

  const uncat = C.groupCardsByTag(cards, { now: 500, tag: '__untagged__' });
  assert.equal(uncat.length, 1);
  assert.equal(uncat[0].cards[0].term, 'q3');
});

test('starred: スター状態の保持と __starred__ 絞り込み', () => {
  const c1 = C.createCard({ term: 'alpha', meaning: 'アルファ', starred: true }, 100);
  const c2 = C.normalizeCard({ term: 'beta', meaning: 'ベータ', starred: false });
  const c3 = C.normalizeCard({ term: 'gamma', meaning: 'ガンマ', starred: true });
  assert.equal(c1.starred, true);
  assert.equal(c2.starred, false);
  assert.equal(C.matchesTag(c1, '__starred__'), true);
  assert.equal(C.matchesTag(c2, '__starred__'), false);

  const q = C.buildQueue([c1, c2, c3], { tag: '__starred__', now: 200 });
  assert.deepEqual(q.map((c) => c.term), ['alpha', 'gamma']);
});

test('autoCategorize OFF と guessSubject', () => {
  const sample = 'オームの法則の公式 -> V = RI #抵抗の接続\n電気容量の単位 -> F（ファラド） #コンデンサー';
  const off = C.parseText(sample, { autoCategorize: false });
  assert.equal(off.items.length, 2);
  assert.deepEqual(off.items[0].tags, []);
  assert.deepEqual(off.items[1].tags, []);
  assert.equal(off.items[0].meaning, 'V = RI');

  const on = C.parseText(sample, { autoCategorize: true });
  assert.equal(C.guessSubject(on.items), '物理');

  const en = C.parseText('accommodate -> 収容する #接客\navailable -> 空いている #仕事');
  assert.equal(C.guessSubject(en.items), '英語');
});

test('groupCardsBySubject と subject/subtag フィルタ', () => {
  const cards = [
    C.createCard({ term: 'q1', meaning: 'a1', subject: '物理', tags: ['抵抗の接続'] }, 100),
    C.createCard({ term: 'q2', meaning: 'a2', subject: '物理', tags: ['コンデンサー'] }, 300),
    C.createCard({ term: 'apple', meaning: 'りんご', subject: '英語', tags: ['日常'] }, 200),
    C.createCard({ term: 'misc', meaning: 'その他', subject: '', tags: [] }, 50)
  ];

  const subs = C.groupCardsBySubject(cards, { now: 500 });
  assert.deepEqual(subs.map((s) => s.subject), ['物理', '英語', '未分類']);
  assert.deepEqual(subs[0].units.map((u) => u.rawTag), ['コンデンサー', '抵抗の接続']);
  assert.equal(subs[2].isUncategorized, true);

  assert.equal(C.matchesTag(cards[0], 'subject:物理'), true);
  assert.equal(C.matchesTag(cards[2], 'subject:物理'), false);
  assert.equal(C.matchesTag(cards[3], 'subject:__none__'), true);

  const subtag = C.makeSubtagFilter('物理', 'コンデンサー');
  assert.equal(C.matchesTag(cards[1], subtag), true);
  assert.equal(C.matchesTag(cards[0], subtag), false);
  assert.equal(C.parseFilter(subtag).label, '物理 / #コンデンサー');
});

test('buildPaperSet: 全部/一部・並び順・教科と単元の絞り込み', () => {
  const now = 10000;
  const cards = [
    C.createCard({ term: 'c1', meaning: 'm1', subject: '物理', tags: ['抵抗'] }, 100),
    Object.assign(C.createCard({ term: 'c2', meaning: 'm2', subject: '物理', tags: ['抵抗'] }, 200), { status: 'learning', dueAt: now - 10, lapses: 2 }),
    Object.assign(C.createCard({ term: 'c3', meaning: 'm3', subject: '物理', tags: ['コンデンサー'] }, 300), { status: 'known', dueAt: now + 99999 }),
    C.createCard({ term: 'e1', meaning: '英1', subject: '英語', tags: ['日常'] }, 400)
  ];

  const allPhy = C.buildPaperSet(cards, { filter: 'subject:物理', scope: 'all', order: 'priority', now });
  assert.deepEqual(allPhy.map((c) => c.term), ['c2', 'c1', 'c3']);

  const partial = C.buildPaperSet(cards, { filter: 'subject:物理', scope: 'partial', count: 2, order: 'sequence', now });
  assert.deepEqual(partial.map((c) => c.term), ['c1', 'c2']);

  const unit = C.buildPaperSet(cards, { filter: C.makeSubtagFilter('物理', '抵抗'), scope: 'all', order: 'sequence', now });
  assert.deepEqual(unit.map((c) => c.term), ['c1', 'c2']);

  const rand = C.buildPaperSet(cards, { filter: 'all', scope: 'all', order: 'random', now, rng: () => 0.1 });
  assert.equal(rand.length, 4);
});

test('extractYouTubeId: URL各種と11文字IDを抽出できる', () => {
  assert.equal(C.extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s'), 'dQw4w9WgXcQ');
  assert.equal(C.extractYouTubeId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(C.extractYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(C.extractYouTubeId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(C.extractYouTubeId('not-a-valid-video'), '');
});

test('parseSubtitles: SRT / VTT / YouTube文字起こし / 対訳テキストを解析', () => {
  const srt = `1
00:00:01,500 --> 00:00:04,200
Learning in context helps words stick.
文脈の中で学ぶと単語が定着する。

2
00:00:05,000 --> 00:00:08,000
<b>Take your time</b> and stay curious.
`;
  const srtParsed = C.parseSubtitles(srt);
  assert.equal(srtParsed.length, 2);
  assert.equal(srtParsed[0].start, 1.5);
  assert.equal(srtParsed[0].end, 4.2);
  assert.equal(srtParsed[0].text, 'Learning in context helps words stick.');
  assert.equal(srtParsed[0].ja, '文脈の中で学ぶと単語が定着する。');
  assert.equal(srtParsed[1].text, 'Take your time and stay curious.');

  const yt = `0:12
Welcome back to the channel.
1:05
Let's break this down step by step. | 順を追って解説しましょう。`;
  const ytParsed = C.parseSubtitles(yt);
  assert.equal(ytParsed.length, 2);
  assert.equal(ytParsed[0].start, 12);
  assert.equal(ytParsed[0].text, 'Welcome back to the channel.');
  assert.equal(ytParsed[1].start, 65);
  assert.equal(ytParsed[1].text, "Let's break this down step by step.");
  assert.equal(ytParsed[1].ja, '順を追って解説しましょう。');
});

test('parseLrc: 同期LRCと複数タイムスタンプ・プレーン歌詞を解析', () => {
  const lrc = `[ti:Test Song]
[ar:Tester]
[00:12.50][01:02.00]Hold on to the light
[00:16.00]Even when the night feels cold | 夜が冷たく感じても`;
  const cues = C.parseLrc(lrc);
  assert.equal(cues.length, 3);
  assert.equal(cues[0].time, 12.5);
  assert.equal(cues[0].text, 'Hold on to the light');
  assert.equal(cues[1].time, 16);
  assert.equal(cues[1].ja, '夜が冷たく感じても');
  assert.equal(cues[2].time, 62);
  assert.equal(cues[2].text, 'Hold on to the light');
});

test('tokenizeSentence: 英単語だけをタップ可能トークンとして分割', () => {
  const tokens = C.tokenizeSentence("Don't give up, you're doing great!");
  const clickables = tokens.filter((t) => t.clickable).map((t) => t.word);
  assert.deepEqual(clickables, ["Don't", 'give', 'up', "you're", 'doing', 'great']);
});

test('decodeHtmlEntities: 多重エンコードや数値実体参照を整形', () => {
  assert.equal(C.decodeHtmlEntities('You&#39;re &amp;amp; ready &#x27;now&#x27;\nline2'), "You're & ready 'now' line2");
});

test('parseYouTubeTimedTextXml: format=3 (ASR含む) と legacy transcript を解析', () => {
  const f3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>
    <p t="1000" d="1500">[Music]</p>
    <p t="2500" d="2200"><s>It&#39;s</s> <s>time</s> to build.</p>
    <p t="4000" d="1800">Next line &amp; more</p>
  </body></timedtext>`;
  const cues3 = C.parseYouTubeTimedTextXml(f3);
  assert.equal(cues3.length, 2);
  assert.equal(cues3[0].start, 2.5);
  assert.equal(cues3[0].end, 4.0);
  assert.equal(cues3[0].text, "It's time to build.");
  assert.equal(cues3[1].text, 'Next line & more');

  const legacy = `<transcript><text start="1.5" dur="2.0">Hello &quot;world&quot;</text></transcript>`;
  const cuesL = C.parseYouTubeTimedTextXml(legacy);
  assert.equal(cuesL.length, 1);
  assert.equal(cuesL[0].start, 1.5);
  assert.equal(cuesL[0].end, 3.5);
  assert.equal(cuesL[0].text, 'Hello "world"');
});

test('parseYouTubeChannelRss: チャンネル動画RSSを最新順で解析', () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
    <yt:channelId>UCsooa4yRKGN_zEE8iknghZA</yt:channelId>
    <title>TED-Ed</title>
    <entry>
      <yt:videoId>older123456</yt:videoId>
      <title>Older &amp; First</title>
      <published>2026-11-01T10:00:00+00:00</published>
    </entry>
    <entry>
      <yt:videoId>newer123456</yt:videoId>
      <title>Newer Video&#39;s Title</title>
      <published>2026-12-03T16:00:00+00:00</published>
    </entry>
  </feed>`;
  const feed = C.parseYouTubeChannelRss(rss);
  assert.equal(feed.channelId, 'UCsooa4yRKGN_zEE8iknghZA');
  assert.equal(feed.title, 'TED-Ed');
  assert.equal(feed.videos.length, 2);
  assert.equal(feed.videos[0].videoId, 'newer123456');
  assert.equal(feed.videos[0].title, "Newer Video's Title");
  assert.equal(feed.videos[0].thumbnail, 'https://i.ytimg.com/vi/newer123456/mqdefault.jpg');
  assert.equal(feed.videos[1].videoId, 'older123456');
});

test('extractYouTubeChannelInput と cleanMusicTitleQuery', () => {
  assert.deepEqual(C.extractYouTubeChannelInput('@TEDEd'), { type: 'handle', value: '@TEDEd' });
  assert.deepEqual(C.extractYouTubeChannelInput('https://www.youtube.com/channel/UCsooa4yRKGN_zEE8iknghZA'), { type: 'channelId', value: 'UCsooa4yRKGN_zEE8iknghZA' });
  assert.deepEqual(C.extractYouTubeChannelInput('https://youtu.be/PZ7lDrwYdZc'), { type: 'videoId', value: 'PZ7lDrwYdZc' });
  assert.deepEqual(C.extractYouTubeChannelInput('Kurzgesagt'), { type: 'query', value: 'Kurzgesagt' });

  assert.equal(C.cleanMusicTitleQuery('Ed Sheeran - Shape of You (Official Music Video) [4K]', 'Ed Sheeran'), 'Ed Sheeran Shape of You');
  assert.equal(C.cleanMusicTitleQuery('Counting Stars【和訳】', 'OneRepublic - Topic'), 'Counting Stars OneRepublic');
});

test('parseAiEnvPaste: FreeLLMAPI・Gemini・インライン形式を正しく抽出', () => {
  const envStr = `BASE_URL=http://127.0.0.1:31415/v1\nAPI_KEY=freellmapi-66b2a1fc2c5d654754c0f1b99f6f3176fc31baa9acdfd8e1`;
  const r1 = C.parseAiEnvPaste(envStr);
  assert.equal(r1.matched, true);
  assert.equal(r1.provider, 'freellmapi');
  assert.equal(r1.baseUrl, 'http://127.0.0.1:31415/v1');
  assert.equal(r1.apiKey, 'freellmapi-66b2a1fc2c5d654754c0f1b99f6f3176fc31baa9acdfd8e1');

  const r2 = C.parseAiEnvPaste('export BASE_URL="http://localhost:3001/v1/chat/completions/" API_KEY="Bearer sk-test1234" MODEL=auto:fast');
  assert.equal(r2.matched, true);
  assert.equal(r2.provider, 'freellmapi');
  assert.equal(r2.baseUrl, 'http://localhost:3001/v1');
  assert.equal(r2.apiKey, 'sk-test1234');
  assert.equal(r2.model, 'auto:fast');

  const r3 = C.parseAiEnvPaste('GEMINI_API_KEY=AIzaSyTestKey12345678');
  assert.equal(r3.matched, true);
  assert.equal(r3.provider, 'gemini');
  assert.equal(r3.apiKey, 'AIzaSyTestKey12345678');
});

test('extractLocalVocabCandidates: ストップワードと既存語を除外し難易度・種類別に抽出', () => {
  const cues = [
    { text: 'I miss that kind of misery in the evening.', ja: 'そんな惨めさが懐かしい' },
    { text: 'We keep screaming while resilient dreams give up slowly.', ja: '回復力のある夢が諦める間も叫び続ける' },
    { text: 'Do not give up on your extraordinary journey.', ja: '特別な旅を諦めないで' }
  ];
  const simple = C.extractLocalVocabCandidates(cues, { detailLevel: 'simple', targetType: 'both', excludeTerms: ['misery'] });
  assert.ok(simple.length > 0 && simple.length <= 12);
  assert.equal(simple.some((c) => c.term === 'misery'), false);
  assert.equal(simple.some((c) => c.term === 'the' || c.term === "don't"), false);
  assert.ok(simple.some((c) => c.term === 'extraordinary' || c.term === 'resilient' || c.term === 'give up'));

  const phrasesOnly = C.extractLocalVocabCandidates(cues, { detailLevel: 'simple', targetType: 'phrases' });
  assert.ok(phrasesOnly.every((c) => c.term.includes(' ')));
  assert.ok(phrasesOnly.some((c) => c.term === 'give up'));
});




test('mergeShorts は重複を除いて新着順にまとめる', () => {
  const out = C.mergeShorts([
    [{ videoId: 'a', published: '2026-01-01T00:00:00Z' }],
    [{ videoId: 'b', published: '2026-02-01T00:00:00Z' }, { videoId: 'a' }, null]
  ]);
  assert.deepStrictEqual(out.map((v) => v.videoId), ['b', 'a']);
  assert.deepStrictEqual(C.mergeShorts([]), []);
});

test('dopa: 報酬は抽選・連チャン・長押しで増え、レベルは5回ごとに上がる', () => {
  const D = require('../js/dopa.js');
  assert.deepEqual(D.reward(1, false, 0.9), { tier: 'hit', points: 100 });
  assert.deepEqual(D.reward(3, false, 0.1), { tier: 'bonus', points: 2100 });
  assert.deepEqual(D.reward(1, true, 0.01), { tier: 'super', points: 77000 });
  assert.deepEqual(D.level(0), { level: 1, left: 5, pct: 0 });
  assert.deepEqual(D.level(9), { level: 2, left: 1, pct: 80 });
  assert.equal(D.quizPoints(1, 1), 500);
  assert.equal(D.quizPoints(1, 0), 100);
  assert.equal(D.quizPoints(3, 0.5), 900);
  assert.equal(D.level(undefined).level, 1);
});

test('parseItunesChart は曲名・歌手・大きいジャケットを取り出す', () => {
  const entry = { 'im:name': { label: 'Song' }, 'im:artist': { label: 'A' }, 'im:image': [{ label: 'https://x/a.jpg/170x170bb.png' }] };
  assert.deepEqual(C.parseItunesChart({ feed: { entry } }), [{ title: 'Song', artist: 'A', art: 'https://x/a.jpg/300x300bb.png' }]);
  assert.deepEqual(C.parseItunesChart({}), []);
});

test('parse: 「||」以降はクイズの誤答、タグは末尾でも拾う', () => {
  const r = C.parseLine('accommodate -> 収容する || 達成する || 同行する || 蓄積する #接客');
  assert.equal(r.meaning, '収容する');
  assert.deepEqual(r.choices, ['達成する', '同行する', '蓄積する']);
  assert.deepEqual(r.tags, ['接客']);
  const math = C.parseLine('絶対値の記号 -> y=||x|-1|');
  assert.equal(math.meaning, 'y=||x|-1|');
  assert.deepEqual(math.choices, []);
  assert.deepEqual(C.createCard(r).choices, r.choices);
  assert.deepEqual(C.normalizeCard({ term: 'a' }).choices, []);
});

test('buildChoices: 3択は正解を1つだけ含み、足りなければ他カードから補う', () => {
  const cards = ['a', 'b', 'c', 'd'].map((k) => C.createCard({ term: 't' + k, meaning: 'm' + k }));
  const own = C.createCard({ term: 'x', meaning: '正', choices: ['誤1', '誤2', '誤3', '正'] });
  for (let i = 0; i < 50; i++) {
    const q = C.buildChoices(own, cards, false);
    assert.equal(q.options.length, 3);
    assert.equal(new Set(q.options).size, 3);
    assert.equal(q.options[q.answer], '正');
    assert.ok(q.options.every((o) => o === '正' || o.startsWith('誤')));
    const auto = C.buildChoices(cards[0], cards, false);
    assert.equal(auto.options[auto.answer], 'ma');
    const rev = C.buildChoices(cards[0], cards, true);
    assert.equal(rev.options[rev.answer], 'ta');
  }
  assert.equal(C.buildChoices(cards[0], cards.slice(0, 2), false), null);
  assert.equal(C.buildChoices(C.createCard({ term: 'n' }), cards, false), null);
});
