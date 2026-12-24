import { describe, expect, it } from 'vitest'
import { catalogoBase } from '../catalogo/catalogoBase'
import { elementoNuevo } from '../catalogo/elemento'
import { detectarConflictos } from '../conflictos/detectar'
import { contienePunto } from '../geometria/poligono'
import { documentoNuevo } from '../modelo/crear'
import type { DocumentoDiseno, Elemento, TipoEstancia } from '../modelo/documento'
import { anadirAbertura } from './estancia'
import { sitioLibre } from './sitioLibre'

const conPuerta = (tipo: TipoEstancia, ancho: number, largo: number): DocumentoDiseno => {
  const r = anadirAbertura(documentoNuevo(tipo, ancho, largo, 250), 'puerta', 0)
  if (!r.ok) throw new Error(r.motivo)
  return r.documento
}
const nuevo = (tipo: string, x: number, y: number): Elemento => elementoNuevo(catalogoBase.get(tipo)!, { x, y })
const poner = (doc: DocumentoDiseno, e: Elemento, seguir?: () => boolean): DocumentoDiseno =>
  ({ ...doc, elementos: [...doc.elementos, { ...e, ...sitioLibre(doc, catalogoBase, e, { libre: false, seguir }) }] })
const amueblar = (doc: DocumentoDiseno, tipos: string[], x: number, y: number) => tipos.reduce((d, t) => poner(d, nuevo(t, x, y)), doc)
const conflictos = (doc: DocumentoDiseno) => detectarConflictos(doc, catalogoBase)

describe('sitioLibre', () => {
  it('con la estancia vacía, el sitio preferido', () => {
    expect(sitioLibre(documentoNuevo('dormitorio', 400, 330, 250), catalogoBase, nuevo('cama', 200, 165), { libre: false })).toEqual({ posicion: { x: 200, y: 165 }, rotacion: 0 })
  })
  it.each([
    ['dormitorio', 400, 330, ['cama', 'armario', 'mesita', 'mesita', 'comoda']],
    ['salon', 450, 400, ['sofa', 'mesa-centro', 'mueble-tv', 'sillon', 'estanteria']],
    ['cocina', 350, 300, ['modulo-bajo', 'modulo-bajo', 'frigorifico', 'mesa', 'silla', 'silla']],
  ] as const)('%s de %i × %i amueblado siempre desde el centro: sin conflictos', (tipo, ancho, largo, tipos) => {
    expect(conflictos(amueblar(conPuerta(tipo, ancho, largo), [...tipos], ancho / 2, largo / 2)).map((c) => c.mensaje)).toEqual([])
  })
  it('en un baño pequeño, sin errores', () => {
    expect(conflictos(amueblar(conPuerta('bano', 250, 200), ['inodoro', 'lavabo', 'ducha', 'bide'], 125, 100)).filter((c) => c.gravedad === 'error')).toEqual([])
  })
  it('en una planta en L, siempre dentro', () => {
    const doc = documentoNuevo('dormitorio', 400, 400, 250)
    doc.estancia.planta = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 200, y: 200 }, { x: 200, y: 400 }, { x: 0, y: 400 }]
    const lleno = amueblar(doc, ['mesita', 'mesita', 'mesita', 'mesita', 'mesita', 'mesita'], 190, 190)
    for (const e of lleno.elementos) expect(contienePunto(doc.estancia.planta, e.posicion)).toBe(true)
    expect(conflictos(lleno).filter((c) => c.gravedad === 'error')).toEqual([])
  })
  it('si no cabe en ningún sitio, no queda peor que en el preferido', () => {
    const doc = poner(documentoNuevo('dormitorio', 200, 210, 250), nuevo('cama', 100, 105))
    const errores = (d: DocumentoDiseno) => conflictos(d).filter((c) => c.gravedad === 'error').length
    const enElCentro = { ...doc, elementos: [...doc.elementos, nuevo('cama', 100, 105)] }
    expect(errores(poner(doc, nuevo('cama', 100, 105)))).toBeLessThanOrEqual(errores(enElCentro))
  })
  it.each([['sofa', 'armario'], ['mesa', 'sofa']])('sin sitio limpio, prefiere estorbar a la puerta antes que ponerse encima: %s y %s', (a, b) => {
    const doc = amueblar(conPuerta('dormitorio', 200, 200), [a, b], 100, 100)
    expect(conflictos(doc).filter((c) => c.tipo === 'solape' || c.tipo === 'fueraDeEstancia')).toEqual([])
  })
  it('dos alfombras no se ponen en el mismo punto, aunque se puedan pisar', () => {
    const [a, b] = amueblar(documentoNuevo('salon', 450, 400, 250), ['alfombra', 'alfombra'], 225, 200).elementos
    expect(b!.posicion).not.toEqual(a!.posicion)
  })
  it('una alfombra sí va debajo de un mueble', () => {
    const doc = amueblar(documentoNuevo('salon', 450, 400, 250), ['sofa', 'alfombra'], 225, 200)
    expect(doc.elementos[1]!.posicion).toEqual({ x: 225, y: 200 })
  })
  it('si se corta la búsqueda enseguida, el preferido', () => {
    const doc = poner(documentoNuevo('dormitorio', 400, 330, 250), nuevo('cama', 200, 165))
    let veces = 0
    expect(sitioLibre(doc, catalogoBase, nuevo('armario', 200, 165), { libre: false, seguir: () => { veces++; return false } }).posicion).toEqual({ x: 200, y: 165 })
    expect(veces).toBe(1)
  })
  it('conserva un giro libre', () => {
    const doc = poner(documentoNuevo('dormitorio', 400, 330, 250), nuevo('mesita', 200, 165))
    const r = sitioLibre(doc, catalogoBase, { ...nuevo('mesita', 200, 165), rotacion: 37 }, { libre: true })
    expect(r.rotacion).toBe(37)
    expect(r.posicion).not.toEqual({ x: 200, y: 165 })
  })
})
