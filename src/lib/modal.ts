/**
 * Sistema de modales de /app.
 *
 * Todos los <dialog> de la app pasan por aquí al cargar la página:
 *  - Se ordenan en cabecera fija (título + cerrar), cuerpo con scroll y pie fijo con los botones.
 *  - En el móvil salen como hoja desde abajo; en el escritorio, como panel lateral
 *    (data-m="panel") o centrados si son cortos (data-m="centro").
 *  - Se cierran tocando fuera o con Esc; si has escrito algo, primero preguntan «¿Salir sin guardar?».
 *  - Los errores se ven debajo de cada campo, en español, en vez de la burbuja del navegador.
 *  - Un formulario con <section class="paso"> se convierte en pasos: una pregunta cada vez,
 *    con barra de progreso, «Siguiente» y «Atrás». Los pasos se pueden tocar para saltar.
 */

type Paso = { el: HTMLElement; titulo: string; opcional: boolean };
type Estado = { sucio: boolean; pasos: Paso[]; actual: number; confirma?: HTMLElement };
const ESTADO = new WeakMap<HTMLDialogElement, Estado>();

const MSG = (el: HTMLInputElement): string => {
  const v = el.validity;
  if (v.valueMissing) return el.type === 'date' ? 'Elige el día' : el.type === 'file' ? 'Falta el archivo' : 'Falta este dato';
  if (v.typeMismatch) return el.type === 'email' ? 'Revisa el email: falta algo (ej.: nombre@correo.com)' : 'Revisa este dato';
  if (v.rangeUnderflow) return `Tiene que ser ${el.min} o más`;
  if (v.rangeOverflow) return el.type === 'date' ? 'Esta fecha es demasiado tarde' : `Tiene que ser ${el.max} o menos`;
  if (v.stepMismatch) return 'Revisa los decimales';
  if (v.badInput) return 'Escribe solo números';
  return el.validationMessage || 'Revisa este dato';
};

/** Marca un campo con un mensaje de error debajo. Sin mensaje, lo limpia. */
export function marcaError(el: HTMLElement, msg = '') {
  const cont = (el.closest('label') || el.parentElement) as HTMLElement;
  let p = cont.querySelector(':scope > .merr') as HTMLElement | null;
  if (!msg) { el.removeAttribute('aria-invalid'); p?.remove(); return; }
  el.setAttribute('aria-invalid', 'true');
  if (!p) { p = document.createElement('span'); p.className = 'merr'; p.id = 'e' + Math.random().toString(36).slice(2, 8); cont.append(p); el.setAttribute('aria-describedby', p.id); }
  p.textContent = msg;
}

/** Lleva al campo (cambia de paso si hace falta), lo enseña y le pone el foco. */
export function irACampo(el: HTMLElement, msg?: string) {
  const d = el.closest('dialog') as HTMLDialogElement | null;
  const s = d && ESTADO.get(d);
  if (s && s.pasos.length) { const i = s.pasos.findIndex(p => p.el.contains(el)); if (i >= 0 && i !== s.actual) ponPaso(d!, i); }
  el.closest('details')?.setAttribute('open', '');
  if (msg) marcaError(el, msg);
  requestAnimationFrame(() => { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); (el as HTMLInputElement).focus({ preventScroll: true }); });
}

function ponPaso(d: HTMLDialogElement, i: number) {
  const s = ESTADO.get(d)!; const n = s.pasos.length;
  s.actual = Math.max(0, Math.min(n - 1, i));
  s.pasos.forEach((p, k) => (p.el.hidden = k !== s.actual));
  d.dataset.paso = String(s.actual + 1);
  d.dataset.ultimo = s.actual === n - 1 ? 'si' : 'no';
  d.querySelectorAll<HTMLButtonElement>('.mprog button').forEach((b, k) => {
    b.setAttribute('aria-current', k === s.actual ? 'step' : 'false');
    b.classList.toggle('hecho', k < s.actual);
  });
  const cuenta = d.querySelector('.mcuenta'); if (cuenta) cuenta.textContent = `Paso ${s.actual + 1} de ${n} · ${s.pasos[s.actual].titulo}${s.pasos[s.actual].opcional ? ' (opcional)' : ''}`;
  const sig = d.querySelector('.msig') as HTMLButtonElement | null;
  if (sig) sig.innerHTML = s.actual < n - 1 ? `Siguiente<span class="msigt">: ${s.pasos[s.actual + 1].titulo.toLowerCase()}</span>` : '';
  (d.querySelector('.mb') as HTMLElement | null)?.scrollTo({ top: 0 });
}

