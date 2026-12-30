/**
 * damage-team.js — ダメージ計算ページの「チーム」欄（js/damage.js より先に読み込む）
 * ============================================================
 * 仲間3人の装備や天賦のうち、チームやほかのキャラに効くもの（who が team か others の効果）と、
 * 元素共鳴、月兆・満照、極星フィールドの効果を集める。計算は js/damage-gear.js。
 * 仲間の設定は、変えたものだけをキャラごとにブラウザへ保存する。ほかは、そのキャラ自身のページで入力した内容を使う。
 * ============================================================
 */
const MATE_SLOTS = [0, 1, 2];
const FULL_TEAM  = 4;
const MATE_STATS = [
  { key: 'hp', label: 'HP上限' }, { key: 'atk', label: '攻撃力' }, { key: 'def', label: '防御力' }, { key: 'em', label: '元素熟知' },
  { key: 'critRate', label: '会心率', percent: true }, { key: 'er', label: '元素チャージ効率', percent: true },
];
/** 月兆・満照のとき、月兆キャラ以外が元素スキルか元素爆発を使うと、チームの月反応ダメージが上がる量 */
const MOONLIGHT = {
  pyro: ['atk', 100, 0.009], electro: ['atk', 100, 0.009], cryo: ['atk', 100, 0.009], hydro: ['hp', 1000, 0.006],
  geo: ['def', 100, 0.01], anemo: ['em', 100, 0.0225], dendro: ['em', 100, 0.0225],
};
const MOONLIGHT_MAX = 0.36;

const RESONANCES = {
  pyro:   [{ label: '炎元素の元素共鳴', shown: true, buffs: [['atk', 0.25]] }],
  hydro:  [{ label: '水元素の元素共鳴', shown: true, buffs: [['hp', 0.25]] }],
  cryo:   [{ label: '氷元素の影響を受けた敵や、凍結した敵', src: '氷元素の元素共鳴', buffs: [['cr', 0.15]] }],
  geo:    [
    { label: 'シールド状態か、近くに月籠がある', src: '岩元素の元素共鳴', buffs: [['dmg', 0.15]] },
    { label: '攻撃が命中した後', src: '岩元素の元素共鳴', buffs: [['res.geo', 0.2]] },
  ],
  dendro: [
    { label: '草元素の元素共鳴', shown: true, buffs: [['em', 50]] },
    { label: '燃焼・原激化・開花・月開花の後', src: '草元素の元素共鳴', buffs: [['em', 30]] },
    { label: '超激化・草激化・超開花・烈開花の後', src: '草元素の元素共鳴', buffs: [['em', 20]] },
  ],
};

/* ── 仲間の読み込みと保存 ── */
const mateKey = id => `gw_damage_mate_${id}`;

/** read は、保存した内容を読む関数。保存したチームを計算するときは、そのチームの内容から読む（js/damage-saved.js） */
async function loadMate(id, index, read = load) {
  if (!id || !characters.some(c => c.id === id)) return null;
  const [char, data] = await characterData(id);
  let saved = read(`gw_damage_${id}`);
  if (!saved) { // まだ入力していないキャラは、自分のページを初めて開いたときと同じ装備にする
    saved = { statMode: 'auto', effectStart: Defaults.get().effectStart };
    wearOwned(saved, id);
  }
  const { effects, set2, ...own } = saved;
  // 本人のページで能力値を自動で計算していれば、その結果を使う
  const panel = own.statMode === 'auto' && panelOf({ char, data, input: { ...defaults(char), ...DamagePanel.defaults(data, char.element), ...own, set2 } });
  const { base, level, raw, ...stats } = panel || {};
  // 登録した聖遺物を装備していれば、4つそろっているときだけ、チームに効くセットとして扱う
  const worn = usesEquip({ ...defaults(char), ...own, statMode: own.statMode }) && { set1: equippedSets(own).four || '' };
  const rounded = Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, Math.round(value * 10) / 10]));
  return {
    index, char, data, base, ownWeapon: own.weapon,
    input: { ...defaults(char), ...own, ...rounded, ...(set2 && { set1: '' }), ...worn, effects: {}, spread: '', effectStart: saved.effectStart ?? true, ...read(mateKey(id)) },
  };
}

