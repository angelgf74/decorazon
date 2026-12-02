import { describe, expect, it } from 'vitest'
import { catalogoBase, detectarConflictos, documentoNuevo, elementoNuevo, type DocumentoDiseno, type Elemento } from '../../web/src/nucleo/index'
import type { DisenoAbierto } from './diseno'
import { MAXIMO_DE_CONFLICTOS, resumenDeConflictos, resumenDeDiseno } from './resumen'

const ID = '0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d'
const WEB = 'https://decorazon.prueba'

const sofa = (posicion = { x: 200, y: 250 }, id = 'e1'): Elemento => elementoNuevo(catalogoBase.get('sofa')!, posicion, id)

function abierto(documento: DocumentoDiseno): DisenoAbierto {
  return { id: ID, nombre: 'Salón de casa', tipoEstancia: documento.estancia.tipo, documento, version: '3' }
}

describe('resumenDeDiseno', () => {
  it('trae id, nombre, tipo de estancia, la estancia y la dirección para abrirlo en la web', () => {
    const r = resumenDeDiseno(abierto(documentoNuevo('salon', 400, 300, 250)), WEB)

    expect(r).toMatchObject({
      id: ID, nombre: 'Salón de casa', tipoEstancia: 'salon',
      estancia: { alto: 250, grosorPared: 10, colorParedes: '#f4f1ea', colorSuelo: '#c8a77e' },
      abrirEnLaWeb: `${WEB}/disenos/${ID}`,
    })
  })

  it('numera las paredes desde 0 en el orden de la planta, con sus extremos y su longitud', () => {
    const r = resumenDeDiseno(abierto(documentoNuevo('salon', 400, 300, 250)), WEB)

    expect(r.paredes).toEqual([
      { pared: 0, desde: { x: 0, y: 0 }, hasta: { x: 400, y: 0 }, longitud: 400 },
      { pared: 1, desde: { x: 400, y: 0 }, hasta: { x: 400, y: 300 }, longitud: 300 },
      { pared: 2, desde: { x: 400, y: 300 }, hasta: { x: 0, y: 300 }, longitud: 400 },
      { pared: 3, desde: { x: 0, y: 300 }, hasta: { x: 0, y: 0 }, longitud: 300 },
    ])
  })

  it('una planta en L tiene seis paredes, y una pared oblicua mide con dos decimales', () => {
    const ele = documentoNuevo('salon', 400, 300, 250, { forma: 'ele', entranteAncho: 150, entranteLargo: 100, esquina: 'abajo-derecha' })
    const triangulo = { ...ele, estancia: { ...ele.estancia, planta: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }] } }

    expect(resumenDeDiseno(abierto(ele), WEB).paredes.map((p) => [p.pared, p.longitud])).toEqual([[0, 400], [1, 200], [2, 150], [3, 100], [4, 250], [5, 300]])
    expect(resumenDeDiseno(abierto(triangulo), WEB).paredes[1].longitud).toBe(141.42)
  })

  it('aberturas y estructura llevan su pared y sus medidas', () => {
    const doc: DocumentoDiseno = {
      ...documentoNuevo('salon', 400, 300, 250),
      aberturas: [
        { id: 'p1', tipo: 'puerta', pared: 0, posicion: 40, ancho: 82, alto: 203, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' },
        { id: 'v1', tipo: 'ventana', pared: 2, posicion: 140, ancho: 120, alto: 120, alturaSuelo: 90, abreHaciaDentro: true },
      ],
      estructura: [
        { id: 'r1', tipo: 'radiador', pared: 1, posicion: 110, ancho: 80, alto: 60, fondo: 10, alturaSuelo: 15 },
        { id: 'c1', tipo: 'columna', centro: { x: 300, y: 100 }, ancho: 30, fondo: 30, rotacion: 0 },
        { id: 'g1', tipo: 'viga', desde: { x: 200, y: 0 }, hasta: { x: 200, y: 300 }, ancho: 20, canto: 30 },
      ],
    }

    const r = resumenDeDiseno(abierto(doc), WEB)

    expect(r.aberturas).toEqual([
      { id: 'p1', tipo: 'puerta', pared: 0, posicion: 40, ancho: 82, alto: 203, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' },
      { id: 'v1', tipo: 'ventana', pared: 2, posicion: 140, ancho: 120, alto: 120, alturaSuelo: 90, abreHaciaDentro: true },
    ])
    expect(r.estructura).toEqual([
      { id: 'r1', tipo: 'radiador', pared: 1, posicion: 110, ancho: 80, alto: 60, fondo: 10, alturaSuelo: 15 },
      { id: 'c1', tipo: 'columna', centro: { x: 300, y: 100 }, ancho: 30, fondo: 30, rotacion: 0 },
      { id: 'g1', tipo: 'viga', desde: { x: 200, y: 0 }, hasta: { x: 200, y: 300 }, ancho: 20, canto: 30 },
    ])
  })

  it('cada elemento lleva id, tipo, nombre, posición, giro, medidas, altura, variantes, colores y si está bloqueado', () => {
    const doc = { ...documentoNuevo('salon', 400, 300, 250), elementos: [{ ...sofa(), rotacion: 90 }] }

    expect(resumenDeDiseno(abierto(doc), WEB).elementos).toEqual([{
      id: 'e1', tipo: 'sofa', nombre: 'Sofá', posicion: { x: 200, y: 250 }, rotacion: 90,
      medidas: { ancho: 200, fondo: 90, alto: 85 }, alturaSuelo: 0,
      variantes: { plazas: 3, chaise: 'no' }, colores: { tapizado: '#7d8a7a', patas: '#5b4636' }, bloqueado: false,
    }])
  })

  it('el nombre es el que enseña el editor; nombre propio, bloqueado, materiales, medidas extra y producto salen si los tiene', () => {
    const propio: Elemento = { ...sofa(undefined, 'e1'), nombre: 'Sofá de Ana', bloqueado: true, materiales: { patas: 'metal' } }
    const deTienda: Elemento = { ...sofa(undefined, 'e2'), origen: { tipo: 'tienda', proveedor: 'IKEA', nombre: 'KIVIK', precio: 599 } }
    const esquinero = elementoNuevo(catalogoBase.get('armario-esquinero')!, { x: 50, y: 50 }, 'e3')
    const doc = { ...documentoNuevo('salon', 400, 300, 250), elementos: [propio, deTienda, esquinero] }

    const [a, b, c] = resumenDeDiseno(abierto(doc), WEB).elementos

    expect(a).toMatchObject({ nombre: 'Sofá de Ana', nombrePropio: 'Sofá de Ana', bloqueado: true, materiales: { patas: 'metal' } })
    expect(b).toMatchObject({ nombre: 'KIVIK', bloqueado: false, producto: { proveedor: 'IKEA', nombre: 'KIVIK', precio: 599 } })
    expect(b).not.toHaveProperty('materiales')
    // `nombrePropio`, solo si lo tiene: el del producto o el del tipo no lo son.
    expect(b).not.toHaveProperty('nombrePropio')
    expect(c).not.toHaveProperty('nombrePropio')
    expect(c.medidasExtra).toEqual(esquinero.medidasExtra)
    expect(c).not.toHaveProperty('producto')
  })

  it('trae los conflictos con su tipo, su gravedad, su mensaje y los ids implicados', () => {
    const doc = { ...documentoNuevo('salon', 400, 300, 250), elementos: [sofa({ x: 50, y: 150 })] }

    expect(resumenDeDiseno(abierto(doc), WEB).conflictos).toEqual([
      { tipo: 'fueraDeEstancia', gravedad: 'error', mensaje: 'El sofá atraviesa la pared: sobran 50 cm', ids: ['e1'] },
    ])
  })
})

