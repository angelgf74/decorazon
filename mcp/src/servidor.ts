import http from 'node:http'
import { hostHeaderValidation, toNodeHandler } from '@modelcontextprotocol/node'
import {
  createMcpHandler,
  isLegacyRequest,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  type AuthInfo,
  type McpHandlerRequestOptions,
  type McpServerFactory,
} from '@modelcontextprotocol/server'
import { z } from 'zod'
import { crearCliente, ErrorDeHerramienta } from './api'
import type { Contexto } from './contexto'
import { registrarTodas } from './herramientas/indice'
import { claveDeCuenta, crearLimitador, LIMITES_POR_CUENTA, type LimitesPorCuenta } from './limites'
import { conCuentaDeProceso, medirProceso } from './proceso'

// Los errores de entrada de las herramientas los lee un agente que habla con una persona en español.
z.config(z.locales.es())

export const FORMA_DEL_TOKEN = /^dcz_[A-Za-z0-9_-]{43}$/

export interface Opciones {
  urlDeApi: string
  urlDeWeb: string
  hosts: string[]
  // Los valores de `Origin` admitidos (`https://claude.ai`); sin ninguno (por defecto), cualquier `Origin` se rechaza.
  origenes?: string[]
  fetchPropio?: typeof fetch
  // Tope de cada llamada a la API; por defecto, `TOPE_DE_LA_API_MS`.
  topeDeApiMs?: number
  // Lo que puede pedir cada cuenta; por defecto, `LIMITES_POR_CUENTA`.
  limites?: LimitesPorCuenta
  // El reloj con que se mide el tiempo de proceso (ms, monótono); por defecto, `performance.now()`. Para los tests.
  relojDeProceso?: () => number
}

/** Lo que dice la API del token: si vale, con el correo de su cuenta (la clave del límite); nunca va al log. */
type Comprobacion = { estado: 'valido'; correo: string } | { estado: 'rechazado' } | { estado: 'fallo' }

/** Por qué se ha rechazado una petición a /mcp, para su línea del log: una palabra fija, nunca nada de la petición. */
type Motivo =
  | 'metodo' | 'host' | 'origin' | 'sin-token' | 'token-mal-formado' | 'token-rechazado' | 'api-caida' | 'lote'
  | 'limite-a-la-vez' | 'limite-por-minuto' | 'limite-de-proceso'

// Lo que se sabe de una petición a /mcp para su línea del log. Nunca cabeceras ni cuerpos.
interface Registro {
  mcp?: string
  motivo?: Motivo
  /** Con el motivo `origin`: el host del `Origin` rechazado, si es un nombre de dominio o una IP. */
  origen?: string
}

const SIN_TOKEN = 'Hace falta un token personal de Decorazon: Authorization: Bearer dcz_… (o, sin Authorization, x-api-key: dcz_…)'
const TOKEN_RECHAZADO = 'El token no es válido o ha caducado: genera otro en Mi cuenta.'
const API_CAIDA = 'No se ha podido comprobar el token con la API de Decorazon; inténtalo más tarde.'
const DESDE_UN_NAVEGADOR = 'Este servidor MCP no atiende peticiones desde un navegador.'
const ERROR_INTERNO = 'Error interno del servidor MCP.'
const SIN_SUSCRIPCIONES = 'Este servidor MCP no admite suscripciones: no avisa de cambios.'
const SIN_LOTES = 'El servidor no admite lotes: manda las llamadas de una en una.'
const DEMASIADAS_A_LA_VEZ = 'Hay demasiadas peticiones a la vez con esta cuenta: espera a que terminen y vuelve a intentarlo.'
const demasiadasPorMinuto = (segundos: number) =>
  `Has hecho demasiadas peticiones con esta cuenta en el último minuto: espera ${segundos} s y vuelve a intentarlo.`
const demasiadoProceso = (segundos: number) =>
  `Esta cuenta ha usado demasiado tiempo de proceso en el último minuto: espera ${segundos} s y vuelve a intentarlo.`

function responderJson(res: http.ServerResponse, estado: number, cuerpo: unknown, cabeceras: Record<string, string> = {}): void {
  res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', ...cabeceras })
  res.end(JSON.stringify(cuerpo))
}

// Una línea por fallo no previsto: solo el tipo de error. Ni su mensaje ni nada de la petición, que podrían llevar datos.
// Un error que pasa por varias capas (la fábrica y `despacharSinFallos`) se apunta una sola vez.
const avisados = new WeakSet<object>()

