/**
 * damage-search.js — ダメージが一番高くなる聖遺物の組み合わせを探す（画面とは別の Web Worker で動く。js/damage-optimize.js から使う）
 * ============================================================
 * 能力値は、[HP, 攻撃力, 防御力, 元素熟知, 元素チャージ効率, 会心率, 会心ダメージ,
 *   キャラの元素のダメージバフ, 物理ダメージバフ, 変化した元素のダメージバフ] の10個の数にして扱う。
 * 聖遺物1つも同じ10個の数で、キャラの分に5つを足すと合計になる。
 * セットごとに、能力値からダメージを出す計算の手順（program）を、js/damage-optimize.js が js/damage.js と同じ内容で作る。
 * ローテーションの合計のように、いくつかの攻撃を足したダメージを比べるときは、program が2つ以上になる。
 * チーム全体の合計を比べるときは、仲間の分を、能力値ごとの折れ線の掛け算で表した program（kind が team）も加える（js/damage-optimize-team.js）。
 *
 * 探し方: 部位ごとの候補から、能力値ごとに一番高い値を集めた「実際には無い理想の5つ」のダメージを上限とする。
 * 上限が、もう見つかっている組み合わせに届かなければ、その候補の中は調べない。届くときは、候補を2つに分けてくり返す。
 * どの能力値も、増えてダメージが下がることはないので、見落としは無い。
 * 理想の5つは実際よりかなり強いので、ダメージの対数を能力値の1次式で上から押さえた上限（linearBound）も使う。
 * こちらは「会心率も会心ダメージも一番」のような無理な組み合わせを数えないので、候補をずっと早く減らせる。
 * program が2つ以上のときは、1つずつの上限の1次式を、合計の上限になる1次式1つにまとめる（combine）。
 * ============================================================
 */
