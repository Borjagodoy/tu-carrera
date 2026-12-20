/**
 * Conexión directa con Google Drive y Google Sheets desde el navegador.
 * Login con Google Identity Services. La sesión larga la guardan las funciones /api/auth (cookie cifrada).
 * Ámbito drive.file: la app solo ve las carpetas y archivos que ella misma crea.
 */
const SCOPE = 'openid email profile https://www.googleapis.com/auth/drive.file';
const NOMBRE = 'Gestión de carrera';
const CAB = ['id', 'creado', 'titulo', 'cliente', 'fecha', 'importe', 'agenciaPct', 'ivaPct', 'retencionPct', 'pdfUrl', 'pdfId', 'notas', 'fechaConcierto', 'ciudad', 'alojamiento', 'desplazamiento', 'cobrado', 'fechaCobro', 'tipo', 'repertorio', 'debut', 'clienteNif', 'clienteDir', 'clienteEmail', 'facNum', 'facUrl', 'facId', 'modalidad', 'ssPct', 'diasCot', 'nominas', 'ensayoIni', 'ensayoFin', 'calendario', 'calIds', 'estado', 'fechaFin', 'facturas', 'facConcepto'];
export const CAB_GASTO = ['id', 'fecha', 'concepto', 'categoria', 'base', 'ivaPct', 'deduciblePct', 'contratoId', 'facturaUrl', 'facturaId', 'notas', 'irpfPct', 'dieta'];
export const CAB_VIAJE = ['contratoId', 'alojEstado', 'hotel', 'direccion', 'entrada', 'salida', 'alojLocalizador', 'alojPrecio', 'alojPaga', 'transEstado', 'transTipo', 'ida', 'vuelta', 'transLocalizador', 'transPrecio', 'transPaga', 'notas'];
export const CAB_CLIENTE = ['id', 'nombre', 'nif', 'dir', 'email', 'tel', 'contacto', 'notas'];
export const AJUSTES_DEF: Record<string, number | string> = { ivaPct: 10, retencionPct: 15, irpfEstimadoPct: 15, ivaAgenciaPct: 21, agenciaPct: 10, pago130Pct: 20, modelo130: 'auto', metaConciertos: 0, metaIngresos: 0, metaDebuts: 0, fNombre: '', fNif: '', fDir: '', fEmail: '', fIban: '', fLogo: '', fColor: '#6D1A36', repDeseos: '', pNombre: '', pVoz: '', pCiudad: '', pTel: '', pWeb: '', agenciaNombre: '', verSueldo: 'si', rPlan: 0, rDon: 0, rExt: 0 };
const NUM = ['importe', 'agenciaPct', 'ivaPct', 'retencionPct'];
const FOLDER = 'application/vnd.google-apps.folder';

let token = '';
let caduca = 0; // momento en que el token deja de valer (ms)
let tokenClient: any = null;
let pending: ((t: string) => void) | null = null;
let pendingErr: ((e: Error) => void) | null = null;
let ids: { folder: string; sheet: string; sheetId?: number; tabs?: Record<string, number> } | null = null;
const col = (n: number): string => n <= 26 ? String.fromCharCode(64 + n) : col(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26));

function cargaGis(): Promise<void> {
  if ((window as any).google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => ok(); s.onerror = () => ko(new Error('No se pudo cargar el inicio de sesión de Google'));
    document.head.append(s);
  });
}

