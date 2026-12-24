// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { catalogoBase, detectarConflictos } from '../../nucleo'
import { contienePunto } from '../../nucleo/geometria/poligono'
import { textos } from '../../textos'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import Lienzo from '../lienzo/Lienzo'
import { anadirTipo } from '../estado/elementos'
import { alternarFavorito, reiniciarCatalogoLocal } from './catalogoLocal'
import PanelCatalogo from './PanelCatalogo'

beforeEach(() => {
  reiniciarAlmacen()
  // Favoritos y recientes viven en localStorage (que jsdom comparte entre los tests del fichero) y en su respaldo en memoria.
  localStorage.clear()
  reiniciarCatalogoLocal()
})

const tp = textos.catalogo.pestanas
const pestanas = () => within(screen.getByRole('group', { name: textos.catalogo.grupos })).getAllByRole('button')
const pulsadas = () => pestanas().filter((p) => p.getAttribute('aria-pressed') === 'true').map((p) => p.getAttribute('aria-label') ?? p.textContent)
const irA = (nombre: string) => userEvent.click(screen.getByRole('button', { name: nombre }))
const titulos = () => screen.getAllByRole('region').map((x) => within(x).getByRole('heading').textContent)

describe('PanelCatalogo', () => {
  it('en una cocina, el primer grupo es "Para tu cocina" y contiene el módulo bajo', () => {
    almacen.getState().crear('cocina', 400, 330, 250)
    render(<PanelCatalogo />)
    const grupos = screen.getAllByRole('region')
    expect(grupos[0]).toBe(screen.getByRole('region', { name: 'Para tu cocina' }))
    expect(within(grupos[0]!).getByRole('button', { name: /^Módulo bajo/ })).toBeTruthy()
  })

  it('en un despacho, el primer grupo es "Para tu despacho" y contiene los escritorios y la silla de oficina', () => {
    almacen.getState().crear('despacho', 400, 330, 250)
    render(<PanelCatalogo />)
    const grupos = screen.getAllByRole('region')
    expect(grupos[0]).toBe(screen.getByRole('region', { name: 'Para tu despacho' }))
    for (const nombre of [/^Escritorio \d/, /^Escritorio en L/, /^Silla de oficina/]) {
      expect(within(grupos[0]!).getByRole('button', { name: nombre })).toBeTruthy()
    }
  })

  it('en un baño, el primer grupo es "Para tu baño" con los sanitarios, y el espejo va en la decoración', async () => {
    almacen.getState().crear('bano', 250, 200, 250)
    render(<PanelCatalogo />)
    const grupos = screen.getAllByRole('region')
    expect(grupos[0]).toBe(screen.getByRole('region', { name: 'Para tu baño' }))
    for (const nombre of [/^Inodoro/, /^Bidé/, /^Lavabo/, /^Plato de ducha/, /^Bañera/, /^Lavadora/, /^Columna de baño/, /^Armario de espejo/]) {
      expect(within(grupos[0]!).getByRole('button', { name: nombre })).toBeTruthy()
    }
    await irA(tp.decoracion)
    expect(within(screen.getByRole('region', { name: 'Decoración' })).getByRole('button', { name: /^Espejo/ })).toBeTruthy()
  })

  it('pulsar "Armario" en "Otros muebles" lo añade en el centro y lo deja seleccionado', async () => {
    almacen.getState().crear('salon', 400, 330, 250)
    almacen.getState().irAPaso(2)
    render(<PanelCatalogo />)
    await irA(tp.otros)
    const otros = screen.getByRole('region', { name: 'Otros muebles' })
    const boton = within(otros).getByRole('button', { name: /^Armario(?! de espejo| esquinero)/ })
    expect(boton.getAttribute('draggable')).toBe('true')
    expect(boton.textContent).toContain('100 × 60 cm')
    await userEvent.click(boton)
    const { documento, seleccion } = almacen.getState()
    expect(documento!.elementos).toHaveLength(1)
    const armario = documento!.elementos[0]!
    expect(armario.tipo).toBe('armario')
    expect(seleccion).toEqual({ tipo: 'elemento', id: armario.id })
  })

  it('pulsar varias veces no los apila: cada uno va a un sitio libre, y quitarlo es un solo deshacer', async () => {
    almacen.getState().crear('salon', 500, 500, 250)
    almacen.getState().irAPaso(2)
    render(<PanelCatalogo />)
    await irA(tp.otros)
    const boton = within(screen.getByRole('region', { name: 'Otros muebles' })).getByRole('button', { name: /^Armario(?! de espejo| esquinero)/ })
    await userEvent.click(boton)
    const uno = almacen.getState().documento!
    await userEvent.click(boton)
    const dos = almacen.getState().documento!
    expect(dos.elementos).toHaveLength(2)
    expect(detectarConflictos(dos, catalogoBase)).toEqual([])
    act(() => almacen.getState().deshacer())
    expect(almacen.getState().documento).toEqual(uno)
  })

  it('soltar un tipo encima de otro lo deja donde se suelta', () => {
    almacen.getState().crear('salon', 500, 500, 250)
    anadirTipo('armario', { x: 250, y: 250 })
    anadirTipo('armario', { x: 250, y: 260 })
    const [a, b] = almacen.getState().documento!.elementos
    expect(Math.hypot(a!.posicion.x - b!.posicion.x, a!.posicion.y - b!.posicion.y)).toBeLessThan(20)
  })
})

