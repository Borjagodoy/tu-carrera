// Lectura de facturas en el navegador, sin servidor: los archivos nunca salen del dispositivo.
// PDF con texto → PDF.js (exacto e instantáneo). Foto o PDF escaneado → Tesseract (español).
// Las librerías están en /ocr/ (las copia scripts/copiar-ocr.mjs) y solo se descargan al usarse.

export interface CamposFactura {
  emisor: string; nif: string; numero: string;
  fecha: string; // AAAA-MM-DD
  base: number | null; ivaPct: number | null; iva: number | null;
  irpfPct: number | null; irpf: number | null; total: number | null;
  moneda: string; // ISO 4217 (EUR por defecto)
  pais: string; // 'ES', otro código ISO si se reconoce el país, o '' si no se sabe
  extranjero: boolean; // ticket de fuera de España: su IVA no se deduce en el 303
  qr: '' | 'verifactu' | 'ticketbai'; // los datos principales salen del código QR (exactos)
}
export interface Lectura { metodo: 'pdf' | 'ocr' | 'qr'; texto: string; campos: CamposFactura; cuadra: boolean | null; ms: number; otrosTotales: number[] }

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

/** El lector de texto (se descarga la primera vez). progreso recibe el avance de la descarga y la lectura. */
export async function lector(progreso?: (p: number, t: string) => void) { avisa = progreso || null; return getOcr(); }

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
/** Foto original (en color, para buscar el QR) y versión preparada para leer el texto. */
async function lienzoFoto(f: File) {
  const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' } as any);
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

/* ---------- Mejorar la foto antes de leerla ---------- */
function grises(c: HTMLCanvasElement) {
  const d = c.getContext('2d', { willReadFrequently: true } as any)!.getImageData(0, 0, c.width, c.height).data, g = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
  return g;
}
function otsu(g: Uint8ClampedArray) {
  const h = new Array(256).fill(0); for (const v of g) h[v]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
  let sB = 0, wB = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) { wB += h[i]; if (!wB) continue; const wF = g.length - wB; if (!wF) break; sB += i * h[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; t = i; } }
  return t;
}
function reduce(c: HTMLCanvasElement, max: number) {
  const k = Math.min(1, max / Math.max(c.width, c.height)), s = document.createElement('canvas');
  s.width = Math.max(1, Math.round(c.width * k)); s.height = Math.max(1, Math.round(c.height * k));
  s.getContext('2d')!.drawImage(c, 0, 0, s.width, s.height); return { s, k };
}
/** Recorta el papel (el ticket suele ser lo más claro de la foto). Devuelve [x, y, ancho, alto] o null. */
function cajaPapel(c: HTMLCanvasElement) {
  const { s, k } = reduce(c, 240), g = grises(s), t = otsu(g), W = s.width, H = s.height;
  const fila = (y: number) => { let n = 0; for (let x = 0; x < W; x++) n += g[y * W + x] > t ? 1 : 0; return n / W; };
  const col = (x: number) => { let n = 0; for (let y = 0; y < H; y++) n += g[y * W + x] > t ? 1 : 0; return n / H; };
  const fs = Array.from({ length: H }, (_, y) => fila(y)), cs = Array.from({ length: W }, (_, x) => col(x));
  const mf = Math.max(...fs) * 0.5, mc = Math.max(...cs) * 0.5; // el papel ocupa al menos la mitad que en su fila/columna más llena
  let x0 = 0, x1 = W - 1, y0 = 0, y1 = H - 1;
  while (x0 < x1 && cs[x0] < mc) x0++; while (x1 > x0 && cs[x1] < mc) x1--;
  while (y0 < y1 && fs[y0] < mf) y0++; while (y1 > y0 && fs[y1] < mf) y1--;
  const area = ((x1 - x0) * (y1 - y0)) / (W * H);
  if (area < 0.04 || area > 0.92) return null;
  const m = 4; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
  return [x0 / k, y0 / k, (x1 - x0) / k, (y1 - y0) / k].map(Math.round);
}
/** Ángulo (grados) que endereza el texto: el que deja las filas de texto más marcadas. */
function inclinacion(c: HTMLCanvasElement) {
  const { s } = reduce(c, 500), g = grises(s), t = otsu(g), W = s.width, H = s.height, pts: number[] = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (g[y * W + x] < t) pts.push(x - W / 2, y - H / 2);
  if (pts.length < 200 || pts.length > W * H * 0.2) return 0;
  let mejor = 0, vMax = -1;
  for (let a = -12; a <= 12; a += 0.5) {
    const r = a * Math.PI / 180, sn = Math.sin(r), cs = Math.cos(r), h = new Float64Array(H * 2);
    for (let i = 0; i < pts.length; i += 2) { const y = Math.round(pts[i] * sn + pts[i + 1] * cs + H); if (y >= 0 && y < h.length) h[y]++; }
    let v = 0; for (let i = 1; i < h.length; i++) v += (h[i] - h[i - 1]) ** 2;
    if (v > vMax) { vMax = v; mejor = a; }
  }
  return Math.abs(mejor) < 0.75 ? 0 : mejor;
}
/** Recorta, endereza, amplía si la letra es pequeña y sube el contraste. */
export function preparaFoto(c: HTMLCanvasElement) {
  const caja = cajaPapel(c);
  let src = c;
  if (caja) { const r = document.createElement('canvas'); r.width = caja[2]; r.height = caja[3]; r.getContext('2d')!.drawImage(c, caja[0], caja[1], caja[2], caja[3], 0, 0, caja[2], caja[3]); src = r; }
  const ang = inclinacion(src), rad = ang * Math.PI / 180;
  // Los tickets son estrechos: a menos de 1100 px de ancho la letra queda pequeña para el lector.
  const k = Math.min(2.5, Math.max(1, 1100 / src.width), 3000 / Math.max(src.width, src.height) || 1);
  const w = src.width * k, h = src.height * k, cs = Math.abs(Math.cos(rad)), sn = Math.abs(Math.sin(rad));
  const o = document.createElement('canvas'); o.width = Math.round(w * cs + h * sn); o.height = Math.round(w * sn + h * cs);
  const x = o.getContext('2d', { willReadFrequently: true } as any)!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, o.width, o.height);
  x.translate(o.width / 2, o.height / 2); x.rotate(rad); x.filter = 'grayscale(1)'; x.drawImage(src, -w / 2, -h / 2, w, h);
  // Estira el contraste (papel térmico desvaído): lo más oscuro pasa a negro y el tono del papel a blanco.
  const im = x.getImageData(0, 0, o.width, o.height), d = im.data, hist = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) hist[d[i]]++;
  const n = d.length / 4; let acc = 0, lo = 0, t = 128;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc < n * 0.01) lo = i; }
  { let sum = 0, sB = 0, wB = 0, best = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * hist[i]; const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > best) { best = v; t = i; } } }
  let sp = 0, np = 0; for (let i = t + 1; i < 256; i++) { sp += i * hist[i]; np += hist[i]; }
  const hi = Math.max(lo + 40, np ? Math.round(sp / np) - 8 : 255);
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, (d[i] - lo) * 255 / (hi - lo))); d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(im, 0, 0);
  return { lienzo: o, ticket: o.height / o.width > 1.5 };
}

