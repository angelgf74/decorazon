import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { exigir } from '../api'
import type { Contexto } from '../contexto'
import { respuestaJson } from './respuesta'
import { sinCerteza } from './sinCerteza'

// Los nombres del contrato de POST /sugerencias: el tipo viaja por nombre, no por número.
const TIPOS = ['mejora', 'funcionalidad', 'error', 'pregunta', 'otra'] as const
const LONGITUD_MAXIMA_DEL_TEXTO = 2000

const NO_SE_SABE_SI_SE_ENVIO = 'No se sabe si la sugerencia se ha enviado: Decorazon no ha respondido a tiempo, se ha cortado la conexión '
  + 'o ha respondido con un error del servidor. No la repitas sin consultarlo con la persona: podría llegar dos veces y gasta uno de los 5 envíos por hora.'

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
      annotations: { destructiveHint: false, openWorldHint: true },
    },
    async ({ tipo, texto }) => {
      // No se repite: si la primera llegó, la persona recibiría dos y se gastaría otro de los 5 envíos por hora.
      exigir(await sinCerteza(() => api.POST('/sugerencias', { body: { texto, tipo } }), NO_SE_SABE_SI_SE_ENVIO))
      return respuestaJson({ enviada: true })
    },
  )
}