let codeClient: any = null;
let servidor = true; // false si las funciones /api/auth no están configuradas: se usa el modo antiguo
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/** Calendario: permiso aparte, solo se pide cuando la artista marca «Añadir a mi calendario». */
const CAL_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
let calClient: any = null, calTok = '', calCad = 0;
let calOk: (() => void) | null = null, calKo: ((e: Error) => void) | null = null;
function guarda(t: string, exp: number, scope = '') {
  token = t; caduca = Date.now() + (exp - 60) * 1000;
  if (String(scope).split(' ').includes(CAL_SCOPE)) { calTok = t; calCad = caduca; }
  try { localStorage.setItem('mar-gtok', JSON.stringify({ t, exp: caduca })); } catch {}
}
async function post(url: string, body?: any) {
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  if (r.status === 501 || r.status === 404) { servidor = false; throw new Error('SIN_SERVIDOR'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'auth');
  return j;
}
/* ¿Hay sesión larga guardada en el servidor (cookie)? Si no, la ventana de Google se abre con
 * consentimiento: es la única forma de que Google devuelva el permiso de larga duración. */
const SESION = 'tc-sesion';
function marcaSesion(si: boolean) { try { si ? localStorage.setItem(SESION, '1') : localStorage.removeItem(SESION); } catch {} }
function promptLogin(cuenta = true) {
  let si = false; try { si = localStorage.getItem(SESION) === '1'; } catch {}
  return si ? (cuenta ? 'select_account' : '') : (cuenta ? 'select_account consent' : 'consent');
}
function tieneDrive(scope: string) { return String(scope || '').split(' ').includes(DRIVE_SCOPE); }

export async function iniciar(clientId: string) {
  await cargaGis();
  const oauth2 = (window as any).google.accounts.oauth2;
  tokenClient = oauth2.initTokenClient({
    client_id: clientId, scope: SCOPE,
    callback: (r: any) => {
      if (r.error) { pendingErr?.(new Error(r.error)); return; }
      if (!oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE)) { pendingErr?.(new Error('SIN_PERMISO_DRIVE')); return; }
      guarda(r.access_token, r.expires_in, r.scope); pending?.(token);
    },
    error_callback: (e: any) => pendingErr?.(new Error(e?.type || 'login')),
  });
  codeClient = oauth2.initCodeClient({
    client_id: clientId, scope: SCOPE, ux_mode: 'popup',
    callback: async (r: any) => {
      if (r.error) { pendingErr?.(new Error(r.error)); return; }
      if (!oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE)) { pendingErr?.(new Error('SIN_PERMISO_DRIVE')); return; }
      try {
        const j = await post('/api/auth/login', { code: r.code });
        guarda(j.access_token, j.expires_in, j.scope);
        // Se entra siempre con el token recibido. Antes, si faltaba el permiso de larga duración, se abría
        // una segunda ventana desde aquí; el navegador la bloqueaba (ya no viene de un clic) y la primera
        // vez no se entraba. Ahora solo se apunta y el próximo inicio pide el consentimiento completo.
        marcaSesion(!j.sinRefresh);
        pending?.(token);
      } catch (e: any) {
        // Ya no se puede abrir otra ventana (no viene de un clic): el siguiente clic usa el modo sin servidor.
        if (e.message === 'SIN_SERVIDOR') { pendingErr?.(new Error('REINTENTA')); return; }
        pendingErr?.(e);
      }
    },
    error_callback: (e: any) => pendingErr?.(new Error(e?.type || 'login')),
  });
  calClient = oauth2.initTokenClient({
    client_id: clientId, scope: CAL_SCOPE, include_granted_scopes: true,
    callback: (r: any) => {
      if (r.error || !oauth2.hasGrantedAllScopes(r, CAL_SCOPE)) { calKo?.(new Error('SIN_PERMISO_CALENDARIO')); return; }
      calTok = r.access_token; calCad = Date.now() + (r.expires_in - 60) * 1000;
      try { localStorage.setItem('tc-cal', JSON.stringify({ t: calTok, exp: calCad })); } catch {}
      calOk?.();
    },
    error_callback: () => calKo?.(new Error('SIN_PERMISO_CALENDARIO')),
  });
  try { const c = JSON.parse(localStorage.getItem('tc-cal') || 'null'); if (c && c.exp > Date.now()) { calTok = c.t; calCad = c.exp; } } catch {}
  try { const c = JSON.parse(localStorage.getItem('mar-gtok') || 'null'); if (c && c.exp > Date.now()) { token = c.t; caduca = c.exp; } } catch {}
  // Antes del clic se comprueba si /api/auth funciona. Si no (falta GOOGLE_CLIENT_SECRET), el clic
  // abre directamente la ventana del modo sin servidor: abrirla después, desde la respuesta del
  // servidor, la bloqueaba el navegador y había que pulsar «Entrar» dos veces.
  if (!token) { try { await renovar(); } catch {} } // si hay sesión guardada, ya entra sin clic
  else { try { await post('/api/auth/refresh'); } catch {} }
}

/** Abre la ventana de Google. Con servidor, la sesión queda guardada semanas. */
export function login(interactivo = true): Promise<string> {
  if (!interactivo) return renovar();
  return new Promise((ok, ko) => {
    pending = ok; pendingErr = ko;
    if (servidor) codeClient.requestCode({ prompt: promptLogin() });
    else tokenClient.requestAccessToken({ prompt: 'select_account' });
  });
}
export const conectado = () => !!token;