/* ---------- Código QR (Verifactu y TicketBAI) ---------- */
export interface DatosQR { tipo: 'verifactu' | 'ticketbai'; nif: string; numero: string; fecha: string; total: number | null }
/** Interpreta el texto de un QR de factura española. */
export function leeQR(txt: string): DatosQR | null {
  let u: URL; try { u = new URL(txt.trim()); } catch { return null; }
  const q = (k: string) => u.searchParams.get(k) || '';
  const imp = (s: string) => { const n = parseFloat(s.replace(',', '.')); return isNaN(n) ? null : n; };
  if (/agenciatributaria|aeat\.es/i.test(u.hostname) && /ValidarQR/i.test(u.pathname) && q('nif')) {
    const m = q('fecha').match(/^(\d{2})-(\d{2})-(\d{4})$/);
    return { tipo: 'verifactu', nif: q('nif').toUpperCase(), numero: q('numserie'), fecha: m ? `${m[3]}-${m[2]}-${m[1]}` : '', total: imp(q('importe')) };
  }
  const id = q('id');
  if (/^TBAI-/i.test(id)) { // TBAI-NIF-DDMMAA-…  ·  s = serie, nf = número, i = importe
    const [, nif, f] = id.split('-'), m = (f || '').match(/^(\d{2})(\d{2})(\d{2})$/);
    return { tipo: 'ticketbai', nif: (nif || '').toUpperCase(), numero: [q('s'), q('nf')].filter(Boolean).join('-'), fecha: m ? `20${m[3]}-${m[2]}-${m[1]}` : '', total: imp(q('i')) };
  }
  return null;
}
async function buscaQR(c: HTMLCanvasElement): Promise<DatosQR | null> {
  const w = window as any;
  if (w.BarcodeDetector) {
    try { const det = new w.BarcodeDetector({ formats: ['qr_code'] }); for (const b of await det.detect(c)) { const r = leeQR(b.rawValue); if (r) return r; } } catch {}
  }
  const jsQR = (await import('jsqr')).default;
  // Probamos la imagen entera y, si no sale, la mitad de abajo y la de arriba ampliadas (el QR suele ir al pie).
  const prueba = (sx: number, sy: number, sw: number, sh: number, max: number) => {
    const k = Math.min(max / Math.max(sw, sh), 2), t = document.createElement('canvas'); t.width = Math.round(sw * k); t.height = Math.round(sh * k);
    const x = t.getContext('2d', { willReadFrequently: true } as any)!; x.drawImage(c, sx, sy, sw, sh, 0, 0, t.width, t.height);
    const r = jsQR(x.getImageData(0, 0, t.width, t.height).data, t.width, t.height, { inversionAttempts: 'dontInvert' });
    return r ? leeQR(r.data) : null;
  };
  const W = c.width, H = c.height;
  return prueba(0, 0, W, H, 1400) || prueba(0, H / 2, W, H / 2, 1400) || prueba(0, 0, W, H / 2, 1400);
}

