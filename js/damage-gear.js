/**
 * damage-gear.js — 武器と聖遺物の効果の計算（画面には触らない。js/damage.js から使う）
 * ============================================================
 * 効果のデータは data/gear.json（書き方は tools/gear-effects.js）。
 * キャラ画面の数値に出ない効果だけが入っているので、入力された能力値に足せばよい。
 * 割合はすべて小数で扱う。
 * ============================================================
 */
const DamageGear = (() => {
  const REACTIONS  = {
    vaporize: '蒸発反応', melt: '溶解反応', aggravate: '超激化反応', spread: '草激化反応', overloaded: '過負荷反応', electrocharged: '感電反応',
    superconduct: '超電導反応', swirl: '拡散反応', bloom: '開花反応', hyperbloom: '超開花反応', burgeon: '烈開花反応', burning: '燃焼反応',
  };
  const CATEGORIES = { na: '通常攻撃', ca: '重撃', pa: '落下攻撃', sk: '元素スキル', bu: '元素爆発' };
  const ELEMENTS   = { pyro: '炎元素', hydro: '水元素', anemo: '風元素', electro: '雷元素', dendro: '草元素', cryo: '氷元素', geo: '岩元素', phys: '物理' };
  const STATS      = { atk: '攻撃力', hp: 'HP上限', def: '防御力', fatk: '攻撃力', em: '元素熟知', er: '元素チャージ効率', cr: '会心率', cd: '会心ダメージ' };
  const SOURCES    = { hp40: 'hp', erx: 'er' };                        // 一定の値を超えた分だけを参照するもの
  const PENDING    = new Set(['lunar', 'lc', 'lb', 'lcr', 'stellar', 'sc', 'ss']); // 月反応と星反応は、まだ計算できない

  const sourceStat = buff => (buff.from ? SOURCES[buff.from] || buff.from : null);
  const isUsable   = buff => buff.who !== 'others' && !PENDING.has(buff.to.split('.').pop());

  /**
   * 装備から、このキャラに関係する効果を集める
   * @param {object[]} gears - [{ id, effects }] 武器と聖遺物
   * @returns {{ effects, hasPending }} effects には、この計算で使えるものだけが入る
   */
  function effectsOf(gears, char) {
    const fits = ({ only }) => !only || only.some(x => x === char.weapon || x === char.element || char.id.startsWith(x));
    let hasPending = false;
    const effects = gears.flatMap(({ id, effects: list }) => {
      const usable = [];
      list.filter(fits).forEach(effect => {
        const buffs = effect.buffs.filter(isUsable);
        hasPending ||= buffs.length < effect.buffs.length;
        // 倍にする効果は、倍にする相手が無ければ出さない
        if (!buffs.length || (buffs[0].to === 'mul' && !usable.some(e => e.label))) return;
        usable.push({ ...effect, gear: id, key: `${id}|${effect.label || ''}`, buffs });
      });
      return usable;
    });
    return { effects, hasPending };
  }

  /** 精錬ランクと重ね数から値を決める */
  const pick = (values, rank) => values[Math.min(rank, values.length) - 1];
  function valueOf(buff, rank, count) {
    const value = pick(buff.v, rank);
    return Array.isArray(value) ? value[count - 1] : value * count;
  }

  /** もとの能力値を参照する効果の量 */
  function amountOf(buff, stats) {
    const { from, per = 1, value, max } = buff;
    if (!from) return value;
    const base = { ...stats, hp40: Math.max(0, stats.hp - 40000), erx: Math.max(0, stats.er - 1) }[from];
    return Math.min(base / per * value, max ?? Infinity);
  }

  /**
   * 効果を合計する
   * @param {object[]} effects - effectsOf の結果に、count（重ね数。0 はオフ）と rank（精錬ランク）を付けたもの
   * @param {object} stats - 入力された能力値 { hp, atk, def, em, er, critRate, critDamage }
   * @param {object} base  - 基礎値 { hp, atk, def }。割合の効果はこの値に掛ける
   * @returns {{ stats, add }} stats は足した後の能力値、add は対象ごとのバフの合計
   */
  function total(effects, stats, base) {
    const active = effects.filter(e => !e.label || e.count);
    const buffs  = active.flatMap((effect, i) => {
      const count = effect.label ? effect.count : 1;
      const times = !effect.label ? 1 : active.slice(i + 1)
        .filter(e => e.gear === effect.gear && e.buffs[0].to === 'mul')
        .reduce((all, e) => all * valueOf(e.buffs[0], e.rank, 1), 1);
      return effect.buffs.filter(b => b.to !== 'mul').map(buff => ({
        ...buff, inScreen: effect.inScreen,
        value: valueOf(buff, effect.rank, count) * times,
        max: buff.max && pick(buff.max, effect.rank) * count * times,
      }));
    });

    const out = { ...stats };
    const add = {};
    const raise = (to, amount) => {
      if (base[to] !== undefined) out[to] += base[to] * amount;
      else if (to === 'fatk') out.atk += amount;
      else if (to === 'em' || to === 'er') out[to] += amount;
      else if (to === 'cr') out.critRate += amount;
      else if (to === 'cd') out.critDamage += amount;
      else return false;
      return true;
    };
    // 能力値を上げる効果のあとで、その能力値を参照する効果を計算する
    buffs.filter(b => !b.from).forEach(b => { if (!raise(b.to, b.value)) add[b.to] = (add[b.to] || 0) + b.value; });
    buffs.filter(b => b.from && STATS[b.to]).forEach(b => {
      // 画面の数値に入っている変換は、参照する能力値が増えた分だけを足す
      raise(b.to, amountOf(b, out) - (b.inScreen ? amountOf(b, stats) : 0));
    });
    buffs.filter(b => b.from && !STATS[b.to]).forEach(b => { add[b.to] = (add[b.to] || 0) + amountOf(b, out); });
    return { stats: out, add };
  }

  /** 1ヒットに効くバフを取り出す。category は通常攻撃や元素スキルなどの種類 */
  function forHit(add, { element, category, isOwn, isConverted }) {
    const kind = element === 'physical' ? 'phys' : element;
    const sum  = (...keys) => keys.reduce((all, key) => all + (add[key] || 0), 0);
    return {
      bonus:      sum('dmg', kind, ...(kind === 'phys' ? [] : ['el']), ...(isOwn ? ['own'] : []), ...(category ? [category] : [])),
      critRate:   sum(`cr.${kind}`, `cr.${category}`),
      critDamage: sum(`cd.${kind}`, `cd.${category}`),
      flat:       sum('+all', `+${category}`),
      resDown:    sum(`res.${kind}`, ...(isConverted ? ['res.converted'] : [])),
    };
  }

  /* ── 効果の説明文 ── */
  const percent = v => `${Number((v * 100).toFixed(3))}%`;
  const signed  = text => (text.startsWith('-') ? text : `+${text}`);

  function describe(buff, rank, count) {
    const { to, from, per } = buff;
    const value = valueOf(buff, rank, count);
    if (to === 'mul') return `上の効果が${Number(value.toFixed(2))}倍`;
    const [head, tail] = to.replace('+', '').split('.');
    const damage = key => (CATEGORIES[key] || ELEMENTS[key] || REACTIONS[key]
      || { dmg: '与える', el: '全元素', own: '自分の元素の', all: '与える' }[key]);
    const name = tail
      ? (head === 'res' ? `敵の${tail === 'converted' ? '拡散した元素の' : ELEMENTS[tail]}耐性` : `${damage(tail)}の${STATS[head]}`)
      : STATS[head] || `${damage(head)}ダメージ`;
    if (from) {
      const source = { hp40: 'HP上限の40000を超えた分', erx: '元素チャージ効率の100%を超えた分' }[from] || STATS[from];
      const max    = buff.max && pick(buff.max, rank) * count;
      const limit  = max ? `（最大${percent(max)}）` : '';
      return per ? `${name}が${source}${per}ごとに${signed(percent(value))}${limit}` : `${name}が${source}の${percent(value)}分アップ${limit}`;
    }
    if (head === 'res') return `${name}-${percent(value)}`;
    const isFlat = to === 'em' || to === 'fatk' || to.startsWith('+');
    return name + signed(isFlat ? String(Number(value.toFixed(1))) : percent(value));
  }

  return { effectsOf, sourceStat, total, forHit, describe };
})();

if (typeof module !== 'undefined') module.exports = DamageGear; // Node.js で計算を確かめるとき用