/** Pide un token nuevo sin ventanas usando la sesión guardada. */
async function renovar(): Promise<string> {
  let j: any;
  try { j = await post('/api/auth/refresh'); marcaSesion(true); }
  catch (e: any) { if (e.message !== 'SIN_SERVIDOR' && !sinRed(e)) marcaSesion(false); throw e; } // sin red no se pierde la sesión
  if (!tieneDrive(j.scope)) throw new Error('SIN_PERMISO_DRIVE');
  guarda(j.access_token, j.expires_in, j.scope); return token;
}

/** Datos de la cuenta con la que ha entrado (nombre, correo, foto). */
export async function perfil(): Promise<{ name?: string; email?: string; picture?: string }> {
  try {
    const p = await g('https://www.googleapis.com/oauth2/v3/userinfo');
    try { localStorage.setItem('mar-email', p.email || ''); } catch {}
    return p;
  } catch { return {}; }
}

/** Al volver a abrir la web: entra sin ventanas con la sesión guardada. */
export async function loginSilencioso(): Promise<string> {
  try { return await renovar(); }
  catch (e: any) {
    if (e.message !== 'SIN_SERVIDOR') throw e;
    // Sin servidor configurado: intento antiguo con ventana silenciosa.
    return new Promise((ok, ko) => {
      pending = ok; pendingErr = ko;
      let hint = ''; try { hint = localStorage.getItem('mar-email') || ''; } catch {}
      tokenClient.requestAccessToken({ prompt: '', login_hint: hint || undefined });
      setTimeout(() => ko(new Error('timeout')), 8000);
    });
  }
}
export function salir() {
  try { fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {}); } catch {}
  try { (window as any).google?.accounts?.oauth2?.revoke(token, () => {}); } catch {}
  try { localStorage.removeItem('mar-gtok'); sessionStorage.removeItem('mar-gtok'); localStorage.removeItem('mar-email'); localStorage.removeItem('tc-cal'); localStorage.removeItem(SESION); } catch {}
  borraCache();
  calTok = ''; calCad = 0;
  token = ''; ids = null;
}

/** Antes de cada llamada: si el permiso de Google ha caducado, lo renueva sin ventanas (con servidor)
 *  o avisa con SESION_CADUCADA para que la pantalla pida un clic y repita la operación. */
