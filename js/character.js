/* --- 定数 --- */
const ELEMENTS = {
  pyro:    { name: '炎' },
  hydro:   { name: '水' },
  anemo:   { name: '風' },
  electro: { name: '雷' },
  dendro:  { name: '草' },
  cryo:    { name: '氷' },
  geo:     { name: '岩' },
};

/** 元素アイコン画像の <img> HTMLを返す */
function elIconHTML(element, size = 18) {
  const info = ELEMENTS[element] || { name: element };
  return `<img src="images/elements/${element}.webp"
               alt="${info.name}"
               width="${size}" height="${size}"
               style="object-fit:contain;vertical-align:middle"
               onerror="this.style.display='none'">`;
}

const TALENT_TYPES = {
  normal: '通常攻撃',
  skill:  '元素スキル',
  burst:  '元素爆発',
  sprint: '特殊ダッシュ',
  jump:   '特殊ジャンプ',
};

const WEAPONS = {
  sword:    '片手剣',
  claymore: '両手剣',
  polearm:  '長柄武器',
  bow:      '弓',
  catalyst: '法器',
};

/** 武器種アイコン（ゲーム内の画像）の <img> HTMLを返す。横に武器種名を出すので alt は空 */
const weaponIconHTML = type =>
  `<img src="images/weapontypes/${type}.webp" alt="" class="weapon-icon" onerror="this.remove()">`;

/** 任務などで解放される効果の種類（data/upgrades.json の type） */
const UPGRADE_TYPES = {
  hexerei: {
    name: '魔導',
    unlock: 'キャラLv.70以上で「魔女の課題」をクリアすると解放',
    note: '「魔導秘儀」の効果は、魔導キャラを2人以上編成すると発動します。',
  },
  oracle: {
    name: '魔女の諭示',
    unlock: 'キャラLv.70以上で専用の任務をクリアすると解放',
  },
  traveler: {
    name: '旅人の強化',
    unlock: '魔神任務「空月の歌」第8幕の終盤まで進めると解放',
  },
};

/* --- 初期化 --- */
document.addEventListener('DOMContentLoaded', init);

async function init() {
  const id = new URLSearchParams(location.search).get('id');
  const restoreScroll = rememberScroll();
  if (!id) { showError('キャラクターIDが指定されていません。'); return; }

  try {
    // 用語解説は表示に必要ないので、取得だけ始めて待たない
    const terms = Promise.all([
      fetchOptional('data/notes.json', {}),
      fetchOptional('data/glossary.json', []),
    ]);

    // data/{id}.json を直接取得（分割管理方式）
    const [char, upgrades] = await Promise.all([
      fetch(`data/${id}.json`).then(r => {
        if (!r.ok) throw new Error(`data/${id}.json の取得失敗 (HTTP ${r.status})`);
        return r.json();
      }),
      fetchOptional('data/upgrades.json', {}),
    ]);

    document.title = `${char.name} — 原神 Wiki`;
    render(char, upgrades[id]);

    fetchOptional('data/materials.json', null).then(data => {
      showMaterials(id, data);
      restoreScroll();
    });
    fetchOptional(`data/damage/${id}.json`, null).then(data => initStatLevel(char, data));
    const [notes, glossary] = await terms;
    addTooltips = view => Tooltip.annotate(document.getElementById('charContent'), view, notes[id], glossary);
    addTooltips(shownView);
  } catch (e) {
    console.error(e);
    showError('データの読み込みに失敗しました。');
  }
}

/** 文中の用語に解説を付ける（表示中のキャラデータを渡す）。用語解説が届くまでは、渡されたデータを覚えておく */
let shownView;
let addTooltips = view => { shownView = view; };

/** 解放後の効果や用語解説を取得する。失敗してもキャラの内容は表示できるので、空で続ける */
async function fetchOptional(url, fallback) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    console.warn(`[character.js] ${url} の読み込み失敗:`, e.message);
    return fallback;
  }
}

/* ============================================================
   メイン描画
   ============================================================ */
