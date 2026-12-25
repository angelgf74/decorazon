// @vitest-environment jsdom
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bloquearElemento, catalogoBase, desplazarPoligono, elementoNuevo, longitudPared, type Abertura, type Punto } from '../../nucleo'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import { agruparConflictos, conflictosDe } from '../estado/conflictos'
import { hayArrastre, MIME_TIPO } from './arrastres'
import Lienzo from './Lienzo'
import { encuadrar, ESCALA_MAX } from './vista'
import { usePuntoDelPlano } from './usarPuntoDelPlano'

function colocar(tipo: string, id: string, posicion: Punto) {
  const def = catalogoBase.get(tipo)
  if (!def) throw new Error(tipo)
  almacen.getState().cambiar((d) => ({ ...d, elementos: [...d.elementos, elementoNuevo(def, posicion, id)] }))
}

beforeEach(() => {
  reiniciarAlmacen()
  almacen.getState().crear('dormitorio', 400, 330, 250)
  almacen.getState().irAPaso(2)
})

describe('Lienzo', () => {
  it('marca en rojo un armario y una cama solapados', () => {
    colocar('armario', 'a', { x: 80, y: 50 })
    colocar('cama', 'c', { x: 130, y: 130 })
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-conflicto]')).not.toBeNull()
    expect(container.querySelectorAll('[data-zona-conflicto]').length).toBeGreaterThan(0)
  })

  it('sin rojo si están separados 50 cm', () => {
    colocar('armario', 'a', { x: 80, y: 50 })
    colocar('cama', 'c', { x: 255, y: 130 })
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-conflicto]')).toBeNull()
    expect(container.querySelector('[data-zona-conflicto]')).toBeNull()
  })

  it('al inodoro le falta espacio delante: la zona se pinta como aviso y el inodoro no se marca en rojo', () => {
    almacen.getState().crear('bano', 250, 100, 250)
    almacen.getState().irAPaso(2)
    colocar('inodoro', 'i', { x: 100, y: 33 })
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-conflicto]')).toBeNull()
    const zonas = [...container.querySelectorAll('[data-zona-conflicto]')]
    expect(zonas).toHaveLength(1)
    expect(zonas[0]!.getAttribute('data-zona-conflicto')).toBe('aviso')
  })

  it('un mueble que sale de la estancia pinta un path evenodd', () => {
    colocar('armario', 'a', { x: 20, y: 100 })
    const { container } = render(<Lienzo />)
    const zona = container.querySelector('[data-zona-conflicto]')
    expect(zona?.tagName).toBe('path')
    expect(zona?.getAttribute('fill-rule')).toBe('evenodd')
    expect(zona?.getAttribute('d')?.match(/M/g)).toHaveLength(2)
  })

  it('dibuja discontinuo el barrido de un armario de puertas abatibles', () => {
    colocar('armario', 'a', { x: 80, y: 50 })
    const { container } = render(<Lienzo />)
    const discontinuos = [...container.querySelectorAll('[data-elemento="a"] path, [data-elemento="a"] polygon')]
      .filter((n) => n.getAttribute('stroke-dasharray') !== null)
    expect(discontinuos.length).toBeGreaterThan(0)
  })

  it('pulsar un elemento lo selecciona y pulsar el fondo lo anula', () => {
    colocar('armario', 'a', { x: 80, y: 50 })
    const { container } = render(<Lienzo />)
    const elemento = container.querySelector('[data-elemento="a"] polygon')
    if (!elemento) throw new Error('sin elemento')
    fireEvent.pointerDown(elemento, { pointerId: 1, clientX: 80, clientY: 50 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
    const svg = container.querySelector('svg')
    if (!svg) throw new Error('sin svg')
    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 5, clientY: 5 })
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 5, clientY: 5 })
    expect(almacen.getState().seleccion).toBeNull()
  })

  it('en el paso 1 los muebles no se seleccionan', () => {
    colocar('armario', 'a', { x: 80, y: 50 })
    almacen.getState().irAPaso(1)
    const { container } = render(<Lienzo />)
    const elemento = container.querySelector('[data-elemento="a"] polygon')
    if (!elemento) throw new Error('sin elemento')
    fireEvent.pointerDown(elemento, { pointerId: 1 })
    expect(almacen.getState().seleccion).toBeNull()
  })
})