async function asegura() {
  if (token && Date.now() < caduca) return;
  if (servidor) { try { await renovar(); return; } catch (e: any) { if (e.message === 'SIN_PERMISO_DRIVE' || sinRed(e)) throw e; } }
  throw new Error('SESION_CADUCADA');
}
/** Renueva el permiso tras un clic de la persona (Google exige un gesto para abrir su ventana). */
export function renovarConClic(): Promise<string> {
  return new Promise((ok, ko) => {
    pending = ok; pendingErr = ko;
    let hint = ''; try { hint = localStorage.getItem('mar-email') || ''; } catch {}
    if (servidor) codeClient.requestCode({ prompt: promptLogin(false), login_hint: hint || undefined });
    else tokenClient.requestAccessToken({ prompt: '', login_hint: hint || undefined });
  });
}
async function g(url: string, init: RequestInit = {}, reintento = true): Promise<any> {
  await asegura();
  const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
  if (r.status === 401 && reintento) { caduca = 0; await asegura(); return g(url, init, false); }
  if (!r.ok) { const t = await r.text(); throw new Error(`Google ${r.status}: ${t.slice(0, 160)}`); }
  return r.status === 204 ? null : r.json();
}
const sinRed = (e: any) => !navigator.onLine || e instanceof TypeError;
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const q = (s: string) => encodeURIComponent(s);
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function buscar(nombre: string, mime: string, padre?: string) {
  const cond = [`name='${esc(nombre)}'`, `mimeType='${mime}'`, 'trashed=false'];
  if (padre) cond.push(`'${padre}' in parents`);
  const r = await g(`${DRIVE}?q=${q(cond.join(' and '))}&fields=files(id,name)&spaces=drive`);
  return r.files?.[0]?.id as string | undefined;
}
async function crear(nombre: string, mime: string, padre?: string) {
  const r = await g(`${DRIVE}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nombre, mimeType: mime, parents: padre ? [padre] : undefined }) });
  return r.id as string;
}

/* Caché local de dónde está la hoja (y de los últimos datos) para no repetir en cada visita
 * las búsquedas en Drive ni la preparación de pestañas. Va ligada a la cuenta y a las columnas:
 * si cambian (columna nueva) se vuelve a preparar la hoja. */
const VCAB = [CAB, CAB_VIAJE, CAB_GASTO, CAB_CLIENTE].map(c => c.join(',')).join('|');
const cuenta = () => { try { return localStorage.getItem('mar-email') || ''; } catch { return ''; } };
function leeCache(k: string) {
  try { const o = JSON.parse(localStorage.getItem(k) || 'null'); return o && o.cuenta === cuenta() ? o : null; } catch { return null; }
}
function ponCache(k: string, v: any) { try { localStorage.setItem(k, JSON.stringify({ ...v, cuenta: cuenta() })); } catch {} }
function borraCache() { try { localStorage.removeItem('tc-ids'); localStorage.removeItem('tc-datos'); } catch {} }

/** Busca o crea la carpeta y la hoja de cálculo de gestión. */
async function preparar() {
  if (ids) return ids;
  const c = leeCache('tc-ids');
  if (c && c.v === VCAB && c.folder && c.sheet && c.tabs) { ids = { folder: c.folder, sheet: c.sheet, sheetId: c.tabs.Contratos, tabs: c.tabs }; return ids; }
  const folder = (await buscar(NOMBRE, FOLDER)) || (await crear(NOMBRE, FOLDER));
  const sheet = (await buscar(NOMBRE, 'application/vnd.google-apps.spreadsheet', folder)) || (await crear(NOMBRE, 'application/vnd.google-apps.spreadsheet', folder));
  ids = { folder, sheet };
  const post = (requests: any[]) => g(`${SHEETS}/${sheet}:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requests }) });
  let meta = await g(`${SHEETS}/${sheet}?fields=sheets.properties`);
  const tiene = (t: string) => meta.sheets.some((x: any) => x.properties.title === t);
  // Si una preparación anterior se quedó a medias, se completa aquí (idempotente).
  const req: any[] = [];
  if (!tiene('Contratos')) {
    const first = meta.sheets[0].properties.sheetId;
    req.push({ updateSheetProperties: { properties: { sheetId: first, title: 'Contratos', gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } });
  }
  ['Viajes', 'Gastos', 'Ajustes', 'Clientes'].filter(t => !tiene(t)).forEach(t => req.push({ addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } }));
  if (req.length) {
    const r = await post(req);
    // La respuesta trae los ids de las pestañas nuevas: no hace falta volver a leer la hoja.
    (r?.replies || []).forEach((x: any) => { if (x.addSheet) meta.sheets.push({ properties: x.addSheet.properties }); });
    if (!tiene('Contratos')) meta.sheets[0].properties.title = 'Contratos';
  }
  const [aj] = await Promise.all([
    leer('Ajustes!A1:B'),
    g(`${SHEETS}/${sheet}/values:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ valueInputOption: 'RAW', data: [['Contratos', CAB], ['Viajes', CAB_VIAJE], ['Gastos', CAB_GASTO], ['Clientes', CAB_CLIENTE]].map(([t, c]) => ({ range: `${t}!A1`, values: [c] })) }) }),
  ]);
  if (!aj.length) await escribir('Ajustes!A1', [['clave', 'valor'], ...Object.entries(AJUSTES_DEF).map(([k, v]) => [k, String(v)])]);
  const tabs: Record<string, number> = {};
  meta.sheets.forEach((x: any) => (tabs[x.properties.title] = x.properties.sheetId));
  ids = { folder, sheet, sheetId: tabs.Contratos, tabs };
  ponCache('tc-ids', { folder, sheet, tabs, v: VCAB });
  return ids;
}
async function filas(tab: string, cab: string[], num: string[] = []) {
  return (await leer(`${tab}!A2:${col(cab.length)}`)).filter(r => r[0]).map(r => {
    const o: any = {}; cab.forEach((k, i) => (o[k] = r[i] ?? ''));
    num.forEach(k => (o[k] = Number(o[k]) || 0));
    return o;
  });
}
async function guardaFila(tab: string, cab: string[], obj: any) {
  const ks = await leer(`${tab}!A:A`);
  const idx = ks.findIndex((r, i) => i > 0 && r[0] === obj[cab[0]]);
  const n = idx > 0 ? idx + 1 : Math.max(ks.length, 1) + 1;
  await escribir(`${tab}!A${n}:${col(cab.length)}${n}`, [cab.map(k => obj[k] ?? '')]);
}
async function borraFila(tab: string, id: string) {
  const ks = await leer(`${tab}!A:A`);
  const idx = ks.findIndex((r, i) => i > 0 && r[0] === id);
  if (idx > 0) await g(`${SHEETS}/${ids!.sheet}:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: [{ deleteDimension: { range: { sheetId: ids!.tabs![tab], dimension: 'ROWS', startIndex: idx, endIndex: idx + 1 } } }] }) });
}
async function escribir(rango: string, values: any[][]) {
  return g(`${SHEETS}/${ids!.sheet}/values/${q(rango)}?valueInputOption=RAW`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }) });
}
async function leer(rango: string) {
  const r = await g(`${SHEETS}/${ids!.sheet}/values/${q(rango)}?valueRenderOption=UNFORMATTED_VALUE`);
  return (r.values || []) as any[][];
}