function render(char, upgrade) {
  const el = ELEMENTS[char.element] || { name: char.element };
  const container = document.getElementById('charContent');
  const isOn = Boolean(upgrade) && loadUpgradeState(upgrade.type);
  const view = isOn ? applyUpgrade(char, upgrade) : char;

  container.innerHTML = `
    <div class="char-detail-layout">
      ${buildHero(char, el)}
      <nav class="section-tabs" id="sectionTabs" aria-label="ページ内の移動"></nav>
      ${buildStats(char)}
      ${buildMaterials(char.id)}
      ${upgrade ? buildUpgradeToggle(upgrade, isOn) : ''}
      ${buildTalents(view)}
      ${buildPassives(view)}
      ${buildConstellations(view)}
      ${buildProfile(char)}
    </div>`;

  const favorite = document.getElementById('favoriteButton');
  favorite.addEventListener('click', () => favorite.setAttribute('aria-pressed', String(Favorites.toggle(char.id))));

  // スライダー初期化（DOM生成後）
  initSliders(char);
  addTooltips(view);
  if (upgrade) initUpgradeToggle(char, upgrade);
  initSectionTabs();
  // 設定を変えて「戻る」で戻ったとき
  addEventListener('pageshow', e => {
    if (e.persisted && JSON.stringify(TalentDefaults.get()) !== shownStart) showStartLevels(char);
  });
}

/* ============================================================
   ページ内の移動（スマホだけに表示）
   ============================================================ */
const SECTIONS = [
  { selector: '.stats-section',          name: 'ステータス' },
  { selector: '.materials-section',      name: '素材' },
  { selector: '.talents-section',        name: '天賦' },
  { selector: '.passives-section',       name: '固有天賦' },
  { selector: '.constellations-section', name: '命ノ星座' },
  { selector: '.profile-section',        name: '情報' },
];

function initSectionTabs() {
  const nav = document.getElementById('sectionTabs');
  // 解放後の効果を切り替えるとセクションは作り直されるので、要素は覚えずに毎回探す
  const sections = SECTIONS.filter(s => document.querySelector(s.selector));
  const tabs = sections.map(({ selector, name }) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'section-tab';
    tab.textContent = name;
    tab.addEventListener('click', () => document.querySelector(selector).scrollIntoView());
    return tab;
  });
  nav.append(...tabs);

  /** 今見ているセクションのタブに印を付ける */
  function mark() {
    if (!nav.offsetHeight) return; // PCでは表示しない
    const line  = nav.getBoundingClientRect().bottom + 40;
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    const index = atEnd ? sections.length - 1
      : Math.max(0, sections.findLastIndex(s => document.querySelector(s.selector).getBoundingClientRect().top <= line));
    tabs.forEach((tab, i) => {
      tab.classList.toggle('is-active', i === index);
      tab.setAttribute('aria-current', String(i === index));
    });
  }

  let waiting = false;
  const markSoon = () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; mark(); });
  };
  addEventListener('scroll', markSoon, { passive: true });
  addEventListener('resize', markSoon);
  mark();
}

/* ============================================================
   解放後の効果のオンオフ
   ============================================================ */

/** オンオフは種類ごとに保存し、同じ種類のほかのキャラにも使う（最初はオフ） */
const upgradeKey = type => `gw_upgrade_${type}`;

function loadUpgradeState(type) {
  try { return localStorage.getItem(upgradeKey(type)) === '1'; } catch { return false; }
}

function saveUpgradeState(type, isOn) {
  try { localStorage.setItem(upgradeKey(type), isOn ? '1' : '0'); } catch { /* 保存できなくても切り替えはできる */ }
}

/** 解放後の文章に差し替え、追加の固有天賦を足したキャラデータを返す（元のデータは変えない） */
function applyUpgrade(char, upgrade) {
  const swap = t => (upgrade.talents[t.name]
    ? { ...t, description: upgrade.talents[t.name], mark: '強化' } : t);
  return {
    ...char,
    talents: char.talents?.map(swap),
    passiveTalents: [
      ...(char.passiveTalents || []).map(swap),
      { ...upgrade.passive, mark: '追加' },
    ],
    constellations: char.constellations?.map((c, i) => (upgrade.constellations[i + 1]
      ? { ...c, effect: upgrade.constellations[i + 1], mark: '強化' } : c)),
  };
}

