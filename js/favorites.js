/* favorites.js — お気に入りのキャラ。この端末のブラウザ（localStorage の gw_favorites）に、キャラのIDの配列で保存する */
const Favorites = (() => {
  const KEY = 'gw_favorites';
  function list() {
    try { const saved = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(saved) ? saved : []; } catch { return []; }
  }
  const has = id => list().includes(id);
  /** お気に入りに入れる、外す。@returns {boolean} 切り替えた後に入っているか（保存できなければ元のまま） */
  function toggle(id) {
    const now  = list();
    const next = now.includes(id) ? now.filter(x => x !== id) : [...now, id];
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { return now.includes(id); }
    return next.includes(id);
  }
  const icon = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  return { list, has, toggle, icon };
})();
