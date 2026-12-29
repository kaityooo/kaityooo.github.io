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
const REGIONS  = ['モンド', '璃月', '稲妻', 'スメール', 'フォンテーヌ', 'ナタ', 'ナド・クライ', 'スネージナヤ'];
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
