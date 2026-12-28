/**
 * update-materials.js — 育成素材データの生成ツール
 * ============================================================
 * npm パッケージ genshin-db（ゲーム内テキストの日本語データ）から data/materials.json を作り直します。
 * ふだんは update-all.js から実行します（未実装のものを除くため）。
 * サイトに載っているキャラと武器が使う素材だけを載せるので、
 * update-items.js と update-characters.js の後に実行してください。
 *
 * 「教え・導き・哲学」のように合成でつながる素材は、1件にまとめます。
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
const SKIP    = new Set(['モラ', '知恵の冠']); // ほぼ全員が使うので載せない
const DAYS    = ['日曜', '月曜', '火曜', '水曜', '木曜', '金曜', '土曜']; // JavaScript の曜日番号の順
const REGIONS = ['モンド', '璃月', '稲妻', 'スメール', 'フォンテーヌ', 'ナタ', 'ナド・クライ', 'スネージナヤ'];

// 天賦ごとに素材が違うキャラのうち、genshin-db に片方しか入っていないもの（足りない分の素材名）
// 旅人（岩）は、通常攻撃だけモンドの素材を使う。出典: https://gi.yatta.moe/api/v2/jp/avatar/10000007-geo
const EXTRA_COSTS = {
  travelergeo: ['「自由」の哲学', '「抗争」の哲学', '「詩文」の哲学', '禁呪の絵巻', '東風の吐息'],
};

/* ── 素材を、合成でつながるものごとにまとめる ── */
const materials = Object.entries(ja.materials).map(([key, m]) => ({ ...m, key, typeText: m.typeText || '' }));
const byId      = new Map(materials.map(m => [m.id, m]));
const byName    = new Map(materials.map(m => [m.name, m]));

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

/* ── 使うキャラ・武器を集める（サイトの一覧と同じ順） ── */
const characters = {};
const weapons    = {};

read('data/index.json').characters.forEach(id => {
  const key      = DB_KEYS[id] || id;
  const traveler = id.startsWith('traveler');
  if (!ja.talents[key]) return; // 元データにいない手書きのキャラ
  const { name, image } = read(`data/${id}.json`);
  characters[id] = { name, image };
  const extra = (EXTRA_COSTS[id] || []).map(n => byName.get(n));
  [...costs(ja.talents[key]), ...extra].forEach(m => addUser(m, 'characters', id));
  if (!traveler) costs(ja.characters[key]).forEach(m => addUser(m, 'characters', id));
  // 旅人の突破素材は全元素で同じなので、1人にまとめる
  if (traveler && !characters.traveler) {
    characters.traveler = { name: '旅人', image, page: id };
    costs(ja.characters.aether).forEach(m => addUser(m, 'characters', 'traveler'));
  }
});
read('data/weapons.json').weapons.forEach(({ id, name, image }) => {
  weapons[id] = { name, image };
  costs(ja.weapons[id]).forEach(m => addUser(m, 'weapons', id));
});

/* ── 書き出し ── */
const KINDS = ['talent', 'weapon', 'specialty', 'boss', 'weekly', 'enemy', 'gem'];
const imageIfExists = rel => (fs.existsSync(path.join(ROOT, rel)) ? rel : null);

const result = [...groups].map(([group, { first, characters: chars, weapons: arms }]) => {
  const kind  = kindOf(first);
  const tiers = materials.filter(m => groupKey(m) === group).sort((a, b) => b.rarity - a.rarity);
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
if (unknown.length) throw new Error(`未対応の地域です（js/materials-common.js の REGIONS にも追加）: ${[...new Set(unknown)].join(', ')}`);

fs.writeFileSync(path.join(ROOT, 'data/materials.json'), `${JSON.stringify({
  materials: result.map(({ sortId, ...m }) => m), characters, weapons,
}, null, 1)}\n`);
console.log(`育成素材 ${result.length} 件を書き出しました`);
