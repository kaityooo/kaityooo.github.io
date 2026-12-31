/**
 * damage.js — ダメージ計算ページ
 * ============================================================
 * 能力値は、レベルと装備から自動で計算するか（js/damage-panel.js）、ゲームのキャラ画面の数値を入力してもらい、
 * 攻撃1ヒットごとのダメージを出す。
 * 仲間のバフは js/damage-team.js、自分で足すバフとデバフは js/damage-buffs.js。
 * 倍率と、固有天賦・命ノ星座の効果は data/damage/{id}.json、敵の耐性は data/enemies.json、武器と聖遺物の効果は data/gear.json
 * （すべて tools/update-damage.js で生成）。
 * 入力した内容は、キャラごとにブラウザへ保存する。
 * ============================================================
 */
const ELEMENT_NAMES = { pyro: '炎', hydro: '水', anemo: '風', electro: '雷', dendro: '草', cryo: '氷', geo: '岩', physical: '物理' };
const ELEMENT_ORDER = Object.keys(ELEMENT_NAMES);
const CONVERTIBLE   = ['pyro', 'hydro', 'electro', 'cryo'];
const TYPE_NAMES    = { normal: '通常攻撃', skill: '元素スキル', sprint: '特殊ダッシュ', jump: '特殊ジャンプ', burst: '元素爆発' };

const STAT_FIELDS = [
  { key: 'level',      label: 'キャラLv.', max: 100, min: 1 },
  { key: 'hp',         label: 'HP上限' },
  { key: 'atk',        label: '攻撃力' },
  { key: 'def',        label: '防御力' },
  { key: 'em',         label: '元素熟知' },
  { key: 'critRate',   label: '会心率', percent: true },
  { key: 'critDamage', label: '会心ダメージ', percent: true },
  { key: 'er',         label: '元素チャージ効率', percent: true }, // 参照する装備を選んだときだけ出す
  { key: 'bonus',      percent: true }, // 名前はキャラの元素で変わる
  { key: 'convertedBonus', percent: true },
  { key: 'physicalBonus',  label: '物理ダメージ', percent: true },
];
const EXTRA_NAME    = '固有天賦と命ノ星座の攻撃'; // 固有天賦や命ノ星座で増える攻撃（src がある）をまとめる欄
const GEAR_NAME     = '武器と聖遺物の攻撃'; // 武器や聖遺物が自分で出す攻撃（type が gear）
const GIFT_NAME     = '仲間の効果で出る攻撃'; // giver がある
const groupOf       = hit => (hit.type === 'gear' ? GEAR_NAME : hit.giver ? GIFT_NAME : hit.src === TYPE_NAMES.burst ? hit.src : hit.src ? EXTRA_NAME : TYPE_NAMES[hit.type]);
const GROUP_NAMES   = [...Object.values(TYPE_NAMES), EXTRA_NAME, GIFT_NAME, GEAR_NAME];
const CATEGORY_OF   = { normal: 'na', skill: 'sk', burst: 'bu' }; // ダメージバフの種類。違う攻撃は、データの cat で決まる
const UPGRADE_NAMES = { hexerei: '魔導', oracle: '魔女の諭示', traveler: '旅人の強化' }; // 任務で解放される効果（キャラ詳細ページと同じ）

const $ = id => document.getElementById(id);
const elementIcon = element => (element === 'physical' ? ''
  : `<img src="images/elements/${element}.webp" alt="${ELEMENT_NAMES[element]}" class="dmg-element">`);

let characters, enemies, weapons, sets, stages;
let current; // { char, data, input, effects … } 表示中のキャラと入力内容、選んだ装備の効果

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const [list, foes, gear] = await Promise.all(['characters', 'enemies', 'gear'].map(name => fetchJSON(`data/${name}.json`)));
    const known = new Set(list.characters.map(c => c.id));
    // 手書きのキャラ（夜蘭など）は一覧用の要約に無いので、1人ずつ取得する
    const ids  = (await fetchJSON('data/index.json')).characters;
    const rest = await Promise.all(ids.filter(id => !known.has(id)).map(id => fetchJSON(`data/${id}.json`)));
    characters = [...list.characters, ...rest];
    enemies    = foes.enemies;
    ({ weapons, sets, stages } = gear);
    ArtifactUI.init({ sets, names: Object.fromEntries(characters.map(c => [c.id, c.name])) });
  } catch (e) {
    console.error('[damage.js]', e);
    showItemError($('dmgContent'), 'データを読み込めませんでした');
    return;
  }
  const wanted = new URLSearchParams(location.search).get('id') || load('gw_damage_last');
  DamageBuffs.migrate();
  migrateMates();
  buildPage();
  await selectCharacter(characters.some(c => c.id === wanted) ? wanted : characters[0].id);
  restoreScroll();
});

// 設定や聖遺物のページで変えてから「戻る」で戻ったとき、前の内容で上書きしないように読み直す
addEventListener('pageshow', e => { if (e.persisted && current) selectCharacter(current.char.id); });

/* ── 保存 ── */
function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できなくても計算はできる */ }
}

/* ── 画面の枠 ── */
function options(groups) {
  return groups.map(({ label, items }) => `<optgroup label="${label}">
    ${items.map(([value, name]) => `<option value="${value}">${name}</option>`).join('')}</optgroup>`).join('');
}

function fieldHTML({ key, label, percent, min = 0, max }) {
  return `
    <label class="dmg-field">
      <span class="dmg-field__label">${label}</span>
      <span class="dmg-field__box">
        <input type="number" inputmode="decimal" step="any" min="${min}" ${max ? `max="${max}"` : ''} data-key="${key}" class="dmg-input">
        ${percent ? '<span class="dmg-field__unit">%</span>' : ''}
      </span>
    </label>`;
}

const selectHTML = (key, label, inner, size = 'dmg-field--wide') => `
  <label class="dmg-field ${size}">
    <span class="dmg-field__label">${label}</span>
    <select class="dmg-input dmg-select" data-key="${key}">${inner}</select>
  </label>`;

/** つまみで選ぶ欄。横に今の値を出す（paintRange） */
const rangeHTML = (key, label, min, max) => `
  <label class="dmg-field dmg-field--wide dmg-range">
    <span class="dmg-range__head"><span class="dmg-field__label">${label}</span><output></output></span>
    <input type="range" data-key="${key}" min="${min}" max="${max}" step="1">
  </label>`;
function paintRange(el) {
  el.style.setProperty('--fill', `${(el.value - el.min) / (el.max - el.min) * 100}%`);
  el.closest('.dmg-range').querySelector('output').textContent = el.dataset.key === 'constellation' && el.value === '0' ? '無凸' : el.value;
}

/** 分けて出す画面。名前とメニューは js/calc-header.js */
const PAGES     = CALC_PAGES.map(([id]) => id);
const OLD_PAGES = { gear: 'chara', team: 'party', result: 'damage' }; // 前に使っていた名前

const START_HINT = '<span data-start></span>'; // 効果が最初にオンかオフか。renderEffects で入れる

