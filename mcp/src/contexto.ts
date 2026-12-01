import type { ClienteDeApi } from './api'

// Lo que recibe cada herramienta: un cliente de la API ligado al token de la petición y la dirección de la web.
export interface Contexto {
  api: ClienteDeApi
  urlDeWeb: string
}
