// Encodes one time range of a video (and/or its audio) to an mp4, off the main thread.
import * as MB from '../vendor/mediabunny.mjs';

onmessage = async ({ data: d }) => {
  try {
    const input = new MB.Input({ source: new MB.BlobSource(d.file), formats: MB.ALL_FORMATS });
    const target = new MB.BufferTarget();
    const output = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const video = !d.video ? { discard: true } : { codec: 'avc', forceTranscode: true, hardwareAcceleration: 'prefer-hardware', keyFrameInterval: 4,
      quality: new MB.Quality({ bitrate: d.vk * 1000, bitrateMode: 'constant' }),
      ...(d.h < d.srcH ? { width: d.w, height: d.h, fit: 'fill' } : {}), ...(d.fps ? { frameRate: d.fps } : {}) };
    const audio = !d.audio ? { discard: true } : { forceTranscode: true, quality: new MB.Quality({ bitrate: d.audio * 1000 }) };
    const conv = await MB.Conversion.init({ input, output, trim: { start: d.start, end: d.end }, video, audio });
    if (!conv.isValid) {
      if (!d.video) { postMessage({ type: 'done', buf: null }); return; }   // no audio track in the source
      throw new Error('fast-unsupported');
    }
    if (d.video && conv.discardedTracks.some(x => x.track.type === 'video' && x.reason !== 'discarded_by_user')) throw new Error('fast-unsupported');
    conv.onProgress = f => postMessage({ type: 'p', f });
    await conv.execute();
    const buf = target.buffer;
    postMessage({ type: 'done', buf }, [buf]);
  } catch (e) { postMessage({ type: 'err', message: String(e && e.message || e) }); }
};
