import { describe, expect, it } from 'vitest'
import { catalogoBase } from '../catalogo/catalogoBase'
import { areaConSigno } from '../geometria/poligono'
import { documentoNuevo } from '../modelo/crear'
import type { Abertura, Columna, DocumentoDiseno, Estructura, Puerta, Radiador, Ventana } from '../modelo/documento'
import { detectarConflictos } from './detectar'

const sala = (aberturas: Abertura[], estructura: Estructura[] = []): DocumentoDiseno =>
  ({ ...documentoNuevo('dormitorio', 400, 330, 250), aberturas, estructura })
const puerta = (id: string, posicion: number, mas: Partial<Puerta> = {}): Puerta =>
  ({ id, tipo: 'puerta', pared: 0, posicion, ancho: 82, alto: 203, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro', ...mas })
const ventana = (id: string, posicion: number, mas: Partial<Ventana> = {}): Ventana =>
  ({ id, tipo: 'ventana', pared: 0, posicion, ancho: 120, alto: 120, alturaSuelo: 90, abreHaciaDentro: true, ...mas })
const radiador = (id: string, posicion: number, mas: Partial<Radiador> = {}): Radiador =>
  ({ id, tipo: 'radiador', pared: 0, posicion, ancho: 80, alto: 60, fondo: 10, alturaSuelo: 15, ...mas })
const columna = (id: string, x: number, y: number): Columna => ({ id, tipo: 'columna', centro: { x, y }, ancho: 30, fondo: 30, rotacion: 0 })
const conflictos = (d: DocumentoDiseno) => detectarConflictos(d, catalogoBase)

describe('lo que se pisa en la estancia', () => {
  it('una puerta y una ventana en el mismo tramo de pared', () => {
    const c = conflictos(sala([puerta('p', 159), ventana('v', 140)]))
    expect(c).toMatchObject([{ tipo: 'solapeEnEstancia', gravedad: 'error', ids: ['p', 'v'], cantidadCm: 82, mensaje: 'La puerta y la ventana se solapan 82 cm' }])
    expect(areaConSigno(c[0]!.zona!)).toBeCloseTo(82 * 10, 6)
  })
  it('dos puertas, y una puerta con un radiador', () => {
    expect(conflictos(sala([puerta('a', 100), puerta('b', 150)])).map((c) => c.mensaje)).toEqual(['La puerta y la puerta se solapan 32 cm'])
    expect(conflictos(sala([puerta('a', 100)], [radiador('r', 170)]))).toMatchObject([{ ids: ['a', 'r'], mensaje: 'La puerta y el radiador se solapan 12 cm' }])
  })
  it('un radiador bajo una ventana y una ventana sobre una puerta no se pisan: van a otra altura', () => {
    expect(conflictos(sala([ventana('v', 100)], [radiador('r', 120)]))).toEqual([])
    expect(conflictos(sala([puerta('p', 100), ventana('v', 100, { ancho: 82, alto: 30, alturaSuelo: 210 })]))).toEqual([])
  })
  it('ni lo que solo se toca, ni lo que está en otra pared', () => {
    expect(conflictos(sala([puerta('p', 100), ventana('v', 182)]))).toEqual([])
    expect(conflictos(sala([puerta('p', 100), ventana('v', 100, { pared: 2 })]))).toEqual([])
  })
  it('una columna delante de una puerta, de una ventana o en un radiador', () => {
    expect(conflictos(sala([puerta('p', 100)], [columna('c', 140, 15)]))).toMatchObject([{ tipo: 'solapeEnEstancia', gravedad: 'error', ids: ['c', 'p'], mensaje: 'La columna tapa la puerta' }])
    expect(conflictos(sala([ventana('v', 100)], [columna('c', 140, 15)])).map((c) => c.mensaje)).toEqual(['La columna tapa la ventana'])
    expect(conflictos(sala([], [radiador('r', 100), columna('c', 140, 15)])).map((c) => c.mensaje)).toEqual(['La columna y el radiador se solapan 10 cm'])
    expect(conflictos(sala([puerta('p', 100)], [columna('c', 85, 15)]))).toEqual([])
  })
  it('dos columnas que se cruzan son un aviso: pueden ser un pilar en L', () => {
    expect(conflictos(sala([], [columna('a', 200, 165), columna('b', 210, 165)]))).toMatchObject([{ gravedad: 'aviso', ids: ['a', 'b'], mensaje: 'La columna y la columna se solapan 20 cm' }])
    expect(conflictos(sala([], [columna('a', 200, 165), columna('b', 230, 165)]))).toEqual([])
  })
})
