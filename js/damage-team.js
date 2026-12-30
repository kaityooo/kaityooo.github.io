/**
 * damage-team.js — ダメージ計算ページの「チーム」欄（js/damage.js より先に読み込む）
 * ============================================================
 * 仲間3人の装備や天賦のうち、チームやほかのキャラに効くもの（who が team か others の効果）と、
 * 元素共鳴、月兆・満照、極星フィールドの効果を集める。計算は js/damage-gear.js。
 * 仲間のレベルや装備は、そのキャラ自身のページの入力（gw_damage_{id}）と同じもの。ここで変えると、そのキャラのページも変わる。
 * 仲間としての設定（gw_damage_mate_{id}）には、効果のオンオフ、拡散の元素、自分で入力した能力値だけを保存する。
 * 仲間の能力値は、本人の効果と、チームのほかの人からもらう効果を足した、戦闘中の数値を計算する（fillSources）。
 * ============================================================
 */
const MATE_SLOTS = [0, 1, 2];
const FULL_TEAM  = 4;
const MATE_STATS = [
  { key: 'hp', label: 'HP上限' }, { key: 'atk', label: '攻撃力' }, { key: 'def', label: '防御力' }, { key: 'em', label: '元素熟知' },
  { key: 'critRate', label: '会心率', percent: true }, { key: 'er', label: '元素チャージ効率', percent: true },
];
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

/* ── 仲間の読み込みと保存 ── */
const mateKey = id => `gw_damage_mate_${id}`;

/** キャラのページの入力。saved は保存した内容。まだ入力していないキャラは、初めて開いたときと同じ装備にする */
function buildOf(char, data, saved) {
  const start = { ...defaults(char), ...DamagePanel.defaults(data, char.element) };
  // 自動の計算や初期値の設定ができる前に保存した内容は、そのときの決まりのまま使う
  if (saved) return { ...start, statMode: 'manual', effectStart: true, ...saved };
  wearOwned(start, char.id);
  return start;
}

/** 仲間の計算に使う入力。own は本人のページの入力、extra は仲間としての設定 */
const mateInput = (own, extra) => ({ ...own, effects: {}, spread: '', typed: {}, ...extra });

/** read は、保存した内容を読む関数。保存したチームを計算するときは、そのチームの内容から読む（js/damage-saved.js） */
async function loadMate(id, index, read = load) {
  if (!id || !characters.some(c => c.id === id)) return null;
  const [char, data] = await characterData(id);
  const own = buildOf(char, data, read(`gw_damage_${id}`));
  return { index, char, data, own, input: mateInput(own, read(mateKey(id))) };
}

/** 選んだ仲間を読み込む。読み込めなかった仲間は外す */
async function loadMates(ids, mainId, read) {
  const mates = await Promise.all(MATE_SLOTS.map(i => (ids[i] && ids[i] !== mainId && ids.indexOf(ids[i]) === i
    ? loadMate(ids[i], i, read).catch(e => { console.error('[damage-team.js]', e); return null; }) : null)));
  return mates.filter(Boolean);
}

/** 仲間としての設定の名前。ほかは、本人のページの入力 */
const MATE_KEYS = ['effects', 'spread', 'typed'];
function saveMate(mate, values) {
  Object.assign(mate.input, values);
  mate.sheet = null; // 能力値を計算し直す
  const extra = Object.entries(values).filter(([key]) => MATE_KEYS.includes(key));
  if (extra.length) save(mateKey(mate.char.id), { ...load(mateKey(mate.char.id)), ...Object.fromEntries(extra) });
  if (extra.length === Object.keys(values).length) return;
  Object.assign(mate.own, Object.fromEntries(Object.entries(values).filter(([key]) => !MATE_KEYS.includes(key))));
  save(`gw_damage_${mate.char.id}`, splitInput(mate.own).own);
}

