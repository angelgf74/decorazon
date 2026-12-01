import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { crearServidorHttp, type Opciones } from './servidor'

const TOKEN = `dcz_${randomBytes(32).toString('base64url')}`
const URL_DE_API = 'https://api.prueba'
const CUENTA = { nombre: 'Ana Pérez', correo: 'ana@ejemplo.com', esAdministrador: false }

type Responder = (peticion: Request) => Response | Promise<Response>

// La API de Decorazon simulada: apunta cada petición y responde con `responder`.
function apiSimulada(responder: Responder) {
  const peticiones: Request[] = []
  const fetchPropio = vi.fn<typeof fetch>(async (entrada, init) => {
    const peticion = new Request(entrada, init)
    peticiones.push(peticion)
    return responder(peticion)
  })
  return { fetchPropio, peticiones }
}

const cuentaValida: Responder = (peticion) =>
  new URL(peticion.url).pathname === '/cuentas/yo' ? Response.json(CUENTA) : new Response(null, { status: 404 })

// Una API colgada: no contesta nunca, y como `fetch`, se rinde cuando se aborta la señal de la petición.
const sinRespuesta: Responder = (peticion) =>
  new Promise((_resolver, rechazar) => peticion.signal.addEventListener('abort', () => rechazar(peticion.signal.reason), { once: true }))

const TOPE_CORTO_MS = 50

const servidores: Server[] = []
let consola: MockInstance[] = []

beforeEach(() => {
  // Se captura todo lo que se escribe en el log, para comprobarlo y para que la salida de los tests quede limpia.
  consola = (['log', 'info', 'warn', 'error', 'debug'] as const).map((metodo) => vi.spyOn(console, metodo).mockImplementation(() => {}))
})

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(servidores.splice(0).map(async (servidor) => {
    servidor.closeAllConnections()
    servidor.close()
    await once(servidor, 'close')
  }))
})

function lineasDelLog(): string[] {
  return consola.flatMap((espia) => espia.mock.calls.map((argumentos) => argumentos.map(String).join(' ')))
}

async function arrancar(opciones: Partial<Opciones> & Pick<Opciones, 'fetchPropio'>): Promise<string> {
  const servidor = crearServidorHttp({
    urlDeApi: URL_DE_API,
    urlDeWeb: 'https://web.prueba',
    hosts: ['localhost', '127.0.0.1'],
    ...opciones,
  })
  servidores.push(servidor)
  servidor.listen(0, '127.0.0.1')
  await once(servidor, 'listening')
  return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
}

const CABECERAS_MCP = {
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
}

// Una petición JSON-RPC de la revisión de 2025 (la del saludo `initialize`), que es la que usan hoy los clientes.
function mcp(url: string, cuerpo: unknown, cabeceras: Record<string, string> = {}): Promise<Response> {
  return fetch(`${url}/mcp`, {
    method: 'POST',
    headers: { ...CABECERAS_MCP, Authorization: `Bearer ${TOKEN}`, 'MCP-Protocol-Version': '2025-11-25', ...cabeceras },
    body: JSON.stringify(cuerpo),
  })
}

interface ResultadoMcp {
  tools: { name: string }[]
  content: { type: string; text: string }[]
  isError?: boolean
}

async function resultadoDe(respuesta: Response): Promise<ResultadoMcp> {
  return ((await respuesta.json()) as { result: ResultadoMcp }).result
}

const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'prueba', version: '1.0.0' } },
}
const TOOLS_LIST = { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }
const LLAMAR_MI_CUENTA = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'mi_cuenta', arguments: {} } }

describe('GET /salud', () => {
  it('responde 200', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await fetch(`${url}/salud`)

    expect(respuesta.status).toBe(200)
  })
})