const aObj = (filas: any[][], cab: string[], num: string[] = []) => filas.filter(r => r[0]).map(r => {
  const o: any = {}; cab.forEach((k, i) => (o[k] = r[i] ?? ''));
  num.forEach(k => (o[k] = Number(o[k]) || 0));
  return o;
});
/** Los últimos datos leídos de esta cuenta, para enseñar la app al instante mientras llegan los nuevos. */
export function datosGuardados() { const c = leeCache('tc-datos'); return c?.datos || null; }
/** Cuándo se leyeron de Google los datos guardados (ms). */
export function fechaDatos(): number { return leeCache('tc-datos')?.t || 0; }
/** Guarda en este dispositivo los datos con los cambios hechos sin conexión (sin tocar la fecha de lectura). */
export function guardaLocal(datos: any) { ponCache('tc-datos', { datos, t: fechaDatos() }); }

/** Aplica a los datos de este dispositivo un cambio que aún no ha llegado a Google. Mismo resultado que tendrá la hoja. */
export function aplicaLocal(d0: any, action: string, p: any) {
  const d = { contratos: [], viajes: [], gastos: [], clientes: [], ...d0, ajustes: { ...AJUSTES_DEF, ...(d0?.ajustes || {}) } };
  const pon = (lista: any[], o: any, k = 'id') => { const i = lista.findIndex(x => x[k] === o[k]); if (i < 0) return [...lista, o]; const n = [...lista]; n[i] = { ...lista[i], ...o }; return n; };
  if (action === 'saveContract') d.contratos = pon(d.contratos, p.contrato);
  else if (action === 'guardaFactura') d.contratos = pon(d.contratos, { ...p.c, facNum: p.num });
  else if (action === 'deleteContract') d.contratos = d.contratos.filter((x: any) => x.id !== p.id);
  else if (action === 'saveSettings') d.ajustes = { ...d.ajustes, ...p.ajustes };
  else if (action === 'saveViaje') d.viajes = pon(d.viajes, p.viaje, 'contratoId');
  else if (action === 'saveGasto') d.gastos = pon(d.gastos, p.gasto);
  else if (action === 'deleteGasto') d.gastos = d.gastos.filter((x: any) => x.id !== p.id);
  else if (action === 'saveCliente') d.clientes = pon(d.clientes, p.cliente);
  else if (action === 'deleteCliente') d.clientes = d.clientes.filter((x: any) => x.id !== p.id);
  return d;
}