describe('Lienzo: estancia', () => {
  const puerta: Abertura = { id: 'p', tipo: 'puerta', pared: 0, posicion: 50, ancho: 80, alto: 210, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' }

  it('dibuja la puerta abatible con el barrido discontinuo y la selecciona en el paso 1', () => {
    almacen.getState().cambiar((d) => ({ ...d, aberturas: [puerta] }))
    almacen.getState().irAPaso(1)
    const { container } = render(<Lienzo />)
    const barrido = container.querySelector('[data-abertura="p"] path')
    expect(barrido?.getAttribute('stroke-dasharray')).not.toBeNull()
    const vano = container.querySelector('[data-abertura="p"] polygon')
    if (!vano) throw new Error('sin vano')
    fireEvent.pointerDown(vano, { pointerId: 1 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'abertura', id: 'p' })
  })

  it('en el paso 2 la estructura no se selecciona', () => {
    almacen.getState().cambiar((d) => ({ ...d, estructura: [{ id: 'col', tipo: 'columna', centro: { x: 200, y: 165 }, ancho: 30, fondo: 30, rotacion: 0 }] }))
    const { container } = render(<Lienzo />)
    const columna = container.querySelector('[data-estructura="col"] polygon')
    if (!columna) throw new Error('sin columna')
    fireEvent.pointerDown(columna, { pointerId: 1 })
    expect(almacen.getState().seleccion).toBeNull()
  })

  it('usePuntoDelPlano convierte la posición del puntero a cm', () => {
    const puntos: Punto[] = []
    function Tirador() {
      const aPlano = usePuntoDelPlano()
      return <circle data-tirador="" r={5} onPointerDown={(ev) => { ev.stopPropagation(); puntos.push(aPlano(ev)) }} />
    }
    const { container } = render(<Lienzo><Tirador /></Lienzo>)
    const tirador = container.querySelector('[data-tirador]')
    if (!tirador) throw new Error('sin tirador')
    fireEvent.pointerDown(tirador, { pointerId: 1, clientX: 30, clientY: 40 })
    // jsdom: svg sin tamaño, vista identidad.
    expect(puntos).toEqual([{ x: 30, y: 40 }])
  })
})

describe('Lienzo: paso 1', () => {
  const puerta: Abertura = { id: 'p', tipo: 'puerta', pared: 0, posicion: 50, ancho: 80, alto: 210, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' }
  const pieza = (container: HTMLElement, selector: string) => {
    const n = container.querySelector(selector)
    if (!n) throw new Error(`sin ${selector}`)
    return n
  }

  beforeEach(() => almacen.getState().irAPaso(1))

  it('cada pared lleva su cota y pulsarla, o pulsar el muro, selecciona la pared', () => {
    const { container } = render(<Lienzo />)
    expect(pieza(container, '[data-cota="0"]').textContent).toBe('400 cm')
    expect(pieza(container, '[data-cota="1"]').textContent).toBe('330 cm')
    fireEvent.pointerDown(pieza(container, '[data-cota="1"] text'), { pointerId: 1 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'pared', indice: 1 })
    fireEvent.pointerDown(pieza(container, '[data-pared="2"]'), { pointerId: 1 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'pared', indice: 2 })
  })

  it('el "+" parte la pared', () => {
    const { container } = render(<Lienzo />)
    fireEvent.pointerDown(pieza(container, '[data-partir="0"]'), { pointerId: 1 })
    const planta = almacen.getState().documento!.estancia.planta
    expect(planta).toHaveLength(5)
    expect(longitudPared(planta, 0)).toBe(200)
  })

  it('el "+" no tapa la cota en ninguna orientación de pared', () => {
    const { container } = render(<Lienzo />)
    const num = (n: Element, a: string) => Number(n.getAttribute(a))
    for (let i = 0; i < 4; i++) {
      const mas = pieza(container, `[data-partir="${i}"] circle`)
      const texto = pieza(container, `[data-cota="${i}"] text`)
      // Texto de 12 px: caja de unos ±25 × ±7 px alrededor de su centro; el "+" tiene 8 px de radio (escala 1 en jsdom).
      const dx = Math.abs(num(mas, 'cx') - num(texto, 'x'))
      const dy = Math.abs(num(mas, 'cy') - num(texto, 'y'))
      expect(dx > 25 + 8 || dy > 7 + 8).toBe(true)
    }
    // Sigue cerca del punto medio de la pared, por fuera: pared 1 (vertical, x = 400).
    const mas1 = pieza(container, '[data-partir="1"] circle')
    expect(num(mas1, 'cy')).toBe(165 + 32)
  })

  it('arrastrar un vértice lo mueve en cm enteros y se deshace de una vez', () => {
    const { container } = render(<Lienzo />)
    const vertice = pieza(container, '[data-vertice="2"]')
    fireEvent.pointerDown(vertice, { pointerId: 1, clientX: 400, clientY: 330 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'vertice', indice: 2 })
    fireEvent.pointerMove(vertice, { pointerId: 1, clientX: 420, clientY: 360 })
    fireEvent.pointerMove(vertice, { pointerId: 1, clientX: 452.6, clientY: 403 })
    fireEvent.pointerUp(vertice, { pointerId: 1, clientX: 452.6, clientY: 403 })
    expect(almacen.getState().documento!.estancia.planta[2]).toEqual({ x: 453, y: 403 })
    expect(almacen.getState().grupo).toBeNull()
    almacen.getState().deshacer()
    expect(almacen.getState().documento!.estancia.planta[2]).toEqual({ x: 400, y: 330 })
  })

  it('el vértice se alinea con su vecino al acercarse', () => {
    const { container } = render(<Lienzo />)
    const vertice = pieza(container, '[data-vertice="2"]')
    fireEvent.pointerDown(vertice, { pointerId: 1, clientX: 400, clientY: 330 })
    fireEvent.pointerMove(vertice, { pointerId: 1, clientX: 403, clientY: 400 })
    fireEvent.pointerUp(vertice, { pointerId: 1 })
    expect(almacen.getState().documento!.estancia.planta[2]).toEqual({ x: 400, y: 400 })
  })

  it('al seleccionar una puerta se ven sus dos cotas en la pared', () => {
    almacen.getState().cambiar((d) => ({ ...d, aberturas: [{ ...puerta, ancho: 82 }] }))
    almacen.getState().irAPaso(1)
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-cota-en-pared]')).toBeNull()
    act(() => almacen.getState().seleccionar({ tipo: 'abertura', id: 'p' }))
    const textos = [...container.querySelectorAll('[data-cota-en-pared] text')].map((t) => t.textContent)
    expect(textos).toEqual(['50 cm', '268 cm'])
  })

  it('un radiador seleccionado muestra sus cotas y una columna no', () => {
    almacen.getState().cambiar((d) => ({
      ...d,
      estructura: [
        { id: 'r', tipo: 'radiador', pared: 0, posicion: 100, ancho: 60, alto: 60, fondo: 10, alturaSuelo: 10 },
        { id: 'c', tipo: 'columna', centro: { x: 200, y: 200 }, ancho: 30, fondo: 30, rotacion: 0 },
      ],
    }))
    almacen.getState().irAPaso(1)
    const { container } = render(<Lienzo />)
    act(() => almacen.getState().seleccionar({ tipo: 'estructura', id: 'r' }))
    expect([...container.querySelectorAll('[data-cota-en-pared] text')].map((t) => t.textContent)).toEqual(['100 cm', '240 cm'])
    act(() => almacen.getState().seleccionar({ tipo: 'estructura', id: 'c' }))
    expect(container.querySelector('[data-cota-en-pared]')).toBeNull()
  })

  it('al arrastrarla se actualizan', () => {
    almacen.getState().cambiar((d) => ({ ...d, aberturas: [{ ...puerta, ancho: 82 }] }))
    almacen.getState().irAPaso(1)
    const { container } = render(<Lienzo />)
    const vano = pieza(container, '[data-abertura="p"] polygon')
    fireEvent.pointerDown(vano, { pointerId: 1, clientX: 90, clientY: -5 })
    fireEvent.pointerMove(vano, { pointerId: 1, clientX: 150.4, clientY: 40 })
    const textos = [...container.querySelectorAll('[data-cota-en-pared] text')].map((t) => t.textContent)
    expect(textos).toEqual(['110 cm', '208 cm'])
    fireEvent.pointerUp(vano, { pointerId: 1 })
  })

  it('arrastrar una puerta la lleva por su pared, recortada al final', () => {
    almacen.getState().cambiar((d) => ({ ...d, aberturas: [puerta] }))
    const { container } = render(<Lienzo />)
    const vano = pieza(container, '[data-abertura="p"] polygon')
    fireEvent.pointerDown(vano, { pointerId: 1, clientX: 90, clientY: -5 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'abertura', id: 'p' })
    fireEvent.pointerMove(vano, { pointerId: 1, clientX: 150.4, clientY: 40 })
    expect(almacen.getState().documento!.aberturas[0]!.posicion).toBe(110)
    fireEvent.pointerMove(vano, { pointerId: 1, clientX: 900, clientY: 0 })
    expect(almacen.getState().documento!.aberturas[0]!.posicion).toBe(320)
    fireEvent.pointerUp(vano, { pointerId: 1 })
    expect(almacen.getState().grupo).toBeNull()
    almacen.getState().deshacer()
    expect(almacen.getState().documento!.aberturas[0]!.posicion).toBe(50)
  })

  it('arrastrar una columna mueve su centro en cm enteros', () => {
    almacen.getState().cambiar((d) => ({ ...d, estructura: [{ id: 'col', tipo: 'columna', centro: { x: 200, y: 165 }, ancho: 30, fondo: 30, rotacion: 0 }] }))
    const { container } = render(<Lienzo />)
    const columna = pieza(container, '[data-estructura="col"] polygon')
    fireEvent.pointerDown(columna, { pointerId: 1, clientX: 200, clientY: 165 })
    fireEvent.pointerMove(columna, { pointerId: 1, clientX: 230.7, clientY: 145.2 })
    fireEvent.pointerUp(columna, { pointerId: 1 })
    const col = almacen.getState().documento!.estructura[0]!
    expect(col.tipo === 'columna' && col.centro).toEqual({ x: 231, y: 145 })
  })

  it('una viga seleccionada se estira por un extremo', () => {
    almacen.getState().cambiar((d) => ({ ...d, estructura: [{ id: 'v', tipo: 'viga', desde: { x: 200, y: 0 }, hasta: { x: 200, y: 330 }, ancho: 20, canto: 30 }] }))
    almacen.getState().seleccionar({ tipo: 'estructura', id: 'v' })
    const { container } = render(<Lienzo />)
    const extremo = pieza(container, '[data-extremo="hasta"]')
    fireEvent.pointerDown(extremo, { pointerId: 1, clientX: 200, clientY: 330 })
    fireEvent.pointerMove(extremo, { pointerId: 1, clientX: 250, clientY: 300 })
    fireEvent.pointerUp(extremo, { pointerId: 1 })
    const viga = almacen.getState().documento!.estructura[0]!
    expect(viga.tipo === 'viga' && viga.hasta).toEqual({ x: 250, y: 300 })
  })

  it('un mueble en conflicto y seleccionado sigue en rojo, con halo de selección', () => {
    colocar('armario', 'a', { x: 80, y: 50 })
    colocar('cama', 'c', { x: 130, y: 130 })
    almacen.getState().irAPaso(2)
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-elemento="a"][data-conflicto]')).not.toBeNull()
    expect(container.querySelector('[data-elemento="a"] .capa-elementos__halo')).not.toBeNull()
  })

  it('en el paso 2 no hay tiradores ni cotas de pared', () => {
    almacen.getState().irAPaso(2)
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-vertice]')).toBeNull()
    expect(container.querySelector('[data-cota]')).toBeNull()
  })
})