function buildPage() {
  const byGroup = ['ボス', '精鋭', '普通の敵'].map(group => ({
    label: group, items: enemies.filter(e => e.group === group).map(e => [e.name, e.name]),
  }));

  $('dmgContent').innerHTML = `
    <h2 class="calc-title" id="dmgTitle"></h2>
    <div class="face-bar" id="dmgFaces" role="group" aria-label="キャラを切り替える"></div>
    <p class="relic-form__error" id="dmgError" role="alert"></p>
    <div class="dmg-layout" id="dmgInput">
      <div class="dmg-inputs">
      <div class="dmg-page" data-name="teams"><section class="dmg-panel" id="dmgTeams"></section></div>
      <div class="dmg-page" data-name="party">
        <section class="dmg-panel">
          <div id="dmgParty"></div>
          <p class="dmg-hint team-open" id="dmgTeamName" hidden></p>
          <div id="dmgPartyList"></div>
        </section>
      </div>
      <div class="dmg-page" data-name="chara">
        <section class="dmg-panel">
          <div class="calc-card" id="dmgChara"></div>
          <div id="dmgLevels"></div>
          <div class="dmg-fields" id="dmgUpgrade"></div>
          <h3 class="dmg-effects__title">能力値の決め方</h3>
          <div class="dmg-modes" role="group" aria-label="能力値の決め方">
            <button type="button" class="dmg-mode" data-mode="auto">自動で計算</button>
            <button type="button" class="dmg-mode" data-mode="manual">能力値を入力</button>
          </div>
          <div id="dmgManual">
            <p class="dmg-hint">ゲームのキャラ画面の「詳細情報」に出ている数値を入力してください。武器の攻撃力や、いつも効いている「攻撃力+20%」などは、この数値に含まれています。武器を選んでも、ここの数値は変わりません。胡桃の元素スキルのように、発動中に能力値が上がる効果は、「スキル」で足すので、発動していないときの数値を入れてください。</p>
            <div class="dmg-fields" id="dmgStats"></div>
          </div>
          <div class="relic-actions">
            <button type="button" class="relic-btn" data-action="import">UIDから読み込む</button>
            <button type="button" class="relic-btn" id="dmgReset">このキャラの入力を最初に戻す</button>
          </div>
        </section>
      </div>
      <div class="dmg-page" data-name="weapon">
        <section class="dmg-panel">
          <div id="dmgWeapon"></div>
          <div id="dmgWeaponList"></div>
        </section>
      </div>
      <div class="dmg-page" data-name="relic"><section class="dmg-panel" id="dmgRelic"></section></div>
      <div class="dmg-page" data-name="skill">
        <section class="dmg-panel">
          <h3 class="section-title">本人の効果</h3>
          <p class="dmg-hint">${START_HINT}ここで変えた条件は、チームのほかのキャラのダメージにも反映します。</p>
          <div class="dmg-effect-lists" id="dmgEffects"></div>
        </section>
        <section class="dmg-panel">
          <h3 class="section-title">チームからもらう効果</h3>
          <div id="dmgTeam"></div>
        </section>
        <section class="dmg-panel">
          <h3 class="section-title">バフとデバフを自分で足す</h3>
          <p class="dmg-hint">上の一覧に無い効果を足せます。料理や、イベントの効果などに使ってください。能力値に入っている分や、上で選んだ効果は、二重になるので足さないでください。</p>
          <ul class="buff-rows" id="dmgBuffRows"></ul>
          <div class="relic-actions">
            <button type="button" class="relic-btn" data-action="buff">バフを足す</button>
            <button type="button" class="relic-btn" data-action="debuff">デバフを足す</button>
          </div>
        </section>
      </div>
      <div class="dmg-page" data-name="stats">
        <section class="dmg-panel">
          <p class="dmg-hint">「画面」は、ゲームのキャラ画面に出る数値です。「バフ込み」は、戦闘中の効果とチームの効果を足した数値です。</p>
          <table class="dmg-table dmg-sheet">${SHEET_HEAD}<tbody id="dmgSheet"></tbody></table>
        </section>
        <div id="dmgTeamStats"></div>
      </div>
      <div class="dmg-page" data-name="enemy">
        <section class="dmg-panel">
          <div class="dmg-fields">
            ${selectHTML('enemy', '敵の種類', `<option value="">一般的な敵（耐性10%）</option>${options(byGroup)}<option value="custom">耐性を自分で入力</option>`)}
            ${fieldHTML({ key: 'enemyLevel', label: '敵のLv.', min: 1, max: 200 })}
            <div id="dmgResistance">${fieldHTML({ key: 'resistance', label: '敵の耐性', percent: true, min: -500 })}</div>
          </div>
          <p class="dmg-hint" id="dmgResText"></p>
        </section>
      </div>
      <div class="dmg-page" data-name="optimize">
        <section class="dmg-panel">
          <div class="dmg-modes" role="group" aria-label="最適化の種類">
            <button type="button" class="dmg-mode" data-optimize="simple">聖遺物を探す</button>
            <button type="button" class="dmg-mode" data-optimize="rotation">ローテーション</button>
          </div>
          <div id="dmgOptimize"></div>
        </section>
      </div>
      <div class="dmg-page" data-name="compare"><section class="dmg-panel" id="dmgCompare"></section></div>
      </div>
      <div class="dmg-results">
        <section class="dmg-panel">
          <h3 class="section-title">元素反応</h3>
          <div class="dmg-fields" id="dmgReaction"></div>
        </section>
        <div class="dmg-results" id="dmgResult"></div>
        <button type="button" class="relic-btn" data-optimize="rotation">ローテーションの合計を出す</button>
      </div>
    </div>
    <nav class="calc-next" id="dmgNext" aria-label="前と次の画面"></nav>
    ${DamageBar.html()}`;

  $('dmgInput').addEventListener('input', onInput);
  // つまみの中には、動かし終わってから計算するものがある（onInput）
  $('dmgInput').addEventListener('change', e => { if (e.target.type === 'range' && STRUCTURAL.includes(e.target.dataset.key)) onInput(e); });
  $('dmgContent').addEventListener('toggle', e => {
    if (current && e.target.dataset.fold) current.folds[e.target.open ? 'add' : 'delete'](e.target.dataset.fold);
  }, true);
  $('dmgContent').addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!current || !button) return;
    const { mode, source, equip, action, buffDelete, face, page, optimize } = button.dataset;
    if (face) viewMember(face);
    if (page) openPage(page, true);
    if (optimize) showOptimize(optimize);
    if (mode) change({ statMode: mode });
    if (source) change({ artSource: source });
    if (equip) {
      const { equip: worn } = current.input;
      ArtifactUI.openPicker({ slot: equip, current: worn[equip], pick: a => change({ equip: { ...worn, [equip]: a?.id } }) });
    }
    if (action === 'noWeapon') change({ weapon: '' });
    if (action === 'import') ArtifactUI.openImport({ onDone: () => selectCharacter(current.char.id) });
    if (action === 'fit') StandardArtifacts.runFit();
    if (action === 'buff' || action === 'debuff') DamageBuffs.add(action);
    if (buffDelete) DamageBuffs.remove(Number(buffDelete));
    if (buffDelete || action === 'buff' || action === 'debuff') {
      saveInput();
      updateGear(); // 仲間の能力値も変わる
      renderResults();
    }
  });
  $('dmgReset').addEventListener('click', () => {
    save(`gw_damage_${current.char.id}`, null);
    selectCharacter(current.char.id);
  });
  DamageBar.init();
  initParty();
  initPages();
}

/** 入力内容を変えて、画面全体を作り直す */
function change(values) {
  Object.assign(current.input, values);
  saveInput();
  renderInputs();
  renderResults();
}

/* ── 画面の切り替え ── */
const scrolls = {}; // 画面ごとの、離れたときの位置
let shownPage = '';
const pageLinks = () => [...document.querySelectorAll('.calc-menu a[href^="damage.html#"]')];

// ページが読み込み直されても（iPhone では、ほかのアプリに切り替えたあとなどに起きる）、同じ位置から続けられるようにする
const SCROLL_KEY = 'gw_damage_scroll';
addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden') return;
  try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify([shownPage, scrollY])); } catch { /* 位置が戻らないだけ */ }
});
function restoreScroll() {
  if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') return;
  try {
    const [name, top] = JSON.parse(sessionStorage.getItem(SCROLL_KEY)) || [];
    if (name === shownPage) scrollTo({ top, behavior: 'instant' });
  } catch { /* 一番上から見せる */ }
}

/**
 * 画面を切り替える
 * @param {string}  name
 * @param {boolean} [isNew] - メニューなどから開いたか。一番上から見せて、ブラウザの「戻る」で前の画面に戻れるようにする
 */
function openPage(name, isNew = false) {
  const known = OLD_PAGES[name] || name;
  const next  = PAGES.includes(known) ? known : 'chara';
  const at    = PAGES.indexOf(next);
  if (shownPage) scrolls[shownPage] = scrollY;
  const isMoved = next !== shownPage;
  $('dmgContent').dataset.page = shownPage = next;
  $('dmgTitle').textContent = CALC_PAGES[at][1];
  pageLinks().forEach(link => {
    const active = link.hash === `#${next}`;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  $('dmgNext').innerHTML = [CALC_PAGES[at - 1], CALC_PAGES[at + 1]].map((p, i) => (p
    ? `<button type="button" class="relic-btn" data-page="${p[0]}">${i ? `${p[1]} ›` : `‹ ${p[1]}`}</button>` : '<span></span>')).join('');
  history[isNew && isMoved ? 'pushState' : 'replaceState'](null, '', `${current ? `?id=${current.char.id}` : location.search}#${next}`);
  refreshPage();
  scrollTo({ top: (!isNew && scrolls[next]) || 0, behavior: 'instant' });
}

/** 開くたびに作り直す画面 */
function refreshPage() {
  DamageOptimize.stop(); // 「最適化」から離れたら、聖遺物を探すのをやめる
  if (!current) return;
  if (shownPage === 'teams') SavedTeams.show();
  if (shownPage === 'compare') SavedTeams.showCompare();
  if (shownPage === 'optimize') renderOptimize();
}

/** 「最適化」の画面。wanted は、最初に選んでおく攻撃 */
let optimizeMode = 'simple';
function renderOptimize(wanted) {
  document.querySelectorAll('.dmg-mode[data-optimize]').forEach(b => {
    b.classList.toggle('is-active', b.dataset.optimize === optimizeMode);
    b.setAttribute('aria-pressed', String(b.dataset.optimize === optimizeMode));
  });
  DamageOptimize.stop();
  if (optimizeMode === 'simple') DamageOptimize.show(emptyBox('dmgOptimize'), wanted);
  else DamageRotation.show(emptyBox('dmgOptimize'));
}
function showOptimize(mode, wanted) {
  optimizeMode = mode;
  if (shownPage !== 'optimize') openPage('optimize', true);
  renderOptimize(wanted);
}

/** 画面の中身を空にして、新しい入れ物を1つ入れる。前の中身に付けた動きも消える */
function emptyBox(id, className = '') {
  const box = document.createElement('div');
  box.className = className;
  $(id).replaceChildren(box);
  return box;
}

function initPages() {
  pageLinks().forEach(link => link.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // 新しいタブで開くとき
    e.preventDefault();
    openPage(link.hash.slice(1), true);
  }));
  addEventListener('hashchange', () => openPage(location.hash.slice(1)));
  openPage(location.hash.slice(1));
}

/* ── キャラの切り替え ── */
const loadedData = new Map();
/** キャラのデータと、ダメージ計算用のデータ */
function characterData(id) {
  if (!loadedData.has(id)) {
    const wait = Promise.all([fetchJSON(`data/${id}.json`), fetchJSON(`data/damage/${id}.json`)]).then(([char, data]) => {
      char.moonsign = Boolean(data.moonsign);
      return [char, data];
    });
    wait.catch(() => loadedData.delete(id)); // 読み込めなかったときは、次にもう一度試す
    loadedData.set(id, wait);
  }
  return loadedData.get(id);
}

/** キャラと入力内容を読み込んで、計算できる形にする。read は loadMate と同じ */
async function openCharacter(id, read = load) {
  const saved = read(`gw_damage_${id}`);
  const [[char, data], mates] = await Promise.all([characterData(id), loadMates(saved?.team || [], id, read)]);
  const has = element => data.hits.some(h => h.element === element);
  const page = {
    char, data, mates,
    folds: new Set(), // 開いている折りたたみの名前。欄を作り直しても、開いたままにする
    hasPhysical:  has('physical') || has('infusable'),
    hasInfusable: has('infusable'),
    hasConverted: has('converted'),
    usesStat: stat => activeHits(page).some(h => h.terms.some(([name]) => name === stat)),
    input: { ...buildOf(char, data, saved), ...read('gw_damage_enemy') },
  };
  page.buffs = DamageBuffs.rowsOf(page, read);
  return page;
}

