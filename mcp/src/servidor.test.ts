import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { crearServidorHttp, type Opciones } from './servidor'

// Para provocar un fallo no previsto dentro de la fábrica del McpServer: con la marca puesta, registrar las
// herramientas lanza. Sin ella, se registran las de verdad.
const fallos = vi.hoisted(() => ({ alRegistrar: false }))
vi.mock('./herramientas/cuenta', async (importOriginal) => {
  const real = await importOriginal<typeof import('./herramientas/cuenta')>()
  return {
    registrarCuenta: (...argumentos: Parameters<typeof real.registrarCuenta>) => {
      if (fallos.alRegistrar) throw new Error('fallo inesperado al registrar')
      real.registrarCuenta(...argumentos)
    },
  }
})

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
  fallos.alRegistrar = false
  vi.restoreAllMocks()
  await Promise.all(servidores.splice(0).map(async (servidor) => {
    servidor.closeAllConnections()
    servidor.close()
    await once(servidor, 'close')
  }))
})

// Una petición HTTP escrita a mano por un socket, para mandar destinos que `fetch` no deja mandar.
async function peticionCruda(url: string, destino: string): Promise<string> {
  const socket = connect(Number(new URL(url).port), '127.0.0.1')
  socket.setEncoding('utf8')
  socket.write(`GET ${destino} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`)
  let respuesta = ''
  for await (const trozo of socket) respuesta += trozo
  return respuesta
}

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

const META_2026 = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/clientInfo': { name: 'prueba', version: '1.0.0' },
}

// Una petición de la revisión 2026-07-28: lleva en cada mensaje el sobre `_meta` y las cabeceras estándar.
function mcp2026(url: string, metodo: string, params: Record<string, unknown>, cabeceras: Record<string, string> = {}): Promise<Response> {
  return mcp(
    url,
    { jsonrpc: '2.0', id: 7, method: metodo, params: { ...params, _meta: META_2026 } },
    { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': metodo, ...cabeceras },
  )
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
    expect(cuerpo).toMatchObject({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name: 'decorazon' } } })
    // Sin estado no hay avisos de cambios: no se anuncia lo que no se sirve.
    expect((cuerpo as { result: { capabilities: unknown } }).result.capabilities).toEqual({ tools: { listChanged: false } })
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

    const respuesta = await mcp2026(url, 'tools/call', { name: 'mi_cuenta', arguments: {} }, { 'Mcp-Name': 'mi_cuenta' })

    expect(respuesta.status).toBe(200)
    expect(respuesta.headers.get('content-type')).toMatch(/^application\/json/)
    const result = await resultadoDe(respuesta)
    expect(JSON.parse(result.content[0].text)).toEqual({ nombre: 'Ana Pérez', correo: 'ana@ejemplo.com' })
  })
})

describe('sin estado: ni suscripciones ni flujos abiertos', () => {
  it.each([
    ['2026-07-28', 404, (url: string) => mcp2026(url, 'subscriptions/listen', { notifications: { toolsListChanged: true } })],
    ['2025', 200, (url: string) => mcp(url, { jsonrpc: '2.0', id: 7, method: 'subscriptions/listen', params: { notifications: {} } })],
  ])('subscriptions/listen de la revisión %s responde un error JSON-RPC (-32601) por JSON y cierra', async (_revision, estado, pedir) => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await pedir(url)

    // Antes de leer el cuerpo: un flujo SSE no se cerraría nunca.
    expect(respuesta.headers.get('content-type')).toMatch(/^application\/json/)
    expect(respuesta.status).toBe(estado)
    expect(await respuesta.json()).toMatchObject({ jsonrpc: '2.0', id: 7, error: { code: -32601 } })
  })
})

