/**
 * materials-common.js — 育成素材ページ（一覧・詳細）の共通処理
 */

const MATERIAL_KINDS = [
  { value: 'talent',    name: '天賦素材' },
  { value: 'weapon',    name: '武器突破素材' },
  { value: 'specialty', name: '特産品' },
  { value: 'boss',      name: 'ボス素材' },
  { value: 'weekly',    name: '週ボス素材' },
  { value: 'enemy',     name: '敵の素材' },
  { value: 'gem',       name: '元素の宝石' },
];
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']; // JavaScript の曜日番号の順

const materialKind = value => MATERIAL_KINDS.find(k => k.value === value)?.name || value;

/** ゲーム内の今日の曜日。アジアサーバーは日本時間の朝5時に切り替わる（UTC+4 の0時と同じ） */
const gameWeekday = () => new Date(Date.now() + 4 * 60 * 60 * 1000).getUTCDay();

const daysText = days => days.map(d => WEEKDAYS[d]).join('・');

/** キャラと武器の画像の、小さく並べる所で使う縮小版（tools/update-all.js が作る） */
const smallImage = src => src?.replace('images/', 'images/small/');

/** 合成でつながる素材をまとめて呼ぶ名前。「自由」の哲学・導き・教え → 「自由」 */
function materialName({ kind, tiers }) {
  if (tiers.length === 1 || (kind !== 'talent' && kind !== 'weapon')) return tiers[0].name;
  const names = tiers.map(t => t.name);
  let length = 0;
  while (names.every(n => n[length] && n[length] === names[0][length])) length++;
  return names[0].slice(0, length).replace(/の$/, '') || names[0];
}

/** 素材を使うキャラ・武器を、名前と画像つきのリンク先に直す */
function materialUsers(data, material) {
  return {
    characters: material.characters.map(id => {
      const c = data.characters[id];
      return { name: c.name, image: c.image, href: `character.html?id=${c.page || id}` };
    }),
    weapons: material.weapons.map(id => ({ ...data.weapons[id], href: `weapon.html?id=${id}` })),
  };
}

/** 育成素材のカードを並べる順（キャラと武器のページ） */
const MATERIAL_ORDER = ['talent', 'weapon', 'weekly', 'gem', 'boss', 'specialty', 'enemy'];

/** 必要な素材のカード。counts は { 素材のID: 段階ごとの数 }、from は素材のページから戻る先のキャラか武器のID */
const materialCards = (data, counts, from) => data.materials.filter(m => counts[m.id])
  .sort((a, b) => MATERIAL_ORDER.indexOf(a.kind) - MATERIAL_ORDER.indexOf(b.kind))
  .map(m => materialCard({
    href:  `material.html?id=${m.id}&from=${from}`,
    kind:  `${materialKind(m.kind)}${m.days ? `<span class="material-card__days">（${daysText(m.days)}）</span>` : ''}`,
    name:  materialName(m),
    items: m.tiers.map((t, i) => ({ ...t, count: counts[m.id][i] })).filter(t => t.count),
  }));

/** 素材1種類。段階のある素材は、段階ごとに画像と数を並べる。href が無いもの（モラなど）は押せない */
function materialCard({ href, kind, name, items, wide = false }) {
  const tag = href ? 'a' : 'div';
  return `
    <${tag} ${href ? `href="${href}"` : ''} class="material-card${wide ? ' material-card--wide' : ''}">
      <span class="material-card__kind">${kind}</span>
      <span class="material-card__name">${name}</span>
      <span class="material-card__items">
        ${items.map(item => `
        <span class="material-count">
          ${item.image ? `<img src="${item.image}" alt="${item.name}" title="${item.name}" width="40" height="40" loading="lazy">` : ''}
          <span>×${item.count.toLocaleString()}</span>
        </span>`).join('')}
      </span>
    </${tag}>`;
}

/**
 * 素材のページなどから戻ったときに、見ていた位置に戻す
 * 内容は開いてから作るので、ブラウザ任せだと一番上に戻ることがある
 * @returns {Function} 内容を作り終えたら呼ぶ
 */
function rememberScroll() {
  addEventListener('pagehide', () => history.replaceState({ scrollY }, ''));
  return () => {
    const y = history.state?.scrollY;
    if (y && scrollY === 0) scrollTo({ top: y, behavior: 'instant' });
  };
}
