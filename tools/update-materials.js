/**
 * update-materials.js — 育成素材データの生成ツール
 * ============================================================
 * npm パッケージ genshin-db（ゲーム内テキストの日本語データ）から次の2つを作り直します。
 *   data/materials.json … 素材と、使うキャラ・武器
 *   data/plan.json      … キャラの突破と天賦の、1段階ごとに必要な素材（育成計画のページで使う）
 * ふだんは update-all.js から実行します（未実装のものを除くため）。
 * サイトに載っているキャラと武器が使う素材だけを載せるので、
 * update-items.js と update-characters.js の後に実行してください。
 *
 * 「教え・導き・哲学」のように合成でつながる素材は、1件にまとめます。
 * キャラには、Lv.90 と天賦3つの Lv.10 までに必要な数も書き込みます。
 * 画像: images/materials/{素材のキー}.webp がある場合だけ、画像パスを書き込みます。
 * ============================================================
 */
const fs   = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) {
  console.error('使い方: node tools/update-materials.js <data.min.json のパス>');
  process.exit(1);
}

const ROOT = path.join(__dirname, '..');
const db   = JSON.parse(fs.readFileSync(src, 'utf8'));
const ja   = db.data.Japanese;
const read = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const DB_KEYS = { raiden: 'raidenshogun', kazuha: 'kaedeharakazuha' }; // サイトのID → genshin-db のキー
const SKIP    = new Set(['モラ', '知恵の冠']); // ほぼ全員が使うので、素材のページは作らない
const DAYS    = ['日曜', '月曜', '火曜', '水曜', '木曜', '金曜', '土曜']; // JavaScript の曜日番号の順
const REGIONS = ['モンド', '璃月', '稲妻', 'スメール', 'フォンテーヌ', 'ナタ', 'ナド・クライ', 'スネージナヤ'];

// 通常攻撃だけ素材が違うのに、genshin-db には元素スキルなどの分しか入っていないキャラ（値は、同じ素材を使う天賦のキー）
// 旅人（岩）の通常攻撃は、旅人（風）と同じ。出典: https://gi.yatta.moe/api/v2/jp/avatar/10000007-geo
const NORMAL_ATTACK_COSTS = { travelergeo: 'traveleranemo' };

// Lv.1→90 のキャラ経験値。genshin-db に無い。出典: ゲーム内データの AvatarLevelExcelConfigData（Lv.1〜89 の合計）
const LEVEL_EXP    = 8362650;
const EXP_PER_BOOK = 20000; // 大英雄の経験
const EXP_PER_MORA = 5;

// レベルの区切りごとの、そのレベルまでの経験値の合計。出典は LEVEL_EXP と同じ
const EXP_AT = { 1: 0, 20: 120175, 40: 698500, 50: 1277600, 60: 2131725, 70: 3327650, 80: 4939525, 90: LEVEL_EXP };

// 武器を最大レベル（★1と★2は70、ほかは90）まで上げる経験値。★1から順。genshin-db に無い
// 出典: ゲーム内データの WeaponLevelExcelConfigData（requiredExps の合計）
const WEAPON_EXP      = [719875, 1079675, 3988200, 6042650, 9064450];
const EXP_PER_ORE     = 10000; // 仕上げ用魔鉱
const ORE_EXP_PER_MORA = 10;

/* ── 素材を、合成でつながるものごとにまとめる ── */
const materials = Object.entries(ja.materials).map(([key, m]) => ({ ...m, key, typeText: m.typeText || '' }));
const byId      = new Map(materials.map(m => [m.id, m]));

/** 段階のある素材は並び順の番号が段階ごとに同じになっている。特産とボスの素材は1つずつ別のもの */
const isTiered = m => !m.typeText.endsWith('の特産') && m.typeText !== 'キャラクター育成素材';
const groupKey = m => (isTiered(m) ? `${m.typeText}-${m.sortRank}` : m.key);

function kindOf(m) {
  if (m.typeText.endsWith('の特産')) return 'specialty';
  switch (m.typeText) {
    case 'キャラクター天賦素材': return 'talent';
    case '武器突破素材':         return 'weapon';
    case 'キャラクター突破素材': return 'gem';
    case 'キャラと武器育成素材': return 'enemy';
    case 'キャラクター育成素材': return m.rarity === 5 ? 'weekly' : 'boss';
    default: throw new Error(`種類の分からない素材です: ${m.name}（${m.typeText}）`);
  }
}

/** 曜日で変わる秘境の名前と地域。素材のデータにある「熟知秘境：…」から探す */
function findDomain(m) {
  const domain = Object.values(ja.domains).find(d => d.name.replace(/ [IVX]+$/, '') === m.dropDomainName);
  if (!domain) throw new Error(`秘境が見つかりません: ${m.name}（${m.dropDomainName}）`);
  return { region: domain.regionName, place: domain.entranceName };
}

