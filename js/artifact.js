/* artifact.js — 聖遺物詳細ページ（data/artifacts.json の1件を表示） */
document.addEventListener('DOMContentLoaded', async () => {
  const container = document.getElementById('itemContent');
  const id = new URLSearchParams(location.search).get('id');
  try {
    const { artifacts } = await fetchJSON('data/artifacts.json');
    const artifact = artifacts.find(a => a.id === id);
    if (!artifact) throw new Error('該当する聖遺物がありません');
    document.title = `${artifact.name} — 原神 Wiki`;
    container.innerHTML = `
      <div class="char-detail-layout">
        ${buildHero(artifact)}
        ${buildEffects(artifact)}
        ${buildSources(artifact)}
        ${buildPieces(artifact)}
      </div>`;
  } catch (e) {
    console.error('[artifact.js]', e);
    showItemError(container, '聖遺物が見つかりません', 'artifacts.html');
  }
});

function buildHero(a) {
  const first = a.pieces[0];
  return `
    <div class="char-hero-card">
      <div class="char-hero-card__banner" style="background:var(--star${a.rarity}, var(--text-muted))"></div>
      <div class="char-hero-card__inner">
        <div class="char-portrait">
          <div class="char-portrait__image-wrap item-portrait">${itemImageHTML(first.image, a.name, PIECE_SLOTS[first.slot].icon)}</div>
          <div class="char-rarity char-rarity--${a.rarity}">${'★'.repeat(a.rarity)}</div>
        </div>
        <div class="char-info">
          <div class="char-info__name-en">${a.nameEn}</div>
          <h1 class="char-info__name-ja">${a.name}</h1>
          <div class="char-info__tags">
            <span class="badge badge--weapon">${a.rarities.map(r => `★${r}`).join(' / ')}</span>
            <span class="badge badge--region">Ver.${a.version} 実装</span>
          </div>
        </div>
      </div>
    </div>`;
}

function buildEffects(a) {
  return `
    <div class="constellations-section">
      <h2 class="section-title">セット効果</h2>
      ${a.effects.map(e => `
        <div class="constellation-card item-set-effect">
          <div class="constellation-card__num">${e.count}セット</div>
          <div class="constellation-card__effect">${e.text}</div>
        </div>`).join('')}
    </div>`;
}

function buildSources(a) {
  return `
    <div class="stats-section">
      <h2 class="section-title">入手場所</h2>
      ${a.domains.length ? `
      <ul class="source-list">
        ${a.domains.map(d => `<li><span class="source-list__region">${d.region}</span>${d.place}</li>`).join('')}
      </ul>` : ''}
      ${a.drop ? `<p class="source-note">${a.drop}を倒して手に入${a.domains.length ? 'ることもあります' : 'ります'}。</p>` : ''}
    </div>`;
}

function buildPieces(a) {
  return `
    <div class="passives-section">
      <h2 class="section-title">部位</h2>
      <div class="passives-grid">
        ${a.pieces.map(p => `
          <div class="passive-card item-piece">
            <div class="item-piece__image">${itemImageHTML(p.image, p.name, PIECE_SLOTS[p.slot].icon)}</div>
            <div>
              <div class="item-piece__slot">${PIECE_SLOTS[p.slot].name}</div>
              <div class="passive-card__name">${p.name}</div>
              <div class="passive-card__desc">${p.description}</div>
            </div>
          </div>`).join('')}
      </div>
    </div>`;
}
