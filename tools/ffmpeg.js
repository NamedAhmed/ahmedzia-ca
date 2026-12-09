// ffmpeg.wasm loader shared by convert and compress. The wrapper is vendored (same origin, so its worker
// starts); the 32 MB core is fetched once from a CDN and kept in the Cache API.
import { FFmpeg } from './vendor/ffmpeg/index.js';

const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
let ff = null, loading = null, onLog = null;

async function cachedBlobURL(url, type, onProgress) {
  let cache = null; try { cache = await caches.open('azca-ffmpeg'); } catch {}
  let res = cache && await cache.match(url), fromCache = !!res;
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error('could not download ffmpeg core: ' + res.status);
    const total = Number(res.headers.get('content-length')) || 32232419, reader = res.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(got, total); }
    res = new Response(new Blob(parts), { headers: { 'content-type': type } });
    if (cache) { try { await cache.put(url, res.clone()); } catch {} }
  }
  return { url: URL.createObjectURL(new Blob([await res.blob()], { type })), fromCache };
}

// onProgress(loaded, total, fromCache): downloading the engine the first time only
export function getFFmpeg(onProgress) {
  if (ff?.loaded) return Promise.resolve(ff);
  if (loading) return loading;
  loading = (async () => {
    try { navigator.storage?.persist?.(); } catch {}
    const f = new FFmpeg();
    f.on('log', e => onLog?.(e.message));
    let wasmBytes = 0;
    const js = await cachedBlobURL(`${CORE}/ffmpeg-core.js`, 'text/javascript');
    const wasm = await cachedBlobURL(`${CORE}/ffmpeg-core.wasm`, 'application/wasm', (l, t) => { wasmBytes = l; onProgress?.(l, t, false); });
    onProgress?.(1, 1, wasm.fromCache);
    await f.load({ coreURL: js.url, wasmURL: wasm.url });
    ff = f; return f;
  })();
  loading.finally(() => { loading = null; });
  return loading;
}

// stop whatever is running; the next getFFmpeg() starts a fresh engine
export function killFFmpeg() { try { ff?.terminate(); } catch {} ff = null; loading = null; }

const tsec = s => { const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null; };

// Run ffmpeg with args. onTime(seconds, speed) comes from ffmpeg's own log lines, which update far more
// often than the library's progress event. Returns the full log.
export async function run(args, { onTime } = {}) {
  const f = await getFFmpeg(), lines = [];
  onLog = m => {
    lines.push(m);
    if (lines.length > 400) lines.shift();
    const t = /time=(\d+:\d+:\d+(?:\.\d+)?)/.exec(m);
    if (t && onTime) onTime(tsec(t[1]), Number((/speed=\s*([\d.]+)x/.exec(m) || [])[1]) || 0);
  };
  try {
    const code = await f.exec(args);
    if (code !== 0) throw new Error(lines.filter(l => /error|invalid|unknown|not found|unsupported|failed/i.test(l)).pop() || `ffmpeg exited with code ${code}`);
    return lines;
  } finally { onLog = null; }
}

export async function putFile(name, data) { const f = await getFFmpeg(); await f.writeFile(name, data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer())); }
export async function getFile(name) { const f = await getFFmpeg(); return f.readFile(name); }
export async function rmFile(name) { try { await (await getFFmpeg()).deleteFile(name); } catch {} }
