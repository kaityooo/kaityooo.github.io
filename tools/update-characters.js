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
const talentLevels = require('./talent-levels.js');

const src = process.argv[2];
if (!src) {
  console.error('使い方: node tools/update-characters.js <data.min.json のパス>');
  process.exit(1);
}

const ROOT = path.join(__dirname, '..');
const db   = JSON.parse(fs.readFileSync(src, 'utf8'));
const ja   = db.data.Japanese;
const en   = db.data.English;
const { checkLevelBoosts, maxLevel } = talentLevels(ja);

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

/* ── プロフィール。旅人だけ、誕生日や称号が元データに無い ── */
const DISH_IMAGE = 'images/foods';
function buildProfile(key, talentKey) {
  const c       = ja.characters[key];
  const actor   = k => ja.characters[k].cv.japanese.split('&')[0]; // 旅人の「&」の後ろは、一緒に話すパイモンの声優
  const dishKey = Object.keys(ja.foods).find(k => ja.foods[k].characterId === c.id);
  const dish    = ja.foods[dishKey];
  const image   = `${DISH_IMAGE}/${dishKey}.webp`;
  const birthday = c.birthdaymmdd?.split('/').map(Number);
  return {
    ...(c.title && { title: html(c.title) }),
    ...(birthday?.[1] && { birthday: `${birthday[0]}月${birthday[1]}日` }),
    ...(c.affiliation && { affiliation: html(c.affiliation) }),
    ...(c.constellation && { constellation: c.constellation }),
    voice: key === 'aether' ? `${actor('aether')}（空）、${actor('lumine')}（蛍）` : actor(key),
    version: db.version.talents[talentKey] || db.version.characters[key],
    ...(dish && { dish: {
      name: dish.name, rarity: dish.rarity, base: dish.baseDishName, effect: html(dish.effect),
      image: fs.existsSync(abs(image)) ? image : '',
    } }),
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
    profile:        buildProfile(key, talentKey),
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
  const { id, name, element, weapon, rarity, region, image, stats: { baseHP, baseATK, baseDEF } } = char;
  summaries.push({ id, name, element, weapon, rarity, region, image, stats: { baseHP, baseATK, baseDEF } });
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
