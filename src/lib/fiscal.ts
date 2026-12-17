// Datos fiscales de un ticket o factura de gasto (después del OCR): quién lo emite, dónde está,
// qué IVA toca si es español y si lleva (o debería llevar) retención de IRPF.
// Solo reglas, sin servidor. Orientativo: no es asesoría fiscal.
import type { CamposFactura } from './ocr';

export type TipoNif = 'dni' | 'nie' | 'cif';
export type Territorio = 'peninsula' | 'canarias' | 'ceuta' | 'melilla' | 'extranjero' | '';
export interface Fiscal {
  nif: string; nifValido: boolean; tipoNif: TipoNif | null;
  entidad: string; // «Sociedad limitada», «Persona física (autónomo)»…
  razonSocial: string; direccion: string; cp: string; provincia: string;
  territorio: Territorio;
  impuesto: 'IVA' | 'IGIC' | 'IPSI' | ''; // el que lleva el ticket
  deducible: boolean; // si ese impuesto se puede restar en el modelo 303
  ivaSugerido: number | null; ivaMotivo: string;
  ivaPct: number | null; iva: number | null; base: number | null; // ya corregidos con las cuentas
  irpfPct: number | null; irpf: number | null; irpfMotivo: string;
  receptorNif: string; // tu NIF si viene en la factura
  avisos: string[];
}

/* ---------- NIF / CIF / NIE con su letra de control ---------- */
const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';
export function validaNif(n: string): TipoNif | null {
  n = n.toUpperCase().replace(/[-\s.]/g, '').replace(/^ES/, '');
  let m = n.match(/^(\d{8})([A-Z])$/);
  if (m) return LETRAS[+m[1] % 23] === m[2] ? 'dni' : null;
  m = n.match(/^([XYZ])(\d{7})([A-Z])$/);
  if (m) return LETRAS[+('XYZ'.indexOf(m[1]) + m[2]) % 23] === m[3] ? 'nie' : null;
  m = n.match(/^([ABCDEFGHJNPQRSUVW])(\d{7})([0-9A-J])$/);
  if (!m) return null;
  let s = 0;
  for (let i = 0; i < 7; i++) { const d = +m[2][i]; if (i % 2) s += d; else { const x = d * 2; s += Math.floor(x / 10) + (x % 10); } }
  const dc = (10 - (s % 10)) % 10, letra = 'JABCDEFGHI'[dc];
  const soloLetra = 'PQRSNW'.includes(m[1]) || m[2].startsWith('00'), soloNum = 'ABEH'.includes(m[1]);
  const ok = soloLetra ? m[3] === letra : soloNum ? m[3] === String(dc) : m[3] === letra || m[3] === String(dc);
  return ok ? 'cif' : null;
}
const ENTIDAD: Record<string, string> = {
  A: 'Sociedad anónima', B: 'Sociedad limitada', C: 'Sociedad colectiva', D: 'Sociedad comanditaria', E: 'Comunidad de bienes',
  F: 'Cooperativa', G: 'Asociación o fundación', H: 'Comunidad de propietarios', J: 'Sociedad civil', N: 'Entidad extranjera',
  P: 'Ayuntamiento o diputación', Q: 'Organismo público', R: 'Congregación religiosa', S: 'Administración del Estado', U: 'Unión temporal de empresas',
  V: 'Otra entidad', W: 'Empresa extranjera con sede en España',
};
const entidad = (n: string, t: TipoNif | null) => !t ? '' : t === 'cif' ? ENTIDAD[n[0]] || '' : 'Persona física (autónomo)';

