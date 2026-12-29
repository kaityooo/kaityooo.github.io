/**
 * update-fonts.js — サイトで使う文字だけを入れたフォントを作るツール
 * ============================================================
 * Google Fonts から読み込むと1ページで約1MBになるので、使う文字だけに絞って css/fonts/ に置きます。
 *   css/fonts.css          … フォントの設定（どのファイルにどの文字が入っているか）
 *   css/fonts/{太さ}-{組}.woff2 … フォント本体。ブラウザは、そのページで使う組だけを読み込む
 *
 * 組の分け方: ui（どのページでも使う文字）、common（多くのキャラで使う文字）、
 *             names1〜（武器・素材・聖遺物の文字）、rare1〜（残り。使うキャラが近い字をまとめる）、
 *             extra（Zen Kaku Gothic New に無い字。Noto Sans JP から取る）
 *
 * ふだんは update-all.js から実行します。html・js・data の文章だけを直したときも、
 * 新しい漢字が増えたら実行してください（入っていない字は、端末の文字で表示されます）。
 *   npm install --prefix <作業用フォルダー> subset-font
 *   node tools/update-fonts.js <作業用フォルダー>/node_modules
 * ============================================================
 */
const fs   = require('fs');
const path = require('path');

const modules = process.argv[2];
if (!modules) {
  console.error('使い方: node tools/update-fonts.js <subset-font が入った node_modules のパス>');
  process.exit(1);
}
const subsetFont = require(path.resolve(modules, 'subset-font'));

const ROOT    = path.join(__dirname, '..');
const OUT     = path.join(ROOT, 'css/fonts');
const SOURCE  = 'https://raw.githubusercontent.com/google/fonts/main/ofl';
const WEIGHTS = { 400: 'Regular', 500: 'Medium', 700: 'Bold' };
const COMMON  = 8;   // これ以上のキャラで使う字を common に入れる
const CHUNK   = 130; // common 以外の、1つの組に入れる字の数

/* ── 使っている文字を集める ── */
const read     = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const jsonIn   = folder => fs.readdirSync(path.join(ROOT, folder)).filter(f => f.endsWith('.json')).map(f => `${folder}/${f}`);
const charsOf  = text => new Set([...text].filter(ch => ch >= ' '));
const noNotes  = text => text.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/ .*$/gm, '');
const range    = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i));

function groupChars() {
  const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html')).map(read);
  const js    = fs.readdirSync(path.join(ROOT, 'js')).map(f => read(`js/${f}`));
  const ui = new Set([
    ...range(0x20, 0x7e), ...range(0x3041, 0x3093), ...range(0x30a1, 0x30fc), // 英数字とかなは全部入れる
    ...charsOf(noNotes([...pages, ...js, read('css/style.css')].join('\n'))),
    ...charsOf(read('data/characters.json') + read('data/glossary.json')),
  ]);

  const count = new Map(); // 字 → 使うキャラの数。並び順は、最初に使うキャラの順になる
  JSON.parse(read('data/index.json')).characters.forEach(id =>
    [...charsOf(read(`data/${id}.json`))].sort().forEach(ch => count.set(ch, (count.get(ch) || 0) + 1)));
  const lists = new Set(['weapons', 'materials', 'artifacts'].flatMap(name => [...charsOf(read(`data/${name}.json`))].sort()));
  const all   = charsOf([...jsonIn('data').filter(f => f !== 'data/files.json'), ...jsonIn('data/weapons'), ...jsonIn('data/damage')].map(read).join(''));

  const common = [...count.keys()].filter(ch => count.get(ch) >= COMMON && !ui.has(ch));
  const used   = new Set([...ui, ...common]);
  const names  = [...lists].filter(ch => !used.has(ch));
  const rare   = [...new Set([...count.keys(), ...[...all].sort()])].filter(ch => !used.has(ch) && !lists.has(ch));

  const groups = { ui: [...ui], common };
  Object.entries({ names, rare }).forEach(([name, chars]) => {
    for (let i = 0; i < chars.length; i += CHUNK) groups[`${name}${i / CHUNK + 1}`] = chars.slice(i, i + CHUNK);
  });
  return groups;
}

