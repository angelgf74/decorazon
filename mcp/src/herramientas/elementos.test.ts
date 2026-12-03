import { describe, expect, it, vi } from 'vitest'
import {
  anadirElemento, bloquearElemento, catalogoBase, desplazarElemento, detectarConflictos, documentoNuevo, editarElemento, renombrarElemento, vincularTienda,
  type DocumentoDiseno, type Elemento,
} from '../../../web/src/nucleo/index'
import { apiSimulada, disenoSimulado, type ApiSimulada } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'
import { resumenDeElemento } from '../resumen'

interface Respuesta {
  cambiado: boolean
  nota?: string
  elemento: Record<string, unknown> & { id: string }
  antes?: Record<string, unknown> & { id: string }
  conflictos: { tipo: string; gravedad: string; mensaje: string; ids: string[] }[]
}

const comoJson = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

/** Con la fecha y hora del sistema fijadas (solo `Date`: los temporizadores del servidor siguen siendo los de verdad). */
async function aLas<T>(instante: string, accion: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(instante))
  try {
    return await accion()
  } finally {
    vi.useRealTimers()
  }
}

const sala = () => documentoNuevo('salon', 400, 300, 250)

/** El documento con un mueble más (imantado, como lo pone el editor) y el id que le ha tocado. */
function con(doc: DocumentoDiseno, tipo: string, posicion = { x: 200, y: 150 }) {
  const r = anadirElemento(doc, catalogoBase, tipo, posicion)
  return { doc: r.documento, id: r.id }
}

async function preparar(contenido: DocumentoDiseno = sala()) {
  const diseno = disenoSimulado({ contenido, version: 3 })
  const sim = apiSimulada([diseno])
  return { sim, disenoId: diseno.id, mcp: await clienteMcp(sim) }
}

/** Un salón con un sofá en el centro, lejos de las paredes. */
async function conSofa(cambiar: (doc: DocumentoDiseno, id: string) => DocumentoDiseno = (d) => d) {
  const { doc, id } = con(sala(), 'sofa')
  return { ...(await preparar(cambiar(doc, id))), sofaId: id }
}

const guardado = (sim: ApiSimulada, disenoId: string) => sim.disenos.get(disenoId)!.contenido as DocumentoDiseno
const elementoGuardado = (sim: ApiSimulada, disenoId: string, id: string): Elemento | undefined =>
  guardado(sim, disenoId).elementos.find((e) => e.id === id)
/** Las llamadas a la API que hizo la herramienta, sin la comprobación del token que hace cada petición. */
const delaHerramienta = (sim: ApiSimulada) => sim.llamadas().slice(1)
const puts = (sim: ApiSimulada) => sim.llamadas().filter((l) => l.startsWith('PUT ')).length

