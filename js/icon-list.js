/**
 * icon-list.js — 絞り込みのできるアイコンの一覧（ダメージ計算の「編成」と「武器」で使う）
 * ============================================================
 * 先に items-common.js と list-common.js を読み込んでおく。
 * ============================================================
 */
const IconList = (() => {
  /**
   * @param {HTMLElement} box
   * @param {object} opt
   * @param {object[]} opt.items   - { id, name, image, attrs: 色を決める data 属性, tags: { 絞り込みの種類: 値 } }
   * @param {object[]} opt.filters - { type, label, options: [{ value, name, icon }] } icon が無ければ、名前を出す
   * @param {string}  opt.icon     - 画像が無いときの絵文字
   * @param {boolean} opt.isOpen   - 絞り込みを最初から開いておくか
   * @param {Function} opt.onPick  - 押したアイコンの id を渡して呼ぶ
   * @returns {{ mark: Function }} mark(ids) … 選んでいるものに印を付ける
   */
  function create(box, { items, filters, icon, isOpen, onPick }) {
    const chosen = {};
    let word = '';
    box.innerHTML = `
      <details class="pick-tools"${isOpen ? ' open' : ''}>
        <summary>絞り込み<span data-now></span></summary>
        <input type="search" class="dmg-input" placeholder="名前で探す" aria-label="名前で探す" autocomplete="off">
        ${filters.map(({ type, label, options }) => `
          <div class="pick-filters${options[0].icon ? '' : ' pick-filters--text'}" role="group" aria-label="${label}">${options.map(o => `
            <button type="button" class="filter-btn pick-filter" data-pick-filter="${type}" data-value="${o.value}"${type === 'element' ? ` data-element="${o.value}"` : ''} aria-pressed="false"${o.icon ? ` aria-label="${o.name}"` : ''}>${o.icon || o.name}</button>`).join('')}</div>`).join('')}
      </details>
      <div class="pick-grid">${items.map(item => `
        <button type="button" class="pick-item" data-pick="${item.id}" ${item.attrs} aria-pressed="false">
          <span class="pick-face">${itemImageHTML(item.image, '', icon)}</span><span class="pick-name">${item.name}</span>
        </button>`).join('')}</div>
      <p class="dmg-hint" data-empty hidden>条件に合うものがありません。</p>`;
    const buttons = [...box.querySelectorAll('[data-pick]')];

    function narrow() {
      const key = toSearchText(word);
      buttons.forEach((el, i) => {
        const { name, tags } = items[i];
        el.hidden = !(Object.entries(chosen).every(([type, value]) => !value || String(tags[type]) === value) && toSearchText(name).includes(key));
      });
      box.querySelector('[data-empty]').hidden = buttons.some(el => !el.hidden);
      const names = [];
      box.querySelectorAll('[data-pick-filter]').forEach(el => {
        const isOn = chosen[el.dataset.pickFilter] === el.dataset.value;
        el.classList.toggle('is-active', isOn);
        el.setAttribute('aria-pressed', String(isOn));
        if (isOn) names.push(el.getAttribute('aria-label') || el.textContent);
      });
      box.querySelector('[data-now]').textContent = [...names, word.trim()].filter(Boolean).join('、');
    }

    box.querySelector('[type="search"]').addEventListener('input', e => { word = e.target.value; narrow(); });
    box.addEventListener('click', e => {
      const { pick, pickFilter, value } = e.target.closest('button')?.dataset || {};
      if (pick) onPick(pick);
      if (pickFilter) { chosen[pickFilter] = chosen[pickFilter] === value ? '' : value; narrow(); }
    });
    const marked = new Set();
    return {
      mark: ids => buttons.forEach(el => {
        const isOn = ids.includes(el.dataset.pick);
        if (isOn === marked.has(el)) return;
        marked[isOn ? 'add' : 'delete'](el);
        el.classList.toggle('is-picked', isOn);
        el.setAttribute('aria-pressed', String(isOn));
      }),
    };
  }

  return { create };
})();