let request = 0;
async function selectCharacter(id) {
  const mine = ++request;
  viewing = id;
  try {
    const page = await openCharacter(id);
    if (mine !== request) return; // 読み込み中に別のキャラを選んだとき
    current = page;
  } catch (e) {
    if (mine !== request) return;
    console.error('[damage.js]', e);
    if (current) { // 前のキャラのまま使えるようにする
      viewing = current.char.id;
      syncSlots();
      $('dmgError').textContent = `${characters.find(c => c.id === id).name}のデータを読み込めませんでした。電波の状態を確かめて、もう一度選んでください。`;
      renderParty();
      return;
    }
    $('dmgBar').hidden = true;
    $('dmgContent').classList.add('is-error');
    showItemError($('dmgResult'), 'キャラのデータを読み込めませんでした');
    return;
  }
  save('gw_damage_last', id);
  history.replaceState(null, '', `?id=${id}${location.hash}`);
  showMissing();
  $('dmgContent').classList.remove('is-error');
  $('dmgBar').hidden = false;
  document.title = `${current.char.name} — 原神 ダメージ計算`;
  SavedTeams.showName();
  renderInputs();
  renderResults();
  refreshPage();
}

/** Lv.90、武器と聖遺物なしの能力値 */
function defaults({ stats, element }) {
  const { enemyLevel, resistance, ...starts } = Defaults.get();
  const input = {
    level: 90, hp: stats.baseHP, atk: stats.baseATK, def: stats.baseDEF, em: 0, critRate: 5, critDamage: 50, er: 100,
    bonus: 0, convertedBonus: 0, physicalBonus: 0,
    weapon: '', set1: '', set2: '', upgraded: false, effects: {}, team: [], polestar: '',
    statMode: 'auto', artSource: 'standard', equip: {}, ...starts, pieces: true, ...Object.fromEntries(DamagePanel.SUBS.map(({ key }) => [key, 0])),
    reaction: '', infused: false, converted: 'pyro', buffs: [], ...Defaults.enemy(),
  };
  const add = (name, text) => {
    const value = parseFloat(text);
    const base  = { HP: 'hp', 攻撃力: 'atk', 防御力: 'def' }[name];
    const plain = {
      元素熟知: 'em', 会心率: 'critRate', 会心ダメージ: 'critDamage', 元素チャージ効率: 'er', 物理ダメージ: 'physicalBonus',
      [`${ELEMENT_NAMES[element]}元素ダメージ`]: 'bonus',
    }[name];
    if (base) input[base] = Math.round(input[base] * (1 + value / 100));
    else if (plain) input[plain] = Math.round((input[plain] + value) * 10) / 10;
  };
  add(stats.ascensionStat, stats.ascensionValue);
  if (stats.specialStat) add(stats.specialStat, stats.specialValue);
  return input;
}

/* ── 武器と聖遺物 ── */
const weaponOf = ({ char, input } = current) => weapons.find(w => w.id === input.weapon && w.type === char.weapon);
/** 武器の、レベル上限のときの基礎攻撃力 */
const topAtk   = weapon => (weapon ? weapon.atks.at(-1) : 0);
const isAuto   = () => current.input.statMode === 'auto';

/** 読み込んだときに、このキャラが装備していた聖遺物があれば、最初から装備する */
function wearOwned(input, id) {
  const owned = ArtifactStore.all().filter(a => a.owner === id);
  if (owned.length) Object.assign(input, { artSource: 'equip', equip: Object.fromEntries(owned.map(a => [a.slot, a.id])) });
}

const usesEquip = input => input.statMode === 'auto' && input.artSource === 'equip';
/** 装備している聖遺物。消した聖遺物は、装備していないことになる */
function equippedOf(input) {
  const list = ArtifactStore.all();
  const worn = ArtifactStore.SLOTS.map(slot => list.find(a => a.id === input.equip[slot] && a.slot === slot)).filter(Boolean);
  return input.grown ? worn.map(DamagePanel.grown) : worn; // grown は、聖遺物の最適化で、最大まで強化した見込みを使うとき
}
/** 装備している聖遺物でそろっているセット。4つそろったら1つ、2つずつなら2つ */
function equippedSets(input) {
  const count = {};
  equippedOf(input).forEach(a => { count[a.set] = (count[a.set] || 0) + 1; });
  const ids = Object.keys(count);
  return { four: ids.find(id => count[id] > 3) || '', two: ids.filter(id => count[id] > 1) };
}

/** オンになっている固有天賦や命ノ星座の効果で増える基礎攻撃力（マーヴィカの第2重など） */
const batkUpOf = owner => activeTalents(owner).filter(e => e.buffs.some(b => b.to === 'batk'))
  .filter(e => !e.label || (owner.input.effects?.[`char|${e.label}`] ?? (owner.input.effectStart ? e.first : 0)))
  .flatMap(e => e.buffs.filter(b => b.to === 'batk')).reduce((sum, b) => sum + b.v[0], 0);

/** レベルと装備から計算した能力値 */
function panelOf(owner) {
  const { input, trial } = owner; // trial は、聖遺物の最適化で試しているセット（js/damage-optimize.js）
  const ids    = trial ? trial.two : usesEquip(input) ? equippedSets(input).two : [input.set1, input.set2];
  const chosen = ids.map(id => sets.find(s => s.id === id)).filter(Boolean);
  return DamagePanel.calculate(owner, {
    stages, weapon: weaponOf(owner), sets: chosen, ...(trial ? { artifacts: [] } : usesEquip(input) ? { artifacts: equippedOf(input) }
      : StandardArtifacts.isUsed(input) && { artifacts: StandardArtifacts.listOf(input) }),
  }, activeTalents(owner), batkUpOf(owner));
}

/** キャラ画面の能力値。自動で計算しないときは、入力された数値 */
const sheetOf = owner => (owner.input.statMode === 'auto' ? { ...owner.input, ...panelOf(owner) } : owner.input);
/** 基礎値。自動で計算しないときは、Lv.90 とする */
const baseOf  = ({ char, input, sheet }) => sheet?.base
  || { hp: char.stats.baseHP, atk: char.stats.baseATK + topAtk(weaponOf({ char, input })), def: char.stats.baseDEF };

/** 武器、聖遺物、天賦と命ノ星座の効果。登録した聖遺物を装備しているときは、そのセットを入力に入れる */
function gearsOf(owner) {
  const { input } = owner;
  const weapon = weaponOf(owner);
  const worn   = owner.trial || (usesEquip(input) && equippedSets(input));
  if (worn) [input.set1, input.set2] = worn.four ? [worn.four, ''] : [worn.two[0] || '', worn.two[1] || ''];
  const [set1, set2] = [input.set1, input.set2].map(id => sets.find(s => s.id === id));
  if (!weapon) input.weapon = '';
  if (!set1) input.set1 = '';
  if (!set1 || !set2 || set1 === set2) input.set2 = '';
  const isPair = Boolean(input.set2) || (worn && !worn.four); // 登録した聖遺物は、2つだけそろっていることもある
  return [
    weapon && { ...weapon, rank: Number(input.rank) },
    ...(isPair ? [set1, set2] : [set1]).filter(Boolean).map(s => ({ id: s.id, effects: isPair ? s.two : [...s.two, ...s.four] })),
    { id: 'char', effects: activeTalents(owner) },
  ].filter(Boolean);
}

/** 装備している武器と聖遺物（4セット効果）が、自分で出す攻撃。通常攻撃や元素スキルなどのバフは乗らない物理ダメージ */
function gearHits(owner) {
  const { input, data } = owner;
  const worn   = owner.trial || (usesEquip(input) && equippedSets(input));
  const four   = worn ? worn.four : input.set2 ? '' : input.set1;
  const weapon = weaponOf(owner);
  return [weapon, sets.find(s => s.id === four)].flatMap(gear => (gear?.hits || []).map((hit, i) => ({ gear, hit, i })))
    .filter(({ hit }) => !(hit.noArkhe && data.arkhe)).map(({ gear, hit: { stat, v, ...hit }, i }) => ({
      ...hit, type: 'gear', cat: '', element: 'physical', src: gear.name, id: `${gear.id}|${i}`,
      terms: stat ? [[stat, [v[Math.min(gear === weapon ? Number(input.rank) : 1, v.length) - 1]]]] : [],
    }));
}

/** 選んだ装備と命ノ星座から、計算に入れる効果を集める */
function updateGear() {
  const { char } = current;
  const own = gearsOf(current);
  current.sheet = sheetOf(current); // 計算に使う能力値
  const hits  = activeHits(current).map(hit => ({ ...hit, category: categoryOf(hit) }));
  const mates = mateGears(current.mates, current, own);
  findSpecials([...own, ...mates]);
  fillPartners(current);
  const star = polestarOf();
  const all  = [...own, ...mates, teamGear({ ...current, sheet: current.mainSource || current.sheet }, star !== null && star >= 0 && DamageCore.polestar(star))];
  current.isUseful = usefulCheck(own, hits);
  current.effects = DamageGear.effectsOf(all, char, hits, current.isUseful,
    e => !e.label || countOf(withTeamCount(e, current)) > 0).map(e => withTeamCount(e, current));
  const sources = current.effects.filter(e => !e.mate).flatMap(e => e.buffs.map(DamageGear.sourceStat));
  current.gearUses = stat => sources.includes(stat);
}

/** 月反応と星反応のうち、起こせるようにするキャラ（基礎ダメージを上げる固有天賦を持つ）がいるものを調べる */
function findSpecials(gears) {
  const { char, mates } = current;
  const bases    = new Set(gears.flatMap(g => g.effects.flatMap(e => e.buffs)).filter(b => b.to.startsWith('base.')).map(b => b.to.slice(5)));
  const elements = [char, ...mates.map(m => m.char)].map(c => c.element);
  // 4人そろっていれば、反応に要る元素がチームにあるかも見る
  const enabled  = Object.entries(DamageCore.SPECIAL).filter(([id, { group, by }]) => (bases.has(id) || bases.has(group))
    && by.includes(char.element) && (elements.length < FULL_TEAM || by.every(e => elements.includes(e)))).map(([id]) => id);
  const rows     = enabled.flatMap(id => DamageCore.SPECIAL[id].rows.filter(r => !r.by || elements.includes(r.by)).map(r => ({ id, ...r })));
  const kinds    = [...activeHits(current).map(h => h.react).filter(Boolean), ...rows.map(r => r.id)];
  Object.assign(current, { enabled, specialRows: rows, specialKinds: new Set(kinds.flatMap(id => [id, DamageCore.SPECIAL[id].group])) });
}