describe('anadir_elemento', () => {
  it('si el cambio dejaría el diseño demasiado grande, no guarda', async () => {
    const { doc } = con(sala(), 'sofa')
    const lleno = { ...doc, elementos: Array.from({ length: 100 }, (_, i) => ({ ...doc.elementos[0], id: `e${i}` })) }
    const { sim, mcp, disenoId } = await preparar(lleno)

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'silla', x: 100, y: 100 })

    expect(r).toMatchObject({ isError: true, texto: 'No se ha guardado: el cambio dejaría el diseño demasiado grande para manejarlo desde un agente (101 muebles; el máximo es 100).' })
    expect(puts(sim)).toBe(0)
  })

  it('con un tipo que no existe responde con parecidos y no llama a la API', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'sofá', x: 200, y: 150 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/No existe el tipo «sofá».*sofa\b/)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('con una medida fuera de rango responde con el rango admitido y no llama a la API', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'sofa', x: 200, y: 150, medidas: { ancho: 400 } })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/140 a 320 cm/)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('guarda el mueble con If-Match y devuelve el elemento con su id nuevo y los conflictos', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'sofa', x: 200, y: 150 })

    expect(r.isError).toBe(false)
    const { cambiado, elemento, conflictos } = r.json<Respuesta>()
    expect(cambiado).toBe(true)
    expect(elemento).toMatchObject({ tipo: 'sofa', nombre: 'Sofá', posicion: { x: 200, y: 150 }, rotacion: 0, medidas: { ancho: 200, fondo: 90, alto: 85 } })
    expect(conflictos).toEqual([])
    expect(elementoGuardado(sim, disenoId, elemento.id)).toMatchObject({ tipo: 'sofa', posicion: { x: 200, y: 150 } })
    expect(delaHerramienta(sim)).toEqual([`GET /disenos/${disenoId}`, `PUT /disenos/${disenoId}`])
    expect(sim.peticiones.find((p) => p.method === 'PUT')!.headers.get('If-Match')).toBe('"3"')
  })

  it('con medidas, variantes, colores, giro y nombre, todo va en un solo PUT', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_elemento', {
      disenoId, tipo: 'sofa', x: 200, y: 150, rotacion: 90,
      medidas: { ancho: 240 }, variantes: { chaise: 'izquierda' }, colores: { tapizado: '#AABBCC' }, nombre: 'Sofá de Ana',
    })

    expect(r.isError).toBe(false)
    expect(puts(sim)).toBe(1)
    const { id } = r.json<Respuesta>().elemento
    expect(elementoGuardado(sim, disenoId, id)).toMatchObject({
      posicion: { x: 200, y: 150 }, rotacion: 90, medidas: { ancho: 240, fondo: 90, alto: 85 },
      variantes: { plazas: 3, chaise: 'izquierda' }, colores: { tapizado: '#aabbcc' }, nombre: 'Sofá de Ana',
    })
  })

  it('cerca de una pared, el imán lo pega a ella, como en el editor', async () => {
    const { mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'sofa', x: 200, y: 250 })

    expect(r.json<Respuesta>().elemento.posicion).toEqual({ x: 200, y: 255 })
  })

  it('un mueble que se sale de la estancia se guarda y la respuesta trae el conflicto fueraDeEstancia', async () => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'sofa', x: 50, y: 150 })

    expect(r.isError).toBe(false)
    const { elemento, conflictos } = r.json<Respuesta>()
    const fuera = detectarConflictos(guardado(sim, disenoId), catalogoBase).find((c) => c.tipo === 'fueraDeEstancia')!
    expect(fuera.ids).toEqual([elemento.id])
    expect(conflictos).toContainEqual({ tipo: 'fueraDeEstancia', gravedad: 'error', mensaje: fuera.mensaje, ids: [elemento.id] })
    expect(fuera.mensaje).toBe('El sofá atraviesa la pared: sobran 50 cm')
  })

  it('tras un 412 lo añade sobre lo que se guardó entretanto y devuelve el id del intento que se guarda', async () => {
    const { sim, mcp, disenoId } = await preparar()
    let idDelPrimerIntento = ''
    sim.forzar('PUT', '/disenos/{id}', async (peticion) => {
      const { contenido } = await peticion.json() as { contenido: DocumentoDiseno }
      idDelPrimerIntento = contenido.elementos.at(-1)!.id
      // Entre la lectura y el guardado, la web añade una mesa de centro.
      sim.guardarDesdeOtroSitio(disenoId, (doc) => con(doc, 'mesa-centro', { x: 200, y: 240 }).doc)
      return Response.json({ mensaje: 'El diseño ha cambiado en otro sitio.', version: 4 }, { status: 412 })
    })

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'sofa', x: 200, y: 50 })

    expect(r.isError).toBe(false)
    const { id } = r.json<Respuesta>().elemento
    expect(id).not.toBe(idDelPrimerIntento)
    expect(guardado(sim, disenoId).elementos.map((e) => e.tipo)).toEqual(['mesa-centro', 'sofa'])
    expect(elementoGuardado(sim, disenoId, id)).toMatchObject({ tipo: 'sofa' })
  })

  it('con medidasExtra, las del tipo (el armario esquinero) se guardan con las demás', async () => {
    const { sim, mcp, disenoId } = await preparar(documentoNuevo('dormitorio', 400, 300, 250))

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'armario-esquinero', x: 55, y: 55, medidasExtra: { anchoAla: 40, huecoAncho: 20, huecoFondo: 30 } })

    expect(r.isError).toBe(false)
    expect(elementoGuardado(sim, disenoId, r.json<Respuesta>().elemento.id)!.medidasExtra).toEqual({ profundidadFondo: 58, anchoAla: 40, huecoAncho: 20, huecoFondo: 30 })
  })

  it.each([
    ['una x desmesurada', { x: 1e6 }],
    ['una y desmesurada', { y: -1e6 }],
    ['un giro de más de una vuelta', { rotacion: 400 }],
    ['una medida desmesurada', { medidas: { ancho: 1e300 } }],
  ])('rechaza %s sin llamar a la API', async (_caso, cambios) => {
    const { sim, mcp, disenoId } = await preparar()

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'sofa', x: 200, y: 150, ...cambios })

    expect(r.isError).toBe(true)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('una variante que el mueble no admite con sus medidas se rechaza sin guardar, diciendo cuál vale', async () => {
    const { sim, mcp, disenoId } = await preparar(documentoNuevo('dormitorio', 400, 300, 250))

    const r = await mcp.llamar('anadir_elemento', { disenoId, tipo: 'cama', x: 200, y: 150, medidas: { alto: 30 }, variantes: { base: 'canape' } })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/«base».*"patas"/)
    expect(puts(sim)).toBe(0)
  })
})

