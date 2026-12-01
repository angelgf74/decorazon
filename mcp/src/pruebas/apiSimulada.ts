import { documentoNuevo, TIPOS_ESTANCIA, type DocumentoDiseno } from '../../../web/src/nucleo/index'

/**
 * La API de Decorazon en memoria, para los tests: diseños con `ETag`, `If-Match` y 412 de verdad, y `/cuentas/yo`.
 * Imita las respuestas y el orden de las comprobaciones de `DisenosEndpoints` (428, 404, 400, 412). Para ampliarla,
 * se añade una entrada a `RUTAS`; para un caso concreto (un 409, un 429), `forzar`.
 */

export interface DisenoSimulado {
  id: string
  nombre: string
  tipoEstancia: string
  contenido: unknown
  version: number
  enlace: string | null
  fechaDeCreacion: string
  fechaDeModificacion: string
}

export interface EstadoSimulado {
  disenos: Map<string, DisenoSimulado>
  cuenta: { nombre: string; correo: string; esAdministrador: boolean }
}

type Manejador = (peticion: Request, parametros: Record<string, string>, estado: EstadoSimulado) => Response | Promise<Response>
type Respuesta = Response | ((peticion: Request) => Response | Promise<Response>)

export interface ApiSimulada extends EstadoSimulado {
  fetch: typeof fetch
  /** Copia de cada petición recibida, en orden (con su cuerpo sin leer). */
  peticiones: Request[]
  /** `MÉTODO /ruta` de cada petición, en orden. */
  llamadas(): string[]
  /** La siguiente petición con ese método y ruta (concreta o con `{parámetros}`) recibe esta respuesta. Una por llamada. */
  forzar(metodo: string, ruta: string, respuesta: Respuesta): void
  /** Otro cliente (la web, otra herramienta) guarda el diseño: cambia su contenido y sube la versión. */
  guardarDesdeOtroSitio(id: string, cambiar: (doc: DocumentoDiseno) => DocumentoDiseno): void
}

export const CUENTA_SIMULADA = { nombre: 'Ana', correo: 'ana@ejemplo.com', esAdministrador: false }

const MAXIMO_DE_DISENOS = 100
const TAMANO_MAXIMO_EN_BYTES = 1_048_576
const LONGITUD_MAXIMA_DEL_NOMBRE = 100
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ahora = () => new Date().toISOString()

/** Un diseño guardado, con lo que no se diga por defecto: un salón de 400 × 300 vacío en su versión 1. */
export function disenoSimulado(datos: Partial<DisenoSimulado> = {}): DisenoSimulado {
  const contenido = datos.contenido ?? documentoNuevo('salon', 400, 300, 250)
  const tipo = (contenido as Partial<DocumentoDiseno>).estancia?.tipo ?? 'salon'
  return {
    id: crypto.randomUUID(), nombre: 'Salón', tipoEstancia: tipo, version: 1, enlace: null,
    fechaDeCreacion: ahora(), fechaDeModificacion: ahora(), ...datos, contenido,
  }
}

export const mensaje = (texto: string, estado: number) => Response.json({ mensaje: texto }, { status: estado })

const conETag = (d: DisenoSimulado, estado = 200, extra: Record<string, string> = {}) =>
  Response.json(d, { status: estado, headers: { ETag: `"${d.version}"`, ...extra } })

/** Como la ruta `{id:guid}` de la API: un id que no es un GUID no llega al endpoint (404 sin cuerpo). */
function buscar(estado: EstadoSimulado, id: string): DisenoSimulado | Response {
  if (!GUID.test(id)) return new Response(null, { status: 404 })
  return estado.disenos.get(id) ?? mensaje('Ese diseño no existe.', 404)
}

/** `"3"` o `3`; ausente o `*`, null (428); cualquier otra cosa, una versión que nunca coincide. */
function leerIfMatch(peticion: Request): number | null {
  let valor = (peticion.headers.get('If-Match') ?? '').trim()
  if (valor === '' || valor === '*') return null
  if (valor.length >= 2 && valor.startsWith('"') && valor.endsWith('"')) valor = valor.slice(1, -1)
  return /^\d+$/.test(valor) ? Number(valor) : 0
}

type Envoltorio = { nombre: string; tipoEstancia: string; contenido: unknown; id?: string }

/** Lo que comprueba la API del cuerpo de un diseño: nombre, tipo de estancia y contenido (objeto, con sus partes, hasta 1 MB). */
async function leerEnvoltorio(peticion: Request): Promise<Envoltorio | Response> {
  const cuerpo = (await peticion.json().catch(() => null)) as Partial<Envoltorio> | null
  const nombre = typeof cuerpo?.nombre === 'string' ? cuerpo.nombre.trim() : ''
  if (nombre === '' || nombre.length > LONGITUD_MAXIMA_DEL_NOMBRE) return mensaje('Ponle un nombre al diseño, de 100 caracteres como mucho.', 400)
  if (!(TIPOS_ESTANCIA as readonly unknown[]).includes(cuerpo?.tipoEstancia)) return mensaje('El tipo de estancia debe ser dormitorio, salon, cocina, despacho o bano.', 400)
  const contenido = cuerpo?.contenido
  if (typeof contenido !== 'object' || contenido === null || Array.isArray(contenido)) return mensaje('El contenido del diseño debe ser un objeto JSON.', 400)
  if (Buffer.byteLength(JSON.stringify(contenido)) > TAMANO_MAXIMO_EN_BYTES) return mensaje('El diseño ocupa demasiado: el máximo es 1 MB.', 400)
  if (!['estancia', 'aberturas', 'estructura', 'elementos'].every((parte) => parte in contenido)) {
    return mensaje('Al contenido del diseño le faltan partes: estancia, aberturas, estructura o elementos.', 400)
  }
  return { nombre, tipoEstancia: cuerpo!.tipoEstancia!, contenido, ...(typeof cuerpo?.id === 'string' && { id: cuerpo.id }) }
}

