/**
 * update-enemies.js — 敵図鑑のデータの生成ツール
 * ============================================================
 * npm パッケージ genshin-db（ゲーム内テキストの日本語データ）から次の2つを作り直します。
 *   data/enemy-list.json … 名前、種類、耐性、落とす素材
 *   data/enemy-text.json … 説明文（詳細ページだけで使う）
 * ふだんは update-all.js から実行します（未実装のものを除くため）。
 * 落とす素材は data/materials.json にあるものだけを載せるので、update-materials.js の後に実行してください。
 *
 * ダメージ計算で使う敵の耐性（data/enemies.json）は、update-damage.js が別に作ります。
 * 画像: images/enemies/{敵のキー}.webp がある場合だけ、画像パスを書き込みます。
 * ============================================================
 */
const fs   = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) {
  console.error('使い方: node tools/update-enemies.js <data.min.json のパス>');
  process.exit(1);
}

const ROOT = path.join(__dirname, '..');
const db   = JSON.parse(fs.readFileSync(src, 'utf8'));
const ja   = db.data.Japanese;
const read = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const RES = ['pyro', 'hydro', 'anemo', 'electro', 'dendro', 'cryo', 'geo', 'physical'];

// genshin-db に無い、落とす素材。出典: https://gi.yatta.moe/api/v2/jp/monster/{id}
const BADGE   = ['霜刻の徽章', '精巧な徽章', '破損した徽章'];
const SHAFT   = ['精巧な駆動軸', '強固な駆動軸', '破損した駆動軸'];
const WHISTLE = ['竜冠戦士の金笛', '戦士の鉄笛', '従戦士の木笛'];
const EXTRA_DROPS = {
  '陸巡艇・偵察ホバー型': SHAFT, '陸巡艇・最新火力ホバー型': SHAFT, '陸巡艇・最新万能斥候型': SHAFT, '陸巡艇・偵察斥候型': SHAFT,
  'ファデュイ特務隊・重撃兵': BADGE, 'ファデュイ特務隊・近衛兵・サンダーブリッツ': BADGE, 'ファデュイ特務隊・衛生兵': BADGE,
  'ファデュイ特務隊・前衛': BADGE, 'ファデュイ特務隊・突撃兵・ファイアーブレイド': BADGE, 'ファデュイ特務隊・重砲兵・ヘイルストーム': BADGE,
  '結羽の勇士・空を統べる者': WHISTLE, '結羽の勇士・羽を削ぐ者': WHISTLE,
  '深遠なるミミックフローラ': ['光惑う渦葉のコア', '誘光の広葉', '折光の胚芽'],
  '若陀龍王': ['澄明なラピスラズリ', '哀切なアイスクリスタル'], // まとう元素によって、落とす宝石が変わる
};

const html = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').trim().replace(/\n/g, '<br>');

/** 週ボス、フィールドボス、精鋭、普通の敵 */
function groupOf(e) {
  if (e.enemyType === 'BOSS') return e.categoryType === 'CODEX_SUBTYPE_BOSS' ? 'weekly' : 'boss';
  const group = { ELITE: 'elite', COMMON: 'common' }[e.enemyType];
  if (!group) throw new Error(`種類の分からない敵です: ${e.name}（${e.enemyType}）`);
  return group;
}

/* ── 素材の名前 → サイトの素材のID ── */
const materials  = read('data/materials.json').materials;
const materialOf = new Map(materials.flatMap(m => m.tiers.map(t => [t.name, m.id])));
const dropsOf    = names => {
  const ids = new Set(names.map(name => materialOf.get(name)).filter(Boolean));
  return materials.map(m => m.id).filter(id => ids.has(id)); // 並びは素材のページと同じ
};

const usedExtra = new Set();
const noDrops   = [];
const GROUPS    = ['weekly', 'boss', 'elite', 'common'];
const enemies   = Object.entries(ja.enemies).map(([id, e]) => {
  const res = db.stats.enemies[id]?.resistance;
  if (!res || RES.some(name => typeof res[name] !== 'number')) throw new Error(`耐性のデータがありません: ${e.name}`);
  const names = (e.rewardPreview || []).map(r => r.name);
  const extra = EXTRA_DROPS[e.name] || [];
  const drops = dropsOf([...names, ...extra]);
  if (drops.length > dropsOf(names).length) usedExtra.add(e.name);
  if (!drops.length) noDrops.push(e.name);
  const image = `images/enemies/${id}.webp`;
  return {
    id, sortId: e.id, name: e.name, group: groupOf(e), category: e.categoryText,
    image: fs.existsSync(path.join(ROOT, image)) ? image : '',
    res: RES.map(name => Math.round(res[name] * 100)), drops,
  };
}).sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.sortId - b.sortId);

const unusedExtra = Object.keys(EXTRA_DROPS).filter(name => !usedExtra.has(name));
const file   = path.join(ROOT, 'data/enemy-list.json');
const before = fs.existsSync(file) ? new Set(read('data/enemy-list.json').enemies.map(e => e.id)) : null;

// 1件を1行にする（耐性の数字が縦に並ぶと、差分が読みにくい）
const lines = list => list.map(item => `  ${JSON.stringify(item)}`).join(',\n');
fs.writeFileSync(file, `{\n "enemies": [\n${lines(enemies.map(({ sortId, ...e }) => e))}\n ],\n "res": ${JSON.stringify(RES)}\n}\n`);
fs.writeFileSync(path.join(ROOT, 'data/enemy-text.json'), `${JSON.stringify(
  Object.fromEntries(enemies.map(({ id }) => [id, { title: ja.enemies[id].specialNames || [], text: html(ja.enemies[id].description || '') }])), null, 1)}\n`);

console.log(`敵 ${enemies.length} 体を書き出しました。落とす素材が元データに無い敵: ${noDrops.join(', ') || 'なし'}`);
if (unusedExtra.length) console.log(`要確認: update-enemies.js の EXTRA_DROPS が要らなくなりました: ${unusedExtra.join(', ')}`);
const added = before ? enemies.filter(e => !before.has(e.id) && !db.version.enemies[e.id]) : [];
if (added.length) console.log(`要確認: バージョンの分からない敵が増えました。未実装のものが無いか確かめてください: ${added.map(e => e.name).join(', ')}`);
