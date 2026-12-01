import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { exigir } from '../api'
import type { Contexto } from '../contexto'
import { respuestaJson } from './respuesta'

// Los nombres del contrato de POST /sugerencias: el tipo viaja por nombre, no por número.
const TIPOS = ['mejora', 'funcionalidad', 'error', 'pregunta', 'otra'] as const
const LONGITUD_MAXIMA_DEL_TEXTO = 2000

export function registrarSugerencias(servidor: McpServer, { api }: Contexto): void {
  servidor.registerTool(
    'enviar_sugerencia',
    {
      title: 'Enviar una sugerencia',
      description: 'Envía una sugerencia al autor de Decorazon, a nombre de la cuenta del token (se le responderá a su correo). '
        + 'Úsala solo cuando la persona quiera de verdad mandarla: llega a una persona, no se puede retirar. '
        + `\`tipo\`: ${TIPOS.join(', ')}. \`texto\`: de 1 a ${LONGITUD_MAXIMA_DEL_TEXTO} caracteres. Se admiten 5 por hora.`,
      inputSchema: z.object({
        tipo: z.enum(TIPOS).describe('De qué va: mejora de algo que existe, funcionalidad nueva, error, pregunta u otra.'),
        texto: z.string().trim().min(1).max(LONGITUD_MAXIMA_DEL_TEXTO).describe('Lo que se quiere contar al autor.'),
      }),
      annotations: { openWorldHint: true },
    },
    async ({ tipo, texto }) => {
      exigir(await api.POST('/sugerencias', { body: { texto, tipo } }))
      return respuestaJson({ enviada: true })
    },
  )
}
