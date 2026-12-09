// Runs model inference off the main thread. One worker = one model on one device.
// A failed session is thrown away by terminating the worker, so it cannot poison later runs.
import { pipeline, AutoModel, AutoProcessor, RawImage } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

let run = null;

function progress() {
  const files = {};
  let total = false;
  return p => {
    // v4 reports an overall figure; prefer it, it does not jump backwards as new files start
    if (p.status === 'progress_total') { total = true; postMessage({ type: 'progress', loaded: p.loaded, total: p.total }); return; }
    if (total) return;
    if (p.status === 'progress' && p.file) files[p.file] = p;
    const all = Object.values(files);
    if (all.length) postMessage({ type: 'progress', loaded: all.reduce((a, b) => a + b.loaded, 0), total: all.reduce((a, b) => a + b.total, 0) });
  };
}

async function build({ task, model, device, dtype }) {
  const opts = { device, dtype, progress_callback: progress() };
  if (task === 'bg') {
    if (model === 'briaai/RMBG-1.4') {
      // not supported by the generic pipeline: load model + processor directly
      const m = await AutoModel.from_pretrained(model, { ...opts, config: { model_type: 'custom' } });
      const proc = await AutoProcessor.from_pretrained(model, { config: {
        do_normalize: true, do_pad: false, do_rescale: true, do_resize: true, image_mean: [0.5, 0.5, 0.5],
        feature_extractor_type: 'ImageFeatureExtractor', image_std: [1, 1, 1], resample: 2, rescale_factor: 1 / 255, size: { width: 1024, height: 1024 } } });
      return async ({ url }) => {
        const image = await RawImage.fromURL(url);
        const { pixel_values } = await proc(image);
        const { output } = await m({ input: pixel_values });
        const mk = await RawImage.fromTensor(output[0].mul(255).to('uint8')).resize(image.width, image.height);
        return { width: image.width, height: image.height, alpha: new Uint8Array(mk.data) };
      };
    }
    const pipe = await pipeline('background-removal', model, opts);
    return async ({ url }) => {
      const out = await pipe(url), r = Array.isArray(out) ? out[0] : out;
      const a = new Uint8Array(r.width * r.height);
      for (let i = 0; i < a.length; i++) a[i] = r.data[i * r.channels + (r.channels - 1)];
      return { width: r.width, height: r.height, alpha: a };
    };
  }
  if (task === 'sr') {
    const pipe = await pipeline('image-to-image', model, opts);
    return async ({ data, width, height }) => {
      // data: RGBA pixels of one tile
      const rgb = new Uint8ClampedArray(width * height * 3);
      for (let i = 0, j = 0; i < data.length; i += 4) { rgb[j++] = data[i]; rgb[j++] = data[i + 1]; rgb[j++] = data[i + 2]; }
      const o = await pipe(new RawImage(rgb, width, height, 3)), r = Array.isArray(o) ? o[0] : o;
      const rgba = new Uint8ClampedArray(r.width * r.height * 4);
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += r.channels) { rgba[i] = r.data[j]; rgba[i + 1] = r.data[j + 1]; rgba[i + 2] = r.data[j + 2]; rgba[i + 3] = 255; }
      return { width: r.width, height: r.height, rgba };
    };
  }
  throw new Error('unknown task ' + task);
}

onmessage = async ({ data }) => {
  try {
    if (data.cmd === 'init') { run = await build(data); postMessage({ type: 'ready' }); }
    else if (data.cmd === 'run') {
      const r = await run(data), buf = r.alpha || r.rgba;
      postMessage({ type: 'result', ...r }, [buf.buffer]);
    }
  } catch (e) { postMessage({ type: 'error', message: String(e && e.message || e) }); }
};