describe('mover_elemento', () => {
  it('con imán (por defecto), si lo deja cerca de una pared lo pega a ella', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: sofaId, y: 250 })

    expect(r.isError).toBe(false)
    expect(r.json<Respuesta>()).toMatchObject({ cambiado: true, elemento: { id: sofaId, posicion: { x: 200, y: 255 } } })
    expect(elementoGuardado(sim, disenoId, sofaId)!.posicion).toEqual({ x: 200, y: 255 })
  })

  it('sin imán, el centro queda exactamente donde se pide', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: sofaId, x: 210.5, y: 250, conIman: false })

    expect(r.json<Respuesta>().elemento.posicion).toEqual({ x: 210.5, y: 250 })
    expect(elementoGuardado(sim, disenoId, sofaId)!.posicion).toEqual({ x: 210.5, y: 250 })
  })

  it('rotacion sola gira sin mover', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: sofaId, rotacion: 90 })

    expect(r.json<Respuesta>().elemento).toMatchObject({ posicion: { x: 200, y: 150 }, rotacion: 90 })
    expect(elementoGuardado(sim, disenoId, sofaId)).toMatchObject({ posicion: { x: 200, y: 150 }, rotacion: 90 })
  })

  it('sin imán, gira y deja el centro donde estaba', async () => {
    const { mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: sofaId, rotacion: 45, conIman: false })

    expect(r.json<Respuesta>().elemento).toMatchObject({ posicion: { x: 200, y: 150 }, rotacion: 45 })
  })

  it('sobre un bloqueado responde que está bloqueado, cómo desbloquearlo, y no guarda', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa((d, id) => bloquearElemento(d, id, true))

    for (const conIman of [true, false]) {
      const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: sofaId, x: 100, rotacion: 90, conIman })

      expect(r.isError).toBe(true)
      expect(r.texto).toMatch(/está bloqueado/)
      expect(r.texto).toMatch(/editar_elemento \(bloqueado: false\)/)
    }
    expect(puts(sim)).toBe(0)
  })

  it('si ya está ahí, no guarda nada y lo dice', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: sofaId, x: 200, y: 150 })

    expect(r.isError).toBe(false)
    expect(r.json<Respuesta>()).toMatchObject({ cambiado: false, nota: expect.stringMatching(/No ha cambiado nada/) })
    expect(puts(sim)).toBe(0)
  })

  it('sin imán, tras un 412 calcula el desplazamiento sobre la posición que lee de nuevo', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()
    sim.forzar('PUT', '/disenos/{id}', () => {
      // Entre la lectura y el guardado, la web mueve el sofá 30 cm a la derecha.
      sim.guardarDesdeOtroSitio(disenoId, (doc) => desplazarElemento(doc, sofaId, 30, 0))
      return Response.json({ mensaje: 'El diseño ha cambiado en otro sitio.', version: 4 }, { status: 412 })
    })

    const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: sofaId, x: 100, conIman: false })

    expect(r.isError).toBe(false)
    expect(puts(sim)).toBe(2)
    expect(elementoGuardado(sim, disenoId, sofaId)!.posicion).toEqual({ x: 100, y: 150 })
  })

  it('un elemento que no existe responde que no está y no guarda', async () => {
    const { sim, mcp, disenoId } = await conSofa()

    const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: 'no-existe', x: 100 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/«no-existe»/)
    expect(puts(sim)).toBe(0)
  })

  it('sin x, y ni rotacion pide qué hacer, sin llamar a la API', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('mover_elemento', { disenoId, elementoId: sofaId })

    expect(r.isError).toBe(true)
    expect(delaHerramienta(sim)).toEqual([])
  })
})

