import { describe, expect, it } from 'vitest'
import { EJEMPLOS } from '../../ejemplos'
import { camaraDesdeDentro, catalogoBase, contienePunto, distanciaAlBorde, documentoNuevo, elementoNuevo, sumar, escalar, type DocumentoDiseno, type Punto } from '../../nucleo'
import { camaraDeMirada, miradaDeEntrada, miradasDe, sitioPisable } from './miradas'

function salon(ancho = 500, largo = 400): DocumentoDiseno {
  const doc = documentoNuevo('salon', ancho, largo, 250)
  doc.aberturas.push({ id: 'p1', tipo: 'puerta', pared: 0, posicion: 50, ancho: 80, alto: 203, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' })
  return doc
}
const con = (doc: DocumentoDiseno, tipo: string, posicion: Punto, cambios = {}): DocumentoDiseno =>
  ({ ...doc, elementos: [...doc.elementos, { ...elementoNuevo(catalogoBase.get(tipo)!, posicion, `${tipo}${doc.elementos.length}`), ...cambios }] })
const grados = (a: Punto, b: Punto) => (Math.acos(Math.min(1, a.x * b.x + a.y * b.y)) * 180) / Math.PI
/** A `cm` de la entrada, justo en el rumbo de siempre. */
const delante = (doc: DocumentoDiseno, cm: number) => {
  const { pie, rumbo } = miradaDeEntrada(doc)
  return sumar(pie, escalar(rumbo, cm))
}

describe('miradaDeEntrada', () => {
  it.each(EJEMPLOS.map((e) => [e.nombre, e.documento] as const))('en «%s», donde ya se ve bien, es la de siempre', (_n, doc) => {
    const nueva = camaraDeMirada(miradaDeEntrada(doc)), vieja = camaraDesdeDentro(doc)
    nueva.posicion.forEach((v, i) => expect(v).toBeCloseTo(vieja.posicion[i]!, 9))
    nueva.objetivo.forEach((v, i) => expect(v).toBeCloseTo(vieja.objetivo[i]!, 9))
  })

  it.each([60, 100])('con un armario a %i cm en el rumbo, mira a otro lado sin moverse de la puerta', (cm) => {
    const vacio = salon(), antes = miradaDeEntrada(vacio)
    const ahora = miradaDeEntrada(con(vacio, 'armario', delante(vacio, cm)))
    expect(ahora.pie).toEqual(antes.pie)
    expect(grados(antes.rumbo, ahora.rumbo)).toBeGreaterThanOrEqual(15)
  })

  it('una cama delante o un mueble colgado por encima de los ojos no cambian nada', () => {
    const vacio = salon(), p = delante(vacio, 110)
    expect(miradaDeEntrada(con(vacio, 'cama', p))).toEqual(miradaDeEntrada(vacio))
    expect(miradaDeEntrada(con(vacio, 'armario', p, { alturaSuelo: 170 }))).toEqual(miradaDeEntrada(vacio))
  })

  it('con la cámara dentro de un armario se ve a través de él: no cambia', () => {
    const vacio = salon()
    expect(miradaDeEntrada(con(vacio, 'armario', delante(vacio, 0)))).toEqual(miradaDeEntrada(vacio))
  })

  it.each(['espejo', 'cuadro', 'cortina'])('en un baño de 200, un %s en la pared de enfrente no desvía la mirada', (tipo) => {
    const vacio = documentoNuevo('bano', 220, 200, 250)
    expect(miradaDeEntrada(con(vacio, tipo, { x: 110, y: 197 }, { rotacion: 180 }))).toEqual(miradaDeEntrada(vacio))
  })

  it('en una L estrecha no se queda mirando a la pared del entrante', () => {
    const doc = documentoNuevo('salon', 600, 600, 250, { forma: 'ele', esquina: 'abajo-derecha', entranteAncho: 450, entranteLargo: 450 })
    // Desde la entrada y desde cada rincón, metro y medio por delante sigue siendo estancia.
    for (const { pie, rumbo } of miradasDe(doc)) expect(contienePunto(doc.estancia.planta, sumar(pie, escalar(rumbo, 149)))).toBe(true)
  })

  it('una columna también tapa', () => {
    const doc = salon()
    const c = delante(doc, 80)
    expect(miradaDeEntrada({ ...doc, estructura: [{ id: 'c', tipo: 'columna', centro: c, ancho: 60, fondo: 60, rotacion: 0 }] }).rumbo).not.toEqual(miradaDeEntrada(doc).rumbo)
  })

  it('en un cuarto de 120 × 120 las paredes cercanas no se esquivan', () => {
    const doc = documentoNuevo('bano', 120, 120, 250), vieja = camaraDesdeDentro(doc)
    expect(camaraDeMirada(miradaDeEntrada(doc)).objetivo[2]).toBeCloseTo(vieja.objetivo[2]!, 9)
  })
})

describe('miradasDe', () => {
  it('en un rectángulo, la entrada y los rincones a más de 1 m de otro sitio, el más lejano primero', () => {
    const m = miradasDe(salon())
    expect(m.map((x) => x.pie).slice(1).map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([[440, 340], [60, 340], [440, 60]])
    // Desde el rincón de abajo a la derecha se mira hacia arriba a la izquierda.
    expect(m[1]!.rumbo.x).toBeLessThan(0)
    expect(m[1]!.rumbo.y).toBeLessThan(0)
  })

  it('en una L ninguno cae fuera ni en la esquina entrante, y no pasan de cinco', () => {
    const doc = documentoNuevo('salon', 600, 600, 250, { forma: 'ele', esquina: 'arriba-derecha', entranteAncho: 250, entranteLargo: 250 })
    expect(doc.estancia.planta).toHaveLength(6)
    const m = miradasDe(doc)
    expect(m.length).toBeGreaterThan(2)
    expect(m.length).toBeLessThanOrEqual(5)
    for (const { pie } of m) {
      expect(contienePunto(doc.estancia.planta, pie)).toBe(true)
      expect(distanciaAlBorde(doc.estancia.planta, pie)).toBeGreaterThan(55)
    }
  })

  it('en una U se llega al final de los dos brazos', () => {
    const doc = documentoNuevo('salon', 600, 500, 250)
    doc.estancia.planta = [[0, 0], [600, 0], [600, 500], [450, 500], [450, 150], [150, 150], [150, 500], [0, 500]].map(([x, y]) => ({ x: x!, y: y! }))
    const pies = miradasDe(doc).map((m) => m.pie)
    expect(pies.some((p) => p.y > 400 && p.x < 150)).toBe(true)
    expect(pies.some((p) => p.y > 400 && p.x > 450)).toBe(true)
  })

  it('un rincón con un armario no cuenta, y en un cuarto pequeño solo queda la entrada', () => {
    const pies = (d: DocumentoDiseno) => miradasDe(d).map((x) => Math.round(x.pie.x + x.pie.y))
    expect(pies(salon())).toContain(780)
    expect(pies(con(salon(), 'armario', { x: 440, y: 350 }))).not.toContain(780)
    expect(miradasDe(documentoNuevo('bano', 120, 120, 250))).toHaveLength(1)
  })
})

describe('sitioPisable', () => {
  it('en medio, el mismo punto; junto a una pared, lo justo para no atravesarla', () => {
    const doc = salon()
    expect(sitioPisable(doc, { x: 250, y: 200 })).toEqual({ x: 250, y: 200 })
    const p = sitioPisable(doc, { x: 3, y: 200 })!
    expect(p.x).toBeGreaterThanOrEqual(25)
    expect(p.x).toBeLessThan(40)
  })

  it('junto a un armario se aparta de él; bajo una cama o una alfombra no hay nada que esquivar', () => {
    const doc = con(salon(), 'armario', { x: 250, y: 200 })
    const p = sitioPisable(doc, { x: 250, y: 235 })!
    expect(p.y).toBeGreaterThanOrEqual(255)
    expect(sitioPisable(con(salon(), 'cama', { x: 250, y: 200 }), { x: 250, y: 200 })).toEqual({ x: 250, y: 200 })
  })

  it('donde no se cabe, null', () => {
    expect(sitioPisable(documentoNuevo('bano', 40, 300, 250), { x: 20, y: 150 })).toBeNull()
  })
})
