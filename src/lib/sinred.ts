/* Modo sin conexión.
 * - Cola de cambios: lo que se apunta sin red se guarda aquí (IndexedDB, con sus archivos) y se sube en orden al volver.
 * - Documentos: si la persona lo elige, los PDF y fotos de Drive se guardan en este dispositivo para verlos sin red.
 * - Lector de tickets: se bajan sus archivos para que lea tickets sin conexión.
 * Todo vive solo en este navegador: no hay servidores nuevos. */

const DB = 'tc-sinred';
let dbP: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbP) dbP = new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('cola', { keyPath: 'k', autoIncrement: true }); d.createObjectStore('docs'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => { dbP = null; ko(r.error); };
  });
  return dbP;
}
function tx<T>(store: string, modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  return db().then(d => new Promise<T>((ok, ko) => {
    const t = d.transaction(store, modo), s = t.objectStore(store);
    const r = fn(s) as IDBRequest | undefined;
    t.oncomplete = () => ok(r ? r.result : (undefined as any)); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error);
  }));
}

/** ¿El fallo es por falta de conexión (y no un error de Google)? */
export function esRed(e: any) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return e instanceof TypeError || /Failed to fetch|NetworkError|Load failed|network|SIN_RED/i.test(String(e?.message || ''));
}

/* ---------- cola de cambios ---------- */
export interface Cambio { k?: number; action: string; payload: any; t: number; cuenta: string; err?: string }
const cuenta = () => { try { return localStorage.getItem('mar-email') || ''; } catch { return ''; } };

export async function encola(action: string, payload: any) {
  await tx('cola', 'readwrite', s => s.add({ action, payload, t: Date.now(), cuenta: cuenta() } as Cambio));
  avisa();
}
/** Los cambios pendientes de esta cuenta, en el orden en que se hicieron. */
export async function cola(): Promise<Cambio[]> {
  try { const c = cuenta(); return ((await tx<Cambio[]>('cola', 'readonly', s => s.getAll())) || []).filter(x => x.cuenta === c); } catch { return []; }
}
export async function quita(k: number) { await tx('cola', 'readwrite', s => s.delete(k)); avisa(); }
export async function marca(x: Cambio) { await tx('cola', 'readwrite', s => s.put(x)); avisa(); }
let nCola = 0;
export const pendientes = () => nCola;
const oyentes: (() => void)[] = [];
export function alCambiar(f: () => void) { oyentes.push(f); }
function avisa() { cola().then(c => { nCola = c.length; oyentes.forEach(f => f()); }); }
avisa();