describe('autenticación de POST /mcp', () => {
  it.each([
    ['sin Authorization', undefined],
    ['con Bearer abc', 'Bearer abc'],
    ['con un JWT', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJh'],
  ])('%s responde 401 con WWW-Authenticate: Bearer sin llamar a la API', async (_caso, autorizacion) => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await fetch(`${url}/mcp`, {
      method: 'POST',
      headers: { ...CABECERAS_MCP, ...(autorizacion && { Authorization: autorizacion }) },
      body: JSON.stringify(INITIALIZE),
    })

    expect(respuesta.status).toBe(401)
    expect(respuesta.headers.get('www-authenticate')).toBe('Bearer')
    expect(await respuesta.json()).toEqual({ mensaje: expect.any(String) })
    expect(fetchPropio).not.toHaveBeenCalled()
  })

  it('comprueba el token con GET /cuentas/yo y responde 401 si la API lo rechaza', async () => {
    const { fetchPropio, peticiones } = apiSimulada(() => new Response(null, { status: 401 }))
    const url = await arrancar({ fetchPropio })

    const respuesta = await mcp(url, INITIALIZE)

    expect(respuesta.status).toBe(401)
    expect(respuesta.headers.get('www-authenticate')).toBe('Bearer')
    expect(peticiones).toHaveLength(1)
    expect(peticiones[0].method).toBe('GET')
    expect(peticiones[0].url).toBe(`${URL_DE_API}/cuentas/yo`)
    expect(peticiones[0].headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })

  it.each([
    ['la API responde 500', () => apiSimulada(() => new Response(null, { status: 500 }))],
    ['no hay red con la API', () => apiSimulada(() => { throw new TypeError('fetch failed') })],
    ['la API no responde a tiempo', () => apiSimulada(sinRespuesta)],
  ])('si %s, responde 502 con un mensaje que no lleva el token', async (_caso, simular) => {
    const { fetchPropio } = simular()
    const url = await arrancar({ fetchPropio, topeDeApiMs: TOPE_CORTO_MS })

    const respuesta = await mcp(url, INITIALIZE)

    expect(respuesta.status).toBe(502)
    const texto = await respuesta.text()
    expect(JSON.parse(texto)).toEqual({ mensaje: expect.any(String) })
    expect(texto).not.toContain(TOKEN)
  })
})

describe('MCP con un token válido', () => {
  it('initialize, de la revisión de 2025, responde por JSON', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await mcp(url, INITIALIZE)

    expect(respuesta.status).toBe(200)
    expect(respuesta.headers.get('content-type')).toMatch(/^application\/json/)
    const cuerpo = await respuesta.json()
    expect(cuerpo).toMatchObject({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name: 'decorazon' }, capabilities: { tools: {} } } })
  })

  it('tools/list responde por JSON y trae mi_cuenta', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await mcp(url, TOOLS_LIST)

    expect(respuesta.status).toBe(200)
    expect(respuesta.headers.get('content-type')).toMatch(/^application\/json/)
    const result = await resultadoDe(respuesta)
    expect(result.tools.map((herramienta) => herramienta.name)).toContain('mi_cuenta')
  })

  it('tools/call mi_cuenta devuelve el nombre y el correo de la cuenta del token', async () => {
    const { fetchPropio, peticiones } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await mcp(url, LLAMAR_MI_CUENTA)

    expect(respuesta.status).toBe(200)
    expect(respuesta.headers.get('content-type')).toMatch(/^application\/json/)
    const result = await resultadoDe(respuesta)
    expect(result.isError).toBeFalsy()
    expect(JSON.parse(result.content[0].text)).toEqual({ nombre: 'Ana Pérez', correo: 'ana@ejemplo.com' })
    // Una para comprobar el token y otra de la herramienta, las dos con el token de la petición.
    expect(peticiones.map((p) => new URL(p.url).pathname)).toEqual(['/cuentas/yo', '/cuentas/yo'])
    expect(peticiones.every((p) => p.headers.get('authorization') === `Bearer ${TOKEN}`)).toBe(true)
  })

  it('si la API falla dentro de la herramienta, mi_cuenta responde con isError y un mensaje', async () => {
    let llamadas = 0
    const { fetchPropio } = apiSimulada(() => (++llamadas === 1 ? Response.json(CUENTA) : new Response(null, { status: 503 })))
    const url = await arrancar({ fetchPropio })

    const respuesta = await mcp(url, LLAMAR_MI_CUENTA)

    const result = await resultadoDe(respuesta)
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toMatch(/no está disponible/)
  })

  it('si la API no responde a tiempo dentro de la herramienta, mi_cuenta responde con isError y lo dice', async () => {
    let llamadas = 0
    const { fetchPropio } = apiSimulada((peticion) => (++llamadas === 1 ? Response.json(CUENTA) : sinRespuesta(peticion)))
    const url = await arrancar({ fetchPropio, topeDeApiMs: TOPE_CORTO_MS })

    const respuesta = await mcp(url, LLAMAR_MI_CUENTA)

    const result = await resultadoDe(respuesta)
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toBe('Decorazon no ha respondido a tiempo; inténtalo de nuevo en un momento.')
  })

  it('una petición de la revisión 2026-07-28 también responde por JSON con la cuenta del token', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })
    const meta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
      'io.modelcontextprotocol/clientInfo': { name: 'prueba', version: '1.0.0' },
    }

    const respuesta = await mcp(
      url,
      { ...LLAMAR_MI_CUENTA, params: { ...LLAMAR_MI_CUENTA.params, _meta: meta } },
      { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/call', 'Mcp-Name': 'mi_cuenta' },
    )

    expect(respuesta.status).toBe(200)
    expect(respuesta.headers.get('content-type')).toMatch(/^application\/json/)
    const result = await resultadoDe(respuesta)
    expect(JSON.parse(result.content[0].text)).toEqual({ nombre: 'Ana Pérez', correo: 'ana@ejemplo.com' })
  })
})

