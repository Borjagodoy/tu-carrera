/**
 * Conexión directa con Google Drive y Google Sheets desde el navegador.
 * Login con Google Identity Services (token OAuth en memoria, sin backend).
 * Ámbito drive.file: la app solo ve las carpetas y archivos que ella misma crea.
 */
const SCOPE = 'openid email profile https://www.googleapis.com/auth/drive.file';
const NOMBRE = 'Gestión de carrera';
const CAB = ['id', 'creado', 'titulo', 'cliente', 'fecha', 'importe', 'agenciaPct', 'ivaPct', 'retencionPct', 'pdfUrl', 'pdfId', 'notas', 'fechaConcierto', 'ciudad', 'alojamiento', 'desplazamiento', 'cobrado', 'fechaCobro', 'tipo', 'repertorio', 'debut', 'clienteNif', 'clienteDir', 'clienteEmail', 'facNum', 'facUrl', 'facId'];
export const CAB_GASTO = ['id', 'fecha', 'concepto', 'categoria', 'base', 'ivaPct', 'deduciblePct', 'contratoId', 'facturaUrl', 'facturaId', 'notas'];
export const CAB_VIAJE = ['contratoId', 'alojEstado', 'hotel', 'direccion', 'entrada', 'salida', 'alojLocalizador', 'alojPrecio', 'alojPaga', 'transEstado', 'transTipo', 'ida', 'vuelta', 'transLocalizador', 'transPrecio', 'transPaga', 'notas'];
export const AJUSTES_DEF: Record<string, number | string> = { ivaPct: 10, retencionPct: 15, irpfEstimadoPct: 15, ivaAgenciaPct: 21, agenciaPct: 10, pago130Pct: 20, modelo130: 'auto', metaConciertos: 0, metaIngresos: 0, metaDebuts: 0, fNombre: '', fNif: '', fDir: '', fEmail: '', fIban: '', repDeseos: '', pNombre: '', pVoz: '', pCiudad: '', pTel: '', pWeb: '', agenciaNombre: '' };
const NUM = ['importe', 'agenciaPct', 'ivaPct', 'retencionPct'];
const FOLDER = 'application/vnd.google-apps.folder';

let token = '';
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

export async function iniciar(clientId: string) {
  await cargaGis();
  tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
    client_id: clientId, scope: SCOPE,
    callback: (r: any) => {
      if (r.error) { pendingErr?.(new Error(r.error)); return; }
      if (!(window as any).google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.file')) { pendingErr?.(new Error('SIN_PERMISO_DRIVE')); return; }
      token = r.access_token;
      try { sessionStorage.setItem('mar-gtok', JSON.stringify({ t: token, exp: Date.now() + (r.expires_in - 60) * 1000 })); } catch {}
      pending?.(token);
    },
    error_callback: (e: any) => pendingErr?.(new Error(e?.type || 'login')),
  });
  try { const c = JSON.parse(sessionStorage.getItem('mar-gtok') || 'null'); if (c && c.exp > Date.now()) token = c.t; } catch {}
}

/** Pide un token. Con interactivo=false intenta sin ventana (si ya dio permiso). */
export function login(interactivo = true): Promise<string> {
  return new Promise((ok, ko) => {
    pending = ok; pendingErr = ko;
    tokenClient.requestAccessToken({ prompt: interactivo ? 'select_account' : '' });
  });
}
export const conectado = () => !!token;

/** Datos de la cuenta con la que ha entrado (nombre, correo, foto). */
export async function perfil(): Promise<{ name?: string; email?: string; picture?: string }> {
  try {
    const p = await g('https://www.googleapis.com/oauth2/v3/userinfo');
    try { localStorage.setItem('mar-email', p.email || ''); } catch {}
    return p;
  } catch { return {}; }
}

/** Al volver a abrir la web: intenta entrar sin ventana con la última cuenta usada. */
export function loginSilencioso(): Promise<string> {
  return new Promise((ok, ko) => {
    pending = ok; pendingErr = ko;
    let hint = ''; try { hint = localStorage.getItem('mar-email') || ''; } catch {}
    tokenClient.requestAccessToken({ prompt: '', login_hint: hint || undefined });
    setTimeout(() => ko(new Error('timeout')), 8000);
  });
}
export function salir() {
  try { (window as any).google?.accounts?.oauth2?.revoke(token, () => {}); sessionStorage.removeItem('mar-gtok'); } catch {}
  try { localStorage.removeItem('mar-email'); } catch {}
  token = ''; ids = null;
}

async function g(url: string, init: RequestInit = {}, reintento = true): Promise<any> {
  const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
  if (r.status === 401 && reintento) { await login(false); return g(url, init, false); }
  if (!r.ok) { const t = await r.text(); throw new Error(`Google ${r.status}: ${t.slice(0, 160)}`); }
  return r.status === 204 ? null : r.json();
}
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

