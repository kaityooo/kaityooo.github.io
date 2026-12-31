/**
 * damage-team-calc.js — 仲間の戦闘中の能力値と、チームの効果の計算（画面には触らない。js/damage-calc.js から使う）
 * ============================================================
 * 仲間3人の装備や天賦のうち、チームやほかのキャラに効くもの（who が team か others の効果）と、
 * 元素共鳴、月兆・満照、極星フィールドの効果を集める。効果の合計は js/damage-gear.js。
 * 仲間の能力値は、本人の効果と、チームのほかの人からもらう効果を足した、戦闘中の数値を計算する（fillSources）。
 * ============================================================
 */
const FULL_TEAM = 4;
/** 仲間の能力値を、自分で入力しているか。前の版では空にした欄を 0 で保存していたので、0 は自動の計算にする */
const isTyped = (mate, key) => mate.input.typed?.[key] > 0;
/** 月兆・満照のとき、月兆キャラ以外が元素スキルか元素爆発を使うと、チームの月反応ダメージが上がる量 */
const MOONLIGHT = {
  pyro: ['atk', 100, 0.009], electro: ['atk', 100, 0.009], cryo: ['atk', 100, 0.009], hydro: ['hp', 1000, 0.006],
  geo: ['def', 100, 0.01], anemo: ['em', 100, 0.0225], dendro: ['em', 100, 0.0225],
};
const MOONLIGHT_MAX = 0.36;

const RESONANCES = {
  pyro:   [{ label: '炎元素の元素共鳴', shown: true, buffs: [['atk', 0.25]] }],
  hydro:  [{ label: '水元素の元素共鳴', shown: true, buffs: [['hp', 0.25]] }],
  cryo:   [{ label: '氷元素の影響を受けた敵や、凍結した敵', src: '氷元素の元素共鳴', buffs: [['cr', 0.15]] }],
  geo:    [
    { label: 'シールド状態か、近くに月籠がある', src: '岩元素の元素共鳴', buffs: [['dmg', 0.15]] },
    { label: '攻撃が命中した後', src: '岩元素の元素共鳴', buffs: [['res.geo', 0.2]] },
  ],
  dendro: [
    { label: '草元素の元素共鳴', shown: true, buffs: [['em', 50]] },
    { label: '燃焼・原激化・開花・月開花の後', src: '草元素の元素共鳴', buffs: [['em', 30]] },
    { label: '超激化・草激化・超開花・烈開花の後', src: '草元素の元素共鳴', buffs: [['em', 20]] },
  ],
};

/* ── 仲間の効果 ── */
const isTeamBuff  = b => Boolean(b.who);
const teamBuffsOf = effects => effects.flatMap(e => e.buffs.filter(isTeamBuff));
/** 命ノ星座と、任務で解放される効果の設定で、使える効果や攻撃か */
const ascensionOf   = input => (input.statMode === 'auto' ? stages.slice(0, stages.indexOf(input.charStage) + 1).filter(s => s.endsWith('+')).length : 6);
const isUnlocked    = ({ cons = 0, until, upgrade, asc }, input) => cons <= input.constellation && !(until <= input.constellation) && (!asc || asc <= ascensionOf(input))
  && (upgrade === undefined || upgrade === input.upgraded);
const activeTalents = ({ data, input }) => data.effects.filter(e => isUnlocked(e, input));
const activeHits    = owner => [...owner.data.hits.filter(h => isUnlocked(h, owner.input)), ...giftHits(owner), ...gearHits(owner)];
/** 仲間の効果で出る、このキャラが与えたことになる攻撃（ニコの「ミステリウムの影」）。倍率は仲間の天賦レベルで決まり、元素はこのキャラの元素 */
const giftHits = owner => (owner.mates || []).flatMap(mate => mate.data.hits.filter(h => h.gift && isUnlocked(h, mate.input)).map(({ element, ...hit }) => ({
  ...hit, label: hit.label.replace(/（.*/, ''), id: `${mate.char.id}|${hit.label}`, src: mate.char.name, giver: mate,
  terms: hit.terms.map(([stat, values, lv]) => [stat, [values[Math.min(lv ? Number(mate.input[levelKey(lv)]) : 1, values.length) - 1]]]),
})));

