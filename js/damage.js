/**
 * damage.js — ダメージ計算ページ
 * ============================================================
 * 能力値はゲームのキャラ画面の数値を入力してもらい、攻撃1ヒットごとのダメージを出す。
 * 倍率は data/damage/{id}.json、敵の耐性は data/enemies.json（どちらも tools/update-damage.js で生成）。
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
  { key: 'bonus',      percent: true }, // 名前はキャラの元素で変わる
  { key: 'convertedBonus', percent: true },
  { key: 'physicalBonus',  label: '物理ダメージ', percent: true },
];
const BUFF_FIELDS = [
  { key: 'extraBonus',    label: 'ダメージバフの追加', percent: true, note: '「通常攻撃ダメージ+30%」「与えるダメージ+20%」など' },
  { key: 'flat',          label: '固定値の加算', note: '「ダメージが攻撃力の○%分アップ」など。1ヒットに足す値' },
  { key: 'reactionBonus', label: '反応ダメージのバフ', percent: true, note: '「蒸発反応ダメージ+15%」など' },
  { key: 'resDown',       label: '敵の耐性ダウン', percent: true, note: '「元素耐性-40%」など' },
  { key: 'defDown',       label: '敵の防御力ダウン', percent: true, max: 100 },
  { key: 'defIgnore',     label: '敵の防御力を無視', percent: true, max: 100 },
];
const ENEMY_DEFAULT = { enemyLevel: 100, enemy: '', resistance: 10 };

const $ = id => document.getElementById(id);
const elementIcon = element => (element === 'physical' ? ''
  : `<img src="images/elements/${element}.webp" alt="${ELEMENT_NAMES[element]}" class="dmg-element">`);

let characters, enemies;
let current; // { char, data, element, input } 表示中のキャラと入力内容

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const [list, foes] = await Promise.all([fetchJSON('data/characters.json'), fetchJSON('data/enemies.json')]);
    const known = new Set(list.characters.map(c => c.id));
    // 手書きのキャラ（夜蘭など）は一覧用の要約に無いので、1人ずつ取得する
    const ids  = (await fetchJSON('data/index.json')).characters;
    const rest = await Promise.all(ids.filter(id => !known.has(id)).map(id => fetchJSON(`data/${id}.json`)));
    characters = [...list.characters, ...rest];
    enemies    = foes.enemies;
  } catch (e) {
    console.error('[damage.js]', e);
    showItemError($('dmgContent'), 'データを読み込めませんでした');
    return;
  }
  const wanted = new URLSearchParams(location.search).get('id') || load('gw_damage_last');
  buildPage();
  await selectCharacter(characters.some(c => c.id === wanted) ? wanted : characters[0].id);
});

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

function fieldHTML({ key, label, percent, note, min = 0, max }) {
  return `
    <label class="dmg-field">
      <span class="dmg-field__label">${label}</span>
      <span class="dmg-field__box">
        <input type="number" inputmode="decimal" step="any" min="${min}" ${max ? `max="${max}"` : ''} data-key="${key}" class="dmg-input">
        ${percent ? '<span class="dmg-field__unit">%</span>' : ''}
      </span>
      ${note ? `<span class="dmg-field__note">${note}</span>` : ''}
    </label>`;
}

const selectHTML = (key, label, inner) => `
  <label class="dmg-field dmg-field--wide">
    <span class="dmg-field__label">${label}</span>
    <select class="dmg-input dmg-select" data-key="${key}">${inner}</select>
  </label>`;

function buildPage() {
  const byElement = ELEMENT_ORDER.filter(e => e !== 'physical').map(e => ({
    label: `${ELEMENT_NAMES[e]}元素`,
    items: characters.filter(c => c.element === e).map(c => [c.id, c.name]),
  }));
  const byGroup = ['ボス', '精鋭', '普通の敵'].map(group => ({
    label: group, items: enemies.filter(e => e.group === group).map(e => [e.name, e.name]),
  }));

  $('dmgContent').innerHTML = `
    <nav class="section-tabs dmg-tabs" aria-label="ページ内の移動">
      <button type="button" class="section-tab" data-to="dmgInput">入力</button>
      <button type="button" class="section-tab" data-to="dmgResult">結果</button>
    </nav>
    <div class="dmg-layout">
      <form class="dmg-inputs" id="dmgInput" autocomplete="off">
        <section class="dmg-panel">
          <div class="dmg-char">
            <a class="dmg-char__image" id="dmgCharLink"></a>
            <label class="dmg-field">
              <span class="dmg-field__label">キャラクター</span>
              <select class="dmg-input dmg-select" id="dmgChar">${options(byElement)}</select>
            </label>
          </div>
        </section>
        <section class="dmg-panel">
          <h2 class="section-title">能力値</h2>
          <p class="dmg-hint">ゲームのキャラ画面の「詳細情報」に出ている数値を入力してください。武器と聖遺物の常時効果は、この数値に含まれています。胡桃のように元素スキル中に攻撃力が上がるキャラは、上がった後の数値を入れてください。</p>
          <div class="dmg-fields" id="dmgStats"></div>
          <button type="button" class="dmg-reset" id="dmgReset">このキャラの入力を最初に戻す</button>
        </section>
        <section class="dmg-panel">
          <h2 class="section-title">元素反応</h2>
          <div class="dmg-fields" id="dmgReaction"></div>
        </section>
        <section class="dmg-panel">
          <h2 class="section-title">敵</h2>
          <div class="dmg-fields">
            ${selectHTML('enemy', '敵の種類', `<option value="">一般的な敵（耐性10%）</option>${options(byGroup)}<option value="custom">耐性を自分で入力</option>`)}
            ${fieldHTML({ key: 'enemyLevel', label: '敵のLv.', min: 1, max: 200 })}
            <div id="dmgResistance">${fieldHTML({ key: 'resistance', label: '敵の耐性', percent: true, min: -500 })}</div>
          </div>
          <p class="dmg-hint" id="dmgResText"></p>
        </section>
        <details class="dmg-panel" id="dmgBuffs">
          <summary class="section-title">条件付きのバフとデバフ</summary>
          <p class="dmg-hint">キャラ画面の数値に出ない効果だけを足してください。</p>
          <div class="dmg-fields dmg-fields--notes">${BUFF_FIELDS.map(fieldHTML).join('')}</div>
        </details>
      </form>
      <div class="dmg-results" id="dmgResult"></div>
    </div>`;

  $('dmgInput').addEventListener('submit', e => e.preventDefault());
  $('dmgInput').addEventListener('input', onInput);
  $('dmgResult').addEventListener('change', onInput); // 天賦レベル
  $('dmgChar').addEventListener('change', e => selectCharacter(e.target.value));
  $('dmgReset').addEventListener('click', () => {
    save(`gw_damage_${current.char.id}`, null);
    selectCharacter(current.char.id);
  });
  initTabs();
}

function initTabs() {
  const tabs = [...document.querySelectorAll('.dmg-tabs .section-tab')];
  tabs.forEach(tab => tab.addEventListener('click', () => $(tab.dataset.to).scrollIntoView()));
  const mark = () => {
    const onResult = $('dmgResult').getBoundingClientRect().top < innerHeight / 2;
    tabs.forEach((tab, i) => {
      const active = (i === 1) === onResult;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-current', String(active));
    });
  };
  addEventListener('scroll', mark, { passive: true });
  mark();
}

/* ── キャラの切り替え ── */
let request = 0;
async function selectCharacter(id) {
  const mine = ++request;
  try {
    const [char, data] = await Promise.all([fetchJSON(`data/${id}.json`), fetchJSON(`data/damage/${id}.json`)]);
    if (mine !== request) return; // 読み込み中に別のキャラを選んだとき
    const has = element => data.hits.some(h => h.element === element);
    current = {
      char, data,
      hasPhysical:  has('physical') || has('infusable'),
      hasInfusable: has('infusable'),
      hasConverted: has('converted'),
      usesStat: stat => data.hits.some(h => h.terms.some(([name]) => name === stat)),
      input: { ...defaults(char), ...load('gw_damage_enemy'), ...load(`gw_damage_${id}`) },
    };
  } catch (e) {
    if (mine !== request) return;
    console.error('[damage.js]', e);
    current = null;
    showItemError($('dmgResult'), 'キャラのデータを読み込めませんでした');
    return;
  }
  save('gw_damage_last', id);
  history.replaceState(null, '', `?id=${id}`);
  document.title = `${current.char.name}のダメージ計算 — 原神 Wiki`;
  renderInputs();
  renderResults();
}

