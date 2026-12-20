// Lo que la app aprende de cada comercio: si corriges un gasto, la próxima vez se rellena igual.
// Se guarda solo en este dispositivo (localStorage tc-comercios).

export interface Recuerdo { concepto: string; categoria: string; ivaPct: string; n: number }
const CLAVE = 'tc-comercios', MAX = 300;
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\b(s\.?\s?l\.?u?|s\.?\s?a\.?u?|sociedad limitada|gmbh|ltd|srl|sarl|bv|inc)\b\.?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Clave del comercio: el NIF si lo hay; si no, las dos primeras palabras del nombre. */
export const claveComercio = (nif: string, emisor: string) => nif ? 'nif:' + nif.toUpperCase() : (norm(emisor).split(' ').slice(0, 4).join(' ') ? 'n:' + norm(emisor).split(' ').slice(0, 4).join(' ') : '');

function todos(): Record<string, Recuerdo> { try { return JSON.parse(localStorage.getItem(CLAVE) || '{}'); } catch { return {}; } }
export function recuerda(claves: string[]): Recuerdo | null { const t = todos(); for (const k of claves) if (k && t[k]) return t[k]; return null; }
export function aprende(claves: string[], r: Omit<Recuerdo, 'n'>) {
  const t = todos();
  for (const k of claves.filter(Boolean)) t[k] = { ...r, n: (t[k]?.n || 0) + 1 };
  const ks = Object.keys(t); if (ks.length > MAX) ks.sort((a, b) => t[a].n - t[b].n).slice(0, ks.length - MAX).forEach(k => delete t[k]);
  try { localStorage.setItem(CLAVE, JSON.stringify(t)); } catch {}
}

/** Tipo de gasto probable por el nombre o el texto del ticket (claves de CATS en /app). */
const PISTAS: [RegExp, string][] = [
  [/\b(renfe|iryo|ouigo|avlo|alsa|avanza|monbus|socibus|vueling|iberia|air ?europa|ryanair|easyjet|volotea|binter|lufthansa|klm|air ?france|ita airways|swiss|wizz|sncf|trenitalia|italo|deutsche bahn|db fernverkehr|eurostar|flixbus|blablacar|uber|cabify|bolt|free ?now|taxi|metro|emt|tmb|aeropuerto|airport|billete|boarding|tarjeta de embarque|autob[uú]s)\b/i, 'viajes'],
  [/\b(repsol|cepsa|moeve|bp|galp|shell|plenoil|ballenoil|petronor|disa|avia|esso|total ?energies|carrefour ?gas|gasolinera|estaci[oó]n de servicio|carburante|gasolina|gas[oó]leo|diesel|sin plomo|efitec|parking|aparcamiento|empark|telpark|saba|interparking|peaje|autopista|aparca|tankstelle|station[- ]service|benzina)\b/i, 'coche'],
  [/\b(h[oô]tel|hostal|hostel|pensi[oó]n|apartamento|apartamentos|airbnb|booking\.com|nh|meli[aá]|ibis|b&b|alojamiento|albergue|parador|motel|habitaci[oó]n|room|night|noche|pernoct|tasa tur[ií]stica|city tax)\b/i, 'alojamiento'],
  [/\b(restaurante?|cafeter[ií]a|caf[eé]|taberna|tasca|mes[oó]n|pizzer[ií]a|burger|mcdonald'?s|telepizza|vips|ginos|foster|starbucks|rodilla|glovo|just eat|deliveroo|comensales|mesa \d|men[uú] del d[ií]a|bistro|trattoria|brasserie|ristorante|gasthaus|pub|cervecer[ií]a)\b/i, 'comidas'],
  [/\b(movistar|vodafone|orange|digi|yoigo|jazztel|masmovil|m[aá]sm[oó]vil|pepephone|simyo|lowi|finetwork|euskaltel)\b/i, 'telefono'],
  [/\b(adobe|spotify|apple|icloud|google|microsoft|dropbox|zoom|canva|notion|wix|squarespace|godaddy|ionos|netflix|forscore|newzik|musescore|sibelius|dorico)\b/i, 'suscripciones'],
  [/\b(partitura|partituras|ediciones musicales|music ?shop|musical|boosey|b[aä]renreiter|henle|ricordi|schott|peters|imslp|thomann|casa del m[uú]sico)\b/i, 'partituras'],
  [/\b(luthier|lutier|afinaci[oó]n|afinador|reparaci[oó]n)\b/i, 'reparaciones'],
  [/\b(peluquer[ií]a|maquillaje|sephora|druni|primor|vestuario|sastrer[ií]a|tintorer[ií]a)\b/i, 'vestuario'],
  [/\b(gestor[ií]a|asesor[ií]a|asesores)\b/i, 'gestoria'],
  [/\b(fot[oó]graf[oa]|estudio de grabaci[oó]n|grabaci[oó]n)\b/i, 'grabacion'],
];
export function tipoProbable(emisor: string, texto = '') {
  for (const [re, k] of PISTAS) if (re.test(emisor)) return k;
  if (/\bbar\b/i.test(emisor)) return 'comidas';
  const t = texto.replace(/\b(apple|google|samsung)\s*pay\b/gi, ' ');
  for (const [re, k] of PISTAS) if (re.test(t)) return k;
  return '';
}
