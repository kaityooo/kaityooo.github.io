/**
 * character-picker.js — キャラをアイコンの一覧から選ぶパネル（js/damage.js の後に読み込む）
 * ============================================================
 * 上に4人の枠、その下に絞り込みとアイコンの一覧を出す。枠を選んでからアイコンを押すと、その枠に入り、次の空いている枠に進む。
 * 選んだ内容は、パネルを閉じたときにまとめて反映する（js/damage-team.js の applyTeam）。
 * ============================================================
 */
const CharacterPicker = (() => {
  const ELEMENTS = ELEMENT_ORDER.filter(e => e !== 'physical');
  const find = id => characters.find(c => c.id === id);
  const faceHTML = c => itemImageHTML(c.image, '', '👤');

  /** 4人の枠。members は [表示中のキャラ, 仲間1, 仲間2, 仲間3]。active は、選んでいる枠 */
  const slotsHTML = (members, active = -1) => `
    <div class="pick-slots">${members.map((id, i) => {
      const c = id && find(id);
      const label = i ? `${i}人目の仲間` : 'ダメージを見るキャラ';
      return `
        <div class="pick-slot">
          <button type="button" class="pick-face${i === active ? ' is-active' : ''}" data-pick-slot="${i}"${c ? ` data-element="${c.element}"` : ''}${active < 0 ? '' : ` aria-pressed="${i === active}"`} aria-label="${label}: ${c ? c.name : '空き'}">${c ? faceHTML(c) : '<span class="pick-plus" aria-hidden="true">＋</span>'}</button>
          ${c && i ? `<button type="button" class="pick-remove" data-pick-remove="${i}" aria-label="${c.name}を外す"><span aria-hidden="true">×</span></button>` : ''}
          <span class="pick-name">${c ? c.name : ''}</span>
        </div>`;
    }).join('')}</div>`;

  /**
   * @param {object} opt
   * @param {string[]} opt.members - 今の4人（空いている枠は ''）
   * @param {number}  [opt.active] - 最初に選んでおく枠
   * @param {boolean} [opt.single] - 1人だけを選ぶか。アイコンを押すとすぐに閉じる
   * @param {Function} opt.onDone  - 変わっていれば、閉じたときに、選んだ4人を渡して呼ぶ
   */
  function open({ members, active = 0, single = false, onDone }) {
    const now    = [...members];
    const filter = { element: '', weapon: '', word: '' };
    const button = (type, value, name, icon) => `
      <button type="button" class="filter-btn pick-filter" data-pick-filter="${type}" data-value="${value}"${type === 'element' ? ` data-element="${value}"` : ''} aria-pressed="false" aria-label="${name}">${icon}</button>`;
    const { body, close } = ArtifactUI.openPanel(single ? 'キャラを選ぶ' : 'チームのキャラを選ぶ', `
      ${single ? '' : '<div class="pick-head"></div>'}
      <div class="pick-tools">
        <input type="search" class="dmg-input" placeholder="名前で探す" aria-label="名前で探す" autocomplete="off">
        <div class="pick-filters" role="group" aria-label="元素で絞り込む">${ELEMENTS.map(e => button('element', e, `${ELEMENT_NAMES[e]}元素`, `<img src="images/elements/${e}.webp" alt="">`)).join('')}</div>
        <div class="pick-filters" role="group" aria-label="武器で絞り込む">${WEAPON_TYPES.map(w => button('weapon', w.value, w.name, w.icon)).join('')}</div>
      </div>
      <div class="pick-grid">${characters.map(c => `
        <button type="button" class="pick-item" data-pick="${c.id}" data-element="${c.element}">
          <span class="pick-face">${faceHTML(c)}</span><span class="pick-name">${c.name}</span>
        </button>`).join('')}</div>
      <p class="dmg-hint" data-empty hidden>条件に合うキャラがいません。</p>
      ${single ? '' : '<div class="relic-panel__foot"><button type="button" class="relic-btn relic-btn--main" data-pick-done>決定</button></div>'}`);
    const items = [...body.querySelectorAll('[data-pick]')];

    function show() {
      if (!single) body.querySelector('.pick-head').innerHTML = slotsHTML(now, active);
      items.forEach(el => {
        const at = now.indexOf(el.dataset.pick);
        el.classList.toggle('is-picked', at >= 0);
        el.setAttribute('aria-pressed', String(at >= 0));
      });
    }
    function narrow() {
      const word = toSearchText(filter.word);
      items.forEach(el => {
        const c = find(el.dataset.pick);
        el.hidden = Boolean((filter.element && c.element !== filter.element) || (filter.weapon && c.weapon !== filter.weapon) || (word && !toSearchText(c.name).includes(word)));
      });
      body.querySelector('[data-empty]').hidden = items.some(el => !el.hidden);
      body.querySelectorAll('[data-pick-filter]').forEach(el => {
        const isOn = filter[el.dataset.pickFilter] === el.dataset.value;
        el.classList.toggle('is-active', isOn);
        el.setAttribute('aria-pressed', String(isOn));
      });
    }
    function pick(id) {
      const at = now.indexOf(id);
      if (at < 0) now[active] = id;
      else if (active === 0) [now[0], now[at]] = [now[at], now[0]]; // 仲間を、ダメージを見るキャラと入れ替える
      else if (at > 0) now[at] = ''; // 選んでいる仲間をもう一度押すと外す
      if (single) { close(); return; }
      const next = now.indexOf('');
      if (at > 0 && active > 0) active = at;
      else if (next > 0) active = next;
      show();
    }

    body.querySelector('[type="search"]').addEventListener('input', e => { filter.word = e.target.value; narrow(); });
    body.addEventListener('click', e => {
      const el = e.target.closest('button');
      if (!el) return;
      const { pick: id, pickSlot, pickRemove, pickFilter, value } = el.dataset;
      if (id) pick(id);
      if (pickSlot) { active = Number(pickSlot); show(); body.querySelector(`[data-pick-slot="${active}"]`).focus({ preventScroll: true }); }
      if (pickRemove) { active = Number(pickRemove); now[active] = ''; show(); body.querySelector(`[data-pick-slot="${active}"]`).focus({ preventScroll: true }); }
      if (pickFilter) { filter[pickFilter] = filter[pickFilter] === value ? '' : value; narrow(); }
      if ('pickDone' in el.dataset) close();
    });
    body.closest('dialog').addEventListener('close', () => { if (now.join() !== members.join()) onDone(now); });
    show();
  }

  return { open, slotsHTML };
})();
