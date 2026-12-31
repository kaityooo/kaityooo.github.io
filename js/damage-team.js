/**
 * damage-team.js — ダメージ計算ページの「編成」の画面と、仲間の入力（js/damage.js より先に読み込む）
 * ============================================================
 * 仲間のレベルや装備は、そのキャラ自身のページの入力（gw_damage_{id}）と同じもの。変えるときは、そのキャラに切り替える（viewMember）。
 * 仲間としての設定（gw_damage_mate_{id}）には、拡散の元素、自分で入力した能力値、反応に加わるかだけを保存する。効果のオンオフは、本人のページの入力と共通。
 * 仲間の能力値と、チームの効果の計算は js/damage-team-calc.js。
 * ============================================================
 */
const MATE_SLOTS = [0, 1, 2];
const MATE_STATS = [
  { key: 'hp', label: 'HP上限' }, { key: 'atk', label: '攻撃力' }, { key: 'def', label: '防御力' }, { key: 'em', label: '元素熟知' },
  { key: 'critRate', label: '会心率', percent: true }, { key: 'er', label: '元素チャージ効率', percent: true },
  { key: 'critDamage', label: '会心ダメージ', percent: true },
];
const nameOf   = id => characterOf(id)?.name || id;
/** キャラの顔のアイコン */
const faceOf   = (char, alt = '') => itemImageHTML(char?.image.replace('images/', 'images/small/'), alt, '👤');
const faceHTML = char => `<span class="team-icon">${faceOf(char)}</span>`;

/* ── 仲間の読み込みと保存 ── */
const mateKey = id => `gw_damage_mate_${id}`;

/** キャラのページの入力。saved は保存した内容。まだ入力していないキャラは、初めて開いたときと同じ装備にする */
function buildOf(char, data, saved) {
  const start = { ...defaults(char), ...DamagePanel.defaults(data, char.element) };
  // 自動の計算や初期値の設定ができる前に保存した内容は、そのときの決まりのまま使う
  if (saved) return { ...start, statMode: 'manual', effectStart: true, ...saved };
  raiseLevels(start, data, 0, start.constellation); // 設定の天賦レベルは、命ノ星座で上がる前の値
  wearOwned(start, char.id);
  return start;
}

/** 仲間の計算に使う入力。own は本人のページの入力、extra は仲間としての設定 */
const mateInput = (own, extra) => ({ ...own, spread: '', typed: {}, ...extra });

/** read は、保存した内容を読む関数。保存したチームを計算するときは、そのチームの内容から読む（js/damage-saved.js） */
async function loadMate(id, index, read = load) {
  if (!id || !characterOf(id)) return null;
  const [char, data] = await characterData(id);
  const own = buildOf(char, data, read(`gw_damage_${id}`));
  return { index, char, data, own, input: mateInput(own, read(mateKey(id))) };
}

/** 選んだ仲間を読み込む。読み込めなかった仲間は外す */
async function loadMates(ids, mainId, read) {
  const mates = await Promise.all(MATE_SLOTS.map(i => (ids[i] && ids[i] !== mainId && ids.indexOf(ids[i]) === i
    ? loadMate(ids[i], i, read).catch(e => { console.error('[damage-team.js]', e); return null; }) : null)));
  return mates.filter(Boolean);
}

/** 仲間としての設定の名前。ほかは、本人のページの入力 */
const MATE_KEYS = ['spread', 'typed', 'apart']; // apart は、月反応と星反応に加わらない印
/** 仲間としての設定を変える */
function saveMate(mate, values) {
  Object.assign(mate.input, values);
  mate.sheet = null; // 能力値を計算し直す
  save(mateKey(mate.char.id), { ...load(mateKey(mate.char.id)), ...values });
}
/** 仲間の、本人のページの入力を変える。効果のオンオフは、どのキャラの画面で変えても同じになるように、ここに保存する */
function saveMateBuild(mate, values) {
  Object.assign(mate.input, values);
  mate.sheet = null;
  const { id } = mate.char;
  const own  = Object.fromEntries(Object.entries(splitInput(mate.input).own).filter(([key]) => !MATE_KEYS.includes(key)));
  save(`gw_damage_${id}`, { ...(load(`gw_damage_${id}`) || own), ...values });
}