export async function getData(reintento = true): Promise<any> {
  const { folder, sheet } = await preparar();
  let r: any;
  try {
    // Una sola petición para todas las pestañas (antes eran cinco seguidas).
    const rangos = [`Contratos!A2:${col(CAB.length)}`, `Viajes!A2:${col(CAB_VIAJE.length)}`, `Gastos!A2:${col(CAB_GASTO.length)}`, 'Ajustes!A2:B', `Clientes!A2:${col(CAB_CLIENTE.length)}`];
    r = await g(`${SHEETS}/${sheet}/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&${rangos.map(x => 'ranges=' + q(x)).join('&')}`);
  } catch (e: any) {
    // La hoja guardada ya no existe o cambió (la borraron, otra cuenta…): se busca de nuevo.
    if (reintento && /Google (400|403|404)/.test(e?.message || '')) { borraCache(); ids = null; return getData(false); }
    throw e;
  }
  const v = (i: number) => (r.valueRanges?.[i]?.values || []) as any[][];
  const contratos = aObj(v(0), CAB, NUM).map(o => {
    o.fecha = String(o.fecha); o.fechaConcierto = String(o.fechaConcierto || ''); o.fechaFin = String(o.fechaFin || '');
    try { o.nominas = o.nominas ? JSON.parse(o.nominas) : []; } catch { o.nominas = []; }
    try { o.facturas = o.facturas ? JSON.parse(o.facturas) : []; } catch { o.facturas = []; }
    return o;
  });
  const viajes = aObj(v(1), CAB_VIAJE, ['alojPrecio', 'transPrecio']);
  const gastos = aObj(v(2), CAB_GASTO, ['base', 'ivaPct', 'deduciblePct', 'irpfPct']).map((x: any) => ({ ...x, fecha: String(x.fecha) }));
  const ajustes: any = { ...AJUSTES_DEF };
  v(3).forEach(([k, val]) => {
    if (!(k in ajustes) || val === undefined || val === null || val === '' || val === 'undefined') return; // vacío → valor por defecto
    ajustes[k] = typeof AJUSTES_DEF[k] === 'number' ? (Number.isFinite(Number(val)) ? Number(val) : AJUSTES_DEF[k]) : String(val);
  });
  const clientes = aObj(v(4), CAB_CLIENTE).map((x: any) => ({ ...x, nombre: String(x.nombre), nif: String(x.nif), tel: String(x.tel) }));
  const datos = { contratos, viajes, gastos, clientes, ajustes, hojaUrl: `https://docs.google.com/spreadsheets/d/${sheet}`, carpetaUrl: `https://drive.google.com/drive/folders/${folder}` };
  ponCache('tc-datos', { datos, t: Date.now() });
  return datos;
}

async function subirPdf(file: File, anio: string, nombre: string) {
  const { folder } = await preparar();
  const sub = (await buscar(anio, FOLDER, folder)) || (await crear(anio, FOLDER, folder));
  const meta = { name: nombre, parents: [sub], mimeType: file.type || 'application/pdf' };
  const body = new FormData();
  body.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  body.append('file', file);
  const r = await g('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST', body });
  return { pdfId: r.id as string, pdfUrl: r.webViewLink as string };
}

