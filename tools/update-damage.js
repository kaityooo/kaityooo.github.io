/**
 * update-damage.js — ダメージ計算ページ（damage.html）用のデータの生成ツール
 * ============================================================
 * npm パッケージ genshin-db のデータから
 *   data/damage/{id}.json … キャラごとの攻撃の倍率（丸める前の値）
 *   data/enemies.json     … 敵の元素耐性（すべて10%の敵は除く）
 *   data/gear.json        … 武器と聖遺物の効果（gear-effects.js の表から作る。先に update-items.js、update-characters.js、update-upgrades.js を実行しておく）
 * を作り直します。ふだんは update-all.js から実行します。
 *
 * data/damage/{id}.json の形:
 *   hits    … 計算できる攻撃 [{ type, label, element, times, terms: [[参照する能力値, [Lv.1, Lv.2, …]]] }]
 *             element の無いものはキャラの元素。'physical' は物理、'infusable' は元素付与で変わる物理、
 *             'converted' は元素変化で決まる元素
 *             cat は、ダメージバフの種類が type と違うもの（元素爆発中の通常攻撃など）。
 *             'na' 通常攻撃、'ca' 重撃、'pa' 落下攻撃、'sk' 元素スキル、'bu' 元素爆発、'' はどれでもない
 *             scale は、さらに掛ける倍率（放浪者の元素スキル中の通常攻撃など） { type, values }
 *             react は、月反応か星反応のダメージとみなされるもの。
 *             'lc' 月感電、'lb' 月開花、'lcr' 月結晶、'sc' 星電導、'ss' 星拡散
 *             src のあるものは、固有天賦や命ノ星座で増える攻撃（character-extras.js）。type が 'extra' なら天賦レベルは関係しない。
 *             cons、until、upgrade は effects と同じ。無いときは出さない
 *   skipped … 計算できない攻撃の名前（ほかのキャラの攻撃力を使うもの）
 *   moonsign … 月兆キャラかどうか
 *   effects … 固有天賦、元素スキル、元素爆発、命ノ星座の強化効果（character-effects.js の表から作る）
 *             src は出どころの名前、cons は必要な命ノ星座、until はその命ノ星座を解放するまで、
 *             upgrade は任務で解放される効果を入れるとき（true）か入れないとき（false）だけ
 *             効果の lv は、天賦レベルごとの値が v に並んでいるもの
 *   upgrade … 任務で解放される効果の種類（data/upgrades.json の type）
 *   base、bonus … レベルごとの基礎値と、突破で上がる能力値。順番は data/gear.json の stages
 *   panel   … キャラ画面の数値にいつも出ている効果（panel-stats.js）。gear.json の武器と聖遺物にもある
 *
 * 元データの項目には元素や参照先の一部が書かれていないので、下の表で補っています。
 * 新しいキャラで表に無い書き方が見つかると「要確認」と表示します。
 * ============================================================
 */
const fs   = require('fs');
const path = require('path');
const talentLevels = require('./talent-levels.js');
const { WEAPONS, NO_EFFECT, SETS, PROCS, PROC_CHECKED, parseLine, parseProc } = require('./gear-effects.js');
const { buildEffects, IDS } = require('./character-effects.js');
const { buildExtras, IDS: EXTRA_IDS } = require('./character-extras.js');
const { STAGES, CHARACTER_PANEL, TRAVELER_PANEL, characterGrowth, weaponGrowth, weaponPanel, readPanel } = require('./panel-stats.js');

const src = process.argv[2];
if (!src) {
  console.error('使い方: node tools/update-damage.js <data.min.json のパス>');
  process.exit(1);
}

const ROOT = path.join(__dirname, '..');
const db   = JSON.parse(fs.readFileSync(src, 'utf8'));
const ja   = db.data.Japanese;
const { maxLevel } = talentLevels(ja);

const SITE_IDS = { raidenshogun: 'raiden', kaedeharakazuha: 'kazuha' }; // update-characters.js と同じ
const SLOTS = [['combat1', 'normal'], ['combat2', 'skill'], ['combatsp', 'sprint'], ['combatju', 'jump'], ['combat3', 'burst']];
const STATS = { 攻撃力: 'atk', HP上限: 'hp', 防御力: 'def', 元素熟知: 'em' };