/** 仲間としての設定に、レベルや装備も入っていたころの内容を、本人のページの入力に移す。どちらも直した内容を返す */
function splitOldMate(id, build, mate) {
  const moved = ['constellation', 'rank', 'weapon', 'upgraded', 'normalLevel', 'skillLevel', 'burstLevel'].filter(key => key in (mate || {}) && mate[key] !== '');
  const typed = Object.fromEntries(MATE_STATS.filter(({ key }) => key in (mate || {})).map(({ key }) => [key, mate[key]]));
  if (!moved.length && !Object.keys(typed).length && !mate?.set1) return [build, mate];
  const own = build ? { ...build } : { statMode: 'auto', effectStart: Defaults.get().effectStart, artSource: 'standard' };
  if (!build) wearOwned(own, id);
  moved.forEach(key => { own[key] = mate[key]; });
  if (mate.set1 && !usesEquip(own)) Object.assign(own, { set1: mate.set1, set2: '' });
  return [own, { ...Object.fromEntries(Object.entries(mate).filter(([key]) => MATE_KEYS.includes(key))), ...(Object.keys(typed).length && { typed: { ...typed, ...mate.typed } }) }];
}
function migrateMates() {
  characters.forEach(({ id }) => {
    const [build, mate] = [load(`gw_damage_${id}`), load(mateKey(id))];
    const [own, extra]  = splitOldMate(id, build, mate);
    if (extra === mate) return;
    save(`gw_damage_${id}`, own);
    save(mateKey(id), extra);
  });
  const teams = load('gw_teams');
  if (!teams) return;
  let changed = false;
  teams.forEach(t => t.members.forEach(id => {
    const [own, extra] = splitOldMate(id, t.builds[id], t.mates?.[id]);
    if (extra === t.mates?.[id]) return;
    t.builds[id] = own;
    t.mates[id] = extra;
    changed = true;
  }));
  if (changed) save('gw_teams', teams);
}

/* ── 仲間の効果 ── */
const isTeamBuff  = b => Boolean(b.who);
const teamBuffsOf = effects => effects.flatMap(e => e.buffs.filter(isTeamBuff));
/** 命ノ星座と、任務で解放される効果の設定で、使える効果や攻撃か */
const isUnlocked    = ({ cons = 0, until, upgrade }, input) => cons <= input.constellation && !(until <= input.constellation)
  && (upgrade === undefined || upgrade === input.upgraded);
