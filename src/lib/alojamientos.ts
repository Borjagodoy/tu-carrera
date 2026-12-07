// Alojamientos recomendados por otros artistas.
// Fuente: una hoja de Google publicada como CSV (respuestas de un formulario + columna «Aprobado»).
// Sin hoja configurada, se usan los datos de ejemplo de src/data/alojamientos.json.
import ejemplo from '../data/alojamientos.json';

export type Opinion = { t: string; q: string };
export type Aloj = {
  id: string; nombre: string; tipo: string; ciudad: string; zona: string; teatro: string; minutos: number;
  precio: number; ventajas: string[]; recomiendan: number; op: Opinion[];
  canto: string; piano: string; ruido: string; cocina: string; anfitrion: string;
  contacto: string; direccion?: string; ejemplo?: boolean;
};

/** Filtros del listado: lo que más pregunta un cantante. */
export const FILTROS: [string, string, (a: Aloj) => boolean][] = [
  ['canto', 'Se puede cantar', a => /^s[ií]/i.test(a.canto) || a.ventajas.some(v => /cantar/i.test(v))],
  ['piano', 'Piano', a => (!!a.piano && !/^no$/i.test(a.piano)) || a.ventajas.some(v => /piano/i.test(v))],
  ['silencio', 'Silencioso', a => a.ventajas.some(v => /silencio|insonor/i.test(v)) || /tranquil|doble|patio|insonor/i.test(a.ruido)],
  ['barato', 'Hasta 60 €', a => a.precio > 0 && a.precio <= 60],
];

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
const COLS: [string, RegExp][] = [
  ['aprobado', /aprobad/i], ['recomienda', /recomendar[ií]as/i], ['nombre', /nombre/i], ['tipo', /tipo/i], ['ciudad', /ciudad/i],
  ['minutos', /minutos/i], ['zona', /zona|barrio/i], ['direccion', /direcci/i], ['teatro', /teatro|sala/i], ['precio', /precio/i],
  ['canto', /cantar/i], ['piano', /piano/i], ['ruido', /ruido/i], ['cocina', /cocina/i], ['anfitrion', /anfitri|due[ñn]/i],
  ['ventajas', /ventaja|qu[eé] ten[ií]a|qu[eé] tiene/i], ['cita', /frase|por qu|comentario/i],
  ['quien', /cuerda|voz/i], ['contacto', /contacto|enlace|web|reserva/i], ['fecha', /a[ñn]o|fechas/i],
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
    if (!/^s[ií]/i.test(v('aprobado')) || /^no/i.test(v('recomienda')) || !v('nombre') || !v('ciudad')) return;
    const id = norm(v('ciudad')) + '|' + norm(v('nombre'));
    const lista = (x: string) => x.split(/[,;]/).map(s => s.trim()).filter(Boolean);
    const anio = (v('fecha').match(/20\d\d/) || [''])[0];
    const op = v('cita') ? { t: v('cita'), q: [v('quien') || 'Artista', anio].filter(Boolean).join(', ') } : null;
    const a = porCasa.get(id);
    if (a) {
      a.recomiendan++;
      lista(v('ventajas')).forEach(x => { if (!a.ventajas.includes(x)) a.ventajas.push(x); });
      if (op) a.op.push(op);
      (['zona', 'direccion', 'teatro', 'canto', 'piano', 'ruido', 'cocina', 'anfitrion', 'contacto', 'tipo'] as const).forEach(k => { if (!a[k] && v(k)) (a as any)[k] = v(k); });
      if (!a.minutos) a.minutos = parseInt(v('minutos')) || 0;
      if (!a.precio) a.precio = parseFloat(v('precio').replace(',', '.')) || 0;
      return;
    }
    porCasa.set(id, {
      id: id.replace(/[^a-z0-9|]+/g, '-'), nombre: v('nombre'), tipo: v('tipo'), ciudad: v('ciudad'), zona: v('zona'), direccion: v('direccion'),
      teatro: v('teatro'), minutos: parseInt(v('minutos')) || 0, precio: parseFloat(v('precio').replace(',', '.')) || 0,
      ventajas: lista(v('ventajas')), recomiendan: 1, op: op ? [op] : [], canto: v('canto'), piano: v('piano'), ruido: v('ruido'),
      cocina: v('cocina'), anfitrion: v('anfitrion'), contacto: v('contacto'),
    });
  });
  return [...porCasa.values()].sort((a, b) => b.recomiendan - a.recomiendan);
}

/** Enlace a la lista, filtrada por la ciudad del concierto y con las noches y el contrato del viaje. */
export function urlAloj(ciudad = '', viaje: { c?: string; entrada?: string; salida?: string } = {}) {
  const q = new URLSearchParams();
  if (ciudad) q.set('ciudad', ciudad.split(',')[0].trim());
  if (viaje.c) q.set('c', viaje.c);
  if (viaje.entrada) q.set('entrada', viaje.entrada.slice(0, 10));
  if (viaje.salida) q.set('salida', viaje.salida.slice(0, 10));
  const t = q.toString();
  return '/alojamientos' + (t ? '?' + t : '');
}

/** Rellena el enlace del formulario de Google (con {nombre}, {ciudad}… en su sitio) con los datos del viaje. */
export function urlRecomendar(datos: Record<string, string>) {
  if (!ALOJ_FORM) return '';
  return ALOJ_FORM.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(datos[k] ?? ''));
}
