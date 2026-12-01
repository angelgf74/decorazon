import type { McpServer } from '@modelcontextprotocol/server'
import { exigir } from '../api'
import type { Contexto } from '../contexto'

export function registrarCuenta(servidor: McpServer, contexto: Contexto): void {
  servidor.registerTool(
    'mi_cuenta',
    {
      title: 'Mi cuenta',
      description: 'Dice de qué cuenta de Decorazon es el token con el que trabajas: su nombre y su correo.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const cuenta = exigir(await contexto.api.GET('/cuentas/yo'))
      return { content: [{ type: 'text', text: JSON.stringify({ nombre: cuenta.nombre, correo: cuenta.correo }) }] }
    },
  )
}
