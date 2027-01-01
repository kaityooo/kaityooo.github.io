/**
 * character-picker.js — キャラをアイコンから選ぶ一覧（比較と育成計画のページで使う）
 * ============================================================
 * 先に items-common.js、list-common.js、icon-list.js、favorites.js を読み込んでおく。
 * ============================================================
 */
const CharacterPicker = (() => {
  const ELEMENTS = [['pyro', '炎'], ['hydro', '水'], ['anemo', '風'], ['electro', '雷'], ['dendro', '草'], ['cryo', '氷'], ['geo', '岩']];

  /** @param {object[]} characters - data/characters.json の中身。@returns IconList.create と同じ */
  function create(box, characters, onPick) {
    const favorites = new Set(Favorites.list());
    return IconList.create(box, {
      items: characters.map(c => ({
        id: c.id, name: c.name, image: c.image.replace('images/', 'images/small/'), attrs: `data-element="${c.element}"`,
        tags: { element: c.element, weapon: c.weapon, rarity: c.rarity, favorite: favorites.has(c.id) },
      })),
      filters: [
        { type: 'element', label: '元素', options: ELEMENTS.map(([value, name]) => ({ value, name, icon: `<img src="images/elements/${value}.webp" alt="">` })) },
        { type: 'weapon',  label: '武器', options: WEAPON_TYPES.map(t => ({ value: t.value, name: t.name, icon: t.icon })) },
        { type: 'rarity',  label: 'レアリティ', options: [{ value: '5', name: '★5' }, { value: '4', name: '★4' }] },
        ...(favorites.size ? [{ type: 'favorite', label: 'お気に入り', options: [{ value: 'true', name: 'お気に入り' }] }] : []),
      ],
      icon: '？', isOpen: false, onPick,
    });
  }
  return { create };
})();
