/**
 * damage-core.js — ダメージの計算式（画面には触らない。js/damage-calc.js から使う）
 * ============================================================
 * 式と係数の出典:
 *   https://wikiwiki.jp/genshinwiki/ダメージ計算式
 *   月反応 https://gamewith.jp/genshin/article/show/575017 、星反応 https://gamewith.jp/genshin/article/show/575018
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

  /**
   * 月反応と星反応。direct は天賦の倍率で与えるときの係数、rows は反応そのもののダメージ（1人分。何人かで起こしたときの合計は sharedDamage）、
   * by は反応を起こせる元素、element は天賦で与えるダメージの元素（無ければキャラの元素）、replaces はこの反応に置き換わる反応
   */
  const SPECIAL = {
    lc:  { name: '月感電', group: 'lunar', element: 'electro', direct: 3, by: ['hydro', 'electro'], replaces: 'electrocharged',
      rows: [{ name: '月感電', factor: 1.8, element: 'electro' }] },
    lb:  { name: '月開花', group: 'lunar', element: 'dendro', direct: 1, by: ['hydro', 'dendro'], rows: [] },
    lcr: { name: '月結晶', group: 'lunar', element: 'geo', direct: 1.6, by: ['hydro', 'geo'],
      rows: [{ name: '月結晶（月籠1つ）', factor: 0.96, element: 'geo' }] },
    sc:  { name: '星電導', group: 'stellar', direct: 1, by: ['cryo', 'electro'], replaces: 'superconduct', rows: [] }, // 係数は polestar で変わる
    ss:  { name: '星拡散', group: 'stellar', direct: 1, by: ['anemo', 'cryo'], rows: [
      { name: '星拡散', factor: 0.45, element: 'anemo', by: 'anemo' },
      { name: '星の嵐の爆発 Lv.1', factor: 1.2, element: 'cryo' },
      { name: '星の嵐の爆発 Lv.2', factor: 1.8, element: 'cryo' },
    ] },
  };

  /** 極星フィールドの効果。count は、氷元素と雷元素の攻撃が当たった回数（0〜12） */
  const polestar = count => ({ factor: count ? 1.4 + 0.05 * count : 1, bonus: count ? 0.28 + 0.01 * count : 0.2, physical: 0.4 });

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
   * @param {object} hit   - { terms: [[能力値の名前, 倍率]], element, bonus: ダメージバフの合計, multiplier: 「本来の○%」の倍率, final: 固定値なども足した後の、ダメージ全体の倍率 }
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

    const normal = base * (hit.final || 1) * (1 + hit.bonus)
      * (amplify ? amplify * (1 + 2.78 * em / (em + 1400) + reactionBonus) : 1)
      * defenseFactor({ level, ...env })
      * resistanceFactor(env.resistance);
    return withCrit(normal, stats.critRate, stats.critDamage);
  }

  const withCrit = (normal, critRate, critDamage) => ({
    normal,
    crit:    normal * (1 + critDamage),
    average: normal * (1 + Math.min(1, Math.max(0, critRate)) * critDamage),
  });

  /**
   * 過負荷などのダメージ。防御力とキャラの会心の影響は受けない。
   * ラウマなどの効果で会心が発生するときは、会心ダメージが100%に決まっている
   * @param {number} [env.critRate] - その効果の会心率（合計）
   * @returns {object} { normal, crit, average, rate: 会心率 }
   */
  function reactionDamage({ factor }, { em, level }, { resistance, reactionBonus = 0, flat = 0, critRate = 0 }) {
    const normal = (factor * levelFactor(level) * (1 + 16 * em / (em + 2000) + reactionBonus) + flat) * resistanceFactor(resistance);
    return { ...withCrit(normal, critRate, critRate > 0 ? 1 : 0), rate: Math.min(1, critRate) };
  }

  /**
   * 月反応と星反応のダメージ。会心は発生し、防御力とダメージバフの影響は受けない
   * @param {number} base  - 天賦なら「能力値×倍率」の合計、反応なら levelFactor
   * @param {object} buff  - { multiplier: 「本来の○%」, baseBonus: 基礎ダメージのアップ, bonus: 反応ダメージのバフ, flat: 固定値, up: ダメージの向上, final: 固定値なども足した後の、ダメージ全体の倍率 }
   */
  function specialDamage(base, factor, { em, critRate, critDamage }, { multiplier = 1, baseBonus = 0, bonus = 0, flat = 0, up = 0, final = 1 }, resistance) {
    const normal = (base * factor * multiplier * (1 + baseBonus) * (1 + 6 * em / (em + 2000) + bonus) + flat) * final * (1 + up) * resistanceFactor(resistance);
    return withCrit(normal, critRate, critDamage);
  }

  /** 何人かで起こした月反応と星反応で、ダメージの大きい順に足す割合 */
  const SHARES = [1, 1 / 2, 1 / 12, 1 / 12];
  /**
   * 何人かで起こした月反応と星反応のダメージ。1人分ずつを、大きい順に SHARES の割合で足す。会心は、1人ずつ別に発生する
   * @param {object[]} parts - 1人分のダメージ { normal, crit, rate: 会心率 }
   */
  function sharedDamage(parts) {
    const sum = values => values.sort((a, b) => b - a).reduce((all, v, i) => all + v * SHARES[i], 0);
    let average = 0;
    for (let bits = 0; bits < 2 ** parts.length; bits++) { // だれが会心になるかの、すべての場合
      const isCrit = i => Boolean(bits & (1 << i));
      const chance = parts.reduce((all, { rate }, i) => all * (isCrit(i) ? rate : 1 - rate), 1);
      if (chance) average += chance * sum(parts.map((p, i) => (isCrit(i) ? p.crit : p.normal)));
    }
    return { normal: sum(parts.map(p => p.normal)), crit: sum(parts.map(p => p.crit)), average };
  }

  return { REACTIONS, TRANSFORMATIVE, SPECIAL, SHARES, polestar, hitDamage, reactionDamage, specialDamage, sharedDamage, defenseFactor, resistanceFactor, levelFactor };
})();

if (typeof module !== 'undefined') module.exports = DamageCore; // Node.js で計算を確かめるとき用