/** Comprueba solo los campos del paso que se ve. Devuelve true si se puede seguir. */
function pasoValido(d: HTMLDialogElement): boolean {
  const s = ESTADO.get(d)!;
  // checkValidity lanza «invalid» en cada campo mal, y eso pinta el error debajo.
  const malos = [...s.pasos[s.actual].el.querySelectorAll<HTMLInputElement>('input,select,textarea')].filter(el => !el.disabled && el.offsetParent !== null).filter(el => !el.checkValidity());
  return malos.length === 0;
}

function intentaCerrar(d: HTMLDialogElement) {
  const s = ESTADO.get(d);
  if (!s?.sucio) { d.close(); return; }
  const c = s.confirma!; c.hidden = false;
  (c.querySelector('button') as HTMLButtonElement).focus();
}

function montaPasos(d: HTMLDialogElement, form: HTMLElement, cab: HTMLElement, pie: HTMLElement | null) {
  const secs = [...form.querySelectorAll<HTMLElement>('section.paso')];
  if (secs.length < 2) return [];
  const pasos: Paso[] = secs.map(el => {
    const h = el.querySelector('.step') as HTMLElement;
    const t = (h?.textContent || '').replace(/^\d+/, '').trim();
    const opcional = el.dataset.opcional === 'si';
    if (h) h.classList.add('sr');
    return { el, titulo: t.replace(/^El |^La /, '').replace(/^./, m => m.toUpperCase()), opcional };
  });
  const nav = document.createElement('nav'); nav.className = 'mprog'; nav.setAttribute('aria-label', 'Pasos');
  nav.innerHTML = `<span class="mcuenta"></span><ol>${pasos.map((p, k) => `<li><button type="button" data-i="${k}"><i></i><span>${p.titulo}${p.opcional ? ' <small>(opcional)</small>' : ''}</span></button></li>`).join('')}</ol>`;
  cab.append(nav);
  nav.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    const i = +b.dataset.i!; const s = ESTADO.get(d)!;
    // Hacia delante solo si lo de ahora está bien; hacia atrás, siempre.
    if (i > s.actual && !pasoValido(d)) return;
    ponPaso(d, i);
  });
  if (pie) {
    const atras = document.createElement('button'); atras.type = 'button'; atras.className = 'ghost matras'; atras.textContent = 'Atrás';
    const sig = document.createElement('button'); sig.type = 'button'; sig.className = 'btn2 msig';
    pie.prepend(atras); pie.append(sig);
    atras.onclick = () => ponPaso(d, ESTADO.get(d)!.actual - 1);
    sig.onclick = () => { if (!pasoValido(d)) return; ponPaso(d, ESTADO.get(d)!.actual + 1); };
  }
  return pasos;
}

