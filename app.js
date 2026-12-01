/* تسميع المنظومات — يقرأ ملفات بصيغة tasmee3-poem/1 */
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const LS = {
  get(k, d) { try { const v = localStorage.getItem('tasmee3.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tasmee3.' + k, JSON.stringify(v)); } catch {} }
};

/* ---------- التطبيع والمقارنة ---------- */
const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;
function norm(w) {
  return w.replace(TASHKEEL, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^ء-يa-zA-Z0-9]/g, '');
}
function words(text) { return text.split(/\s+/).filter(w => norm(w)); }
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function sim(a, b) {
  if (a === b) return 1;
  // «و» و«ف» و«ال» الملتصقة لا تُعدّ خطأً كبيرًا
  const strip = x => x.replace(/^(و|ف)/, '').replace(/^ال/, '');
  if (strip(a) && strip(a) === strip(b)) return 0.9;
  return 1 - lev(a, b) / Math.max(a.length, b.length);
}
/* محاذاة بالبرمجة الديناميكية: target = [{w, n}], heard = [string] */
function align(target, heard, tol) {
  const T = target.map(t => norm(t.w)), H = heard.map(norm);
  const m = T.length, n = H.length;
  const cost = (i, j) => { const s = sim(T[i], H[j]); return s >= tol ? 1 - s : 1.2; };
  const D = Array.from({ length: m + 1 }, () => new Float32Array(n + 1));
  for (let i = 1; i <= m; i++) D[i][0] = i;
  for (let j = 1; j <= n; j++) D[0][j] = j * 0.9;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
    D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 0.9, D[i - 1][j - 1] + cost(i - 1, j - 1));
  const ops = []; let i = m, j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(D[i][j] - (D[i - 1][j - 1] + cost(i - 1, j - 1))) < 1e-4) {
      const s = sim(T[i - 1], H[j - 1]);
      ops.push({ t: i - 1, h: heard[j - 1], type: s === 1 ? 'ok' : s >= tol ? 'near' : 'sub' }); i--; j--;
    } else if (i > 0 && Math.abs(D[i][j] - (D[i - 1][j] + 1)) < 1e-4) { ops.push({ t: i - 1, type: 'miss' }); i--; }
    else { ops.push({ t: i - 1, h: heard[j - 1], type: 'extra' }); j--; }
  }
  return ops.reverse();
}

/* ---------- الحالة ---------- */
let poem = null;            // {id,title,author,chapters,abyat}
let poemsIndex = [];
let recog = null, recording = false, finalText = '', mediaRec = null, chunks = [];
let hintCount = 0, reviewQueue = null;

const settings = Object.assign({ engine: 'browser', localModel: 'Xenova/whisper-base', geminiKey: '', geminiModel: 'gemini-2.5-flash', tolerance: 75, showPromptFirst: true }, LS.get('settings', {}));
const saveSettings = () => LS.set('settings', settings);

function profiles() { return LS.get('profiles', ['مصطفى']); }
function curProfile() { return LS.get('profile', profiles()[0]); }
function progKey() { return 'progress.' + curProfile() + '.' + (poem ? poem.id : ''); }
function progress() { return LS.get(progKey(), {}); }
function saveProgress(p) { LS.set(progKey(), p); }