/* ── 元データに書かれていないことを補う表 ── */

/** 法器以外の通常攻撃のうち、元素付与が無くても元素ダメージになるもの */
const ELEMENTAL_NORMAL = /^(フルチャージ|1段チャージ|1段フルチャージ|霊息の棘|迸発の刃|ライトニング・ステップ|霜華の矢|貫影の矢|思いやりバブル|断流|花筐の矢|蔵蘊の花矢|打破の矢|焔硝の矢|プロップアロー|クラッカーバレット|ブレードハント|重撃掃射|重撃冷却ビーム|高負荷モード|重砲直射)/;
/** 法器以外の通常攻撃のうち、ふだんは物理ダメージのもの。どちらにも当てはまらなければ「要確認」にする */
const PHYSICAL_NORMAL = /^((\d段|重撃|連続重撃|重撃終了|落下期間の|[低高]空落下攻撃|通常攻撃|空中の通常攻撃|荒瀧逆袈裟連斬|荒瀧逆袈裟とどめ|左一文字斬り)ダメージ|狙い撃ち)/;
/** 元素スキル・元素爆発で物理ダメージを与えるもの */
const PHYSICAL = {
  eula:     /^(光臨の剣基礎ダメージ|エネルギー1重ごとのダメージ)$/,
  freminet: /^ランク4の高圧粉砕ダメージ$/,
  xinyan:   /^スキルダメージ$/, // 元素爆発だけ（元素スキルは炎元素）
};
const PHYSICAL_SLOT = { eula: 'combat3', freminet: 'combat2', xinyan: 'combat3' };
/** 元素変化で元素が決まるもの */
const CONVERTED = {
  kaedeharakazuha: /^付加元素/, sucrose: /^付加元素/, venti: /^付加元素/, traveleranemo: /^付加元素/,
  sayu: /追加元素ダメージ$/, lynette: /^リボンバレット/, chasca: /・光[輝溢]の/, prune: /^カンカン/,
  shikanoinheizou: /^廻風真眼/, jahoda: /^ニャンコボール/,
  varka: /^(疾風怒濤・1段|疾風怒濤・[23]段.*2ヒット目|(疾風怒濤・[45]段|疾風怒濤・重撃|出づる四風|蒼牙).*1ヒット目|スキル1段)/, // 2本の剣のうち、倍率が高いほう。もう1本は風元素（gcsim と目標サイトで確認）
};
/** 名前には書かれていないが、月反応・星反応のダメージになるもの */
const LUNAR = {
  mitya: ['sc', /^安定状態コアの(変形ビーコン消費時|爆破)/],
  columbina: ['lb', /^月露浄化/], lauma: ['lb', /^長押し2段/], nefer: ['lb', /^「虚ろな影」/], flins: ['lc', /^雷霆のシンフォニー.*ダメージ$/],
  zibai: ['lcr', /^(翔ける霊駒の2段目|隙を過ぐる月の4段目追加|スキル2段)/], linnea: ['lcr', /^ルミの(パワー|100万トン)/],
};
/** 説明文に月反応・星反応の攻撃があり、上の表と名前を確かめ終えたキャラ */
const REACTION_CHECKED = new Set(['anastasya', 'columbina', 'danica', 'flins', 'lauma', 'linnea', 'mitya',
  'odette', 'sandrone', 'travelercryo', 'vesna', 'zibai']);

