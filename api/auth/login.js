import { configurado, google, ponCookie, soloPost } from './_lib.js';
// Recibe el código de Google (popup), lo cambia por tokens y guarda el refresh token en cookie.
export default async function handler(req, res) {
  if (!soloPost(req, res)) return;
  if (!configurado()) return res.status(501).json({ error: 'sin_configurar' });
  const code = req.body && req.body.code;
  if (!code) return res.status(400).json({ error: 'code' });
  const { ok, j } = await google({ code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
  if (!ok) return res.status(400).json({ error: j.error || 'google' });
  if (!j.refresh_token) return res.status(200).json({ access_token: j.access_token, expires_in: j.expires_in, scope: j.scope, sinRefresh: true });
  ponCookie(res, j.refresh_token);
  return res.status(200).json({ access_token: j.access_token, expires_in: j.expires_in, scope: j.scope });
}
