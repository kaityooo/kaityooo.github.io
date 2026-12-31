/**
 * artifact-ui.js — 登録した聖遺物のカード、登録と編集のパネル、読み込みのパネル
 * （登録した聖遺物のページと、ダメージ計算ページで使う）
 * ============================================================
 * 先に items-common.js、swipe-close.js、artifact-store.js、damage-gear.js、damage-panel.js を読み込み、
 * ArtifactUI.init() で聖遺物セットとキャラの名前を渡しておく。
 * ============================================================
 */
const ArtifactUI = (() => {
  /** UID の中継サーバーの URL（tools/uid-relay）。つながらないときは、データをコピーして貼り付けてもらう */
  const UID_RELAY = 'https://kaityooo-github-io.cg2m75c87m.workers.dev';
  const UID_URL   = uid => `https://enka.network/api/uid/${uid}/`;

  let sets = [], names = {};
  const init   = options => { ({ sets, names } = options); };
  const setOf  = id => sets.find(s => s.id === id);
  const escape = text => String(text).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

  const NAMES_SHOWN = 8; // 読み込む前の確認に出す名前の数
  const SUB_STATS = DamagePanel.SUBS.map(({ to, percent }) => ({ to, percent }));
  const mainsOf   = slot => ({ flower: ['fhp'], plume: ['fatk'] }[slot] || DamagePanel.PIECES.find(p => p.key === slot).mains);
  const isPercent = stat => !ArtifactStore.FLAT.has(stat);
  const valueText = (stat, value) => (isPercent(stat) ? `${Number(value).toFixed(1)}%` : Math.round(value).toLocaleString('ja-JP'));
  const mainText  = a => {
    const value = DamagePanel.mainValue(a);
    return valueText(a.main, isPercent(a.main) ? value * 100 : value);
  };
  const statName  = stat => DamagePanel.mainName(stat).replace('%', '');
  const option    = (value, label, selected) => `<option value="${value}"${selected ? ' selected' : ''}>${label}</option>`;

  /** Lv.4で付くと分かっているサブステータス */
  const nextHTML = (a, next = DamagePanel.nextSub(a)) => (next ? `<span class="is-next">${statName(next[0])} ${valueText(...next)}（+4で解放）</span>` : '');
  /** 聖遺物1個の中身。ボタンや一覧の項目の中に入れて使う */
  function cardHTML(a) {
    const score = ArtifactStore.score(a);
    return `
      <span class="relic__image" data-rarity="${a.rarity}">
        <img src="images/artifacts/${a.set}_${a.slot}.webp" alt="" loading="lazy" onerror="this.remove()">
        <span class="relic__level">+${a.level}</span>
      </span>
      <span class="relic__body">
        <span class="relic__name">${setOf(a.set)?.name || a.set}</span>
        <span class="relic__main">${PIECE_SLOTS[a.slot].name}　${statName(a.main)} <b>${mainText(a)}</b></span>
        <span class="relic__subs">${a.subs.map(([stat, value]) => `<span${stat === 'cr' || stat === 'cd' ? ' class="is-crit"' : ''}>${statName(stat)} ${valueText(stat, value)}</span>`).join('')}${nextHTML(a)}</span>
        <span class="relic__meta">会心スコア ${score.toFixed(1)}${a.owner && names[a.owner] ? `・${names[a.owner]}` : ''}</span>
      </span>`;
  }

  /* ── 下から出るパネル（PCでは中央に出す） ── */
  /**
   * @returns {{ body: HTMLElement, close: Function }} 閉じると中身も消える
   */
  function openPanel(title, html) {
    const dialog = document.createElement('dialog');
    dialog.className = 'relic-panel';
    dialog.setAttribute('aria-label', title);
    dialog.innerHTML = `
      <div class="relic-panel__head"><span>${title}</span><button type="button" class="relic-panel__close" aria-label="閉じる">×</button></div>
      <div class="relic-panel__body">${html}</div>`;
    document.body.append(dialog);
    const body  = dialog.querySelector('.relic-panel__body');
    const close = () => dialog.close();
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (!document.querySelector('dialog[open]')) document.documentElement.classList.remove('is-relic-open');
    });
    dialog.addEventListener('click', e => { if (e.target === dialog) close(); }); // パネルの外側
    dialog.querySelector('.relic-panel__close').addEventListener('click', close);
    initSwipeClose(dialog, { sheet: matchMedia('(max-width: 600px)'), head: dialog.querySelector('.relic-panel__head'), scroller: body, onClose: close });
    document.documentElement.classList.add('is-relic-open');
    dialog.showModal();
    return { body, close };
  }

  const setOptions = (selected, filter = () => true) => [5, 4, 3].map(rarity => {
    const list = sets.filter(s => s.rarity === rarity && filter(s));
    return list.length ? `<optgroup label="★${rarity}">${list.map(s => option(s.id, s.name, s.id === selected)).join('')}</optgroup>` : '';
  }).join('');

  /* ── 登録と編集 ── */
  let last = { set: '', slot: 'flower' }; // 続けて登録するときに、前と同じセットから始める

  /**
   * @param {object} opt
   * @param {object} [opt.artifact] - 編集するとき
   * @param {string} [opt.slot]     - 部位が決まっているとき
   * @param {object} [opt.scan]     - 画像から読み取ったとき { title, found: 読み取った内容, onSkip }。登録済みのものと同じなら増やさない
   * @param {Function} opt.onSave   - 登録した聖遺物を渡して呼ぶ
   * @param {Function} [opt.onDelete]
   */
  function openForm({ artifact, slot, scan, onSave, onDelete }) {
    const draft = artifact ? structuredClone(artifact) : scan ? draftOf(scan.found)
      : { set: last.set || sets[0].id, slot: slot || last.slot, rarity: 5, level: 20, main: '', subs: [] };
    const { body, close } = openPanel(scan ? scan.title : artifact ? '聖遺物を編集' : '聖遺物を登録',
      `${scan ? '<div class="relic-scan"></div>' : ''}<form class="relic-form" autocomplete="off"></form>`);
    const form = body.querySelector('form');
    const doubts = new Set(scan?.found.doubts); // 色を付けて、確かめてもらう項目
    const mark   = (...keys) => (keys.some(key => doubts.has(key)) ? ' is-doubt' : '');
    draft.subs = Array.from({ length: 4 }, (_, i) => draft.subs[i] || ['', '']);

    function render() {
      const top = setOf(draft.set)?.rarity || 5;
      const rarities = [5, 4, 3].filter(r => r <= top);
      if (!rarities.includes(draft.rarity)) draft.rarity = rarities[0];
      const max = ArtifactStore.MAX_LEVEL[draft.rarity];
      draft.level = Math.min(draft.level, max);
      const mains = mainsOf(draft.slot);
      if (!mains.includes(draft.main)) [draft.main] = mains;
      form.innerHTML = `
        <label class="dmg-field${mark('set')}"><span class="dmg-field__label">セット</span>
          <select class="dmg-input dmg-select" name="set">${setOptions(draft.set)}</select></label>
        <div class="relic-slots" role="group" aria-label="部位">${ArtifactStore.SLOTS.map(s => `
          <button type="button" class="relic-slot${s === draft.slot ? ' is-active' : ''}" data-slot="${s}" aria-pressed="${s === draft.slot}">
            <img src="images/artifacts/${draft.set}_${s}.webp" alt="" onerror="this.remove()">${PIECE_SLOTS[s].name}</button>`).join('')}</div>
        <div class="dmg-fields">
          <label class="dmg-field"><span class="dmg-field__label">レアリティ</span>
            <select class="dmg-input dmg-select" name="rarity">${rarities.map(r => option(r, `★${r}`, r === draft.rarity)).join('')}</select></label>
          <label class="dmg-field${mark('main')}"><span class="dmg-field__label">レベル</span>
            <select class="dmg-input dmg-select" name="level">${Array.from({ length: max + 1 }, (_, i) => option(max - i, max - i, max - i === draft.level)).join('')}</select></label>
          <label class="dmg-field dmg-field--wide${mark('main')}"><span class="dmg-field__label">メインステータス</span>
            <select class="dmg-input dmg-select" name="main">${mains.map(m => option(m, `${statName(m)} ${mainText({ ...draft, main: m })}`, m === draft.main)).join('')}</select></label>
        </div>
        <div class="relic-subs"><span class="dmg-field__label">サブステータス</span>
          ${draft.subs.map(([stat, value], i) => `
            <div class="relic-sub${stat ? mark(stat) : mark('count')}">
              <select class="dmg-input dmg-select" name="stat${i}" aria-label="サブステータス${i + 1}の種類">
                ${option('', 'なし', !stat)}${SUB_STATS.filter(({ to }) => to === stat || (to !== draft.main && !draft.subs.some(([s]) => s === to)))
                  .map(({ to, percent }) => option(to, statName(to) + (percent && /^(atk|hp|def)$/.test(to) ? '%' : ''), to === stat)).join('')}
              </select>
              <input class="dmg-input" name="value${i}" type="number" inputmode="decimal" step="any" min="0" value="${value}" placeholder="${stat ? '数値' : ''}" aria-label="サブステータス${i + 1}の数値"${stat ? '' : ' disabled'}>
            </div>`).join('')}
        </div>
        <p class="relic-form__error" role="alert"></p>
        <div class="relic-panel__foot">
          ${artifact && onDelete ? '<button type="button" class="relic-btn relic-btn--danger" data-action="delete">削除</button>' : ''}
          ${scan ? '<button type="button" class="relic-btn" data-action="skip">登録しない</button>' : artifact ? '' : '<button type="submit" class="relic-btn" data-next="1">登録して次へ</button>'}
          <button type="submit" class="relic-btn relic-btn--main">${artifact ? '保存' : '登録'}</button>
        </div>`;
    }

    form.addEventListener('input', e => {
      const { name, value } = e.target;
      // 直した項目の色を消す
      const checked = { set: 'set', main: 'main', level: 'main' }[name] || (/^(value|stat)/.test(name) && (draft.subs[name.at(-1)][0] || 'count'));
      if (doubts.delete(checked)) e.target.closest('.is-doubt')?.classList.remove('is-doubt');
      if (name.startsWith('value')) { draft.subs[name.slice(5)][1] = value; return; }
      if (name.startsWith('stat')) draft.subs[name.slice(4)] = [value, value ? draft.subs[name.slice(4)][1] : ''];
      else draft[name] = name === 'rarity' || name === 'level' ? Number(value) : value;
      if (name === 'main') draft.subs = draft.subs.map(s => (s[0] === value ? ['', ''] : s));
      render();
      if (name.startsWith('stat') && value) form.elements[`value${name.slice(4)}`].focus();
      else form.elements[name]?.focus({ preventScroll: true });
    });
    form.addEventListener('click', e => {
      const button = e.target.closest('button[data-slot], button[data-action]');
      if (!button) return;
      if (button.dataset.slot) { draft.slot = button.dataset.slot; draft.main = ''; render(); return; }
      if (button.dataset.action === 'skip') { scan.onSkip(); close(); return; }
      if (button.dataset.armed) { close(); onDelete(artifact); return; }
      button.dataset.armed = '1'; // 押しまちがいを防ぐため、2回押して削除する
      button.textContent = 'もう一度押すと削除';
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const error = form.querySelector('.relic-form__error');
      const subs  = draft.subs.filter(([stat]) => stat).map(([stat, value]) => [stat, Number(value)]);
      if (subs.some(([, value]) => !(value > 0))) { error.textContent = 'サブステータスの数値を入力してください。'; return; }
      const saved = scan ? addScanned({ ...draft, subs }) : ArtifactStore.put({ ...draft, subs });
      if (!saved) { error.textContent = '端末の空きが足りないため、保存できませんでした。'; return; }
      last = { set: draft.set, slot: draft.slot };
      onSave(saved);
      if (!e.submitter?.dataset.next) { close(); return; }
      // 同じセットの次の部位に進む
      if (!slot) draft.slot = ArtifactStore.SLOTS[(ArtifactStore.SLOTS.indexOf(draft.slot) + 1) % 5];
      Object.assign(draft, { main: '', subs: Array.from({ length: 4 }, () => ['', '']) });
      render();
      form.querySelector('.relic-form__error').textContent = '';
      body.scrollTop = 0;
    });
    render();
    if (scan) {
      const box = body.querySelector('.relic-scan');
      box.append(scan.found.picture);
      const owner = names[draft.owner];
      box.insertAdjacentHTML('beforeend', hintsOf(doubts, owner));
      body.closest('dialog').addEventListener('close', scan.onClose);
    }
  }

  /* ── 画像からの登録 ── */
  const hintsOf = (doubts, owner) => `<p class="dmg-hint">${doubts.size ? '<strong>色の付いた項目</strong>は、うまく読み取れなかったかもしれません。画像と見比べて直してください。' : '画像と見比べて、合っていれば登録してください。'}${
    owner ? `装備しているキャラ: ${owner}` : ''}</p>`;
  /** 読み取った内容を、登録の欄に入れる形にする。読み取れなかった項目は、選べる一番目のものにする */
  function draftOf({ set, slot = 'flower', rarity = 5, level, main = '', subs, wearer = '' }) {
    const owner = Object.keys(names).filter(id => wearer.includes(names[id])).sort((a, b) => names[b].length - names[a].length)[0];
    return { set: setOf(set) ? set : sets[0].id, slot, rarity, level: level ?? 20, main, subs: subs.map(s => [...s]), ...(owner && { owner }) };
  }
  function addScanned(artifact) {
    const { list, ids, added, updated } = ArtifactStore.merge([artifact]);
    return ArtifactStore.save(list) && { ...artifact, id: ids[0], result: added ? 'added' : updated ? 'updated' : 'same' };
  }

  /** 選んだ画像を1枚ずつ読み取って、確かめてから登録してもらう。確かめている間に、次の画像を読んでおく */
  async function scanImages(files, onDone) {
    const count = { added: 0, updated: 0, same: 0 };
    let isOpen = true;
    try {
      const pieces = (await fetchJSON('data/artifacts.json')).artifacts;
      const read   = i => {
        const wait = i < files.length ? ArtifactReader.read(files[i], pieces) : null;
        wait?.catch(() => {}); // 失敗は、その画像の番になったときに知らせる
        return wait;
      };
      let wait = read(0);
      for (let i = 0; i < files.length && isOpen; i++) {
        const title  = `画像から登録${files.length > 1 ? `（${i + 1}/${files.length}枚目）` : ''}`;
        const panel  = openPanel(title, `<div class="loading-state"><div class="spinner"></div><p>読み取っています...</p><p class="dmg-hint">${
          i ? '' : '初めて使うときは、読み取りの準備（約5MB）に少し時間がかかります。'}画像は、この端末の中だけで読み取ります。</p></div>`);
        const dialog = panel.body.closest('dialog');
        const closed = new Promise(resolve => { dialog.addEventListener('close', () => resolve(null)); });
        let found;
        try {
          found = await Promise.race([wait, closed]);
          if (!found) break; // 読んでいる途中で閉じたとき
          panel.close();
        } catch (e) {
          console.error('[artifact-ui.js]', e);
          panel.body.innerHTML = `<p class="relic-form__error" role="alert">${escape(e.message)}</p><button type="button" class="relic-btn relic-btn--main opt-start">${i + 1 < files.length ? '次の画像へ' : '閉じる'}</button>`;
          wait = read(i + 1);
          isOpen = await Promise.race([closed.then(() => false), new Promise(resolve => { panel.body.querySelector('button').addEventListener('click', () => resolve(true)); })]);
          if (isOpen) panel.close();
          continue;
        }
        wait = read(i + 1);
        isOpen = await new Promise(resolve => {
          openForm({
            scan: { title, found, onSkip: () => resolve(true), onClose: () => resolve(false) }, // 先に呼んだほうだけが効く
            onSave: ({ result }) => { count[result] += 1; resolve(true); },
          });
        });
      }
    } catch (e) {
      console.error('[artifact-ui.js]', e);
      openPanel('画像から登録', '<p class="relic-form__error" role="alert">データを読み込めませんでした。電波の状態を確かめて、もう一度試してください。</p>');
    }
    ArtifactReader.stop();
    if (count.added || count.updated || count.same) onDone({ ...count, characters: [] });
  }

  /* ── 読み込み ── */
  /** @param {Function} onDone - 読み込みが終わったときに呼ぶ */
  function openImport({ onDone }) {
    let uid = '';
    try { uid = localStorage.getItem('gw_uid') || ''; } catch { /* 保存できなくても使える */ }
    const { body, close } = openPanel('聖遺物を読み込む', `
      <section class="relic-import">
        <h3 class="dmg-effects__title">UIDから読み込む</h3>
        <p class="dmg-hint">ゲームのプロフィールに並べたキャラの聖遺物、武器、天賦などを読み込みます。ゲームの「プロフィール編集」で、「キャラクター詳細を公開」をオンにしておいてください。</p>
        <div class="relic-uid">
          <input class="dmg-input" type="text" inputmode="numeric" maxlength="10" placeholder="UID" aria-label="UID" value="${escape(uid)}">
          <button type="button" class="relic-btn relic-btn--main" data-action="uid">読み込む</button>
        </div>
        <div class="relic-manual" hidden>
          <p class="dmg-hint">データのページを開いて、文字を<strong>すべて選択してコピー</strong>し、ここに戻って貼り付けても読み込めます。</p>
          <a class="relic-btn" data-action="open" target="_blank" rel="noopener noreferrer">データを開く</a>
          <button type="button" class="relic-btn" data-action="paste">コピーしたデータを貼り付ける</button>
          <textarea class="dmg-input relic-paste" rows="3" placeholder="ボタンで貼り付けられないときは、ここに貼り付け" aria-label="コピーしたデータ"></textarea>
        </div>
      </section>
      <section class="relic-import">
        <h3 class="dmg-effects__title">画像から読み取る</h3>
        <p class="dmg-hint">ゲームで聖遺物の詳細を開いて撮ったスクリーンショットから、1枚につき1個を読み取ります。何枚でもまとめて選べます。</p>
        <label class="relic-btn relic-file">画像を選ぶ<input type="file" name="images" accept="image/*" multiple></label>
      </section>
      <section class="relic-import">
        <h3 class="dmg-effects__title">ファイルから読み込む</h3>
        <p class="dmg-hint">このサイトのバックアップ、「原神シミュII」のバックアップ、PC用ツール「Inventory Kamera」などの GOOD 形式のファイルを読み込めます。GOOD 形式なら、キャラのレベル、天賦、命ノ星座、武器も入ります。</p>
        <label class="relic-btn relic-file">ファイルを選ぶ<input type="file" accept=".json,application/json"></label>
      </section>
      <p class="relic-form__error" role="alert"></p>
      <div class="relic-preview"></div>`);
    const error   = body.querySelector('.relic-form__error');
    const preview = body.querySelector('.relic-preview');
    const input   = body.querySelector('.relic-uid input');
    const link    = body.querySelector('[data-action="open"]');
    const isUid   = () => /^\d{9,10}$/.test(input.value.trim());
    const manual  = body.querySelector('.relic-manual');
    const fail    = message => { error.textContent = message; preview.innerHTML = ''; error.scrollIntoView({ block: 'nearest' }); };

    const updateLink = () => {
      if (isUid()) link.href = UID_URL(input.value.trim());
      else link.removeAttribute('href');
    };
    const rememberUid = () => { try { localStorage.setItem('gw_uid', input.value.trim()); } catch { /* 次に入力し直すだけ */ } };
    input.addEventListener('input', updateLink);
    updateLink();

    async function read(text) {
      error.textContent = '';
      try {
        showPreview(await ArtifactStore.parse(text, sets, () => fetchJSON('data/uid.json')));
      } catch (e) {
        console.error('[artifact-ui.js]', e);
        fail(e.message);
      }
    }

    /** 中継サーバーから取得する */
    async function readUid(button) {
      button.disabled = true;
      error.textContent = '';
      try {
        const res = await fetch(`${UID_RELAY}/${input.value.trim()}`);
        const message = {
          400: 'UID が正しくありません。', 404: 'この UID のプレイヤーが見つかりません。', 424: 'ゲームのメンテナンス中のため、読み込めません。',
          429: 'アクセスが集中しています。しばらく待ってから試してください。',
        }[res.status];
        if (!res.ok) {
          manual.hidden = Boolean(message) && res.status !== 429;
          fail(message || '読み込めませんでした。時間をおいて試すか、上の方法で読み込んでください。');
          return;
        }
        await read(await res.text());
      } catch (e) {
        console.error('[artifact-ui.js]', e);
        manual.hidden = false;
        fail('読み込めませんでした。電波の状態を確かめてもう一度試すか、上の方法で読み込んでください。');
      } finally { button.disabled = false; }
    }

    function showPreview({ artifacts, characters, skipped, missing = 0, player }) {
      if (!artifacts.length && !characters.length) { fail('読み込める聖遺物がありませんでした。'); return; }
      const result = ArtifactStore.merge(artifacts);
      const text   = [`新しい聖遺物 ${result.added}個`, result.updated && `強化されたもの ${result.updated}個`, result.same && `登録済み ${result.same}個`].filter(Boolean).join('、');
      preview.innerHTML = `
        <div class="relic-preview__box">
          <p><strong>${player ? `${escape(player)} さんのデータ` : 'ファイルの中身'}</strong><br>${text}</p>
          ${characters.length ? `
            <p class="relic-preview__names">${characters.slice(0, NAMES_SHOWN).map(c => names[c.id] || c.id).join('、')}${characters.length > NAMES_SHOWN ? `、ほか${characters.length - NAMES_SHOWN}人` : ''}</p>
            <label class="dmg-check"><input type="checkbox" data-role="builds" checked> この${characters.length}人のレベル、武器、天賦、命ノ星座、装備も、ダメージ計算に入れる（今の入力は置き換わります）</label>` : ''}
          ${player ? '' : `
            <label class="dmg-check"><input type="checkbox" data-role="replace"> 今登録している聖遺物を消して、入れ替える</label>`}
          ${skipped ? `<p class="dmg-hint">★2以下など、読み込めないもの ${skipped}個は飛ばします。</p>` : ''}
          ${missing ? `<p class="dmg-hint">${player ? 'このサイトにまだ無いキャラ' : '元素が分からない旅人など、入れられないキャラ'} ${missing}人は飛ばします。</p>` : ''}
          <button type="button" class="relic-btn relic-btn--main" data-action="apply">読み込む</button>
        </div>`;
      preview.scrollIntoView({ block: 'end', behavior: 'smooth' });
      preview.querySelector('[data-action="apply"]').addEventListener('click', () => {
        const replace = preview.querySelector('[data-role="replace"]')?.checked;
        const { list, ids } = ArtifactStore.merge(artifacts, { replace });
        if (!ArtifactStore.save(list)) { fail('端末の空きが足りないため、保存できませんでした。'); return; }
        if (preview.querySelector('[data-role="builds"]')?.checked) saveBuilds(characters, artifacts, ids, Boolean(player));
        if (player) rememberUid();
        close();
        onDone({ ...result, characters });
      });
    }

    body.addEventListener('click', async e => {
      const action = e.target.closest('[data-action]')?.dataset.action;
      if (action === 'open' || action === 'uid') {
        if (!isUid()) { e.preventDefault(); fail('UID は9けたか10けたの数字で入力してください。'); return; }
        error.textContent = '';
        rememberUid();
        if (action === 'uid') await readUid(e.target.closest('button'));
      }
      if (action === 'paste') {
        try { await read(await navigator.clipboard.readText()); } catch { fail('貼り付けられませんでした。下の欄に貼り付けてください。'); }
      }
    });
    body.querySelector('.relic-paste').addEventListener('input', e => { if (e.target.value.trim()) read(e.target.value); });
    body.querySelector('[name="images"]').addEventListener('change', e => {
      const files = [...e.target.files];
      if (!files.length) return;
      close();
      scanImages(files, onDone);
    });
    body.querySelector('input[accept*="json"]').addEventListener('change', async e => {
      const [file] = e.target.files;
      if (file) await read(await file.text());
      e.target.value = ''; // 同じファイルをもう一度選べるようにする
    });
  }

  /** 読み込んだキャラの設定を、ダメージ計算ページの入力として保存する。効果のオンオフなどは残す。聖遺物が1つも無いキャラの装備は、always のときだけ外す */
  function saveBuilds(characters, artifacts, ids, always) {
    characters.forEach(({ id, build }) => {
      const key   = `gw_damage_${id}`;
      const equip = Object.fromEntries(artifacts.flatMap((a, i) => (a.owner === id ? [[a.slot, ids[i]]] : [])));
      let old = null;
      try { old = JSON.parse(localStorage.getItem(key)); } catch { /* 読めなければ作り直す */ }
      old = old || { effectStart: Defaults.get().effectStart };
      try {
        localStorage.setItem(key, JSON.stringify({ ...old, ...build, statMode: 'auto', ...((always || Object.keys(equip).length) && { artSource: 'equip', pieces: true, equip }) }));
      } catch { /* 聖遺物は保存できているので、装備はページで選べる */ }
    });
  }

  /** @param {Function} pick - 選んだ聖遺物（外すときは null）を渡して呼ぶ */
  function openPicker({ slot, current, pick }) {
    const { body, close } = openPanel(`${PIECE_SLOTS[slot].name}を選ぶ`, `
      <div class="relic-picker__tools">
        <select class="dmg-input dmg-select" aria-label="セットで絞り込む"></select>
        <select class="dmg-input dmg-select" aria-label="メインステータスで絞り込む"></select>
      </div>
      <div class="relic-list"></div>
      <div class="relic-panel__foot">
        ${current ? '<button type="button" class="relic-btn" data-action="none">外す</button>' : ''}
        <button type="button" class="relic-btn" data-action="new">新しく登録</button>
      </div>`);
    const list = ArtifactStore.all().filter(a => a.slot === slot);
    const [setSelect, mainSelect] = body.querySelectorAll('select');
    const owned = new Set(list.map(a => a.set));
    setSelect.innerHTML  = option('', 'すべてのセット') + setOptions('', s => owned.has(s.id));
    mainSelect.innerHTML = option('', 'すべてのメイン') + mainsOf(slot).filter(m => list.some(a => a.main === m)).map(m => option(m, statName(m))).join('');
    mainSelect.hidden    = mainsOf(slot).length < 2;
    const choose = a => { close(); pick(a); };
    const show   = listRenderer(body.querySelector('.relic-list'), choose, a => a.id === current);
    const update = () => show(sortBy(list.filter(a => (!setSelect.value || a.set === setSelect.value) && (!mainSelect.value || a.main === mainSelect.value)), 'score'),
      list.length ? '条件に合う聖遺物がありません。' : 'まだ登録されていません。「新しく登録」から追加できます。');
    [setSelect, mainSelect].forEach(el => el.addEventListener('change', update));
    body.addEventListener('click', e => {
      const action = e.target.closest('[data-action]')?.dataset.action;
      if (action === 'none') choose(null);
      if (action === 'new') { close(); openForm({ slot, onSave: pick }); }
    });
    update();
  }

  /* ── 一覧 ── */
  const SORTS = { newest: '新しく登録した順', score: '会心スコアが高い順', level: 'レベルが高い順' };
  function sortBy(list, key) {
    const order = list.map((a, i) => [a, i]);
    const value = { newest: ([, i]) => i, score: ([a]) => ArtifactStore.score(a), level: ([a]) => a.level * 10 + a.rarity }[key];
    return order.sort((x, y) => value(y) - value(x) || y[1] - x[1]).map(([a]) => a);
  }

  /** 数が多いときも重くならないよう、少しずつ出す */
  function listRenderer(box, onSelect, isCurrent = () => false) {
    const STEP = 60;
    let items = [];
    const add = () => {
      box.querySelector('.relic-more')?.remove();
      const from = box.children.length;
      items.slice(from, from + STEP).forEach(a => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `relic${isCurrent(a) ? ' is-active' : ''}`;
        button.innerHTML = cardHTML(a);
        button.addEventListener('click', () => onSelect(a));
        box.append(button);
      });
      if (items.length > from + STEP) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'relic-btn relic-more';
        more.textContent = `続きを表示（残り${items.length - from - STEP}個）`;
        more.addEventListener('click', add);
        box.append(more);
      }
    };
    return (list, emptyText) => {
      items = list;
      box.innerHTML = list.length ? '' : `<p class="dmg-hint">${emptyText}</p>`;
      if (list.length) add();
    };
  }

  return { init, cardHTML, openPanel, openForm, openImport, openPicker, listRenderer, sortBy, setOptions, statName, mainsOf, SORTS };
})();
