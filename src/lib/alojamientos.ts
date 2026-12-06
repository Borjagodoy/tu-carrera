// Alojamientos recomendados por otros artistas.
// Fuente: una hoja de Google publicada como CSV (respuestas de un formulario + columna «Aprobado»).
// Sin hoja configurada, se usan los datos de ejemplo de src/data/alojamientos.json.
import ejemplo from '../data/alojamientos.json';

export type Aloj = {
  id: string; nombre: string; tipo: string; ciudad: string; zona: string; cerca: string;
  precio: number; ventajas: string[]; recomiendan: number; cita: string; quien: string;
  contacto: string; ejemplo?: boolean;
};

export const ALOJ_CSV: string = import.meta.env.PUBLIC_ALOJ_CSV || '';
export const ALOJ_FORM: string = import.meta.env.PUBLIC_ALOJ_FORM || '';
export const EJEMPLO = ejemplo as Aloj[];

/** «Oviedo, Asturias» → «oviedo»; sin tildes ni mayúsculas, para comparar ciudades. */
export const norm = (s: string) => String(s || '').split(',')[0].normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

function parseCSV(txt: string): string[][] {
  const filas: string[][] = []; let f: string[] = [], c = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { f.push(c); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; f.push(c); filas.push(f); f = []; c = ''; }
    else c += ch;
  }
  if (c || f.length) { f.push(c); filas.push(f); }
  return filas.filter(r => r.some(x => x.trim()));
}

// Cada columna del formulario se reconoce por una palabra de su pregunta.
const COLS: [keyof Aloj | 'aprobado', RegExp][] = [
  ['aprobado', /aprobad/i], ['nombre', /nombre/i], ['tipo', /tipo/i], ['ciudad', /ciudad/i], ['zona', /zona|barrio/i],
  ['cerca', /cerca|teatro/i], ['precio', /precio/i], ['ventajas', /ventaja|tiene/i], ['cita', /por qu|comentario|recomiendas/i],
  ['quien', /cuerda|voz|qui[eé]n/i], ['contacto', /contacto|enlace|web|reserva/i],
];

/** Lee la hoja publicada y agrupa las recomendaciones aprobadas de una misma casa. */
export function desdeCSV(txt: string): Aloj[] {
  const [cab, ...filas] = parseCSV(txt);
  if (!cab) return [];
  const idx: any = {};
  COLS.forEach(([k, re]) => { const i = cab.findIndex((h, j) => re.test(h) && !Object.values(idx).includes(j)); if (i >= 0) idx[k] = i; });
  const porCasa = new Map<string, Aloj>();
  filas.forEach(r => {
    const v = (k: string) => (idx[k] >= 0 ? String(r[idx[k]] || '').trim() : '');
    if (!/^s[ií]/i.test(v('aprobado')) || !v('nombre') || !v('ciudad')) return;
    const id = norm(v('ciudad')) + '|' + norm(v('nombre'));
    const a = porCasa.get(id);
    if (a) {
      a.recomiendan++;
      v('ventajas').split(/[,;]/).map(s => s.trim()).filter(Boolean).forEach(x => { if (!a.ventajas.includes(x)) a.ventajas.push(x); });
      if (!a.cita && v('cita')) { a.cita = v('cita'); a.quien = v('quien'); }
      return;
    }
    porCasa.set(id, {
      id, nombre: v('nombre'), tipo: v('tipo'), ciudad: v('ciudad'), zona: v('zona'), cerca: v('cerca'),
      precio: parseFloat(v('precio').replace(',', '.')) || 0, ventajas: v('ventajas').split(/[,;]/).map(s => s.trim()).filter(Boolean),
      recomiendan: 1, cita: v('cita'), quien: v('quien'), contacto: v('contacto'),
    });
  });
  return [...porCasa.values()].sort((a, b) => b.recomiendan - a.recomiendan);
}

/** Enlace a la lista, ya filtrada por la ciudad del concierto. */
export const urlAloj = (ciudad = '') => '/alojamientos' + (ciudad ? '?ciudad=' + encodeURIComponent(ciudad.split(',')[0].trim()) : '');
