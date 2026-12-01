import createClient, { type Client, type Middleware } from 'openapi-fetch'
import type { paths } from '../../web/src/api/esquema'

export type ClienteDeApi = Client<paths>

// Un fallo que la herramienta devuelve al agente como texto (`isError`): el mensaje tiene que servirle para corregirse.
export class ErrorDeHerramienta extends Error {
  constructor(mensaje: string, opciones?: ErrorOptions) {
    super(mensaje, opciones)
    this.name = 'ErrorDeHerramienta'
  }
}

// Tope de cada llamada a la API: sin él, una API colgada deja colgada la petición al MCP hasta que corte nginx.
export const TOPE_DE_LA_API_MS = 10_000

const SIN_RED = 'No se ha podido conectar con la API de Decorazon.'
const SIN_RESPUESTA = 'Decorazon no ha respondido a tiempo; inténtalo de nuevo en un momento.'

function textoPorEstado(estado: number): string {
  if (estado === 401) return 'El token no es válido o ha caducado: genera otro en Mi cuenta.'
  if (estado === 404) return 'No existe ese diseño.'
  if (estado === 429) return 'Demasiadas peticiones a Decorazon: espera un poco y vuelve a intentarlo.'
  if (estado >= 500) return 'La API de Decorazon no está disponible; inténtalo más tarde.'
  return `La API de Decorazon ha respondido con un error inesperado (${estado}).`
}

const fallosDeRed: Middleware = {
  onError({ error }) {
    if (error instanceof TypeError) return new ErrorDeHerramienta(SIN_RED)
    // `AbortSignal.timeout` aborta con un DOMException de nombre TimeoutError.
    if (error instanceof Error && error.name === 'TimeoutError') return new ErrorDeHerramienta(SIN_RESPUESTA)
  },
}

export function crearCliente(urlDeApi: string, token: string, fetchPropio?: typeof fetch, topeMs: number = TOPE_DE_LA_API_MS): ClienteDeApi {
  const cliente = createClient<paths>({
    baseUrl: urlDeApi,
    headers: { Authorization: `Bearer ${token}` },
    // El tope se suma a la señal que ya traiga la petición, sin sustituirla.
    fetch: (peticion) =>
      (fetchPropio ?? globalThis.fetch)(peticion, { signal: AbortSignal.any([peticion.signal, AbortSignal.timeout(topeMs)]) }),
  })
  cliente.use(fallosDeRed)
  return cliente
}

function conCuerpo(error: unknown): error is { mensaje?: unknown } {
  return typeof error === 'object' && error !== null
}

export function exigir<T>(r: { data?: T; error?: unknown; response: Response }): T {
  if (!r.response.ok || r.error !== undefined) {
    const cuerpo = conCuerpo(r.error) ? r.error : {}
    const mensaje = typeof cuerpo.mensaje === 'string' && cuerpo.mensaje ? cuerpo.mensaje : textoPorEstado(r.response.status)
    throw new ErrorDeHerramienta(mensaje)
  }
  return r.data as T
}
