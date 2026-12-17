// Escáner de tickets y facturas, al estilo de las apps de escanear documentos.
// Abre una pantalla completa con la foto: busca el papel, deja ajustar las 4 esquinas (con lupa),
// lo endereza y lo deja como un escaneado (sin sombras ni arrugas, fondo blanco).
// Todo en el navegador: la foto no sale del dispositivo.

type P = [number, number];
type Modo = 'orig' | 'scan' | 'gris' | 'bn';
const ESTILOS: [Modo, string][] = [['scan', 'Escaneado'], ['orig', 'Original'], ['gris', 'Grises'], ['bn', 'Blanco y negro']];
const MAXF = 2000;

/* ---------- Matemática: homografía ---------- */
function homografia(de: P[], a: P[]) { // matriz que lleva los 4 puntos «de» a los 4 puntos «a»
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = de[i], [u, v] = a[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let c = 0; c < 8; c++) {
    let m = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
    [A[c], A[m]] = [A[m], A[c]]; [b[c], b[m]] = [b[m], b[c]];
    for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const h = b.map((v, i) => v / A[i][i]); h.push(1); return h;
}
const lienzo = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const ctx = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true } as any)!;

/** Muestrea src dentro del cuadrilátero q y lo deja en un rectángulo W×H. */
function enderezar(src: HTMLCanvasElement, q: P[], W: number, H: number) {
  const sw = src.width, sh = src.height, sd = ctx(src).getImageData(0, 0, sw, sh).data;
  const out = lienzo(W, H), oc = ctx(out), od = oc.createImageData(W, H), o = od.data;
  const h = homografia([[0, 0], [W, 0], [W, H], [0, H]], q);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = h[6] * x + h[7] * y + 1, sx = (h[0] * x + h[1] * y + h[2]) / d, sy = (h[3] * x + h[4] * y + h[5]) / d;
    const x0 = Math.max(0, Math.min(sw - 2, sx | 0)), y0 = Math.max(0, Math.min(sh - 2, sy | 0));
    const fx = Math.min(1, Math.max(0, sx - x0)), fy = Math.min(1, Math.max(0, sy - y0)), i = (y0 * sw + x0) * 4, j = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) {
      const a = sd[i + c] * (1 - fx) + sd[i + 4 + c] * fx, bb = sd[i + sw * 4 + c] * (1 - fx) + sd[i + sw * 4 + 4 + c] * fx;
      o[j + c] = a * (1 - fy) + bb * fy;
    }
    o[j + 3] = 255;
  }
  oc.putImageData(od, 0, 0); return out;
}
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* ---------- Buscar el papel: la zona clara y sin color más grande ---------- */
export function detectar(c: HTMLCanvasElement): P[] {
  const k = Math.min(1, 360 / Math.max(c.width, c.height)), w = Math.round(c.width * k), h = Math.round(c.height * k);
  const t = lienzo(w, h), tc = ctx(t); tc.drawImage(c, 0, 0, w, h);
  const d = tc.getImageData(0, 0, w, h).data; let g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const r = d[i * 4], gg = d[i * 4 + 1], bb = d[i * 4 + 2]; g[i] = Math.max(0, .299 * r + .587 * gg + .114 * bb - 1.2 * (Math.max(r, gg, bb) - Math.min(r, gg, bb))); }
  for (let p = 0; p < 2; p++) { // difumina para que las letras no corten el papel
    const n = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, m = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += g[yy * w + xx]; m++; } } n[y * w + x] = s / m; }
    g = n;
  }
  const hist = new Array(256).fill(0); g.forEach(v => hist[v | 0]++);
  let sum = 0; hist.forEach((v, i) => sum += i * v); let sB = 0, wB = 0, best = 0, th = 128;
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = w * h - wB; if (!wF) break; sB += i * hist[i]; const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > best) { best = v; th = i; } }
  const lab = new Int32Array(w * h); let mejor: number[] | null = null, id = 0;
  for (let s = 0; s < w * h; s++) {
    if (lab[s] || g[s] <= th) continue; id++; const pila = [s], pts: number[] = []; lab[s] = id;
    while (pila.length) {
      const p = pila.pop()!; pts.push(p); const x = p % w, y = (p / w) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && !lab[q] && g[q] > th) { lab[q] = id; pila.push(q); }
    }
    if (!mejor || pts.length > mejor.length) mejor = pts;
  }
  const m = .06;
  if (!mejor || mejor.length < w * h * .08 || mejor.length > w * h * .96) return [[c.width * m, c.height * m], [c.width * (1 - m), c.height * m], [c.width * (1 - m), c.height * (1 - m)], [c.width * m, c.height * (1 - m)]];
  let tl: P = [0, 0], tr: P = [0, 0], br: P = [0, 0], bl: P = [0, 0], a = 1e9, b = -1e9, e = -1e9, f = 1e9;
  for (const p of mejor) { const x = p % w, y = (p / w) | 0; if (x + y < a) { a = x + y; tl = [x, y]; } if (x + y > b) { b = x + y; br = [x, y]; } if (x - y > e) { e = x - y; tr = [x, y]; } if (x - y < f) { f = x - y; bl = [x, y]; } }
  const cx = (tl[0] + tr[0] + br[0] + bl[0]) / 4, cy = (tl[1] + tr[1] + br[1] + bl[1]) / 4, ex = 1.012; // un poco de margen para no comerse el borde
  return [tl, tr, br, bl].map(([x, y]) => [Math.max(0, Math.min(c.width, (cx + (x - cx) * ex + .5) / k)), Math.max(0, Math.min(c.height, (cy + (y - cy) * ex + .5) / k))] as P);
}

