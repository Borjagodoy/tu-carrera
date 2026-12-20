// Inscripción a la beta «Artistas fundadores» (ampliada hasta el 31 dic 2026; hasta 50 fundadores).
// Se guarda como las invitaciones: Vercel Blob (o Upstash si está conectado).
// Aquí sí guardamos el correo, porque hay que escribir a cada persona: solo
// nombre, correo y las tres respuestas del formulario. Nada de su hoja.
//   POST /api/beta            → inscribe (o actualiza si ya estaba)
//   GET  /api/beta?clave=…    → lista en CSV para elegir a los fundadores (BETA_CLAVE en Vercel)
import crypto from 'node:crypto';
import { soloPost } from './auth/_lib.js';

const CLAVE = process.env.BETA_CLAVE || '';
// Hora de Madrid: abierta ya y cierra el 31 dic a las 23:59 (mismas fechas en src/pages/beta.astro).
export const ABRE = Date.parse('2026-12-12T00:00:00+01:00');
export const CIERRA = Date.parse('2027-01-01T00:00:00+01:00');

export const ESPECIALIDADES = ['Cantante', 'Instrumentista', 'Dirección', 'Actor o actriz', 'Danza', 'Otra'];
export const CONTRATOS = ['1 a 5', '6 a 15', '16 a 30', 'Más de 30'];
export const GESTORIA = ['Sí', 'No', 'Me ayuda alguien a veces'];

