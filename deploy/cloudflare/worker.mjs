import {menuSocialDocument} from './menu-social.mjs';
import {publicMenuResponse} from './public-snapshots.mjs';
import {parseStaticRoute} from '../../apps/web-static/src/routes.mjs';
/** Same-origin gateway. Backend activation is explicit and fails closed. */
export function backendURL(env) {
  if (env.TAKO_BACKEND_READY !== 'true') return null;
  try {
    const url = new URL(env.TAKO_EDGE_URL);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co') || url.username || url.password || url.search || url.hash || !/^\/functions\/v1\/[a-z0-9-]+\/?$/.test(url.pathname)) return null;
    return url;
  } catch { return null; }
}
async function freshDocument(response) {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Takomenu-UI', 'mobile-rounded-20261012');
  return new Response(response.body, {status:response.status,statusText:response.statusText,headers});
}
const unavailable = () => Response.json({error:'Servizio temporaneamente non disponibile'}, {status:503,headers:{'Cache-Control':'no-store'}});
const customerMenuPath=path=>/^\/api\/customer\/restaurant\/[a-f0-9-]{36}\/menu$/.test(path);
export function catalogRequest(request){
  const url=new URL(request.url);
  if(!customerMenuPath(url.pathname)||!['GET','HEAD'].includes(request.method))return request;
  url.searchParams.set('catalogOnly','1');
  return new Request(url,request);
}
/** Public menu catalog keeps its approved read-only policy, independently of legacy tenant settings. */
export async function readOnlyMenu(response,method){
  if(method==='HEAD'||response.status!==200)return response;
  let data;try{data=await response.json()}catch{return unavailable()}
  if(!data||typeof data!=='object'||Array.isArray(data))return unavailable();
  data.features={...(data.features||{}),customerOrderingEnabled:false,reservationsEnabled:false};
  const headers=new Headers(response.headers);
  for(const key of ['Content-Length','Content-Encoding','ETag'])headers.delete(key);
  headers.set('Content-Type','application/json; charset=utf-8');
  headers.set('Cache-Control','no-store');
  return new Response(JSON.stringify(data),{status:response.status,headers});
}
export async function proxy(request, env, fetcher = fetch, options = {}) {
  const base = backendURL(env);
  if (!base) return unavailable();
  if(typeof env.TAKO_GATEWAY_SECRET!=='string'||env.TAKO_GATEWAY_SECRET.length<32)return unavailable();
  const trustedIP=request.headers.get('CF-Connecting-IP');
  if(!trustedIP)return unavailable();
  const incoming = new URL(request.url);
  const target = new URL(base.href.replace(/\/$/, '') + incoming.pathname + incoming.search);
  const headers = new Headers(request.headers);
  for (const key of ['host','connection','x-forwarded-host','x-forwarded-proto','x-forwarded-for','forwarded','x-tako-gateway-secret','x-tako-gateway-origin','x-tako-client-ip','x-tako-gateway-received-at','x-restaurant-id','x-user-id','x-role']) headers.delete(key);
  headers.set('x-forwarded-host', incoming.host);
  headers.set('x-forwarded-proto', 'https');
  headers.set('x-tako-gateway-secret',env.TAKO_GATEWAY_SECRET);
  headers.set('x-tako-gateway-origin',incoming.origin);
  headers.set('x-tako-client-ip',trustedIP);
  if(Number.isSafeInteger(options.receivedAt))headers.set('x-tako-gateway-received-at',String(options.receivedAt));
  // Origin, Cookie, Authorization, CSRF and multipart boundary remain intact.
  try {
    const upstream = await fetcher(new Request(target, {method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual',duplex:'half',signal:request.signal}));
    const responseHeaders = new Headers(upstream.headers);
    // Supabase replaces HTML Content-Type and CSP. Only the two server-generated account pages opt in.
    const emailNonce=responseHeaders.get('X-Takomenu-Email-Nonce');
    if (['GET','HEAD'].includes(request.method) && ['/api/web-accounts/email/settings','/api/web-accounts/email/confirm'].includes(incoming.pathname) && upstream.ok && /^[A-Za-z0-9+/]{24}$/.test(emailNonce||'')) {
      responseHeaders.set('Content-Type','text/html; charset=utf-8');
      responseHeaders.set('Content-Security-Policy',`default-src 'none'; script-src 'nonce-${emailNonce}'; style-src 'nonce-${emailNonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
      responseHeaders.set('X-Content-Type-Options','nosniff');
      responseHeaders.set('Cache-Control','no-store');
      responseHeaders.delete('X-Takomenu-Email-Nonce');
    }
    const image=/^\/uploads\/[a-f0-9-]{36}\/[A-Za-z0-9_-]{16}\.(?:jpg|png|webp|gif)$/.test(incoming.pathname)&&['GET','HEAD'].includes(request.method)&&upstream.ok&&/^image\/(?:jpeg|png|webp|gif)(?:;|$)/.test(upstream.headers.get('Content-Type')||'');
    if(!image)responseHeaders.set('Cache-Control','no-store');
    const cookies = upstream.headers.getSetCookie?.() ?? [];
    if (cookies.length) {
      responseHeaders.delete('Set-Cookie');
      for (const cookie of cookies) responseHeaders.append('Set-Cookie',cookie.replace(/;\s*Domain=[^;]+/ig,'').replace(/;\s*Path=\/functions\/v1\/[^;]+/ig,'; Path=/'));
    }
    const location = responseHeaders.get('Location');
    if (location) {
      const redirect = new URL(location,target);
      if (redirect.origin === target.origin && redirect.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/')) {
        responseHeaders.set('Location',incoming.origin + redirect.pathname.slice(base.pathname.replace(/\/$/, '').length) + redirect.search + redirect.hash);
      }
    }
    return new Response(upstream.body,{status:upstream.status,statusText:upstream.statusText,headers:responseHeaders});
  } catch { return unavailable(); }
}
// Webhook WhatsApp (22/10): dopo un deploy dell'edge il router Supabase può tenere ferma la richiesta oltre i 15 s di Twilio.
// Twilio allora chiude, e con request.signal la richiesta inoltrata moriva con lui: il messaggio del titolare andava perso.
// Qui il corpo (piccolo, form firmato) si legge subito, la richiesta verso Supabase NON eredita il segnale del client
// e resta viva in ctx.waitUntil (fino a 30 s dopo la chiusura di Twilio). L'ora di arrivo al gateway viaggia nell'header
// x-tako-gateway-received-at (impostato solo qui, rimosso se arriva dall'esterno) così l'edge può capire che è in ritardo.
export const TWILIO_WEBHOOK_PATH='/api/whatsapp/twilio';
export async function twilioWebhook(request,env,ctx,fetcher=fetch,now=Date.now){
  const receivedAt=now();
  let body;try{body=await request.arrayBuffer()}catch{return unavailable()}
  // Request nuova senza signal: la chiusura di Twilio non interrompe più l'inoltro.
  const detached=new Request(request.url,{method:'POST',headers:request.headers,body});
  const work=proxy(detached,env,fetcher,{receivedAt});
  if(ctx?.waitUntil)ctx.waitUntil(work.catch(()=>{}));
  return work;
}
// Rilettura live (17/10): dopo un segnale del menu i telefoni rileggono con ?live=<k> (gettone casuale del cambio, 16 hex).
// Il primo telefono del data center legge dall'origine; gli altri, nello stesso momento, aspettano la sua copia
// (Cache API del data center, 60 s, chiave = locale + menuId + lang + k) invece di colpire tutti insieme la read-edge.
// Solo risposte 200, senza Set-Cookie. k nuovo a ogni cambio: nessuna copia può essere più vecchia del segnale che l'ha chiesta.
const LIVE_TOKEN=/^[a-f0-9]{16}$/,LIVE_WAIT_MS=1500,LIVE_POLL_MS=50
export function liveCacheKeys(request){
  const url=new URL(request.url),k=url.searchParams.get('live');
  if(request.method!=='GET'||!customerMenuPath(url.pathname)||!k||!LIVE_TOKEN.test(k))return null;
  const key=new URL('https://takoitalia.com/__live-menu'+url.pathname);
  for(const name of ['menuId','lang'])key.searchParams.set(name,url.searchParams.get(name)||'');
  key.searchParams.set('k',k);
  const lock=new URL(key);lock.searchParams.set('lock','1');
  return {key:new Request(key,{method:'GET'}),lock:new Request(lock,{method:'GET'})};
}
const liveCopy=(response,state)=>{const headers=new Headers(response.headers);headers.delete('Set-Cookie');headers.set('Cache-Control','no-store');headers.set('X-Takomenu-Live',state);return new Response(response.body,{status:200,headers})};
export async function liveMenu(request,ctx,load,cache=caches.default,sleep=ms=>new Promise(r=>setTimeout(r,ms))){
  const keys=liveCacheKeys(request);if(!keys)return load();
  try{
    let hit=await cache.match(keys.key);if(hit)return liveCopy(hit,'HIT');
    if(await cache.match(keys.lock)){
      for(let waited=0;waited<LIVE_WAIT_MS;waited+=LIVE_POLL_MS){await sleep(LIVE_POLL_MS);hit=await cache.match(keys.key);if(hit)return liveCopy(hit,'WAIT');if(!(await cache.match(keys.lock)))break}
    }else await cache.put(keys.lock,new Response('1',{headers:{'Cache-Control':'public, s-maxage=10'}}));
  }catch{return load()}
  const response=await load();
  try{
    if(response.status===200){const copy=new Headers(response.headers);copy.delete('Set-Cookie');copy.set('Cache-Control','public, s-maxage=60');const saving=cache.put(keys.key,new Response(await response.clone().arrayBuffer(),{status:200,headers:copy})).catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(saving);else await saving}
    else{const clearing=cache.delete(keys.lock).catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(clearing)}
  }catch{}
  const headers=new Headers(response.headers);headers.set('X-Takomenu-Live','MISS');return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
// File con hash Vite nel nome (assets/nome-XXXXXXXX.ext): il contenuto non cambia mai, cache di un anno.
export function hashedAsset(path,response){if(!response.ok||!/^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(?:js|css|ttf|woff2|png|svg|webp|jpg)$/.test(path))return response;const headers=new Headers(response.headers);headers.set('Cache-Control','public, max-age=31536000, immutable');return new Response(response.body,{status:response.status,headers})}
const worker = {
  async fetch(request, env,ctx) {
    const path = new URL(request.url).pathname;
    // Preserve existing Victoria print links, but render from the current published menu.
    const victoriaPrint={
      '/takomenu-public/victoria-vigilia-2026.pdf':'486df685-e5c1-4a64-8b72-9358b01a10e3',
      '/takomenu-public/victoria-natale-2026.pdf':'525927ae-1193-46db-9c15-15ce19ba253a'
    };
    if(victoriaPrint[path]&&['GET','HEAD'].includes(request.method)){
      const next=new URL('/api/public/menu-document/528e263c-634e-4695-9632-6c5cc6a3302f/'+victoriaPrint[path],request.url);
      const lang=new URL(request.url).searchParams.get('lang');if(lang)next.searchParams.set('lang',lang);
      return new Response(null,{status:302,headers:{Location:next.href,'Cache-Control':'no-store'}});
    }

    // An activated gateway reads published data from the operational backend.
    // Immutable snapshots are used only while the cloud backend is disabled.
    if(customerMenuPath(path)&&!['GET','HEAD'].includes(request.method))return Response.json({error:'Metodo non consentito'},{status:405,headers:{Allow:'GET, HEAD'}});
    if(customerMenuPath(path)&&request.method==='GET'&&backendURL(env)&&new URL(request.url).searchParams.has('live')&&typeof caches!=='undefined'){const plain=new URL(request.url);plain.searchParams.delete('live');return liveMenu(request,ctx,()=>worker.fetch(new Request(plain,request),env,ctx))}
    if(path===TWILIO_WEBHOOK_PATH&&request.method==='POST'&&backendURL(env))return twilioWebhook(request,env,ctx);
    if (/^\/(api|uploads)(\/|$)/.test(path) && backendURL(env)) {
      const isImage=/^\/uploads\/[a-f0-9-]{36}\/[A-Za-z0-9_-]{16}\.(?:jpg|png|webp|gif)$/.test(path)&&['GET','HEAD'].includes(request.method);
      const cacheKey=isImage?new Request(new URL(path,request.url),{method:'GET'}):null;
      const cache=isImage&&typeof caches!=='undefined'?caches.default:null;
      if(cache&&cacheKey){const hit=await cache.match(cacheKey);if(hit)return request.method==='HEAD'?new Response(null,{status:hit.status,headers:hit.headers}):hit;}
      const readPath=isImage||customerMenuPath(path)||['/api/auth/bootstrap','/api/agency/restaurants','/api/menu-workspace','/api/menu-workspace/presentation','/api/menu-workspace/publish/diff','/api/menu-workspace/status','/api/auth/me','/api/orders/active','/api/tables/rooms','/api/tables/waiter-calls','/api/reservations','/api/stats/dashboard','/api/restaurants/me','/api/agency/me'].includes(path);
      const readEnv=['GET','HEAD'].includes(request.method)&&readPath&&backendURL({...env,TAKO_EDGE_URL:env.TAKO_READ_EDGE_URL})?{...env,TAKO_EDGE_URL:env.TAKO_READ_EDGE_URL}:env;
      let response=await proxy(catalogRequest(request),readEnv);
      if([501,502,503,504].includes(response.status)&&readEnv!==env){const prior=response;response=await proxy(catalogRequest(request),env);const cookies=prior.headers.getSetCookie?.()||[];if(cookies.length){const headers=new Headers(response.headers);for(const cookie of cookies)headers.append('Set-Cookie',cookie);response=new Response(response.body,{status:response.status,headers})}}
      if(cache&&cacheKey&&request.method==='GET'&&response.ok&&/^image\//.test(response.headers.get('Content-Type')||'')&&/public.*immutable/.test(response.headers.get('Cache-Control')||'')){const saving=cache.put(cacheKey,response.clone()).catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(saving);}

      return customerMenuPath(path)?readOnlyMenu(response,request.method):response;
    }
    const snapshot=await publicMenuResponse(request,env);if(snapshot)return snapshot;
    if(path==='/menu'||path==='/menu/')return new Response('Pagina non disponibile',{status:410,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
    if(path.startsWith('/takomenu-public/'))return hashedAsset(path.slice('/takomenu-public'.length),await env.ASSETS.fetch(new Request(new URL(path.slice('/takomenu-public'.length),request.url),request)));
    if(path.startsWith('/takomenu-app/'))return hashedAsset(path.slice('/takomenu-app'.length),await env.ASSETS.fetch(new Request(new URL(path.slice('/takomenu-app'.length),request.url),request)));
    if(path.startsWith('/public-menu-data/'))return new Response('Not found',{status:404});
    if (/^\/(api|uploads)(\/|$)/.test(path)) return proxy(request,env);
    if (/^\/socket\.io(\/|$)/.test(path)) return Response.json({error:'Usare il polling della webapp'}, {status:404,headers:{'Cache-Control':'no-store'}});
    if (path === '/staff') return Response.redirect(new URL('/staff/',request.url),301);
    if (path === '/staff/') return freshDocument(await env.ASSETS.fetch(new Request(new URL('/staff/index.html',request.url),request)));
    if(/^\/(?:onboarding-(?:preview|claim)|trial-menu|leads-demo)\//.test(path)){const doc=await env.ASSETS.fetch(new Request(new URL('/index.html',request.url),request));const headers=new Headers(doc.headers);headers.set('Cache-Control','no-store');headers.set('X-Robots-Tag','noindex, nofollow, noarchive');headers.set('Referrer-Policy','no-referrer');headers.set('Content-Security-Policy',"frame-ancestors 'none'");return new Response(doc.body,{status:doc.status,headers})}
    const route = parseStaticRoute(path);
    if (!['home','not-found'].includes(route.kind)) return freshDocument(await menuSocialDocument(await env.ASSETS.fetch(new Request(new URL('/index.html',request.url),request)),route,request.method));
    const asset=await env.ASSETS.fetch(request);if(/^\/staff\/(?:app\.[a-f0-9]{12}\.js|lib\/react(?:-dom)?-18\.3\.1\.production\.min\.js)$/.test(path)&&asset.ok){const headers=new Headers(asset.headers);headers.set('Cache-Control','public, max-age=31536000, immutable');return new Response(asset.body,{status:asset.status,headers})}return asset;
  }
};
export default worker;
