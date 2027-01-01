/* artifacts.js — 聖遺物一覧ページ（data/artifacts.json を表示） */
/** 絞り込みのボタンにする言葉。ほかの言葉は検索欄で探せる */
const EFFECT_WORDS = ['攻撃力', 'HP', '防御力', '元素熟知', '元素チャージ効率', '会心率', '治療', 'シールド', '耐性', '反応', '通常攻撃', '重撃', '落下攻撃', '元素スキル', '元素爆発'];

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const data = await fetchJSON('data/artifacts.json');
    const artifacts = data.artifacts.map(a => {
      const effects = a.effects.map(e => e.text.replace(/<[^>]+>/g, '')).join('\n');
      return {
        ...a,
        searchText: [a.name, effects, ...a.domains.flatMap(d => [d.place, d.region])].join('\n'),
        words:      EFFECT_WORDS.filter(word => effects.includes(word)),
        regions:    a.domains.map(d => d.region),
      };
    });
    initItemList({
      items: artifacts,
      noun: '聖遺物',
      searchLabel: '名前・効果・秘境で検索',
      filters: [
        { key: 'rarity',  label: '最高レアリティ', options: rarityOptions(artifacts) },
        { key: 'words',   label: '効果に出てくる言葉', options: EFFECT_WORDS.map(w => ({ value: w, label: w })) },
        { key: 'regions', label: '秘境のある国', options: REGIONS.map(r => ({ value: r, label: r })) },
      ],
      toCard: a => ({
        href: `artifact.html?id=${a.id}`,
        image: a.pieces[0].image,
        icon: PIECE_SLOTS[a.pieces[0].slot].icon,
        name: a.name,
        rarity: a.rarity,
        meta: a.effects.map(e => e.count).join('・') + 'セット',
      }),
    });
  } catch (e) {
    console.error('[artifacts.js]', e);
    showItemError(document.getElementById('itemGrid'), '聖遺物データを読み込めませんでした');
  }
});
