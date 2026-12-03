import { describe, expect, it } from 'vitest'
import { anadirElemento, catalogoBase, detectarConflictos, documentoNuevo, elementoNuevo, type DocumentoDiseno } from '../../../web/src/nucleo/index'
import { apiSimulada, disenoSimulado } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'

async function preparar(contenido: DocumentoDiseno) {
  const diseno = disenoSimulado({ contenido, version: 3 })
  const sim = apiSimulada([diseno])
  return { sim, disenoId: diseno.id, mcp: await clienteMcp(sim) }
}

describe('detectar_conflictos', () => {
  it('devuelve los mismos avisos y mensajes que el editor y no guarda nada', async () => {
    // Un sofá medio fuera de la estancia: error de fueraDeEstancia.
    const { documento } = anadirElemento(documentoNuevo('salon', 400, 300, 250), catalogoBase, 'sofa', { x: 50, y: 150 })
    const esperados = detectarConflictos(documento, catalogoBase)
    const { sim, mcp, disenoId } = await preparar(documento)

    const r = await mcp.llamar('detectar_conflictos', { disenoId })

    expect(r.isError).toBe(false)
    expect(esperados.length).toBeGreaterThan(0)
    expect(r.json<{ conflictos: unknown[] }>().conflictos).toEqual(esperados.map(({ tipo, gravedad, mensaje, ids }) => ({ tipo, gravedad, mensaje, ids })))
    expect(sim.llamadas().slice(1)).toEqual([`GET /disenos/${disenoId}`])
  })

  it('sin conflictos devuelve una lista vacía', async () => {
    const { mcp, disenoId } = await preparar(documentoNuevo('salon', 400, 300, 250))

    const r = await mcp.llamar('detectar_conflictos', { disenoId })

    expect(r.json()).toEqual({ conflictos: [] })
  })

  it('con 12 sofás superpuestos devuelve 50 conflictos y cuenta los que faltan', async () => {
    const sofas = Array.from({ length: 12 }, (_, i) => elementoNuevo(catalogoBase.get('sofa')!, { x: 400, y: 450 }, `s${i}`))
    const documento = { ...documentoNuevo('salon', 800, 600, 250), elementos: sofas }
    const total = detectarConflictos(documento, catalogoBase).length
    const { mcp, disenoId } = await preparar(documento)

    const r = await mcp.llamar('detectar_conflictos', { disenoId })

    const { conflictos, conflictosSinMostrar } = r.json<{ conflictos: unknown[]; conflictosSinMostrar?: number }>()
    expect(conflictos).toHaveLength(50)
    expect(conflictosSinMostrar).toBe(total - 50)
  })

  it('un diseño que no existe responde con error', async () => {
    const { mcp } = await preparar(documentoNuevo('salon', 400, 300, 250))

    const r = await mcp.llamar('detectar_conflictos', { disenoId: '00000000-0000-4000-8000-000000000000' })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/No existe ese diseño/)
  })
})