describe('PanelCatalogo en una L', () => {
  it('pulsar un tipo lo añade dentro de la planta aunque el centro de la caja caiga fuera', async () => {
    const ele = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 150 }, { x: 150, y: 150 }, { x: 150, y: 400 }, { x: 0, y: 400 }]
    almacen.getState().crear('salon', 400, 400, 250)
    almacen.getState().cambiar((d) => ({ ...d, estancia: { ...d.estancia, planta: ele } }))
    almacen.getState().irAPaso(2)
    render(<PanelCatalogo />)
    await irA(tp.otros)
    await userEvent.click(within(screen.getByRole('region', { name: 'Otros muebles' })).getByRole('button', { name: /^Armario(?! de espejo| esquinero)/ }))
    const armario = almacen.getState().documento!.elementos[0]!
    expect(contienePunto(ele, armario.posicion)).toBe(true)
  })

  it('siempre hay cuatro pestañas y una elegida: al entrar, la de la estancia', async () => {
    almacen.getState().crear('dormitorio', 400, 330, 250)
    render(<PanelCatalogo />)
    expect(pestanas().map((p) => p.getAttribute('aria-label') ?? p.textContent)).toEqual(['Dormitorio', tp.decoracion, tp.otros, tp.favoritos])
    expect(pulsadas()).toEqual(['Dormitorio'])
    expect(titulos()).toEqual(['Para tu dormitorio'])
    await irA(tp.decoracion)
    // Volver a pulsarla no la suelta: siempre hay una.
    await irA(tp.decoracion)
    expect(pulsadas()).toEqual([tp.decoracion])
    expect(titulos()).toEqual(['Decoración'])
    // La pestaña ya lo dice: el título queda para el lector de pantalla.
    expect(screen.getByRole('heading', { name: 'Decoración' })).toHaveClass('solo-lectores')
  })

  it('busca en todo el catálogo desde cualquier pestaña y cada mueble sale una vez, bajo el título de su grupo', async () => {
    almacen.getState().crear('dormitorio', 400, 330, 250)
    alternarFavorito('lampara-pie')
    render(<PanelCatalogo />)
    act(() => anadirTipo('lampara-pie', { x: 100, y: 100 }))
    await irA(tp.otros)
    await userEvent.type(screen.getByRole('searchbox'), 'lampara')
    expect(screen.getAllByRole('button', { name: /^Lámpara de pie/ })).toHaveLength(1)
    expect(titulos()).toEqual(['Decoración'])
    expect(screen.getByRole('heading', { name: 'Decoración' })).not.toHaveClass('solo-lectores')
    expect(pulsadas()).toEqual([])
    await userEvent.clear(screen.getByRole('searchbox'))
    expect(pulsadas()).toEqual([tp.otros])
  })

  it('pulsar una pestaña con una búsqueda la borra y enseña la pestaña', async () => {
    almacen.getState().crear('dormitorio', 400, 330, 250)
    render(<PanelCatalogo />)
    await userEvent.type(screen.getByRole('searchbox'), 'zzz')
    await irA(tp.decoracion)
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(titulos()).toEqual(['Decoración'])
  })

  it('cambiar de pestaña o buscar vuelve arriba de la lista', async () => {
    almacen.getState().crear('dormitorio', 400, 330, 250)
    const { container } = render(<div className="editor__izquierda"><PanelCatalogo /></div>)
    const panel = container.querySelector('.editor__izquierda')!
    panel.scrollTop = 500
    await irA(tp.otros)
    expect(panel.scrollTop).toBe(0)
    panel.scrollTop = 500
    await userEvent.type(screen.getByRole('searchbox'), 'm')
    expect(panel.scrollTop).toBe(0)
  })

  it('el buscador filtra sin distinguir mayúsculas ni tildes', async () => {
    almacen.getState().crear('dormitorio', 400, 330, 250)
    render(<PanelCatalogo />)
    await userEvent.type(screen.getByRole('searchbox', { name: textos.catalogo.buscar }), 'LAMPARA')
    expect(screen.getByRole('button', { name: /^Lámpara de pie/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Armario(?! de espejo| esquinero)/ })).toBeNull()
  })

  it('sin coincidencias lo dice y no deja grupos vacíos', async () => {
    almacen.getState().crear('dormitorio', 400, 330, 250)
    render(<PanelCatalogo />)
    await userEvent.type(screen.getByRole('searchbox', { name: textos.catalogo.buscar }), 'zzz')
    expect(screen.getByText(textos.catalogo.sinResultados)).toBeInTheDocument()
    expect(screen.queryAllByRole('region')).toHaveLength(0)
  })
})