describe('Lienzo: paso 2', () => {
  const pieza = (container: HTMLElement, selector: string) => {
    const n = container.querySelector(selector)
    if (!n) throw new Error(`sin ${selector}`)
    return n
  }
  const armario = () => almacen.getState().documento!.elementos.find((e) => e.id === 'a')!

  it('arrastrar un mueble lo mueve, muestra sus cotas mientras tanto y se deshace de una vez', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    const { container } = render(<Lienzo />)
    const huella = pieza(container, '[data-elemento="a"] polygon')
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 200, clientY: 165 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 215, clientY: 170 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 230.4, clientY: 180 })
    expect(armario().posicion).toEqual({ x: 230, y: 180 })
    // Armario de 100 × 60 en (230, 180): 180 cm a la izquierda, 150 por arriba.
    const cotas = [...container.querySelectorAll('[data-cota-elemento]')].map((n) => n.textContent)
    expect(cotas.sort()).toEqual(['120 cm', '120 cm', '150 cm', '180 cm'])
    fireEvent.pointerUp(huella, { pointerId: 1 })
    expect(container.querySelector('[data-cota-elemento]')).toBeNull()
    expect(almacen.getState().grupo).toBeNull()
    almacen.getState().deshacer()
    expect(armario().posicion).toEqual({ x: 200, y: 165 })
  })

  it('cerca de una pared el mueble se pega y la pared se resalta', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    const { container } = render(<Lienzo />)
    const huella = pieza(container, '[data-elemento="a"] polygon')
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 200, clientY: 165 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 200, clientY: 45 })
    expect(armario().posicion).toEqual({ x: 200, y: 30 })
    expect(container.querySelector('[data-pared-pegada="0"]')).not.toBeNull()
    fireEvent.pointerUp(huella, { pointerId: 1 })
    expect(container.querySelector('[data-pared-pegada]')).toBeNull()
  })

  it('el tirador de giro gira de 90° en 90° y, con Mayúsculas, libre', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    const { container } = render(<Lienzo />)
    const tirador = pieza(container, '[data-giro]')
    // 30 cm por delante del frente: 165 + 30 + 30.
    expect([tirador.getAttribute('cx'), tirador.getAttribute('cy')]).toEqual(['200', '225'])
    fireEvent.pointerDown(tirador, { pointerId: 1, clientX: 200, clientY: 225 })
    fireEvent.pointerMove(tirador, { pointerId: 1, clientX: 110, clientY: 180 })
    expect(armario().rotacion).toBe(90)
    fireEvent.pointerMove(tirador, { pointerId: 1, clientX: 100, clientY: 265, shiftKey: true })
    expect(armario().rotacion).toBe(45)
    fireEvent.pointerUp(tirador, { pointerId: 1 })
    expect(almacen.getState().grupo).toBeNull()
    almacen.getState().deshacer()
    expect(armario().rotacion).toBe(0)
  })

  it('el tirador de un mueble contra la pared se dibuja detrás y arrastrarlo no lo voltea', () => {
    colocar('armario', 'a', { x: 200, y: 300 })
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    const { container } = render(<Lienzo />)
    const tirador = pieza(container, '[data-giro]')
    // Delante caería en y = 360, fuera de los 330 de la estancia: pasa detrás (300 - 30 - 30).
    expect([tirador.getAttribute('cx'), tirador.getAttribute('cy')]).toEqual(['200', '240'])
    fireEvent.pointerDown(tirador, { pointerId: 1, clientX: 200, clientY: 240 })
    fireEvent.pointerMove(tirador, { pointerId: 1, clientX: 210, clientY: 240 })
    expect(armario().rotacion).toBe(0)
    fireEvent.pointerMove(tirador, { pointerId: 1, clientX: 300, clientY: 300 })
    expect(armario().rotacion).toBe(90)
    fireEvent.pointerUp(tirador, { pointerId: 1 })
  })

  it('el tirador no cambia de lado mientras se arrastra, aunque el frente quede libre al girar, y vuelve a elegir al soltar', () => {
    colocar('armario', 'a', { x: 200, y: 300 })
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    const { container } = render(<Lienzo />)
    const sitio = () => {
      const t = pieza(container, '[data-giro]')
      return [Number(t.getAttribute('cx')), Number(t.getAttribute('cy'))]
    }
    const distancia = armario().medidas.fondo / 2 + 30
    expect(sitio()).toEqual([200, 300 - distancia])
    fireEvent.pointerDown(pieza(container, '[data-giro]'), { pointerId: 1, clientX: 200, clientY: 300 - distancia })
    fireEvent.pointerMove(pieza(container, '[data-giro]'), { pointerId: 1, clientX: 300, clientY: 300 })
    expect(armario().rotacion).toBe(90)
    // Con el armario a 90° su frente (hacia -x) cae dentro, pero el tirador sigue detrás: a +x.
    expect(sitio()).toEqual([200 + distancia, 300])
    fireEvent.pointerUp(pieza(container, '[data-giro]'), { pointerId: 1 })
    // Soltado, vuelve a preferir el frente.
    expect(sitio()).toEqual([200 - distancia, 300])
  })

  it('soltar un tipo del catálogo lo añade en ese punto y lo selecciona', () => {
    const { container } = render(<Lienzo />)
    const svg = pieza(container, 'svg')
    const suelta = createEvent.drop(svg, { dataTransfer: { getData: (m: string) => (m === 'application/x-decorazon-tipo' ? 'cama' : ''), types: ['application/x-decorazon-tipo'] } })
    Object.defineProperty(suelta, 'clientX', { value: 200 })
    Object.defineProperty(suelta, 'clientY', { value: 165 })
    fireEvent(svg, suelta)
    const { documento, seleccion } = almacen.getState()
    expect(documento!.elementos).toHaveLength(1)
    expect(documento!.elementos[0]).toMatchObject({ tipo: 'cama', posicion: { x: 200, y: 165 } })
    expect(seleccion).toEqual({ tipo: 'elemento', id: documento!.elementos[0]!.id })
  })
})

describe('Lienzo: paso 2, giro al mover', () => {
  it.each([45, 90])('un armario a %i° movido conserva su giro', (giro) => {
    colocar('armario', 'a', { x: 200, y: 165 })
    almacen.getState().cambiar((d) => ({ ...d, elementos: d.elementos.map((e) => ({ ...e, rotacion: giro })) }))
    const { container } = render(<Lienzo />)
    const huella = container.querySelector('[data-elemento="a"] polygon')
    if (!huella) throw new Error('sin huella')
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 200, clientY: 165 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 210, clientY: 170 })
    fireEvent.pointerUp(huella, { pointerId: 1 })
    const a = almacen.getState().documento!.elementos[0]!
    expect(a.rotacion).toBe(giro)
    expect(a.posicion).toEqual({ x: 210, y: 170 })
  })
})

