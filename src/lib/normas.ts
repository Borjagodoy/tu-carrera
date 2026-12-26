// Guía de normas del BOE para artistas.
// Cada entrada explica en lenguaje sencillo una regla que afecta a las finanzas o al régimen
// de una persona artista, con enlace a la norma oficial. Revisar al menos cada enero
// (nuevas leyes de presupuestos, órdenes de cotización, plazos de Verifactu).

export const NORMAS_REVISADO = '26 de diciembre de 2026';

/** factura = trabaja como autónoma; nomina = la contratan como artista (relación laboral especial). */
export type Caso = 'factura' | 'nomina' | 'todos';

export interface Norma {
  titulo: string;
  texto: string;
  hacer?: string;
  caso: Caso;
  norma: string;
  url: string;
}

export interface Grupo {
  id: string;
  titulo: string;
  sub: string;
  normas: Norma[];
}

const BOE = 'https://www.boe.es/eli/es';

export const GRUPOS: Grupo[] = [
  {
    id: 'contrato',
    titulo: 'Cómo te pueden contratar',
    sub: 'Antes de firmar: con nómina o con factura.',
    normas: [
      {
        titulo: 'Con nómina tienes un contrato especial de artista',
        texto: 'Si un teatro o una productora te contrata como trabajadora, se aplica una relación laboral especial pensada para artistas: puede ser por una función, una temporada o una gira, y al terminar un contrato temporal te corresponde una indemnización.',
        hacer: 'Pide que el contrato diga el tipo de contrato, las fechas, los ensayos incluidos y la indemnización.',
        caso: 'nomina',
        norma: 'Real Decreto-ley 5/2022 (reforma la relación laboral especial de artistas)',
        url: `${BOE}/rdl/2022/03/22/5/con`,
      },
      {
        titulo: 'La norma de base de los contratos de artista',
        texto: 'Regula hoy los derechos de quien canta o actúa con contrato laboral: ensayos pagados, día y medio de descanso semanal, 30 días de vacaciones y periodo de prueba corto. Se aplica hasta el 25 de mayo de 2027, cuando la sustituye el nuevo decreto.',
        caso: 'nomina',
        norma: 'Real Decreto 1435/1985 (relación laboral especial de artistas)',
        url: `${BOE}/rd/1985/08/01/1435/con`,
      },
      {
        titulo: 'Desde mayo de 2027, nuevas reglas para tus contratos',
        texto: 'Un nuevo decreto sustituye al de 1985 a partir del 25 de mayo de 2027, también para los contratos que sigan en marcha. Entre otras cosas: plan de ensayos por escrito con un mes de antelación, la exclusividad se paga aparte, los derechos de imagen y grabación van desglosados en la nómina, los festivos trabajados llevan al menos un 75 % más y los días de viaje de una gira cuentan con alta en la Seguridad Social.',
        hacer: 'Si firmas contratos que lleguen a mayo de 2027, pide que ya recojan estas condiciones.',
        caso: 'nomina',
        norma: 'Real Decreto 607/2026 (nueva relación laboral especial de artistas)',
        url: `${BOE}/rd/2026/07/22/607`,
      },
      {
        titulo: 'Con factura trabajas como autónoma',
        texto: 'Si cobras emitiendo factura, eres trabajadora autónoma: te das de alta en Hacienda y en la Seguridad Social (RETA), y pagas tu cuota según lo que ganas.',
        hacer: 'Antes de aceptar un contrato, pregunta si te contratan con nómina o con factura: cambia el IVA, la retención y quién paga la Seguridad Social.',
        caso: 'factura',
        norma: 'Ley 20/2007, del Estatuto del trabajo autónomo',
        url: `${BOE}/l/2007/07/11/20/con`,
      },
    ],
  },
  {
    id: 'irpf',
    titulo: 'IRPF: lo que te retienen y lo que declaras',
    sub: 'Retenciones, pagos a cuenta y gastos que te restan impuestos.',
    normas: [
      {
        titulo: 'Retención del 15 %, o del 7 % si empiezas',
        texto: 'En cada factura a una empresa o institución se retiene un 15 % para Hacienda. El año en que te das de alta y los dos siguientes puedes aplicar un 7 %.',
        hacer: 'Si estás en esos tres primeros años, díselo por escrito a quien te paga para que retenga un 7 %.',
        caso: 'factura',
        norma: 'Ley 35/2006 del IRPF, artículo 101.5, y Reglamento del IRPF, artículo 95.1',
        url: `${BOE}/l/2006/11/28/35/con`,
      },
      {
        titulo: 'Retención del 7 % si ganas poco con tu arte',
        texto: 'Desde 2023, quien hace trabajos artísticos y el año anterior ingresó menos de 15.000 € por ellos (y eso fue más del 75 % de sus ingresos de trabajo) puede pedir una retención del 7 % en lugar del 15 %.',
        hacer: 'Comunícalo a quien te paga, con tus ingresos del año anterior.',
        caso: 'factura',
        norma: 'Real Decreto 31/2023 (retenciones del Estatuto del Artista)',
        url: `${BOE}/rd/2023/01/24/31`,
      },
      {
        titulo: 'Con nómina, retención mínima del 2 %',
        texto: 'Si te contratan como artista con nómina, la retención mínima bajó del 15 % al 2 %. La empresa calcula la tuya según lo que vayas a cobrar en el año.',
        caso: 'nomina',
        norma: 'Real Decreto 31/2023 (modifica el Reglamento del IRPF)',
        url: `${BOE}/rd/2023/01/24/31`,
      },
      {
        titulo: 'Puede que no tengas que presentar el modelo 130',
        texto: 'Si el año anterior al menos el 70 % de lo que facturaste llevaba retención, no estás obligada a presentar cada trimestre el pago a cuenta del IRPF (modelo 130). Desde 2027 también quedas libre si facturas menos de 85.000 € y en la renta anterior te salió a devolver al menos lo que adelantaste (Real Decreto-ley 43/2026, convalidado el 22 de diciembre de 2026).',
        hacer: 'Compruébalo con tu gestoría: si es tu caso, puedes desactivar el 130 en tu perfil.',
        caso: 'factura',
        norma: 'Reglamento del IRPF (Real Decreto 439/2007), artículo 109.2',
        url: `${BOE}/rd/2007/03/30/439/con`,
      },
      {
        titulo: 'Tus gastos de trabajo restan impuestos',
        texto: 'Clases de canto, repertorista, partituras, viajes y alojamiento por trabajo, vestuario de escena, cuota de autónomos o la gestoría se pueden descontar si tienen factura a tu nombre y están relacionados con tu actividad. Además, en estimación directa simplificada se resta un porcentaje fijo por gastos difíciles de justificar: un 5 % (máximo 2.000 €) en 2025, que pasa al 10 % (máximo 3.000 €) en 2026 por el Real Decreto-ley 43/2026.',
        hacer: 'Guarda cada gasto con su factura en «Gastos».',
        caso: 'factura',
        norma: 'Ley 35/2006 del IRPF, artículos 28 a 30',
        url: `${BOE}/l/2006/11/28/35/con`,
      },
      {
        titulo: 'Si un trabajo te llevó más de dos años',
        texto: 'Los ingresos que se generan en más de dos años (por ejemplo, una grabación o un proyecto largo cobrado de una vez) pueden tributar con una reducción del 30 %.',
        caso: 'todos',
        norma: 'Ley 35/2006 del IRPF, artículo 32',
        url: `${BOE}/l/2006/11/28/35/con`,
      },
      {
        titulo: 'Un año excepcional paga menos',
        texto: 'Desde 2025, si un año tus ingresos artísticos superan en más de un 30 % la media de los tres años anteriores, la parte que sobrepasa ese nivel tributa con una reducción del 30 % (con un límite de 150.000 €). Solo se aplica si no usas ya la reducción por ingresos de más de dos años.',
        caso: 'todos',
        norma: 'Ley 35/2006 del IRPF, disposición adicional 60.ª (añadida por la Ley 7/2024)',
        url: `${BOE}/l/2006/11/28/35/con`,
      },
    ],
  },
  {
    id: 'iva',
    titulo: 'IVA y facturas',
    sub: 'Qué IVA cobras y cómo tienen que ser tus facturas.',
    normas: [
      {
        titulo: 'IVA del 10 % cuando actúas para quien organiza el concierto',
        texto: 'Si eres persona física y actúas para un organizador de conciertos u obras de teatro (teatro, festival, ayuntamiento, asociación…), tu factura lleva un 10 % de IVA. Si facturas a través de una sociedad, o a alguien que solo hace de intermediario, es un 21 %.',
        caso: 'factura',
        norma: 'Ley 37/1992 del IVA, artículo 91 (tipo reducido para artistas)',
        url: `${BOE}/l/1992/12/28/37/con`,
      },
      {
        titulo: 'Lo que debe llevar cada factura',
        texto: 'Número correlativo, fecha, tus datos y los del cliente con NIF, descripción del servicio, base, tipo de IVA, retención y total.',
        hacer: 'Las facturas que crea la plataforma ya incluyen estos datos.',
        caso: 'factura',
        norma: 'Real Decreto 1619/2012, Reglamento de facturación',
        url: `${BOE}/rd/2012/11/30/1619/con`,
      },
      {
        titulo: 'Verifactu: facturas con programa homologado, aplazado a 2028',
        texto: 'Autónomos y sociedades tendrán que emitir sus facturas con un programa que cumpla los requisitos de Hacienda. El Real Decreto-ley 43/2026 (noviembre de 2026) ligó la fecha al calendario de la factura electrónica, lo que la lleva al 6 de octubre de 2028; antes era julio de 2027. El Congreso lo convalidó el 22 de diciembre de 2026.',
        hacer: 'No hace falta cambiar nada todavía. Antes de 2028 confirma con tu gestoría qué programa usarás para facturar.',
        caso: 'factura',
        norma: 'Real Decreto 1007/2023 (Verifactu), plazos del Real Decreto-ley 43/2026',
        url: `${BOE}/rd/2023/12/05/1007/con`,
      },
    ],
  },
  {
    id: 'ss',
    titulo: 'Seguridad Social y protección',
    sub: 'Cuota, paro, jubilación y periodos sin funciones.',
    normas: [
      {
        titulo: 'Tu cuota de autónoma depende de lo que ganas',
        texto: 'Desde 2023 la cuota se fija por tramos según tus rendimientos netos. Eliges un tramo al principio del año y la Seguridad Social lo ajusta después con tu declaración de la renta.',
        hacer: 'Si tus ingresos cambian mucho, cambia de tramo (se puede varias veces al año).',
        caso: 'factura',
        norma: 'Real Decreto-ley 13/2022 (cotización por ingresos reales)',
        url: `${BOE}/rdl/2022/07/26/13/con`,
      },
      {
        titulo: 'Cuota reducida si ganas menos de 3.000 € al año',
        texto: 'Las artistas autónomas con rendimientos netos anuales de 3.000 € o menos pueden cotizar con una base reducida y pedir pagar la cuota cada trimestre.',
        caso: 'factura',
        norma: 'Ley General de la Seguridad Social, artículo 313 bis (añadido por el Real Decreto-ley 1/2023)',
        url: `${BOE}/rdlg/2015/10/30/8/con`,
      },
      {
        titulo: 'Seguir cotizando entre contratos',
        texto: 'Si trabajas con nómina, puedes seguir de alta en los periodos sin funciones pagando tú una cuota reducida. Necesitas al menos 20 días trabajados en los 12 meses anteriores con sueldos que superen dos veces el salario mínimo mensual. Cuenta para jubilación, maternidad e incapacidad.',
        hacer: 'Se pide en la sede de la Seguridad Social (Import@ss) en cualquier momento.',
        caso: 'nomina',
        norma: 'Ley General de la Seguridad Social, artículo 249 ter',
        url: `${BOE}/rdlg/2015/10/30/8/con`,
      },
      {
        titulo: 'Paro especial para artistas',
        texto: 'Si no tienes derecho al paro normal, existe una prestación de 120 días para artistas con nómina: hace falta haber trabajado 60 días en los últimos 18 meses y 180 días cotizados en los últimos 6 años. Es compatible con cobrar derechos de autor o de imagen.',
        caso: 'nomina',
        norma: 'Real Decreto-ley 1/2023 (Estatuto del Artista: desempleo)',
        url: `${BOE}/rdl/2023/01/10/1/con`,
      },
      {
        titulo: 'Jubilada y cantando: cobras el 100 % de la pensión',
        texto: 'La pensión de jubilación es compatible con seguir cobrando por actuar o crear, con nómina o con factura. Solo se paga una cotización de solidaridad.',
        caso: 'todos',
        norma: 'Ley General de la Seguridad Social, artículo 249 quater',
        url: `${BOE}/rdlg/2015/10/30/8/con`,
      },
      {
        titulo: 'Tarifa plana al darte de alta',
        texto: 'Si te das de alta como autónoma por primera vez (o tras dos años sin estarlo), pagas una cuota reducida durante el primer año, ampliable otro año si ganas poco. Entre 2023 y 2025 fue de 80 € al mes; la cifra de 2026 depende de la Ley de Presupuestos, que aún no se ha aprobado.',
        caso: 'factura',
        norma: 'Ley 20/2007, del Estatuto del trabajo autónomo, artículo 38 ter',
        url: `${BOE}/l/2007/07/11/20/con`,
      },
    ],
  },
  {
    id: 'fuera',
    titulo: 'Si actúas fuera de España',
    sub: 'Para que no pagues dos veces por el mismo concierto.',
    normas: [
      {
        titulo: 'Lo que te retienen fuera se descuenta aquí',
        texto: 'Muchos países retienen impuestos a los artistas extranjeros en el propio concierto. Si vives en España, declaras ese ingreso aquí y te descuentas lo que ya pagaste fuera, con los límites del convenio con ese país.',
        hacer: 'Pide siempre el certificado de lo que te retuvieron y, antes de ir, un certificado de residencia fiscal en España a la Agencia Tributaria.',
        caso: 'todos',
        norma: 'Ley 35/2006 del IRPF, artículo 80 (doble imposición internacional)',
        url: `${BOE}/l/2006/11/28/35/con`,
      },
    ],
  },
  {
    id: 'derechos',
    titulo: 'Tus derechos como intérprete',
    sub: 'Lo que cobras cuando suenan tus grabaciones.',
    normas: [
      {
        titulo: 'Cobras cuando se emiten o se ponen tus grabaciones',
        texto: 'Como intérprete tienes derecho a una remuneración cuando tus grabaciones suenan en radio, televisión, plataformas o locales. Se cobra a través de una entidad de gestión (en España, AIE para intérpretes musicales).',
        hacer: 'Comprueba que estás dada de alta en la entidad y que tus discos están registrados.',
        caso: 'todos',
        norma: 'Ley de Propiedad Intelectual (Real Decreto Legislativo 1/1996), artículos 105 a 113',
        url: `${BOE}/rdlg/1996/04/12/1/con`,
      },
    ],
  },
];
