import { ErrorDeApi } from '../api/cliente'
import { crearDiseno, listarDisenos, obtenerDiseno } from '../disenos/servidor'
import { almacen } from '../editor/estado/almacen'
import {
  almacenamientoSeguro, borrarCopiasLocales, CLAVE_DESCARTADO, CLAVE_DUENO_COPIAS, CLAVE_ID_DE_SUBIDA, CLAVE_REGISTRO_ENVIADO, disenoNoVacio,
  guardarCopiaLocal, listarCopiasLocales, type CopiaListada,
  guardarDisenoLocal, leerDisenoLocal,
} from '../editor/persistencia/local'
import { anularSincronizacion, hayGuardadosEnMarcha } from '../editor/persistencia/sincronizacion'
import { redondearNumeros, serializarDocumento, validarDocumento, type DocumentoDiseno } from '../nucleo'
import { textos } from '../textos'
import { mensajeDeError } from './errores'

/**
 * El diseño anónimo de este navegador, si tiene algo dentro. El guardado puede ser más nuevo que el de esta pestaña: el
 * enlace del correo se abre en otra, y mientras tanto se puede seguir editando en la primera. Con algo de aquí sin
 * guardar, manda el de aquí.
 */
export function disenoAnonimo(): DocumentoDiseno | null {
  const e = almacen.getState()
  if (e.origen.tipo !== 'anonimo') return null
  const guardado = e.guardado === 'guardado' ? leerDisenoLocal(almacenamientoSeguro()) : null
  if (disenoNoVacio(guardado) && !mismoDiseno(guardado, e.documento)) return guardado
  return disenoNoVacio(e.documento) ? e.documento : null
}

const mismoDiseno = (a: DocumentoDiseno | null, b: DocumentoDiseno | null) =>
  a === b || (a !== null && b !== null && serializarDocumento(a) === serializarDocumento(b))

/** Descarta el diseño anónimo solo si sigue siendo `visto`: si otra pestaña lo ha cambiado, se queda y responde que no. */
export function descartarSiSigueIgual(visto: DocumentoDiseno): boolean {
  const actual = disenoAnonimo()
  if (actual !== null && !mismoDiseno(actual, visto)) {
    almacen.getState().cargar(actual)
    return false
  }
  descartarDisenoAnonimo()
  return true
}

export function descartarDisenoAnonimo(): void {
  const st = almacenamientoSeguro()
  guardarDisenoLocal(st, null)
  olvidarIdDeSubida(st)
  if (almacen.getState().origen.tipo === 'anonimo') almacen.getState().descartar()
}

// El id de subida cuando el navegador no deja guardarlo: vale mientras siga abierta la pestaña.
let idDeSubidaEnMemoria: string | null = null

function olvidarIdDeSubida(st: Storage | null): void {
  idDeSubidaEnMemoria = null
  try {
    st?.removeItem(CLAVE_ID_DE_SUBIDA)
  } catch {
    // sin acceso: no hay nada que borrar
  }
}

/**
 * El id de una subida a medias o uno nuevo, guardado antes del POST para que un reintento lo reutilice. Con `nuevo`,
 * siempre uno nuevo: tras un 409 el guardado no vale, aunque no se haya podido borrar.
 */
function idDeSubida(st: Storage | null, nuevo = false): string {
  if (!nuevo) {
    try {
      const guardado = st?.getItem(CLAVE_ID_DE_SUBIDA)
      if (guardado) return guardado
    } catch {
      // sin acceso: este intento usa un id que no se recordará
    }
  }
  const id = (nuevo ? null : idDeSubidaEnMemoria) ?? crypto.randomUUID()
  let guardado = false
  try {
    if (st) {
      st.setItem(CLAVE_ID_DE_SUBIDA, id)
      guardado = true
    }
  } catch {
    // sin espacio: queda en memoria
  }
  idDeSubidaEnMemoria = guardado ? null : id
  return id
}

// Contenido comparable: validado, redondeado y con las claves ordenadas (jsonb las reordena).
function contenidoNormalizado(dato: unknown): string | null {
  const v = validarDocumento(dato)
  if (!v.valido) return null
  const ordenar = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(ordenar)
    if (typeof x !== 'object' || x === null) return x
    return Object.fromEntries(Object.keys(x).sort().map((k) => [k, ordenar((x as Record<string, unknown>)[k])]))
  }
  return JSON.stringify(ordenar(redondearNumeros(v.documento)))
}

