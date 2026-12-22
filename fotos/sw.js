const prefix='caw-fotos:'+self.registration.scope, release=14;
const version=prefix+'-'+release;
const files=["./address.js","./app.js","./camera.css","./camera.js","./directory.js","./directory-ui.js","./directory.css","./export.js","./file-photo.js","./photo-editor.js","./photo-pdf.js","./photo-editor.css","./icon-192.png","./icon-512.png","./icon.svg","./imaging.js","./import.js","./index.html","./manifest.webmanifest","./metadata.js","./prime.js","./roteiro.js","./send.js","./sensors.js","./storage.js","./style.css","./team-sync.js","./team-ui.js","./team.css","./torre.svg","./ui.js","./zip.js"];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  // Uma atualização não pode misturar o modelo de legenda antigo com a interface nova.
  await cache.addAll(files.map(path=>new Request(path+'?v='+release,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()) if(name.startsWith(prefix+'-')&&name!==version)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||!url.href.startsWith(self.registration.scope))return;
  const file='./'+url.pathname.slice(new URL(self.registration.scope).pathname.length);
  const key=file==='./'?'./index.html':file;
  if(files.includes(key)) event.respondWith(caches.open(version).then(async cache=>
    (await cache.match(key+'?v='+release))||fetch(event.request)));
});
