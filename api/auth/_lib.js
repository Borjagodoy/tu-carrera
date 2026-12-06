// Sesión persistente sin base de datos: el refresh token de Google va cifrado
// (AES-256-GCM) en una cookie httpOnly que solo leen estas funciones.
import crypto from 'node:crypto';

export const CLIENT_ID = process.env.PUBLIC_GOOGLE_CLIENT_ID || '';
export const SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const KEY = crypto.createHash('sha256').update('tu-carrera:' + SECRET).digest();
const COOKIE = 'tc_rt';
const MAX_AGE = 60 * 60 * 24 * 180; // 180 días

export const configurado = () => !!(CLIENT_ID && SECRET);

export function cifra(txt) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(txt, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url');
}
export function descifra(b64) {
  try {
    const raw = Buffer.from(b64, 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
}
export function leeCookie(req) {
  const m = String(req.headers.cookie || '').match(new RegExp('(?:^|; )' + COOKIE + '=([^;]+)'));
  return m ? descifra(m[1]) : '';
}
export function ponCookie(res, rt) {
  res.setHeader('Set-Cookie', `${COOKIE}=${cifra(rt)}; Path=/api/auth; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE}`);
}
export function borraCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/api/auth; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
}
export async function google(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: SECRET, ...params }),
  });
  return { ok: r.ok, j: await r.json().catch(() => ({})) };
}
export function soloPost(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return false; }
  // Protección básica contra peticiones desde otras webs.
  const o = req.headers.origin, h = req.headers.host;
  if (o && h && new URL(o).host !== h) { res.status(403).json({ error: 'origin' }); return false; }
  res.setHeader('Cache-Control', 'no-store');
  return true;
}
