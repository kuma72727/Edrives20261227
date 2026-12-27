/* 復号しながら動画を再生するための中継役(Service Worker)。
 * - 暗号処理は一切しない。<video> からの Range リクエストを、開いているページへ転送して、返ってきた平文を返すだけ。
 * - /senc-stream/<id>/ 以外のリクエストには一切関与しない(キャッシュもしない)。
 * - ネットワークへは一切アクセスしない(fetch() は呼ばない)。 */
'use strict';

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const m = url.pathname.match(/\/senc-stream\/([A-Za-z0-9_-]{8,64})\//);
  if (!m) return;
  event.respondWith(serve(event.request, m[1]));
});

function ask(client, msg) {
  return new Promise(resolve => {
    const ch = new MessageChannel();
    ch.port1.onmessage = e => resolve(e.data);
    try { client.postMessage(msg, [ch.port2]); } catch (_) { resolve({ handled: false }); }
  });
}

async function serve(request, id) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const msg = { type: 'senc-range', id, range: request.headers.get('range') || '' };
  // 全ウィンドウに問い合わせ、そのidを持っているページの返事を採用する
  const reply = await new Promise(resolve => {
    let pending = clients.length;
    if (!pending) return resolve(null);
    const timer = setTimeout(() => resolve(null), 60000);
    for (const c of clients) {
      ask(c, msg).then(r => {
        if (r && r.handled) { clearTimeout(timer); resolve(r); }
        else if (--pending === 0) { clearTimeout(timer); resolve(null); }
      });
    }
  });
  if (!reply) return new Response('stream not available', { status: 404 });
  if (reply.error) return new Response(reply.error, { status: 500 });
  const h = { 'Content-Type': reply.type || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (reply.status === 416) { h['Content-Range'] = 'bytes */' + reply.total; return new Response(null, { status: 416, headers: h }); }
  h['Content-Length'] = String(reply.body.byteLength);
  if (reply.status === 206) h['Content-Range'] = 'bytes ' + reply.start + '-' + reply.end + '/' + reply.total;
  return new Response(reply.body, { status: reply.status, headers: h });
}
