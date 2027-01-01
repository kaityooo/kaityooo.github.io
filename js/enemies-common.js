/* enemies-common.js — 敵図鑑（一覧・詳細）と、育成素材の詳細ページの共通処理 */

const ENEMY_GROUPS = [
  { value: 'weekly', name: '週ボス' },
  { value: 'boss',   name: 'フィールドボス' },
  { value: 'elite',  name: '精鋭' },
  { value: 'common', name: '普通の敵' },
];
const enemyGroup = value => ENEMY_GROUPS.find(g => g.value === value)?.name || value;
const enemyHref  = e => `enemy.html?id=${e.id}`;
