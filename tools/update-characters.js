/**
 * update-characters.js — キャラデータの生成ツール
 * ============================================================
 * npm パッケージ genshin-db（ゲーム内テキストの日本語データ）から
 *   data/{id}.json        … キャラの詳細
 *   data/characters.json  … 一覧用の要約（一覧ページの読み込みを速くする）
 *   data/index.json       … キャラIDの一覧
 * を作り直します。ふだんは update-all.js から実行します（未実装のキャラを除くため）。
 *
 * このツールが書いたファイルには "generated": true が付きます。
 * 付いていないファイル（手書き）は上書きしません。生成したデータを手で
 * 直したいときは、"generated" の行を消してから編集してください。
 *
 * 画像: images/charactericon/{id}.webp がある場合だけ、画像パスを書き込みます。
 *       旅人は全元素で traveler.webp を使います。
 * ============================================================
 */
const fs   = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) {
  console.error('使い方: node tools/update-characters.js <data.min.json のパス>');
  process.exit(1);
}

const ROOT = path.join(__dirname, '..');
const db   = JSON.parse(fs.readFileSync(src, 'utf8'));
const ja   = db.data.Japanese;
const en   = db.data.English;

const WEAPONS = {
  WEAPON_SWORD_ONE_HAND: 'sword',
  WEAPON_CLAYMORE:       'claymore',
  WEAPON_POLE:           'polearm',
  WEAPON_BOW:            'bow',
  WEAPON_CATALYST:       'catalyst',
};
const ELEMENTS = {
  pyro: '炎', hydro: '水', anemo: '風', electro: '雷', dendro: '草', cryo: '氷', geo: '岩',
};
const TALENTS = [
  ['combat1',  'normal'],
  ['combat2',  'skill'],
  ['combatsp', 'sprint'],
  ['combatju', 'jump'],
  ['combat3',  'burst'],
];

// 以前から使っているIDを優先する（genshin-db のキー → サイトのID）
const SITE_IDS = { raidenshogun: 'raiden', kaedeharakazuha: 'kazuha' };

// 突破ステータスとは別に、Lv.1から持っているステータス。genshin-db に無いため手で書く
// 出典: https://game8.jp/genshin/364799
// 新キャラを確認したら INNATE_CHECKED を上げる。それより新しいキャラがいる間は「要確認」と表示する
const INNATE_CHECKED = '7.3';
const INNATE_STATS = {
  lauma: ['元素熟知', '200'],
  nefer: ['元素熟知', '100'],
  mitya: ['元素熟知', '100'],
};

const html = s => (s || '')
  .replace(/\*\*/g, '') // 一部のキャラの文章に入っている強調記号。そのままだと画面に出てしまう
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .trim().replace(/\n/g, '<br>');

const abs     = rel => path.join(ROOT, rel);
const readOr  = (rel, fallback) => (fs.existsSync(abs(rel)) ? JSON.parse(fs.readFileSync(abs(rel), 'utf8')) : fallback);
const write   = (rel, data) => fs.writeFileSync(abs(rel), JSON.stringify(data, null, 1) + '\n');

/* ── 天賦の数値 ── */
const PARAM = /\{(param\d+):(\w+)\}/g;
const round = (v, digits) => Number((v + 1e-6).toFixed(digits)) /* 浮動小数の誤差で端数の5が切り捨てられるのを防ぐ */;

/** 書式 F1P / P / F2 / I などに従って1つの値を丸める */
function toNumber(v, format) {
  const digits = Number(format.match(/F(\d)/)?.[1] ?? 0);
  return format.endsWith('P') ? round(v * 100, digits) : round(v, digits);
}

/**
 * ゲーム内で実際に到達できる天賦レベルの上限。
 * genshin-db には Lv.15 まで入っているが、到達できない倍率は載せない。
 *   基本        … 10
 *   命ノ星座    … 第3重・第5重の対象なら +3
 *   タルタリヤ  … チーム全員の通常攻撃 +1
 *   スカーク    … 水・氷元素だけのチームで、元素スキル +1
 *   ローエン    … 自身の元素スキル +1
 * 天賦レベルを上げる新しい効果が増えると checkLevelBoosts がエラーで止めるので、
 * maxLevel に足したうえで KNOWN_BOOSTS に加える。
 */
