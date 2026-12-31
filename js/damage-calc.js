/**
 * damage-calc.js — ダメージ計算ページの計算（画面には触らない。js/damage.js などから使う）
 * ============================================================
 * 表示中のキャラ（current）の装備と効果を集めて（updateGear）、攻撃と反応のダメージを出す（calculate）。
 * 別のキャラや装備で試すときは、tryPage で current を一時的に入れ替える。
 * 仲間の能力値とチームの効果は js/damage-team-calc.js、キャラ画面の能力値は js/damage-panel.js、
 * 効果の合計は js/damage-gear.js、1ヒットの式は js/damage-core.js。
 * ============================================================
 */
const ELEMENT_NAMES = { pyro: '炎', hydro: '水', anemo: '風', electro: '雷', dendro: '草', cryo: '氷', geo: '岩', physical: '物理' };
const ELEMENT_ORDER = Object.keys(ELEMENT_NAMES);
const CONVERTIBLE   = ['pyro', 'hydro', 'electro', 'cryo'];
const TYPE_NAMES    = { normal: '通常攻撃', skill: '元素スキル', sprint: '特殊ダッシュ', jump: '特殊ジャンプ', burst: '元素爆発' };

const EXTRA_NAME    = '固有天賦と命ノ星座の攻撃'; // 固有天賦や命ノ星座で増える攻撃（src がある）をまとめる欄
const GEAR_NAME     = '武器と聖遺物の攻撃'; // 武器や聖遺物が自分で出す攻撃（type が gear）
const GIFT_NAME     = '仲間の効果で出る攻撃'; // giver がある
const groupOf       = hit => (hit.type === 'gear' ? GEAR_NAME : hit.giver ? GIFT_NAME : hit.src === TYPE_NAMES.burst ? hit.src : hit.src ? EXTRA_NAME : TYPE_NAMES[hit.type]);
const GROUP_NAMES   = [...Object.values(TYPE_NAMES), EXTRA_NAME, GIFT_NAME, GEAR_NAME];
const CATEGORY_OF   = { normal: 'na', skill: 'sk', burst: 'bu' }; // ダメージバフの種類。違う攻撃は、データの cat で決まる

let characters, enemies, weapons, sets, stages;
let characterOf, setOf; // id からキャラと聖遺物のセットを探す。無ければ undefined
let weaponById;
let current; // { char, data, input, effects … } 表示中のキャラと入力内容、選んだ装備の効果

/* ── 武器と聖遺物 ── */
function weaponOf({ char, input } = current) {
  const weapon = weaponById(input.weapon);
  return weapon?.type === char.weapon ? weapon : undefined;
}
/** 武器の、レベル上限のときの基礎攻撃力 */
const topAtk   = weapon => (weapon ? weapon.atks.at(-1) : 0);
const isAuto   = () => current.input.statMode === 'auto';

/** 読み込んだときに、このキャラが装備していた聖遺物があれば、最初から装備する */
function wearOwned(input, id) {
  const owned = ArtifactStore.all().filter(a => a.owner === id);
  if (owned.length) Object.assign(input, { artSource: 'equip', equip: Object.fromEntries(owned.map(a => [a.slot, a.id])) });
}

const usesEquip = input => input.statMode === 'auto' && input.artSource === 'equip';
/** 装備している聖遺物。消した聖遺物は、装備していないことになる */
function equippedOf(input) {
  const worn = ArtifactStore.SLOTS.map(slot => ArtifactStore.find(input.equip[slot])).filter((a, i) => a?.slot === ArtifactStore.SLOTS[i]);
  return input.grown ? worn.map(DamagePanel.grown) : worn; // grown は、聖遺物の最適化で、最大まで強化した見込みを使うとき
}
/** 装備している聖遺物でそろっているセット。4つそろったら1つ、2つずつなら2つ */
function equippedSets(input) {
  const count = {};
  equippedOf(input).forEach(a => { count[a.set] = (count[a.set] || 0) + 1; });
  const ids = Object.keys(count);
  return { four: ids.find(id => count[id] > 3) || '', two: ids.filter(id => count[id] > 1) };
}

/** オンになっている固有天賦や命ノ星座の効果で増える基礎攻撃力（マーヴィカの第2重など） */
const batkUpOf = owner => activeTalents(owner).filter(e => e.buffs.some(b => b.to === 'batk'))
  .filter(e => !e.label || (owner.input.effects?.[`char|${e.label}`] ?? (owner.input.effectStart ? e.first : 0)))
  .flatMap(e => e.buffs.filter(b => b.to === 'batk')).reduce((sum, b) => sum + b.v[0], 0);