/** 極星フィールドの、氷元素と雷元素の攻撃が当たった回数。-1 はフィールドの外、null は関係の無いキャラ */
function polestarOf() {
  const { char, input, mates, enabled } = current;
  const elements = [char, ...mates.map(m => m.char)].map(c => c.element);
  if (!activeHits(current).some(h => h.react === 'sc') && !enabled.includes('sc')) return null;
  if (input.polestar !== '') return Number(input.polestar);
  return mates.length && !['cryo', 'electro'].every(e => elements.includes(e)) ? -1 : 12;
}

/** 単独でダメージが出る反応を、このキャラが起こせるか */
const canTrigger = (reaction, char) => reaction.by.includes(char.element) || (reaction.id === 'shattered' && char.weapon === 'claymore');

/** 効果が、このキャラのダメージに関係するかを調べる関数。本人の効果は、月反応と星反応のものだけを絞る */
function usefulCheck(own, hits) {
  const { char, specialKinds, enabled, specialRows } = current;
  const sources    = own.flatMap(g => g.effects.flatMap(e => e.buffs.map(DamageGear.sourceStat)));
  sources.push(lightStatOf(current));
  const reactions  = [...new Set([...DamageCore.TRANSFORMATIVE.filter(r => canTrigger(r, char)).map(r => r.id),
    ...Object.keys(DamageCore.REACTIONS).filter(id => reactingElements().some(e => reactsWith(id, e)))])];
  const hitElements = new Set([...hits.map(elementOf), ...(current.hasInfusable ? [char.element, 'physical'] : [])].map(kindName));
  const critElements = new Set([...hitElements, ...specialRows.map(r => r.element)]);
  const resElements = new Set([...critElements,
    ...DamageCore.TRANSFORMATIVE.filter(r => canTrigger(r, char)).map(r => kindName(r.element === 'converted' ? current.input.converted : r.element))]);
  const stats = { atk: 'atk', fatk: 'atk', hp: 'hp', fhp: 'hp', def: 'def', fdef: 'def', er: 'er' };
  return ({ to }, mate) => {
    const parts = DamageGear.partsOf(to);
    const key   = parts.at(-1);
    if (key in SPECIAL_KEYS) return specialKinds.has(key);
    if (to === 'na.el') return hits.some(h => h.category === 'na' && elementOf(h) !== 'physical');
    if (!mate) return true;
    if (key in stats) return current.usesStat(stats[key]) || sources.includes(stats[key]);
    if (KIND_NAMES.has(key)) return ({ res: resElements, cr: critElements, cd: critElements }[parts[0]] || hitElements).has(key);
    if (REACTION_IDS.has(key)) return reactions.includes(key) && !enabled.some(id => DamageCore.SPECIAL[id].replaces === key);
    return !(key in CATEGORY_KEYS) || hits.some(h => h.category === key);
  };
}
const SPECIAL_KEYS  = { lunar: 1, stellar: 1, ...DamageCore.SPECIAL };
const CATEGORY_KEYS = { na: 1, ca: 1, pa: 1, sk: 1, bu: 1 };
const REACTION_IDS  = new Set([...DamageCore.TRANSFORMATIVE.map(r => r.id), ...Object.keys(DamageCore.REACTIONS)]);
const kindName      = element => (element === 'physical' ? 'phys' : element);
const KIND_NAMES    = new Set(ELEMENT_ORDER.map(kindName));
const reactingElements = () => [current.char.element, ...(current.hasConverted ? CONVERTIBLE : [])];
const reactsWith    = (id, element) => Boolean((DamageCore.REACTIONS[id].amplify || DamageCore.REACTIONS[id].additive)[element]);

// 効果のオンオフを覚えている所。teamInput は、仲間の能力値を計算しているときの、表示中のキャラの入力（元素共鳴のオンオフ）
const settingsOf = effect => effect.mate?.input || (effect.gear === 'team' && current.teamInput) || current.input;
/** 選んでいない効果の最初の段階。設定で、条件付きの効果をオフから始めることもできる（js/defaults.js） */
const firstOf    = effect => (settingsOf(effect).effectStart || effect.byTeam ? effect.first : 0);
const countOf    = effect => Math.min(effect.max, settingsOf(effect).effects[effect.key] ?? firstOf(effect));
const rankOf     = effect => (effect.gear === settingsOf(effect).weapon ? Number(settingsOf(effect).rank) : 1);
const categoryOf = hit => hit.cat ?? CATEGORY_OF[hit.type];

/** 「（初照/満照）」のように段階の名前があれば、選択肢に使う */
function stepNames({ label, max, step = 1 }) {
  const names = label.match(/（([^（）]+\/[^（）]+)）$/)?.[1].split('/') || label.split('/');
  // 「（1滴/2滴/3滴）」のように、段階より名前が1つ多ければ、最初の名前は「なし」の代わり
  const zero  = max > 1 && names.length === max + 1 && /^1\D/.test(names[0]) ? names.shift() : 'なし';
  return names.length === max && max > 1 ? { title: label.replace(/（[^（）]+\/[^（）]+）$/, ''), names, zero }
    : { title: label, zero, names: Array.from({ length: max }, (_, i) => String((i + 1) * step)) };
}

const effectText = effect => effect.buffs
  .map(b => DamageGear.describe(b, b.lv ? effect.mate?.levels[b.lv] || levelOf(b.lv) : rankOf(effect), (effect.label && countOf(effect)) || effect.max || 1, effect.mate?.char.name))
  .filter(Boolean).join('、') || '今の設定では上がりません';

function effectRow(effect) {
  const source = effect.src ? `<span class="dmg-effect__source">${effect.src}</span>` : '';
  const text   = `<span class="dmg-effect__text" data-text="${(current.rows || current.effects).indexOf(effect)}">${effectText(effect)}</span>`;
  if (!effect.label) return `<li class="dmg-effect"><span>常に有効${source}${text}</span></li>`;
  const { title, names, zero } = stepNames(effect);
  const isShown = effect.shown && (effect.mate || !isAuto()); // 自動の計算には、条件付きの効果は入っていない
  const data = `data-effect="${effect.key}"${effect.mate ? ` data-mate="${effect.mate.index}"` : ''}`;
  const name = `<span>${title}${source}${isShown ? '<span class="dmg-effect__note">キャラ画面の数値に入っていなければ選ぶ</span>' : ''}${text}</span>`;
  return effect.max === 1
    ? `<li><label class="dmg-effect"><input type="checkbox" ${data}${countOf(effect) ? ' checked' : ''}>${name}</label></li>`
    : `<li><label class="dmg-effect">${name}
        <select class="dmg-input dmg-select" ${data}>
          ${[zero, ...names].map((n, i) => `<option value="${i}"${i === countOf(effect) ? ' selected' : ''}>${n}</option>`).join('')}
        </select></label></li>`;
}

const hintsHTML = hints => hints.filter(Boolean).map(text => `<p class="dmg-hint">${text}</p>`).join('');

function renderEffects() {
  const { input, effects } = current;
  document.querySelectorAll('#dmgInput [data-start]').forEach(el => {
    el.textContent = input.effectStart ? '最初は、条件をほぼすべて満たした状態です。合わない条件は外してください。' : '最初は、条件を満たしていない状態です。満たす条件を選んでください。';
  });
  const weapon = weaponOf();
  const rows   = effects.filter(e => !e.inScreen && !e.mate && e.gear !== 'team');
  const own    = rows.filter(e => e.gear === 'char');
  const closed = [...new Set([...current.data.effects, ...current.data.hits].filter(e => e.asc > ascensionOf(input)).map(e => e.src))]; // まだ解放されていない固有天賦
  const groups = [weapon, ...sets].filter(gear => rows.some(e => e.gear === gear?.id)); // 武器、聖遺物の順に分ける
  $('dmgEffects').innerHTML = `
    <h3 class="dmg-effects__title">固有天賦と命ノ星座</h3>
    <ul class="dmg-effects">${own.map(effectRow).join('')}</ul>
    ${hintsHTML([!own.length && '計算に足す効果はありません。', closed.length && `${closed.map(name => `「${name}」`).join('と')}は、このレベルではまだ解放されていないので、入れていません。`])}
    ${groups.map(({ id, name }) => `
      <h3 class="dmg-effects__title">${name}</h3>
      <ul class="dmg-effects">${rows.filter(e => e.gear === id).map(effectRow).join('')}</ul>`).join('')}
    ${hintsHTML([
      !groups.length && (weapon || input.set1) && `武器と聖遺物には、計算に足す効果はありません。いつも効いている効果は、${isAuto() ? '計算した能力値' : 'キャラ画面の数値'}に入っています。`,
      !weapon && !isAuto() && rows.some(e => e.buffs.some(b => b.to === 'atk' || [b.from, b.maxOf].includes('batk')))
        && '「攻撃力+○%」などは武器の攻撃力も使って計算するので、武器も選んでください。',
    ])}`;
}

/** 画面に出ている効果。計算し直すと仲間の本人の効果は作り直されるので、設定だけを使う */
const rowAt = index => current.effects[index] || current.rows[index];

/** 効果の説明文を、選んだ重ね数や天賦レベルに合わせる */
function updateEffectTexts() {
  document.querySelectorAll('#dmgInput [data-text]').forEach(el => { el.textContent = effectText(rowAt(el.dataset.text)); });
}