/** 選んだ仲間を読み込む。読み込めなかった仲間は外す */
async function loadMates(ids, mainId, read) {
  const mates = await Promise.all(MATE_SLOTS.map(i => (ids[i] && ids[i] !== mainId && ids.indexOf(ids[i]) === i
    ? loadMate(ids[i], i, read).catch(e => { console.error('[damage-team.js]', e); return null; }) : null)));
  return mates.filter(Boolean);
}

function saveMate(mate, key, value) {
  mate.input[key] = value;
  save(mateKey(mate.char.id), { ...load(mateKey(mate.char.id)), [key]: value });
}

/* ── 仲間の効果 ── */
const isTeamBuff  = b => Boolean(b.who);
const teamBuffsOf = effects => effects.flatMap(e => e.buffs.filter(isTeamBuff));
/** 命ノ星座と、任務で解放される効果の設定で、使える効果や攻撃か */
const isUnlocked    = ({ cons = 0, until, upgrade }, input) => cons <= input.constellation && !(until <= input.constellation)
  && (upgrade === undefined || upgrade === input.upgraded);
const activeTalents = ({ data, input }) => data.effects.filter(e => isUnlocked(e, input));
const activeHits    = ({ data, input }) => data.hits.filter(h => isUnlocked(h, input));
const usesBaseAtk = mate => teamBuffsOf(activeTalents(mate)).some(b => [b.from, b.maxOf].includes('batk'));

/** 仲間に選べる武器。チームに効く効果を持つものだけ。基礎攻撃力を使うキャラ（ベネットなど）は全部 */
function mateWeapons(mate) {
  const all = usesBaseAtk(mate);
  return weapons.filter(w => w.type === mate.char.weapon && (all || teamBuffsOf(w.effects).length));
}
const teamSets = () => sets.filter(s => teamBuffsOf(s.four).length);

/** 仲間の基礎攻撃力。本人のページのレベルで計算し、武器を選び直していればレベル上限の武器にする */
function baseAtkOf({ char, base, input, ownWeapon }, weapon) {
  return base && ownWeapon === input.weapon ? base.atk : char.stats.baseATK + topAtk(weapon);
}

/** 仲間ごとの、効果の計算に使う装備の一覧 */
function mateGears(mates, char) {
  return mates.flatMap(mate => {
    const { input } = mate;
    const weapon = mateWeapons(mate).find(w => w.id === input.weapon);
    const set    = teamSets().find(s => s.id === input.set1);
    mate.weapon    = weapon;
    mate.converted = input.spread || (CONVERTIBLE.includes(char.element) ? char.element : CONVERTIBLE[0]);
    mate.source    = {
      hp: input.hp, atk: input.atk, def: input.def, em: input.em, er: input.er / 100,
      critRate: input.critRate / 100, critDamage: input.critDamage / 100,
      batk: baseAtkOf(mate, weapon || weapons.find(w => w.id === input.weapon)),
    };
    mate.levels = { normal: input.normalLevel, skill: input.skillLevel, burst: input.burstLevel };
    return [
      { id: 'char', effects: activeTalents(mate), mate },
      weapon && { id: weapon.id, effects: weapon.effects, stacks: weapon.stacks, mate },
      set && { id: set.id, effects: set.four, mate },
    ].filter(Boolean);
  });
}

