import { isDeepStrictEqual } from 'node:util'
import { catalogoBase, serializarDocumento, validarDocumento, type DocumentoDiseno, type ResultadoEdicion, type TipoEstancia } from '../../web/src/nucleo/index'
import { ErrorDeHerramienta, exigir, type ClienteDeApi } from './api'
import { medirProceso } from './proceso'

/** Un diseño leído de la API y validado. `version` es la que se manda en `If-Match` al guardar. */
export interface DisenoAbierto { id: string; nombre: string; tipoEstancia: TipoEstancia; documento: DocumentoDiseno; version: string }

/** Lo que devuelve `editar`: el diseño guardado o, si el cambio no cambiaba nada (`cambiado: false`), el leído, sin guardar. */
export type DisenoEditado = DisenoAbierto & { cambiado: boolean }

/**
 * Una operación del núcleo sobre el documento: devuelve el documento nuevo, o un `ResultadoEdicion` si puede fallar.
 * No debe mutar el documento que recibe, pero si lo muta no se pierde: `editar` compara con lo guardado tomado antes.
 */
export type Cambio = (doc: DocumentoDiseno) => DocumentoDiseno | ResultadoEdicion

const NO_EXISTE = 'No existe ese diseño.'
const GUARDADO_NO_VALIDO = 'El diseño guardado no tiene un formato válido y no se puede leer ni editar desde aquí.'
const HA_CAMBIADO = 'El diseño ha cambiado mientras tanto y no se ha guardado tu cambio: puede que se esté editando en la web '
  + 'o que haya otras operaciones a la vez sobre el mismo diseño. Vuelve a leerlo y repite la operación; '
  + 'si lanzas varias sobre el mismo diseño, hazlas de una en una.'
const NO_SE_SABE = 'No se sabe si el cambio se ha guardado: Decorazon no ha respondido a tiempo, se ha cortado la conexión '
  + 'o ha respondido con un error del servidor. Lee el diseño antes de repetirlo, para no hacerlo dos veces.'

/** Los ids de diseño que da la API. La ruta de la API solo admite GUID: con otra cosa no hace falta preguntarle. */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Lo que cabe en un diseño que se maneja desde un agente. Detectar conflictos va en cada lectura y cada edición, con CPU
 * síncrona en un proceso que atiende a todos los usuarios, y su coste crece con lo que se superpone: medido, 1 500 muebles
 * superpuestos tardaban unos 21 s, 200 muebles con 7 000 columnas 6,8 s y una planta de 5 000 vértices 1,7 s. Con estos
 * topes no baja de un segundo: lo peor medido (3 dic 2026, en el PC de desarrollo; el servidor puede ser más lento) son
 * 100 armarios esquineros de 200 × 200 (lo que más zonas de apertura y volúmenes tiene del catálogo, con el armario y el
 * escritorio en L) en un montón, a 45 cm de una pared partida en 97 tramos con 50 puertas y 50 columnas encima: 1,1 s.
 * Sin estructura ni aberturas, de 0,1 a 0,65 s según el mueble y si van en uno o en dos montones.
 */
export const MAXIMO_DE_ELEMENTOS = 100
export const MAXIMO_DE_ESTRUCTURA = 50
export const MAXIMO_DE_ABERTURAS = 50
export const MAXIMO_DE_VERTICES = 100

/**
 * El largo de un id de mueble, abertura o pieza de estructura. `validarDocumento` no lo limita, y cada conflicto copia los
 * ids de lo que choca: con un id de 900 000 caracteres en los 50 conflictos, `leer_diseno` devolvía 45 MB.
 */
export const LARGO_MAXIMO_DE_ID = 100
/**
 * El largo del tipo de un mueble. `validarDocumento` tampoco lo limita: uno que no está en el catálogo sale también como
 * nombre del mueble, y al editarlo se compara con todo el catálogo para buscar parecidos, con un coste que crece con su largo.
 */
export const LARGO_MAXIMO_DE_TIPO = 100
/**
 * El ancho de una puerta o una ventana: el máximo de la web y de las herramientas. `validarDocumento` solo pide que quepa
 * en su pared, y la pared no tiene largo máximo; el sector que barre una puerta lleva más vértices cuanto más ancha es.
 */
export const ANCHO_MAXIMO_DE_ABERTURA = 2000

/** El primero y, tras un 412, uno más sobre lo que haya guardado entonces. */
const INTENTOS = 2