const activeTalents = ({ data, input }) => data.effects.filter(e => isUnlocked(e, input));
const activeHits    = ({ data, input }) => data.hits.filter(h => isUnlocked(h, input));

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
const STAT_KEYS = { hp: ['hp', 'fhp'], atk: ['atk', 'fatk', 'batk'], def: ['def', 'fdef'], em: ['em'], critRate: ['cr'], er: ['er'] };
/** 能力値の表の数値を、計算に使う単位（割合は 0.466 のような数）にする */
const plainStats = sheet => ({
  hp: sheet.hp, atk: sheet.atk, def: sheet.def, em: Math.max(0, sheet.em), er: sheet.er / 100, critRate: sheet.critRate / 100, critDamage: sheet.critDamage / 100,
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
  const teamRows = DamageBuffs.activeOf({ buffs: (page.buffs || []).filter(r => r.team) });
  const ownRows  = DamageBuffs.activeOf({ buffs: (page.buffs || []).filter(r => !r.team) });
  all.forEach(m => { m.source = { batk: baseOf(m).atk }; });
  all.forEach(m => {
    const others = all.filter(x => x !== m);
    const seen   = { char: m.char, data: m.data, input: m.input, mates: others, buffs: [], teamInput: page.input };
    others.forEach(x => { x.converted = spreadOf(x, m.char); });
    withPage(seen, () => {
      const gears = [...m.gears, ...others.flatMap(x => x.gears.map(gear => ({ ...gear, mate: x }))), { id: 'team', effects: resonances(all) }];
      m.boosts = DamageGear.effectsOf(gears, m.char, [], isSheetBuff, e => !e.label || countOf(withTeamCount(e, seen)) > 0)
        .map(e => withTeamCount(e, seen)).map(e => ({ ...e, rank: rankOf(e), count: e.label && countOf(e), levels: (e.mate || m).levels, giver: e.mate }));
    });
    m.rows = [...teamRows, ...(m === main ? ownRows : DamageBuffs.activeOf({ buffs: m.input.buffs || [] }))].filter(isSheetBuff);
  });
  mates.forEach(mate => { mate.converted = spreadOf(mate, page.char); });
  const typed = m => Object.fromEntries(MATE_STATS.filter(({ key }) => Number.isFinite(m.input.typed?.[key])).map(({ key, percent }) => [key, m.input.typed[key] / (percent ? 100 : 1)]));
  const totalOf = (m, keep = () => true) => DamageGear.total(
    [...DamageGear.resolve(m.boosts.map(e => ({ ...e, source: e.giver?.source })), m.levels, 0).filter(keep), ...m.rows], plainStats(m.sheet), baseOf(m));
  const sumOf    = (m, keep) => totalOf(m, keep).stats;
  const constant = b => !b.from || b.from === 'batk';
  // 1回目は、ほかの人の能力値で量が決まる効果の無い数値。2回目は、その数値で決まる効果も足す
  const first = all.map(m => {
    const { em, er, critRate } = sumOf(m, b => constant(b) || b.inScreen);
    return { ...sumOf(m, b => constant(b) || !b.source), ...typed(m), plain: { em, er, critRate, ...typed(m) } };
  });
  all.forEach((m, i) => { m.source = first[i]; });
  // 聖遺物の最適化で試しているときは、表示中の聖遺物のときの数値のままにする（仲間を通して変わる分は小さく、計算の手順に入れられないため）
  if (page.fixedSource) main.source = page.fixedSource;
  else page.mainSource = main.source;
  const second = all.map((m, i) => ({ ...sumOf(m), ...typed(m), plain: first[i].plain }));
  mates.forEach(mate => { mate.source = second[all.indexOf(mate)]; });
  if (page.fixedSource) return; // 表は、画面に出すときだけ要る
  main.source = second[0];
  all.forEach(m => {
    const { stats, add } = totalOf(m);
    m.after = sheetAfter(m, { ...stats, ...typed(m) }, add);
  });
  page.after = main.after;
  page.team  = all;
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
    // light は、本人の能力値で量が変わるときの決まり方。floor は仲間の分（聖遺物の最適化で使う）
    const [stat, per, value] = MOONLIGHT[char.element];
    const light = !data.moonsign && { from: stat, per, value, max: MOONLIGHT_MAX, floor: Math.max(0, ...others.filter(m => m.char !== char).map(lightOf)) };
    effects.push(teamEffect({ label: '月兆キャラ以外がスキルか爆発を使った後', src: '月兆・満照', light, buffs: [['lunar', Math.max(...others.map(lightOf))]] }));
  }
  if (polestar) {
    effects.push({ hidden: true, buffs: [['cryo', polestar.bonus], ['electro', polestar.bonus], ['res.phys', polestar.physical]].map(([to, v]) => ({ to, v: [v] })) });
  }
  return { id: 'team', effects };
}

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
  }
  const wearer   = mate?.char || char;
  const team     = [char, ...mates.map(m => m.char)];
  const [, names, kind] = label.match(/([炎水風雷草氷岩](?:・[炎水風雷草氷岩])*)元素の(キャラ|仲間)の数/) || [];
  if (names) return first(team.filter(c => names.includes(ELEMENT_NAMES[c.element]) && ((kind === 'キャラ' && !label.includes('以外')) || c !== wearer)).length);
  if (label.startsWith('チームの元素タイプの種類')) return first(new Set(team.map(c => c.element)).size);
  if (label.startsWith('元素が違う仲間')) return first(team.filter(c => c.element !== wearer.element).length);
  return effect;
}

/* ── 画面 ── */
const mateSelect = (mate, key, label, inner) => `
  <label class="dmg-field dmg-field--wide">
    <span class="dmg-field__label">${label}</span>
    <select class="dmg-input dmg-select" data-mate="${mate.index}" data-key="${key}">${inner}</select>
  </label>`;
const optionHTML = (value, name, selected) => `<option value="${value}"${selected ? ' selected' : ''}>${name}</option>`;

