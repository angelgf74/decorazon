import { describe, expect, it } from 'vitest'
import { cajaPlanta, catalogoBase, documentoNuevo, elementoNuevo, type DocumentoDiseno } from '../../nucleo'
import type { Seleccion } from '../estado/almacen'
import { puntosDeSeleccion } from './puntosDeSeleccion'

const mesita = catalogoBase.get('mesita')!
const doc: DocumentoDiseno = {
  ...documentoNuevo('dormitorio', 250, 600, 250),
  aberturas: [{ id: 'p', tipo: 'puerta', pared: 1, posicion: 500, ancho: 80, alto: 203, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' }],
  estructura: [{ id: 'c', tipo: 'columna', centro: { x: 100, y: 300 }, ancho: 40, fondo: 20, rotacion: 0 }],
  elementos: [elementoNuevo(mesita, { x: 100, y: 40 }, 'a'), elementoNuevo(mesita, { x: 100, y: 500 }, 'b')],
}
const [ancho, fondo] = [mesita.medidas.ancho.defecto, mesita.medidas.fondo.defecto]

describe('puntosDeSeleccion', () => {
  it.each<[string, Seleccion, [number, number, number, number]]>([
    ['un mueble', { tipo: 'elemento', id: 'a' }, [100 - ancho / 2, 40 - fondo / 2, 100 + ancho / 2, 40 + fondo / 2]],
    ['un grupo', { tipo: 'elementos', ids: ['a', 'b'] }, [100 - ancho / 2, 40 - fondo / 2, 100 + ancho / 2, 500 + fondo / 2]],
    ['una pared', { tipo: 'pared', indice: 3 }, [0, 0, 0, 600]],
    ['una esquina', { tipo: 'vertice', indice: 2 }, [250, 600, 250, 600]],
    ['una puerta, a lo largo de su pared', { tipo: 'abertura', id: 'p' }, [250, 500, 250, 580]],
    ['una columna', { tipo: 'estructura', id: 'c' }, [80, 290, 120, 310]],
  ])('%s', (_, s, [minX, minY, maxX, maxY]) => {
    const c = cajaPlanta(puntosDeSeleccion(doc, s))
    for (const [v, e] of [[c.minX, minX], [c.minY, minY], [c.maxX, maxX], [c.maxY, maxY]]) expect(v).toBeCloseTo(e!)
  })

  it('nada elegido, o algo que ya no está: ningún punto', () => {
    for (const s of [null, { tipo: 'elemento', id: 'z' }, { tipo: 'abertura', id: 'z' }, { tipo: 'estructura', id: 'z' }, { tipo: 'pared', indice: 9 }, { tipo: 'vertice', indice: 9 }] as Seleccion[]) {
      expect(puntosDeSeleccion(doc, s)).toEqual([])
    }
  })
})
