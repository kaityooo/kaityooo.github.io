/**
 * defaults.js — ダメージ計算の初期値（設定ページで決めるもの）
 * ============================================================
 * まだ入力していないキャラの、最初の値に使う。名前はダメージ計算の入力（js/damage.js の defaults）と同じ。
 * 保存先は localStorage の gw_defaults。変えたものだけを持つ。
 * ============================================================
 */
const Defaults = (() => {
  const KEY     = 'gw_defaults';
  const INITIAL = {
    charStage: '90', constellation: 0, normalLevel: 10, skillLevel: 10, burstLevel: 10,
    weaponStage: '90', rank: 1,
    effectStart: true, // 条件付きの効果を、最初から満たした状態にするか
    enemyLevel: 100, resistance: 10,
  };

  function saved() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  }
  const get = () => ({ ...INITIAL, ...saved() });
  /** 最初に使う敵の設定 */
  const enemy = ({ enemyLevel, resistance } = get()) => ({ enemyLevel, resistance, enemy: resistance === INITIAL.resistance ? '' : 'custom' });
  /** @returns {boolean} 保存できたか */
  function set(values) {
    try { localStorage.setItem(KEY, JSON.stringify(values)); return true; } catch { return false; }
  }

  return { INITIAL, saved, get, enemy, set };
})();
