/**
 * damage-optimize.js — ダメージ計算ページの「聖遺物の最適化」（js/damage.js の後に読み込む）
 * ============================================================
 * 登録した聖遺物から、選んだ攻撃か、ローテーション（js/damage-rotation.js）の合計のダメージが一番高くなる5つを探す。武器、天賦、仲間、敵などは、ページで入力した内容を使う。
 * 組み合わせを探すのは js/damage-search.js（Web Worker）。ここでは、セットごとの計算の手順（program）を作って渡し、結果を並べる。
 * 結果のダメージは、ページと同じ calculate() で計算し直した値を出す。
 * 「チーム全体の合計」を比べるときの、仲間のダメージの計算は js/damage-optimize-team.js。
 * ============================================================
 */
const DamageOptimize = (() => {
  const STATS = ['hp', 'atk', 'def', 'em', 'er', 'cr', 'cd', 'bonus', 'phys', 'converted', 'heal']; // DamageSearch の能力値の並び
  const FROM  = { ...Object.fromEntries(STATS.map((s, i) => [s, i])), hp40: DamageSearch.HP40, erx: DamageSearch.ERX, ematk: DamageSearch.EM_ATK, healhp: DamageSearch.HEAL_HP };
  /** 攻撃1つだけのバフの並び。DamageSearch の extra と同じ */
  const PARTS = ['bonus', 'critRate', 'critDamage', 'flat', 'atk', 'defIgnore', 'defDown', 'resDown', 'reaction', 'baseBonus', 'up'];
  const MINIMUMS = [
    { key: 'er', label: '元素チャージ効率', percent: true }, { key: 'cr', label: '会心率', percent: true }, { key: 'em', label: '元素熟知' },
    { key: 'hp', label: 'HP上限' }, { key: 'atk', label: '攻撃力' }, { key: 'def', label: '防御力' },
  ];
  const KEEP = 5, SECONDS = 40;
  const TEAM_KEEP = 20, ROUNDS = 3; // チーム全体の合計は、手順で出す値が少しだけずれるので、多めに残して計算し直す

  /** 聖遺物とセットだけを変えて試す。source は、仲間への効果のもとになる、本人の戦闘中の能力値 */
  const attempt = (input, trial, run, source = current.fixedSource || current.mainSource) => tryPage({ ...current, trial, fixedSource: source, input: { ...current.input, statMode: 'auto', ...input } }, run);

  /* ── 計算の手順を作る ── */
  /** 選んだ攻撃と、そのダメージ */
  function targetOf(id, { hits, specials, reactions } = calculate(), shares = {}) {
    const [kind, name] = [id[0], id.slice(1)];
    if ('hxgm'.includes(kind)) return hits.filter(h => h.key === id).map(h => ({ kind: h.fixed ? 'f' : 'h', ...h }))[0]; // f は、能力値で変わらないダメージ
    if (kind === 's') return specials.filter(s => s.label === name).map(s => ({ ...s, kind, share: shares[name] ?? s.share }))[0];
    return reactions.filter(r => r.id === name).map(r => ({ ...r, kind }))[0];
  }
  /** 期待値が一番高い攻撃 */
  const strongest = ({ hits } = calculate()) => hits.filter(h => h.type !== 'gear').reduce((top, h) => (h.damage.average > top.damage.average ? h : top)).key;
  const valueOf = (target, crit) => (!target ? 0 : crit ? target.damage.crit : target.damage.average);

  /** 攻撃の元素に合うダメージバフの番号 */
  const bonusAt = element => FROM[element === current.char.element ? 'bonus' : element === 'physical' ? 'phys' : 'converted'];

  /** 能力値の名前を、[番号, 掛ける値] に直す。この攻撃に関係しないものは null */
  function statOf(to, target, base) {
    if (['hp', 'atk', 'def'].includes(to)) return [FROM[to], base[to]];
    if (['fhp', 'fatk', 'fdef'].includes(to)) return [FROM[to.slice(1)], 1];
    if (['em', 'er', 'cr', 'cd'].includes(to)) return [FROM[to], 1];
    if (target.kind !== 'h' || target.react) return null;
    const { char, input } = current;
    const kind = target.element === char.element ? char.element : target.element === 'physical' ? 'phys' : input.converted;
    return to === kind || (to === 'el' && kind !== 'phys') ? [bonusAt(target.element), 1] : null;
  }

  /** 能力値をもとにした量を、DamageSearch の amount の形にする。wide は、聖遺物で変わらない数値 */
  const amountOp = (b, wide) => ({
    from: FROM[b.from], over: b.over || 0, rate: b.value / (b.per || 1), floor: b.floor || 0,
    max: b.max === undefined ? Infinity : b.max * (b.maxOf in wide ? wide[b.maxOf] : 1),
    maxOf: b.max === undefined || !b.maxOf || b.maxOf in wide ? -1 : FROM[b.maxOf],
  });
  /** 手順のうち、キャラ画面の能力値を出すところ。聖遺物を足す前の数値と、画面の数値に入る変換 */
  function frameOf(target, minimums) {
    const { input, sheet } = current;
    const { raw } = sheet;
    const [base, cost] = [baseOf(current), burstCost(current.char)];
    const [forWeapon, forTalents] = DamagePanel.conversions(weaponOf(), Number(input.rank), activeTalents(current));
    return {
      start: Float64Array.from([raw.hp, raw.atk, raw.def, raw.em, raw.er / 100, raw.critRate / 100, raw.critDamage / 100, raw.bonus / 100, raw.physicalBonus / 100, raw.convertedBonus / 100, raw.heal / 100]),
      screen: [forWeapon, forTalents].map(bs => bs.map(b => [b, statOf(b.to, target, base)]).filter(([, s]) => s)
        .map(([b, [to, times]]) => ({ ...amountOp(b, { batk: base.atk, cost }), less: 0, to, times }))), // 戦闘中に増える分は無い
      minimums,
    };
  }

  /** 今の current（セットを試しているところ）で、target のダメージを出す手順を作る */
  function programOf(target, crit, minimums) {
    const { sheet, input } = current;
    const { list, base, cost } = activeBuffs();
    const isHit  = target.kind === 'h' && !target.react;
    const special = target.react || (target.kind === 's' && target.id);
    const wide   = { batk: base.atk, cost };
    // もとの元素熟知などのうち、ほかの能力値から決まった分は数えない効果がある（js/damage-gear.js の total）
    const derived = { em: 0, er: 0, cr: 0 };
    const uncounted = b => (DamageGear.readsPlain(b) && !b.source ? derived[b.from.replace('x', '')] : 0);
    const op = b => ({ ...amountOp(b, wide), over: (b.over || 0) + (b.inScreen ? 0 : uncounted(b)), less: b.inScreen ? uncounted(b) : 0 });
    const isFixed = b => !b.from || Boolean(b.source) || b.from in wide;
    const fixed   = b => (b.inScreen && !b.source ? 0 : DamageGear.amountOf(b, b.source || wide));

    /** バフの合計から、この攻撃に効く分を取り出す */
    const partsOf = buffs => {
      const { resDown, ...hit } = hitBuffs(buffs, special ? undefined : target.raw, target.element,
        isHit ? { type: target.type, label: target.label, category: categoryOf(target) } : {});
      const reaction = id => (buffs.add.react || 0) + (buffs.add[id] || 0);
      if (isHit) return { ...hit, resDown, reaction: reaction(input.reaction) };
      if (special) {
        const parts = DamageGear.forSpecial(buffs, [special, DamageCore.SPECIAL[special].group], { ...(target.react && target), element: target.element });
        return { ...parts, flat: parts.flat + (target.share === 1 ? parts.once : 0), resDown };
      }
      return { resDown, flat: (target.kind === 'r' && buffs.add[`+${target.id}`]) || 0, reaction: reaction(target.id), multiplier: 1 };
    };
    const only = (b, value) => (b.hit ? { add: {}, targeted: [{ hit: b.hit, to: b.to, value }] } : { add: { [b.to]: value }, targeted: [] });

    const combat = new Float64Array(STATS.length);
    const gains = [], own = [], factors = [], sums = { add: {}, targeted: [] };
    list.filter(b => b.to in derived && b.from && b.from !== 'batk' && isFixed(b)).forEach(b => { derived[b.to] += fixed(b); });
    // 本人の変換で増える元素熟知なども数えないので、それを足す前に、数えない効果を計算する
    const orderOf = b => (!DamageGear.isStat(b) || !DamageGear.readsPlain(b) ? 2 : ['em', 'er'].includes(b.to) ? 1 : 0);
    [...list].sort((a, b) => orderOf(a) - orderOf(b)).filter(b => b.to !== 'batk').forEach(b => { // 基礎攻撃力の分は、能力値の計算に入っている
      if (DamageGear.isStat(b)) {
        const [to, times] = statOf(b.to, target, base);
        if (isFixed(b)) combat[to] += fixed(b) * times;
        else gains.push({ ...op(b), to, times, minus: Boolean(b.inScreen) });
      } else if (b.light || !isFixed(b)) {
        const parts = partsOf(only(b, 1));
        const list  = PARTS.map((name, i) => [i, parts[name] || 0]).filter(([, v]) => v);
        const own1  = b.light ? op({ ...b.light, to: 'em' }) : { ...op(b), minus: Boolean(b.inScreen) }; // 画面の数値に入っている変換は、戦闘中に増えた分だけ
        if (list.length) own.push({ ...own1, parts: list });
        if (parts.multiplier !== 1) factors.push({ op: own1, key: !b.hit && b.to });
      } else if (b.hit) sums.targeted.push({ hit: b.hit, to: b.to, value: fixed(b) });
      else sums.add[b.to] = (sums.add[b.to] || 0) + fixed(b);
    });
    factors.forEach(f => { // 同じ種類の「本来の○%」は足し算
      f.plus = 1 + (f.key && sums.add[f.key] || 0);
      if (f.key) delete sums.add[f.key];
    });
    const parts = partsOf(sums);
    // ダメージ全体の倍率は、固定値や激化の加算にも掛かる
    const { final = 1 } = parts;
    const FLAT = PARTS.indexOf('flat');
    if (parts.flat) parts.flat *= final;
    own.forEach(o => { o.parts = o.parts.map(([i, v]) => [i, i === FLAT ? v * final : v]); });
    const terms = new Float64Array(STATS.length);
    if (target.terms) termsOf(target).forEach(([stat, rate]) => { terms[FROM[stat]] += rate; });
    const extra = Float64Array.from(PARTS, name => parts[name] || 0);
    if (target.fixed) extra[PARTS.indexOf('flat')] = target.fixed;

    const level    = limit(sheet.level, 1, 100);
    const reaction = isHit && DamageCore.REACTIONS[input.reaction];
    return {
      ...frameOf(target, minimums),
      kind: isHit ? 'hit' : special ? 'special' : 'reaction', crit: crit || Boolean(target.crit),
      bonusAt: isHit ? bonusAt(target.element) : FROM.bonus,
      combat, gains, own, factors, extra, terms,
      times: parts.multiplier * final,
      level: target.kind === 's' ? DamageCore.levelFactor(level) : 0,
      factor: target.react ? specialFactor(target.react) : target.kind === 'r' ? target.factor * DamageCore.levelFactor(level) : target.factor || 0,
      additive: final * (reaction?.additive?.[target.element] || 0) * DamageCore.levelFactor(level), amplify: reaction?.amplify?.[target.element] || 0,
      own100: level + 100, enemy100: limit(input.enemyLevel, 1, 200) + 100,
      resistance: resistanceOf(target.element, 0),
    };
  }
  /** 聖遺物1つの能力値 */
  function vectorOf(a, base) {
    const { char, input } = current;
    const v = new Float64Array(STATS.length);
    const bonus = { [char.element]: 'bonus', phys: 'phys', ...(input.converted !== char.element && { [input.converted]: 'converted' }) };
    const add = (stat, value) => {
      if (['hp', 'atk', 'def'].includes(stat)) v[FROM[stat]] += value * base[stat];
      else if (['fhp', 'fatk', 'fdef'].includes(stat)) v[FROM[stat.slice(1)]] += value;
      else if (['em', 'er', 'cr', 'cd', 'heal'].includes(stat)) v[FROM[stat]] += value;
      else if (bonus[stat]) v[FROM[bonus[stat]]] += value;
    };
    add(a.main, DamagePanel.mainValue(a));
    a.subs.forEach(([stat, value]) => add(stat, value / (DamagePanel.FLAT_STATS.has(stat) ? 1 : 100)));
    return v;
  }

  /* ── 比べるダメージ。攻撃1つか、ローテーションの合計 ── */
  const ROTATION = 'rotation';
  const { TEAM } = TeamOptimize;
  /**
   * @param {object} want - { target, rows: チーム全体の合計のときの、本人が与える分 }
   * @returns {object[]} { id, reaction, weight, share }。reaction が無ければ、ページで選んだ反応のまま
   */
  const rowsOf = ({ target: id, rows }) => (id === TEAM ? rows : id === ROTATION ? DamageRotation.rowsFor(current.char.id).map(({ key, reaction, count }) => ({ id: key, reaction, weight: count })) : [{ id, weight: 1 }]);
  const isSum  = id => id === ROTATION || id === TEAM;
  /** 比べる攻撃を1つずつ run(攻撃, 重み) に渡す。反応の選び方ごとに計算し直す */
  function eachTarget(want, run) {
    const rows = rowsOf(want);
    [...new Set(rows.map(r => r.reaction))].forEach(reaction => {
      const every = () => {
        const results = calculate();
        rows.filter(r => r.reaction === reaction).forEach(({ id, weight, share }) => {
          const target = targetOf(id, results, share ? { [id.slice(1)]: share } : want.shares);
          const reacts = !reaction || (target?.kind === 'h' && !target.react && reactsWith(reaction, target.element));
          if (target && reacts) run(target, isSum(want.target) ? weight * (target.times || 1) : 1);
        });
      };
      if (reaction === undefined || reaction === current.input.reaction) every();
      else tryPage({ ...current, input: { ...current.input, reaction } }, every);
    });
  }

  /** 何人かで起こす反応で、本人の分が合計に入る割合。聖遺物を外して計算すると変わるので、今の装備のときのものを使う */
  const sharesOf = () => Object.fromEntries(calculate().specials.map(s => [s.label, s.share]));

  /** 今の current での、比べるダメージ */
  function scoreOf(want) {
    let sum = 0;
    eachTarget(want, (target, times) => { sum += valueOf(target, want.crit) * times; });
    return sum;
  }

  /** 今の current での、比べるダメージを出す手順。倍率や固定値だけが違う攻撃は、1つの手順にまとめる */
  function programsOf(want, minimums) {
    const merged = new Map();
    eachTarget(want, (target, count) => {
      // 何人かで起こす反応は、本人の分が合計に入る割合だけを数える。過負荷などの会心は、能力値で変わらないので、ここで掛ける
      const times = count * (target.kind === 'r' ? valueOf(target, want.crit) / target.damage.normal : isSum(want.target) && target.share || 1);
      const p     = programOf(target, want.crit, minimums);
      const flat  = PARTS.indexOf('flat');
      const key   = JSON.stringify({ ...p, terms: 0, level: 0, extra: p.extra.map((v, i) => (i === flat ? 0 : v)) });
      const same  = merged.get(key) || { p, terms: p.terms.map(() => 0), level: 0, flat: 0, times: 0 };
      same.terms  = same.terms.map((v, i) => v + p.terms[i] * times);
      same.level += p.level * times;
      same.flat  += p.extra[flat] * times;
      same.times += times;
      merged.set(key, same);
    });
    return [...merged.values()].map(({ p, terms, level, flat, times }) => {
      if (times === 1) return p;
      const at = PARTS.indexOf('flat');
      return {
        ...p, terms, level, additive: p.additive * times, factor: p.kind === 'reaction' ? p.factor * times : p.factor,
        extra: p.extra.map((v, i) => (i === at ? flat : v)),
        own: p.own.map(op => ({ ...op, parts: op.parts.map(([i, v]) => [i, i === at ? v * times : v]) })),
      };
    });
  }

  /**
   * 探す内容を作る
   * @param {object} want - { target, crit, set1, set2, mains: { sands … }, minimums: { er … }, fixed: [部位], others: ほかのキャラの装備も使うか, grow: 最大まで強化した見込みで比べるか }
   * @param {object} [team] - チーム全体の合計を比べるとき { ...TeamOptimize.open の結果, center }
   * @returns {object|null} 聖遺物で変わらないダメージなら null
   */
  function problemOf(want, team) {
    const { char, input, mates } = current;
    // いっしょに戦う仲間の聖遺物を取ると、仲間のダメージが下がるので使わない
    const wornBy  = mates.filter(m => team && usesEquip(m.input)).flatMap(m => Object.values(m.input.equip));
    const taken   = want.others ? new Set(wornBy) : new Set([...usedByOthers(char.id), ...wornBy]);
    const minimum = MINIMUMS.filter(({ key }) => want.minimums[key] > 0).map(({ key, percent }) => [FROM[key], want.minimums[key] / (percent ? 100 : 1)]);
    const worn    = usesEquip(input) ? input.equip : {};
    const none    = { four: '', two: [] };
    const shares  = sharesOf();
    let teamOf;
    const program = trial => attempt({ artSource: 'equip', equip: {} }, trial, () => {
      const own = programsOf({ ...want, shares, rows: team?.center.own }, minimum);
      const { scale, curves } = teamOf?.(trial) || { scale: 0 };
      return scale > 0 ? [...own, { kind: 'team', ...frameOf({ kind: 'team' }, minimum), scale, curves }] : own;
    }, team?.center.source);
    const pool  = ArtifactStore.all().filter(a => {
      if (want.fixed.includes(a.slot)) return a.id === worn[a.slot];
      return !taken.has(a.id) && (!want.mains[a.slot] || a.main === want.mains[a.slot]);
    });
    const slots = attempt({ artSource: 'equip', equip: {} }, none, () => {
      const { base } = current.sheet;
      return ArtifactStore.SLOTS.map(slot => pool.filter(a => a.slot === slot).map(a => ({ id: a.id, set: a.set, v: vectorOf(want.grow ? DamagePanel.grown(a) : a, base) })));
    });

    if (team) {
      // 能力値の表の、聖遺物が無いときと、一番高いものを集めたとき（セットの分は、2つまで重なる）の数値
      const frame = two => attempt({ artSource: 'equip', equip: {} }, { four: '', two }, () => frameOf({ kind: 'team' }, minimum));
      const start = frame([]);
      const top   = start.start.slice();
      const ups   = [...new Set(pool.map(a => a.set))].filter(setOf).map(id => frame([id]).start);
      top.forEach((v, i) => {
        const [a = 0, b = 0] = ups.map(up => up[i] - v).sort((x, y) => y - x);
        top[i] += a + b + slots.reduce((sum, list) => sum + list.reduce((max, art) => Math.max(max, art.v[i]), 0), 0);
      });
      const [low, high] = [start.start, top].map(total => {
        const sheet = DamageSearch.screenOf(start, total);
        return Object.fromEntries(TeamOptimize.SOURCES.map(([key, stat, scale]) => [key, sheet[stat] * scale]));
      });
      teamOf = TeamOptimize.curvesFor(team, team.center, low, high);
    }
    const plain = program(none);
    if (!plain.length && !team) return null;

    const count = id => slots.filter(list => list.some(a => a.set === id)).length;
    const two   = id => ({ four: '', two: [id] });
    const plans = [];
    const put   = (programs, ...needs) => programs.length && plans.push({ programs, start: programs[0].start, needs });
    if (want.set1) {
      if (!want.set2 || want.set2 === want.set1) put(program({ four: want.set1, two: [want.set1] }), [want.set1, 4]);
      else put(program({ four: '', two: [want.set1, want.set2] }), [want.set1, 2], [want.set2, 2]);
    } else {
      put(plain);
      // 効果がこの攻撃に関係するセットだけを試す
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const ids  = [...new Set(pool.map(a => a.set))].filter(setOf);
      const pair = ids.filter(id => count(id) > 1).map(id => [id, program(two(id))]);
      const good = pair.filter(([, p]) => !same(p, plain));
      good.forEach(([id, p]) => put(p, [id, 2]));
      // 2つの効果がキャラ画面の能力値だけのセットは、手順は同じで、もとの能力値（start）だけが増える
      const onlyStart = new Set(good.map(([id]) => id).filter(id => !setOf(id).two.length));
      const programOfPair = ([a, p], [b, q]) => {
        if (!onlyStart.has(a) && !onlyStart.has(b)) return program({ four: '', two: [a, b] });
        const [other, up] = onlyStart.has(b) ? [p, q] : [q, p];
        const start = other[0].start.map((v, i) => v + up[0].start[i] - plain[0].start[i]);
        return other.map(x => ({ ...x, start }));
      };
      good.forEach((a, i) => good.slice(i + 1).forEach(b => put(programOfPair(a, b), [a[0], 2], [b[0], 2])));
      pair.filter(([id]) => count(id) > 3).forEach(([id, p]) => {
        const four = program({ four: id, two: [id] });
        if (!same(four, p)) put(four, [id, 4]);
      });
    }
    const fixed = plans.every(({ programs }) => programs.every(p => p.kind === 'team' && !p.curves.length && p.scale === programs[0].scale));
    if (!plans.length || (fixed && new Set(plans.map(p => p.programs[0].scale)).size < 2)) return null;
    return { slots, plans };
  }

  /** ほかのキャラが装備している聖遺物。ダメージ計算で装備を選んだキャラはその内容、ほかは読み込んだときの持ち主で決める */
  function usedByOthers(id) {
    const builds = Object.fromEntries(characters.filter(c => c.id !== id).map(c => [c.id, load(`gw_damage_${c.id}`)]).filter(([, b]) => b?.artSource === 'equip'));
    const own    = usesEquip(current.input) ? Object.values(current.input.equip) : [];
    return new Set([
      ...Object.values(builds).flatMap(b => Object.values(b.equip || {})),
      ...ArtifactStore.all().filter(a => a.owner && a.owner !== id && !builds[a.owner]).map(a => a.id),
    ].filter(a => a && !own.includes(a)));
  }

  const isGrowing = a => a.level < DamagePanel.MAX_LEVEL[a.rarity];

  /* ── 画面 ── */
  let worker = null, task = null; // task は、探している間だけある印
  const stop = () => { worker?.terminate(); worker = task = null; };

  const option = (value, label, selected) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;
  const field  = (label, inner, wide = false) => `<label class="dmg-field${wide ? ' dmg-field--wide' : ''}"><span class="dmg-field__label">${label}</span>${inner}</label>`;
  const select = (name, inner) => `<select class="dmg-input dmg-select" name="${name}">${inner}</select>`;

  function targetOptions({ selected, team = false, results = calculate() } = {}) {
    const { hits, specials, reactions } = results;
    const group = (label, items) => (items.length ? `<optgroup label="${label}">${items.map(([id, name]) => option(id, name, selected)).join('')}</optgroup>` : '');
    const rotation = [
      ...(DamageRotation.rowsFor(current.char.id).length ? [[ROTATION, `${current.char.name}のローテーションの合計`]] : []),
      ...(team && DamageRotation.rows().length ? [[TEAM, 'チーム全体のローテーションの合計']] : []),
    ];
    return group('ローテーション', rotation) + GROUP_NAMES.map(name => group(name, hits.filter(h => groupOf(h) === name).map(h => [h.key, h.label]))).join('')
      + group('月反応・星反応のダメージ（起こした人の合計）', specials.map(s => [`s${s.label}`, s.label])) + group('反応だけのダメージ', reactions.map(r => [`r${r.id}`, r.name]));
  }

  /**
   * 「最適化」の画面に出す
   * @param {HTMLElement} body
   * @param {string} [wanted] - 最初に選んでおく攻撃
   */
  function show(body, wanted) {
    const { char, input } = current;
    const key  = `gw_optimize_${char.id}`;
    const best = strongest();
    const old  = { target: best, crit: false, set1: '', set2: '', mains: {}, minimums: {}, fixed: [], others: true, grow: false, ...load(key) };
    if (wanted) old.target = wanted;
    if (old.target === TEAM ? !DamageRotation.rows().length : old.target === ROTATION ? !rowsOf(old).length : !targetOf(old.target)) old.target = best;
    const all  = ArtifactStore.all();
    const worn = usesEquip(input) ? equippedOf(input) : [];
    body.innerHTML = !all.length ? `
      <p class="dmg-hint">登録した聖遺物の中から、ダメージが一番高くなる組み合わせを探します。先に、手持ちの聖遺物を登録してください。</p>
      <button type="button" class="relic-btn relic-btn--main opt-start" data-action="import">UIDや画像から読み込む</button>` : `
      <form class="opt-form" autocomplete="off">
        <p class="dmg-hint">登録した${all.length}個の聖遺物から、ダメージが一番高くなる${char.name}の組み合わせを探します。武器や仲間、敵などは、ほかの画面で選んだ内容を使います。</p>
        <div class="dmg-fields">
          ${field('ダメージを上げたいもの', select('target', targetOptions({ selected: old.target, team: true })), true)}
          ${field('比べる数値', select('crit', option('', '期待値（会心率を考えた平均）', '') + option('1', '会心が出たとき', old.crit ? '1' : '')), true)}
          ${field('聖遺物のセット', select('set1', option('', '指定なし（全部から探す）', old.set1) + ArtifactUI.setOptions(old.set1, s => all.some(a => a.set === s.id))), true)}
          ${field('そろえ方', select('set2', option('', '4つそろえる', old.set2) + `<optgroup label="2つずつそろえる">${
            sets.filter(s => all.some(a => a.set === s.id)).map(s => option(s.id, `＋${s.name}`, old.set2)).join('')}</optgroup>`), true)}
        </div>
        <p class="dmg-hint" data-team hidden>「ローテーション」で並べた、チーム全員の攻撃の合計が一番高くなる、${char.name}の聖遺物を探します。${char.name}の元素熟知などで仲間が強くなる分や、仲間にも効くセット効果も数えます。仲間が装備している聖遺物は使いません。</p>
        <details class="opt-more"${Object.values(old.mains).some(Boolean) || Object.values(old.minimums).some(Boolean) || old.fixed.length || !old.others ? ' open' : ''}>
          <summary>条件を付ける</summary>
          <h3 class="dmg-effects__title">メインステータス</h3>
          <div class="dmg-fields">${DamagePanel.PIECES.map(({ key: slot, label, mains }) => field(label, select(slot,
            option('', '指定なし', '') + mains.filter(m => all.some(a => a.slot === slot && a.main === m)).map(m => option(m, ArtifactUI.statName(m), old.mains[slot])).join('')))).join('')}</div>
          <h3 class="dmg-effects__title">最低限ほしい能力値</h3>
          <p class="dmg-hint">キャラ画面に出る数値です。空のままなら、気にせずに探します。</p>
          <div class="dmg-fields">${MINIMUMS.map(({ key: stat, label, percent }) => field(label, `<span class="dmg-field__box">
            <input type="number" inputmode="decimal" step="any" min="0" class="dmg-input" name="min-${stat}" value="${old.minimums[stat] || ''}">${percent ? '<span class="dmg-field__unit">%</span>' : ''}</span>`)).join('')}</div>
          ${worn.length ? `<h3 class="dmg-effects__title">今の装備から変えない部位</h3>
          <div class="opt-fixed">${worn.map(a => `<label class="dmg-check"><input type="checkbox" name="fixed" value="${a.slot}"${old.fixed.includes(a.slot) ? ' checked' : ''}> ${PIECE_SLOTS[a.slot].name}</label>`).join('')}</div>` : ''}
          <label class="dmg-check"><input type="checkbox" name="alone"${old.others ? '' : ' checked'}> ほかのキャラが装備しているものは使わない</label>
        </details>
        ${all.some(isGrowing) ? `<label class="dmg-check opt-grow"><input type="checkbox" name="grow"${old.grow ? ' checked' : ''}> 強化途中の聖遺物も、最大まで強化した見込みで比べる</label>` : ''}
        <button type="submit" class="relic-btn relic-btn--main opt-start">探す</button>
        <p class="relic-form__error" role="alert"></p>
        <div class="opt-results" aria-live="polite"></div>
      </form>`;
    const form = body.querySelector('form');
    if (!form) return;
    const { elements } = form;
    const update = () => {
      elements.set2.closest('label').hidden = !elements.set1.value;
      form.querySelector('[data-team]').hidden = elements.target.value !== TEAM;
    };
    elements.set1.addEventListener('change', update);
    elements.target.addEventListener('change', update);
    update();
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (task) { // 探している間は「やめる」ボタンになっている
        stop();
        finish(form, '');
        return;
      }
      const want = {
        target: elements.target.value, crit: Boolean(elements.crit.value), set1: elements.set1.value, set2: elements.set1.value && elements.set2.value,
        mains: Object.fromEntries(DamagePanel.PIECES.map(p => [p.key, elements[p.key].value])),
        minimums: Object.fromEntries(MINIMUMS.map(m => [m.key, Number(elements[`min-${m.key}`].value) || 0])),
        fixed: [...form.querySelectorAll('[name="fixed"]:checked')].map(el => el.value), others: !elements.alone.checked,
        grow: Boolean(elements.grow?.checked),
      };
      save(key, want);
      start(form, want);
    });
  }

  function finish(form, message) {
    const button = form.querySelector('.opt-start');
    button.textContent = '探す';
    form.querySelector('.relic-form__error').textContent = message;
    form.querySelector('.opt-progress')?.remove();
  }

  /** 別の Web Worker で探す */
  const searchIn = (problem, keep, seconds, onRate) => new Promise((resolve, reject) => {
    worker = new Worker('js/damage-search.js');
    worker.onmessage = ({ data: { rate, done } }) => {
      if (!done) { onRate(rate); return; }
      worker.terminate();
      resolve(done);
    };
    worker.onerror = e => reject(new Error(e.message));
    worker.postMessage({ ...problem, keep, seconds });
  });

  async function start(form, want) {
    const box = form.querySelector('.opt-results');
    finish(form, '');
    box.innerHTML = '<div class="opt-progress"><progress max="1"></progress><span>探しています…</span></div>';
    box.scrollIntoView({ block: 'nearest' });
    form.querySelector('.opt-start').textContent = 'やめる';
    const mine   = task = {};
    const isOver = () => task !== mine;
    const onRate = rate => { const bar = form.querySelector('.opt-progress progress'); if (bar) bar.value = rate; };
    // 計算の手順を作るのに少しかかるので、「探しています」を先に表示させる
    const show = () => new Promise(resolve => { setTimeout(resolve, 50); });
    try {
      await show();
      const found = isOver() ? null : await (want.target === TEAM ? searchTeam(want, isOver, onRate, show) : searchOwn(want, onRate));
      if (isOver()) return;
      stop();
      finish(form, !found ? (want.target === TEAM ? 'チーム全体のダメージは、このキャラの聖遺物では変わりません。' : 'この攻撃は、今の設定では計算できません。')
        : found.rows.length ? '' : '条件に合う組み合わせがありませんでした。最低限ほしい能力値やセットの指定をゆるめてください。');
      if (found) showResults(box, want, found);
    } catch (e) {
      if (isOver()) return;
      console.error('[damage-optimize.js]', e);
      stop();
      finish(form, '探せませんでした。ページを読み込み直してください。');
    }
  }

  /** 今の装備。見込みで比べるときは、今の装備も最大まで強化した見込みにする */
  const isGrown = want => want.grow && usesEquip(current.input) && equippedOf(current.input).some(isGrowing);

  /** @returns {object|null} { now: 今の装備でのダメージ, rows: 見つかった組み合わせ, complete: 最後まで探せたか } */
  async function searchOwn(want, onRate) {
    const problem = problemOf(want);
    if (!problem) return null;
    const { results, complete } = await searchIn(problem, KEEP, SECONDS, onRate);
    return { now: { damage: isGrown(want) ? attempt({ grown: true }, null, () => scoreOf(want)) : scoreOf(want) }, rows: rank(results, want), complete };
  }

  /** チーム全体の合計。見つかった一番良い装備を基準にして探し直し、一番良いものが変わらなくなったら終わる */
  async function searchTeam(want, isOver, onRate, show) {
    const team  = await TeamOptimize.open(want.crit);
    const until = Date.now() + SECONDS * 1000;
    const worn  = isGrown(want) ? { equip: current.input.equip, grown: true } : null;
    const all   = new Map();
    let center = worn, complete = true, rows = [];
    for (let round = 0; round < ROUNDS; round++) {
      if (isOver()) return null;
      const problem = problemOf(want, { ...team, center: TeamOptimize.centerOf(team, center) });
      if (!problem) return null;
      const found = await searchIn(problem, TEAM_KEEP, Math.max(5, (until - Date.now()) / 1000), rate => onRate((round + rate) / ROUNDS));
      complete = found.complete;
      await show();
      if (isOver()) return null;
      const fresh = found.results.filter(({ ids }) => !all.has(ids.join('|')));
      rank(fresh, want, equip => TeamOptimize.score(team, { equip, grown: want.grow })).forEach(row => all.set(row.key, row));
      const best = rows[0];
      rows = [...all.values()].sort((a, b) => b.damage - a.damage);
      // 手順の値が計算し直した値と同じなら、基準を変えても結果は変わらない
      const exact = found.results.every(({ ids, damage }) => Math.abs(all.get(ids.join('|')).damage / damage - 1) < 1e-4);
      if (!rows.length || exact || !complete || rows[0] === best) break;
      center = { equip: rows[0].equip, grown: want.grow };
    }
    return { now: TeamOptimize.score(team, worn), rows: rows.slice(0, KEEP), complete };
  }

  /** 見つかった組み合わせを、ページと同じ計算で確かめて、ダメージの高い順に並べる */
  function rank(results, want, score = () => ({ damage: scoreOf(want) })) {
    return results.map(({ ids }) => {
      const equip = Object.fromEntries(ArtifactStore.SLOTS.map((slot, i) => [slot, ids[i]]).filter(([, id]) => id));
      return attempt({ artSource: 'equip', equip, grown: want.grow }, null, () => ({
        key: ids.join('|'), equip, sheet: current.sheet, worn: equippedOf({ ...current.input, grown: false }), sets: equippedSets(current.input), ...score(equip),
      }));
    }).sort((a, b) => b.damage - a.damage);
  }

  function showResults(box, want, { now: { damage: now, chars: shares }, rows, complete }) {
    const grown  = isGrown(want);
    const gainOf = (value, old) => `${value < old ? '−' : '+'}${Math.abs((value / old - 1) * 100).toFixed(1)}%`;
    const setName = id => setOf(id)?.name;
    const same = equip => usesEquip(current.input) && ArtifactStore.SLOTS.every(slot => (current.input.equip[slot] || null) === (equip[slot] || null));
    box.innerHTML = `
      ${rows.length ? `<p class="dmg-hint">今の${usesEquip(current.input) ? '装備' : '入力'}${grown ? 'を最大まで強化した見込み' : ''}では <strong>${number(now)}</strong> です。${want.grow ? '聖遺物は、サブステータスが平均どおりに伸びたものとして計算しています。装備した後の画面では、今のレベルのダメージに戻ります。' : ''}${current.input.effectStart ? 'セットの効果は、条件をほぼすべて満たしたものとして計算しています。' : '条件付きのセットの効果は、オンにしたものだけを計算に入れています。'}</p>` : ''}
      ${complete ? '' : '<p class="dmg-hint">組み合わせがとても多いため、途中で打ち切りました。もっと高い組み合わせが残っているかもしれません。セットやメインステータスを指定すると、最後まで探せます。</p>'}
      ${rows.map(({ equip, damage, chars, sheet, worn, sets: { four, two } }, i) => `
        <section class="opt-result">
          <div class="opt-result__head"><span class="opt-result__rank">${i + 1}</span><b>${number(damage)}</b>
            ${now > 0 ? `<span class="opt-result__gain${damage < now - 0.5 ? ' is-down' : ''}">${same(equip) ? '今の装備' : gainOf(damage, now)}</span>` : ''}</div>
          <p class="opt-result__sets">${four ? `${setName(four)}（4つ）` : two.length ? two.map(id => `${setName(id)}（2つ）`).join('、') : 'セット効果なし'}</p>
          <p class="opt-result__stats">${[['HP', 'hp'], ['攻撃力', 'atk'], ['防御力', 'def'], ['元素熟知', 'em']].filter(([, k]) => k === 'atk' || k === 'em' || current.usesStat(k)).map(([n, k]) => `<span>${n} ${number(sheet[k])}</span>`).join('')}${
            [['会心率', 'critRate'], ['会心ダメージ', 'critDamage'], ['元素チャージ', 'er']].map(([n, k]) => `<span>${n} ${sheet[k].toFixed(1)}%</span>`).join('')}</p>
          ${chars ? `<p class="opt-result__stats">${Object.entries(chars).map(([id, value]) => `<span>${nameOf(id)} ${number(value)}${shares[id] > 0 && Math.abs(value / shares[id] - 1) >= 5e-4 ? `（${gainOf(value, shares[id])}）` : ''}</span>`).join('')}</p>` : ''}
          <details${i ? '' : ' open'}><summary>聖遺物を見る</summary><div class="relic-list">${worn.map(a => `<div class="relic">${ArtifactUI.cardHTML(a)}</div>`).join('')}</div></details>
          ${want.grow && worn.some(isGrowing) ? `<p class="dmg-hint">強化が必要: ${worn.filter(isGrowing).map(a => `${PIECE_SLOTS[a.slot].name}（今は+${a.level}）`).join('、')}</p>` : ''}
          ${same(equip) ? '' : `<button type="button" class="relic-btn${i ? '' : ' relic-btn--main'}" data-wear="${i}">これを装備する</button>`}
        </section>`).join('')}`;
    box.querySelectorAll('[data-wear]').forEach(button => button.addEventListener('click', () => {
      change({ statMode: 'auto', artSource: 'equip', equip: rows[button.dataset.wear].equip });
      openPage('relic', true);
    }));
    box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  return { FROM, targetOptions, sharesOf, show, stop, attempt, problemOf, programOf, programsOf, targetOf, strongest, valueOf, scoreOf, vectorOf, rank, searchTeam, ROTATION, TEAM };
})();
