/**
 * plan.js — 育成計画のページ
 * ============================================================
 * 育てたいキャラの「今」と「目標」から、必要な素材の合計と、持っている数を引いた足りない数を出す。
 * 保存と計算は js/plan-store.js。plan.html?add=furina で開くと、そのキャラを計画に入れる。
 * ============================================================
 */
document.addEventListener('DOMContentLoaded', async () => {
  const cards = document.getElementById('planCards');
  const needs = document.getElementById('planNeeds');
  const added = document.getElementById('planPicker');
  let characters, data, plan;
  try {
    [{ characters }, data, plan] = await Promise.all(
      ['characters', 'materials', 'plan'].map(name => fetchJSON(`data/${name}.json`)));
  } catch (e) {
    console.error('[plan.js]', e);
    showItemError(needs, '育成計画のデータを読み込めませんでした');
    return;
  }

  const byId  = new Map(characters.map(c => [c.id, c]));
  const order = m => MATERIAL_ORDER.indexOf(m.kind);
  const materials = [...data.materials].sort((a, b) => order(a) - order(b));
  let entries = Plan.entries().filter(e => byId.has(e.id) && plan.characters[e.id]);
  let stock   = Plan.stock();
  const opened = new Set(); // 「今」と「目標」の欄を開いているキャラ

  const saved = isSaved => { document.getElementById('planMessage').textContent = isSaved ? '' : 'この端末に保存できませんでした。ページを閉じると、入力した内容は消えます。'; };

  /* ── キャラを選ぶ ── */
  const icons = CharacterPicker.create(document.getElementById('planList'), characters, id => {
    if (entries.some(e => e.id === id)) remove(id);
    else add(id);
  });

  function add(id) {
    entries = [Plan.create(id), ...entries];
    opened.add(id);
    changed();
  }
  function remove(id) {
    entries = entries.filter(e => e.id !== id);
    opened.delete(id);
    changed();
  }
  function changed() {
    saved(Plan.saveEntries(entries));
    renderCards();
    renderNeeds();
  }

  const asked = new URLSearchParams(location.search).get('add');
  if (asked) {
    history.replaceState(history.state, '', location.pathname); // 読み込み直したときに、外したキャラをまた入れない
    if (byId.has(asked) && !entries.some(e => e.id === asked)) {
      entries = [Plan.create(asked), ...entries];
      saved(Plan.saveEntries(entries));
    }
    opened.add(asked);
  }
  added.open = !entries.length;

  /* ── キャラごとの「今」と「目標」 ── */
  const levelOptions  = Plan.STAGES.map((stage, i) => [i, stageText(stage)]);
  const talentOptions = Array.from({ length: Plan.MAX_TALENT }, (_, i) => [i + 1, i + 1]);
  const FIELDS = [['level', 'キャラLv.'], ...Plan.TALENTS];

  const summaryText = e => `Lv.${Plan.STAGES[e.level[0]]} → ${Plan.STAGES[e.level[1]]}　天賦 ${
    [0, 1].map(i => Plan.TALENTS.map(([type]) => e[type][i]).join('/')).join(' → ')}`;

  const selectHTML = (entry, name, i, label) => `
    <select class="dmg-input dmg-select" data-field="${name}" data-side="${i}" aria-label="${label}の${i ? '目標' : '今'}">
      ${(name === 'level' ? levelOptions : talentOptions).map(([value, text]) => `<option value="${value}"${entry[name][i] === value ? ' selected' : ''}>${text}</option>`).join('')}
    </select>`;

  function hintOf(entry) {
    const stage = Plan.neededStage(entry);
    return stage ? `目標の天賦レベルまで上げるには、キャラの目標を Lv.${stageText(stage)}以上にする必要があります。` : '';
  }

  function renderCards() {
    icons.mark(entries.map(e => e.id));
    document.getElementById('planCount').textContent = entries.length ? `（${entries.length}人）` : '';
    cards.innerHTML = entries.map(e => {
      const c = byId.get(e.id);
      return `
        <details class="plan-card" data-id="${e.id}"${opened.has(e.id) ? ' open' : ''}>
          <summary>
            <span class="plan-card__face" data-element="${c.element}"><span class="pick-face">${itemImageHTML(smallImage(c.image), '', '？')}</span></span>
            <span class="plan-card__text"><b>${c.name}</b><span data-summary>${summaryText(e)}</span></span>
          </summary>
          <div class="plan-fields">
            <span></span><span class="plan-fields__head">今</span><span></span><span class="plan-fields__head">目標</span>
            ${FIELDS.map(([name, label]) => `
            <span class="plan-fields__label">${label}</span>${selectHTML(e, name, 0, label)}<span aria-hidden="true">→</span>${selectHTML(e, name, 1, label)}`).join('')}
          </div>
          <p class="item-note" data-hint>${hintOf(e)}</p>
          <div class="plan-card__foot">
            <a href="character.html?id=${e.id}" class="relic-btn">キャラのページ</a>
            <button type="button" class="relic-btn" data-remove>計画から外す</button>
          </div>
        </details>`;
    }).join('');
  }

  cards.addEventListener('toggle', e => {
    const { id } = e.target.dataset;
    if (e.target.open) opened.add(id); else opened.delete(id);
  }, true);

  cards.addEventListener('change', ({ target }) => {
    const { field, side } = target.dataset;
    if (!field) return;
    const card  = target.closest('.plan-card');
    const entry = entries.find(e => e.id === card.dataset.id);
    const value = Number(target.value);
    entry[field][side] = value;
    // 「今」が「目標」を追い越したら、もう片方も同じ値にする
    if (entry[field][0] > entry[field][1]) {
      entry[field] = [value, value];
      card.querySelectorAll(`[data-field="${field}"]`).forEach(el => { el.value = value; });
    }
    card.querySelector('[data-summary]').textContent = summaryText(entry);
    card.querySelector('[data-hint]').textContent    = hintOf(entry);
    saved(Plan.saveEntries(entries));
    renderNeeds();
  });
  cards.addEventListener('click', e => {
    if (e.target.closest('[data-remove]')) remove(e.target.closest('.plan-card').dataset.id);
  });

  /* ── 必要な素材 ── */
  let rows = []; // { id, need: 段階ごとの必要な数, tiers: [{ name, image, rarity }], kind, name, href, days, users }
  const onlyLack = document.getElementById('planOnlyLack');
  onlyLack.addEventListener('change', renderNeeds);

  const ownOf = ({ id, need }) => need.map((_, i) => Plan.count(stock[id]?.[i]));

  function collect() {
    const totals = entries.map(e => ({ name: byId.get(e.id).name, ...Plan.costsOf(plan, e) }));
    const sum    = key => totals.reduce((n, t) => n + t[key], 0);
    const shared = data.shared;
    const single = (id, item, kind, n) => ({ id, need: [n], tiers: [item], kind, name: item.name, users: [] });
    return [
      ...materials.map(m => ({
        id: m.id, tiers: m.tiers, kind: materialKind(m.kind), name: materialName(m), href: `material.html?id=${m.id}`, days: m.days,
        need:  m.tiers.map((_, i) => totals.reduce((n, t) => n + (t.items[m.id]?.[i] || 0), 0)),
        users: totals.filter(t => t.items[m.id]).map(t => t.name),
      })),
      single('crown', shared.crown, '天賦素材', sum('crown')),
      single('exp',   shared.exp,   '経験値本', totals.reduce((n, t) => n + Math.ceil(t.exp / plan.expPerBook), 0)),
      single('mora',  shared.mora,  '', sum('mora')),
    ].filter(row => row.need.some(Boolean));
  }

  function renderNeeds() {
    rows = collect();
    document.getElementById('planNeedsBox').hidden = !entries.length;
    const today = gameWeekday();
    const shown = onlyLack.checked ? rows.filter(row => Plan.shortage(row.need, ownOf(row)).some(s => s.lack)) : rows;
    needs.innerHTML = shown.map(row => `
      <section class="plan-need" data-id="${row.id}">
        <div class="plan-need__head">
          <span class="material-card__kind">${row.kind}${row.days ? `（${daysText(row.days)}）` : ''}${row.days?.includes(today) ? '<span class="plan-today">今日集められる</span>' : ''}</span>
          ${row.href ? `<a href="${row.href}" class="plan-need__name">${row.name}</a>` : `<span class="plan-need__name">${row.name}</span>`}
          ${row.users.length ? `<span class="plan-need__users">${row.users.join('、')}</span>` : ''}
        </div>
        ${row.tiers.map((t, i) => (row.need[i] || row.need.slice(0, i).some(Boolean) ? `
        <div class="plan-tier">
          <span class="plan-tier__image">${itemImageHTML(t.image, '', '📦')}</span>
          <span class="plan-tier__text">${row.tiers.length > 1 ? `<span>${t.name}</span>` : ''}<b>必要 ${row.need[i].toLocaleString()}</b></span>
          <input type="number" inputmode="numeric" min="0" class="dmg-input" data-tier="${i}" value="${ownOf(row)[i] || ''}" placeholder="0" aria-label="${t.name}を持っている数">
          <span class="plan-tier__lack" data-lack="${i}"></span>
        </div>` : '')).join('')}
      </section>`).join('') || `<p class="item-note">${rows.length ? '足りない素材はありません。' : '「今」と「目標」が同じなので、必要な素材はありません。'}</p>`;
    rows.forEach(showLack);
    showTotal();
  }

  function showLack(row) {
    const box = needs.querySelector(`[data-id="${row.id}"]`);
    if (!box) return;
    Plan.shortage(row.need, ownOf(row)).forEach(({ lack, crafted }, i) => {
      const el = box.querySelector(`[data-lack="${i}"]`);
      if (!el) return;
      el.classList.toggle('is-enough', !lack);
      el.innerHTML = `${lack ? `あと<b>${lack.toLocaleString()}</b>` : row.need[i] ? '<b>OK</b>' : ''}${crafted ? `<small>合成で${crafted.toLocaleString()}</small>` : ''}`;
    });
  }

  function showTotal() {
    const lacking = rows.filter(row => Plan.shortage(row.need, ownOf(row)).some(s => s.lack)).length;
    document.getElementById('planTotal').textContent = lacking ? `足りない素材 ${lacking}種類 / 全${rows.length}種類` : '必要な素材は全部そろっています。';
  }

  needs.addEventListener('input', ({ target }) => {
    const { tier } = target.dataset;
    if (tier === undefined) return;
    const row = rows.find(r => r.id === target.closest('.plan-need').dataset.id);
    const own = ownOf(row);
    own[tier] = Plan.count(target.value);
    stock = { ...stock, [row.id]: own };
    saved(Plan.saveStock(stock));
    showLack(row);
    showTotal();
  });

  renderCards();
  renderNeeds();
});
