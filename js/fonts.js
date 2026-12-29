/**
 * fonts.js — フォント（css/fonts.css）を読み込む
 * ============================================================
 * 文字は端末のフォントですぐに表示し、届いたら切り替える。
 * 初めて開いたときは、フォントが画像の通信を遅らせないように、最初に画面に入る画像を待ってから始める。
 * 2回目からは端末に残っているので、すぐに読み込む。
 * ============================================================
 */
(() => {
  const SEEN_KEY = 'gw_fonts';
  const MAX_WAIT = 3000; // 画像がなかなか届かないときも、これ以上は待たない（ミリ秒）

  let started = false;
  function start() {
    if (started) return;
    started = true;
    const link = document.createElement('link');
    link.rel  = 'stylesheet';
    link.href = 'css/fonts.css';
    document.head.append(link);
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* 覚えられなければ、次も画像を待つだけ */ }
  }

  let seen = false;
  try { seen = Boolean(localStorage.getItem(SEEN_KEY)); } catch { /* 初めてとして扱う */ }
  if (seen) { start(); return; }

  setTimeout(start, MAX_WAIT);
  addEventListener('load', () => {
    const first = [...document.images].filter(img => img.loading !== 'lazy');
    Promise.allSettled(first.map(img => img.decode())).then(start);
  });
})();