describe('Lienzo: solo el botón principal toma las piezas', () => {
  const pieza = (container: HTMLElement, selector: string) => {
    const n = container.querySelector(selector)
    if (!n) throw new Error(`sin ${selector}`)
    return n
  }
  const transformacion = (container: HTMLElement) => pieza(container, 'svg > g').getAttribute('transform')

  it('el botón central sobre un mueble no lo toma: el lienzo hace pan', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    const { container } = render(<Lienzo />)
    const huella = pieza(container, '[data-elemento="a"] polygon')
    fireEvent.pointerDown(huella, { pointerId: 1, button: 1, clientX: 200, clientY: 165 })
    fireEvent.pointerMove(huella, { pointerId: 1, button: 1, clientX: 220, clientY: 175 })
    fireEvent.pointerUp(huella, { pointerId: 1, button: 1, clientX: 220, clientY: 175 })
    expect(almacen.getState().seleccion).toBeNull()
    expect(almacen.getState().documento!.elementos[0]!.posicion).toEqual({ x: 200, y: 165 })
    expect(transformacion(container)).toBe('translate(20 10) scale(1)')
  })

  it('el botón derecho no toma un mueble, ni una columna, ni un vértice, ni el tirador de giro', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    const { container, rerender } = render(<Lienzo />)
    const derecho = (n: Element, x: number, y: number) => {
      fireEvent.pointerDown(n, { pointerId: 1, button: 2, clientX: x, clientY: y })
      fireEvent.pointerMove(n, { pointerId: 1, button: 2, clientX: x + 30, clientY: y + 20 })
      fireEvent.pointerUp(n, { pointerId: 1, button: 2, clientX: x + 30, clientY: y + 20 })
    }
    derecho(pieza(container, '[data-giro]'), 200, 225)
    derecho(pieza(container, '[data-elemento="a"] polygon'), 200, 165)
    expect(almacen.getState().documento!.elementos[0]).toMatchObject({ posicion: { x: 200, y: 165 }, rotacion: 0 })

    almacen.getState().cambiar((d) => ({ ...d, estructura: [{ id: 'col', tipo: 'columna', centro: { x: 100, y: 100 }, ancho: 30, fondo: 30, rotacion: 0 }] }))
    almacen.getState().irAPaso(1)
    almacen.getState().seleccionar(null)
    rerender(<Lienzo />)
    derecho(pieza(container, '[data-estructura="col"] polygon'), 100, 100)
    derecho(pieza(container, '[data-vertice="2"]'), 400, 330)
    const d = almacen.getState().documento!
    expect(d.estructura[0]).toMatchObject({ centro: { x: 100, y: 100 } })
    expect(d.estancia.planta[2]).toEqual({ x: 400, y: 330 })
    expect(almacen.getState().seleccion).toBeNull()
  })
})

const vistaDe = (container: HTMLElement) => {
  const [x, y, escala] = container.querySelector('svg > g')!.getAttribute('transform')!.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)!.map(Number)
  return { x: x!, y: y!, escala: escala! }
}

describe('Lienzo con los dedos', () => {
  const svgDe = (container: HTMLElement) => container.querySelector('svg')!

  it('pellizcar el fondo amplía alrededor del punto medio; el dedo que queda no desplaza ni anula la selección', () => {
    colocar('armario', 'a', { x: 80, y: 30 })
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    const { container } = render(<Lienzo />)
    const svg = svgDe(container)
    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerDown(svg, { pointerId: 2, clientX: 200, clientY: 100 })
    fireEvent.pointerMove(svg, { pointerId: 2, clientX: 300, clientY: 100 })
    expect(vistaDe(container)).toEqual({ x: -100, y: -100, escala: 2 })
    fireEvent.pointerUp(svg, { pointerId: 2, clientX: 300, clientY: 100 })
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 150, clientY: 150 })
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 150, clientY: 150 })
    expect(vistaDe(container)).toEqual({ x: -100, y: -100, escala: 2 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
  })

  it('el segundo dedo corta el arrastre del mueble que tocaba el primero y pasa a pellizco', () => {
    colocar('armario', 'a', { x: 80, y: 50 })
    const { container } = render(<Lienzo />)
    const huella = container.querySelector('[data-elemento="a"] polygon')!
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 80, clientY: 50 })
    expect(hayArrastre()).toBe(true)
    fireEvent.pointerDown(svgDe(container), { pointerId: 2, clientX: 180, clientY: 50 })
    expect(hayArrastre()).toBe(false)
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 60, clientY: 50 })
    expect(almacen.getState().documento!.elementos[0]!.posicion).toEqual({ x: 80, y: 50 })
    const v = vistaDe(container)
    expect(v.escala).toBeCloseTo(1.2)
    expect(v.x).toBeCloseTo(-36)
    expect(v.y).toBeCloseTo(-10)
  })

  it('al cambiar de tamaño se vuelve a encuadrar; si se ha movido a mano, se conserva el centro', () => {
    let avisar = () => {}
    const original = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { avisar = () => cb([], this as unknown as ResizeObserver) }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    let tam = { width: 800, height: 600 }
    const espia = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ x: 0, y: 0, left: 0, top: 0, right: tam.width, bottom: tam.height, width: tam.width, height: tam.height, toJSON: () => ({}) }) as DOMRect,
    )
    try {
      const { estancia } = almacen.getState().documento!
      const esperada = (w: number, h: number) => encuadrar(desplazarPoligono(estancia.planta, estancia.grosorPared), w, h)
      const { container } = render(<Lienzo />)
      expect(vistaDe(container)).toEqual(esperada(800, 600))

      tam = { width: 390, height: 300 }
      act(() => avisar())
      expect(vistaDe(container)).toEqual(esperada(390, 300))

      const svg = svgDe(container)
      fireEvent.pointerDown(svg, { pointerId: 1, clientX: 5, clientY: 5 })
      fireEvent.pointerMove(svg, { pointerId: 1, clientX: 25, clientY: 5 })
      fireEvent.pointerUp(svg, { pointerId: 1, clientX: 25, clientY: 5 })
      const movida = vistaDe(container)
      tam = { width: 390, height: 600 }
      act(() => avisar())
      expect(vistaDe(container)).toEqual({ ...movida, y: movida.y + 150 })

      // Con un dedo en el plano no se toca la vista (el mueble se iría de debajo): se ajusta al levantarlo.
      fireEvent.click(screen.getByRole('button', { name: 'Encuadrar' }))
      for (const [alto, final] of [[300, fireEvent.pointerUp], [500, fireEvent.pointerCancel]] as const) {
        const antes = vistaDe(container)
        fireEvent.pointerDown(svg, { pointerId: 1, clientX: 5, clientY: 5 })
        tam = { width: 390, height: alto }
        act(() => avisar())
        expect(vistaDe(container)).toEqual(antes)
        final(svg, { pointerId: 1, clientX: 5, clientY: 5 })
        expect(vistaDe(container)).toEqual(esperada(390, alto))
      }
    } finally {
      espia.mockRestore()
      globalThis.ResizeObserver = original
    }
  })
})

