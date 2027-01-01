/* weapon.js — 武器詳細ページ（data/weapons/{id}.json と、data/materials.json の必要数を表示） */
document.addEventListener('DOMContentLoaded', async () => {
  const container = document.getElementById('itemContent');
  const id = new URLSearchParams(location.search).get('id') || '';
  const restoreScroll = rememberScroll();
  try {
    if (!/^[\w-]+$/.test(id)) throw new Error('武器IDが正しくありません');
    const materialsReady = fetchJSON('data/materials.json').catch(e => { console.warn('[weapon.js]', e); });
    const weapon = await fetchJSON(`data/weapons/${id}.json`);
    document.title = `${weapon.name} — 原神 Wiki`;
    container.innerHTML = `
      <div class="char-detail-layout">
        ${buildHero(weapon)}
        ${buildStats(weapon)}
        ${buildEffect(weapon)}
      </div>`;
    initRefinement(weapon);
    container.firstElementChild.insertAdjacentHTML('beforeend', buildMaterials(weapon, await materialsReady));
    restoreScroll();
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

/** 最大レベルまでの育成素材。data は data/materials.json */
function buildMaterials(w, data) {
  const section = body => `
    <div class="materials-section">
      <h2 class="section-title">育成素材</h2>
      ${body}
    </div>`;
  if (!data) return section('<p class="item-note">育成素材を読み込めませんでした。</p>');

  const { counts, mora } = data.weapons[w.id] || {};
  if (!counts || !Object.keys(counts).length) return ''; // 任務で強化する「星鋒の剣」など
  const level = data.shared.weaponLevel[w.rarity];
  return section(`
      <p class="material-note">Lv.${w.levels.at(-1)}まで上げるときの合計</p>
      <div class="material-grid">
        ${materialCards(data, counts, w.id).join('')}
        ${materialCard({ kind: '武器の経験値', name: data.shared.ore.name, items: [{ ...data.shared.ore, count: level.ore }] })}
        ${materialCard({
          kind:  `レベル ${level.mora.toLocaleString()}　突破 ${mora.toLocaleString()}`,
          name:  data.shared.mora.name,
          items: [{ ...data.shared.mora, count: level.mora + mora }],
          wide:  true,
        })}
      </div>`);
}
