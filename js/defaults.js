/**
 * defaults.js — 最初に使う値（設定ページで決めるもの）
 * ============================================================
 * Defaults       … ダメージ計算の初期値。まだ入力していないキャラに使う。名前は入力（js/damage.js の defaults）と同じ
 * TalentDefaults … キャラのページを開いたときの天賦レベル。名前は天賦の type と同じ。上限が低いキャラでは、その上限にする
 * 保存先は localStorage の gw_defaults と gw_talent_start。変えたものだけを持つ。
 * ============================================================
 */
function createDefaults(KEY, INITIAL) {
  function saved() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  }
  const get = () => ({ ...INITIAL, ...saved() });
  /** @returns {boolean} 保存できたか */
  function set(values) {
    try { localStorage.setItem(KEY, JSON.stringify(values)); return true; } catch { return false; }
  }
  return { INITIAL, saved, get, set };
}

const TalentDefaults = createDefaults('gw_talent_start', { normal: 10, skill: 10, burst: 10 });

const Defaults = (() => {
  const store = createDefaults('gw_defaults', {
    charStage: '90', constellation: 0, normalLevel: 10, skillLevel: 10, burstLevel: 10,
    weaponStage: '90', rank: 1,
    effectStart: true, // 条件付きの効果を、最初から満たした状態にするか
    enemyLevel: 100, resistance: 10,
  });
  /** 最初に使う敵の設定 */
  const enemy = ({ enemyLevel, resistance } = store.get()) => ({ enemyLevel, resistance, enemy: resistance === store.INITIAL.resistance ? '' : 'custom' });
  return { ...store, enemy };
})();
