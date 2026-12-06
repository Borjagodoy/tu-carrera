// Lectura de facturas en el navegador, sin servidor: los archivos nunca salen del dispositivo.
// PDF con texto → PDF.js (exacto e instantáneo). Foto o PDF escaneado → Tesseract (español).
// Las librerías están en /ocr/ (las copia scripts/copiar-ocr.mjs) y solo se descargan al usarse.

export interface CamposFactura {
  emisor: string; nif: string; numero: string;
  fecha: string; // AAAA-MM-DD
  base: number | null; ivaPct: number | null; iva: number | null;
  irpfPct: number | null; irpf: number | null; total: number | null;
}
export interface Lectura { metodo: 'pdf' | 'ocr'; texto: string; campos: CamposFactura; cuadra: boolean | null; ms: number }

const BASE = '/ocr/';
let pdfjs: any = null, ocr: any = null, avisa: ((p: number, t: string) => void) | null = null;

async function getPdf() {
  if (!pdfjs) {
    pdfjs = await import(/* @vite-ignore */ BASE + 'pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.mjs';
  }
  return pdfjs;
}
function script(src: string) {
  return new Promise<void>((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = () => ok(); s.onerror = ko; document.head.append(s); });
}
async function getOcr() {
  if (!ocr) {
    const w = window as any;
    if (!w.Tesseract) await script(BASE + 'tesseract.min.js');
    ocr = await w.Tesseract.createWorker('spa', 1, {
      workerPath: BASE + 'worker.min.js', corePath: BASE + 'core/', langPath: BASE + 'lang/', workerBlobURL: false,
      logger: (m: any) => avisa?.(m.progress ?? 0, m.status === 'recognizing text' ? 'Leyendo la factura…' : 'Preparando el lector (solo la primera vez)…'),
    });
  }
  return ocr;
}

async function textoPdf(buf: ArrayBuffer) {
  const doc = await (await getPdf()).getDocument({ data: buf }).promise;
  let txt = '';
  for (let p = 1; p <= Math.min(doc.numPages, 4); p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    let y0: number | null = null, linea = '';
    for (const it of tc.items as any[]) {
      const y = Math.round(it.transform[5]);
      if (y0 !== null && Math.abs(y - y0) > 3) { txt += linea.trim() + '\n'; linea = ''; }
      linea += it.str + (it.hasEOL ? '' : ' '); y0 = y;
      if (it.hasEOL) { txt += linea.trim() + '\n'; linea = ''; y0 = null; }
    }
    txt += linea.trim() + '\n';
  }
  return { doc, txt };
}
async function lienzoPdf(doc: any) {
  const page = await doc.getPage(1), w = page.getViewport({ scale: 1 }).width;
  const vp = page.getViewport({ scale: Math.min(3, 2000 / w) });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  return c;
}
async function lienzoFoto(f: File) {
  const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' } as any);
  const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext('2d')!; x.filter = 'grayscale(1) contrast(1.3)'; x.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

/* ---------- Reglas para facturas españolas ---------- */
const IMP = /-?\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|-?\d+(?:[.,]\d{1,2})/g;
function num(s: string) {
  s = s.replace(/\s/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
  return parseFloat(s);
}
const importes = (l: string) => (l.replace(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/g, ' ').match(IMP) || []).map(num).filter(n => !isNaN(n));
const pct = (l: string, clave?: RegExp) => {
  const i = clave ? l.search(clave) : -1, t = i >= 0 ? l.slice(i) : l; // el % que va detrás de la palabra clave
  const m = t.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/); return m ? num(m[1]) : null;
};
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const NIF = /\b(?:ES[-\s]?)?([A-HJNP-SUVW][-\s]?\d{7}[-\s]?[0-9A-J]|\d{8}[-\s]?[A-Z]|[XYZ][-\s]?\d{7}[-\s]?[A-Z])\b/;

function fecha(ls: string[]) {
  const iso = (d: number, m: number, y: number) => {
    if (y < 100) y += 2000;
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
  };
  const de = (l: string) => {
    let m = l.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})\b/); if (m) return iso(+m[1], +m[2], +m[3]);
    m = l.match(/\b(\d{4})-(\d{2})-(\d{2})\b/); if (m) return iso(+m[3], +m[2], +m[1]);
    m = l.match(new RegExp(`\\b(\\d{1,2})\\s+de\\s+(${MESES.join('|')}|setiembre)\\s+(?:de\\s+)?(\\d{4})`, 'i'));
    if (m) { const i = MESES.indexOf(m[2].toLowerCase().replace('setiembre', 'septiembre')); return iso(+m[1], i + 1, +m[3]); }
    return '';
  };
  for (const [i, l] of ls.entries()) if (/fecha/i.test(l) && !/vencim|venc\.|entrega/i.test(l)) { const d = de(l) || de(ls[i + 1] || ''); if (d) return d; }
  for (const l of ls) { const d = de(l); if (d) return d; }
  return '';
}