/** 仲間の効果の量を決めている能力値 */
function mateStats(mate) {
  const used = new Set(current.effects.filter(e => e.mate === mate).flatMap(e => e.buffs.map(DamageGear.sourceStat)));
  if (used.has('cr')) used.add('critRate');
  if (current.effects.some(e => e.src === '月兆・満照') && !mate.data.moonsign) used.add(MOONLIGHT[mate.char.element][0]);
  return MATE_STATS.filter(({ key }) => used.has(key));
}
/** 仲間の効果の量を決めている能力値を上げる効果。本人のものは、オンとオフを選べるようにする */
function boostsOf(mate) {
  const keys = new Set(mateStats(mate).map(({ key }) => key));
  mate.boosts.filter(e => !e.giver).flatMap(e => e.buffs).filter(b => b.from).forEach(b => { // 元素熟知から決まる攻撃力など
    const to = Object.keys(STAT_KEYS).find(key => STAT_KEYS[key].includes(b.to));
    if (keys.has(to) && STAT_KEYS[DamageGear.sourceStat(b)]) keys.add(DamageGear.sourceStat(b));
  });
  const targets = new Set([...keys].flatMap(key => STAT_KEYS[key]));
  return mate.boosts.filter(e => e.buffs.some(b => targets.has(b.to)));
}
/** 本人だけに効く、オンとオフを選ぶ効果。仲間に効く効果と同じ条件のものは、そちらの欄で選ぶ */
const selfRows = mate => boostsOf(mate).filter(e => !e.giver && e.gear !== 'team' && e.label && !current.effects.some(x => x.mate === mate && x.key === e.key))
  .map(e => ({ ...e, mate }));

const statText = (value, percent) => (percent ? `${(value * 100).toFixed(1)}` : number(value));
/** チームのほかの人や元素共鳴から受け取っているバフ。[どこから, 何が上がるか] の一覧 */
function receivedOf(member) {
  return member.boosts.filter(e => (!e.label || e.count) && (e.giver || e.gear === 'team')).map(e => {
    const gear = [...weapons, ...sets].find(g => g.id === e.gear);
    // ほかの元素のダメージバフは、受け取っても変わらないので出さない
    const text = e.buffs.filter(b => b.to !== 'mul' && (!CONVERTIBLE.concat('anemo', 'dendro', 'geo').includes(b.to) || b.to === member.char.element))
      .map(b => DamageGear.describe(b, b.lv ? e.levels[b.lv] : e.rank, (e.label && e.count) || e.max || 1, e.giver?.char.name)).filter(Boolean).join('、');
    return [`${e.giver ? `${e.giver.char.name}の` : ''}${gear ? `「${gear.name}」` : e.src}`, text];
  }).filter(([, text]) => text);
}

/* ── 4人のステータスの表 ── */
const TEAM_ROWS = [
  ['hp', 'HP'], ['atk', '攻撃力'], ['def', '防御力'], ['em', '元素熟知'], ['critRate', '会心率', true], ['critDamage', '会心ダメ', true], ['er', 'チャージ', true], ['bonus', '元素ダメ', true], ['dmg', '与ダメ', true],
];
/** 数値と、キャラ画面から増えた分 */
const gainText = (before, after, percent) => {
  const gain = after - before;
  if (Math.abs(gain) < (percent ? 0.05 : 0.5)) return '';
  return `${gain > 0 ? '+' : '-'}${percent ? `${Math.abs(gain).toFixed(1)}` : number(Math.abs(gain))}`;
};
function teamTableHTML() {
  if (!current.mates.length) return '';
  const { team } = current;
  const received = team.map(m => [m, receivedOf(m)]).filter(([, list]) => list.length);
  return `
    <section class="dmg-panel">
      <h2 class="section-title">バフを受け取った後のステータス</h2>
      <p class="dmg-hint">小さい数字は、キャラ画面の数値から増えた分です。仲間のアイコンを押すと、そのキャラのダメージに切り替わります。</p>
      <table class="dmg-table team-stats">
        <thead><tr><td></td>${team.map(({ char, index }) => {
          const face = `<span class="team-icon">${itemImageHTML(char.image.replace('images/', 'images/small/'), '', '👤')}</span><span>${char.name}</span>`;
          return `<th scope="col">${index < 0 ? `<span class="team-stats__face is-active">${face}</span>`
            : `<button type="button" class="team-stats__face" data-action="swap" data-mate="${index}" aria-label="${char.name}のダメージに切り替える">${face}</button>`}</th>`;
        }).join('')}</tr></thead>
        <tbody>${TEAM_ROWS.filter(([key]) => key !== 'dmg' || team.some(m => m.after.dmg)).map(([key, label, percent]) => `
          <tr><th scope="row">${label}</th>${team.map(({ sheet, after }) => {
            const gain = key === 'dmg' ? '' : gainText(sheet[key], after[key], percent);
            return `<td>${percent ? `${after[key].toFixed(1)}%` : number(after[key])}${gain ? `<span class="team-stats__gain">${gain}</span>` : ''}</td>`;
          }).join('')}</tr>`).join('')}</tbody>
      </table>
      ${received.length ? `
        <details class="team-received"${current.openReceived ? ' open' : ''}>
          <summary>受け取っているバフを見る</summary>
          ${received.map(([{ char }, list]) => `
            <h3 class="dmg-effects__title">${char.name}</h3>
            <ul>${list.map(([from, text]) => `<li>${from}<span>${text}</span></li>`).join('')}</ul>`).join('')}
        </details>` : ''}
    </section>`;
}

