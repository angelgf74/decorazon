import { isDeepStrictEqual } from 'node:util'
import { serializarDocumento, validarDocumento, type DocumentoDiseno, type ResultadoEdicion, type TipoEstancia } from '../../web/src/nucleo/index'
import { ErrorDeHerramienta, exigir, type ClienteDeApi } from './api'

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
 * Los elementos que se manejan desde un agente. Detectar conflictos va en cada lectura y cada edición, con CPU síncrona en
 * un proceso que atiende a todos los usuarios, y tarda unos 3 s con 3 300 muebles (caben en 1 MB).
 */
export const MAXIMO_DE_ELEMENTOS = 1500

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

/** Cuántos elementos trae un contenido, sin validarlo (puede no serlo); null si no trae una lista de elementos. */
export function cuantosElementos(contenido: unknown): number | null {
  const { elementos } = (typeof contenido === 'object' && contenido !== null ? contenido : {}) as { elementos?: unknown }
  return Array.isArray(elementos) ? elementos.length : null
}

/**
 * Lee el diseño y lo valida. La versión sale del cuerpo y no del `ETag`, como en la web: un proxy que reescriba el
 * `ETag` (lo vuelva débil, `W/"3"`) haría que cada `If-Match` diera 412. Un diseño con más de `MAXIMO_DE_ELEMENTOS`
 * se rechaza antes de validarlo: todas las herramientas que leen o editan un diseño pasan por aquí.
 */
export async function abrirDiseno(api: ClienteDeApi, id: string): Promise<DisenoAbierto> {
  exigirIdDeDiseno(id)
  const r = exigir(sinNoEncontrado(await api.GET('/disenos/{id}', { params: { path: { id } } })))
  const elementos = cuantosElementos(r.contenido)
  if (elementos !== null && elementos > MAXIMO_DE_ELEMENTOS) {
    throw new ErrorDeHerramienta(`Este diseño tiene demasiados elementos para manejarlo desde un agente (${elementos}; el máximo es ${MAXIMO_DE_ELEMENTOS}). Ábrelo en la web.`)
  }
  const v = validarDocumento(r.contenido)
  if (!v.valido) throw new ErrorDeHerramienta(GUARDADO_NO_VALIDO)
  return { id: r.id, nombre: r.nombre, tipoEstancia: v.documento.estancia.tipo, documento: v.documento, version: String(r.version) }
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
  // Lo guardado, antes de aplicar nada: un cambio que mute su entrada no puede falsear la comparación.
  const guardadoAntes: unknown = JSON.parse(serializarDocumento(leido.documento))
  const documento = aplicar(cambio, leido.documento)
  const nombre = datos.nombre ?? leido.nombre
  if (nombre === leido.nombre && mismoContenido(documento, guardadoAntes)) return { ...leido, cambiado: false }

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