function monta(d: HTMLDialogElement) {
  const form = d.querySelector(':scope > .dlg') as HTMLElement | null;
  if (!form || form.querySelector(':scope > .mh')) return;
  d.classList.add('m2');
  if (!d.dataset.m) d.dataset.m = 'panel';
  // Cabecera: botón de cerrar, título y la frase de debajo (si la hay).
  const cab = document.createElement('header'); cab.className = 'mh';
  const x = form.querySelector(':scope > .x') as HTMLButtonElement | null;
  const h2 = form.querySelector(':scope > h2'); const sub = h2?.nextElementSibling?.matches('p.sub') ? h2.nextElementSibling as HTMLElement : null;
  const tt = document.createElement('div'); tt.className = 'mtt';
  if (h2) tt.append(h2); if (sub) { sub.removeAttribute('style'); tt.append(sub); }
  cab.append(tt);
  if (x) { x.removeAttribute('onclick'); x.dataset.cierra = ''; x.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'; cab.append(x); }
  // Cuerpo con scroll y pie fijo.
  const pie = form.querySelector(':scope > .foot') as HTMLElement | null;
  const cuerpo = document.createElement('div'); cuerpo.className = 'mb';
  [...form.childNodes].forEach(n => { if (n !== pie) cuerpo.append(n); });
  form.append(cab, cuerpo); if (pie) form.append(pie);
  // Aviso de «salir sin guardar», dentro del pie para que se vea sin tapar nada.
  const conf = document.createElement('div'); conf.className = 'mconf'; conf.hidden = true; conf.setAttribute('role', 'alertdialog'); conf.setAttribute('aria-label', 'Salir sin guardar');
  conf.innerHTML = '<p><b>¿Salir sin guardar?</b><span>Lo que has escrito se perderá.</span></p><div><button type="button" class="ghost">Seguir aquí</button><button type="button" class="btn2 msal">Salir sin guardar</button></div>';
  if (pie) pie.before(conf); else form.append(conf);
  const [seguir, salir] = conf.querySelectorAll('button');
  seguir.onclick = () => { conf.hidden = true; };
  salir.onclick = () => { conf.hidden = true; d.close(); };
  const pasos = montaPasos(d, form, cab, pie);
  const s: Estado = { sucio: false, pasos, actual: 0, confirma: conf };
  ESTADO.set(d, s);
  if (pasos.length) { d.classList.add('mpasos'); ponPaso(d, 0); }

  // Cerrar: la X, «Cancelar», tocar fuera y Esc pasan por la pregunta si hay cambios.
  d.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    if (t === d) { const r = d.getBoundingClientRect(); const ev = e as MouseEvent; if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) { e.stopImmediatePropagation(); intentaCerrar(d); } return; }
    const c = t.closest('[data-cierra]');
    if (c) { e.stopImmediatePropagation(); e.preventDefault(); intentaCerrar(d); }
  }, true);
  d.addEventListener('cancel', e => { if (ESTADO.get(d)?.sucio) { e.preventDefault(); intentaCerrar(d); } });
  // Solo cuenta lo que escribe la persona, no lo que rellena la app.
  const marca = (e: Event) => { if (e.isTrusted) s.sucio = true; const el = e.target as HTMLElement; if (el.getAttribute('aria-invalid')) marcaError(el); };
  d.addEventListener('input', marca); d.addEventListener('change', marca);
  // Errores en español, debajo del campo, y saltando al paso donde está.
  let primero = true;
  d.addEventListener('invalid', e => {
    e.preventDefault();
    const el = e.target as HTMLInputElement; marcaError(el, MSG(el));
    if (primero) { primero = false; irACampo(el); queueMicrotask(() => (primero = true)); }
  }, true);
  d.addEventListener('close', () => { conf.hidden = true; });
}

/** Al abrir: sin cambios pendientes, primer paso y sin errores viejos. */
function alAbrir(d: HTMLDialogElement) {
  const s = ESTADO.get(d); if (!s) return;
  s.sucio = false; s.confirma!.hidden = true;
  d.querySelectorAll('[aria-invalid]').forEach(el => marcaError(el as HTMLElement));
  if (s.pasos.length) ponPaso(d, 0);
  (d.querySelector('.mb') as HTMLElement | null)?.scrollTo({ top: 0 });
}

/** Pone un paso concreto (por ejemplo, al editar, para ir directo a «El dinero»). */
export function irAPaso(d: HTMLDialogElement, i: number) { if (ESTADO.get(d)?.pasos.length) ponPaso(d, i); }

/** Marca el formulario como guardado (sin cambios pendientes). */
export function limpio(d: HTMLDialogElement) { const s = ESTADO.get(d); if (s) s.sucio = false; }

export function iniciaModales() {
  document.querySelectorAll<HTMLDialogElement>('dialog').forEach(monta);
  const orig = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    alAbrir(this);
    orig.call(this);
    // Que el foco no caiga en la X: mejor en el primer campo vacío (solo con teclado/escritorio).
    if (matchMedia('(pointer:fine)').matches) {
      const f = this.querySelector<HTMLElement>('.mb input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([disabled]), .mb select, .mb textarea, .mb .tipos button');
      if (f && f.offsetParent !== null) f.focus({ preventScroll: true });
    }
  };
}
