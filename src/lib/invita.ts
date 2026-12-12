// Invitaciones: «Invita a un compañero y ganáis un mes gratis los dos».
// El servidor (api/invita.js) guarda solo el código, nombres de pila y contadores.

export const TOPE = 12;
const CLAVE_REF = 'tc-ref';

export type Invitado = { n: string; h: boolean; f: string };
export type Nivel = { a: number; t: string };
export type EstadoInv = {
  codigo: string; meses: number; tope: number; activos: number; invitados: Invitado[]; niveles: Nivel[];
  invitadoPor: string; yaContrato: boolean; fundador: boolean; premio: boolean; pendientes: boolean;
};

/** Guarda el código si se llega con ?ref=XXXX (en la landing o en la app). */
export function capturaRef() {
  try {
    const r = new URLSearchParams(location.search).get('ref');
    const c = String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (c.length >= 4) localStorage.setItem(CLAVE_REF, c);
  } catch {}
}
export const refGuardada = () => { try { return localStorage.getItem(CLAVE_REF) || ''; } catch { return ''; } };

/** Nombre de pila de quien te invita (para «Ana te invita»). */
export async function nombreDe(codigo: string): Promise<string> {
  if (!codigo) return '';
  try { const r = await fetch('/api/invita?c=' + encodeURIComponent(codigo)); return r.ok ? ((await r.json()).n || '') : ''; } catch { return ''; }
}

export const enlace = (codigo: string) => `${location.origin}/?ref=${encodeURIComponent(codigo)}`;
export const mensaje = (codigo: string) =>
  `Yo llevo mis contratos, facturas y Hacienda con Tu Carrera y me ahorra mucho tiempo. Si entras con mi enlace y apuntas tu primer contrato, ganamos un mes gratis los dos: ${enlace(codigo)}`;
export const urlWhatsApp = (codigo: string) => 'https://wa.me/?text=' + encodeURIComponent(mensaje(codigo));
export const puedeCompartir = () => typeof navigator !== 'undefined' && !!navigator.share;
export async function compartir(codigo: string) {
  try { await navigator.share({ title: 'Tu Carrera', text: mensaje(codigo).replace(/: https?:\S+$/, '.'), url: enlace(codigo) }); return true; } catch { return false; }
}

/* Se pregunta al servidor como mucho cada 6 horas (o al momento si se fuerza). */
const CLAVE_E = 'tc-inv-e', CLAVE_T = 'tc-inv-t';
export function guardado(): EstadoInv | null { try { return JSON.parse(localStorage.getItem(CLAVE_E) || 'null'); } catch { return null; } }
export function toca(minutos = 360) { try { return Date.now() - +(localStorage.getItem(CLAVE_T) || 0) > minutos * 60000; } catch { return true; } }

/** Consulta (y actualiza) tu estado. null si el servidor aún no está preparado. */
export async function estado(token: string, tieneContratos: boolean, nombre = ''): Promise<EstadoInv | null> {
  const r = await fetch('/api/invita', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ ref: refGuardada(), tieneContratos, nombre }),
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const j = await r.json().catch(() => null);
  if (j) { try { localStorage.removeItem(CLAVE_REF); localStorage.setItem(CLAVE_E, JSON.stringify(j)); localStorage.setItem(CLAVE_T, String(Date.now())); } catch {} }
  return j;
}

/** Meses que ya has visto celebrados (para avisar solo de los nuevos). */
export function mesesVistos(codigo: string) { try { return +(localStorage.getItem('tc-inv-m-' + codigo) || -1); } catch { return -1; } }
export function marcaVistos(codigo: string, n: number) { try { localStorage.setItem('tc-inv-m-' + codigo, String(n)); } catch {} }

const NIV: Nivel[] = [{ a: 1, t: '1 mes gratis para cada uno' }, { a: 3, t: 'Precio de fundador para siempre' }, { a: 10, t: 'Un año gratis' }];
/** Datos de ejemplo para el modo demo. */
export const DEMO_INV: EstadoInv = {
  codigo: 'MAR7K2', meses: 2, tope: TOPE, activos: 2, niveles: NIV, invitadoPor: '', yaContrato: true, fundador: false, premio: false, pendientes: true,
  invitados: [{ n: 'Lucía', h: true, f: '2026-11-20' }, { n: 'Pablo', h: true, f: '2026-11-28' }, { n: 'Irene', h: false, f: '2026-12-09' }],
};