// Un lote hace muchas llamadas con una sola petición HTTP, y cada lectura o edición detecta conflictos con CPU síncrona en
// un proceso único: con lotes, un usuario dejaría a los demás sin atender. Los clientes no los mandan desde 2025-06-18.
describe('lotes JSON-RPC', () => {
  const LOTE = [LLAMAR_MI_CUENTA, { ...LLAMAR_MI_CUENTA, id: 4 }]

  it.each([
    ['2025', {}],
    ['2026-07-28', { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/call', 'Mcp-Name': 'mi_cuenta' }],
  ])('un lote de la revisión %s responde 400 con un error -32600 en español, y no ejecuta nada', async (_revision, cabeceras) => {
    const { fetchPropio, peticiones } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await mcp(url, LOTE, cabeceras)

    expect(respuesta.status).toBe(400)
    expect(respuesta.headers.get('content-type')).toMatch(/^application\/json/)
    expect(await respuesta.json()).toEqual({
      jsonrpc: '2.0', id: null, error: { code: -32600, message: 'El servidor no admite lotes: manda las llamadas de una en una.' },
    })
    // Solo la comprobación del token: ninguna herramienta ha llegado a la API.
    expect(peticiones.map((p) => new URL(p.url).pathname)).toEqual(['/cuentas/yo'])
  })
})

describe('fallos no previstos', () => {
  it.each([
    ['//a:99999/'],
    ['http://a:99999/'],
  ])('un destino como %s no tumba el servidor', async (destino) => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await peticionCruda(url, destino)

    expect(respuesta).toMatch(/^HTTP\/1\.1 404 /)
    expect((await fetch(`${url}/salud`)).status).toBe(200)
  })

  it('un fallo inesperado al comprobar el token responde 500 con un mensaje, y el servidor sigue atendiendo', async () => {
    let romper = true
    const { fetchPropio } = apiSimulada((peticion) => {
      if (romper) throw new RangeError('fallo inesperado de la API')
      return cuentaValida(peticion)
    })
    const url = await arrancar({ fetchPropio })

    const respuesta = await mcp(url, INITIALIZE)

    expect(respuesta.status).toBe(500)
    expect(await respuesta.json()).toEqual({ mensaje: expect.any(String) })
    romper = false
    expect((await mcp(url, INITIALIZE)).status).toBe(200)
    // El log dice qué tipo de error fue, pero nada de la petición ni del mensaje del error.
    expect(lineasDelLog()).toContainEqual(expect.stringMatching(/RangeError/))
    expect(lineasDelLog().join('\n')).not.toMatch(/fallo inesperado|dcz_/)
  })

  // En la revisión 2026-07-28 el fallo lo atrapa el propio `createMcpHandler`, que responde su 500 en JSON-RPC.
  it.each([
    ['2025', (url: string) => mcp(url, INITIALIZE), { mensaje: expect.any(String) }],
    ['2026-07-28', (url: string) => mcp2026(url, 'tools/list', {}), { jsonrpc: '2.0', id: 7, error: { code: -32603 } }],
  ])('un fallo inesperado al crear el servidor MCP (revisión %s) responde 500, lo apunta una vez en el log y el servidor sigue atendiendo', async (_revision, pedir, cuerpo) => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })
    fallos.alRegistrar = true

    const respuesta = await pedir(url)

    expect(respuesta.status).toBe(500)
    expect(await respuesta.json()).toMatchObject(cuerpo)
    expect(lineasDelLog().filter((linea) => linea.startsWith('Error inesperado'))).toEqual(['Error inesperado al atender una petición (Error)'])
    fallos.alRegistrar = false
    expect((await pedir(url)).status).toBe(200)
    expect(lineasDelLog().join('\n')).not.toMatch(/fallo inesperado|dcz_/)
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

  // Los clientes MCP son programas, no páginas, y no suelen mandar `Origin`: sin lista de orígenes (por defecto),
  // cualquiera, aunque sea la propia, es de un navegador.
  it.each([
    ['de otro sitio', () => 'https://ejemplo.com'],
    ['igual al host propio', (url: string) => url],
    ['de localhost, que está en la lista de hosts', () => 'http://localhost:5321'],
    ['del dominio del MCP', () => 'https://decorazon-mcp.angelgf.com.es'],
  ])('una cabecera Origin %s responde 403 sin llamar a la API', async (_caso, origen) => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio, hosts: ['localhost', '127.0.0.1', 'decorazon-mcp.angelgf.com.es'] })

    const respuesta = await mcp(url, INITIALIZE, { Origin: origen(url) })

    expect(respuesta.status).toBe(403)
    expect(await respuesta.json()).toEqual({ mensaje: expect.any(String) })
    expect(fetchPropio).not.toHaveBeenCalled()
  })

  // `DECORAZON_MCP_ORIGENES`: por si un cliente de verdad (un conector desde la nube) manda la suya.
  it.each([
    ['tal cual', 'https://claude.ai'],
    ['con otras mayúsculas', 'https://Claude.AI'],
  ])('un Origin de la lista de orígenes (%s) pasa', async (_caso, origen) => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio, origenes: ['https://claude.ai', 'https://otro.ejemplo/'] })

    const respuesta = await mcp(url, INITIALIZE, { Origin: origen })

    expect(respuesta.status).toBe(200)
    expect(await respuesta.json()).toMatchObject({ result: { serverInfo: { name: 'decorazon' } } })
  })

  it.each([
    ['otro host', 'https://ejemplo.com'],
    ['el mismo host con otro esquema', 'http://claude.ai'],
    ['el mismo host con otro puerto', 'https://claude.ai:8443'],
  ])('con lista de orígenes, un Origin que no está (%s) responde 403 sin llamar a la API', async (_caso, origen) => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio, origenes: ['https://claude.ai'] })

    const respuesta = await mcp(url, INITIALIZE, { Origin: origen })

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