/** Lv.90、武器と聖遺物なしの能力値 */
function defaults({ stats, element }) {
  const input = {
    level: 90, hp: stats.baseHP, atk: stats.baseATK, def: stats.baseDEF, em: 0, critRate: 5, critDamage: 50,
    bonus: 0, convertedBonus: 0, physicalBonus: 0,
    normalLevel: 10, skillLevel: 10, burstLevel: 10,
    reaction: '', infused: false, converted: 'pyro', ...ENEMY_DEFAULT,
    ...Object.fromEntries(BUFF_FIELDS.map(f => [f.key, 0])),
  };
  const add = (name, text) => {
    const value = parseFloat(text);
    const base  = { HP: 'hp', 攻撃力: 'atk', 防御力: 'def' }[name];
    const plain = {
      元素熟知: 'em', 会心率: 'critRate', 会心ダメージ: 'critDamage', 物理ダメージ: 'physicalBonus',
      [`${ELEMENT_NAMES[element]}元素ダメージ`]: 'bonus',
    }[name];
    if (base) input[base] = Math.round(input[base] * (1 + value / 100));
    else if (plain) input[plain] = Math.round((input[plain] + value) * 10) / 10;
  };
  add(stats.ascensionStat, stats.ascensionValue);
  if (stats.specialStat) add(stats.specialStat, stats.specialValue);
  return input;
}