function buildUpgradeToggle(upgrade, isOn) {
  const { name, unlock, note } = UPGRADE_TYPES[upgrade.type];
  return `
    <div class="upgrade-toggle">
      <div class="upgrade-toggle__text">
        <div class="upgrade-toggle__name" id="upgradeName">${name}</div>
        <div class="upgrade-toggle__unlock">${unlock}</div>
        ${note ? `<div class="upgrade-toggle__note" id="upgradeNote" ${isOn ? '' : 'hidden'}>${note}</div>` : ''}
      </div>
      <button type="button" class="upgrade-switch" id="upgradeSwitch"
        role="switch" aria-checked="${isOn}" aria-labelledby="upgradeName"></button>
    </div>`;
}

function initUpgradeToggle(char, upgrade) {
  const button = document.getElementById('upgradeSwitch');
  button.addEventListener('click', () => {
    const isOn = button.getAttribute('aria-checked') !== 'true';
    button.setAttribute('aria-checked', String(isOn));
    document.getElementById('upgradeNote')?.toggleAttribute('hidden', !isOn);
    saveUpgradeState(upgrade.type, isOn);

    // 選択中の天賦レベルを残したまま、文章が変わる3つのセクションだけ描き直す
    const levels = [...document.querySelectorAll('.talents-section .level-slider')].map(s => [s.id, s.value]);
    const view = isOn ? applyUpgrade(char, upgrade) : char;
    document.querySelector('.talents-section').outerHTML        = buildTalents(view);
    document.querySelector('.passives-section').outerHTML       = buildPassives(view);
    document.querySelector('.constellations-section').outerHTML = buildConstellations(view);
    initSliders(char);
    addTooltips(view);
    levels.forEach(([id, value]) => {
      const slider = document.getElementById(id);
      slider.value = value;
      slider.dispatchEvent(new Event('input'));
    });
  });
}

/** 解放で追加・変更された項目に付ける印 */
const markHTML = item => (item.mark ? `<span class="upgrade-mark">${item.mark}</span>` : '');

/* ============================================================
   1. ヒーローカード
   ============================================================ */
function buildHero(char, el) {
  const stars = '★'.repeat(char.rarity);
  const rarityClass = `char-rarity--${char.rarity}`;
  const imageHTML = char.image
    ? `<img src="${char.image}" alt="${char.name}" fetchpriority="high"
         onerror="this.parentElement.innerHTML='<div class=\\'char-portrait__placeholder\\'>' + elIconHTML(\'${char.element}\', 80) + '</div>'">`
    : `<div class="char-portrait__placeholder">${elIconHTML(char.element, 80)}</div>`;

  return `
    <div class="char-hero-card" data-element="${char.element}">
      <div class="char-hero-card__banner" style="background:var(--c-${char.element}, var(--gold))"></div>
      <div class="char-hero-card__inner">

        <div class="char-portrait">
          <div class="char-portrait__image-wrap">${imageHTML}</div>
          <div class="char-rarity ${rarityClass}">${stars}</div>
        </div>

        <div class="char-info">
          <div class="char-info__name-en">${char.nameEn || char.id.toUpperCase()}</div>
          <h1 class="char-info__name-ja">${char.name}</h1>
          <div class="char-info__tags">
            <span class="badge badge--element" data-element="${char.element}"
              style="--el-color:var(--c-${char.element})">
              ${elIconHTML(char.element, 16)} ${el.name}
            </span>
            <span class="badge badge--weapon">${weaponIconHTML(char.weapon)} ${WEAPONS[char.weapon] || char.weapon}</span>
            ${char.region ? `<span class="badge badge--region">🗺️ ${char.region}</span>` : ''}
          </div>
          ${char.description ? `<p class="char-info__description">${char.description}</p>` : ''}
        </div>

        <div class="hero-actions">
          <a href="damage.html?id=${char.id}" class="back-btn dmg-link">ダメージを計算する</a>
          <button type="button" class="back-btn favorite-btn" id="favoriteButton" aria-pressed="${Favorites.has(char.id)}">${Favorites.icon}お気に入り</button>
          <a href="compare.html?ids=${char.id}" class="back-btn">比べる</a>
        </div>

      </div>
    </div>`;
}

/* ============================================================
   2. ステータス
   ============================================================ */