/** 元素共鳴、月兆・満照、極星フィールド */
function teamGear({ char, data, sheet, mates }, polestar) {
  const asEffect = ({ buffs, ...effect }) => ({ max: 1, first: effect.shown && !isAuto() ? 0 : 1, ...effect, buffs: buffs.map(([to, v]) => ({ to, v: [v] })) });
  const members  = [{ char, data, source: sheet }, ...mates];
  const count    = element => members.filter(m => m.char.element === element).length;
  const effects  = members.length < FULL_TEAM ? []
    : Object.entries(RESONANCES).filter(([element]) => count(element) > 1).flatMap(([, list]) => list.map(asEffect));

  const others = members.filter(m => !m.data.moonsign);
  if (moonsigns({ data, mates }) > 1 && others.length) {
    const lightOf = m => {
      const [stat, per, value] = MOONLIGHT[m.char.element];
      return Math.min(MOONLIGHT_MAX, m.source[stat] / per * value);
    };
    // light は、本人の能力値で量が変わるときの決まり方。floor は仲間の分（聖遺物の最適化で使う）
    const [stat, per, value] = MOONLIGHT[char.element];
    const light = !data.moonsign && { from: stat, per, value, max: MOONLIGHT_MAX, floor: Math.max(0, ...others.filter(m => m.char !== char).map(lightOf)) };
    effects.push(asEffect({ label: '月兆キャラ以外がスキルか爆発を使った後', src: '月兆・満照', light, buffs: [['lunar', Math.max(...others.map(lightOf))]] }));
  }
  if (polestar) {
    effects.push({ hidden: true, buffs: [['cryo', polestar.bonus], ['electro', polestar.bonus], ['res.phys', polestar.physical]].map(([to, v]) => ({ to, v: [v] })) });
  }
  return { id: 'team', effects };
}

/** チームの月兆キャラの人数 */
const moonsigns = ({ data, mates }) => [{ data }, ...mates].filter(m => m.data.moonsign).length;

/** 自動の計算で、「元素が違う仲間」のような、画面の数値に入っていることのある効果を何段階から始めるか */
function shownCount(label, max, char, mates) {
  const count = (list, test) => list.filter(test).length;
  if (/上の代わり|2人未満/.test(label)) return 0; // どちらか1つだけを選ぶもの
  if (/元素が同じ仲間/.test(label)) return count(mates, c => c.element === char.element);
  if (/元素が同じキャラ/.test(label)) return 1 + count(mates, c => c.element === char.element);
  if (/^元素が違う仲間/.test(label)) return count(mates, c => c.element !== char.element);
  const natlan = count([char, ...mates], c => c.region === 'ナタ' || c.element !== char.element); // 自分がナタ出身なら自分も数える
  if (/ナタ出身か元素が違う仲間/.test(label)) return natlan;
  if (/璃月出身のキャラ/.test(label)) return count([char, ...mates], c => c.region === '璃月');
  if (/フォンテーヌ以外の出身の仲間/.test(label)) return count(mates, c => c.region !== 'フォンテーヌ');
  const kinds = new Set([char, ...mates].map(c => c.element)).size;
  if (/元素タイプの種類/.test(label)) return mates.length ? kinds : 0;
  if (/元素が3種類以上/.test(label)) return kinds > 2 ? 1 : 0;
  if (/3名以上/.test(label)) return natlan > 2 ? 1 : 0;
  const [, names, kind] = label.match(/^([炎水風雷草氷岩](?:・[炎水風雷草氷岩])*)元素の(キャラ|仲間)/) || [];
  if (names) return count(kind === 'キャラ' ? [char, ...mates] : mates, c => names.includes(ELEMENT_NAMES[c.element]));
  return max; // HP の条件など
}

/** byTeam は、段階がチームで決まる効果の印。
 *  仲間を選んでいれば、月兆の段階や「氷・風元素のキャラの数」のような人数が条件の効果を、チームに合わせた段階から始める */
