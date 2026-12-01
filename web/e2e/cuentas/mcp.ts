import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

/** El servidor MCP que arranca playwright.cuentas.config.ts, contra la API y la web de la prueba. */
export const URL_DEL_MCP = 'http://localhost:5323/mcp'

export interface ConexionMcp {
  /** Llama a una herramienta y devuelve su respuesta leída como JSON. Si la herramienta responde con `isError`, lanza con su texto. */
  llamar<T = unknown>(nombre: string, argumentos: Record<string, unknown>): Promise<T>
  cerrar(): Promise<void>
}

/**
 * Se conecta como lo haría un agente: el cliente oficial del SDK, por Streamable HTTP y con el token personal en
 * `Authorization`. Si el servidor rechaza el saludo, lanza el `SdkHttpError` del SDK, con el `status` HTTP (401 con un
 * token revocado).
 */
export async function conectarMcp(token: string): Promise<ConexionMcp> {
  const cliente = new Client({ name: 'e2e-decorazon', version: '1.0.0' })
  const transporte = new StreamableHTTPClientTransport(new URL(URL_DEL_MCP), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  })
  try {
    await cliente.connect(transporte)
  } catch (error) {
    await cliente.close().catch(() => {})
    throw error
  }

  return {
    async llamar<T>(nombre: string, argumentos: Record<string, unknown>) {
      const resultado = await cliente.callTool({ name: nombre, arguments: argumentos })
      const texto = resultado.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n')
      // Un error de la herramienta no pasa en silencio: el test falla con lo que le diría al agente.
      if (resultado.isError) throw new Error(`${nombre} ha respondido con un error: ${texto}`)
      return JSON.parse(texto) as T
    },
    cerrar: () => cliente.close(),
  }
}