describe('resumenDeConflictos', () => {
  const armario = (x: number, id: string): Elemento => elementoNuevo(catalogoBase.get('armario')!, { x, y: 40 }, id)
  // Un paso estrecho (aviso) entre dos armarios, arriba de la estancia.
  const conAviso = (): Elemento[] => [armario(60, 'a1'), armario(60 + 100 + 45, 'a2')]
  const sofasSuperpuestos = (n: number): Elemento[] => Array.from({ length: n }, (_, i) => sofa({ x: 400, y: 450 }, `s${i}`))
  const salon = (elementos: Elemento[]): DocumentoDiseno => ({ ...documentoNuevo('salon', 800, 600, 250), elementos })
  const resumido = (doc: DocumentoDiseno) => detectarConflictos(doc, catalogoBase).map(({ tipo, gravedad, mensaje, ids }) => ({ tipo, gravedad, mensaje, ids }))

  it('sin conflictos, una lista vacía y sin conflictosSinMostrar', () => {
    const doc = { ...documentoNuevo('salon', 400, 300, 250), elementos: [sofa()] }

    expect(resumenDeConflictos(doc)).toEqual({ conflictos: [] })
  })

  it('con más de 50 conflictos devuelve 50, los errores primero, y cuenta los que faltan', () => {
    const doc = salon([...conAviso(), ...sofasSuperpuestos(12)])
    const todos = resumido(doc)
    const errores = todos.filter((c) => c.gravedad === 'error')
    expect(todos.some((c) => c.gravedad === 'aviso')).toBe(true)
    expect(errores.length).toBeGreaterThan(MAXIMO_DE_CONFLICTOS)

    const r = resumenDeConflictos(doc)

    expect(r.conflictos).toHaveLength(MAXIMO_DE_CONFLICTOS)
    expect(r.conflictos.every((c) => c.gravedad === 'error')).toBe(true)
    expect(r.conflictos).toEqual(errores.slice(0, MAXIMO_DE_CONFLICTOS))
    expect(r.conflictosSinMostrar).toBe(todos.length - MAXIMO_DE_CONFLICTOS)
  })

  it('con menos de 50 errores, los errores van antes que los avisos y cada grupo en el orden del núcleo', () => {
    const doc = salon([...conAviso(), ...sofasSuperpuestos(3)])
    const todos = resumido(doc)
    const avisos = todos.filter((c) => c.gravedad === 'aviso')
    expect(avisos.length).toBeGreaterThan(0)

    const r = resumenDeConflictos(doc)

    expect(r.conflictos).toEqual([...todos.filter((c) => c.gravedad === 'error'), ...avisos])
    expect(r).not.toHaveProperty('conflictosSinMostrar')
  })
})