// Sin `Authorization`, el token también vale en `x-api-key` (el valor es el token, sin «Bearer»): por si un cliente, como
// el conector personalizado de Claude, no deja poner otra cabecera.
describe('el token en x-api-key', () => {
  function conClave(url: string, cabeceras: Record<string, string>): Promise<Response> {
    return fetch(`${url}/mcp`, {
      method: 'POST',
      headers: { ...CABECERAS_MCP, 'MCP-Protocol-Version': '2025-11-25', ...cabeceras },
      body: JSON.stringify(LLAMAR_MI_CUENTA),
    })
  }

  it('sin Authorization, lo comprueba con la API como Bearer y atiende la petición', async () => {
    const { fetchPropio, peticiones } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await conClave(url, { 'x-api-key': TOKEN })

    expect(respuesta.status).toBe(200)
    expect(JSON.parse((await resultadoDe(respuesta)).content[0].text)).toEqual({ nombre: 'Ana Pérez', correo: 'ana@ejemplo.com' })
    expect(peticiones.every((p) => p.headers.get('authorization') === `Bearer ${TOKEN}`)).toBe(true)
  })

  it.each([
    ['con «Bearer» delante', `Bearer ${TOKEN}`],
    ['con otra forma', 'abc'],
  ])('un valor %s responde 401 sin llamar a la API', async (_caso, valor) => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await conClave(url, { 'x-api-key': valor })

    expect(respuesta.status).toBe(401)
    expect(respuesta.headers.get('www-authenticate')).toBe('Bearer')
    expect(fetchPropio).not.toHaveBeenCalled()
  })

  it('si vienen las dos, manda Authorization: mal formada, 401 aunque x-api-key valga', async () => {
    const { fetchPropio } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await conClave(url, { Authorization: 'Bearer abc', 'x-api-key': TOKEN })

    expect(respuesta.status).toBe(401)
    expect(fetchPropio).not.toHaveBeenCalled()
  })

  it('si vienen las dos, manda Authorization: bien formada, se usa esa', async () => {
    const { fetchPropio, peticiones } = apiSimulada(cuentaValida)
    const url = await arrancar({ fetchPropio })

    const respuesta = await conClave(url, { Authorization: `Bearer ${TOKEN}`, 'x-api-key': 'abc' })

    expect(respuesta.status).toBe(200)
    expect(peticiones[0].headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })
})

