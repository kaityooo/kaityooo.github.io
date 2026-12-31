/**
 * damage-bar.js — ダメージ計算ページの下に出し続ける、選んだ攻撃のダメージ（js/damage-optimize.js の後に読み込む）
 * ============================================================
 * 入力しながら、ダメージと、1つ前の変更からの差を見られるようにする。
 * 「ここを基準にする」を押すと、もう一度押すまで、そのときのダメージと比べ続ける。
 * 仲間に切り替えて装備を変えている間も、見ているキャラのダメージを出し続ける（チームから外れたら、表示中のキャラに変える）。
 * 選んだ攻撃は、キャラごとに localStorage の gw_damage_watch に保存する。選んでいなければ、開いたときに一番強い攻撃。
 * どのキャラを見ているかと、基準にしたダメージは、gw_damage_bar に保存する（ページが読み込み直されても続けられるように）。
 * ============================================================
 */
const DamageBar = (() => {
  const KEY = 'gw_damage_watch';
  const STATE = 'gw_damage_bar';
  const MEMBER = '@'; // 「○○のダメージを見る」の選択肢の印
  let typing = ''; // 数値を入力している欄。「300」と打つ途中の「3」や「30」とは比べない
  /** 見ているキャラ。shown は攻撃ごとの期待値、before は比べる相手、watch は選んだ攻撃 */
  let seen = { id: '' };
  let page;        // 前に計算したときの、表示中のキャラの画面
  let request = 0;

  const html = () => `
    <div class="dmg-bar" id="dmgBar">
      <label class="dmg-bar__attack">
        <span class="dmg-bar__label" id="dmgWatchName"></span>
        <select class="dmg-bar__select" id="dmgWatch"></select>
      </label>
      <p class="dmg-bar__value" role="status"><b id="dmgBarNow"></b><span id="dmgBarGain"></span></p>
      <button type="button" class="dmg-bar__pin" id="dmgPin"></button>
    </div>`;

  const keep = () => save(STATE, { id: seen.id, ...(seen.pinned && { pinned: true, before: seen.before }) });

  function init() {
    seen = { ...seen, ...load(STATE) };
    $('dmgWatch').addEventListener('change', e => {
      const { value } = e.target;
      if (value.startsWith(MEMBER)) {
        seen = { id: value.slice(1) };
        keep();
        refresh();
        return;
      }
      seen.watch = value;
      save(KEY, { ...load(KEY), [seen.id]: value });
      show();
    });
    $('dmgPin').addEventListener('click', () => {
      seen.pinned = !seen.pinned;
      seen.before = seen.pinned ? seen.shown : null;
      keep();
      show();
    });
    $('dmgContent').addEventListener('focusout', () => { typing = ''; });
  }

  /** 今の current の、全部の攻撃の期待値。見る攻撃を変えても、前の変更と比べられるように、まとめて覚えておく */
  function valuesOf({ hits, specials, reactions }) {
    const values = Object.fromEntries([
      ...hits.map(h => [h.key, h.damage.average]), ...specials.map(s => [`s${s.label}`, s.damage.average]), ...reactions.map(r => [`r${r.id}`, r.damage.average]),
    ]);
    if (DamageRotation.rowsFor(current.char.id).length) values[DamageOptimize.ROTATION] = DamageOptimize.scoreOf({ target: DamageOptimize.ROTATION, crit: false });
    return values;
  }
  const read = results => ({ shown: valuesOf(results), best: DamageOptimize.strongest(), options: DamageOptimize.targetOptions() });

  /** 見ているキャラのダメージを出し直す。isSame は、前の内容と比べないか */
  async function refresh(isSame, results) {
    const mine = ++request;
    if (seen.id === current.char.id) { put(read(results || calculate()), isSame); return; }
    const team = SavedTeams.snapshot();
    const { id } = seen;
    const watched = await openCharacter(id, SavedTeams.readerOf(team, id)); // データは読み込んであるので、待たない
    if (mine === request) put(tryPage(watched, () => read(calculate())), isSame);
  }
  function put({ shown, best, options }, isSame) {
    if (seen.shown && !seen.pinned && !isSame) seen.before = seen.shown;
    Object.assign(seen, { shown, best, options });
    show();
  }

  /** @param {HTMLElement} [el] - 操作した欄 */
  function update(results, el) {
    const field = el?.type === 'number' ? Object.entries(el.dataset).join() : '';
    const same  = field && field === typing;
    typing = field;
    const isMember = [current.char, ...current.mates.map(m => m.char)].some(c => c.id === seen.id);
    if (!isMember) {
      seen = { id: current.char.id };
      keep();
    }
    const isSwitched = page !== current; // キャラを切り替えただけなら、ダメージは変わっていない
    page = current;
    refresh(same || isSwitched, results);
  }

  function show() {
    const { id, shown, before, pinned } = seen;
    if (!(seen.watch in shown)) { // 開いたときと、命ノ星座などを変えて、その攻撃が無くなったとき
      const saved = load(KEY)?.[id];
      seen.watch = saved in shown ? saved : seen.best;
    }
    const nameOf = member => characters.find(c => c.id === member).name;
    const others = [current.char.id, ...current.mates.map(m => m.char.id)].filter(member => member !== id);
    $('dmgWatchName').textContent = `${nameOf(id)}のダメージ（期待値）`;
    $('dmgWatch').innerHTML = seen.options + (others.length ? `<optgroup label="ほかのキャラのダメージ">${others.map(member => `<option value="${MEMBER}${member}">${nameOf(member)}のダメージを見る</option>`).join('')}</optgroup>` : '');
    $('dmgWatch').value = seen.watch;
    const now  = shown[seen.watch];
    const old  = before?.[seen.watch];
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
