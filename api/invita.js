// Invitaciones: quien invita y quien llega ganan 1 mes gratis del plan Artista
// cuando la persona invitada registra su primer contrato. Tope: 12 meses.
// Sin base de datos propia: guarda pequeños documentos JSON en Vercel Blob
// (BLOB_READ_WRITE_TOKEN) o, si está conectado, en Upstash Redis.
// Solo guardamos un resumen (hash) del correo, el código, el nombre de pila y contadores.
import crypto from 'node:crypto';
import { CLIENT_ID } from './auth/_lib.js';

export const TOPE = 12;
// Niveles por invitados activos (con su primer contrato). Ajustables.
export const NIVELES = [
  { a: 1, t: '1 mes gratis para cada uno' },
  { a: 3, t: 'Precio de fundador para siempre' },
  { a: 10, t: 'Un año gratis' },
];
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I/L para dictarlo sin líos

/* ---------- almacén: Upstash si está, si no Vercel Blob ---------- */
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const BLOB = process.env.BLOB_READ_WRITE_TOKEN || '';
export const configurado = () => !!((KV_URL && KV_TOK) || BLOB);

async function kv(cmd) {
  const r = await fetch(KV_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + KV_TOK, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error('kv ' + r.status);
  return (await r.json()).result;
}
let acceso = process.env.BLOB_ACCESS || 'private';
async function conAcceso(fn) {
  try { return await fn(acceso); }
  catch (e) {
    if (!/access/i.test(String(e?.message))) throw e;
    acceso = acceso === 'private' ? 'public' : 'private'; // el almacén se creó con el otro modo
    return fn(acceso);
  }
}
/** Lee un documento: { d, etag } o null. */
export async function lee(k) {
  if (KV_URL) { const v = await kv(['GET', 'inv:' + k]); return v ? { d: JSON.parse(v), etag: v } : null; }
  const { get } = await import('@vercel/blob');
  const r = await conAcceso(access => get('inv/' + k + '.json', { access, useCache: false, token: BLOB }));
  if (!r || r.statusCode === 404 || !r.stream) return null;
  const txt = await new Response(r.stream).text();
  return { d: JSON.parse(txt), etag: r.blob?.etag || '' };
}
/** Escribe. nuevo: falla si ya existe. etag: falla si alguien lo cambió. Devuelve true si se guardó. */
export async function escribe(k, d, { nuevo = false, etag = '' } = {}) {
  const txt = JSON.stringify(d);
  if (KV_URL) {
    if (nuevo) return (await kv(['SET', 'inv:' + k, txt, 'NX'])) === 'OK';
    if (etag) { const v = await kv(['GET', 'inv:' + k]); if (v !== etag) return false; }
    await kv(['SET', 'inv:' + k, txt]); return true;
  }
  const { put } = await import('@vercel/blob');
  try {
    await conAcceso(access => put('inv/' + k + '.json', txt, {
      access, token: BLOB, addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60,
      ...(nuevo ? { allowOverwrite: false } : etag ? { ifMatch: etag } : { allowOverwrite: true }),
    }));
    return true;
  } catch (e) {
    if (/exist|precondition|412|etag/i.test(String(e?.message))) return false;
    throw e;
  }
}
/** Cambia un documento con reintentos por si dos personas lo tocan a la vez. */
async function cambia(k, fn) {
  for (let i = 0; i < 4; i++) {
    const cur = await lee(k);
    if (!cur) return null;
    const d = fn(structuredClone(cur.d));
    if (await escribe(k, d, { etag: cur.etag })) return d;
  }
  return null;
}

/* ---------- utilidades ---------- */
const codigoNuevo = () => Array.from(crypto.randomBytes(6), b => LETRAS[b % LETRAS.length]).join('');
export const limpiaCodigo = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const limpiaNombre = (n) => String(n || '').trim().split(/\s+/)[0].replace(/[<>"'&]/g, '').slice(0, 24);
const hoy = () => new Date().toISOString().slice(0, 10);
const SAL = process.env.INVITA_SAL || 'tc-invita';
const idDe = (email) => crypto.createHash('sha256').update(SAL + ':' + email).digest('hex').slice(0, 32);

/** Comprueba con Google que el token es de esta app y devuelve el correo verificado. */
async function quien(req) {
  const t = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!t) return '';
  const r = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(t));
  if (!r.ok) return '';
  const j = await r.json().catch(() => ({}));
  if (CLIENT_ID && j.aud !== CLIENT_ID && j.azp !== CLIENT_ID) return '';
  if (String(j.email_verified) !== 'true' || !j.email) return '';
  return String(j.email).toLowerCase();
}

export function resumen(u, premio = false) {
  const inv = u.inv || [];
  const activos = inv.filter(x => x.h).length;
  return {
    codigo: u.c, tope: TOPE, niveles: NIVELES,
    meses: Math.min(TOPE, activos + (u.ref && u.hecho ? 1 : 0)),
    activos, invitados: inv.map(x => ({ n: x.n || '', h: !!x.h, f: x.f || '' })),
    invitadoPor: u.ref ? (u.refN || 'Un compañero') : '', yaContrato: !!u.hecho,
    fundador: activos >= 3, premio,
    pendientes: true, // aún no hay planes de pago: los meses se guardan
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!configurado()) return res.status(501).json({ error: 'sin_configurar' });

  // Pública: nombre de pila de quien invita, para la landing («Ana te invita»).
  if (req.method === 'GET') {
    const c = limpiaCodigo(req.query?.c);
    const r = c ? await lee('c/' + c) : null;
    if (!r) return res.status(404).json({ error: 'no' });
    res.setHeader('Cache-Control', 'public, s-maxage=3600');
    return res.status(200).json({ n: r.d.n || '' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  const o = req.headers.origin, h = req.headers.host;
  if (o && h && new URL(o).host !== h) return res.status(403).json({ error: 'origin' });

  const email = await quien(req);
  if (!email) return res.status(401).json({ error: 'sin_sesion' });
  const body = req.body || {};
  const ref = limpiaCodigo(body.ref), tiene = !!body.tieneContratos, nombre = limpiaNombre(body.nombre);
  const id = idDe(email), k = id.slice(0, 12);

  let cur = await lee('u/' + id);
  let u = cur?.d;

  // 1. Primera vez: tu código y, si llegas con un enlace, quién te invitó.
  if (!u) {
    let c = '';
    for (let i = 0; i < 6 && !c; i++) { const x = codigoNuevo(); if (await escribe('c/' + x, { id, n: nombre }, { nuevo: true })) c = x; }
    if (!c) return res.status(500).json({ error: 'codigo' });
    u = { c, n: nombre, alta: hoy(), ref: '', refN: '', hecho: false, inv: [] };
    if (ref && ref !== c && !tiene) {
      const p = await lee('c/' + ref);
      if (p && p.d.id !== id) {
        u.ref = ref; u.refN = p.d.n || '';
        await cambia('u/' + p.d.id, d => { d.inv = d.inv || []; if (!d.inv.some(x => x.k === k)) d.inv.push({ k, n: nombre, f: hoy(), h: false }); return d; });
      }
    }
    if (!(await escribe('u/' + id, u, { nuevo: true }))) { cur = await lee('u/' + id); u = cur.d; } // otra pestaña se adelantó
    else cur = await lee('u/' + id);
  } else if (nombre && nombre !== u.n) {
    // Mantener el nombre de pila al día (sale en la landing de tus invitados).
    u = (await cambia('u/' + id, d => ({ ...d, n: nombre }))) || u;
    await cambia('c/' + u.c, d => ({ ...d, n: nombre }));
  }

  // 2. Primer contrato de alguien invitado: un mes para cada uno (solo una vez).
  let premio = false;
  if (tiene && u.ref && !u.hecho) {
    const nu = await cambia('u/' + id, d => d.hecho ? d : { ...d, hecho: true });
    if (nu && !u.hecho) {
      u = nu; premio = true;
      const p = await lee('c/' + u.ref);
      if (p) await cambia('u/' + p.d.id, d => {
        d.inv = d.inv || [];
        const x = d.inv.find(x => x.k === k);
        if (x) x.h = true; else d.inv.push({ k, n: u.n, f: hoy(), h: true });
        return d;
      });
    }
  }

  return res.status(200).json(resumen(u, premio));
}