const DamageSearch = (() => {
  const SIZE = 11;
  const [HP, ATK, DEF, EM, ER, CR, CD] = [0, 1, 2, 3, 4, 5, 6]; // 7〜9 はダメージバフ。攻撃の元素で、どれを使うかが決まる（program の bonusAt）
  const HEAL = 10; // 与える治療効果
  /** 能力値をもとにした量。0〜10 は能力値そのもの */
  const HP40 = 11, ERX = 12, EM_ATK = 13, HEAL_HP = 14;

  const now    = new Float64Array(SIZE); // 計算中の能力値
  const sheet  = new Float64Array(SIZE); // キャラ画面の能力値
  const before = new Float64Array(SIZE);
  const extra  = new Float64Array(11);   // この攻撃だけのバフ。並びは js/damage-optimize.js の PARTS

  function read(stats, from) {
    if (from < SIZE) return stats[from];
    if (from === HP40) return Math.max(0, stats[HP] - 40000);
    if (from === ERX) return Math.max(0, stats[ER] - 1);
    return from === EM_ATK ? stats[EM] * stats[ATK] : stats[HEAL] * stats[HP];
  }
  let record = null; // 変換のもとの量を書き留める先（survey で使う）
  /** less は、もとの量のうち数えない分 */
  function amount(op, stats, less = 0) {
    if (record) record[op.n] = read(stats, op.from);
    const value = Math.max(0, read(stats, op.from) - less - op.over) * op.rate;
    return Math.max(op.floor, Math.min(value, op.maxOf < 0 ? op.max : op.max * stats[op.maxOf]));
  }

  const resistance = res => (res < 0 ? 1 - res / 2 : res < 0.75 ? 1 - res : 1 / (1 + 4 * res));

  /** 折れ線の高さ。両端の外は、端の値のまま */
  function heightOf({ xs, ys }, x) {
    const last = xs.length - 1;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[last]) return ys[last];
    let i = 1;
    while (xs[i] < x) i++;
    return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  }
  /** 折れ線の from から to までを、上から押さえる凸な折れ線 */
  function hullOf(curve, from, to) {
    const points = [[from, heightOf(curve, from)], ...curve.xs.map((x, i) => [x, curve.ys[i]]).filter(([x]) => x > from && x < to), ...(to > from ? [[to, heightOf(curve, to)]] : [])];
    const kept = [];
    points.forEach(p => {
      while (kept.length > 1) {
        const [[ax, ay], [bx, by]] = kept.slice(-2);
        if ((by - ay) * (p[0] - ax) > (p[1] - ay) * (bx - ax)) break;
        kept.pop();
      }
      kept.push(p);
    });
    return { xs: kept.map(p => p[0]), ys: kept.map(p => p[1]) };
  }

  /**
   * @param {object} p - 計算の手順
   * @param {Float64Array} total - キャラと聖遺物5つの能力値の合計
   * @returns {number} ダメージ。ほしい能力値に届かなければ -1
   */
  function evaluate(p, total) {
    now.set(total);
    for (const list of p.screen) { // キャラ画面の数値に入る変換
      if (!list.length) continue;
      before.set(now);
      for (const op of list) now[op.to] += amount(op, before) * op.times;
    }
    if (!record) for (const [stat, value] of p.minimums) if (now[stat] < value - 1e-9) return -1;
    sheet.set(now);
    if (p.kind === 'team') {
      let damage = p.scale;
      for (const curve of p.curves) damage *= heightOf(curve, now[curve.stat]);
      return damage;
    }
    for (let i = 0; i < SIZE; i++) now[i] += p.combat[i];
    for (const op of p.gains) now[op.to] += (amount(op, now, op.less) - (op.minus ? amount(op, sheet) : 0)) * op.times;

    extra.set(p.extra);
    for (const op of p.own) {
      const value = amount(op, op.onSheet ? sheet : now, op.less) - (op.minus ? amount(op, sheet) : 0);
      for (const [part, times] of op.parts) extra[part] += value * times;
    }
    const [bonus, critRate, critDamage, flat, atk, defIgnore, defDown, resDown, reaction, base, up] = extra;
    let times = p.times;
    for (const { op, plus } of p.factors) times *= plus + amount(op, now);

    const em  = Math.max(0, now[EM]);
    const res = resistance(p.resistance - resDown);
    if (p.kind === 'reaction') return (p.factor * (1 + 16 * em / (em + 2000) + reaction) + flat) * res;

    const { terms } = p;
    let normal = p.level + terms[HP] * now[HP] + terms[ATK] * (now[ATK] + atk) + terms[DEF] * now[DEF] + terms[EM] * now[EM];
    if (p.kind === 'special') {
      normal = (normal * p.factor * times * (1 + base) * (1 + 6 * em / (em + 2000) + bonus) + flat) * (1 + up) * res;
    } else {
      normal = normal * times + flat;
      if (p.additive) normal += p.additive * (1 + 5 * em / (em + 1200) + reaction);
      if (p.amplify) normal *= p.amplify * (1 + 2.78 * em / (em + 1400) + reaction);
      normal *= (1 + now[p.bonusAt] + bonus) * p.own100 / (p.own100 + p.enemy100 * (1 - Math.min(1, defDown)) * (1 - Math.min(1, defIgnore))) * res;
    }
    const rate = p.crit ? 1 : Math.min(1, Math.max(0, now[CR] + critRate));
    return normal * (1 + rate * (now[CD] + critDamage));
  }

  /** キャラ画面の能力値 */
  function screenOf(p, total) {
    evaluate({ ...p, minimums: [], kind: 'team', scale: 0, curves: [] }, total);
    return Array.from(sheet);
  }

  /** いくつかの手順のダメージの合計 */
  function evaluateAll(programs, total) {
    let sum = 0;
    for (const p of programs) {
      const damage = evaluate(p, total);
      if (damage < 0) return -1;
      sum += damage;
    }
    return sum;
  }

  /* ── ダメージの対数を、上に凸の関数で押さえる ── */
  /** 候補の能力値の下限と上限での、変換のもとの量など（program ごとに持つ）。relaxed が使う */
  let low, high;
  function survey(p, total, to) {
    record = to.source;
    evaluate(p, total);
    record = null;
    if (p.kind === 'team') { to.sheet = now.slice(); return; }
    const [, critRate, critDamage, flat, , defIgnore, defDown, resDown, reaction] = extra;
    to.rate = p.crit ? 1 : Math.min(1, Math.max(0, now[CR] + critRate));
    to.minus = now[CR] + critRate < 0; // 会心率が下がる珊瑚宮心海など
    to.cd   = now[CD] + critDamage;
    to.flat = flat + (p.additive ? p.additive * (1 + 5 * now[EM] / (now[EM] + 1200) + reaction) : 0);
    to.defense = p.own100 / (p.own100 + p.enemy100 * (1 - Math.min(1, defDown)) * (1 - Math.min(1, defIgnore)));
    to.resistance = resistance(p.resistance - resDown);
  }
  const plainStat = from => (from === HP40 ? HP : from === ERX ? ER : from);
  /** 変換で増える量。上に凸でなくなるところ（「○を超えた分」の境目など）は、上限の値で押さえる */
  function relaxedAmount(op, stats) {
    const { from, over, rate, floor, max, maxOf, n } = op;
    const fold = from === EM_ATK || from === HEAL_HP || ((over > 0 || from >= SIZE) && low.source[n] <= over) || (floor > 0 && (low.source[n] - over) * rate < floor);
    const value = fold ? Math.max(floor, Math.max(0, high.source[n] - over) * rate)
      : ((from === HP40 ? stats[HP] - 40000 : from === ERX ? stats[ER] - 1 : stats[from]) - over) * rate;
    return Math.min(value, maxOf < 0 ? Math.max(floor, max) : max * stats[maxOf]);
  }
  /** 画面の数値に入っている変換が、戦闘中に増える量 */
  const relaxedGain = (op, stats) => (op.minus ? op.rate * (stats[plainStat(op.from)] - (op.less || 0) - sheet[plainStat(op.from)]) : relaxedAmount(op, stats));

  /** ln(e^g + flat) を、g の1次式で上から押さえる */
  function chord(g, flat, from, to) {
    if (!flat) return g;
    const [a, b] = [Math.log(Math.exp(from) + flat), Math.log(Math.exp(to) + flat)];
    return to - from < 1e-12 ? b : a + (b - a) * (g - from) / (to - from);
  }

  /** evaluate の対数以上で、上に凸の関数。inner なら、固定値を足す前の対数だけを返す */
  function relaxed(p, total, inner = false) {
    now.set(total);
    for (const list of p.screen) {
      if (!list.length) continue;
      before.set(now);
      for (const op of list) now[op.to] += relaxedAmount(op, before) * op.times;
    }
    if (p.kind === 'team') {
      let g = Math.log(p.scale);
      p.curves.forEach((curve, i) => { g += Math.log(heightOf(high.hulls[i], now[curve.stat])); });
      return g;
    }
    sheet.set(now);
    for (let i = 0; i < SIZE; i++) now[i] += p.combat[i];
    for (const op of p.gains) now[op.to] += relaxedGain(op, now) * op.times;
    extra.set(p.extra);
    for (const op of p.own) {
      const value = op.onSheet ? relaxedAmount(op, sheet) : relaxedGain(op, now);
      for (const [part, times] of op.parts) extra[part] += value * times;
    }
    const [bonus, critRate, critDamage, flat, atk, , , , reaction, base, up] = extra;
    const em = now[EM], { terms } = p;
    if (p.kind === 'reaction') return Math.log((p.factor * (1 + 16 * em / (em + 2000) + reaction) + flat) * high.resistance);
    const sum = p.level + terms[HP] * now[HP] + terms[ATK] * (now[ATK] + atk) + terms[DEF] * now[DEF] + terms[EM] * now[EM];
    let result;
    if (p.kind === 'special' || p.factors.length) {
      let g = Math.log(sum * p.times);
      for (const { op, plus } of p.factors) g += Math.log(plus + relaxedAmount(op, now));
      if (p.kind === 'special') g += Math.log(p.factor * (1 + base) * (1 + 6 * em / (em + 2000) + bonus));
      if (inner) return g;
      result = chord(g, high.flat, low.inner, high.inner);
    } else result = Math.log(sum * p.times + flat + (p.additive ? p.additive * (1 + 5 * em / (em + 1200) + reaction) : 0));
    if (p.kind === 'special') result += Math.log(1 + up);
    else {
      result += Math.log((1 + now[p.bonusAt] + bonus) * high.defense);
      if (p.amplify) result += Math.log(p.amplify * (1 + 2.78 * em / (em + 1400) + reaction));
    }
    // 会心率×会心ダメージは、候補の範囲で成り立つ1次式（マコーミックの不等式）で押さえる
    const rate = p.crit ? 1 : low.minus ? high.rate : Math.min(1, now[CR] + critRate);
    const cd   = now[CD] + critDamage;
    const crit = Math.min(high.rate * cd + rate * low.cd - high.rate * low.cd, low.rate * cd + rate * high.cd - low.rate * high.cd);
    return result + Math.log(high.resistance * (1 + crit));
  }

  /** ダメージか、ほしい能力値に関係する能力値の番号 */
  function usedStats(programs) {
    const used = new Set();
    const mark = op => {
      const from = { [HP40]: [HP], [ERX]: [ER], [EM_ATK]: [EM, ATK], [HEAL_HP]: [HEAL, HP] }[op.from] || [op.from];
      [...from, ...(op.maxOf < 0 ? [] : [op.maxOf])].forEach(s => used.add(s));
    };
    programs.forEach(p => {
      p.minimums.forEach(([s]) => used.add(s));
      if (p.kind === 'team') {
        p.curves.forEach(c => used.add(c.stat));
        for (let i = 0; i < 3; i++) p.screen.flat().forEach(op => { if (used.has(op.to)) mark(op); });
        return;
      }
      p.terms.forEach((t, s) => t && used.add(s));
      if (p.kind !== 'reaction') { used.add(CD); if (!p.crit) used.add(CR); }
      if (p.kind === 'hit') used.add(p.bonusAt);
      if (p.kind !== 'hit' || p.additive || p.amplify) used.add(EM);
      [...p.own, ...p.factors.map(f => f.op)].forEach(mark);
      for (let i = 0; i < 3; i++) [...p.gains, ...p.screen.flat()].forEach(op => { if (used.has(op.to)) mark(op); });
    });
    return [...used].sort((a, b) => a - b);
  }

  /** keep 個以上の聖遺物に、関係する能力値の全部で負けているものは、上位に入らないので外す */
  function strongest(list, used, keep) {
    const kept = [];
    const sum  = a => used.reduce((all, s) => all + a.v[s] / (s === HP ? 5000 : s === EM ? 190 : s === ATK || s === DEF ? 500 : 0.5), 0);
    list.map(a => [sum(a), a]).sort((x, y) => y[0] - x[0]).forEach(([, a]) => {
      let better = 0;
      for (const b of kept) if (used.every(s => b.v[s] >= a.v[s]) && ++better >= keep) return;
      kept.push(a);
    });
    return kept;
  }

  /**
   * @param {object[][]} slots - 部位ごとの候補 [{ id, set, v: 能力値 }]。候補の無い部位は空でよい
   * @param {object[]} plans   - 試すセット { programs, start: キャラの能力値, needs: [[セットの id, 個数]] }
   * @param {object} options   - { keep: 上位いくつまで残すか, deadline: 打ち切る時刻, onProgress }
   * @returns {{ results: [{ ids, plan, damage }], complete: boolean }}
   */
  function search(slots, plans, { keep = 5, deadline = Infinity, onProgress = () => {} } = {}) {
    plans.forEach(({ programs }) => programs.forEach(p => [...p.screen.flat(), ...(p.gains || []), ...(p.own || []), ...(p.factors || []).map(f => f.op)].forEach((op, n) => { op.n = n; })));
    const used  = usedStats(plans.flatMap(p => p.programs));
    const empty = { id: null, set: '', v: new Float64Array(SIZE) };
    /** 能力値ごとの、一番高い値と低い値 */
    const box = list => {
      const top = Float64Array.from(list[0].v), min = Float64Array.from(list[0].v);
      for (const { v } of list) for (let i = 0; i < SIZE; i++) { if (v[i] > top[i]) top[i] = v[i]; if (v[i] < min[i]) min[i] = v[i]; }
      return { list, top, min };
    };
    const cache = new Map();
    const boxOf = (slot, set) => {
      const key = `${slot}|${set}`;
      if (!cache.has(key)) {
        const list = strongest(set ? slots[slot].filter(a => a.set === set) : slots[slot], used, keep);
        cache.set(key, list.length ? box(list) : set ? null : box([empty]));
      }
      return cache.get(key);
    };

    const found = []; // ダメージの高い順に keep 個まで
    const seen  = new Map();
    let floor = 0;
    const add = (damage, items, plan) => {
      const key = items.map(a => a.id).join('|');
      const old = seen.get(key);
      if (old) {
        if (old.damage >= damage) return;
        found.splice(found.indexOf(old), 1);
      }
      const row = { damage, plan, key, ids: items.map(a => a.id) };
      seen.set(key, row);
      found.splice(found.filter(r => r.damage >= damage).length, 0, row);
      if (found.length > keep) seen.delete(found.pop().key);
      floor = found.length < keep ? 0 : found[keep - 1].damage;
    };

    const total = new Float64Array(SIZE);
    const sumUp = (start, boxes, side) => {
      for (let i = 0; i < SIZE; i++) total[i] = start[i] + boxes[0][side][i] + boxes[1][side][i] + boxes[2][side][i] + boxes[3][side][i] + boxes[4][side][i];
      return total;
    };
    const bound = ({ programs, start }, boxes) => evaluateAll(programs, sumUp(start, boxes, 'top'));

    /**
     * 1次式の上限で、上位に届かない聖遺物を候補から外す
     * @returns {object[]|null} 残った候補。どの組み合わせも届かなければ null
     */
    const point = new Float64Array(SIZE);
    const STEP  = [1, 0.1, 0.1, 0.01, 1e-5, 1e-5, 1e-5, 1e-5, 1e-5, 1e-5];
    /** point での接線 { at: 接点での高さ, slope }。上に凸の関数なので、どこでも接線より下にある */
    function tangent(p) {
      ({ low, high } = p);
      const at = relaxed(p, point), slope = new Float64Array(SIZE);
      for (const s of used) {
        const middle = point[s];
        point[s] = middle + STEP[s];
        const up = relaxed(p, point);
        point[s] = middle - STEP[s];
        slope[s] = (up - relaxed(p, point)) / (2 * STEP[s]);
        point[s] = middle;
      }
      return { at, slope };
    }
    /**
     * 1つずつの接線 Li から、合計の対数を押さえる1次式を作る
     * 合計 = e^c × Σ e^(Li - c)。c は Li の平均なので、Li - c は候補の範囲であまり変わらず、e^ を弦（1次式）で押さえても差が小さい
     */
    function combine(lines, boxes) {
      const top   = Math.max(...lines.map(l => l.at));
      const share = lines.map(l => Math.exp(l.at - top));
      const all   = share.reduce((a, b) => a + b, 0);
      const slope = new Float64Array(SIZE);
      let at = 0;
      lines.forEach((l, i) => {
        at += l.at * share[i] / all;
        for (const s of used) slope[s] += l.slope[s] * share[i] / all;
      });
      const middle = at, center = slope.slice(), chords = [];
      let sum = 0; // 弦の合計の、point での値
      for (const l of lines) {
        const rest = l.at - middle;
        let from = rest, to = rest;
        for (const s of used) { const move = (l.slope[s] - center[s]) * point[s]; from -= move; to -= move; }
        const diff = new Float64Array(SIZE);
        for (const s of used) { diff[s] = l.slope[s] - center[s]; const base = diff[s] * start[s]; from += base; to += base; }
        for (const { list } of boxes) {
          let min = Infinity, max = -Infinity;
          for (const { v } of list) {
            let g = 0;
            for (const s of used) g += diff[s] * v[s];
            if (g < min) min = g;
            if (g > max) max = g;
          }
          from += min; to += max;
        }
        const rate = to - from < 1e-9 ? Math.exp(to) : (Math.exp(to) - Math.exp(from)) / (to - from);
        sum += (to - from < 1e-9 ? Math.exp(to) + rate * (rest - to) : Math.exp(from) + rate * (rest - from));
        chords.push([rate, diff]);
      }
      if (!(sum > 0)) return { at: NaN, slope };
      for (const [rate, diff] of chords) for (const s of used) slope[s] += rate * diff[s] / sum;
      return { at: middle + Math.log(sum), slope };
    }

    let start; // 調べているセットの、キャラの能力値
    function linearBound(plan, boxes) {
      const { programs } = plans[plan];
      ({ start } = plans[plan]);
      const min = sumUp(start, boxes, 'min').slice(), top = sumUp(start, boxes, 'top').slice();
      if (evaluateAll(programs, top) <= 0) return null;
      const active = programs.filter(p => evaluate(p, top) > 0);
      for (const p of active) {
        low  = p.low  = { source: [] };
        high = p.high = { source: [] };
        survey(p, min, low);
        survey(p, top, high);
        if (p.kind === 'team') { high.hulls = p.curves.map(c => hullOf(c, low.sheet[c.stat], high.sheet[c.stat])); continue; }
        high.inner = relaxed(p, top, true);
        low.inner  = Math.max(high.inner - 50, relaxed(p, min, true)); // 0 の対数を避ける。ここまで低い組み合わせは、どうせ上位に入らない
      }
      for (let i = 0; i < SIZE; i++) point[i] = (min[i] + top[i]) / 2;
      let next = boxes;
      for (let round = 0; round < 3; round++) {
        const lines = active.map(tangent);
        const { at, slope } = lines.length > 1 ? combine(lines, next) : lines[0];
        let height = at;
        for (const s of used) height += slope[s] * (start[s] - point[s]);
        if (!Number.isFinite(height)) return next; // 押さえられない形なら、ほかの方法に任せる
        const gain  = a => { let g = 0; for (const s of used) g += slope[s] * a.v[s]; return g; };
        const gains = next.map(b => b.list.map(gain));
        const best  = gains.map(g => g.reduce((k, v, i) => (v > g[k] ? i : k), 0));
        const max   = height + gains.reduce((all, g, i) => all + g[best[i]], 0);
        // 接線の上で一番高い5つは、実際にも高いことが多いので、計算しておく
        const chosen = best.map((k, i) => next[i].list[k]);
        for (let i = 0; i < SIZE; i++) point[i] = start[i] + chosen[0].v[i] + chosen[1].v[i] + chosen[2].v[i] + chosen[3].v[i] + chosen[4].v[i];
        const damage = evaluateAll(programs, point);
        if (damage > floor) add(damage, chosen, plan);
        const need = Math.log(floor) - 1e-6; // 1e-6 は計算の誤差の分
        if (max <= need) return null;
        next = next.map((b, i) => {
          const list = b.list.filter((a, k) => max - gains[i][best[i]] + gains[i][k] > need);
          return list.length === b.list.length ? b : box(list);
        });
      }
      return next;
    }

    // 「この部位はこのセット」の決め方ごとに分けて、上限の高い順に調べる
    const tasks = [];
    plans.forEach(({ needs }, plan) => {
      const place = (slot, rest, sets) => {
        const missing = rest.reduce((all, [, n]) => all + n, 0);
        if (missing > 5 - slot) return;
        if (slot === 5) {
          const boxes = sets.map((set, i) => boxOf(i, set));
          if (boxes.some(b => !b)) return;
          const max = bound(plans[plan], boxes);
          if (max > 0) tasks.push({ plan, boxes, max });
          return;
        }
        rest.forEach(([set, n], i) => { if (n) place(slot + 1, rest.map((r, j) => (i === j ? [set, n - 1] : r)), [...sets, set]); });
        if (missing < 5 - slot) place(slot + 1, rest, [...sets, '']);
      };
      place(0, needs, []);
    });
    tasks.sort((a, b) => b.max - a.max);

    let stopped = false, count = 0;
    const sums = Array.from({ length: 5 }, () => new Float64Array(SIZE));
    const items = [];
    /** 候補が少なくなったら、全部の組み合わせを計算する */
    function every(plan, boxes, slot) {
      const from = slot ? sums[slot - 1] : plans[plan].start;
      const to   = sums[slot];
      for (const a of boxes[slot].list) {
        for (let i = 0; i < SIZE; i++) to[i] = from[i] + a.v[i];
        items[slot] = a;
        if (slot < 4) every(plan, boxes, slot + 1);
        else {
          const damage = evaluateAll(plans[plan].programs, to);
          if (damage > floor) add(damage, items, plan);
        }
      }
    }
    function explore(plan, boxes, max) {
      if (stopped || max <= floor) return;
      if ((++count & 1023) === 0 && Date.now() > deadline) { stopped = true; return; }
      const size = () => boxes.reduce((n, b) => n * b.list.length, 1);
      if (size() > 48) {
        boxes = linearBound(plan, boxes);
        if (!boxes) return;
        max = bound(plans[plan], boxes);
        if (max <= floor) return;
      }
      if (size() <= 48) { every(plan, boxes, 0); return; }

      // 上限を一番下げられそうな部位と能力値で、候補を2つに分ける
      let best = -1, slot = 0, stat = 0, middle = 0;
      for (const s of used) {
        let widest = 0, at = 0;
        for (let i = 0; i < 5; i++) {
          const { top, min } = boxes[i];
          if (top[s] - min[s] > widest) { widest = top[s] - min[s]; at = i; }
        }
        if (!widest) continue;
        sumUp(plans[plan].start, boxes, 'top');
        total[s] -= widest;
        const loss = max - evaluateAll(plans[plan].programs, total);
        if (loss > best) { best = loss; slot = at; stat = s; middle = boxes[at].min[s] + widest / 2; }
      }
      if (best < 0) { // 残りの候補は、関係する能力値が全部同じ
        every(plan, boxes.map(b => ({ ...b, list: b.list.slice(0, keep) })), 0);
        return;
      }
      const { list } = boxes[slot];
      const parts = [list.filter(a => a.v[stat] > middle), list.filter(a => a.v[stat] <= middle)].map(half => {
        const next = boxes.slice();
        next[slot] = box(half);
        return [next, bound(plans[plan], next)];
      }).sort((a, b) => b[1] - a[1]);
      parts.forEach(([next, value]) => explore(plan, next, value));
    }
    tasks.forEach(({ plan, boxes, max }, i) => {
      if (i % 20 === 0) onProgress(i / tasks.length);
      explore(plan, boxes, max);
    });
    return { results: found.map(({ ids, plan, damage }) => ({ ids, plan, damage })), complete: !stopped };
  }

  return { evaluate, evaluateAll, screenOf, search, usedStats, HP40, ERX, EM_ATK, HEAL_HP };
})();

if (typeof module !== 'undefined') module.exports = DamageSearch; // Node.js で計算を確かめるとき用
if (typeof WorkerGlobalScope !== 'undefined') {
  onmessage = ({ data: { slots, plans, keep, seconds } }) => {
    let last = 0;
    postMessage({ done: DamageSearch.search(slots, plans, {
      keep, deadline: Date.now() + seconds * 1000,
      onProgress: rate => { if (Date.now() - last > 150) { last = Date.now(); postMessage({ rate }); } },
    }) });
  };
}