/** 仲間が拡散などで強化する元素。選んでいなければ、効果を受けるキャラの元素 */
const spreadOf = ({ input }, { element }) => input.spread || (CONVERTIBLE.includes(element) ? element : CONVERTIBLE[0]);

/** 仲間ごとの、効果の計算に使う装備の一覧。仲間の戦闘中の能力値（source）も計算する */
function mateGears(mates, page, ownGears) {
  mates.forEach(mate => {
    const { input } = mate;
    mate.gears = gearsOf(mate);
    mate.sheet = mate.sheet || sheetOf(mate);
    mate.converted = spreadOf(mate, page.char);
    mate.levels = { normal: input.normalLevel, skill: input.skillLevel, burst: input.burstLevel };
  });
  if (mates.length || !page.fixedSource) fillSources(page, mates, ownGears);
  return mates.flatMap(mate => mate.gears.map(gear => ({ ...gear, mate })));
}

/* ── 仲間の戦闘中の能力値 ── */
const STAT_KEYS = { hp: ['hp', 'fhp'], atk: ['atk', 'fatk', 'batk'], def: ['def', 'fdef'], em: ['em'], critRate: ['cr'], critDamage: ['cd'], er: ['er'] };
/** 能力値の表の数値を、計算に使う単位（割合は 0.466 のような数）にする */
const plainStats = sheet => ({
  hp: sheet.hp, atk: sheet.atk, def: sheet.def, em: Math.max(0, sheet.em), er: sheet.er / 100, critRate: sheet.critRate / 100, critDamage: sheet.critDamage / 100, heal: (sheet.heal || 0) / 100,
});

/** ステータスの表に出すバフか。能力値と、元素や物理のダメージバフと、「与えるダメージ」 */
const isSheetBuff = b => DamageGear.isStat(b) || DamageGear.isAttribute(b) || (!b.hit && ['conv', 'dmg'].includes(b.to));
/** バフを受け取った後のステータス。単位は、能力値の表（sheet）と同じ */
function sheetAfter({ char, input, sheet }, stats, add) {
  const sum = (key, ...tos) => sheet[key] + 100 * tos.reduce((all, to) => all + (add[to] || 0), 0);
  return {
    hp: stats.hp, atk: stats.atk, def: stats.def, em: stats.em, er: stats.er * 100, critRate: stats.critRate * 100, critDamage: stats.critDamage * 100,
    bonus: sum('bonus', 'el', 'own', char.element), convertedBonus: sum('convertedBonus', 'el', 'conv', input.converted), physicalBonus: sum('physicalBonus', 'phys'),
    dmg: 100 * (add.dmg || 0),
  };
}

/**
 * チームの1人（m）が、本人とほかの人と元素共鳴などから受ける効果。all は表示中のキャラと仲間、shared はチーム全体の効果を作る関数（受ける人が自動の計算かで、最初の段階が変わる）
 * @returns {object[]} DamageGear.resolve に渡せる効果。ほかの人の効果には giver（その人）が付く
 */
function gather(m, all, page, isUseful, shared) {
  const others = all.filter(x => x !== m);
  const seen   = { char: m.char, data: m.data, input: m.input, mates: others, buffs: [], teamInput: page.input };
  others.forEach(x => { x.converted = spreadOf(x, m.char); });
  return withPage(seen, () => {
    const gears = [...m.gears, ...others.flatMap(x => x.gears.map(gear => ({ ...gear, mate: x }))), shared()];
    return DamageGear.effectsOf(gears, m.char, [], isUseful, e => !e.label || countOf(withTeamCount(e, seen)) > 0)
      .map(e => withTeamCount(e, seen)).map(e => ({ ...e, rank: rankOf(e), count: e.label && countOf(e), levels: (e.mate || m).levels, giver: e.mate }));
  });
}
/** 自分で足したバフのうち、この人に効くもの */
const manualRows = (m, page) => DamageBuffs.activeOf({
  buffs: [...(page.buffs || []).filter(r => r.team || m.index < 0), ...(m.index < 0 ? [] : m.input.buffs || [])],
});

