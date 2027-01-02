/**
 * site-menu.js — 図鑑の見出しとメニュー（ダメージ計算の見出しは js/calc-header.js）
 * ============================================================
 * <header class="site-header"> の中で読み込む。ページを足すときは、下の SITE_PAGES に1行足す。
 *   画面が広いとき … 上の見出しに全部のページを並べる
 *   狭いとき       … bar のあるページと「メニュー」ボタンだけを並べ（スマホでは画面の下）、ボタンで全部のページの一覧を開く
 * ============================================================
 */
/**
 * group … 一覧での分け方
 * bar   … 狭い画面でもいつも並べるページの、短い名前
 * top   … false なら、広い画面の見出しには並べない
 * owns  … このページの中にあるものとして扱うページ（選んだ色にする）
 */
const SITE_PAGES = [
  { href: 'index.html',        name: 'キャラ図鑑',   group: '図鑑', bar: 'キャラ', owns: ['character.html'],
    icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.500 3.500-7 8-7s8 2.500 8 7"/>' },
  { href: 'weapons.html',      name: '武器',         group: '図鑑', bar: '武器', owns: ['weapon.html'],
    icon: '<path d="M20 4l-1 5-9.500 9.500-4-4L15 5zM4 13l7 7M7.500 16.500L4 20"/>' },
  { href: 'artifacts.html',    name: '聖遺物',       group: '図鑑', bar: '聖遺物', owns: ['artifact.html'],
    icon: '<path d="M12 3c2 3 2 5 0 8-2-3-2-5 0-8zM12 11c3-3 6-3 8-1-1 3-4 4-8 1zM12 11c-3-3-6-3-8-1 1 3 4 4 8 1zM12 11v10"/>' },
  { href: 'enemies.html',      name: '敵図鑑',       group: '図鑑', owns: ['enemy.html'],
    icon: '<path d="M5 9L4 3l5 3h6l5-3-1 6v5c0 4-3 7-7 7s-7-3-7-7zM9 12l1.500 1M15 12l-1.500 1M10 17h4"/>' },
  { href: 'materials.html',    name: '育成素材',     group: '育成', bar: '素材', owns: ['material.html'],
    icon: '<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11"/>' },
  { href: 'plan.html',         name: '育成計画',     group: '育成',
    icon: '<path d="M4 6l1.500 1.500L8 5M4 12l1.500 1.500L8 11M4 18l1.500 1.500L8 17M12 6h8M12 12h8M12 18h8"/>' },
  { href: 'compare.html',      name: 'キャラ比較',   group: '育成',
    icon: '<path d="M12 4v16M8 20h8M5 7h14M5 7l-3 7a3 3 0 006 0zM19 7l-3 7a3 3 0 006 0z"/>' },
  { href: 'damage.html',       name: 'ダメージ計算', group: '計算と設定', bar: '計算',
    icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.500 7h7M8.500 12h.01M12 12h.01M15.500 12h.01M8.500 16.500h.01M12 16.500h.01M15.500 16.500h.01"/>' },
  { href: 'my-artifacts.html', name: '聖遺物管理',   group: '計算と設定', top: false,
    icon: '<path d="M4 8h16v12H4zM3 4h18v4H3zM10 12h4"/>' },
  { href: 'settings.html',     name: '設定',         group: '計算と設定', top: false,
    icon: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>' },
];
(() => {
  const file    = location.pathname.split('/').pop().replace(/\.html$/, '') || 'index';
  const here    = `${file}.html`;
  const current = SITE_PAGES.find(page => page.href === here || page.owns?.includes(here));
  const svg     = body => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const attrs   = (page, names) => `href="${page.href}" class="${names}${page === current ? ' active' : ''}"${page.href === here ? ' aria-current="page"' : ''}`;

  const settings = SITE_PAGES.find(page => page.href === 'settings.html');
  const topLinks = SITE_PAGES.filter(page => page.top !== false).map((page, i, pages) => `
        <a ${attrs(page, `nav-link${page.bar ? '' : ' nav-link--wide'}${i && pages[i - 1].group !== page.group ? ' nav-link--group' : ''}`)}>
          ${svg(page.icon)}<span class="nav-link__name">${page.name}</span>${page.bar ? `<span class="nav-link__short">${page.bar}</span>` : ''}
        </a>`).join('');
  const groups = [...new Set(SITE_PAGES.map(page => page.group))].map(group => `
        <section class="site-menu__group">
          <h2 class="site-menu__title">${group}</h2>
          <div class="site-menu__pages">${SITE_PAGES.filter(page => page.group === group).map(page => `
            <a ${attrs(page, 'site-menu__link')}>${svg(page.icon)}<span>${page.name}</span></a>`).join('')}
          </div>
        </section>`).join('');

  const header = document.querySelector('.site-header');
  header.innerHTML = `
    <div class="header-inner">
      <a href="index.html" class="site-logo"><span class="logo-main">原神 Wiki</span></a>
      <nav class="header-nav" aria-label="メニュー">${topLinks}
        <button type="button" class="nav-link nav-link--menu${current && !current.bar ? ' active' : ''}" aria-haspopup="dialog">${svg('<path d="M4 7h16M4 12h16M4 17h16"/>')}<span>メニュー</span></button>
      </nav>
      <a ${attrs(settings, 'settings-link')} aria-label="設定">${svg(settings.icon)}</a>
    </div>
    <dialog class="site-menu" aria-label="すべてのページ">
      <div class="site-menu__head"><span>すべてのページ</span><button type="button" class="site-menu__close" aria-label="メニューを閉じる">×</button></div>
      <nav class="site-menu__body" aria-label="すべてのページ">${groups}
      </nav>
    </dialog>`;

  const menu   = header.querySelector('.site-menu');
  const narrow = matchMedia('(max-width: 900px)');
  let swipe; // 下にスワイプして閉じる動き（js/swipe-close.js）。後から読み込まれるので、開くときに付ける
  header.querySelector('.nav-link--menu').addEventListener('click', () => {
    swipe ??= initSwipeClose(menu, {
      sheet: narrow, head: menu.querySelector('.site-menu__head'), scroller: menu.querySelector('.site-menu__body'), onClose: () => menu.close(),
    });
    swipe.reset();
    menu.showModal();
    document.documentElement.classList.add('is-menu-open');
  });
  menu.addEventListener('close', () => {
    swipe.reset();
    document.documentElement.classList.remove('is-menu-open');
  });
  // 項目、閉じるボタン、メニューの外側のどれを押しても閉じる（戻ったときに開いたままにしない）
  menu.addEventListener('click', e => { if (e.target === menu || e.target.closest('a, button')) menu.close(); });
  narrow.addEventListener('change', () => { if (menu.open) menu.close(); });
})();