function avisarDeError(error: unknown): void {
  if (typeof error === 'object' && error !== null) {
    if (avisados.has(error)) return
    avisados.add(error)
  }
  try {
    console.error(`Error inesperado al atender una petición (${error instanceof Error ? error.name : typeof error})`)
  } catch {
    // Sin log no se puede hacer nada más; lo que no puede pasar es que tumbe el proceso.
  }
}

// El último recurso ante un fallo no previsto: 500 si la respuesta no ha empezado, y si no, se corta. Nunca lanza.
function responderErrorInterno(res: http.ServerResponse, error: unknown): void {
  avisarDeError(error)
  try {
    if (!res.headersSent) responderJson(res, 500, { mensaje: ERROR_INTERNO })
    else res.destroy()
  } catch {
    res.destroy()
  }
}

/**
 * El token de la petición: de `Authorization: Bearer dcz_…` o, si no viene `Authorization`, de `x-api-key: dcz_…` (el
 * token tal cual, sin «Bearer»), por si un cliente no deja poner otra cabecera. Si vienen las dos, manda `Authorization`.
 */
function credencialDe(req: http.IncomingMessage): { token: string } | { motivo: 'sin-token' | 'token-mal-formado' } {
  const { authorization } = req.headers
  if (authorization !== undefined && authorization !== '') {
    const [, token] = /^Bearer (\S+)$/i.exec(authorization) ?? []
    return token !== undefined && FORMA_DEL_TOKEN.test(token) ? { token } : { motivo: 'token-mal-formado' }
  }
  const clave = req.headers['x-api-key']
  if (typeof clave === 'string' && clave !== '') return FORMA_DEL_TOKEN.test(clave) ? { token: clave } : { motivo: 'token-mal-formado' }
  return { motivo: 'sin-token' }
}

// Nombres de método y de herramienta para el log: cortos y sin espacios. Con 40 caracteres como mucho,
// un token (47) no cabe aunque un cliente lo mande como nombre.
const NOMBRE_PARA_EL_LOG = /^[\w./-]{1,40}$/

// Lo que llega del cliente y va al log pasa por un patrón estricto y un recorte, como los nombres.
const LARGO_EN_EL_LOG = 80
// Una tira de 32 caracteres de token o más: un token entero son 47 y, sin el prefijo, 43. Ninguna ruta de verdad las lleva.
const TIRA_DE_TOKEN = /[\w-]{32,}/g

/** La ruta de una petición para el log: lo que no es letra, cifra, `_`, `.`, `/` o `-` pasa a `?`, sin tiras de token y recortada. */
function rutaParaElLog(ruta: string): string {
  return ruta.replace(/[^\w./-]/g, '?').replace(TIRA_DE_TOKEN, '…').slice(0, LARGO_EN_EL_LOG)
}

const METODO_PARA_EL_LOG = /^[A-Z]{1,12}$/
const metodoParaElLog = (metodo: string | undefined) => (metodo !== undefined && METODO_PARA_EL_LOG.test(metodo) ? metodo : '?')

// Un nombre de dominio (o una IPv4) o una IPv6 entre corchetes, como los da `URL.hostname`.
const NOMBRE_DE_HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$|^\[[0-9a-f:.]+\]$/

/** El host de un `Origin`, en minúsculas y recortado, solo si es un nombre de dominio o una IP; si no, nada. */
function hostDelOrigen(origen: string): string | undefined {
  let host: string
  try {
    host = new URL(origen).hostname.toLowerCase()
  } catch {
    return undefined
  }
  return NOMBRE_DE_HOST.test(host) ? host.slice(0, LARGO_EN_EL_LOG) : undefined
}

/** Un origen de la lista, como lo manda un navegador: en minúsculas y sin barra al final. */
const normalizarOrigen = (origen: string) => origen.trim().toLowerCase().replace(/\/+$/, '')

function describir(cuerpo: unknown): string | undefined {
  if (typeof cuerpo !== 'object' || cuerpo === null) return undefined
  const { method, params } = cuerpo as { method?: unknown; params?: { name?: unknown } }
  if (typeof method !== 'string' || !NOMBRE_PARA_EL_LOG.test(method)) return undefined
  const nombre = method === 'tools/call' ? params?.name : undefined
  return typeof nombre === 'string' && NOMBRE_PARA_EL_LOG.test(nombre) ? `${method} ${nombre}` : method
}