/** 仲間としての設定に、レベルや装備、効果のオンオフも入っていたころの内容を、本人のページの入力に移す。どちらも直した内容を返す */
function splitOldMate(id, build, mate) {
  const moved = ['constellation', 'rank', 'weapon', 'upgraded', 'normalLevel', 'skillLevel', 'burstLevel'].filter(key => key in (mate || {}) && mate[key] !== '');
  const typed = Object.fromEntries(MATE_STATS.filter(({ key }) => key in (mate || {})).map(({ key }) => [key, mate[key]]));
  if (!moved.length && !Object.keys(typed).length && !mate?.set1 && !mate?.effects) return [build, mate];
  if (!build && !moved.length && !mate.set1 && !Object.keys(mate.effects || {}).length) return [build, onlyMateKeys(mate, typed)];
  const own = build ? { ...build } : { statMode: 'auto', effectStart: Defaults.get().effectStart, artSource: 'standard' };
  if (!build) wearOwned(own, id);
  moved.forEach(key => { own[key] = mate[key]; });
  if (mate.set1 && !usesEquip(own)) Object.assign(own, { set1: mate.set1, set2: '' });
  if (mate.effects) own.effects = { ...own.effects, ...mate.effects };
  return [own, onlyMateKeys(mate, typed)];
}
const onlyMateKeys = (mate, typed) => ({
  ...Object.fromEntries(Object.entries(mate).filter(([key]) => MATE_KEYS.includes(key))), ...(Object.keys(typed).length && { typed: { ...typed, ...mate.typed } }),
});
function migrateMates() {
  characters.forEach(({ id }) => {
    const [build, mate] = [load(`gw_damage_${id}`), load(mateKey(id))];
    const [own, extra]  = splitOldMate(id, build, mate);
    if (extra === mate) return;
    save(`gw_damage_${id}`, own);
    save(mateKey(id), extra);
  });
  const teams = load('gw_teams');
  if (!teams) return;
  let changed = false;
  teams.forEach(t => t.members.forEach(id => {
    const [own, extra] = splitOldMate(id, t.builds[id], t.mates?.[id]);
    if (extra === t.mates?.[id]) return;
    t.builds[id] = own;
    t.mates[id] = extra;
    changed = true;
  }));
  if (changed) save('gw_teams', teams);
}

/* ── 画面 ── */
const mateSelect = (mate, key, label, inner) => `
  <label class="dmg-field dmg-field--wide">
    <span class="dmg-field__label">${label}</span>
    <select class="dmg-input dmg-select" data-mate="${mate.index}" data-key="${key}">${inner}</select>
  </label>`;
/** 選択欄の選択肢1つ。selected は、選んでいるものの value */
const optionHTML = (value, label, selected) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;

/** 仲間の効果の量を決めている能力値 */
function mateStats(mate) {
  const used = new Set(current.effects.filter(e => e.mate === mate).flatMap(e => e.buffs.map(DamageGear.sourceStat)));
  if (used.has('cr')) used.add('critRate');
  if (current.partners.some(p => p.mate === mate)) ['em', 'critRate', 'critDamage'].forEach(key => used.add(key));
  if (current.effects.some(e => e.src === '月兆・満照') && !mate.data.moonsign) used.add(MOONLIGHT[mate.char.element][0]);
  return MATE_STATS.filter(({ key }) => used.has(key));
}
/** 仲間の効果の量を決めている能力値を上げる効果。本人のものは、オンとオフを選べるようにする */
function boostsOf(mate) {
  const keys = new Set(mateStats(mate).map(({ key }) => key));
  mate.boosts.filter(e => !e.giver).flatMap(e => e.buffs).filter(b => b.from).forEach(b => { // 元素熟知から決まる攻撃力など
    const to = Object.keys(STAT_KEYS).find(key => STAT_KEYS[key].includes(b.to));
    if (keys.has(to) && STAT_KEYS[DamageGear.sourceStat(b)]) keys.add(DamageGear.sourceStat(b));
  });
  const targets = new Set([...keys].flatMap(key => STAT_KEYS[key]));
  return mate.boosts.filter(e => e.buffs.some(b => targets.has(b.to)));
}
/** 本人だけに効く、オンとオフを選ぶ効果。仲間に効く効果と同じ条件のものは、そちらの欄で選ぶ */
function selfRows(mate) {
  const reacts = current.partners.some(p => p.mate === mate) ? mate.reacts.filter(e => e.buffs.some(b => !isSheetBuff(b))) : []; // 月反応と星反応のダメージを上げるもの
  return [...reacts, ...boostsOf(mate).filter(e => !reacts.some(x => x.key === e.key))]
    .filter(e => !e.giver && e.gear !== 'team' && e.label && !current.effects.some(x => x.mate === mate && x.key === e.key)).map(e => ({ ...e, mate }));
}