/** レベルと装備から計算した能力値 */
function panelOf(owner) {
  const { input, trial } = owner; // trial は、聖遺物の最適化で試しているセット（js/damage-optimize.js）
  const ids    = trial ? trial.two : usesEquip(input) ? equippedSets(input).two : [input.set1, input.set2];
  const chosen = ids.map(setOf).filter(Boolean);
  return DamagePanel.calculate(owner, {
    stages, weapon: weaponOf(owner), sets: chosen, ...(trial ? { artifacts: [] } : usesEquip(input) ? { artifacts: equippedOf(input) }
      : StandardArtifacts.isUsed(input) && { artifacts: StandardArtifacts.listOf(input) }),
  }, activeTalents(owner), batkUpOf(owner));
}

/** キャラ画面の能力値。自動で計算しないときは、入力された数値 */
const sheetOf = owner => (owner.input.statMode === 'auto' ? { ...owner.input, ...panelOf(owner) } : owner.input);
/** 基礎値。自動で計算しないときは、Lv.90 とする */
const baseOf  = ({ char, input, sheet }) => sheet?.base
  || { hp: char.stats.baseHP, atk: char.stats.baseATK + topAtk(weaponOf({ char, input })), def: char.stats.baseDEF };

/** 武器、聖遺物、天賦と命ノ星座の効果。登録した聖遺物を装備しているときは、そのセットを入力に入れる */
function gearsOf(owner) {
  const { input } = owner;
  const weapon = weaponOf(owner);
  const worn   = owner.trial || (usesEquip(input) && equippedSets(input));
  if (worn) [input.set1, input.set2] = worn.four ? [worn.four, ''] : [worn.two[0] || '', worn.two[1] || ''];
  const [set1, set2] = [input.set1, input.set2].map(setOf);
  if (!weapon) input.weapon = '';
  if (!set1) input.set1 = '';
  if (!set1 || !set2 || set1 === set2) input.set2 = '';
  const isPair = Boolean(input.set2) || (worn && !worn.four); // 登録した聖遺物は、2つだけそろっていることもある
  return [
    weapon && { ...weapon, rank: Number(input.rank) },
    ...(isPair ? [set1, set2] : [set1]).filter(Boolean).map(s => ({ id: s.id, effects: isPair ? s.two : [...s.two, ...s.four] })),
    { id: 'char', effects: activeTalents(owner) },
  ].filter(Boolean);
}

/** 装備している武器と聖遺物（4セット効果）が、自分で出す攻撃。通常攻撃や元素スキルなどのバフは乗らない物理ダメージ */
function gearHits(owner) {
  const { input, data } = owner;
  const worn   = owner.trial || (usesEquip(input) && equippedSets(input));
  const four   = worn ? worn.four : input.set2 ? '' : input.set1;
  const weapon = weaponOf(owner);
  return [weapon, setOf(four)].flatMap(gear => (gear?.hits || []).map((hit, i) => ({ gear, hit, i })))
    .filter(({ hit }) => !(hit.noArkhe && data.arkhe)).map(({ gear, hit: { stat, v, ...hit }, i }) => ({
      ...hit, type: 'gear', cat: '', element: 'physical', src: gear.name, id: `${gear.id}|${i}`,
      terms: stat ? [[stat, [v[Math.min(gear === weapon ? Number(input.rank) : 1, v.length) - 1]]]] : [],
    }));
}

/** 選んだ装備と命ノ星座から、計算に入れる効果を集める */
function updateGear() {
  const { char } = current;
  const own = gearsOf(current);
  current.sheet = sheetOf(current); // 計算に使う能力値
  const hits  = activeHits(current).map(hit => ({ ...hit, category: categoryOf(hit) }));
  const mates = mateGears(current.mates, current, own);
  findSpecials([...own, ...mates]);
  fillPartners(current);
  const star = polestarOf();
  const all  = [...own, ...mates, teamGear({ ...current, sheet: current.mainSource || current.sheet }, star !== null && star >= 0 && DamageCore.polestar(star))];
  current.isUseful = usefulCheck(own, hits);
  current.effects = DamageGear.effectsOf(all, char, hits, current.isUseful,
    e => !e.label || countOf(withTeamCount(e, current)) > 0).map(e => withTeamCount(e, current));
  const sources = current.effects.filter(e => !e.mate).flatMap(e => e.buffs.map(DamageGear.sourceStat));
  current.gearUses = stat => sources.includes(stat);
}

