/**
 * damage-result.js — ダメージ計算ページの、ダメージの表（js/damage.js の後に読み込む）
 * ============================================================
 * js/damage-calc.js の calculate の結果を、攻撃の種類ごとの表にする（renderResults）。
 * 攻撃の名前を押すと出る計算の内訳は js/damage-explain.js。
 * ============================================================
 */
const INTEGER = new Intl.NumberFormat('ja-JP');
const number  = v => INTEGER.format(Math.max(0, Math.round(v)));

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

/** 結果の枠1つ。head は見出しの横に出すもの */
const resultSection = (title, inner, head) => `
      <section class="dmg-panel">
        ${head !== undefined ? `<div class="dmg-result__head"><h2 class="section-title">${title}</h2>${head}</div>` : `<h2 class="section-title">${title}</h2>`}
        ${inner}
      </section>`;
const hintHTML = text => `<p class="dmg-hint">${text}</p>`;

/** 攻撃の表。天賦の種類、命ノ星座などで増える攻撃、仲間の効果、武器と聖遺物の順に並べる */
function attackSections(hits) {
  const { char, data, input } = current;
  const groups = new Map(GROUP_NAMES.map(name => [name, []]));
  hits.forEach(h => groups.get(groupOf(h)).push(h));
  const tableOf = name => (groups.get(name).length ? resultTable('攻撃', groups.get(name)) : '');
  const section = (name, hint) => (groups.get(name).length ? resultSection(name, tableOf(name) + hintHTML(hint)) : '');

  const talents = Object.entries(TYPE_NAMES).filter(([, name]) => groups.get(name).length).map(([type, name]) => resultSection(name, tableOf(name),
    levelKey(type) && maxOf(type) > 1 ? `<span class="dmg-level">天賦Lv.${levelOf(type)}</span>` : ''));
  const locked = [...new Set(data.hits.filter(h => h.cons > input.constellation && (h.upgrade ?? input.upgraded) === input.upgraded).map(h => `第${h.cons}重`))].sort();
  const extras = groups.get(EXTRA_NAME).length || locked.length ? resultSection(EXTRA_NAME,
    tableOf(EXTRA_NAME) + (locked.length ? hintHTML(`命ノ星座の${locked.join('、')}を解放すると、ここに攻撃が増えます。`) : '')) : '';
  return [
    ...talents, extras,
    section(GIFT_NAME, `${char.name}の攻撃が命中すると出て、${char.name}が与えたダメージになります。`),
    section(GEAR_NAME, '発動1回分の物理ダメージです。通常攻撃や元素スキルなどのダメージバフは乗りません。'),
  ].join('');
}

/** 反応の表 */
function reactionSections({ specials, reactions }) {
  const { char } = current;
  return (specials.length ? resultSection('月反応・星反応のダメージ',
    resultTable('反応', specials.map(s => ({ ...s, key: `s${s.label}` }))) + partnersHTML(specials)) : '')
    + (reactions.length ? resultSection('反応だけのダメージ', reactionTables(reactions)
      + hintHTML(`${char.name}が反応を起こしたときのダメージです。${reactions.some(r => r.damage.rate) ? '会心が発生するのは、仲間などの効果があるものだけです。' : '会心は発生しません。'}`)) : '');
}

const notesHTML = ({ char, data }) => `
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

/** 「極星フィールド」の効果の説明 */
function paintPolestar() {
  const star = polestarOf();
  if (star === null || !$('dmgPolestar')) return;
  const { factor, bonus, physical } = DamageCore.polestar(Math.max(0, star));
  $('dmgPolestar').textContent = star < 0 ? '星電導のダメージは、係数を1として計算します。'
    : `星電導の係数${factor.toFixed(2)}、氷・雷元素ダメージ+${Math.round(bonus * 100)}%、敵の物理耐性-${physical * 100}%として計算します。`;
}

/** 選んだ敵の耐性 */
function paintFoe({ enemy }) {
  $('dmgResistance').hidden = enemy !== 'custom';
  const foe = enemies.find(e => e.name === enemy);
  $('dmgResText').textContent = foe
    ? `耐性: ${ELEMENT_ORDER.map(e => `${ELEMENT_NAMES[e]}${Math.round(foe.res[e] * 100)}%`).join('、')}` : '';
}

/** 計算して、結果と、計算で決まるほかの表示を書き直す。el は、操作した欄 */
function renderResults(el) {
  const results = calculate();
  $('dmgSheet').innerHTML = sheetHTML(current);
  $('dmgTeamStats').innerHTML = teamTableHTML();
  updateMates();
  $('dmgResult').innerHTML = attackSections(results.hits) + reactionSections(results) + notesHTML(current);
  paintPolestar();
  DamageBar.update(results, el);
  paintFoe(current.input);
}