/** 効果のオンオフや重ね数を変えたとき */
function onEffect(el) {
  const mate    = mateOf(el);
  const effects = { ...(mate || current).input.effects, [el.dataset.effect]: el.type === 'checkbox' ? Number(el.checked) : Number(el.value) };
  if (mate) saveMateBuild(mate, { effects });
  else current.input.effects = effects;
  if (el.dataset.effect.startsWith('team|')) { // 元素共鳴などは4人に共通
    current.mates.forEach(m => saveMateBuild(m, { effects: { ...m.input.effects, [el.dataset.effect]: effects[el.dataset.effect] } }));
  }
  // チームに効く装備の効果をオフにすると、同じ装備を持つ別の仲間の効果が使えるようになる。基礎攻撃力が増える効果は、能力値も計算し直す
  const { gear, buffs } = current.rows.find(e => e.key === el.dataset.effect && e.mate === mate);
  if ((gear !== 'char' && buffs.some(b => b.who)) || buffs.some(b => b.to === 'batk')) {
    renderInputs();
    refocus(`[data-effect="${el.dataset.effect}"]`, mate);
  } else {
    updateGear(); // 仲間の能力値も変わる
    updateEffectTexts();
  }
}

/* ── 入力欄 ── */
function renderInputs() {
  updateGear();
  current.rows = current.effects;
  renderEffects();
  renderTeam();
  const { char, input } = current;
  const own = ELEMENT_NAMES[char.element];
  if (input.enemy !== 'custom' && !enemies.some(e => e.name === input.enemy)) input.enemy = ''; // 一覧から消えた敵
  const shown = {
    ...Object.fromEntries(['hp', 'atk', 'def'].map(stat => [stat, current.usesStat(stat) || current.gearUses(stat)])),
    er: current.gearUses('er'),
    convertedBonus: current.hasConverted, physicalBonus: current.hasPhysical,
  };
  const labels = { bonus: `${own}元素ダメージ`, convertedBonus: '変化した元素のダメージ' };
  renderChara();
  renderWeapon();
  renderRelics();
  $('dmgManual').hidden = isAuto();
  $('dmgStats').innerHTML = STAT_FIELDS.filter(f => shown[f.key] !== false)
    .map(f => fieldHTML({ ...f, label: f.label || labels[f.key] })).join('');

  const reactions = Object.entries(DamageCore.REACTIONS).filter(([id]) => reactingElements().some(e => reactsWith(id, e)));
  if (!reactions.some(([id]) => id === input.reaction)) input.reaction = '';
  const star = polestarOf();
  const needsConverted = current.hasConverted || char.element === 'anemo';
  $('dmgReaction').innerHTML = [
    reactions.length ? selectHTML('reaction', '攻撃に乗せる反応',
      `<option value="">なし</option>${reactions.map(([id, r]) => `<option value="${id}">${r.name}</option>`).join('')}`)
      : '<p class="dmg-hint">この元素の攻撃には、蒸発や激化のような反応は乗りません。</p>',
    needsConverted ? selectHTML('converted', '元素変化・拡散の元素',
      [...CONVERTIBLE, ...(char.id === 'varka' ? ['anemo'] : [])].map(e => `<option value="${e}">${ELEMENT_NAMES[e]}</option>`).join('')) : '',
    current.hasInfusable ? `
      <label class="dmg-check">
        <input type="checkbox" data-key="infused"> 通常攻撃などの物理ダメージを${own}元素に変える（元素付与）
      </label>` : '',
    star !== null ? `
      ${selectHTML('polestar', '極星フィールド（氷・雷元素の攻撃が当たった回数）', `<option value="-1">フィールドの外</option>${
        Array.from({ length: 13 }, (_, n) => `<option value="${n}">${n}回${n === 12 ? '以上' : ''}</option>`).join('')}`)}
      <p class="dmg-hint dmg-field--wide" id="dmgPolestar"></p>` : '',
  ].join('');

  document.querySelectorAll('#dmgInput [data-key]:not([data-mate])').forEach(el => {
    const value = input[el.dataset.key];
    if (el.type === 'checkbox') el.checked = value;
    else el.value = value;
    if (el.type === 'range') paintRange(el);
  });
  if (star !== null) $('dmgReaction').querySelector('[data-key="polestar"]').value = star;
  DamageBuffs.render();
}

/** 欄を作り直したあとで、操作していた欄に戻す */
const refocus = (selector, mate) => $('dmgInput').querySelector(`${selector}${mate ? `[data-mate="${mate.index}"]` : ':not([data-mate])'}`)?.focus({ preventScroll: true });
const mateOf = el => current.mates.find(m => String(m.index) === el.dataset.mate);

/** 入力内容を、キャラの分と敵の分に分ける。敵はキャラを変えても引き継ぐ */
function splitInput({ enemy, enemyLevel, resistance, ...own }) {
  return { own, foe: { enemy, enemyLevel, resistance } };
}

function saveInput() {
  const { own, foe } = splitInput(current.input);
  save('gw_damage_enemy', foe);
  save(`gw_damage_${current.char.id}`, own);
}

/** 別のキャラの画面として計算する。終わったら、表示中の内容に戻す */
function withPage(page, run) {
  const shown = current;
  current = page;
  try { return run(); } finally { current = shown; }
}
/** 別のキャラや装備での計算を試す */
const tryPage = (page, run) => withPage(page, () => {
  updateGear();
  return run();
});

/** 折りたたむ欄の印。開いているかは current.folds に覚える */
const foldAttr = (name, isOpen = current.folds.has(name)) => `data-fold="${name}"${isOpen ? ' open' : ''}`;

/** キャラや武器の画像と名前。chips は、名前の下に並べる短い説明 */
const cardHTML = ({ href, image, icon, name, rarity, attrs, chips }) => `
  <a class="pick-face calc-card__image" href="${href}" ${attrs} aria-label="${name}の詳細を見る">${itemImageHTML(image, '', icon)}</a>
  <div class="calc-card__body">
    <p class="calc-card__name">${name}</p>
    <p class="calc-card__stars" aria-label="★${rarity}">${'★'.repeat(rarity)}</p>
    <p class="calc-card__chips">${chips.filter(Boolean).map(text => `<span>${text}</span>`).join('')}</p>
  </div>`;

/** キャラか武器のレベルを選ぶ欄。一覧に無いレベル（UID で読み込んだ85など）のこともある */
function stageSelect(key, label, list) {
  const { input } = current;
  if (parseInt(input[key], 10) > parseInt(list.at(-1), 10)) input[key] = list.at(-1);
  const all = list.includes(input[key]) ? list : [...list, input[key]].sort((a, b) => parseFloat(a) - parseFloat(b) || a.length - b.length);
  return selectHTML(key, label, [...all].reverse().map(s => `<option value="${s}">${s.replace('+', '（突破後）')}</option>`).join(''));
}

/** 「キャラクター」の画面 */
function renderChara() {
  const { char, data, input } = current;
  document.querySelectorAll('.dmg-mode[data-mode]').forEach(b => {
    b.classList.toggle('is-active', b.dataset.mode === input.statMode);
    b.setAttribute('aria-pressed', String(b.dataset.mode === input.statMode));
  });
  const cost = burstCost(char);
  $('dmgChara').innerHTML = cardHTML({
    href: `character.html?id=${char.id}`, image: char.image, icon: '👤', name: char.name, rarity: char.rarity, attrs: `data-element="${char.element}"`,
    chips: [weaponType(char.weapon).name, cost && `元素エネルギー ${cost}`, char.region],
  });
  const types = Object.keys(TYPE_NAMES).filter(type => levelKey(type) && maxOf(type) > 1); // レベルの無い天賦は出さない
  const raised = Object.entries(data.raises || {}).filter(([cons, type]) => cons <= input.constellation && types.includes(type));
  $('dmgLevels').innerHTML = `
    <div class="dmg-fields">
      ${isAuto() ? stageSelect('charStage', 'キャラLv.', stages.slice(0, data.base.hp.length)) : ''}
      ${rangeHTML('constellation', '命ノ星座', 0, 6)}
    </div>
    ${types.length ? `<h3 class="dmg-effects__title">天賦レベル</h3><div class="dmg-fields">${types.map(type => rangeHTML(levelKey(type), TYPE_NAMES[type], 1, maxOf(type))).join('')}</div>` : ''}
    ${raised.length ? `<p class="dmg-hint">${raised.map(([cons, type]) => `${TYPE_NAMES[type]}は第${cons}重`).join('、')}の+3を足した後のLv.です（もとがLv.10なら13）。</p>` : ''}`;
  $('dmgUpgrade').hidden = ![...data.effects, ...data.hits, ...(data.panel || [])].some(e => e.upgrade);
  $('dmgUpgrade').innerHTML = $('dmgUpgrade').hidden ? '' : `
    <label class="dmg-check"><input type="checkbox" data-key="upgraded"> 任務で解放される「${UPGRADE_NAMES[data.upgrade]}」の効果を入れる</label>${char.id.startsWith('traveler') ? '<p class="dmg-hint">7つの元素すべてと共鳴した後の、能力値のアップも入ります。</p>' : ''}`;
}