export async function saveContract(c: any, file?: File | null, facFile?: File | null, nomFiles?: (File | null)[], facFiles?: (File | null)[]) {
  await preparar();
  const filas = await leer('Contratos!A:A');
  const id = c.id || crypto.randomUUID();
  const idx = filas.findIndex((r, i) => i > 0 && r[0] === id);
  const prev = idx > 0 ? (await leer(`Contratos!A${idx + 1}:${col(CAB.length)}${idx + 1}`))[0] || [] : [];
  let pdfUrl = prev[9] || '', pdfId = prev[10] || '';
  if (file) ({ pdfUrl, pdfId } = await subirPdf(file, String(c.fecha || '').slice(0, 4) || String(new Date().getFullYear()), `${c.fechaConcierto || c.fecha} · ${c.titulo || 'Contrato'}.pdf`));
  if (facFile) {
    const y = String(c.fecha || '').slice(0, 4) || String(new Date().getFullYear());
    const ext = (facFile.name.split('.').pop() || 'pdf').toLowerCase();
    const nom = c.modalidad === 'nomina';
    const up = await subirPdf(facFile, nom ? `Nóminas ${y}` : `Facturas ${y}`, nom ? `Nómina · ${c.titulo || 'Contrato'}.${ext}` : `Factura ${c.facNum || ''} · ${c.titulo || 'Contrato'}.${ext}`);
    c.facUrl = up.pdfUrl; c.facId = up.pdfId;
  }
  // Varias nóminas (y el finiquito) por contrato: cada una con su archivo en «Nóminas <año>».
  const noms: any[] = Array.isArray(c.nominas) ? c.nominas : [];
  for (let i = 0; i < noms.length; i++) {
    const f = nomFiles?.[i]; if (!f) continue;
    const n = noms[i], y = String(n.fecha || c.fecha || '').slice(0, 4) || String(new Date().getFullYear());
    const ext = (f.name.split('.').pop() || 'pdf').toLowerCase();
    const up = await subirPdf(f, `Nóminas ${y}`, `${n.tipo === 'finiquito' ? 'Finiquito' : 'Nómina'} ${n.fecha || ''} · ${c.titulo || 'Contrato'}.${ext}`);
    n.url = up.pdfUrl; n.fileId = up.pdfId;
  }
  // Más facturas del mismo contrato (adelantos, una por función…): cada una con su archivo en «Facturas <año>».
  const facs: any[] = Array.isArray(c.facturas) ? c.facturas : [];
  for (let i = 0; i < facs.length; i++) {
    const f = facFiles?.[i]; if (!f) continue;
    const x = facs[i], y = String(x.fecha || c.fecha || '').slice(0, 4) || String(new Date().getFullYear());
    const ext = (f.name.split('.').pop() || 'pdf').toLowerCase();
    const up = await subirPdf(f, `Facturas ${y}`, `Factura ${x.num || x.fecha || ''} · ${c.titulo || 'Contrato'}.${ext}`);
    x.url = up.pdfUrl; x.fileId = up.pdfId;
  }
  const fila = [id, prev[1] || new Date().toISOString(), c.titulo || '', c.cliente || '', c.fecha || '', Number(c.importe) || 0, Number(c.agenciaPct) || 0,
    Number(c.ivaPct) || 0, Number(c.retencionPct) || 0, pdfUrl, pdfId, c.notas || '', c.fechaConcierto || '', c.ciudad || '', c.alojamiento || 'no', c.desplazamiento || 'no', c.cobrado || 'no', c.fechaCobro || '', c.tipo || '', c.repertorio || '', c.debut || 'no', c.clienteNif || '', c.clienteDir || '', c.clienteEmail || '', c.facNum || prev[24] || '', c.facUrl || prev[25] || '', c.facId || prev[26] || '', c.modalidad || 'factura', c.ssPct ?? '', c.diasCot ?? '', noms.length ? JSON.stringify(noms) : '', c.ensayoIni || '', c.ensayoFin || '', c.calendario || 'no', c.calIds || '', c.estado || 'confirmado', c.fechaFin || '', facs.length ? JSON.stringify(facs) : '', c.facConcepto ?? prev[38] ?? ''];
  const n = idx > 0 ? idx + 1 : Math.max(filas.length, 1) + 1;
  await escribir(`Contratos!A${n}:${col(CAB.length)}${n}`, [fila]);
  return getData();
}