/* ---------- Filtros de escaneo ---------- */
/** Luz del papel en cada zona: quita las letras con un máximo local y difumina. */
function fondo(c: HTMLCanvasElement) {
  const w = c.width, h = c.height, sw = Math.max(8, Math.round(w / 32)), sh = Math.max(8, Math.round(h / 32));
  const s = lienzo(sw, sh), sc = ctx(s); sc.imageSmoothingQuality = 'high'; sc.drawImage(c, 0, 0, sw, sh);
  const sd = sc.getImageData(0, 0, sw, sh), a = sd.data, b = new Uint8ClampedArray(a);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) for (let ch = 0; ch < 3; ch++) {
    let m = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = Math.min(sw - 1, Math.max(0, x + dx)), yy = Math.min(sh - 1, Math.max(0, y + dy)); m = Math.max(m, a[(yy * sw + xx) * 4 + ch]); }
    b[(y * sw + x) * 4 + ch] = m;
  }
  sd.data.set(b); sc.putImageData(sd, 0, 0);
  const f = lienzo(w, h), fc = ctx(f); fc.imageSmoothingQuality = 'high'; fc.drawImage(s, 0, 0, w, h);
  return fc.getImageData(0, 0, w, h).data;
}
/** Aplica un estilo: «scan» quita sombras y arrugas y deja el fondo blanco; «bn» es blanco y negro puro. */
export function limpia(src: HTMLCanvasElement, modo: Modo) {
  const w = src.width, h = src.height, c = lienzo(w, h), cx = ctx(c); cx.drawImage(src, 0, 0);
  if (modo === 'orig') return c;
  const id = cx.getImageData(0, 0, w, h), d = id.data, bg = fondo(src);
  const cu = (x: number) => Math.min(1, Math.max(0, (x - .3) / .52)); // lo que se parece al papel pasa a blanco (también la tinta del reverso)
  for (let i = 0; i < d.length; i += 4) {
    const r = Math.min(1, d[i] / (bg[i] + 1)), g = Math.min(1, d[i + 1] / (bg[i + 1] + 1)), b = Math.min(1, d[i + 2] / (bg[i + 2] + 1));
    if (modo === 'scan') { d[i] = 255 * cu(r) ** 1.4; d[i + 1] = 255 * cu(g) ** 1.4; d[i + 2] = 255 * cu(b) ** 1.4; }
    else { const l = .299 * r + .587 * g + .114 * b, v = modo === 'bn' ? (l < .72 ? 0 : 255) : 255 * cu(l) ** 1.3; d[i] = d[i + 1] = d[i + 2] = v; }
  }
  cx.putImageData(id, 0, 0); return c;
}
function rotar(c: HTMLCanvasElement, n: number) {
  if (!n) return c;
  const o = lienzo(n % 2 ? c.height : c.width, n % 2 ? c.width : c.height), x = ctx(o);
  x.translate(o.width / 2, o.height / 2); x.rotate(n * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2); return o;
}
function copia(dst: HTMLCanvasElement, src: HTMLCanvasElement, maxW = 0) {
  const k = maxW ? Math.min(1, maxW / src.width) : 1; dst.width = Math.round(src.width * k); dst.height = Math.round(src.height * k);
  dst.getContext('2d')!.drawImage(src, 0, 0, dst.width, dst.height);
}
async function cargaFoto(f: File) {
  let img: ImageBitmap | HTMLImageElement;
  try { img = await createImageBitmap(f, { imageOrientation: 'from-image' } as any); }
  catch { img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = URL.createObjectURL(f); }); }
  const k = Math.min(1, MAXF / Math.max(img.width, img.height)), c = lienzo(img.width * k, img.height * k);
  const x = ctx(c); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); return c;
}

