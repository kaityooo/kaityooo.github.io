/**
 * panel-stats.js — キャラ画面の能力値を自動で計算するためのデータ（update-damage.js から使う）
 * ============================================================
 * キャラと武器のレベルごとの基礎値と、キャラ画面の数値にいつも出ている効果（攻撃力+20%など）を作る。
 * 武器と聖遺物の常時効果は、説明文から読み取る。条件付きの効果は gear-effects.js の表に書く。
 *
 * 値の名前（stat）:
 *   hp atk def（基礎値に対する%） fhp fatk fdef（実数） em er cr cd heal
 *   el（全元素ダメージ） phys pyro hydro …（その元素のダメージ）
 * ============================================================
 */

/** 「80+」は突破した後。Lv.90 より上はキャラだけ */
const STAGES = ['1', '20', '20+', '40', '40+', '50', '50+', '60', '60+', '70', '70+', '80', '80+', '90', '95', '100'];

const PROPS = {
  HP_PERCENT: 'hp', ATTACK_PERCENT: 'atk', DEFENSE_PERCENT: 'def', ELEMENT_MASTERY: 'em', CHARGE_EFFICIENCY: 'er',
  CRITICAL: 'cr', CRITICAL_HURT: 'cd', HEAL_ADD: 'heal', PHYSICAL_ADD_HURT: 'phys', FIRE_ADD_HURT: 'pyro', WATER_ADD_HURT: 'hydro',
  WIND_ADD_HURT: 'anemo', ELEC_ADD_HURT: 'electro', GRASS_ADD_HURT: 'dendro', ICE_ADD_HURT: 'cryo', ROCK_ADD_HURT: 'geo',
};
const NAMES = {
  HP: 'hp', HP上限: 'hp', 攻撃力: 'atk', 防御力: 'def', 元素熟知: 'em', 元素チャージ効率: 'er', 会心率: 'cr', 会心ダメージ: 'cd', 与える治療効果: 'heal',
  元素ダメージ: 'el', 全元素ダメージ: 'el', 物理ダメージ: 'phys', 炎元素ダメージ: 'pyro', 水元素ダメージ: 'hydro', 風元素ダメージ: 'anemo',
  雷元素ダメージ: 'electro', 草元素ダメージ: 'dendro', 氷元素ダメージ: 'cryo', 岩元素ダメージ: 'geo',
};

/**
 * 固有天賦と命ノ星座のうち、キャラ画面の数値にいつも出ているもの（手書き）。cons は必要な命ノ星座、asc は必要な突破段階。
 * もとの能力値から決まるもの（ニィロウの第6重など）は character-effects.js に、重ね数を s にして書く
 */
const CHARACTER_PANEL = {
  xingqiu:             [{ to: 'hydro', v: 0.2, asc: 4 }],
  sangonomiyakokomi:   [{ to: 'cr', v: -1 }, { to: 'heal', v: 0.25 }],
  dehya:               [{ to: 'hp', v: 0.2, cons: 1 }],
  traveleranemo:       [{ to: 'er', v: 0.16, cons: 2 }],
  flins:               [{ to: 'atk', v: 0.2, cons: 4 }],
  citlali:             [{ to: 'em', v: 125, cons: 2 }],
};
/** 旅人の、任務で解放される固有天賦「異邦の…」。共鳴したことのある元素の数だけ能力値が上がる。7元素すべてと共鳴した後の値にする */
const TRAVELER_PANEL = [['cr', 0.1], ['def', 0.2], ['er', 0.2], ['em', 60], ['hp', 0.2], ['atk', 0.2], ['cd', 0.2]].map(([to, v]) => ({ to, v, upgrade: true }));
/** 説明文の書き方が違う武器 */
const WEAPON_PANEL = { swordofdescension: [{ to: 'fatk', v: [66], only: ['traveler'] }] };

const round = (v, digits) => Number(v.toFixed(digits));