/** 月反応と星反応のうち、起こせるようにするキャラ（基礎ダメージを上げる固有天賦を持つ）がいるものを調べる */
function findSpecials(gears) {
  const { char, mates } = current;
  const bases    = new Set(gears.flatMap(g => g.effects.flatMap(e => e.buffs)).filter(b => b.to.startsWith('base.')).map(b => b.to.slice(5)));
  const elements = [char, ...mates.map(m => m.char)].map(c => c.element);
  // 4人そろっていれば、反応に要る元素がチームにあるかも見る
  const enabled  = Object.entries(DamageCore.SPECIAL).filter(([id, { group, by }]) => (bases.has(id) || bases.has(group))
    && by.includes(char.element) && (elements.length < FULL_TEAM || by.every(e => elements.includes(e)))).map(([id]) => id);
  const rows     = enabled.flatMap(id => DamageCore.SPECIAL[id].rows.filter(r => !r.by || elements.includes(r.by)).map(r => ({ id, ...r })));
  const kinds    = [...activeHits(current).map(h => h.react).filter(Boolean), ...rows.map(r => r.id)];
  Object.assign(current, { enabled, specialRows: rows, specialKinds: new Set(kinds.flatMap(id => [id, DamageCore.SPECIAL[id].group])) });
}

/** 極星フィールドの、氷元素と雷元素の攻撃が当たった回数。-1 はフィールドの外、null は関係の無いキャラ */
function polestarOf() {
  const { char, input, mates, enabled } = current;
  const elements = [char, ...mates.map(m => m.char)].map(c => c.element);
  if (!activeHits(current).some(h => h.react === 'sc') && !enabled.includes('sc')) return null;
  if (input.polestar !== '') return Number(input.polestar);
  return mates.length && !['cryo', 'electro'].every(e => elements.includes(e)) ? -1 : 12;
}

/** 単独でダメージが出る反応を、このキャラが起こせるか */
const canTrigger = (reaction, char) => reaction.by.includes(char.element) || (reaction.id === 'shattered' && char.weapon === 'claymore');

/** 効果が、このキャラのダメージに関係するかを調べる関数。本人の効果は、月反応と星反応のものだけを絞る */
function usefulCheck(own, hits) {
  const { char, specialKinds, enabled, specialRows } = current;
  const sources    = own.flatMap(g => g.effects.flatMap(e => e.buffs.map(DamageGear.sourceStat)));
  sources.push(lightStatOf(current));
  const reactions  = [...new Set([...DamageCore.TRANSFORMATIVE.filter(r => canTrigger(r, char)).map(r => r.id),
    ...Object.keys(DamageCore.REACTIONS).filter(id => reactingElements().some(e => reactsWith(id, e)))])];
  const hitElements = new Set([...hits.map(elementOf), ...(current.hasInfusable ? [char.element, 'physical'] : [])].map(kindName));
  const critElements = new Set([...hitElements, ...specialRows.map(r => r.element)]);
  const resElements = new Set([...critElements,
    ...DamageCore.TRANSFORMATIVE.filter(r => canTrigger(r, char)).map(r => kindName(r.element === 'converted' ? current.input.converted : r.element))]);
  const stats = { atk: 'atk', fatk: 'atk', hp: 'hp', fhp: 'hp', def: 'def', fdef: 'def', er: 'er' };
  return ({ to }, mate) => {
    const parts = DamageGear.partsOf(to);
    const key   = parts.at(-1);
    if (key in SPECIAL_KEYS) return specialKinds.has(key);
    if (to === 'na.el') return hits.some(h => h.category === 'na' && elementOf(h) !== 'physical');
    if (!mate) return true;
    if (key in stats) return current.usesStat(stats[key]) || sources.includes(stats[key]);
    if (KIND_NAMES.has(key)) return ({ res: resElements, cr: critElements, cd: critElements }[parts[0]] || hitElements).has(key);
    if (REACTION_IDS.has(key)) return reactions.includes(key) && !enabled.some(id => DamageCore.SPECIAL[id].replaces === key);
    return !(key in CATEGORY_KEYS) || hits.some(h => h.category === key);
  };
}
const SPECIAL_KEYS  = { lunar: 1, stellar: 1, ...DamageCore.SPECIAL };
const CATEGORY_KEYS = { na: 1, ca: 1, pa: 1, sk: 1, bu: 1 };
const REACTION_IDS  = new Set([...DamageCore.TRANSFORMATIVE.map(r => r.id), ...Object.keys(DamageCore.REACTIONS)]);
const kindName      = element => (element === 'physical' ? 'phys' : element);
const KIND_NAMES    = new Set(ELEMENT_ORDER.map(kindName));
const reactingElements = () => [current.char.element, ...(current.hasConverted ? CONVERTIBLE : [])];
const reactsWith    = (id, element) => Boolean((DamageCore.REACTIONS[id].amplify || DamageCore.REACTIONS[id].additive)[element]);