/* 「武器」の画面 */
const weaponTexts = new Map(); // 武器の説明文（精錬ランクごと）
let weaponList; // { type, mark } 今の武器種のアイコンの一覧
const weaponImage = id => `images/small/weapons/${id}.webp`;
function renderWeapon() {
  const { char, input } = current;
  const weapon = weaponOf();
  const stage  = isAuto() && weapon ? stageSelect('weaponStage', '武器Lv.', stages.slice(0, weapon.atks.length)) : '';
  const at     = stages.indexOf(isAuto() ? input.weaponStage : ''); // -1 なら、一番上のレベル
  const sub    = weapon?.sub && [DamagePanel.mainName(weapon.sub.to).replace('%', ''), weapon.sub.v.at(at)];
  $('dmgWeapon').innerHTML = !weapon ? '<p class="dmg-hint">武器を選んでいません。下の一覧から選んでください。</p>' : `
    <div class="calc-card">${cardHTML({
      href: `weapon.html?id=${weapon.id}`, image: weaponImage(weapon.id), icon: '⚔️', name: weapon.name, rarity: weapon.rarity, attrs: `data-rarity="${weapon.rarity}"`,
      chips: [`基礎攻撃力 ${number(weapon.atks.at(at))}`, sub && `${sub[0]} ${weapon.sub.to === 'em' ? number(sub[1]) : `${(sub[1] * 100).toFixed(1)}%`}`],
    })}</div>
    <p class="calc-card__text" id="dmgWeaponText"></p>
    <div class="dmg-fields">${stage}${weapon.single ? '' : rangeHTML('rank', '精錬ランク', 1, 5)}</div>
    <button type="button" class="dmg-reset" data-action="noWeapon">武器を外す</button>`;
  if (weapon) showWeaponText(weapon.id, Number(input.rank));

  if (weaponList?.type !== char.weapon) {
    const list = weapons.filter(w => w.type === char.weapon).sort((a, b) => b.rarity - a.rarity);
    const subs = [...new Set(list.map(w => w.sub?.to).filter(Boolean))];
    weaponList = { type: char.weapon, ...IconList.create(emptyBox('dmgWeaponList'), {
      items: list.map(w => ({ id: w.id, name: w.name, image: weaponImage(w.id), attrs: `data-rarity="${w.rarity}"`, tags: { rarity: w.rarity, sub: w.sub?.to } })),
      filters: [
        { type: 'rarity', label: 'レアリティで絞り込む', options: [...new Set(list.map(w => w.rarity))].map(r => ({ value: r, name: `★${r}` })) },
        { type: 'sub', label: 'サブステータスで絞り込む', options: subs.map(to => ({ value: to, name: DamagePanel.mainName(to).replace('%', '') })) },
      ],
      icon: '⚔️', onPick: id => change({ weapon: id }),
    }) };
  }
  weaponList.mark([weapon?.id]);
}
async function showWeaponText(id, rank) {
  if (!weaponTexts.has(id)) weaponTexts.set(id, fetchJSON(`data/weapons/${id}.json`).then(w => w.effects || []));
  try {
    const texts = await weaponTexts.get(id);
    if (weaponOf()?.id === id && Number(current.input.rank) === rank) $('dmgWeaponText').innerHTML = texts[rank - 1] || texts[0] || '';
  } catch { weaponTexts.delete(id); } // 説明文が無くても計算はできる
}

/** 「聖遺物」の画面 */
function renderRelics() {
  const { input } = current;
  const auto    = isAuto();
  const setList = options([5, 4, 3, 2, 1].map(r => ({ label: `★${r}`, items: sets.filter(x => x.rarity === r).map(x => [x.id, x.name]) })).filter(g => g.items.length));
  $('dmgRelic').innerHTML = `
    ${auto ? `
      <div class="dmg-modes dmg-modes--three" role="group" aria-label="聖遺物の決め方">
        ${[['equip', '登録から選ぶ'], ['standard', '仮の聖遺物'], ['total', '合計を入力']].map(([source, name]) => `
          <button type="button" class="dmg-mode${source === input.artSource ? ' is-active' : ''}" data-source="${source}" aria-pressed="${source === input.artSource}">${name}</button>`).join('')}
      </div>` : ''}
    ${usesEquip(input) ? equipHTML(input) : `
      <div class="dmg-fields">
        ${selectHTML('set1', 'セット', `<option value="">なし</option>${setList}`)}
        ${input.set1 ? selectHTML('set2', 'もう1つのセット（2つずつのとき）', `<option value="">なし（4つとも同じセット）</option>${setList}`) : ''}
      </div>
      ${auto ? relicStatsHTML() : '<p class="dmg-hint">能力値は、「キャラクター」で入力した数値を使います。</p>'}`}`;
}

/** 登録した聖遺物を使わないときの、メインステータスとサブステータスの欄 */
function relicStatsHTML() {
  const { input } = current;
  const mainsHTML = `
    <h4 class="std-title">メインステータス</h4>
    <div class="dmg-rows">${DamagePanel.PIECES.map(({ key, label, mains }) => selectHTML(key, label,
      mains.map(m => `<option value="${m}">${DamagePanel.mainName(m)}</option>`).join(''), 'dmg-field--row')).join('')}</div>`;
  if (StandardArtifacts.isUsed(input)) return StandardArtifacts.html(mainsHTML);
  return `
    <label class="dmg-check"><input type="checkbox" data-key="pieces"> 聖遺物を5つ装備している（★5のLv.20）</label>
    ${input.pieces ? `
      ${mainsHTML}
      <h4 class="std-title">サブステータス</h4>
      <p class="dmg-hint">5つの聖遺物の合計を入力してください。</p>
      <div class="dmg-fields">${DamagePanel.SUBS.map(fieldHTML).join('')}</div>` : ''}`;
}

/** 登録した聖遺物から、部位ごとに選ぶ欄 */
function equipHTML(input) {
  const worn = equippedOf(input);
  return `
    <p class="dmg-hint">セット: ${[input.set1, input.set2].map(id => sets.find(s => s.id === id)?.name).filter(Boolean).join('、') || 'なし'}</p>
    <div class="relic-list">${ArtifactStore.SLOTS.map(slot => {
      const a = worn.find(x => x.slot === slot);
      return `<button type="button" class="relic" data-equip="${slot}">${a ? ArtifactUI.cardHTML(a)
        : `<span class="relic__image relic__image--empty">${PIECE_SLOTS[slot].icon}</span><span class="relic__body">${PIECE_SLOTS[slot].name}を選ぶ</span>`}</button>`;
    }).join('')}</div>
    <div class="relic-actions">
      <button type="button" class="relic-btn" data-action="import">UIDや画像から読み込む</button>
      <a class="relic-btn" href="my-artifacts.html">登録した聖遺物を見る</a>
    </div>`;
}

/** 計算した能力値の表。HP と攻撃力と防御力は、基礎値とそれ以外に分けて出す */
const SHEET_HEAD = '<thead><tr><th scope="col">能力値</th><th scope="col">画面</th><th scope="col">バフ込み</th></tr></thead>';
function sheetHTML({ char, data, sheet, after }) {
  return STAT_FIELDS.filter(({ key }) => key !== 'level' && (key !== 'convertedBonus' || data.hits.some(h => h.element === 'converted')))
    .map(({ key, label, percent }) => {
      const base = sheet.base?.[key];
      const show = value => (percent ? `${value.toFixed(1)}%` : number(value));
      const note = base === undefined ? '' : `<span class="dmg-times">${number(base)}+${number(Math.round(sheet[key]) - Math.round(base))}</span>`;
      const name = label || (key === 'bonus' ? `${ELEMENT_NAMES[char.element]}元素ダメージ` : '変化した元素のダメージ');
      return `<tr><th scope="row">${name}${note}</th><td>${show(sheet[key])}</td><td${gainText(sheet[key], after[key], percent) ? ' class="dmg-crit"' : ''}>${show(after[key])}</td></tr>`;
    }).join('');
}
/** 選ぶと、使う能力値や効果の一覧が変わる欄 */
const STRUCTURAL = ['charStage', 'pieces', 'sands', 'goblet', 'circlet', 'weapon', 'rank', 'set1', 'set2', 'constellation', 'upgraded', 'converted', 'spread', 'infused'];

function onInput(e) {
  const el = e.target;
  const { key, effect } = el.dataset;
  if (!current) return;
  if (el.type === 'range') {
    paintRange(el);
    if (e.type === 'input' && STRUCTURAL.includes(key)) return; // 欄を作り直すと、つまみから指が外れる
  }
  if (el.dataset.roll || el.dataset.fit) {
    Object.assign(current.input, StandardArtifacts.onInput(el, current.input));
    if (el.dataset.fit) { // おまかせの条件は、ボタンを押すまでダメージに関係しない
      $('dmgFitNow').textContent = StandardArtifacts.fitText(current.input);
      saveInput();
      return;
    }
    if (el.dataset.roll) { // 残りの回数で、ほかの欄の選べる数も変わる
      renderInputs();
      refocus(`[data-roll="${el.dataset.roll}"]`);
    }
    saveInput();
    renderResults(el);
    return;
  }
  if (el.dataset.buff) {
    DamageBuffs.onInput(el);
    saveInput();
    updateGear();
    updateEffectTexts();
    renderResults(el);
    return;
  }
  if (el.dataset.partner) { // 月反応と星反応に、この仲間も加わるか
    saveMate(current.mates.find(m => m.index === Number(el.dataset.partner)), { apart: !el.checked });
    renderInputs();
    renderResults(el);
    $('dmgResult').querySelector(`[data-partner="${el.dataset.partner}"]`)?.focus();
    return;
  }
  const mate = mateOf(el);
  if (el.dataset.typed) { // 仲間の戦闘中の能力値。空なら自動の計算に戻す
    saveMate(mate, { typed: { ...mate.input.typed, [el.dataset.typed]: el.value === '' ? null : Math.max(0, Number(el.value) || 0) } });
    updateGear();
    updateEffectTexts();
    renderResults(el);
    return;
  }
  if (!(key || effect)) return;
  if (effect) onEffect(el);
  else {
    // 入力の途中で空になったときは 0 として計算する（レベルは下の limit で範囲に収める）
    const value = el.type === 'checkbox' ? el.checked : el.type === 'number' || key.endsWith('Level') ? Number(el.value) || 0 : el.value;
    if (mate) saveMate(mate, { [key]: value });
    else {
      if (key === 'constellation') raiseLevels(current.input, current.data, current.input.constellation, value);
      current.input[key] = value;
      if (key === 'polestar') current.mates.forEach(m => saveMateBuild(m, { polestar: value })); // 極星フィールドは4人に共通
    }
    if (STRUCTURAL.includes(key)) {
      renderInputs();
      refocus(`[data-key="${key}"]`, mate);
    } else {
      updateGear(); // 月兆・満照と極星フィールドの量は、能力値や回数で変わる
      updateEffectTexts();
    }
  }
  saveInput();
  renderResults(el);
}

