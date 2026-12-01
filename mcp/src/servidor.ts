import http from 'node:http'
import { hostHeaderValidation, originValidation, toNodeHandler } from '@modelcontextprotocol/node'
import {
  createMcpHandler,
  isLegacyRequest,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  type AuthInfo,
  type McpHandlerRequestOptions,
  type McpServerFactory,
} from '@modelcontextprotocol/server'
import { crearCliente } from './api'
import type { Contexto } from './contexto'
import { registrarCuenta } from './herramientas/cuenta'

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

function responderJson(res: http.ServerResponse, estado: number, cuerpo: unknown, cabeceras: Record<string, string> = {}): void {
  res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', ...cabeceras })
  res.end(JSON.stringify(cuerpo))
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

async function leerJson(peticion: Request): Promise<unknown> {
  try {
    return await peticion.clone().json()
  } catch {
    return undefined
  }
}

function crearFabrica(opciones: Opciones): McpServerFactory {
  return (ctx) => {
    // `servidor.ts` solo llega al SDK con un token comprobado, y lo pasa en `authInfo`.
    const token = ctx.authInfo?.token
    if (!token) throw new Error('Petición sin token comprobado')
    const api = crearCliente(opciones.urlDeApi, token, opciones.fetchPropio, opciones.topeDeApiMs)
    const contexto: Contexto = { api, urlDeWeb: opciones.urlDeWeb }
    const servidor = new McpServer({ name: 'decorazon', title: 'Decorazon', version: '1.0.0' })
    registrarCuenta(servidor, contexto)
    return servidor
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
  const revision2026 = createMcpHandler(fabrica, { legacy: 'reject', responseMode: 'json' })
  const validarHost = hostHeaderValidation(opciones.hosts)
  const validarOrigen = originValidation(opciones.hosts)

  async function comprobarToken(token: string): Promise<Comprobacion> {
    try {
      const { response } = await crearCliente(opciones.urlDeApi, token, opciones.fetchPropio, opciones.topeDeApiMs).GET('/cuentas/yo')
      if (response.ok) return 'valido'
      return response.status === 401 ? 'rechazado' : 'fallo'
    } catch {
      return 'fallo'
    }
  }

  async function despachar(peticion: Request, extra: McpHandlerRequestOptions | undefined, registro: Registro): Promise<Response> {
    const cuerpo = await leerJson(peticion)
    registro.mcp = describir(cuerpo)
    const conCuerpo: McpHandlerRequestOptions = { ...extra, ...(cuerpo !== undefined && { parsedBody: cuerpo }) }
    // `responseMode: 'json'` solo vale para la revisión 2026-07-28: el SDK respondería la de 2025 (la de `initialize`)
    // por SSE. Por eso la de 2025 no llega a `createMcpHandler` (`legacy: 'reject'`) y la sirve `servirRevision2025` por JSON.
    if (await isLegacyRequest(peticion, cuerpo)) return servirRevision2025(fabrica, peticion, conCuerpo)
    return revision2026.fetch(peticion, conCuerpo)
  }

  async function atenderMcp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const inicio = performance.now()
    const registro: Registro = {}
    res.once('close', () => {
      const partes = [req.method, '/mcp', registro.mcp, res.statusCode, `${Math.round(performance.now() - inicio)} ms`]
      console.log(partes.filter((parte) => parte !== undefined).join(' '))
    })

    if (req.method !== 'POST') return responderJson(res, 405, { mensaje: 'Este servidor MCP solo atiende POST.' }, { Allow: 'POST' })
    if (!validarHost(req, res) || !validarOrigen(req, res)) return

    const token = tokenDe(req)
    if (token === null) return responderJson(res, 401, { mensaje: SIN_TOKEN }, { 'WWW-Authenticate': 'Bearer' })
    const comprobacion = await comprobarToken(token)
    if (comprobacion === 'rechazado') return responderJson(res, 401, { mensaje: TOKEN_RECHAZADO }, { 'WWW-Authenticate': 'Bearer' })
    if (comprobacion === 'fallo') return responderJson(res, 502, { mensaje: API_CAIDA })

    const auth: AuthInfo = { token, clientId: 'decorazon', scopes: [] }
    const manejador = toNodeHandler(
      { fetch: (peticion, extra) => despachar(peticion, extra, registro) },
      { onerror: (error) => console.error(`Error al atender /mcp: ${error.name}`) },
    )
    await manejador(Object.assign(req, { auth }), res)
  }

  const servidor = http.createServer((req, res) => {
    const ruta = new URL(req.url ?? '/', 'http://localhost').pathname
    if (ruta === '/salud') return responderJson(res, 200, { estado: 'ok' })
    if (ruta === '/mcp') {
      return void atenderMcp(req, res).catch((error: unknown) => {
        console.error(`Error al atender /mcp: ${error instanceof Error ? error.name : 'desconocido'}`)
        if (!res.headersSent) responderJson(res, 500, { mensaje: 'Error interno del servidor MCP.' })
        else res.destroy()
      })
    }
    responderJson(res, 404, { mensaje: 'No existe esa ruta.' })
  })
  servidor.on('close', () => void revision2026.close())
  return servidor
}