function sourceOf(m, kind) {
  if (kind === 'gem' && !m.name.startsWith('輝くダイヤ')) return 'フィールドのボスや週ボスがドロップ';
  return m.sources.find(s => !/^合成(可能|台)|交換|ポイントへ/.test(s)) || '';
}

const groups = new Map();
function addUser(m, list, user) {
  if (SKIP.has(m.name)) return;
  const key = groupKey(m);
  if (!groups.has(key)) groups.set(key, { first: m, characters: new Set(), weapons: new Set() });
  groups.get(key)[list].add(user);
}
const costs = item => Object.values(item.costs).flat().map(c => {
  if (!byId.has(c.id)) throw new Error(`素材のデータがありません: ${c.name}`);
  return byId.get(c.id);
});

/** 素材ID → 必要な数。lists は [costs, 何回分か] の組 */
function countCosts(...lists) {
  const counts = {};
  lists.forEach(([item, times]) => Object.values(item.costs).flat().forEach(c => {
    counts[c.id] = (counts[c.id] || 0) + c.count * times;
  }));
  return counts;
}

/* ── 使うキャラ・武器を集める（サイトの一覧と同じ順） ── */
const characters = {};
const required   = {}; // キャラのID → { talents, ascension }（それぞれ 素材ID → 必要な数）
const weapons    = {};
const requiredByWeapon = {}; // 武器のID → 素材ID → 必要な数

read('data/index.json').characters.forEach(id => {
  const key      = DB_KEYS[id] || id;
  const traveler = id.startsWith('traveler');
  if (!ja.talents[key]) return; // 元データにいない手書きのキャラ
  const { name, image } = read(`data/${id}.json`);
  characters[id] = { name, image };
  const skill  = ja.talents[key];
  const normal = ja.talents[NORMAL_ATTACK_COSTS[id]] || skill;
  [...costs(skill), ...costs(normal)].forEach(m => addUser(m, 'characters', id));
  required[id] = {
    talents:   countCosts([normal, 1], [skill, 2]), // 通常攻撃と、元素スキル・元素爆発
    ascension: countCosts([ja.characters[traveler ? 'aether' : key], 1]),
  };
  if (!traveler) costs(ja.characters[key]).forEach(m => addUser(m, 'characters', id));
  // 旅人の突破素材は全元素で同じなので、1人にまとめる
  if (traveler && !characters.traveler) {
    characters.traveler = { name: '旅人', image, page: id };
    costs(ja.characters.aether).forEach(m => addUser(m, 'characters', 'traveler'));
  }
});
read('data/weapons.json').weapons.forEach(({ id, name, image }) => {
  weapons[id] = { name, image };
  requiredByWeapon[id] = countCosts([ja.weapons[id], 1]);
  costs(ja.weapons[id]).forEach(m => addUser(m, 'weapons', id));
});

/* ── 書き出し ── */
const KINDS = ['talent', 'weapon', 'specialty', 'boss', 'weekly', 'enemy', 'gem'];
const imageIfExists = rel => (fs.existsSync(path.join(ROOT, rel)) ? rel : null);

const tiersOf = group => materials.filter(m => groupKey(m) === group).sort((a, b) => b.rarity - a.rarity);

const result = [...groups].map(([group, { first, characters: chars, weapons: arms }]) => {
  const kind  = kindOf(first);
  const tiers = tiersOf(group);
  const top   = tiers[0];
  const daily = kind === 'talent' || kind === 'weapon';
  if (daily && !top.daysOfWeek) throw new Error(`集められる曜日が分かりません: ${top.name}`);
  return {
    id: top.key,
    sortId: tiers.at(-1).id,
    kind,
    ...(kind === 'specialty' && { region: first.typeText.replace('地域の特産', '') }),
    ...(daily && { ...findDomain(top), days: top.daysOfWeek.map(d => DAYS.indexOf(d)) }),
    ...(!daily && { source: sourceOf(tiers.at(-1), kind) }),
    tiers: tiers.map(m => ({ name: m.name, rarity: m.rarity || 0, image: imageIfExists(`images/materials/${m.key}.webp`) })),
    characters: [...chars],
    weapons: [...arms],
  };
}).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.sortId - b.sortId);

const unknown = result.filter(m => m.region && !REGIONS.includes(m.region)).map(m => m.region);
if (unknown.length) throw new Error(`未対応の地域です（js/list-common.js の REGIONS にも追加）: ${[...new Set(unknown)].join(', ')}`);

/* ── 必要な数。キャラと武器ごとに { 素材のキー: 段階ごとの数 }（段階は materials の tiers と同じ順） ── */
const allTiers = [...groups.keys()].map(tiersOf);
const countsBy = total => Object.fromEntries(
  allTiers.filter(tiers => tiers.some(total)).map(tiers => [tiers[0].key, tiers.map(total)]));

Object.entries(required).forEach(([id, { talents, ascension }]) => {
  characters[id].counts = countsBy(m => (talents[m.id] || 0) + (ascension[m.id] || 0));
});

