import { describe, expect, it } from 'vitest'
import {
  anadirAbertura, anadirEstructura, anadirElemento, catalogoBase, documentoNuevo,
  type Abertura, type DocumentoDiseno, type Estructura,
} from '../../../web/src/nucleo/index'
import { apiSimulada, disenoSimulado, type ApiSimulada } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'

interface Pared { pared: number; desde: { x: number; y: number }; hasta: { x: number; y: number }; longitud: number }
interface Conflicto { gravedad: string; mensaje: string; ids: string[] }

const sala = () => documentoNuevo('salon', 400, 300, 250)
const ele = () => documentoNuevo('salon', 400, 300, 250, { forma: 'ele', entranteAncho: 150, entranteLargo: 100, esquina: 'abajo-derecha' })

/** Aplica una operación del núcleo que tiene que salir bien, para preparar un diseño con aberturas o estructura. */
function con(doc: DocumentoDiseno, paso: (d: DocumentoDiseno) => { ok: boolean; documento?: DocumentoDiseno }): DocumentoDiseno {
  const r = paso(doc)
  if (!r.ok) throw new Error('preparación inválida')
  return r.documento!
}
const conPuerta = (doc: DocumentoDiseno, pared = 0) => {
  const d = con(doc, (x) => anadirAbertura(x, 'puerta', pared))
  return { doc: d, id: d.aberturas[0].id }
}
const conRadiador = (doc: DocumentoDiseno, pared = 0) => {
  const d = con(doc, (x) => anadirEstructura(x, 'radiador', pared))
  return { doc: d, id: d.estructura[0].id }
}

async function preparar(contenido: DocumentoDiseno = sala()) {
  const diseno = disenoSimulado({ contenido, version: 3 })
  const sim = apiSimulada([diseno])
  return { sim, disenoId: diseno.id, mcp: await clienteMcp(sim) }
}

const guardado = (sim: ApiSimulada, disenoId: string) => sim.disenos.get(disenoId)!.contenido as DocumentoDiseno
/** Las llamadas a la API de la herramienta, sin la comprobación del token que hace cada petición. */
const delaHerramienta = (sim: ApiSimulada) => sim.llamadas().filter((l) => l !== 'GET /cuentas/yo')
const puts = (sim: ApiSimulada) => sim.llamadas().filter((l) => l.startsWith('PUT ')).length