const statText = (value, percent) => (percent ? `${(value * 100).toFixed(1)}` : number(value));
/** チームのほかの人や元素共鳴から受け取っているバフ。[どこから, 何が上がるか] の一覧 */
function receivedOf(member) {
  return member.boosts.filter(e => (!e.label || e.count) && (e.giver || e.gear === 'team')).map(e => {
    const gear = weaponById(e.gear) || setOf(e.gear);
    // ほかの元素のダメージバフは、受け取っても変わらないので出さない
    const text = e.buffs.filter(b => b.to !== 'mul' && (!CONVERTIBLE.concat('anemo', 'dendro', 'geo').includes(b.to) || b.to === member.char.element))
      .map(b => DamageGear.describe(b, b.lv ? e.levels[b.lv] : e.rank, (e.label && e.count) || e.max || 1, e.giver?.char.name)).filter(Boolean).join('、');
    return [`${e.giver ? `${e.giver.char.name}の` : ''}${gear ? `「${gear.name}」` : e.src}`, text];
  }).filter(([, text]) => text);
}

/* ── 4人のステータスの表 ── */
const TEAM_ROWS = [
  ['hp', 'HP'], ['atk', '攻撃力'], ['def', '防御力'], ['em', '元素熟知'], ['critRate', '会心率', true], ['critDamage', '会心ダメ', true], ['er', 'チャージ', true], ['bonus', '元素ダメ', true], ['dmg', '与ダメ', true],
];
/** 数値と、キャラ画面から増えた分 */
const gainText = (before, after, percent) => {
  const gain = after - before;
  if (Math.abs(gain) < (percent ? 0.05 : 0.5)) return '';
  return `${gain > 0 ? '+' : '-'}${percent ? `${Math.abs(gain).toFixed(1)}` : number(Math.abs(gain))}`;
};
function teamTableHTML() {
  if (!current.mates.length) return '';
  const { team } = current;
  const received = team.map(m => [m, receivedOf(m)]).filter(([, list]) => list.length);
  return `
    <section class="dmg-panel">
      <h3 class="section-title">4人のステータス（バフ込み）</h3>
      <p class="dmg-hint">小さい数字は、キャラ画面の数値から増えた分です。</p>
      <table class="dmg-table team-stats">
        <thead><tr><td></td>${team.map(({ char, index }) => {
          const face = `${faceHTML(char)}<span>${char.name}</span>`;
          return `<th scope="col">${index < 0 ? `<span class="team-stats__face is-active">${face}</span>`
            : `<button type="button" class="team-stats__face" data-face="${char.id}" aria-label="${char.name}に切り替える">${face}</button>`}</th>`;
        }).join('')}</tr></thead>
        <tbody>${TEAM_ROWS.filter(([key]) => key !== 'dmg' || team.some(m => m.after.dmg)).map(([key, label, percent]) => `
          <tr><th scope="row">${label}</th>${team.map(({ sheet, after }) => {
            const gain = key === 'dmg' ? '' : gainText(sheet[key], after[key], percent);
            return `<td>${percent ? `${after[key].toFixed(1)}%` : number(after[key])}${gain ? `<span class="team-stats__gain">${gain}</span>` : ''}</td>`;
          }).join('')}</tr>`).join('')}</tbody>
      </table>
      ${received.length ? `
        <details class="team-received" ${foldAttr('received')}>
          <summary>受け取っているバフを見る</summary>
          ${received.map(([{ char }, list]) => `
            <h3 class="dmg-effects__title">${char.name}</h3>
            <ul>${list.map(([from, text]) => `<li>${from}<span>${text}</span></li>`).join('')}</ul>`).join('')}
        </details>` : ''}
    </section>`;
}