/* ---------- تحميل المنظومات ---------- */
function validate(p) {
  if (!p || p.format !== 'tasmee3-poem/1' || !Array.isArray(p.abyat) || !p.abyat.length) throw new Error('الملف ليس بصيغة tasmee3-poem/1');
  p.abyat.forEach((b, i) => { if (!b.s1) throw new Error('البيت ' + (i + 1) + ' بلا شطر أول'); b.n = i + 1; });
  p.chapters = p.chapters || [];
  p.id = p.id || 'custom';
  return p;
}
async function loadIndex() {
  try { poemsIndex = (await (await fetch('data/index.json', { cache: 'no-store' })).json()).poems || []; } catch { poemsIndex = []; }
  const custom = LS.get('customPoem', null);
  const chosen = LS.get('poemId', null);
  if (custom && (chosen === custom.id || !poemsIndex.length)) return setPoem(custom);
  const entry = poemsIndex.find(p => p.id === chosen) || poemsIndex[0];
  if (entry) { try { return setPoem(validate(await (await fetch('data/' + entry.file)).json())); } catch (e) { alert(e.message); } }
  if (custom) setPoem(custom);
}
function setPoem(p) {
  poem = p; LS.set('poemId', p.id);
  $('#poemTitle').textContent = p.title || 'منظومة';
  $('#poemMeta').textContent = [p.author, p.abyat.length + ' بيتًا'].filter(Boolean).join(' · ');
  $('#fromB').max = $('#toB').max = p.abyat.length;
  const r = LS.get('range.' + p.id, { from: 1, to: 1 });
  $('#fromB').value = r.from; $('#toB').value = r.to;
  const cs = $('#chapterSelect'); cs.innerHTML = '<option value="">— اختر بابًا —</option>';
  p.chapters.forEach((c, i) => cs.insertAdjacentHTML('beforeend', `<option value="${i}">${esc(c.title)} (${c.from}–${c.to})</option>`));
  cs.classList.toggle('hidden', !p.chapters.length);
  const au = $('#audioLink'); au.classList.toggle('hidden', !p.audio); if (p.audio) au.href = p.audio;
  renderPoemPicker();
  resetStage(); renderReview();
}
function renderPoemPicker() {
  let sel = $('#poemPicker');
  if (!sel) { sel = document.createElement('select'); sel.id = 'poemPicker'; sel.setAttribute('aria-label', 'المنظومة'); $('#tab-recite .range').prepend(sel); sel.onchange = async () => {
    if (sel.value === '__custom') return setPoem(LS.get('customPoem'));
    const e = poemsIndex.find(p => p.id === sel.value); setPoem(validate(await (await fetch('data/' + e.file)).json()));
  }; }
  const custom = LS.get('customPoem', null);
  sel.innerHTML = poemsIndex.map(p => `<option value="${p.id}">${esc(p.title)}</option>`).join('') + (custom ? `<option value="__custom">${esc(custom.title)} (ملصق)</option>` : '');
  sel.classList.toggle('hidden', sel.options.length < 2);
  sel.value = poem && poem.id === (custom && custom.id) && !poemsIndex.find(x => x.id === poem.id) ? '__custom' : poem ? poem.id : '';
  $('#textInfo').textContent = poem ? `المنظومة الحالية: ${poem.title} — ${poem.abyat.length} بيتًا، ${poem.chapters.length} بابًا.` : '';
}

