import { describe, expect, it } from 'vitest'
import { cajaDePieza, cajaPlanta, catalogoBase, elementoNuevo, huellasEnPlanta, type DefinicionTipo, type Elemento } from '../../nucleo'
import { llenaSuHuella, simboloDe, type Trazo } from './simbolo'
import estilos from './lienzo.css?raw'

const tipo = (id: string) => catalogoBase.get(id)!
const simbolo = (id: string, cambios: Partial<Elemento> = {}) => simboloDe(tipo(id), { ...elementoNuevo(tipo(id), { x: 0, y: 0 }, id), ...cambios })
const variantes = (id: string, v: Elemento['variantes']) => ({ variantes: { ...elementoNuevo(tipo(id), { x: 0, y: 0 }, id).variantes, ...v } })
const numeros = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)

/** La caja de un trazado de los que escribe `simboloDe`: M, L, H y V absolutos y arcos relativos (con el arco mayor, media elipse). */
function cajaDe({ d, grosor = 0 }: Trazo) {
  const xs: number[] = [], ys: number[] = []
  let x = 0, y = 0
  const punto = (margenY = 0) => { xs.push(x); ys.push(y - margenY, y + margenY) }
  for (const [, orden, resto] of d.matchAll(/([MLHVaZ])([^MLHVaZ]*)/g)) {
    const v = numeros(resto!)
    if (orden === 'Z') continue
    if (orden === 'H') x = v[0]!
    else if (orden === 'V') y = v[0]!
    else if (orden === 'a') { x += v[5]!; y += v[6]! }
    else [x, y] = v as [number, number]
    punto(orden === 'a' && v[3] === 1 ? v[1] : 0)
  }
  const g = grosor / 2
  return { x0: Math.min(...xs) - g, x1: Math.max(...xs) + g, y0: Math.min(...ys) - g, y1: Math.max(...ys) + g }
}

/** El tipo con cada valor de cada variante, y con sus medidas mínimas y máximas. */
function casos(def: DefinicionTipo): Elemento[] {
  const base = elementoNuevo(def, { x: 0, y: 0 }, def.id)
  const con = (k: 'min' | 'max'): Elemento => ({ ...base, medidas: { ancho: def.medidas.ancho[k], fondo: def.medidas.fondo[k], alto: def.medidas.alto[k] } })
  return [base, con('min'), con('max'), ...def.variantes.flatMap((v) => v.valores.map((valor) => ({ ...base, variantes: { ...base.variantes, [v.clave]: valor } })))]
}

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
  it('una taza tiene fondo: ni el inodoro ni el bidé dejan ver el suelo por dentro', () => {
    for (const id of ['inodoro', 'bide']) {
      const trazos = simbolo(id)
      const cajas = trazos.map(cajaDe)
      // El aro del asiento sí es un agujero: por él se ve la taza, que va debajo y es maciza.
      for (const [i, t] of trazos.entries()) {
        if (t.d.split('M').length === 2) continue
        const [a, b] = [cajas[i]!, cajas.slice(0, i).find((c, j) => trazos[j]!.d.split('M').length === 2 && c.x0 <= cajas[i]!.x0 && c.x1 >= cajas[i]!.x1)]
        expect(b && b.y0 <= a.y0 + 0.5 && b.y1 >= a.y1 - 0.5, `${id}: ${t.d}`).toBe(true)
      }
      // El borde interior sigue dibujado, encima de la taza y con el mismo centro.
      const dentro = cajas.some((a, i) => cajas.some((b, j) => j < i && a.x0 > b.x0 + 1 && a.x1 < b.x1 - 1 && Math.abs(a.y0 + a.y1 - b.y0 - b.y1) < 0.5))
      expect(dentro, id).toBe(true)
    }
  })
  it.each([...catalogoBase.values()].map((d) => [d.id, d] as const))('%s: cada trazo está donde su pieza y dentro de la huella', (_, def) => {
    for (const e of casos(def)) {
      const huella = cajaPlanta(huellasEnPlanta(def, e).flat())
      const piezas = def.modelo3d!(e).map(cajaDePieza)
      for (const t of simboloDe(def, e)) {
        const c = cajaDe(t), h = 0.3
        expect(c.x0 >= huella.minX - h && c.x1 <= huella.maxX + h && c.y0 >= huella.minY - h && c.y1 <= huella.maxY + h, t.d).toBe(true)
        // Mismo centro que alguna pieza: en espejo o desplazado no coincidiría. En un tubo, la caja de la pieza cuenta sus extremos.
        const holgura = 2 * h + (t.grosor ?? 0)
        expect(piezas.some((p) => Math.abs(p.x0 + p.x1 - c.x0 - c.x1) < holgura && Math.abs(p.y0 + p.y1 - c.y0 - c.y1) < holgura), t.d).toBe(true)
      }
    }
  })
  it('con medidas por encima del máximo del tipo (un fichero hecho a mano) no se dibuja: solo queda la huella', () => {
    for (const id of ['cortina', 'libreria']) {
      const { medidas } = elementoNuevo(tipo(id), { x: 0, y: 0 }, id)
      for (const m of ['ancho', 'fondo', 'alto'] as const) expect(simbolo(id, { medidas: { ...medidas, [m]: 500_000 } }), `${id} ${m}`).toEqual([])
    }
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

describe('lienzo.css', () => {
  it('un conflicto pinta de rojo el contorno, entero también en lo que lo lleva tenue', () => {
    const regla = /\[data-conflicto\] \.capa-elementos__contorno \{([^}]*)\}/.exec(estilos)?.[1] ?? ''
    expect(regla).toContain('stroke: var(--conflicto)')
    expect(regla).toContain('stroke-opacity: 1')
  })
})