const RUTAS: { metodo: string; patron: string; manejador: Manejador }[] = [
  { metodo: 'GET', patron: '/cuentas/yo', manejador: (_p, _a, estado) => Response.json(estado.cuenta) },

  {
    metodo: 'GET', patron: '/disenos',
    manejador: (_p, _a, estado) => Response.json([...estado.disenos.values()].map(({ contenido: _c, ...resumen }) => ({ ...resumen, fechaDeVistaPrevia: null }))),
  },

  {
    metodo: 'POST', patron: '/disenos',
    async manejador(peticion, _a, estado) {
      const envoltorio = await leerEnvoltorio(peticion)
      if (envoltorio instanceof Response) return envoltorio
      const ya = envoltorio.id !== undefined ? estado.disenos.get(envoltorio.id) : undefined
      if (ya) return conETag(ya, 200, { Location: `/disenos/${ya.id}` })
      if (estado.disenos.size >= MAXIMO_DE_DISENOS) return mensaje('Ya tienes 100 diseños, el máximo. Borra alguno para guardar otro.', 409)
      const nuevo = disenoSimulado({ ...envoltorio, id: envoltorio.id ?? crypto.randomUUID() })
      estado.disenos.set(nuevo.id, nuevo)
      return conETag(nuevo, 201, { Location: `/disenos/${nuevo.id}` })
    },
  },

  {
    metodo: 'GET', patron: '/disenos/{id}',
    manejador(_p, { id }, estado) {
      const d = buscar(estado, id)
      return d instanceof Response ? d : conETag(d)
    },
  },

  {
    metodo: 'PUT', patron: '/disenos/{id}',
    async manejador(peticion, { id }, estado) {
      const esperada = leerIfMatch(peticion)
      if (esperada === null) return mensaje('Falta la cabecera If-Match con la versión del diseño que has editado.', 428)
      const d = buscar(estado, id)
      if (d instanceof Response) return d
      const envoltorio = await leerEnvoltorio(peticion)
      if (envoltorio instanceof Response) return envoltorio
      if (d.version !== esperada) {
        return Response.json({ mensaje: 'El diseño ha cambiado en otro sitio.', version: d.version }, { status: 412, headers: { ETag: `"${d.version}"` } })
      }
      Object.assign(d, { nombre: envoltorio.nombre, tipoEstancia: envoltorio.tipoEstancia, contenido: envoltorio.contenido, version: d.version + 1, fechaDeModificacion: ahora() })
      return conETag(d)
    },
  },

  {
    metodo: 'DELETE', patron: '/disenos/{id}',
    manejador(_p, { id }, estado) {
      const d = buscar(estado, id)
      if (d instanceof Response) return d
      estado.disenos.delete(id)
      return new Response(null, { status: 204 })
    },
  },
]

/** Los parámetros si `ruta` encaja con `patron` (`/disenos/{id}`); null si no. */
function encajar(patron: string, ruta: string): Record<string, string> | null {
  const p = patron.split('/'), r = ruta.split('/')
  if (p.length !== r.length) return null
  const parametros: Record<string, string> = {}
  for (let i = 0; i < p.length; i++) {
    const nombre = /^\{(\w+)\}$/.exec(p[i])?.[1]
    if (nombre !== undefined) parametros[nombre] = decodeURIComponent(r[i])
    else if (p[i] !== r[i]) return null
  }
  return parametros
}

export function apiSimulada(disenos: DisenoSimulado[] = []): ApiSimulada {
  const estado: EstadoSimulado = { disenos: new Map(disenos.map((d) => [d.id, d])), cuenta: { ...CUENTA_SIMULADA } }
  const peticiones: Request[] = []
  const forzadas: { metodo: string; ruta: string; respuesta: Respuesta }[] = []

  const fetchSimulado: typeof fetch = async (entrada, init) => {
    const peticion = new Request(entrada, init)
    peticiones.push(peticion.clone())
    const { pathname } = new URL(peticion.url)

    const i = forzadas.findIndex((f) => f.metodo === peticion.method && encajar(f.ruta, pathname) !== null)
    if (i >= 0) {
      const [{ respuesta }] = forzadas.splice(i, 1)
      return typeof respuesta === 'function' ? respuesta(peticion) : respuesta
    }

    for (const ruta of RUTAS) {
      const parametros = ruta.metodo === peticion.method ? encajar(ruta.patron, pathname) : null
      if (parametros) return ruta.manejador(peticion, parametros, estado)
    }
    return new Response(null, { status: 404 })
  }

  return {
    ...estado,
    fetch: fetchSimulado,
    peticiones,
    llamadas: () => peticiones.map((p) => `${p.method} ${new URL(p.url).pathname}`),
    forzar(metodo, ruta, respuesta) {
      forzadas.push({ metodo, ruta, respuesta })
    },
    guardarDesdeOtroSitio(id, cambiar) {
      const d = estado.disenos.get(id)
      if (!d) throw new Error(`La API simulada no tiene el diseño ${id}`)
      Object.assign(d, { contenido: cambiar(structuredClone(d.contenido) as DocumentoDiseno), version: d.version + 1, fechaDeModificacion: ahora() })
    },
  }
}
