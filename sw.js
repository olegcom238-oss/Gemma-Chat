const CACHE='gemma-chat-v1';
const ASSETS=[
  './',
  './index.html',
  './style.css',
  './script.js',
  './manifest.json',
  './icon.svg'
];
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)));
  self.skipWaiting();
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch',e=>{
  // Не кэшируем запросы к модели
  if(e.request.url.includes('/v1/chat/completions')||e.request.url.includes('/v1/models')){
    return;
  }
  e.respondWith(
    caches.match(e.request).then(cached=>{
      return cached||fetch(e.request).then(res=>{
        if(res.status===200&&e.request.method==='GET'){
          const clone=res.clone();
          caches.open(CACHE).then(c=>c.put(e.request,clone));
        }
        return res;
      }).catch(()=>caches.match('./index.html'));
    })
  );
});