const CACHE="mahal-finance-v1";
const ROOT="/financetracker/";
const ASSETS=[ROOT,ROOT+"index.html",ROOT+"style.css",ROOT+"core.js",ROOT+"app.js",ROOT+"manifest.webmanifest",ROOT+"icon-192.png",ROOT+"icon-512.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("mahal-finance-")&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=="GET"||u.origin!==self.location.origin||!u.pathname.startsWith(ROOT))return;
 if(e.request.mode==="navigate"){e.respondWith(fetch(e.request).then(res=>{if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(ROOT,copy));return res;}return caches.match(ROOT).then(r=>r||res);}).catch(()=>caches.match(ROOT)));return;}
 if(!ASSETS.includes(u.pathname))return;
 e.respondWith(caches.match(u.pathname).then(hit=>hit||fetch(e.request))); 
});