/** Errores de validación que se cuentan al agente; el resto se resume. */
const ERRORES_A_LA_VISTA = 5

/** Comprueba, sin llamar a la API, que es un id posible; si no, el diseño no existe. */
export function exigirIdDeDiseno(id: string): void {
  if (!GUID.test(id)) throw new ErrorDeHerramienta(NO_EXISTE)
}

/** Un 404 dice lo mismo sea el diseño ajeno o inexistente, y lo mismo que un id que no es un GUID. */
export function sinNoEncontrado<T extends { response: Response }>(r: T): T {
  if (r.response.status === 404) throw new ErrorDeHerramienta(NO_EXISTE)
  return r
}

/** El texto de `campo` de cada objeto de la lista; lo que no es una lista, un objeto o un texto no cuenta. */
function textosDe(lista: unknown, campo: string): string[] {
  if (!Array.isArray(lista)) return []
  return lista.flatMap((x: unknown) => {
    const valor = typeof x === 'object' && x !== null ? (x as Record<string, unknown>)[campo] : undefined
    return typeof valor === 'string' ? [valor] : []
  })
}

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/**
 * El primer mueble de un tipo del catálogo con una medida o una medida extra por encima del máximo de su tipo (los rangos
 * de `tipos.ts`), dicho para el agente. `validarDocumento` solo pide enteros positivos, e importar o un `PUT` con el token
 * aceptan cualquiera; el armario esquinero pone una hoja cada 60 cm de frente, así que sus zonas de apertura no tendrían
 * techo. Las medidas extra el núcleo ya las recorta a su rango antes de usarlas (`valorMedidaExtra`): su tope no acota
 * ningún bucle, se mira por coherencia con las herramientas, que tampoco las admiten. Por debajo del mínimo no cuesta;
 * un tipo que no está en el catálogo no entra en la detección, y lo que no es un número lo dice la validación de después.
 */
function medidaPorEncima(elementos: unknown): string | undefined {
  if (!Array.isArray(elementos)) return undefined
  for (const e of elementos) {
    if (!esObjeto(e) || typeof e.tipo !== 'string') continue
    const def = catalogoBase.get(e.tipo)
    if (!def) continue
    const mueble = `${def.genero === 'm' ? 'un' : 'una'} ${def.nombre}`
    if (esObjeto(e.medidas)) {
      for (const medida of ['ancho', 'fondo', 'alto'] as const) {
        const valor = e.medidas[medida]
        const { max } = def.medidas[medida]
        if (typeof valor === 'number' && valor > max) return `${mueble} de ${valor} cm de ${medida}; el máximo es ${max}`
      }
    }
    if (esObjeto(e.medidasExtra)) {
      for (const m of def.medidasExtra ?? []) {
        const valor = e.medidasExtra[m.clave]
        if (typeof valor === 'number' && valor > m.rango.max) return `${mueble} con la medida «${m.clave}» (${m.etiqueta}) de ${valor} cm; el máximo es ${m.rango.max}`
      }
    }
  }
  return undefined
}

/** La primera puerta o ventana más ancha que `ANCHO_MAXIMO_DE_ABERTURA`, dicha para el agente. */
function aberturaPorEncima(aberturas: unknown): string | undefined {
  if (!Array.isArray(aberturas)) return undefined
  for (const a of aberturas) {
    if (!esObjeto(a) || typeof a.ancho !== 'number' || a.ancho <= ANCHO_MAXIMO_DE_ABERTURA) continue
    const que = a.tipo === 'puerta' ? 'una puerta' : a.tipo === 'ventana' ? 'una ventana' : 'una abertura'
    return `${que} de ${a.ancho} cm de ancho; el máximo es ${ANCHO_MAXIMO_DE_ABERTURA}`
  }
  return undefined
}

/**
 * Si un contenido pasa de alguno de los topes, el detalle del primero que pasa (muebles, estructura, aberturas, vértices
 * de la planta, el largo de un id y el de un tipo de mueble, las medidas de los muebles y el ancho de las aberturas, en
 * ese orden); si cabe, undefined. No lo valida (puede no serlo): mira solo las listas, los textos y las medidas que haya.
 */