/** 仲間のレベルと装備を1行にしたもの */
function mateSummary({ input, sheet, gears }) {
  const names = gears.filter(g => g.id !== 'char').map(g => {
    const weapon = weapons.find(w => w.id === g.id);
    return weapon ? `${weapon.name}${weapon.single ? '' : `（精錬${input.rank}）`}` : `${sets.find(s => s.id === g.id).name}${input.set2 || (usesEquip(input) && !equippedSets(input).four) ? '2' : '4'}セット`;
  });
  return [`Lv.${Math.round(sheet.level)}`, Number(input.constellation) ? `第${input.constellation}重` : '無凸', ...names].join('、');
}

/** 仲間の欄の HTML にする。同じ名前の欄が表示中のキャラにもあるので、印を付ける */
const markMate = (html, index) => html.replace(/ data-(key|roll|source|equip)=/g, ` data-mate="${index}" data-$1=`);

/** 仲間のレベル、武器、聖遺物、天賦。表示中のキャラと同じことを変えられる */
function mateBuildHTML(mate) {
  const { index, char, data, input } = mate;
  const weapon  = weaponOf(mate);
  const levels  = ['normal', 'skill', 'burst'].filter(type => maxOf(type, data) > 1);
  const byGroup = (list, name) => options([5, 4, 3, 2, 1].map(r => ({ label: `★${r}`, items: list.filter(x => x.rarity === r).map(x => [x.id, name(x)]) })).filter(g => g.items.length));
  const setList = byGroup(sets, s => s.name);
  const worn    = usesEquip(input);
  return markMate(`
    <div class="dmg-fields">
      ${selectHTML('constellation', '命ノ星座', [0, 1, 2, 3, 4, 5, 6].map(n => optionHTML(n, n ? `第${n}重まで解放` : 'なし（無凸）')).join(''))}
      ${levels.map(type => `
        <label class="dmg-field">
          <span class="dmg-field__label">${TYPE_NAMES[type]}のLv.</span>
          <select class="dmg-input dmg-select" data-key="${type}Level">${Array.from({ length: maxOf(type, data) }, (_, i) => optionHTML(i + 1, i + 1)).join('')}</select>
        </label>`).join('')}
      ${selectHTML('weapon', '武器', `<option value="">なし</option>${byGroup(weapons.filter(w => w.type === char.weapon), w => w.name)}`)}
      ${weapon && !weapon.single ? selectHTML('rank', '精錬ランク', [1, 2, 3, 4, 5].map(n => optionHTML(n, n)).join('')) : ''}
      ${worn ? '' : selectHTML('set1', '聖遺物', `<option value="">なし</option>${setList}`)}
      ${worn || !input.set1 ? '' : selectHTML('set2', 'もう1つのセット（2つずつのとき）', `<option value="">なし（4つとも同じセット）</option>${setList}`)}
      ${data.effects.some(e => e.upgrade) ? `
        <label class="dmg-check"><input type="checkbox" data-key="upgraded"> 任務で解放される「${UPGRADE_NAMES[data.upgrade]}」の効果を入れる</label>` : ''}
    </div>
    ${input.statMode === 'auto' ? panelHTML(mate) : `
      <p class="dmg-hint">${char.name}のページで入力した、キャラ画面の数値を使っています。レベルと装備から計算することもできます。</p>
      <button type="button" class="relic-btn dmg-mate__wide" data-action="mateAuto" data-mate="${index}">レベルと装備から計算する</button>`}`, index);
}

