// Tilefall 64 - AA Software Ltd
// Network-first: players get the newest version whenever they're online,
// and the last version they played still works offline.
const CACHE='tilefall64';
const FILES=['./','index.html','styles.css','game.js','lib/qrcode.js','fonts/press-start-2p.woff2','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png','logo.png','privacy.html','licences.html','licences/APACHE-2.0.txt','fonts/FONT-LICENSE.txt'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE).map(n=>caches.delete(n)))));self.clients.claim()});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok||r.type==='opaque'){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy))}return r})
    .catch(()=>caches.match(e.request).then(hit=>hit||caches.match('index.html'))))});