// El lector confunde letras y números: en la parte numérica, O→0, I/l→1, S→5, B→8, Z→2, G→6.
const aDigito = (s: string) => s.replace(/[OQ]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
const CAND = /\b(?:ES[-\s]?)?([A-Z0-9][-\s.]?[0-9OIlSBZG]{2}[.\s]?[0-9OIlSBZG]{3}[.\s]?[0-9OIlSBZG]{2}[-\s]?[0-9A-Z])\b/g;
function candidatos(l: string) {
  const out: { nif: string; ok: TipoNif | null }[] = [];
  for (const m of l.toUpperCase().matchAll(CAND)) {
    const raw = m[1].replace(/[-\s.]/g, ''); if (raw.length !== 9 || !/\d{4}/.test(raw)) continue;
    const pruebas = [raw, raw[0] + aDigito(raw.slice(1, 8)) + raw[8], aDigito(raw.slice(0, 8)) + raw[8]];
    const hit = pruebas.find(p => validaNif(p));
    const nif = hit || pruebas[1];
    if (/^([A-HJNP-SUVW]\d{7}[0-9A-J]|\d{8}[A-Z]|[XYZ]\d{7}[A-Z])$/.test(nif)) out.push({ nif, ok: validaNif(nif) });
  }
  return out;
}

/* ---------- Dirección y territorio ---------- */
const PROV = ['', 'Álava', 'Albacete', 'Alicante', 'Almería', 'Ávila', 'Badajoz', 'Baleares', 'Barcelona', 'Burgos', 'Cáceres', 'Cádiz', 'Castellón', 'Ciudad Real', 'Córdoba', 'A Coruña', 'Cuenca', 'Girona', 'Granada', 'Guadalajara', 'Gipuzkoa', 'Huelva', 'Huesca', 'Jaén', 'León', 'Lleida', 'La Rioja', 'Lugo', 'Madrid', 'Málaga', 'Murcia', 'Navarra', 'Ourense', 'Asturias', 'Palencia', 'Las Palmas', 'Pontevedra', 'Salamanca', 'Santa Cruz de Tenerife', 'Cantabria', 'Segovia', 'Sevilla', 'Soria', 'Tarragona', 'Teruel', 'Toledo', 'Valencia', 'Valladolid', 'Bizkaia', 'Zamora', 'Zaragoza', 'Ceuta', 'Melilla'];
const VIA = /(?<!\p{L})(c\/|cl\.?|calle|carrer|avda\.?|avenida|av\.|avinguda|plaza|pza\.?|pl\.|pla[çc]a|paseo|p[ºo°]\.?|passeig|ctra\.?|carretera|camino|cam[ií]|ronda|traves[ií]a|gran v[ií]a|pol[ií]gono|pol\.|rambla|glorieta|urbanizaci[oó]n|urb\.|r[uú]a|kalea|local)(?!\p{L})/iu;
const CP = /\b(0[1-9]|[1-4]\d|5[0-2])\d{3}\b/;
const RECEPTOR = /cliente|destinatari|facturar\s*a|datos\s*(?:del\s*)?(?:cliente|receptor|comprador)|comprador|adquirente|receptor|bill\s*to|\bsr\.?\s*\/\s*a\b|\bsres?\.\s|raz[oó]n\s*social\s*cliente/i;
const SOCIEDAD = /(?<!\p{L})(s\.?\s?l\.?\s?u?\.?|s\.?\s?a\.?\s?u?\.?|s\.?\s?l\.?\s?l\.?|s\.?\s?c\.?\s?p\.?|s\.?\s?coop\.?|c\.?\s?b\.?|s\.?\s?c\.?)(?!\p{L})\s*$|sociedad|limitada|an[oó]nima/iu;

/* ---------- IVA por sector (España peninsular y Baleares) ---------- */
// Tipos del art. 90-91 de la Ley 37/1992. Rebajas temporales de 2026 (RDL 7/2026, AEAT): luz y gas al 10 % del 22/3 al 31/5;
// carburantes, butano y queroseno al 10 % del 22/3 al 30/6.
const SECTOR: [RegExp, number, string][] = [
  [/farmacia|medicament/i, 4, 'medicamentos (4 %); lo de parafarmacia va al 21 %'],
  [/librer[ií]a|libros?\b|partitura|peri[oó]dico|revista|prensa|kiosco|quiosco/i, 4, 'libros, partituras y prensa (4 %)'],
  [/gasolinera|estaci[oó]n\s*de\s*servicio|carburante|gasolina|gas[oó]leo|di[eé]sel|sin\s*plomo|\bsp\s?9[58]\b|repsol|cepsa|galp|\bbp\b|shell|petronor|ballenoil|plenoil|moeve/i, 21, 'carburante (21 %)'],
  [/electricidad|energ[ií]a\s*el[eé]ctrica|\bluz\b|gas\s*natural|butano/i, 21, 'luz o gas (21 %)'],
  [/restaurante|\bbar\b|cafeter[ií]a|caf[eé]\b|tasca|taberna|meson|mes[oó]n|pizzer|burger|cervecer[ií]a|men[uú]\s*del\s*d[ií]a|comida|cena|desayuno|tapas|raciones|bocadillo/i, 10, 'hostelería: comidas y bebidas (10 %)'],
  [/hotel|hostal|pensi[oó]n|apartamentos?\s*tur|albergue|alojamiento|habitaci[oó]n|booking|airbnb/i, 10, 'alojamiento (10 %)'],
  [/\btaxi\b|cabify|uber|bolt|renfe|\bave\b|ouigo|iryo|alsa|autob[uú]s|metro|billete|viajeros|vueling|iberia|air\s*europa|ryanair|easyjet|binter|tarjeta\s*de\s*embarque/i, 10, 'transporte de viajeros (10 %)'],
  [/parking|aparcamiento|\bora\b|zona\s*azul|peaje|autopista/i, 21, 'aparcamiento o peaje (21 %)'],
  [/teatro|auditorio|\bcines?\b|\bentradas?\b|concierto|museo/i, 10, 'entradas a espectáculos culturales (10 %)'],
  [/supermercado|mercadona|carrefour|\bdia\b|lidl|aldi|eroski|consum|alcampo|hipercor|ahorram[aá]s|bonpreu|condis/i, 10, 'alimentación: cada producto lleva su tipo (4, 10 o 21 %)'],
  [/peluquer[ií]a|maquillaje|est[eé]tica|cosm[eé]tic/i, 21, 'peluquería y estética (21 %)'],
  [/instrumento|m[uú]sica|cuerdas|luthier|afinaci[oó]n|electr[oó]nica|inform[aá]tica|ordenador|software|suscripci[oó]n|telefon[ií]a|m[oó]vil|imprenta|copister[ií]a|ropa|vestuario|zapater[ií]a/i, 21, 'tipo general (21 %)'],
];
const entre = (f: string, a: string, b: string) => !!f && f >= a && f <= b;
function ivaPorSector(texto: string, fecha: string): [number, string] | null {
  for (const [re, p, motivo] of SECTOR) if (re.test(texto)) {
    if (p === 21 && /carburante|luz o gas/.test(motivo)) {
      const hasta = /luz o gas/.test(motivo) && !/butano/i.test(texto) ? '2026-05-31' : '2026-06-30';
      if (entre(fecha, '2026-03-22', hasta)) return [10, motivo.replace('(21 %)', '(10 % rebajado hasta el ' + (hasta.endsWith('05-31') ? '31 de mayo' : '30 de junio') + ' de 2026)')];
    }
    return [p, motivo];
  }
  return null;
}
const TIPOS = { IVA: [0, 4, 5, 10, 21], IGIC: [0, 3, 5, 7, 9.5, 15, 20], IPSI: [0.5, 1, 2, 3, 4, 8, 10] } as const;
const IRPF = [1, 2, 7, 15, 19, 24];
const r2 = (n: number) => Math.round(n * 100) / 100;
const cerca = (x: number, y: number, t = 0.06) => Math.abs(x - y) < t;
const snap = (v: number, lista: readonly number[], t = 0.6) => { const p = lista.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a); return Math.abs(p - v) < t ? p : null; };

