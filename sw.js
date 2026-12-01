/* عامل الخدمة: يحفظ ملفات التطبيق ومكتبة المحرك المحلي ليعمل التطبيق دون إنترنت.
   ملفات النموذج نفسها تحفظها مكتبة transformers.js في ذاكرة «transformers-cache». */
const CACHE = 'tasmee3-v1';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'local-asr.js', 'data/index.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tasmee3-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // ملفات التطبيق: الشبكة أولًا (لتصل التحديثات) ثم المحفوظ عند انقطاع الإنترنت
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
  } else if (url.hostname === 'cdn.jsdelivr.net') {
    // مكتبة المحرك وملفات onnxruntime: المحفوظ أولًا
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
      return res;
    })));
  }
});
