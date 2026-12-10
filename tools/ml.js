// Main-thread helper: start a model worker, call it, and throw it away on failure.
const pool = new Map();

function start(key, init, onProgress) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./ml-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = e => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.loaded, m.total);
      else if (m.type === 'ready') resolve(w);
      else if (m.type === 'error') { w.terminate(); reject(new Error(m.message)); }
    };
    w.onerror = e => { w.terminate(); reject(new Error(e.message || 'worker failed to start')); };
    w.postMessage({ cmd: 'init', ...init });
  });
}

export async function getWorker(key, init, onProgress) {
  if (!pool.has(key)) {
    const p = start(key, init, onProgress);
    pool.set(key, p);
    p.catch(() => pool.delete(key));
  }
  return pool.get(key);
}

export async function call(key, msg, transfer = []) {
  const w = await pool.get(key);
  return new Promise((resolve, reject) => {
    w.onmessage = e => {
      const m = e.data;
      if (m.type === 'result') resolve(m);
      else if (m.type === 'error') { w.terminate(); pool.delete(key); reject(new Error(m.message)); }
    };
    w.onerror = e => { w.terminate(); pool.delete(key); reject(new Error(e.message || 'worker crashed')); };
    w.postMessage({ cmd: 'run', ...msg }, transfer);
  });
}

export const isLoaded = key => pool.has(key);

// Upscale a canvas by the model's native factor, tile by tile, in a worker.
// onTile(done, total, lastTileMs) fires after each tile so the UI can animate between tiles.
const PAD = 8;
export async function upscaleCanvas(canvas, wkey, native, onTile, TILE = 96) {
  const W = canvas.width, H = canvas.height, ctx = canvas.getContext('2d');
  const res = document.createElement('canvas'); res.width = W * native; res.height = H * native;
  const rctx = res.getContext('2d');
  const cols = Math.ceil(W / TILE), rows = Math.ceil(H / TILE), total = cols * rows;
  let n = 0;
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    const t0 = performance.now();
    const x0 = tx * TILE, y0 = ty * TILE, x1 = Math.min(W, x0 + TILE), y1 = Math.min(H, y0 + TILE);
    const ex0 = Math.max(0, x0 - PAD), ey0 = Math.max(0, y0 - PAD), ex1 = Math.min(W, x1 + PAD), ey1 = Math.min(H, y1 + PAD);
    const tw = ex1 - ex0, th = ey1 - ey0, id = ctx.getImageData(ex0, ey0, tw, th);
    const o = await call(wkey, { data: id.data, width: tw, height: th }, [id.data.buffer]);
    const oc = document.createElement('canvas'); oc.width = o.width; oc.height = o.height;
    oc.getContext('2d').putImageData(new ImageData(o.rgba, o.width, o.height), 0, 0);
    // copy only the tile body (drop the overlap margin) to avoid seams
    rctx.drawImage(oc, (x0 - ex0) * native, (y0 - ey0) * native, (x1 - x0) * native, (y1 - y0) * native,
      x0 * native, y0 * native, (x1 - x0) * native, (y1 - y0) * native);
    onTile?.(++n, total, performance.now() - t0);
  }
  return res;
}