/**
 * Si el diseño es el que viajó con el registro y la cuenta lo tiene de verdad, borra esa marca y responde que sí.
 * Ante cualquier duda (otra cuenta, enlace caducado, sin red, error) responde que no: nunca se descarta sin certeza.
 */
export async function yaEstaEnLaCuenta(doc: DocumentoDiseno): Promise<boolean> {
  const st = almacenamientoSeguro()
  try {
    if (st === null || st.getItem(CLAVE_REGISTRO_ENVIADO) !== serializarDocumento(doc)) return false
    const buscado = contenidoNormalizado(doc)
    if (buscado === null) return false
    const primero = textos.cuenta.registro.nombrePorDefecto
    const candidatos = (await listarDisenos())
      .filter((d) => d.tipoEstancia === doc.estancia.tipo)
      .sort((a, b) => Number(b.nombre === primero) - Number(a.nombre === primero))
    const coincide = async (id: string) => contenidoNormalizado((await obtenerDiseno(id)).diseno.contenido) === buscado
    if (!(await alguno(candidatos.map((c) => c.id), coincide))) return false
    st.removeItem(CLAVE_REGISTRO_ENVIADO)
    return true
  } catch {
    return false
  }
}

const PETICIONES_A_LA_VEZ = 4

/** Prueba los ids en paralelo, unos pocos a la vez; deja de pedir en cuanto uno cumple o alguno falla. */
async function alguno(ids: string[], cumple: (id: string) => Promise<boolean>): Promise<boolean> {
  let siguiente = 0
  let encontrado = false
  let fallo = false
  const trabajar = async () => {
    while (!encontrado && !fallo && siguiente < ids.length) {
      const id = ids[siguiente++]!
      try {
        if (await cumple(id)) encontrado = true
      } catch {
        fallo = true
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(PETICIONES_A_LA_VEZ, ids.length) }, trabajar))
  return encontrado
}

/** Versión con la que el servidor crea un diseño (Diseno.Version inicial): la del diseño anónimo que se sube. */
const VERSION_DEL_ALTA = 1

export type ResultadoDeSubir = { id: string } | { error: string }

/** Sube el diseño anónimo como diseño nuevo de la cuenta; si sale bien, lo descarta del navegador. */
export async function subirDisenoAnonimo(doc: DocumentoDiseno): Promise<ResultadoDeSubir> {
  const st = almacenamientoSeguro()
  try {
    const crear = (idNuevo = false) => crearDiseno(textos.disenos.nombrePorDefecto, doc, idDeSubida(st, idNuevo))
    const d = await crear().catch((e: unknown) => {
      if (!(e instanceof ErrorDeApi && e.estado === 409)) throw e
      // 409: o el id es de otra cuenta (un alta a medias antes de cambiar de cuenta) o se llegó al límite de diseños.
      // Con un id nuevo se sale de dudas: si vuelve el 409, es el límite.
      return crear(true)
    })
    // Si lo devuelto difiere del diseño anónimo de ahora (se editó durante la subida, o es un alta anterior con
    // contenido antiguo), va como copia pendiente: al abrir el diseño, la sincronización sube el actual.
    // Lleva la versión del alta, no la devuelta: si otro sitio lo editó, al abrir sale el conflicto en vez de pisarlo.
    const actual = disenoAnonimo()
    const editado = actual !== null && contenidoNormalizado(actual) !== contenidoNormalizado(d.contenido)
    const copiado = editado && guardarCopiaLocal(st, d.id, { version: VERSION_DEL_ALTA, nombre: d.nombre, documento: actual, pendiente: true })
    // Sin copia, lo editado se queda en el diseño anónimo antes que perderse.
    if (!editado || copiado) descartarDisenoAnonimo()
    return { id: d.id }
  } catch (e) {
    // 409 también con un id nuevo: el límite de diseños. No se creó nada, el siguiente intento estrena id.
    if (e instanceof ErrorDeApi && e.estado === 409) olvidarIdDeSubida(st)
    return { error: e instanceof ErrorDeApi && e.estado === 409 ? textos.disenos.limiteConDisenoLocal : mensajeDeError(e) }
  }
}

