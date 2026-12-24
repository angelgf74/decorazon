import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { Contexto } from '../contexto'
import { abrirDiseno } from '../diseno'
import { resumenDeConflictos } from '../resumen'
import { respuestaJson } from './respuesta'

export function registrarConflictos(servidor: McpServer, { api }: Contexto): void {
  servidor.registerTool(
    'detectar_conflictos',
    {
      title: 'Detectar conflictos',
      description: 'Comprueba el diseño con las mismas reglas que el editor y devuelve sus `conflictos`, sin cambiar nada ni guardar: '
        + 'cada uno con su `tipo` (`fueraDeEstancia`, `solape`, `techo`, `viga`, `apertura`, `tapaVentana`, `tapaRadiador`, `pasoEstrecho`, '
        + '`solapeEnEstancia` —puertas, ventanas, radiadores o columnas que se pisan— o `cercaDeVentana`), '
        + 'su `gravedad` (`error`: p. ej. un mueble que se sale de la estancia o pisa a otro; `aviso`: p. ej. un paso estrecho entre muebles), '
        + 'su `mensaje` ya redactado y los `ids` de los elementos implicados (el primero es al que se atribuye). Una lista vacía es un diseño sin conflictos. '
        + 'Devuelve como mucho 50, los errores primero; `conflictosSinMostrar` dice cuántos más hay. '
        + 'Las herramientas que cambian el diseño ya devuelven esta lista tras cada cambio; esta sirve para mirar un diseño sin tocarlo.',
      inputSchema: z.object({ disenoId: z.string().describe('El id del diseño (el que da listar_disenos).') }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ disenoId }) => respuestaJson(resumenDeConflictos((await abrirDiseno(api, disenoId)).documento)),
  )
}
