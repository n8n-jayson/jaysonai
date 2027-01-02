const CACHE="mahal-finance-v5";
const ROOT="/financetracker/";
const ASSETS=[ROOT,ROOT+"index.html",ROOT+"style-v5.css",ROOT+"core-v5.js",ROOT+"app-v5.js",ROOT+"manifest.webmanifest",ROOT+"icon-192.png",ROOT+"icon-512.png",ROOT+"talos-buddy-v1.webp"];
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(url=>new Request(url,{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("mahal-finance-")&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=="GET"||u.origin!==self.location.origin||!u.pathname.startsWith(ROOT))return;
 if(e.request.mode==="navigate"){e.respondWith(caches.open(CACHE).then(c=>c.match(ROOT)).then(r=>r||fetch(e.request)));return;}
 if(!ASSETS.includes(u.pathname))return;
 e.respondWith(caches.open(CACHE).then(c=>c.match(u.pathname)).then(hit=>hit||fetch(e.request)));
});