export function extraer(texto: string): CamposFactura {
  const ls = texto.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const c: CamposFactura = { emisor: '', nif: '', numero: '', fecha: '', base: null, ivaPct: null, iva: null, irpfPct: null, irpf: null, total: null };
  const iNif = ls.findIndex(l => NIF.test(l.toUpperCase()));
  if (iNif >= 0) c.nif = ls[iNif].toUpperCase().match(NIF)![1].replace(/[-\s]/g, '');
  const esNombre = (l: string) => /[a-záéíóúñ]{3}/i.test(l) && l.length < 70 && !/€|\d+,\d{2}/.test(l)
    && !/\b(factura|fecha|página|cliente|nif|cif|tel|tlf|teléfono|calle|avda|avenida|total|iva)\b|n[ºo°]\s|@|www|c\/|\d{5}/i.test(l);
  if (iNif >= 0) for (let i = iNif; i >= Math.max(0, iNif - 3); i--) if (esNombre(ls[i])) { c.emisor = ls[i]; break; }
  if (!c.emisor) c.emisor = ls.slice(0, 6).find(esNombre) || '';
  for (const l of ls) { const m = l.match(/factura\s*(?:núm(?:ero)?\.?|number|n\S{0,2}|#)?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-\/.]{0,20})/i); if (m && /\d/.test(m[1])) { c.numero = m[1]; break; } }
  c.fecha = fecha(ls);
  const ultimo = (re: RegExp, no?: RegExp) => {
    let v: { a: number; l: string } | null = null;
    ls.forEach((l, i) => {
      if (!re.test(l) || (no && no.test(l))) return;
      const a = importes(l.slice(Math.max(0, l.search(re))).replace(/\d{1,2}(?:[.,]\d+)?\s*%/g, '')), b = a.length ? a : importes(ls[i + 1] || '');
      if (b.length) v = { a: a.length ? b[0] : b[b.length - 1], l };
    });
    return v as { a: number; l: string } | null;
  };
  const b = ultimo(/base\s*imponible|subtotal|importe\s*neto|\bbase\b/i); if (b) c.base = b.a;
  const iva = ultimo(/\biva\b|i\.v\.a/i, /sin\s*iva|exento|incluido/i); if (iva) { c.iva = Math.abs(iva.a); c.ivaPct = pct(iva.l, /\biva\b|i\.v\.a/i); }
  const ir = ultimo(/irpf|retenci[oó]n/i); if (ir) { c.irpf = Math.abs(ir.a); c.irpfPct = pct(ir.l, /irpf|retenci/i); }
  const t = ultimo(/\btotal\b/i, /sub\s*total|total\s*(?:iva|base|bruto)/i); if (t) c.total = Math.abs(t.a);
  if (c.ivaPct == null) { const l = ls.find(x => /\biva\b|i\.v\.a/i.test(x) && pct(x) != null); if (l) c.ivaPct = pct(l); }
  if (c.iva != null && c.iva === c.base && c.ivaPct != null) c.iva = r2(c.base! * c.ivaPct / 100);
  if (c.base == null && c.total != null) { // solo hay total: se calcula la base con los porcentajes
    const k = 1 + ((c.ivaPct ?? 0) - (c.irpfPct ?? 0)) / 100;
    if (c.ivaPct != null || c.iva != null) c.base = r2(c.iva != null ? c.total - c.iva + (c.irpf ?? 0) : c.total / k);
  }
  return c;
}
const r2 = (n: number) => Math.round(n * 100) / 100;
export function cuadra(c: CamposFactura) {
  if (c.base == null || c.total == null) return null;
  return Math.abs(c.base + (c.iva ?? 0) - (c.irpf ?? 0) - c.total) < 0.06;
}

/* ---------- Nóminas ---------- */
/** Importes en €; null si no se encuentran. pagador = empresa que paga la nómina. */
export interface CamposNomina { tipo: 'nomina' | 'finiquito'; pagador: string; fecha: string; bruto: number | null; irpf: number | null; ss: number | null; neto: number | null; irpfPct: number | null; ssPct: number | null; dias: number | null }
export function extraerNomina(texto: string): CamposNomina {
  const ls = texto.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const n: CamposNomina = { tipo: /finiquito|saldo\s*y\s*finiquito/i.test(texto) ? 'finiquito' : 'nomina', pagador: '', fecha: '', bruto: null, irpf: null, ss: null, neto: null, irpfPct: null, ssPct: null, dias: null };
  const f = extraer(texto); n.pagador = f.emisor;
  const iEmp = ls.findIndex(l => /^empresa\b|raz[oó]n social/i.test(l));
  if (iEmp >= 0) { const r = ls[iEmp].replace(/^.*?(empresa|raz[oó]n social)\s*:?\s*/i, ''); n.pagador = /[a-z]{3}/i.test(r) ? r : (ls[iEmp + 1] || n.pagador); }
  const ultimoImp = (re: RegExp) => { for (const [i, l] of ls.entries()) if (re.test(l)) { const a = importes(l.replace(/\d{1,2}(?:[.,]\d+)?\s*%/g, '')), b = a.length ? a : importes(ls[i + 1] || ''); if (b.length) return Math.abs(b[b.length - 1]); } return null; };
  n.bruto = ultimoImp(/total\s*devengado|total\s*bruto|remuneraci[oó]n\s*total|salario\s*bruto/i);
  const lIrpf = ls.find(l => /irpf|retenci[oó]n/i.test(l) && pct(l) != null); if (lIrpf) n.irpfPct = pct(lIrpf, /irpf|retenci/i);
  { const a = ultimoImp(/irpf|retenci[oó]n/i); if (a != null && (!n.bruto || a < n.bruto)) n.irpf = a; }
  if (n.bruto && n.irpfPct != null && n.irpf == null) n.irpf = r2(n.bruto * n.irpfPct / 100);
  if (n.bruto && n.irpfPct == null && n.irpf != null) n.irpfPct = r2(n.irpf / n.bruto * 100);
  n.neto = ultimoImp(/l[ií]quido\s*(?:total\s*)?a\s*percibir|l[ií]quido\s*total|neto\s*a\s*percibir|total\s*a\s*percibir|l[ií]quido/i);
  // Seguridad Social del trabajador: primera aparición de cada concepto (las de la empresa vienen después y son mayores).
  const vistos = new Set<string>(); let ss = 0;
  for (const l of ls) {
    const k = /contingencias\s*comunes/i.test(l) ? 'cc' : /desempleo/i.test(l) ? 'de' : /formaci[oó]n\s*prof/i.test(l) ? 'fp' : /\bmei\b|equidad\s*intergen/i.test(l) ? 'mei' : '';
    const p = pct(l); if (!k || vistos.has(k) || p == null) continue;
    vistos.add(k); ss += p;
  }
  if (ss >= 3 && ss <= 12) n.ssPct = r2(ss);
  const ssImp = ultimoImp(/total\s*aportaci|aportaci[oó]n\s*del?\s*trabajador|total\s*seg(uridad)?\.?\s*soc/i);
  if (n.bruto && ssImp && ssImp < n.bruto * 0.15) { n.ss = ssImp; if (n.ssPct == null) n.ssPct = r2(ssImp / n.bruto * 100); }
  if (n.ss == null && n.bruto && n.ssPct != null) n.ss = r2(n.bruto * n.ssPct / 100);
  if (n.neto == null && n.bruto && n.irpf != null && n.ss != null) n.neto = r2(n.bruto - n.irpf - n.ss);
  const per = texto.match(/(?:del?|desde)\s*(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})\s*(?:al?|hasta)\s*(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})/i);
  const aFecha = (s: string) => { const [d, m, y] = s.split(/[\/.-]/).map(Number); return new Date(y < 100 ? 2000 + y : y, m - 1, d); };
  const lDias = ls.find(l => /d[ií]as/i.test(l) && /cotiz|total|per[ií]odo/i.test(l));
  const md = lDias?.match(/(\d{1,3})\s*d[ií]as|d[ií]as\D{0,20}(\d{1,3})\b/i);
  if (md) n.dias = +(md[1] || md[2]);
  else if (per) { const d = Math.round((+aFecha(per[2]) - +aFecha(per[1])) / 864e5) + 1; if (d > 0 && d < 367) n.dias = d; }
  n.fecha = (per ? fecha([per[2]]) : '') || f.fecha;
  return n;
}

/* ---------- Contratos ---------- */
export interface CamposContrato { cliente: string; fechaConcierto: string; importe: number | null; ivaPct: number | null; retencionPct: number | null; nomina: boolean }
export function extraerContrato(texto: string): CamposContrato {
  const ls = texto.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const c: CamposContrato = { cliente: '', fechaConcierto: '', importe: null, ivaPct: null, retencionPct: null, nomina: false };
  const ent = texto.replace(/\s+/g, ' ').match(/\b((?:Fundaci[oó]n|Teatro|Ayuntamiento|Orquesta|Asociaci[oó]n|Festival|Auditorio|Palau|Gran Teatre|Consorcio|Sociedad)\b[^,.;:()\n]{2,60}|[A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ&' -]{2,50}\s(?:S\.?\s?L\.?U?|S\.?\s?A\.?U?)\b\.?)/);
  if (ent) c.cliente = ent[1].trim();
  const ctx = /concierto|funci[oó]n|actuaci[oó]n|representaci[oó]n|recital|gala|celebrar|tendr[aá] lugar/i;
  const i = ls.findIndex(l => ctx.test(l) && fecha([l]));
  c.fechaConcierto = i >= 0 ? fecha([ls[i]]) : fecha(ls);
  for (const l of ls) if (/honorarios|cach[eé]|retribuci[oó]n|remuneraci[oó]n|cantidad|importe|precio|bruto/i.test(l)) {
    const a = importes(l.replace(/\d{1,2}(?:[.,]\d+)?\s*%/g, '')).filter(x => x >= 50); if (a.length) { c.importe = a[0]; break; }
  }
  const lIva = ls.find(l => /\biva\b/i.test(l) && pct(l) != null); if (lIva) c.ivaPct = pct(lIva, /\biva\b/i);
  const lIr = ls.find(l => /irpf|retenci[oó]n/i.test(l) && pct(l, /irpf|retenci/i) != null); if (lIr) c.retencionPct = pct(lIr, /irpf|retenci/i);
  c.nomina = /relaci[oó]n laboral especial|contrato de trabajo|r[eé]gimen general de la seguridad social|alta en la seguridad social/i.test(texto);
  return c;
}

/** Saca el texto de un PDF o una foto (PDF.js si el PDF tiene texto; si no, Tesseract). */
export async function leerTexto(f: File, progreso?: (p: number, t: string) => void) {
  const t0 = performance.now(); avisa = progreso || null;
  let texto = '', metodo: 'pdf' | 'ocr' = 'pdf', lienzo: HTMLCanvasElement | null = null;
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    const { doc, txt } = await textoPdf(await f.arrayBuffer());
    if (txt.replace(/\s/g, '').length > 40) texto = txt; else lienzo = await lienzoPdf(doc);
  } else lienzo = await lienzoFoto(f);
  if (lienzo) { metodo = 'ocr'; progreso?.(0, 'Preparando el lector…'); texto = (await (await getOcr()).recognize(lienzo)).data.text; }
  return { metodo, texto, ms: performance.now() - t0 };
}

/** Lee una nómina (PDF o foto). */
export async function leerNomina(f: File, progreso?: (p: number, t: string) => void) {
  const r = await leerTexto(f, progreso), c = extraerNomina(r.texto);
  return { ...r, ...c, campos: c }; // campos también en plano: { fecha, bruto, irpf, ss, neto, pagador, … }
}
/** Lee un contrato en PDF (o foto). */
export async function leerContrato(f: File, progreso?: (p: number, t: string) => void) {
  const r = await leerTexto(f, progreso); return { ...r, campos: extraerContrato(r.texto) };
}

/** Lee una factura (PDF o foto) y devuelve los campos que ha podido reconocer. */
export async function leerFactura(f: File, progreso?: (p: number, t: string) => void): Promise<Lectura> {
  const r = await leerTexto(f, progreso), campos = extraer(r.texto);
  return { ...r, campos, cuadra: cuadra(campos) };
}