/* ── 入力欄 ── */
function renderInputs() {
  const { char, input } = current;
  const own = ELEMENT_NAMES[char.element];
  if (input.enemy !== 'custom' && !enemies.some(e => e.name === input.enemy)) input.enemy = ''; // 一覧から消えた敵
  $('dmgChar').value = char.id;
  $('dmgCharLink').href = `character.html?id=${char.id}`;
  $('dmgCharLink').setAttribute('aria-label', `${char.name}の詳細を見る`);
  $('dmgCharLink').innerHTML = itemImageHTML(char.image, '', '👤');

  const shown = {
    hp: current.usesStat('hp'), atk: current.usesStat('atk'), def: current.usesStat('def'),
    convertedBonus: current.hasConverted, physicalBonus: current.hasPhysical,
  };
  const labels = { bonus: `${own}元素ダメージ`, convertedBonus: '変化した元素のダメージ' };
  $('dmgStats').innerHTML = STAT_FIELDS.filter(f => shown[f.key] !== false)
    .map(f => fieldHTML({ ...f, label: f.label || labels[f.key] })).join('');

  const elements  = [char.element, ...(current.hasConverted ? CONVERTIBLE : [])];
  const reactions = Object.entries(DamageCore.REACTIONS)
    .filter(([, r]) => elements.some(e => (r.amplify || r.additive)[e]));
  if (!reactions.some(([id]) => id === input.reaction)) input.reaction = '';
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
  ].join('');

  document.querySelectorAll('#dmgInput [data-key]').forEach(el => {
    const value = input[el.dataset.key];
    if (el.type === 'checkbox') el.checked = value;
    else el.value = value;
  });
  $('dmgBuffs').open = BUFF_FIELDS.some(f => input[f.key]);
}

function onInput(e) {
  const { key } = e.target.dataset;
  if (!key || !current) return;
  const { input, char } = current;
  if (e.target.type === 'checkbox') input[key] = e.target.checked;
  else if (e.target.type === 'number' || key.endsWith('Level')) {
    // 入力の途中で空になったときは 0 として計算する（レベルは下の limit で範囲に収める）
    input[key] = Number(e.target.value) || 0;
  } else input[key] = e.target.value;

  const { enemy, enemyLevel, resistance, ...own } = input;
  save('gw_damage_enemy', { enemy, enemyLevel, resistance }); // 敵はキャラを変えても引き継ぐ
  save(`gw_damage_${char.id}`, own);
  renderResults(key);
}

/* ── 計算 ── */
const limit = (value, min, max) => Math.min(max, Math.max(min, value));

/** 天賦レベルを選ぶ種類。特殊ダッシュとジャンプのレベルは、元素スキルなどと別に上げられないので Lv.1 の値だけを使う */
const levelKey = type => ({ normal: 'normalLevel', skill: 'skillLevel', burst: 'burstLevel' }[type]);
const maxOf    = type => Math.max(1, ...current.data.hits.filter(h => h.type === type)
  .flatMap(h => h.terms.map(([, values]) => values.length)));
const levelOf  = type => (levelKey(type) ? limit(current.input[levelKey(type)], 1, maxOf(type)) : 1);
const at       = (values, type) => values[Math.min(levelOf(type), values.length) - 1];

function elementOf(hit) {
  const { char, input } = current;
  if (hit.element === 'infusable') return input.infused ? char.element : 'physical';
  if (hit.element === 'converted') return input.converted;
  return hit.element || char.element;
}

function resistanceOf(element) {
  const { enemy, resistance, resDown } = current.input;
  const foe  = enemies.find(e => e.name === enemy);
  const base = foe ? foe.res[element] : enemy === 'custom' ? resistance / 100 : 0.1;
  return base - resDown / 100;
}

