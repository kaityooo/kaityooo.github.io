/**
 * update-uid.js — UID で読み込んだデータ（enka.network）の番号を、サイトのIDに直す表 data/uid.json を作るツール
 * ============================================================
 * ふだんは update-all.js から実行します。引数は genshin-db の data.min.json のパス。
 *
 * data/uid.json の形:
 *   characters … { 天賦の組み合わせの番号（skillDepotId）: [キャラID, 通常攻撃, 元素スキル, 元素爆発 の番号] }
 *                旅人は元素ごとに番号が違う。天賦の番号は決まった順なので、書かない
 *   weapons、sets … { 番号: ID }
 *
 * 天賦の番号は genshin-db に無いので、ゲーム内データ（gitlab の animegamedata2）から取得します。
 * 取得できなかったときは前の値を残し、足りないキャラを「要確認」と表示します。
 * ============================================================
 */
const fs   = require('fs');
const path = require('path');

const ROOT   = path.join(__dirname, '..');
const OUTPUT = path.join(ROOT, 'data/uid.json');
const SKILLS = 'https://gitlab.com/api/v4/projects/Dimbreath%2Fanimegamedata2/repository/files/ExcelBinOutput%2FAvatarSkillExcelConfigData.json/raw?ref=main';
const SITE_IDS = { raidenshogun: 'raiden', kaedeharakazuha: 'kazuha' }; // update-characters.js と同じ
/** 天賦の番号の下2けた。通常攻撃、元素スキル、元素爆発の順 */
const SLOT_GROUPS = [31, 32, 39];

const src = process.argv[2];
if (!src) {
  console.error('使い方: node tools/update-uid.js <data.min.json のパス> [AvatarSkillExcelConfigData.json のパス]');
  process.exit(1);
}

async function loadSkills() {
  if (process.argv[3]) return JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const res = await fetch(SKILLS, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const ja  = JSON.parse(fs.readFileSync(src, 'utf8')).data.Japanese;
  const old = fs.existsSync(OUTPUT) ? JSON.parse(fs.readFileSync(OUTPUT, 'utf8')) : { characters: {} };
  const groups = new Map();
  try {
    (await loadSkills()).filter(s => s.proudSkillGroupId).forEach(s => groups.set(s.proudSkillGroupId, s.id));
  } catch (e) {
    console.log(`要確認: 天賦の番号を取得できませんでした（${e.message}）`);
  }

  const characters = {};
  Object.entries(ja.talents).forEach(([key, { id }]) => {
    if (key.startsWith('traveler')) { // 空は 5xx、蛍は 7xx
      characters[id] = characters[id - 200] = [key];
      return;
    }
    const skills = SLOT_GROUPS.map(n => groups.get(Math.floor(id / 100) * 100 + n)).filter(Boolean);
    characters[id] = skills.length === 3 ? [SITE_IDS[key] || key, ...skills] : old.characters[id] || [SITE_IDS[key] || key];
    if (characters[id].length < 4) console.log(`要確認: ${ja.characters[key].name}の天賦の番号がありません（UID の読み込みで、天賦レベルが入らない）`);
  });

  const listed = name => JSON.parse(fs.readFileSync(path.join(ROOT, `data/${name}.json`), 'utf8'))[name].map(item => item.id);
  const byNumber = name => Object.fromEntries(listed(name).map(id => [ja[name][id].id, id]));
  fs.writeFileSync(OUTPUT, `${JSON.stringify({ characters, weapons: byNumber('weapons'), sets: byNumber('artifacts') })}\n`);
  console.log(`UID の読み込み用の表: キャラ ${Object.keys(characters).length} 件`);
}

main().catch(e => { console.error(e); process.exit(1); });