// El servidor no guarda estado entre peticiones, así que no abre flujos largos: `subscriptions/listen` (revisión
// 2026-07-28) se contestaría por SSE y el flujo quedaría abierto en el manejador compartido, de todos los tokens, y
// con un token que ya se hubiera revocado. Se rechaza antes de llegar al SDK, con el mismo error que da a un método
// que no existe (-32601; el SDK lo manda con HTTP 404 en la revisión 2026-07-28 y con 200 en la de 2025).
function esSuscripcion(cuerpo: unknown): boolean {
  return typeof cuerpo === 'object' && cuerpo !== null && (cuerpo as { method?: unknown }).method === 'subscriptions/listen'
}

// Un lote hace muchas llamadas con una sola petición HTTP, y cada lectura o edición detecta conflictos con CPU síncrona
// en un proceso único: un lote de 100 dejaría a los demás usuarios sin atender. El SDK los admite en la revisión de 2025,
// pero los clientes no los mandan desde la 2025-06-18. Se rechazan en las dos ramas, antes de llegar al SDK.
function rechazarLote(): Response {
  return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: SIN_LOTES } }, { status: 400 })
}

function rechazarSuscripcion(cuerpo: unknown, revision2025: boolean): Response {
  const { id } = cuerpo as { id?: unknown }
  return Response.json(
    { jsonrpc: '2.0', id: typeof id === 'string' || typeof id === 'number' ? id : null, error: { code: -32601, message: SIN_SUSCRIPCIONES } },
    { status: revision2025 ? 200 : 404 },
  )
}

/**
 * El cuerpo de la petición como JSON, o undefined si no lo es. Se lee el texto (esperar no cuesta) y se mide el
 * `JSON.parse`, que con 1,9 MB (un `importar_diseno` grande) son 13 ms: se llama desde `despachar`, ya dentro de
 * `conCuentaDeProceso`, así que se cobra a la cuenta de la petición.
 */
async function leerJson(peticion: Request): Promise<unknown> {
  let texto: string
  try {
    texto = await peticion.clone().text()
  } catch {
    return undefined
  }
  try {
    return medirProceso((): unknown => JSON.parse(texto))
  } catch {
    return undefined
  }
}

function crearFabrica(opciones: Opciones): McpServerFactory {
  return (ctx) => {
    try {
      // `servidor.ts` solo llega al SDK con un token comprobado, y lo pasa en `authInfo`.
      const token = ctx.authInfo?.token
      if (!token) throw new Error('Petición sin token comprobado')
      const api = crearCliente(opciones.urlDeApi, token, opciones.fetchPropio, opciones.topeDeApiMs)
      const contexto: Contexto = { api, urlDeWeb: opciones.urlDeWeb }
      // Sin estado no hay avisos de cambios: `listChanged: false` para no anunciar lo que no se sirve.
      const servidor = new McpServer(
        { name: 'decorazon', title: 'Decorazon', version: '1.0.0' },
        { capabilities: { tools: { listChanged: false } } },
      )
      registrarTodas(servidor, contexto)
      return servidor
    } catch (error) {
      // En la revisión 2026-07-28 el SDK atrapa este error y responde su 500 sin dejar rastro: aquí queda apuntado.
      avisarDeError(error)
      throw error
    }
  }
}

// El SDK atiende la revisión de 2025 (la del saludo `initialize`, la que usan hoy los clientes) por SSE aunque se
// le pida `responseMode: 'json'`, que solo vale para la de 2026-07-28. Esa rama se sirve aquí, sin estado y con
// respuestas JSON, como describe `isLegacyRequest`.
async function servirRevision2025(fabrica: McpServerFactory, peticion: Request, opciones: McpHandlerRequestOptions): Promise<Response> {
  const servidor = await fabrica({ era: 'legacy', authInfo: opciones.authInfo, requestInfo: peticion })
  const transporte = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await servidor.connect(transporte)
  try {
    return await transporte.handleRequest(peticion, opciones)
  } finally {
    await transporte.close()
    await servidor.close()
  }
}

/**
 * Al cerrar la respuesta, una línea en el log: método, ruta (ya preparada para el log), método MCP y herramienta, estado,
 * motivo del rechazo, host del `Origin` rechazado y duración. Nunca cabeceras, cuerpos ni el token.
 */
