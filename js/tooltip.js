/**
 * tooltip.js — 天賦・命ノ星座の文中の用語に、解説（ツールチップ）を付ける
 * ============================================================
 * 解説は3種類。同じ言葉が重なるときは、上のものを優先する。
 *   1. ゲーム内の用語解説   … data/notes.json（tools/update-upgrades.js で生成）
 *   2. そのキャラの天賦名   … キャラデータの天賦・固有天賦の説明文
 *   3. 共通の用語           … data/glossary.json（手書き）
 *        words    … 文中で探す言葉（省略すると name だけ）
 *        reaction … 元素反応の名前。「開花する」のような普通の文章には付けない
 *
 * 1つの説明文につき、同じ解説は最初の1回だけ付ける。
 * スマホでは画面の下から、PCでは言葉の近くに表示する。
 * スマホでは、解説の上のほうを下にスワイプしても閉じる。
 * ============================================================
 */
const Tooltip = (() => {
  const TARGETS = '.talent-card, .passive-card, .constellation-card';
  const NAME    = '.talent-card__name, .passive-card__name, .constellation-card__name';
  const BODY    = '.talent-card__description, .passive-card__desc, .constellation-card__effect';
  const SHEET   = matchMedia('(max-width: 640px)');
  const REACTION_END = /^(?:反応|ダメージ|状態|、|または|や|と|\/|・|「|」|。|$)/;

  let panel;          // 解説の箱（1つを使い回す）
  let current = null; // 解説を開いている言葉
  let pinned  = false; // クリックで開いたか（マウスを乗せただけなら false）
  let timer;
  const entries = new WeakMap(); // 言葉の要素 → 解説

  /** 中黒の表記ゆれ（· と ・）をそろえる。文字数は変えない */
  const plain = s => s.replace(/·/g, '・');

  /* ── 用語の一覧 ── */

  /** 探す言葉と解説の対応を、長い言葉から順に並べて返す */
  function buildTerms(char, notes = {}, glossary = []) {
    const terms = new Map();
    const add = (word, entry) => { const key = plain(word); if (!terms.has(key)) terms.set(key, entry); };

    const talents = new Map();
    [...(char.talents || []), ...(char.passiveTalents || [])].forEach(t => {
      if (t.name && t.description) talents.set(t.name, { name: t.name, text: t.description });
    });

    const byName = new Map(); // 「検知コア」と「検知コア・安定状態」のように、同じ解説を指す言葉は1つと数える
    Object.entries(notes).forEach(([word, note]) => {
      if (note.talent) { if (talents.has(note.talent)) add(word, talents.get(note.talent)); return; }
      if (!byName.has(note.name)) byName.set(note.name, note);
      add(word, byName.get(note.name));
    });
    talents.forEach((entry, name) => add(name, entry));
    glossary.forEach(entry => (entry.words || [entry.name]).forEach(word => add(word, entry)));

    return [...terms].sort((a, b) => b[0].length - a[0].length);
  }

  /* ── 文中の用語に印を付ける ── */

  function annotate(root, char, notes, glossary) {
    close();
    const terms = buildTerms(char, notes, glossary);
    if (!terms.length) return;
    const pattern = new RegExp(terms.map(([w]) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    const lookup  = new Map(terms);

    root.querySelectorAll(TARGETS).forEach(card => {
      const own  = plain(card.querySelector(NAME)?.firstChild?.textContent.trim() || '');
      const body = card.querySelector(BODY);
      if (!body) return;
      const used   = new Set();
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      const nodes  = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(node => markNode(node, pattern, lookup, own, used));
    });
  }

  function markNode(node, pattern, lookup, own, used) {
    const raw  = node.textContent;
    const text = plain(raw);
    const out  = document.createDocumentFragment();
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      const word  = match[0];
      const end   = match.index + word.length;
      const entry = lookup.get(word);
      if (used.has(entry) || plain(entry.name) === own) continue;
      if (entry.reaction && !REACTION_END.test(text.slice(end))) continue;
      used.add(entry);
      out.append(raw.slice(last, match.index), makeTerm(raw.slice(match.index, end), entry));
      last = end;
    }
    if (last) { out.append(raw.slice(last)); node.replaceWith(out); }
  }

  function makeTerm(word, entry) {
    const el = document.createElement('span'); // 行の途中で折り返せるように button ではなく span にする
    el.className   = 'term';
    el.textContent = word;
    el.tabIndex    = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-expanded', 'false');
    entries.set(el, entry);
    return el;
  }

  /* ── 開く・閉じる ── */

  function open(el, pin) {
    clearTimeout(timer);
    resetSwipe();
    pinned = pin || (pinned && el === current);
    if (el === current) return;
    current?.setAttribute('aria-expanded', 'false');
    current = el;
    el.setAttribute('aria-expanded', 'true');

    const { name, text } = entries.get(el);
    panel.querySelector('.term-panel__name').textContent = name;
    panel.querySelector('.term-panel__text').innerHTML   = text;
    panel.hidden = false;
    panel.querySelector('.term-panel__text').scrollTop = 0;
    place();
  }

  function close(returnFocus = false) {
    clearTimeout(timer);
    if (!current) return;
    const el = current;
    el.setAttribute('aria-expanded', 'false');
    current = null;
    pinned  = false;
    panel.hidden = true;
    resetSwipe();
    if (returnFocus) el.focus({ preventScroll: true });
  }

  function place() {
    panel.style.left = panel.style.top = '';
    const rects = current.getClientRects();
    if (SHEET.matches) {
      // 押した言葉が解説に隠れるときは、見える位置まで動かす
      const hidden = rects[rects.length - 1].bottom + 16 - panel.getBoundingClientRect().top;
      if (hidden > 0) scrollBy({ top: hidden, behavior: 'smooth' });
      return;
    }
    const { left, bottom } = rects[rects.length - 1];
    const { top }   = rects[0];
    const width     = panel.offsetWidth;
    const height    = panel.offsetHeight;
    const above     = bottom + 8 + height > innerHeight && top - 8 - height > 0;
    const maxLeft   = document.documentElement.clientWidth - width - 12;
    panel.style.left = `${Math.max(12, Math.min(left, maxLeft)) + scrollX}px`;
    panel.style.top  = `${(above ? top - 8 - height : bottom + 8) + scrollY}px`;
  }

  /* ── 下にスワイプして閉じる（スマホ） ── */

  const FIRST_LINE     = 30;  // 見出しのすぐ下、本文1行目あたりまでは、本文の位置に関係なくスワイプで閉じる
  const CLOSE_DISTANCE = 60;  // これより長く動かしたら閉じる（px）
  const CLOSE_SPEED    = 0.3; // 短くても、これより速くはらったら閉じる（px/ミリ秒）
  const SLIDE_TIME     = 180;
  let swipe = null; // { x, y, time, fromTop, state: 'wait' | 'drag' | 'scroll', distance }
  let slideTimer;

  function resetSwipe() {
    clearTimeout(slideTimer);
    swipe = null;
    panel.style.transition = panel.style.transform = '';
  }

  function slideTo(transform, then) {
    panel.style.transition = `transform ${SLIDE_TIME}ms ease-out`;
    panel.style.transform  = transform;
    slideTimer = setTimeout(then, SLIDE_TIME);
  }

  function initSwipe() {
    const head = panel.querySelector('.term-panel__head');
    const text = panel.querySelector('.term-panel__text');

    panel.addEventListener('touchstart', e => {
      resetSwipe();
      if (!SHEET.matches || e.touches.length !== 1) return;
      const { clientX: x, clientY: y } = e.touches[0];
      const fromTop = y < head.getBoundingClientRect().bottom + FIRST_LINE;
      swipe = { x, y, time: e.timeStamp, fromTop, state: 'wait', distance: 0 };
    }, { passive: true });

    panel.addEventListener('touchmove', e => {
      if (!swipe) return;
      const dx = e.touches[0].clientX - swipe.x;
      const dy = e.touches[0].clientY - swipe.y;
      if (swipe.state === 'wait' && (dx || dy)) {
        // 本文の途中では普通にスクロールし、一番上まで戻っているときだけ閉じる操作にする
        const canClose = swipe.fromTop || text.scrollTop <= 0;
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
      if (distance > CLOSE_DISTANCE || (distance > 15 && speed > CLOSE_SPEED)) slideTo('translateY(100%)', () => close());
      else slideTo('translateY(0)', resetSwipe);
    });
    panel.addEventListener('touchcancel', () => {
      if (swipe?.state === 'drag') slideTo('translateY(0)', resetSwipe);
      swipe = null;
    });
  }

  function init() {
    panel = document.createElement('div');
    panel.className = 'term-panel';
    panel.hidden    = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'termPanelName');
    panel.setAttribute('aria-live', 'polite');
    panel.innerHTML = `
      <div class="term-panel__head">
        <span class="term-panel__name" id="termPanelName"></span>
        <button type="button" class="term-panel__close" aria-label="解説を閉じる">×</button>
      </div>
      <div class="term-panel__text" tabindex="0"></div>`;
    document.body.append(panel);
    initSwipe();

    const termOf = e => e.target.closest?.('.term');

    document.addEventListener('click', e => {
      const el = termOf(e);
      if (el) { if (el === current && pinned) close(); else open(el, true); return; }
      if (e.target.closest('.term-panel__close')) { close(true); return; }
      if (!panel.contains(e.target)) close();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && current) { close(panel.contains(document.activeElement)); return; }
      if ((e.key === 'Enter' || e.key === ' ') && termOf(e)) { e.preventDefault(); termOf(e).click(); }
    });

    // マウスを乗せたときは少し待って開き、離れたら少し待って閉じる（解説の上にも移れるように）
    const later = fn => { clearTimeout(timer); timer = setTimeout(fn, 150); };
    document.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse' || SHEET.matches) return;
      const el = termOf(e);
      if (el && el !== current && !pinned) later(() => open(el, false));
      else if (el === current || panel.contains(e.target)) clearTimeout(timer);
    });
    document.addEventListener('pointerout', e => {
      if (e.pointerType !== 'mouse' || pinned) return;
      if (termOf(e) || panel.contains(e.target)) later(() => { if (!pinned) close(); });
    });
    addEventListener('resize', () => { if (current) place(); });
  }

  init();
  return { annotate };
})();