/**
 * Analiza el texto leído y los campos de extraer(): devuelve los datos fiscales del emisor,
 * el IVA que toca y la retención. miNif = el NIF de la persona usuaria (Ajustes), para no confundirlo con el del comercio.
 */
export function analizaFiscal(texto: string, c: CamposFactura, miNif = ''): Fiscal {
  const ls = texto.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const yo = miNif.toUpperCase().replace(/[-\s.]/g, '');
  const f: Fiscal = { nif: '', nifValido: false, tipoNif: null, entidad: '', razonSocial: '', direccion: '', cp: '', provincia: '', territorio: '', impuesto: '', deducible: false,
    ivaSugerido: null, ivaMotivo: '', ivaPct: c.ivaPct, iva: c.iva, base: c.base, irpfPct: c.irpfPct, irpf: c.irpf, irpfMotivo: '', receptorNif: '', avisos: [] };

  // 1. Zona del cliente (la factura completa trae tus datos): lo que va tras «Cliente», «Facturar a»…, hasta 4 líneas.
  const zonaCliente = new Set<number>();
  ls.forEach((l, i) => { if (RECEPTOR.test(l) && !/gracias|atendido|atenci[oó]n\s*al\s*cliente|tarjeta\s*cliente|n[ºo°.]*\s*(?:de\s*)?cliente|cliente\s*n[ºo°]|copia\s*(?:para\s*el\s*)?cliente/i.test(l)) for (let k = i; k <= i + 4 && k < ls.length; k++) zonaCliente.add(k); });

  // 2. NIF del emisor: el primero válido fuera de la zona del cliente y que no sea el tuyo.
  const todos = ls.flatMap((l, i) => candidatos(l).map(x => ({ ...x, i })));
  const tuyo = todos.find(x => x.nif === yo || zonaCliente.has(x.i));
  if (tuyo) f.receptorNif = tuyo.nif;
  const emi = todos.filter(x => x.nif !== yo && !(zonaCliente.has(x.i) && todos.some(y => !zonaCliente.has(y.i))));
  const elegido = emi.find(x => x.ok) || emi[0];
  if (elegido) { f.nif = elegido.nif; f.tipoNif = elegido.ok; f.nifValido = !!elegido.ok; f.entidad = entidad(elegido.nif, elegido.ok); }
  else if (c.nif && c.nif !== yo) { f.nif = c.nif; f.tipoNif = validaNif(c.nif); f.nifValido = !!f.tipoNif; f.entidad = entidad(c.nif, f.tipoNif); }
  if (f.nif && !f.nifValido) f.avisos.push('El NIF no cuadra con su letra de control: revísalo en el ticket.');
  const iNif = elegido ? elegido.i : -1;

  // 3. Razón social: la línea con «S.L.», «S.A.»… cerca de arriba o del NIF; si no, el nombre del comercio.
  const cabecera = ls.slice(0, Math.max(10, iNif + 3)).map((l, i) => ({ l, i })).filter(x => !zonaCliente.has(x.i));
  const soc = cabecera.find(x => SOCIEDAD.test(x.l) && x.l.length < 70 && !/\d+[,.]\d{2}/.test(x.l));
  f.razonSocial = (soc?.l || c.emisor || '').replace(/^(raz[oó]n\s*social|empresa|emisor)\s*:?\s*/i, '').trim();

  // 4. Dirección y código postal del emisor (fuera de la zona del cliente).
  const iVia = cabecera.find(x => VIA.test(x.l) && !/@|www/i.test(x.l));
  const iCp = cabecera.find(x => CP.test(x.l.replace(/\b\d{9}\b|\+?34\s?\d{3}\s?\d{3}\s?\d{3}/g, '')) && /\p{L}{3}/u.test(x.l) && !/tel|tlf|fax|m[oó]vil/i.test(x.l));
  const partes = [iVia, iCp && iCp.i !== iVia?.i ? iCp : undefined].filter(Boolean).sort((a, b) => a!.i - b!.i).map(x => x!.l.replace(/^(direcci[oó]n|domicilio)\s*:?\s*/i, ''));
  f.direccion = partes.join(', ');
  const cp = (iCp?.l || iVia?.l || '').match(CP);
  if (cp) { f.cp = cp[0]; f.provincia = PROV[+cp[1]] || ''; }

  // 5. Territorio e impuesto: Canarias lleva IGIC, Ceuta y Melilla IPSI; ninguno se resta en el 303.
  if (c.extranjero) f.territorio = 'extranjero';
  else if (/\bigic\b/i.test(texto) || ['35', '38'].includes(f.cp.slice(0, 2))) f.territorio = 'canarias';
  else if (/\bipsi\b/i.test(texto) ? /melilla/i.test(texto) || f.cp.startsWith('52') : f.cp.startsWith('52')) f.territorio = 'melilla';
  else if (/\bipsi\b/i.test(texto) || f.cp.startsWith('51')) f.territorio = 'ceuta';
  else if (c.pais === 'ES' || f.tipoNif || f.cp) f.territorio = 'peninsula';
  f.impuesto = f.territorio === 'peninsula' ? 'IVA' : f.territorio === 'canarias' ? 'IGIC' : f.territorio === 'ceuta' || f.territorio === 'melilla' ? 'IPSI' : '';
  f.deducible = f.impuesto === 'IVA';

  // 6. IVA: primero lo que dice el ticket (si es un tipo que existe), corregido con las cuentas; si no, el del sector.
  const lista = f.impuesto ? TIPOS[f.impuesto] : null, total = c.total;
  if (lista) {
    if (f.ivaPct != null && !lista.includes(f.ivaPct as never)) f.ivaPct = snap(f.ivaPct, lista, 0.3);
    if (f.base && f.iva != null) { const real = f.iva / f.base * 100, p = snap(real, lista); if (p != null) f.ivaPct = p; }
  }
  const sector = f.territorio === 'peninsula' ? ivaPorSector(ls.slice(0, 15).join('\n') + '\n' + (c.emisor || ''), c.fecha) : null;
  if (sector) { f.ivaSugerido = sector[0]; f.ivaMotivo = sector[1]; }
  if (f.territorio === 'peninsula' && f.ivaPct == null && total != null && f.base == null && sector && !/cada producto/.test(sector[1])) {
    f.ivaPct = sector[0]; f.base = r2(total / (1 + sector[0] / 100)); f.iva = r2(total - f.base); f.ivaMotivo += ' · calculado, el ticket no lo desglosa';
  }
  if (!sector && f.territorio === 'peninsula' && f.ivaPct == null) { f.ivaSugerido = 21; f.ivaMotivo = 'tipo general (21 %), si el ticket no dice otro'; }
  if (f.ivaPct != null && f.ivaSugerido != null && f.ivaPct !== f.ivaSugerido && !/cada producto/.test(f.ivaMotivo))
    f.avisos.push(`El ticket dice IVA ${String(f.ivaPct).replace('.', ',')} % y para ${f.ivaMotivo.split(' (')[0]} lo normal es ${f.ivaSugerido} %: compruébalo.`);

  // 7. IRPF: lo que pone la factura (con un tipo que existe) o lo que falta para que cuadren base + IVA − total.
  if (f.irpfPct != null) f.irpfPct = snap(f.irpfPct, IRPF, 0.3);
  if (f.base && f.irpf != null && f.irpfPct == null) f.irpfPct = snap(f.irpf / f.base * 100, IRPF);
  if (f.base && f.irpfPct != null && (f.irpf == null || !cerca(f.irpf, f.base * f.irpfPct / 100, 0.1))) f.irpf = r2(f.base * f.irpfPct / 100);
  if (f.irpf == null && f.base && total != null && f.iva != null) {
    const falta = r2(f.base + f.iva - total), p = falta > 0 ? snap(falta / f.base * 100, IRPF, 0.15) : null;
    if (p != null) { f.irpfPct = p; f.irpf = falta; f.irpfMotivo = 'deducido: base + IVA − total'; }
  }
  if (f.irpf != null && !f.irpfMotivo) f.irpfMotivo = 'lo pone la factura';
  if (f.irpf == null && f.territorio !== 'extranjero') {
    const prof = /honorarios|servicios?\s*profesional|colaboraci[oó]n|direcci[oó]n\s*musical|arreglos|composici[oó]n|grabaci[oó]n|mezcla|masterizaci|fotograf|v[ií]deo|dise[ñn]o|clases?\b|ensayo|pianista|acompa[ñn]amiento|asesor|gestor[ií]a|abogad|traducci/i.test(texto);
    if (/alquiler|arrendamiento/i.test(texto) && /local|nave|oficina|estudio|sala/i.test(texto) && f.tipoNif) f.irpfMotivo = 'alquiler de un local: suele llevar retención del 19 %';
    else if (prof && (f.tipoNif === 'dni' || f.tipoNif === 'nie')) f.irpfMotivo = 'si te factura un profesional autónomo y tú también lo eres, suele llevar retención del 15 % (7 % los primeros años)';
  }

  // 8. Avisos para poder deducir.
  if (f.impuesto === 'IGIC' || f.impuesto === 'IPSI') f.avisos.push(`Lleva ${f.impuesto} (${f.territorio === 'canarias' ? 'Canarias' : f.territorio === 'ceuta' ? 'Ceuta' : 'Melilla'}): no se resta en el modelo 303, cuenta como parte del gasto.`);
  if (f.deducible && !f.receptorNif && f.iva) f.avisos.push('Para restar este IVA pide factura con tu nombre y tu NIF (un ticket normal no vale).');
  return f;
}