/** 仲間のレベルと装備を1行にしたもの */
function mateSummary(mate) {
  const { input, sheet, gears } = mate;
  const typed = MATE_STATS.filter(({ key }) => isTyped(mate, key)).map(({ key, label, percent }) => `${label}は自分で入力した${number(input.typed[key])}${percent ? '%' : ''}`);
  const names = gears.filter(g => g.id !== 'char').map(g => {
    const weapon = weaponById(g.id);
    return weapon ? `${weapon.name}${weapon.single ? '' : `（精錬${input.rank}）`}` : `${setOf(g.id).name}${input.set2 || (usesEquip(input) && !equippedSets(input).four) ? '2' : '4'}セット`;
  });
  return [`Lv.${Math.round(sheet.level)}`, Number(input.constellation) ? `第${input.constellation}重` : '無凸', ...names, ...typed].join('、');
}

/** 仲間の効果のうち、いくつがオンか */
function effectCount(mate) {
  const effects = current.effects.filter(e => e.mate === mate);
  const on      = effects.filter(e => !e.label || countOf(e)).length;
  return effects.length === on ? `効果${on}件` : `効果${effects.length}件のうち${on}件オン`;
}

/** 仲間からもらう効果の欄。閉じているときは、名前と装備と効果の数だけの1行 */
function mateHTML(mate) {
  const { index, char } = mate;
  const effects = current.effects.filter(e => e.mate === mate);
  const stats   = mateStats(mate);
  const own     = selfRows(mate);
  const spreads = teamBuffsOf(mate.gears.flatMap(g => g.effects)).some(b => /^(conv|res\.converted)$/.test(b.to));
  current.rows.push(...own);
  return `
    <details class="dmg-mate__body" data-open="${index}" ${foldAttr(`mate:${char.id}`)}>
      <summary>
        ${faceHTML(char)}
        <span class="dmg-mate__line"><b>${char.name}</b><span class="dmg-mate__count" data-count="${index}">${effectCount(mate)}</span><span class="dmg-mate__now" data-summary="${index}">${mateSummary(mate)}</span></span>
      </summary>
      <h3 class="dmg-effects__title">${current.char.name}に与える効果</h3>
      <ul class="dmg-effects">${effects.map(effectRow).join('')}</ul>
      ${hintsHTML([!effects.length && `${current.char.name}のダメージに足す効果はありません。`])}
      ${spreads ? `<div class="dmg-fields">${mateSelect(mate, 'spread', '元素変化・拡散の元素', CONVERTIBLE.map(e => optionHTML(e, ELEMENT_NAMES[e], mate.converted)).join(''))}</div>` : ''}
      ${own.length ? `
        <h3 class="dmg-effects__title">${char.name}の能力値${current.partners.some(p => p.mate === mate) ? 'や反応のダメージ' : ''}を上げる効果</h3>
        <ul class="dmg-effects">${own.map(effectRow).join('')}</ul>` : ''}
      ${stats.length ? `
        <details class="dmg-mate__typed" data-typing="${index}" ${foldAttr(`typed:${char.id}`, current.folds.has(`typed:${char.id}`) || stats.some(({ key }) => isTyped(mate, key)))}>
        <summary>バフ込みの能力値を自分で入力する</summary>
        <p class="dmg-hint">自動の計算が実際と違うときに使います。空か0にすると、自動の計算に戻ります。</p>
        <div class="dmg-fields">${stats.map(({ key, label, percent }) => `
          <label class="dmg-field">
            <span class="dmg-field__label">${label}</span>
            <span class="dmg-field__box">
              <input type="number" inputmode="decimal" step="any" min="0" data-mate="${index}" data-typed="${key}" class="dmg-input" value="${isTyped(mate, key) ? mate.input.typed[key] : ''}" placeholder="自動 ${statText(mate.source[key], percent)}">
              ${percent ? '<span class="dmg-field__unit">%</span>' : ''}
            </span>
          </label>`).join('')}</div>
        </details>` : ''}
    </details>`;
}

