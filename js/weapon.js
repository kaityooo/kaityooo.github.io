/* weapon.js — 武器詳細ページ（data/weapons/{id}.json を表示） */
document.addEventListener('DOMContentLoaded', async () => {
  const container = document.getElementById('itemContent');
  const id = new URLSearchParams(location.search).get('id') || '';
  try {
    if (!/^[\w-]+$/.test(id)) throw new Error('武器IDが正しくありません');
    const weapon = await fetchJSON(`data/weapons/${id}.json`);
    document.title = `${weapon.name} — 原神 Wiki`;
    container.innerHTML = `
      <div class="char-detail-layout">
        ${buildHero(weapon)}
        ${buildStats(weapon)}
        ${buildEffect(weapon)}
      </div>`;
    initRefinement(weapon);
  } catch (e) {
    console.error('[weapon.js]', e);
    showItemError(container, '武器が見つかりません', 'weapons.html');
  }
});

function buildHero(w) {
  const type = weaponType(w.type);
  return `
    <div class="char-hero-card">
      <div class="char-hero-card__banner" style="background:var(--star${w.rarity}, var(--text-muted))"></div>
      <div class="char-hero-card__inner">
        <div class="char-portrait">
          <div class="char-portrait__image-wrap item-portrait">${itemImageHTML(w.image, w.name, type.icon)}</div>
          <div class="char-rarity char-rarity--${w.rarity}">${'★'.repeat(w.rarity)}</div>
        </div>
        <div class="char-info">
          <div class="char-info__name-en">${w.nameEn}</div>
          <h1 class="char-info__name-ja">${w.name}</h1>
          <div class="char-info__tags">
            <span class="badge badge--weapon">${type.icon} ${type.name}</span>
            <span class="badge badge--region">Ver.${w.version} 実装</span>
          </div>
          <p class="char-info__description">${w.description}</p>
        </div>
      </div>
    </div>`;
}

function buildStats(w) {
  const row = (label, values) =>
    `<tr><td>${label}</td>${values.map(v => `<td>${v}</td>`).join('')}</tr>`;
  const maxLevel = w.levels.at(-1);
  return `
    <div class="stats-section">
      <h2 class="section-title">ステータス</h2>
      <div class="stats-grid item-stats">
        <div class="stat-cell">
          <div class="stat-cell__label">基礎攻撃力（Lv.${maxLevel}）</div>
          <div class="stat-cell__value">${w.atk.at(-1)}</div>
        </div>
        ${w.sub ? `
        <div class="stat-cell">
          <div class="stat-cell__label">${w.subStat}（Lv.${maxLevel}）</div>
          <div class="stat-cell__value">${w.sub.at(-1)}</div>
        </div>` : ''}
      </div>
      <div class="multiplier-table-wrap">
        <table class="multiplier-table">
          <thead><tr><th>レベル</th>${w.levels.map(lv => `<th>Lv.${lv}</th>`).join('')}</tr></thead>
          <tbody>
            ${row('基礎攻撃力', w.atk)}
            ${w.sub ? row(w.subStat, w.sub) : ''}
          </tbody>
        </table>
      </div>
      <p class="item-note">Lv.20〜80は突破前の値です。</p>
    </div>`;
}

function buildEffect(w) {
  if (!w.effects.length) return '';
  return `
    <div class="talents-section">
      <h2 class="section-title">武器効果</h2>
      <div class="talent-card">
        <div class="talent-card__header"><span class="talent-card__name">${w.effectName}</span></div>
        <div class="talent-card__body">
          ${w.effects.length > 1 ? `
          <div class="talent-level-control">
            <span class="talent-level-control__label">精錬ランク</span>
            <span class="talent-level-control__current" id="refineValue">1</span>
            <input type="range" min="1" max="${w.effects.length}" value="1"
              class="level-slider" id="refineSlider" style="--pct:0%" aria-label="精錬ランク" />
          </div>` : ''}
          <p class="talent-card__description item-effect" id="effectText">${w.effects[0]}</p>
        </div>
      </div>
    </div>`;
}

function initRefinement(w) {
  const slider = document.getElementById('refineSlider');
  if (!slider) return;
  slider.addEventListener('input', () => {
    const rank = Number(slider.value);
    slider.style.setProperty('--pct', `${((rank - 1) / (w.effects.length - 1)) * 100}%`);
    document.getElementById('refineValue').textContent = rank;
    document.getElementById('effectText').innerHTML = w.effects[rank - 1];
  });
}