function buildStats(char) {
  const s = char.stats;
  if (!s) return '';

  return `
    <div class="stats-section">
      <h2 class="section-title">基礎ステータス</h2>
      <div class="talent-level-control" id="statLevel">
        <span class="talent-level-control__label">キャラLv.</span>
        <span class="talent-level-control__current stat-level__current">90</span>
        <input type="range" min="0" max="${STAT_STAGES.length - 1}" value="${STAT_STAGES.indexOf('90')}" disabled
          class="level-slider" aria-label="キャラレベル" />
      </div>
      <div class="stats-grid">
        <div class="stat-cell">
          <div class="stat-cell__label">基礎HP</div>
          <div class="stat-cell__value" data-stat="hp">${fmt(s.baseHP)}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-cell__label">基礎攻撃力</div>
          <div class="stat-cell__value" data-stat="atk">${fmt(s.baseATK)}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-cell__label">基礎防御力</div>
          <div class="stat-cell__value" data-stat="def">${fmt(s.baseDEF)}</div>
        </div>
        ${s.ascensionStat ? `
        <div class="stat-cell">
          <div class="stat-cell__label">突破ステータス</div>
          <div class="stat-cell__value stat-cell__value--text">${s.ascensionStat}</div>
          <div class="stat-cell__unit" data-stat="bonus">${s.ascensionValue || ''}</div>
        </div>` : ''}
        ${s.specialStat ? `
        <div class="stat-cell stat-cell--special">
          <div class="stat-cell__label">基礎${s.specialStat}</div>
          <div class="stat-cell__value">${s.specialValue || '—'}</div>
        </div>` : ''}
      </div>
    </div>`;
}

/** レベルを選べるようにする。data はダメージ計算と共通のデータで、値は STAT_STAGES の順。読めなければ Lv.90 のまま見せる */
function initStatLevel(char, data) {
  const control = document.getElementById('statLevel');
  if (!control) return;
  if (data?.base?.hp.length !== STAT_STAGES.length) { control.remove(); return; }

  const { base, bonus } = data;
  const slider = control.querySelector('input');
  const show = (stat, text) => {
    const cell = document.querySelector(`.stats-section [data-stat="${stat}"]`);
    if (cell) cell.textContent = text;
  };
  const update = () => {
    const i    = Number(slider.value);
    const text = stageText(STAT_STAGES[i]);
    slider.style.setProperty('--pct', `${(i / (STAT_STAGES.length - 1)) * 100}%`);
    slider.setAttribute('aria-valuetext', `Lv.${text}`);
    control.querySelector('.stat-level__current').textContent = text;
    ['hp', 'atk', 'def'].forEach(stat => show(stat, fmt(Math.round(base[stat][i]))));
    show('bonus', bonusText(bonus, i));
  };
  slider.addEventListener('input', update);
  slider.disabled = false;
  update();
}

/* ============================================================
   2.5 育成素材（data/materials.json が届いてから中身を入れる）
   ============================================================ */
/** 先に枠だけを出しておき、中身が入ったときに下の文章が動かないようにする */
function buildMaterials(id) {
  return `
    <div class="materials-section">
      <h2 class="section-title">育成素材</h2>
      <p class="material-note">Lv.90、天賦3つをLv.10まで上げるときの合計</p>
      <div class="material-grid">
        ${'<div class="material-card"></div>'.repeat(8)}
        <div class="material-card material-card--wide"></div>
      </div>
      <a href="plan.html?add=${id}" class="back-btn plan-link">育成計画に入れて、足りない数を見る</a>
    </div>`;
}

function showMaterials(id, data) {
  const counts = data?.characters[id]?.counts;
  if (!counts) {
    document.querySelector('.material-note').remove();
    document.querySelector('.material-grid').outerHTML = '<p class="item-note">育成素材を読み込めませんでした。</p>';
    return;
  }

  const { crown, exp, mora } = data.shared;
  const total = mora.level + mora.ascension + mora.talents;
  document.querySelector('.material-grid').innerHTML = [
    ...materialCards(data, counts, id),
    materialCard({ kind: '天賦素材', name: crown.name, items: [crown] }),
    materialCard({ kind: '経験値本', name: exp.name, items: [exp] }),
    materialCard({
      kind:  `レベル ${mora.level.toLocaleString()}　突破 ${mora.ascension.toLocaleString()}　天賦 ${mora.talents.toLocaleString()}`,
      name:  mora.name,
      items: [{ ...mora, count: total }],
      wide:  true,
    }),
  ].join('');
}

/* ============================================================
   3. 天賦セクション
   ============================================================ */
