import { describe, expect, it } from 'vitest'
import { apiSimulada, mensaje } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'

async function preparar() {
  const sim = apiSimulada()
  return { sim, mcp: await clienteMcp(sim) }
}

describe('enviar_sugerencia', () => {
  it('manda el tipo por nombre y el texto, sin correo', async () => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('enviar_sugerencia', { tipo: 'funcionalidad', texto: 'Me gustaría poder poner escaleras.' })

    expect(r.isError).toBe(false)
    expect(r.json()).toEqual({ enviada: true })
    const peticion = sim.peticiones.find((p) => p.method === 'POST')!
    expect(new URL(peticion.url).pathname).toBe('/sugerencias')
    expect(await peticion.json()).toEqual({ texto: 'Me gustaría poder poner escaleras.', tipo: 'funcionalidad' })
    expect(sim.sugerencias).toHaveLength(1)
  })

  it.each(['mejora', 'funcionalidad', 'error', 'pregunta', 'otra'])('admite el tipo %s', async (tipo) => {
    const { sim, mcp } = await preparar()

    expect((await mcp.llamar('enviar_sugerencia', { tipo, texto: 'Hola' })).isError).toBe(false)
    expect(sim.sugerencias[0].tipo).toBe(tipo)
  })

  it.each([
    ['un tipo que no es del contrato', { tipo: 'Mejora', texto: 'Hola' }],
    ['un texto vacío', { tipo: 'mejora', texto: '   ' }],
    ['un texto de más de 2000 caracteres', { tipo: 'mejora', texto: 'a'.repeat(2001) }],
  ])('rechaza %s sin llamar a la API', async (_caso, argumentos) => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('enviar_sugerencia', argumentos)

    expect(r.isError).toBe(true)
    expect(sim.llamadas().slice(1)).toEqual([])
  })

  it('un 429 devuelve el mensaje de la API', async () => {
    const { sim, mcp } = await preparar()
    sim.forzar('POST', '/sugerencias', mensaje('Demasiadas sugerencias: espera un poco.', 429))

    expect(await mcp.llamar('enviar_sugerencia', { tipo: 'error', texto: 'Hola' }))
      .toMatchObject({ isError: true, texto: 'Demasiadas sugerencias: espera un poco.' })
  })

  // La API da 502 también cuando el buzón no contesta a tiempo (15 s), y el buzón pudo guardarla: como cualquier 5xx,
  // no dice si ha llegado.
  it('el 502 del buzón dice que no se sabe si se ha enviado y no la repite', async () => {
    const { sim, mcp } = await preparar()
    sim.forzar('POST', '/sugerencias', mensaje('No se ha podido enviar la sugerencia. Inténtalo dentro de un rato.', 502))

    const r = await mcp.llamar('enviar_sugerencia', { tipo: 'error', texto: 'Hola' })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/^No se sabe si la sugerencia se ha enviado/)
    expect(sim.llamadas().slice(1)).toEqual(['POST /sugerencias'])
  })
})
