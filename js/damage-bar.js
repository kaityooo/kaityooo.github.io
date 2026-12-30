/**
 * damage-bar.js — ダメージ計算ページの下に出し続ける、選んだ攻撃のダメージ（js/damage-optimize.js の後に読み込む）
 * ============================================================
 * 入力しながら、ダメージと、1つ前の変更からの差を見られるようにする。
 * 「ここを基準にする」を押すと、もう一度押すまで、そのときのダメージと比べ続ける。
 * 選んだ攻撃は、キャラごとに localStorage の gw_damage_watch に保存する。選んでいなければ、開いたときに一番強い攻撃。
 * ============================================================
 */
const DamageBar = (() => {
  const KEY = 'gw_damage_watch';
  let typing = ''; // 数値を入力している欄。「300」と打つ途中の「3」や「30」とは比べない

  const html = () => `
    <div class="dmg-bar" id="dmgBar">
      <label class="dmg-bar__attack">
        <span class="dmg-bar__label">見ているダメージ（期待値）</span>
        <select class="dmg-bar__select" id="dmgWatch"></select>
      </label>
      <p class="dmg-bar__value" role="status"><b id="dmgBarNow"></b><span id="dmgBarGain"></span></p>
      <button type="button" class="dmg-bar__pin" id="dmgPin"></button>
    </div>`;

  function init() {
    $('dmgWatch').addEventListener('change', e => {
      current.watch = e.target.value;
      save(KEY, { ...load(KEY), [current.char.id]: current.watch });
      show();
    });
    $('dmgPin').addEventListener('click', () => {
      current.pinned = !current.pinned;
      current.before = current.pinned ? current.shown : null;
      show();
    });
    $('dmgContent').addEventListener('focusout', () => { typing = ''; });
  }

  /** 全部の攻撃の期待値。見る攻撃を変えても、前の変更と比べられるように、まとめて覚えておく */
  function valuesOf({ hits, specials, reactions }) {
    const values = Object.fromEntries([
      ...hits.map(h => [h.key, h.damage.average]), ...specials.map(s => [`s${s.label}`, s.damage.average]), ...reactions.map(r => [`r${r.id}`, r.damage]),
    ]);
    if (DamageRotation.rowsFor(current.char.id).length) values[DamageOptimize.ROTATION] = DamageOptimize.scoreOf({ target: DamageOptimize.ROTATION, crit: false });
    return values;
  }

  /** @param {HTMLElement} [el] - 操作した欄 */
  function update(results, el) {
    const field = el?.type === 'number' ? Object.entries(el.dataset).join() : '';
    const same  = field && field === typing;
    typing = field;
    if (current.shown && !current.pinned && !same) current.before = current.shown;
    current.shown = valuesOf(results);
    show();
  }

  function show() {
    const { shown, before, pinned, char } = current;
    if (!(current.watch in shown)) { // 開いたときと、命ノ星座などを変えて、その攻撃が無くなったとき
      const saved = load(KEY)?.[char.id];
      current.watch = saved in shown ? saved : DamageOptimize.strongest();
    }
    $('dmgWatch').innerHTML = DamageOptimize.targetOptions(current.watch);
    const now  = shown[current.watch];
    const old  = before?.[current.watch];
    const rate = old ? (now / old - 1) * 100 : 0;
    const same = Math.abs(rate) < 0.05;
    const gain = $('dmgBarGain');
    $('dmgBarNow').textContent = number(now);
    gain.innerHTML = !old ? (before ? '前は出なかった攻撃' : '') : same ? '変化なし'
      : `${rate > 0 ? '+' : '−'}${Math.abs(rate).toFixed(1)}%<i>（${pinned ? '基準' : '前'} ${number(old)}）</i>`;
    gain.className = !old || same ? '' : rate > 0 ? 'is-up' : 'is-down';
    $('dmgPin').textContent = pinned ? '基準を外す' : 'ここを基準にする';
    $('dmgPin').setAttribute('aria-pressed', String(Boolean(pinned)));
  }

  return { html, init, update };
})();