function calculate() {
  const { input, data, char } = current;
  const pct   = key => input[key] / 100;
  const stats = {
    level: limit(input.level, 1, 100), hp: input.hp, atk: input.atk, def: input.def, em: Math.max(0, input.em),
    critRate: pct('critRate'), critDamage: pct('critDamage'),
  };
  const env = {
    enemyLevel: limit(input.enemyLevel, 1, 200), defDown: pct('defDown'), defIgnore: pct('defIgnore'),
    flat: input.flat, reaction: input.reaction, reactionBonus: pct('reactionBonus'),
  };
  const bonusOf = element => {
    if (element === char.element) return pct('bonus');
    return element === 'physical' ? pct('physicalBonus') : pct('convertedBonus');
  };

  const hits = data.hits.map(hit => {
    const element = elementOf(hit);
    const scale   = hit.scale ? at(hit.scale.values, hit.scale.type) : 1;
    return {
      ...hit, element,
      damage: DamageCore.hitDamage({
        element,
        terms: hit.terms.map(([stat, values]) => [stat, at(values, hit.type) * scale]),
        bonus: bonusOf(element) + pct('extraBonus'),
      }, stats, { ...env, resistance: resistanceOf(element) }),
    };
  });
  const reactions = DamageCore.TRANSFORMATIVE
    .filter(r => r.by.includes(char.element) || (r.name === '氷砕き' && char.weapon === 'claymore'))
    .map(r => {
      const element = r.element === 'converted' ? input.converted : r.element;
      return { name: r.name, element, damage: DamageCore.reactionDamage(r, stats, { ...env, resistance: resistanceOf(element) }) };
    });
  return { hits, reactions };
}

/* ── 結果 ── */
const number = v => Math.max(0, Math.round(v)).toLocaleString('ja-JP');

function resultRow({ label, element, times, damage }) {
  return `
    <tr>
      <th scope="row">${elementIcon(element)}${label}${times ? `<span class="dmg-times">×${times}回</span>` : ''}</th>
      <td>${number(damage.normal)}</td>
      <td class="dmg-crit">${number(damage.crit)}</td>
      <td>${number(damage.average)}</td>
    </tr>`;
}

function renderResults(changedKey) {
  const { char, data, input } = current;
  const { hits, reactions } = calculate();
  const types = Object.keys(TYPE_NAMES).filter(type => hits.some(h => h.type === type));

  // 天賦レベルを変えたときに、選択欄から操作が外れないようにする
  const focused = $('dmgResult').contains(document.activeElement) && changedKey;
  $('dmgResult').innerHTML = `
    ${types.map(type => `
      <section class="dmg-panel">
        <div class="dmg-result__head">
          <h2 class="section-title">${TYPE_NAMES[type]}</h2>
          ${levelKey(type) ? `
          <label class="dmg-level">天賦Lv.
            <select class="dmg-input dmg-select" data-key="${levelKey(type)}">
              ${Array.from({ length: maxOf(type) }, (_, i) => `<option${i + 1 === levelOf(type) ? ' selected' : ''}>${i + 1}</option>`).join('')}
            </select>
          </label>` : ''}
        </div>
        <table class="dmg-table">
          <thead><tr><th>攻撃</th><th>会心なし</th><th>会心</th><th>期待値</th></tr></thead>
          <tbody>${hits.filter(h => h.type === type).map(resultRow).join('')}</tbody>
        </table>
      </section>`).join('')}
    ${reactions.length ? `
      <section class="dmg-panel">
        <h2 class="section-title">反応だけのダメージ</h2>
        <table class="dmg-table dmg-table--reaction">
          <tbody>${reactions.map(r => `<tr><th scope="row">${elementIcon(r.element)}${r.name}</th><td>${number(r.damage)}</td></tr>`).join('')}</tbody>
        </table>
        <p class="dmg-hint">${char.name}が反応を起こしたときのダメージです。会心は発生しないものとして計算しています。</p>
      </section>` : ''}
    <section class="dmg-panel dmg-notes">
      <h2 class="section-title">計算について</h2>
      <ul>
        <li>数値は1ヒット分です。「×2回」は、同じダメージが2回当たる攻撃です。</li>
        <li>期待値は、会心率を考えた平均のダメージです。</li>
        <li>反応を選ぶと、対応する元素の攻撃すべてに反応が乗ったダメージになります。実際には、反応しないヒットもあります。</li>
        <li>武器、聖遺物、固有天賦、命ノ星座の条件付きの効果は自動では入りません。「条件付きのバフとデバフ」に入力してください。</li>
        <li>炎スライムへの炎元素のように、効かない元素や、状態によって変わる耐性は考えていません。</li>
        ${char.id === 'varka' ? '<li>「疾風怒濤」中などの2本の剣の攻撃は、どちらが風元素かを確認できていません。「元素変化・拡散の元素」で風と対応元素を切り替えて見てください。</li>' : ''}
        ${data.skipped.length ? `<li>まだ計算できない攻撃: ${data.skipped.join('、')}</li>` : ''}
      </ul>
    </section>`;
  if (focused) $('dmgResult').querySelector(`[data-key="${changedKey}"]`)?.focus();

  $('dmgResistance').hidden = input.enemy !== 'custom';
  const foe = enemies.find(e => e.name === input.enemy);
  $('dmgResText').textContent = foe
    ? `耐性: ${ELEMENT_ORDER.map(e => `${ELEMENT_NAMES[e]}${Math.round(foe.res[e] * 100)}%`).join('、')}` : '';
}
