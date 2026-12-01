/* تسميع المنظومات — المحرك المحلي: Whisper داخل المتصفح (transformers.js)
   يُنزَّل النموذج مرة واحدة ويُحفظ في ذاكرة المتصفح، ثم يعمل دون إنترنت. */
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';

env.allowLocalModels = false;
env.useBrowserCache = true;

let asr = null, loadedId = null, loading = null;

async function load(modelId, onProgress) {
  if (asr && loadedId === modelId) return asr;
  if (loading && loading.id === modelId) return loading.p;
  const files = {};
  const p = pipeline('automatic-speech-recognition', modelId, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: e => {
      if (!onProgress) return;
      if (e.status === 'progress' && e.total) {
        files[e.file] = { loaded: e.loaded, total: e.total };
        const all = Object.values(files);
        const loaded = all.reduce((s, f) => s + f.loaded, 0), total = all.reduce((s, f) => s + f.total, 0);
        onProgress({ pct: Math.round(loaded / total * 100), mb: Math.round(total / 1048576) });
      } else if (e.status === 'ready') onProgress({ pct: 100, ready: true });
    }
  }).then(r => { asr = r; loadedId = modelId; loading = null; return r; })
    .catch(e => { loading = null; throw e; });
  loading = { id: modelId, p };
  return p;
}

/* يحوّل تسجيل MediaRecorder إلى موجة 16 كيلوهرتز أحادية */
async function toPCM16k(blob) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    if (buf.numberOfChannels === 1) return buf.getChannelData(0);
    const a = buf.getChannelData(0), b = buf.getChannelData(1), out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2;
    return out;
  } finally { ctx.close(); }
}

async function transcribe(blob, modelId, onProgress) {
  const r = await load(modelId, onProgress);
  const pcm = await toPCM16k(blob);
  const out = await r(pcm, { language: 'arabic', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
  return (Array.isArray(out) ? out.map(o => o.text).join(' ') : out.text || '').trim();
}

async function isCached(modelId) {
  try {
    const c = await caches.open('transformers-cache');
    const keys = await c.keys();
    return keys.some(k => k.url.includes('/' + modelId + '/') && k.url.includes('.onnx'));
  } catch { return false; }
}

window.localASR = { load, transcribe, isCached };
window.dispatchEvent(new Event('localasr-ready'));
