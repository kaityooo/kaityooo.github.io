/**
 * damage-saved.js — ダメージ計算ページの、チームの保存と比較（js/damage.js の後に読み込む）
 * ============================================================
 * チーム1つには、4人それぞれのダメージ計算の入力（レベル、武器、聖遺物、効果のオンオフなど）、仲間としての設定、敵、ローテーション、自分で足したバフを保存する。
 * 開くと、その内容を1人ずつの保存場所（gw_damage_{id} など）に書き戻す。聖遺物は、登録したものの id だけを持つ。
 * 比べるときは、書き戻さずに、保存した内容から4人分のダメージを計算する。
 * ============================================================
 */
const SavedTeams = (() => {
  const KEY = 'gw_teams', OPEN = 'gw_team_open', UNDO = 'gw_team_undo';
  const MAX_COMPARE = 4;
  const escape = text => String(text).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const nameOf = id => characters.find(c => c.id === id)?.name || id;
  const teams  = () => load(KEY) || [];
  /** 開いているチーム。先頭のキャラのページか、同じ4人を選んでいる仲間のページのときだけ */
  function opened() {
    const now  = [current.char.id, ...current.mates.map(m => m.char.id)];
    const team = teams().find(t => t.id === load(OPEN));
    return team && (team.members[0] === now[0] || (now.length === team.members.length && now.every(id => team.members.includes(id)))) ? team : null;
  }

  function store(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; }
  }

  /** 今の画面の内容を、チームの形にする */
  function snapshot() {
    const { char, input, mates } = current;
    const members = [char.id, ...mates.map(m => m.char.id)];
    const { own, foe } = splitInput(input);
    const buildOf = id => {
      const saved = id === char.id ? own : load(`gw_damage_${id}`);
      if (!saved) return null; // 自分のページをまだ開いていないキャラ
      const { team, ...build } = saved;
      return build;
    };
    return JSON.parse(JSON.stringify({
      members, foe, builds: Object.fromEntries(members.map(id => [id, buildOf(id)])), mates: Object.fromEntries(members.map(id => [id, load(mateKey(id))])),
      rotation: DamageRotation.saved(members), buffs: DamageBuffs.saved(members) || [],
    }));
  }

  /** 保存した内容と同じか。項目の順番は気にしない */
  function isSame(a, b) {
    const sorted = value => (value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value);
    return [t => [...t.members].sort(), t => t.foe, t => t.builds, t => t.mates, t => t.rotation || null, t => t.buffs || []].every(part => JSON.stringify(sorted(part(a))) === JSON.stringify(sorted(part(b))));
  }

  /** キャラごとの保存場所の代わりに、チームの内容から読む関数。viewed は、ダメージを出すキャラ */
  const readerOf = (team, viewed) => key => {
    if (key === 'gw_damage_enemy') return team.foe;
    if (key === DamageBuffs.keyOf(team.members)) return team.buffs;
    const id = team.members.find(m => key === mateKey(m) || key === `gw_damage_${m}`);
    if (!id) return null;
    if (key === mateKey(id)) return team.mates[id];
    return id === viewed ? inputOf(team, id) : team.builds[id];
  };
  /** チームの1人の、自分のページの入力 */
  function inputOf(team, id) {
    // まだ入力していないキャラは、初期値の設定のとおりに始める
    const build = { statMode: 'auto', ...(!team.builds[id] && { effectStart: Defaults.get().effectStart }), ...team.builds[id], team: team.members.filter(m => m !== id) };
    if (!team.builds[id]) wearOwned(build, id);
    return build;
  }

  /* ── 保存と書き戻し ── */
  function saveAs(name) {
    const team = { id: Date.now().toString(36), name, ...snapshot() };
    if (!store([...teams(), team])) return false;
    save(OPEN, team.id);
    return true;
  }
  function overwrite(id) {
    return store(teams().map(t => {
      if (t.id !== id) return t;
      const now  = snapshot();
      const main = t.members[0]; // 仲間のページから上書きしても、先頭のキャラは変えない
      if (now.members.includes(main)) now.members = [main, ...now.members.filter(m => m !== main)];
      return { ...t, ...now };
    }));
  }

  /** 書き換える前の内容を取っておいてから、チームの内容を1人ずつの保存場所に書く */
  async function openTeam(team) {
    const values = {
      gw_damage_enemy: team.foe, [OPEN]: team.id, [DamageBuffs.keyOf(team.members)]: team.buffs || [], ...(team.rotation && { [DamageRotation.keyOf(team.members)]: team.rotation }),
      ...Object.fromEntries(team.members.flatMap(id => [[`gw_damage_${id}`, team.builds[id] && inputOf(team, id)], [mateKey(id), team.mates[id]]])),
    };
    // 先頭のキャラは、仲間を覚えておくために必ず書く
    values[`gw_damage_${team.members[0]}`] = inputOf(team, team.members[0]);
    save(UNDO, { char: current.char.id, name: team.name, values: Object.fromEntries(Object.keys(values).map(key => [key, load(key)])) });
    Object.entries(values).forEach(([key, value]) => save(key, value));
    await selectCharacter(team.members[0]);
  }
  async function undo({ char, values }) {
    Object.entries(values).forEach(([key, value]) => save(key, value));
    localStorage.removeItem(UNDO);
    await selectCharacter(char);
  }

  /* ── 計算 ── */
  /** チームの1人のダメージと能力値 */
  async function resultOf(team, id) {
    const page = await openCharacter(id, readerOf(team, id));
    return tryPage(page, () => ({ id, sheet: page.sheet, rows: DamageRotation.attacks() }));
  }
  async function resultsOf(team) {
    const members = team.members.filter(id => characters.some(c => c.id === id));
    return Object.fromEntries((await Promise.all(members.map(id => resultOf(team, id)))).map(r => [r.id, r]));
  }
  const strongest = rows => rows.reduce((top, r) => (r.average > top.average ? r : top), rows[0]);

  /* ── 画面: 保存したチームの一覧 ── */
  const iconsHTML = members => `<span class="team-icons">${members.map(id => {
    const { image } = characters.find(c => c.id === id) || {};
    return `<span class="team-icon" title="${nameOf(id)}">${itemImageHTML(image?.replace('images/', 'images/small/'), nameOf(id), '👤')}</span>`;
  }).join('')}</span>`;
  const optionHTML = (value, label, selected) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;

  /** 保存していない変更があれば、「今の画面の内容」も比べられるようにする */
  const NOW = 'now';
  const nowTeam = () => ({ id: NOW, name: '今の画面の内容', ...snapshot() });

  /** 「チーム」の画面。message は、最初に出しておくお知らせ */
  function show(message = '') {
    const box = emptyBox('dmgTeams', 'team-panel');
    let renaming = null, deleting = null;

    function render(text = '') {
      const list = teams();
      const mine = opened();
      const back = load(UNDO);
      const now  = nowTeam();
      box.innerHTML = `
        <section class="team-now">
          <h3 class="dmg-effects__title">今のチーム</h3>
          ${iconsHTML(slots.filter(Boolean))}
          <form class="team-save">
            <input class="dmg-input" name="name" type="text" maxlength="30" aria-label="チームの名前" placeholder="チームの名前" value="${escape(freshName(list))}">
            <button type="submit" class="relic-btn relic-btn--main">新しく保存</button>
          </form>
          ${mine && !isSame(mine, now) ? `<button type="button" class="relic-btn team-wide" data-do="overwrite">「${escape(mine.name)}」に上書き保存</button>` : ''}
          ${back ? `<button type="button" class="relic-btn team-wide" data-do="undo">「${escape(back.name)}」を開く前の入力に戻す</button>` : ''}
          <p class="team-message" role="status">${escape(text)}</p>
        </section>
        <h3 class="dmg-effects__title">保存したチーム</h3>
        ${list.length ? `
        <ul class="team-list">${list.map(t => `
          <li class="team-card" data-id="${t.id}">
            ${renaming === t.id ? `
              <form class="team-save"><input class="dmg-input" name="name" type="text" maxlength="30" aria-label="新しい名前" value="${escape(t.name)}"><button type="submit" class="relic-btn relic-btn--main">変更</button></form>` : `
              <div class="team-card__head"><span><b>${escape(t.name)}</b>${mine?.id === t.id ? '<span class="dmg-tag">開いています</span>' : ''}${iconsHTML(t.members)}</span></div>
              <div class="team-card__buttons">
                <button type="button" class="relic-btn" data-do="open">開く</button>
                <button type="button" class="relic-btn" data-do="rename">名前を変える</button>
                <button type="button" class="relic-btn relic-btn--danger" data-do="delete">${deleting === t.id ? '本当に削除' : '削除'}</button>
              </div>`}
          </li>`).join('')}</ul>`
    : '<p class="dmg-hint">まだありません。今のチームに名前を付けて保存すると、「比較」で、武器や聖遺物を変えたときのダメージを比べられます。</p>'}`;
    }

    box.addEventListener('submit', e => {
      e.preventDefault();
      const name = e.target.elements.name.value.trim();
      if (!name) { e.target.elements.name.focus(); return; }
      const { id } = e.target.closest('[data-id]')?.dataset || {};
      const done = id ? store(teams().map(t => (t.id === id ? { ...t, name } : t))) : saveAs(name);
      renaming = null;
      render(done ? (id ? '名前を変えました。' : `「${name}」を保存しました。`) : '端末の空きが足りないため、保存できませんでした。');
      showName();
    });
    box.addEventListener('click', async e => {
      const button = e.target.closest('[data-do]');
      if (!button) return;
      const { id } = button.closest('[data-id]')?.dataset || {};
      const team   = teams().find(t => t.id === id);
      const act    = button.dataset.do;
      if (act !== 'delete') deleting = null;
      if (act === 'overwrite') { const mine = opened(); render(overwrite(mine.id) ? `「${mine.name}」に上書きしました。` : '端末の空きが足りないため、保存できませんでした。'); }
      if (act === 'rename') { renaming = id; render(); box.querySelector('.team-card input[name="name"]').focus(); }
      if (act === 'delete') {
        if (deleting !== id) { deleting = id; render(); return; } // 1回目は確かめるだけ
        deleting = null;
        store(teams().filter(t => t.id !== id));
        render(`「${team.name}」を削除しました。`);
        showName();
      }
      if (act === 'open') { await openTeam(team); show(`「${team.name}」を開きました。`); }
      if (act === 'undo') { await undo(load(UNDO)); show('開く前の入力に戻しました。'); }
    });
    render(message);
  }

  /** 「比較」の画面。比べるチームを選ぶ */
  let chosen = new Set();
  function showCompare() {
    const box  = emptyBox('dmgCompare', 'team-panel');
    const list = teams();
    const now  = nowTeam();
    const kept = list.find(t => isSame(t, now)); // 今の内容を、もう保存してあるチーム
    if (list.length + !kept < 2) {
      box.innerHTML = `<p class="dmg-hint">保存したチームを並べて、ダメージを比べられます。先に、「チーム」で${list.length ? 'もう1つ' : '今のチームを'}保存してください。</p>
        <button type="button" class="relic-btn team-wide" data-page="teams">「チーム」を開く</button>`;
      return;
    }
    chosen = new Set([...chosen].filter(id => (id === NOW ? !kept : list.some(t => t.id === id))));
    if (!chosen.size) chosen.add(kept ? kept.id : NOW);
    const choice = (id, name, members, isOpen) => `
      <li class="team-card"><label class="team-card__head"><input type="checkbox" value="${id}"${chosen.has(id) ? ' checked' : ''}>
        <span><b>${escape(name)}</b>${isOpen ? '<span class="dmg-tag">開いています</span>' : ''}${iconsHTML(members)}</span></label></li>`;
    box.innerHTML = `
      <p class="dmg-hint">チームを、4つまで選んで比べられます。</p>
      <ul class="team-list">${kept ? '' : choice(NOW, '今の画面の内容（保存していない変更があります）', slots.filter(Boolean))}${list.map(t => choice(t.id, t.name, t.members, opened()?.id === t.id)).join('')}</ul>
      <button type="button" class="relic-btn relic-btn--main team-wide" data-do="compare"></button>
      <div class="compare-result"></div>`;
    const button = box.querySelector('[data-do="compare"]');
    function countUp() {
      button.textContent = chosen.size > 1 ? `選んだ${chosen.size}つを比べる` : '2つ以上選ぶと比べられます';
      button.disabled = chosen.size < 2;
      box.querySelectorAll('.team-list input').forEach(el => { el.disabled = !el.checked && chosen.size >= MAX_COMPARE; });
    }
    box.querySelector('.team-list').addEventListener('change', e => {
      chosen[e.target.checked ? 'add' : 'delete'](e.target.value);
      countUp();
    });
    button.addEventListener('click', async () => {
      const result = document.createElement('div'); // 前の結果に付けた動きも、一緒に消す
      box.querySelector('.compare-result').replaceChildren(result);
      await compare([...(chosen.has(NOW) ? [nowTeam()] : []), ...teams().filter(t => chosen.has(t.id))], result);
      result.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    countUp();
  }

  /** 「雷電将軍のチーム2」のような、まだ使っていない名前 */
  function freshName(list) {
    const base = `${current.char.name}のチーム`;
    for (let n = 1; ; n++) {
      const name = n > 1 ? `${base}${n}` : base;
      if (!list.some(t => t.name === name)) return name;
    }
  }

  /** ページに、開いているチームの名前を出す */
  function showName() {
    const team = opened();
    $('dmgTeamName').hidden = !team;
    $('dmgTeamName').textContent = team ? `開いているチーム: ${team.name}` : '';
  }

  /* ── 画面: 比較 ── */
  async function compare(list, body) {
    body.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>計算しています...</p></div>';
    let results, rotations;
    try {
      [results, rotations] = await Promise.all([Promise.all(list.map(resultsOf)), Promise.all(list.map(DamageRotation.totalOf))]);
    } catch (e) {
      console.error('[damage-saved.js]', e);
      body.innerHTML = '<p class="relic-form__error" role="alert">データを読み込めませんでした。電波の状態を確かめて、もう一度試してください。</p>';
      return;
    }
    let kind = 'average';
    // 代表のダメージ。前に選んだものが無ければ、全部にローテーションがあればその合計、無ければ先頭のキャラの一番強い攻撃
    const TOTAL = 'total', SPEED = 'speed';
    const picks = list.map((team, i) => {
      const { char, key } = team.pick || (rotations.every(Boolean) ? { char: '', key: TOTAL } : {});
      if (char === '' && rotations[i]) return { char, key };
      if (results[i][char]?.rows.some(r => r.key === key)) return { char, key };
      const id = Object.keys(results[i])[0];
      return { char: id, key: strongest(results[i][id].rows).key };
    });
    const count  = id => results.filter(r => r[id]).length;
    const shared = [...new Set(list.flatMap(t => t.members))].filter(id => count(id) > 1);
    let focus = shared[0];

    /** 選んだ攻撃か、ローテーションのダメージ */
    function valueOf(i) {
      const { char, key } = picks[i];
      if (char) return results[i][char].rows.find(r => r.key === key)[kind];
      const { seconds } = rotations[i];
      return rotations[i][kind] / (key === SPEED ? seconds || Infinity : 1);
    }
    const change = (value, base) => (Math.abs(value - base) < base * 5e-4 ? '基準と同じ' : base > 0 ? `${value < base ? '−' : '+'}${Math.abs((value / base - 1) * 100).toFixed(1)}%` : '');
    const attackOptions = i => (rotations[i] ? `<optgroup label="ローテーション">${[[TOTAL, '合計'], [SPEED, '1秒あたり']].map(([key, name]) =>
      optionHTML(`|${key}`, `ローテーションの${name}（${rotations[i].seconds}秒）`, `${picks[i].char}|${picks[i].key}`)).join('')}</optgroup>` : '') + Object.values(results[i]).map(({ id, rows }) => `<optgroup label="${nameOf(id)}">${
      rows.map(r => optionHTML(`${id}|${r.key}`, `${r.label}（${r.group}）`, `${picks[i].char}|${picks[i].key}`)).join('')}</optgroup>`).join('');

    function bars() {
      const values = list.map((_, i) => valueOf(i));
      const top    = Math.max(...values, 1);
      return list.map((team, i) => `
        <div class="team-bar">
          <div class="team-bar__head"><span><b>${escape(team.name)}</b>${iconsHTML(team.members)}</span>
            <span class="team-bar__value"><b>${number(values[i])}</b><span class="opt-result__gain${values[i] < values[0] ? ' is-down' : ''}">${i ? change(values[i], values[0]) : '基準'}</span></span></div>
          <div class="team-bar__line"><span style="width:${(values[i] / top * 100).toFixed(1)}%"></span></div>
          <label class="dmg-field"><span class="dmg-field__label">${picks[i].char ? `${nameOf(picks[i].char)}の攻撃` : 'チーム全員の攻撃'}</span>
            <select class="dmg-input dmg-select" data-pick="${i}">${attackOptions(i)}</select></label>
        </div>`).join('');
    }

    function table() {
      const columns = list.map((team, i) => ({ team, result: results[i][focus] })).filter(c => c.result);
      const first   = columns[0].result.rows;
      const line    = (label, values, show) => {
        const top = Math.max(...values.filter(v => v !== undefined));
        const differs = values.some(v => v === undefined || Math.abs(v - top) > 1e-6 * Math.abs(top));
        return `<tr><th scope="row">${label}</th>${values.map(v => `<td${differs && v === top ? ' class="is-best"' : ''}>${v === undefined ? '—' : show(v)}</td>`).join('')}</tr>`;
      };
      const stats = STAT_FIELDS.filter(f => ['hp', 'atk', 'def', 'em', 'critRate', 'critDamage', 'er', 'bonus'].includes(f.key));
      // 月反応などは、仲間によって出るチームと出ないチームがある
      const all = [...new Map(columns.flatMap(c => c.result.rows).map(r => [r.key, r])).values()];
      const groups = [...new Set([...first, ...all].map(r => r.group))];
      return `<div class="team-table"><table class="dmg-table">
        <thead><tr><th>攻撃</th>${columns.map(c => `<th>${escape(c.team.name)}</th>`).join('')}</tr></thead>
        <tbody>${groups.map(group => `<tr class="team-table__group"><th colspan="${columns.length + 1}">${group}</th></tr>${
          all.filter(r => r.group === group).map(r => line(`${elementIcon(r.element)}${r.label}`, columns.map(c => c.result.rows.find(x => x.key === r.key)?.[kind]), number)).join('')}`).join('')}
          <tr class="team-table__group"><th colspan="${columns.length + 1}">キャラ画面の能力値</th></tr>
          ${stats.map(f => line(f.label || `${ELEMENT_NAMES[characters.find(c => c.id === focus).element]}元素ダメージ`, columns.map(c => c.result.sheet[f.key]), v => (f.percent ? `${v.toFixed(1)}%` : number(v)))).join('')}
        </tbody></table></div>`;
    }

    function render() {
      const fresh = [...new Set(list.flatMap(t => t.members.filter(id => !t.builds[id])))];
      body.innerHTML = `
        <label class="dmg-field"><span class="dmg-field__label">比べる数値</span>
          <select class="dmg-input dmg-select" data-kind>${optionHTML('average', '期待値（会心率を考えた平均）', kind)}${optionHTML('crit', '会心が出たとき', kind)}</select></label>
        <h3 class="dmg-effects__title">ダメージ</h3>
        <p class="dmg-hint">攻撃は1ヒットのダメージです。${rotations.some(Boolean) ? '' : '「最適化」のローテーションで攻撃の回数を入れておくと、チーム全体の合計でも比べられます。'}</p>
        <div class="team-bars">${bars()}</div>
        ${shared.length ? `
          <h3 class="dmg-effects__title">同じキャラの攻撃を並べる</h3>
          <select class="dmg-input dmg-select" data-focus aria-label="並べるキャラ">${shared.map(id => optionHTML(id, nameOf(id), focus)).join('')}</select>
          ${table()}` : ''}
        ${fresh.length ? `<p class="dmg-hint">${fresh.map(nameOf).join('、')}は、まだ武器を選んでいないため、自分の攻撃は武器なしのダメージです。チームを開いて、そのキャラの「武器」で選んでから、上書き保存してください。</p>` : ''}`;
    }
    body.addEventListener('change', e => {
      const { pick } = e.target.dataset;
      if (pick !== undefined) {
        const [char, key] = e.target.value.split('|');
        picks[pick] = { char, key };
        store(teams().map(t => (t.id === list[pick].id ? { ...t, pick: { char, key } } : t))); // 次に比べるときも同じ攻撃にする
      } else if ('kind' in e.target.dataset) kind = e.target.value;
      else focus = e.target.value;
      const selector = pick !== undefined ? `[data-pick="${pick}"]` : 'kind' in e.target.dataset ? '[data-kind]' : '[data-focus]';
      render();
      body.querySelector(selector).focus({ preventScroll: true });
    });
    render();
  }

  return { show, showCompare, showName, snapshot, readerOf, inputOf, resultsOf, saveAs, openTeam };
})();