function mateHTML(mate) {
  const { index, char } = mate;
  const effects = current.effects.filter(e => e.mate === mate);
  const stats   = mateStats(mate);
  const own     = selfRows(mate);
  const spreads = teamBuffsOf(mate.gears.flatMap(g => g.effects)).some(b => /^(conv|res\.converted)$/.test(b.to));
  current.rows.push(...own);
  return `
    <details class="dmg-mate__body" data-open="${index}"${current.closedMates.has(char.id) ? '' : ' open'}>
      <summary>${char.name}の設定と効果<span class="dmg-mate__count">${effects.length}件</span></summary>
      <details class="dmg-mate__build" data-build="${index}"${current.openBuilds.has(char.id) ? ' open' : ''}>
        <summary><span><b>レベルと装備を変える</b><span class="dmg-mate__now" data-summary="${index}">${mateSummary(mate)}</span></span></summary>
        <p class="dmg-hint">ここで変えると、${char.name}のページの入力も変わります。</p>
        ${mateBuildHTML(mate)}
      </details>
      ${spreads ? `<div class="dmg-fields">${mateSelect(mate, 'spread', '元素変化・拡散の元素', CONVERTIBLE.map(e => optionHTML(e, ELEMENT_NAMES[e], e === mate.converted)).join(''))}</div>` : ''}
      <table class="dmg-table dmg-sheet">${SHEET_HEAD}<tbody data-sheet="${index}">${sheetHTML(mate)}</tbody></table>
      <h3 class="dmg-effects__title">${current.char.name}に与える効果</h3>
      <ul class="dmg-effects">${effects.map(effectRow).join('')}</ul>
      ${hintsHTML([!effects.length && `${current.char.name}のダメージに足す効果はありません。`])}
      ${own.length ? `
        <h3 class="dmg-effects__title">${char.name}の能力値を上げる効果</h3>
        <ul class="dmg-effects">${own.map(effectRow).join('')}</ul>` : ''}
      ${stats.length ? `
        <details class="dmg-mate__typed" data-typing="${index}"${current.openTyped.has(char.id) || stats.some(({ key }) => Number.isFinite(mate.input.typed[key])) ? ' open' : ''}>
        <summary>バフ込みの能力値を自分で入力する</summary>
        <p class="dmg-hint">自動の計算が実際と違うときに使います。空にすると、自動の計算に戻ります。</p>
        <div class="dmg-fields">${stats.map(({ key, label, percent }) => `
          <label class="dmg-field">
            <span class="dmg-field__label">${label}</span>
            <span class="dmg-field__box">
              <input type="number" inputmode="decimal" step="any" min="0" data-mate="${index}" data-typed="${key}" class="dmg-input" value="${mate.input.typed[key] ?? ''}" placeholder="自動 ${statText(mate.source[key], percent)}">
              ${percent ? '<span class="dmg-field__unit">%</span>' : ''}
            </span>
          </label>`).join('')}</div>
        </details>` : ''}
      <button type="button" class="relic-btn dmg-mate__wide" data-action="swap" data-mate="${index}">同じチームで${char.name}のダメージを見る</button>
    </details>`;
}

