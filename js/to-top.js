/**
 * to-top.js — 長いページを下に進んだときに、一番上に戻るボタンを出す
 */
(() => {
  const SHOW_AFTER = 1.5; // 画面何個分か進んだら出す

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'to-top';
  button.setAttribute('aria-label', 'トップに戻る');
  button.innerHTML = `
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`;
  button.hidden = true;
  button.addEventListener('click', () => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollTo({ top: 0, behavior: reduced ? 'instant' : 'smooth' });
  });
  document.body.append(button);

  const update = () => { button.hidden = scrollY < innerHeight * SHOW_AFTER; };
  addEventListener('scroll', update, { passive: true });
  addEventListener('resize', update);
  update();
})();
