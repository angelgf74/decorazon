import { documentoNuevo, TIPOS_ESTANCIA, type DocumentoDiseno } from '../../../web/src/nucleo/index'

/**
 * La API de Decorazon en memoria, para los tests: diseños con `ETag`, `If-Match` y 412 de verdad, y `/cuentas/yo`.
 * Rechaza lo mismo que la API real, con los mismos códigos, textos y orden (`apiSimulada.test.ts`): si fuera más
 * permisiva, un test pasaría aquí y fallaría en producción. Para ampliarla, se añade una entrada a `RUTAS`; para un
 * caso concreto (un 409, un 429, un 401), `forzar`. No comprueba el token (cualquiera vale) ni el límite de peticiones:
 * `/cuentas/yo` da la cuenta que se le haya asociado al token en `cuentasPorToken` y, si no tiene, `cuenta`.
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

/** La copia de antes de sobrescribir (M-21): una por diseño. */
export interface CopiaSimulada {
  nombre: string
  tipoEstancia: string
  contenido: unknown
  version: number
  fecha: string
}

export interface CuentaSimulada { nombre: string; correo: string; esAdministrador: boolean }

export interface EstadoSimulado {
  disenos: Map<string, DisenoSimulado>
  /** La versión anterior de cada diseño, por id; los que no tienen, no están. */
  anteriores: Map<string, CopiaSimulada>
  /** Lo que se ha mandado por `POST /sugerencias`, en orden. */
  sugerencias: { texto: string; tipo: string }[]
  /** La cuenta de los tokens que no están en `cuentasPorToken`. */
  cuenta: CuentaSimulada
  /** La cuenta de cada token (el valor tal cual, sin «Bearer»), para los tests con varios tokens o varias cuentas. */
  cuentasPorToken: Map<string, CuentaSimulada>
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

export const CUENTA_SIMULADA: CuentaSimulada = { nombre: 'Ana', correo: 'ana@ejemplo.com', esAdministrador: false }

const MAXIMO_DE_DISENOS = 100
const LIMITE_DE_SUGERENCIA = 2000
const TIPOS_DE_SUGERENCIA = ['mejora', 'funcionalidad', 'error', 'pregunta', 'otra']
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
const sinRuta = () => new Response(null, { status: 404 })
const noExiste = () => mensaje('Ese diseño no existe.', 404)

function buscar(estado: EstadoSimulado, id: string): DisenoSimulado | Response {
  if (!GUID.test(id)) return sinRuta()
  return estado.disenos.get(id.toLowerCase()) ?? noExiste()
}

/** `"3"` o `3`; ausente o `*`, null (428); cualquier otra cosa, una versión que nunca coincide. */
function leerIfMatch(peticion: Request): number | null {
  let valor = (peticion.headers.get('If-Match') ?? '').trim()
  if (valor === '' || valor === '*') return null
  if (valor.length >= 2 && valor.startsWith('"') && valor.endsWith('"')) valor = valor.slice(1, -1)
  return /^\d+$/.test(valor) ? Number(valor) : 0
}

/*
 * El cuerpo de un diseño, en el orden de la API real:
 * 1. el enlace del cuerpo de ASP.NET (antes que el endpoint): JSON con tipo de contenido JSON (si no, 415) que se pueda
 *    leer como `PeticionDeDiseno` (si no, 400 «La petición no es válida.», de `PeticionesNoValidas`);
 * 2. ya en el caso de uso, `PeticionDeDiseno.Convertir`: nombre (`NombreDeDiseno`), tipo (`TipoDeEstancia`) y contenido
 *    (`ContenidoDeDiseno.Validar`), cada uno con su 400.
 */

const PETICION_NO_VALIDA = 'La petición no es válida.'
const LONGITUD_MAXIMA_DE_NUMERO = 32
const FORMATOS_ADMITIDOS = [1]
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/
const SUSTITUTO_SUELTO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

const CONTENIDO = {
  vacio: 'Falta el contenido del diseño.',
  demasiado: 'El diseño ocupa demasiado: el máximo es 1 MB.',
  noEsJson: 'El contenido del diseño no es un JSON válido.',
  noEsObjeto: 'El contenido del diseño debe ser un objeto JSON.',
  formato: 'Este formato de diseño no se admite. Recarga la página e inténtalo de nuevo.',
  faltanPartes: 'Al contenido del diseño le faltan partes: estancia, aberturas, estructura o elementos.',
  numero: 'El diseño tiene un número que no se admite: sin exponente y de 32 caracteres como mucho.',
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** El texto de cada número tal como llegó (`1e+21`, `1.0`), por objeto que lo contiene y clave: `JSON.parse` lo pierde. */
type Fuentes = WeakMap<object, Map<string, string>>

// La API mira el texto de los números; sin esto la simulada sería más permisiva sin decirlo.
if (JSON.parse('1.0', (_clave, valor, contexto?: { source?: string }) => contexto?.source ?? valor) !== '1.0') {
  throw new Error('La API simulada necesita un Node cuyo JSON.parse dé el texto de cada número (Node 22 o más).')
}

function leerJson(texto: string): { valor: unknown; fuentes: Fuentes } {
  const fuentes: Fuentes = new WeakMap()
  const valor: unknown = JSON.parse(texto, function (this: object, clave: string, v: unknown, contexto?: { source?: string }) {
    if (typeof v === 'number' && contexto?.source !== undefined) {
      const deEste = fuentes.get(this) ?? new Map<string, string>()
      fuentes.set(this, deEste.set(clave, contexto.source))
    }
    return v
  })
  return { valor, fuentes }
}

type Cuerpo = { id?: string | null; nombre?: string | null; tipoEstancia?: string | null; contenido?: unknown }
type CuerpoLeido = { cuerpo: Cuerpo; fuentes: Fuentes }
type Envoltorio = { nombre: string; tipoEstancia: string; contenido: unknown }

/** Paso 1. Un sustituto suelto no se puede leer como texto: System.Text.Json falla al enlazar el campo. */
async function enlazarCuerpo(peticion: Request): Promise<CuerpoLeido | Response> {
  const tipo = (peticion.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase()
  if (tipo !== 'application/json' && !tipo.endsWith('+json')) return new Response(null, { status: 415 })
  let leido: { valor: unknown; fuentes: Fuentes }
  try {
    leido = leerJson(await peticion.text())
  } catch {
    return mensaje(PETICION_NO_VALIDA, 400)
  }
  const cuerpo = leido.valor
  if (!esObjeto(cuerpo)) return mensaje(PETICION_NO_VALIDA, 400)
  for (const campo of ['id', 'nombre', 'tipoEstancia']) {
    const v = cuerpo[campo]
    if (v !== undefined && v !== null && (typeof v !== 'string' || SUSTITUTO_SUELTO.test(v))) return mensaje(PETICION_NO_VALIDA, 400)
  }
  if (typeof cuerpo.id === 'string' && !GUID.test(cuerpo.id)) return mensaje(PETICION_NO_VALIDA, 400)
  return { cuerpo: cuerpo as Cuerpo, fuentes: leido.fuentes }
}

/**
 * `ContenidoDeDiseno.ComprobarValores`: recorre todo el contenido y para en el primer texto o clave con el carácter nulo
 * o un sustituto suelto (no es JSON válido para jsonb) o en el primer número con exponente o de más de 32 caracteres.
 * Recorre en el orden del objeto de JS, que solo difiere del texto si hay claves que son números.
 */
function problemaDeValores(valor: unknown, fuente: string | undefined, fuentes: Fuentes): string | null {
  const textoNoAdmitido = (t: string) => t.includes('\u0000') || SUSTITUTO_SUELTO.test(t)
  if (typeof valor === 'string') return textoNoAdmitido(valor) ? CONTENIDO.noEsJson : null
  if (typeof valor === 'number') {
    return fuente === undefined || fuente.length > LONGITUD_MAXIMA_DE_NUMERO || /[eE]/.test(fuente) ? CONTENIDO.numero : null
  }
  if (typeof valor !== 'object' || valor === null) return null
  for (const [clave, hijo] of Object.entries(valor)) {
    if (!Array.isArray(valor) && textoNoAdmitido(clave)) return CONTENIDO.noEsJson
    const problema = problemaDeValores(hijo, fuentes.get(valor)?.get(clave), fuentes)
    if (problema) return problema
  }
  return null
}

/**
 * `ContenidoDeDiseno.Validar`, en su orden. El tamaño se mide sobre `JSON.stringify` del contenido, que es el texto que
 * manda `openapi-fetch`; con un cuerpo escrito a mano (`1.0`, espacios) la API mediría unos bytes más.
 */
function problemaDelContenido({ cuerpo, fuentes }: CuerpoLeido): string | null {
  const { contenido } = cuerpo
  if (contenido === undefined || contenido === null) return CONTENIDO.vacio
  if (Buffer.byteLength(JSON.stringify(contenido)) > TAMANO_MAXIMO_EN_BYTES) return CONTENIDO.demasiado
  const problema = problemaDeValores(contenido, fuentes.get(cuerpo)?.get('contenido'), fuentes)
  if (problema) return problema
  if (!esObjeto(contenido)) return CONTENIDO.noEsObjeto
  // Un número entero de 32 bits que esté en la lista: `1`, pero no `1.0` ni `"1"`.
  const formato = fuentes.get(contenido)?.get('formato')
  if (formato === undefined || !/^-?\d+$/.test(formato) || !FORMATOS_ADMITIDOS.includes(Number(formato))) return CONTENIDO.formato
  const partes = [['estancia', 'objeto'], ['aberturas', 'lista'], ['estructura', 'lista'], ['elementos', 'lista']] as const
  if (!partes.every(([parte, tipo]) => (tipo === 'objeto' ? esObjeto(contenido[parte]) : Array.isArray(contenido[parte])))) return CONTENIDO.faltanPartes
  return null
}

/** Paso 2, `PeticionDeDiseno.Convertir`: el nombre sin espacios a los lados, de 1 a 100 caracteres y sin caracteres de control. */
function convertir(leido: CuerpoLeido): Envoltorio | Response {
  const { cuerpo } = leido
  const nombre = (cuerpo.nombre ?? '').trim()
  if (nombre === '' || nombre.length > LONGITUD_MAXIMA_DEL_NOMBRE || CONTROL.test(nombre)) return mensaje('Ponle un nombre al diseño, de 100 caracteres como mucho.', 400)
  if (!(TIPOS_ESTANCIA as readonly unknown[]).includes(cuerpo.tipoEstancia)) return mensaje('El tipo de estancia debe ser dormitorio, salon, cocina, despacho o bano.', 400)
  const problema = problemaDelContenido(leido)
  if (problema) return mensaje(problema, 400)
  return { nombre, tipoEstancia: cuerpo.tipoEstancia!, contenido: cuerpo.contenido }
}

const RUTAS: { metodo: string; patron: string; manejador: Manejador }[] = [
  {
    metodo: 'GET', patron: '/cuentas/yo',
    manejador(peticion, _a, estado) {
      const [, token] = /^Bearer (\S+)$/.exec(peticion.headers.get('Authorization') ?? '') ?? []
      return Response.json((token !== undefined && estado.cuentasPorToken.get(token)) || estado.cuenta)
    },
  },

  {
    metodo: 'GET', patron: '/disenos',
    manejador: (_p, _a, estado) => Response.json([...estado.disenos.values()].map(({ contenido: _c, ...resumen }) => ({ ...resumen, fechaDeVistaPrevia: null }))),
  },

  {
    metodo: 'POST', patron: '/disenos',
    // GestionDeDisenos.CrearAsync: id vacío, Convertir, reintento (antes que el límite), límite.
    async manejador(peticion, _a, estado) {
      const leido = await enlazarCuerpo(peticion)
      if (leido instanceof Response) return leido
      const id = leido.cuerpo.id?.toLowerCase()
      if (id !== undefined && /^[0-]+$/.test(id)) return mensaje('El identificador del diseño no es válido.', 400)
      const envoltorio = convertir(leido)
      if (envoltorio instanceof Response) return envoltorio
      const ya = id !== undefined ? estado.disenos.get(id) : undefined
      if (ya) return conETag(ya, 200, { Location: `/disenos/${ya.id}` })
      if (estado.disenos.size >= MAXIMO_DE_DISENOS) return mensaje('Ya tienes 100 diseños, el máximo. Borra alguno para guardar otro.', 409)
      const nuevo = disenoSimulado({ ...envoltorio, id: id ?? crypto.randomUUID() })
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
    // Ruta, enlace del cuerpo, If-Match (428) y, en GestionDeDisenos.ActualizarAsync, 404, Convertir y versión (412).
    async manejador(peticion, { id }, estado) {
      if (!GUID.test(id)) return sinRuta()
      const leido = await enlazarCuerpo(peticion)
      if (leido instanceof Response) return leido
      const esperada = leerIfMatch(peticion)
      if (esperada === null) return mensaje('Falta la cabecera If-Match con la versión del diseño que has editado.', 428)
      const d = estado.disenos.get(id.toLowerCase())
      if (!d) return noExiste()
      const envoltorio = convertir(leido)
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
      estado.disenos.delete(d.id)
      return new Response(null, { status: 204 })
    },
  },

  {
    metodo: 'POST', patron: '/disenos/{id}/duplicar',
    // GestionDeDisenos.DuplicarAsync: existe, límite; Diseno.Duplicar pone " (copia)", versión 1 y sin enlace.
    manejador(_p, { id }, estado) {
      const d = buscar(estado, id)
      if (d instanceof Response) return d
      if (estado.disenos.size >= MAXIMO_DE_DISENOS) return mensaje('Ya tienes 100 diseños, el máximo. Borra alguno para guardar otro.', 409)
      const copia = disenoSimulado({ nombre: `${d.nombre} (copia)`, tipoEstancia: d.tipoEstancia, contenido: structuredClone(d.contenido) })
      estado.disenos.set(copia.id, copia)
      return conETag(copia, 201, { Location: `/disenos/${copia.id}` })
    },
  },

  {
    metodo: 'GET', patron: '/disenos/{id}/version-anterior',
    manejador(_p, { id }, estado) {
      const d = buscar(estado, id)
      if (d instanceof Response) return d
      // Sin copia, la API responde lo mismo que con un diseño que no existe.
      return estado.anteriores.has(d.id) ? Response.json(estado.anteriores.get(d.id)) : noExiste()
    },
  },

  {
    metodo: 'POST', patron: '/disenos/{id}/version-anterior/recuperar',
    // Ruta, If-Match (428); GestionDeDisenos.RecuperarVersionAnteriorAsync: diseño y copia (404), versión (412), intercambio.
    manejador(peticion, { id }, estado) {
      if (!GUID.test(id)) return sinRuta()
      const esperada = leerIfMatch(peticion)
      if (esperada === null) return mensaje('Falta la cabecera If-Match con la versión del diseño que tienes abierto.', 428)
      const d = estado.disenos.get(id.toLowerCase())
      const copia = estado.anteriores.get(id.toLowerCase())
      if (!d || !copia) return noExiste()
      if (d.version !== esperada) {
        return Response.json({ mensaje: 'El diseño ha cambiado en otro sitio.', version: d.version }, { status: 412, headers: { ETag: `"${d.version}"` } })
      }
      estado.anteriores.set(d.id, { nombre: d.nombre, tipoEstancia: d.tipoEstancia, contenido: d.contenido, version: d.version, fecha: ahora() })
      Object.assign(d, { nombre: copia.nombre, tipoEstancia: copia.tipoEstancia, contenido: copia.contenido, version: d.version + 1, fechaDeModificacion: ahora() })
      return conETag(d)
    },
  },

  {
    metodo: 'PUT', patron: '/disenos/{id}/enlace',
    manejador(_p, { id }, estado) {
      const d = buscar(estado, id)
      if (d instanceof Response) return d
      d.enlace ??= Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')
      return Response.json({ enlace: d.enlace })
    },
  },

  {
    metodo: 'DELETE', patron: '/disenos/{id}/enlace',
    manejador(_p, { id }, estado) {
      const d = buscar(estado, id)
      if (d instanceof Response) return d
      d.enlace = null
      return new Response(null, { status: 204 })
    },
  },

  {
    // La simulada no mira el token: con sesión, el correo se ignora. EnviarSugerencia comprueba texto y tipo, en ese orden.
    metodo: 'POST', patron: '/sugerencias',
    async manejador(peticion, _a, estado) {
      let cuerpo: unknown
      try {
        cuerpo = JSON.parse(await peticion.text())
      } catch {
        return mensaje(PETICION_NO_VALIDA, 400)
      }
      if (!esObjeto(cuerpo)) return mensaje(PETICION_NO_VALIDA, 400)
      const texto = typeof cuerpo.texto === 'string' ? cuerpo.texto.trim() : ''
      if (texto === '' || texto.length > LIMITE_DE_SUGERENCIA) return mensaje('Escribe tu sugerencia con texto normal, de 2000 caracteres como mucho.', 400)
      const tipo = cuerpo.tipo
      if (typeof tipo !== 'string' || !TIPOS_DE_SUGERENCIA.includes(tipo)) return mensaje('Elige de qué va tu sugerencia.', 400)
      estado.sugerencias.push({ texto, tipo })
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
  const estado: EstadoSimulado = {
    disenos: new Map(disenos.map((d) => [d.id, d])), anteriores: new Map(), sugerencias: [], cuenta: { ...CUENTA_SIMULADA }, cuentasPorToken: new Map(),
  }
  const peticiones: Request[] = []
  const forzadas: { metodo: string; ruta: string; respuesta: Respuesta }[] = []

  async function atender(peticion: Request): Promise<Response> {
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

  const fetchSimulado: typeof fetch = (entrada, init) => {
    const peticion = new Request(entrada, init)
    peticiones.push(peticion.clone())
    const respuesta = atender(peticion)
    // Como el fetch de verdad: si quien llama aborta (el tope de `crearCliente`), rechaza con su motivo aunque la API no
    // conteste; así una respuesta forzada que no llega nunca simula una API colgada. Se escucha la señal que llega y no
    // la del Request nuevo: esa la sigue con referencias débiles y, si pasa el recolector, el aborto no llega nunca.
    const senal = init?.signal ?? (entrada instanceof Request ? entrada.signal : null)
    if (!senal) return respuesta
    return new Promise<Response>((resolver, rechazar) => {
      if (senal.aborted) return rechazar(senal.reason)
      senal.addEventListener('abort', () => rechazar(senal.reason), { once: true })
      respuesta.then(resolver, rechazar)
    })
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