describe('protección y rutas', () => {
  it('un Host que no está en la lista responde 403 sin llamar a la API', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio, hosts: ['decorazon-mcp.angelgf.com.es'] })

    const respuesta = await mcp(url, INITIALIZE)

    expect(respuesta.status).toBe(403)
    expect(fetchPropio).not.toHaveBeenCalled()
  })

  it('una cabecera Origin de un navegador responde 403 sin llamar a la API', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await mcp(url, INITIALIZE, { Origin: 'https://ejemplo.com' })

    expect(respuesta.status).toBe(403)
    expect(fetchPropio).not.toHaveBeenCalled()
  })

  it('GET /mcp responde 405', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await fetch(`${url}/mcp`, { headers: { Authorization: `Bearer ${TOKEN}` } })

    expect(respuesta.status).toBe(405)
    expect(respuesta.headers.get('allow')).toBe('POST')
  })

  it('otra ruta responde 404', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await fetch(`${url}/otra`)

    expect(respuesta.status).toBe(404)
  })
})

describe('log', () => {
  it('escribe una línea por petición con método, herramienta y estado, y nunca el token', async () => {
    let rechazar = false
    const { fetchPropio } = apiSimulada((peticion) => (rechazar ? new Response(null, { status: 401 }) : cuentaValida(peticion)))
    const url = await arrancar({ fetchPropio })

    await (await mcp(url, INITIALIZE)).text()
    await (await mcp(url, LLAMAR_MI_CUENTA)).text()
    await (await mcp(url, LLAMAR_MI_CUENTA, { Authorization: `Bearer ${TOKEN.slice(0, -1)}` })).text()
    rechazar = true
    await (await mcp(url, LLAMAR_MI_CUENTA)).text()
    await (await fetch(`${url}/mcp`, { headers: { Authorization: `Bearer ${TOKEN}` } })).text()

    // La línea se escribe al terminar la respuesta en el servidor, que puede llegar un instante después que el cliente.
    const deMcp = await vi.waitFor(() => {
      const lineas = lineasDelLog().filter((linea) => linea.includes('/mcp'))
      expect(lineas).toHaveLength(5)
      return lineas
    })
    expect(deMcp[0]).toMatch(/^POST \/mcp initialize 200 \d+ ms$/)
    expect(deMcp[1]).toMatch(/^POST \/mcp tools\/call mi_cuenta 200 \d+ ms$/)
    expect(deMcp[2]).toMatch(/^POST \/mcp 401 \d+ ms$/)
    expect(deMcp[3]).toMatch(/^POST \/mcp 401 \d+ ms$/)
    expect(deMcp[4]).toMatch(/^GET \/mcp 405 \d+ ms$/)
    for (const linea of lineasDelLog()) expect(linea).not.toContain(TOKEN)
  })
})