describe('editar_estancia', () => {
  it('guarda alto, grosor y colores de una vez, con un solo PUT y If-Match, y devuelve la estancia y las paredes', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('editar_estancia', { disenoId, alto: 270, grosorPared: 15, colorParedes: '#AABBCC', colorSuelo: '#112233' })

    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({
      cambiado: true,
      estancia: { alto: 270, grosorPared: 15, colorParedes: '#aabbcc', colorSuelo: '#112233' },
      conflictos: [],
    })
    expect(r.json<{ paredes: Pared[] }>().paredes.map((p) => p.longitud)).toEqual([400, 300, 400, 300])
    expect(guardado(sim, disenoId).estancia).toMatchObject({ alto: 270, grosorPared: 15, colorParedes: '#aabbcc', colorSuelo: '#112233' })
    expect(delaHerramienta(sim)).toEqual([`GET /disenos/${disenoId}`, `PUT /disenos/${disenoId}`])
    expect(sim.peticiones.find((p) => p.method === 'PUT')!.headers.get('If-Match')).toBe('"3"')
  })

  it('con ancho y largo redimensiona el rectángulo; con solo uno, conserva el otro', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('editar_estancia', { disenoId, ancho: 500 })

    expect(r.isError).toBe(false)
    expect(guardado(sim, disenoId).estancia.planta).toEqual([{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 300 }, { x: 0, y: 300 }])
    await mcp.llamar('editar_estancia', { disenoId, largo: 350 })
    expect(guardado(sim, disenoId).estancia.planta[2]).toEqual({ x: 500, y: 350 })
  })

  it('con ancho en una planta que no es rectangular, dice que no lo es y manda a editar_planta, sin guardar', async () => {
    const { sim, mcp, disenoId } = await preparar(ele())

    const r = await mcp.llamar('editar_estancia', { disenoId, ancho: 500 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/no es rectangular/)
    expect(r.texto).toMatch(/editar_planta/)
    expect(delaHerramienta(sim).filter((l) => l.startsWith('PUT'))).toEqual([])
  })

  it('un alto que dejaría una puerta por encima del techo llega como error con el motivo del núcleo y sin PUT', async () => {
    const { sim, mcp, disenoId } = await preparar(conPuerta(sala()).doc)

    const r = await mcp.llamar('editar_estancia', { disenoId, alto: 200 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/por encima del techo/)
    expect(puts(sim)).toBe(0)
  })

  it('sin nada que cambiar, o con un color que no es #rrggbb, responde con error y no guarda', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const vacio = await mcp.llamar('editar_estancia', { disenoId })
    const color = await mcp.llamar('editar_estancia', { disenoId, colorSuelo: 'rojo' })
    const alto = await mcp.llamar('editar_estancia', { disenoId, alto: 1000 })

    expect(vacio.isError).toBe(true)
    expect(vacio.texto).toMatch(/Indica qué cambiar/)
    expect(color.isError).toBe(true)
    expect(color.texto).toMatch(/#rrggbb/)
    expect(alto.isError).toBe(true)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('si lo pedido ya era así, no guarda y lo dice', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('editar_estancia', { disenoId, alto: 250, ancho: 400 })

    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({ cambiado: false, nota: expect.stringMatching(/no se ha guardado/) })
    expect(puts(sim)).toBe(0)
  })
})

describe('editar_planta', () => {
  it('cambiar_longitud mueve el final de la pared y devuelve las paredes numeradas', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('editar_planta', { disenoId, operacion: 'cambiar_longitud', pared: 0, longitud: 500 })

    expect(r.isError).toBe(false)
    const { cambiado, paredes } = r.json<{ cambiado: boolean; paredes: Pared[] }>()
    expect(cambiado).toBe(true)
    expect(paredes[0]).toEqual({ pared: 0, desde: { x: 0, y: 0 }, hasta: { x: 500, y: 0 }, longitud: 500 })
    expect(guardado(sim, disenoId).estancia.planta[1]).toEqual({ x: 500, y: 0 })
    expect(puts(sim)).toBe(1)
  })

  it('mover_vertice mueve la esquina', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('editar_planta', { disenoId, operacion: 'mover_vertice', vertice: 2, x: 450, y: 320 })

    expect(r.isError).toBe(false)
    expect(guardado(sim, disenoId).estancia.planta[2]).toEqual({ x: 450, y: 320 })
  })

  it('un vértice que cruzaría la planta llega como error con el motivo del núcleo y sin PUT', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('editar_planta', { disenoId, operacion: 'mover_vertice', vertice: 0, x: 500, y: 100 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/se cruzaría/)
    expect(puts(sim)).toBe(0)
  })

  it('partir_pared añade una esquina y renumera: la puerta de la pared 1 pasa a la 2, y la respuesta lo cuenta', async () => {
    const { doc, id } = conPuerta(sala(), 1)
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('editar_planta', { disenoId, operacion: 'partir_pared', pared: 0 })

    expect(r.isError).toBe(false)
    const { paredes, aberturas } = r.json<{ paredes: Pared[]; aberturas: Abertura[] }>()
    expect(paredes).toHaveLength(5)
    expect(paredes.map((p) => p.longitud)).toEqual([200, 200, 300, 400, 300])
    expect(aberturas.find((a) => a.id === id)!.pared).toBe(2)
    expect(guardado(sim, disenoId).aberturas[0].pared).toBe(2)
  })

  it('quitar_vertice une dos paredes; en una pared con puerta responde con el motivo del núcleo y sin PUT', async () => {
    const { sim, mcp, disenoId } = await preparar(ele())

    const bien = await mcp.llamar('editar_planta', { disenoId, operacion: 'quitar_vertice', vertice: 3 })
    expect(bien.isError).toBe(false)
    expect(guardado(sim, disenoId).estancia.planta).toHaveLength(5)

    const conPuertaEnLaPared = await preparar(conPuerta(ele(), 0).doc)
    const mal = await conPuertaEnLaPared.mcp.llamar('editar_planta', { disenoId: conPuertaEnLaPared.disenoId, operacion: 'quitar_vertice', vertice: 1 })
    expect(mal.isError).toBe(true)
    expect(mal.texto).toMatch(/Quita antes las puertas/)
    expect(puts(conPuertaEnLaPared.sim)).toBe(0)
  })

  it('si faltan parámetros de la operación, dice cuáles y no llama a la API', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const longitud = await mcp.llamar('editar_planta', { disenoId, operacion: 'cambiar_longitud', pared: 0 })
    const vertice = await mcp.llamar('editar_planta', { disenoId, operacion: 'mover_vertice', vertice: 1, x: 10 })

    expect(longitud.texto).toMatch(/cambiar_longitud.*falta.*longitud/)
    expect(vertice.texto).toMatch(/mover_vertice.*falta.*y\b/)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('los parámetros de otra operación sobran y se dice', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('editar_planta', { disenoId, operacion: 'partir_pared', pared: 0, longitud: 100 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/partir_pared.*no usa.*longitud/)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('una pared fuera de rango dice cuántas paredes hay y que se numeran desde 0; con un vértice, igual', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const pared = await mcp.llamar('editar_planta', { disenoId, operacion: 'partir_pared', pared: 7 })
    const vertice = await mcp.llamar('editar_planta', { disenoId, operacion: 'quitar_vertice', vertice: 4 })

    expect(pared.isError).toBe(true)
    expect(pared.texto).toMatch(/pared 7.*4 paredes.*desde 0/)
    expect(vertice.isError).toBe(true)
    expect(vertice.texto).toMatch(/vértice 4.*4 vértices.*desde 0/)
    expect(puts(sim)).toBe(0)
  })
})

describe('anadir_abertura', () => {
  it('una puerta sin más datos queda centrada en la pared, con las medidas de serie', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_abertura', { disenoId, tipo: 'puerta', pared: 0 })

    expect(r.isError).toBe(false)
    const { cambiado, abertura, conflictos } = r.json<{ cambiado: boolean; abertura: Abertura; conflictos: Conflicto[] }>()
    expect(cambiado).toBe(true)
    expect(abertura).toMatchObject({ tipo: 'puerta', pared: 0, posicion: 159, ancho: 82, alto: 203, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' })
    expect(conflictos).toEqual([])
    expect(guardado(sim, disenoId).aberturas).toEqual([abertura])
  })

  it('con los campos opcionales sigue siendo un solo PUT; sin posición, la centra con el ancho dado', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_abertura', { disenoId, tipo: 'puerta', pared: 1, ancho: 100, bisagra: 'derecha', hoja: 'corredera', abreHacia: 'fuera', alto: 210 })

    expect(r.isError).toBe(false)
    expect(puts(sim)).toBe(1)
    expect(r.json<{ abertura: Abertura }>().abertura).toMatchObject({ pared: 1, posicion: 100, ancho: 100, alto: 210, hoja: 'corredera', bisagra: 'derecha', abreHacia: 'fuera' })
    expect(guardado(sim, disenoId).aberturas).toHaveLength(1)
  })

  it('sin posición, no pisa la puerta que ya hay en esa pared, tampoco con otro ancho; con posición, manda la pedida y sale el conflicto', async () => {
    const { mcp, disenoId } = await preparar()
    await mcp.llamar('anadir_abertura', { disenoId, tipo: 'puerta', pared: 0 })

    const libre = (await mcp.llamar('anadir_abertura', { disenoId, tipo: 'ventana', pared: 0, ancho: 100 })).json<{ abertura: Abertura; conflictos: Conflicto[] }>()
    expect(libre.abertura.posicion).toBe(59)
    expect(libre.conflictos).toEqual([])

    const encima = (await mcp.llamar('anadir_abertura', { disenoId, tipo: 'ventana', pared: 0, posicion: 200 })).json<{ conflictos: Conflicto[] }>()
    expect(encima.conflictos).toMatchObject([{ tipo: 'solapeEnEstancia', gravedad: 'error', mensaje: 'La puerta y la ventana se solapan 41 cm' }])
  })

  it('con posición dada, la respeta; una ventana admite alturaSuelo y abreHaciaDentro', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_abertura', { disenoId, tipo: 'ventana', pared: 2, posicion: 20, ancho: 150, alto: 100, alturaSuelo: 100, abreHaciaDentro: false })

    expect(r.isError).toBe(false)
    expect(puts(sim)).toBe(1)
    expect(guardado(sim, disenoId).aberturas[0]).toMatchObject({ tipo: 'ventana', pared: 2, posicion: 20, ancho: 150, alto: 100, alturaSuelo: 100, abreHaciaDentro: false })
  })

  it('un campo que el tipo no tiene se rechaza diciendo cuáles tiene, sin guardar', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_abertura', { disenoId, tipo: 'puerta', pared: 0, alturaSuelo: 90 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/puerta.*alturaSuelo.*hoja, bisagra, abreHacia/)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('una puerta que no cabe en su pared llega como error con el motivo del núcleo y sin PUT', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_abertura', { disenoId, tipo: 'puerta', pared: 0, ancho: 450 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/ya no cabría en su pared/)
    expect(puts(sim)).toBe(0)
  })

  it('una pared fuera de rango dice cuántas paredes hay y que se numeran desde 0', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_abertura', { disenoId, tipo: 'ventana', pared: 9 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/pared 9.*4 paredes.*desde 0/)
    expect(puts(sim)).toBe(0)
  })
})

