/**
 * offline.js — サイトの全データを端末に保存する
 * ============================================================
 * キャラ図鑑の「全データを保存」を押すと、data/files.json にある全ファイルを保存し、
 * sw.js を登録する。以降は保存済みのファイルを表示するので、電波がなくても見られる。
 *
 * 保存済みの端末では、サイトを開いたときに data/files.json を見比べて、
 * 変わったファイルだけを取り直す（タブを開くごとに1回）。
 * ============================================================
 */
(() => {
  const CACHE_NAME  = 'gw-offline'; // sw.js と同じ名前
  const LIST_PATH   = '/data/files.json';
  const CHECKED_KEY = 'gw_offline_checked';
  const PARALLEL    = 48;  // 同時に取得する数
  const RECORD_EACH = 100; // この数ごとに途中経過を記録する（中断しても続きから始めるため）

  if (!('serviceWorker' in navigator) || !('caches' in window)) return;

  const panel = document.getElementById('offlinePanel');
  let busy = false;

  /** 保存の記録 { files: { パス: 内容の印 }, complete, savedAt }。保存していなければ null */
  async function loadRecord() {
    const res = await caches.match(LIST_PATH, { cacheName: CACHE_NAME });
    return res ? res.json() : null;
  }

  async function fetchList() {
    const res = await fetch(LIST_PATH, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${LIST_PATH} の取得失敗 (HTTP ${res.status})`);
    return res.json();
  }

  /** 1ファイルを取得する。一瞬の通信切れで止まらないように、失敗したら少し待ってやり直す。
   *  一覧に残っているだけで、もう無いファイルなら null（それだけで全体を止めない） */
  async function fetchFile(path) {
    for (let retry = 0; ; retry++) {
      try {
        const res = await fetch(path, { cache: 'no-cache', headers: { 'X-Offline-Save': '1' } });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`${path} の取得失敗 (HTTP ${res.status})`);
        return res;
      } catch (e) {
        if (retry >= 2) throw e;
        await new Promise(resolve => setTimeout(resolve, 1000 * (retry + 1)));
      }
    }
  }

  /** 足りないファイルと変わったファイルを保存する */
  async function save(list, onProgress = () => {}) {
    const cache  = await caches.open(CACHE_NAME);
    const files  = (await loadRecord())?.files || {};
    const record = complete => cache.put(LIST_PATH, new Response(
      JSON.stringify({ files, complete, savedAt: Date.now() }),
      { headers: { 'Content-Type': 'application/json' } }
    ));

    const total = Object.keys(list.files).length;
    const queue = Object.keys(list.files).filter(path => files[path] !== list.files[path]);
    let done    = total - queue.length;
    let failure = null;
    onProgress(done, total);

    const work = async () => {
      while (queue.length && !failure) {
        const path = queue.shift();
        try {
          const res = await fetchFile(path);
          if (res) {
            await cache.put(path, res);
            files[path] = list.files[path];
          }
          onProgress(++done, total);
          if (done % RECORD_EACH === 0) await record(false);
        } catch (e) {
          failure = failure || e;
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    if (failure) {
      // 空き容量が足りないと記録もできないことがある。元の原因のほうを伝える
      await record(false).catch(() => {});
      throw failure;
    }

    // サイトから無くなったファイルを消す
    for (const path of Object.keys(files)) {
      if (path in list.files) continue;
      await cache.delete(path);
      delete files[path];
    }
    await record(true);
  }

  async function removeAll() {
    const registration = await navigator.serviceWorker.getRegistration('/');
    await registration?.unregister();
    await caches.delete(CACHE_NAME);
  }

  /** 保存済みの端末で、サイトの更新を取り込む */
  async function update() {
    try {
      if (sessionStorage.getItem(CHECKED_KEY)) return;
    } catch { /* 記録できないときは毎回確かめる */ }
    if (!await navigator.serviceWorker.getRegistration('/')) return;
    const record = await loadRecord();
    if (!record || busy) return;
    busy = true;
    try {
      const list    = await fetchList();
      const changed = !record.complete
        || Object.keys({ ...record.files, ...list.files }).some(path => record.files[path] !== list.files[path]);
      if (changed) await save(list);
      try { sessionStorage.setItem(CHECKED_KEY, '1'); } catch { /* 次も確かめるだけ */ }
    } catch (e) {
      console.warn('[offline.js] 更新を確かめられませんでした（保存済みのデータを表示します）', e.message);
    } finally {
      busy = false;
    }
  }

  /* ── キャラ図鑑の保存欄 ── */
  function show(text, label, onClick) {
    panel.hidden = false;
    panel.querySelector('.offline-panel__text').textContent = text;
    const button = panel.querySelector('button');
    button.hidden = !label;
    button.textContent = label || '';
    button.onclick = onClick || null;
  }

  async function showState() {
    const record = await loadRecord();
    const active = await navigator.serviceWorker.getRegistration('/');
    if (record && active) {
      show('保存済み', '削除', async () => {
        await removeAll();
        await showState();
      });
    } else if (record) {
      show('保存が途中です', '続きから保存', startSave);
    } else {
      show('', '全データを保存（約18MB）', startSave);
    }
  }

  async function startSave() {
    if (busy) return;
    busy = true;
    show('保存中…');
    try {
      // 端末の空き容量が減ったときに消されにくくする（断られても保存はできる）
      navigator.storage?.persist?.().catch(() => {});
      await save(await fetchList(), (done, total) =>
        show(`保存中 ${Math.floor(done / total * 100)}%（このまま開いておいてください）`));
      await navigator.serviceWorker.register('/sw.js');
      await showState();
    } catch (e) {
      console.error('[offline.js] 保存エラー:', e);
      show(e.name === 'QuotaExceededError'
        ? '端末の空き容量が足りません'
        : '通信できず、途中で止まりました', '続きから保存', startSave);
    } finally {
      busy = false;
    }
  }

  (async () => {
    if (panel) await showState();
    await update();
    if (panel && !busy) await showState();
  })().catch(e => console.warn('[offline.js]', e.message));
})();
