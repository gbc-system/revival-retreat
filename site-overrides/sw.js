/* Bump SW, UI, HTML and asset tags together; regenerate shell.json hashes after every release edit.
   Each release installs and verifies a complete offline shell before activation. */
const VERSION='65',SCOPE=new URL(self.registration.scope).pathname,CACHE='revival-shell-v'+VERSION+':'+SCOPE;
const local=path=>new URL(path,self.location.href);
async function network(request,timeout=7000){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);try{return await fetch(request,{cache:'no-store',signal:controller.signal})}finally{clearTimeout(timer)}}
async function hash(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')}
self.addEventListener('install',event=>event.waitUntil((async()=>{const manifestURL=local('./shell.json');manifestURL.searchParams.set('rv',VERSION);const response=await network(manifestURL,15000);if(!response.ok)throw Error('release manifest unavailable');const manifest=await response.json();if(manifest.version!==VERSION||!Array.isArray(manifest.files)||manifest.files.length>100)throw Error('release manifest mismatch');const cache=await caches.open(CACHE);try{await Promise.all(manifest.files.map(async item=>{if(typeof item.path!=='string'||!item.path.startsWith('./')||item.path.includes('..')||!(/^[a-f0-9]{64}$/.test(item.sha256)))throw Error('invalid shell path or hash');const url=local(item.path);if(url.origin!==self.location.origin||!url.pathname.startsWith(SCOPE))throw Error('outside shell scope');url.searchParams.set('rv',VERSION);const result=await network(new Request(url),30000);if(!result.ok||await hash(await result.clone().arrayBuffer())!==item.sha256)throw Error('shell integrity mismatch: '+item.path);await cache.put(local(item.path),result)}));await cache.put(local('./shell.json'),new Response(JSON.stringify(manifest),{headers:{'Content-Type':'application/json'}}));await self.skipWaiting()}catch(error){await caches.delete(CACHE);throw error}})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{if(event.data?.type==='RV_SHELL_INFO')event.ports?.[0]?.postMessage({version:VERSION,cache:CACHE})});
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==self.location.origin||!url.pathname.startsWith(SCOPE)||url.pathname.includes('/published/')||url.pathname.endsWith('/shell.json'))return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE),relative=url.pathname.slice(SCOPE.length);
  if(event.request.mode==='navigate'){
   try{const response=await network(event.request);if(response.ok){const html=await response.clone().text(),version=html.match(/name="rv-shell-version" content="(\d+)"/);if(version&&Number(version[1])>=Number(VERSION))return response}}catch{}
   const route=relative===''||relative==='index.html'?'./index.html':relative==='admin.html'?'./admin.html':relative==='update.html'?'./update.html':null;const cached=route?await cache.match(local(route)):await cache.match(event.request,{ignoreSearch:true});if(cached)return cached;throw Error('offline page unavailable');
  }
  const requested=url.searchParams.get('rv');if(requested&&requested!==VERSION){const response=await network(event.request,15000);if(!response.ok)throw Error('requested shell release unavailable');return response}
  const cached=await cache.match(event.request,{ignoreSearch:true});if(cached)return cached;return network(event.request,15000);
 })());
});
