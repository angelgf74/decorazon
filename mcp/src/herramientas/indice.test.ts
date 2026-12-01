import { describe, expect, it } from 'vitest'
import { apiSimulada } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'

const SOLO_LECTURA = ['mi_cuenta', 'listar_disenos', 'leer_diseno', 'exportar_diseno', 'buscar_en_catalogo', 'ver_tipo']
const CON_COORDENADAS = ['anadir_elemento', 'mover_elemento']

describe('tools/list', () => {
  it('trae las herramientas de cuenta, diseños, compartir, catálogo, elementos y sugerencias, cada una con su descripción', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const herramientas = await mcp.herramientas()

    expect(herramientas.map((h) => h.name).sort()).toEqual([
      'anadir_elemento', 'borrar_diseno', 'buscar_en_catalogo', 'compartir_diseno', 'crear_diseno', 'dejar_de_compartir', 'duplicar_diseno',
      'duplicar_elemento', 'editar_elemento', 'enviar_sugerencia', 'exportar_diseno', 'importar_diseno', 'leer_diseno', 'listar_disenos',
      'mi_cuenta', 'mover_elemento', 'quitar_elementos', 'recuperar_version_anterior', 'renombrar_diseno', 'ver_tipo', 'voltear_elemento',
    ])
    for (const h of herramientas) expect(h.description?.length, h.name).toBeGreaterThan(20)
  })

  it('las de solo lectura lo declaran, y borrar_diseno y quitar_elementos se declaran destructivas', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const herramientas = await mcp.herramientas()

    for (const h of herramientas) expect(h.annotations?.readOnlyHint === true, h.name).toBe(SOLO_LECTURA.includes(h.name))
    for (const nombre of ['borrar_diseno', 'quitar_elementos']) {
      expect(herramientas.find((h) => h.name === nombre)!.annotations, nombre).toMatchObject({ destructiveHint: true })
    }
  })

  it('las que llevan coordenadas explican unidades, ejes, que x e y son el centro, el sentido del giro y el imán', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()

    for (const nombre of CON_COORDENADAS) {
      const descripcion = herramientas.find((h) => h.name === nombre)!.description!
      for (const frase of [/cm/, /x .*derecha/, /y .*abajo/, /centro/, /grados/, /agujas del reloj/, /frente/, /imán/]) expect(descripcion, nombre).toMatch(frase)
    }
  })

  it('las que dan medidas, variantes o colores aconsejan llamar antes a ver_tipo', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()

    for (const nombre of ['anadir_elemento', 'editar_elemento']) {
      expect(herramientas.find((h) => h.name === nombre)!.description, nombre).toMatch(/Antes conviene llamar a ver_tipo/)
    }
  })

  it('mover_elemento imanta por defecto: conIman no es obligatorio y vale verdadero si no se da', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const mover = (await mcp.herramientas()).find((h) => h.name === 'mover_elemento')!

    expect(mover.inputSchema.required).toEqual(['disenoId', 'elementoId'])
    expect(mover.inputSchema.properties?.conIman).toMatchObject({ type: 'boolean', default: true })
  })

  it('leer_diseno explica las unidades, la numeración de las paredes y la posición de las aberturas; crear_diseno, los tipos y el entrante', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()
    const descripcion = (nombre: string) => herramientas.find((h) => h.name === nombre)!.description!

    const leer = descripcion('leer_diseno')
    for (const frase of [/cm/, /x .*derecha/, /y .*abajo/, /grados/, /desde 0/, /posicion/, /extremo/, /pared:/]) expect(leer).toMatch(frase)
    const crear = descripcion('crear_diseno')
    for (const frase of [/dormitorio/, /salon/, /cocina/, /despacho/, /bano/, /entranteAncho/, /entranteLargo/]) expect(crear).toMatch(frase)
  })
})