describe('PanelCatalogo con el dedo', () => {
  const elementFromPointOriginal = document.elementFromPoint
  const dedo = { pointerType: 'touch', pointerId: 1 }
  const asaDe = (nombre: RegExp) => screen.getByRole('button', { name: nombre }).querySelector<HTMLElement>('.panel-catalogo__asa')!
  const fantasma = () => document.querySelector('.panel-catalogo__fantasma')

  beforeEach(() => {
    almacen.getState().crear('dormitorio', 400, 330, 250)
    almacen.getState().irAPaso(2)
  })

  afterEach(() => {
    document.elementFromPoint = elementFromPointOriginal
  })

  it('arrastrar con el dedo desde el asa y soltar en el plano añade el mueble ahí', () => {
    const { container } = render(<><PanelCatalogo /><Lienzo /></>)
    const svg = container.querySelector('.lienzo__svg')!
    document.elementFromPoint = vi.fn(() => svg)
    const asa = asaDe(/^Armario(?! de espejo| esquinero)/)
    fireEvent.pointerDown(asa, { ...dedo, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(asa, { ...dedo, clientX: 90, clientY: 100 })
    expect(fantasma()?.textContent).toBe('Armario')
    fireEvent.pointerUp(asa, { ...dedo, clientX: 120, clientY: 140 })
    // El clic que el navegador genera tras soltar no añade otro en el centro.
    fireEvent.click(asa)
    expect(document.elementFromPoint).toHaveBeenCalledWith(120, 140)
    expect(fantasma()).toBeNull()
    const { documento, seleccion } = almacen.getState()
    expect(documento!.elementos).toHaveLength(1)
    const armario = documento!.elementos[0]!
    expect(armario.tipo).toBe('armario')
    expect(armario.posicion).toEqual({ x: 120, y: 140 })
    expect(seleccion).toEqual({ tipo: 'elemento', id: armario.id })
  })

  it('soltar fuera del plano no añade nada ni dispara el clic', () => {
    const { container } = render(<><PanelCatalogo /><Lienzo /></>)
    document.elementFromPoint = vi.fn(() => container.querySelector('.panel-catalogo__buscar'))
    const asa = asaDe(/^Armario(?! de espejo| esquinero)/)
    fireEvent.pointerDown(asa, { ...dedo, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(asa, { ...dedo, clientX: 60, clientY: 80 })
    fireEvent.pointerUp(asa, { ...dedo, clientX: 60, clientY: 80 })
    fireEvent.click(asa)
    expect(fantasma()).toBeNull()
    expect(almacen.getState().documento!.elementos).toHaveLength(0)
  })

  it('empezar a arrastrar cierra la hoja', () => {
    const alEmpezar = vi.fn()
    const { container } = render(<><PanelCatalogo alEmpezarArrastre={alEmpezar} /><Lienzo /></>)
    document.elementFromPoint = vi.fn(() => container.querySelector('.lienzo__svg'))
    fireEvent.pointerDown(asaDe(/^Armario(?! de espejo| esquinero)/), { ...dedo, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(asaDe(/^Armario(?! de espejo| esquinero)/), { ...dedo, clientX: 70, clientY: 70 })
    expect(alEmpezar).toHaveBeenCalledTimes(1)
    // Si el sistema cancela el toque, el arrastre acaba sin añadir nada.
    fireEvent.pointerCancel(asaDe(/^Armario(?! de espejo| esquinero)/), { ...dedo, clientX: 120, clientY: 140 })
    expect(fantasma()).toBeNull()
    expect(almacen.getState().documento!.elementos).toHaveLength(0)
  })

  it('un toque en el asa sin moverse no cierra la hoja ni añade nada', () => {
    const alEmpezar = vi.fn()
    const { container } = render(<><PanelCatalogo alEmpezarArrastre={alEmpezar} /><Lienzo /></>)
    document.elementFromPoint = vi.fn(() => container.querySelector('.lienzo__svg'))
    const asa = asaDe(/^Armario(?! de espejo| esquinero)/)
    fireEvent.pointerDown(asa, { ...dedo, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(asa, { ...dedo, clientX: 51, clientY: 51 })
    expect(fantasma()).toBeNull()
    fireEvent.pointerUp(asa, { ...dedo, clientX: 51, clientY: 51 })
    fireEvent.click(asa)
    expect(alEmpezar).not.toHaveBeenCalled()
    expect(almacen.getState().documento!.elementos).toHaveLength(0)
  })

  it('un arrastre abandonado (sin pointerup) se descarta en la siguiente pulsación del mismo puntero: no suelta nada', () => {
    const { container } = render(<><PanelCatalogo /><Lienzo /></>)
    const svg = container.querySelector('.lienzo__svg')!
    document.elementFromPoint = vi.fn(() => svg)
    const asa = asaDe(/^Armario(?! de espejo| esquinero)/)
    fireEvent.pointerDown(asa, { ...dedo, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(asa, { ...dedo, clientX: 90, clientY: 100 })
    // El pointerup se perdió. La siguiente pulsación con el mismo id es otra cosa (aquí, en el vacío del plano).
    fireEvent.pointerDown(svg, { pointerType: 'mouse', pointerId: 1, clientX: 120, clientY: 140 })
    fireEvent.pointerUp(svg, { pointerType: 'mouse', pointerId: 1, clientX: 120, clientY: 140 })
    expect(fantasma()).toBeNull()
    expect(almacen.getState().documento!.elementos).toHaveLength(0)
  })

  it('también si la pulsación siguiente es en otra asa (que para la propagación): solo cae el mueble nuevo', () => {
    const { container } = render(<><PanelCatalogo /><Lienzo /></>)
    const svg = container.querySelector('.lienzo__svg')!
    document.elementFromPoint = vi.fn(() => svg)
    const raton = { pointerType: 'mouse', pointerId: 1 }
    fireEvent.pointerDown(asaDe(/^Armario(?! de espejo| esquinero)/), { ...raton, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(asaDe(/^Armario(?! de espejo| esquinero)/), { ...raton, clientX: 90, clientY: 100 })
    // Se pierde el pointerup; se arrastra otro tipo con el mismo puntero.
    const asa = asaDe(/^Cama/)
    fireEvent.pointerDown(asa, { ...raton, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(asa, { ...raton, clientX: 90, clientY: 100 })
    fireEvent.pointerUp(asa, { ...raton, clientX: 150, clientY: 160 })
    const elementos = almacen.getState().documento!.elementos
    expect(elementos.map((e) => e.tipo)).toEqual([expect.stringMatching(/^cama/)])
  })

  it('si el catálogo se desmonta a mitad del arrastre, soltar luego en el plano no añade nada', () => {
    const { container, rerender } = render(<><PanelCatalogo /><Lienzo /></>)
    document.elementFromPoint = vi.fn(() => container.querySelector('.lienzo__svg'))
    const asa = asaDe(/^Armario(?! de espejo| esquinero)/)
    fireEvent.pointerDown(asa, { ...dedo, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(asa, { ...dedo, clientX: 90, clientY: 100 })
    rerender(<><Lienzo /></>)
    expect(fantasma()).toBeNull()
    fireEvent.pointerUp(window, { ...dedo, clientX: 120, clientY: 140 })
    expect(almacen.getState().documento!.elementos).toHaveLength(0)
  })
})

describe('PanelCatalogo: miniaturas, favoritos y usados hace poco', () => {
  const armario = /^Armario(?! de espejo| esquinero)/
  const region = (nombre: string) => screen.getByRole('region', { name: nombre })
  // Los recientes se ponen al día cuando el puntero sale del panel (userEvent.click lo deja dentro).
  const salir = () => fireEvent.pointerLeave(document.querySelector('.panel-catalogo')!)
  const estrellaDe = (grupo: string, nombre: string) =>
    within(region(grupo)).getByRole('button', { name: textos.catalogo.marcarFavorito(nombre) })

  beforeEach(() => {
    // En un salón, el armario y los demás que se usan aquí van en «Otros muebles».
    almacen.getState().crear('salon', 400, 330, 250)
    almacen.getState().irAPaso(2)
  })

  it('cada tarjeta lleva la miniatura 3D del tipo y conserva su nombre accesible', async () => {
    render(<PanelCatalogo />)
    await irA(tp.otros)
    const tarjetas = document.querySelectorAll('.panel-catalogo__tipo')
    expect(tarjetas.length).toBeGreaterThan(10)
    for (const t of tarjetas) expect(t.querySelector('img.panel-catalogo__miniatura')).not.toBeNull()
    expect(screen.getByRole('button', { name: armario }).textContent).toContain('100 × 60 cm')
  })

  it('la estrella de "Armario" lo lleva a la pestaña de favoritos, marcado; volver a pulsarla lo quita', async () => {
    render(<PanelCatalogo />)
    await irA(tp.otros)
    const estrella = estrellaDe('Otros muebles', 'Armario')
    expect(estrella).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(estrella)
    expect(estrella).toHaveAttribute('aria-pressed', 'true')
    // La estrella no añade el mueble al plano ni cambia de pestaña.
    expect(almacen.getState().documento!.elementos).toHaveLength(0)
    expect(pulsadas()).toEqual([tp.otros])
    expect(JSON.parse(localStorage.getItem('decorazon.catalogo.favoritos')!)).toEqual(['armario'])
    await irA(tp.favoritos)
    expect(titulos()).toEqual([textos.catalogo.favoritos])
    expect(within(region(textos.catalogo.favoritos)).getByRole('button', { name: armario })).toBeInTheDocument()
    await irA(tp.otros)
    await userEvent.click(estrellaDe('Otros muebles', 'Armario'))
    expect(estrellaDe('Otros muebles', 'Armario')).toHaveAttribute('aria-pressed', 'false')
    await irA(tp.favoritos)
    expect(screen.queryByRole('region')).toBeNull()
    expect(screen.getByText(textos.catalogo.sinFavoritos)).toBeInTheDocument()
  })

  it('los favoritos se recuerdan entre visitas', async () => {
    localStorage.setItem('decorazon.catalogo.favoritos', JSON.stringify(['cama', 'armario']))
    render(<PanelCatalogo />)
    await irA(tp.favoritos)
    const favoritos = region(textos.catalogo.favoritos)
    expect(within(favoritos).getAllByRole('button').filter((b) => b.classList.contains('panel-catalogo__tipo'))).toHaveLength(2)
  })

  it('añadir un tipo lo pone en "Usados hace poco", el más reciente primero y como mucho seis', async () => {
    render(<PanelCatalogo />)
    await irA(tp.otros)
    await userEvent.click(within(region('Otros muebles')).getByRole('button', { name: armario }))
    salir()
    await irA(tp.favoritos)
    // Sin favoritos, la explicación y debajo los usados.
    expect(screen.getByText(textos.catalogo.sinFavoritos)).toBeInTheDocument()
    let recientes = region(textos.catalogo.recientes)
    expect(within(recientes).getByRole('button', { name: armario })).toBeInTheDocument()

    await irA(tp.otros)
    const otros = region('Otros muebles')
    for (const nombre of [/^Archivador/, /^Cama/, /^Cajonera/, /^Escritorio en L/, /^Inodoro/, /^Lavabo/]) {
      await userEvent.click(within(otros).getByRole('button', { name: nombre }))
    }
    salir()
    await irA(tp.favoritos)
    recientes = region(textos.catalogo.recientes)
    const nombres = within(recientes).getAllByRole('button').filter((b) => b.classList.contains('panel-catalogo__tipo')).map((b) => b.querySelector('.panel-catalogo__nombre')!.textContent)
    expect(nombres).toHaveLength(6)
    expect(nombres[0]).toBe('Lavabo')
    expect(nombres).not.toContain('Armario')
    expect(JSON.parse(localStorage.getItem('decorazon.catalogo.recientes')!)).toHaveLength(6)
  })

  it('volver a añadir un tipo lo sube al principio sin repetirlo', async () => {
    render(<PanelCatalogo />)
    await irA(tp.otros)
    const otros = region('Otros muebles')
    await userEvent.click(within(otros).getByRole('button', { name: armario }))
    await userEvent.click(within(otros).getByRole('button', { name: /^Cama/ }))
    await userEvent.click(within(otros).getByRole('button', { name: armario }))
    salir()
    await irA(tp.favoritos)
    const nombres = within(region(textos.catalogo.recientes)).getAllByRole('button').filter((b) => b.classList.contains('panel-catalogo__tipo')).map((b) => b.querySelector('.panel-catalogo__nombre')!.textContent)
    expect(nombres).toEqual(['Armario', 'Cama'])
  })

  it('un favorito que ya no existe en el catálogo se ignora', async () => {
    localStorage.setItem('decorazon.catalogo.favoritos', JSON.stringify(['tipo-que-no-existe']))
    render(<PanelCatalogo />)
    await irA(tp.favoritos)
    expect(screen.queryByRole('region')).toBeNull()
    expect(screen.getByText(textos.catalogo.sinFavoritos)).toBeInTheDocument()
  })

  it('con un localStorage que lanza, el catálogo se pinta igual y la estrella sigue funcionando en la pestaña', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado') })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado') })
    try {
      render(<PanelCatalogo />)
      expect(titulos()).toEqual(['Para tu salón'])
      await irA(tp.otros)
      await userEvent.click(estrellaDe('Otros muebles', 'Armario'))
      await irA(tp.favoritos)
      expect(within(region(textos.catalogo.favoritos)).getByRole('button', { name: armario })).toBeInTheDocument()
    } finally {
      getItem.mockRestore()
      setItem.mockRestore()
    }
  })
})

describe('PanelCatalogo: lo que salió en la revisión', () => {
  const armario = /^Armario(?! de espejo| esquinero)/
  const region = (nombre: string) => screen.getByRole('region', { name: nombre })
  const estrellaDe = (grupo: string, nombre: string) =>
    within(region(grupo)).getByRole('button', { name: textos.catalogo.marcarFavorito(nombre) })
  const salirDelPanel = () => fireEvent.pointerLeave(document.querySelector('.panel-catalogo')!)

  beforeEach(() => {
    reiniciarCatalogoLocal()
    almacen.getState().crear('salon', 400, 330, 250)
    almacen.getState().irAPaso(2)
  })

  it('con localStorage lleno (solo setItem lanza), la estrella y los recientes siguen funcionando en la pestaña', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    try {
      render(<PanelCatalogo />)
      await irA(tp.otros)
      await userEvent.click(estrellaDe('Otros muebles', 'Armario'))
      expect(estrellaDe('Otros muebles', 'Armario')).toHaveAttribute('aria-pressed', 'true')
      await userEvent.click(within(region('Otros muebles')).getByRole('button', { name: /^Cama/ }))
      salirDelPanel()
      await irA(tp.favoritos)
      expect(within(region(textos.catalogo.favoritos)).getByRole('button', { name: armario })).toBeInTheDocument()
      expect(within(region(textos.catalogo.recientes)).getByRole('button', { name: /^Cama/ })).toBeInTheDocument()
    } finally {
      setItem.mockRestore()
    }
  })

  it('"Usados hace poco" no cambia mientras el puntero está en el panel: la lista no salta bajo el puntero', async () => {
    localStorage.setItem('decorazon.catalogo.recientes', JSON.stringify(['cama', 'armario']))
    render(<PanelCatalogo />)
    await irA(tp.favoritos)
    const nombres = () => [...region(textos.catalogo.recientes).querySelectorAll('.panel-catalogo__nombre')].map((n) => n.textContent)
    await userEvent.click(within(region(textos.catalogo.recientes)).getByRole('button', { name: armario }))
    expect(nombres()).toEqual(['Cama', 'Armario'])
    salirDelPanel()
    expect(nombres()).toEqual(['Armario', 'Cama'])
  })

  it('al ir a la estrella sin sacar el puntero del panel, lo recién añadido ya está', async () => {
    render(<PanelCatalogo />)
    await irA(tp.otros)
    await userEvent.click(screen.getByRole('button', { name: armario }))
    await irA(tp.favoritos)
    expect(within(region(textos.catalogo.recientes)).getByRole('button', { name: armario })).toBeInTheDocument()
  })

  it('un cambio de recientes que llega sin el puntero en el panel (soltar en el plano) se enseña al momento', async () => {
    render(<PanelCatalogo />)
    await irA(tp.favoritos)
    salirDelPanel()
    act(() => anadirTipo('armario', { x: 100, y: 100 }))
    expect(within(region(textos.catalogo.recientes)).getByRole('button', { name: armario })).toBeInTheDocument()
  })

  it('quitar o poner una estrella no mueve la lista de favoritos: se pone al día al sacar el puntero o cambiar de pestaña', async () => {
    alternarFavorito('armario')
    alternarFavorito('cama')
    localStorage.setItem('decorazon.catalogo.recientes', JSON.stringify(['mesita']))
    render(<PanelCatalogo />)
    await irA(tp.favoritos)
    const nombres = () => [...region(textos.catalogo.favoritos).querySelectorAll('.panel-catalogo__nombre')].map((n) => n.textContent)
    const estrella = estrellaDe(textos.catalogo.favoritos, 'Armario')
    await userEvent.click(estrella)
    await userEvent.click(estrellaDe(textos.catalogo.recientes, 'Mesita'))
    expect(nombres()).toEqual(['Armario', 'Cama'])
    expect(estrella).toHaveAttribute('aria-pressed', 'false')
    // Con el dedo, `pointerleave` llega antes que el clic: no cuenta.
    fireEvent.pointerLeave(document.querySelector('.panel-catalogo')!, { pointerType: 'touch' })
    expect(nombres()).toEqual(['Armario', 'Cama'])
    salirDelPanel()
    expect(nombres()).toEqual(['Cama', 'Mesita'])
  })

  it('al quitar el último favorito con el teclado, el foco se queda en su estrella; al volver a la pestaña, sale la explicación', async () => {
    alternarFavorito('cama')
    render(<PanelCatalogo />)
    await irA(tp.favoritos)
    const estrella = estrellaDe(textos.catalogo.favoritos, 'Cama')
    estrella.focus()
    await userEvent.keyboard('{Enter}')
    expect(estrella).toHaveFocus()
    expect(estrella).toHaveAttribute('aria-pressed', 'false')
    await irA(tp.favoritos)
    expect(screen.getByText(textos.catalogo.sinFavoritos)).toBeInTheDocument()
  })
})
