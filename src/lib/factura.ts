/** Genera la factura en PDF de un contrato (en el navegador, sin servidor). */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const eur = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n || 0).replace(/ /g, ' ');
const fecha = (f: string) => { const d = new Date(f + 'T12:00:00'); return isNaN(+d) ? f : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }); };
// Las fuentes estándar de PDF solo admiten WinAnsi: quitamos caracteres fuera de ese juego.
/** Colores que ofrecemos para la factura. El primero es el de siempre. */
export const COLORES_FACTURA = [
  { v: '#6D1A36', n: 'Granate' }, { v: '#1F2328', n: 'Tinta' }, { v: '#1E3A5F', n: 'Azul noche' },
  { v: '#2F5D50', n: 'Verde bosque' }, { v: '#4B2E83', n: 'Violeta' }, { v: '#A4442B', n: 'Terracota' },
];
const hex = (h: string) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim()); const n = parseInt(m ? m[1] : '6D1A36', 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
/** Si el color es muy claro, el texto va en tinta para que se lea. */
export const colorClaro = (h: string) => { const [r, g, b] = hex(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6; };
const limpio = (s: string) => String(s || '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E -ÿ€]/g, '');

/** Concepto que se propone para la factura a partir del contrato. Se puede cambiar al crearla. */
export const conceptoFactura = (c: any) => `Actuación artística: ${c.titulo}${c.repertorio ? ` (${c.repertorio})` : ''}${c.fechaConcierto ? (c.fechaFin && c.fechaFin > c.fechaConcierto ? `, del ${fecha(c.fechaConcierto)} al ${fecha(c.fechaFin)}` : `, ${fecha(c.fechaConcierto)}`) : ''}${c.ciudad ? `, ${c.ciudad}` : ''}.`;

export async function crearFactura(c: any, emisor: any, num: string, nota = ''): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Factura ${num}`); doc.setAuthor(emisor.fNombre || '');
  const page = doc.addPage([595.28, 841.89]);
  const f = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold), fs = await doc.embedFont(StandardFonts.TimesRomanBold);
  const [cr, cg, cb] = hex(emisor.fColor), mez = (x: number) => x + (1 - x) * 0.88;
  const barra = rgb(cr, cg, cb), tinte = rgb(mez(cr), mez(cg), mez(cb));
  const wine = colorClaro(emisor.fColor) ? rgb(0.11, 0.07, 0.09) : barra, ink = rgb(0.11, 0.07, 0.09), soft = rgb(0.43, 0.35, 0.38), line = rgb(0.92, 0.87, 0.89);
  const W = 595.28, M = 56;
  const t = (s: string, x: number, y: number, o: any = {}) => page.drawText(limpio(s), { x, y, size: o.size || 10, font: o.font || f, color: o.color || ink });
  const tr = (s: string, x: number, y: number, o: any = {}) => { const fo = o.font || f, sz = o.size || 10; t(s, x - fo.widthOfTextAtSize(limpio(s), sz), y, o); };
  const wrap = (s: string, x: number, y: number, w: number, o: any = {}) => { const fo = o.font || f, sz = o.size || 10; let ln = '', yy = y; limpio(s).split(/\s+/).forEach(word => { const test = ln ? ln + ' ' + word : word; if (fo.widthOfTextAtSize(test, sz) > w) { t(ln, x, yy, o); yy -= sz * 1.4; ln = word; } else ln = test; }); if (ln) t(ln, x, yy, o); return yy; };

  page.drawRectangle({ x: 0, y: 841.89 - 8, width: W, height: 8, color: barra });
  let logo: any = null;
  if (String(emisor.fLogo || '').startsWith('data:image/')) { try { logo = /^data:image\/png/.test(emisor.fLogo) ? await doc.embedPng(emisor.fLogo) : await doc.embedJpg(emisor.fLogo); } catch { logo = null; } }
  if (logo) {
    const k = Math.min(170 / logo.width, 56 / logo.height), lw = logo.width * k, lh = logo.height * k;
    page.drawImage(logo, { x: M, y: 806 - lh, width: lw, height: lh });
    tr('FACTURA', W - M, 782, { font: fs, size: 24, color: wine });
    tr(`Nº ${num}`, W - M, 764, { font: fb, size: 12 });
    tr(`Fecha: ${fecha(c.fecha)}`, W - M, 750, { color: soft });
  } else {
    t('FACTURA', M, 770, { font: fs, size: 30, color: wine });
    tr(`Nº ${num}`, W - M, 778, { font: fb, size: 13 });
    tr(`Fecha: ${fecha(c.fecha)}`, W - M, 762, { color: soft });
  }

  t('DE', M, 715, { font: fb, size: 8, color: soft });
  let y = 700; [emisor.fNombre, emisor.fNif && `NIF ${emisor.fNif}`, ...String(emisor.fDir || '').split('\n'), emisor.fEmail].filter(Boolean).forEach((l: string, i: number) => { t(l, M, y, i === 0 ? { font: fb, size: 11 } : {}); y -= 14; });
  t('PARA', 320, 715, { font: fb, size: 8, color: soft });
  y = 700; [c.cliente, c.clienteNif && `NIF/CIF ${c.clienteNif}`, ...String(c.clienteDir || '').split('\n')].filter(Boolean).forEach((l: string, i: number) => { t(l, 320, y, i === 0 ? { font: fb, size: 11 } : {}); y -= 14; });

  let ty = 590;
  page.drawRectangle({ x: M, y: ty - 6, width: W - 2 * M, height: 24, color: tinte });
  t('Concepto', M + 10, ty + 2, { font: fb, size: 9, color: wine }); tr('Importe', W - M - 10, ty + 2, { font: fb, size: 9, color: wine });
  ty -= 30;
  const concepto = String(c.facConcepto || '').trim() || conceptoFactura(c);
  const yEnd = wrap(concepto, M + 10, ty, 340, { size: 10.5 });
  const base = +c.importe || 0, iva = base * (+c.ivaPct || 0) / 100, ret = base * (+c.retencionPct || 0) / 100, total = base + iva - ret;
  tr(eur(base), W - M - 10, ty, { size: 10.5 });
  ty = Math.min(yEnd, ty) - 24;
  page.drawLine({ start: { x: M, y: ty }, end: { x: W - M, y: ty }, thickness: 1, color: line });
  ty -= 22;
  const fila = (l: string, v: string, o: any = {}) => { t(l, 330, ty, { color: o.color || soft, font: o.font, size: o.size }); tr(v, W - M - 10, ty, o); ty -= 20; };
  fila('Base imponible', eur(base));
  fila(`IVA (${+c.ivaPct || 0} %)`, eur(iva));
  if (+c.retencionPct) fila(`Retención IRPF (${+c.retencionPct} %)`, '- ' + eur(ret));
  page.drawLine({ start: { x: 330, y: ty + 8 }, end: { x: W - M, y: ty + 8 }, thickness: 1, color: line });
  ty -= 6;
  t('TOTAL A PAGAR', 330, ty, { font: fb, size: 11, color: wine }); tr(eur(total), W - M - 10, ty - 2, { font: fs, size: 20, color: wine });

  let py = 200;
  if (emisor.fIban) { t('FORMA DE PAGO', M, py, { font: fb, size: 8, color: soft }); py -= 15; t(`Transferencia bancaria · IBAN ${emisor.fIban}`, M, py, { size: 10.5 }); py -= 26; }
  if (nota) { t('NOTAS', M, py, { font: fb, size: 8, color: soft }); py -= 15; wrap(nota, M, py, W - 2 * M, { size: 9.5, color: soft }); }
  page.drawLine({ start: { x: M, y: 60 }, end: { x: W - M, y: 60 }, thickness: 0.5, color: line });
  t(`${emisor.fNombre || ''}${emisor.fNif ? ' · NIF ' + emisor.fNif : ''}`, M, 44, { size: 8, color: soft });
  return doc.save();
}

/** Siguiente número de factura del año: AAAA-001, AAAA-002… */
export function siguienteNumero(contratos: any[], anio: string) {
  const n = contratos.map(c => String(c.facNum || '')).filter(x => x.startsWith(anio + '-')).map(x => +x.split('-')[1] || 0);
  return `${anio}-${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, '0')}`;
}
