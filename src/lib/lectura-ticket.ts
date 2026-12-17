// @ts-nocheck
// Lectura de un ticket ya escaneado (la misma que la demo /demo-escaner/): tres lecturas con filtros distintos,
// total y fecha por votos, datos fiscales (fiscal.ts) y dónde está cada dato en la foto para marcarlo.
// Todo en el navegador. Orientativo: no es asesoría fiscal.
import { extraer, leeQR, conQR, lector } from './ocr';
import { analizaFiscal } from './fiscal';
import { limpia } from './escaner';

export const CAMPOS = [['total','Total pagado','num'],['emisor','Comercio','text'],['fecha','Fecha','date'],['nif','NIF','text'],['numero','Nº de factura','text'],['base','Base imponible','num'],['ivaPct','IVA %','num'],['iva','Cuota de IVA','num'],['razon','Razón social','text'],['direccion','Dirección','text'],['irpfPct','IRPF %','num'],['irpf','Retención IRPF','num']];
export const eur = n => n == null ? '' : n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const Reglas = { extraer, leeQR, conQR, fiscal: analizaFiscal };
const aplicar = limpia;

function paraLeer(g) { // amplía (los tickets tienen letra pequeña), quita sombras y arrugas y deja letra negra sobre blanco
  const k = Math.max(1, Math.min(2.5, 1600 / g.width, Math.sqrt(12e6 / (g.width * g.height))));
  const o = document.createElement('canvas'); o.width = Math.round(g.width * k); o.height = Math.round(g.height * k);
  const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(g, 0, 0, o.width, o.height);
  return [aplicar(o, 'gris'), o];
}
async function qr(c) {
  if (window.BarcodeDetector) { try { for (const b of await new BarcodeDetector({ formats: ['qr_code'] }).detect(c)) { const r = Reglas.leeQR(b.rawValue); if (r) return r; } } catch {} }
  const jsQR = (await import('jsqr')).default; const H = c.height, W = c.width;
  for (const [sy, sh] of [[0, H], [H / 2, H / 2]]) {
    const k = Math.min(2, 1400 / Math.max(W, sh)), t = document.createElement('canvas'); t.width = Math.round(W * k); t.height = Math.round(sh * k);
    const x = t.getContext('2d'); x.drawImage(c, 0, sy, W, sh, 0, 0, t.width, t.height);
    const r = jsQR(x.getImageData(0, 0, t.width, t.height).data, t.width, t.height, { inversionAttempts: 'dontInvert' });
    if (r) { const d = Reglas.leeQR(r.data); if (d) return d; }
  }
  return null;
}
// Busca en qué palabras de la foto está cada dato, para marcarlo encima.
const CLAVE={total:/total|pagar/i,base:/base|subtotal/i,iva:/iva|cuota/i,ivaPct:/iva/i,nif:/nif|cif/i,numero:/n[º°o.]|factura|ticket/i,irpf:/irpf|retenci/i,irpfPct:/irpf|retenci/i};
export function cajas(lineas,c){
  const norm=s=>s.toLowerCase().replace(/[\s.\-\/]/g,''),out={};
  const fval=(k,v)=>{if(v==null||v==='')return null;if(k==='fecha'){const[a,m,d]=v.split('-');return[d+'/'+m+'/'+a,d+'-'+m+'-'+a,d+'/'+m+'/'+a.slice(2)]}
    if(['base','iva','total','irpf'].includes(k))return[eur(v).replace(/\./g,''),eur(v)];if(k==='ivaPct')return[String(v).replace('.',',')+'%'];return[String(v)]};
  for(const[k]of CAMPOS){const vs=fval(k,c[k]);if(!vs)continue;let mejor=null;
    for(const l of lineas){const lt=norm(l.text);if(!vs.some(v=>lt.includes(norm(v))))continue;
      let ws=l.words.filter(w=>vs.some(v=>norm(v).includes(norm(w.text))&&norm(w.text).length>1));
      if(k==='emisor'||!ws.length)ws=l.words;const pt=(CLAVE[k]&&CLAVE[k].test(l.text)?2:0);
      if(!mejor||pt>mejor.pt)mejor={pt,ws}}
    if(!mejor&&CLAVE[k]){const l=lineas.find(l=>CLAVE[k].test(l.text)&&/\d/.test(l.text));if(l)mejor={ws:l.words}}
    if(mejor){const b=mejor.ws.map(w=>w.bbox);out[k]={x0:Math.min(...b.map(x=>x.x0)),y0:Math.min(...b.map(x=>x.y0)),x1:Math.max(...b.map(x=>x.x1)),y1:Math.max(...b.map(x=>x.y1))}}}
  return out;
}
// Segunda pasada: corrige lo que no cuadra con las cuentas o con los tipos de IVA españoles.
function repasar(c,texto){
  const TIPOS=[0,4,5,10,21],r2=n=>Math.round(n*100)/100,cerca=(x,y)=>Math.abs(x-y)<.06;c.fix=[];
  const ret=c.irpf||0;
  if(c.base!=null&&c.iva!=null&&c.total!=null&&!cerca(c.base+c.iva-ret,c.total)){ // un número mal leído: lo deducen los otros dos
    for(const p of TIPOS.includes(c.ivaPct)?[c.ivaPct]:TIPOS.slice(1)){
      if(!ret&&cerca((c.total-c.iva)*p/100,c.iva)){c.base=r2(c.total-c.iva);c.ivaPct=p;c.fix.push('base');break}
      if(cerca(c.base*p/100,c.total+ret-c.base)){c.iva=r2(c.total+ret-c.base);c.ivaPct=p;c.fix.push('iva');break}
}}
  if(c.base&&c.iva!=null){const real=c.iva/c.base*100,cerca=TIPOS.reduce((a,t)=>Math.abs(t-real)<Math.abs(a-real)?t:a);
    if(Math.abs(cerca-real)<.6&&c.ivaPct!==cerca)c.ivaPct=cerca}
  if(c.ivaPct!=null&&!TIPOS.includes(c.ivaPct)&&!c.extranjero)c.ivaPct=null;
  if(c.total!=null&&c.base!=null&&c.iva==null&&!ret)c.iva=Math.round((c.total-c.base)*100)/100;
  if(!c.numero){const m=texto.match(/^\s*n[º°*o]\.?\s*:?\s*((?=[A-Z0-9\-\/]*\d)[A-Z0-9][A-Z0-9\-\/.]{2,20})/im);if(m)c.numero=m[1]}
  return c;
}
// Total: cada pista vota en todas las lecturas y gana el que más votos tiene. Pistas: línea «Total» (aunque el lector
// la escriba «TOTA», «DOTA»…), pago con tarjeta o efectivo, suma de los productos, base + IVA y la cuota con su %.
const TIPOS_ES=[4,10,21];
function lineasProductos(ls){ // importes de cada línea de producto: [opciones] (precio unitario o importe)
  const FUERA=/total|tota\b|base|imposab|imponib|\biva\b|\bi\.?v\.?a|cuota|entreg|cambio|canvi|targeta|tarjeta|efectiu|efectivo|visa|pagad|propina|descuento|dto|subtotal|neto|fecha|data\b|hora|mesa|caixa|caja|tel|cif|nif/i;
  const out=[];
  for(const l of ls){
    if(FUERA.test(l)||!/\p{L}{3}/u.test(l))continue;
    const a=(l.match(/(?<![\d,.])\d{1,4}[.,]\d{2}(?![\d,.])/g)||[]).map(x=>parseFloat(x.replace(',','.')));if(!a.length)continue;
    const q=l.match(/^[\s|\[l!I]*(\d{1,2})?\s/);const n=q&&q[1]&&+q[1]<20?+q[1]:1;
    if(a.length===1)out.push([a[0]]);
    else{const u=a[a.length-2],t=a[a.length-1];out.push(Math.abs(u*n-t)<.015?[t]:[...new Set([r2(u*n),t])])}}
  return out;
}
function sumasProductos(ls){
  const filas=lineasProductos(ls);if(filas.length<2||filas.length>25)return[];
  let sumas=[0];for(const f of filas){sumas=[...new Set(sumas.flatMap(s=>f.map(v=>r2(s+v))))];if(sumas.length>64)return[]}
  return sumas;
}
const r2=n=>Math.round(n*100)/100;
const digitos=v=>Math.round(v*100).toString();
const parecido=(a,b)=>{if(a===b)return 2;if(Math.abs(a.length-b.length)>1)return 0;let i=0;while(i<a.length&&a[i]===b[i])i++;
  const ra=a.slice(i+1),rb=b.slice(i+1);return ra===rb||a.slice(i)===b.slice(i+1)||a.slice(i+1)===b.slice(i)?1:0}; // una cifra cambiada, de más o de menos
function votoTotal(lecturas){
  const votos=new Map(),suma=(v,p)=>{if(v>0&&v<1e5){v=r2(v);votos.set(v,(votos.get(v)||0)+p)}};
  const nums=l=>(l.replace(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/g,' ').replace(/(\d)\s?([.,])\s(\d{2})(?!\d)/g,'$1$2$3').match(/\d{1,3}(?:[.\s]\d{3})*[.,]\d{2}(?!\d)/g)||[]).map(x=>{x=x.replace(/\s/g,'');return parseFloat(x.slice(0,-3).replace(/[.,]/g,'')+'.'+x.slice(-2))});
  const TOT=/\b(total|totale|summe|gesamt|importe|a\s*pagar|to\s*pay|amount|betrag|montant|zu\s*zahlen|endbetrag)\b|(?<![a-z])[tdi1][o0óqn][tli1][aá4][li1!|]?(?![a-z])/i,NO=/sub\s*-?total|zwischen|base|netto|\bnet\b|mwst|\biva\b|\btax\b|\bvat\b|steuer|descuento|rabatt|ahorr|puntos|art[ií]culos|uds/i;
  const PAG=/tarjeta|targeta|visa|master\s*card|maestro|karte|kartenzahlung|kontaktlos|contactless|sin\s*contacto|efectivo|efectiu|entrega|\bbar\b|\bcash\b|pagado|bezahlt|paid|\beur\b|€/i,NO_PAG=/cambio|canvi|r[üu]ckgeld|change|propina|\btip\b|devoluci/i;
  const crudos=[]; // cifras tal cual en las líneas de total y de pago (para comparar con lecturas rotas como «1595» o «15.05»)
  for(const[texto,c]of lecturas){
    const ls=texto.split('\n').map(l=>l.trim()).filter(Boolean);
    ls.forEach((l,i)=>{
      const tot=TOT.test(l)&&!NO.test(l),pag=!tot&&PAG.test(l)&&!NO_PAG.test(l)&&!NO.test(l);
      if(tot||pag){const t=l.slice(Math.max(0,l.search(tot?TOT:PAG)));(t.match(/\d[\d\s.,]{1,9}/g)||[]).forEach(x=>{const d=x.replace(/\D/g,'');if(d.length>=2)crudos.push([d,tot?2:1])})}
      if(tot){const a=nums(l),b=a.length?a:nums(ls[i+1]||'');if(b.length)suma(b[b.length-1],3)}
      else if(pag)nums(l).forEach(v=>suma(v,1));
      for(const p of TIPOS_ES){const m=l.match(new RegExp('\\b'+p+'\\s?[%x×]'));if(m)nums(l.slice(m.index+m[0].length)).forEach(a=>{if(a>0)suma(a+a*100/p,1.5)})}}); // cuota con su %: total = cuota × (100 + %) / %
    sumasProductos(ls).forEach((v,_,arr)=>suma(v,3/arr.length));
    if(c.total!=null)suma(c.total,2);
    if(c.base!=null&&c.iva!=null)suma(c.base+c.iva-(c.irpf||0),1);}
  for(const[v]of[...votos]){const d=digitos(v);for(const[x,p]of crudos){const k=parecido(d,x);if(k)suma(v,k*p*.75)}}
  return[...votos].map(([v,p])=>({v,p})).sort((a,b)=>b.p-a.p||b.v-a.v);
}
// Tercera lectura solo de la línea del total, estirada a lo ancho (los tickets la imprimen alta y estrecha) y leyendo solo números.
async function leerLineaTotal(w,img,data){
  const TOT=/(?<![a-z])(total|[tdi1][o0óqn][tli1][aá4][li1!|]?)(?![a-z])/i,NO=/sub|base|iva/i;
  const ls=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines)).filter(l=>TOT.test(l.text)&&!NO.test(l.text));if(!ls.length)return'';
  let out='';
  for(const l of ls.slice(-2)){const b=l.bbox,h=b.y1-b.y0,y0=Math.max(0,b.y0-h*.35),y1=Math.min(img.height,b.y1+h*.35),k=Math.min(3,Math.max(1.6,60/h));
    const t=document.createElement('canvas');t.width=Math.round(img.width*k*1.6);t.height=Math.round((y1-y0)*k);const x=t.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,t.width,t.height);
    x.imageSmoothingQuality='high';x.drawImage(img,0,y0,img.width,y1-y0,0,0,t.width,t.height);
    await w.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'TOALtoal0123456789,.€ '});
    out+='TOTAL '+((await w.recognize(t)).data.text.replace(/^[^\d]*/,''))+'\n'}
  await w.setParameters({tessedit_char_whitelist:''});
  return out;
}
// Fecha: igual, por votos. Solo vale si es de los últimos 2 años y no es futura; entiende 16.12.2026, 16/12/26, 2026-12-16 y 20261216T170747.
function votoFecha(lecturas){
  const hoy=new Date(),max=new Date(hoy.getFullYear(),hoy.getMonth(),hoy.getDate(),23,59),min=new Date(hoy.getFullYear()-2,hoy.getMonth(),hoy.getDate());
  const votos=new Map(),pon=(d,m,y,p)=>{if(y<100)y+=2000;const f=new Date(y,m-1,d);if(f.getMonth()!==m-1||f<min||f>max)return;const k=y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');votos.set(k,(votos.get(k)||0)+p)};
  for(const[texto,c]of lecturas){
    for(const l of texto.split('\n')){const p=/fecha|datum|date|data|fecha\s*exp/i.test(l)?3:1;let m;
      const r1=/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/g;while(m=r1.exec(l))pon(+m[1],+m[2],+m[3],p);
      const r2=/\b(20\d{2})[\-\/.\s]?(\d{2})[\-\/.]?(\d{2})(?:T?\d{4,6}|\b)/g;while(m=r2.exec(l))pon(+m[3],+m[2],+m[1],p);
      const r3=/(?<![:\d]\s?)\b(\d{1,2})[.\/]\s?(\d{2})(?=[\s.\/\-]+\d{2,4}\b|\s|$)/g;while(m=r3.exec(l)){const mm=+m[2],y=hoy.getFullYear()-(mm>hoy.getMonth()+1?1:0);pon(+m[1],mm,y,.5)}}
    if(c.fecha){const[y,mm,d]=c.fecha.split('-');pon(+d,+mm,+y,2)}}
  return[...votos].sort((a,b)=>b[1]-a[1])[0]?.[0]||'';
}
// Datos fiscales: NIF con su letra de control, razón social, dirección, territorio (IVA, IGIC o IPSI), IVA del sector y retención.
function datosFiscales(c,texto,yo=''){
  let fz=Reglas.fiscal(texto,c,yo);
  if(fz.base!=null&&fz.iva!=null&&c.total!=null&&Math.abs(fz.base+fz.iva-(fz.irpf||0)-c.total)>.06){c.base=c.iva=c.ivaPct=null;fz=Reglas.fiscal(texto,c,yo)} // no cuadran: mejor vacíos
  c.fz=fz;c.calc=[];
  if(fz.nif)c.nif=fz.nif;c.razon=fz.razonSocial;c.direccion=fz.direccion;
  for(const k of['base','iva','ivaPct','irpf','irpfPct'])if(fz[k]!=null&&c[k]!==fz[k]){if(c[k]==null)c.calc.push(k);c[k]=fz[k]}
  return c;
}

/**
 * Lee un ticket escaneado (lienzo). Devuelve los campos (con total y fecha por votos y datos fiscales),
 * la imagen leída, las cajas de cada dato sobre ella y la confianza del lector.
 * miNif = tu NIF (Ajustes), para no confundirlo con el del comercio.
 */
export async function leerTicket(hoja, miNif = '', avance = (p, t) => {}) {
  const [img, grande] = paraLeer(hoja);
  const [q, w] = await Promise.all([qr(img).catch(() => null), lector(avance)]);
  await w.setParameters({ tessedit_pageseg_mode: img.height / img.width > 1.5 ? '4' : '3', preserve_interword_spaces: '1', user_defined_dpi: '300' });
  avance(0, 'Leyendo el ticket…');
  let data = (await w.recognize(img, {}, { text: true, blocks: true })).data;
  let c = repasar(Reglas.extraer(data.text), data.text); if (q) c = Reglas.conQR(c, q);
  let opciones = [], lecs = [[data.text, c]];
  if (!q) { // el total es lo importante: segunda lectura con otro filtro y votación entre todas las pistas
    avance(0, 'Comprobando el total con otro filtro…');
    const d2 = (await w.recognize(aplicar(grande, 'bn'), {}, { text: true, blocks: true })).data, c2 = repasar(Reglas.extraer(d2.text), d2.text);
    lecs = [[data.text, c], [d2.text, c2]];
    avance(0, 'Repasando la línea del total…');
    try { const t3 = await leerLineaTotal(w, img, data) || await leerLineaTotal(w, aplicar(grande, 'bn'), d2); if (t3) lecs.push([t3, {}]); } catch {}
    opciones = votoTotal(lecs);
    if (opciones.length) {
      const t = opciones[0].v;
      if (c.total !== t && c2.total === t) { c = c2; data = d2; }
      c.total = t;
      if (c.base != null && c.iva != null && Math.abs(c.base + c.iva - (c.irpf || 0) - t) > .06 && !(c.irpf == null && c.base + c.iva > t)) { c.base = null; c.iva = null; c.ivaPct = null; }
    }
    const f = votoFecha(lecs); if (f) c.fecha = f;
  }
  c.opciones = opciones.slice(1, 4).map(o => o.v);
  if ((c.iva != null && c.iva < 0) || (c.base != null && c.total != null && c.base > c.total + .01)) { c.base = null; c.iva = null; c.ivaPct = null; } // lectura imposible
  c = datosFiscales(c, data.text, miNif);
  const lineas = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
  const bx = cajas(lineas, c), palabras = lineas.flatMap(l => l.words);
  const conf = {};
  for (const k in bx) { const b = bx[k], ws = palabras.filter(w => w.bbox.x0 >= b.x0 - 1 && w.bbox.x1 <= b.x1 + 1 && w.bbox.y0 >= b.y0 - 1 && w.bbox.y1 <= b.y1 + 1); if (ws.length) conf[k] = Math.round(ws.reduce((s, w) => s + w.confidence, 0) / ws.length); }
  return { campos: c, texto: data.text, img, cajas: bx, conf, qr: !!q };
}
