/* 保存用ワーカー: 暗号化/復号の出力を、端末の保存領域(OPFS)へ逐次書き込む。
 * iOS 16〜25 の Safari は、メインスレッドからの書き込み(createWritable)が使えず、
 * ワーカー内の createSyncAccessHandle だけが使える。そのための小さな補助ファイル。
 * 暗号処理は一切しない・通信もしない(受け取ったバイト列をファイルに書くだけ)。 */
'use strict';
let handle = null, pos = 0, fname = null;

self.onmessage = async ev => {
  const m = ev.data || {};
  try {
    if (m.op === 'open') {
      const root = await navigator.storage.getDirectory();
      const fh = await root.getFileHandle(m.name, { create: true });
      handle = await fh.createSyncAccessHandle();
      handle.truncate(0); pos = 0; fname = m.name;
    } else if (m.op === 'write') {
      if (!handle) throw new Error('not open');
      const u8 = new Uint8Array(m.buf.buffer, m.buf.byteOffset, m.buf.byteLength);
      let off = 0;
      while (off < u8.length) {
        const n = handle.write(u8.subarray(off), { at: pos });
        if (!(n > 0)) throw new Error('write failed (storage full?)');
        off += n; pos += n;
      }
    } else if (m.op === 'close') {
      if (handle) { handle.flush(); handle.close(); handle = null; }
    } else if (m.op === 'abort') {
      try { if (handle) { handle.close(); handle = null; } } catch (_) {}
      try { const root = await navigator.storage.getDirectory(); if (fname) await root.removeEntry(fname); } catch (_) {}
    }
    self.postMessage({ id: m.id, ok: true });
  } catch (e) {
    self.postMessage({ id: m.id, ok: false, error: String((e && e.message) || e) });
  }
};
