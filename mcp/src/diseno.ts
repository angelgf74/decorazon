import { serializarDocumento, validarDocumento, type DocumentoDiseno, type ResultadoEdicion, type TipoEstancia } from '../../web/src/nucleo/index'
import { ErrorDeHerramienta, exigir, type ClienteDeApi } from './api'

/** Un diseño leído de la API y validado. `version` es la que se manda en `If-Match` al guardar. */
export interface DisenoAbierto { id: string; nombre: string; tipoEstancia: TipoEstancia; documento: DocumentoDiseno; version: string }

/** Una operación del núcleo sobre el documento: devuelve el documento nuevo, o un `ResultadoEdicion` si puede fallar. */
export type Cambio = (doc: DocumentoDiseno) => DocumentoDiseno | ResultadoEdicion

const NO_EXISTE = 'No existe ese diseño.'
const GUARDADO_NO_VALIDO = 'El diseño guardado no tiene un formato válido y no se puede leer ni editar desde aquí.'
const HA_CAMBIADO = 'El diseño ha cambiado mientras tanto y no se ha guardado tu cambio: puede que se esté editando en la web. Vuelve a leerlo y repite la operación.'

/** Los ids de diseño que da la API. La ruta de la API solo admite GUID: con otra cosa no hace falta preguntarle. */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** El primero y, tras un 412, uno más sobre lo que haya guardado entonces. */
const INTENTOS = 2

/** Errores de validación que se cuentan al agente; el resto se resume. */
const ERRORES_A_LA_VISTA = 5

/** Un 404 dice lo mismo sea el diseño ajeno o inexistente, y lo mismo que un id que no es un GUID. */
function sinNoEncontrado<T extends { response: Response }>(r: T): T {
  if (r.response.status === 404) throw new ErrorDeHerramienta(NO_EXISTE)
  return r
}

/**
 * Lee el diseño y lo valida. La versión sale del cuerpo y no del `ETag`, como en la web: un proxy que reescriba el
 * `ETag` (lo vuelva débil, `W/"3"`) haría que cada `If-Match` diera 412.
 */
export async function abrirDiseno(api: ClienteDeApi, id: string): Promise<DisenoAbierto> {
  if (!GUID.test(id)) throw new ErrorDeHerramienta(NO_EXISTE)
  const r = exigir(sinNoEncontrado(await api.GET('/disenos/{id}', { params: { path: { id } } })))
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

/** Lee, aplica y guarda con `If-Match`. Null si la versión ya no es la leída (412). */
async function leerCambiarYGuardar(api: ClienteDeApi, id: string, cambio: Cambio, datos: { nombre?: string }): Promise<DisenoAbierto | null> {
  const leido = await abrirDiseno(api, id)
  const documento = aplicar(cambio, leido.documento)
  // PUT reemplaza el diseño entero: siempre con nombre, tipo de estancia y contenido. El contenido viaja como objeto.
  const r = sinNoEncontrado(await api.PUT('/disenos/{id}', {
    params: { path: { id: leido.id }, header: { 'If-Match': `"${leido.version}"` } },
    body: { nombre: datos.nombre ?? leido.nombre, tipoEstancia: documento.estancia.tipo, contenido: documento as unknown as Record<string, never> },
  }))
  if (r.response.status === 412) return null
  // De la respuesta, versión y nombre; el contenido es el que se acaba de mandar.
  const guardado = exigir(r)
  return { id: guardado.id, nombre: guardado.nombre, tipoEstancia: documento.estancia.tipo, documento, version: String(guardado.version) }
}

/**
 * Lo que hace cada herramienta que cambia un diseño: lee, aplica la operación, valida y guarda con `If-Match`. Ante un
 * 412 vuelve a leer y aplica el **mismo** cambio sobre lo nuevo, una vez; así no pisa lo que se guardó entretanto.
 * Si la operación falla o lo que deja no valida, no guarda nada. Devuelve el diseño guardado, con su versión nueva.
 */
export async function editar(api: ClienteDeApi, id: string, cambio: Cambio, datos: { nombre?: string } = {}): Promise<DisenoAbierto> {
  for (let i = 0; i < INTENTOS; i++) {
    const guardado = await leerCambiarYGuardar(api, id, cambio, datos)
    if (guardado) return guardado
  }
  throw new ErrorDeHerramienta(HA_CAMBIADO)
}
