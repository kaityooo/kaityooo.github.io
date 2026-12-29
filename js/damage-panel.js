/**
 * damage-panel.js — キャラ画面の能力値を、レベルと装備から自動で計算する（js/damage.js より先に読み込む）
 * ============================================================
 * 基礎値と常時効果のデータは data/gear.json と data/damage/{id}.json（tools/panel-stats.js で生成）。
 * 聖遺物は、★5のLv.20が5つそろっているものとし、メインステータスの種類とサブステータスの合計を選んでもらう。
 * 計算した結果は、手で入力する欄と同じ単位（割合は 46.6 のような%の数）で返す。
 * ============================================================
 */
const DamagePanel = (() => {
  const ELEMENT_KEYS = ['pyro', 'hydro', 'anemo', 'electro', 'dendro', 'cryo', 'geo'];
  /** メインステータスの値（★5、Lv.20） */
  const MAIN_VALUES = {
    fhp: 4780, fatk: 311, hp: 0.466, atk: 0.466, def: 0.583, em: 186.5, er: 0.518, cr: 0.311, cd: 0.622, heal: 0.359, phys: 0.583,
    ...Object.fromEntries(ELEMENT_KEYS.map(e => [e, 0.466])),
  };
  const MAIN_NAMES = {
    hp: 'HP', atk: '攻撃力', def: '防御力', em: '元素熟知', er: '元素チャージ効率', cr: '会心率', cd: '会心ダメージ', heal: '与える治療効果', phys: '物理ダメージ',
    pyro: '炎元素ダメージ', hydro: '水元素ダメージ', anemo: '風元素ダメージ', electro: '雷元素ダメージ', dendro: '草元素ダメージ', cryo: '氷元素ダメージ', geo: '岩元素ダメージ',
  };
  const PIECES = [
    { key: 'sands',   label: '時の砂', mains: ['hp', 'atk', 'def', 'em', 'er'] },
    { key: 'goblet',  label: '空の杯', mains: ['hp', 'atk', 'def', 'em', 'phys', ...ELEMENT_KEYS] },
    { key: 'circlet', label: '理の冠', mains: ['hp', 'atk', 'def', 'em', 'cr', 'cd', 'heal'] },
  ];
  /** サブステータスの入力欄。to は足す能力値 */
  const SUBS = [
    { key: 'subCr',   to: 'cr',   label: '会心率', percent: true },
    { key: 'subCd',   to: 'cd',   label: '会心ダメージ', percent: true },
    { key: 'subAtkP', to: 'atk',  label: '攻撃力（%）', percent: true },
    { key: 'subAtk',  to: 'fatk', label: '攻撃力（実数）' },
    { key: 'subHpP',  to: 'hp',   label: 'HP（%）', percent: true },
    { key: 'subHp',   to: 'fhp',  label: 'HP（実数）' },
    { key: 'subDefP', to: 'def',  label: '防御力（%）', percent: true },
    { key: 'subDef',  to: 'fdef', label: '防御力（実数）' },
    { key: 'subEm',   to: 'em',   label: '元素熟知' },
    { key: 'subEr',   to: 'er',   label: '元素チャージ効率', percent: true },
  ];

  const mainName = key => MAIN_NAMES[key] + (['hp', 'atk', 'def'].includes(key) ? '%' : '');

  /** 最初に選んでおくメインステータス。攻撃の倍率が一番多く参照する能力値に合わせる */
  function defaults({ hits }, element) {
    const count = { atk: 0, hp: 0, def: 0, em: 0 };
    hits.forEach(h => h.terms.forEach(([stat]) => { count[stat] += 1; }));
    const [main] = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    return { sands: main, goblet: element, circlet: 'cr' };
  }

  const stageIndex = (stages, stage, values) => Math.min(values.length - 1, Math.max(0, stages.indexOf(stage)));

  /**
   * @param {object} owner - { char, data, input } キャラと、そのダメージ計算用データ、入力内容
   * @param {object} gear  - { stages, weapon, sets: [2つ以上そろっているセット] }
   * @param {object[]} talents - 使っている固有天賦と命ノ星座の効果。キャラ画面の数値に入る変換（inScreen）だけを使う
   * @returns {object} { level, hp, atk, …（入力欄と同じ単位）, base: 基礎値, parts: 能力値ごとの基礎値以外の分 }
   */
  function calculate({ char, data, input }, { stages, weapon, sets }, talents) {
    const index  = stageIndex(stages, input.charStage, data.base.hp);
    const rank   = Number(input.rank);
    const base   = {
      hp: data.base.hp[index], def: data.base.def[index],
      atk: data.base.atk[index] + (weapon ? weapon.atks[stageIndex(stages, input.weaponStage, weapon.atks)] : 0),
    };
    const sum = { cr: 0.05, cd: 0.5, er: 1 };
    const add = (to, value) => { sum[to] = (sum[to] || 0) + value; };

    add(data.bonus.to, data.bonus.v[index]);
    // 基礎元素熟知（ラウマなど）は、突破とは別に最初から持っている
    if (char.stats.specialStat === '元素熟知') add('em', parseFloat(char.stats.specialValue));
    (data.panel || []).filter(p => (p.cons || 0) <= input.constellation).forEach(p => add(p.to, p.v));
    if (weapon) {
      if (weapon.sub) add(weapon.sub.to, weapon.sub.v[stageIndex(stages, input.weaponStage, weapon.sub.v)]);
      (weapon.panel || []).filter(p => !p.only || p.only.some(x => char.id.startsWith(x)))
        .forEach(p => add(p.to, p.v[Math.min(rank, p.v.length) - 1]));
    }
    sets.forEach(s => (s.panel || []).forEach(p => add(p.to, p.v)));
    if (input.pieces) {
      ['fhp', 'fatk', ...PIECES.map(p => input[p.key])].filter(Boolean).forEach(key => add(key, MAIN_VALUES[key]));
      SUBS.forEach(({ key, to, percent }) => add(to, (Number(input[key]) || 0) / (percent ? 100 : 1)));
    }

    const total = stat => base[stat] * (1 + (sum[stat] || 0)) + (sum[`f${stat}`] || 0);
    // 「HP上限の0.8%分、攻撃力アップ」のような変換。武器の分を足した後の数値から、天賦の分を計算する
    const current = () => ({ hp: total('hp'), atk: total('atk'), def: total('def'), em: sum.em || 0, er: sum.er, critRate: sum.cr, critDamage: sum.cd, batk: base.atk });
    const convert = (effects, pick) => {
      const now = current();
      effects.filter(e => e.inScreen).forEach(e => e.buffs.forEach(b => add(b.to,
        DamageGear.amountOf({ ...b, value: pick(b.v), max: b.max && pick(b.max) }, now))));
    };
    convert(weapon?.effects || [], values => values[Math.min(rank, values.length) - 1]);
    convert(talents, values => values[0]);

    const elemental = key => 100 * ((sum.el || 0) + (sum[key] || 0));
    const { em = 0, er, cr, cd, phys = 0 } = sum;
    return {
      level: parseInt(stages[index], 10), base,
      hp: total('hp'), atk: total('atk'), def: total('def'), em, er: er * 100, critRate: cr * 100, critDamage: cd * 100,
      bonus: elemental(char.element), convertedBonus: elemental(input.converted), physicalBonus: phys * 100,
    };
  }

  return { PIECES, SUBS, mainName, defaults, calculate };
})();

if (typeof module !== 'undefined') module.exports = DamagePanel; // Node.js で計算を確かめるとき用
