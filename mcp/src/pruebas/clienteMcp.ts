import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, vi } from 'vitest'
import { crearServidorHttp } from '../servidor'
import type { ApiSimulada } from './apiSimulada'

/*
 * Llama a las herramientas como lo hace un cliente MCP: JSON-RPC `tools/call` contra el servidor HTTP de verdad, con
 * la API simulada detrás. Quien importa este módulo recibe sus ganchos: cada test cierra los servidores que abrió y
 * el log del servidor no ensucia la salida.
 */

export const URL_DE_API = 'https://api.prueba'
export const URL_DE_WEB = 'https://web.prueba'
export const TOKEN = `dcz_${randomBytes(32).toString('base64url')}`

const servidores: Server[] = []

beforeEach(() => {
  for (const metodo of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, metodo).mockImplementation(() => {})
})

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(servidores.splice(0).map(async (servidor) => {
    servidor.closeAllConnections()
    servidor.close()
    await once(servidor, 'close')
  }))
})

export interface ResultadoDeHerramienta {
  isError: boolean
  /** El texto de la respuesta, tal cual. */
  texto: string
  /** El texto leído como JSON. */
  json<T = unknown>(): T
}

export interface Herramienta {
  name: string
  title?: string
  description?: string
  annotations?: Record<string, unknown>
  inputSchema: { properties?: Record<string, unknown>; required?: string[] }
}

export interface ClienteMcp {
  llamar(nombre: string, argumentos?: Record<string, unknown>): Promise<ResultadoDeHerramienta>
  herramientas(): Promise<Herramienta[]>
}

async function pedir(url: string, cuerpo: unknown): Promise<{ result: Record<string, unknown> }> {
  const respuesta = await fetch(`${url}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${TOKEN}`,
      'MCP-Protocol-Version': '2025-11-25',
    },
    body: JSON.stringify(cuerpo),
  })
  return (await respuesta.json()) as { result: Record<string, unknown> }
}

/** Arranca el servidor MCP con la API simulada y devuelve un cliente que llama a sus herramientas. */
/** `topeDeApiMs`: lo que espera cada llamada a la API; con uno corto, una API colgada se nota enseguida. */
export async function clienteMcp(sim: ApiSimulada, opciones: { topeDeApiMs?: number } = {}): Promise<ClienteMcp> {
  const servidor = crearServidorHttp({ urlDeApi: URL_DE_API, urlDeWeb: URL_DE_WEB, hosts: ['localhost', '127.0.0.1'], fetchPropio: sim.fetch, ...opciones })
  servidores.push(servidor)
  servidor.listen(0, '127.0.0.1')
  await once(servidor, 'listening')
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
  let id = 0

  return {
    async llamar(nombre, argumentos = {}) {
      const { result } = await pedir(url, { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name: nombre, arguments: argumentos } })
      const contenido = result as { isError?: boolean; content: { type: string; text: string }[] }
      const texto = contenido.content[0]?.text ?? ''
      return { isError: contenido.isError === true, texto, json: <T>() => JSON.parse(texto) as T }
    },
    async herramientas() {
      const { result } = await pedir(url, { jsonrpc: '2.0', id: ++id, method: 'tools/list', params: {} })
      return result.tools as Herramienta[]
    },
  }
}