describe('log', () => {
  /** Las líneas del log que contienen `trozo`, cuando ya están las `cuantas` esperadas (se escriben al cerrar la respuesta). */
  async function lineasCon(trozo: string, cuantas: number): Promise<string[]> {
    return vi.waitFor(() => {
      const lineas = lineasDelLog().filter((linea) => linea.includes(trozo))
      expect(lineas).toHaveLength(cuantas)
      return lineas
    })
  }

  it('escribe una línea por petición con método, herramienta, estado y, si se rechaza, el motivo; nunca el token', async () => {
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
    const deMcp = await lineasCon('/mcp', 5)
    expect(deMcp[0]).toMatch(/^POST \/mcp initialize 200 \d+ ms$/)
    expect(deMcp[1]).toMatch(/^POST \/mcp tools\/call mi_cuenta 200 \d+ ms$/)
    expect(deMcp[2]).toMatch(/^POST \/mcp 401 token-mal-formado \d+ ms$/)
    expect(deMcp[3]).toMatch(/^POST \/mcp 401 token-rechazado \d+ ms$/)
    expect(deMcp[4]).toMatch(/^GET \/mcp 405 metodo \d+ ms$/)
    for (const linea of lineasDelLog()) expect(linea).not.toContain(TOKEN)
  })

  it.each([
    ['no hay token', {}, (url: string) => fetch(`${url}/mcp`, { method: 'POST', headers: CABECERAS_MCP, body: JSON.stringify(INITIALIZE) }), /^POST \/mcp 401 sin-token \d+ ms$/],
    ['el Host no está en la lista', { hosts: ['decorazon-mcp.angelgf.com.es'] }, (url: string) => mcp(url, INITIALIZE), /^POST \/mcp 403 host \d+ ms$/],
    ['la API está caída', { fetchPropio: apiSimulada(() => new Response(null, { status: 503 })).fetchPropio }, (url: string) => mcp(url, INITIALIZE), /^POST \/mcp 502 api-caida \d+ ms$/],
    ['llega un lote', {}, (url: string) => mcp(url, [INITIALIZE, TOOLS_LIST]), /^POST \/mcp 400 lote \d+ ms$/],
    // Del `Origin` rechazado, solo su host: para saber en la primera prueba qué manda un cliente.
    ['el Origin no está en la lista', {}, (url: string) => mcp(url, INITIALIZE, { Origin: 'https://Claude.AI:8443' }), /^POST \/mcp 403 origin claude\.ai \d+ ms$/],
    ['el Origin es «null»', {}, (url: string) => mcp(url, INITIALIZE, { Origin: 'null' }), /^POST \/mcp 403 origin \d+ ms$/],
    ['el host del Origin no es un nombre de dominio', {}, (url: string) => mcp(url, INITIALIZE, { Origin: 'https://a_b.ejemplo' }), /^POST \/mcp 403 origin \d+ ms$/],
  ])('si %s, la línea lleva el motivo', async (_caso, opciones: Partial<Opciones>, pedir, linea) => {
    const url = await arrancar({ fetchPropio: apiSimulada(cuentaValida).fetchPropio, ...opciones })

    await (await pedir(url)).text()

    expect((await lineasCon('/mcp', 1))[0]).toMatch(linea)
  })

  it('el host de un Origin rechazado se recorta a 80 caracteres', async () => {
    const url = await arrancar({ fetchPropio: apiSimulada(cuentaValida).fetchPropio })
    const host = `${'a'.repeat(60)}.${'b'.repeat(60)}.ejemplo`

    await (await mcp(url, INITIALIZE, { Origin: `https://${host}` })).text()

    const [linea] = await lineasCon('/mcp', 1)
    expect(linea).toMatch(new RegExp(`^POST /mcp 403 origin ${host.slice(0, 80).replaceAll('.', '\\.')} \\d+ ms$`))
  })

  // Ahí caería, por ejemplo, el descubrimiento de OAuth de un cliente que lo intente.
  it('una ruta que no existe deja una línea con el método, la ruta (sin la consulta) y el estado', async () => {
    const url = await arrancar({ fetchPropio: apiSimulada(cuentaValida).fetchPropio })

    await (await fetch(`${url}/.well-known/oauth-protected-resource?recurso=x`)).text()

    expect((await lineasCon('well-known', 1))[0]).toMatch(/^GET \/\.well-known\/oauth-protected-resource 404 \d+ ms$/)
    expect(lineasDelLog().join('\n')).not.toMatch(/recurso=x/)
  })

  it('de la ruta, solo caracteres seguros, como mucho 80, y nunca un token', async () => {
    const url = await arrancar({ fetchPropio: apiSimulada(cuentaValida).fetchPropio })

    await (await fetch(`${url}/caf%C3%A9/<x>`)).text()
    await (await fetch(`${url}/${'abc/'.repeat(30)}`)).text()
    await (await fetch(`${url}/mcp/${TOKEN}`)).text()
    await (await fetch(`${url}/${TOKEN.slice(4)}`)).text()

    const lineas = await lineasCon(' 404 ', 4)
    expect(lineas[0]).toMatch(/^GET \/caf\?C3\?A9\/\?3Cx\?3E 404 \d+ ms$/)
    expect(lineas[1]).toMatch(new RegExp(`^GET ${`/${'abc/'.repeat(30)}`.slice(0, 80)} 404 \\d+ ms$`))
    // Una tira de 32 caracteres de token o más (un token entero son 47; sin el prefijo, 43) no se apunta.
    expect(lineas[2]).toMatch(/^GET \/mcp\/… 404 \d+ ms$/)
    expect(lineas[3]).toMatch(/^GET \/… 404 \d+ ms$/)
    for (const linea of lineasDelLog()) expect(linea).not.toContain(TOKEN.slice(4, 30))
  })

  it('GET /salud no deja línea', async () => {
    const url = await arrancar({ fetchPropio: apiSimulada(cuentaValida).fetchPropio })

    await (await fetch(`${url}/salud`)).text()
    await (await fetch(`${url}/otra`)).text()

    await lineasCon('/otra', 1)
    expect(lineasDelLog().filter((linea) => linea.includes('/salud'))).toEqual([])
  })
})