describe('Lienzo con la ficha del mueble abierta (móvil)', () => {
  it('conserva el zoom de antes y sube el plano lo justo; al cerrarla, vuelve a encuadrar', () => {
    let avisar = () => {}
    const original = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { avisar = () => cb([], this as unknown as ResizeObserver) }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    let tam = { width: 390, height: 735 }
    const espias = [
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        () => ({ x: 0, y: 0, left: 0, top: 0, right: tam.width, bottom: tam.height, width: tam.width, height: tam.height, toJSON: () => ({}) }) as DOMRect),
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) { return this.classList.contains('editor__cuerpo') ? 735 : 0 }),
    ]
    try {
      almacen.getState().crear('dormitorio', 250, 600, 250)
      almacen.getState().irAPaso(2)
      const mesita = catalogoBase.get('mesita')!
      almacen.getState().cambiar((d) => ({ ...d, elementos: [elementoNuevo(mesita, { x: 100, y: 40 }, 'arriba'), elementoNuevo(mesita, { x: 100, y: 570 }, 'abajo')] }))
      const { estancia } = almacen.getState().documento!
      const encuadre = (alto: number) => encuadrar(desplazarPoligono(estancia.planta, estancia.grosorPared), 390, alto)
      const montado = (conFicha: boolean) => <div className="editor__cuerpo"><Lienzo conFicha={conFicha} /></div>
      const { container, rerender } = render(montado(false))
      const seVe = (y: number) => {
        const v = vistaDe(container)
        expect(v.y + (y - 20) * v.escala).toBeGreaterThanOrEqual(60)
        expect(v.y + (y + 20) * v.escala).toBeLessThanOrEqual(tam.height - 60)
      }
      expect(vistaDe(container)).toEqual(encuadre(735))

      act(() => almacen.getState().seleccionar({ tipo: 'elemento', id: 'abajo' }))
      tam = { width: 390, height: 462 }
      rerender(montado(true))
      act(() => avisar())
      expect(vistaDe(container).escala).toBeCloseTo(encuadre(735).escala)
      seVe(570)
      // Con la ficha abierta, elegir otro que no se ve también lo enseña, sin tocar el zoom.
      act(() => almacen.getState().seleccionar({ tipo: 'elemento', id: 'arriba' }))
      expect(vistaDe(container).escala).toBeCloseTo(encuadre(735).escala)
      seVe(40)
      // «Encuadrar» enseña la estancia entera en lo que queda.
      fireEvent.click(screen.getByRole('button', { name: 'Encuadrar' }))
      expect(vistaDe(container)).toEqual(encuadre(462))

      act(() => almacen.getState().seleccionar(null))
      tam = { width: 390, height: 735 }
      rerender(montado(false))
      act(() => avisar())
      expect(vistaDe(container)).toEqual(encuadre(735))
    } finally {
      for (const e of espias) e.mockRestore()
      globalThis.ResizeObserver = original
    }
  })
})

describe('Lienzo: zoom con botones', () => {
  const escalaDe = (container: HTMLElement) =>
    Number(container.querySelector('svg > g')!.getAttribute('transform')!.match(/scale\(([^)]+)\)/)![1])

  it('Acercar multiplica la escala por 1,25 y Alejar la divide', () => {
    const { container } = render(<Lienzo />)
    expect(escalaDe(container)).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'Acercar' }))
    expect(escalaDe(container)).toBeCloseTo(1.25)
    fireEvent.click(screen.getByRole('button', { name: 'Alejar' }))
    expect(escalaDe(container)).toBeCloseTo(1)
  })

  it('en la escala máxima Acercar se desactiva, y Encuadrar sigue disponible', () => {
    const { container } = render(<Lienzo />)
    const acercar = screen.getByRole('button', { name: 'Acercar' })
    for (let i = 0; i < 12; i++) fireEvent.click(acercar)
    expect(escalaDe(container)).toBe(ESCALA_MAX)
    expect(acercar).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Alejar' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Encuadrar' })).toBeEnabled()
  })
})

describe('Lienzo: cinta métrica', () => {
  const svgDe = (container: HTMLElement) => container.querySelector('svg')!
  const toque = (el: Element, x: number, y: number) => {
    fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: x, clientY: y })
    fireEvent.pointerUp(el, { pointerId: 1, clientX: x, clientY: y })
  }
  const cota = (container: HTMLElement) => container.querySelector('[data-cota-libre]')

  it('«Medir» y dos toques en el fondo acotan la distancia en cm; un tercero empieza otra', () => {
    const { container } = render(<Lienzo />)
    const medir = screen.getByRole('button', { name: 'Medir' })
    expect(medir).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(medir)
    expect(medir).toHaveAttribute('aria-pressed', 'true')
    const svg = svgDe(container)
    toque(svg, 100, 100)
    expect(cota(container)).not.toBeNull()
    expect(cota(container)!.textContent).toBe('')
    // Entre el primer toque y el segundo, la cota sigue al puntero.
    fireEvent.pointerMove(svg, { pointerId: 2, clientX: 250, clientY: 100 })
    expect(cota(container)!.textContent).toBe('150 cm')
    toque(svg, 400.4, 100)
    expect(cota(container)!.textContent).toBe('300 cm')
    fireEvent.pointerMove(svg, { pointerId: 2, clientX: 10, clientY: 10 })
    expect(cota(container)!.textContent).toBe('300 cm')
    toque(svg, 200, 200)
    expect(container.querySelectorAll('[data-cota-libre]')).toHaveLength(1)
    expect(cota(container)!.textContent).toBe('')
    fireEvent.pointerMove(svg, { pointerId: 2, clientX: 230, clientY: 240 })
    expect(cota(container)!.textContent).toBe('50 cm')
    expect(almacen.getState().seleccion).toBeNull()
  })

  it('Escape quita la cota y suelta el botón; el botón pulsado otra vez también', () => {
    const { container } = render(<Lienzo />)
    const medir = screen.getByRole('button', { name: 'Medir' })
    fireEvent.click(medir)
    const svg = svgDe(container)
    toque(svg, 100, 100)
    toque(svg, 200, 100)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(cota(container)).toBeNull()
    expect(medir).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(medir)
    toque(svg, 100, 100)
    fireEvent.click(medir)
    expect(cota(container)).toBeNull()
    expect(medir).toHaveAttribute('aria-pressed', 'false')
  })

  it('midiendo, tocar un mueble no lo selecciona (fija un punto) y arrastrar el fondo sigue siendo pan', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    const { container } = render(<Lienzo />)
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    expect(container.querySelector('[data-giro]')).toBeNull()
    const huella = container.querySelector('[data-elemento="a"] polygon')!
    toque(huella, 200, 165)
    expect(almacen.getState().seleccion).toBeNull()
    expect(cota(container)).not.toBeNull()
    const svg = svgDe(container)
    fireEvent.pointerDown(svg, { pointerId: 3, button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(svg, { pointerId: 3, clientX: 90, clientY: 50 })
    fireEvent.pointerUp(svg, { pointerId: 3, clientX: 90, clientY: 50 })
    expect(svg.querySelector('g')!.getAttribute('transform')).toContain('translate(40 0)')
    expect(cota(container)!.textContent).toBe('')
  })

  it('en el paso 1, midiendo, ni las esquinas ni las puertas se pulsan: el toque fija un punto', () => {
    const puerta: Abertura = { id: 'p', tipo: 'puerta', pared: 0, posicion: 50, ancho: 80, alto: 210, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' }
    almacen.getState().cambiar((d) => ({ ...d, aberturas: [puerta] }))
    almacen.getState().irAPaso(1)
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-vertice]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    expect(container.querySelector('[data-vertice]')).toBeNull()
    toque(container.querySelector('[data-abertura="p"] polygon')!, 90, 0)
    expect(almacen.getState().seleccion).toBeNull()
    expect(cota(container)).not.toBeNull()
    fireEvent.pointerMove(svgDe(container), { pointerId: 2, clientX: 90, clientY: 330 })
    expect(cota(container)!.textContent).toBe('330 cm')
  })

  it('cambiar de paso quita la cota y deja de medir', () => {
    const { container } = render(<Lienzo />)
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    toque(svgDe(container), 100, 100)
    act(() => almacen.getState().irAPaso(1))
    expect(cota(container)).toBeNull()
    expect(screen.getByRole('button', { name: 'Medir' })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('Lienzo: mueble bloqueado y cotas a los vecinos', () => {
  const armario = () => almacen.getState().documento!.elementos.find((e) => e.id === 'a')!

  it('un bloqueado se selecciona, lleva candado, no tiene tirador de giro y arrastrarlo no lo mueve', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    almacen.getState().cambiar((d) => bloquearElemento(d, 'a', true))
    const pasos = almacen.getState().pasado.length
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-elemento="a"] [data-candado]')).not.toBeNull()
    const huella = container.querySelector('[data-elemento="a"] polygon')!
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 200, clientY: 165 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
    expect(container.querySelector('[data-giro]')).toBeNull()
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 230, clientY: 180 })
    fireEvent.pointerUp(huella, { pointerId: 1 })
    expect(armario().posicion).toEqual({ x: 200, y: 165 })
    expect(container.querySelector('[data-cota-elemento]')).toBeNull()
    expect(almacen.getState().pasado).toHaveLength(pasos)
    expect(hayArrastre()).toBe(false)
  })

  it('arrastrar desde un bloqueado hace pan (en móvil sería una zona muerta) y un toque sin mover lo deja seleccionado', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    almacen.getState().cambiar((d) => bloquearElemento(d, 'a', true))
    const { container } = render(<Lienzo />)
    const huella = container.querySelector('[data-elemento="a"] polygon')!
    fireEvent.pointerDown(huella, { pointerId: 1, button: 0, clientX: 200, clientY: 165 })
    fireEvent.pointerMove(container.querySelector('svg')!, { pointerId: 1, clientX: 240, clientY: 165 })
    fireEvent.pointerUp(container.querySelector('svg')!, { pointerId: 1, clientX: 240, clientY: 165 })
    expect(container.querySelector('svg > g')!.getAttribute('transform')).toContain('translate(40 0)')
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
    fireEvent.pointerDown(huella, { pointerId: 1, button: 0, clientX: 200, clientY: 165 })
    fireEvent.pointerUp(container.querySelector('svg')!, { pointerId: 1, clientX: 200, clientY: 165 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
  })

  it('un mueble libre no lleva candado', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    const { container } = render(<Lienzo />)
    expect(container.querySelector('[data-candado]')).toBeNull()
  })

  it('al arrastrar, la cota de un lado va al vecino que está antes que la pared; una alfombra no cuenta', () => {
    colocar('armario', 'a', { x: 100, y: 165 })
    colocar('armario', 'b', { x: 300, y: 165 })
    colocar('alfombra', 'f', { x: 100, y: 250 })
    const { container } = render(<Lienzo />)
    const huella = container.querySelector('[data-elemento="a"] polygon')!
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 100, clientY: 165 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 110, clientY: 170 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 101, clientY: 166 })
    expect(armario().posicion).toEqual({ x: 101, y: 166 })
    // Armario de 100 × 60 en (101, 166): 99 cm hasta el otro armario (borde en 250), 51 a la izquierda, 136 arriba y 134 abajo (la alfombra no corta).
    const cotas = [...container.querySelectorAll('[data-cota-elemento]')].map((n) => n.textContent)
    expect(cotas.sort()).toEqual(['134 cm', '136 cm', '51 cm', '99 cm'])
    fireEvent.pointerUp(huella, { pointerId: 1 })
  })
})

