/**
 * damage-core.js — ダメージの計算式（画面には触らない。js/damage.js から使う）
 * ============================================================
 * 式と係数の出典:
 *   https://wikiwiki.jp/genshinwiki/ダメージ計算式
 *   レベルごとの反応の係数は、ゲーム内データの ElementCoeffExcelConfigData
 * 割合はすべて小数で扱う（46.6% → 0.466）。
 * ============================================================
 */
const DamageCore = (() => {
  /** 激化と、過負荷などの反応に使う、キャラのレベルごとの係数（Lv.1〜100） */
  const LEVEL_FACTOR = [
    17.1656, 18.535, 19.9049, 21.2749, 22.6454, 24.6496, 26.6406, 28.8686, 31.3677, 34.1433,
    37.201, 40.66, 44.4467, 48.5635, 53.7485, 59.0819, 64.42, 69.7245, 75.1231, 80.5848,
    86.112, 91.7037, 97.2446, 102.813, 108.41, 113.202, 118.103, 122.979, 129.727, 136.293,
    142.671, 149.029, 155.417, 161.826, 169.106, 176.518, 184.073, 191.709, 199.557, 207.382,
    215.399, 224.166, 233.502, 243.351, 256.063, 268.543, 281.526, 295.014, 309.067, 323.602,
    336.757, 350.53, 364.483, 378.619, 398.6, 416.398, 434.387, 452.951, 472.606, 492.885,
    513.568, 539.103, 565.511, 592.539, 624.443, 651.47, 679.497, 707.794, 736.672, 765.64,
    794.773, 824.677, 851.158, 877.742, 914.229, 946.747, 979.411, 1011.22, 1044.79, 1077.44,
    1110.0, 1142.98, 1176.37, 1210.18, 1253.84, 1288.95, 1325.48, 1363.46, 1405.1, 1446.85,
    1462.79, 1475.7, 1497.96, 1516.94, 1561.47, 1593.51, 1621.03, 1643.87, 1662.14, 1674.81,
  ];
  const levelFactor = level => LEVEL_FACTOR[Math.min(100, Math.max(1, Math.round(level))) - 1];

  /** 攻撃に乗せる反応。amplify は掛け算、additive は足し算で、反応を起こす側の元素ごとに係数が違う */
  const REACTIONS = {
    vaporize:  { name: '蒸発',   amplify:  { pyro: 1.5, hydro: 2 } },
    melt:      { name: '溶解',   amplify:  { pyro: 2, cryo: 1.5 } },
    aggravate: { name: '超激化', additive: { electro: 1.15 } },
    spread:    { name: '草激化', additive: { dendro: 1.25 } },
  };

  /** 単独でダメージが出る反応。id は gear.json で使う名前、element は与えるダメージの元素、by は反応を起こせる元素 */
  const TRANSFORMATIVE = [
    { id: 'overloaded', name: '過負荷',   factor: 2.75, element: 'pyro',      by: ['pyro', 'electro'] },
    { id: 'electrocharged', name: '感電',     factor: 2,    element: 'electro',   by: ['hydro', 'electro'] },
    { id: 'superconduct', name: '超電導',   factor: 1.5,  element: 'cryo',      by: ['cryo', 'electro'] },
    { id: 'swirl', name: '拡散',     factor: 0.6,  element: 'converted', by: ['anemo'] },
    { id: 'bloom', name: '開花',     factor: 2,    element: 'dendro',    by: ['hydro', 'dendro'] },
    { id: 'hyperbloom', name: '超開花',   factor: 3,    element: 'dendro',    by: ['electro'] },
    { id: 'burgeon', name: '烈開花',   factor: 3,    element: 'dendro',    by: ['pyro'] },
    { id: 'burning', name: '燃焼（1回）', factor: 0.25, element: 'pyro',   by: ['pyro', 'dendro'] },
    { id: 'shattered', name: '氷砕き',   factor: 3,    element: 'physical',  by: ['geo'] },
  ];

  const defenseFactor = ({ level, enemyLevel, defDown = 0, defIgnore = 0 }) => {
    const own = level + 100;
    return own / (own + (enemyLevel + 100) * (1 - Math.min(1, defDown)) * (1 - Math.min(1, defIgnore)));
  };

  const resistanceFactor = res => {
    if (res < 0) return 1 - res / 2;
    return res < 0.75 ? 1 - res : 1 / (1 + 4 * res);
  };

  /**
   * 攻撃1ヒットのダメージ
   * @param {object} hit   - { terms: [[能力値の名前, 倍率]], element, bonus: ダメージバフの合計, multiplier: 「本来の○%」の倍率 }
   * @param {object} stats - { hp, atk, def, em, critRate, critDamage, level }
   * @param {object} env   - { enemyLevel, resistance, defDown, defIgnore, flat: 固定値, reaction, reactionBonus }
   * @returns {{ normal, crit, average }}
   */
  function hitDamage(hit, stats, env) {
    const { em, level } = stats;
    const reaction = REACTIONS[env.reaction];
    const amplify  = reaction?.amplify?.[hit.element];
    const additive = reaction?.additive?.[hit.element];
    const reactionBonus = env.reactionBonus || 0;

    let base = hit.terms.reduce((sum, [stat, rate]) => sum + stats[stat] * rate, 0)
      * (hit.multiplier || 1) // 「本来の150%のダメージを与える」など。固定値や激化の分には掛からない
      + (env.flat || 0);
    if (additive) base += additive * levelFactor(level) * (1 + 5 * em / (em + 1200) + reactionBonus);

    const normal = base * (1 + hit.bonus)
      * (amplify ? amplify * (1 + 2.78 * em / (em + 1400) + reactionBonus) : 1)
      * defenseFactor({ level, ...env })
      * resistanceFactor(env.resistance);
    const critRate = Math.min(1, Math.max(0, stats.critRate));
    return {
      normal,
      crit:    normal * (1 + stats.critDamage),
      average: normal * (1 + critRate * stats.critDamage),
    };
  }

  /** 過負荷などのダメージ。会心と防御力の影響は受けない */
  function reactionDamage({ factor }, { em, level }, { resistance, reactionBonus = 0, flat = 0 }) {
    return (factor * levelFactor(level) * (1 + 16 * em / (em + 2000) + reactionBonus) + flat) * resistanceFactor(resistance);
  }

  return { REACTIONS, TRANSFORMATIVE, hitDamage, reactionDamage, defenseFactor, resistanceFactor, levelFactor };
})();

if (typeof module !== 'undefined') module.exports = DamageCore; // Node.js で計算を確かめるとき用