/* ---------- Reglas para facturas españolas ---------- */
// 1.234,56 · 1 234,56 · 1,234.56 (inglés) · 12,50 · 12.50
const IMP = /-?\d{1,3}(?:,\d{3})+\.\d{1,2}|-?\d{1,3}(?:[.\s']\d{3})*(?:,\d{1,2})|-?\d+(?:[.,]\d{1,2})|-?\d+(?=\s?(?:€|EUR))/g;
function num(s: string) {
  s = s.replace(/[\s']/g, '');
  if (/,\d{3}\.\d{1,2}$/.test(s) || (/\.\d{1,2}$/.test(s) && s.includes(','))) s = s.replace(/,/g, '');
  else if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
  return parseFloat(s);
}
const importes = (l: string) => (l.replace(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/g, ' ').match(IMP) || []).map(num).filter(n => !isNaN(n));
const pct = (l: string, clave?: RegExp) => {
  const i = clave ? l.search(clave) : -1, t = i >= 0 ? l.slice(i) : l; // el % que va detrás de la palabra clave
  const m = t.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/); return m ? num(m[1]) : null;
};
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// Meses en otros idiomas (inglés, francés, alemán, italiano, portugués, catalán, neerlandés): raíz → número de mes.
const MES_X: [RegExp, number][] = [
  [/^(ene|jan|gen|janv|j[aä]n)/, 1], [/^(feb|f[eé]v|fev|fe)/, 2], [/^(mar|m[aä]r|mrt)/, 3], [/^(abr|apr|avr|abri)/, 4], [/^(may|mai|mag|mei|maig)/, 5],
  [/^(jun|juin|giu|ju[nñ])/, 6], [/^(jul|juil|lug)/, 7], [/^(ago|aug|ao[uû]|agos)/, 8], [/^(sep|set)/, 9], [/^(oct|okt|out|ott)/, 10], [/^(nov)/, 11], [/^(dic|d[eé]c|d[eé]z|des)/, 12],
];
const mesX = (s: string) => { s = s.toLowerCase().replace(/^de\s+|\.$/g, ''); if (/^jui?n/.test(s)) return 6; if (/^jui?l/.test(s)) return 7; if (/^ma[ij]/.test(s)) return 5; for (const [re, m] of MES_X) if (re.test(s)) return m; return 0; };
const PAL_MES = '([A-Za-zÀ-ÿ]{3,10}\\.?)';
const NIF = /\b(?:ES[-\s]?)?([A-HJNP-SUVW][-\s]?\d{7}[-\s]?[0-9A-J]|\d{8}[-\s]?[A-Z]|[XYZ][-\s]?\d{7}[-\s]?[A-Z])\b/;

function fecha(ls: string[], us = false) {
  const iso = (d: number, m: number, y: number) => {
    if (y < 100) y += 2000;
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
  };
  const de = (l: string) => {
    let m = l.match(/\b(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})\b/); if (m) return iso(+m[3], +m[2], +m[1]);
    m = l.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})\b/);
    if (m) { let [d, mm] = [+m[1], +m[2]]; if ((us && d <= 12) || (mm > 12 && d <= 12)) [d, mm] = [mm, d]; return iso(d, mm, +m[3]); }
    m = l.match(new RegExp(`\\b(\\d{1,2})\\s+de\\s+(${MESES.join('|')}|setiembre)\\s+(?:de\\s+)?(\\d{4})`, 'i'));
    if (m) { const i = MESES.indexOf(m[2].toLowerCase().replace('setiembre', 'septiembre')); return iso(+m[1], i + 1, +m[3]); }
    // 15 Dec 2026 · 15. Dezember 2026 · 15 décembre 2026 · 15-dic-26
    m = l.match(new RegExp(`\\b(\\d{1,2})\\.?[\\s-]+(?:de\\s+)?${PAL_MES}[\\s,-]+(?:de\\s+)?(\\d{4}|\\d{2})\\b`, 'i'));
    if (m && mesX(m[2])) return iso(+m[1], mesX(m[2]), +m[3]);
    // Dec 15, 2026
    m = l.match(new RegExp(`\\b${PAL_MES}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i'));
    if (m && mesX(m[1])) return iso(+m[2], mesX(m[1]), +m[3]);
    return '';
  };
  for (const [i, l] of ls.entries()) if (/fecha|\bdate\b|datum|\bdata\b|\bfecha\b/i.test(l) && !/vencim|venc\.|entrega|due|f[aä]llig|[ée]ch[ée]ance|scadenza/i.test(l)) { const d = de(l) || de(ls[i + 1] || ''); if (d) return d; }
  for (const l of ls) { const d = de(l); if (d) return d; }
  return '';
}

/* País y moneda: los tickets de fuera de España llevan otra moneda, otro número fiscal u otro nombre para el IVA. */
const MONEDAS: [RegExp, string][] = [
  [/£|\bGBP\b/, 'GBP'], [/\bCHF\b/, 'CHF'], [/\bSEK\b/, 'SEK'], [/\bNOK\b/, 'NOK'], [/\bDKK\b/, 'DKK'], [/zł|\bPLN\b/, 'PLN'], [/Kč|\bCZK\b/, 'CZK'],
  [/\bHUF\b|\d\s?Ft\b/, 'HUF'], [/¥|円|\bJPY\b/, 'JPY'], [/\bMXN\b/, 'MXN'], [/\bCAD\b|C\$/, 'CAD'], [/\bAUD\b|A\$/, 'AUD'], [/\bRON\b/, 'RON'], [/₺|\bTRY\b/, 'TRY'],
  [/\bMAD\b|\d\s?DH\b/, 'MAD'], [/\bARS\b/, 'ARS'], [/\bCOP\b/, 'COP'], [/\bCLP\b/, 'CLP'], [/\bBRL\b|R\$/, 'BRL'], [/\bUSD\b|US\$|\$/, 'USD'],
];
const PAIS_MONEDA: Record<string, string> = { GBP: 'GB', CHF: 'CH', SEK: 'SE', NOK: 'NO', DKK: 'DK', PLN: 'PL', CZK: 'CZ', HUF: 'HU', JPY: 'JP', MXN: 'MX', CAD: 'CA', AUD: 'AU', RON: 'RO', TRY: 'TR', MAD: 'MA', ARS: 'AR', COP: 'CO', CLP: 'CL', BRL: 'BR', USD: 'US' };
const PAIS_FISCAL: [RegExp, string][] = [ // número de IVA europeo y palabras propias de cada país
  [/\bATU\s?\d{8}\b/, 'AT'], [/\bDE\s?\d{9}\b|USt-?Id|Steuer-?Nr|\bMwSt\b|\bUSt\.?\s|\bQuittung\b|\bRechnung\b|\bSumme\b/i, 'DE'],
  [/\bFR\s?[0-9A-Z]{2}\s?\d{9}\b|\bSIRE[NT]\b|\bTVA\b|\bTTC\b|\bmontant\b/i, 'FR'], [/\bBE\s?0?\d{9}\b/, 'BE'],
  [/\bIT\s?\d{11}\b|P\.?\s?IVA\b|partita\s*iva|scontrino|documento\s*commerciale|\btotale\b|\bimporto\b/i, 'IT'],
  [/\bPT\s?\d{9}\b|contribuinte|\bfatura\b|IVA\s*inclu[ií]do/i, 'PT'], [/\bNL\s?\d{9}B\d{2}\b|\bBTW\b|\btotaal\b/i, 'NL'],
  [/\bIE\s?\d{7}[A-Z]{1,2}\b/, 'IE'], [/\bGB\s?\d{9}\b|VAT\s*(?:reg|no\b|number)/i, 'GB'], [/CHE-?\d{3}\.\d{3}\.\d{3}/, 'CH'],
  [/sales\s*tax|\bgratuity\b|\btip\b/i, 'US'],
];
function paisYMoneda(texto: string, hayNifEs: boolean) {
  const eur = (texto.match(/€|\bEUR\b/g) || []).length;
  let moneda = 'EUR', pais = '';
  for (const [re, m] of MONEDAS) { const n = (texto.match(new RegExp(re.source, 'g' + re.flags)) || []).length; if (n > eur) { moneda = m; pais = PAIS_MONEDA[m]; break; } }
  if (!pais) for (const [re, p] of PAIS_FISCAL) if (re.test(texto)) { pais = p; break; }
  if (!pais && (hayNifEs || moneda === 'EUR')) pais = hayNifEs || /\biva\b|\bcif\b|\bnif\b|factura|ticket|tiquet/i.test(texto) ? 'ES' : '';
  // Un NIF español en un ticket extranjero suele ser el tuyo (lo pediste en la factura): manda el país del vendedor.
  return { moneda, pais };
}

const IMPUESTO = /\biva\b|i\.v\.a|\bvat\b|\btva\b|\bmwst\b|\bust\b|\bbtw\b|\bmoms\b|\bmva\b|\balv\b|\bdph\b|\bptu\b|\bfpa\b|\bgst\b|\bigic\b|\bipsi\b|sales\s*tax|\btax\b|\bimpuesto/i;
const TIPOS_IVA = [2, 2.1, 2.5, 3, 4, 5, 5.5, 6, 7, 7.7, 8, 8.1, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 25.5, 27];
/** Tabla de IVA de los tickets (tipo · base · cuota): devuelve una fila por tipo. */
function tablaIva(ls: string[]) {
  const filas = new Map<number, { base: number; cuota: number }>();
  for (const l of ls) {
    const mp = l.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/);
    let p = mp ? num(mp[1]) : null;
    const sinPct = l.replace(/\d{1,2}(?:[.,]\d{1,2})?\s*%/g, ' ');
    let a = importes(sinPct);
    if (p == null) { // sin «%»: «21,00 9,09 1,91» o «A 10 9,09 0,91»
      const t = sinPct.match(/^\D{0,6}?(\d{1,2}(?:[.,]\d{1,2})?)\s/); if (!t || !TIPOS_IVA.includes(num(t[1])) || a.length < 3) continue;
      p = num(t[1]); a = a.slice(1);
    }
    if (!p || !TIPOS_IVA.includes(p) || a.length < 2) continue;
    for (let i = 0; i < a.length; i++) for (let j = 0; j < a.length; j++) {
      if (i === j || a[i] <= 0 || a[j] <= 0 || a[j] >= a[i]) continue;
      if (Math.abs(a[i] * p / 100 - a[j]) <= Math.max(0.02, a[i] * 0.002)) { if (!filas.has(p)) filas.set(p, { base: a[i], cuota: a[j] }); i = a.length; break; }
    }
  }
  return filas;
}

const TOTAL = /\btotal\b|importe\s*total|a\s*pagar|amount\s*due|balance\s*due|grand\s*total|\bsumme\b|gesamt|zu\s*zahlen|\bbetrag\b|montant|net\s*[àa]\s*payer|\btotale\b|\bimporto\b|\btotaal\b|te\s*betalen|\bsuma\b|\btotalt?\b|\byhteens[äa]\b|\brazem\b|celkem/i;
const NO_TOTAL = /sub\s*-?\s*total|total\s*:?\s*(?:iva|base|bruto|ht\b|net|neto|sin|excl|tax|vat|tva|mwst|ust|impuesto|art|uds|unid|items|desc|ahorr|puntos)|zwischensumme|sous[-\s]total|subtotale|imponible|\bht\b|netto|nettobetrag|art[ií]culos|\bitems\b|\buds\b|unidades|ahorr|descuento|rabatt|remise|sconto|propina|\btip\b|cambio|r[üu]ckgeld|entregado|\bchange\b|puntos|tax\s*total/i;

export function extraer(texto: string): CamposFactura {
  // Erratas típicas del lector: «1,.39» → «1.39», «12, 50» → «12,50».
  const ls = texto.split('\n').map(l => l.replace(/\s+/g, ' ').replace(/(\d)[.,]+([.,])(\d)/g, '$1$2$3').replace(/(\d)([.,]) (\d{2})\b/g, '$1$2$3').trim()).filter(Boolean);
  const c: CamposFactura = { emisor: '', nif: '', numero: '', fecha: '', base: null, ivaPct: null, iva: null, irpfPct: null, irpf: null, total: null, moneda: 'EUR', pais: '', extranjero: false, qr: '' };
  const iNif = ls.findIndex(l => NIF.test(l.toUpperCase()));
  if (iNif >= 0) c.nif = ls[iNif].toUpperCase().match(NIF)![1].replace(/[-\s]/g, '');
  const pm = paisYMoneda(texto, iNif >= 0); c.moneda = pm.moneda; c.pais = pm.pais; c.extranjero = !!pm.pais && pm.pais !== 'ES';
  if (c.extranjero && c.nif) c.nif = ''; // ese NIF español no es del comercio
  const esNombre = (l: string) => /[a-záéíóúñàèìòùäöüßçâêîôû]{3}/i.test(l) && l.length < 70 && !/[€$£]|\d+[,.]\d{2}/.test(l)
    && !/(?<!\p{L})(factura|fecha|date|datum|data|página|cliente|nif|cif|tel|tlf|teléfono|phone|calle|avda|avenida|total|iva|vat|tva|mwst|ticket|tiquet|receipt|invoice|rechnung|quittung|facture|fattura|scontrino|fatura|bienvenid|welcome|willkommen|bienvenue|benvenut|gracias|thank|danke|merci|grazie|obrigad|simplificada|copia|original|caja|cajero|operador|mesa|str|rue|via|street|road|plaza|pza|paseo)(?!\p{L})|n[ºo°]\s|@|www|https?:|\.com\b|c\/|\d{5}|\d{2}[:.]\d{2}/iu.test(l);
  if (iNif >= 0 && !c.extranjero) for (let i = iNif; i >= Math.max(0, iNif - 3); i--) if (esNombre(ls[i])) { c.emisor = ls[i]; break; }
  if (!c.emisor) c.emisor = ls.slice(0, 6).find(esNombre) || '';
  for (const l of ls) {
    const m = l.match(/(?:factura|fra\.|ticket|tiquet|receipt|invoice|rechnung|beleg|bon|facture|fattura|scontrino|fatura|recibo|documento)[\s-]*(?:simplificada|simpl\.?)?\s*(?:núm(?:ero)?\.?|number|no\.?|nr\.?|n\S{0,2}|#)?\s*[:#]?\s*((?=[A-Z0-9\-\/.]*\d)[A-Z0-9][A-Z0-9\-\/.]{0,20})/i);
    if (m && /\d/.test(m[1]) && !/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(m[1])) { c.numero = m[1].replace(/[.\-\/]$/, ''); break; }
  }
  c.fecha = fecha(ls, c.pais === 'US');
  const ultimo = (re: RegExp, no?: RegExp) => {
    let v: { a: number; l: string } | null = null;
    ls.forEach((l, i) => {
      if (!re.test(l) || (no && no.test(l))) return;
      const a = importes(l.slice(Math.max(0, l.search(re))).replace(/\d{1,2}(?:[.,]\d+)?\s*%/g, '')), b = a.length ? a : importes(ls[i + 1] || '');
      if (b.length) v = { a: a.length ? b[0] : b[b.length - 1], l };
    });
    return v as { a: number; l: string } | null;
  };
  const todos = (re: RegExp, no?: RegExp) => ls.flatMap((l, i) => {
    if (!re.test(l) || (no && no.test(l))) return [];
    const a = importes(l.slice(Math.max(0, l.search(re))).replace(/\d{1,2}(?:[.,]\d+)?\s*%/g, '')), b = a.length ? a : importes(ls[i + 1] || '');
    return b.length ? [Math.abs(a.length ? b[0] : b[b.length - 1])] : [];
  });
  const b = ultimo(/base\s*imponible|subtotal|importe\s*neto|\bbase\b|\bnet\b|netto|\bht\b|imponibile/i, IMPUESTO); if (b) c.base = b.a;
  if (!b) { const b2 = ultimo(/base\s*imponible|subtotal|importe\s*neto|\bbase\b/i); if (b2) c.base = b2.a; }
  const iva = ultimo(IMPUESTO, /sin\s*iva|exento|ohne|hors\s*taxe|(?:total|summe|gesamt|importe).*(?:incl|inkl|ttc)|(?:incl|inkl)\S*\s.*\b(?:total|summe)\b|base|imponible|\bnet\b|netto/i);
  if (iva) { c.iva = Math.abs(iva.a); c.ivaPct = pct(iva.l, IMPUESTO); }
  if (!c.extranjero) { const ir = ultimo(/irpf|retenci[oó]n/i); if (ir) { c.irpf = Math.abs(ir.a); c.irpfPct = pct(ir.l, /irpf|retenci/i); } }
  // Tabla de IVA del ticket: la base y la cuota juntas son más fiables que buscar palabra por palabra.
  const tabla = tablaIva(ls), sumaTabla = tabla.size ? r2([...tabla.values()].reduce((s, f) => s + f.base + f.cuota, 0)) : null;
  // Total: entre las líneas «Total» gana la que cuadra con la tabla de IVA o con lo pagado con tarjeta; si no, la mayor.
  const totales = todos(TOTAL, NO_TOTAL);
  const pago = ultimo(/tarjeta|visa|master\s*card|maestro|amex|contactless|sin\s*contacto|\bcard\b|carte|karte|\bec\b|efectivo|\bcash\b|\bbar\b|importe|precio|\bprice\b|\bpreis\b|\bprix\b|prezzo|pre[çc]o|pagado|paid|bezahlt|pay[ée]/i, /cambio|change|entregado|r[üu]ckgeld|devoluci|propina|\btip\b|n[ºo°]|\*{3}|unit|\/\s*l\b|x\s*\d/i);
  const igual = (x: number | null | undefined) => x != null ? totales.find(t => Math.abs(t - x) < 0.02) : undefined;
  c.total = igual(sumaTabla) ?? igual(pago?.a) ?? (totales.length ? Math.max(...totales) : pago ? Math.abs(pago.a) : null);
  if (tabla.size) {
    const filas = [...tabla.entries()], base = r2(filas.reduce((s, [, f]) => s + f.base, 0)), cuota = r2(filas.reduce((s, [, f]) => s + f.cuota, 0));
    const tot = c.total ?? r2(base + cuota);
    if (Math.abs(base + cuota - tot) < 0.06 || c.base == null || c.iva == null) {
      c.base = base; c.iva = cuota; c.ivaPct = filas.sort((x, y) => y[1].base - x[1].base)[0][0]; if (c.total == null) c.total = tot;
    }
  }
  if (c.ivaPct == null) { const l = ls.find(x => IMPUESTO.test(x) && pct(x) != null); if (l) c.ivaPct = pct(l, IMPUESTO); }
  if (c.iva != null && c.iva === c.base && c.ivaPct != null) c.iva = r2(c.base! * c.ivaPct / 100);
  if (c.iva != null && c.total != null && c.iva >= c.total) { c.iva = null; } // ha cogido el total por error
  if (c.base == null && c.total != null) { // solo hay total: se calcula la base con los porcentajes
    const k = 1 + ((c.ivaPct ?? 0) - (c.irpfPct ?? 0)) / 100;
    if (c.ivaPct != null || c.iva != null) c.base = r2(c.iva != null ? c.total - c.iva + (c.irpf ?? 0) : c.total / k);
  }
  return c;
}
/** Añade lo que trae el QR (exacto) a lo leído en el texto. */
export function conQR(c: CamposFactura, q: DatosQR): CamposFactura {
  const r = { ...c, qr: q.tipo, pais: 'ES', extranjero: false, moneda: 'EUR' } as CamposFactura;
  if (q.nif) r.nif = q.nif; if (q.numero) r.numero = q.numero; if (q.fecha) r.fecha = q.fecha;
  if (q.total != null) {
    if (r.total !== q.total) { r.total = q.total; if (r.iva != null && r.base != null && Math.abs(r.base + r.iva - q.total) > 0.06) { r.base = r.ivaPct != null ? r2(q.total / (1 + r.ivaPct / 100)) : null; r.iva = r.base != null ? r2(q.total - r.base) : null; } }
  }
  return r;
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

/** Saca el texto de un PDF o una foto (PDF.js si el PDF tiene texto; si no, Tesseract). imagen = la página o foto, para buscar el QR. */
export async function leerTexto(f: File, progreso?: (p: number, t: string) => void) {
  const t0 = performance.now(); avisa = progreso || null;
  let texto = '', metodo: 'pdf' | 'ocr' = 'pdf', lienzo: HTMLCanvasElement | null = null, imagen: (() => Promise<HTMLCanvasElement>) | null = null, ticket = false;
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    const { doc, txt } = await textoPdf(await f.arrayBuffer());
    let pag: Promise<HTMLCanvasElement> | null = null; imagen = () => (pag ??= lienzoPdf(doc));
    // PDF escaneado (también las fotos, que la app guarda como PDF): se prepara igual que una foto.
    if (txt.replace(/\s/g, '').length > 40) texto = txt; else { const pr = preparaFoto(await imagen()); lienzo = pr.lienzo; ticket = pr.ticket; }
  } else {
    const foto = await lienzoFoto(f); imagen = async () => foto;
    const pr = preparaFoto(foto); lienzo = pr.lienzo; ticket = pr.ticket;
  }
  if (lienzo) {
    metodo = 'ocr'; progreso?.(0, 'Preparando el lector…');
    const w = await getOcr();
    // Tickets: una columna de líneas de distinto tamaño (modo 4). Facturas: página normal (modo 3).
    try { await w.setParameters({ tessedit_pageseg_mode: ticket ? '4' : '3', preserve_interword_spaces: '1' }); } catch {}
    texto = (await w.recognize(lienzo)).data.text;
  }
  return { metodo, texto, ms: performance.now() - t0, imagen };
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

/* ---------- Total y fecha por votos (lo más importante de un ticket) ---------- */
const r2v = (n: number) => Math.round(n * 100) / 100;
/** Cada pista vota un total: la línea «Total» (3), lo que pone el campo leído (2), base + IVA (1), lo pagado con tarjeta o en efectivo (1). */
export function votaTotal(lecturas: [string, CamposFactura][]) {
  const votos = new Map<number, number>(), suma = (v: number, p: number) => { if (v > 0 && v < 1e5) { v = r2v(v); votos.set(v, (votos.get(v) || 0) + p); } };
  const nums = (l: string) => (l.replace(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/g, ' ').match(/\d{1,3}(?:[.\s]\d{3})*[.,]\d{2}(?!\d)/g) || []).map(x => { x = x.replace(/\s/g, ''); return parseFloat(x.slice(0, -3).replace(/[.,]/g, '') + '.' + x.slice(-2)); });
  const TOT = /\b(total|totale|summe|gesamt|importe|a\s*pagar|to\s*pay|amount|betrag|montant|zu\s*zahlen|endbetrag)\b/i;
  const NO = /sub\s*-?total|zwischen|base|netto|\bnet\b|mwst|\biva\b|\btax\b|\bvat\b|steuer|descuento|rabatt|ahorr|puntos|art[ií]culos|uds/i;
  const PAG = /tarjeta|visa|master\s*card|maestro|karte|kartenzahlung|kontaktlos|contactless|sin\s*contacto|efectivo|\bbar\b|\bcash\b|pagado|bezahlt|paid|\beur\b|€/i, NO_PAG = /cambio|r[üu]ckgeld|change|propina|\btip\b|devoluci/i;
  for (const [texto, c] of lecturas) {
    const ls = texto.split('\n').map(l => l.trim()).filter(Boolean);
    ls.forEach((l, i) => {
      if (TOT.test(l) && !NO.test(l)) { const a = nums(l), b = a.length ? a : nums(ls[i + 1] || ''); if (b.length) suma(b[b.length - 1], 3); }
      else if (PAG.test(l) && !NO_PAG.test(l) && !NO.test(l)) nums(l).forEach(v => suma(v, 1));
    });
    if (c.total != null) suma(c.total, 2);
    if (c.base != null && c.iva != null) suma(c.base + c.iva, 1);
  }
  return [...votos].map(([v, p]) => ({ v, p })).sort((a, b) => b.p - a.p || b.v - a.v);
}
/** Fecha por votos: solo fechas de los dos últimos años y no futuras. Entiende 16.12.2026, 16/12/26, 2026-12-16 y 20261216T170747. */
export function votaFecha(lecturas: [string, CamposFactura][]) {
  const hoy = new Date(), max = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate(), 23, 59), min = new Date(hoy.getFullYear() - 2, hoy.getMonth(), hoy.getDate());
  const votos = new Map<string, number>();
  const pon = (d: number, m: number, y: number, p: number) => {
    if (y < 100) y += 2000; const f = new Date(y, m - 1, d); if (f.getMonth() !== m - 1 || f < min || f > max) return;
    const k = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; votos.set(k, (votos.get(k) || 0) + p);
  };
  for (const [texto, c] of lecturas) {
    for (const l of texto.split('\n')) {
      const p = /fecha|datum|date|data/i.test(l) ? 3 : 1; let m: RegExpExecArray | null;
      const r1 = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/g; while ((m = r1.exec(l))) pon(+m[1], +m[2], +m[3], p);
      const r2 = /\b(20\d{2})[\-\/.\s]?(\d{2})[\-\/.]?(\d{2})(?:T?\d{4,6}|\b)/g; while ((m = r2.exec(l))) pon(+m[3], +m[2], +m[1], p);
      const r3 = /(?<![:\d]\s?)\b(\d{1,2})[.\/]\s?(\d{2})(?=[\s.\/\-]+\d{2,4}\b|\s|$)/g; // «16.12 7026»: el año mal leído, se supone el actual
      while ((m = r3.exec(l))) { const mm = +m[2]; pon(+m[1], mm, hoy.getFullYear() - (mm > hoy.getMonth() + 1 ? 1 : 0), .5); }
    }
    if (c.fecha) { const [y, mm, d] = c.fecha.split('-'); pon(+d, +mm, +y, 2); }
  }
  return [...votos].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}
/** Segunda lectura de una foto en blanco y negro puro, ampliada: ayuda con tickets arrugados o desvaídos. */
async function segundaLectura(img: HTMLCanvasElement) {
  const { limpia } = await import('./escaner');
  const k = Math.max(1, Math.min(2.5, 1600 / img.width, Math.sqrt(12e6 / (img.width * img.height))));
  const g = document.createElement('canvas'); g.width = Math.round(img.width * k); g.height = Math.round(img.height * k);
  const x = g.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, g.width, g.height);
  const w = await getOcr(); return (await w.recognize(limpia(g, 'bn'))).data.text as string;
}

/** Lee una factura o ticket (PDF o foto). Si lleva QR de Verifactu o TicketBAI, sus datos mandan (son exactos).
 *  En fotos, el total y la fecha se deciden por votos entre dos lecturas con filtros distintos. */
export async function leerFactura(f: File, progreso?: (p: number, t: string) => void): Promise<Lectura> {
  const r = await leerTexto(f, progreso);
  let campos = extraer(r.texto), metodo: Lectura['metodo'] = r.metodo, otrosTotales: number[] = [];
  let q: DatosQR | null = null;
  try { q = r.imagen ? await buscaQR(await r.imagen()) : null; } catch {}
  if (q) { campos = conQR(campos, q); metodo = 'qr'; }
  else if (r.metodo === 'ocr' && r.imagen) {
    try {
      progreso?.(0, 'Comprobando el total…');
      const t2 = await segundaLectura(await r.imagen()), c2 = extraer(t2), lecs: [string, CamposFactura][] = [[r.texto, campos], [t2, c2]];
      const votos = votaTotal(lecs);
      if (votos.length) {
        const t = votos[0].v;
        if (campos.total !== t && c2.total === t) campos = { ...c2, emisor: campos.emisor || c2.emisor, nif: campos.nif || c2.nif, numero: campos.numero || c2.numero };
        campos.total = t;
        // La base y el IVA solo se quedan si cuadran con el total: mejor vacío que un dato malo.
        if (campos.base != null && Math.abs(campos.base + (campos.iva ?? 0) - (campos.irpf ?? 0) - t) > 0.06) { campos.base = null; campos.iva = null; }
        otrosTotales = votos.slice(1, 4).map(x => x.v);
      }
      const fe = votaFecha(lecs); if (fe) campos.fecha = fe;
    } catch {}
  }
  return { metodo, texto: r.texto, ms: r.ms, campos, cuadra: cuadra(campos), otrosTotales };
}