export function demasiadoGrande(contenido: unknown): string | undefined {
  const c = (typeof contenido === 'object' && contenido !== null ? contenido : {}) as { elementos?: unknown; estructura?: unknown; aberturas?: unknown; estancia?: unknown }
  const planta = typeof c.estancia === 'object' && c.estancia !== null ? (c.estancia as { planta?: unknown }).planta : undefined
  const topes: [unknown, number, string][] = [
    [c.elementos, MAXIMO_DE_ELEMENTOS, 'muebles'],
    [c.estructura, MAXIMO_DE_ESTRUCTURA, 'piezas de estructura'],
    [c.aberturas, MAXIMO_DE_ABERTURAS, 'aberturas'],
    [planta, MAXIMO_DE_VERTICES, 'vértices en la planta'],
  ]
  for (const [lista, maximo, que] of topes) {
    if (Array.isArray(lista) && lista.length > maximo) return `${lista.length} ${que}; el máximo es ${maximo}`
  }
  // Con las listas ya acotadas, recorrerlas cuesta poco.
  const id = [c.elementos, c.estructura, c.aberturas].flatMap((lista) => textosDe(lista, 'id')).find((x) => x.length > LARGO_MAXIMO_DE_ID)
  if (id !== undefined) return `un identificador de ${id.length} caracteres; el máximo es ${LARGO_MAXIMO_DE_ID}`
  const tipo = textosDe(c.elementos, 'tipo').find((x) => x.length > LARGO_MAXIMO_DE_TIPO)
  if (tipo !== undefined) return `un tipo de mueble de ${tipo.length} caracteres; el máximo es ${LARGO_MAXIMO_DE_TIPO}`
  return medidaPorEncima(c.elementos) ?? aberturaPorEncima(c.aberturas)
}

/**
 * Lee el diseño y lo valida. La versión sale del cuerpo y no del `ETag`, como en la web: un proxy que reescriba el
 * `ETag` (lo vuelva débil, `W/"3"`) haría que cada `If-Match` diera 412. Un diseño con más de `MAXIMO_DE_ELEMENTOS`
 * muebles, `MAXIMO_DE_ESTRUCTURA` piezas de estructura, `MAXIMO_DE_ABERTURAS` aberturas o `MAXIMO_DE_VERTICES` vértices en la
 * planta se rechaza antes de validarlo: todas las herramientas que leen o editan un diseño pasan por aquí.
 */
export async function abrirDiseno(api: ClienteDeApi, id: string): Promise<DisenoAbierto> {
  exigirIdDeDiseno(id)
  const r = exigir(sinNoEncontrado(await api.GET('/disenos/{id}', { params: { path: { id } } })))
  // Validar el diseño leído (5 ms con 0,8 MB) se cobra a la cuenta de la petición (`proceso.ts`).
  const documento = medirProceso(() => {
    const exceso = demasiadoGrande(r.contenido)
    if (exceso) throw new ErrorDeHerramienta(`Este diseño es demasiado grande para manejarlo desde un agente (${exceso}). Ábrelo en la web.`)
    const v = validarDocumento(r.contenido)
    if (!v.valido) throw new ErrorDeHerramienta(GUARDADO_NO_VALIDO)
    return v.documento
  })
  return { id: r.id, nombre: r.nombre, tipoEstancia: documento.estancia.tipo, documento, version: String(r.version) }
}

/**
 * Aplica el cambio y lo deja listo para guardar: tal como viajará (el JSON de `serializarDocumento`, con los números
 * redondeados, el mismo que manda la web) y validado. Un `ErrorDeHerramienta` del cambio pasa tal cual.
 */
function aplicar(cambio: Cambio, doc: DocumentoDiseno): DocumentoDiseno {
  const resultado = cambio(doc)
  let nuevo: DocumentoDiseno
  if ('ok' in resultado) {
    if (!resultado.ok) throw new ErrorDeHerramienta(resultado.motivo)
    nuevo = resultado.documento
  } else nuevo = resultado

  const v = validarDocumento(JSON.parse(serializarDocumento(nuevo)))
  if (!v.valido) {
    const resto = v.errores.length - ERRORES_A_LA_VISTA
    const errores = v.errores.slice(0, ERRORES_A_LA_VISTA).join('; ') + (resto > 0 ? `; y ${resto} más` : '')
    throw new ErrorDeHerramienta(`No se ha guardado: el cambio deja el diseño no válido (${errores}).`)
  }
  return v.documento
}