/** Una línea legible para la lista de cambios pendientes. */
export function describe(x: Cambio) {
  const p = x.payload || {}, eur = (n: any) => (+n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
  switch (x.action) {
    case 'saveContract': return `Contrato: ${p.contrato?.titulo || 'sin título'}${p.file || p.facFile ? ' (con documento)' : ''}`;
    case 'deleteContract': return 'Borrar un contrato';
    case 'saveGasto': return `Gasto: ${p.gasto?.concepto || 'sin concepto'} · ${eur(p.gasto?.base)}${p.file ? ' (con ticket)' : ''}`;
    case 'deleteGasto': return 'Borrar un gasto';
    case 'saveViaje': return 'Viaje: alojamiento y desplazamiento';
    case 'saveCliente': return `Cliente: ${p.cliente?.nombre || ''}`;
    case 'deleteCliente': return 'Borrar un cliente';
    case 'saveSettings': return 'Cambios en tu perfil';
    case 'guardaFactura': return `Factura ${p.num || ''}`;
    default: return 'Cambio';
  }
}

/* ---------- documentos en este dispositivo ---------- */
const PREF = 'tc-offdocs', WIFI = 'tc-offwifi';
/** null = aún no ha elegido. */
export function docsActivo(): boolean | null { try { const v = localStorage.getItem(PREF); return v === null ? null : v === '1'; } catch { return null; } }
export function soloWifi() { try { return localStorage.getItem(WIFI) !== '0'; } catch { return true; } }
export function ponSoloWifi(si: boolean) { try { localStorage.setItem(WIFI, si ? '1' : '0'); } catch {} }
export async function ponDocs(si: boolean) {
  try { localStorage.setItem(PREF, si ? '1' : '0'); } catch {}
  if (si) { try { await navigator.storage?.persist?.(); } catch {} }
  else await borraDocs();
}
export async function borraDocs() { try { await tx('docs', 'readwrite', s => s.clear()); } catch {} }
export async function doc(id: string): Promise<Blob | undefined> { try { return await tx<Blob>('docs', 'readonly', s => s.get(id)); } catch { return undefined; } }
async function idsDocs(): Promise<string[]> { try { return (await tx<IDBValidKey[]>('docs', 'readonly', s => s.getAllKeys())).map(String); } catch { return []; } }

/** Todos los archivos de Drive que enlazan los datos: id → dirección de Drive. */
export function mapaDocs(d: any): Map<string, string> {
  const m = new Map<string, string>(), pon = (id: any, url: any) => { if (id && /^https:\/\//.test(url || '')) m.set(String(id), String(url)); };
  for (const c of d?.contratos || []) {
    pon(c.pdfId, c.pdfUrl); pon(c.facId, c.facUrl);
    for (const k of ['nominas', 'facturas']) { let a = c[k]; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = []; } } (Array.isArray(a) ? a : []).forEach((x: any) => pon(x?.fileId, x?.url)); }
  }
  for (const g of d?.gastos || []) pon(g.facturaId, g.facturaUrl);
  return m;
}
/** ¿Se puede bajar ahora sin gastar datos que la persona no quiere gastar? */
function redBuena() {
  const c = (navigator as any).connection;
  if (!navigator.onLine) return false;
  if (c?.saveData) return false;
  return !(soloWifi() && c?.type === 'cellular');
}
let bajando = false;
/** Baja los documentos que faltan y borra los que ya no se usan. Va de uno en uno para no frenar la app. */
export async function sincronizaDocs(d: any, descargar: (id: string) => Promise<Blob>, progreso?: (hechos: number, total: number) => void) {
  if (bajando || docsActivo() !== true) return;
  bajando = true;
  try {
    const m = mapaDocs(d), tengo = new Set(await idsDocs());
    for (const id of tengo) if (!m.has(id)) await tx('docs', 'readwrite', s => s.delete(id));
    const faltan = [...m.keys()].filter(id => !tengo.has(id));
    let i = 0;
    for (const id of faltan) {
      if (!redBuena() || docsActivo() !== true) break;
      try { const b = await descargar(id); await tx('docs', 'readwrite', s => s.put(b, id)); } catch (e) { if (esRed(e)) break; }
      progreso?.(++i, faltan.length);
    }
  } finally { bajando = false; }
}
/** Cuántos documentos hay guardados y cuánto ocupa todo lo de la app en este navegador. */
export async function uso() {
  const n = (await idsDocs()).length;
  let usado = 0, libre = 0;
  try { const e = await navigator.storage.estimate(); usado = e.usage || 0; libre = Math.max(0, (e.quota || 0) - usado); } catch {}
  return { n, usado, libre };
}
export const mb = (b: number) => b >= 1e9 ? (b / 1e9).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';

/* ---------- lector de tickets sin conexión ---------- */
const OCR = '/ocr/';
/** Baja (una vez) los archivos del lector para que funcione sin red. El service worker los guarda. */
export async function preparaLector() {
  try { if (localStorage.getItem('tc-ocr-v') === '7') return; } catch {}
  if (!redBuena() || !('caches' in window)) return;
  const v = (b: number[]) => { try { return WebAssembly.validate(new Uint8Array(b)); } catch { return false; } };
  // Igual que tesseract.js: elige la versión del motor que entiende este navegador.
  const relaxed = v([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11]);
  const simd = v([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
  const core = relaxed ? 'relaxedsimd-lstm' : simd ? 'simd-lstm' : 'lstm';
  const fs = ['tesseract.min.js', 'worker.min.js', `core/tesseract-core-${core}.wasm.js`, 'lang/spa.traineddata.gz', 'pdf.min.mjs', 'pdf.worker.min.mjs'];
  try {
    const c = await caches.open('tc-ocr-v1');
    for (const f of fs) if (!(await c.match(OCR + f))) { const r = await fetch(OCR + f); if (r.ok) await c.put(OCR + f, r); else return; }
    localStorage.setItem('tc-ocr-v', '7');
  } catch {}
}