describe('Lienzo: muebles con el teclado (M-28)', () => {
  it('el plano es un grupo con nombre (lleva botones dentro), no una imagen', () => {
    render(<Lienzo />)
    expect(screen.getByRole('group', { name: 'Plano de la estancia' })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Plano de la estancia' })).toBeNull()
  })

  it('en el paso 2, Intro sobre un mueble lo selecciona; en el paso 1 y midiendo, los muebles no son botones', () => {
    colocar('armario', 'a', { x: 200, y: 165 })
    const { unmount } = render(<Lienzo />)
    const armario = screen.getByRole('button', { name: 'Armario 100 × 60 cm' })
    fireEvent.keyDown(armario, { key: 'Enter' })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    expect(screen.queryByRole('button', { name: 'Armario 100 × 60 cm' })).toBeNull()
    unmount()
    almacen.getState().irAPaso(1)
    render(<Lienzo />)
    expect(screen.queryByRole('button', { name: 'Armario 100 × 60 cm' })).toBeNull()
  })
})

describe('Lienzo: el arrastre no reordena el DOM (M-28, revisión)', () => {
  it('mover una pieza por debajo de otra deja los <g data-elemento> en el mismo orden', () => {
    colocar('mesita', 'a', { x: 200, y: 100 })
    colocar('mesita', 'b', { x: 200, y: 200 })
    const { container } = render(<Lienzo />)
    const orden = () => [...container.querySelectorAll('[data-elemento]')].map((g) => g.getAttribute('data-elemento'))
    expect(orden()).toEqual(['a', 'b'])
    const huella = container.querySelector('[data-elemento="a"] polygon')!
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 200, clientY: 100 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 205, clientY: 110 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 200, clientY: 300 })
    expect(almacen.getState().documento!.elementos.find((e) => e.id === 'a')!.posicion.y).toBeGreaterThan(200)
    expect(orden()).toEqual(['a', 'b'])
    fireEvent.pointerUp(huella, { pointerId: 1 })
    expect(orden()).toEqual(['a', 'b'])
  })
})