const moraId = ja.materials.mora.id;
Object.entries(requiredByWeapon).forEach(([id, counts]) => {
  weapons[id].counts = countsBy(m => counts[m.id] || 0);
  weapons[id].mora   = counts[moraId] || 0;
});

/** モラと知恵の冠の数。全キャラ同じなので1つにまとめる（違うキャラが出たら止める） */
function sharedCount(name, part) {
  const { id } = materials.find(m => m.name === name);
  const values = [...new Set(Object.values(required).map(r => r[part][id] || 0))];
  if (values.length !== 1) throw new Error(`${name}の必要な数がキャラによって違います: ${values.join(', ')}`);
  return values[0];
}
const sharedItem = key => ({ name: ja.materials[key].name, image: imageIfExists(`images/materials/${key}.webp`) });

const shared = {
  crown: { ...sharedItem('crownofinsight'), count: sharedCount('知恵の冠', 'talents') },
  exp:   { ...sharedItem('heroswit'), count: Math.ceil(LEVEL_EXP / EXP_PER_BOOK) },
  mora:  {
    ...sharedItem('mora'),
    level: LEVEL_EXP / EXP_PER_MORA, ascension: sharedCount('モラ', 'ascension'), talents: sharedCount('モラ', 'talents'),
  },
  ore: sharedItem('mysticenhancementore'),
  // ★の数 → レベル上げに使う魔鉱とモラの数
  weaponLevel: Object.fromEntries(WEAPON_EXP.map((exp, i) =>
    [i + 1, { ore: Math.ceil(exp / EXP_PER_ORE), mora: Math.ceil(exp / ORE_EXP_PER_MORA) }])),
};

fs.writeFileSync(path.join(ROOT, 'data/materials.json'), `${JSON.stringify({
  materials: result.map(({ sortId, ...m }) => m), characters, weapons, shared,
}, null, 1).replace(/\[[\d\s,]+\]/g, list => list.replace(/\s+/g, ''))}\n`);

/* ── 育成計画: 1段階ごとの必要な数 ── */
const tierOf = new Map(allTiers.flatMap(tiers => tiers.map((m, i) => [m.id, [tiers[0].key, i]])));

/** 1段階分の素材を { 素材のキー: [段階, 数] } にする。モラと知恵の冠は全キャラ同じなので、別にまとめる */
function stepCosts(list) {
  const step = {};
  list.filter(c => !SKIP.has(c.name)).forEach(c => {
    const [key, tier] = tierOf.get(c.id);
    if (step[key]) throw new Error(`1段階で、同じ素材の違う段階を使います: ${c.name}`);
    step[key] = [tier, c.count];
  });
  return step;
}
const ASCENDS = [1, 2, 3, 4, 5, 6].map(n => `ascend${n}`);
const LEVELS  = [2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `lvl${n}`);
const countIn = (list, name) => list.find(c => c.name === name)?.count || 0;
const onlyOne = (label, lists) => {
  const values = new Set(lists.map(list => JSON.stringify(list)));
  if (values.size !== 1) throw new Error(`${label}がキャラによって違います`);
  return lists[0];
};

const planned = Object.keys(required).map(id => {
  const key = DB_KEYS[id] || id;
  return { id, ascension: ja.characters[id.startsWith('traveler') ? 'aether' : key].costs,
    skill: ja.talents[key].costs, normal: ja.talents[NORMAL_ATTACK_COSTS[id]]?.costs };
});
const plan = {
  expAt: EXP_AT, expPerBook: EXP_PER_BOOK, expPerMora: EXP_PER_MORA,
  mora: {
    ascension: onlyOne('突破のモラ', planned.map(p => ASCENDS.map(n => countIn(p.ascension[n], 'モラ')))),
    talent:    onlyOne('天賦のモラ', planned.map(p => LEVELS.map(n => countIn(p.skill[n], 'モラ')))),
  },
  crown: onlyOne('知恵の冠', planned.map(p => LEVELS.map(n => countIn(p.skill[n], '知恵の冠')))),
  // ascension は突破1〜6、talent は天賦Lv.2〜10。normal は、通常攻撃だけ素材が違うキャラにある
  characters: Object.fromEntries(planned.map(({ id, ascension, skill, normal }) => [id, {
    ascension: ASCENDS.map(n => stepCosts(ascension[n])),
    talent:    LEVELS.map(n => stepCosts(skill[n])),
    ...(normal && { normal: LEVELS.map(n => stepCosts(normal[n])) }),
  }])),
};
fs.writeFileSync(path.join(ROOT, 'data/plan.json'), `{\n${Object.entries(plan).map(([name, value]) => (name === 'characters'
  ? ` "characters": {\n${Object.entries(value).map(([id, c]) => `  "${id}": ${JSON.stringify(c)}`).join(',\n')}\n }`
  : ` "${name}": ${JSON.stringify(value)}`)).join(',\n')}\n}\n`);
console.log(`育成素材 ${result.length} 件と、${planned.length} キャラの育成計画用のデータを書き出しました`);
