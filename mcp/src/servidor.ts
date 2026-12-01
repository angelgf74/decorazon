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

// Los errores de entrada de las herramientas los lee un agente que habla con una persona en español.
z.config(z.locales.es())

export const FORMA_DEL_TOKEN = /^dcz_[A-Za-z0-9_-]{43}$/

export interface Opciones {
  urlDeApi: string
  urlDeWeb: string
  hosts: string[]
  fetchPropio?: typeof fetch
  // Tope de cada llamada a la API; por defecto, `TOPE_DE_LA_API_MS`.
  topeDeApiMs?: number
}

type Comprobacion = 'valido' | 'rechazado' | 'fallo'

// Lo que se sabe de una petición a /mcp para su línea del log. Nunca cabeceras ni cuerpos.
interface Registro {
  mcp?: string
}

const SIN_TOKEN = 'Hace falta un token personal de Decorazon: Authorization: Bearer dcz_…'
const TOKEN_RECHAZADO = 'El token no es válido o ha caducado: genera otro en Mi cuenta.'
const API_CAIDA = 'No se ha podido comprobar el token con la API de Decorazon; inténtalo más tarde.'
const DESDE_UN_NAVEGADOR = 'Este servidor MCP no atiende peticiones desde un navegador.'
const ERROR_INTERNO = 'Error interno del servidor MCP.'
const SIN_SUSCRIPCIONES = 'Este servidor MCP no admite suscripciones: no avisa de cambios.'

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

function tokenDe(req: http.IncomingMessage): string | null {
  const [, token] = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '') ?? []
  return token !== undefined && FORMA_DEL_TOKEN.test(token) ? token : null
}

// Nombres de método y de herramienta para el log: cortos y sin espacios. Con 40 caracteres como mucho,
// un token (47) no cabe aunque un cliente lo mande como nombre.
const NOMBRE_PARA_EL_LOG = /^[\w./-]{1,40}$/

function describir(cuerpo: unknown): string | undefined {
  if (Array.isArray(cuerpo)) return 'lote'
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

function rechazarSuscripcion(cuerpo: unknown, revision2025: boolean): Response {
  const { id } = cuerpo as { id?: unknown }
  return Response.json(
    { jsonrpc: '2.0', id: typeof id === 'string' || typeof id === 'number' ? id : null, error: { code: -32601, message: SIN_SUSCRIPCIONES } },
    { status: revision2025 ? 200 : 404 },
  )
}

async function leerJson(peticion: Request): Promise<unknown> {
  try {
    return await peticion.clone().json()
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

export function crearServidorHttp(opciones: Opciones): http.Server {
  const fabrica = crearFabrica(opciones)
  // `maxSubscriptions: 0`: además del rechazo de `despachar`, el SDK no abre ni una suscripción (la rechaza por JSON).
  const revision2026 = createMcpHandler(fabrica, { legacy: 'reject', responseMode: 'json', maxSubscriptions: 0 })
  const validarHost = hostHeaderValidation(opciones.hosts)

  async function comprobarToken(token: string): Promise<Comprobacion> {
    try {
      const { response } = await crearCliente(opciones.urlDeApi, token, opciones.fetchPropio, opciones.topeDeApiMs).GET('/cuentas/yo')
      if (response.ok) return 'valido'
      return response.status === 401 ? 'rechazado' : 'fallo'
    } catch (error) {
      // Sin red o sin respuesta a tiempo (`crearCliente` lo traduce a ErrorDeHerramienta) es un fallo de la API: 502.
      // Cualquier otra cosa es un fallo no previsto y llega a `responderErrorInterno`: 500.
      if (error instanceof ErrorDeHerramienta) return 'fallo'
      throw error
    }
  }

  async function despachar(peticion: Request, extra: McpHandlerRequestOptions | undefined, registro: Registro): Promise<Response> {
    const cuerpo = await leerJson(peticion)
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
    const inicio = performance.now()
    const registro: Registro = {}
    res.once('close', () => {
      try {
        const partes = [req.method, '/mcp', registro.mcp, res.statusCode, `${Math.round(performance.now() - inicio)} ms`]
        console.log(partes.filter((parte) => parte !== undefined).join(' '))
      } catch {
        // Un oyente de evento que lanza tumbaría el proceso; perder una línea del log, no.
      }
    })

    if (req.method !== 'POST') return responderJson(res, 405, { mensaje: 'Este servidor MCP solo atiende POST.' }, { Allow: 'POST' })
    if (!validarHost(req, res)) return
    // Los clientes MCP son programas, no páginas: no mandan `Origin`. Con ella, sea cual sea, viene de un navegador.
    if (req.headers.origin !== undefined) return responderJson(res, 403, { mensaje: DESDE_UN_NAVEGADOR })

    const token = tokenDe(req)
    if (token === null) return responderJson(res, 401, { mensaje: SIN_TOKEN }, { 'WWW-Authenticate': 'Bearer' })
    const comprobacion = await comprobarToken(token)
    if (comprobacion === 'rechazado') return responderJson(res, 401, { mensaje: TOKEN_RECHAZADO }, { 'WWW-Authenticate': 'Bearer' })
    if (comprobacion === 'fallo') return responderJson(res, 502, { mensaje: API_CAIDA })

    const auth: AuthInfo = { token, clientId: 'decorazon', scopes: [] }
    const manejador = toNodeHandler(
      { fetch: (peticion, extra) => despacharSinFallos(peticion, extra, registro) },
      { onerror: avisarDeError },
    )
    await manejador(Object.assign(req, { auth }), res)
  }

  async function atender(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // La ruta, sin `new URL`: un destino como `//a:99999/` lo hace lanzar.
    const [ruta] = (req.url ?? '/').split('?', 1)
    if (ruta === '/salud') return responderJson(res, 200, { estado: 'ok' })
    if (ruta === '/mcp') return atenderMcp(req, res)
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