describe('Lienzo: varios muebles (M-02)', () => {
  const pos = (id: string) => almacen.getState().documento!.elementos.find((e) => e.id === id)!.posicion

  it('Mayúsculas+clic añade y quita sin arrastrar; todos los elegidos llevan halo', () => {
    colocar('mesita', 'a', { x: 100, y: 100 })
    colocar('mesita', 'b', { x: 250, y: 200 })
    const { container } = render(<Lienzo />)
    const huella = (id: string) => container.querySelector(`[data-elemento="${id}"] polygon.capa-elementos__huella`)!
    fireEvent.pointerDown(huella('a'), { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerUp(huella('a'), { pointerId: 1 })
    fireEvent.pointerDown(huella('b'), { pointerId: 2, clientX: 250, clientY: 200, shiftKey: true })
    expect(hayArrastre()).toBe(false)
    fireEvent.pointerUp(huella('b'), { pointerId: 2 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elementos', ids: ['a', 'b'] })
    expect(container.querySelectorAll('.capa-elementos__halo').length).toBeGreaterThanOrEqual(2)
    fireEvent.pointerDown(huella('a'), { pointerId: 3, clientX: 100, clientY: 100, ctrlKey: true })
    fireEvent.pointerUp(huella('a'), { pointerId: 3 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'b' })
  })

  it('arrastrar uno del grupo mueve todos lo mismo, sin imán, en un solo paso de deshacer; el tirador de giro no sale', () => {
    colocar('mesita', 'a', { x: 100, y: 100 })
    colocar('mesita', 'b', { x: 250, y: 200 })
    almacen.getState().seleccionar({ tipo: 'elementos', ids: ['a', 'b'] })
    const { container } = render(<Lienzo />)
    expect(container.querySelector('.capa-tiradores__giro')).toBeNull()
    const pasos = almacen.getState().pasado.length
    const huella = container.querySelector('[data-elemento="b"] polygon.capa-elementos__huella')!
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 250, clientY: 200 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 260, clientY: 205 })
    fireEvent.pointerMove(huella, { pointerId: 1, clientX: 263, clientY: 207 })
    fireEvent.pointerUp(huella, { pointerId: 1 })
    expect(pos('a')).toEqual({ x: 113, y: 107 })
    expect(pos('b')).toEqual({ x: 263, y: 207 })
    expect(almacen.getState().pasado.length).toBe(pasos + 1)
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elementos', ids: ['a', 'b'] })
  })

  it('en el modo «Seleccionar varios» (móvil) un toque añade o quita, sin teclas', () => {
    colocar('mesita', 'a', { x: 100, y: 100 })
    colocar('mesita', 'b', { x: 250, y: 200 })
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    almacen.getState().activarVarios(true)
    const { container } = render(<Lienzo />)
    const huella = container.querySelector('[data-elemento="b"] polygon.capa-elementos__huella')!
    fireEvent.pointerDown(huella, { pointerId: 1, clientX: 250, clientY: 200 })
    fireEvent.pointerUp(huella, { pointerId: 1 })
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elementos', ids: ['a', 'b'] })
  })
})

describe('Lienzo: grupo con un bloqueado (M-02, revisión)', () => {
  it('un grupo con un bloqueado no se arrastra, ni desde el bloqueado ni desde otro', () => {
    colocar('mesita', 'a', { x: 100, y: 100 })
    colocar('mesita', 'b', { x: 250, y: 200 })
    almacen.getState().cambiar((d) => bloquearElemento(d, 'a', true))
    almacen.getState().seleccionar({ tipo: 'elementos', ids: ['a', 'b'] })
    const { container } = render(<Lienzo />)
    for (const id of ['a', 'b']) {
      const huella = container.querySelector(`[data-elemento="${id}"] polygon.capa-elementos__huella`)!
      fireEvent.pointerDown(huella, { pointerId: 1, clientX: 250, clientY: 200 })
      fireEvent.pointerMove(huella, { pointerId: 1, clientX: 270, clientY: 210 })
      fireEvent.pointerUp(huella, { pointerId: 1 })
    }
    expect(almacen.getState().documento!.elementos.map((e) => e.posicion)).toEqual([{ x: 100, y: 100 }, { x: 250, y: 200 }])
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elementos', ids: ['a', 'b'] })
  })
})

describe('Lienzo: girar con dos dedos (M-27)', () => {
  const rotacion = () => almacen.getState().documento!.elementos.find((e) => e.id === 'a')!.rotacion
  function montar() {
    colocar('armario', 'a', { x: 200, y: 165 })
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    const r = render(<Lienzo />)
    const svg = r.container.querySelector('svg.lienzo__svg')!
    const huella = r.container.querySelector('[data-elemento="a"] polygon.capa-elementos__huella')!
    return { svg, huella }
  }

  it('dos dedos que empiezan sobre el mueble seleccionado lo giran de 90° en 90°, en un solo paso de deshacer', () => {
    const { svg, huella } = montar()
    const pasos = almacen.getState().pasado.length
    fireEvent.pointerDown(huella, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 165 })
    fireEvent.pointerDown(svg, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 165 })
    // Un giro pequeño no salta.
    fireEvent.pointerMove(svg, { pointerId: 2, pointerType: 'touch', clientX: 295, clientY: 190 })
    expect(rotacion()).toBe(0)
    // Girando, la barra de acciones se quita, como con el círculo de giro.
    expect(screen.queryByRole('group', { name: 'Acciones del mueble' })).toBeNull()
    // Un cuarto de vuelta, sí.
    fireEvent.pointerMove(svg, { pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 265 })
    expect(rotacion()).toBe(90)
    fireEvent.pointerUp(svg, { pointerId: 2, pointerType: 'touch' })
    expect(screen.getByRole('group', { name: 'Acciones del mueble' })).toBeInTheDocument()
    fireEvent.pointerUp(huella, { pointerId: 1, pointerType: 'touch' })
    expect(almacen.getState().documento!.elementos.find((e) => e.id === 'a')!.posicion).toEqual({ x: 200, y: 165 })
    expect(almacen.getState().pasado.length).toBe(pasos + 1)
  })

  it('si el primer dedo no empieza en el seleccionado, dos dedos siguen siendo pellizco (zoom) y no giran', () => {
    const { svg } = montar()
    const escala = () => svg.querySelector('g[transform]')!.getAttribute('transform')
    const antes = escala()
    fireEvent.pointerDown(svg, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 })
    fireEvent.pointerDown(svg, { pointerId: 2, pointerType: 'touch', clientX: 120, clientY: 20 })
    fireEvent.pointerMove(svg, { pointerId: 2, pointerType: 'touch', clientX: 20, clientY: 220 })
    fireEvent.pointerUp(svg, { pointerId: 2, pointerType: 'touch' })
    fireEvent.pointerUp(svg, { pointerId: 1, pointerType: 'touch' })
    expect(rotacion()).toBe(0)
    expect(escala()).not.toBe(antes)
  })

  /** Dos dedos que dan un cuarto de vuelta alrededor de una mesita (45 × 40 en 200, 165) desde donde se diga. */
  function cuartoDeVuelta(a: [number, number], b: [number, number], sobreElPrimero?: string) {
    colocar('mesita', 'a', { x: 200, y: 165 })
    if (sobreElPrimero) colocar('mesita', sobreElPrimero, { x: 155, y: 165 })
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'a' })
    const { container } = render(<Lienzo />)
    const svg = container.querySelector('svg.lienzo__svg')!
    const primero = sobreElPrimero ? container.querySelector(`[data-elemento="${sobreElPrimero}"] polygon.capa-elementos__huella`)! : svg
    const dedo = (id: number, [x, y]: [number, number]) => ({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y, button: 0 })
    fireEvent.pointerDown(primero, dedo(1, a))
    fireEvent.pointerDown(svg, dedo(2, b))
    fireEvent.pointerMove(svg, dedo(2, [a[0], a[1] + 100]))
    fireEvent.pointerUp(svg, dedo(2, b))
    fireEvent.pointerUp(primero, dedo(1, a))
  }

  it('gira un mueble pequeño aunque ningún dedo le acierte de lleno, si uno cae a menos de 24 px', () => {
    cuartoDeVuelta([160, 165], [260, 165])
    expect(rotacion()).toBe(90)
  })

  it('vale también que sea el segundo dedo el que cae junto al mueble', () => {
    cuartoDeVuelta([100, 165], [165, 165])
    expect(rotacion()).toBe(90)
  })

  it('a más de 24 px del mueble elegido, los dos dedos amplían', () => {
    cuartoDeVuelta([140, 165], [265, 165])
    expect(rotacion()).toBe(0)
  })

  it('si el primer dedo pisa el mueble de al lado, gira el elegido y lo sigue estando', () => {
    cuartoDeVuelta([165, 165], [260, 165], 'b')
    expect(rotacion()).toBe(90)
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
    expect(almacen.getState().documento!.elementos.find((e) => e.id === 'b')).toMatchObject({ rotacion: 0, posicion: { x: 155, y: 165 } })
  })

  it('un mueble bloqueado no gira con dos dedos', () => {
    const { svg, huella } = montar()
    almacen.getState().cambiar((d) => bloquearElemento(d, 'a', true))
    fireEvent.pointerDown(huella, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 165 })
    fireEvent.pointerDown(svg, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 165 })
    fireEvent.pointerMove(svg, { pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 265 })
    expect(rotacion()).toBe(0)
  })
})