function withTeamCount(effect, { char, data, mates }) {
  const { label = '', max, mate } = effect;
  const shown = effect.shown && (mate || !isAuto());
  if (shown || effect.gear === 'team') return effect;
  if (effect.shown) return { ...effect, byTeam: true, first: Math.min(max, shownCount(label, max, char, mates.map(m => m.char))) };
  if (!mates.length) return effect;
  const first = level => ({ ...effect, byTeam: true, first: Math.min(max, level) });
  if (label.includes('満照')) {
    const level = Math.min(2, moonsigns({ data, mates }));
    if (max === 1) return first(level - 1 > 0 ? 1 : 0);
    if (label.includes('初照')) return first(level);
  }
  const wearer   = mate?.char || char;
  const team     = [char, ...mates.map(m => m.char)];
  const [, names, kind] = label.match(/([炎水風雷草氷岩](?:・[炎水風雷草氷岩])*)元素の(キャラ|仲間)の数/) || [];
  if (names) return first(team.filter(c => names.includes(ELEMENT_NAMES[c.element]) && ((kind === 'キャラ' && !label.includes('以外')) || c !== wearer)).length);
  if (label.startsWith('チームの元素タイプの種類')) return first(new Set(team.map(c => c.element)).size);
  if (label.startsWith('元素が違う仲間')) return first(team.filter(c => c.element !== wearer.element).length);
  return effect;
}

/* ── 画面 ── */
const mateSelect = (mate, key, label, inner) => `
  <label class="dmg-field dmg-field--wide">
    <span class="dmg-field__label">${label}</span>
    <select class="dmg-input dmg-select" data-mate="${mate.index}" data-key="${key}">${inner}</select>
  </label>`;
const optionHTML = (value, name, selected) => `<option value="${value}"${selected ? ' selected' : ''}>${name}</option>`;

/** 仲間の効果が参照する能力値だけを入力してもらう */
function mateStats(mate) {
  const used = new Set(current.effects.filter(e => e.mate === mate).flatMap(e => e.buffs.map(DamageGear.sourceStat)));
  if (used.has('cr')) used.add('critRate');
  if (current.effects.some(e => e.src === '月兆・満照') && !mate.data.moonsign) used.add(MOONLIGHT[mate.char.element][0]);
  return MATE_STATS.filter(({ key }) => used.has(key));
}

function mateHTML(mate) {
  const { index, char, data, input, weapon } = mate;
  const effects = current.effects.filter(e => e.mate === mate);
  const buffs   = effects.flatMap(e => e.buffs);
  const list    = mateWeapons(mate);
  const stats   = mateStats(mate);
  const levels  = ['normal', 'skill', 'burst'].map(type => [type, Math.max(0, ...buffs.filter(b => b.lv === type).map(b => b.v.length))]).filter(([, max]) => max);
  const spreads = [...teamBuffsOf(activeTalents(mate)), ...teamBuffsOf(teamSets().find(s => s.id === input.set1)?.four || [])]
    .some(b => /^(conv|res\.converted)$/.test(b.to));
  const byRarity = [5, 4, 3, 2, 1].map(r => list.filter(w => w.rarity === r)).filter(l => l.length);
  return `
    <details class="dmg-mate__body" data-open="${index}"${current.closedMates.has(char.id) ? '' : ' open'}>
      <summary>${char.name}の設定と効果<span class="dmg-mate__count">${effects.length}件</span></summary>
      <div class="dmg-fields">
        ${mateSelect(mate, 'constellation', '命ノ星座', [0, 1, 2, 3, 4, 5, 6].map(n => optionHTML(n, n ? `第${n}重まで解放` : 'なし（無凸）', n === Number(input.constellation))).join(''))}
        ${list.length ? mateSelect(mate, 'weapon', usesBaseAtk(mate) ? '武器' : '武器（チームに効くものだけ）', `<option value="">${usesBaseAtk(mate) ? 'なし' : 'なし・そのほかの武器'}</option>
          ${byRarity.map(l => `<optgroup label="★${l[0].rarity}">${l.map(w => optionHTML(w.id, w.name, w === weapon)).join('')}</optgroup>`).join('')}`) : ''}
        ${weapon && !weapon.single && teamBuffsOf(weapon.effects).length ? mateSelect(mate, 'rank', '精錬ランク', [1, 2, 3, 4, 5].map(n => optionHTML(n, n, n === Number(input.rank))).join('')) : ''}
        ${mateSelect(mate, 'set1', '聖遺物4つ（チームに効くものだけ）', `<option value="">なし・そのほかの聖遺物</option>${teamSets().map(s => optionHTML(s.id, s.name, s.id === input.set1)).join('')}`)}
        ${spreads ? mateSelect(mate, 'spread', '元素変化・拡散の元素', CONVERTIBLE.map(e => optionHTML(e, ELEMENT_NAMES[e], e === mate.converted)).join('')) : ''}
        ${levels.map(([type, max]) => `
          <label class="dmg-field">
            <span class="dmg-field__label">${TYPE_NAMES[type]}のLv.</span>
            <select class="dmg-input dmg-select" data-mate="${index}" data-key="${type}Level">
              ${Array.from({ length: max }, (_, i) => optionHTML(i + 1, i + 1, i + 1 === Math.min(max, input[`${type}Level`]))).join('')}
            </select>
          </label>`).join('')}
        ${stats.map(({ key, label, percent }) => `
          <label class="dmg-field">
            <span class="dmg-field__label">${label}</span>
            <span class="dmg-field__box">
              <input type="number" inputmode="decimal" step="any" min="0" data-mate="${index}" data-key="${key}" class="dmg-input" value="${input[key]}">
              ${percent ? '<span class="dmg-field__unit">%</span>' : ''}
            </span>
          </label>`).join('')}
        ${data.effects.some(e => e.upgrade && teamBuffsOf([e]).length) ? `
          <label class="dmg-check"><input type="checkbox" data-mate="${index}" data-key="upgraded"${input.upgraded ? ' checked' : ''}> 任務で解放される「${UPGRADE_NAMES[data.upgrade]}」の効果を入れる</label>` : ''}
      </div>
      <ul class="dmg-effects">${effects.map(effectRow).join('')}</ul>
      ${hintsHTML([
        !effects.length && `${current.char.name}のダメージに足す効果はありません。`,
        stats.length && `能力値は、${char.name}の戦闘中の数値を入れてください。`,
        usesBaseAtk(mate) && !mate.input.weapon && '基礎攻撃力を使う効果があるので、武器も選んでください。',
      ])}
    </details>`;
}

