// Re-encode a gif until it fits a size limit, giving up resolution or frame rate first.
// encode({w, fps}) -> Blob. prio 'fps' keeps the frame rate and shrinks the picture; 'res' keeps the picture and drops frames.
export async function fitToLimit(encode, { limit, prio, w, fps, minW = 96, minFps = 5, tries = 5, onTry }) {
  let blob = null;
  for (let i = 0; i < tries; i++) {
    blob = await encode({ w, fps }); onTry?.(i, blob.size, w, fps);
    if (!limit || blob.size <= limit) return { blob, w, fps, fit: true };
    const r = Math.max(0.2, limit * 0.92 / blob.size), pw = w, pf = fps;
    const shrink = () => { w = Math.max(minW, Math.floor(w * Math.sqrt(r) / 2) * 2); };
    if (prio === 'fps') shrink();
    else { const nf = Math.max(minFps, Math.round(fps * r)); if (nf < fps) fps = nf; else shrink(); }
    if (w === pw && fps === pf) break;       // nothing left to give up
  }
  return { blob, w, fps, fit: false };
}
