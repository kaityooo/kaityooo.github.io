/* enemies.js — 敵図鑑の一覧ページ（data/enemy-list.json を表示） */
document.addEventListener('DOMContentLoaded', async () => {
  try {
    const [{ enemies }, { materials }] = await Promise.all([
      fetchJSON('data/enemy-list.json'),
      fetchJSON('data/materials.json').catch(() => ({ materials: [] })), // 読めなくても、敵の名前では探せる
    ]);
    const dropNames  = new Map(materials.map(m => [m.id, m.tiers.map(t => t.name).join('\n')]));
    const categories = [...new Set(enemies.map(e => e.category))];
    initItemList({
      items: enemies.map(e => ({ ...e, searchText: [e.name, ...e.drops.map(id => dropNames.get(id) || '')].join('\n') })),
      noun: '敵',
      searchLabel: '敵・落とす素材で検索',
      filters: [
        { key: 'group',    label: '強さ', options: ENEMY_GROUPS.map(g => ({ value: g.value, label: g.name })) },
        { key: 'category', label: '種類', options: categories.map(c => ({ value: c, label: c })) },
      ],
      toCard: e => ({ href: enemyHref(e), image: e.image, icon: '👾', name: e.name, meta: enemyGroup(e.group) }),
    });
  } catch (e) {
    console.error('[enemies.js]', e);
    showItemError(document.getElementById('itemGrid'), '敵のデータを読み込めませんでした');
  }
});
