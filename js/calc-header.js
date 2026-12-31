/**
 * calc-header.js — ダメージ計算の見出しと専用のメニュー
 * ============================================================
 * ダメージ計算は、図鑑とは別のサイトのように使う。<header class="site-header"> の中で読み込み、図鑑の見出しの代わりに出す。
 * 使うページ: damage.html、my-artifacts.html、settings.html#damage（ダメージ計算から開いた設定）。
 * damage.html の中の画面の切り替えは js/damage.js の openPage。
 * ============================================================
 */
(() => {
  const PAGES = [
    ['damage.html#gear', '装備'], ['damage.html#team', 'チーム'], ['damage.html#enemy', '敵・反応'], ['damage.html#result', '結果'],
    ['my-artifacts.html', '聖遺物'],
  ];
  const here = location.pathname.split('/').pop().replace(/(\.html)?$/, '.html');
  const icon = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
  document.documentElement.classList.add('is-calc');
  document.querySelector('.site-header').innerHTML = `
    <div class="header-inner">
      <a href="damage.html" class="site-logo"><span class="logo-main">原神 ダメージ計算</span></a>
      <nav class="header-nav" aria-label="ダメージ計算のメニュー">
        ${PAGES.map(([href, name]) => `<a href="${href}" class="nav-link${href === here ? ' active" aria-current="page' : ''}">${name}</a>`).join('')}
      </nav>
      <a href="index.html" class="wiki-link">図鑑へ</a>
      <a href="settings.html#damage" class="settings-link${here === 'settings.html' ? ' active" aria-current="page' : ''}" aria-label="設定">${icon}</a>
    </div>`;
})();
