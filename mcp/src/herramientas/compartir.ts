import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { exigir } from '../api'
import type { Contexto } from '../contexto'
import { exigirIdDeDiseno, sinNoEncontrado } from '../diseno'
import { respuestaJson } from './respuesta'

const id = z.string().describe('El id del diseño (el que da listar_disenos).')

export function registrarCompartir(servidor: McpServer, { api, urlDeWeb }: Contexto): void {
  servidor.registerTool(
    'compartir_diseno',
    {
      title: 'Compartir un diseño',
      description: 'Crea el enlace público de un diseño y devuelve su dirección (`url`). Quien tenga el enlace puede ver el diseño, sin cuenta y '
        + 'sin editarlo, tal como esté guardado en cada momento. Si el diseño ya se compartía, devuelve el mismo enlace. '
        + 'Compartir lo expone a cualquiera que reciba la dirección: hazlo solo si te lo han pedido.',
      inputSchema: z.object({ id }),
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      exigirIdDeDiseno(id)
      const { enlace } = exigir(sinNoEncontrado(await api.PUT('/disenos/{id}/enlace', { params: { path: { id } } })))
      return respuestaJson({ id, url: `${urlDeWeb}/compartido/${encodeURIComponent(enlace)}` })
    },
  )

  servidor.registerTool(
    'dejar_de_compartir',
    {
      title: 'Dejar de compartir un diseño',
      description: 'Retira el enlace público de un diseño: la dirección que se compartió deja de funcionar, y si luego se vuelve a compartir el enlace será otro. '
        + 'Si el diseño no se compartía, no hace nada.',
      inputSchema: z.object({ id }),
      annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      exigirIdDeDiseno(id)
      exigir(sinNoEncontrado(await api.DELETE('/disenos/{id}/enlace', { params: { path: { id } } })))
      return respuestaJson({ id, compartido: false })
    },
  )
}