/** Busca o crea la carpeta y la hoja de cálculo de gestión. */
async function preparar() {
  if (ids) return ids;
  const folder = (await buscar(NOMBRE, FOLDER)) || (await crear(NOMBRE, FOLDER));
  let sheet = await buscar(NOMBRE, 'application/vnd.google-apps.spreadsheet', folder);
  if (!sheet) {
    sheet = await crear(NOMBRE, 'application/vnd.google-apps.spreadsheet', folder);
    ids = { folder, sheet };
    const meta = await g(`${SHEETS}/${sheet}?fields=sheets.properties`);
    const first = meta.sheets[0].properties.sheetId;
    await g(`${SHEETS}/${sheet}:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: [
      { updateSheetProperties: { properties: { sheetId: first, title: 'Contratos', gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } },
      { addSheet: { properties: { title: 'Ajustes' } } },
      { repeatCell: { range: { sheetId: first, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } },
    ] }) });
    await escribir('Contratos!A1', [CAB]);
    await escribir('Ajustes!A1', [['clave', 'valor'], ...Object.entries(AJUSTES_DEF)]);
  }
  let meta = await g(`${SHEETS}/${sheet}?fields=sheets.properties`);
  ids = { folder, sheet };
  const faltan = ['Viajes', 'Gastos'].filter(t => !meta.sheets.some((x: any) => x.properties.title === t));
  if (faltan.length) {
    await g(`${SHEETS}/${sheet}:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: faltan.map(t => ({ addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } })) }) });
    meta = await g(`${SHEETS}/${sheet}?fields=sheets.properties`);
  }
  await escribir('Contratos!A1', [CAB]);
  await escribir('Viajes!A1', [CAB_VIAJE]);
  await escribir('Gastos!A1', [CAB_GASTO]);
  const tabs: Record<string, number> = {};
  meta.sheets.forEach((x: any) => (tabs[x.properties.title] = x.properties.sheetId));
  ids = { folder, sheet, sheetId: tabs.Contratos, tabs };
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

export async function getData() {
  const { folder, sheet } = await preparar();
  const filas = (await leer(`Contratos!A2:${col(CAB.length)}`)).filter(r => r[0]);
  const contratos = filas.map(r => {
    const o: any = {}; CAB.forEach((k, i) => (o[k] = r[i] ?? ''));
    NUM.forEach(k => (o[k] = Number(o[k]) || 0));
    o.fecha = String(o.fecha); o.fechaConcierto = String(o.fechaConcierto || '');
    return o;
  });
  const viajes = await filas('Viajes', CAB_VIAJE, ['alojPrecio', 'transPrecio']);
  const gastos = (await filas('Gastos', CAB_GASTO, ['base', 'ivaPct', 'deduciblePct'])).map((x: any) => ({ ...x, fecha: String(x.fecha) }));
  const ajustes: any = { ...AJUSTES_DEF };
  (await leer('Ajustes!A2:B')).forEach(([k, v]) => { if (k in ajustes) ajustes[k] = typeof AJUSTES_DEF[k] === 'number' ? Number(v) : String(v); });
  return { contratos, viajes, gastos, ajustes, hojaUrl: `https://docs.google.com/spreadsheets/d/${sheet}`, carpetaUrl: `https://drive.google.com/drive/folders/${folder}` };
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

export async function saveContract(c: any, file?: File | null) {
  await preparar();
  const filas = await leer('Contratos!A:A');
  const id = c.id || crypto.randomUUID();
  const idx = filas.findIndex((r, i) => i > 0 && r[0] === id);
  const prev = idx > 0 ? (await leer(`Contratos!A${idx + 1}:${col(CAB.length)}${idx + 1}`))[0] || [] : [];
  let pdfUrl = prev[9] || '', pdfId = prev[10] || '';
  if (file) ({ pdfUrl, pdfId } = await subirPdf(file, String(c.fecha || '').slice(0, 4) || String(new Date().getFullYear()), `${c.fechaConcierto || c.fecha} · ${c.titulo || 'Contrato'}.pdf`));
  const fila = [id, prev[1] || new Date().toISOString(), c.titulo || '', c.cliente || '', c.fecha || '', Number(c.importe) || 0, Number(c.agenciaPct) || 0,
    Number(c.ivaPct) || 0, Number(c.retencionPct) || 0, pdfUrl, pdfId, c.notas || '', c.fechaConcierto || '', c.ciudad || '', c.alojamiento || 'no', c.desplazamiento || 'no', c.cobrado || 'no', c.fechaCobro || '', c.tipo || '', c.repertorio || '', c.debut || 'no', c.clienteNif || '', c.clienteDir || '', c.clienteEmail || '', c.facNum || prev[24] || '', c.facUrl || prev[25] || '', c.facId || prev[26] || ''];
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
  await escribir('Ajustes!A1', [['clave', 'valor'], ...Object.entries(merged)]);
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

/** Sube la factura generada (PDF) a «Facturas <año>» y la enlaza al contrato. */
export async function guardaFactura(c: any, bytes: Uint8Array, num: string) {
  const file = new File([bytes], `Factura ${num} · ${c.titulo}.pdf`, { type: 'application/pdf' });
  const { pdfUrl, pdfId } = await subirPdf(file, `Facturas ${num.slice(0, 4)}`, file.name);
  return saveContract({ ...c, facNum: num, facUrl: pdfUrl, facId: pdfId });
}

/** Descarga el contenido de un archivo de Drive creado por la app. */
export async function descargar(id: string): Promise<Blob> {
  let r = await fetch(`${DRIVE}/${id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) { await login(false); r = await fetch(`${DRIVE}/${id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } }); }
  if (!r.ok) throw new Error('No se pudo descargar un archivo de Drive');
  return r.blob();
}
