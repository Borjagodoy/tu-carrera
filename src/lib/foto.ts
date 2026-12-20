// Subir documentos haciendo fotos con la cámara del móvil.
// Cada zona de subida (label.drop) lleva detrás una fila .cam con «Hacer foto».
// Las fotos se reducen y se juntan en un PDF (una página por foto), que se pone en el
// input de la zona y dispara 'change', así el resto de la app lo trata como un PDF subido.
// En las zonas con data-escanear (tickets de gasto) cada foto pasa antes por el escáner: recorte, escaneado y,
// en la primera página, lectura de los datos. Lo revisado queda en input._lectura para no volver a leer el ticket.

const MAX = 2000, CALIDAD = 0.82;
const IC = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>';
const fotos = new WeakMap<HTMLElement, Blob[]>();
let propio = false, miNif = () => '';

function aJpg(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, mal) => c.toBlob(b => b ? ok(b) : mal(new Error('foto')), 'image/jpeg', CALIDAD));
}
async function reduce(f: File): Promise<Blob> {
  let img: ImageBitmap | HTMLImageElement;
  try { img = await createImageBitmap(f, { imageOrientation: 'from-image' } as any); }
  catch { img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = URL.createObjectURL(f); }); }
  const w = img.width, h = img.height, k = Math.min(1, MAX / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, mal) => c.toBlob(b => b ? ok(b) : mal(new Error('foto')), 'image/jpeg', CALIDAD));
}

/** Junta fotos (JPEG) en un PDF, una página por foto, de ancho A4. */
export async function fotosAPdf(jpgs: Blob[], nombre: string): Promise<File> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (const b of jpgs) {
    const im = await doc.embedJpg(await b.arrayBuffer()), w = 595, h = w * im.height / im.width;
    doc.addPage([w, h]).drawImage(im, { x: 0, y: 0, width: w, height: h });
  }
  return new File([await doc.save()], nombre, { type: 'application/pdf' });
}

function pon(inp: HTMLInputElement, f: File | null) {
  const t = new DataTransfer(); if (f) t.items.add(f);
  inp.files = t.files; propio = true;
  try { inp.dispatchEvent(new Event('change', { bubbles: true })); } finally { propio = false; }
}

function pinta(cam: HTMLElement) {
  const drop = cam.previousElementSibling as HTMLElement, n = fotos.get(drop)?.length || 0;
  const est = cam.querySelector('.camE') as HTMLElement, b = cam.querySelector('.camB') as HTMLElement;
  b.innerHTML = IC + (n ? 'Añadir otra página' : 'Hacer foto');
  est.textContent = n ? `✓ ${n} ${n === 1 ? 'página' : 'páginas'}. Si tiene más, haz otra foto.` : '';
  (cam.querySelector('.camQ') as HTMLElement).hidden = !n;
}

function dropDe(cam: HTMLElement) { return cam.previousElementSibling as HTMLElement; }
function inputDe(drop: HTMLElement) { return drop.querySelector('input[type=file]') as HTMLInputElement; }
function nombre(drop: HTMLElement, n: number) {
  const d = new Date(), f = `${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`;
  return `Foto ${f}${n > 1 ? ` (${n} páginas)` : ''}.pdf`;
}

async function anade(cam: HTMLElement, f: File) {
  const drop = dropDe(cam), inp = inputDe(drop), est = cam.querySelector('.camE') as HTMLElement;
  // Si el formulario se vació o se eligió otro archivo, se empieza de cero.
  let lista = fotos.get(drop) || [];
  if (!inp.files?.length) lista = [];
  let hoja: Blob;
  if (drop.hasAttribute('data-escanear')) {
    const { escanear } = await import('./escaner');
    const primera = !lista.length;
    const r = await escanear(f, { leer: primera, miNif: miNif() }); if (!r) { pinta(cam); return; } // cancelado: todo queda como estaba
    est.textContent = 'Preparando la foto…'; hoja = await aJpg(r.lienzo);
    if (primera) (inp as any)._lectura = r.datos ? { campos: r.datos, texto: r.texto } : null;
  } else { est.textContent = 'Preparando la foto…'; hoja = await reduce(f).catch(() => null as any); }
  try {
    if (!hoja) throw new Error('foto');
    lista = [...lista, hoja]; fotos.set(drop, lista);
    pon(inp, await fotosAPdf(lista, nombre(drop, lista.length)));
  } catch { est.textContent = 'No se ha podido usar la foto. Prueba otra vez.'; return; }
  pinta(cam);
}

/** Pone en marcha las filas «Hacer foto» de toda la página (también las que se añadan después). */
export function iniciaFotos(op: { miNif?: () => string } = {}) {
  if (op.miNif) miNif = op.miNif;
  const tomar = document.createElement('input');
  tomar.type = 'file'; tomar.accept = 'image/*'; tomar.setAttribute('capture', 'environment'); tomar.className = 'sr'; tomar.tabIndex = -1;
  document.body.append(tomar);
  let destino: HTMLElement | null = null;
  tomar.addEventListener('change', () => { const f = tomar.files?.[0]; if (f && destino?.isConnected) anade(destino, f); tomar.value = ''; });

  document.addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest?.('.cam button') as HTMLElement | null; if (!t) return;
    const cam = t.closest('.cam') as HTMLElement;
    if (t.classList.contains('camB')) { destino = cam; tomar.click(); }
    else if (t.classList.contains('camQ')) { fotos.delete(dropDe(cam)); (inputDe(dropDe(cam)) as any)._lectura = null; pon(inputDe(dropDe(cam)), null); pinta(cam); }
  });

  // Elegir un archivo normal en la zona borra las fotos de esa zona.
  // Una imagen elegida a mano también se convierte a PDF (así el contrato siempre es un PDF).
  document.addEventListener('change', e => {
    const inp = e.target as HTMLInputElement; if (propio || inp === tomar) return;
    const drop = inp.closest?.('label.drop') as HTMLElement | null; if (!drop) return;
    const cam = drop.nextElementSibling as HTMLElement | null; if (!cam?.classList.contains('cam')) return;
    fotos.delete(drop); pinta(cam); (inp as any)._lectura = null;
    const f = inp.files?.[0];
    if (f && f.type.startsWith('image/')) { e.stopImmediatePropagation(); inp.value = ''; anade(cam, f); }
  }, true);

  document.addEventListener('reset', e => {
    (e.target as HTMLElement).querySelectorAll?.<HTMLElement>('.cam').forEach(cam => { fotos.delete(dropDe(cam)); pinta(cam); });
  }, true);
}

