/* enemy.js — 敵の詳細ページ（data/enemy-list.json と data/enemy-text.json から1件を表示） */
const RES_NAMES = { pyro: '炎', hydro: '水', anemo: '風', electro: '雷', dendro: '草', cryo: '氷', geo: '岩', physical: '物理' };
const NORMAL_RES = 10; // ほとんどの敵の耐性。これより高いか低いかで色を変える

document.addEventListener('DOMContentLoaded', async () => {
  const container = document.getElementById('itemContent');
  const id = new URLSearchParams(location.search).get('id') || '';
  const restoreScroll = rememberScroll();
  const optional = (url, fallback) => fetchJSON(url).catch(e => { console.warn('[enemy.js]', e.message); return fallback; });
  try {
    const [list, texts, data] = await Promise.all([
      fetchJSON('data/enemy-list.json'),
      optional('data/enemy-text.json', {}),
      optional('data/materials.json', null),
    ]);
    const enemy = list.enemies.find(e => e.id === id);
    if (!enemy) throw new Error(`敵がいません: ${id}`);
    document.title = `${enemy.name} — 原神 Wiki`;
    container.innerHTML = `
      <div class="char-detail-layout">
        ${buildHero(enemy, texts[id] || { title: [], text: '' })}
        ${buildRes(list.res, enemy.res)}
        ${buildDrops(enemy, data)}
      </div>`;
    restoreScroll();
  } catch (e) {
    console.error('[enemy.js]', e);
    showItemError(container, '敵が見つかりません', 'enemies.html');
  }
});

function buildHero(e, { title, text }) {
  const titles = title.filter(t => t !== e.name);
  return `
    <div class="char-hero-card">
      <div class="char-hero-card__inner material-hero">
        <div class="char-portrait__image-wrap item-portrait">${itemImageHTML(e.image, e.name, '👾', true)}</div>
        <div class="char-info">
          ${titles.length ? `<div class="enemy-title">${titles.join('、')}</div>` : ''}
          <h1 class="char-info__name-ja">${e.name}</h1>
          <div class="char-info__tags">
            <span class="badge badge--weapon">${enemyGroup(e.group)}</span>
            ${e.group === 'weekly' ? '' : `<span class="badge badge--region">${e.category}</span>`}
          </div>
        </div>
      </div>
      ${text ? `<p class="enemy-text">${text}</p>` : ''}
    </div>`;
}

function buildRes(names, values) {
  return `
    <div class="stats-section">
      <h2 class="section-title">耐性</h2>
      <div class="res-grid">
        ${names.map((name, i) => `
        <div class="res-cell${values[i] > NORMAL_RES ? ' is-high' : ''}${values[i] < NORMAL_RES ? ' is-low' : ''}">
          <span class="res-cell__name">${name === 'physical' ? '' : `<img src="images/elements/${name}.webp" alt="" width="18" height="18">`}${RES_NAMES[name]}</span>
          <span class="res-cell__value">${values[i]}%</span>
        </div>`).join('')}
      </div>
      <p class="item-note">ふつうは10%です。高いほどダメージが通りにくくなります。シールドを張っている間など、戦闘中に変わる分は入っていません。スライムや「無相」の敵のように、自分と同じ元素が効かない敵でも、その元素が10%と出ることがあります。</p>
    </div>`;
}

function buildDrops(enemy, data) {
  const drops = data ? enemy.drops.map(id => data.materials.find(m => m.id === id)).filter(Boolean) : [];
  const empty = data ? '落とす育成素材は無いか、データがありません。' : '素材のデータを読み込めませんでした。';
  return `
    <div class="stats-section">
      <h2 class="section-title">落とす育成素材</h2>
      ${drops.length ? `
      <div class="tier-list">
        ${drops.map(m => `
        <a href="material.html?id=${m.id}&from=${enemy.id}" class="tier">
          <span class="tier__image">${itemImageHTML(m.tiers[0].image, '', '📦')}</span>
          <span><span class="material-card__kind">${materialKind(m.kind)}</span><span class="tier__name">${materialName(m)}</span></span>
        </a>`).join('')}
      </div>` : `<p class="item-note">${empty}</p>`}
    </div>`;
}