/** 「{…}/{…}」のように並んだ倍率の、それぞれの名前 */
const VARIANTS = {
  'yanfei 重撃ダメージ':              [0, 1, 2, 3, 4].map(n => `重撃ダメージ（丹火の印${n}枚）`),
  'xianyun 閑雲衝撃波のダメージ':     [1, 2, 3].map(n => `閑雲衝撃波のダメージ（天梯昇り${n}回）`),
  'clorinde 駆猟ダメージ':            ['駆猟ダメージ（命の契約100%以上）', '駆猟ダメージ（命の契約100%未満）'],
  'clorinde 穿夜のダメージ':          ['穿夜のダメージ（命の契約0%）', '穿夜のダメージ（命の契約100%未満）', '穿夜のダメージ（命の契約100%以上）'],
  'kukishinobu 合計ダメージ':         ['合計ダメージ（発動時HP50%超）', '合計ダメージ（発動時HP50%以下）'],
  'nilou 剣舞/旋舞のステップ1段ダメージ': ['剣舞のステップ1段ダメージ', '旋舞のステップ1段ダメージ'],
  'nilou 剣舞/旋舞のステップ2段ダメージ': ['剣舞のステップ2段ダメージ', '旋舞のステップ2段ダメージ'],
  'nilou 水月/水輪ダメージ':          ['水月ダメージ', '水輪ダメージ'],
  'zhongli 岩柱ダメージ/共鳴ダメージ': ['岩柱ダメージ', '共鳴ダメージ'],
};

/**
 * ダメージバフの種類（通常攻撃ダメージ、重撃ダメージなど）が、書かれている天賦と違うもの。
 * BY_LABEL は、元素スキルや元素爆発の中の「1段ダメージ」「重撃ダメージ」などを、名前どおりの種類として扱うキャラ
 */
const TYPE_CATEGORY = { normal: 'na', skill: 'sk', burst: 'bu', sprint: '', jump: '' };
const BY_LABEL = {
  skill: /^(danica|flins|lohen|mavuika|kamisatoayato|skirk|tartaglia|varka|zibai)$/, burst: /^cyno$/,
};
const CATEGORY = {
  chasca:   [[/^マルチ照準一回押し/, 'na'], [/^シャドウチェイサー弾/, 'ca']],
  charlotte: [[/^霊息の棘/, 'ca']],
  clorinde: [[/^(駆猟|穿夜)/, 'na'], [/^迸発の刃/, 'sk']],
  freminet: [[/^霊息の棘/, 'sk']],
  furina:   [[/^霊息の棘/, 'na']],
  gaming:   [[/踏雲献瑞/, 'pa']],
  lyney:    [[/^霊息の棘/, 'ca']],
  mavuika:  [[/^双駆輪の突進/, '']], // どの種類にも入らない（KQM と gcsim で確認）
  mualani:  [[/^サメサメバイト/, 'na']],
  nefer:    [[/^自身の幻の戯/, 'ca']],
  razor:    [[/^狼の魂/, 'bu']],
  varesa:   [[/^「大火山おろし」/, 'pa']],
  varka:    [[/^蒼牙/, 'ca']],
  xianyun:  [[/^閑雲衝撃波/, 'pa']],
  zibai:    [[/^翔ける霊駒/, 'sk']],
};
const CATEGORY_CHECKED = new Set([...Object.keys(CATEGORY), 'raidenshogun', 'kaedeharakazuha', 'lyney', 'sethos']); // 説明にあるが、倍率の一覧に無い攻撃など
const CHARGED = /^(.*・)?(重撃|連続重撃|自身の重撃)|重撃ダメージ|連続重撃|重撃終了|狙い撃ち|^(荒瀧|左一文字|霜華の矢|ライトニング・ステップ|召霊の祈り|プロップアロー|クラッカーバレット|段階的爆破|星璇|高負荷モード|重砲直射|貫影の矢|思いやりバブル|花筐の矢|蔵蘊の花矢|打破の矢|焔硝の矢)/;
const PLUNGING = /落下/;
const NORMAL   = /\d段|通常攻撃|^断流·/;

function categoryOf(key, type, label) {
  const special = CATEGORY[key]?.find(([pattern]) => pattern.test(label));
  if (special) return special[1];
  if (type !== 'normal' && !BY_LABEL[type]?.test(key)) return TYPE_CATEGORY[type];
  if (PLUNGING.test(label)) return 'pa';
  if (CHARGED.test(label)) return 'ca';
  if (NORMAL.test(label) && !/^断流·斬/.test(label)) return 'na';
  if (type === 'normal') {
    warnings.push(`${ja.characters[key]?.name || key}: 「${label}」が通常攻撃か重撃か分かりません。CHARGED か CATEGORY に足してください`);
  }
  return TYPE_CATEGORY[type];
}