const KNOWN_BOOSTS = new Set(['tartaglia passive3', 'skirk passive3', 'lohen passive3']);
function checkLevelBoosts() {
  const unknown = [];
  const check = (key, slot, text) => {
    if (/(?:Lv\.?|レベル)[+＋]\d/.test(text || '') && !KNOWN_BOOSTS.has(`${key} ${slot}`)) unknown.push(`${key} ${slot}`);
  };
  Object.entries(ja.talents).forEach(([key, t]) =>
    Object.entries(t).forEach(([slot, v]) => check(key, slot, v?.description)));
  Object.entries(ja.constellations).forEach(([key, c]) =>
    ['c1', 'c2', 'c4', 'c6'].forEach(slot => check(key, slot, c[slot].description)));
  if (unknown.length) throw new Error(`天賦レベルを上げる未対応の効果があります: ${unknown.join(', ')}`);
}

const plain = s => s.replace(/[*·・]/g, ''); // 強調記号と中黒の表記ゆれをそろえる
function boostedSlots(key) {
  const slots = ['c3', 'c5'].flatMap(c => {
    const [target, rest] = plain(ja.constellations[key][c].description).split('スキルLv.+3');
    return rest === undefined ? []
      : ['combat1', 'combat2', 'combat3'].filter(slot => target.includes(plain(ja.talents[key][slot].name)));
  });
  // アーロイだけは命ノ星座に効果がない
  if (key !== 'aloy' && new Set(slots).size !== 2) throw new Error(`${key}: 命ノ星座で上がる天賦を特定できません`);
  return slots;
}

function maxLevel(key, slot, element) {
  let max = 10 + (boostedSlots(key).includes(slot) ? 3 : 0);
  if (slot === 'combat1') max += 1;
  if (slot === 'combat2' && ['hydro', 'cryo'].includes(element)) max += 1;
  if (slot === 'combat2' && key === 'lohen') max += 1;
  return max;
}

/** 「ラベル|書式」1行を、倍率テーブルの行に変換する */
function buildRow(label, format, params) {
  const levels = Math.max(...[...format.matchAll(PARAM)].map(m => params[m[1]].length));
  const at     = (name, i) => params[name][Math.min(i, params[name].length - 1)];

  // 「HP上限{…}」「{…}×2」のように値が1つだけなら、前後の語を項目名へ移して数値で持つ
  const single  = format.match(/^(\D*)\{(param\d+):(\w+)\}(×\d+)?$/);
  const numeric = single && (single[3].endsWith('P') || !(single[1] || single[4]));
  const values  = Array.from({ length: levels }, (_, i) => (numeric
    ? toNumber(at(single[2], i), single[3])
    : format.replace(PARAM, (_m, name, f) => toNumber(at(name, i), f) + (f.endsWith('P') ? '%' : ''))));

  return {
    label: numeric ? `${label}${single[4] || ''}${single[1] ? `(${single[1]})` : ''}` : label,
    usePercent: Boolean(numeric && single[3].endsWith('P')),
    values: values.every(v => v === values[0]) ? [values[0]] : values,
  };
}

function buildRows(line, params) {
  const [label, ...rest] = line.split('|');
  const format = rest.join('|');
  const plunge = label.match(/^低空\/高空(.*)$/);
  if (plunge) {
    const [low, high] = format.split('/');
    return [buildRow(`低空${plunge[1]}`, low, params), buildRow(`高空${plunge[1]}`, high, params)];
  }
  return [buildRow(label, format, params)];
}

function buildTalents(key, element) {
  const t = ja.talents[key];
  const paramsUpTo = (slot, max) => Object.fromEntries(
    Object.entries(db.stats.talents[key][slot]).map(([name, values]) => [name, values.slice(0, max)]));
  return TALENTS.filter(([slot]) => t[slot]?.name).map(([slot, type], i) => ({
    id: `${type}_${i + 1}`,
    type,
    name: t[slot].name,
    description: [t[slot].description, t[slot].flavorText].filter(Boolean).map(html).join('<br><br>'),
    multipliers: (t[slot].attributes?.labels || [])
      .flatMap(line => buildRows(line, paramsUpTo(slot, maxLevel(key, slot, element)))),
  }));
}

