/**
 * worker.js — UID のデータを enka.network から取得して、サイトに渡す中継サーバー（Cloudflare Workers）
 * ============================================================
 * enka.network は、ほかのサイトのブラウザからの直接の読み込みを許可していないので、間に入って渡すだけ。
 * 使えるのは ALLOWED_ORIGINS のサイトからだけで、UID やデータは記録しない。
 * 置き方は README.md。
 * ============================================================
 */
const ALLOWED_ORIGINS = ['https://kaityooo.github.io'];

export default {
  async fetch(request) {
    const origin  = request.headers.get('Origin');
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const headers = { 'Access-Control-Allow-Origin': allowed ? origin : ALLOWED_ORIGINS[0], Vary: 'Origin', 'Content-Type': 'application/json; charset=utf-8' };
    const reply   = (status, body) => new Response(body, { status, headers });
    if (!allowed) return reply(403, '{"error":"origin"}');
    if (request.method === 'OPTIONS') return reply(204, null);
    if (request.method !== 'GET') return reply(405, '{"error":"method"}');
    const uid = new URL(request.url).pathname.slice(1);
    if (!/^\d{9,10}$/.test(uid)) return reply(400, '{"error":"uid"}');

    let res;
    try {
      res = await fetch(`https://enka.network/api/uid/${uid}/`, { headers: { 'User-Agent': 'uid-relay/1.0' }, signal: AbortSignal.timeout(20000) });
    } catch { return reply(502, '{"error":"upstream"}'); }
    if (!res.ok) return reply(res.status, JSON.stringify({ error: 'upstream' }));
    return reply(200, res.body);
  },
};
