/**
 * update-files.js — 「全データを保存」で使うファイルの一覧 data/files.json を作るツール
 * ============================================================
 * 使い方（リポジトリの一番上で実行）:
 *   node tools/update-files.js
 *
 * サイトのファイル（html、css、js、data、images、manifest.webmanifest）を変えたら、最後に実行してください。
 * 保存済みの端末は、この一覧の「内容の印」が変わったファイルだけを取り直します。
 * update-all.js からは自動で実行されます。
 * ============================================================
 */
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

const ROOT    = path.join(__dirname, '..');
const OUTPUT  = 'data/files.json';
const FOLDERS = ['css', 'js', 'data', 'images'];

const inFolder = folder => fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true })
  .flatMap(entry => (entry.isDirectory() ? inFolder(`${folder}/${entry.name}`) : `${folder}/${entry.name}`));

const names = [
  ...fs.readdirSync(ROOT).filter(name => /\.(html|ico|webmanifest)$/.test(name)),
  ...FOLDERS.flatMap(inFolder),
].filter(name => name !== OUTPUT && !path.basename(name).startsWith('.')).sort();

const files = Object.fromEntries(names.map(name => [
  `/${name}`,
  crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, name))).digest('hex').slice(0, 10),
]));
fs.writeFileSync(path.join(ROOT, OUTPUT), `${JSON.stringify({ files }, null, 1)}\n`);
console.log(`${OUTPUT}: ${names.length} ファイル`);