function buildPassives(key) {
  const unlock = { passive1: '<br>突破段階「1」で解放', passive2: '<br>突破段階「4」で解放' };
  return ['passive1', 'passive2', 'passive3', 'passive4']
    .filter(slot => ja.talents[key][slot])
    .map(slot => ({
      name: ja.talents[key][slot].name,
      description: html(ja.talents[key][slot].description) + (unlock[slot] || ''),
    }));
}

/* ── Lv.90 の基礎ステータス ── */
function buildStats(key) {
  const s     = db.stats.characters[key];
  const last  = s.promotion.find(p => p.maxlevel === 90);
  const curve = db.curve.characters[90];
  const [specialStat, specialValue] = INNATE_STATS[key] || [];
  const base  = stat => Math.round(s.base[stat] * curve[s.curve[stat]] + last[stat]);
  return {
    baseHP:  base('hp'),
    baseATK: base('attack'),
    baseDEF: base('defense'),
    ascensionStat: ja.characters[key].substatText,
    ascensionValue: s.specialized === 'FIGHT_PROP_ELEMENT_MASTERY'
      ? String(Math.round(last.specialized)) : `${round(last.specialized * 100, 1)}%`,
    ...(specialStat && { specialStat, specialValue }),
  };
}

/* ── キャラ1人分 ── */
function buildCharacter({ key, talentKey = key, id, name, nameEn, element, image = id }) {
  const c   = ja.characters[key];
  const img = `images/charactericon/${image}.webp`;
  return {
    id,
    generated: true,
    name:   name   || c.name,
    nameEn: nameEn || en.characters[key].name,
    element,
    weapon: WEAPONS[c.weaponType],
    rarity: c.rarity,
    region: c.region || '',
    image:  fs.existsSync(abs(img)) ? img : '',
    description: html(c.description),
    stats:          buildStats(key),
    talents:        buildTalents(talentKey, element),
    passiveTalents: buildPassives(talentKey),
    constellations: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map(n => ({
      name:   ja.constellations[talentKey][n].name,
      effect: html(ja.constellations[talentKey][n].description),
    })),
  };
}

checkLevelBoosts();

const entries = Object.keys(ja.talents).map(key => {
  const traveler = key.match(/^traveler(\w+)$/)?.[1];
  const base     = traveler ? 'aether' : key;
  return {
    version: parseFloat(db.version.characters[base]),
    sortId:  ja.characters[base].id,
    char: traveler
      ? buildCharacter({
        key: base, talentKey: key, id: key, element: traveler, image: 'traveler',
        name: `旅人（${ELEMENTS[traveler]}）`, nameEn: en.talents[key].name,
      })
      : buildCharacter({
        key, id: SITE_IDS[key] || key,
        element: ja.characters[key].elementType.replace('ELEMENT_', '').toLowerCase(),
      }),
  };
}).sort((a, b) => b.char.rarity - a.char.rarity || b.version - a.version || a.sortId - b.sortId);

/* ── 書き出し（手書きのファイルは残す） ── */
const kept = [];
const summaries = [];
entries.forEach(({ char }) => {
  const file = `data/${char.id}.json`;
  const old  = readOr(file, null);
  if (old && !old.generated) { kept.push(char.id); return; }
  write(file, char);
  const { id, name, element, weapon, rarity, image } = char;
  summaries.push({ id, name, element, weapon, rarity, image });
});

const ids    = entries.map(e => e.char.id);
// 元データにいない手書きのキャラは一覧に残す（生成したファイルは、元データから外れたら一覧からも外す）
const custom = readOr('data/index.json', { characters: [] }).characters
  .filter(id => !ids.includes(id) && !readOr(`data/${id}.json`, { generated: true }).generated);
fs.writeFileSync(abs('data/index.json'), JSON.stringify({ characters: [...ids, ...custom] }, null, 2) + '\n');
write('data/characters.json', { characters: summaries });

console.log(`${summaries.length} 件を書き出しました。手書きのため残したもの: ${kept.join(', ') || 'なし'}`);

const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;
const unchecked = Object.keys(ja.talents)
  .filter(key => newer(db.version.characters[key] || '0', INNATE_CHECKED)).map(key => ja.characters[key].name);
if (unchecked.length) {
  console.log(`要確認: 基礎元素熟知などを持つか調べ、INNATE_STATS と INNATE_CHECKED を更新してください: ${unchecked.join(', ')}`);
}
