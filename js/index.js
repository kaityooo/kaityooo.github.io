/**
 * index.js — キャラクター一覧ページ
 * ============================================================
 * データ読み込みフロー:
 *   1. data/index.json からキャラクターID一覧を取得
 *   2. data/characters.json（一覧用の要約）にあるキャラはそれを使い、
 *      ないキャラだけ data/{id}.json を並行fetch
 *   3. 成功分のみ統合してグリッド表示（一部失敗しても継続）
 *
 * フィルター仕様:
 *   - 元素   : 7元素を固定リストで「常に全種類表示」
 *   - 武器   : 全5種類を常時表示
 *   - レアリティ: データ内に存在する値を動的生成（★4 / ★5 など）
 *   - 国     : 固定リスト。どの国でもないキャラは「その他」
 *   - 並べ替え: Lv.90 の基礎ステータスの高い順。標準は data/index.json の順（レアリティ、実装の新しい順）
 *   - お気に入り: 「選ぶ」を押すと、カードを押して付け外しする画面になる（js/favorites.js）
 *   - 名前   : 部分一致（ひらがなでもカタカナの名前に一致）
 *   - 全条件 : AND で結合
 * ============================================================
 */

/* ── 元素: 固定7種（データ有無に関係なく全て表示） ── */
const ALL_ELEMENTS = [
  { value: 'pyro',    name: '炎' },
  { value: 'hydro',   name: '水' },
  { value: 'anemo',   name: '風' },
  { value: 'electro', name: '雷' },
  { value: 'dendro',  name: '草' },
  { value: 'cryo',    name: '氷' },
  { value: 'geo',     name: '岩' },
];

/* ── 武器: 固定5種（常時表示） ── */
const ALL_WEAPONS = [
  { value: 'sword',    name: '片手剣' },
  { value: 'claymore', name: '両手剣' },
  { value: 'polearm',  name: '長柄武器' },
  { value: 'bow',      name: '弓' },
  { value: 'catalyst', name: '法器' },
];

/* ── 国: どの国でもないキャラ（旅人など）は「その他」にまとめる ── */
const OTHER_REGION = 'その他';
const regionOf = c => (REGIONS.includes(c.region) ? c.region : OTHER_REGION);

/* ── 並べ替え: 値は data の stats の名前 ── */
const SORTS = [
  { value: 'baseHP',  name: 'HP' },
  { value: 'baseATK', name: '攻撃力' },
  { value: 'baseDEF', name: '防御力' },
];

/* ── フィルター状態（初期値はすべて "all"） ── */
const filterState = {
  element: 'all',
  weapon:  'all',
  rarity:  'all',
  region:  'all',
  favorite: 'all',
  sort:    'all', // 「全て」と同じ扱いで、並べ替えなし（標準）
  word:    '',
};

const FILTER_TYPES = Object.keys(filterState).filter(type => type !== 'word');

/* ── キャッシュ ── */
let allCharacters = [];
let showCards;   // 一覧のカードを並べる処理（js/list-common.js）
let filterSheet; // スマホの「絞り込み」（js/list-common.js）

/* ============================================================
   初期化
   ============================================================ */

document.addEventListener('DOMContentLoaded', init);

async function init() {
  try {
    // Step 1: data/index.json からID一覧取得（要約も同時に取得を始める）
    const summariesReady = fetchSummaries();
    const indexRes = await fetch('data/index.json');
    if (!indexRes.ok) throw new Error(`data/index.json の取得失敗 (HTTP ${indexRes.status})`);

    const indexData = await indexRes.json();
    if (!Array.isArray(indexData.characters) || !indexData.characters.length) {
      throw new Error('data/index.json に有効な characters 配列がありません');
    }

    // Step 2: 要約にないキャラだけ {id}.json を並行fetch（失敗した個別ファイルはスキップ）
    const summaries = await summariesReady;
    const results = await Promise.allSettled(
      indexData.characters.map(id =>
        summaries.get(id) || fetch(`data/${id}.json`).then(r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
      )
    );

    allCharacters = [];
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        allCharacters.push(result.value);
      } else {
        console.warn(`[index.js] 読み込み失敗: data/${indexData.characters[i]}.json`, result.reason?.message);
      }
    });

    // Step 3: フィルターUI構築 → 初期表示
    buildFilters();
    restoreFilters();
    applyFilters();
    // キャラのページでお気に入りを変えて、「戻る」で戻ったとき
    addEventListener('pageshow', e => { if (e.persisted) applyFilters(); });

  } catch (e) {
    console.error('[index.js] 初期化エラー:', e);
    showGridError(e.message);
  }
}