describe('editar_abertura', () => {
  it('cambia lo que se diga, deja lo demás y guarda con un PUT', async () => {
    const { doc, id } = conPuerta(sala())
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('editar_abertura', { disenoId, aberturaId: id, bisagra: 'derecha', posicion: 10 })

    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({ cambiado: true, abertura: { id, bisagra: 'derecha', posicion: 10, ancho: 82 } })
    expect(guardado(sim, disenoId).aberturas[0]).toMatchObject({ bisagra: 'derecha', posicion: 10, ancho: 82 })
    expect(puts(sim)).toBe(1)
  })

  it('pasarla a otra pared con `pared`', async () => {
    const { doc, id } = conPuerta(sala())
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('editar_abertura', { disenoId, aberturaId: id, pared: 1, posicion: 50 })

    expect(r.isError).toBe(false)
    expect(guardado(sim, disenoId).aberturas[0]).toMatchObject({ pared: 1, posicion: 50 })
  })

  it('un hueco que no cabe responde con el motivo del núcleo y sin PUT', async () => {
    const { doc, id } = conPuerta(sala())
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('editar_abertura', { disenoId, aberturaId: id, posicion: 380 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/ya no cabría en su pared/)
    expect(puts(sim)).toBe(0)
  })

  it('un id que no existe, o que es de un mueble o de la estructura, no guarda y lo dice', async () => {
    const r1 = conRadiador(conPuerta(sala()).doc)
    const { sim, mcp, disenoId } = await preparar(r1.doc)

    const falta = await mcp.llamar('editar_abertura', { disenoId, aberturaId: 'no-existe', ancho: 90 })
    const radiador = await mcp.llamar('editar_abertura', { disenoId, aberturaId: r1.id, ancho: 90 })

    expect(falta.isError).toBe(true)
    expect(falta.texto).toMatch(/No hay ninguna abertura «no-existe»/)
    expect(radiador.isError).toBe(true)
    expect(radiador.texto).toMatch(/editar_estructura/)
    expect(puts(sim)).toBe(0)
  })

  it('sin nada que cambiar, o con un campo de la otra clase, responde con error; con lo mismo que ya había, no guarda', async () => {
    const { doc, id } = conPuerta(sala())
    const { sim, mcp, disenoId } = await preparar(doc)

    const vacio = await mcp.llamar('editar_abertura', { disenoId, aberturaId: id })
    const otra = await mcp.llamar('editar_abertura', { disenoId, aberturaId: id, abreHaciaDentro: true })
    const igual = await mcp.llamar('editar_abertura', { disenoId, aberturaId: id, bisagra: 'izquierda' })

    expect(vacio.isError).toBe(true)
    expect(otra.isError).toBe(true)
    expect(otra.texto).toMatch(/puerta.*abreHaciaDentro/)
    expect(igual.json()).toMatchObject({ cambiado: false })
    expect(puts(sim)).toBe(0)
  })
})

describe('anadir_estructura', () => {
  it('una columna dentro de la planta, con sus campos opcionales, en un solo PUT', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_estructura', { disenoId, tipo: 'columna', ancho: 40, fondo: 50, rotacion: 45, centro: { x: 100, y: 100 } })

    expect(r.isError).toBe(false)
    expect(puts(sim)).toBe(1)
    expect(r.json<{ estructura: Estructura }>().estructura).toMatchObject({ tipo: 'columna', ancho: 40, fondo: 50, rotacion: 45, centro: { x: 100, y: 100 } })
    expect(guardado(sim, disenoId).estructura).toHaveLength(1)
  })

  it('un radiador sin posición esquiva la puerta de su pared, con el ancho dado', async () => {
    const { mcp, disenoId } = await preparar()
    await mcp.llamar('anadir_abertura', { disenoId, tipo: 'puerta', pared: 0 })

    const r = (await mcp.llamar('anadir_estructura', { disenoId, tipo: 'radiador', pared: 0, ancho: 60 })).json<{ estructura: { posicion: number }; conflictos: Conflicto[] }>()
    expect(r.estructura.posicion).toBe(99)
    expect(r.conflictos).toEqual([])
  })

  it('un radiador más hondo de lo normal esquiva una columna separada de la pared', async () => {
    const { mcp, disenoId } = await preparar()
    await mcp.llamar('anadir_estructura', { disenoId, tipo: 'columna', centro: { x: 200, y: 30 } })

    const r = (await mcp.llamar('anadir_estructura', { disenoId, tipo: 'radiador', pared: 0, fondo: 25 })).json<{ estructura: { posicion: number }; conflictos: Conflicto[] }>()
    expect(r.estructura.posicion).toBe(105)
    expect(r.conflictos).toEqual([])
  })

  it('una viga de serie cruza la estancia, y se puede dar canto y extremos', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_estructura', { disenoId, tipo: 'viga', canto: 40, desde: { x: 0, y: 150 }, hasta: { x: 400, y: 150 } })

    expect(r.isError).toBe(false)
    expect(guardado(sim, disenoId).estructura[0]).toMatchObject({ tipo: 'viga', canto: 40, desde: { x: 0, y: 150 }, hasta: { x: 400, y: 150 } })
  })

  it('un radiador necesita pared, queda centrado con el ancho dado y admite el resto de campos', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const sinPared = await mcp.llamar('anadir_estructura', { disenoId, tipo: 'radiador' })
    const r = await mcp.llamar('anadir_estructura', { disenoId, tipo: 'radiador', pared: 3, ancho: 100, alturaSuelo: 20 })

    expect(sinPared.isError).toBe(true)
    expect(sinPared.texto).toMatch(/radiador.*`pared`/)
    expect(r.isError).toBe(false)
    expect(puts(sim)).toBe(1)
    expect(guardado(sim, disenoId).estructura[0]).toMatchObject({ tipo: 'radiador', pared: 3, posicion: 100, ancho: 100, alturaSuelo: 20 })
  })

  it('`pared` no vale para una columna ni una viga; un campo de otro tipo se rechaza; ninguna llama a la API', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const pared = await mcp.llamar('anadir_estructura', { disenoId, tipo: 'columna', pared: 0 })
    const campo = await mcp.llamar('anadir_estructura', { disenoId, tipo: 'viga', rotacion: 10 })

    expect(pared.isError).toBe(true)
    expect(pared.texto).toMatch(/columna.*pared/)
    expect(campo.isError).toBe(true)
    expect(campo.texto).toMatch(/viga.*rotacion.*desde, hasta, ancho, canto/)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('un radiador en una pared fuera de rango dice cuántas paredes hay', async () => {
    const { mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_estructura', { disenoId, tipo: 'radiador', pared: 4 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/pared 4.*4 paredes.*desde 0/)
  })
})