function apuntarAlCerrar(req: http.IncomingMessage, res: http.ServerResponse, ruta: string, registro: Registro): void {
  const inicio = performance.now()
  res.once('close', () => {
    try {
      const partes = [
        metodoParaElLog(req.method), ruta, registro.mcp, res.statusCode, registro.motivo, registro.origen,
        `${Math.round(performance.now() - inicio)} ms`,
      ]
      console.log(partes.filter((parte) => parte !== undefined).join(' '))
    } catch {
      // Un oyente de evento que lanza tumbaría el proceso; perder una línea del log, no.
    }
  })
}

export function crearServidorHttp(opciones: Opciones): http.Server {
  const fabrica = crearFabrica(opciones)
  // `maxSubscriptions: 0`: además del rechazo de `despachar`, el SDK no abre ni una suscripción (la rechaza por JSON).
  const revision2026 = createMcpHandler(fabrica, { legacy: 'reject', responseMode: 'json', maxSubscriptions: 0 })
  const validarHost = hostHeaderValidation(opciones.hosts)
  const origenes = new Set((opciones.origenes ?? []).map(normalizarOrigen).filter((origen) => origen !== ''))
  const limitador = crearLimitador(opciones.limites ?? LIMITES_POR_CUENTA)
  const relojDeProceso = opciones.relojDeProceso ?? (() => performance.now())

  async function comprobarToken(token: string): Promise<Comprobacion> {
    try {
      const { response, data } = await crearCliente(opciones.urlDeApi, token, opciones.fetchPropio, opciones.topeDeApiMs).GET('/cuentas/yo')
      if (!response.ok) return { estado: response.status === 401 ? 'rechazado' : 'fallo' }
      // El correo es la clave del límite por cuenta: sin él no se puede limitar, y que falte es un fallo de la API.
      const correo: unknown = data?.correo
      return typeof correo === 'string' && correo.trim() !== '' ? { estado: 'valido', correo } : { estado: 'fallo' }
    } catch (error) {
      // Sin red o sin respuesta a tiempo (`crearCliente` lo traduce a ErrorDeHerramienta), o un 200 que no es JSON, es un
      // fallo de la API: 502. Cualquier otra cosa es un fallo no previsto y llega a `responderErrorInterno`: 500.
      if (error instanceof ErrorDeHerramienta || error instanceof SyntaxError) return { estado: 'fallo' }
      throw error
    }
  }

  async function despachar(peticion: Request, extra: McpHandlerRequestOptions | undefined, registro: Registro): Promise<Response> {
    const cuerpo = await leerJson(peticion)
    if (Array.isArray(cuerpo)) {
      registro.motivo = 'lote'
      return rechazarLote()
    }
    registro.mcp = describir(cuerpo)
    const conCuerpo: McpHandlerRequestOptions = { ...extra, ...(cuerpo !== undefined && { parsedBody: cuerpo }) }
    const revision2025 = await isLegacyRequest(peticion, cuerpo)
    if (esSuscripcion(cuerpo)) return rechazarSuscripcion(cuerpo, revision2025)
    // `responseMode: 'json'` solo vale para la revisión 2026-07-28: el SDK respondería la de 2025 (la de `initialize`)
    // por SSE. Por eso la de 2025 no llega a `createMcpHandler` (`legacy: 'reject'`) y la sirve `servirRevision2025` por JSON.
    if (revision2025) return servirRevision2025(fabrica, peticion, conCuerpo)
    return revision2026.fetch(peticion, conCuerpo)
  }

  // Lo que pase dentro del SDK (la fábrica, el transporte) acaba igual que cualquier otro fallo no previsto.
  async function despacharSinFallos(peticion: Request, extra: McpHandlerRequestOptions | undefined, registro: Registro): Promise<Response> {
    try {
      return await despachar(peticion, extra, registro)
    } catch (error) {
      avisarDeError(error)
      return Response.json({ mensaje: ERROR_INTERNO }, { status: 500 })
    }
  }

  async function atenderMcp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const registro: Registro = {}
    apuntarAlCerrar(req, res, '/mcp', registro)
    // Cada rechazo deja su motivo en el log: sin él, en la primera prueba con un cliente nuevo, un 403 de `Host` y uno de
    // `Origin`, o un 401 sin token y uno con el token rechazado, darían la misma línea.
    const rechazar = (motivo: Motivo, estado: number, mensaje: string, cabeceras?: Record<string, string>) => {
      registro.motivo = motivo
      responderJson(res, estado, { mensaje }, cabeceras)
    }

    if (req.method !== 'POST') return rechazar('metodo', 405, 'Este servidor MCP solo atiende POST.', { Allow: 'POST' })
    if (!validarHost(req, res)) {
      registro.motivo = 'host'
      return
    }
    // Los clientes MCP son programas, no páginas, y no suelen mandar `Origin`: con una que no esté en la lista de
    // orígenes (vacía por defecto), viene de un navegador. Del rechazado se apunta el host, para saber qué manda un cliente.
    const { origin } = req.headers
    if (origin !== undefined && !origenes.has(normalizarOrigen(origin))) {
      registro.origen = hostDelOrigen(origin)
      return rechazar('origin', 403, DESDE_UN_NAVEGADOR)
    }

    const credencial = credencialDe(req)
    if ('motivo' in credencial) return rechazar(credencial.motivo, 401, SIN_TOKEN, { 'WWW-Authenticate': 'Bearer' })
    const { token } = credencial
    const comprobacion = await comprobarToken(token)
    if (comprobacion.estado === 'rechazado') return rechazar('token-rechazado', 401, TOKEN_RECHAZADO, { 'WWW-Authenticate': 'Bearer' })
    if (comprobacion.estado === 'fallo') return rechazar('api-caida', 502, API_CAIDA)

    // El límite va después de la API: un token inventado no deja entradas en el limitador y uno rechazado sigue dando 401.
    // Es por cuenta (los tokens de una cuenta lo comparten); la clave es el resumen del correo, y ni él ni el correo van al log.
    const turno = await limitador.pedirTurno(claveDeCuenta(comprobacion.correo))
    if (!turno.ok) {
      const mensajes = {
        'limite-a-la-vez': DEMASIADAS_A_LA_VEZ,
        'limite-por-minuto': demasiadasPorMinuto(turno.reintentarEnS),
        'limite-de-proceso': demasiadoProceso(turno.reintentarEnS),
      }
      return rechazar(turno.motivo, 429, mensajes[turno.motivo], { 'Retry-After': String(turno.reintentarEnS) })
    }
    // El manejador de Node del SDK termina cuando ha escrito la respuesta entera (o el cliente se ha ido y la herramienta
    // ha acabado): el turno se suelta entonces, y también si lanza.
    try {
      // Si el cliente se ha ido mientras esperaba en la cola, no se atiende: el turno pasa al siguiente sin ejecutar
      // nada (la llamada se canceló), y leer el cuerpo de una petición cortada dejaría un «Error inesperado» en el log.
      if (res.destroyed) return
      const auth: AuthInfo = { token, clientId: 'decorazon', scopes: [] }
      const manejador = toNodeHandler(
        { fetch: (peticion, extra) => despacharSinFallos(peticion, extra, registro) },
        { onerror: avisarDeError },
      )
      // Lo que las herramientas midan con `medirProceso` (detectar conflictos, validar…) se le cobra a la cuenta en el momento.
      const cuenta = { reloj: relojDeProceso, cobrar: (ms: number) => turno.gastar(ms) }
      await conCuentaDeProceso(cuenta, () => manejador(Object.assign(req, { auth }), res))
    } finally {
      turno.soltar()
    }
  }

  async function atender(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // La ruta, sin `new URL`: un destino como `//a:99999/` lo hace lanzar.
    const [ruta] = (req.url ?? '/').split('?', 1)
    if (ruta === '/salud') return responderJson(res, 200, { estado: 'ok' })
    if (ruta === '/mcp') return atenderMcp(req, res)
    // También deja línea: ahí caería, por ejemplo, el descubrimiento de OAuth (`/.well-known/…`) de un cliente que lo intente.
    apuntarAlCerrar(req, res, rutaParaElLog(ruta), {})
    responderJson(res, 404, { mensaje: 'No existe esa ruta.' })
  }

  // Todo el manejo de la petición, lo síncrono y lo asíncrono, va dentro de `atender` (async): cualquier excepción
  // acaba en el `catch` y nunca en un uncaughtException ni en un rechazo sin atender, que tumbarían el proceso.
  const servidor = http.createServer((req, res) => {
    atender(req, res).catch((error: unknown) => responderErrorInterno(res, error))
  })
  servidor.on('close', () => void revision2026.close().catch(avisarDeError))
  return servidor
}
