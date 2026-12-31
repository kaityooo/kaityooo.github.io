/**
 * damage-panel.js — キャラ画面の能力値を、レベルと装備から自動で計算する（js/damage-calc.js より先に読み込む）
 * ============================================================
 * 基礎値と常時効果のデータは data/gear.json と data/damage/{id}.json（tools/panel-stats.js で生成）。
 * 聖遺物は、登録したもの（js/artifact-store.js）を装備するか、仮の聖遺物（下の standard）を使うか、
 * ★5のLv.20が5つそろっているものとして、メインステータスの種類とサブステータスの合計を選んでもらう。
 * 計算した結果は、手で入力する欄と同じ単位（割合は 46.6 のような%の数）で返す。
 * ============================================================
 */
const DamagePanel = (() => {
  const ELEMENT_KEYS = ['pyro', 'hydro', 'anemo', 'electro', 'dendro', 'cryo', 'geo'];
  /** メインステータスの値。レアリティごとに [Lv.0, 最大レベル]。間はほぼ一定の幅で上がる（差は画面の表示の誤差くらい） */
  const MAIN_RANGES = {
    5: { fhp: [717, 4780], fatk: [47, 311], hp: [0.07, 0.466], def: [0.087, 0.583], em: [28, 186.5], er: [0.078, 0.518], cr: [0.047, 0.311], cd: [0.093, 0.622], heal: [0.054, 0.359] },
    4: { fhp: [645, 3571], fatk: [42, 232], hp: [0.063, 0.348], def: [0.079, 0.435], em: [25.2, 139.3], er: [0.07, 0.387], cr: [0.042, 0.232], cd: [0.084, 0.464], heal: [0.048, 0.268] },
    3: { fhp: [430, 1893], fatk: [28, 123], hp: [0.052, 0.231], def: [0.066, 0.288], em: [21, 92.3], er: [0.058, 0.256], cr: [0.035, 0.154], cd: [0.07, 0.308], heal: [0.04, 0.178] },
  };
  const MAX_LEVEL = { 3: 12, 4: 16, 5: 20 };
  /** 攻撃力%と元素ダメージは HP%、物理ダメージは防御力%と同じ値 */
  const SAME_AS   = { atk: 'hp', phys: 'def', ...Object.fromEntries(ELEMENT_KEYS.map(e => [e, 'hp'])) };
  function mainValue({ rarity, level, main }) {
    const [from, to] = MAIN_RANGES[rarity][SAME_AS[main] || main];
    return from + (to - from) * level / MAX_LEVEL[rarity];
  }
  const FLAT_STATS = new Set(['fhp', 'fatk', 'fdef', 'em']);

  const MAIN_NAMES = {
    fhp: 'HP', fatk: '攻撃力', fdef: '防御力', hp: 'HP', atk: '攻撃力', def: '防御力', em: '元素熟知', er: '元素チャージ効率', cr: '会心率', cd: '会心ダメージ', heal: '与える治療効果', phys: '物理ダメージ',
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

  /**
   * 仮の聖遺物。KQM Standards（https://compendium.keqingmains.com/）と同じ決まり:
   * サブステータスは、10種類に2回ずつ（固定）と、好きな所に20回（振り分け）。1回の量は、伸び方4段階の平均。
   * 振り分けの上限は、メインステータスが違う部位1つにつき2回。★4の部位は量が0.8倍で、振り分けが2回ずつ減る。
   */
  const ROLLS = { cr: 3.31, cd: 6.62, atk: 4.96, fatk: 16.54, hp: 4.96, fhp: 253.94, def: 6.2, fdef: 19.68, em: 19.82, er: 5.51 };
  const FIXED = 2, LIQUID = 20, ROLL_CAP = 2;
  const SLOT_ORDER = ['flower', 'plume', 'sands', 'circlet', 'goblet']; // ★4のセットは、この順に★4にする
  const mainOf = (input, slot) => ({ flower: 'fhp', plume: 'fatk' }[slot] || input[slot]);
  const standardMains = input => SLOT_ORDER.map(slot => mainOf(input, slot));
  /** 振り分けた回数を、上限と合計に収める */
  function rollsOf(input, fourStars) {
    const mains = standardMains(input);
    let left = LIQUID - 2 * fourStars;
    return Object.fromEntries(Object.keys(ROLLS).map(stat => {
      const n = Math.max(0, Math.min(left, ROLL_CAP * mains.filter(m => m !== stat).length, input.rolls?.[stat] || 0));
      left -= n;
      return [stat, n];
    }));
  }
  /** 仮の聖遺物5つを、登録した聖遺物と同じ形で作る。サブステータスは、合計を1つ目にまとめる */
  function standard(input, fourStars) {
    const rolls = rollsOf(input, fourStars);
    const scale = 1 - 0.2 * fourStars / SLOT_ORDER.length;
    const subs  = Object.entries(ROLLS).map(([stat, value]) => [stat, value * scale * (FIXED + rolls[stat])]);
    return SLOT_ORDER.map((slot, i) => {
      const rarity = i < fourStars ? 4 : 5;
      return { slot, rarity, level: MAX_LEVEL[rarity], main: mainOf(input, slot), subs: i ? [] : subs };
    }).filter((a, i) => a.main || !i);
  }

  /** サブステータスの付きやすさ（ゲーム内データの重み）と、★ごとの1回の量の割合。実数は、★3だけ割合が違う */
  const SUB_WEIGHTS = { fhp: 6, fatk: 6, fdef: 6, hp: 4, atk: 4, def: 4, em: 4, er: 4, cr: 3, cd: 3 };
  const rollOf = (stat, rarity) => ROLLS[stat] * (rarity === 3 && ['fhp', 'fatk', 'fdef'].includes(stat) ? 0.48 : { 5: 1, 4: 0.8, 3: 0.6 }[rarity]);
  /**
   * 強化途中の聖遺物を、最大まで強化したときの見込み（平均）にする。Lv.4ごとに1回、サブステータスが4つになるまでは新しく付き、
   * その後は4つのどれかが同じ確率で伸びる。まだ付いていないものは、付きやすさで重みを付けた平均にするので、サブステータスは4つより多くなる
   */
  function grown(a) {
    const level = MAX_LEVEL[a.rarity];
    if (a.level >= level) return a;
    const subs  = a.subs.map(([stat, value]) => [stat, value]);
    const rolls = Math.floor(level / 4) - Math.floor(a.level / 4);
    const next  = nextSub(a);
    if (next && rolls) subs.push([...next]);
    const fresh = Math.min(4 - subs.length, rolls - (subs.length - a.subs.length));
    const each  = (rolls - (subs.length - a.subs.length) - fresh) / 4;
    subs.forEach(sub => { sub[1] += each * rollOf(sub[0], a.rarity); });
    if (fresh > 0) {
      const open  = Object.keys(SUB_WEIGHTS).filter(stat => stat !== a.main && !subs.some(s => s[0] === stat));
      const total = open.reduce((sum, stat) => sum + SUB_WEIGHTS[stat], 0);
      open.forEach(stat => subs.push([stat, fresh * SUB_WEIGHTS[stat] / total * (1 + each) * rollOf(stat, a.rarity)]));
    }
    return { ...a, level, subs };
  }
  /** Lv.4で付くと分かっている4つ目のサブステータス（読み込んだファイルに入っているときだけ） */
  const nextSub = ({ next, level, subs }) => (next && level < 4 && subs.length < 4 && !subs.some(s => s[0] === next[0]) ? next : null);

  const mainName = key => MAIN_NAMES[key] + (['hp', 'atk', 'def'].includes(key) ? '%' : '');

  /** 最初に選んでおくメインステータス。攻撃の倍率が一番多く参照する能力値に合わせる */
  function defaults({ hits }, element) {
    const count = { atk: 0, hp: 0, def: 0, em: 0 };
    hits.filter(h => !h.src).forEach(h => h.terms.forEach(([stat]) => { count[stat] += 1; }));
    const [main] = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    return { sands: main, goblet: element, circlet: 'cr', rolls: { cd: 8, cr: 6, [main]: 6 } };
  }

  /** レベルに合う値。一覧に無いレベル（85など）は、前後の値から求める */
  function atStage(stages, stage, values) {
    const last  = values.length - 1;
    const index = stages.indexOf(stage);
    if (index >= 0) return values[Math.min(last, index)];
    const level = parseInt(stage, 10) || 1;
    const next  = stages.findIndex(s => parseInt(s, 10) > level);
    if (next < 1 || next > last) return values[last];
    const [from, to] = [next - 1, next].map(i => parseInt(stages[i], 10));
    return values[next - 1] + (values[next] - values[next - 1]) * (level - from) / (to - from);
  }

  /** 「HP上限の0.8%分、攻撃力アップ」のような、キャラ画面の数値に入る変換。武器の分、天賦の分の順に計算する */
  function conversions(weapon, rank, talents) {
    const list = (effects, pick) => effects.filter(e => e.inScreen).flatMap(e => e.buffs.map(b => ({ ...b, value: pick(b.v), max: b.max && pick(b.max) })));
    return [list(weapon?.effects || [], values => values[Math.min(rank, values.length) - 1]), list(talents, values => values[0])];
  }

  /**
   * @param {object} owner - { char, data, input } キャラと、そのダメージ計算用データ、入力内容
   * @param {object} gear  - { stages, weapon, sets: [2つ以上そろっているセット], artifacts: 登録した聖遺物か、仮の聖遺物を使うときだけ }
   * @param {object[]} talents - 使っている固有天賦と命ノ星座の効果。キャラ画面の数値に入る変換（inScreen）だけを使う
   * @param {number} batkUp - オンになっている効果で増える基礎攻撃力（マーヴィカの第2重など）
   * @returns {object} { level, hp, atk, …（入力欄と同じ単位）, base: 基礎値, raw: 変換を足す前の能力値 }
   */
  function calculate({ char, data, input }, { stages, weapon, sets, artifacts }, talents, batkUp = 0) {
    const valueOf = values => atStage(stages, input.charStage, values);
    const ofWeapon = values => atStage(stages, input.weaponStage, values);
    const rank   = Number(input.rank);
    const base   = {
      hp: valueOf(data.base.hp), def: valueOf(data.base.def), atk: valueOf(data.base.atk) + (weapon ? ofWeapon(weapon.atks) : 0) + batkUp, batkUp,
    };
    const sum = { cr: 0.05, cd: 0.5, er: 1 };
    const add = (to, value) => { sum[to] = (sum[to] || 0) + value; };

    add(data.bonus.to, valueOf(data.bonus.v));
    // 基礎元素熟知（ラウマなど）は、突破とは別に最初から持っている
    if (char.stats.specialStat === '元素熟知') add('em', parseFloat(char.stats.specialValue));
    (data.panel || []).filter(p => isUnlocked(p, input)).forEach(p => add(p.to, p.v));
    if (weapon) {
      if (weapon.sub) add(weapon.sub.to, ofWeapon(weapon.sub.v));
      (weapon.panel || []).filter(p => !p.only || p.only.some(x => char.id.startsWith(x)))
        .forEach(p => add(p.to, p.v[Math.min(rank, p.v.length) - 1]));
    }
    sets.forEach(s => (s.panel || []).forEach(p => add(p.to, p.v)));
    if (artifacts) {
      artifacts.forEach(a => {
        add(a.main, mainValue(a));
        a.subs.forEach(([stat, value]) => add(stat, value / (FLAT_STATS.has(stat) ? 1 : 100)));
      });
    } else if (input.pieces) {
      ['fhp', 'fatk', ...PIECES.map(p => input[p.key])].filter(Boolean).forEach(main => add(main, mainValue({ rarity: 5, level: 20, main })));
      SUBS.forEach(({ key, to, percent }) => add(to, (Number(input[key]) || 0) / (percent ? 100 : 1)));
    }

    const total = stat => base[stat] * (1 + (sum[stat] || 0)) + (sum[`f${stat}`] || 0);
    const elemental = key => 100 * ((sum.el || 0) + (sum[key] || 0));
    const result = () => ({
      hp: total('hp'), atk: total('atk'), def: total('def'), em: sum.em || 0, er: sum.er * 100, critRate: sum.cr * 100, critDamage: sum.cd * 100, heal: (sum.heal || 0) * 100,
      bonus: elemental(char.element), convertedBonus: elemental(input.converted), physicalBonus: (sum.phys || 0) * 100,
    });
    const raw = result();
    const current = () => ({ hp: total('hp'), atk: total('atk'), def: total('def'), em: sum.em || 0, er: sum.er, critRate: sum.cr, critDamage: sum.cd, batk: base.atk });
    conversions(weapon, rank, talents).forEach(list => {
      const now = current();
      list.forEach(b => add(b.to, DamageGear.amountOf(b, now)));
    });
    return { level: parseInt(input.charStage, 10), base, raw, ...result() };
  }

  return { PIECES, SUBS, FLAT_STATS, ROLLS, ROLL_CAP, LIQUID, rollsOf, standard, standardMains, mainName, mainValue, grown, nextSub, MAX_LEVEL, conversions, defaults, calculate };
})();

if (typeof module !== 'undefined') module.exports = DamagePanel; // Node.js で計算を確かめるとき用
