/**
 * update-items.js — 武器・聖遺物データの生成ツール
 * ============================================================
 * npm パッケージ genshin-db（ゲーム内テキストの日本語データ）から
 *   data/weapons.json        … 武器一覧用の要約
 *   data/weapons/{id}.json   … 武器の詳細
 *   data/artifacts.json      … 聖遺物（一覧・詳細共用）
 * を作り直します。ふだんは update-all.js から実行します（未実装のものを除くため）。
 * 手で直した内容は上書きされるので注意してください。
 *
 * 画像: images/weapons/{id}.webp と images/artifacts/{id}_{部位}.webp が
 *       ある場合だけ、データに画像パスを書き込みます。
 * ============================================================
 */
const fs   = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) {
  console.error('使い方: node tools/update-items.js <data.min.json のパス>');
  process.exit(1);
}

const ROOT = path.join(__dirname, '..');
const db   = JSON.parse(fs.readFileSync(src, 'utf8'));

const TYPES = {
  WEAPON_SWORD_ONE_HAND: 'sword',
  WEAPON_CLAYMORE:       'claymore',
  WEAPON_POLE:           'polearm',
  WEAPON_BOW:            'bow',
  WEAPON_CATALYST:       'catalyst',
};
const PIECES = ['flower', 'plume', 'sands', 'goblet', 'circlet'];
const LEVELS = [1, 20, 40, 50, 60, 70, 80, 90];

// 「一心伝」名刀はイベント中の段階違いが3件あるため、1件だけ載せる
const SKIP = new Set(['prizedisshinblade-01', 'prizedisshinblade-02']);

const html = s => (s || '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .trim().replace(/\n/g, '<br>');

const imageIfExists = rel => (fs.existsSync(path.join(ROOT, rel)) ? rel : null);

const byRarityThenNew = (a, b) =>
  b.rarity - a.rarity || parseFloat(b.version) - parseFloat(a.version) || a.sortId - b.sortId;

const write = (rel, data) =>
  fs.writeFileSync(path.join(ROOT, rel), JSON.stringify(data, null, 2) + '\n');

/* ── 精錬ランクごとの説明文。ランクで変わる数値を <b> で囲む ── */
const NUM = /\d[\d.,]*%?(?:\/\d[\d.,]*%?)*/g;
function buildEffects(w) {
  const texts    = [1, 2, 3, 4, 5].map(r => w[`r${r}`]?.description).filter(Boolean).map(html);
  const numbers  = texts.map(t => t.match(NUM) || []);
  const skeleton = texts.map(t => t.replace(NUM, '#').replace(/[、。]/g, ''));
  return texts.map((t, i) => {
    const peers = numbers.filter((_, j) => skeleton[j] === skeleton[i]);
    let n = -1;
    return t.replace(NUM, v => {
      n++;
      return peers.some(p => p[n] !== v) ? `<b>${v}</b>` : v;
    });
  });
}

/* ── レベルごとのステータス（各レベル上限は突破前の値） ── */
function buildStats(key) {
  const s   = db.stats.weapons[key];
  const max = s.promotion.at(-1).maxlevel;
  const levels = LEVELS.filter(lv => lv <= max);
  return {
    levels,
    atk: levels.map(lv => {
      const bonus = s.promotion.find(p => lv <= p.maxlevel).attack || 0;
      return Math.round(s.base.attack * db.curve.weapons[lv][s.curve.attack] + bonus);
    }),
    sub: s.specialized && s.base.specialized ? levels.map(lv => {
      const v = s.base.specialized * db.curve.weapons[lv][s.curve.specialized];
      return s.specialized === 'FIGHT_PROP_ELEMENT_MASTERY'
        ? String(Math.round(v)) : `${(v * 100).toFixed(1)}%`;
    }) : null,
  };
}

/* ── 武器 ── */
const ja = db.data.Japanese;
const en = db.data.English;

const weapons = Object.entries(ja.weapons).filter(([key]) => !SKIP.has(key)).map(([key, w]) => {
  const { levels, atk, sub } = buildStats(key);
  return {
    id: key,
    sortId: w.id,
    name: w.name,
    nameEn: en.weapons[key].name,
    type: TYPES[w.weaponType],
    rarity: w.rarity,
    version: db.version.weapons[key],
    image: imageIfExists(`images/weapons/${key}.webp`),
    description: html(w.description),
    subStat: sub ? w.mainStatText : null,
    levels, atk, sub,
    effectName: w.effectName || null,
    effects: buildEffects(w),
  };
}).sort(byRarityThenNew);

fs.rmSync(path.join(ROOT, 'data/weapons'), { recursive: true, force: true });
fs.mkdirSync(path.join(ROOT, 'data/weapons'), { recursive: true });
weapons.forEach(({ sortId, ...w }) => write(`data/weapons/${w.id}.json`, w));
write('data/weapons.json', {
  weapons: weapons.map(w => ({
    id: w.id, name: w.name, type: w.type, rarity: w.rarity, image: w.image,
    subStat: w.subStat, atkMax: w.atk.at(-1), subMax: w.sub ? w.sub.at(-1) : null,
  })),
});

/* ── 聖遺物 ── */
/** 手に入る秘境（国と名前）。秘境の難しさごとのデータを、入口の名前でまとめる */
function domainsOf(name) {
  const found = new Map();
  Object.values(ja.domains).filter(d => d.domainType === 'UI_ABYSSUS_RELIC' && d.rewardPreview.some(r => r.name === name))
    .forEach(d => found.set(d.entranceName, { region: d.regionName, place: d.entranceName }));
  return [...found.values()];
}
/** 倒すと落とす敵の種類（COMMON、ELITE、BOSS） */
const dropsFrom = name => new Set(Object.values(ja.enemies)
  .filter(e => e.rewardPreview?.some(r => r.name === name)).map(e => e.enemyType));
function sourcesOf(name) {
  const domains = domainsOf(name);
  const types   = dropsFrom(name);
  const isBossOnly = types.size === 1 && types.has('BOSS');
  return {
    domains,
    ...(types.size && { drop: isBossOnly ? 'ボスや週ボス' : '敵やボス' }),
  };
}

const artifacts = Object.entries(ja.artifacts).map(([key, a]) => ({
  id: key,
  sortId: a.id,
  name: a.name,
  nameEn: en.artifacts[key].name,
  rarity: Math.max(...a.rarityList),
  rarities: a.rarityList,
  version: db.version.artifacts[key],
  effects: [1, 2, 4].filter(n => a[`effect${n}Pc`])
    .map(n => ({ count: n, text: html(a[`effect${n}Pc`]) })),
  ...sourcesOf(a.name),
  pieces: PIECES.filter(p => a[p]).map(p => ({
    slot: p,
    name: a[p].name,
    description: html(a[p].description),
    image: imageIfExists(`images/artifacts/${key}_${p}.webp`),
  })),
})).sort(byRarityThenNew).map(({ sortId, ...a }) => a);
const noSource = artifacts.filter(a => !a.domains.length && !a.drop);
if (noSource.length) console.log(`要確認: 入手場所が分かりません: ${noSource.map(a => a.name).join(', ')}`);
write('data/artifacts.json', { artifacts });

console.log(`武器 ${weapons.length} 件、聖遺物 ${artifacts.length} 件を書き出しました`);