const REACTIONS = { 月感電: 'lc', 月開花: 'lb', 月結晶: 'lcr', 星電導: 'sc', 星拡散: 'ss' };
const NOT_DAMAGE = /アップ|軽減|カット|増加|変換率/;

/* ── 書式の読み取り ── */
const warnings = [];
const round = v => Number(v.toFixed(6));

/** 「攻撃力{param1:F1P}+元素熟知{param2:F1P}」のような式を、1ヒットごとに分ける */
function parseFormat(format) {
  let text = format, times = 1;
  const group = text.match(/^（(.+)）×(\d+)$/); // 「（攻撃力{…}+元素熟知{…}）×2」
  if (group) { text = group[1]; times = Number(group[2]); }
  const parts = text.split('+').map(part => {
    const m = part.match(/^(.*?)\{(param\d+):\w*P\}(?:×(\d+))?$/);
    if (!m) return null;
    const prefix  = m[1].replace(/^.+につき/, ''); // 「草露1滴につき元素熟知{…}」
    const element = { 氷元素: undefined, 物理: 'physical' };
    if (prefix && !STATS[prefix] && !(prefix in element)) return null;
    return { stat: STATS[prefix] || 'atk', param: m[2], times: Number(m[3] || times), element: element[prefix] };
  });
  if (parts.includes(null)) return null;
  // 参照する能力値が違うものは1ヒットの足し算、同じものは別々のヒット
  const isSum = parts.length > 1 && new Set(parts.map(p => p.stat)).size === parts.length;
  return isSum ? [{ times, terms: parts }] : parts.map(p => ({ times: p.times, element: p.element, terms: [p] }));
}

/** 強化効果に使う、丸める前の倍率の一覧。「{param2:F2P}/{param3:F2P}」のように並ぶものは、段階ごとの値にする */
function exactRows(key, slot) {
  const params = db.stats.talents[key][slot];
  return (ja.talents[key][slot].attributes?.labels || []).flatMap(line => {
    const [label, ...rest] = line.split('|');
    const last = rest.join('|').match(/\{param\d+:\w+\}(?:\/\{param\d+:\w+\})*/g)?.pop();
    if (!last) return [];
    const names = [...last.matchAll(/param\d+/g)].map(m => m[0]);
    return [{ label, values: params[names[0]].map((v, i) => (names.length > 1 ? names.map(n => params[n][i]) : v)) }];
  });
}

