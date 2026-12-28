/**
 * sw.js — 「全データを保存」した端末で、保存済みのファイルを表示する
 * ============================================================
 * js/offline.js が、保存が終わったときにだけ登録する（保存していない人には動かない）。
 *   画像       … 保存済みのものをそのまま使う
 *   それ以外   … 保存済みのものをすぐ表示し、裏で新しいものに取り替える（次に開いたときに反映）
 *   保存に無い … ふつうに通信する
 * ============================================================
 */
const CACHE_NAME = 'gw-offline'; // js/offline.js と同じ名前
const LIST_PATH  = '/data/files.json';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  // 保存用の取得には、保存済みのものを返さない
  if (url.pathname === LIST_PATH || request.headers.has('X-Offline-Save')) return;

  const path = url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname;
  event.respondWith((async () => {
    const saved = await caches.match(path, { cacheName: CACHE_NAME });
    if (!saved) return fetch(request);
    if (!path.startsWith('/images/')) event.waitUntil(refresh(path));
    return saved;
  })());
});

async function refresh(path) {
  try {
    const res = await fetch(path, { cache: 'no-cache' });
    // 待っている間に削除されていたら、書き戻さない
    if (res.ok && await caches.match(path, { cacheName: CACHE_NAME })) {
      await (await caches.open(CACHE_NAME)).put(path, res);
    }
  } catch { /* 電波がないときは、保存済みのものを使い続ける */ }
}