describe('editar_estructura', () => {
  it('mueve una columna y la gira', async () => {
    const d = con(sala(), (x) => anadirEstructura(x, 'columna'))
    const { sim, mcp, disenoId } = await preparar(d)

    const r = await mcp.llamar('editar_estructura', { disenoId, estructuraId: d.estructura[0].id, centro: { x: 50, y: 60 }, rotacion: 30 })

    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({ cambiado: true, estructura: { tipo: 'columna', centro: { x: 50, y: 60 }, rotacion: 30 } })
    expect(puts(sim)).toBe(1)
  })

  it('cambia la posición de un radiador a lo largo de su pared', async () => {
    const { doc, id } = conRadiador(sala())
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('editar_estructura', { disenoId, estructuraId: id, posicion: 20 })

    expect(r.isError).toBe(false)
    expect(guardado(sim, disenoId).estructura[0]).toMatchObject({ tipo: 'radiador', posicion: 20 })
  })

  it('un campo de otro tipo se rechaza, un id inexistente o de otra clase no guarda, y un radiador que no cabe llega con el motivo', async () => {
    const { doc, id } = conRadiador(conPuerta(sala()).doc)
    const { sim, mcp, disenoId } = await preparar(doc)

    const campo = await mcp.llamar('editar_estructura', { disenoId, estructuraId: id, rotacion: 10 })
    const falta = await mcp.llamar('editar_estructura', { disenoId, estructuraId: 'no-existe', ancho: 20 })
    const abertura = await mcp.llamar('editar_estructura', { disenoId, estructuraId: doc.aberturas[0].id, ancho: 20 })
    const nocabe = await mcp.llamar('editar_estructura', { disenoId, estructuraId: id, posicion: 390 })

    expect(campo.texto).toMatch(/radiador.*rotacion/)
    expect(falta.texto).toMatch(/No hay ninguna pieza de estructura «no-existe»/)
    expect(abertura.texto).toMatch(/editar_abertura/)
    expect(nocabe.texto).toMatch(/ya no cabría en su pared/)
    for (const r of [campo, falta, abertura, nocabe]) expect(r.isError).toBe(true)
    expect(puts(sim)).toBe(0)
  })
})

