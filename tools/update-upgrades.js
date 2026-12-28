/**
 * update-upgrades.js — 任務などで解放される効果と、用語解説のデータ生成ツール
 * ============================================================
 * 次の3種類の「解放後の効果」を data/upgrades.json にまとめます。
 *   hexerei  … 魔導（魔女の課題）
 *   oracle   … 魔女の諭示
 *   traveler … 旅人の強化（異邦の〜）
 *
 * また、天賦や命ノ星座の文中でゲーム内の解説が付いている用語を、
 * キャラごとに data/notes.json へまとめます（ツールチップ用）。
 * 共通の用語は手書きの data/glossary.json にあり、このツールは触りません。
 *
 * genshin-db には解放後の文章と用語解説が入っていないため、Project Amber
 * （https://gi.yatta.moe/jp）のゲームデータから取得します。
 * ふだんは update-all.js から実行します。単独で使うときは、
 * 先に update-characters.js を実行し、data/{id}.json を最新にしてください。
 *
 * 使い方（リポジトリの一番上で実行。Node.js 18 以上）:
 *   node tools/update-upgrades.js
 *
 * 新しい種類の強化が増えると「種類が分からない」というエラーで止まります。
 * その場合は upgradeType と js/character.js の UPGRADE_TYPES に足してください。
 * ============================================================
 */
const fs   = require('fs');
const path = require('path');

const API  = 'https://gi.yatta.moe/api/v2/jp/avatar';
const DATA = path.join(__dirname, '..', 'data');

const ORACLE = new Set(['yaemiko', 'wriothesley', 'cyno', 'yumemizukimizuki', 'qiqi', 'beidou', 'diona']);
const ELEMENTS = {
  Fire: 'pyro', Water: 'hydro', Wind: 'anemo', Electric: 'electro', Grass: 'dendro', Ice: 'cryo', Rock: 'geo',
};

const read = file => JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));

/** ゲーム内の書式（色、リンク、改行）を取り除き、HTMLとして安全な文字列にする */
function html(s) {
  const text = (s || '')
    .replace(/\\n/g, '\n')
    .replace(/<\/?(?:color|i)[^>]*>|\{\/?LINK[^}]*\}|^#/g, '')
    .replace(/\{NON_BREAK_SPACE\}/g, ' ')
    .trim();
  if (/[{}<>]/.test(text)) throw new Error(`未対応の書式があります: ${text}`);
  return text.replace(/&/g, '&amp;').replace(/\n/g, '<br>');
}

/** 名前の照合用に、中黒の表記ゆれと空白をそろえる */
const plain = s => s.replace(/[·・]/g, '').replace(/\s/g, '');

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} の取得失敗 (HTTP ${res.status})`);
  return (await res.json()).data;
}

/** 用語解説の {PARAM#…} を、実際の数値に置き換える */
function fillParams(note) {
  return note.description.replace(/\{PARAM#([^}:]*)(?::\w+)?\}/g, (_m, key) => {
    const found = (note.params || []).find(p => p.skillFull === key)?.skillParam;
    if (!found) throw new Error(`用語「${note.name}」の数値 ${key} が見つかりません`);
    return String(Number((found.paramValue * found.paramMultiplier).toFixed(4)));
  });
}

/**
 * 文中の {LINK#…}用語{/LINK} のうち、解説があるものを { 文中の語: { name, text } } にまとめる。
 * 天賦へのリンクは解説がなく、ページ側が天賦名で探すので、ここでは文中の語が天賦名と違うものだけ入れる
 */
function buildNotes(game) {
  const info  = game.dictionary?.effectsInfo || {};
  const notes = {};
  [...Object.values(game.talent), ...Object.values(game.constellation)]
    .flatMap(t => [t.description, t.descriptionBuff])
    .forEach(text => {
      for (const [, id, inner] of (text || '').matchAll(/\{LINK#([^}]*)\}(.*?)\{\/LINK\}/g)) {
        const word = html(inner).replace(/^「(.*)」$/, '$1');
        if (!word || notes[word]) continue;
        if (info[id]) {
          notes[word] = { name: info[id].name.replace(/^「(.*)」$/, '$1'), text: html(fillParams(info[id])) };
        } else {
          const talent = Object.values(game.talent).find(t => id === `S${t.skillId}`);
          if (talent && plain(talent.name) !== plain(word)) notes[word] = { talent: talent.name };
        }
      }
    });
  return notes;
}

function upgradeType(id, name) {
  if (name.startsWith('魔女からの贈り物')) return 'hexerei';
  if (id.startsWith('traveler') && name.startsWith('異邦の')) return 'traveler';
  if (ORACLE.has(id)) return 'oracle';
  throw new Error(`${id}: 固有天賦「${name}」の種類が分からない`);
}

function buildUpgrade(site, game) {
  const known = new Set(site.passiveTalents.map(p => plain(p.name)));
  const extra = Object.values(game.talent).filter(t => t.type === 2 && t.name
    && (!known.has(plain(t.name)) || /^(魔女からの贈り物|異邦の)/.test(t.name)));
  if (!extra.length) return null;
  if (extra.length > 1) throw new Error(`${site.id}: 追加の固有天賦が複数あります`);

  const type = upgradeType(site.id, extra[0].name);
  let description = html(extra[0].description);
  if (type === 'traveler') {
    const bonus = Object.values(game.dictionary.effectsInfo).find(e => e.name === '追加強化効果');
    description += `<br><br>${bonus.name}<br>${html(bonus.description)}`;
  }

  // 解放後に文章が変わる天賦・固有天賦（サイト側の名前をキーにする）
  const talents = {};
  Object.values(game.talent).filter(t => t.descriptionBuff && t !== extra[0]).forEach(t => {
    const target = [...site.talents, ...site.passiveTalents].find(s => plain(s.name) === plain(t.name));
    if (!target) throw new Error(`${site.id}: 天賦「${t.name}」が見つかりません`);
    const unlock = target.description.match(/<br>突破段階「\d」で解放$/)?.[0] || '';
    talents[target.name] = html(t.descriptionBuff) + unlock;
  });

  // 解放後に文章が変わる命ノ星座（1〜6 をキーにする）
  const constellations = {};
  Object.values(game.constellation).forEach((c, i) => {
    if (c.descriptionBuff) constellations[i + 1] = html(c.descriptionBuff);
  });

  return { type, passive: { name: extra[0].name, description }, talents, constellations };
}

async function main() {
  const sites = read('index.json').characters.map(id => read(`${id}.json`));
  const { items } = await get(API);

  const upgrades = {};
  const allNotes = {};
  for (const site of sites) {
    const traveler = site.id.startsWith('traveler');
    const item = Object.values(items).find(i => (traveler
      ? String(i.id).startsWith('10000005-') && ELEMENTS[i.element] === site.element
      : i.name === site.name));
    if (!item) { console.warn(`Project Amber に見つからないため飛ばしました: ${site.name}`); continue; }
    const game    = await get(`${API}/${item.id}`);
    const upgrade = buildUpgrade(site, game);
    if (upgrade) upgrades[site.id] = upgrade;
    const notes = buildNotes(game);
    if (Object.keys(notes).length) allNotes[site.id] = notes;
  }

  fs.writeFileSync(path.join(DATA, 'upgrades.json'), JSON.stringify(upgrades, null, 1) + '\n');
  fs.writeFileSync(path.join(DATA, 'notes.json'), JSON.stringify(allNotes, null, 1) + '\n');
  console.log(`解放後の効果 ${Object.keys(upgrades).length} 件、用語解説 ${Object.keys(allNotes).length} 件を書き出しました`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