/** 仲間の行と、自分で入力する欄の表示を、今の計算に合わせる */
function updateMates() {
  current.mates.forEach(mate => {
    const find = selector => $('dmgTeam').querySelector(selector);
    const summary = find(`[data-summary="${mate.index}"]`);
    if (!summary) return;
    summary.textContent = mateSummary(mate);
    find(`[data-count="${mate.index}"]`).textContent = effectCount(mate);
    MATE_STATS.forEach(({ key, percent }) => {
      const input = find(`[data-typed="${key}"][data-mate="${mate.index}"]`);
      if (input) input.placeholder = `自動 ${statText(mate.source[key], percent)}`;
    });
  });
}

/** 「スキル」の画面の、チームからもらう効果 */
function renderTeam() {
  const { mates, effects } = current;
  const shared = effects.filter(e => e.gear === 'team' && !e.hidden);
  current.rows = [...effects]; // 画面に出ている効果。仲間の本人だけに効く効果は、この後ろに足す
  $('dmgTeam').innerHTML = `
    ${mates.map(mate => `<div class="dmg-mate">${mateHTML(mate)}</div>`).join('')}
    ${shared.length ? `<h3 class="dmg-effects__title">チーム全体の効果</h3><ul class="dmg-effects">${shared.map(effectRow).join('')}</ul>` : ''}
    ${hintsHTML([!mates.length && '「編成」で仲間を選ぶと、仲間のバフを計算に入れます。元素共鳴は、4人そろうと加わります。'])}`;
  syncSlots();
  renderParty();
}

/* ── 編成 ── */
const SLOTS_KEY = 'gw_team_slots';
let slots = [];      // 画面に並べる4人。空いている枠は ''。表示中のキャラを切り替えても、並び順は変えない
let activeSlot = 0;  // 次に選んだキャラを入れる枠
let viewing = '';    // 表示中か、読み込んでいる途中のキャラ
let partyList;       // キャラのアイコンの一覧

function initParty() {
  const saved = load(SLOTS_KEY);
  if (Array.isArray(saved)) slots = saved;
  partyList = IconList.create($('dmgPartyList'), {
    items: characters.map(c => ({ id: c.id, name: c.name, image: c.image, attrs: `data-element="${c.element}"`, tags: { element: c.element, weapon: c.weapon } })),
    filters: [
      { type: 'element', label: '元素で絞り込む', options: ELEMENT_ORDER.filter(e => e !== 'physical').map(e => ({ value: e, name: `${ELEMENT_NAMES[e]}元素`, icon: `<img src="images/elements/${e}.webp" alt="">` })) },
      { type: 'weapon', label: '武器で絞り込む', options: WEAPON_TYPES },
    ],
    icon: '👤', isOpen: true, onPick: pickMember,
  });
  $('dmgParty').addEventListener('click', e => {
    const { pickSlot, pickRemove } = e.target.closest('button')?.dataset || {};
    if (pickSlot) { activeSlot = Number(pickSlot); renderParty(); }
    if (pickRemove) removeMember(Number(pickRemove));
    $('dmgParty').querySelector(`[data-pick-slot="${pickSlot || pickRemove}"]`)?.focus({ preventScroll: true });
  });
}

/** 並びを、計算に使っている4人に合わせる。同じ4人なら、並び順はそのまま */
function syncSlots() {
  const ids  = [current.char.id, ...current.input.team.filter(id => id !== current.char.id && characterOf(id))];
  const now  = slots.filter(Boolean);
  if (now.length !== ids.length || !ids.every(id => now.includes(id))) {
    slots = [...ids, '', '', ''].slice(0, FULL_TEAM);
    activeSlot = Math.max(0, slots.indexOf(''));
  }
  save(SLOTS_KEY, slots);
}

/** 読み込めなかった仲間を知らせる */
function showMissing() {
  const names = characters.filter(c => current.input.team.includes(c.id) && c.id !== current.char.id && !current.mates.some(m => m.char.id === c.id)).map(c => c.name);
  $('dmgError').textContent = names.length ? `${names.join('、')}のデータを読み込めなかったので、計算に入っていません。電波の状態を確かめて、ページを読み込み直してください。` : '';
}

