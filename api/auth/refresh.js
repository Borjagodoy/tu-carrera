import { configurado, google, leeCookie, borraCookie, soloPost } from './_lib.js';
// Devuelve un token nuevo sin ventanas mientras la cookie siga viva.
export default async function handler(req, res) {
  if (!soloPost(req, res)) return;
  if (!configurado()) return res.status(501).json({ error: 'sin_configurar' });
  const rt = leeCookie(req);
  if (!rt) return res.status(401).json({ error: 'sin_sesion' });
  const { ok, j } = await google({ refresh_token: rt, grant_type: 'refresh_token' });
  if (!ok) { borraCookie(res); return res.status(401).json({ error: j.error || 'caducada' }); }
  return res.status(200).json({ access_token: j.access_token, expires_in: j.expires_in, scope: j.scope });
}