/** レベルごとの値。{ hp: [Lv.1, Lv.20, 突破後の Lv.20, …] } */
function growth(stats, curves, highest) {
  const phases = stats.promotion;
  const last   = phases.at(-1).maxlevel; // ★1と★2の武器は70
  const stages = STAGES.filter(s => parseInt(s, 10) <= (last < 90 ? last : highest) && s !== `${last}+`);
  const valueAt = (stat, stage) => {
    const level = parseInt(stage, 10);
    const index = phases.findIndex(p => p.maxlevel >= level);
    const phase = phases[index < 0 ? phases.length - 1 : index + (stage.endsWith('+') ? 1 : 0)];
    return (stats.base[stat] || 0) * (stats.curve[stat] ? curves[level][stats.curve[stat]] : 1) + (phase[stat] || 0);
  };
  return { stages, valueAt };
}

/** キャラ { base: { hp, atk, def }, bonus: { to, v } } 。それぞれの値は STAGES の順 */
function characterGrowth(stats, curves) {
  const { stages, valueAt } = growth(stats, curves, 100);
  const list = (stat, digits) => stages.map(s => round(valueAt(stat, s), digits));
  return {
    base:  { hp: list('hp', 2), atk: list('attack', 3), def: list('defense', 3) },
    bonus: { to: propOf(stats.specialized), v: stages.map(s => round(phaseBonus(stats, s), 4)) },
  };
}
/** キャラの突破で上がる能力値は、レベルでは変わらない（会心の基礎値 5%・50% は含めない） */
function phaseBonus(stats, stage) {
  const level = parseInt(stage, 10);
  const index = stats.promotion.findIndex(p => p.maxlevel >= level);
  return stats.promotion[index < 0 ? stats.promotion.length - 1 : index + (stage.endsWith('+') ? 1 : 0)].specialized || 0;
}

/** 武器 { atk: […], sub: { to, v: […] } } */
function weaponGrowth(stats, curves) {
  const { stages, valueAt } = growth(stats, curves, 90);
  const list = (stat, digits) => stages.map(s => round(valueAt(stat, s), digits));
  return {
    atks: list('attack', 2),
    ...(stats.specialized && { sub: { to: propOf(stats.specialized), v: list('specialized', PROPS_FLAT.has(propOf(stats.specialized)) ? 1 : 4) } }),
  };
}
const PROPS_FLAT = new Set(['em']);

function propOf(name) {
  const prop = PROPS[name.replace('FIGHT_PROP_', '')];
  if (!prop) throw new Error(`知らない能力値です: ${name}`);
  return prop;
}

/** 「攻撃力+20%。…」のように、条件なしで上がる能力値を説明文から読み取る */
function readPanel(text) {
  return text.replace(/<[^>]+>|\*/g, '').split(/[。\n]/).flatMap(sentence => {
    const m = sentence.match(/^(?:また、)?(?:装備者の)?([^+、「」：]+)\+([\d.]+)(%?)(?:$|、「)/);
    if (!m || !NAMES[m[1]]) return [];
    const to = NAMES[m[1]];
    // 「HP上限+1000」は実数
    return [{ to: !m[3] && ['hp', 'atk', 'def'].includes(to) ? `f${to}` : to, v: m[3] ? round(Number(m[2]) / 100, 4) : Number(m[2]) }];
  });
}

/** 精錬ランクごとの説明文から [{ to, v: [ランク1, …] }] を作る */
function weaponPanel(id, texts) {
  const ranks = texts.map(readPanel);
  if (new Set(ranks.map(list => list.map(b => b.to).join())).size > 1) throw new Error(`${id}: 精錬ランクで常時効果の種類が違います`);
  return [...(ranks[0] || []).map(({ to }, i) => ({ to, v: ranks.map(list => list[i].v) })), ...(WEAPON_PANEL[id] || [])];
}

module.exports = { STAGES, CHARACTER_PANEL, TRAVELER_PANEL, characterGrowth, weaponGrowth, weaponPanel, readPanel };