describe('editar_elemento', () => {
  it.each([
    ['una variante que el tipo no tiene', { variantes: { color: 'rojo' } }, /no tiene la variante «color»/],
    ['un valor que la variante no admite', { variantes: { chaise: 'arriba' } }, /"no", "izquierda" o "derecha"/],
    ['una zona de color que el tipo no tiene', { colores: { cojines: '#112233' } }, /no tiene la zona de color «cojines»/],
    ['un material que la zona no ofrece', { materiales: { patas: 'vidrio' } }, /madera, metal o lacado/],
    ['un material en una zona que no deja elegirlo', { materiales: { tapizado: 'madera' } }, /no deja elegir/],
    ['una medida fuera de rango', { medidas: { alto: 200 } }, /70 a 100 cm/],
  ])('rechaza %s, dice qué vale y no guarda', async (_caso, cambios, motivo) => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, ...cambios })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(motivo)
    expect(delaHerramienta(sim)).toEqual([`GET /disenos/${disenoId}`])
  })

  it('bloqueado: false lo libera (el campo deja de guardarse)', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa((d, id) => bloquearElemento(d, id, true))

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, bloqueado: false })

    expect(r.json<Respuesta>().elemento).toMatchObject({ bloqueado: false })
    expect(elementoGuardado(sim, disenoId, sofaId)).not.toHaveProperty('bloqueado')
  })

  it('nombre "" quita el nombre propio', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa((d, id) => renombrarElemento(d, id, 'Sofá de Ana'))

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, nombre: '' })

    expect(r.json<Respuesta>().elemento).toMatchObject({ nombre: 'Sofá' })
    expect(elementoGuardado(sim, disenoId, sofaId)).not.toHaveProperty('nombre')
  })

  // `nombre` es el que se enseña: sin nombre propio, el del producto o el del tipo. Devolverlo como nombre propio al
  // deshacer se lo pondría; `nombrePropio` solo está si lo tiene, y "" lo quita.
  it.each([
    ['genérico', (d: DocumentoDiseno) => d, 'Sofá'],
    ['de tienda', (d: DocumentoDiseno, id: string) => vincularTienda(d, catalogoBase, id, { tipo: 'tienda', proveedor: 'IKEA', nombre: 'KIVIK' }, { ancho: 228, fondo: 95, alto: 83 }), 'KIVIK'],
  ])('en un mueble %s sin nombre propio, `antes` no trae nombrePropio y `nombre: antes.nombrePropio ?? ""` deshace el renombrado', async (_caso, cambiar, mostrado) => {
    const { sim, mcp, disenoId, sofaId } = await conSofa(cambiar)

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, nombre: 'Sofá de Ana' })

    const { elemento, antes } = r.json<Respuesta>()
    expect(elemento).toMatchObject({ nombre: 'Sofá de Ana', nombrePropio: 'Sofá de Ana' })
    expect(antes).toMatchObject({ nombre: mostrado })
    expect(antes).not.toHaveProperty('nombrePropio')

    const deshecho = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, nombre: (antes!.nombrePropio as string | undefined) ?? '' })

    expect(deshecho.json<Respuesta>().elemento).toMatchObject({ nombre: mostrado })
    expect(deshecho.json<Respuesta>().elemento).not.toHaveProperty('nombrePropio')
    expect(elementoGuardado(sim, disenoId, sofaId)).not.toHaveProperty('nombre')
  })

  it('varias propiedades en una sola llamada son un solo PUT', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('editar_elemento', {
      disenoId, elementoId: sofaId, medidas: { ancho: 220 }, variantes: { chaise: 'izquierda', plazas: 2 },
      colores: { tapizado: '#112233' }, materiales: { patas: 'metal' }, nombre: 'Sofá grande', bloqueado: true,
    })

    expect(r.isError).toBe(false)
    expect(delaHerramienta(sim)).toEqual([`GET /disenos/${disenoId}`, `PUT /disenos/${disenoId}`])
    expect(elementoGuardado(sim, disenoId, sofaId)).toMatchObject({
      medidas: { ancho: 220 }, variantes: { chaise: 'izquierda', plazas: 2 }, colores: { tapizado: '#112233' },
      materiales: { patas: 'metal' }, nombre: 'Sofá grande', bloqueado: true,
    })
  })

  it('la altura desde el suelo, en un tipo que la deja cambiar', async () => {
    const { doc, id } = con(sala(), 'cuadro', { x: 200, y: 5 })
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: id, alturaSuelo: 120 })

    expect(r.isError).toBe(false)
    expect(elementoGuardado(sim, disenoId, id)!.alturaSuelo).toBe(120)
  })

  it('con tipo, lo convierte en otro tipo con el mismo id, y `antes` trae el elemento como era', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa((d, id) => editarElemento(d, catalogoBase, id, { variantes: { chaise: 'izquierda' } }))
    const original = comoJson(resumenDeElemento(elementoGuardado(sim, disenoId, sofaId)!))

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, tipo: 'sofa-cama' })

    const { elemento, antes } = r.json<Respuesta>()
    expect(elemento).toMatchObject({ id: sofaId, tipo: 'sofa-cama' })
    expect(antes).toEqual(original)
    expect(antes).toMatchObject({ tipo: 'sofa', variantes: { chaise: 'izquierda' } })
    expect(elementoGuardado(sim, disenoId, sofaId)!.tipo).toBe('sofa-cama')
  })

  it('con tipo y, a la vez, variantes y colores que solo tiene el tipo nuevo, todo en un PUT', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, tipo: 'sofa-cama', variantes: { abierto: true }, colores: { colchon: '#FFFFFF' } })

    expect(r.isError).toBe(false)
    expect(puts(sim)).toBe(1)
    expect(elementoGuardado(sim, disenoId, sofaId)).toMatchObject({ tipo: 'sofa-cama', variantes: { abierto: true }, colores: { colchon: '#ffffff' } })
  })

  it('con tipo, las variantes del tipo viejo que el nuevo no tiene se rechazan sin guardar', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, tipo: 'sofa-cama', variantes: { chaise: 'izquierda' } })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/«sofá cama» no tiene la variante «chaise»/)
    expect(puts(sim)).toBe(0)
  })

  const esquinero = () => con(documentoNuevo('dormitorio', 400, 300, 250), 'armario-esquinero', { x: 55, y: 55 })

  it('medidasExtra cambia las medidas propias del tipo, como en el panel del editor', async () => {
    const { doc, id } = esquinero()
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: id, medidasExtra: { anchoAla: 45, huecoAncho: 25, huecoFondo: 30 } })

    expect(r.isError).toBe(false)
    expect(r.json<Respuesta>().elemento.medidasExtra).toEqual({ profundidadFondo: 58, anchoAla: 45, huecoAncho: 25, huecoFondo: 30 })
    expect(elementoGuardado(sim, disenoId, id)!.medidasExtra).toEqual({ profundidadFondo: 58, anchoAla: 45, huecoAncho: 25, huecoFondo: 30 })
  })

  it.each([
    ['una medida extra que el tipo no tiene', { medidasExtra: { estantes: 3 } }, /no tiene la medida «estantes».*profundidadFondo, anchoAla, huecoAncho, huecoFondo/],
    ['una medida extra fuera del rango del tipo', { medidasExtra: { anchoAla: 90 } }, /«anchoAla».*30 a 70 cm/],
    ['una medida extra fuera del rango que deja el mueble', { medidasExtra: { anchoAla: 40, huecoAncho: 35 } }, /«huecoAncho».*0 a 30 cm/],
  ])('rechaza %s, diciendo qué vale, y no guarda', async (_caso, cambios, motivo) => {
    const { doc, id } = esquinero()
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: id, ...cambios })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(motivo)
    expect(puts(sim)).toBe(0)
  })

  it('medidasExtra en un tipo que no tiene ninguna se rechaza', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, medidasExtra: { anchoAla: 40 } })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/«sofá» no tiene medidas extra/)
    expect(puts(sim)).toBe(0)
  })

  it('con un tipo que no existe responde con parecidos sin llamar a la API', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, tipo: 'sofacama' })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/sofa-cama/)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('con producto, lo hace de esa tienda con sus medidas, la dirección limpia y el precio con la fecha de hoy en España', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    // Las 23:30 en UTC del 1 de diciembre ya son las 00:30 del 2 en Madrid.
    const r = await aLas('2026-12-01T23:30:00Z', () => mcp.llamar('editar_elemento', {
      disenoId, elementoId: sofaId, medidas: { ancho: 228 },
      producto: { proveedor: 'IKEA', nombre: 'KIVIK', referencia: '494.405.71', url: 'ikea.com/es/es/p/kivik?utm_source=x', precio: 599 },
    }))

    expect(r.isError).toBe(false)
    expect(elementoGuardado(sim, disenoId, sofaId)).toMatchObject({
      medidas: { ancho: 228 },
      origen: {
        tipo: 'tienda', proveedor: 'IKEA', nombre: 'KIVIK', referencia: '494.405.71', url: 'https://ikea.com/es/es/p/kivik',
        precio: 599, fechaPrecio: '2026-12-02',
      },
    })
    expect(r.json<Respuesta>().elemento).toMatchObject({ nombre: 'KIVIK', producto: { proveedor: 'IKEA' } })
  })

  it('en verano, la fecha del precio también es la de Madrid', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    await aLas('2026-07-15T22:30:00Z', () => mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, producto: { proveedor: 'IKEA', nombre: 'KIVIK', precio: 599 } }))

    expect(elementoGuardado(sim, disenoId, sofaId)!.origen).toMatchObject({ fechaPrecio: '2026-07-16' })
  })

  const deTienda = (d: DocumentoDiseno, id: string) =>
    vincularTienda(d, catalogoBase, id, { tipo: 'tienda', proveedor: 'IKEA', nombre: 'KIVIK' }, { ancho: 228, fondo: 95, alto: 83 })

  it('al sustituir el producto, `antes` trae el que tenía, para poder volver a él', async () => {
    const { mcp, disenoId, sofaId } = await conSofa(deTienda)

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, producto: { proveedor: 'Kave Home', nombre: 'Gala' } })

    const { elemento, antes } = r.json<Respuesta>()
    expect(elemento).toMatchObject({ nombre: 'Gala', producto: { proveedor: 'Kave Home', nombre: 'Gala' } })
    expect(antes).toMatchObject({ nombre: 'KIVIK', producto: { proveedor: 'IKEA', nombre: 'KIVIK' }, medidas: { ancho: 228, fondo: 95, alto: 83 } })
  })

  it('las medidas extra de un mueble de tienda sin producto se rechazan sin guardar, como las demás', async () => {
    const { doc, id } = esquinero()
    const vinculado = vincularTienda(doc, catalogoBase, id, { tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX' }, { ancho: 110, fondo: 110, alto: 201 })
    const { sim, mcp, disenoId } = await preparar(vinculado)

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: id, medidasExtra: { anchoAla: 40 } })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/producto/)
    expect(puts(sim)).toBe(0)
  })

  it('las medidas de un mueble de tienda sin producto se rechazan sin guardar: son las del producto', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa(deTienda)

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, medidas: { ancho: 200 } })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/producto/)
    expect(puts(sim)).toBe(0)
  })

  it('sinProducto lo vuelve genérico con las medidas que tenía', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa(deTienda)

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, sinProducto: true })

    expect(r.isError).toBe(false)
    expect(elementoGuardado(sim, disenoId, sofaId)).toMatchObject({ origen: { tipo: 'generico' }, medidas: { ancho: 228 } })
  })

  it.each([
    ['producto y sinProducto a la vez', { producto: { proveedor: 'IKEA', nombre: 'KIVIK' }, sinProducto: true }],
    ['nada que cambiar', {}],
    ['una dirección de producto que no es web', { producto: { proveedor: 'IKEA', nombre: 'KIVIK', url: 'javascript:alert(1)' } }],
    ['un precio con más de dos decimales', { producto: { proveedor: 'IKEA', nombre: 'KIVIK', precio: 1.234 } }],
    ['una fecha de precio sin precio', { producto: { proveedor: 'IKEA', nombre: 'KIVIK', fechaPrecio: '2026-01-01' } }],
    ['un color que no es #rrggbb', { colores: { tapizado: 'rojo' } }],
  ])('rechaza %s sin llamar a la API', async (_caso, cambios) => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, ...cambios })

    expect(r.isError).toBe(true)
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('si ya estaba así, no guarda nada y lo dice', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('editar_elemento', { disenoId, elementoId: sofaId, variantes: { plazas: 3 } })

    expect(r.json<Respuesta>()).toMatchObject({ cambiado: false, nota: expect.stringMatching(/No ha cambiado nada/) })
    expect(puts(sim)).toBe(0)
  })
})