// 効果のオンオフを覚えている所。teamInput は、仲間の能力値を計算しているときの、表示中のキャラの入力（元素共鳴のオンオフ）
const settingsOf = effect => effect.mate?.input || (effect.gear === 'team' && current.teamInput) || current.input;
/** 選んでいない効果の最初の段階。設定で、条件付きの効果をオフから始めることもできる（js/defaults.js） */
const firstOf    = effect => (settingsOf(effect).effectStart || effect.byTeam ? effect.first : 0);
const countOf    = effect => Math.min(effect.max, settingsOf(effect).effects[effect.key] ?? firstOf(effect));
const rankOf     = effect => (effect.gear === settingsOf(effect).weapon ? Number(settingsOf(effect).rank) : 1);
const categoryOf = hit => hit.cat ?? CATEGORY_OF[hit.type];

/* ── 別の内容で試す ── */
/** 別のキャラの画面として計算する。終わったら、表示中の内容に戻す */
function withPage(page, run) {
  const shown = current;
  current = page;
  try { return run(); } finally { current = shown; }
}
/** 別のキャラや装備での計算を試す */
const tryPage = (page, run) => withPage(page, () => {
  updateGear();
  return run();
});

/* ── 計算 ── */
const limit = (value, min, max) => Math.min(max, Math.max(min, value));

/** 天賦レベルを選ぶ種類。特殊ダッシュとジャンプのレベルは、元素スキルなどと別に上げられないので Lv.1 の値だけを使う */
const levelKey = type => ({ normal: 'normalLevel', skill: 'skillLevel', burst: 'burstLevel' }[type]);
/** その種類の天賦レベルで決まる倍率。3つ目があれば、攻撃と違う種類のレベルを使う（セトスの元素爆発中の矢など） */
const valuesOf = (type, data = current.data) => data.hits.flatMap(h => h.terms.filter(([, , lv]) => (lv || h.type) === type).map(([, values]) => values));
const maxLevels = new WeakMap(); // キャラのデータごとの、maxOf の結果。何度も使う
/** その種類の天賦の、一番上のレベル */
function maxOf(type, data = current.data) {
  if (!maxLevels.has(data)) maxLevels.set(data, {});
  const known = maxLevels.get(data);
  if (!known[type]) {
    const values = valuesOf(type, data);
    known[type]  = Math.max(1, ...(values.length ? values : data.effects.flatMap(e => e.buffs.filter(b => b.lv === type).map(b => b.v))).map(v => v.length)); // 効果で決めるのは、魈の元素爆発など、強化だけの天賦
  }
  return known[type];
}
/** 命ノ星座の「スキルLv.+3」の分だけ、天賦レベルを動かす。入力の天賦レベルは、ゲームの画面と同じ、+3を足した後の値 */
function raiseLevels(input, data, from, to) {
  Object.entries(data.raises || {}).forEach(([cons, type]) => {
    const step = (cons <= to ? 3 : 0) - (cons <= from ? 3 : 0);
    if (step && maxOf(type, data) > 1) input[levelKey(type)] = limit(Number(input[levelKey(type)]) + step, 1, maxOf(type, data));
  });
}
const levelOf  = type => (levelKey(type) ? limit(current.input[levelKey(type)], 1, maxOf(type)) : 1);
const levels   = () => ({ normal: levelOf('normal'), skill: levelOf('skill'), burst: levelOf('burst') });
const at       = (values, type) => values[Math.min(levelOf(type), values.length) - 1];

function elementOf(hit) {
  const { char, input } = current;
  if (hit.element === 'infusable') return input.infused ? char.element : 'physical';
  if (hit.element === 'converted') return input.converted;
  if (hit.react) return DamageCore.SPECIAL[hit.react].element || char.element;
  return hit.element || char.element;
}

function resistanceOf(element, down) {
  const { enemy, resistance } = current.input;
  const foe  = enemies.find(e => e.name === enemy);
  const base = foe ? foe.res[element] : enemy === 'custom' ? resistance / 100 : 0.1;
  return base - down;
}

