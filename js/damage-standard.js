/**
 * damage-standard.js — ダメージ計算ページの「仮の聖遺物」（js/damage-optimize.js の後に読み込む）
 * ============================================================
 * 聖遺物を登録していなくても、平均的な聖遺物を着けたときのダメージを見られるようにする。決まりは js/damage-panel.js の standard。
 * 配分は、入力の rolls（{ cr: 回数, … }）に保存する。おまかせの条件は fit（{ target, er, mains }）。
 * おまかせの計算は、聖遺物の最適化と同じ手順（program）を使う。
 * ============================================================
 */
const StandardArtifacts = (() => {
  const { ROLLS, ROLL_CAP, LIQUID } = DamagePanel;
  const STATS = Object.keys(ROLLS);
  const isUsed = input => input.statMode === 'auto' && input.artSource === 'standard';
  /** ★4のセットを選んでいるときの、★4の部位の数 */
  const fourStars = ({ set1, set2 }) => {
    const isFour = id => sets.find(s => s.id === id)?.rarity === 4;
    if (set2 && set2 !== set1) return [set1, set2].filter(isFour).length * 2;
    return isFour(set1) ? 4 : 0;
  };
  /** 仮の聖遺物5つ。登録した聖遺物と同じ形 */
  const listOf = input => DamagePanel.standard(input, fourStars(input));

  /* ── おまかせの配分 ── */
  /** 選んだ攻撃。選んでいないか、今の設定で出ない攻撃なら、一番強い攻撃 */
  function targetOf({ target }) {
    if (target === DamageOptimize.ROTATION ? DamageRotation.rowsFor(current.char.id).length : target && DamageOptimize.targetOf(target)) return target;
    return DamageOptimize.strongest();
  }

  /**
   * ダメージが一番高くなる配分を探す
   * @param {string} target - 上げたいダメージ（js/damage-optimize.js の targetOf の id）
   * @param {object} fit - { er: 最低限ほしい元素チャージ効率（%）, mains: メインステータスも選び直すか }
   * @returns {object|null} { sands, goblet, circlet, rolls }。元素チャージ効率が足りなければ null
   */
  function allocate(target, { er, mains }) {
    const { input } = current;
    const two   = [...new Set([input.set1, input.set2])].filter(Boolean);
    const trial = { four: two.length === 1 ? two[0] : '', two };
    const { programs, base } = DamageOptimize.attempt({ artSource: 'equip', equip: {} }, trial, () => ({
      programs: DamageOptimize.programsOf({ target, crit: false }, er > 0 ? [[DamageOptimize.FROM.er, er / 100]] : []), base: current.sheet.base,
    }));
    if (!programs.length) return null;
    const four    = fourStars(input);
    const vector  = (main, rolls) => DamagePanel.standard({ ...input, ...main, rolls }, four).map(a => DamageOptimize.vectorOf(a, base))
      .reduce((sum, v) => sum.map((x, i) => x + v[i]));
    // サブステータス1回分。種類ごとの上限はメインステータスで変わるので、ここでは決まった形で測る
    const free    = { sands: '', goblet: '', circlet: '' };
    const steps   = STATS.map(stat => vector(free, { [stat]: 1 }).map((x, i) => x - vector(free, {})[i]));
    const total   = LIQUID - 2 * four;

    /** 決まったメインステータスでの、一番良い配分 */
    function spread(main) {
      const now    = vector(main, {}).map((x, i) => x + programs[0].start[i]);
      const caps   = STATS.map(stat => ROLL_CAP * DamagePanel.standardMains({ ...input, ...main }).filter(m => m !== stat).length);
      const counts = STATS.map(() => 0);
      const move   = (i, times) => {
        counts[i] += times;
        for (let k = 0; k < now.length; k++) now[k] += steps[i][k] * times;
      };
      const score  = () => DamageSearch.evaluateAll(programs, now);
      let left = total;
      const charge = STATS.indexOf('er');
      while (score() < 0 && left > 0 && counts[charge] < caps[charge]) { move(charge, 1); left -= 1; }
      let best = score();
      if (best < 0) return null;
      const better = value => value > best * (1 + 1e-12);
      /** 変え方を全部試して、一番良いものにする。from が無ければ、残りから足す */
      const improve = (froms, amount) => {
        let pick = null, top = best;
        froms.forEach(from => {
          if (from !== null && counts[from] < amount) return;
          if (from !== null) move(from, -amount);
          STATS.forEach((_, to) => {
            if (to === from || counts[to] + amount > caps[to]) return;
            move(to, amount);
            const value = score();
            if (value > top * (1 + 1e-12)) { top = value; pick = [from, to]; }
            move(to, -amount);
          });
          if (from !== null) move(from, amount);
        });
        if (!pick || !better(top)) return false;
        if (pick[0] !== null) move(pick[0], -amount);
        move(pick[1], amount);
        best = top;
        return true;
      };
      const all = STATS.map((_, i) => i);
      while (left > 0) {
        if (!improve([null], 1)) { // どれを増やしても変わらないときは、空いている所に置く
          const spare = all.find(i => counts[i] < caps[i]);
          if (spare === undefined) break;
          move(spare, 1);
          best = score();
        }
        left -= 1;
      }
      while (improve(all, 1) || improve(all, 2) || improve(all, 3)); // 入れ替えて良くなるなら入れ替える
      return { damage: best, ...main, rolls: Object.fromEntries(STATS.map((stat, i) => [stat, counts[i]]).filter(([, n]) => n)) };
    }

    const chosen = Object.fromEntries(DamagePanel.PIECES.map(({ key }) => [key, input[key]]));
    const listOfMains = ({ key, mains: list }) => (mains ? [chosen[key], ...list.filter(m => m !== chosen[key] && isUseful(m))] : [chosen[key]]);
    /** ダメージに関係するメインステータスか。元素チャージ効率は、条件があるときのために残す */
    const isUseful = main => main === 'er' || (main !== 'heal' && DamageOptimize.vectorOf({ rarity: 5, level: 20, main, subs: [] }, base).some(Boolean));
    const [sands, goblets, circlets] = DamagePanel.PIECES.map(listOfMains);
    const found = sands.flatMap(s => goblets.flatMap(g => circlets.map(c => spread({ sands: s, goblet: g, circlet: c })))).filter(Boolean);
    if (!found.length) return null;
    const { damage, ...best } = found.reduce((top, f) => (f.damage > top.damage * (1 + 1e-9) ? f : top));
    return { ...best, damage };
  }

  /* ── 画面 ── */
  const nameOfTarget = target => (target === DamageOptimize.ROTATION ? 'ローテーションの合計' : `「${DamageOptimize.targetOf(target).label || DamageOptimize.targetOf(target).name}」`);
  /** おまかせの条件で選んだ攻撃の名前。今の設定で出ない攻撃なら、一番強い攻撃を使う */
  const fitName = target => (target && targetOf({ target }) === target ? nameOfTarget(target) : '一番強い攻撃');
  /** 折りたたんでいるときに見せる、おまかせの条件 */
  function fitText(input) {
    const { target, er, mains } = { target: '', er: 0, mains: true, ...input.fit };
    return [fitName(target), er ? `元素チャージ効率${er}%以上` : '', mains ? 'メインステータスも選ぶ' : 'メインステータスは変えない'].filter(Boolean).join('、');
  }

  /** owner は、表示中のキャラか仲間。おまかせの振り分けは、仲間には出さない */
  function html(owner, mainsHTML) {
    const { char, input } = owner;
    const four  = fourStars(input);
    const free  = LIQUID - 2 * four;
    const rolls = DamagePanel.rollsOf(input, four);
    const left  = free - Object.values(rolls).reduce((a, b) => a + b, 0);
    const list  = DamagePanel.standardMains(input);
    const fit   = { target: '', er: 0, mains: true, ...input.fit };
    const nameOf = stat => DamagePanel.SUBS.find(s => s.to === stat).label;
    const now   = STATS.filter(stat => rolls[stat]).sort((a, b) => rolls[b] - rolls[a]).map(stat => `${nameOf(stat)}${rolls[stat]}回`);
    return `
      ${mainsHTML}
      <details class="dmg-fold" ${foldAttr(`rolls:${char.id}`)}>
        <summary><span><b>サブステータスの振り分け</b><span class="dmg-mate__now">${[...now, ...(left ? [`残り${left}回`] : [])].join('、')}</span></span></summary>
        <p class="dmg-hint">持っていなくても、平均的な聖遺物を着けたときの強さを見られます。Lv.最大の聖遺物5つで、サブステータスは、全種類が2回ずつ伸びたうえに、好きな所へ${free}回分を振り分けます（KQM Standards の基準）。${
          four ? '★4のセットなので、★4の部位の分だけ低くしています。' : ''}</p>
        <h4 class="std-title">回数<span class="${left ? 'std-left' : ''}">残り${left}回</span></h4>
        <div class="dmg-fields">${STATS.map(stat => {
          const max = Math.min(ROLL_CAP * list.filter(m => m !== stat).length, rolls[stat] + left);
          return `<label class="dmg-field"><span class="dmg-field__label">${nameOf(stat)}</span>
            <select class="dmg-input dmg-select" data-roll="${stat}">${Array.from({ length: max + 1 }, (_, n) => `<option value="${n}"${n === rolls[stat] ? ' selected' : ''}>${n}回</option>`).join('')}</select></label>`;
        }).join('')}</div>
      </details>
      ${owner === current ? `
      <details class="dmg-fold" ${foldAttr('fit')}>
        <summary><span><b>おまかせの条件</b><span class="dmg-mate__now" id="dmgFitNow">${fitText(input)}</span></span></summary>
        <div class="dmg-fields">
          <label class="dmg-field dmg-field--wide"><span class="dmg-field__label">上げたいダメージ</span>
            <select class="dmg-input dmg-select" data-fit="target"><option value="">一番強い攻撃</option>${DamageOptimize.targetOptions(fit.target)}</select></label>
          <label class="dmg-field dmg-field--wide"><span class="dmg-field__label">最低限ほしい元素チャージ効率</span><span class="dmg-field__box">
            <input type="number" inputmode="decimal" step="any" min="0" class="dmg-input" data-fit="er" placeholder="指定なし" value="${fit.er || ''}"><span class="dmg-field__unit">%</span></span></label>
          <label class="dmg-check"><input type="checkbox" data-fit="mains"${fit.mains ? ' checked' : ''}> メインステータスも選んでもらう</label>
        </div>
      </details>
      <button type="button" class="relic-btn relic-btn--main std-fit" data-action="fit">一番強くなるように振り分ける</button>
      <p class="dmg-hint" id="dmgFit" role="status"></p>` : ''}`;
  }

  /** 振り分けか、おまかせの条件を変えたとき。変えた内容を返す */
  function onInput(el, input) {
    const { roll, fit } = el.dataset;
    if (roll) return { rolls: { ...DamagePanel.rollsOf(input, fourStars(input)), [roll]: Number(el.value) } };
    const value = el.type === 'checkbox' ? el.checked : fit === 'er' ? Math.max(0, Number(el.value) || 0) : el.value;
    return { fit: { mains: true, ...input.fit, [fit]: value } };
  }

  /** 「一番強くなるように振り分ける」を押したとき */
  function runFit() {
    const fit    = { target: '', er: 0, mains: true, ...current.input.fit };
    const target = targetOf(fit);
    const scoreOf = () => DamageOptimize.scoreOf({ target, crit: false });
    const name   = nameOfTarget(target);
    const before = scoreOf();
    const best   = allocate(target, fit);
    if (!best) {
      $('dmgFit').textContent = fit.mains ? 'この元素チャージ効率には、聖遺物だけでは届きません。数値を下げてください。'
        : 'この元素チャージ効率には届きません。数値を下げるか、メインステータスも選んでもらってください。';
      return;
    }
    const { damage, ...values } = best;
    change(values);
    const after = scoreOf();
    $('dmgFit').textContent = after > before * 1.0005 ? `${name}の期待値が、${number(before)}から${number(after)}になりました。`
      : after < before * 0.9995 ? `元素チャージ効率を優先したので、${name}の期待値は${number(before)}から${number(after)}になりました。`
        : `${name}は、もう一番強い振り分けです（期待値 ${number(after)}）。`;
    $('dmgInput').querySelector('[data-action="fit"]').focus({ preventScroll: true });
  }

  return { isUsed, listOf, allocate, targetOf, html, fitText, onInput, runFit };
})();
