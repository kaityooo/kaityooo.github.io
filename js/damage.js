/**
 * damage.js — ダメージ計算ページ
 * ============================================================
 * 画面の枠、入力欄、保存、キャラの切り替え。能力値は、レベルと装備から自動で計算するか、ゲームのキャラ画面の数値を入力してもらう。
 * 計算は js/damage-calc.js（画面には触らない）、編成と仲間の画面は js/damage-team.js、自分で足すバフとデバフは js/damage-buffs.js。
 * ダメージの表は js/damage-result.js、画面の下にいつも出すダメージは js/damage-bar.js。
 * 倍率と、固有天賦・命ノ星座の効果は data/damage/{id}.json、敵の耐性は data/enemies.json、武器と聖遺物の効果は data/gear.json
 * （すべて tools/update-damage.js で生成）。
 * 入力した内容は、キャラごとにブラウザへ保存する。
 * ============================================================
 */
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
const UPGRADE_NAMES = { hexerei: '魔導', oracle: '魔女の諭示', traveler: '旅人の強化' }; // 任務で解放される効果（キャラ詳細ページと同じ）

const $ = id => document.getElementById(id);
const elementIcon = element => (element === 'physical' ? ''
  : `<img src="images/elements/${element}.webp" alt="${ELEMENT_NAMES[element]}" class="dmg-element">`);

document.addEventListener('DOMContentLoaded', async () => {
  const wanted = new URLSearchParams(location.search).get('id') || load('gw_damage_last');
  preloadTeam(wanted);
  try {
    const [list, foes, gear, { characters: ids }] = await Promise.all(['characters', 'enemies', 'gear', 'index'].map(name => fetchJSON(`data/${name}.json`)));
    const known = new Set(list.characters.map(c => c.id));
    // 手書きのキャラ（夜蘭など）は一覧用の要約に無いので、1人ずつ取得する
    const rest = await Promise.all(ids.filter(id => !known.has(id)).map(id => fetchJSON(`data/${id}.json`)));
    characters = [...list.characters, ...rest];
    enemies    = foes.enemies;
    ({ weapons, sets, stages } = gear);
    const finder = list => { const byId = new Map(list.map(x => [x.id, x])); return id => byId.get(id); };
    [characterOf, setOf, weaponById] = [characters, sets, weapons].map(finder);
    ArtifactUI.init({ sets, names: Object.fromEntries(characters.map(c => [c.id, c.name])) });
  } catch (e) {
    console.error('[damage.js]', e);
    showItemError($('dmgContent'), 'データを読み込めませんでした');
    return;
  }
  DamageBuffs.migrate();
  migrateMates();
  buildPage();
  await selectCharacter(characterOf(wanted) ? wanted : characters[0].id);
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

/** 画面の枠。中身は renderInputs と renderResults で入れる */
function pageHTML() {
  const byGroup = ['ボス', '精鋭', '普通の敵'].map(group => ({
    label: group, items: enemies.filter(e => e.group === group).map(e => [e.name, e.name]),
  }));

  return `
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
}

/** 画面の中のボタン。入力欄を変えたときは onInput */
function onClick(e) {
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
}

function buildPage() {
  $('dmgContent').innerHTML = pageHTML();
  $('dmgInput').addEventListener('input', onInput);
  // つまみの中には、動かし終わってから計算するものがある（onInput）
  $('dmgInput').addEventListener('change', e => { if (e.target.type === 'range' && STRUCTURAL.includes(e.target.dataset.key)) onInput(e); });
  $('dmgContent').addEventListener('toggle', e => {
    if (current && e.target.dataset.fold) current.folds[e.target.open ? 'add' : 'delete'](e.target.dataset.fold);
  }, true);
  $('dmgContent').addEventListener('click', onClick);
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

/** 最初に出すキャラと仲間のデータを、一覧と同時に読み込み始める。無いキャラのことは、selectCharacter が決める */
function preloadTeam(id) {
  if (!/^\w+$/.test(id || '')) return;
  [id, ...(load(`gw_damage_${id}`)?.team || [])].filter(Boolean).forEach(member => characterData(member).catch(() => {}));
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
      $('dmgError').textContent = `${characterOf(id).name}のデータを読み込めませんでした。電波の状態を確かめて、もう一度選んでください。`;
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
    <p class="dmg-hint">セット: ${[input.set1, input.set2].map(id => setOf(id)?.name).filter(Boolean).join('、') || 'なし'}</p>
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