/* ── 計算 ── */
const limit = (value, min, max) => Math.min(max, Math.max(min, value));

/** 天賦レベルを選ぶ種類。特殊ダッシュとジャンプのレベルは、元素スキルなどと別に上げられないので Lv.1 の値だけを使う */
const levelKey = type => ({ normal: 'normalLevel', skill: 'skillLevel', burst: 'burstLevel' }[type]);
/** その種類の天賦レベルで決まる倍率。3つ目があれば、攻撃と違う種類のレベルを使う（セトスの元素爆発中の矢など） */
const valuesOf = (type, data = current.data) => data.hits.flatMap(h => h.terms.filter(([, , lv]) => (lv || h.type) === type).map(([, values]) => values));
const maxOf    = (type, data = current.data) => Math.max(1, ...(valuesOf(type, data).length
  ? valuesOf(type, data).map(values => values.length)
  : data.effects.flatMap(e => e.buffs.filter(b => b.lv === type).map(b => b.v.length)))); // 魈の元素爆発など、強化だけの天賦
/** 命ノ星座の「スキルLv.+3」の分だけ、天賦レベルを動かす。入力の天賦レベルは、ゲームの画面と同じ、+3を足した後の値 */
function raiseLevels(input, data, from, to) {
  Object.entries(data.raises || {}).forEach(([cons, type]) => {
    const step = (cons <= to ? 3 : 0) - (cons <= from ? 3 : 0);
    if (step && maxOf(type, data) > 1) input[levelKey(type)] = limit(Number(input[levelKey(type)]) + step, 1, maxOf(type, data));
  });
}
const levelOf  = type => (levelKey(type) ? limit(current.input[levelKey(type)], 1, maxOf(type)) : 1);
const levels   = () => ({ normal: levelOf('normal'), skill: levelOf('skill'), burst: levelOf('burst') });
const at       = (values, type) => values[Math.min(levelOf(type), values.length) - 1];

function elementOf(hit) {
  const { char, input } = current;
  if (hit.element === 'infusable') return input.infused ? char.element : 'physical';
  if (hit.element === 'converted') return input.converted;
  if (hit.react) return DamageCore.SPECIAL[hit.react].element || char.element;
  return hit.element || char.element;
}

function resistanceOf(element, down) {
  const { enemy, resistance } = current.input;
  const foe  = enemies.find(e => e.name === enemy);
  const base = foe ? foe.res[element] : enemy === 'custom' ? resistance / 100 : 0.1;
  return base - down;
}

/** 元素爆発に要る元素エネルギー */
const burstCost = char => char.talents.filter(t => t.type === 'burst').flatMap(t => t.multipliers || []).find(m => m.label === '元素エネルギー')?.values[0] || 0;

/** オンになっている効果のバフと、基礎値 */
function activeBuffs() {
  const { char, effects } = current;
  const cost = burstCost(char);
  return {
    cost,
    base: baseOf(current),
    list: [...DamageGear.resolve(effects.map(e => ({
      ...e, rank: rankOf(e), count: e.label && countOf(e), ...(e.mate && { levels: e.mate.levels, source: e.mate.source }),
    })), levels(), cost), ...DamageBuffs.activeOf(current)],
  };
}

/** 1ヒットに効くバフ。raw は、元素変化を決める前の元素 */
const hitBuffs = (buffs, raw, element, hit = {}) => DamageGear.forHit(buffs, {
  ...hit, element, isOwn: element === current.char.element, isConverted: raw === 'converted' && element !== current.char.element,
});
/** 月反応と星反応のダメージの係数 */
const specialFactor = (id, star = polestarOf()) => (id === 'sc' && star >= 0 ? DamageCore.polestar(star).factor : DamageCore.SPECIAL[id].direct);
/** 攻撃の、能力値ごとの倍率。lv は、攻撃と違う種類の天賦レベルで決まる倍率（セトスの元素爆発中の矢など） */
const termsOf = hit => [
  ...hit.terms.map(([stat, values, lv]) => [stat, at(values, lv || hit.type) * (hit.scale ? at(hit.scale.values, hit.scale.type) : 1)]),
  ...addedTerms(hit),
];
/** 倍率に足す効果（ネフェルの第1重、スカークの「蛇の狡智」など）。3つ目は、内訳に出す効果 */
function addedTerms(hit) {
  const effects = current.effects.filter(e => !e.mate && e.buffs.some(b => b.to === 'rate'));
  return !effects.length ? [] : DamageGear.resolve(effects.map(e => ({ ...e, rank: 1, count: e.label && countOf(e) })), levels())
    .filter(b => b.to === 'rate' && DamageGear.matches(b.hit, { type: hit.type, category: categoryOf(hit), label: hit.label })).map(b => [b.from, b.value, b]);
}

/** 与える治療効果。能力値を手で入力するときは入力欄が無いので、いつも効いている固有天賦の分だけ */
const healOf = ({ sheet, data }) => (sheet.heal === undefined ? (data.panel || []).filter(p => p.to === 'heal').reduce((sum, p) => sum + p.v, 0) : sheet.heal / 100);

function calculate() {
  const { input, data, char } = current;
  const { sheet } = current;
  const pct   = key => sheet[key] / 100;
  const { list, base, cost } = activeBuffs();
  const typed = {
    level: limit(sheet.level, 1, 100), hp: sheet.hp, atk: sheet.atk, def: sheet.def, em: Math.max(0, sheet.em),
    critRate: pct('critRate'), critDamage: pct('critDamage'), er: pct('er'), cost, heal: healOf(current),
  };
  const { stats, ...buffs } = DamageGear.total(list, typed, base);
  const bonusOf = element => {
    if (element === char.element) return pct('bonus');
    return element === 'physical' ? pct('physicalBonus') : pct('convertedBonus');
  };

  const buffsFor = (raw, element, hit) => hitBuffs(buffs, raw, element, hit);
  const reactionBonus = id => (buffs.add.react || 0) + (buffs.add[id] || 0);

  const star = polestarOf();
  /** 月反応と星反応のダメージ。base は「能力値×倍率」の合計か、反応のレベルごとの係数。who は、反応を起こした人の能力値とバフ */
  const special = (id, element, baseOf, factor, hit = {}, who = { stats, buffs }) => {
    const buff = DamageGear.forSpecial(who.buffs, [id, DamageCore.SPECIAL[id].group], { ...hit, element });
    const rate = who.stats.critRate + buff.critRate;
    const calc = [baseOf({ ...who.stats, atk: who.stats.atk + buff.atk }), factor, {
      em: who.stats.em, critRate: rate, critDamage: who.stats.critDamage + buff.critDamage,
    }, hit.once ? { ...buff, flat: buff.flat + buff.once } : buff, resistanceOf(element, buffsFor(undefined, element).resDown)];
    return { ...DamageCore.specialDamage(...calc), rate: limit(rate, 0, 1), calc };
  };
  /** 反応そのもののダメージ。いっしょに起こす仲間の分も合わせる */
  const shared = ({ id, name, factor, element }) => {
    const people = [{ char, stats, buffs, level: typed.level }, ...current.partners.filter(p => canJoin(p.mate, id)).map(p => ({ ...p, char: p.mate.char }))];
    const partOf = (who, hit) => ({ who, char: who.char, ...special(id, element, () => DamageCore.levelFactor(who.level), factor, hit, who) });
    const parts  = people.map(who => partOf(who)).sort((a, b) => b.normal - a.normal);
    parts[0]     = partOf(parts[0].who, { once: true }); // 1回の反応に1度だけ足す値は、いちばん大きい人の分に入れる
    return {
      id, factor, label: name, element, damage: DamageCore.sharedDamage(parts),
      parts, share: DamageCore.SHARES[parts.findIndex(p => p.char === char)],
    };
  };

  const hits = activeHits(current).map(hit => {
    const element = elementOf(hit);
    // key は、ローテーションなどで攻撃を覚えておく名前。raw は、元素変化を決める前の元素
    const own = { ...hit, element, raw: hit.element, key: hit.type === 'gear' ? `g${hit.id}` : hit.giver ? `m${hit.id}` : hit.src ? `x${hit.label}` : `h${data.hits.indexOf(hit)}` };
    if (hit.react) {
      const baseOf = from => termsOf(hit).reduce((sum, [stat, rate]) => sum + from[stat] * rate, 0);
      const { calc, ...damage } = special(hit.react, element, baseOf, specialFactor(hit.react, star), hit);
      return { ...own, calc, damage };
    }
    const buff    = buffsFor(hit.element, element, { type: hit.type, label: hit.label, category: categoryOf(hit) });
    if (hit.fixed) { // 能力値や会心、敵の防御力で変わらないダメージ
      const damage = hit.fixed * DamageCore.resistanceFactor(resistanceOf(element, buff.resDown));
      return { ...own, damage: { normal: damage, crit: damage, average: damage } };
    }
    const calc = [{
      element, terms: termsOf(hit), bonus: bonusOf(element) + buff.bonus, multiplier: buff.multiplier, final: buff.final,
    }, {
      ...stats, atk: stats.atk + buff.atk, critRate: hit.crit ? 1 : stats.critRate + buff.critRate, critDamage: stats.critDamage + buff.critDamage,
    }, {
      enemyLevel: limit(input.enemyLevel, 1, 200),
      defDown: Math.min(1, buff.defDown), defIgnore: Math.min(1, buff.defIgnore),
      reaction: input.reaction, reactionBonus: reactionBonus(input.reaction),
      flat: buff.flat, resistance: resistanceOf(element, buff.resDown),
    }];
    return { ...own, calc, damage: DamageCore.hitDamage(...calc) };
  });
  const reactions = DamageCore.TRANSFORMATIVE
    .filter(r => canTrigger(r, char))
    .filter(r => !current.enabled.some(id => DamageCore.SPECIAL[id].replaces === r.id)
      && !(r.id === 'swirl' && input.converted === 'cryo' && current.enabled.includes('ss')))
    .map(r => {
      const element = r.element === 'converted' ? input.converted : r.element;
      const resistance = resistanceOf(element, buffsFor(r.element, element).resDown);
      const calc = [r, stats, { resistance, reactionBonus: reactionBonus(r.id), flat: buffs.add[`+${r.id}`], critRate: buffs.add[`cr.${r.id}`] }];
      return { ...r, element, raw: r.element, calc, damage: DamageCore.reactionDamage(...calc) };
    });
  const specials = current.specialRows.map(shared);
  return { hits, reactions, specials, typed, stats, buffs };
}

