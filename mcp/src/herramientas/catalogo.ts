import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { capitalizar, catalogoBase, catalogoDeEstancia, TIPOS_ESTANCIA, type DefinicionTipo } from '../../../web/src/nucleo/index'
import { fichaDeTipo, normalizar, tipoDelCatalogo } from '../tipos'
import { respuestaJson } from './respuesta'

const SIN_RESULTADOS = 'Ningún tipo coincide: prueba con otra palabra, o sin texto para ver todo el catálogo.'
const SIN_RESULTADOS_EN_LA_ESTANCIA = 'Ningún mueble de esa estancia ni de decoración coincide: prueba sin tipoEstancia (cualquier tipo se puede poner en cualquier estancia) o con otra palabra.'

const porNombre = (a: DefinicionTipo, b: DefinicionTipo) => a.nombre.localeCompare(b.nombre, 'es')

/** Con estancia: sus muebles y después la decoración, como agrupa el editor. Sin ella: todo, primero los muebles. */
function candidatos(tipoEstancia: (typeof TIPOS_ESTANCIA)[number] | undefined): DefinicionTipo[] {
  if (tipoEstancia) {
    const { deLaEstancia, decoracion } = catalogoDeEstancia(catalogoBase, tipoEstancia)
    return [...deLaEstancia, ...decoracion]
  }
  const todos = [...catalogoBase.values()].sort(porNombre)
  return [...todos.filter((d) => d.categoria === 'mueble'), ...todos.filter((d) => d.categoria === 'decoracion')]
}

/** Cada palabra del texto, sin tildes ni mayúsculas, tiene que estar en el nombre o en el id. */
function coincide(def: DefinicionTipo, texto: string): boolean {
  const donde = normalizar(`${def.nombre} ${def.id}`)
  return normalizar(texto).split(/\s+/).filter(Boolean).every((palabra) => donde.includes(palabra))
}

export function registrarCatalogo(servidor: McpServer): void {
  servidor.registerTool(
    'buscar_en_catalogo',
    {
      title: 'Buscar en el catálogo',
      description: 'Busca tipos de mueble y de decoración del catálogo del editor por su nombre o su id, sin importar tildes ni mayúsculas '
        + '(«sofa» encuentra el sofá, el sofá cama y el sofá rinconera; con varias palabras, tienen que estar todas). '
        + 'Con `tipoEstancia` solo da los muebles pensados para esa estancia, primero, y después la decoración; sin él, todo el catálogo. '
        + 'Sin `texto`, lista todos. Cada resultado trae su `id` (el `tipo` de anadir_elemento), su nombre, su categoría, '
        + 'las estancias para las que está pensado y sus medidas por defecto en cm. Para ver rangos, variantes y colores, ver_tipo.',
      inputSchema: z.object({
        texto: z.string().optional().describe('Lo que se busca, como «sofa», «mesa de centro» o «armario».'),
        tipoEstancia: z.enum(TIPOS_ESTANCIA).optional().describe('Solo los muebles de esa estancia y la decoración.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ texto, tipoEstancia }) => {
      const tipos = candidatos(tipoEstancia)
        .filter((def) => texto === undefined || coincide(def, texto))
        .map((def) => ({
          id: def.id, nombre: capitalizar(def.nombre), categoria: def.categoria, estancias: def.estancias,
          medidasPorDefecto: { ancho: def.medidas.ancho.defecto, fondo: def.medidas.fondo.defecto, alto: def.medidas.alto.defecto },
        }))
      const nota = tipos.length > 0 ? undefined : tipoEstancia ? SIN_RESULTADOS_EN_LA_ESTANCIA : SIN_RESULTADOS
      return respuestaJson({ total: tipos.length, tipos, ...(nota && { nota }) })
    },
  )

  servidor.registerTool(
    'ver_tipo',
    {
      title: 'Ver un tipo del catálogo',
      description: 'Devuelve la ficha de un tipo del catálogo: lo que admite al añadirlo o editarlo. '
        + '`medidas`: el rango (`min`, `max`) y el valor por defecto de `ancho` (a lo largo del frente), `fondo` (de delante atrás) y `alto`, en cm. '
        + '`alturaSuelo`: a qué altura va por defecto y si se puede cambiar. `sePuedeVoltear`: si voltear_elemento le cambia el lado. '
        + '`variantes`: cada una con su `clave`, su valor por defecto y sus `valores` (el `valor` es lo que se pasa, con su tipo: texto, número o sí/no); '
        + 'con `dependeDelMueble`, no todos los valores valen siempre: dependen de las medidas y de las otras variantes del mueble, y si uno no vale el error dice cuáles sí. '
        + '`zonasColor`: cada zona con su `clave`, su color por defecto (#rrggbb), su material de serie y, si se puede elegir, los `materiales` posibles.',
      inputSchema: z.object({ tipo: z.string().min(1).describe('El id del tipo, como «sofa» (los da buscar_en_catalogo).') }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ tipo }) => respuestaJson(fichaDeTipo(tipoDelCatalogo(tipo))),
  )
}
