/**
 * list-common.js — 一覧ページ（キャラ・武器・聖遺物）の共通処理
 */

/** 国の並び順。新しい国が増えたら足す（tools/update-materials.js の REGIONS にも） */
const REGIONS = ['モンド', '璃月', '稲妻', 'スメール', 'フォンテーヌ', 'ナタ', 'ナド・クライ', 'スネージナヤ'];

/** 検索用に、空白を除いて小文字にし、ひらがなをカタカナにそろえる */
function toSearchText(s) {
  return s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
    .replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60));
}

/* 詳細ページから戻ったときのために、検索と絞り込みをタブを閉じるまで覚えておく */
const listStateKey = `gw_list_${location.pathname}`;

function loadListState() {
  try { return JSON.parse(sessionStorage.getItem(listStateKey)) || {}; } catch { return {}; }
}

function saveListState(state) {
  try { sessionStorage.setItem(listStateKey, JSON.stringify(state)); } catch { /* 保存できなくても絞り込みはできる */ }
}

/**
 * 一覧のカードを並べる処理を作る
 * - 開いた直後は、最初に画面に入る分だけを出し、その画像が届いてから残りを出す（画像が一斉に始まると、見えている画像まで遅くなる）
 * - 一度作ったカードは使い回す（絞り込みのたびに作り直すと、画像がちらつく）
 * @param {HTMLElement} grid
 * @param {Function} makeCard - (1件分のデータ, 先に読み込む画像か) からカードの要素を作る
 * @returns {Function} show(データの配列) … grid の中身を入れ替える
 */
function initCardGrid(grid, makeCard) {
  const FIRST    = matchMedia('(max-width: 600px)').matches ? 9 : 30;
  const MAX_WAIT = 2000; // 画像がなかなか届かないときも、これ以上は待たない（ミリ秒）
  const cards    = new Map();
  let firstDone  = false;
  let latest;

  const cardOf = (item, isFirst) => {
    if (!cards.has(item)) cards.set(item, makeCard(item, isFirst));
    return cards.get(item);
  };

  return items => {
    latest = items;
    // 隠れている一覧（育成素材の「すべての素材」）は、画像の読み込みが始まらないので待たなくてよい
    if (firstDone || !grid.offsetParent) {
      grid.replaceChildren(...items.map(item => cardOf(item, false)));
      return;
    }
    const first = items.slice(0, FIRST).map(item => cardOf(item, true));
    grid.replaceChildren(...first);
    const images = first.flatMap(card => [...card.querySelectorAll('img')]).map(img => img.decode());
    Promise.race([
      Promise.allSettled(images),
      new Promise(resolve => setTimeout(resolve, MAX_WAIT)),
    ]).then(() => {
      firstDone = true;
      if (latest === items) grid.append(...items.slice(FIRST).map(item => cardOf(item, false)));
    });
  };
}

/**
 * 絞り込みの欄を、スマホでは「絞り込み」ボタンで下から開く形にする（PCでは今までどおり並べる）
 * 検索欄だけは、スマホでも一覧の上に出したままにする
 * @param {HTMLElement} bar    - 検索欄と絞り込みボタンが入った欄
 * @param {HTMLElement} search - bar の中の検索欄
 * @param {Function} onReset   - 絞り込みをすべて「全て」に戻す処理（検索の文字は残す）
 * @param {string} title       - ボタンと、開いた欄の見出し
 * @returns {{ update: Function, close: Function }} update(件数, [{ label, clear }]) … 一覧が変わるたびに、選んでいる条件を渡して呼ぶ。close() … スマホで開いている欄を閉じる
 */
function initFilterSheet(bar, search, onReset, title = '絞り込み') {
  const sheet = matchMedia('(max-width: 600px)'); // css/style.css の「19. レスポンシブ」と同じ幅
  const root  = document.documentElement;

  const panel = document.createElement('div');
  panel.className = 'filter-panel';
  panel.tabIndex  = -1;
  panel.innerHTML = `
    <div class="filter-panel__head">
      <span id="filterPanelTitle">${title}</span>
      <button type="button" class="filter-panel__close" aria-label="${title}を閉じる">×</button>
    </div>
    <div class="filter-panel__body"></div>
    <div class="filter-panel__foot">
      <button type="button" class="filter-panel__reset">リセット</button>
      <button type="button" class="filter-panel__done"></button>
    </div>`;
  const body = panel.querySelector('.filter-panel__body');

  const top = document.createElement('div');
  top.className = 'filter-top';
  const openButton = document.createElement('button');
  openButton.type = 'button';
  openButton.className = 'filter-open';
  openButton.setAttribute('aria-haspopup', 'dialog');

  const backdrop = document.createElement('div');
  backdrop.className = 'filter-backdrop';
  const chips = document.createElement('div');
  chips.className = 'filter-chips';

  top.append(search, openButton);
  body.append(...bar.childNodes);
  bar.append(top, chips, backdrop, panel);

  const swipe = initSwipeClose(panel, {
    sheet, head: panel.querySelector('.filter-panel__head'), scroller: body, onClose: close,
  });

  function open() {
    swipe.reset();
    root.classList.add('is-filter-open');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'filterPanelTitle');
    body.scrollTop = 0;
    panel.focus({ preventScroll: true });
  }

  function close() {
    if (!root.classList.contains('is-filter-open')) return;
    root.classList.remove('is-filter-open');
    ['role', 'aria-modal', 'aria-labelledby'].forEach(name => panel.removeAttribute(name));
    swipe.reset();
    openButton.focus({ preventScroll: true });
  }

  openButton.addEventListener('click', open);
  backdrop.addEventListener('click', close);
  panel.querySelector('.filter-panel__close').addEventListener('click', close);
  panel.querySelector('.filter-panel__done').addEventListener('click', close);
  panel.querySelector('.filter-panel__reset').addEventListener('click', onReset);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  sheet.addEventListener('change', close); // 開いたまま画面を横にしたとき

  return {
    close,
    update(count, active) {
      openButton.innerHTML = `${title}${active.length ? `<span class="filter-open__count">${active.length}</span>` : ''}`;
      panel.querySelector('.filter-panel__done').textContent  = `${count}件を表示`;
      panel.querySelector('.filter-panel__reset').disabled    = !active.length;
      chips.replaceChildren(...active.map(({ label, clear }) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'filter-chip';
        chip.textContent = `${label} ×`;
        chip.setAttribute('aria-label', `${label} を外す`);
        chip.addEventListener('click', clear);
        return chip;
      }));
    },
  };
}
