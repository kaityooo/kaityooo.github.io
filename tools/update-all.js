/**
 * update-all.js — ゲームの更新を、データと画像の両方に1回で反映するツール
 * ============================================================
 * 使い方（リポジトリの一番上で実行。Node.js 20 以上と npm が必要）:
 *   node tools/update-all.js 7.3
 *
 * 引数は「公開済みの最新バージョン」。これより新しいキャラ・武器・聖遺物は
 * 元データに入っていても載せない（未実装の情報を出さないため）。
 *
 * 行うこと:
 *   1. genshin-db（データ）と sharp（画像の変換）、subset-font（フォントの変換）を一時フォルダーに入れる
 *   2. 指定より新しいバージョンのものを取り除く
 *   3. 足りない画像だけを取得し、images/ に webp で保存する。キャラと武器は、小さく並べる所で使う縮小版も images/small/ に作る
 *   4. update-items.js、update-characters.js、update-upgrades.js、update-materials.js、update-enemies.js、update-damage.js、update-uid.js を順に実行する
 *   5. update-fonts.js で、サイトで使う文字だけのフォントを作り直す
 *   6. update-files.js で「全データを保存」用のファイル一覧を作り直す
 *
 * 終わったら「要確認」の表示を見て、git diff で変更を確かめてください。
 * ============================================================
 */
const fs   = require('fs');
const os   = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT   = path.join(__dirname, '..');
const latest = process.argv[2];
if (!/^\d+\.\d+$/.test(latest || '')) {
  console.error('使い方: node tools/update-all.js <公開済みの最新バージョン（例: 7.3）>');
  process.exit(1);
}

/* ── バージョンの制限 ── */
function isReleased(version) {
  const [major, minor]       = String(version).split('.').map(Number);
  const [maxMajor, maxMinor] = latest.split('.').map(Number);
  // バージョンが分からないもの（NaN）は、未実装として扱う
  return major < maxMajor || (major === maxMajor && minor <= maxMinor);
}

/** 未実装のものを db から取り除き、その名前を返す */
function removeUnreleased(db) {
  const removed = [];
  const drop = (folders, versions) => {
    Object.keys(db.data.Japanese[folders[0]]).filter(key => !isReleased(versions[key])).forEach(key => {
      removed.push(db.data.Japanese[folders[0]][key].name);
      Object.values(db.data).forEach(lang => folders.forEach(folder => { delete lang[folder]?.[key]; }));
    });
  };
  drop(['talents', 'constellations'], db.version.talents);
  drop(['characters'], db.version.characters);
  drop(['weapons'], db.version.weapons);
  drop(['artifacts'], db.version.artifacts);
  // 古い敵はバージョンが空なので残す。新しく増えた敵は、update-enemies.js が「要確認」で知らせる
  drop(['enemies'], Object.fromEntries(Object.entries(db.version.enemies).map(([key, version]) => [key, version || '1.0'])));
  return [...new Set(removed)];
}

/* ── 画像 ── */
const SITE_IDS = { raidenshogun: 'raiden', kaedeharakazuha: 'kazuha', aether: 'traveler' };
const PIECES   = ['flower', 'plume', 'sands', 'goblet', 'circlet'];

/** 必要な画像の一覧（保存先と、ゲーム内の画像名） */
function listImages(db) {
  const { characters, talents, weapons, artifacts, materials, foods, enemies } = db.data.Japanese;
  const cooks = new Set(Object.values(characters).map(c => c.id));
  const used = new Set([characters, talents, weapons]
    .flatMap(Object.values).flatMap(item => Object.values(item.costs || {}).flat()).map(cost => cost.id));
  // キャラの経験値本と、武器の経験値になる鉱石。costs には入っていない
  used.add(materials.heroswit.id).add(materials.mysticenhancementore.id);
  return [
    ...Object.keys(characters).filter(key => talents[key] || key === 'aether').map(key => ({
      file: `images/charactericon/${SITE_IDS[key] || key}.webp`,
      name: db.image.characters[key]?.filename_icon, folder: 'character_icon',
    })),
    ...Object.keys(weapons).filter(key => !/^prizedisshinblade-/.test(key)).map(key => ({
      file: `images/weapons/${key}.webp`,
      name: db.image.weapons[key]?.filename_icon, folder: 'equip',
    })),
    ...Object.keys(artifacts).flatMap(key => PIECES.filter(p => artifacts[key][p]).map(p => ({
      file: `images/artifacts/${key}_${p}.webp`,
      name: db.image.artifacts[key]?.[`filename_${p}`], folder: 'equip',
    }))),
    ...Object.keys(materials).filter(key => used.has(materials[key].id)).map(key => ({
      file: `images/materials/${key}.webp`,
      name: db.image.materials[key]?.filename_icon, folder: 'equip', size: 128,
    })),
    ...Object.keys(foods).filter(key => cooks.has(foods[key].characterId)).map(key => ({
      file: `images/foods/${key}.webp`,
      name: db.image.foods[key]?.filename_icon, folder: 'equip', size: 128,
    })),
    ...Object.keys(enemies).map(key => ({
      file: `images/enemies/${key}.webp`,
      name: db.image.enemies[key]?.filename_icon, folder: 'monster', size: 128,
    })),
  ];
}