function renderTeam() {
  const { char, input, mates, effects } = current;
  const shared = effects.filter(e => e.gear === 'team' && !e.hidden);
  $('dmgTeam').innerHTML = `
    ${MATE_SLOTS.map(i => {
      const mate = mates.find(m => m.index === i);
      return `
        <div class="dmg-mate">
          <label class="dmg-field">
            <span class="dmg-field__label">${i + 1}人目の仲間</span>
            <select class="dmg-input dmg-select" data-slot="${i}">
              <option value="">なし</option>${characterOptions(c => c.id !== char.id && !mates.some(m => m !== mate && m.char.id === c.id))}
            </select>
          </label>
          ${mate ? mateHTML(mate) : ''}
        </div>`;
    }).join('')}
    ${shared.length ? `<h3 class="dmg-effects__title">チーム全体の効果</h3><ul class="dmg-effects">${shared.map(effectRow).join('')}</ul>` : ''}`;
  $('dmgTeam').querySelectorAll('[data-slot]').forEach(el => { el.value = mates.find(m => m.index === Number(el.dataset.slot))?.char.id || ''; });
  $('dmgTeam').querySelectorAll('[data-open]').forEach(el => el.addEventListener('toggle', () => {
    const { id } = mates.find(m => m.index === Number(el.dataset.open)).char;
    current.closedMates[el.open ? 'delete' : 'add'](id);
  }));
}

/** 仲間を選び直したとき */
let mateRequest = 0;
async function onMateSelect(el) {
  const mine = ++mateRequest;
  const page = current;
  const team = MATE_SLOTS.map(i => (i === Number(el.dataset.slot) ? el.value : page.mates.find(m => m.index === i)?.char.id || ''));
  page.input.team = team;
  saveInput();
  const mates = await loadMates(team, page.char.id);
  if (mine !== mateRequest || page !== current) return; // 読み込み中に選び直したとき
  page.mates = mates;
  DamageBuffs.onTeamChange();
  saveInput();
  renderInputs();
  renderResults();
}
