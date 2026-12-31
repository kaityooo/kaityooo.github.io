/**
 * damage-gear.js — 武器、聖遺物、固有天賦、命ノ星座などの効果の計算（画面には触らない。js/damage-calc.js から使う）
 * ============================================================
 * 効果のデータは data/gear.json と data/damage/{id}.json の effects
 * （書き方は tools/gear-effects.js と tools/character-effects.js）。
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
  const STATS      = {
    atk: '攻撃力', hp: 'HP上限', def: '防御力', batk: '基礎攻撃力', fatk: '攻撃力', fhp: 'HP上限', fdef: '防御力',
    em: '元素熟知', er: '元素チャージ効率', cr: '会心率', cd: '会心ダメージ',
  };
  const TYPES      = { n: 'normal', s: 'skill', b: 'burst' };
  const TYPE_NAMES = { n: '通常攻撃', s: '元素スキル', b: '元素爆発' };
  const SOURCES    = { hp40: 'hp', erx: 'er', batk: null, cost: null, ematk: 'atk', healhp: 'hp' }; // 能力値の欄と名前が違うもの
  const SOURCE_NAMES = {
    ...STATS, hp40: 'HP上限の40000を超えた分', erx: '元素チャージ効率の100%を超えた分', batk: '基礎攻撃力', ematk: '元素熟知×攻撃力', healhp: 'HP上限×与える治療効果', cost: '元素爆発の元素エネルギー',
  };
  const SPECIAL    = { lunar: '月反応', lc: '月感電反応', lb: '月開花反応', lcr: '月結晶反応', stellar: '星反応', sc: '星電導反応', ss: '星拡散反応' };
  const MILLENNIAL = new Set(['freedomsworn', 'elegyfortheend', 'songofbrokenpines']); // 「千年の大楽章」の攻撃力アップは重ならない

  const partsOf    = to => to.replace('+', '').replace('.once', '').split('.');
  const sourceStat = buff => (buff.from in SOURCES ? SOURCES[buff.from] : buff.from || null);
  const isForTeam  = effect => effect.buffs.some(b => b.who);
  /** 「炎元素のキャラだけ」（-pyro なら炎元素以外）のような条件に、このキャラが合うか。spread は、mate が拡散した元素のキャラだけ */
  const suits = (list, char, mate) => list[0].startsWith('-') !== list.some(x => [char.weapon, char.element, char.moonsign && 'moonsign', mate?.converted === char.element && 'spread'].includes(x.replace('-', '')));

  /** 効果の対象の攻撃。{s/名前} の書き方は tools/character-effects.js */
  function matches(target, { type, category, label }) {
    const [, kind, pattern] = target.match(/^([^/]*)(?:\/(.*))?$/);
    return (!kind || TYPES[kind] === type || kind === category) && (!pattern || new RegExp(pattern).test(label));
  }

  /** 対象の攻撃の名前。同じ種類の攻撃すべてなら、種類の名前にする */
  function targetName(target, hits) {
    const [kind, pattern] = target.split(/\/(.*)/);
    if (!pattern || pattern === '.') return CATEGORIES[kind] || TYPE_NAMES[kind];
    const names = hits.filter(h => matches(target, h)).map(({ type, label }) => {
      const name = label.replace(/（\dヒット目）/, '').replace(/の?ダメージ/, '');
      const only = name.replace(/[「」]/g, '').replace(/・?\d段$/, '') || name; // 「瞬水剣1段」「瞬水剣2段」は「瞬水剣」にまとめる
      return /^(スキル|爆発|\d段)/.test(only) ? `${TYPE_NAMES[type[0]]}の${only}` : only;
    });
    const list = [...new Set(names)];
    return `「${list.slice(0, 3).join('・')}」${list.length > 3 ? 'など' : ''}`;
  }

  /**
   * 仲間の効果の対象を、効果を受けるキャラの元素に直す
   * @param {object} mate - { char, converted: 元素変化・拡散の元素 }
   * @returns {object|null} 受けられない効果は null
   */
  function fromMate(buff, mate, char) {
    switch (buff.to) {
      case 'own':           return { ...buff, to: char.element };
      case 'res.own':       return { ...buff, to: `res.${char.element}` };
      case 'conv':          return { ...buff, to: mate.converted };
      case 'res.converted': return { ...buff, to: `res.${mate.converted}` };
      case 'wearer':        return { ...buff, to: mate.char.element };
      case 'field':         return char.element === mate.char.element ? null : { ...buff, to: char.element };
      default:              return buff;
    }
  }
  /** 本人の装備の効果の対象 */
  const fromSelf = buff => (buff.to === 'field' ? null : buff.to === 'wearer' ? { ...buff, to: 'own' } : buff);

  /**
   * 装備から、このキャラに関係する効果を集める
   * @param {object[]} gears - [{ id, effects, stacks, rank, mate }] 武器と聖遺物、キャラ自身。rank は武器の精錬ランク、mate は仲間のものだけ { char, converted, index }
   * @param {object} char - 効果を受けるキャラ { id, element, weapon }
   * @param {object[]} hits - 計算できる攻撃 [{ type, category, label }]
   * @param {function} isUseful - この計算で使える効果かを、buff と mate から決める
   * @param {function} isOn - 効果がオンになっているか。オフの効果は、同じ装備を持つ別の仲間の効果を消さない
   * @returns {object[]} この計算で使える効果。仲間の効果には mate が付く
   */
  function effectsOf(gears, char, hits, isUseful = () => true, isOn = () => true) {
    const seen = []; // チームに効く装備の効果。同じ装備の効果は、ほとんどが重ならない
    const usableOf = ({ id, effects: list, stacks, mate }) => {
      const wearer = mate?.char || char;
      const fits   = ({ only }) => !only || only.some(x => x === wearer.weapon || x === wearer.element || wearer.id.startsWith(x));
      const usable = [];
      const known  = [...seen];
      const isDoubled = (buff, { label }) => (buff.who === 'team' && id !== 'char' && !stacks && known.some(k => k.id === id && k.label === label))
        || (mate && buff.to === 'atk' && MILLENNIAL.has(id) && known.some(k => k.millennial));
      /** 効果のバフのうち、このキャラが受けられて、計算に関係するもの */
      const receive = effect => {
        const buffs = [];
        for (const buff of effect.buffs) {
          if (mate ? !buff.who && buff.to !== 'mul' : buff.who === 'others') continue;
          if ((buff.whose && !suits(buff.whose, char, mate)) || isDoubled(buff, effect)) continue;
          const own = mate ? fromMate(buff, mate, char) : fromSelf(buff);
          if (!own || (own.hit && !hits.some(h => matches(own.hit, h))) || (own.to !== 'mul' && !isUseful(own, mate))) continue;
          buffs.push(own.hit ? { ...own, target: targetName(own.hit, hits) } : own);
        }
        return buffs;
      };
      list.filter(fits).forEach(effect => {
        const buffs = receive(effect);
        // 倍にする効果は、倍にする相手が無ければ出さない
        if (!buffs.length || (buffs[0].to === 'mul' && !usable.some(e => e.label))) return;
        // 固有天賦と命ノ星座が同じ条件なら、1つの選択肢にまとめる
        const same = effect.label && usable.find(e => e.label === effect.label && e.max === effect.max);
        if (same) {
          same.buffs.push(...buffs);
          if (!same.src.includes(effect.src)) same.src += `、${effect.src}`;
          return;
        }
        const label = usable.some(e => e.label === effect.label) ? `${effect.label}|${effect.max}` : effect.label || '';
        const row = { ...effect, gear: id, key: `${id}|${label}`, buffs, ...(mate && { mate }) };
        usable.push(row);
        if (id !== 'char' && isForTeam(row) && isOn(row)) {
          seen.push({ id, label: effect.label, millennial: MILLENNIAL.has(id) && buffs.some(b => b.to === 'atk') });
        }
      });
      return usable;
    };
    // 同じ武器を2人が持っているときは、精錬ランクの高いほうの効果を使うので、高いほうから調べる。返す順番は gears のまま
    const found = new Map();
    [...gears].sort((a, b) => (b.rank || 0) - (a.rank || 0)).forEach(gear => found.set(gear, usableOf(gear)));
    return gears.flatMap(gear => found.get(gear));
  }

  /** 精錬ランクと重ね数から値を決める */
  const pick = (values, rank) => values[Math.min(rank, values.length) - 1];
  function valueOf(buff, rank, count) {
    const value = pick(buff.v, rank);
    return Array.isArray(value) ? value[count - 1] : value * count;
  }

  /** 能力値そのもの以外の、効果のもとになる量 */
  const DERIVED = {
    cr: s => s.critRate, hp40: s => Math.max(0, s.hp - 40000), erx: s => Math.max(0, s.er - 1), ematk: s => s.em * s.atk, healhp: s => (s.heal || 0) * s.hp,
  };
  /** もとの能力値を参照する効果の量 */
  function amountOf(buff, stats) {
    const { from, over = 0, per = 1, value, max } = buff;
    if (!from) return value;
    const source = DERIVED[from] ? DERIVED[from](stats) : stats[from];
    return Math.min(Math.max(0, source - over) / per * value, max === undefined ? Infinity : max * (buff.maxOf ? stats[buff.maxOf] : 1));
  }

  const ELEMENTAL = new Set(['pyro', 'hydro', 'anemo', 'electro', 'dendro', 'cryo', 'geo', 'phys', 'el', 'own']);
  /** 能力値か元素ダメージを上げるバフか。ほかの能力値から決まった元素熟知などは、このバフのもとには数えない */
  const isAttribute = b => !b.hit && Boolean(STATS[b.to] || ELEMENTAL.has(b.to));

  /** 仲間の効果のもとになる、その仲間の能力値。能力値を上げるバフには、ほかの能力値から決まった分を除いた数値（plain）を使う */
  const sourceFor = (buff, source, cost = 0) => ({ ...source, ...(isAttribute(buff) && source.plain), cost });

  /**
   * オンになっている効果を、重ね数や精錬ランクで値の決まったバフの一覧にする
   * @param {object[]} effects - effectsOf の結果に、count（重ね数。0 はオフ）と rank（精錬ランク）を付けたもの。
   *                             仲間の効果には、その仲間の levels（天賦レベル）と source（能力値）も付ける
   * @param {object} levels - 天賦レベル { normal, skill, burst }
   * @param {number} cost - 元素爆発の元素エネルギー
   */
  function resolve(effects, levels, cost) {
    const active = effects.filter(e => !e.label || e.count);
    return active.flatMap((effect, i) => {
      const count = effect.label ? effect.count : 1;
      const times = !effect.label ? 1 : active.slice(i + 1)
        .filter(e => e.gear === effect.gear && e.mate === effect.mate && e.buffs[0].to === 'mul')
        .reduce((all, e) => all * valueOf(e.buffs[0], e.rank, 1), 1);
      return effect.buffs.filter(b => b.to !== 'mul').map(buff => {
        const rank = buff.lv ? (effect.levels || levels)[buff.lv] : effect.rank;
        return {
          ...buff, by: effect, inScreen: effect.inScreen, light: effect.light, source: effect.source && sourceFor(buff, effect.source, cost),
          value: valueOf(buff, rank, count) * times,
          max: buff.max && pick(buff.max, rank) * (Array.isArray(pick(buff.v, rank)) ? 1 : count) * times,
        };
      });
    });
  }

  /** 元素熟知などをもとに、能力値か元素ダメージを上げるバフか。もとには、ほかの能力値から決まった分を数えない */
  const readsPlain = b => isAttribute(b) && ['em', 'er', 'erx', 'cr'].includes(b.from);

  /** バフの対象の名前と、上がる能力値の名前が違うもの */
  const RAISED = { cr: 'critRate', cd: 'critDamage', batk: 'atk', fatk: 'atk', fhp: 'hp', fdef: 'def' };
  /** 能力値そのものを上げるバフか */
  const isStat = b => Boolean(STATS[b.to] && !b.hit);

  /**
   * バフを合計する
   * @param {object[]} buffs - resolve の結果
   * @param {object} stats - 入力された能力値 { hp, atk, def, em, er, critRate, critDamage, cost: 元素爆発の元素エネルギー }
   * @param {object} base  - 基礎値 { hp, atk, def }。割合の効果はこの値に掛ける
   * @returns {{ stats, add, targeted, log }} stats は足した後の能力値、add は対象ごとのバフの合計、targeted は一部の攻撃だけのバフ、
   *   log は1つずつの量 { buff, value, stat: 能力値を上げるものなら、その名前 }（内訳を見せるのに使う）
   */
  function total(buffs, stats, base) {
    const out = { ...stats, batk: base.atk };
    const add = {};
    const targeted = [], log = [];
    // ほかの能力値から決まった元素熟知、元素チャージ効率、会心率は、能力値か元素ダメージを上げる変換のもとには数えない。数えない分を覚えておく
    const derived = { em: 0, er: 0, critRate: 0 };
    const raise = (to, amount) => {
      if (to === 'batk' && base.batkUp) return; // 自動の計算では、もう基礎値に入っている（js/damage-panel.js）
      if (to === 'batk') { out.batk += amount; out.atk += amount; return; } // 手入力では攻撃力%が分からないので、足すだけ
      if (base[to] !== undefined) out[to] += base[to] * amount;
      else if (base[to.slice(1)] !== undefined) out[to.slice(1)] += amount; // fatk、fhp、fdef
      else if (to === 'em' || to === 'er') out[to] += amount;
      else if (to === 'cr') out.critRate += amount;
      else if (to === 'cd') out.critDamage += amount;
    };
    const put = (buff, amount) => {
      log.push({ buff, value: amount });
      if (buff.hit) targeted.push({ hit: buff.hit, to: buff.to, value: amount });
      else add[buff.to] = (add[buff.to] || 0) + amount;
    };
    // 本人の画面の数値に入っている変換は、参照する能力値が増えた分だけを足す（仲間からもらう分は入っていないので、全部足す）
    const own    = b => (readsPlain(b) ? { ...out, em: out.em - derived.em, er: out.er - derived.er, critRate: out.critRate - derived.critRate } : out);
    const light  = ({ light: l }) => Math.max(l.floor, amountOf(l, { ...out, em: out.em - derived.em })); // 月兆・満照の、仲間の分と本人の分の大きいほう
    const gain   = b => (b.light && !b.source ? light(b) : amountOf(b, b.source || own(b))) - (b.inScreen && !b.source ? amountOf(b, { ...stats, batk: base.atk }) : 0);
    // 能力値を上げる効果のあとで、その能力値を参照する効果を計算する
    const apply  = b => {
      const amount = gain(b);
      const key    = RAISED[b.to] || b.to;
      const before = out[key];
      raise(b.to, amount);
      log.push({ buff: b, stat: key, value: out[key] - before });
      if (b.from && b.from !== 'batk' && key in derived) derived[key] += amount;
    };
    buffs.filter(b => isStat(b) && (!b.from || b.source)).forEach(apply);
    const mine = buffs.filter(b => isStat(b) && b.from && !b.source);
    [...mine.filter(readsPlain), ...mine.filter(b => !readsPlain(b))].forEach(apply);
    buffs.filter(b => !isStat(b)).forEach(b => put(b, gain(b)));
    return { stats: out, add, targeted, log };
  }

  /** 固定値なども足した後の、ダメージ全体の倍率（ネフェルの「偽りの帳」） */
  const finalOf = mine => mine.filter(b => b.to === 'fx').reduce((all, b) => all * (1 + b.value), 1);

  /**
   * 1ヒットに効くバフを取り出す
   * @param {object} hit - category は通常攻撃や元素スキルなどの種類、isConverted は元素変化した攻撃か
   */
  function forHit({ add, targeted }, { type, label, element, category, isOwn, isConverted }) {
    const kind = element === 'physical' ? 'phys' : element;
    const mine = type ? targeted.filter(b => matches(b.hit, { type, category, label })) : [];
    const sum  = (own, ...keys) => mine.reduce((all, b) => all + (b.to === own ? b.value : 0),
      keys.reduce((all, key) => all + (add[key] || 0), 0));
    return {
      bonus:      sum('dmg', 'dmg', kind, ...(kind === 'phys' ? [] : ['el']), ...(isOwn ? ['own'] : []), ...(isConverted ? ['conv'] : []), ...(category ? [category] : []), ...(category === 'na' && kind !== 'phys' ? ['na.el'] : [])),
      critRate:   sum('cr', `cr.${kind}`, `cr.${category}`),
      critDamage: sum('cd', `cd.${kind}`, `cd.${category}`),
      flat:       sum('+', ...(category ? ['+all', `+${category}`, `+${kind}`] : [])), // +all は、通常攻撃、重撃、落下攻撃、元素スキル、元素爆発のすべて。+氷元素なども、この5種類だけ
      atk:        sum('fatk'),
      defIgnore:  sum('ign', 'ign', `ign.${category}`),
      defDown:    sum(null, 'defdown'),
      resDown:    sum(null, `res.${kind}`, 'res.all', ...(isOwn ? ['res.own'] : []), ...(isConverted ? ['res.converted'] : [])),
      final:      finalOf(mine),
      multiplier: mine.filter(b => b.to === 'x').reduce((all, b) => all * (1 + b.value), 1),
    };
  }

  /**
   * 月反応と星反応のダメージに効くバフを取り出す。通常攻撃や元素ダメージなどのバフは乗らない
   * @param {string[]} kinds - ['lc', 'lunar'] のように、反応とその種類
   * @param {object} hit - 天賦で与えるダメージなら { type, label }。反応そのもののダメージなら、type は無い
   */
  function forSpecial({ add, targeted }, kinds, { type, label, element }) {
    const mine = type ? targeted.filter(b => matches(b.hit, { type, label })) : [];
    const sum  = (own, ...keys) => mine.reduce((all, b) => all + (b.to === own ? b.value : 0),
      keys.reduce((all, key) => all + (add[key] || 0), 0));
    const each = name => kinds.map(kind => `${name}${kind}`);
    return {
      final:      finalOf(mine),
      multiplier: mine.filter(b => b.to === 'x').reduce((all, b) => all * (1 + b.value), 1)
        * kinds.reduce((all, kind) => all * (1 + (add[`x.${kind}`] || 0)) * (type ? 1 : 1 + (add[`fac.${kind}`] || 0)), 1), // fac は、反応そのものの係数のアップ
      baseBonus:  sum(null, ...each('base.')),
      bonus:      sum('dmg', ...kinds, 'react'),
      flat:       sum('+', ...each('+')),
      once:       !type && element === 'anemo' ? sum(null, ...kinds.map(kind => `+${kind}.once`)) : 0, // 1回の反応に1度だけ足す（夢見月瑞希）
      up:         sum(null, ...each('up.')),
      atk:        sum('fatk'),
      critRate:   sum('cr', `cr.${element}`, ...each('cr.')),
      critDamage: sum('cd', `cd.${element}`, ...each('cd.')),
    };
  }

  /* ── 効果の説明文 ── */
  const percent = v => `${Number((v * 100).toFixed(3))}%`;
  const signed  = text => (text.startsWith('-') ? text : `+${text}`);

  /**
   * @param {string} [owner] - 仲間の効果なら、その仲間の名前
   * @returns {string} 段階によっては何も上がらない効果は、空の文字列
   */
  function describe(buff, rank, count, owner) {
    const { to, from, per, over, target } = buff;
    const value = valueOf(buff, rank, count);
    if (!value) return '';
    if (to === 'mul') return `上の効果が${Number(value.toFixed(2))}倍`;
    const [head, tail] = partsOf(to);
    const damage = key => (CATEGORIES[key] || ELEMENTS[key] || REACTIONS[key] || SPECIAL[key]
      || { dmg: '与える', el: '全元素', own: '自分の元素の', conv: '変化した元素の', all: '与える' }[key]);
    const isFlat = ['em', 'batk', 'fatk', 'fhp', 'fdef'].includes(to) || to.startsWith('+');
    const amount = v => (isFlat ? String(Number(v.toFixed(1))) : percent(v));
    const plain  = head === 'x' && !from ? percent(1 + value) : percent(value);
    /** 「攻撃力100ごとに+0.7%（最大14%）」のように、もとの能力値から決まる量 */
    const sourceText = () => {
      const threshold = over && (from === 'er' ? percent(over) : over);
      const source = (owner && from !== 'cost' ? `${owner}の` : '') + SOURCE_NAMES[from] + (over ? `の${threshold}を超えた分` : '');
      const isTier = Array.isArray(pick(buff.v, rank));
      const max    = buff.max && pick(buff.max, rank) * (isTier ? 1 : count);
      const limit  = max ? `（最大${buff.maxOf ? `${SOURCE_NAMES[buff.maxOf]}の${percent(max)}` : amount(max)}）` : '';
      return per ? `${source}${per}ごとに${signed(amount(value))}${limit}` : `${source}の${percent(value)}分アップ${limit}`;
    };
    if (head === 'fx') return `${target}の最終ダメージが${percent(1 + value)}になる`;
    if (head === 'rate') return `${target}の倍率に、${SOURCE_NAMES[from]}の${percent(value)}を足す`;
    if (head === 'ign') return `${target || (tail ? CATEGORIES[tail] : '')}${target || tail ? 'は' : ''}敵の防御力を${plain}無視`;
    if (head === 'defdown') return `敵の防御力-${plain}`;
    if (head === 'base') return `${SPECIAL[tail]}の基礎ダメージ${from ? `が${sourceText()}` : `+${plain}`}`;
    if (head === 'fac') return `${SPECIAL[tail]}そのもののダメージの係数+${plain}`;
    if (head === 'up') return `${SPECIAL[tail]}ダメージが${plain}向上`;
    if (head === 'x' && tail) return `${SPECIAL[tail]}ダメージに、本来のダメージの追加（${sourceText()}）`;
    if (head === 'x' && !from) return `${target}のダメージが本来の${plain}`;

    const resName = { converted: '敵の変化した元素の', own: '自分の元素への敵の', all: '敵の全元素・物理' }[tail] || `敵の${ELEMENTS[tail]}`;
    const name = to.endsWith('.once') ? `風元素の${SPECIAL[head]}1回のダメージ` : target ? `${target}の${STATS[head] || 'ダメージ'}`
      : tail ? (head === 'res' ? `${resName}耐性` : `${damage(tail)}${CATEGORIES[tail] ? '' : 'ダメージ'}の${STATS[head]}`)
        : STATS[head] || `${damage(head)}ダメージ`;
    if (head === 'cr' && tail in REACTIONS) return `${damage(tail)}ダメージが会心率${plain}、会心ダメージ100%で会心`;
    if (from) return `${name}が${sourceText()}`;
    return head === 'res' ? `${name}-${plain}` : name + signed(amount(value));
  }

  return { effectsOf, sourceStat, partsOf, matches, amountOf, resolve, sourceFor, isStat, isAttribute, readsPlain, total, forHit, forSpecial, describe };
})();

if (typeof module !== 'undefined') module.exports = DamageGear; // Node.js で計算を確かめるとき用
