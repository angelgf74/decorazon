import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { capitalizar, catalogoBase, catalogoDeEstancia, TIPOS_ESTANCIA, type DefinicionTipo, type TipoEstancia } from '../../../web/src/nucleo/index'
import { fichaDeTipo, normalizar, tipoDelCatalogo } from '../tipos'
import { respuestaJson } from './respuesta'

const SIN_RESULTADOS = 'Ningún tipo coincide: prueba con otra palabra, o sin texto para ver todo el catálogo.'

type Grupo = keyof ReturnType<typeof catalogoDeEstancia>

const porNombre = (a: DefinicionTipo, b: DefinicionTipo) => a.nombre.localeCompare(b.nombre, 'es')

/**
 * Todo el catálogo. Con estancia, en los tres grupos de `catalogoDeEstancia` y en este orden: los muebles pensados para
 * ella, los demás muebles y la decoración, cada tipo con su grupo. Sin ella, primero los muebles y luego la decoración.
 */
function candidatos(tipoEstancia: TipoEstancia | undefined): { def: DefinicionTipo; grupo?: Grupo }[] {
  if (tipoEstancia) {
    const grupos = catalogoDeEstancia(catalogoBase, tipoEstancia)
    return (['deLaEstancia', 'otros', 'decoracion'] as const).flatMap((grupo) => grupos[grupo].map((def) => ({ def, grupo })))
  }
  const todos = [...catalogoBase.values()].sort(porNombre)
  return [...todos.filter((d) => d.categoria === 'mueble'), ...todos.filter((d) => d.categoria === 'decoracion')].map((def) => ({ def }))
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
        + '(«sofa» encuentra el sofá, el sofá cama y el sofá rinconera; con varias palabras, tienen que estar todas). Sin `texto`, lista todos. '
        + 'Con `tipoEstancia` salen primero los muebles pensados para esa estancia (`grupo`: `deLaEstancia`), después los demás muebles '
        + '(`otros`: también se pueden poner en ella) y al final la decoración (`decoracion`); sin él, todo el catálogo, primero los muebles. '
        + 'Cada resultado trae su `id` (el `tipo` de anadir_elemento), su nombre, su categoría, las estancias para las que está pensado '
        + 'y sus medidas por defecto en cm. Para ver rangos, variantes y colores, ver_tipo.',
      inputSchema: z.object({
        texto: z.string().max(200).optional().describe('Lo que se busca, como «sofa», «mesa de centro» o «armario».'),
        tipoEstancia: z.enum(TIPOS_ESTANCIA).optional().describe('Pone primero los muebles de esa estancia y marca el grupo de cada resultado.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ texto, tipoEstancia }) => {
      const tipos = candidatos(tipoEstancia)
        .filter(({ def }) => texto === undefined || coincide(def, texto))
        .map(({ def, grupo }) => ({
          id: def.id, nombre: capitalizar(def.nombre), categoria: def.categoria, estancias: def.estancias,
          medidasPorDefecto: { ancho: def.medidas.ancho.defecto, fondo: def.medidas.fondo.defecto, alto: def.medidas.alto.defecto },
          ...(grupo && { grupo }),
        }))
      return respuestaJson({ total: tipos.length, tipos, ...(tipos.length === 0 && { nota: SIN_RESULTADOS }) })
    },
  )

  servidor.registerTool(
    'ver_tipo',
    {
      title: 'Ver un tipo del catálogo',
      description: 'Devuelve la ficha de un tipo del catálogo: lo que admite al añadirlo o editarlo. '
        + '`medidas`: el rango (`min`, `max`) y el valor por defecto de `ancho` (a lo largo del frente), `fondo` (de delante atrás) y `alto`, en cm. '
        + '`medidasExtra` (solo algunos tipos, como el armario esquinero): otras medidas propias, en cm, con su `clave`, su rango y su valor por defecto; '
        + 'se cambian con `medidasExtra` en anadir_elemento y editar_elemento. '
        + '`alturaSuelo`: a qué altura va por defecto y si se puede cambiar. `sePuedeVoltear`: si voltear_elemento le cambia el lado. '
        + '`variantes`: cada una con su `clave`, su valor por defecto y sus `valores` (el `valor` es lo que se pasa, con su tipo: texto, número o sí/no). '
        + 'Con `dependeDelMueble`, una variante no admite siempre todos sus valores, ni una medida extra todo su rango: depende de las medidas y de las '
        + 'otras variantes del mueble, y si algo no vale el error dice qué sí. '
        + '`zonasColor`: cada zona con su `clave`, su color por defecto (#rrggbb), su material de serie y, si se puede elegir, los `materiales` posibles.',
      inputSchema: z.object({ tipo: z.string().min(1).max(100).describe('El id del tipo, como «sofa» (los da buscar_en_catalogo).') }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ tipo }) => respuestaJson(fichaDeTipo(tipoDelCatalogo(tipo))),
  )
}