/* ---------- Pantalla ---------- */
const CSS = `
dialog.esc{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#fff;color:var(--ink,#1F2328);font:16px/1.5 Onest,system-ui,sans-serif}
dialog.esc::backdrop{background:#000}
.esc .eW{display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;height:100%;max-width:980px;margin:0 auto}
dialog.esc .eW>header{position:static;display:flex;align-items:center;gap:8px;margin:0;padding:10px 12px 0;border:0;background:none;max-width:none;box-shadow:none}
.esc header h2{flex:1;margin:0;font-size:20px}
dialog.esc .eW .eX{width:44px;height:44px;min-height:0;padding:0;border:0;box-shadow:none;border-radius:50%;background:none;font-size:26px;line-height:1;color:inherit;cursor:pointer}
.esc .eL{margin:2px 16px 10px;color:var(--soft,#5B6168);font-size:15px}
.esc .eZ{position:relative;margin:0 12px;background:#2a2a2a;border-radius:14px;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;display:grid;place-items:center;min-height:0}
.esc .eZ.claro{background:var(--surf,#F3F4F1)}
.esc .eZ canvas{display:block;max-width:100%;max-height:100%}
.esc .eZ svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.esc .eH{position:absolute;width:48px;height:48px;margin:-24px 0 0 -24px;border:0;border-radius:50%;background:transparent;padding:0;touch-action:none;cursor:grab}
.esc .eH::after{content:"";position:absolute;inset:12px;border-radius:50%;background:#FFE45C;border:2.5px solid #111}
.esc .eH.mal::after{background:#ff6b5c}
.esc .eH:focus-visible{outline:3px solid #FFE45C;outline-offset:2px}
.esc .eLupa{position:absolute;top:10px;left:10px;width:116px;height:116px;border-radius:50%;border:3px solid #FFE45C;background:#000;pointer-events:none}
.esc .eP{padding:12px;display:grid;gap:10px}
.esc .eF{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.esc .eF.fin{justify-content:space-between}
.esc .eF.fin>*{flex:1 1 0}
.esc .eB{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 18px;border-radius:999px;border:1px solid #D9DBD5;background:#fff;color:var(--ink,#1F2328);font:inherit;font-weight:600;cursor:pointer}
.esc .eB.p{background:var(--ink,#1F2328);border-color:var(--ink,#1F2328);color:#fff}
.esc .eB:disabled{opacity:.4}
.esc .eB:focus-visible,.esc .eC:focus-visible{outline:3px solid #FFE45C;outline-offset:2px}
.esc .eChips{display:flex;gap:8px;overflow-x:auto;padding-bottom:2px}
.esc .eC{flex:none;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid #D9DBD5;background:#fff;color:inherit;font:inherit;font-size:15px;cursor:pointer}
.esc .eC[aria-pressed=true]{background:#FFE45C;border-color:#111;font-weight:600}
.esc .eAv{background:#FFF4B0;border-radius:10px;padding:8px 12px;font-size:14px}
.esc [hidden]{display:none!important}
`;
let estilo: HTMLStyleElement | null = null;

/**
 * Abre el escáner con una foto. Devuelve la hoja escaneada (lienzo) o null si la persona cancela.
 * «Original» devuelve la foto recortada y enderezada, sin filtro.
 */
