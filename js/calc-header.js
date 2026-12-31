/**
 * calc-header.js — ダメージ計算の見出しと専用のメニュー
 * ============================================================
 * ダメージ計算は、図鑑とは別のサイトのように使う。<header class="site-header"> の中で読み込み、図鑑の見出しの代わりに出す。
 * 使うページ: damage.html、my-artifacts.html、settings.html#damage（ダメージ計算から開いた設定）。
 * メニューは、画面が広いときは左にいつも出し、狭いときは左上のボタンで開く。damage.html の中の画面の切り替えは js/damage.js の openPage。
 * ============================================================
 */
/** ダメージ計算の画面。[URL の # の後ろ, 名前] */
const CALC_PAGES = [
  ['teams', 'チーム'], ['party', '編成'], ['chara', 'キャラクター'], ['weapon', '武器'], ['relic', '聖遺物'], ['skill', 'スキル'],
  ['stats', 'ステータス'], ['damage', 'ダメージ'], ['enemy', '敵'], ['optimize', '最適化'], ['compare', '比較'],
];
(() => {
  const here = location.pathname.split('/').pop().replace(/(\.html)?$/, '.html');
  const link = (href, name) => `<a href="${href}" class="calc-menu__link${href.split('#')[0] === here && here !== 'damage.html' ? ' active" aria-current="page' : ''}">${name}</a>`;
  const header = document.querySelector('.site-header');
  document.documentElement.classList.add('is-calc');
  header.innerHTML = `
    <div class="header-inner">
      <button type="button" class="calc-open" aria-label="メニューを開く" aria-haspopup="dialog"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
      <a href="damage.html" class="site-logo"><span class="logo-main">原神 ダメージ計算</span></a>
      <a href="index.html" class="wiki-link">図鑑へ</a>
    </div>`;
  const menu = document.createElement('dialog');
  menu.className = 'calc-menu';
  menu.setAttribute('aria-label', 'ダメージ計算のメニュー');
  menu.innerHTML = `
    <button type="button" class="calc-menu__close" aria-label="メニューを閉じる">×</button>
    <nav aria-label="ダメージ計算のメニュー">
      <p class="calc-menu__title">ダメージ計算</p>
      <div class="calc-menu__pages">${CALC_PAGES.map(([id, name]) => link(`damage.html#${id}`, name)).join('')}</div>
      ${link('my-artifacts.html', '聖遺物管理')}
      ${link('settings.html#damage', '設定')}
      ${link('index.html', '図鑑へ')}
    </nav>`;
  header.after(menu);
  header.querySelector('.calc-open').addEventListener('click', () => menu.showModal());
  // 項目、閉じるボタン、メニューの外側のどれを押しても閉じる
  menu.addEventListener('click', e => { if (menu.open && (e.target === menu || e.target.closest('a, button'))) menu.close(); });
  matchMedia('(min-width: 901px)').addEventListener('change', () => { if (menu.open) menu.close(); });
})();