const GUARDADOS_SIN_TERMINAR = new Set(['pendiente', 'sinConexion', 'conflicto', 'error'])

/** Algo de un diseño del servidor aún no está en el servidor: copias pendientes, el abierto sin guardar o un guardado en marcha. */
export function hayCambiosSinSubir(): boolean {
  const e = almacen.getState()
  if (e.origen.tipo === 'servidor' && GUARDADOS_SIN_TERMINAR.has(e.guardado)) return true
  if (hayGuardadosEnMarcha()) return true
  return listarCopiasLocales(almacenamientoSeguro()).some((c) => c.pendiente)
}

/** Las copias locales de la cuenta `correo` (null si aún no se sabe): sin dueño conocido o de otra cuenta, ninguna. */
export function copiasDeLaCuenta(correo: string | null): CopiaListada[] {
  const st = almacenamientoSeguro()
  try {
    const dueno = st?.getItem(CLAVE_DUENO_COPIAS) ?? null
    if (dueno === null || (correo !== null && dueno !== correo.trim().toLowerCase())) return []
  } catch {
    return []
  }
  return listarCopiasLocales(st)
}

/** Al cerrar la sesión: no queda en el navegador nada de la cuenta y el editor anónimo empieza vacío. */
export function olvidarDisenosLocales(): void {
  const st = almacenamientoSeguro()
  // Antes de borrar: un guardado que termine después no debe volver a escribir su copia.
  anularSincronizacion(almacen)
  borrarCopiasLocales(st)
  try {
    st?.removeItem(CLAVE_DUENO_COPIAS)
    st?.removeItem(CLAVE_DESCARTADO)
    st?.removeItem(CLAVE_REGISTRO_ENVIADO)
  } catch {
    // sin acceso: no hay nada que borrar
  }
  olvidarIdDeSubida(st)
  guardarDisenoLocal(st, null)
  almacen.getState().volverAAnonimo(st)
  almacen.getState().descartar()
}

/** La sesión se cerró en otra pestaña: esta deja el diseño abierto sin subir nada ni tocar el almacenamiento compartido. */
export function soltarDisenosDeLaSesion(): void {
  anularSincronizacion(almacen)
  almacen.getState().volverAAnonimo(almacenamientoSeguro())
}

/** Las copias locales son de una sola cuenta: al entrar con otra, o sin saber de cuál son, se borran. */
export function fijarDuenoDeCopias(correo: string): void {
  const st = almacenamientoSeguro()
  if (st === null) return
  const dueno = correo.trim().toLowerCase()
  try {
    if (st.getItem(CLAVE_DUENO_COPIAS) !== dueno) {
      anularSincronizacion(almacen)
      borrarCopiasLocales(st)
    }
    st.setItem(CLAVE_DUENO_COPIAS, dueno)
  } catch {
    // sin acceso: tampoco se pueden leer las copias
  }
}

/** "Nuevo diseño": vacía el editor; el diseño anónimo siguiente no debe heredar el id de subida del anterior. */
/**
 * Si abrir otro diseño en el navegador sustituiría uno con algo dentro: el del editor o, si el editor tiene
 * abierto uno de la cuenta, el que espera guardado en el navegador.
 */
export function sustituiriaDisenoAnonimo(): boolean {
  const e = almacen.getState()
  return e.origen.tipo === 'anonimo' ? disenoNoVacio(e.documento) : disenoNoVacio(leerDisenoLocal(almacenamientoSeguro()))
}

/**
 * Abre `doc` como diseño del navegador en lugar del que hubiera. Olvida una subida a medias del anterior:
 * si no, al entrar se reutilizaría su id y la copia pisaría en la cuenta el diseño que ya se subió.
 */
export function empezarAnonimoCon(doc: DocumentoDiseno): void {
  olvidarIdDeSubida(almacenamientoSeguro())
  const e = almacen.getState()
  if (e.origen.tipo !== 'anonimo') e.volverAAnonimo()
  almacen.getState().cargar(doc)
}

export function empezarDeNuevo(): void {
  olvidarIdDeSubida(almacenamientoSeguro())
  almacen.getState().descartar()
}
