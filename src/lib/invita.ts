// Invitaciones: «Invita a un compañero y ganáis un mes gratis los dos».
// El servidor (api/invita.js) guarda solo el código y los contadores.

export const TOPE = 12;
const CLAVE_REF = 'tc-ref';

export type EstadoInv = { codigo: string; meses: number; tope: number; invitados: number; conContrato: number; invitadoPor: string; premio: boolean; pendientes: boolean };

/** Guarda el código si se llega con ?ref=XXXX (en la landing o en la app). */
export function capturaRef() {
  try {
    const r = new URLSearchParams(location.search).get('ref');
    const c = String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (c.length >= 4) localStorage.setItem(CLAVE_REF, c);
  } catch {}
}
export const refGuardada = () => { try { return localStorage.getItem(CLAVE_REF) || ''; } catch { return ''; } };

export const enlace = (codigo: string) => `${location.origin}/?ref=${encodeURIComponent(codigo)}`;
export const mensaje = (codigo: string) =>
  `Yo llevo mis contratos, facturas y Hacienda con Tu Carrera y me ahorra mucho tiempo. Si entras con mi enlace y apuntas tu primer contrato, ganamos un mes gratis los dos: ${enlace(codigo)}`;
export const urlWhatsApp = (codigo: string) => 'https://wa.me/?text=' + encodeURIComponent(mensaje(codigo));

/** Consulta (y actualiza) tu estado. null si el servidor aún no está preparado. */
export async function estado(token: string, tieneContratos: boolean): Promise<EstadoInv | null> {
  const r = await fetch('/api/invita', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ ref: refGuardada(), tieneContratos }),
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const j = await r.json().catch(() => null);
  if (j) { try { localStorage.removeItem(CLAVE_REF); } catch {} } // el enlace solo vale la primera vez
  return j;
}

/** Datos de ejemplo para el modo demo. */
export const DEMO_INV: EstadoInv = { codigo: 'MAR7K2', meses: 2, tope: TOPE, invitados: 3, conContrato: 2, invitadoPor: '', premio: false, pendientes: true };
