import { describe, expect, it } from 'vitest'
import { catalogoBase } from '../../../web/src/nucleo/index'
import { apiSimulada } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'
import { fichaDeTipo } from '../tipos'

interface TipoEncontrado { id: string; nombre: string; categoria: string; estancias: string[]; medidasPorDefecto: Record<string, number>; grupo?: string }
interface Busqueda { total: number; tipos: TipoEncontrado[]; nota?: string }

async function preparar() {
  const sim = apiSimulada()
  return { sim, mcp: await clienteMcp(sim) }
}

const ids = (b: Busqueda) => b.tipos.map((t) => t.id)

describe('buscar_en_catalogo', () => {
  it('encuentra «sofa» sin tilde y «SOFÁ» con tilde y mayúsculas, por el nombre y por el id', async () => {
    const { mcp } = await preparar()

    for (const texto of ['sofa', 'SOFÁ']) {
      const r = await mcp.llamar('buscar_en_catalogo', { texto })
      expect(r.isError).toBe(false)
      expect(ids(r.json<Busqueda>()).sort()).toEqual(['sofa', 'sofa-cama', 'sofa-rinconera'])
    }
  })

  it('busca también en el nombre: «plato» da el plato de ducha, cuyo id es «ducha»', async () => {
    const { mcp } = await preparar()

    const r = (await mcp.llamar('buscar_en_catalogo', { texto: 'plato' })).json<Busqueda>()

    expect(ids(r)).toEqual(['ducha'])
    expect(r.tipos[0]).toEqual({ id: 'ducha', nombre: 'Plato de ducha', categoria: 'mueble', estancias: ['bano'], medidasPorDefecto: expect.any(Object) })
  })

  it('con varias palabras, cada una tiene que estar: «mesa centro» da la mesa de centro', async () => {
    const { mcp } = await preparar()

    expect(ids((await mcp.llamar('buscar_en_catalogo', { texto: 'mesa centro' })).json<Busqueda>())).toEqual(['mesa-centro'])
  })

  it('con tipoEstancia, primero los de esa estancia y después los demás, cada uno con su grupo: el armario del dormitorio también sale en el baño', async () => {
    const { mcp } = await preparar()

    const r = (await mcp.llamar('buscar_en_catalogo', { texto: 'armario', tipoEstancia: 'bano' })).json<Busqueda>()

    expect(r.tipos.map(({ id, grupo }) => [id, grupo])).toEqual([
      ['armario-espejo', 'deLaEstancia'], ['armario', 'otros'], ['armario-esquinero', 'otros'],
    ])
  })

  it('sin texto y con tipoEstancia, todo el catálogo: los de la estancia, los demás muebles y la decoración, en ese orden', async () => {
    const { mcp } = await preparar()

    const { tipos, total } = (await mcp.llamar('buscar_en_catalogo', { tipoEstancia: 'bano' })).json<Busqueda>()

    expect(total).toBe(catalogoBase.size)
    const grupos = tipos.map((t) => t.grupo)
    expect([...new Set(grupos)]).toEqual(['deLaEstancia', 'otros', 'decoracion'])
    expect(tipos.filter((t) => t.grupo === 'deLaEstancia').every((t) => t.categoria === 'mueble' && t.estancias.includes('bano'))).toBe(true)
    expect(tipos.filter((t) => t.grupo === 'otros').every((t) => t.categoria === 'mueble' && !t.estancias.includes('bano'))).toBe(true)
    expect(tipos.filter((t) => t.grupo === 'decoracion').every((t) => t.categoria === 'decoracion')).toBe(true)
    expect(tipos.find((t) => t.id === 'inodoro')!.grupo).toBe('deLaEstancia')
    expect(tipos.find((t) => t.id === 'sofa')!.grupo).toBe('otros')
  })

  it('sin nada, todo el catálogo, sin grupo y sin llamar a la API más que para el token', async () => {
    const { sim, mcp } = await preparar()

    const r = (await mcp.llamar('buscar_en_catalogo')).json<Busqueda>()

    expect(r.total).toBe(catalogoBase.size)
    expect(r.tipos.some((t) => 'grupo' in t)).toBe(false)
    expect(sim.llamadas()).toEqual(['GET /cuentas/yo'])
  })

  it('si nada coincide, lo dice y sugiere qué probar', async () => {
    const { mcp } = await preparar()

    const r = (await mcp.llamar('buscar_en_catalogo', { texto: 'trono', tipoEstancia: 'salon' })).json<Busqueda>()

    expect(r).toMatchObject({ total: 0, tipos: [] })
    expect(r.nota).toMatch(/otra palabra/)
  })
})

describe('ver_tipo', () => {
  it('devuelve la ficha del tipo', async () => {
    const { mcp } = await preparar()

    const r = await mcp.llamar('ver_tipo', { tipo: 'sofa' })

    expect(r.isError).toBe(false)
    expect(r.json()).toEqual(JSON.parse(JSON.stringify(fichaDeTipo(catalogoBase.get('sofa')!))))
  })

  it('con un tipo que no existe, responde con parecidos', async () => {
    const { mcp } = await preparar()

    const r = await mcp.llamar('ver_tipo', { tipo: 'sillón' })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/sillon\b/)
  })
})