export function escanear(f: File): Promise<HTMLCanvasElement | null> {
  if (!estilo) { estilo = document.createElement('style'); estilo.textContent = CSS; document.head.append(estilo); }
  const dlg = document.createElement('dialog'); dlg.className = 'esc'; dlg.setAttribute('aria-label', 'Escanear el ticket');
  dlg.innerHTML = `<div class="eW">
    <header><h2>Ajusta las esquinas</h2><button type="button" class="eX" aria-label="Cancelar">×</button></header>
    <p class="eL">Arrastra los puntos amarillos a las esquinas del ticket.</p>
    <div class="eZ"><canvas class="eV"></canvas><svg aria-hidden="true"><path fill="rgba(0,0,0,.5)" fill-rule="evenodd"/><polygon fill="none" stroke="#FFE45C" stroke-width="2.5"/></svg><canvas class="eLupa" width="116" height="116" hidden></canvas></div>
    <div class="eP">
      <div class="eAv" hidden>Las esquinas se cruzan. Mueve los puntos para que formen el contorno del papel.</div>
      <div class="eF e1"><button type="button" class="eB eAuto">Detectar otra vez</button><button type="button" class="eB eTodo">Toda la foto</button></div>
      <div class="eChips e2" hidden></div>
      <div class="eF e2" hidden><button type="button" class="eB eGiro">Girar</button></div>
      <div class="eF fin"><button type="button" class="eB eAtras">Cancelar</button><button type="button" class="eB p eSig">Recortar</button></div>
    </div></div>`;
  document.body.append(dlg);
  const $ = <T extends Element = HTMLElement>(s: string) => dlg.querySelector(s) as unknown as T;
  const zona = $('.eZ'), vista = $<HTMLCanvasElement>('.eV'), lupa = $<HTMLCanvasElement>('.eLupa');
  const sombra = $('svg path'), marco = $('svg polygon');
  let foto: HTMLCanvasElement, quad: P[] = [], plano: HTMLCanvasElement | null = null, modo: Modo = 'scan', giro = 0, paso = 1, esc = 1, manos: HTMLButtonElement[] = [];

  return new Promise(ok => {
    let hecho = false;
    const fin = (r: HTMLCanvasElement | null) => { if (hecho) return; hecho = true; ro.disconnect(); dlg.close(); dlg.remove(); ok(r); };
    const ro = new ResizeObserver(() => { if (foto) pinta(); });
    dlg.addEventListener('cancel', e => { e.preventDefault(); if (paso === 2) irA(1); else fin(null); });

    const off = () => { const a = zona.getBoundingClientRect(), b = vista.getBoundingClientRect(); return [b.left - a.left, b.top - a.top]; };
    const convexo = (q: P[]) => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(z) < 1 || (s && Math.sign(z) !== s)) return false; s = Math.sign(z); } return true; };
    function dibuja() {
      if (paso !== 1) return;
      const [ox, oy] = off(), pts = quad.map(([x, y]) => [ox + x * esc, oy + y * esc]);
      manos.forEach((b, i) => { b.style.left = pts[i][0] + 'px'; b.style.top = pts[i][1] + 'px'; });
      marco.setAttribute('points', pts.map(p => p.join(',')).join(' '));
      sombra.setAttribute('d', `M${ox},${oy}h${vista.width}v${vista.height}h${-vista.width}z M${pts.map(p => p.join(',')).join(' L')}z`);
      const bien = convexo(quad); manos.forEach(b => b.classList.toggle('mal', !bien)); $('.eAv').hidden = bien; $<HTMLButtonElement>('.eSig').disabled = !bien;
    }
    function pinta() {
      const zw = zona.clientWidth - 24, zh = zona.clientHeight - 24; if (zw < 10 || zh < 10) return;
      if (paso === 1) {
        esc = Math.min(zw / foto.width, zh / foto.height); vista.width = Math.round(foto.width * esc); vista.height = Math.round(foto.height * esc);
        vista.getContext('2d')!.drawImage(foto, 0, 0, vista.width, vista.height); dibuja();
      } else if (plano) {
        const r = rotar(limpia(plano, modo), giro), k = Math.min(1, zw / r.width, zh / r.height);
        vista.width = Math.round(r.width * k); vista.height = Math.round(r.height * k); vista.getContext('2d')!.drawImage(r, 0, 0, vista.width, vista.height);
      }
    }
    function verLupa(i: number) {
      const [x, y] = quad[i], c = lupa.getContext('2d')!, r = 58 / (esc * 2.2);
      c.fillStyle = '#000'; c.fillRect(0, 0, 116, 116); c.drawImage(foto, x - r, y - r, r * 2, r * 2, 0, 0, 116, 116);
      c.strokeStyle = '#FFE45C'; c.lineWidth = 2; c.beginPath(); c.moveTo(58, 46); c.lineTo(58, 70); c.moveTo(46, 58); c.lineTo(70, 58); c.stroke();
      const [ox, oy] = off(), izq = ox + x * esc < 150 && oy + y * esc < 150; lupa.style.left = izq ? 'auto' : '10px'; lupa.style.right = izq ? '10px' : 'auto';
    }
    const NOMBRES = ['arriba a la izquierda', 'arriba a la derecha', 'abajo a la derecha', 'abajo a la izquierda'];
    function arrastre(b: HTMLButtonElement, i: number) {
      let act = false, dx = 0, dy = 0;
      b.addEventListener('pointerdown', e => { act = true; b.setPointerCapture(e.pointerId); const r = b.getBoundingClientRect(); dx = e.clientX - (r.left + 24); dy = e.clientY - (r.top + 24); lupa.hidden = false; verLupa(i); });
      b.addEventListener('pointermove', e => {
        if (!act) return; const v = vista.getBoundingClientRect();
        quad[i] = [Math.max(0, Math.min(foto.width, (e.clientX - dx - v.left) / esc)), Math.max(0, Math.min(foto.height, (e.clientY - dy - v.top) / esc))]; dibuja(); verLupa(i);
      });
      const suelta = () => { act = false; lupa.hidden = true; }; b.addEventListener('pointerup', suelta); b.addEventListener('pointercancel', suelta);
      b.addEventListener('keydown', e => {
        const m = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]; if (!m) return;
        e.preventDefault(); const st = (e.shiftKey ? 20 : 4) / esc;
        quad[i] = [Math.max(0, Math.min(foto.width, quad[i][0] + m[0] * st)), Math.max(0, Math.min(foto.height, quad[i][1] + m[1] * st))]; dibuja();
      });
    }
    function chips() {
      const c = $('.eChips'); c.innerHTML = ESTILOS.map(([k, n]) => `<button type="button" class="eC" data-k="${k}" aria-pressed="${k === modo}">${n}</button>`).join('');
      c.querySelectorAll<HTMLButtonElement>('.eC').forEach(b => b.onclick = () => { modo = b.dataset.k as Modo; c.querySelectorAll('.eC').forEach(x => x.setAttribute('aria-pressed', String(x === b))); pinta(); });
    }
    function irA(n: number) {
      paso = n; const uno = n === 1;
      $('h2').textContent = uno ? 'Ajusta las esquinas' : 'Así queda escaneado';
      $('.eL').textContent = uno ? 'Arrastra los puntos amarillos a las esquinas del ticket.' : 'Elige cómo se ve. «Escaneado» quita sombras y deja el fondo blanco.';
      dlg.querySelectorAll<HTMLElement>('.e1').forEach(e => e.hidden = !uno); dlg.querySelectorAll<HTMLElement>('.e2').forEach(e => e.hidden = uno);
      manos.forEach(b => b.hidden = !uno); ($('svg') as HTMLElement).style.display = uno ? '' : 'none'; zona.classList.toggle('claro', !uno);
      if (uno) $('.eAv').hidden = true;
      $('.eAtras').textContent = uno ? 'Cancelar' : 'Recortar otra vez'; $('.eSig').textContent = uno ? 'Recortar' : 'Usar este escaneo'; $<HTMLButtonElement>('.eSig').disabled = false;
      pinta();
    }
    $('.eX').onclick = () => fin(null);
    $('.eAuto').onclick = () => { quad = detectar(foto); dibuja(); };
    $('.eTodo').onclick = () => { quad = [[0, 0], [foto.width, 0], [foto.width, foto.height], [0, foto.height]]; dibuja(); };
    $('.eGiro').onclick = () => { giro = (giro + 1) % 4; pinta(); };
    $('.eAtras').onclick = () => paso === 1 ? fin(null) : irA(1);
    $('.eSig').onclick = () => {
      if (paso === 1) {
        const [a, b, c, d] = quad; let W = Math.max(dist(a, b), dist(d, c)), H = Math.max(dist(a, d), dist(b, c));
        const k = Math.min(1, 1800 / Math.max(W, H)); W = Math.round(W * k); H = Math.round(H * k);
        plano = enderezar(foto, quad, W, H); giro = 0; modo = 'scan'; chips(); irA(2);
      } else fin(rotar(limpia(plano!, modo), giro));
    };

    dlg.showModal();
    cargaFoto(f).then(c => {
      foto = c; quad = detectar(foto);
      manos = [0, 1, 2, 3].map(i => { const b = document.createElement('button'); b.type = 'button'; b.className = 'eH'; b.setAttribute('aria-label', 'Esquina de ' + NOMBRES[i]); zona.append(b); arrastre(b, i); return b; });
      ro.observe(zona); requestAnimationFrame(() => irA(1));
    }).catch(() => fin(null));
  });
}
