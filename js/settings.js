/* settings.js — 設定のページ（テーマは js/theme.js、ダメージ計算の初期値は js/defaults.js） */
document.addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('settingsContent');
  const THEMES = [
    ['dark', '暗い画面', '黒を基調にした、いつもの色です'],
    ['light', '明るい画面', '白を基調にした色です'],
    ['system', '端末に合わせる', 'スマホやパソコンの設定に合わせて切り替わります'],
  ];
  const STAGES = ['1', '20', '20+', '40', '40+', '50', '50+', '60', '60+', '70', '70+', '80', '80+', '90'];
  const range  = (from, to, name = n => n) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, name(from + i)]);
  const stages = [...STAGES].reverse().map(s => [s, s.replace('+', '（突破後）')]);

  const select = (key, label, items) => `
    <label class="dmg-field"><span class="dmg-field__label">${label}</span>
      <select class="dmg-input dmg-select" data-key="${key}">${items.map(([value, name]) => `<option value="${value}">${name}</option>`).join('')}</select></label>`;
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
    </section>`;

  const message = text => { document.getElementById('settingsMessage').textContent = text; };
  function show() {
    const values = Defaults.get();
    box.querySelectorAll('[data-key]').forEach(el => {
      if (el.type === 'checkbox') el.checked = values[el.dataset.key];
      else el.value = values[el.dataset.key];
    });
  }
  /** 敵を変えたら、今の敵の入力（gw_damage_enemy）も合わせる */
  function saveEnemy() {
    try { localStorage.setItem('gw_damage_enemy', JSON.stringify(Defaults.enemy())); } catch { /* 初期値だけが変わる */ }
  }

  box.addEventListener('change', ({ target }) => {
    if (target.name === 'theme') { Theme.set(target.value); return; }
    const { key } = target.dataset;
    if (!key) return;
    const isEnemy = target.type === 'number';
    const initial = Defaults.INITIAL[key];
    // 空や範囲の外の数は、入れられる値に直す
    const number  = () => (target.value === '' ? initial : Math.min(Number(target.max), Math.max(Number(target.min), Number(target.value))));
    const value   = target.type === 'checkbox' ? target.checked : isEnemy ? number() : typeof initial === 'number' ? Number(target.value) : target.value;
    const done    = Defaults.set({ ...Defaults.saved(), [key]: value });
    if (done && isEnemy) saveEnemy();
    show();
    message(done ? '保存しました。' : '端末の空きが足りないため、保存できませんでした。');
  });
  document.getElementById('defaultsReset').addEventListener('click', () => {
    const { enemyLevel, resistance } = Defaults.saved();
    Defaults.set({});
    if (enemyLevel !== undefined || resistance !== undefined) saveEnemy();
    show();
    message('初期値を元に戻しました。');
  });
  show();
});