function buildTalents(char) {
  if (!char.talents?.length) return '';
  return `
    <div class="talents-section">
      <h2 class="section-title">天賦</h2>
      <p class="talent-start"><a href="settings.html#talents">最初に表示するレベルを変える</a></p>
      ${char.talents.map(t => buildTalentCard(t)).join('')}
    </div>`;
}

function buildTalentCard(talent) {
  const typeLabel = TALENT_TYPES[talent.type] || talent.type;
  const hasMultipliers = talent.multipliers?.length > 0;
  const max = hasMultipliers ? talentMaxLevel(talent) : 0;

  return `
    <div class="talent-card">
      <div class="talent-card__header">
        <span class="talent-type-badge talent-type-badge--${talent.type}">${typeLabel}</span>
        <span class="talent-card__name">${talent.name}</span>
        ${markHTML(talent)}
      </div>
      <div class="talent-card__body">
        <p class="talent-card__description">${talent.description || ''}</p>
        ${hasMultipliers ? `
          ${max > 1 ? `
          <!-- スライダー -->
          <div class="talent-level-control">
            <span class="talent-level-control__label">天賦 Lv.</span>
            <span class="talent-level-control__current" id="lv_${talent.id}">1</span>
            <input type="range" min="1" max="${max}" value="1"
              class="level-slider"
              id="slider_${talent.id}"
              data-talent-id="${talent.id}"
              style="--pct:0%"
              aria-label="天賦レベル" />
          </div>` : ''}
          <!-- 倍率テーブル（到達できるレベルの全列） -->
          ${buildMultiplierTable(talent)}
        ` : ''}
      </div>
    </div>`;
}

/* ============================================================
   4. 倍率テーブル（Lv.1〜上限 全列横並び）
   ============================================================ */
