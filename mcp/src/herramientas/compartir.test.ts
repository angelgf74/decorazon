import { describe, expect, it } from 'vitest'
import { apiSimulada, disenoSimulado } from '../pruebas/apiSimulada'
import { clienteMcp, URL_DE_WEB } from '../pruebas/clienteMcp'

const NO_EXISTE = 'No existe ese diseño.'

async function preparar(datos: Parameters<typeof disenoSimulado>[0] = {}) {
  const diseno = disenoSimulado(datos)
  const sim = apiSimulada([diseno])
  return { sim, id: diseno.id, mcp: await clienteMcp(sim) }
}

describe('compartir_diseno', () => {
  it('crea el enlace y devuelve su dirección en la web', async () => {
    const { sim, mcp, id } = await preparar()

    const r = await mcp.llamar('compartir_diseno', { id })

    expect(r.isError).toBe(false)
    const enlace = sim.disenos.get(id)!.enlace!
    expect(r.json()).toEqual({ id, url: `${URL_DE_WEB}/compartido/${enlace}` })
    expect(sim.llamadas().slice(1)).toEqual([`PUT /disenos/${id}/enlace`])
  })

  it('con el diseño ya compartido devuelve el mismo enlace', async () => {
    const { mcp, id } = await preparar({ enlace: 'abc_123-XYZ' })

    const r = await mcp.llamar('compartir_diseno', { id })

    expect(r.json()).toEqual({ id, url: `${URL_DE_WEB}/compartido/abc_123-XYZ` })
  })

  it('un id que no es un GUID responde «No existe ese diseño.» sin llamar a la API', async () => {
    const { sim, mcp } = await preparar()

    expect(await mcp.llamar('compartir_diseno', { id: 'x' })).toMatchObject({ isError: true, texto: NO_EXISTE })
    expect(sim.llamadas().slice(1)).toEqual([])
  })

  it('un diseño que no existe responde «No existe ese diseño.»', async () => {
    const { mcp } = await preparar()

    expect(await mcp.llamar('compartir_diseno', { id: crypto.randomUUID() })).toMatchObject({ isError: true, texto: NO_EXISTE })
  })
})

describe('dejar_de_compartir', () => {
  it('retira el enlace', async () => {
    const { sim, mcp, id } = await preparar({ enlace: 'abc' })

    const r = await mcp.llamar('dejar_de_compartir', { id })

    expect(r.isError).toBe(false)
    expect(r.json()).toEqual({ id, compartido: false })
    expect(sim.disenos.get(id)!.enlace).toBeNull()
    expect(sim.llamadas().slice(1)).toEqual([`DELETE /disenos/${id}/enlace`])
  })

  it('un id que no es un GUID responde «No existe ese diseño.» sin llamar a la API', async () => {
    const { sim, mcp } = await preparar()

    expect(await mcp.llamar('dejar_de_compartir', { id: 'x' })).toMatchObject({ isError: true, texto: NO_EXISTE })
    expect(sim.llamadas().slice(1)).toEqual([])
  })

  it('un diseño que no existe responde «No existe ese diseño.»', async () => {
    const { mcp } = await preparar()

    expect(await mcp.llamar('dejar_de_compartir', { id: crypto.randomUUID() })).toMatchObject({ isError: true, texto: NO_EXISTE })
  })
})