/* ---------- تحليل النص الملصق (نفس قواعد المهارة) ---------- */
function parseText(raw, title, twoLines) {
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const abyat = [], chapters = []; let pending = null;
  const closeCh = () => { const c = chapters[chapters.length - 1]; if (c) c.to = abyat.length; };
  for (let line of lines) {
    if (line.startsWith('#')) { closeCh(); chapters.push({ title: line.replace(/^#+\s*/, ''), from: abyat.length + 1, to: abyat.length }); continue; }
    line = line.replace(/^[\(\[]?[0-9٠-٩]+[\)\]\-\.ـ:]?\s*/, '').replace(/\s*[\(\[][0-9٠-٩]+[\)\]]\s*$/, '');
    if (twoLines) { if (pending == null) { pending = line; continue; } abyat.push({ s1: pending, s2: line }); pending = null; continue; }
    const parts = line.split(/\s*(?:\.{3,}|…|\*{1,3}|\t+|\s{4,}|\s[-–]{2,}\s)\s*/).filter(Boolean);
    abyat.push(parts.length >= 2 ? { s1: parts[0], s2: parts.slice(1).join(' ') } : { s1: parts[0] || line, s2: '' });
  }
  if (pending) abyat.push({ s1: pending, s2: '' });
  closeCh();
  return validate({ format: 'tasmee3-poem/1', id: 'custom-' + Date.now(), title: title || 'منظومة ملصقة', chapters: chapters.filter(c => c.to >= c.from), abyat });
}

/* ---------- المدى والعرض ---------- */
function range() {
  const N = poem.abyat.length;
  let f = Math.max(1, Math.min(N, +$('#fromB').value || 1)), t = Math.max(f, Math.min(N, +$('#toB').value || f));
  $('#fromB').value = f; $('#toB').value = t; LS.set('range.' + poem.id, { from: f, to: t });
  return reviewQueue ? [reviewQueue[0]] : Array.from({ length: t - f + 1 }, (_, i) => f + i);
}
function targetWords(nums) {
  const out = [];
  nums.forEach(n => { const b = poem.abyat[n - 1];
    words(b.s1).forEach(w => out.push({ w, n, s: 1 }));
    if (b.s2) words(b.s2).forEach(w => out.push({ w, n, s: 2 })); });
  return out;
}
function resetStage() {
  if (!poem) { $('#prompt').innerHTML = 'أضف نص المنظومة من تبويب «النص».'; return; }
  hintCount = 0; finalText = ''; $('#live').textContent = ''; $('#typed').value = '';
  $('#resultCard').classList.add('hidden');
  const nums = range();
  const first = targetWords([nums[0]])[0];
  const label = nums.length > 1 ? `الأبيات ${nums[0]}–${nums[nums.length - 1]}` : `البيت ${nums[0]}`;
  $('#prompt').innerHTML = (reviewQueue ? `مراجعة (${reviewQueue.length} متبقية) · ` : '') + `<b>${label}</b>` + (settings.showPromptFirst && first ? ` — يبدأ بـ «${esc(first.w)}»` : '');
}
function showHint() {
  const tw = targetWords(range()); hintCount = Math.min(tw.length, hintCount + 1);
  $('#prompt').innerHTML = `<b>تلميح:</b> ` + tw.slice(0, hintCount).map(x => esc(x.w)).join(' ') + ' …';
}
function showText() {
  $('#prompt').innerHTML = range().map(n => { const b = poem.abyat[n - 1]; return `<div>${esc(b.s1)}<span class="sep">۞</span>${esc(b.s2 || '')}</div>`; }).join('');
}

/* ---------- التصحيح ---------- */
function evaluate(heardText) {
  const nums = range(), tw = targetWords(nums);
  const ops = align(tw, words(heardText), settings.tolerance / 100);
  const perWord = tw.map(() => ({ type: 'miss', extras: [] }));
  let lastT = -1; const leading = [];
  ops.forEach(o => {
    if (o.type === 'extra') { (lastT >= 0 ? perWord[lastT].extras : leading).push(o.h); return; }
    perWord[o.t] = { type: o.type, h: o.h, extras: [] }; lastT = o.t;
  });
  const good = perWord.filter(p => p.type === 'ok' || p.type === 'near').length;
  const pct = tw.length ? Math.round(100 * good / tw.length) : 0;
  const extras = ops.filter(o => o.type === 'extra').length;

  // التقدم لكل بيت
  const prog = progress(), now = Date.now();
  nums.forEach(n => {
    const idx = tw.map((t, i) => t.n === n ? i : -1).filter(i => i >= 0);
    const errs = idx.filter(i => !['ok', 'near'].includes(perWord[i].type)).length + idx.reduce((a, i) => a + perWord[i].extras.length, 0);
    const score = Math.max(0, Math.round(100 * (1 - errs / Math.max(1, idx.length))));
    const p = prog[n] || { tries: 0, errs: 0 };
    prog[n] = { tries: p.tries + 1, errs: p.errs + errs, last: score, at: now };
  });
  saveProgress(prog);

  // العرض
  let html = leading.length ? `<div class="bayt">${leading.map(h => `<span class="w extra">${esc(h)}</span>`).join(' ')}</div>` : '';
  nums.forEach(n => {
    const part = s => tw.map((t, i) => ({ t, i })).filter(x => x.t.n === n && x.t.s === s).map(({ t, i }) => {
      const p = perWord[i];
      const main = p.type === 'sub' ? `<span class="w sub">${esc(t.w)}<small>${esc(p.h)}</small></span>` : `<span class="w ${p.type}" title="${p.h ? esc(p.h) : ''}">${esc(t.w)}</span>`;
      return main + p.extras.map(h => ` <span class="w extra">${esc(h)}</span>`).join('');
    }).join(' ');
    const b = poem.abyat[n - 1];
    html += `<div class="bayt"><span class="num">${n}</span><span class="shatr">${part(1)}</span>${b.s2 ? `<span class="shatr">${part(2)}</span>` : ''}</div>`;
  });
  $('#resultBody').innerHTML = html;
  $('#score').textContent = `${pct}٪ ` + (pct === 100 && !extras ? '— ممتاز، بارك الله فيك 🌟' : pct >= 85 ? '— قريب جدًا' : '— تحتاج مراجعة');
  $('#resultCard').classList.remove('hidden');
  $('#resultCard').scrollIntoView({ behavior: 'smooth' });
  renderReview();
}

/* ---------- الصوت ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
async function toggleMic() {
  if (recording) return stopMic();
  finalText = ''; $('#live').textContent = '…أستمع';
  if (settings.engine === 'gemini' || settings.engine === 'local') {
    if (settings.engine === 'gemini' && !settings.geminiKey) { alert('أدخل مفتاح Gemini من الإعدادات'); return; }
    if (settings.engine === 'local' && !window.localASR) { alert('المحرك المحلي لم يُحمَّل بعد. افتح الإعدادات ونزّل النموذج (يحتاج إنترنت أول مرة فقط).'); return; }
    if (settings.engine === 'local') window.localASR.load(settings.localModel).catch(() => {}); // تجهيز النموذج أثناء الكلام
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = []; mediaRec = new MediaRecorder(stream);
      mediaRec.ondataavailable = e => chunks.push(e.data);
      mediaRec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: mediaRec.mimeType || 'audio/webm' });
        settings.engine === 'local' ? transcribeLocal(blob) : transcribeGemini(blob);
      };
      mediaRec.start();
    } catch (e) { alert('تعذّر الوصول إلى الميكروفون'); return; }
  } else {
    if (!SR) { alert('متصفحك لا يدعم التعرف على الصوت. استعمل Chrome، أو وضع الكتابة، أو Gemini.'); return; }
    recog = new SR(); recog.lang = 'ar-SA'; recog.continuous = true; recog.interimResults = true;
    recog.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += ' ' + e.results[i][0].transcript; else interim += e.results[i][0].transcript;
      }
      $('#live').textContent = (finalText + ' ' + interim).trim();
    };
    recog.onend = () => { if (recording) { try { recog.start(); } catch {} } };
    recog.onerror = e => { if (e.error === 'not-allowed') { alert('اسمح للمتصفح باستعمال الميكروفون'); recording = false; setMicUI(); } };
    recog.start();
  }
  recording = true; setMicUI();
}
function stopMic() {
  recording = false; setMicUI();
  if (mediaRec && mediaRec.state !== 'inactive') { $('#live').textContent = '…جارٍ التفريغ'; mediaRec.stop(); return; }
  if (recog) { recog.onend = null; recog.stop(); setTimeout(() => evaluate(finalText.trim() || $('#live').textContent), 400); }
}
function setMicUI() { const b = $('#micBtn'); b.classList.toggle('recording', recording); b.textContent = recording ? '⏹️ انتهيت — صحّح' : '🎙️ ابدأ التسميع'; }
async function transcribeLocal(blob) {
  try {
    $('#live').textContent = '…جارٍ التفريغ في جهازك';
    const t0 = performance.now();
    const text = await window.localASR.transcribe(blob, settings.localModel,
      p => { if (!p.ready) $('#live').textContent = `…تنزيل النموذج ${p.pct}% (${p.mb} م.ب)`; });
    console.log('local ASR', Math.round(performance.now() - t0) + 'ms', text);
    $('#live').textContent = text || '(لم يُسمع شيء)'; evaluate(text);
  } catch (e) { $('#live').textContent = 'تعذّر التفريغ المحلي: ' + e.message; }
}
async function transcribeGemini(blob) {
  try {
    const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(blob); });
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.geminiModel)}:generateContent`;
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.geminiKey },
      body: JSON.stringify({ contents: [{ parts: [
        { text: 'فرّغ هذا التسجيل العربي حرفيًا كما نُطق تمامًا، دون تصحيح أي كلمة ودون إكمال أو حذف، ودون تشكيل أو ترقيم. أخرج النص فقط.' },
        { inline_data: { mime_type: blob.type.split(';')[0] || 'audio/webm', data: b64 } }] }] }) });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error?.message || res.status);
    const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join(' ');
    $('#live').textContent = text; evaluate(text);
  } catch (e) { $('#live').textContent = 'تعذّر التفريغ: ' + e.message; }
}

/* ---------- المراجعة ---------- */
function dueList() {
  const prog = progress(), now = Date.now();
  return Object.entries(prog).map(([n, p]) => ({ n: +n, pri: (100 - p.last) * 2 + Math.min(60, (now - p.at) / 864e5 * 10) + (p.errs / p.tries) * 5 }))
    .filter(x => x.n <= poem.abyat.length).sort((a, b) => b.pri - a.pri);
}
function renderReview() {
  if (!poem) return;
  const prog = progress(), vals = Object.values(prog);
  const mastered = vals.filter(p => p.last === 100).length;
  $('#reviewStats').innerHTML = `<div><b>${vals.length}</b>بيتًا سمّعتها</div><div><b>${mastered}</b>متقنًا</div><div><b>${vals.length - mastered}</b>يحتاج مراجعة</div><div><b>${poem.abyat.length - vals.length}</b>لم يُسمَّع</div>`;
  $('#heat').innerHTML = poem.abyat.map(b => { const p = prog[b.n];
    const c = !p ? '#eee' : p.last === 100 ? '#9ad3ae' : p.last >= 80 ? '#ffe08a' : '#f4a29b';
    return `<span style="background:${c}" data-n="${b.n}" title="البيت ${b.n}">${b.n}</span>`; }).join('');
}

/* ---------- أدوات ---------- */
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function download(name, obj) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })); a.download = name; a.click(); }
function readFile(input, cb) { const f = input.files[0]; if (!f) return; const fr = new FileReader(); fr.onload = () => { try { cb(JSON.parse(fr.result)); } catch (e) { alert('ملف غير صالح: ' + e.message); } input.value = ''; }; fr.readAsText(f); }
function renderProfiles() { $('#profileSelect').innerHTML = profiles().map(p => `<option ${p === curProfile() ? 'selected' : ''}>${esc(p)}</option>`).join(''); }

