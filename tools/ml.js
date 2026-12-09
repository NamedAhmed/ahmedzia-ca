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
