import { describe, expect, it } from 'vitest'
import { catalogoBase, elementoNuevo, type Elemento } from '../../nucleo'
import { llenaSuHuella, simboloDe } from './simbolo'

const tipo = (id: string) => catalogoBase.get(id)!
const simbolo = (id: string, cambios: Partial<Elemento> = {}) => simboloDe(tipo(id), { ...elementoNuevo(tipo(id), { x: 0, y: 0 }, id), ...cambios })
const variantes = (id: string, v: Elemento['variantes']) => ({ variantes: { ...elementoNuevo(tipo(id), { x: 0, y: 0 }, id).variantes, ...v } })
const numeros = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)

describe('simboloDe', () => {
  it('la cama enseña la ropa y dos almohadas, una a cada lado', () => {
    const trazos = simbolo('cama')
    const ropa = tipo('cama').zonasColor.find((z) => z.clave === 'ropa')!.defecto
    expect(trazos.filter((t) => t.color === ropa).length).toBeGreaterThanOrEqual(3)
    // El primer número de un trazado es su x: las almohadas son iguales salvo por dónde empiezan.
    const forma = (d: string) => d.replace(/[MHV]-?[\d.]+/g, '')
    const xs = trazos.filter((t, i) => trazos.some((o, j) => j !== i && forma(o.d) === forma(t.d) && o.d !== t.d)).map((t) => numeros(t.d)[0]!)
    expect(xs.some((x) => x < 0) && xs.some((x) => x >= 0)).toBe(true)
  })
  it('sigue las variantes: plazas del sofá y lado de la rinconera', () => {
    expect(simbolo('sofa', variantes('sofa', { plazas: 2 })).length).toBeLessThan(simbolo('sofa', variantes('sofa', { plazas: 3 })).length)
    const lado = tipo('sofa-rinconera').variantes.find((v) => v.valores.includes('izquierda') && v.valores.includes('derecha'))!.clave
    const d = (v: string) => simbolo('sofa-rinconera', variantes('sofa-rinconera', { [lado]: v })).map((t) => t.d)
    expect(d('izquierda')).not.toEqual(d('derecha'))
  })
  it('una pieza hueca enseña su borde interior: la pantalla de la lámpara', () => {
    expect(simbolo('lampara-pie').some((t) => t.d.split('M').length === 3)).toBe(true)
  })
  it('sin tiradores ni otras piezas finas, salvo que el mueble entero lo sea', () => {
    expect(simbolo('comoda').every((t) => (t.grosor ?? 3) >= 3)).toBe(true)
    expect(simbolo('comoda').length).toBeLessThanOrEqual(2)
    for (const id of ['cuadro', 'espejo']) expect(simbolo(id).length, id).toBeGreaterThan(0)
  })
  it('sin lo que queda tapado', () => {
    expect(simbolo('cuna').length).toBeLessThan(10)
  })
  it('sin colores guardados usa los de serie; sin modelo, nada', () => {
    expect(simbolo('cama', { colores: {} }).map((t) => t.color)).toEqual(simbolo('cama').map((t) => t.color))
    expect(simboloDe({ ...tipo('cama'), modelo3d: undefined }, elementoNuevo(tipo('cama'), { x: 0, y: 0 }, 'c'))).toEqual([])
  })
  it.each([...catalogoBase.keys()])('%s: se dibuja, con pocos trazos y sin números rotos', (id) => {
    const trazos = simbolo(id)
    expect(trazos.length).toBeGreaterThan(0)
    expect(trazos.length).toBeLessThanOrEqual(25)
    for (const t of trazos) expect(t.d).not.toMatch(/NaN|undefined|Infinity/)
  })
})

describe('llenaSuHuella', () => {
  it('no en los siete cuyo dibujo no es su caja', () => {
    expect([...catalogoBase.values()].filter((d) => !llenaSuHuella(d)).map((d) => d.id).sort())
      .toEqual(['bide', 'cortina', 'inodoro', 'lampara-pie', 'perchero', 'planta', 'silla-oficina'])
  })
})