describe('quitar_de_estancia', () => {
  it('quita una abertura y una pieza de estructura por su id, y dice qué ha quitado', async () => {
    const { doc, id: radiador } = conRadiador(conPuerta(sala()).doc)
    const puerta = doc.aberturas[0].id
    const { sim, mcp, disenoId } = await preparar(doc)

    const a = await mcp.llamar('quitar_de_estancia', { disenoId, id: puerta })
    const b = await mcp.llamar('quitar_de_estancia', { disenoId, id: radiador })

    expect(a.isError).toBe(false)
    expect(a.json()).toMatchObject({ cambiado: true, quitado: { id: puerta, tipo: 'puerta' }, conflictos: [] })
    expect(b.json()).toMatchObject({ quitado: { id: radiador, tipo: 'radiador' } })
    expect(guardado(sim, disenoId)).toMatchObject({ aberturas: [], estructura: [] })
    expect(puts(sim)).toBe(2)
  })

  it('un id que no existe no guarda y lo dice; el de un mueble manda a quitar_elementos', async () => {
    const r = anadirElemento(sala(), catalogoBase, 'sofa', { x: 200, y: 150 })
    const { sim, mcp, disenoId } = await preparar(r.documento)

    const falta = await mcp.llamar('quitar_de_estancia', { disenoId, id: 'no-existe' })
    const mueble = await mcp.llamar('quitar_de_estancia', { disenoId, id: r.id })

    expect(falta.isError).toBe(true)
    expect(falta.texto).toMatch(/No hay ninguna abertura ni pieza de estructura «no-existe»/)
    expect(mueble.isError).toBe(true)
    expect(mueble.texto).toMatch(/quitar_elementos/)
    expect(puts(sim)).toBe(0)
  })
})