/** 仲間の能力値の表示を、今の計算に合わせる。入力の途中で欄を作り直さないためのもの */
function updateMates() {
  current.mates.forEach(mate => {
    const find = selector => $('dmgTeam').querySelector(selector);
    const summary = find(`[data-summary="${mate.index}"]`);
    if (!summary) return;
    summary.textContent = mateSummary(mate);
    const table = find(`[data-sheet="${mate.index}"]`);
    if (table) table.innerHTML = sheetHTML(mate);
    MATE_STATS.forEach(({ key, percent }) => {
      const input = find(`[data-typed="${key}"][data-mate="${mate.index}"]`);
      if (input) input.placeholder = `自動 ${statText(mate.source[key], percent)}`;
    });
  });
}

/** 仲間を表示中のキャラにして、今のキャラを仲間にする。place は、切り替えたあとに見せる所 */
async function swapMate(mate, place = 'dmgContent') {
  const { char, mates } = current;
  const team = MATE_SLOTS.map(i => (i === mate.index ? char.id : mates.find(m => m.index === i)?.char.id || ''));
  saveInput();
  save(`gw_damage_${mate.char.id}`, { ...splitInput(mate.own).own, team });
  await selectCharacter(mate.char.id);
  $(place).scrollIntoView();
}

function renderTeam() {
  const { char, input, mates, effects } = current;
  const shared = effects.filter(e => e.gear === 'team' && !e.hidden);
  current.rows = [...effects]; // 画面に出ている効果。仲間の本人だけに効く効果は、この後ろに足す
  $('dmgTeam').innerHTML = `
    ${MATE_SLOTS.map(i => {
      const mate = mates.find(m => m.index === i);
      return `
        <div class="dmg-mate">
          <label class="dmg-field">
            <span class="dmg-field__label">${i + 1}人目の仲間</span>
            <select class="dmg-input dmg-select" data-slot="${i}">
              <option value="">なし</option>${characterOptions(c => c.id !== char.id && !mates.some(m => m !== mate && m.char.id === c.id))}
            </select>
          </label>
          ${mate ? mateHTML(mate) : ''}
        </div>`;
    }).join('')}
    ${shared.length ? `<h3 class="dmg-effects__title">チーム全体の効果</h3><ul class="dmg-effects">${shared.map(effectRow).join('')}</ul>` : ''}`;
  $('dmgTeam').querySelectorAll('[data-slot]').forEach(el => { el.value = mates.find(m => m.index === Number(el.dataset.slot))?.char.id || ''; });
  $('dmgTeam').querySelectorAll('[data-open]').forEach(el => el.addEventListener('toggle', () => {
    const { id } = mates.find(m => m.index === Number(el.dataset.open)).char;
    current.closedMates[el.open ? 'delete' : 'add'](id);
  }));
  $('dmgTeam').querySelectorAll('[data-build]').forEach(el => el.addEventListener('toggle', () => {
    current.openBuilds[el.open ? 'add' : 'delete'](mates.find(m => m.index === Number(el.dataset.build)).char.id);
  }));
  $('dmgTeam').querySelectorAll('[data-typing]').forEach(el => el.addEventListener('toggle', () => {
    current.openTyped[el.open ? 'add' : 'delete'](mates.find(m => m.index === Number(el.dataset.typing)).char.id);
  }));
  mates.forEach(mate => $('dmgTeam').querySelectorAll(`[data-key][data-mate="${mate.index}"]`).forEach(el => {
    if (el.dataset.key === 'spread') return;
    if (el.type === 'checkbox') el.checked = mate.input[el.dataset.key];
    else el.value = mate.input[el.dataset.key];
  }));
}

/** 仲間を選び直したとき */
let mateRequest = 0;
async function onMateSelect(el) {
  const mine = ++mateRequest;
  const page = current;
  const team = MATE_SLOTS.map(i => (i === Number(el.dataset.slot) ? el.value : page.mates.find(m => m.index === i)?.char.id || ''));
  page.input.team = team;
  saveInput();
  const mates = await loadMates(team, page.char.id);
  if (mine !== mateRequest || page !== current) return; // 読み込み中に選び直したとき
  page.mates = mates;
  DamageBuffs.onTeamChange();
  saveInput();
  renderInputs();
  renderResults();
}
