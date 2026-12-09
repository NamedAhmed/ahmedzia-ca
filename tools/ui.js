// Shared UI helpers: a progress bar that moves smoothly between real updates, and model loading
// that says whether the model comes from the browser cache or the network.
import { getWorker, isLoaded } from './ml.js';

export function progress(wrap, bar, label) {
  let target = 0, shown = 0, raf = 0, msg = '', t0 = 0, creep = null, ind = false, timer = 0;
  const frame = now => {
    if (wrap.hidden) { raf = 0; clearInterval(timer); timer = 0; return; }
    if (creep) {
      const k = 1 - Math.exp(-(now - creep.t) / creep.est);       // approaches hi, never reaches it
      target = creep.lo + (creep.hi - creep.lo) * k * 0.94;
    }
    shown += (target - shown) * 0.25;
    if (Math.abs(target - shown) < 0.0005) shown = target;
    bar.style.width = (shown * 100).toFixed(2) + '%';
    if (label) label.textContent = msg + (t0 ? ` · ${((now - t0) / 1000).toFixed(0)}s` : '');
    if (wrap.hidden) { raf = 0; clearInterval(timer); timer = 0; } else raf = requestAnimationFrame(frame);
  };
  // rAF is paused in background tabs; the timer keeps the label and bar honest there
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); if (!timer) timer = setInterval(() => frame(performance.now()), 250); };
  const api = {
    start(m = '') { wrap.hidden = false; target = shown = 0; creep = null; msg = m; t0 = performance.now(); ind = false; wrap.classList.remove('ind'); kick(); },
    set(f, m) { creep = null; ind = false; wrap.classList.remove('ind'); target = Math.max(target, Math.min(1, f)); if (m != null) msg = m; kick(); },
    // move from lo toward hi over roughly `est` ms (use while a step with no real progress events is running)
    creepTo(lo, hi, est, m) { creep = { lo, hi, est: Math.max(200, est), t: performance.now() }; target = Math.max(target, lo); if (m != null) msg = m; ind = false; wrap.classList.remove('ind'); kick(); },
    wait(m) { creep = null; ind = true; wrap.hidden = false; wrap.classList.add('ind'); msg = m; kick(); },
    text(m) { msg = m; },
    done() { creep = null; wrap.classList.remove('ind'); wrap.hidden = true; if (label) label.textContent = ''; },
    reset() { target = shown = 0; t0 = performance.now(); }
  };
  return api;
}

export async function isCached(model) {
  try { return !!(await (await caches.open('transformers-cache')).match(`https://huggingface.co/${model}/resolve/main/config.json`)); } catch { return false; }
}

// ask the browser not to evict downloaded models
export function keepStorage() { try { navigator.storage?.persist?.(); } catch {} }

// load (or reuse) a model worker, reporting honest status through a progress object
export async function loadModel(wkey, init, p, name) {
  keepStorage();
  if (isLoaded(wkey)) return getWorker(wkey, init);
  const cached = await isCached(init.model);
  p.start(cached ? `loading ${name} from cache` : `downloading ${name}`);
  p.wait(cached ? `loading ${name} from cache` : `downloading ${name}`);
  let best = 0, started = false;
  const w = await getWorker(wkey, init, (l, t) => {
    if (cached || !t) return;                       // cached files stream instantly: not a download
    started = true; best = Math.max(best, l / t);
    p.set(best, `downloading ${name} · ${(l / 1e6).toFixed(0)} / ${(t / 1e6).toFixed(0)} MB`);
    if (l >= t * 0.999) p.wait(`starting ${name} (a few seconds on first start)`);
  });
  return w;
}