/** 能力値のつながりをたどる回数の上限と、変わったかを比べる能力値 */
const CHAIN_MAX   = 5;
const SOURCE_KEYS = ['hp', 'atk', 'def', 'em', 'er', 'critRate', 'critDamage', 'heal', 'batk'];
/**
 * 仲間それぞれの source（戦闘中の能力値）と、4人全員の after（表に出す、バフを受け取った後のステータス）を計算する。
 * 本人の装備や天賦、ほかの仲間や表示中のキャラ、元素共鳴、自分で足したバフのうち、能力値を上げるものを足す。
 * ゲームと同じように、ほかの能力値から決まる元素熟知、元素チャージ効率、会心率は、能力値や元素ダメージを上げる別の効果のもとには数えない。
 * 数えない数値は plain に入れる（使い分けは js/damage-gear.js の resolve）。
 */
function fillSources(page, mates, ownGears) {
  const main = {
    index: -1, char: page.char, data: page.data, input: page.input, sheet: page.sheet, gears: ownGears,
    levels: { normal: levelOf('normal'), skill: levelOf('skill'), burst: levelOf('burst') },
  };
  const all      = [main, ...mates];
  page.members   = all;
  all.forEach(m => { m.source = { batk: baseOf(m).atk }; });
  all.forEach(m => {
    m.boosts = gather(m, all, page, isSheetBuff, () => ({ id: 'team', effects: resonances(all) }));
    m.rows   = manualRows(m, page).filter(isSheetBuff);
  });
  mates.forEach(mate => { mate.converted = spreadOf(mate, page.char); });
  const typed = m => Object.fromEntries(MATE_STATS.filter(({ key }) => isTyped(m, key)).map(({ key, percent }) => [key, m.input.typed[key] / (percent ? 100 : 1)]));
  // 効果を値の決まったバフにするのは1回だけ。ほかの人の能力値で量が決まるもの（linked）だけ、もとの能力値を入れ直す
  const isLinked = b => b.by.giver && (b.from || b.inScreen);
  all.forEach(m => {
    m.raised   = DamageGear.resolve(m.boosts, m.levels, 0);
    m.isLinked = m.raised.some(isLinked);
  });
  const totalOf = (m, keep) => {
    const list = m.raised.map(b => (isLinked(b) ? { ...b, source: DamageGear.sourceFor(b, b.by.giver.source) } : b));
    return DamageGear.total([...(keep ? list.filter(keep) : list), ...m.rows], plainStats(m.sheet), baseOf(m));
  };
  // 最初は、ほかの人の能力値で量が決まる効果の無い数値。そのあと、その数値で決まる効果も足す。
  // 「AのHPでBの防御力が上がり、その防御力でAの元素熟知が上がる」のようにつながることがあるので、変わらなくなるまでくり返す
  const plainOf = m => {
    const { em, er, critRate } = totalOf(m, b => !b.from || b.from === 'batk' || (b.inScreen && !b.source)).stats;
    return { em, er, critRate, ...typed(m) };
  };
  let totals = all.map(m => totalOf(m, b => !b.from || b.from === 'batk' || !b.source));
  const plains = all.map(plainOf);
  // 聖遺物の最適化で試しているときは、本人の数値を、表示中の聖遺物のときのまま（fixedSource）にする（仲間を通して変わる分は小さく、計算の手順に入れられないため）
  const apply  = () => all.forEach((m, i) => { m.source = (m === main && page.fixedSource) || { ...totals[i].stats, ...typed(m), plain: plains[i] }; });
  apply();
  for (let round = 0, isDone = false; round < CHAIN_MAX && !isDone; round++) {
    const before = all.map(m => m.source);
    totals = all.map((m, i) => (m.isLinked ? totalOf(m) : totals[i]));
    apply();
    isDone = all.every((m, i) => SOURCE_KEYS.every(key => before[i][key] === m.source[key]));
  }
  if (page.fixedSource) return; // 表は、画面に出すときだけ要る
  page.mainSource = main.source;
  all.forEach((m, i) => {
    const { stats, add } = totals[i];
    m.after = sheetAfter(m, { ...stats, ...typed(m) }, add);
  });
  page.after = main.after;
  page.team  = all;
}