/** 元素爆発に要る元素エネルギー */
const burstCost = char => char.talents.filter(t => t.type === 'burst').flatMap(t => t.multipliers || []).find(m => m.label === '元素エネルギー')?.values[0] || 0;

/** オンになっている効果のバフと、基礎値 */
function activeBuffs() {
  const { char, effects } = current;
  const cost = burstCost(char);
  return {
    cost,
    base: baseOf(current),
    list: [...DamageGear.resolve(effects.map(e => ({
      ...e, rank: rankOf(e), count: e.label && countOf(e), ...(e.mate && { levels: e.mate.levels, source: e.mate.source }),
    })), levels(), cost), ...DamageBuffs.activeOf(current)],
  };
}

/** 1ヒットに効くバフ。raw は、元素変化を決める前の元素 */
const hitBuffs = (buffs, raw, element, hit = {}) => DamageGear.forHit(buffs, {
  ...hit, element, isOwn: element === current.char.element, isConverted: raw === 'converted' && element !== current.char.element,
});
/** 月反応と星反応のダメージの係数 */
const specialFactor = (id, star = polestarOf()) => (id === 'sc' && star >= 0 ? DamageCore.polestar(star).factor : DamageCore.SPECIAL[id].direct);
/** 攻撃の、能力値ごとの倍率。lv は、攻撃と違う種類の天賦レベルで決まる倍率（セトスの元素爆発中の矢など） */
const termsOf = hit => [
  ...hit.terms.map(([stat, values, lv]) => [stat, at(values, lv || hit.type) * (hit.scale ? at(hit.scale.values, hit.scale.type) : 1)]),
  ...addedTerms(hit),
];
/** 倍率に足す効果（ネフェルの第1重、スカークの「蛇の狡智」など）。3つ目は、内訳に出す効果 */
function addedTerms(hit) {
  const effects = current.effects.filter(e => !e.mate && e.buffs.some(b => b.to === 'rate'));
  return !effects.length ? [] : DamageGear.resolve(effects.map(e => ({ ...e, rank: 1, count: e.label && countOf(e) })), levels())
    .filter(b => b.to === 'rate' && DamageGear.matches(b.hit, { type: hit.type, category: categoryOf(hit), label: hit.label })).map(b => [b.from, b.value, b]);
}

/** 与える治療効果。能力値を手で入力するときは入力欄が無いので、いつも効いている固有天賦の分だけ */
const healOf = ({ sheet, data }) => (sheet.heal === undefined ? (data.panel || []).filter(p => p.to === 'heal').reduce((sum, p) => sum + p.v, 0) : sheet.heal / 100);

/** 攻撃を、ローテーションなどで覚えておくときの名前 */
function attackKey(hit) {
  if (hit.type === 'gear') return `g${hit.id}`;
  if (hit.giver) return `m${hit.id}`;
  return hit.src ? `x${hit.label}` : `h${current.data.hits.indexOf(hit)}`;
}

/**
 * 表示中のキャラのダメージをすべて計算する。
 * hits は攻撃、reactions は過負荷などの反応、specials は月反応と星反応。どれも calc に、js/damage-core.js の式に渡した値を付ける（内訳の表示に使う）。
 * typed は画面の能力値、stats は戦闘中の能力値、buffs はそのほかの効果の合計。
 */
