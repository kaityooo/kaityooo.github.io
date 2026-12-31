/**
 * damage-optimize-team.js — 聖遺物の最適化で、チーム全体のローテーションの合計を比べるときの、仲間のダメージの計算（js/damage-optimize.js から使う）
 * ============================================================
 * 仲間のダメージのうち、表示中のキャラの聖遺物で変わるのは、「元素熟知に応じて仲間の○○を上げる」のような効果と、チームに効くセット効果の分だけ。
 * そこで、キャラ画面の能力値を1つずつ動かして仲間のページで計算し、能力値ごとの折れ線（curves）にして js/damage-search.js に渡す。
 * 折れ線は、ほかの能力値を基準の装備（center）のままにして測るので、効果のある能力値が2つ以上あるときは少しだけずれる。
 * 並べる順番と画面に出す数字は、仲間のページで計算し直した値（score）で決める。
 * ============================================================
 */
const TeamOptimize = (() => {
  const TEAM = 'team';
  /** 仲間への効果のもとになる能力値。[能力値の表の名前, DamageSearch の番号, 表の数値の倍率] */
  const SOURCES = [['hp', 0, 1], ['atk', 1, 1], ['def', 2, 1], ['em', 3, 1], ['er', 4, 100], ['critRate', 5, 100], ['critDamage', 6, 100], ['heal', 10, 100]];
  const SAME = 1e-9; // この割合より小さい差は、計算の誤差
  const FINE = 2e-4, DEPTH = 6; // 折れ線と実際の値の差がこの割合より大きければ、間の点を増やす

  /** 今のチームのローテーションと、攻撃を並べたキャラのページを読み込む。ローテーションが無ければ null */
  async function open(crit) {
    const team = SavedTeams.snapshot();
    const id   = current.char.id;
    const rows = DamageRotation.rows();
    if (!rows.length) return null;
    const pages = Object.fromEntries(await Promise.all([...new Set([id, ...rows.map(r => r.char)])].map(async char => [char, await openCharacter(char, SavedTeams.readerOf(team, char))])));
    return { id, crit, rows, pages };
  }

  /** 表示中のキャラの聖遺物を gear に変えたときの、1人のページ。gear が null なら、今の装備のまま */
  function pageWith({ id, pages }, char, gear) {
    const page = pages[char];
    if (!gear) return page;
    const { equip, trial = null, grown = false, stats } = gear;
    const wear = owner => ({ ...owner, trial, sheet: null, input: { ...owner.input, statMode: 'auto', artSource: 'equip', equip, grown } });
    if (char === id) return wear(page);
    return { ...page, mates: page.mates.map(mate => {
      if (mate.char.id !== id) return mate;
      const copy = wear(mate);
      if (stats) copy.sheet = { ...sheetOf(copy), ...stats };
      return copy;
    }) };
  }
  /** ローテーションの攻撃を1つずつ run(行, 攻撃) に渡す。反応の選び方ごとに計算する */
  function eachRow(team, gear, rows, run) {
    [...new Set(rows.map(r => r.char))].forEach(char => {
      const mine = rows.filter(r => r.char === char);
      const page = pageWith(team, char, gear);
      [...new Set(mine.map(r => r.reaction))].forEach(reaction => tryPage({ ...page, input: { ...page.input, reaction } }, () => {
        const results = calculate();
        mine.filter(r => r.reaction === reaction).forEach(row => {
          const target = DamageOptimize.targetOf(row.key, results);
          if (target && (!reaction || (target.kind === 'h' && !target.react && reactsWith(reaction, target.element)))) run(row, target);
        });
      }));
    });
  }

  /** 聖遺物を装備したときの、チーム全体の合計 { damage, chars: { id: その人の分 } }。「ローテーション」の画面と同じ数字になる */
  function score(team, gear) {
    const chars = {};
    eachRow(team, gear, team.rows, ({ char, count }, target) => {
      chars[char] = (chars[char] || 0) + DamageOptimize.valueOf(target, team.crit) * count * (target.times || 1);
    });
    return { damage: Object.values(chars).reduce((sum, v) => sum + v, 0), chars };
  }

  /**
   * 基準の装備での、手順を作るのに使う数値
   * @returns {object} sheet: 表示中のキャラの能力値の表、source: 戦闘中の能力値、order: 何人かで起こす反応の、1人ずつの割合の番号、
   *   own: 表示中のキャラが攻撃する分（{ id, reaction, weight }）、rest: 仲間のページで計算する分
   */
  function centerOf(team, gear) {
    const page  = pageWith(team, team.id, gear);
    const order = {}, own = [], rest = [];
    let sheet, source, able;
    tryPage(page, () => {
      ({ sheet, mainSource: source } = current);
      able = new Set(calculate().specials.map(s => s.label));
    });
    eachRow(team, gear, team.rows, (row, target) => {
      if (target.kind !== 's') return;
      order[`${row.char}|${row.key}`] = Object.fromEntries(target.parts.map((p, i) => [p.char.id, i]));
    });
    team.rows.forEach(row => {
      const mine  = row.char === team.id;
      const ranks = order[`${row.char}|${row.key}`];
      // 何人かで起こす反応は、だれのページで見ても同じ合計。表示中のキャラの分と、ほかの人の分に分ける
      const joins = ranks && team.id in ranks && able.has(row.key.slice(1));
      if (joins) own.push({ id: row.key, reaction: row.reaction, weight: row.count, share: DamageCore.SHARES[ranks[team.id]] });
      else if (mine && !ranks) own.push({ id: row.key, reaction: row.reaction, weight: row.count });
      if (ranks ? Object.keys(ranks).length > (joins ? 1 : 0) : !mine) rest.push({ ...row, ranks, joins });
    });
    return { sheet, source, own, rest };
  }

  /** 表示中のキャラの能力値が stats のときの、仲間の分の合計 */
  function restOf(team, center, trial, stats) {
    let sum = 0;
    eachRow(team, { equip: {}, trial, stats }, center.rest, ({ count, ranks, joins }, target) => {
      const value = !ranks ? DamageOptimize.valueOf(target, team.crit) * (target.times || 1)
        : target.parts.filter(p => !(joins && p.char.id === team.id)).reduce((all, p) => {
          const average = p.normal + (p.crit - p.normal) * p.rate;
          return all + (team.crit ? p.crit : average) * DamageCore.SHARES[ranks[p.char.id] ?? 3];
        }, 0);
      sum += value * count;
    });
    return sum;
  }

  /**
   * 仲間の分を出す手順を、セットごとに作る関数を返す
   * @param {object} center - centerOf の結果
   * @param {object} low, high - 候補の聖遺物での、能力値の表の下限と上限
   */
  function curvesFor(team, center, low, high) {
    const known = new Map();
    const at    = Object.fromEntries(SOURCES.map(([key]) => [key, limit(center.sheet[key] ?? 0, low[key], high[key])]));
    /** 1つの能力値を動かしたときの折れ線。変わらなければ null */
    function curveOf(value, base, [key, stat, scale]) {
      const [from, to] = [low[key], high[key]];
      const points = [[from, value(from)], [to, value(to)]];
      if (Math.abs(points[1][1] - points[0][1]) < SAME * base) return null;
      const refine = ([a, A], [b, B], depth) => {
        const m = [(a + b) / 2, value((a + b) / 2)];
        const flat = Math.abs(m[1] - (A + B) / 2) < FINE * base;
        // 真ん中がたまたま線に乗っていることもあるので、最初の1回は必ず分ける
        if (depth >= DEPTH || (flat && depth)) return [m];
        return [...refine([a, A], m, depth + 1), m, ...refine(m, [b, B], depth + 1)];
      };
      const all = [points[0], ...refine(points[0], points[1], 0), points[1]];
      let top = 0;
      return { stat, xs: all.map(p => p[0] / scale), ys: all.map(p => { top = Math.max(top, p[1]); return top / base; }) };
    }
    /** 仲間の分を変える能力値の折れ線。前のセットで関係が無かった能力値は、まとめて動かして、今度も変わらないことだけを確かめる */
    let used = SOURCES;
    function curvesOf(value, base) {
      const rest  = SOURCES.filter(source => !used.includes(source));
      const moved = side => value({ ...at, ...Object.fromEntries(rest.map(([key]) => [key, side[key]])) });
      const tried = rest.length && Math.abs(moved(high) - moved(low)) < SAME * base ? used : SOURCES;
      const found = tried.map(source => [source, curveOf(x => value({ ...at, [source[0]]: x }), base, source)]).filter(([, curve]) => curve);
      used = found.map(([source]) => source);
      return found.map(([, curve]) => curve);
    }

    // 仲間に効くのは、チームに効く効果と、表示中のキャラの能力値を上げる効果。ほかの効果だけが違うセットは、同じ値になる
    const alone = center.rest.some(({ ranks, joins }) => ranks && team.id in ranks && !joins);
    const signs = new Map();
    const signOf = trial => {
      const { mates, ...owner } = team.pages[team.id];
      return JSON.stringify(gearsOf({ ...owner, trial, input: { ...owner.input } }).filter(g => setOf(g.id))
        .flatMap(g => g.effects.filter(e => alone || e.buffs.some(b => b.who || b.to === 'mul' || isSheetBuff(b))).map(e => [g.id, e.label])));
    };
    return trial => {
      const sign = signOf(trial);
      if (!signs.has(sign)) signs.set(sign, measure(trial));
      return signs.get(sign);
    };
    function measure(trial) {
      const value = stats => restOf(team, center, trial, stats);
      const ends  = [low, high].map(stats => value({ ...at, ...stats }));
      // ほとんどのセットは仲間のダメージを変えないので、両端の値が同じなら、測り直さずに使い回す
      const key   = ends.map(v => v.toPrecision(10)).join('|');
      if (!known.has(key)) {
        const base = value(at);
        known.set(key, { scale: base, curves: base > 0 ? curvesOf(value, base) : [] });
      }
      return known.get(key);
    }
  }

  return { TEAM, SOURCES, open, score, centerOf, curvesFor };
})();
