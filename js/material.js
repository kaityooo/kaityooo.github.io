/* material.js — 育成素材の詳細ページ（data/materials.json から1件を表示） */
document.addEventListener('DOMContentLoaded', async () => {
  const container = document.getElementById('itemContent');
  const id = new URLSearchParams(location.search).get('id') || '';
  try {
    const enemiesReady = fetchJSON('data/enemy-list.json').catch(e => { console.warn('[material.js]', e); return { enemies: [] }; });
    const data     = await fetchJSON('data/materials.json');
    const material = data.materials.find(m => m.id === id);
    if (!material) throw new Error(`素材がありません: ${id}`);
    const users = materialUsers(data, material);
    const { enemies } = await enemiesReady;
    showBack(data, enemies);
    document.title = `${materialName(material)} — 原神 Wiki`;
    container.innerHTML = `
      <div class="char-detail-layout">
        ${buildHero(material)}
        ${buildTiers(material)}
        ${buildUsers('落とす敵', enemies.filter(e => e.drops.includes(id)).map(e => ({ ...e, href: enemyHref(e) })))}
        ${buildUsers('使うキャラ', users.characters)}
        ${buildUsers('使う武器', users.weapons)}
      </div>`;
  } catch (e) {
    console.error('[material.js]', e);
    showItemError(container, '素材が見つかりません', 'materials.html');
  }
});

/** キャラ、武器、敵のページから来たときは、見ていたページに戻るボタンを出す */
function showBack(data, enemies) {
  const from = new URLSearchParams(location.search).get('from');
  if (!from) return;
  const pages = { character: data.characters, weapon: data.weapons, enemy: Object.fromEntries(enemies.map(e => [e.id, e])) };
  const page  = Object.keys(pages).find(key => Object.hasOwn(pages[key], from));
  if (!page) return;
  const href = `${page}.html?id=${from}`;
  const a = document.createElement('a');
  a.href = href;
  a.className = 'back-btn';
  a.textContent = `← ${pages[page][from].name}に戻る`;
  a.addEventListener('click', e => {
    // 直前のページがそのページなら、ブラウザの「戻る」と同じにして、見ていた位置に戻す
    if (document.referrer !== new URL(href, location.href).href || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    history.back();
  });
  document.querySelector('.back-btns').prepend(a);
}

function buildHero(m) {
  const [top] = m.tiers;
  const name  = materialName(m);
  const row   = (label, value) => (value ? `<div><dt>${label}</dt><dd>${value}</dd></div>` : '');
  return `
    <div class="char-hero-card">
      <div class="char-hero-card__banner" style="background:var(--star${top.rarity}, var(--text-muted))"></div>
      <div class="char-hero-card__inner material-hero">
        <div class="char-portrait__image-wrap item-portrait">${itemImageHTML(top.image, name, '📦')}</div>
        <div class="char-info">
          <h1 class="char-info__name-ja">${name}</h1>
          <div class="char-info__tags">
            <span class="badge badge--weapon">${materialKind(m.kind)}</span>
            ${m.region ? `<span class="badge badge--region">${m.region}</span>` : ''}
          </div>
          <dl class="material-info">
            ${row('集められる曜日', m.days && daysText(m.days))}
            ${row('秘境', m.place)}
            ${row('入手方法', m.source)}
          </dl>
        </div>
      </div>
    </div>`;
}

/** 合成でつながる素材（1種類だけの素材では出さない） */
function buildTiers(m) {
  if (m.tiers.length === 1) return '';
  return `
    <div class="stats-section">
      <h2 class="section-title">素材の段階</h2>
      <div class="tier-list">
        ${m.tiers.map(t => `
        <div class="tier">
          <div class="tier__image">${itemImageHTML(t.image, '', '📦')}</div>
          <div>
            <div class="tier__name">${t.name}</div>
            <div class="char-rarity--${t.rarity}" aria-label="★${t.rarity}">${'★'.repeat(t.rarity)}</div>
          </div>
        </div>`).join('')}
      </div>
    </div>`;
}

function buildUsers(title, users) {
  if (!users.length) return '';
  return `
    <div class="stats-section">
      <h2 class="section-title">${title}（${users.length}）</h2>
      <div class="user-list">
        ${users.map(u => `
        <a href="${u.href}" class="user-card">
          <span class="user-card__image">${itemImageHTML(u.image, '', '？')}</span>
          <span class="user-card__name">${u.name}</span>
        </a>`).join('')}
      </div>
    </div>`;
}