/** 月反応と星反応（反応そのもの）を、表示中のキャラといっしょに起こせる仲間か。風元素のキャラも、拡散で元素を付ければ加わる */
const canJoin = ({ char }, id) => DamageCore.SPECIAL[id].by.includes(char.element) || char.element === 'anemo';
/**
 * 月反応と星反応をいっしょに起こす仲間（partners）と、その仲間の1人分のダメージに効くバフを集める。updateGear から使う
 * joinable は、画面で「反応に加わる」を選べる仲間
 */
function fillPartners(page) {
  const { mates, members } = page;
  const ids = [...new Set(page.specialRows.map(r => r.id))];
  page.joinable = ids.length ? mates.filter(m => ids.some(id => canJoin(m, id))) : [];
  const keys     = new Set(['react', ...ids.flatMap(id => [id, DamageCore.SPECIAL[id].group])]);
  const isUseful = b => isSheetBuff(b) || (!b.hit && (/^c[rd]\./.test(b.to) || keys.has(DamageGear.partsOf(b.to).at(-1))));
  page.partners = page.joinable.filter(m => !m.input.apart).map(mate => {
    const others  = members.filter(x => x !== mate);
    const effects = gather(mate, members, page, isUseful, () => teamGear({ char: mate.char, data: mate.data, sheet: mate.source, mates: others }));
    mate.reacts   = effects;
    const list    = DamageGear.resolve(effects.map(e => ({ ...e, source: (e.giver || mate).source })), mate.levels, 0);
    const { add, log } = DamageGear.total([...list, ...manualRows(mate, page).filter(isUseful)], mate.source, baseOf(mate));
    return { mate, buffs: { add, targeted: [], log }, stats: mate.source, level: limit(mate.sheet.level, 1, 100) };
  });
  mates.forEach(mate => { mate.converted = spreadOf(mate, page.char); });
}

const teamEffect = ({ buffs, ...effect }) => ({ max: 1, first: effect.shown && !isAuto() ? 0 : 1, ...effect, buffs: buffs.map(([to, v]) => ({ to, v: [v] })) });
/** 4人そろっているときの元素共鳴 */
function resonances(members) {
  const count = element => members.filter(m => m.char.element === element).length;
  return members.length < FULL_TEAM ? [] : Object.entries(RESONANCES).filter(([element]) => count(element) > 1).flatMap(([, list]) => list.map(teamEffect));
}

/** 元素共鳴、月兆・満照、極星フィールド */
function teamGear({ char, data, sheet, mates }, polestar) {
  const members  = [{ char, data, source: sheet }, ...mates];
  const effects  = resonances(members);

  const others = members.filter(m => !m.data.moonsign);
  if (moonsigns({ data, mates }) > 1 && others.length) {
    const lightOf = m => {
      const [stat, per, value] = MOONLIGHT[m.char.element];
      return Math.min(MOONLIGHT_MAX, (m.source.plain?.[stat] ?? m.source[stat]) / per * value);
    };
    // light は、本人の能力値で量が変わるときの決まり方。floor は仲間の分
    const [stat, per, value] = MOONLIGHT[char.element];
    const light = !data.moonsign && { from: stat, per, value, max: MOONLIGHT_MAX, floor: Math.max(0, ...others.filter(m => m.char !== char).map(lightOf)) };
    effects.push(teamEffect({ label: '月兆キャラ以外がスキルか爆発を使った後', src: '月兆・満照', light, buffs: [['lunar', Math.max(...others.map(lightOf))]] }));
  }
  if (polestar) {
    effects.push({ hidden: true, src: '極星フィールド', buffs: [['cryo', polestar.bonus], ['electro', polestar.bonus], ['res.phys', polestar.physical]].map(([to, v]) => ({ to, v: [v] })) });
  }
  return { id: 'team', effects };
}

/** 月兆・満照の効果の量を決める、本人の能力値。本人が決めないときは null */
const lightStatOf = ({ char, data, mates }) => (!data.moonsign && moonsigns({ data, mates }) > 1 ? MOONLIGHT[char.element][0] : null);

