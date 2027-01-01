/**
 * items-common.js — 武器・聖遺物ページの共通処理
 */

/** 武器種アイコン（ゲーム内の画像）の <img> HTMLを返す。横に武器種名を出すので alt は空 */
const weaponIconHTML = type =>
  `<img src="images/weapontypes/${type}.webp" alt="" class="weapon-icon" onerror="this.remove()">`;

const WEAPON_TYPES = [
  { value: 'sword',    name: '片手剣',   icon: weaponIconHTML('sword') },
  { value: 'claymore', name: '両手剣',   icon: weaponIconHTML('claymore') },
  { value: 'polearm',  name: '長柄武器', icon: weaponIconHTML('polearm') },
  { value: 'bow',      name: '弓',       icon: weaponIconHTML('bow') },
  { value: 'catalyst', name: '法器',     icon: weaponIconHTML('catalyst') },
];

const PIECE_SLOTS = {
  flower:  { name: '生の花', icon: '🌸' },
  plume:   { name: '死の羽', icon: '🪶' },
  sands:   { name: '時の砂', icon: '⏳' },
  goblet:  { name: '空の杯', icon: '🏆' },
  circlet: { name: '理の冠', icon: '👑' },
};

const weaponType = value => WEAPON_TYPES.find(t => t.value === value) || { name: value, icon: '' };

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} の取得失敗 (HTTP ${res.status})`);
  return res.json();
}

/** 画像がない、または読み込めないときは絵文字を表示する。isFirst は、最初に画面に入るので先に読み込む画像 */
function itemImageHTML(image, alt, icon, isFirst = false) {
  const placeholder = `<span class="item-placeholder" aria-hidden="true">${icon}</span>`;
  return image
    ? `<img src="${image}" alt="${alt}" ${isFirst ? 'fetchpriority="high"' : 'loading="lazy"'} onerror="this.nextElementSibling.hidden=false;this.remove()">
       ${placeholder.replace('>', ' hidden>')}`
    : placeholder;
}

/** 一覧ページのカード */
function makeItemCard({ href, image, icon, name, rarity, badge, meta, isFirst }) {
  const a = document.createElement('a');
  a.href = href;
  a.className = 'char-card item-card';
  a.dataset.rarity = rarity;
  a.innerHTML = `
    <div class="char-card__rarity-line"></div>
    <div class="char-card__image">
      ${itemImageHTML(image, name, icon, isFirst)}
      ${badge ? `<div class="char-card__element-icon" aria-hidden="true">${badge}</div>` : ''}
    </div>
    <div class="char-card__body">
      <div class="char-card__name" title="${name}">${name}</div>
      <div class="char-card__meta">
        <span class="item-card__meta">${meta}</span>
        ${rarity ? `<span class="char-card__stars" aria-label="★${rarity}">${'★'.repeat(rarity)}</span>` : ''}
      </div>
    </div>`;
  return a;
}

/**
 * 検索欄と絞り込みボタンを備えた一覧を作る
 * @param {object}   opt
 * @param {Array}    opt.items   - 全データ（name を持つこと）
 * @param {Array}    opt.filters - [{ key, label, options: [{ value, label, className }] }]
 * @param {Function} opt.toCard  - 1件分のデータから makeItemCard の引数を作る
 * @param {string}   opt.noun    - 「武器」など、件数表示に使う名前
 * @param {string}   opt.searchLabel - 検索欄の案内（省略すると「武器名で検索」など）
 * データに searchText があれば、name の代わりに検索に使う。絞り込みに使う値は、配列（どれかに一致）でもよい
 */
function initItemList({ items, filters, toCard, noun, searchLabel = `${noun}名で検索` }) {
  const bar   = document.getElementById('filterBar');
  const grid  = document.getElementById('itemGrid');
  const count = document.getElementById('itemCount');
  const state = {};
  const showCards = initCardGrid(grid, (item, isFirst) => makeItemCard({ ...toCard(item), isFirst }));
  const saved = loadListState(); // 詳細ページから戻ったときは、前の検索と絞り込みに戻す

  bar.innerHTML = '';
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'item-search';
  search.placeholder = searchLabel;
  search.setAttribute('aria-label', searchLabel);
  search.value = saved.word || '';
  search.addEventListener('input', apply);
  bar.appendChild(search);

  filters.forEach(({ key, label, options }) => {
    state[key] = options.some(o => o.value === saved[key]) ? saved[key] : 'all';
    const row = document.createElement('div');
    row.className = 'item-filter-row';
    row.innerHTML = `<span class="filter-bar__label">${label}</span>`;
    [{ value: 'all', label: '全て' }, ...options].forEach(o => {
      const btn = document.createElement('button');
      btn.className = `filter-btn ${o.className || ''}`;
      btn.dataset.value = o.value;
      btn.innerHTML = o.label;
      btn.addEventListener('click', () => { state[key] = o.value; apply(); });
      row.appendChild(btn);
    });
    row.dataset.key = key;
    bar.appendChild(row);
  });

  const clearFilters = () => filters.forEach(({ key }) => { state[key] = 'all'; });
  const sheet = initFilterSheet(bar, search, () => { clearFilters(); apply(); });

  /** 選んでいる絞り込みを、スマホの一覧の上に並べる形で返す */
  const activeFilters = () => filters.filter(({ key }) => state[key] !== 'all').map(({ key, options }) => ({
    label: key === 'rarity' ? `★${state[key]}` : options.find(o => o.value === state[key]).label.replace(/<[^>]*>/g, '').trim(),
    clear: () => { state[key] = 'all'; apply(); },
  }));

  function apply() {
    bar.querySelectorAll('.filter-btn').forEach(btn => {
      const active = state[btn.parentElement.dataset.key] === btn.dataset.value;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active);
    });

    const word = toSearchText(search.value);
    saveListState({ ...state, word: search.value });
    const hits = items.filter(item =>
      toSearchText(item.searchText || item.name).includes(word) &&
      filters.every(({ key }) => state[key] === 'all' || [item[key]].flat().map(String).includes(state[key])));

    count.textContent = `${hits.length}件 / 全${items.length}件`;
    sheet.update(hits.length, activeFilters());
    showCards(hits);
    if (hits.length) return;
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <p>該当する${noun}はありません</p>
        <button class="filter-btn" style="margin-top:16px">フィルターをリセット</button>
      </div>`;
    grid.querySelector('button').addEventListener('click', () => {
      search.value = '';
      clearFilters();
      apply();
    });
  }

  apply();
}

/** データ内にあるレアリティだけを絞り込みボタンにする */
function rarityOptions(items) {
  return [...new Set(items.map(i => i.rarity))].sort((a, b) => b - a)
    .map(r => ({ value: String(r), label: '★'.repeat(r), className: `filter-btn--rarity filter-btn--rarity-${r}` }));
}

function showItemError(container, title, backHref) {
  container.innerHTML = `
    <div class="error-state" style="grid-column:1/-1">
      <h2>⚠️ ${title}</h2>
      <p>時間をおいて再読み込みするか、一覧から選び直してください。</p>
      ${backHref ? `<div style="margin-top:20px"><a href="${backHref}" class="back-btn">← 一覧に戻る</a></div>` : ''}
    </div>`;
}