describe('Lienzo: barra de acciones junto al mueble', () => {
  const barra = () => screen.queryByRole('group', { name: 'Acciones del mueble' })
  beforeEach(() => {
    colocar('cama', 'c', { x: 200, y: 165 })
    colocar('mesita', 'm', { x: 50, y: 50 })
  })

  it('solo con un mueble seleccionado, en el paso 2 y sin medir', () => {
    render(<Lienzo />)
    expect(barra()).toBeNull()
    act(() => almacen.getState().seleccionar({ tipo: 'elemento', id: 'c' }))
    expect(barra()).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    expect(barra()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    act(() => almacen.getState().seleccionar({ tipo: 'elementos', ids: ['c', 'm'] }))
    expect(barra()).toBeNull()
    act(() => almacen.getState().irAPaso(1))
    act(() => almacen.getState().seleccionar({ tipo: 'pared', indice: 0 }))
    expect(barra()).toBeNull()
  })

  it('se quita mientras se arrastra y vuelve al soltar', () => {
    const { container } = render(<Lienzo />)
    const pieza = container.querySelector('[data-elemento="c"]')!
    fireEvent.pointerDown(pieza, { pointerId: 1, clientX: 200, clientY: 165 })
    expect(barra()).not.toBeNull()
    fireEvent.pointerMove(pieza, { pointerId: 1, clientX: 230, clientY: 165 })
    expect(barra()).toBeNull()
    fireEvent.pointerUp(pieza, { pointerId: 1, clientX: 230, clientY: 165 })
    expect(barra()).not.toBeNull()
  })

  it('«Duplicar» selecciona la copia y el foco sigue en el botón', () => {
    render(<Lienzo />)
    act(() => almacen.getState().seleccionar({ tipo: 'elemento', id: 'c' }))
    const duplicar = screen.getByRole('button', { name: 'Duplicar' })
    duplicar.focus()
    fireEvent.click(duplicar)
    const { documento, seleccion } = almacen.getState()
    expect(documento!.elementos).toHaveLength(3)
    expect(seleccion).toEqual({ tipo: 'elemento', id: documento!.elementos[2]!.id })
    expect(screen.getByRole('button', { name: 'Duplicar' })).toHaveFocus()
  })
})

describe('Lienzo: números de los avisos', () => {
  it('con la lista abierta hay uno por entrada, el 1 es de un error, y dejan pasar el toque', () => {
    colocar('cama', 'c', { x: 100, y: 200 })
    colocar('cama', 'd', { x: 100, y: 200 })
    const { container } = render(<Lienzo />)
    const pines = () => [...container.querySelectorAll('[data-pin]')]
    expect(pines()).toHaveLength(0)
    act(() => almacen.getState().abrirAvisos(true))
    const grupos = agruparConflictos(conflictosDe(almacen.getState().documento))
    expect(pines().map((p) => p.textContent)).toEqual(grupos.map((_, i) => String(i + 1)))
    expect(pines()[0]).toHaveAttribute('data-pin', 'error')
    expect(pines().at(-1)).toHaveAttribute('data-pin', 'aviso')
    // También por la forma, no solo por el color.
    expect(pines()[0]!.querySelector('circle')).not.toBeNull()
    expect(pines().at(-1)!.querySelector('circle')).toBeNull()
    expect(pines().at(-1)!.querySelector('rect')).not.toBeNull()
    expect(container.querySelector('.capa-pines')).toHaveAttribute('pointer-events', 'none')
    expect(container.querySelector('.capa-pines')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('Lienzo: barra y números, revisión', () => {
  it('con muchísimos avisos en el mismo sitio pinta los 50 primeros números', () => {
    for (let i = 0; i < 14; i++) colocar('comoda', `k${i}`, { x: 200, y: 165 })
    expect(agruparConflictos(conflictosDe(almacen.getState().documento)).length).toBeGreaterThan(50)
    act(() => almacen.getState().abrirAvisos(true))
    const { container } = render(<Lienzo />)
    expect(container.querySelectorAll('[data-pin]')).toHaveLength(50)
  })

  it('la rueda sobre la barra también hace zoom', () => {
    colocar('cama', 'c', { x: 200, y: 165 })
    const { container } = render(<Lienzo />)
    act(() => almacen.getState().seleccionar({ tipo: 'elemento', id: 'c' }))
    const vista = () => container.querySelector('svg.lienzo__svg > g')!.getAttribute('transform')
    const antes = vista()
    fireEvent.wheel(screen.getByRole('button', { name: 'Duplicar' }), { deltaY: -100 })
    expect(vista()).not.toBe(antes)
  })

  it('un tipo del catálogo soltado sobre la barra también se añade', () => {
    colocar('cama', 'c', { x: 200, y: 165 })
    render(<Lienzo />)
    act(() => almacen.getState().seleccionar({ tipo: 'elemento', id: 'c' }))
    fireEvent.drop(screen.getByRole('group', { name: 'Acciones del mueble' }), { dataTransfer: { types: [MIME_TIPO], getData: () => 'mesita' } })
    expect(almacen.getState().documento!.elementos).toHaveLength(2)
  })
})

describe('Lienzo: qué pared es cada una (M-53)', () => {
  const puerta: Abertura = { id: 'p', tipo: 'puerta', pared: 0, posicion: 20, ancho: 80, alto: 210, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' }
  const nombres = (c: Element) => [...c.querySelectorAll('.capa-cotas__pared')].map((x) => x.textContent)
  const resaltada = (c: Element) => c.querySelector('.capa-cotas__cota.lienzo--seleccionado')?.getAttribute('data-cota')

  beforeEach(() => {
    almacen.getState().irAPaso(1)
    almacen.getState().cambiar((d) => ({
      ...d, aberturas: [puerta],
      estructura: [
        { id: 'r', tipo: 'radiador', pared: 2, posicion: 100, ancho: 80, alto: 60, alturaSuelo: 15, fondo: 10 },
        { id: 'k', tipo: 'columna', centro: { x: 200, y: 200 }, ancho: 30, fondo: 30, rotacion: 0 },
      ],
    }))
  })

  it('con una pared, puerta o radiador elegidos, cada pared dice su número y la suya va resaltada', () => {
    const { container } = render(<Lienzo />)
    expect(nombres(container)).toEqual([])
    act(() => almacen.getState().seleccionar({ tipo: 'pared', indice: 3 }))
    expect(nombres(container)).toEqual(['Pared 1', 'Pared 2', 'Pared 3', 'Pared 4'])
    expect(resaltada(container)).toBe('3')
    act(() => almacen.getState().seleccionar({ tipo: 'abertura', id: 'p' }))
    expect(nombres(container)).toHaveLength(4)
    expect(resaltada(container)).toBe('0')
    act(() => almacen.getState().cambiar((d) => ({ ...d, aberturas: [{ ...puerta, pared: 1 }] })))
    expect(resaltada(container)).toBe('1')
    act(() => almacen.getState().seleccionar({ tipo: 'estructura', id: 'r' }))
    expect(resaltada(container)).toBe('2')
  })

  it('en una L, las dos paredes del entrante apartan sus textos de la esquina que comparten', () => {
    const L = [[0, 0], [400, 0], [400, 150], [200, 150], [200, 330], [0, 330]].map(([x, y]) => ({ x: x!, y: y! }))
    almacen.getState().cambiar((d) => ({ ...d, aberturas: [], estructura: [], estancia: { ...d.estancia, planta: L } }))
    const { container } = render(<Lienzo />)
    const medida = (i: number) => { const t = container.querySelector(`[data-cota="${i}"] text`)!; return { x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')) } }
    expect(medida(2).x).toBeCloseTo(300)
    act(() => almacen.getState().seleccionar({ tipo: 'pared', indice: 0 }))
    // Esquina hacia dentro en (200, 150): el texto se va a tres cuartos, del lado contrario.
    expect(medida(2).x).toBeCloseTo(350)
    expect(medida(3).y).toBeCloseTo(285)
    expect(medida(0).x).toBeCloseTo(200)
  })

  it('con una columna, sin nada elegido o midiendo, no', () => {
    const { container } = render(<Lienzo />)
    act(() => almacen.getState().seleccionar({ tipo: 'estructura', id: 'k' }))
    expect(nombres(container)).toEqual([])
    act(() => almacen.getState().seleccionar({ tipo: 'pared', indice: 0 }))
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    expect(nombres(container)).toEqual([])
  })
})

describe('Lienzo: la cinta dice qué tocar (M-60)', () => {
  it('primer punto, segundo punto y, ya medido, nada; las pistas se cierran y su botón no se va', () => {
    const { container } = render(<Lienzo />)
    const svg = container.querySelector('svg.lienzo__svg')!
    const tocar = (x: number) => {
      fireEvent.pointerDown(svg, { pointerId: 1, button: 0, clientX: x, clientY: 100 })
      fireEvent.pointerUp(svg, { pointerId: 1, button: 0, clientX: x, clientY: 100 })
    }
    const pistas = screen.getByRole('button', { name: 'Pistas' })
    fireEvent.click(pistas)
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    expect(screen.queryByRole('complementary', { name: 'Pistas' })).toBeNull()
    expect(pistas).toBeDisabled()
    expect(screen.getByText('Pulsa el primer punto')).toBeInTheDocument()
    tocar(100)
    expect(screen.getByText('Pulsa el segundo punto')).toBeInTheDocument()
    tocar(200)
    expect(container.querySelector('.lienzo__pistas')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Medir' }))
    expect(pistas).toBeEnabled()
    expect(screen.queryByRole('complementary', { name: 'Pistas' })).toBeNull()
  })
})
