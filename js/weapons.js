/* weapons.js — 武器一覧ページ（data/weapons.json を表示） */
document.addEventListener('DOMContentLoaded', async () => {
  try {
    const { weapons } = await fetchJSON('data/weapons.json');
    const subStats = [...new Set(weapons.map(w => w.subStat).filter(Boolean))];

    initItemList({
      items: weapons,
      noun: '武器',
      filters: [
        { key: 'type',    label: '武器種',     options: WEAPON_TYPES.map(t => ({ value: t.value, label: `${t.icon} ${t.name}` })) },
        { key: 'rarity',  label: 'レアリティ', options: rarityOptions(weapons) },
        { key: 'subStat', label: 'サブステータス', options: subStats.map(s => ({ value: s, label: s })) },
      ],
      toCard: w => ({
        href: `weapon.html?id=${w.id}`,
        image: w.image,
        icon: weaponType(w.type).icon,
        badge: w.image ? weaponType(w.type).icon : '',
        name: w.name,
        rarity: w.rarity,
        meta: weaponType(w.type).name,
      }),
    });
  } catch (e) {
    console.error('[weapons.js]', e);
    showItemError(document.getElementById('itemGrid'), '武器データを読み込めませんでした');
  }
});
