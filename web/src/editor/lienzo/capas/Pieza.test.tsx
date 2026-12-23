// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { catalogoBase, documentoNuevo, elementoNuevo, type Elemento } from '../../../nucleo'
import { svgDelPlano } from '../../hoja/exportarPlano'
import * as simbolo from '../simbolo'
import CapaElementos from './CapaElementos'
import Pieza from './Pieza'

vi.mock('../simbolo', { spy: true })

const mueble = (id: string, cambios: Partial<Elemento> = {}): Elemento => ({ ...elementoNuevo(catalogoBase.get(id)!, { x: 100, y: 80 }, id), ...cambios })
const pintar = (e: Elemento, elegido = false) =>
  render(<svg><Pieza def={catalogoBase.get(e.tipo)} e={e} elegido={elegido} /></svg>).container.querySelector('svg')!
const clases = (svg: Element) => [...new Set([...svg.children].map((x) => x.getAttribute('class')))]

beforeEach(() => { vi.mocked(simbolo.simboloDe).mockClear() })

describe('Pieza: el símbolo de planta', () => {
  it('va entre la huella y el contorno, colocado y girado con el mueble, y no se pulsa', () => {
    const svg = pintar(mueble('comoda', { rotacion: 90 }), true)
    expect(clases(svg)).toEqual(['capa-elementos__halo', 'capa-elementos__huella', 'capa-elementos__simbolo', 'capa-elementos__contorno', 'capa-elementos__apertura'])
    const g = svg.querySelector('.capa-elementos__simbolo')!
    expect(g).toHaveAttribute('transform', 'translate(100 80) rotate(90)')
    expect(g).toHaveAttribute('pointer-events', 'none')
    expect(g.querySelectorAll('path').length).toBeGreaterThan(0)
  })

  it('lo que llena su caja lleva fondo y contorno enteros; una planta, solo un contorno tenue', () => {
    const armario = pintar(mueble('armario'))
    expect(armario.querySelector('.capa-elementos__huella')).toHaveAttribute('fill', catalogoBase.get('armario')!.zonasColor[0]!.defecto)
    expect(armario.querySelector('.capa-elementos__contorno')).not.toHaveAttribute('stroke-opacity')
    const planta = pintar(mueble('planta'))
    // Transparente y no `none`: la caja entera se sigue pudiendo pulsar.
    expect(planta.querySelector('.capa-elementos__huella')).toHaveAttribute('fill', 'transparent')
    expect(planta.querySelector('.capa-elementos__contorno')).toHaveAttribute('stroke-opacity', '0.25')
  })

  it('un tipo que ya no existe: su rectángulo, sin símbolo', () => {
    expect(clases(pintar({ ...mueble('comoda'), tipo: 'no-existe' }))).toEqual(['capa-elementos__huella', 'capa-elementos__contorno'])
  })

  it('un tubo conserva su grueso en cm al ampliar', () => {
    const tubo = pintar(mueble('silla-oficina')).querySelector<SVGPathElement>('.capa-elementos__simbolo path[fill="none"]')!
    expect(Number(tubo.getAttribute('stroke-width'))).toBeGreaterThanOrEqual(3)
    expect(tubo.getAttribute('style')).toContain('vector-effect: none')
  })

  it('el plano exportado lo lleva', () => {
    const svg = svgDelPlano({ ...documentoNuevo('salon', 400, 300, 250), elementos: [mueble('silla-oficina')] })
    expect(svg).toContain('capa-elementos__simbolo')
    expect(svg).toMatch(/vector-effect:\s*none/)
  })

  it('mover un mueble no vuelve a proyectar los demás', () => {
    const doc = { ...documentoNuevo('salon', 400, 300, 250), elementos: ['sofa', 'planta', 'mesa'].map((id) => mueble(id)) }
    const capa = (d: typeof doc, escala = 1) => <svg><CapaElementos documento={d} conflictos={[]} seleccion={null} escala={escala} /></svg>
    const { rerender } = render(capa(doc))
    vi.mocked(simbolo.simboloDe).mockClear()
    rerender(capa({ ...doc, elementos: doc.elementos.map((e, i) => (i === 1 ? { ...e, posicion: { x: 10, y: 10 } } : e)) }, 2))
    expect(simbolo.simboloDe).toHaveBeenCalledTimes(1)
  })
})
