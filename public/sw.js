/* Tu Carrera sin conexión.
 * - La app (/app/ y sus archivos) se guarda para abrir sin internet desde la pantalla de inicio.
 * - Páginas: primero la red (máx. 3 s); sin red o lenta, la copia guardada.
 * - Archivos con huella (/_astro/), lector de tickets (/ocr/), iconos y fuentes: primero la copia guardada.
 * - Nunca se guardan /api/ ni las llamadas a Google (los datos los guarda la app). */
const V = 'tc-v4', PAG = V + '-pag', EST = V + '-est', OCR = 'tc-ocr-v1', FUENTES = 'tc-fuentes-v1';
const VIVAS = [PAG, EST, OCR, FUENTES];
const BASE = ['/app/', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];

const ASTRO = /["'(](\/_astro\/[^"'()\s>]+)/g;
const IMPORTA = /["'](?:\.\/|\/_astro\/)([\w.\-]+\.(?:m?js|css))["']/g;
/** Guarda los archivos /_astro/ que usa una página y los que importan esos archivos (también los que se cargan al usar una función). */
async function guardaArchivos(html) {
  const est = await caches.open(EST), vistos = new Set();
  let cola = [...new Set([...html.matchAll(ASTRO)].map(m => m[1]))];
  while (cola.length) {
    const nuevos = [];
    await Promise.all(cola.filter(u => !vistos.has(u)).map(async u => {
      vistos.add(u);
      try {
        let r = await est.match(u, { ignoreVary: true });
        if (!r) { r = await fetch(u); if (!r.ok) return; await est.put(u, r.clone()); }
        if (/\.m?js$/.test(u)) for (const m of (await r.text()).matchAll(IMPORTA)) nuevos.push('/_astro/' + m[1]);
      } catch {}
    }));
    cola = nuevos;
  }
  // La fuente (Google Fonts): la hoja de estilos y sus archivos.
  const f = await caches.open(FUENTES);
  for (const [, css] of html.matchAll(/href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g)) {
    try {
      const url = css.replace(/&amp;/g, '&');
      if (await f.match(url, { ignoreVary: true })) continue;
      const r = await fetch(url, { mode: 'no-cors' }); await f.put(url, r);
      const r2 = await fetch(url); if (!r2.ok) continue;
      for (const [w] of (await r2.text()).matchAll(/https:\/\/fonts\.gstatic\.com\/[^)\s'"]+/g)) if (!(await f.match(w, { ignoreVary: true }))) { const x = await fetch(w); if (x.ok) await f.put(w, x); }
    } catch {}
  }
}
async function guardaPagina(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) return;
  await (await caches.open(PAG)).put(url, r.clone());
  await guardaArchivos(await r.text());
}
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(Promise.all([guardaPagina('/app/'), caches.open(EST).then(c => c.addAll(BASE.slice(1)))]).catch(() => {}));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => !VIVAS.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

/** Borra los /_astro/ que ya no usa ninguna página guardada (tras publicar una versión nueva). */
async function limpia() {
  const pag = await caches.open(PAG), est = await caches.open(EST), usados = new Set();
  let cola = [];
  for (const k of await pag.keys()) { const t = await (await pag.match(k)).text(); for (const m of t.matchAll(ASTRO)) cola.push(m[1]); }
  while (cola.length) {
    const u = cola.pop(); if (usados.has(u)) continue; usados.add(u);
    if (/\.m?js$/.test(u)) { const r = await est.match(u, { ignoreVary: true }); if (r) for (const m of (await r.text()).matchAll(IMPORTA)) cola.push('/_astro/' + m[1]); }
  }
  for (const k of await est.keys()) { const p = new URL(k.url).pathname; if (p.startsWith('/_astro/') && !usados.has(p)) await est.delete(k); }
}
/** Páginas: primero la red (como mucho 3 s si hay copia); sin red, la copia. */
async function pagina(req, fin) {
  const u = new URL(req.url), clave = u.pathname.startsWith('/app') ? '/app/' : u.pathname;
  const cache = await caches.open(PAG), guardada = await cache.match(clave);
  const antesP = guardada ? guardada.clone().text() : Promise.resolve('');
  const red = fetch(req).then(r => {
    if (!(r.ok && r.type === 'basic' && !r.redirected)) { fin(Promise.resolve()); return r; }
    const copia = r.clone();
    fin((async () => {
      const html = await copia.text(), antes = await antesP;
      if (html === antes) return;
      await cache.put(clave, new Response(html, { headers: copia.headers }));
      await guardaArchivos(html); if (antes) await limpia();
    })().catch(() => {}));
    return r;
  }, err => { fin(Promise.resolve()); throw err; });
  if (!guardada) return red.catch(async () => (await cache.match('/app/')) || Response.error());
  return Promise.race([red.catch(() => guardada), new Promise(ok => setTimeout(() => ok(guardada), 3000))]);
}
async function primeroCopia(req, nombre) {
  const c = await caches.open(nombre), x = await c.match(req, { ignoreSearch: true, ignoreVary: true });
  if (x) return x;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') c.put(req, r.clone());
  return r;
}
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || req.headers.has('range')) return;
  if (u.origin === location.origin) {
    if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/video/')) return;
    if (req.mode === 'navigate') {
      // Lo que se guarda por detrás termina aunque la respuesta ya se haya dado.
      let fin; const hecho = new Promise(ok => (fin = p => p.finally(ok)));
      e.waitUntil(Promise.race([hecho, new Promise(ok => setTimeout(ok, 30000))]));
      return e.respondWith(pagina(req, fin).catch(err => { fin(Promise.resolve()); throw err; }));
    }
    if (u.pathname.startsWith('/_astro/')) return e.respondWith(primeroCopia(req, EST));
    if (u.pathname.startsWith('/ocr/')) return e.respondWith(primeroCopia(req, OCR));
    if (BASE.includes(u.pathname)) return e.respondWith(primeroCopia(req, EST));
    return;
  }
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') e.respondWith(primeroCopia(req, FUENTES));
});