/* ── 結果 ── */
const number = v => Math.max(0, Math.round(v)).toLocaleString('ja-JP');

/** 押すと計算の内訳を出す、攻撃の名前（js/damage-explain.js） */
const whyButton = (why, element, label) => `<button type="button" class="dmg-why" data-why="${why}" aria-label="${label}の計算の内訳">${elementIcon(element)}${label}</button>`;

function resultRow({ label, element, times, damage, react, src, key }) {
  const name = react && DamageCore.SPECIAL[react].name;
  const tag  = src && src !== TYPE_NAMES.burst && src.replace('命ノ星座 ', ''); // 元素爆発の間だけの攻撃は、見出しで分かる
  return `
    <tr>
      <th scope="row">${whyButton(key, element, label)}${name && !label.includes(name) ? `<span class="dmg-tag">${name}</span>` : ''}${tag && !label.includes(tag) ? `<span class="dmg-tag">${tag}</span>` : ''}${times ? `<span class="dmg-times">×${times}回</span>` : ''}</th>
      <td>${number(damage.normal)}</td>
      <td class="dmg-crit">${number(damage.crit)}</td>
      <td>${number(damage.average)}</td>
    </tr>`;
}

const resultTable = (title, rows) => `
  <table class="dmg-table">
    <thead><tr><th>${title}</th><th>会心なし</th><th>会心</th><th>期待値</th></tr></thead>
    <tbody>${rows.map(resultRow).join('')}</tbody>
  </table>`;

/** 過負荷などの反応。会心が発生する効果があるものは、会心の列がある表に分ける */
function reactionTables(reactions) {
  const plain = reactions.filter(r => !r.damage.rate);
  const crits = reactions.filter(r => r.damage.rate);
  return (crits.length ? resultTable('反応', crits.map(r => ({ ...r, key: `r${r.id}`, label: `${r.name}（会心率${Math.round(r.damage.rate * 100)}%）` }))) : '')
    + (plain.length ? `
        <table class="dmg-table dmg-table--reaction">
          <tbody>${plain.map(r => `<tr><th scope="row">${whyButton(`r${r.id}`, r.element, r.name)}</th><td>${number(r.damage.normal)}</td></tr>`).join('')}</tbody>
        </table>` : '');
}

/** 月反応と星反応を起こす人と、1人ずつのダメージ */
function partnersHTML(specials) {
  const { char, joinable } = current;
  if (!joinable.length) return `<p class="dmg-hint">${char.name}が1人で反応を起こしたときのダメージです。「編成」で仲間を選ぶと、いっしょに起こしたときの合計になります。</p>`;
  return `
    <p class="dmg-hint">選んだ人がいっしょに反応を起こしたときの、画面に出る合計のダメージです。</p>
    <div class="dmg-partners">${joinable.map(({ index, char: { name }, input }) => `
      <label class="dmg-check"><input type="checkbox" data-partner="${index}"${input.apart ? '' : ' checked'}> ${name}も反応を起こす</label>`).join('')}</div>
    <details class="team-received" ${foldAttr('partners')}>
      <summary>1人ずつのダメージを見る</summary>
      ${specials.map(({ label, parts }) => `
        <h3 class="dmg-effects__title">${label}</h3>
        <ul>${parts.map(({ char: { name }, normal, crit, average }) => `
          <li>${name}<span>期待値 ${number(average)}（会心なし ${number(normal)}、会心 ${number(crit)}）</span></li>`).join('')}</ul>`).join('')}
      <p class="dmg-hint">いちばん大きい人の全部に、2番目の2分の1、3番目と4番目の12分の1ずつを足します。会心は1人ずつ別に発生します。</p>
    </details>`;
}

/** el は、操作した欄 */
function renderResults(el) {
  const { char, data, input } = current;
  const results = calculate();
  const { hits, reactions, specials } = results;
  $('dmgSheet').innerHTML = sheetHTML(current);
  $('dmgTeamStats').innerHTML = teamTableHTML();
  updateMates();
  const types = Object.keys(TYPE_NAMES).filter(type => hits.some(h => groupOf(h) === TYPE_NAMES[type]));
  const extras = hits.filter(h => groupOf(h) === EXTRA_NAME);
  const gear   = hits.filter(h => groupOf(h) === GEAR_NAME);
  const gifts  = hits.filter(h => groupOf(h) === GIFT_NAME);
  const locked = [...new Set(data.hits.filter(h => h.cons > input.constellation && (h.upgrade ?? input.upgraded) === input.upgraded).map(h => `第${h.cons}重`))].sort();

  $('dmgResult').innerHTML = `
    ${types.map(type => `
      <section class="dmg-panel">
        <div class="dmg-result__head">
          <h2 class="section-title">${TYPE_NAMES[type]}</h2>
          ${levelKey(type) && maxOf(type) > 1 ? `<span class="dmg-level">天賦Lv.${levelOf(type)}</span>` : ''}
        </div>
        ${resultTable('攻撃', hits.filter(h => groupOf(h) === TYPE_NAMES[type]))}
      </section>`).join('')}
    ${extras.length || locked.length ? `
      <section class="dmg-panel">
        <h2 class="section-title">${EXTRA_NAME}</h2>
        ${extras.length ? resultTable('攻撃', extras) : ''}
        ${locked.length ? `<p class="dmg-hint">命ノ星座の${locked.join('、')}を解放すると、ここに攻撃が増えます。</p>` : ''}
      </section>` : ''}
    ${gifts.length ? `
      <section class="dmg-panel">
        <h2 class="section-title">${GIFT_NAME}</h2>
        ${resultTable('攻撃', gifts)}
        <p class="dmg-hint">${char.name}の攻撃が命中すると出て、${char.name}が与えたダメージになります。</p>
      </section>` : ''}
    ${gear.length ? `
      <section class="dmg-panel">
        <h2 class="section-title">${GEAR_NAME}</h2>
        ${resultTable('攻撃', gear)}
        <p class="dmg-hint">発動1回分の物理ダメージです。通常攻撃や元素スキルなどのダメージバフは乗りません。</p>
      </section>` : ''}
    ${specials.length ? `
      <section class="dmg-panel">
        <h2 class="section-title">月反応・星反応のダメージ</h2>
        ${resultTable('反応', specials.map(s => ({ ...s, key: `s${s.label}` })))}
        ${partnersHTML(specials)}
      </section>` : ''}
    ${reactions.length ? `
      <section class="dmg-panel">
        <h2 class="section-title">反応だけのダメージ</h2>
        ${reactionTables(reactions)}
        <p class="dmg-hint">${char.name}が反応を起こしたときのダメージです。${reactions.some(r => r.damage.rate) ? '会心が発生するのは、仲間などの効果があるものだけです。' : '会心は発生しません。'}</p>
      </section>` : ''}
    <section class="dmg-panel dmg-notes">
      <h2 class="section-title">計算について</h2>
      <ul>
        <li>攻撃の名前を押すと、計算の内訳が見られます。</li>
        <li>数値は1ヒット分です。「×2回」は、同じダメージが2回当たる攻撃です。</li>
        <li>期待値は、会心率を考えた平均のダメージです。</li>
        <li>反応を選ぶと、対応する元素の攻撃すべてに反応が乗ったダメージになります。実際には、反応しないヒットもあります。</li>
        <li>武器、聖遺物、天賦、命ノ星座の効果は、「スキル」で選んだものだけが入ります。</li>
        <li>命ノ星座の数を変えると、「スキルLv.+3」の分も天賦レベルに入ります。</li>
        ${isAuto() ? '' : '<li>「攻撃力+20%」のような割合の効果は、キャラと武器がLv.90のときの基礎値で計算しています。</li>'}
        <li>仲間のバフは、「編成」で選んだ仲間のものだけが入ります。同じ武器や聖遺物の効果は、重なるもの以外は1人分だけを計算します。</li>
        <li>月反応と星反応のダメージには、敵の防御力も、「元素ダメージ+○%」や「通常攻撃ダメージ+○%」のようなバフも関係しません。</li>
        <li>炎スライムへの炎元素のように、効かない元素や、状態によって変わる耐性は考えていません。</li>
        ${char.id === 'varka' ? '<li>「疾風怒濤」中などの2本の剣の攻撃は、どちらが風元素かを確認できていません。「元素変化・拡散の元素」で風と対応元素を切り替えて見てください。</li>' : ''}
        ${data.skipped.length ? `<li>まだ計算できない攻撃: ${data.skipped.join('、')}</li>` : ''}
      </ul>
    </section>`;
  const star = polestarOf();
  if (star !== null && $('dmgPolestar')) {
    const { factor, bonus, physical } = DamageCore.polestar(Math.max(0, star));
    $('dmgPolestar').textContent = star < 0 ? '星電導のダメージは、係数を1として計算します。'
      : `星電導の係数${factor.toFixed(2)}、氷・雷元素ダメージ+${Math.round(bonus * 100)}%、敵の物理耐性-${physical * 100}%として計算します。`;
  }
  DamageBar.update(results, el);

  $('dmgResistance').hidden = input.enemy !== 'custom';
  const foe = enemies.find(e => e.name === input.enemy);
  $('dmgResText').textContent = foe
    ? `耐性: ${ELEMENT_ORDER.map(e => `${ELEMENT_NAMES[e]}${Math.round(foe.res[e] * 100)}%`).join('、')}` : '';
}
