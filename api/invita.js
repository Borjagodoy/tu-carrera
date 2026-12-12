// Invitaciones: quien invita y quien llega ganan 1 mes gratis del plan Artista
// cuando la persona invitada registra su primer contrato. Tope: 12 meses.
// Sin base de datos propia: un Redis gratuito (Upstash, desde Vercel Marketplace).
// Solo guardamos un resumen (hash) del correo, nunca el correo ni los datos de la hoja.
import crypto from 'node:crypto';
import { CLIENT_ID, soloPost } from './auth/_lib.js';

const URL_KV = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOK_KV = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
export const TOPE = 12;
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I/L para dictarlo sin líos

async function kv(...cmds) {
  const r = await fetch(URL_KV + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + TOK_KV, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('kv ' + r.status);
  return (await r.json()).map(x => x.result);
}
const codigoNuevo = () => Array.from(crypto.randomBytes(6), b => LETRAS[b % LETRAS.length]).join('');
export const limpiaCodigo = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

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

export default async function handler(req, res) {
  if (!soloPost(req, res)) return;
  if (!URL_KV || !TOK_KV) return res.status(501).json({ error: 'sin_configurar' });
  const email = await quien(req);
  if (!email) return res.status(401).json({ error: 'sin_sesion' });
  const body = req.body || {};
  const ref = limpiaCodigo(body.ref), tiene = !!body.tieneContratos;
  const id = crypto.createHash('sha256').update('tc-invita:' + email).digest('hex').slice(0, 32);

  // 1. Tu código (se crea la primera vez y no cambia).
  let [codigo, alta] = await kv(['GET', `k:${id}`], ['GET', `a:${id}`]);
  let nuevo = false;
  if (!codigo) {
    for (let i = 0; i < 5 && !codigo; i++) {
      const c = codigoNuevo();
      const [ok] = await kv(['SET', `c:${c}`, id, 'NX']);
      if (ok === 'OK') codigo = (await kv(['SET', `k:${id}`, c, 'NX'], ['GET', `k:${id}`]))[1];
    }
  }
  if (!alta) { const [ok] = await kv(['SET', `a:${id}`, String(Date.now()), 'NX']); nuevo = ok === 'OK'; }

  // 2. Si llegas con un enlace: solo cuenta para cuentas nuevas, sin contratos y que no sean la tuya.
  if (ref && nuevo && !tiene && ref !== codigo) {
    const [padre] = await kv(['GET', `c:${ref}`]);
    if (padre && padre !== id) {
      const [ok] = await kv(['SET', `r:${id}`, ref, 'NX']);
      if (ok === 'OK') await kv(['SADD', `i:${ref}`, id]);
    }
  }

  // 3. Primer contrato: los dos ganan un mes (una sola vez por persona invitada).
  const [deQuien] = await kv(['GET', `r:${id}`]);
  let premio = false;
  if (tiene && deQuien) {
    const [ok] = await kv(['SET', `h:${id}`, '1', 'NX']);
    if (ok === 'OK') {
      const [padre] = await kv(['GET', `c:${deQuien}`]);
      const ops = [['INCR', `m:${id}`]];
      if (padre) ops.push(['INCR', `m:${padre}`], ['SADD', `hc:${deQuien}`, id]);
      const out = await kv(...ops);
      const tope = [];
      if (out[0] > TOPE) tope.push(['SET', `m:${id}`, String(TOPE)]);
      if (padre && out[1] > TOPE) tope.push(['SET', `m:${padre}`, String(TOPE)]);
      if (tope.length) await kv(...tope);
      premio = true;
    }
  }

  const [meses, invitados, conContrato] = await kv(['GET', `m:${id}`], ['SCARD', `i:${codigo}`], ['SCARD', `hc:${codigo}`]);
  return res.status(200).json({
    codigo, meses: Math.min(TOPE, +meses || 0), tope: TOPE,
    invitados: +invitados || 0, conContrato: +conContrato || 0,
    invitadoPor: deQuien || '', premio,
    // Aún no hay planes de pago: los meses se guardan y se aplicarán cuando lleguen.
    pendientes: true,
  });
}
