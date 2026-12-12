// Inscripción a la beta «Artistas fundadores» (hasta el 18 dic 2026).
// Se guarda en el mismo Redis gratuito que las invitaciones (Upstash).
// Aquí sí guardamos el correo, porque hay que escribir a cada persona: solo
// nombre, correo y las tres respuestas del formulario. Nada de su hoja.
//   POST /api/beta            → inscribe (o actualiza si ya estaba)
//   GET  /api/beta?clave=…    → lista en CSV para elegir a los 10 (BETA_CLAVE en Vercel)
import crypto from 'node:crypto';
import { soloPost } from './auth/_lib.js';

const URL_KV = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOK_KV = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const CLAVE = process.env.BETA_CLAVE || '';
// Hora de Madrid: abierta ya y cierra el 18 dic a las 23:59 (mismas fechas en src/pages/beta.astro).
export const ABRE = Date.parse('2026-12-12T00:00:00+01:00');
export const CIERRA = Date.parse('2026-12-19T00:00:00+01:00');

export const ESPECIALIDADES = ['Cantante', 'Instrumentista', 'Dirección', 'Actor o actriz', 'Danza', 'Otra'];
export const CONTRATOS = ['1 a 5', '6 a 15', '16 a 30', 'Más de 30'];
export const GESTORIA = ['Sí', 'No', 'Me ayuda alguien a veces'];

async function kv(...cmds) {
  const r = await fetch(URL_KV + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + TOK_KV, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('kv ' + r.status);
  return (await r.json()).map(x => x.result);
}
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const csv = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';

async function lista(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const q = new URL(req.url, 'http://x').searchParams;
  const dada = String(q.get('clave') || '');
  const ok = CLAVE && dada.length === CLAVE.length && crypto.timingSafeEqual(Buffer.from(dada), Buffer.from(CLAVE));
  if (!ok) return res.status(404).json({ error: 'no' });
  const [ids] = await kv(['ZRANGE', 'beta:lista', '0', '-1']);
  const filas = ids.length ? (await kv(...ids.map(id => ['GET', `beta:i:${id}`]))).map(j => JSON.parse(j || '{}')) : [];
  const cols = ['fecha', 'nombre', 'email', 'especialidad', 'contratos', 'gestoria', 'origen'];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="beta-inscritos.csv"');
  return res.status(200).send('﻿' + [cols.join(','), ...filas.map(f => cols.map(c => csv(f[c])).join(','))].join('\n'));
}

export default async function handler(req, res) {
  if (!URL_KV || !TOK_KV) return res.status(501).json({ error: 'sin_configurar' });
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
  const mal = [];
  if (f.nombre.length < 2) mal.push('nombre');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) mal.push('email');
  if (!ESPECIALIDADES.includes(f.especialidad)) mal.push('especialidad');
  if (!CONTRATOS.includes(f.contratos)) mal.push('contratos');
  if (!GESTORIA.includes(f.gestoria)) mal.push('gestoria');
  if (b.acepto !== true) mal.push('acepto');
  if (mal.length) return res.status(400).json({ error: 'datos', campos: mal });

  // Como mucho 10 envíos por hora desde la misma conexión.
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  const ipH = crypto.createHash('sha256').update('tc-beta-ip:' + ip).digest('hex').slice(0, 24);
  const [n] = await kv(['INCR', `beta:ip:${ipH}`], ['EXPIRE', `beta:ip:${ipH}`, '3600', 'NX']);
  if (n > 10) return res.status(429).json({ error: 'muchos' });

  const id = crypto.createHash('sha256').update('tc-beta:' + f.email).digest('hex').slice(0, 32);
  const [antes] = await kv(['GET', `beta:i:${id}`]);
  const previo = antes ? JSON.parse(antes) : null;
  const fila = { ...f, fecha: previo?.fecha || new Date(ahora).toISOString() };
  await kv(['SET', `beta:i:${id}`, JSON.stringify(fila)], ['ZADD', 'beta:lista', 'NX', String(ahora), id]);
  const [total] = await kv(['ZCARD', 'beta:lista']);
  return res.status(200).json({ ok: true, yaEstabas: !!previo, total: +total || 0 });
}