/** 一覧用の要約を id → データ の Map で返す（読めなければ空。個別ファイルで補う） */
async function fetchSummaries() {
  try {
    const res = await fetch('data/characters.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Map((await res.json()).characters.map(c => [c.id, c]));
  } catch (e) {
    console.warn('[index.js] data/characters.json を読み込めませんでした', e.message);
    return new Map();
  }
}

/* ============================================================
   フィルターUI構築
   ============================================================ */

function buildFilters() {
  const bar = document.getElementById('filterBar');
  bar.innerHTML = '';

  /* ── 名前検索 ─────────────────────────────────────── */
  const search = document.createElement('input');
  search.type = 'search';
  search.id = 'nameSearch';
  search.className = 'item-search';
  search.placeholder = 'キャラ名で検索';
  search.setAttribute('aria-label', 'キャラ名で検索');
  search.addEventListener('input', () => {
    filterState.word = search.value;
    applyFilters();
  });
  bar.appendChild(search);
  bar.appendChild(makeSeparator());

  /* ── 並べ替え ── */
  bar.appendChild(createLabel('並べ替え（Lv.90の基礎ステータス）'));
  bar.appendChild(makeFilterBtn('sort', 'all', '標準', true));
  SORTS.forEach(s => bar.appendChild(makeFilterBtn('sort', s.value, `${s.name}が高い順`)));

  bar.appendChild(makeSeparator());

  /* ── 元素（固定7種、常時表示） ─────────────────────── */
  bar.appendChild(createLabel('元素'));
  bar.appendChild(makeFilterBtn('element', 'all', '全て', /* active */ true));
  ALL_ELEMENTS.forEach(el => {
    const btn = document.createElement('button');
    btn.className = 'filter-btn';
    btn.dataset.filterType  = 'element';
    btn.dataset.filterValue = el.value;
    btn.dataset.element     = el.value; // 元素カラー用
    btn.innerHTML = `${elIconHTML(el.value, 15)} ${el.name}`;
    btn.addEventListener('click', () => onFilterClick('element', el.value));
    bar.appendChild(btn);
  });

  bar.appendChild(makeSeparator());

  /* ── 武器（固定5種、常時表示） ─────────────────────── */
  bar.appendChild(createLabel('武器'));
  bar.appendChild(makeFilterBtn('weapon', 'all', '全て', true));
  ALL_WEAPONS.forEach(w => {
    const btn = document.createElement('button');
    btn.className = 'filter-btn';
    btn.dataset.filterType  = 'weapon';
    btn.dataset.filterValue = w.value;
    btn.innerHTML = `${weaponIconHTML(w.value)} ${w.name}`;
    btn.addEventListener('click', () => onFilterClick('weapon', w.value));
    bar.appendChild(btn);
  });

  bar.appendChild(makeSeparator());

  /* ── レアリティ（データ内の値を収集して動的生成） ─── */
  bar.appendChild(createLabel('レアリティ'));
  bar.appendChild(makeFilterBtn('rarity', 'all', '全て', true));

  // データ内のレアリティ値を重複なく降順で収集
  const rarities = [...new Set(allCharacters.map(c => c.rarity).filter(Boolean))]
    .sort((a, b) => b - a); // 5★ → 4★ の順

  rarities.forEach(r => {
    const stars = '★'.repeat(r);
    const btn = document.createElement('button');
    btn.className = `filter-btn filter-btn--rarity filter-btn--rarity-${r}`;
    btn.dataset.filterType  = 'rarity';
    btn.dataset.filterValue = String(r);
    btn.textContent = stars;
    btn.addEventListener('click', () => onFilterClick('rarity', String(r)));
    bar.appendChild(btn);
  });

  bar.appendChild(makeSeparator());

  /* ── 国 ── */
  bar.appendChild(createLabel('国'));
  bar.appendChild(makeFilterBtn('region', 'all', '全て', true));
  [...REGIONS, OTHER_REGION].forEach(r => bar.appendChild(makeFilterBtn('region', r, r)));

  bar.appendChild(makeSeparator());

  /* ── お気に入り ── */
  bar.appendChild(createLabel('お気に入り'));
  bar.appendChild(makeFilterBtn('favorite', 'all', '全て', true));
  bar.appendChild(makeFilterBtn('favorite', 'only', 'お気に入りだけ'));
  const choose = document.createElement('button');
  choose.type = 'button';
  choose.className = 'filter-btn favorite-choose';
  choose.innerHTML = `${Favorites.icon}お気に入りを選ぶ`;
  choose.addEventListener('click', () => {
    filterSheet.close();
    startChoosing();
  });
  bar.appendChild(choose);

  filterSheet = initFilterSheet(bar, search, () => {
    clearFilters();
    applyFilters();
  }, '絞り込み・並べ替え');
}

/** 選んでいる絞り込みを、スマホの一覧の上に並べる形で返す */
function activeFilters() {
  const names = {
    element: ALL_ELEMENTS.find(e => e.value === filterState.element)?.name,
    weapon:  ALL_WEAPONS.find(w => w.value === filterState.weapon)?.name,
    rarity:  filterState.rarity === 'all' ? '' : `★${filterState.rarity}`,
    region:  filterState.region === 'all' ? '' : filterState.region,
    favorite: filterState.favorite === 'all' ? '' : 'お気に入り',
    sort:    currentSort() && `${currentSort().name}が高い順`,
  };
  return Object.entries(names).filter(([, name]) => name)
    .map(([type, label]) => ({ label, clear: () => onFilterClick(type, 'all') }));
}

const currentSort = () => SORTS.find(s => s.value === filterState.sort);

/* ── ラベル要素を生成 ── */
function createLabel(text) {
  const span = document.createElement('span');
  span.className   = 'filter-bar__label';
  span.textContent = text;
  return span;
}

/* ── セパレーター（横一線） ── */
function makeSeparator() {
  const div = document.createElement('div');
  div.className = 'filter-bar__line';
  div.style.cssText = [
    'width:100%',
    'height:1px',
    'background:rgba(255,255,255,.06)',
    'flex-shrink:0',
    'margin:2px 0',
  ].join(';');
  return div;
}

/**
 * フィルターボタンを生成する（汎用）
 * @param {string} type     - フィルター種別 ('element'|'weapon'|'rarity'|'region'|'sort')
 * @param {string} value    - フィルター値 ('all' or 具体値)
 * @param {string} label    - 表示テキスト
 * @param {boolean} isActive - 初期アクティブ状態
 */
function makeFilterBtn(type, value, label, isActive = false) {
  const btn = document.createElement('button');
  btn.className = 'filter-btn' + (isActive ? ' is-active' : '');
  btn.textContent = label;
  btn.dataset.filterType  = type;
  btn.dataset.filterValue = value;
  btn.addEventListener('click', () => onFilterClick(type, value));
  return btn;
}

/* ============================================================
   フィルタークリック処理
   ============================================================ */

/**
 * ボタンのアクティブ状態を切り替えて filterState を更新し再描画する
 * @param {string} type  - フィルター種別
 * @param {string} value - 選択値
 */
function onFilterClick(type, value) {
  filterState[type] = value;
  syncFilterButtons();
  applyFilters();
}

/** ボタンの見た目を filterState に合わせる */
function syncFilterButtons() {
  document.querySelectorAll('.filter-btn[data-filter-type]').forEach(btn => {
    btn.classList.toggle('is-active', filterState[btn.dataset.filterType] === btn.dataset.filterValue);
  });
}

/** 詳細ページから戻ったときに、前の検索と絞り込みに戻す */
function restoreFilters() {
  const saved = loadListState();
  FILTER_TYPES.forEach(type => {
    const values = [...document.querySelectorAll(`.filter-btn[data-filter-type="${type}"]`)].map(b => b.dataset.filterValue);
    if (values.includes(saved[type])) filterState[type] = saved[type];
  });
  filterState.word = saved.word || '';
  document.getElementById('nameSearch').value = filterState.word;
  syncFilterButtons();
}

/* ============================================================
   フィルター適用（AND条件）
   ============================================================ */

/** filterState の条件をすべてANDで適用してグリッドを再描画 */
function applyFilters() {
  const word = toSearchText(filterState.word);
  saveListState(filterState);
  const favorites = new Set(Favorites.list());
  const filtered = allCharacters.filter(c => {
    const elOk = filterState.element === 'all' || c.element === filterState.element;
    const wpOk = filterState.weapon  === 'all' || c.weapon  === filterState.weapon;
    const raOk = filterState.rarity  === 'all' || String(c.rarity) === filterState.rarity;
    const reOk = filterState.region  === 'all' || regionOf(c)   === filterState.region;
    const faOk = filterState.favorite === 'all' || favorites.has(c.id);
    return elOk && wpOk && raOk && reOk && faOk && toSearchText(c.name).includes(word);
  });
  const sort = currentSort();
  if (sort) filtered.sort((a, b) => b.stats[sort.value] - a.stats[sort.value]); // 同じ値は標準の順のまま
  sortLabels.forEach((el, c) => showSortValue(el, c));
  cardsOf.forEach((el, c) => el.classList.toggle('is-favorite', favorites.has(c.id)));
  document.getElementById('itemCount').textContent = `${filtered.length}件 / 全${allCharacters.length}件`;
  filterSheet.update(filtered.length, activeFilters());
  renderGrid(filtered);
}

/**
 * すべてのフィルターを初期状態（全て）にリセットして全件表示する
 * 0件メッセージ内の「リセット」ボタンから呼ばれる
 */
function resetFilters() {
  clearFilters();
  filterState.word = '';
  document.getElementById('nameSearch').value = '';
  applyFilters();
}

/** 名前の検索以外を「全て」と「標準」に戻す */
function clearFilters() {
  FILTER_TYPES.forEach(type => { filterState[type] = 'all'; });
  syncFilterButtons();
}

/* ============================================================
   グリッド描画
   ============================================================ */

function renderGrid(chars) {
  const grid    = document.getElementById('characterGrid');
  const loading = document.getElementById('loadingState');
  if (loading) loading.remove();

  showCards ??= initCardGrid(grid, makeCard);
  showCards(chars);

  /* ── 0件: 専用メッセージ ── */
  if (!chars.length) {
    const empty = document.createElement('div');
    empty.className       = 'empty-state';
    empty.style.gridColumn = '1 / -1';
    empty.innerHTML = `
      <div style="font-size:2.2rem;margin-bottom:10px">🔍</div>
      <p style="margin-bottom:16px">${filterState.favorite === 'only' && !Favorites.list().length
        ? 'お気に入りのキャラはまだいません。<br>「絞り込み」の「お気に入りを選ぶ」か、キャラのページで登録できます。' : '該当するキャラクターはいません'}</p>
      <button
        onclick="resetFilters()"
        style="padding:6px 18px;border-radius:var(--radius-pill);
               border:1px solid var(--border-light);background:transparent;
               color:var(--text-secondary);font-size:.8rem;cursor:pointer;
               font-family:inherit;transition:all .18s"
        onmouseover="this.style.borderColor='var(--gold)';this.style.color='var(--text-gold-light)'"
        onmouseout="this.style.borderColor='var(--border-light)';this.style.color='var(--text-secondary)'">
        フィルターをリセット
      </button>`;
    grid.appendChild(empty);
  }
}

/* ============================================================
   キャラクターカード生成
   ============================================================ */

/** キャラ → カード。お気に入りの印を付け替えるときに使う */
const cardsOf = new Map();

/** 並べ替えに使っている値を出す欄。カードは使い回すので、並べ替えが変わるたびに全員分を書き直す */
const sortLabels = new Map();

function showSortValue(el, c) {
  const sort = currentSort();
  el.hidden = !sort;
  el.textContent = sort ? `${sort.name} ${c.stats[sort.value].toLocaleString()}` : '';
}

function makeCard(c, isFirst) {
  const elInfo = ALL_ELEMENTS.find(e => e.value === c.element) || { name: c.element };
  const stars  = '★'.repeat(c.rarity);

  const imageHTML = c.image
    ? `<img src="${c.image}" alt="${c.name}" ${isFirst ? 'fetchpriority="high"' : 'loading="lazy"'}
         onerror="this.outerHTML=placeholderHTML('${c.element}')">`
    : placeholderHTML(c.element);

  const a = document.createElement('a');
  a.href = `character.html?id=${c.id}`;
  a.className = 'char-card';
  // 指が触れた時点で詳細のデータを取り始める（離して移動するころには届いている）
  a.addEventListener('pointerdown', () => { fetch(`data/${c.id}.json`).catch(() => {}); }, { once: true });
  a.dataset.rarity  = c.rarity;
  a.dataset.element = c.element;
  a.innerHTML = `
    <div class="char-card__rarity-line"></div>
    <div class="char-card__image" data-element="${c.element}">
      ${imageHTML}
      <div class="char-card__element-icon">
        <img src="images/elements/${c.element}.webp"
             alt="${elInfo.name}" width="18" height="18"
             style="object-fit:contain"
             onerror="this.style.display='none'">
      </div>
      <div class="char-card__favorite">${Favorites.icon}</div>
    </div>
    <div class="char-card__body">
      <div class="char-card__name">${c.name}</div>
      <div class="char-card__meta">
        <span class="char-card__element-text" data-element="${c.element}">
          ${elIconHTML(c.element, 13)} ${elInfo.name}
        </span>
        <span class="char-card__stars">${stars}</span>
      </div>
      <div class="char-card__sort"></div>
    </div>`;
  const sortLabel = a.querySelector('.char-card__sort');
  cardsOf.set(c, a);
  a.classList.toggle('is-favorite', Favorites.has(c.id));
  a.addEventListener('click', e => {
    if (!isChoosing()) return;
    e.preventDefault();
    a.classList.toggle('is-favorite', Favorites.toggle(c.id));
    showChosenCount();
  });
  sortLabels.set(c, sortLabel);
  showSortValue(sortLabel, c);
  return a;
}

/* ============================================================
   お気に入りをまとめて選ぶ
   ============================================================ */

const isChoosing = () => document.documentElement.classList.contains('is-choosing');
let chooseBar;

/** カードを押すと、ページを開く代わりにお気に入りを付け外しする */
function startChoosing() {
  if (!chooseBar) {
    chooseBar = document.createElement('div');
    chooseBar.className = 'choose-bar';
    chooseBar.innerHTML = '<span role="status"></span><button type="button">完了</button>';
    chooseBar.querySelector('button').addEventListener('click', stopChoosing);
    document.body.appendChild(chooseBar);
  }
  // 付いていないキャラも選べるように、全員を出す
  filterState.favorite = 'all';
  syncFilterButtons();
  applyFilters();
  document.documentElement.classList.add('is-choosing');
  showChosenCount();
  chooseBar.querySelector('button').focus({ preventScroll: true });
}

function stopChoosing() {
  document.documentElement.classList.remove('is-choosing');
  applyFilters();
}

function showChosenCount() {
  chooseBar.querySelector('span').textContent = `お気に入りにするキャラを押してください（${Favorites.list().length}人）`;
}

/* ============================================================
   ユーティリティ
   ============================================================ */

/** 武器種アイコン（ゲーム内の画像）の <img> HTMLを返す。横に武器種名を出すので alt は空 */
const weaponIconHTML = type =>
  `<img src="images/weapontypes/${type}.webp" alt="" class="weapon-icon" onerror="this.remove()">`;

/** 元素アイコン <img> HTML を返す */
function elIconHTML(element, size = 18) {
  const info = ALL_ELEMENTS.find(e => e.value === element) || { name: element };
  return `<img src="images/elements/${element}.webp"
               alt="${info.name}" width="${size}" height="${size}"
               style="object-fit:contain;vertical-align:middle"
               onerror="this.style.display='none'">`;
}

/** 画像がないカードに出す、大きな元素アイコン */
function placeholderHTML(element) {
  return `<div class="char-card__placeholder">${elIconHTML(element, 56)}</div>`;
}

/** グリッドにエラーメッセージを表示 */
function showGridError(msg = '') {
  const grid    = document.getElementById('characterGrid');
  const loading = document.getElementById('loadingState');
  if (loading) loading.remove();

  grid.innerHTML = `
    <div class="error-state" style="grid-column:1/-1">
      <h2>⚠️ 読み込みエラー</h2>
      <p>${msg || 'データの取得に失敗しました。'}<br>
         ローカルサーバーを使用してください（例: <code>npx serve .</code>）</p>
    </div>`;
}
