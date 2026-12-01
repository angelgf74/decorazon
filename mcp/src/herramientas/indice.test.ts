import { describe, expect, it } from 'vitest'
import { apiSimulada } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'

const SOLO_LECTURA = ['mi_cuenta', 'listar_disenos', 'leer_diseno', 'exportar_diseno']

describe('tools/list', () => {
  it('trae las herramientas de cuenta, diseños, compartir y sugerencias, cada una con su descripción', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const herramientas = await mcp.herramientas()

    expect(herramientas.map((h) => h.name).sort()).toEqual([
      'borrar_diseno', 'compartir_diseno', 'crear_diseno', 'dejar_de_compartir', 'duplicar_diseno', 'enviar_sugerencia',
      'exportar_diseno', 'importar_diseno', 'leer_diseno', 'listar_disenos', 'mi_cuenta', 'recuperar_version_anterior', 'renombrar_diseno',
    ])
    for (const h of herramientas) expect(h.description?.length, h.name).toBeGreaterThan(20)
  })

  it('las de solo lectura lo declaran, y borrar_diseno se declara destructiva', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const herramientas = await mcp.herramientas()

    for (const h of herramientas) expect(h.annotations?.readOnlyHint === true, h.name).toBe(SOLO_LECTURA.includes(h.name))
    expect(herramientas.find((h) => h.name === 'borrar_diseno')!.annotations).toMatchObject({ destructiveHint: true })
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
