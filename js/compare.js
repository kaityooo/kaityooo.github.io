/**
 * compare.js — キャラを並べて比べるページ
 * ============================================================
 * 比べるキャラはアドレスに入れる（compare.html?ids=furina,nahida）。戻ったときや、人に送ったときも同じ表示になる。
 * データは、キャラの詳細ページと同じもの（data/{id}.json と data/damage/{id}.json）を使う。
 * ============================================================
 */
const MAX_COMPARE   = 3;
const ELEMENT_NAMES = { pyro: '炎', hydro: '水', anemo: '風', electro: '雷', dendro: '草', cryo: '氷', geo: '岩' };
const SHOWN_TALENTS = [['skill', '元素スキル'], ['burst', '元素爆発'], ['normal', '通常攻撃']];

document.addEventListener('DOMContentLoaded', async () => {
  const picker = document.getElementById('comparePicker');
  const view   = document.getElementById('compareView');
  let characters, materials;
  try {
    [{ characters }, materials] = await Promise.all([
      fetchJSON('data/characters.json'),
      fetchJSON('data/materials.json').catch(() => null),
    ]);
  } catch (e) {
    console.error('[compare.js]', e);
    showItemError(view, 'キャラのデータを読み込めませんでした');
    return;
  }

  const known = new Set(characters.map(c => c.id));
  const fromAddress = () => [...new Set((new URLSearchParams(location.search).get('ids') || '').split(','))]
    .filter(id => known.has(id)).slice(0, MAX_COMPARE);
  let ids   = fromAddress();
  let stage = STAT_STAGES.indexOf('90');
  const levels = TalentDefaults.get();
  let level = levels.skill;

  const icons = CharacterPicker.create(document.getElementById('compareList'), characters, id => {
    if (ids.includes(id)) ids = ids.filter(x => x !== id);
    else if (ids.length < MAX_COMPARE) ids = [...ids, id];
    else { message(`一度に比べられるのは${MAX_COMPARE}人までです。先に1人外してください。`); return; }
    history.replaceState(history.state, '', ids.length ? `?ids=${ids.join(',')}` : location.pathname);
    update();
  });
  picker.open = ids.length < 2;

  const message = text => { document.getElementById('compareMessage').textContent = text; };

  /* ── データの取得（一度取ったものは使い回す） ── */
  const cache = new Map();
  const loadCharacter = id => {
    if (!cache.has(id)) {
      const ready = Promise.all([fetchJSON(`data/${id}.json`), fetchJSON(`data/damage/${id}.json`)]).then(([char, damage]) => ({ ...char, damage }));
      ready.catch(() => cache.delete(id)); // 失敗したら、次に選んだときに取り直す
      cache.set(id, ready);
    }
    return cache.get(id);
  };

  let chars = [];
  async function update() {
    icons.mark(ids);
    const count = ids.length;
    message(count < 2 ? `比べるキャラを${count ? 'もう1人' : `2人か${MAX_COMPARE}人`}選んでください。` : '');
    const wanted = ids;
    try {
      const loaded = await Promise.all(wanted.map(loadCharacter));
      if (wanted !== ids) return; // 待っている間に選び直した
      chars = loaded;
    } catch (e) {
      console.error('[compare.js]', e);
      if (wanted === ids) showItemError(view, 'キャラのデータを読み込めませんでした');
      return;
    }
    render();
  }

  /* ── 表示 ── */
  function render() {
    if (!chars.length) { view.innerHTML = ''; return; }
    const openNormal = view.querySelector('[data-type="normal"]')?.open;
    view.innerHTML = `
      <div class="cmp-head cmp-cells">${chars.map(headHTML).join('')}</div>
      <div class="cmp-cells">${chars.map(tagsHTML).join('')}</div>
      <div class="stats-section">
        <h2 class="section-title">基礎ステータス</h2>
        ${sliderHTML('stage', 'キャラLv.', 0, STAT_STAGES.length - 1, stage)}
        <div id="cmpStats"></div>
      </div>
      <div class="stats-section">
        <h2 class="section-title">天賦</h2>
        ${sliderHTML('level', '天賦 Lv.', 1, Math.max(...chars.flatMap(c => mainTalents(c)).map(talentMaxLevel)), level)}
        ${SHOWN_TALENTS.map(([type, name]) => `
        <details class="cmp-talent" data-type="${type}"${type !== 'normal' || openNormal ? ' open' : ''}>
          <summary>${name}</summary>
          <div class="cmp-cells" id="cmpTalent_${type}"></div>
        </details>`).join('')}
      </div>
      ${materials ? `
      <div class="stats-section">
        <h2 class="section-title">育成素材</h2>
        ${materialRows()}
      </div>` : ''}`;
    initSlider('stage', value => { stage = value; return stageText(STAT_STAGES[value]); }, showStats);
    initSlider('level', value => { level = value; return String(value); }, showTalents);
  }

  const mainTalents = c => c.talents.filter(t => SHOWN_TALENTS.some(([type]) => type === t.type) && t.multipliers.length);

  /** 下へ動かしても、どの列が誰かが分かるように、画面の上に残す */
  const headHTML = c => `
    <a href="character.html?id=${c.id}" class="cmp-char__link" data-element="${c.element}">
      <span class="pick-face">${itemImageHTML(c.image, '', '？', true)}</span>
      <span class="cmp-char__name">${c.name}</span>
    </a>`;

  const tagsHTML = c => `
    <div class="cmp-tags">
      <span><img src="images/elements/${c.element}.webp" alt="" width="15" height="15">${ELEMENT_NAMES[c.element]}・${weaponType(c.weapon).name}</span>
      <span class="char-rarity--${c.rarity}" aria-label="★${c.rarity}">${'★'.repeat(c.rarity)}</span>
      <span>${c.region || '—'}</span>
    </div>`;

  const sliderHTML = (name, label, min, max, value) => `
    <div class="talent-level-control">
      <span class="talent-level-control__label">${label}</span>
      <span class="talent-level-control__current stat-level__current" data-now="${name}"></span>
      <input type="range" class="level-slider" data-slider="${name}" min="${min}" max="${max}" value="${value}" aria-label="${label}">
    </div>`;

  /** read は値を覚えて、表示する文字を返す */
  function initSlider(name, read, show) {
    const slider = view.querySelector(`[data-slider="${name}"]`);
    const apply  = () => {
      const text = read(Number(slider.value));
      slider.style.setProperty('--pct', `${((slider.value - slider.min) / (slider.max - slider.min)) * 100}%`);
      slider.setAttribute('aria-valuetext', `Lv.${text}`);
      view.querySelector(`[data-now="${name}"]`).textContent = text;
      show();
    };
    slider.addEventListener('input', apply);
    apply();
  }

  const rowHTML = (label, cells) => `
    <div class="cmp-row">
      <div class="cmp-row__label">${label}</div>
      <div class="cmp-cells">${cells.join('')}</div>
    </div>`;

  function showStats() {
    const rows = [['hp', '基礎HP'], ['atk', '基礎攻撃力'], ['def', '基礎防御力']].map(([key, label]) => {
      const values = chars.map(c => Math.round(c.damage.base[key][stage]));
      const best   = Math.max(...values);
      const marked = chars.length > 1 && values.some(v => v !== best);
      return rowHTML(label, values.map(v => `
        <div class="cmp-cell${marked && v === best ? ' is-best' : ''}"><b>${v.toLocaleString()}</b><span class="cmp-bar"><i style="width:${(v / best) * 100}%"></i></span></div>`));
    });
    rows.push(rowHTML('突破ステータス', chars.map(c => `
      <div class="cmp-cell">${c.stats.ascensionStat}<b>${bonusText(c.damage.bonus, stage)}</b></div>`)));
    if (chars.some(c => c.stats.specialStat)) {
      rows.push(rowHTML('最初から持っているもの', chars.map(c => `
        <div class="cmp-cell">${c.stats.specialStat ? `${c.stats.specialStat}<b>${c.stats.specialValue}</b>` : '—'}</div>`)));
    }
    document.getElementById('cmpStats').innerHTML = rows.join('');
  }

  function showTalents() {
    SHOWN_TALENTS.forEach(([type]) => {
      document.getElementById(`cmpTalent_${type}`).innerHTML = chars.map(c => {
        const talent = c.talents.find(t => t.type === type);
        if (!talent) return '<div class="cmp-cell">—</div>';
        const lv = Math.min(level, talentMaxLevel(talent));
        return `
          <div class="cmp-cell">
            <div class="cmp-talent__name">${talent.name}</div>
            ${lv < level ? `<div class="item-note">上限のLv.${lv}</div>` : ''}
            <dl class="cmp-values">${talent.multipliers.map(m => `
              <div><dt>${m.label}</dt><dd>${fmtMult(m.values[Math.min(lv, m.values.length) - 1], m.usePercent !== false)}</dd></div>`).join('')}</dl>
          </div>`;
      }).join('');
    });
  }

  /** 素材の種類ごとに並べる。2人以上が使う素材には印を付ける */
  function materialRows() {
    return MATERIAL_ORDER.map(kind => {
      const lists = chars.map(c => materials.materials.filter(m => m.kind === kind && materials.characters[c.id]?.counts[m.id]));
      if (lists.every(list => !list.length)) return '';
      const all = lists.flat();
      return rowHTML(materialKind(kind), lists.map((list, i) => `
        <div class="cmp-cell">${list.map(m => `
          <a href="material.html?id=${m.id}&from=${chars[i].id}" class="cmp-material">
            ${itemImageHTML(m.tiers[0].image, '', '📦')}
            <span>${materialName(m)}</span>
            ${m.days ? `<small>${daysText(m.days)}</small>` : ''}
            ${all.filter(x => x === m).length > 1 ? '<em>同じ素材</em>' : ''}
          </a>`).join('') || '—'}</div>`));
    }).join('');
  }

  update();
});
