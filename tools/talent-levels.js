/**
 * talent-levels.js — 天賦レベルの上限（update-characters.js と update-damage.js で使う）
 */

/** @param {object} ja - genshin-db の日本語データ */
module.exports = ja => {
  /**
   * ゲーム内で実際に到達できる天賦レベルの上限。
   * genshin-db には Lv.15 まで入っているが、到達できない倍率は載せない。
   *   基本        … 10
   *   命ノ星座    … 第3重・第5重の対象なら +3
   *   タルタリヤ  … チーム全員の通常攻撃 +1
   *   スカーク    … 水・氷元素だけのチームで、元素スキル +1
   *   ローエン    … 自身の元素スキル +1
   * 天賦レベルを上げる新しい効果が増えると checkLevelBoosts がエラーで止めるので、
   * maxLevel に足したうえで KNOWN_BOOSTS に加える。
   */
  const KNOWN_BOOSTS = new Set(['tartaglia passive3', 'skirk passive3', 'lohen passive3']);
  function checkLevelBoosts() {
    const unknown = [];
    const check = (key, slot, text) => {
      if (/(?:Lv\.?|レベル)[+＋]\d/.test(text || '') && !KNOWN_BOOSTS.has(`${key} ${slot}`)) unknown.push(`${key} ${slot}`);
    };
    Object.entries(ja.talents).forEach(([key, t]) =>
      Object.entries(t).forEach(([slot, v]) => check(key, slot, v?.description)));
    Object.entries(ja.constellations).forEach(([key, c]) =>
      ['c1', 'c2', 'c4', 'c6'].forEach(slot => check(key, slot, c[slot].description)));
    if (unknown.length) throw new Error(`天賦レベルを上げる未対応の効果があります: ${unknown.join(', ')}`);
  }

  const plain = s => s.replace(/[*·・]/g, ''); // 強調記号と中黒の表記ゆれをそろえる
  function boostedSlots(key) {
    const slots = ['c3', 'c5'].flatMap(c => {
      const [target, rest] = plain(ja.constellations[key][c].description).split('スキルLv.+3');
      return rest === undefined ? []
        : ['combat1', 'combat2', 'combat3'].filter(slot => target.includes(plain(ja.talents[key][slot].name)));
    });
    // アーロイだけは命ノ星座に効果がない
    if (key !== 'aloy' && new Set(slots).size !== 2) throw new Error(`${key}: 命ノ星座で上がる天賦を特定できません`);
    return slots;
  }

  function maxLevel(key, slot, element) {
    let max = 10 + (boostedSlots(key).includes(slot) ? 3 : 0);
    if (slot === 'combat1') max += 1;
    if (slot === 'combat2' && ['hydro', 'cryo'].includes(element)) max += 1;
    if (slot === 'combat2' && key === 'lohen') max += 1;
    return max;
  }

  return { checkLevelBoosts, maxLevel };
};
