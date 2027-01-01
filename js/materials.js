/**
 * materials.js — 育成素材ページ（data/materials.json を表示）
 * ============================================================
 * 表示はアドレスの # の後ろで切り替える（詳細ページから戻ったときに、同じ表示に戻すため）
 *   なし    … 今日集められる素材
 *   #0〜#6  … その曜日に集められる素材（0が日曜）
 *   #all    … すべての素材（検索と絞り込み）
 * ============================================================
 */
document.addEventListener('DOMContentLoaded', async () => {
  const dailyView = document.getElementById('dailyView');
  const allView   = document.getElementById('allView');
  let data;
  try {
    data = await fetchJSON('data/materials.json');
  } catch (e) {
    console.error('[materials.js]', e);
    showItemError(document.getElementById('dailyList'), '素材データを読み込めませんでした');
    return;
  }

  initAllList(data);

  function show() {
    const hash = location.hash.slice(1);
    const all  = hash === 'all';
    dailyView.hidden = all;
    allView.hidden   = !all;
    document.querySelectorAll('.view-tab:not([data-page])').forEach(tab => {
      const active = (tab.hash === '#all') === all;
      tab.classList.toggle('is-active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    if (!all) renderDaily(data, /^[0-6]$/.test(hash) ? Number(hash) : gameWeekday());
  }

  // 曜日を切り替えるたびに「戻る」の回数が増えないように、履歴を置き換える
  document.querySelector('.site-main').addEventListener('click', e => {
    const link = e.target.closest('.view-tab:not([data-page]), .day-btn');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    history.replaceState(null, '', link.hash || location.pathname);
    show();
    if (link.matches('.day-btn')) document.querySelector('.day-btn.is-active').focus();
  });
  window.addEventListener('hashchange', show);
  show();
});

/* ── 曜日で見る ── */
function renderDaily(data, day) {
  const today = gameWeekday();
  document.getElementById('dayBar').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => `
    <a href="#${d}" class="filter-btn day-btn${d === day ? ' is-active' : ''}"${d === day ? ' aria-current="true"' : ''}>
      ${WEEKDAYS[d]}${d === today ? '<span class="day-btn__today">今日</span>' : ''}
    </a>`).join('');
  document.getElementById('dailyTitle').textContent =
    `${day === today ? '今日' : `${WEEKDAYS[day]}曜日に`}集められる素材${day === 0 ? '（日曜日はすべて集められます）' : ''}`;

  document.getElementById('dailyList').innerHTML = ['talent', 'weapon'].map(kind => {
    const hits = data.materials.filter(m => m.kind === kind && m.days.includes(day));
    return `
      <section class="daily-section">
        <h2 class="section-title">${materialKind(kind)}</h2>
        <div class="daily-grid">${hits.map(m => dailyCardHTML(data, m)).join('')}</div>
      </section>`;
  }).join('');
}

function dailyCardHTML(data, m) {
  const users = materialUsers(data, m);
  const icons = [...users.characters, ...users.weapons].map(u => `
    <a href="${u.href}" class="user-icon" title="${u.name}">${itemImageHTML(smallImage(u.image), u.name, '？')}</a>`).join('');
  return `
    <article class="daily-card">
      <a href="material.html?id=${m.id}" class="daily-card__head">
        <span class="daily-card__image">${itemImageHTML(m.tiers[0].image, '', '📦')}</span>
        <span>
          <span class="daily-card__name">${materialName(m)}</span>
          <span class="daily-card__place">${m.region}・${m.place}</span>
        </span>
      </a>
      <div class="user-icons">${icons}</div>
    </article>`;
}

/* ── すべての素材 ── */
function initAllList(data) {
  const items = data.materials.map(m => {
    const { characters, weapons } = materialUsers(data, m);
    return {
      ...m,
      name: materialName(m),
      searchText: [...m.tiers, ...characters, ...weapons].map(x => x.name).join('\n'),
    };
  });
  initItemList({
    items,
    noun: '素材',
    searchLabel: '素材・キャラ・武器名で検索',
    filters: [
      { key: 'kind',   label: '種類', options: MATERIAL_KINDS.map(k => ({ value: k.value, label: k.name })) },
      { key: 'region', label: '地域', options: REGIONS.map(r => ({ value: r, label: r })) },
    ],
    toCard: m => ({
      href: `material.html?id=${m.id}`,
      image: m.tiers[0].image,
      icon: '📦',
      name: m.name,
      rarity: m.tiers[0].rarity,
      meta: materialKind(m.kind),
    }),
  });
}
