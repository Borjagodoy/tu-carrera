import { leeCookie, borraCookie, soloPost } from './_lib.js';
// Cierra la sesión: revoca el acceso en Google y borra la cookie.
export default async function handler(req, res) {
  if (!soloPost(req, res)) return;
  const rt = leeCookie(req);
  if (rt) await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(rt), { method: 'POST' }).catch(() => {});
  borraCookie(res);
  return res.status(200).json({ ok: true });
}