/* ---------- الربط ---------- */
$$('.tabs button').forEach(b => b.onclick = () => {
  $$('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
});
$('#fromB').onchange = () => { if (+$('#toB').value < +$('#fromB').value) $('#toB').value = $('#fromB').value; resetStage(); };
$('#toB').onchange = resetStage;
['#fromB', '#toB'].forEach(id => $(id).addEventListener('focus', e => e.target.select()));
$('#chapterSelect').onchange = e => { const c = poem.chapters[e.target.value]; if (c) { $('#fromB').value = c.from; $('#toB').value = c.to; reviewQueue = null; resetStage(); } };
$('#micBtn').onclick = toggleMic;
$('#typeBtn').onclick = () => { $('#typed').classList.toggle('hidden'); $('#checkTyped').classList.toggle('hidden'); $('#typed').focus(); };
$('#checkTyped').onclick = () => evaluate($('#typed').value);
$('#hintBtn').onclick = showHint;
$('#showBtn').onclick = showText;
$('#retryBtn').onclick = resetStage;
$('#nextBtn').onclick = () => {
  if (reviewQueue) { reviewQueue.shift(); if (!reviewQueue.length) { reviewQueue = null; alert('انتهت المراجعة، أحسنت'); } return resetStage(); }
  const f = +$('#fromB').value, t = +$('#toB').value, size = t - f + 1, N = poem.abyat.length;
  const nf = t + 1 > N ? 1 : t + 1; $('#fromB').value = nf; $('#toB').value = Math.min(N, nf + size - 1); resetStage();
};
$('#reviewStart').onclick = () => {
  const due = dueList(), weak = due.filter(x => progress()[x.n].last < 100);
  const list = (weak.length ? weak : due).slice(0, 10).map(x => x.n);
  if (!list.length) return alert('لم تسمّع أي بيت بعد.');
  reviewQueue = list; $$('.tabs button')[0].click(); resetStage();
};
$('#heat').onclick = e => { const n = e.target.dataset.n; if (!n) return; reviewQueue = null; $('#fromB').value = $('#toB').value = n; $$('.tabs button')[0].click(); resetStage(); };
$('#saveText').onclick = () => {
  try { const p = parseText($('#poemInput').value, $('#titleInput').value.trim(), $('#twoLines').checked);
    LS.set('customPoem', p); setPoem(p); alert(`تم: ${p.abyat.length} بيتًا. راجع تقسيم الأشطر قبل التسميع.`); } catch (e) { alert(e.message); }
};
$('#exportJson').onclick = () => poem && download((poem.id || 'poem') + '.json', { ...poem, abyat: poem.abyat.map(({ n, ...b }) => b) });
$('#importJson').onchange = e => readFile(e.target, j => { const p = validate(j); LS.set('customPoem', p); setPoem(p); alert('تم استيراد ' + p.abyat.length + ' بيتًا'); });
$('#addProfile').onclick = () => { const n = prompt('اسم الحافظ:'); if (!n) return; const ps = profiles(); if (!ps.includes(n)) ps.push(n); LS.set('profiles', ps); LS.set('profile', n); renderProfiles(); resetStage(); renderReview(); };
$('#profileSelect').onchange = e => { LS.set('profile', e.target.value); reviewQueue = null; resetStage(); renderReview(); };
$$('input[name=engine]').forEach(r => { r.checked = r.value === settings.engine; r.onchange = () => { settings.engine = r.value; saveSettings(); }; });
$('#localModel').value = settings.localModel;
$('#localModel').onchange = e => { settings.localModel = e.target.value; saveSettings(); refreshLocalStatus(); };
async function refreshLocalStatus() {
  const el = $('#localStatus');
  if (!window.localASR) { el.textContent = navigator.onLine ? '…جارٍ تحميل المحرك' : 'المحرك غير محمَّل (يحتاج إنترنت أول مرة)'; return; }
  el.textContent = (await window.localASR.isCached(settings.localModel)) ? '✅ النموذج محفوظ في الجهاز ويعمل دون إنترنت' : 'لم يُنزَّل بعد';
}
window.addEventListener('localasr-ready', refreshLocalStatus); refreshLocalStatus();
$('#localDownload').onclick = async () => {
  if (!window.localASR) { alert('المحرك لم يُحمَّل بعد، تأكد من الاتصال بالإنترنت ثم أعد فتح الصفحة.'); return; }
  const b = $('#localDownload'); b.disabled = true;
  try {
    await window.localASR.load(settings.localModel, p => { $('#localStatus').textContent = p.ready ? 'تم' : `…تنزيل ${p.pct}% من ${p.mb} م.ب`; });
    await refreshLocalStatus();
  } catch (e) { $('#localStatus').textContent = 'فشل التنزيل: ' + e.message; }
  b.disabled = false;
};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
$('#geminiKey').value = settings.geminiKey; $('#geminiKey').onchange = e => { settings.geminiKey = e.target.value.trim(); saveSettings(); };
$('#geminiModel').value = settings.geminiModel; $('#geminiModel').onchange = e => { settings.geminiModel = e.target.value.trim(); saveSettings(); };
$('#tolerance').value = settings.tolerance; $('#tolVal').textContent = settings.tolerance + '%';
$('#tolerance').oninput = e => { settings.tolerance = +e.target.value; $('#tolVal').textContent = e.target.value + '%'; saveSettings(); };
$('#showPromptFirst').checked = settings.showPromptFirst; $('#showPromptFirst').onchange = e => { settings.showPromptFirst = e.target.checked; saveSettings(); resetStage(); };
$('#exportProgress').onclick = () => { const all = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('tasmee3.')) all[k] = localStorage.getItem(k); } download('tasmee3-backup.json', all); };
$('#importProgress').onchange = e => readFile(e.target, j => { Object.entries(j).forEach(([k, v]) => k.startsWith('tasmee3.') && localStorage.setItem(k, v)); location.reload(); });
$('#resetProfile').onclick = () => { if (confirm('مسح تقدم «' + curProfile() + '» في هذه المنظومة؟')) { saveProgress({}); renderReview(); } };

renderProfiles();
loadIndex();