function buildMultiplierTable(talent) {
  const max    = talentMaxLevel(talent);
  const LEVELS = Array.from({length: max}, (_, i) => i + 1);

  // ヘッダー行
  const headerCells = LEVELS.map(lv =>
    `<th data-lv="${lv}" class="${lv === 1 ? 'is-active-level' : ''}" id="th_${talent.id}_${lv}">${max > 1 ? `Lv.${lv}` : '数値'}</th>`
  ).join('');

  // データ行（倍率ごと）
  // m.usePercent が未設定の場合は true として扱う
  const rows = talent.multipliers.map(m => {
    const usePercent = m.usePercent !== false;
    const cells = LEVELS.map(lv => {
      const idx = Math.min(lv - 1, m.values.length - 1);
      const val = m.values[idx] ?? null;  // null → "—" で表示
      return `<td data-lv="${lv}" class="${lv === 1 ? 'is-active-level' : ''}${String(val).length > 9 ? ' is-long' : ''}" id="td_${talent.id}_${sanitize(m.label)}_${lv}">${fmtMult(val, usePercent)}</td>`;
    }).join('');
    return `<tr><td>${m.label}</td>${cells}</tr>`;
  }).join('');

  return `
    <div class="multiplier-table-wrap">
      <table class="multiplier-table">
        <thead>
          <tr>
            <th>攻撃項目</th>
            ${headerCells}
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

/* ============================================================
   5. スライダー初期化（DOM生成後に実行）
   ============================================================ */
function initSliders(char) {
  char.talents?.forEach(talent => {
    if (!talent.multipliers?.length) return;

    const slider  = document.getElementById(`slider_${talent.id}`);
    const display = document.getElementById(`lv_${talent.id}`);
    if (!slider) return;

    slider.addEventListener('input', () => {
      const lv = parseInt(slider.value, 10);

      // レベル数値更新
      if (display) display.textContent = lv;

      // スライダーの塗り（CSSカスタムプロパティ）
      slider.style.setProperty('--pct', `${((lv - 1) / (slider.max - 1)) * 100}%`);

      // テーブルのハイライト列を切り替える
      const tableWrap = slider.closest('.talent-card__body').querySelector('.multiplier-table-wrap');
      if (!tableWrap) return;

      // 全セルのハイライトをいったん除去
      tableWrap.querySelectorAll('.is-active-level').forEach(el => el.classList.remove('is-active-level'));

      // 選択中レベルの th / td にクラスを付与
      tableWrap.querySelectorAll(`th[data-lv="${lv}"], td[data-lv="${lv}"]`).forEach(el => {
        el.classList.add('is-active-level');
      });
      scrollToLevel(tableWrap, lv);
    });
  });
  showStartLevels(char);
}

/** 設定ページで決めたレベルに合わせる（上限が低い天賦は、その上限まで） */
let shownStart;
function showStartLevels(char) {
  const start = TalentDefaults.get();
  shownStart = JSON.stringify(start);
  char.talents?.forEach(({ id, type }) => {
    const slider = document.getElementById(`slider_${id}`);
    if (!slider || !start[type]) return;
    slider.value = Math.min(start[type], slider.max);
    slider.dispatchEvent(new Event('input'));
  });
}

/** 選んだレベルの列が、固定された項目名の右側の中央に来るように表を横へ動かす */
function scrollToLevel(wrap, lv) {
  const label = wrap.querySelector('th').getBoundingClientRect();
  const cell  = wrap.querySelector(`th[data-lv="${lv}"]`).getBoundingClientRect();
  const view  = wrap.getBoundingClientRect();
  const left  = view.left + label.width;
  wrap.scrollLeft += (cell.left + cell.right) / 2 - (left + view.right) / 2;
}

/* ============================================================
   6. 固有天賦
   ============================================================ */
function buildPassives(char) {
  if (!char.passiveTalents?.length) return '';
  return `
    <div class="passives-section">
      <h2 class="section-title">固有天賦</h2>
      <div class="passives-grid">
        ${char.passiveTalents.map(p => `
          <div class="passive-card">
            <div class="passive-card__name">${p.name}${markHTML(p)}</div>
            <div class="passive-card__desc">${p.description}</div>
          </div>`).join('')}
      </div>
    </div>`;
}

/* ============================================================
   7. 命ノ星座
   ============================================================ */
function buildConstellations(char) {
  if (!char.constellations?.length) return '';
  return `
    <div class="constellations-section">
      <h2 class="section-title">命ノ星座</h2>
      <div class="constellation-list">
        ${char.constellations.map((c, i) => `
          <div class="constellation-card">
            <div class="constellation-card__num">C${i + 1}</div>
            <div class="constellation-card__content">
              <div class="constellation-card__name">${c.name}${markHTML(c)}</div>
              <div class="constellation-card__effect">${c.effect}</div>
            </div>
          </div>`).join('')}
      </div>
    </div>`;
}

/* ============================================================
   8. プロフィール
   ============================================================ */
function buildProfile({ profile }) {
  if (!profile) return '';
  const { dish } = profile;
  const row = (label, value) => (value ? `<div><dt>${label}</dt><dd>${value}</dd></div>` : '');
  return `
    <div class="stats-section profile-section">
      <h2 class="section-title">プロフィール</h2>
      <dl class="material-info profile-info">
        ${row('称号', profile.title)}
        ${row('誕生日', profile.birthday)}
        ${row('所属', profile.affiliation)}
        ${row('命ノ星座', profile.constellation)}
        ${row('声優', profile.voice)}
        ${row('実装', `Ver.${profile.version}`)}
      </dl>
      ${dish ? `
      <div class="passive-card item-piece profile-dish">
        ${dish.image ? `<div class="item-piece__image"><img src="${dish.image}" alt="" loading="lazy" width="72" height="72"></div>` : ''}
        <div>
          <div class="item-piece__slot">オリジナル料理<span class="char-rarity--${dish.rarity}" aria-label="★${dish.rarity}"> ${'★'.repeat(dish.rarity)}</span></div>
          <div class="passive-card__name">${dish.name}</div>
          <div class="passive-card__desc">${dish.effect}</div>
          <div class="item-note">「${dish.base.replace(/^「(.*)」$/, '$1')}」を作ると、ときどきできます。</div>
        </div>
      </div>` : ''}
    </div>`;
}

/* ============================================================
   ユーティリティ
   ============================================================ */

/** 数値を 3桁カンマ区切りにフォーマット */
function fmt(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString('ja-JP');
}

/** 文字列を HTML id に使える形式にサニタイズ */
function sanitize(s) {
  return s.replace(/[^\w]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

function showError(msg) {
  document.getElementById('charContent').innerHTML = `
    <div class="error-state">
      <h2>⚠️ キャラクターが見つかりません</h2>
      <p>${msg}</p>
      <div style="margin-top:20px">
        <a href="index.html" class="back-btn">← 一覧に戻る</a>
      </div>
    </div>`;
}