/* ── フォントに入っている字を調べる（cmap の format 12 と 4 を読む） ── */
function coveredBy(font) {
  const covered = new Set();
  const tables  = font.readUInt16BE(4);
  for (let t = 0; t < tables; t++) {
    const entry = 12 + t * 16;
    if (font.toString('latin1', entry, entry + 4) !== 'cmap') continue;
    const cmap = font.readUInt32BE(entry + 8);
    for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
      const sub    = cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4);
      const format = font.readUInt16BE(sub);
      if (format === 12) {
        for (let g = 0; g < font.readUInt32BE(sub + 12); g++) {
          const at = sub + 16 + g * 12;
          for (let c = font.readUInt32BE(at); c <= font.readUInt32BE(at + 4); c++) covered.add(c);
        }
      } else if (format === 4) {
        const size = font.readUInt16BE(sub + 6);
        for (let s = 0; s < size; s += 2) {
          const end   = font.readUInt16BE(sub + 14 + s);
          const start = font.readUInt16BE(sub + 16 + size + s);
          for (let c = start; c <= end && c < 0xffff; c++) covered.add(c);
        }
      }
    }
  }
  if (!covered.size) throw new Error('フォントに入っている字を読み取れませんでした');
  return covered;
}

async function download(rel) {
  const res = await fetch(`${SOURCE}/${rel}`);
  if (!res.ok) throw new Error(`${rel} の取得失敗 (HTTP ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

const unicodeRange = chars => {
  const codes = chars.map(ch => ch.codePointAt(0)).sort((a, b) => a - b);
  const parts = [];
  codes.forEach(code => {
    const last = parts.at(-1);
    if (last && code === last[1] + 1) last[1] = code;
    else parts.push([code, code]);
  });
  const hex = n => n.toString(16);
  return parts.map(([from, to]) => `U+${hex(from)}${to > from ? `-${hex(to)}` : ''}`).join(',');
};

async function main() {
  const groups  = groupChars();
  const noto    = await download('notosansjp/NotoSansJP%5Bwght%5D.ttf');
  const inNoto  = coveredBy(noto);
  const zen     = Object.fromEntries(await Promise.all(Object.entries(WEIGHTS)
    .map(async ([weight, name]) => [weight, await download(`zenkakugothicnew/ZenKakuGothicNew-${name}.ttf`)])));
  const inZen   = coveredBy(zen[400]);
  const has     = set => ch => set.has(ch.codePointAt(0));

  const missing = Object.values(groups).flat().filter(ch => !has(inZen)(ch));
  Object.keys(groups).forEach(name => { groups[name] = groups[name].filter(has(inZen)); });
  groups.extra  = missing.filter(has(inNoto));

  const files = {};
  const faces = [];
  for (const [weight, font] of Object.entries(zen)) {
    for (const [name, chars] of Object.entries(groups)) {
      if (!chars.length) continue;
      const isExtra = name === 'extra';
      const file    = `${weight}-${name}.woff2`;
      files[file]   = await subsetFont(isExtra ? noto : font, chars.join(''), {
        targetFormat: 'woff2',
        keepFeatures: ['ccmp', 'kern', 'mark', 'mkmk'],
        ...(isExtra && { variationAxes: { wght: Number(weight) } }),
      });
      faces.push(`@font-face{font-family:'Zen Kaku Gothic New';font-weight:${weight};font-display:swap;`
        + `src:url(fonts/${file}) format('woff2');unicode-range:${unicodeRange(chars)}}`);
    }
  }
  const licenses = await Promise.all(['zenkakugothicnew', 'notosansjp'].map(name => download(`${name}/OFL.txt`)));

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  Object.entries(files).forEach(([file, data]) => fs.writeFileSync(path.join(OUT, file), data));
  fs.writeFileSync(path.join(OUT, 'OFL.txt'),
    `Zen Kaku Gothic New\n\n${licenses[0]}\n\n${'='.repeat(60)}\n\nNoto Sans JP (extra)\n\n${licenses[1]}`);
  fs.writeFileSync(path.join(ROOT, 'css/fonts.css'),
    `/* tools/update-fonts.js が作るファイル。手で直さない */\n${faces.join('\n')}\n`);

  const total = Object.values(files).reduce((sum, data) => sum + data.length, 0);
  console.log(`フォント: ${Object.entries(groups).map(([name, chars]) => `${name} ${chars.length}字`).join('、')}（合計 ${Math.round(total / 1000)}KB）`);
}

main().catch(e => { console.error(`フォントを作れませんでした: ${e.message}`); process.exit(1); });