/** 公式の画像置き場を先に試し、なければ enka.network、gi.yatta.moe の順に試す。取得できなければ false */
async function fetchImage({ file, name, folder, size = 256 }, sharp) {
  if (!name) return false;
  const urls = [
    `https://upload-os-bbs.mihoyo.com/game_record/genshin/${folder}/${name}.png`,
    `https://enka.network/ui/${name}.png`,
    `https://gi.yatta.moe/assets/UI/${folder === 'monster' ? 'monster/' : ''}${name}.png`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const webp = await sharp(Buffer.from(await res.arrayBuffer()))
        .resize(size, size, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
      fs.writeFileSync(path.join(ROOT, file), webp);
      return true;
    } catch (e) {
      console.warn(`  ${url}: ${e.message}`);
    }
  }
  return false;
}

/** 育成素材ページで小さく並べる画像の縮小版を、まだ無いものだけ作る */
async function makeSmallImages(sharp) {
  for (const folder of ['charactericon', 'weapons']) {
    const out = path.join(ROOT, 'images/small', folder);
    fs.mkdirSync(out, { recursive: true });
    for (const file of fs.readdirSync(path.join(ROOT, 'images', folder))) {
      if (fs.existsSync(path.join(out, file))) continue;
      await sharp(path.join(ROOT, 'images', folder, file)).resize(128, 128, { fit: 'inside' })
        .webp({ quality: 85 }).toFile(path.join(out, file));
    }
  }
}

/* ── 実行 ── */
const run    = script => (...args) => execFileSync(process.execPath, [path.join(__dirname, script), ...args], { cwd: ROOT, stdio: 'inherit' });
const listed = file => {
  const [items] = Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', file), 'utf8')));
  return items.map(item => item.id || item);
};
const LISTS = { キャラ: 'index.json', 武器: 'weapons.json', 聖遺物: 'artifacts.json', 育成素材: 'materials.json', 敵: 'enemy-list.json' };

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'genshin-update-'));
  try {
    console.log('データを取得しています…');
    execFileSync('npm', ['install', '--prefix', temp, '--no-audit', '--no-fund', '--loglevel=error', 'genshin-db', 'sharp', 'subset-font'],
      { stdio: 'inherit', shell: process.platform === 'win32' });
    const db      = JSON.parse(fs.readFileSync(path.join(temp, 'node_modules/genshin-db/src/min/data.min.json'), 'utf8'));
    const removed = removeUnreleased(db);
    const dbFile  = path.join(temp, 'data.json');
    fs.writeFileSync(dbFile, JSON.stringify(db));

    const sharp   = require(path.join(temp, 'node_modules/sharp'));
    const missing = listImages(db).filter(({ file }) => !fs.existsSync(path.join(ROOT, file)));
    const failed  = [];
    const queue   = [...missing];
    missing.forEach(({ file }) => fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true }));
    await Promise.all(Array.from({ length: 6 }, async () => { // 6枚ずつ同時に取得する
      while (queue.length) {
        const image = queue.shift();
        if (!await fetchImage(image, sharp)) failed.push(image.file);
      }
    }));
    await makeSmallImages(sharp);
    console.log(`画像: 不足 ${missing.length} 枚のうち ${missing.length - failed.length} 枚を追加しました`);

    const before = Object.fromEntries(Object.entries(LISTS).map(([label, file]) => [label, new Set(listed(file))]));
    run('update-items.js')(dbFile);
    run('update-characters.js')(dbFile);
    run('update-upgrades.js')();
    run('update-materials.js')(dbFile);
    run('update-enemies.js')(dbFile);
    run('update-damage.js')(dbFile);
    run('update-uid.js')(dbFile);
    run('update-fonts.js')(path.join(temp, 'node_modules'));
    run('update-files.js')();

    console.log(`\n── Ver.${latest} までの更新結果 ──`);
    Object.entries(LISTS).forEach(([label, file]) => {
      const added = listed(file).filter(id => !before[label].has(id));
      console.log(`${label}の追加: ${added.join(', ') || 'なし'}`);
    });
    console.log(`未実装のため載せなかったもの: ${removed.join(', ') || 'なし'}`);
    if (failed.length) console.log(`要確認: 画像を取得できませんでした: ${failed.join(', ')}`);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

main().catch(e => { console.error(`更新を中止しました: ${e.message}`); process.exit(1); });