/** チームの月兆キャラの人数 */
const moonsigns = ({ data, mates }) => [{ data }, ...mates].filter(m => m.data.moonsign).length;

/** 自動の計算で、「元素が違う仲間」のような、画面の数値に入っていることのある効果を何段階から始めるか。チームで決まらない条件は null */
function shownCount(label, max, char, mates) {
  const count = (list, test) => list.filter(test).length;
  if (/上の代わり|2人未満/.test(label)) return 0; // どちらか1つだけを選ぶもの
  if (/元素が同じ仲間/.test(label)) return count(mates, c => c.element === char.element);
  if (/元素が同じキャラ/.test(label)) return 1 + count(mates, c => c.element === char.element);
  if (/^元素が違う仲間/.test(label)) return count(mates, c => c.element !== char.element);
  const natlan = count([char, ...mates], c => c.region === 'ナタ' || c.element !== char.element); // 自分がナタ出身なら自分も数える
  if (/ナタ出身か元素が違う仲間/.test(label)) return natlan;
  if (/璃月出身のキャラ/.test(label)) return count([char, ...mates], c => c.region === '璃月');
  if (/フォンテーヌ以外の出身の仲間/.test(label)) return count(mates, c => c.region !== 'フォンテーヌ');
  const kinds = new Set([char, ...mates].map(c => c.element)).size;
  if (/元素タイプの種類/.test(label)) return mates.length ? kinds : 0;
  if (/元素が3種類以上/.test(label)) return kinds > 2 ? 1 : 0;
  if (/3名以上/.test(label)) return natlan > 2 ? 1 : 0;
  const [, names, kind] = label.match(/^([炎水風雷草氷岩](?:・[炎水風雷草氷岩])*)元素の(キャラ|仲間)/) || [];
  if (names) return count(kind === 'キャラ' ? [char, ...mates] : mates, c => names.includes(ELEMENT_NAMES[c.element]));
  return null; // HP の条件など、チームでは決まらないもの
}

/** byTeam は、段階がチームで決まる効果の印。
 *  仲間を選んでいれば、月兆の段階や「氷・風元素のキャラの数」のような人数が条件の効果を、チームに合わせた段階から始める */
function withTeamCount(effect, { char, data, mates }) {
  const { label = '', max, mate } = effect;
  const shown = effect.shown && (mate || !isAuto());
  if (shown || effect.gear === 'team') return effect;
  if (label.includes('流星の嵐が無い/ある')) { // 流星の嵐は、星拡散を起こせるチームだけで発生する
    const elements = [char, ...mates.map(m => m.char)].map(c => c.element);
    return { ...effect, first: elements.includes('anemo') && elements.includes('cryo') ? 2 : 1 };
  }
  if (effect.shown) {
    const level = shownCount(label, max, char, mates.map(m => m.char));
    return level === null ? { ...effect, first: max } : { ...effect, byTeam: true, first: Math.min(max, level) };
  }
  if (!mates.length) return effect;
  const first = level => ({ ...effect, byTeam: true, first: Math.min(max, level) });
  if (label.includes('満照')) {
    const level = Math.min(2, moonsigns({ data, mates }));
    if (max === 1) return first(level - 1 > 0 ? 1 : 0);
    if (label.includes('初照')) return first(level);
  } else if (label.includes('初照')) return first(moonsigns({ data, mates }) === 1 ? 1 : 0);
  const wearer   = mate?.char || char;
  const team     = [char, ...mates.map(m => m.char)];
  const [, names, kind] = label.match(/([炎水風雷草氷岩](?:・[炎水風雷草氷岩])*)元素の(キャラ|仲間)の数/) || [];
  if (names) return first(team.filter(c => names.includes(ELEMENT_NAMES[c.element]) && ((kind === 'キャラ' && !label.includes('以外')) || c !== wearer)).length);
  if (label.startsWith('チームの元素タイプの種類')) return first(new Set(team.map(c => c.element)).size);
  if (label.startsWith('元素が違う仲間')) return first(team.filter(c => c.element !== wearer.element).length);
  return effect;
}
