/**
 * damage-buffs.js — ダメージ計算ページの、自分で足すバフとデバフ（js/damage.js の後に読み込む）
 * ============================================================
 * 武器や仲間などの一覧に無い効果を、種類と量を選んで足す。書き方は js/damage-gear.js のバフと同じ to。
 * 行は { to, value（画面の単位。割合は 46.6 のような%の数）, on, team }。
 *   team が無い行は、そのキャラの入力（gw_damage_{id} の buffs）に保存する。
 *   team の行は、同じ顔ぶれのチームで共通（gw_buffs_{id を並べたもの}）。
 * ============================================================
 */
const DamageBuffs = (() => {
  const CRIT   = [['cr', '会心率'], ['cd', '会心ダメージ']];
  const KINDS  = [['na', '通常攻撃'], ['ca', '重撃'], ['pa', '落下攻撃'], ['sk', '元素スキル'], ['bu', '元素爆発']];
  const kindOf = element => (element === 'physical' ? 'phys' : element);
  const named  = element => (element === 'physical' ? '物理' : `${ELEMENT_NAMES[element]}元素`);
  const GROUPS = [
    { label: '能力値', items: [
      ['atk', '攻撃力%'], ['fatk', '攻撃力（実数）', true], ['hp', 'HP%'], ['fhp', 'HP（実数）', true], ['def', '防御力%'], ['fdef', '防御力（実数）', true],
      ['em', '元素熟知', true], ['cr', '会心率'], ['cd', '会心ダメージ'], ['er', '元素チャージ効率'],
    ] },
    { label: 'ダメージバフ', items: [
      ['dmg', '与えるダメージ'], ['el', '全元素ダメージ'], ...ELEMENT_ORDER.map(e => [kindOf(e), `${named(e)}ダメージ`]),
      ...KINDS.map(([key, name]) => [key, `${name}ダメージ`]), ['na.el', '元素ダメージの通常攻撃'],
    ] },
    { label: '一部の攻撃だけの会心', items: [...KINDS.map(([key, name]) => [key, name]), ...ELEMENT_ORDER.map(e => [kindOf(e), `${named(e)}ダメージ`])]
      .flatMap(([key, name]) => CRIT.map(([crit, label]) => [`${crit}.${key}`, `${name}の${label}`])) },
    { label: '反応ダメージ', items: [
      ['react', 'すべての反応ダメージ'],
      ...[...Object.entries(DamageCore.REACTIONS).map(([id, r]) => [id, r.name]), ...DamageCore.TRANSFORMATIVE.map(r => [r.id, r.name.replace(/（.*/, '')]),
        ['lunar', '月反応'], ['stellar', '星反応'], ...Object.entries(DamageCore.SPECIAL).map(([id, r]) => [id, r.name])].map(([id, name]) => [id, `${name}ダメージ`]),
    ] },
    { label: '月反応・星反応の特別なバフ', items: [['lunar', '月反応'], ['stellar', '星反応']]
      .flatMap(([id, name]) => [[`base.${id}`, `${name}の基礎ダメージ`], [`up.${id}`, `${name}ダメージの向上`]]) },
    { label: '1ヒットに足す固定値', items: [['+all', '通常攻撃や元素スキルなどすべてに足す値', true], ...KINDS.map(([key, name]) => [`+${key}`, `${name}に足す値`, true])] },
    { label: '敵へのデバフ', items: [
      ...ELEMENT_ORDER.map(e => [`res.${kindOf(e)}`, `敵の${named(e)}耐性ダウン`]), ['res.all', '敵のすべての耐性ダウン'],
      ['defdown', '敵の防御力ダウン'], ['ign', '敵の防御力を無視'],
    ] },
  ];
  const isFlat  = new Map(GROUPS.flatMap(g => g.items).map(([to, , flat]) => [to, Boolean(flat)]));

  const keyOf   = members => `gw_buffs_${[...members].sort().join('_')}`;
  const members = page => [page.char.id, ...page.mates.map(m => m.char.id)];
  /** 知らない種類や、壊れた行は使わない */
  const valid   = rows => (Array.isArray(rows) ? rows.filter(r => isFlat.has(r?.to)) : []);

  /** このチームで保存した、チーム全員へのバフ。無ければ null */
  const saved = ids => load(keyOf(ids));
  /** 1人の計算に使う行。read は loadMate と同じ */
  const rowsOf = ({ input, ...page }, read) => [...valid(input.buffs), ...valid(read(keyOf(members(page)))).map(r => ({ ...r, team: true }))];

  function store() {
    const { buffs, input } = current;
    const team = buffs.filter(r => r.team).map(({ team: _, ...row }) => row);
    input.buffs = buffs.filter(r => !r.team);
    if (team.length || saved(members(current))) save(keyOf(members(current)), team);
  }
  /** 仲間を選び直したとき。新しい顔ぶれの分がまだ無ければ、今のものを引き継ぐ */
  function onTeamChange() {
    const kept = saved(members(current)) ? rowsOf(current, load).filter(r => r.team) : current.buffs.filter(r => r.team);
    current.buffs = [...current.buffs.filter(r => !r.team), ...kept];
    store();
  }

  /** 計算に足すバフ（DamageGear.resolve の結果と同じ形） */
  const activeOf = ({ buffs }) => buffs.filter(r => r.on && r.value > 0).map(({ to, value }) => ({ to, value: isFlat.get(to) ? value : value / 100 }));

  /* ── 画面 ── */
  function rowHTML(row, i) {
    const { to, value, on, team } = row;
    const useless = !current.isUseful({ to }, true);
    return `
      <li class="buff-row${on ? '' : ' is-off'}" data-row="${i}">
        <input type="checkbox" data-buff="on" aria-label="このバフを計算に入れる"${on ? ' checked' : ''}>
        <select class="dmg-input dmg-select" data-buff="to" aria-label="種類">${GROUPS.map(({ label, items }) => `<optgroup label="${label}">
          ${items.map(([key, name]) => `<option value="${key}"${key === to ? ' selected' : ''}>${name}</option>`).join('')}</optgroup>`).join('')}</select>
        <button type="button" class="buff-row__delete" data-buff-delete="${i}" aria-label="このバフを消す">×</button>
        <span class="dmg-field__box"><input type="number" inputmode="decimal" step="any" min="0" class="dmg-input" data-buff="value" aria-label="量" placeholder="0" value="${value || ''}">${
          isFlat.get(to) ? '' : '<span class="dmg-field__unit">%</span>'}</span>
        <select class="dmg-input dmg-select" data-buff="team" aria-label="対象">
          <option value="">${current.char.name}だけ</option><option value="1"${team ? ' selected' : ''}>チーム全員</option></select>
        ${useless ? `<p class="buff-row__note">${current.char.name}のダメージには関係しない効果です。</p>` : ''}
      </li>`;
  }
  function render() {
    $('dmgBuffRows').innerHTML = current.buffs.map(rowHTML).join('');
  }

  /** 行の内容を変えたとき */
  function onInput(el) {
    const index = Number(el.closest('[data-row]').dataset.row);
    const row   = current.buffs[index];
    const part  = el.dataset.buff;
    row[part] = { on: () => el.checked, to: () => el.value, value: () => Math.max(0, Number(el.value) || 0), team: () => Boolean(el.value) }[part]();
    store();
    if (part === 'value') return; // 入力の途中で欄を作り直さない
    render();
    $('dmgBuffRows').querySelector(`[data-row="${index}"] [data-buff="${part}"]`).focus({ preventScroll: true });
  }
  /** @param {'buff'|'debuff'} kind */
  function add(kind) {
    current.buffs.push(kind === 'debuff' ? { to: `res.${current.char.element}`, value: 0, on: true, team: true } : { to: 'atk', value: 0, on: true });
    store();
    render();
    $('dmgBuffRows').querySelector('li:last-child [data-buff="to"]').focus();
  }
  function remove(index) {
    current.buffs.splice(index, 1);
    store();
    render();
    ($('dmgBuffRows').querySelector(`[data-buff-delete="${Math.min(index, current.buffs.length - 1)}"]`) || $('dmgInput').querySelector('[data-action="buff"]')).focus();
  }

  /* ── 前の形の保存内容を直す ── */
  const OLD = { extraBonus: 'dmg', flat: '+all', reactionBonus: 'react', resDown: 'res.all', defDown: 'defdown', defIgnore: 'ign' };
  /** 種類が6つの欄だけだったころの入力を、行に直す */
  function upgrade(build) {
    if (typeof build !== 'object' || !build || !Object.keys(OLD).some(key => key in build)) return build;
    const rest = Object.fromEntries(Object.entries(build).filter(([key]) => !(key in OLD)));
    return { ...rest, buffs: [...(build.buffs || []), ...Object.entries(OLD).filter(([key]) => build[key] > 0).map(([key, to]) => ({ to, value: build[key], on: true }))] };
  }
  function migrate() {
    const each = (key, change) => {
      const value = load(key);
      if (value) save(key, change(value));
    };
    const all  = builds => Object.fromEntries(Object.entries(builds).map(([key, build]) => [key, upgrade(build)]));
    characters.forEach(c => each(`gw_damage_${c.id}`, upgrade));
    each('gw_teams', teams => teams.map(t => ({ ...t, builds: all(t.builds) })));
    each('gw_team_undo', undo => ({ ...undo, values: all(undo.values) }));
  }

  return { keyOf, saved, rowsOf, activeOf, onTeamChange, render, onInput, add, remove, migrate };
})();
