import { describe, expect, it } from 'vitest'
import { catalogoBase, documentoNuevo, elementoNuevo, type Conflicto, type Elemento, type Punto } from '../../nucleo'
import { puntoDeConflicto, separarPines } from './pines'

const mueble = (id: string, posicion: Punto): Elemento => {
  const e = elementoNuevo(catalogoBase.get('comoda')!, posicion, id)
  return { ...e, rotacion: 0, medidas: { ...e.medidas, ancho: 100, fondo: 50 } }
}
const doc = (...elementos: Elemento[]) => ({ ...documentoNuevo('dormitorio', 400, 330, 250), elementos })
const conflicto = (ids: string[], zona?: Punto[]): Conflicto => ({ tipo: 'pasoEstrecho', gravedad: 'aviso', ids, cantidadCm: 40, mensaje: '', zona })

describe('puntoDeConflicto', () => {
  it('con zona, su centro', () => {
    const zona = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 }]
    expect(puntoDeConflicto(doc(), conflicto(['a'], zona))).toEqual({ x: 20, y: 10 })
  })
  it('un paso estrecho entre dos muebles, en medio del hueco', () => {
    expect(puntoDeConflicto(doc(mueble('a', { x: 100, y: 100 }), mueble('b', { x: 100, y: 200 })), conflicto(['a', 'b']))!.y).toBe(150)
  })
  it('contra una pared, entre el mueble y la pared', () => {
    expect(puntoDeConflicto(doc(mueble('a', { x: 90, y: 165 })), conflicto(['a', 'pared:3']))!.x).toBe(20)
  })
  it('contra una columna, entre el mueble y la columna', () => {
    const d = doc(mueble('a', { x: 90, y: 165 }))
    const con = { ...d, estructura: [{ id: 'c', tipo: 'columna' as const, centro: { x: 190, y: 165 }, ancho: 20, fondo: 20, rotacion: 0 }] }
    expect(puntoDeConflicto(con, conflicto(['a', 'c']))!.x).toBe(160)
  })
  it('contra un radiador, entre el mueble y el radiador', () => {
    const d = doc(mueble('a', { x: 100, y: 100 }))
    const con = { ...d, estructura: [{ id: 'r', tipo: 'radiador' as const, pared: 0, posicion: 100, ancho: 80, alto: 60, fondo: 10, alturaSuelo: 20 }] }
    // El radiador sobresale 10 cm de la pared de arriba y el mueble empieza en 75.
    expect(puntoDeConflicto(con, conflicto(['a', 'r']))!.y).toBe(42.5)
  })
  it('con un solo id, el centro del mueble; sin sus piezas, null', () => {
    expect(puntoDeConflicto(doc(mueble('a', { x: 90, y: 165 })), conflicto(['a']))).toEqual({ x: 90, y: 165 })
    expect(puntoDeConflicto(doc(), conflicto(['a', 'b']))).toBeNull()
  })
})

describe('separarPines', () => {
  it('los del mismo sitio se ponen en fila, a 26 px uno de otro', () => {
    const p = { punto: { x: 100, y: 50 } }
    expect(separarPines([p, p, p], 2).map((x) => x.punto.x)).toEqual([100, 113, 126])
  })
  it('los que no se tocan no se mueven', () => {
    const pines = [{ punto: { x: 0, y: 0 } }, { punto: { x: 0, y: 40 } }]
    expect(separarPines(pines, 1)).toEqual(pines)
  })
})
