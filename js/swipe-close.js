/**
 * swipe-close.js — スマホで画面の下から出すパネルを、下にスワイプして閉じられるようにする
 * （用語の解説と、一覧ページの絞り込みで使う）
 */

/**
 * @param {HTMLElement} panel
 * @param {object}      opt
 * @param {MediaQueryList} opt.sheet   - 画面の下から出す表示になっている条件
 * @param {HTMLElement} opt.head       - 見出し
 * @param {HTMLElement} opt.scroller   - スクロールする中身
 * @param {number}      opt.headExtra  - 見出しの下、この高さまでは見出しと同じに扱う（px）
 * @param {Function}    opt.onClose    - パネルを閉じる処理
 * @returns {{ reset: Function }} reset … 動かした位置を元に戻す（開くときと閉じるときに呼ぶ）
 */
function initSwipeClose(panel, { sheet, head, scroller, headExtra = 0, onClose }) {
  const CLOSE_DISTANCE = 60;  // これより長く動かしたら閉じる（px）
  const CLOSE_SPEED    = 0.3; // 短くても、これより速くはらったら閉じる（px/ミリ秒）
  const SLIDE_TIME     = 180;
  let swipe = null; // { x, y, time, fromTop, state: 'wait' | 'drag' | 'scroll', distance }
  let slideTimer;

  function reset() {
    clearTimeout(slideTimer);
    swipe = null;
    panel.style.transition = panel.style.transform = '';
  }

  function slideTo(transform, then) {
    panel.style.transition = `transform ${SLIDE_TIME}ms ease-out`;
    panel.style.transform  = transform;
    slideTimer = setTimeout(then, SLIDE_TIME);
  }

  panel.addEventListener('touchstart', e => {
    reset();
    if (!sheet.matches || e.touches.length !== 1) return;
    const { clientX: x, clientY: y } = e.touches[0];
    const fromTop = y < head.getBoundingClientRect().bottom + headExtra;
    swipe = { x, y, time: e.timeStamp, fromTop, state: 'wait', distance: 0 };
  }, { passive: true });

  panel.addEventListener('touchmove', e => {
    if (!swipe) return;
    const dx = e.touches[0].clientX - swipe.x;
    const dy = e.touches[0].clientY - swipe.y;
    if (swipe.state === 'wait' && (dx || dy)) {
      // 中身の途中では普通にスクロールし、一番上まで戻っているときだけ閉じる操作にする
      const canClose = swipe.fromTop || scroller.scrollTop <= 0;
      swipe.state = canClose && dy > 0 && dy >= Math.abs(dx) ? 'drag' : 'scroll';
    }
    if (swipe.state !== 'drag') return;
    if (e.cancelable) e.preventDefault();
    swipe.distance = Math.max(0, dy);
    panel.style.transform = `translateY(${swipe.distance}px)`;
  }, { passive: false });

  panel.addEventListener('touchend', e => {
    if (swipe?.state !== 'drag') { swipe = null; return; }
    const { distance, time } = swipe;
    const speed = distance / Math.max(1, e.timeStamp - time);
    swipe = null;
    if (distance > CLOSE_DISTANCE || (distance > 15 && speed > CLOSE_SPEED)) slideTo('translateY(100%)', onClose);
    else slideTo('translateY(0)', reset);
  });

  panel.addEventListener('touchcancel', () => {
    if (swipe?.state === 'drag') slideTo('translateY(0)', reset);
    swipe = null;
  });

  return { reset };
}
