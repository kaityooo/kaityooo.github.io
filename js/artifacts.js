/* artifacts.js — 聖遺物一覧ページ（data/artifacts.json を表示） */
document.addEventListener('DOMContentLoaded', async () => {
  try {
    const { artifacts } = await fetchJSON('data/artifacts.json');
    initItemList({
      items: artifacts,
      noun: '聖遺物',
      filters: [{ key: 'rarity', label: '最高レアリティ', options: rarityOptions(artifacts) }],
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