function buildHits(key, slot, type, element, isCatalyst) {
  const talent = ja.talents[key][slot];
  const params = db.stats.talents[key][slot];
  const max    = maxLevel(key, slot, element);
  const valuesOf = param => params[param].slice(0, max).map(round);
  const out = { hits: [], scales: [], skipped: [] };
  const warn = text => warnings.push(`${ja.characters[key]?.name || key} ${talent.name}: ${text}`);

  const elementOf = label => {
    if (CONVERTED[key]?.test(label)) return 'converted';
    if (PHYSICAL_SLOT[key] === slot && PHYSICAL[key].test(label)) return 'physical';
    if (type !== 'normal' || isCatalyst || ELEMENTAL_NORMAL.test(label)) return undefined;
    if (!PHYSICAL_NORMAL.test(label)) warn(`「${label}」が物理か元素か分かりません`);
    return 'infusable';
  };
  const add = (label, format, react) => {
    const parsed = parseFormat(format);
    if (!parsed) { warn(`「${label}|${format}」を読み取れません`); return; }
    parsed.forEach((hit, i) => {
      const name = parsed.length > 1 ? `${label}（${i + 1}ヒット目）` : label;
      const el   = react ? undefined : hit.element || elementOf(name);
      out.hits.push({
        type,
        label: name,
        ...(react && { react }),
        ...(el && { element: el }),
        ...(hit.times > 1 && { times: hit.times }),
        terms: hit.terms.map(t => [t.stat, valuesOf(t.param)]),
      });
    });
  };

  (talent.attributes?.labels || []).forEach(line => {
    const [label, ...rest] = line.split('|');
    const format = rest.join('|');
    if (!/\{param\d+:\w*P\}/.test(format)) return;
    if (LUNAR[key]?.[1].test(label) && (slot === 'combat3' || !/^スキル/.test(label))) {
      add(label, format, LUNAR[key][0]); // 「草露1滴につき」は、消費した数を character-effects.js で選ぶ
      return;
    }
    if (!/ダメージ|狙い撃ち/.test(label) || NOT_DAMAGE.test(label)) return;

    // 「1段雷元素ダメージ/星電導ダメージ」「1段星電導/星拡散ダメージ」は、2つの攻撃に分ける
    const mixed = label.match(/^(.+?)(雷元素ダメージ|星電導)\/(星電導|星拡散)ダメージ$/);
    if (mixed) {
      const [first, second] = format.split('/');
      add(`${mixed[1]}${mixed[2].replace(/ダメージ$/, '')}ダメージ`, first, REACTIONS[mixed[2]]);
      add(`${mixed[1]}${mixed[3]}ダメージ`, second, REACTIONS[mixed[3]]);
      return;
    }
    const reaction = Object.keys(REACTIONS).filter(name => label.includes(name));
    if (reaction.length > 1 || (!reaction.length && label.includes('星反応'))) { warn(`「${label}」が、どの反応のダメージか分かりません`); return; }
    if (reaction.length) { add(label, format, REACTIONS[reaction[0]]); return; }
    const scale = format.match(/^(通常攻撃|重撃)ダメージ\{(param\d+):\w*P\}$/);
    if (scale) { out.scales.push({ type, label, target: scale[1], values: valuesOf(scale[2]) }); return; }
    if (/^対応キャラクターの/.test(format)) { out.skipped.push(`${label}（ほかのキャラの攻撃力を使うため）`); return; }

    const variants = format.split('/');
    if (variants.length === 1) { add(label, format); return; }
    const names = label.includes('低空/高空')
      ? ['低空', '高空'].map(height => label.replace('低空/高空', height)) : VARIANTS[`${key} ${label}`];
    if (names?.length !== variants.length) { warn(`「${label}|${format}」の ${variants.length} つの倍率に名前がありません`); return; }
    // 2つ目以降に能力値の名前が無いときは、1つ目と同じものを参照する（「HP上限{…}/{…}」）
    const stat = variants[0].match(/^[^{]*/)[0];
    variants.forEach((v, i) => add(names[i], /^\{/.test(v) ? stat + v : v));
  });

  const text = (talent.description || '').replace(/\*/g, '');
  if (/反応(による)?ダメージと[見み]な|反応によるダメージと[見み]な/.test(text) && !REACTION_CHECKED.has(key)) {
    warn('月反応・星反応とみなされる攻撃があります。LUNAR と REACTION_CHECKED を確認してください');
  }
  if (type !== 'normal' && !CATEGORY_CHECKED.has(key) && /(通常攻撃|重撃|落下攻撃)(による)?ダメージ(として|と)[見み]な/.test(text)) {
    warn('通常攻撃などのダメージとみなされる攻撃があります。CATEGORY を確認してください');
  }
  if (type !== 'normal' && /物理ダメージを与え/.test(text) && !PHYSICAL[key]) warn('物理ダメージの攻撃があります。PHYSICAL を確認してください');
  return out;
}

/** 「通常攻撃ダメージの130%」のような攻撃を、もとの攻撃の1段ごとに作る（元素はキャラの元素になる） */
function scaleHits(hits, { type, label, target, values }) {
  const isTarget = target === '重撃' ? /^重撃ダメージ/ : /^(\d段|通常攻撃)ダメージ/;
  return hits.filter(h => h.type === 'normal' && isTarget.test(h.label)).map(({ element, ...hit }) => ({
    ...hit, label: `${label.replace(/の?ダメージ$/, '')}・${hit.label}`, scale: { type, values },
  }));
}

/** 命ノ星座の「スキルLv.+3」で、どの種類の天賦が上がるか { 3: 'burst', 5: 'skill' } */
function raisesOf(char) {
  return Object.fromEntries((char.constellations || []).flatMap(({ effect }, i) => {
    const text = effect.replace(/<[^>]+>/g, '');
    if (!/スキルLv\.\+3/.test(text)) return [];
    const talent = char.talents.find(t => text.includes(t.name.replace(/<[^>]+>/g, '')) || (t.type === 'normal' && text.startsWith('通常攻撃')));
    if (!talent) warnings.push(`${char.name}: 命ノ星座 第${i + 1}重で上がる天賦が分かりません（${text.slice(0, 40)}）`);
    return talent ? [[i + 1, talent.type]] : [];
  }));
}

/* ── キャラ ── */
const outDir = path.join(ROOT, 'data/damage');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir);
const write = (rel, data) => fs.writeFileSync(path.join(ROOT, rel), `${JSON.stringify(data)}\n`);

let count = 0;
const upgrades  = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/upgrades.json'), 'utf8'));
const panelIds  = new Set(Object.keys(CHARACTER_PANEL));
const effectIds = new Set(IDS); // 表にあるのに、キャラがいないものを見つける
const extraIds  = new Set(EXTRA_IDS);
Object.keys(ja.talents).forEach(key => {
  const traveler = key.match(/^traveler(\w+)$/)?.[1];
  const c        = ja.characters[traveler ? 'aether' : key];
  const element  = traveler || c.elementType.replace('ELEMENT_', '').toLowerCase();
  const parts    = SLOTS.filter(([slot]) => ja.talents[key][slot]?.name)
    .map(([slot, type]) => buildHits(key, slot, type, element, c.weaponType === 'WEAPON_CATALYST'));
  const merge  = name => parts.flatMap(p => p[name]);
  const hits   = merge('hits');
  const scaled = merge('scales').flatMap(scale => scaleHits(hits, scale));
  const all = [...hits, ...scaled].map(({ type, label, ...hit }) => {
    const cat = hit.react ? '' : categoryOf(key, type, label); // 月反応と星反応には、通常攻撃や元素スキルのバフは乗らない
    return { type, label, ...(cat !== TYPE_CATEGORY[type] && { cat }), ...hit };
  });
  const id      = SITE_IDS[key] || key;
  const skipped = merge('skipped');
  const char    = JSON.parse(fs.readFileSync(path.join(ROOT, `data/${id}.json`), 'utf8'));
  all.push(...buildExtras(id, char, all));
  extraIds.delete(id);
  const typed   = all.map(h => ({ ...h, cat: h.cat ?? TYPE_CATEGORY[h.type] }));
  effectIds.delete(id);
  panelIds.delete(id);
  const exact   = Object.fromEntries(SLOTS.filter(([slot]) => ja.talents[key][slot]?.name).map(([slot, type]) => [type, exactRows(key, slot)]));
  const effects = buildEffects(id, char, typed, skipped, exact, w => warnings.push(w));
  const raises  = raisesOf(char);
  write(`data/damage/${id}.json`, {
    hits: all, skipped, effects, ...(Object.keys(raises).length && { raises }),
    ...characterGrowth(db.stats.characters[traveler ? 'aether' : key], db.curve.characters),
    ...((CHARACTER_PANEL[id] || traveler) && { panel: [...(CHARACTER_PANEL[id] || []), ...(traveler ? TRAVELER_PANEL : [])] }),
    ...(/「アルケー」|プネウマ|ウーシア/.test(JSON.stringify(char.talents)) && { arkhe: true }),
    ...(upgrades[id] && { upgrade: upgrades[id].type }), ...(JSON.stringify(char).includes('月兆') && { moonsign: true }),
  });
  count += hits.length + scaled.length;
});

if (panelIds.size) throw new Error(`panel-stats.js に、知らないキャラがいます: ${[...panelIds].join(', ')}`);
if (extraIds.size) throw new Error(`character-extras.js に、知らないキャラがいます: ${[...extraIds].join(', ')}`);
if (effectIds.size) throw new Error(`character-effects.js に、知らないキャラがいます: ${[...effectIds].join(', ')}`);

/* ── 敵 ── */
const GROUPS = { BOSS: 'ボス', ELITE: '精鋭', COMMON: '普通の敵' };
const seen = new Set();
const before = fs.existsSync(path.join(ROOT, 'data/enemies.json'))
  ? new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/enemies.json'), 'utf8')).enemies.map(e => e.name)) : null;
const enemies = Object.keys(ja.enemies).flatMap(key => {
  const { name, enemyType } = ja.enemies[key];
  const res = db.stats.enemies[key]?.resistance;
  if (!res || !GROUPS[enemyType] || seen.has(name) || Object.values(res).every(v => v === 0.1)) return [];
  seen.add(name);
  return [{ name, group: GROUPS[enemyType], res }];
}).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
write('data/enemies.json', { enemies });

/* ── 武器と聖遺物 ── */
const readList  = name => JSON.parse(fs.readFileSync(path.join(ROOT, `data/${name}.json`), 'utf8'))[name];
const parseGear = (name, lines, ranks) => {
  const effects = lines.map(line => parseLine(line, ranks));
  const labels  = effects.map(e => e.label).filter(Boolean);
  if (new Set(labels).size !== labels.length) throw new Error(`${name}: 同じ名前の条件があります`);
  return effects;
};
/** 武器と聖遺物が、自分で出す攻撃。表に書き忘れていそうなら「要確認」を出す */
const PROC_TEXT = /(攻撃力|HP上限|防御力|元素熟知|回復量)の?[^。、]{0,12}(分|相当)?の(範囲|狭範囲|追加|物理)*ダメージを(与える|受ける)|(を基に(範囲)?|追加で攻撃力.{0,6}の)ダメージを与え/;
function procsOf(id, name, text, ranks = []) {
  if (!PROCS[id] && !PROC_CHECKED.has(id) && PROC_TEXT.test(text.replace(/<[^>]+>/g, ''))) warnings.push(`「${name}」: 追加の攻撃がありそうです。gear-effects.js の PROCS を確認してください`);
  return PROCS[id] ? { hits: PROCS[id].map(line => parseProc(line, ranks)) } : {};
}
const weapons = readList('weapons').map(({ id, name, type, rarity }) => {
  const source = ja.weapons[id];
  const ranks  = [1, 2, 3, 4, 5].map(n => source[`r${n}`]?.values).filter(Boolean);
  if (!WEAPONS[id] && !NO_EFFECT.has(id) && source.effectName) warnings.push(`武器「${name}」: 効果が gear-effects.js にありません`);
  const panel = weaponPanel(id, [1, 2, 3, 4, 5].map(n => source[`r${n}`]?.description).filter(Boolean));
  return {
    id, name, type, rarity, ...weaponGrowth(db.stats.weapons[id], db.curve.weapons), ...(panel.length && { panel }), ...(ranks.length < 5 && { single: true }),
    ...(/同じ武器によるこの効果は.*重ねる/.test(JSON.stringify(source)) && { stacks: true }), // 仲間の分も重なる
    effects: WEAPONS[id] ? parseGear(name, WEAPONS[id], ranks) : [], ...procsOf(id, name, source.r1?.description || '', ranks),
  };
});
const sets = readList('artifacts').flatMap(({ id, name, rarity, effects }) => {
  if (SETS[id] === null) return [];
  if (!SETS[id]) warnings.push(`聖遺物「${name}」: 効果が gear-effects.js にありません`);
  const of = count => parseGear(name, SETS[id]?.[count] || [], [[]]);
  const panel = readPanel(effects.find(e => e.count === 2)?.text || '');
  return [{ id, name, rarity, two: of(2), four: of(4), ...(panel.length && { panel }), ...procsOf(id, name, effects.find(e => e.count === 4)?.text || '') }];
});
write('data/gear.json', { stages: STAGES, weapons, sets });

console.log(`ダメージ計算: ${Object.keys(ja.talents).length} キャラ、${count} 件の攻撃と、${enemies.length} 体の敵を書き出しました`);
warnings.forEach(w => console.log(`要確認: ${w}`));
const added = before ? enemies.filter(e => !before.has(e.name)) : [];
if (added.length) console.log(`要確認: 敵が増えました。未実装のものが無いか確かめてください: ${added.map(e => e.name).join(', ')}`);