function calculate() {
  const { input, char, sheet } = current;
  const pct   = key => sheet[key] / 100;
  const { list, base, cost } = activeBuffs();
  const typed = {
    level: limit(sheet.level, 1, 100), hp: sheet.hp, atk: sheet.atk, def: sheet.def, em: Math.max(0, sheet.em),
    critRate: pct('critRate'), critDamage: pct('critDamage'), er: pct('er'), cost, heal: healOf(current),
  };
  const { stats, ...buffs } = DamageGear.total(list, typed, base);
  const bonusOf = element => {
    if (element === char.element) return pct('bonus');
    return element === 'physical' ? pct('physicalBonus') : pct('convertedBonus');
  };

  const buffsFor = (raw, element, hit) => hitBuffs(buffs, raw, element, hit);
  const reactionBonus = id => (buffs.add.react || 0) + (buffs.add[id] || 0);

  const star = polestarOf();
  /** 月反応と星反応のダメージ。base は「能力値×倍率」の合計か、反応のレベルごとの係数。who は、反応を起こした人の能力値とバフ */
  const special = (id, element, baseOf, factor, hit = {}, who = { stats, buffs }) => {
    const buff = DamageGear.forSpecial(who.buffs, [id, DamageCore.SPECIAL[id].group], { ...hit, element });
    const rate = who.stats.critRate + buff.critRate;
    const calc = [baseOf({ ...who.stats, atk: who.stats.atk + buff.atk }), factor, {
      em: who.stats.em, critRate: rate, critDamage: who.stats.critDamage + buff.critDamage,
    }, hit.once ? { ...buff, flat: buff.flat + buff.once } : buff, resistanceOf(element, buffsFor(undefined, element).resDown)];
    return { ...DamageCore.specialDamage(...calc), rate: limit(rate, 0, 1), calc };
  };
  /** 反応そのもののダメージ。いっしょに起こす仲間の分も合わせる */
  const shared = ({ id, name, factor, element }) => {
    const people = [{ char, stats, buffs, level: typed.level }, ...current.partners.filter(p => canJoin(p.mate, id)).map(p => ({ ...p, char: p.mate.char }))];
    const partOf = (who, hit) => ({ who, char: who.char, ...special(id, element, () => DamageCore.levelFactor(who.level), factor, hit, who) });
    const parts  = people.map(who => partOf(who)).sort((a, b) => b.normal - a.normal);
    parts[0]     = partOf(parts[0].who, { once: true }); // 1回の反応に1度だけ足す値は、いちばん大きい人の分に入れる
    return {
      id, factor, label: name, element, damage: DamageCore.sharedDamage(parts),
      parts, share: DamageCore.SHARES[parts.findIndex(p => p.char === char)],
    };
  };

  /** 攻撃1つのダメージ。raw は、元素変化を決める前の元素 */
  const attack = hit => {
    const element = elementOf(hit);
    const own = { ...hit, element, raw: hit.element, key: attackKey(hit) };
    if (hit.react) {
      const baseOf = from => termsOf(hit).reduce((sum, [stat, rate]) => sum + from[stat] * rate, 0);
      const { calc, ...damage } = special(hit.react, element, baseOf, specialFactor(hit.react, star), hit);
      return { ...own, calc, damage };
    }
    const buff = buffsFor(hit.element, element, { type: hit.type, label: hit.label, category: categoryOf(hit) });
    if (hit.fixed) { // 能力値や会心、敵の防御力で変わらないダメージ
      const damage = hit.fixed * DamageCore.resistanceFactor(resistanceOf(element, buff.resDown));
      return { ...own, damage: { normal: damage, crit: damage, average: damage } };
    }
    const calc = [{
      element, terms: termsOf(hit), bonus: bonusOf(element) + buff.bonus, multiplier: buff.multiplier, final: buff.final,
    }, {
      ...stats, atk: stats.atk + buff.atk, critRate: hit.crit ? 1 : stats.critRate + buff.critRate, critDamage: stats.critDamage + buff.critDamage,
    }, {
      enemyLevel: limit(input.enemyLevel, 1, 200),
      defDown: Math.min(1, buff.defDown), defIgnore: Math.min(1, buff.defIgnore),
      reaction: input.reaction, reactionBonus: reactionBonus(input.reaction),
      flat: buff.flat, resistance: resistanceOf(element, buff.resDown),
    }];
    return { ...own, calc, damage: DamageCore.hitDamage(...calc) };
  };
  /** 過負荷や拡散などの反応1つのダメージ */
  const reaction = r => {
    const element = r.element === 'converted' ? input.converted : r.element;
    const resistance = resistanceOf(element, buffsFor(r.element, element).resDown);
    const calc = [r, stats, { resistance, reactionBonus: reactionBonus(r.id), flat: buffs.add[`+${r.id}`], critRate: buffs.add[`cr.${r.id}`] }];
    return { ...r, element, raw: r.element, calc, damage: DamageCore.reactionDamage(...calc) };
  };
  /** 月反応か星反応に置き換わって、起きなくなる反応 */
  const isReplaced = ({ id }) => current.enabled.some(special => DamageCore.SPECIAL[special].replaces === id)
    || (id === 'swirl' && input.converted === 'cryo' && current.enabled.includes('ss'));

  return {
    hits: activeHits(current).map(attack),
    reactions: DamageCore.TRANSFORMATIVE.filter(r => canTrigger(r, char) && !isReplaced(r)).map(reaction),
    specials: current.specialRows.map(shared),
    typed, stats, buffs,
  };
}