/** 画面の上の顔の並びと、「編成」の4人の枠 */
function renderParty() {
  const { face } = document.activeElement.dataset;
  $('dmgFaces').innerHTML = slots.filter(Boolean).map(id => {
    const c = characterOf(id);
    return `<button type="button" class="pick-face${id === viewing ? ' is-active' : ''}" data-face="${id}" data-element="${c.element}" aria-pressed="${id === viewing}" aria-label="${c.name}">${faceOf(c)}</button>`;
  }).join('') + (slots.includes('') ? '<button type="button" class="pick-face" data-page="party" aria-label="仲間を足す"><span class="pick-plus" aria-hidden="true">＋</span></button>' : '');
  if (face) $('dmgFaces').querySelector(`[data-face="${face}"]`)?.focus({ preventScroll: true }); // 作り直しても、押した顔から続けられるようにする
  $('dmgParty').innerHTML = `
    <div class="pick-slots">${slots.map((id, i) => {
      const c = characterOf(id);
      return `
        <div class="pick-slot">
          <button type="button" class="pick-face${i === activeSlot ? ' is-active' : ''}" data-pick-slot="${i}"${c ? ` data-element="${c.element}"` : ''} aria-pressed="${i === activeSlot}" aria-label="${i + 1}人目: ${c ? c.name : '空き'}">${c ? itemImageHTML(c.image, '', '👤') : '<span class="pick-plus" aria-hidden="true">＋</span>'}</button>
          ${c && slots.filter(Boolean).length > 1 ? `<button type="button" class="pick-remove" data-pick-remove="${i}" aria-label="${c.name}を外す"><span aria-hidden="true">×</span></button>` : ''}
          <span class="pick-name">${c ? c.name : ''}</span>
        </div>`;
    }).join('')}</div>`;
  partyList.mark(slots);
}

/** 一覧のアイコンを押したとき。選んでいる枠に入れて、次の空いている枠に進む。もう選んでいるキャラなら外す */
function pickMember(id) {
  const at = slots.indexOf(id);
  if (at >= 0) { removeMember(at); return; }
  const out = slots[activeSlot];
  slots[activeSlot] = id;
  if (slots.includes('')) activeSlot = slots.indexOf('');
  applyTeam(out && out === viewing ? id : viewing);
}
function removeMember(at) {
  if (slots.filter(Boolean).length < 2) return; // 1人は残す
  const out = slots[at];
  slots[at] = '';
  activeSlot = at;
  applyTeam(out === viewing ? slots.find(Boolean) : viewing);
}
/** 同じチームのまま、ほかの1人を表示する */
function viewMember(id) {
  if (id !== viewing) applyTeam(id);
}

/** 並んでいる4人を計算に使う。main は表示するキャラ。変わったときは、そのキャラの入力に同じチームを入れてから開く */
async function applyTeam(main) {
  const team = [...slots.filter(id => id && id !== main), '', '', ''].slice(0, MATE_SLOTS.length);
  viewing = main;
  save(SLOTS_KEY, slots);
  renderParty();
  if (main === current.char.id) { await setMates(team); return; }
  saveInput();
  try {
    const [char, data] = await characterData(main);
    if (viewing !== main) return; // 読み込み中に選び直したとき
    save(`gw_damage_${main}`, { ...splitInput(buildOf(char, data, load(`gw_damage_${main}`))).own, team });
  } catch { slots = []; } // 読み込めなかったことは、selectCharacter が伝える。並びは、前の4人に戻す
  await selectCharacter(main);
}

/** 仲間を選び直したとき */
let mateRequest = 0;
async function setMates(team) {
  const mine = ++mateRequest;
  const page = current;
  request += 1; // 別のキャラを読み込んでいる途中なら、やめる
  page.input.team = team;
  saveInput();
  const mates = await loadMates(team, page.char.id);
  if (mine !== mateRequest || page !== current) return; // 読み込み中に選び直したとき
  page.mates = mates;
  showMissing();
  DamageBuffs.onTeamChange();
  saveInput();
  renderInputs();
  renderResults();
}
