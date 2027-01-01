/* settings.js — 設定のページ（テーマは js/theme.js、最初の天賦レベルとダメージ計算の初期値は js/defaults.js、ファイルへの保存は js/backup.js） */
document.addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('settingsContent');
  const THEMES = [
    ['dark', '暗い画面', '黒を基調にした、いつもの色です'],
    ['light', '明るい画面', '生成り色を基調にした、落ち着いた色です'],
    ['system', '端末に合わせる', 'スマホやパソコンの設定に合わせて切り替わります'],
  ];
  const STAGES = ['1', '20', '20+', '40', '40+', '50', '50+', '60', '60+', '70', '70+', '80', '80+', '90'];
  const range  = (from, to, name = n => n) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, name(from + i)]);
  const stages = [...STAGES].reverse().map(s => [s, s.replace('+', '（突破後）')]);

  const select = (key, label, items) => `
    <label class="dmg-field"><span class="dmg-field__label">${label}</span>
      <select class="dmg-input dmg-select" data-key="${key}">${items.map(([value, name]) => `<option value="${value}">${name}</option>`).join('')}</select></label>`;
  const talentSelect = (type, label, max) => select(type, label, range(1, max)).replace('data-key=', 'data-talent=');
  const field  = (key, label, min, max, unit = '') => `
    <label class="dmg-field"><span class="dmg-field__label">${label}</span><span class="dmg-field__box">
      <input type="number" inputmode="decimal" step="any" min="${min}" max="${max}" class="dmg-input" data-key="${key}">${unit && `<span class="dmg-field__unit">${unit}</span>`}</span></label>`;

  box.innerHTML = `
    <section class="dmg-panel">
      <h2 class="section-title">画面の色</h2>
      <div class="theme-list" role="radiogroup" aria-label="画面の色">${THEMES.map(([value, name, note]) => `
        <label class="theme-choice"><input type="radio" name="theme" value="${value}"${Theme.get() === value ? ' checked' : ''}>
          <span><b>${name}</b><span class="theme-choice__note">${note}</span></span></label>`).join('')}</div>
    </section>
    <section class="dmg-panel" id="talents">
      <h2 class="section-title">キャラ図鑑の天賦レベル</h2>
      <p class="dmg-hint">キャラのページを開いたときに、最初に選ばれている天賦レベルです。上限がこれより低いキャラでは、その上限になります。</p>
      <div class="dmg-fields">${talentSelect('normal', '通常攻撃のLv.', 11)}${talentSelect('skill', '元素スキルのLv.', 13)}${talentSelect('burst', '元素爆発のLv.', 13)}</div>
      <p class="dmg-hint" id="talentMessage" role="status"></p>
    </section>
    <section class="dmg-panel">
      <h2 class="section-title">ダメージ計算の初期値</h2>
      <p class="dmg-hint">まだ入力していないキャラを開いたときの、最初の値です。入力したことのあるキャラは変わりません。そのキャラにも使いたいときは、ダメージ計算の「このキャラの入力を最初に戻す」を押してください。</p>
      <h3 class="dmg-effects__title">キャラ</h3>
      <div class="dmg-fields">
        ${select('charStage', 'キャラLv.', stages)}
        ${select('constellation', '命ノ星座', range(0, 6, n => (n ? `第${n}重まで解放` : 'なし（無凸）')))}
        ${[['normalLevel', '通常攻撃のLv.'], ['skillLevel', '元素スキルのLv.'], ['burstLevel', '元素爆発のLv.']].map(([key, label]) => select(key, label, range(1, 10))).join('')}
      </div>
      <h3 class="dmg-effects__title">武器</h3>
      <div class="dmg-fields">${select('weaponStage', '武器Lv.', stages)}${select('rank', '精錬ランク', range(1, 5))}</div>
      <h3 class="dmg-effects__title">武器や天賦などの効果</h3>
      <label class="dmg-check"><input type="checkbox" data-key="effectStart"> 条件付きの効果を、最初から条件を満たした状態にする</label>
      <h3 class="dmg-effects__title">敵</h3>
      <p class="dmg-hint">敵は全キャラで共通なので、変えると、ダメージ計算で今選んでいる敵もこの値になります。</p>
      <div class="dmg-fields">${field('enemyLevel', '敵のLv.', 1, 200)}${field('resistance', '敵の耐性', -500, 500, '%')}</div>
      <button type="button" class="dmg-reset" id="defaultsReset">初期値を元に戻す</button>
      <p class="dmg-hint" id="settingsMessage" role="status"></p>
    </section>
    <section class="dmg-panel" id="backup">
      <h2 class="section-title">データの保存と引っ越し</h2>
      <p class="dmg-hint">チーム、キャラごとの入力、聖遺物、設定を、1つのファイルにまとめて保存します。機種変更のときや、ブラウザで入力した内容をホーム画面のアプリに移すときに使えます。</p>
      <div class="backup-actions">
        <button type="button" class="relic-btn relic-btn--main" id="backupSave">ファイルに保存する</button>
        <label class="relic-btn relic-file">ファイルから戻す<input type="file" id="backupFile" accept=".json,application/json"></label>
      </div>
      <div id="backupResult" role="status"></div>
    </section>`;

  const NOT_SAVED = '端末の空きが足りないため、保存できませんでした。';
  const message = text => { document.getElementById('settingsMessage').textContent = text; };
  function show() {
    const values = Defaults.get();
    box.querySelectorAll('[data-key]').forEach(el => {
      if (el.type === 'checkbox') el.checked = values[el.dataset.key];
      else el.value = values[el.dataset.key];
    });
    const levels = TalentDefaults.get();
    box.querySelectorAll('[data-talent]').forEach(el => { el.value = levels[el.dataset.talent]; });
  }
  /** 敵を変えたら、今の敵の入力（gw_damage_enemy）も合わせる */
  function saveEnemy() {
    try { localStorage.setItem('gw_damage_enemy', JSON.stringify(Defaults.enemy())); } catch { /* 初期値だけが変わる */ }
  }

  box.addEventListener('change', ({ target }) => {
    if (target.name === 'theme') { Theme.set(target.value); return; }
    const { key, talent } = target.dataset;
    if (talent) {
      const isSaved = TalentDefaults.set({ ...TalentDefaults.saved(), [talent]: Number(target.value) });
      show();
      document.getElementById('talentMessage').textContent = isSaved ? '保存しました。' : NOT_SAVED;
      return;
    }
    if (!key) return;
    const isEnemy = target.type === 'number';
    const initial = Defaults.INITIAL[key];
    // 空や範囲の外の数は、入れられる値に直す
    const number  = () => (target.value === '' ? initial : Math.min(Number(target.max), Math.max(Number(target.min), Number(target.value))));
    const value   = target.type === 'checkbox' ? target.checked : isEnemy ? number() : typeof initial === 'number' ? Number(target.value) : target.value;
    const done    = Defaults.set({ ...Defaults.saved(), [key]: value });
    if (done && isEnemy) saveEnemy();
    show();
    message(done ? '保存しました。' : NOT_SAVED);
  });
  document.getElementById('defaultsReset').addEventListener('click', () => {
    const { enemyLevel, resistance } = Defaults.saved();
    Defaults.set({});
    if (enemyLevel !== undefined || resistance !== undefined) saveEnemy();
    show();
    message('初期値を元に戻しました。');
  });
  show();

  /* ── データの保存と引っ越し ── */
  const result  = document.getElementById('backupResult');
  const listOf  = ({ teams, chars, relics, favorites, plans }) =>
    `チーム ${teams}個、入力したキャラ ${chars}人、聖遺物 ${relics}個、お気に入り ${favorites}人、育成計画 ${plans}人`;
  const say     = text => { result.innerHTML = `<p class="dmg-hint">${text}</p>`; };
  const button  = (id, label, main) => `<button type="button" class="relic-btn${main ? ' relic-btn--main' : ''}" id="${id}">${label}</button>`;

  document.getElementById('backupSave').addEventListener('click', async () => {
    const saved = await Backup.download('genshin_wiki', Backup.toText());
    say(!saved ? 'ファイルは保存していません。もう一度「ファイルに保存する」を押して、保存先を選んでください。' : `${listOf(Backup.summary(Backup.read()))}と、設定を保存しました。`);
  });
  document.getElementById('backupFile').addEventListener('change', async ({ target }) => {
    const [file] = target.files;
    if (!file) return;
    const text = await file.text();
    target.value = ''; // 同じファイルをもう一度選べるようにする
    let backup;
    try { backup = Backup.parse(text); } catch (e) { say(e.message); return; }
    const date = new Date(backup.saved);
    result.innerHTML = `
      <div class="relic-preview__box">
        <p><strong>ファイルの中身${Number.isNaN(date.getTime()) ? '' : `（${date.toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })}に保存）`}</strong><br>${listOf(Backup.summary(backup.data))}</p>
        <p><strong>今この端末にあるもの</strong><br>${listOf(Backup.summary(Backup.read()))}</p>
        <p class="dmg-hint">今この端末にあるものは消えて、ファイルの中身に置き換わります。</p>
        ${button('backupApply', '置き換える', true)}
      </div>`;
    document.getElementById('backupApply').addEventListener('click', () => replaceWith(backup.data));
  });
  /** 置き換えた後は、このページを開いている間だけ、元に戻せる */
  function replaceWith(data, undone) {
    const before = Backup.restore(data);
    if (!before) { say('端末の空きが足りないため、戻せませんでした。今までの内容はそのままです。'); return; }
    Theme.apply();
    box.querySelectorAll('[name="theme"]').forEach(el => { el.checked = el.value === Theme.get(); });
    show();
    if (undone) { say('元の内容に戻しました。'); return; }
    result.innerHTML = `<p class="dmg-hint">ファイルの内容に置き換えました（${listOf(Backup.summary(data))}）。</p>
      <div class="backup-actions"><a class="relic-btn relic-btn--main" href="damage.html">ダメージ計算を開く</a>${button('backupUndo', '置き換える前に戻す')}</div>`;
    document.getElementById('backupUndo').addEventListener('click', () => replaceWith(before, true));
  }
});