/**
 * El núcleo dice «no puedo» devolviendo el mismo documento (mover un bloqueado); la web entonces no guarda, y aquí
 * tampoco. Se compara lo que se guardaría, sin mirar el orden de las claves: jsonb no lo conserva, así que lo leído
 * y lo que rehace el núcleo (unas medidas, una posición) pueden traer las mismas claves en otro orden.
 */
function mismoContenido(nuevo: DocumentoDiseno, guardado: unknown): boolean {
  return isDeepStrictEqual(nuevo, guardado)
}

/**
 * El PUT, sin más. Los 4xx vuelven en el resultado: son un fallo limpio. Red cortada, tiempo agotado o un 5xx (nginx o
 * Cloudflare lo dan cuando la API tarda o se cae a medias) no dicen si se ha guardado: la API pudo hacerlo, y repetir a
 * ciegas, en `anadir_elemento`, pondría dos muebles.
 */
async function guardar(api: ClienteDeApi, leido: DisenoAbierto, nombre: string, documento: DocumentoDiseno) {
  let r
  try {
    // PUT reemplaza el diseño entero: siempre con nombre, tipo de estancia y contenido. El contenido viaja como objeto.
    r = await api.PUT('/disenos/{id}', {
      params: { path: { id: leido.id }, header: { 'If-Match': `"${leido.version}"` } },
      body: { nombre, tipoEstancia: documento.estancia.tipo, contenido: documento as unknown as Record<string, never> },
    })
  } catch (cause) {
    throw new ErrorDeHerramienta(NO_SE_SABE, { cause })
  }
  if (r.response.status >= 500) throw new ErrorDeHerramienta(NO_SE_SABE)
  return r
}

/** Lee, aplica y guarda con `If-Match`. Null si la versión ya no es la leída (412). */
async function leerCambiarYGuardar(api: ClienteDeApi, id: string, cambio: Cambio, datos: { nombre?: string }): Promise<DisenoEditado | null> {
  const leido = await abrirDiseno(api, id)
  const nombre = datos.nombre ?? leido.nombre
  // Copiar, aplicar, validar y comparar se cobra a la cuenta de la petición (`proceso.ts`): medido con un diseño de 0,8 MB,
  // copiarlo son 13 ms, aplicar y validar el cambio 20 y comparar 5.
  const { documento, sinCambios } = medirProceso(() => {
    // Lo guardado, antes de aplicar nada: un cambio que mute su entrada no puede falsear la comparación.
    const guardadoAntes: unknown = JSON.parse(serializarDocumento(leido.documento))
    const aplicado = aplicar(cambio, leido.documento)
    const exceso = demasiadoGrande(aplicado)
    if (exceso) throw new ErrorDeHerramienta(`No se ha guardado: el cambio dejaría el diseño demasiado grande para manejarlo desde un agente (${exceso}).`)
    return { documento: aplicado, sinCambios: nombre === leido.nombre && mismoContenido(aplicado, guardadoAntes) }
  })
  if (sinCambios) return { ...leido, cambiado: false }

  const r = sinNoEncontrado(await guardar(api, leido, nombre, documento))
  if (r.response.status === 412) return null
  // De la respuesta, versión y nombre; el contenido es el que se acaba de mandar.
  const guardado = exigir(r)
  return { id: guardado.id, nombre: guardado.nombre, tipoEstancia: documento.estancia.tipo, documento, version: String(guardado.version), cambiado: true }
}

/**
 * Lo que hace cada herramienta que cambia un diseño: lee, aplica la operación, valida y guarda con `If-Match`. Ante un
 * 412 vuelve a leer y aplica el **mismo** cambio sobre lo nuevo, una vez; así no pisa lo que se guardó entretanto.
 * Si la operación falla o lo que deja no valida, no guarda nada y lanza. Si no cambia nada (ni el documento ni el
 * nombre), tampoco guarda, pero no es un error: devuelve lo leído con `cambiado: false` y la herramienta decide qué
 * decir. Si no, devuelve el diseño guardado, con su versión nueva y `cambiado: true`.
 */
export async function editar(api: ClienteDeApi, id: string, cambio: Cambio, datos: { nombre?: string } = {}): Promise<DisenoEditado> {
  for (let i = 0; i < INTENTOS; i++) {
    const guardado = await leerCambiarYGuardar(api, id, cambio, datos)
    if (guardado) return guardado
  }
  throw new ErrorDeHerramienta(HA_CAMBIADO)
}
