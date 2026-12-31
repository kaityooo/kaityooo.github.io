/**
 * damage-rotation.js — ダメージ計算ページの、ローテーションの合計（js/damage.js の後に読み込む）
 * ============================================================
 * チームの4人が使う攻撃と回数を並べて、合計と1秒あたりのダメージを出す。攻撃1つのダメージは、そのキャラのページと同じ計算の期待値。
 * 蒸発などの反応は、ページで選んだものを使わず、反応が乗る回数と乗らない回数を分けて数える。
 * 内容は、同じ顔ぶれのチームごとに保存する: { seconds, rows: [{ char, key, reaction, count }] }
 *   key は攻撃（h は天賦の攻撃の番号、s は月反応・星反応の名前、r は反応の id。js/damage-optimize.js の targetOf と同じ）
 * ============================================================
 */
const DamageRotation = (() => {
  const LAST = 'gw_rotation_last'; // 最後に変えたローテーションの保存場所
  const MAX_COUNT = 999;
  const keyOf   = members => `gw_rotation_${[...members].sort().join('_')}`;
  const nameOf  = id => characters.find(c => c.id === id)?.name || id;
  const members = () => [current.char.id, ...current.mates.map(m => m.char.id)];

  /** このチームで保存したもの。無ければ null */
  const saved = ids => load(keyOf(ids));
  /** このチームのローテーション。無ければ、最後に変えたものから、同じキャラの分を引き継ぐ */
  function rotationOf(ids) {
    const own = saved(ids);
    if (own) return own;
    const { seconds = 20, rows = [] } = load(load(LAST)) || {};
    const kept = rows.filter(r => ids.includes(r.char));
    return kept.length ? { seconds, rows: kept } : { seconds: 20, rows: [] };
  }
  function store(ids, rotation) {
    save(keyOf(ids), rotation);
    save(LAST, keyOf(ids));
  }
  /** 今のチームのローテーション */
  const rows    = () => rotationOf(members()).rows.filter(r => r.count > 0);
  /** そのうち、1人の分 */
  const rowsFor = id => rows().filter(r => r.char === id);

  /* ── 計算 ── */
  /** 今の current の攻撃の一覧。times は、同じダメージが何回当たるか */
  function attacks() {
    const { hits, specials, reactions } = calculate();
    const row = (key, group, label, element, damage, more = {}) => ({
      key, group, label, element, times: 1, ...more, average: damage.average, crit: damage.crit,
    });
    return [
      ...hits.map(h => row(h.key, groupOf(h), h.label, h.element, h.damage, { times: h.times || 1, plain: !h.react })),
      ...specials.map(s => row(`s${s.label}`, '月反応・星反応のダメージ（起こした人の合計）', s.label, s.element, s.damage)),
      ...reactions.map(r => row(`r${r.id}`, '反応だけのダメージ', r.name, r.element, r.damage)),
    ];
  }
  /** 1人の、反応の選び方ごとの攻撃の一覧 { lists: { '': [...], vaporize: [...] }, physical: 元素付与をオフにしているか } */
  function attacksByReaction(page) {
    const list = reaction => tryPage({ ...page, input: { ...page.input, reaction } }, attacks);
    const none = list('');
    const able = Object.keys(DamageCore.REACTIONS).filter(id => none.some(a => a.plain && reactsWith(id, a.element)));
    return { lists: Object.fromEntries([['', none], ...able.map(id => [id, list(id)])]), physical: page.hasInfusable && !page.input.infused };
  }
  async function attacksOf(team) {
    const ids = team.members.filter(id => characters.some(c => c.id === id));
    return Object.fromEntries(await Promise.all(ids.map(async id => [id, attacksByReaction(await openCharacter(id, SavedTeams.readerOf(team, id)))])));
  }
  /** 行1つの攻撃。反応が乗らない攻撃や、今の設定では出ない攻撃なら undefined */
  function attackOf(table, { char, key, reaction }) {
    const attack = table[char]?.lists[reaction]?.find(a => a.key === key);
    return attack && (!reaction || (attack.plain && reactsWith(reaction, attack.element))) ? attack : undefined;
  }
  /** @returns {{ average, crit, chars: { id: 期待値 } }} */
  function sum(table, { rows }) {
    const result = { average: 0, crit: 0, chars: {} };
    rows.forEach(row => {
      const attack = attackOf(table, row);
      if (!attack) return;
      const times = row.count * attack.times;
      result.average += attack.average * times;
      result.crit    += attack.crit * times;
      result.chars[row.char] = (result.chars[row.char] || 0) + attack.average * times;
    });
    return result;
  }
  /** 保存したチームの合計。チームと一緒に保存していなければ、同じ顔ぶれのローテーションを使う */
  async function totalOf(team) {
    const rotation = team.rotation || rotationOf(team.members);
    if (!rotation.rows.some(r => r.count > 0)) return null;
    const { average, crit } = sum(await attacksOf(team), rotation);
    return { average, crit, seconds: rotation.seconds };
  }

  /* ── 画面 ── */
  /** 「最適化」の画面に出す */
  async function show(body) {
    body.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>計算しています...</p></div>';
    const team = { ...SavedTeams.snapshot() };
    const ids  = slots.filter(id => team.members.includes(id)); // 画面の並び順
    let table;
    try {
      table = await attacksOf(team);
    } catch (e) {
      console.error('[damage-rotation.js]', e);
      body.innerHTML = '<p class="relic-form__error" role="alert">データを読み込めませんでした。電波の状態を確かめて、もう一度試してください。</p>';
      return;
    }
    const rotation = rotationOf(ids);
    let focus = current.char.id;
    const fresh = ids.filter(id => !team.builds[id]);
    const find  = (key, reaction) => rotation.rows.find(r => r.char === focus && r.key === key && r.reaction === reaction);
    const count = (key, reaction) => find(key, reaction)?.count || 0;

    const stepper = (key, reaction, name) => `
      <span class="rot-step" data-key="${key}" data-reaction="${reaction}">
        <button type="button" data-add="-1" aria-label="${name}を1回減らす">−</button>
        <input type="number" inputmode="numeric" min="0" max="${MAX_COUNT}" value="${count(key, reaction)}" aria-label="${name}の回数">
        <button type="button" data-add="1" aria-label="${name}を1回増やす">+</button>
      </span>`;
    const damageText = a => `${number(a.average)}${a.times > 1 ? ` ×${a.times}回` : ''}`;

    function attackHTML(attack) {
      const { key, label, element, plain } = attack;
      const able = plain ? Object.keys(table[focus].lists).filter(id => id && reactsWith(id, element)) : [];
      const used = ['', ...able].some(id => count(key, id));
      return `
        <li class="rot-attack${used ? ' is-used' : ''}" data-attack="${key}">
          <div class="rot-line"><span class="rot-line__name">${elementIcon(element)}${label}<span class="dmg-times">${damageText(attack)}</span></span>${stepper(key, '', label)}</div>
          ${used ? able.map(id => {
            const { name } = DamageCore.REACTIONS[id];
            return `<div class="rot-line rot-line--sub"><span class="rot-line__name">${name}が乗る分<span class="dmg-times">${damageText(table[focus].lists[id].find(a => a.key === key))}</span></span>${stepper(key, id, `${label}（${name}）`)}</div>`;
          }).join('') : ''}
        </li>`;
    }

    function updateTotal() {
      const { average, chars } = sum(table, rotation);
      body.querySelector('.rot-total b').textContent = number(average);
      body.querySelector('[data-dps]').textContent = rotation.seconds > 0 ? `1秒あたり ${number(average / rotation.seconds)}` : '';
      body.querySelectorAll('[data-member]').forEach(button => {
        const value = chars[button.dataset.member] || 0;
        button.querySelector('.rot-member__share').textContent = value ? `${number(value)}（${Math.round(value / average * 100)}%）` : 'まだ無し';
      });
      const has = rotation.rows.some(r => r.char === focus && r.count > 0);
      body.querySelector('[data-do="optimize"]').hidden = !has;
      body.querySelector('[data-do="clear"]').hidden = !has;
      body.querySelector('[data-do="team"]').hidden  = !rotation.rows.some(r => r.count > 0);
    }

    function renderAttacks() {
      const list   = table[focus].lists[''];
      const groups = [...new Set(list.map(a => a.group))];
      body.querySelectorAll('[data-member]').forEach(b => {
        b.classList.toggle('is-active', b.dataset.member === focus);
        b.setAttribute('aria-pressed', String(b.dataset.member === focus));
      });
      body.querySelector('.rot-attacks').innerHTML = `
        ${fresh.includes(focus) ? `<p class="dmg-hint">${nameOf(focus)}は、まだ武器を選んでいないため、武器なしのダメージです。上の顔を押してそのキャラに切り替え、「武器」で選んでください。</p>` : ''}
        ${table[focus].physical ? '<p class="dmg-hint">元素付与がオフなので、通常攻撃などは物理ダメージです。元素付与は、「ダメージ」の「元素反応」で選べます。</p>' : ''}
        ${groups.map(group => `
          <h3 class="dmg-effects__title">${group}</h3>
          <ul class="rot-list">${list.filter(a => a.group === group).map(attackHTML).join('')}</ul>`).join('')}`;
      body.querySelector('[data-do="optimize"]').textContent = focus === current.char.id ? `この合計で${nameOf(focus)}の聖遺物を最適化`
        : `${nameOf(focus)}に切り替えて、聖遺物を最適化`;
      body.querySelector('[data-do="team"]').textContent = `チーム全体の合計で${nameOf(focus)}の聖遺物を最適化`;
      updateTotal();
    }

    body.innerHTML = `
      <div class="rot-head">
        <p class="rot-total"><span>合計ダメージ（期待値）</span><b></b><span data-dps></span></p>
        <label class="dmg-field"><span class="dmg-field__label">1周の長さ</span><span class="dmg-field__box">
          <input type="number" inputmode="decimal" step="any" min="0" class="dmg-input" name="seconds" value="${rotation.seconds || ''}"><span class="dmg-field__unit">秒</span></span></label>
      </div>
      <div class="rot-members" role="group" aria-label="攻撃を並べるキャラ">${ids.map(id => {
        const { image } = characters.find(c => c.id === id) || {};
        return `<button type="button" class="rot-member" data-member="${id}">
          <span class="team-icon">${itemImageHTML(image?.replace('images/', 'images/small/'), '', '👤')}</span>
          <span>${nameOf(id)}<span class="rot-member__share"></span></span></button>`;
      }).join('')}</div>
      <p class="dmg-hint">1周の間に使う攻撃の回数を入れてください。武器や仲間の効果は、「スキル」で選んだものが、ずっと効いているものとして計算します。蒸発などの反応は、乗る回数を分けて入れてください。</p>
      <div class="rot-attacks"></div>
      <button type="button" class="relic-btn team-wide" data-do="clear">このキャラの回数を0に戻す</button>
      <button type="button" class="relic-btn relic-btn--main team-wide" data-do="optimize"></button>
      <button type="button" class="relic-btn team-wide" data-do="team"></button>`;
    renderAttacks();

    /** 回数を変える */
    function setCount(key, reaction, value) {
      const next = limit(Math.round(value) || 0, 0, MAX_COUNT);
      const row  = find(key, reaction);
      if (row) row.count = next;
      else rotation.rows.push({ char: focus, key, reaction, count: next });
      rotation.rows = rotation.rows.filter(r => r.count > 0);
      store(ids, rotation);
    }
    /** 1つの攻撃だけを作り直して、押したボタンに戻す */
    function refresh(step, selector) {
      const { key, reaction } = step.dataset;
      const old = step.closest('.rot-attack');
      const box = document.createElement('ul');
      box.innerHTML = attackHTML(table[focus].lists[''].find(a => a.key === key));
      const item = box.firstElementChild;
      old.replaceWith(item);
      const same = [...item.querySelectorAll('.rot-step')].find(el => el.dataset.reaction === reaction) || item.querySelector('.rot-step');
      if (selector) same.querySelector(selector).focus({ preventScroll: true });
      updateTotal();
    }
    body.addEventListener('click', async e => {
      const button = e.target.closest('button');
      if (!button) return;
      const { member, add, do: act } = button.dataset;
      if (member) { focus = member; renderAttacks(); }
      if (add) {
        const step = button.closest('.rot-step');
        const { key, reaction } = step.dataset;
        setCount(key, reaction, count(key, reaction) + Number(add));
        refresh(step, `[data-add="${add}"]`);
      }
      if (act === 'clear') {
        rotation.rows = rotation.rows.filter(r => r.char !== focus);
        store(ids, rotation);
        renderAttacks();
      }
      if (act === 'optimize' || act === 'team') {
        if (focus !== current.char.id) {
          await applyTeam(focus);
          if (current.char.id !== focus) return;
        }
        showOptimize('simple', act === 'team' ? DamageOptimize.TEAM : DamageOptimize.ROTATION);
      }
    });
    body.addEventListener('change', e => {
      if (e.target.name === 'seconds') return;
      const step = e.target.closest('.rot-step');
      if (!step) return;
      setCount(step.dataset.key, step.dataset.reaction, Number(e.target.value));
      refresh(step);
    });
    body.addEventListener('input', e => {
      if (e.target.name !== 'seconds') return;
      rotation.seconds = Math.max(0, Number(e.target.value) || 0);
      store(ids, rotation);
      updateTotal();
    });
  }

  return { show, rows, rowsFor, saved, keyOf, attacks, attacksOf, sum, totalOf };
})();