/* ---------- almacén: Upstash si está, si no Vercel Blob (como api/invita.js) ---------- */
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const BLOB = process.env.BLOB_READ_WRITE_TOKEN || '';
const configurado = () => !!((KV_URL && KV_TOK) || BLOB);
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
    acceso = acceso === 'private' ? 'public' : 'private';
    return fn(acceso);
  }
}
/** Lee un documento (k = 'i/ID' o 'c/CODIGO'): { d, etag } o null. */
async function lee(k) {
  if (KV_URL) { const v = await kv(['GET', 'beta:' + k]); return v ? { d: JSON.parse(v), etag: v } : null; }
  const { get } = await import('@vercel/blob');
  const r = await conAcceso(access => get('beta/' + k + '.json', { access, useCache: false, token: BLOB }));
  if (!r || r.statusCode === 404 || !r.stream) return null;
  return { d: JSON.parse(await new Response(r.stream).text()), etag: r.blob?.etag || '' };
}
/** Escribe. nuevo: falla si ya existe. etag: falla si alguien lo cambió. */
async function escribe(k, d, { nuevo = false, etag = '' } = {}) {
  const txt = JSON.stringify(d);
  if (KV_URL) {
    if (nuevo) { const ok = (await kv(['SET', 'beta:' + k, txt, 'NX'])) === 'OK'; if (ok && k.startsWith('i/')) await kv(['SADD', 'beta:lista', k]); return ok; }
    if (etag) { const v = await kv(['GET', 'beta:' + k]); if (v !== etag) return false; }
    await kv(['SET', 'beta:' + k, txt]); return true;
  }
  const { put } = await import('@vercel/blob');
  try {
    await conAcceso(access => put('beta/' + k + '.json', txt, {
      access, token: BLOB, addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60,
      ...(nuevo ? { allowOverwrite: false } : etag ? { ifMatch: etag } : { allowOverwrite: true }),
    }));
    return true;
  } catch (e) {
    if (/exist|precondition|412|etag/i.test(String(e?.message))) return false;
    throw e;
  }
}
async function cambia(k, fn) {
  for (let i = 0; i < 4; i++) {
    const cur = await lee(k);
    if (!cur) return null;
    const d = fn(structuredClone(cur.d));
    if (await escribe(k, d, { etag: cur.etag })) return d;
  }
  return null;
}
/** Todas las inscripciones. */
async function todas() {
  let claves = [];
  if (KV_URL) claves = await kv(['SMEMBERS', 'beta:lista']) || [];
  else {
    const { list } = await import('@vercel/blob');
    let cursor;
    do {
      const r = await list({ prefix: 'beta/i/', cursor, token: BLOB, limit: 1000 });
      claves.push(...r.blobs.map(b => b.pathname.replace(/^beta\//, '').replace(/\.json$/, '')));
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
  }
  const out = [];
  for (let i = 0; i < claves.length; i += 10) out.push(...(await Promise.all(claves.slice(i, i + 10).map(lee))).filter(Boolean).map(x => x.d));
  return out.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
}
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const csv = (v) => '"' + String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"';

async function lista(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const q = new URL(req.url, 'http://x').searchParams;
  const dada = String(q.get('clave') || '');
  const ok = CLAVE && dada.length === CLAVE.length && crypto.timingSafeEqual(Buffer.from(dada), Buffer.from(CLAVE));
  if (!ok) return res.status(404).json({ error: 'no' });
  const filas = (await todas()).map(f => ({ ...f, amigos: (f.amigos || []).length }));
  const cols = ['fecha', 'nombre', 'email', 'especialidad', 'contratos', 'gestoria', 'amigos', 'codigo', 'invitadoPor', 'origen'];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="beta-inscritos.csv"');
  return res.status(200).send('﻿' + [cols.join(','), ...filas.map(f => cols.map(c => csv(f[c])).join(','))].join('\n'));
}

export default async function handler(req, res) {
  if (!configurado()) return res.status(501).json({ error: 'sin_configurar' });
  if (req.method === 'GET') return lista(req, res);
  if (!soloPost(req, res)) return;

  const ahora = Date.now();
  if (ahora < ABRE) return res.status(409).json({ error: 'aun_no' });
  if (ahora >= CIERRA) return res.status(409).json({ error: 'cerrada' });

  const b = req.body || {};
  if (b.web) return res.status(200).json({ ok: true }); // campo trampa para robots
  const f = {
    nombre: txt(b.nombre, 80),
    email: txt(b.email, 120).toLowerCase(),
    especialidad: txt(b.especialidad, 40),
    contratos: txt(b.contratos, 20),
    gestoria: txt(b.gestoria, 40),
    origen: txt(b.origen, 40),
  };
  const ref = String(b.ref || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const mal = [];
  if (f.nombre.length < 2) mal.push('nombre');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) mal.push('email');
  if (!ESPECIALIDADES.includes(f.especialidad)) mal.push('especialidad');
  if (!CONTRATOS.includes(f.contratos)) mal.push('contratos');
  if (!GESTORIA.includes(f.gestoria)) mal.push('gestoria');
  if (b.acepto !== true) mal.push('acepto');
  if (mal.length) return res.status(400).json({ error: 'datos', campos: mal });

  const id = crypto.createHash('sha256').update('tc-beta:' + f.email).digest('hex').slice(0, 32);
  const codigo = id.slice(0, 6).toUpperCase();
  const k = 'i/' + id;

  // Ya estaba: actualiza sus respuestas y conserva fecha, código y amigos.
  const previo = await lee(k);
  if (previo) {
    const d = await cambia(k, d => ({ ...d, ...f, origen: d.origen || f.origen }));
    return res.status(200).json({ ok: true, yaEstabas: true, codigo, amigos: (d?.amigos || previo.d.amigos || []).length });
  }

  // Nuevo. Si llega con el enlace de alguien, ese alguien suma un amigo
  // (cada amigo adelanta 10 puestos; con 3 entra en el acceso anticipado del 13 ene).
  let invitadoPor = '';
  if (ref && ref !== codigo) {
    const c = await lee('c/' + ref);
    if (c?.d?.id && c.d.id !== id) {
      const p = await cambia('i/' + c.d.id, d => { d.amigos = [...new Set([...(d.amigos || []), id])]; return d; });
      if (p) invitadoPor = ref;
    }
  }
  const fila = { ...f, codigo, invitadoPor, amigos: [], fecha: new Date(ahora).toISOString() };
  if (!(await escribe(k, fila, { nuevo: true }))) return res.status(200).json({ ok: true, yaEstabas: true, codigo, amigos: 0 });
  await escribe('c/' + codigo, { id }, { nuevo: true });
  return res.status(200).json({ ok: true, yaEstabas: false, codigo, amigos: 0 });
}