describe('duplicar_elemento', () => {
  it('añade una copia con un id nuevo y la devuelve', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa((d, id) => editarElemento(d, catalogoBase, id, { colores: { tapizado: '#112233' } }))

    const r = await mcp.llamar('duplicar_elemento', { disenoId, elementoId: sofaId })

    expect(r.isError).toBe(false)
    const { elemento } = r.json<Respuesta>()
    expect(elemento.id).not.toBe(sofaId)
    expect(elemento).toMatchObject({ tipo: 'sofa', colores: { tapizado: '#112233' } })
    expect(guardado(sim, disenoId).elementos.map((e) => e.id)).toEqual([sofaId, elemento.id])
  })

  it('un elemento que no existe responde que no está', async () => {
    const { mcp, disenoId } = await conSofa()

    expect((await mcp.llamar('duplicar_elemento', { disenoId, elementoId: 'no-existe' })).isError).toBe(true)
  })
})

describe('voltear_elemento', () => {
  it('sobre un tipo que no se puede voltear lo dice y no guarda', async () => {
    const { doc, id } = con(sala(), 'mesa')
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('voltear_elemento', { disenoId, elementoId: id })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/no se puede voltear/)
    expect(puts(sim)).toBe(0)
  })

  it('cambia el lado: la chaise longue de la izquierda pasa a la derecha', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa((d, id) => editarElemento(d, catalogoBase, id, { variantes: { chaise: 'izquierda' } }))

    const r = await mcp.llamar('voltear_elemento', { disenoId, elementoId: sofaId })

    expect(r.json<Respuesta>()).toMatchObject({ cambiado: true, elemento: { variantes: { chaise: 'derecha' } } })
    expect(elementoGuardado(sim, disenoId, sofaId)!.variantes.chaise).toBe('derecha')
  })

  it('sin lado elegido no cambia nada y lo dice', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('voltear_elemento', { disenoId, elementoId: sofaId })

    expect(r.json<Respuesta>()).toMatchObject({ cambiado: false, nota: expect.stringMatching(/lado/) })
    expect(puts(sim)).toBe(0)
  })

  const dormitorioConCama = (variantes: Record<string, string>) => {
    const { doc, id } = con(documentoNuevo('dormitorio', 400, 300, 250), 'cama')
    return { doc: editarElemento(doc, catalogoBase, id, { variantes }), id }
  }

  it('una cama con base de patas, cuyo lado no se ve, no se voltea: lo dice y no guarda', async () => {
    const { doc, id } = dormitorioConCama({ base: 'patas' })
    const { sim, mcp, disenoId } = await preparar(doc)

    for (let vez = 0; vez < 2; vez++) {
      const r = await mcp.llamar('voltear_elemento', { disenoId, elementoId: id })

      expect(r.isError).toBe(true)
      expect(r.texto).toMatch(/no se puede voltear tal como está/)
    }
    expect(puts(sim)).toBe(0)
  })

  it('una cama nido sí: el lado pasa de izquierda a derecha', async () => {
    const { doc, id } = dormitorioConCama({ base: 'nido', lado: 'izquierda' })
    const { sim, mcp, disenoId } = await preparar(doc)

    const r = await mcp.llamar('voltear_elemento', { disenoId, elementoId: id })

    expect(r.isError).toBe(false)
    expect(elementoGuardado(sim, disenoId, id)!.variantes.lado).toBe('derecha')
  })
})

