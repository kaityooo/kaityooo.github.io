/**
 * damage-explain.js — ダメージの計算の内訳（js/damage.js の後に読み込む）
 * ============================================================
 * 結果の表で攻撃の名前を押すと、どの数字を掛けたり足したりしてそのダメージになったかと、
 * その数字が、どの武器、聖遺物、天賦、仲間から来ているかを出す。
 * 使う数字は、js/damage.js の calculate が攻撃ごとに calc（js/damage-core.js の関数に渡した値）として付けたもの。
 * 式を変えたら、ここの段取りも合わせて直す。合っているかは、最後の値がダメージと同じになるかで分かる（steps の value）。
 * ============================================================
 */
const DamageExplain = (() => {
  const STAT_NAMES = { hp: 'HP上限', atk: '攻撃力', def: '防御力', em: '元素熟知', critRate: '会心率', critDamage: '会心ダメージ', er: '元素チャージ効率' };
  const PERCENT    = new Set(['critRate', 'critDamage', 'er']);
  const percent = v => `${Number((v * 100).toFixed(1))}%`;
  const times   = v => `×${Number(v.toFixed(3))}`;
  const signed  = (v, text) => `${v < 0 ? '−' : '+'}${text(Math.abs(v))}`;
  const statText = (stat, v) => (PERCENT.has(stat) ? percent(v) : number(v));

  /** バフの出どころ */
  function nameOf({ by }) {
    if (!by) return '自分で足したバフ';
    const mate = by.giver || by.mate;
    const gear = [...weapons, ...sets].find(g => g.id === by.gear);
    return `${mate ? `${mate.char.name}の` : ''}${gear ? `「${gear.name}」` : by.src || by.label}${(gear || by.src) && by.label && by.label !== by.src ? `（${by.label}）` : ''}`;
  }
  const only = ({ buff, value }) => (buff.hit ? { add: {}, targeted: [{ hit: buff.hit, to: buff.to, value }] } : { add: { [buff.to]: value }, targeted: [] });
  /** この攻撃に効くバフを、式の中の場所ごとに分ける。read は、バフの合計から、この攻撃に効く分を取り出す関数 */
  function sourcesOf(log, read) {
    const found = {};
    log.filter(row => !row.stat && row.value).forEach(row => {
      Object.entries(read(only(row))).forEach(([part, value]) => {
        const amount = part === 'multiplier' || part === 'final' ? value - 1 : value;
        if (amount) (found[part] ||= []).push([nameOf(row.buff), amount]);
      });
    });
    return found;
  }

  /* ── 画面 ── */
  const fromHTML = (list = [], text = percent) => (list.length
    ? `<ul class="why-from">${list.map(([name, value]) => `<li><span>${name}</span><span>${typeof value === 'string' ? value : signed(value, text)}</span></li>`).join('')}</ul>` : '');
  const stepHTML = ([name, value, from = '']) => `<li><div class="why-step"><span>${name}</span><b>${value}</b></div>${from}</li>`;
  const listHTML = steps => `<ol class="why-steps">${steps.filter(Boolean).map(stepHTML).join('')}</ol>`;
  const totalHTML = ({ normal, crit, average }) => `
    <dl class="why-total"><div><dt>会心なし</dt><dd>${number(normal)}</dd></div><div><dt>会心</dt><dd class="dmg-crit">${number(crit)}</dd></div><div><dt>期待値</dt><dd>${number(average)}</dd></div></dl>`;

  /** 能力値が、画面の数値からどう増えたか */
  function statsHTML(log, start, stats) {
    return stats.map(([stat, after]) => {
      const rows = log.filter(r => r.stat === stat && Math.abs(r.value) > 1e-6).map(r => [nameOf(r.buff), r.value]);
      return stepHTML([STAT_NAMES[stat], statText(stat, after), fromHTML([['キャラ画面の数値', statText(stat, start[stat])], ...rows], v => statText(stat, v))]);
    }).join('');
  }
  const critSteps = (log, start, { critRate, critDamage }, from, startName = 'キャラ画面の数値') => {
    const rowsOf = (stat, extra = []) => fromHTML([[startName, percent(start[stat])], ...log.filter(r => r.stat === stat && r.value).map(r => [nameOf(r.buff), r.value]), ...extra]);
    return [
      ['会心ダメージ', times(1 + critDamage), rowsOf('critDamage', from.critDamage)],
      ['会心率', percent(limit(critRate, 0, 1)), rowsOf('critRate', from.critRate)],
    ];
  };
  const resistanceStep = (value, from) => ['敵の耐性', times(DamageCore.resistanceFactor(value)), fromHTML([
    ['耐性', percent(value + (from.resDown || []).reduce((sum, [, v]) => sum + v, 0))], ...(from.resDown || []).map(([name, v]) => [name, `−${percent(v)}`])])];
  const termSteps = (hit, stats) => termsOf(hit).map(([stat, rate, buff]) => [`${buff ? `${nameOf(buff)}<small>` : ''}${STAT_NAMES[stat]} ${number(stats[stat])} × ${percent(rate)}${buff ? '</small>' : ''}`, `${buff ? '+' : ''}${number(stats[stat] * rate)}`]);

  /** 通常攻撃、元素スキルなど */
  function hitHTML(hit, { typed, stats, buffs: { log } }) {
    const [{ bonus, multiplier, final }, used, env] = hit.calc;
    const from = sourcesOf(log, buffs => hitBuffs(buffs, hit.raw, hit.element, { type: hit.type, label: hit.label, category: categoryOf(hit) }));
    const sheetBonus = current.sheet[hit.element === current.char.element ? 'bonus' : hit.element === 'physical' ? 'physicalBonus' : 'convertedBonus'] / 100;
    const reaction = DamageCore.REACTIONS[env.reaction];
    const amplify  = reaction?.amplify?.[hit.element];
    const additive = reaction?.additive?.[hit.element];
    const mastery  = amplify ? 2.78 * used.em / (used.em + 1400) : 5 * used.em / (used.em + 1200);
    const mine     = [['元素熟知', mastery], ...log.filter(r => !r.stat && r.value && [env.reaction, 'react'].includes(r.buff.to)).map(r => [nameOf(r.buff), r.value])];
    const defense  = [
      `自分Lv.${used.level}、敵Lv.${env.enemyLevel}`,
      times(DamageCore.defenseFactor({ level: used.level, ...env })),
      fromHTML([...(from.defDown || []).map(([n, v]) => [`${n}（防御力ダウン）`, `−${percent(v)}`]), ...(from.defIgnore || []).map(([n, v]) => [`${n}（防御力を無視）`, `−${percent(v)}`])]),
    ];
    return listHTML([
      ...termSteps(hit, used),
      multiplier !== 1 && ['「本来の○%」の倍率', times(multiplier), fromHTML(from.multiplier)],
      env.flat && ['固定値の加算', `+${number(env.flat)}`, fromHTML(from.flat, number)],
      additive && [`${reaction.name}の加算`, `+${number(additive * DamageCore.levelFactor(used.level) * (1 + mastery + env.reactionBonus))}`,
        fromHTML([[`${additive} × Lv.${used.level}の係数`, number(additive * DamageCore.levelFactor(used.level))], ...mine])],
      final !== 1 && ['最終ダメージの倍率', times(final), fromHTML(from.final)],
      ['ダメージバフ', times(1 + bonus), fromHTML([['キャラ画面の数値', percent(sheetBonus)], ...(from.bonus || [])])],
      amplify && [`${reaction.name}（${amplify}倍）`, times(amplify * (1 + mastery + env.reactionBonus)), fromHTML(mine)],
      [`敵の防御力<small>${defense[0]}</small>`, defense[1], defense[2]],
      resistanceStep(env.resistance, from),
      ...(hit.crit ? [['必ず会心', '100%']] : []),
      ...critSteps(log, typed, used, from).slice(0, hit.crit ? 1 : 2),
    ]) + statList(hit, { log, typed, stats: used }, Boolean(amplify || additive), from);
  }

  /** 計算に使った能力値 */
  function statList(hit, { log, typed, stats }, usesEM, from = {}) {
    const names = [...new Set([...(hit?.terms ? termsOf(hit) : []).map(([stat]) => stat), ...(usesEM ? ['em'] : [])])];
    if (!names.length) return '';
    const extra = (from.atk || []).map(([name, value]) => ({ stat: 'atk', value, buff: { by: { src: name } } })); // 一部の攻撃だけ、攻撃力が増える効果
    return `<h3 class="dmg-effects__title">使った能力値</h3><ol class="why-steps">${statsHTML([...log, ...extra], typed, names.map(n => [n, stats[n]]))}</ol>`;
  }

  /** 月反応と星反応。part は1人分 { calc, who }、hit は天賦で与えるダメージなら、その攻撃 */
  function specialHTML(id, element, { calc, who }, hit) {
    const [base, factor, { em, critRate, critDamage }, buff, resistance] = calc;
    const { log } = who.buffs;
    const kinds = [id, DamageCore.SPECIAL[id].group];
    const from  = sourcesOf(log, buffs => DamageGear.forSpecial(buffs, kinds, { ...hit, element }));
    // 敵の耐性ダウンは、画面のキャラに効いているもの
    from.resDown = sourcesOf(who.resLog, buffs => ({ resDown: hitBuffs(buffs, undefined, element).resDown })).resDown;
    const start = who.start;
    return listHTML([
      ...(hit ? termSteps(hit, { ...who.stats, atk: who.stats.atk + buff.atk }) : [[`Lv.${who.level}の係数`, number(base)]]),
      factor !== 1 && ['反応の係数', times(factor)],
      buff.multiplier !== 1 && ['「本来の○%」の倍率', times(buff.multiplier), fromHTML(from.multiplier)],
      buff.baseBonus && ['基礎ダメージのアップ', times(1 + buff.baseBonus), fromHTML(from.baseBonus)],
      ['元素熟知と反応のバフ', times(1 + 6 * em / (em + 2000) + buff.bonus), fromHTML([[`元素熟知 ${number(em)}`, 6 * em / (em + 2000)], ...(from.bonus || [])])],
      buff.flat && ['固定値の加算', `+${number(buff.flat)}`, fromHTML([...(from.flat || []), ...(buff.flat > (from.flat || []).reduce((sum, [, v]) => sum + v, 0) + 1e-6 ? from.once || [] : [])], number)],
      buff.final !== 1 && ['最終ダメージの倍率', times(buff.final), fromHTML(from.final)],
      buff.up && ['ダメージの向上', times(1 + buff.up), fromHTML(from.up)],
      resistanceStep(resistance, from),
      ...critSteps(log, start, { critRate, critDamage }, from, who.startName),
    ]) + (hit ? statList(hit, { log, typed: start, stats: { ...who.stats, atk: who.stats.atk + buff.atk } }, true, from) : '');
  }

  /** 過負荷など */
  function reactionHTML({ id, name, element, raw, calc: [{ factor }, { em, level }, env] }, { typed, stats, buffs: { log } }) {
    const from = sourcesOf(log, buffs => ({
      bonus: (buffs.add.react || 0) + (buffs.add[id] || 0), flat: buffs.add[`+${id}`] || 0, critRate: buffs.add[`cr.${id}`] || 0, resDown: hitBuffs(buffs, raw, element).resDown,
    }));
    const mastery = 16 * em / (em + 2000);
    return listHTML([
      [`Lv.${level}の係数 × ${factor}`, number(factor * DamageCore.levelFactor(level))],
      ['元素熟知と反応のバフ', times(1 + mastery + env.reactionBonus), fromHTML([[`元素熟知 ${number(em)}`, mastery], ...(from.bonus || [])])],
      env.flat && ['固定値の加算', `+${number(env.flat)}`, fromHTML(from.flat, number)],
      resistanceStep(env.resistance, from),
      env.critRate && ['会心ダメージ', '×2', fromHTML([[`${name.replace(/（.*/, '')}の会心ダメージは100%に決まっています`, '']])],
      env.critRate && ['会心率', percent(Math.min(1, env.critRate)), fromHTML(from.critRate)],
    ]) + statList(null, { log, typed, stats }, true);
  }

  /** 何人かで起こす反応 */
  function sharedHTML({ id, element, parts }, whoOf) {
    return `
      <p class="dmg-hint">${parts.length > 1 ? 'ダメージの大きい順に、1番目の全部、2番目の2分の1、3番目と4番目の12分の1を足します。' : '1人で反応を起こしたときのダメージです。'}</p>
      ${parts.map((part, i) => `
        <details class="why-person"${i ? '' : ' open'}>
          <summary><span>${part.char.name}${parts.length > 1 ? `<small>${['全部', '2分の1', '12分の1', '12分の1'][i]}を足す</small>` : ''}</span><b>${number(part.average)}</b></summary>
          ${specialHTML(id, element, { ...part, who: whoOf(part.who) })}
        </details>`).join('')}`;
  }

  /** @param {string} key - 攻撃の名前（js/damage-optimize.js の targetOf と同じ） */
  function open(key) {
    const results = calculate();
    const { typed, stats, buffs, hits, specials, reactions } = results;
    const kind = key[0], name = key.slice(1);
    const found = kind === 's' ? specials.find(s => s.label === name) : kind === 'r' ? reactions.find(r => r.id === name) : hits.find(h => h.key === key);
    if (!found) return;
    // 1人分の計算に使う、バフの一覧と、もとの能力値。仲間の能力値には、能力値を上げるバフがもう入っている
    const whoOf = who => ({
      ...who, resLog: buffs.log, ...(who.char === current.char ? { start: typed }
        : { start: who.stats, startName: '戦闘中の数値', buffs: { ...who.buffs, log: who.buffs.log.filter(row => !row.stat) } }),
    });
    const body = kind === 's' ? sharedHTML(found, whoOf)
      : kind === 'r' ? reactionHTML(found, results)
        : found.react ? specialHTML(found.react, found.element, { calc: found.calc, who: whoOf({ char: current.char, stats, buffs, level: typed.level }) }, found)
          : found.fixed ? listHTML([['能力値で変わらないダメージ', number(found.fixed)], resistanceStep(resistanceOf(found.element, hitBuffs(buffs, found.raw, found.element).resDown),
            sourcesOf(buffs.log, b => ({ resDown: hitBuffs(b, found.raw, found.element).resDown })))])
            : hitHTML(found, results);
    ArtifactUI.openPanel(`${found.label || found.name}`, `${totalHTML(found.damage)}<p class="dmg-hint">上から順に、掛けたり足したりすると「会心なし」になります。会心ダメージを掛けると「会心」です。</p>${body}`);
  }

  $('dmgContent').addEventListener('click', e => {
    const row = e.target.closest('tr');
    const why = e.target.closest('[data-why]') || row?.querySelector('[data-why]'); // 行のどこを押してもよい
    if (why) open(why.dataset.why);
  });
  return { open };
})();
