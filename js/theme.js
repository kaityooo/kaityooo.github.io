/**
 * theme.js — 画面の色（テーマ）を決める。色が切り替わるのが見えないように、css より先に head で読み込む
 * ============================================================
 * 選べるのは dark（暗い画面。選んでいないときもこれ）、light（明るい画面）、system（端末の設定に合わせる）。
 * 選んだものは localStorage の gw_theme に保存する。色は css/style.css の :root と :root[data-theme="light"]。
 * ============================================================
 */
const Theme = (() => {
  const KEY    = 'gw_theme';
  const BARS   = { dark: '#111111', light: '#f5f4f1' }; // ブラウザの上のバーの色。css の --bg-root と同じ
  const system = matchMedia('(prefers-color-scheme: light)');

  function get() {
    try { return localStorage.getItem(KEY) || 'dark'; } catch { return 'dark'; }
  }
  function apply(chosen = get()) {
    const theme = chosen === 'system' ? (system.matches ? 'light' : 'dark') : chosen === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = BARS[theme];
  }
  function set(theme) {
    try { localStorage.setItem(KEY, theme); } catch { /* 保存できなくても、このページの色は変わる */ }
    apply(theme);
  }

  apply();
  system.addEventListener('change', () => apply());
  addEventListener('storage', e => { if (e.key === KEY) apply(); });        // 別のタブで変えたとき
  addEventListener('pageshow', e => { if (e.persisted) apply(); });         // 設定を変えて、前のページに戻ったとき
  return { get, set, apply };
})();