/** Borra la fila de la hoja. El PDF se queda en Drive por seguridad. */
export async function deleteContract(id: string) {
  const { sheet, sheetId } = await preparar();
  const filas = await leer('Contratos!A:A');
  const idx = filas.findIndex((r, i) => i > 0 && r[0] === id);
  if (idx > 0) await g(`${SHEETS}/${sheet}:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: [{ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: idx, endIndex: idx + 1 } } }] }) });
  return getData();
}

export async function saveSettings(a: any) {
  await preparar();
  const merged = { ...AJUSTES_DEF, ...a };
  await escribir('Ajustes!A1', [['clave', 'valor'], ...Object.entries(merged).map(([k, v]) => [k, v === undefined || v === null || v === 'undefined' ? '' : v])]);
  return getData();
}

/** Guarda (o crea) la fila de alojamiento y desplazamiento de un contrato. */
export async function saveViaje(v: any) { await preparar(); await guardaFila('Viajes', CAB_VIAJE, v); return getData(); }

/** Guarda un gasto deducible; la factura (PDF o foto) va a la subcarpeta «Gastos <año>». */
export async function saveGasto(x: any, file?: File | null) {
  await preparar();
  const id = x.id || crypto.randomUUID();
  let prev: any = {};
  if (x.id) prev = (await filas('Gastos', CAB_GASTO)).find((r: any) => r.id === x.id) || {};
  let facturaUrl = prev.facturaUrl || '', facturaId = prev.facturaId || '';
  if (file) {
    const ext = (file.name.split('.').pop() || 'pdf').toLowerCase();
    ({ pdfUrl: facturaUrl, pdfId: facturaId } = await subirPdf(file, `Gastos ${String(x.fecha).slice(0, 4)}`, `${x.fecha} · ${x.concepto || 'Gasto'}.${ext}`));
  }
  await guardaFila('Gastos', CAB_GASTO, { ...x, id, facturaUrl, facturaId });
  return getData();
}
export async function deleteGasto(id: string) { await preparar(); await borraFila('Gastos', id); return getData(); }

/** Clientes guardados: sus datos se reutilizan en contratos y facturas. */
export async function saveCliente(x: any) { await preparar(); await guardaFila('Clientes', CAB_CLIENTE, { ...x, id: x.id || crypto.randomUUID() }); return getData(); }
export async function deleteCliente(id: string) { await preparar(); await borraFila('Clientes', id); return getData(); }

/** Sube la factura generada (PDF) a «Facturas <año>» y la enlaza al contrato. */
export async function guardaFactura(c: any, bytes: Uint8Array, num: string) {
  const file = new File([bytes], `Factura ${num} · ${c.titulo}.pdf`, { type: 'application/pdf' });
  const { pdfUrl, pdfId } = await subirPdf(file, `Facturas ${num.slice(0, 4)}`, file.name);
  return saveContract({ ...c, facNum: num, facUrl: pdfUrl, facId: pdfId });
}

/** Descarga el contenido de un archivo de Drive creado por la app. */
export async function descargar(id: string): Promise<Blob> {
  await asegura();
  let r = await fetch(`${DRIVE}/${id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) { caduca = 0; await asegura(); r = await fetch(`${DRIVE}/${id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } }); }
  if (!r.ok) throw new Error('No se pudo descargar un archivo de Drive');
  return r.blob();
}

/* ---------- Google Calendar ---------- */
export const calListo = () => !!calTok && Date.now() < calCad;
/** Pide (o renueva) el permiso del calendario. Llamar dentro del clic: Google abre una ventana. */
export function permisoCalendario(): Promise<void> {
  if (calListo()) return Promise.resolve();
  return new Promise((ok, ko) => {
    calOk = ok; calKo = ko;
    let hint = ''; try { hint = localStorage.getItem('mar-email') || ''; } catch {}
    calClient.requestAccessToken({ prompt: '', login_hint: hint || undefined });
  });
}
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
async function gc(url: string, method = 'GET', body?: any): Promise<any> {
  if (!calListo()) throw new Error('SIN_PERMISO_CALENDARIO');
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${calTok}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 404 || r.status === 410) return null;
  if (!r.ok) { const t = await r.text(); throw new Error(`Google ${r.status}: ${t.slice(0, 160)}`); }
  return r.status === 204 ? null : r.json();
}
const masDia = (f: string, n = 1) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
/** Crea, actualiza o quita el concierto y la semana de ensayos en el calendario principal.
 *  Devuelve los ids de los eventos ('' si ya no hay ninguno). */
export async function sincronizaCalendario(c: any): Promise<string> {
  let prev: any = {}; try { prev = JSON.parse(c.calIds || '{}') || {}; } catch {}
  const quiere = c.calendario === 'si', dia = c.fechaConcierto || c.fecha;
  const det = [c.cliente, c.repertorio, 'Creado desde Tu carrera'].filter(Boolean).join('\n');
  const evs: Record<string, any> = {};
  if (quiere && dia) evs.c = { summary: `🎶 ${c.titulo}`, location: c.ciudad || '', description: det, start: { date: dia }, end: { date: masDia(c.fechaFin && c.fechaFin > dia ? c.fechaFin : dia) }, transparency: 'opaque' };
  if (quiere && c.ensayoIni) {
    const fin = c.ensayoFin && c.ensayoFin >= c.ensayoIni ? c.ensayoFin : c.ensayoIni;
    evs.e = { summary: `Ensayos · ${c.titulo}`, location: c.ciudad || '', description: det, start: { date: c.ensayoIni }, end: { date: masDia(fin) }, transparency: 'opaque' };
  }
  const out: Record<string, string> = {};
  for (const k of ['c', 'e']) {
    const id = prev[k], ev = evs[k];
    if (ev) {
      const r = (id && await gc(`${CAL}/${encodeURIComponent(id)}`, 'PUT', ev)) || await gc(CAL, 'POST', ev);
      if (r?.id) out[k] = r.id;
    } else if (id) await gc(`${CAL}/${encodeURIComponent(id)}`, 'DELETE');
  }
  return Object.keys(out).length ? JSON.stringify(out) : '';
}

/** Token vigente (renovado si hace falta) para llamar a nuestras funciones del servidor. */
export async function tokenVigente(): Promise<string> { await asegura(); return token; }