describe('quitar_elementos', () => {
  it('quita varios en un solo PUT y dice cuáles', async () => {
    const primero = con(sala(), 'sofa')
    const segundo = con(primero.doc, 'mesa-centro', { x: 200, y: 60 })
    const { sim, mcp, disenoId } = await preparar(segundo.doc)

    const r = await mcp.llamar('quitar_elementos', { disenoId, elementoIds: [primero.id, segundo.id] })

    expect(r.isError).toBe(false)
    expect(r.json()).toEqual({
      cambiado: true,
      quitados: [{ id: primero.id, tipo: 'sofa', nombre: 'Sofá' }, { id: segundo.id, tipo: 'mesa-centro', nombre: 'Mesa de centro' }],
      conflictos: [],
    })
    expect(guardado(sim, disenoId).elementos).toEqual([])
    expect(puts(sim)).toBe(1)
  })

  it('con un id que no existe no quita nada y dice cuál', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('quitar_elementos', { disenoId, elementoIds: [sofaId, 'no-existe'] })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/«no-existe»/)
    expect(r.texto).not.toMatch(sofaId)
    expect(guardado(sim, disenoId).elementos).toHaveLength(1)
    expect(puts(sim)).toBe(0)
  })

  it('un id repetido cuenta una vez', async () => {
    const { sim, mcp, disenoId, sofaId } = await conSofa()

    const r = await mcp.llamar('quitar_elementos', { disenoId, elementoIds: [sofaId, sofaId] })

    expect(r.isError).toBe(false)
    expect(r.json()).toEqual({ cambiado: true, quitados: [{ id: sofaId, tipo: 'sofa', nombre: 'Sofá' }], conflictos: [] })
    expect(guardado(sim, disenoId).elementos).toEqual([])
    expect(puts(sim)).toBe(1)
  })
})
