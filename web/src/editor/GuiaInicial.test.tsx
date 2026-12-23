// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { textos } from '../textos'
import { almacen, reiniciarAlmacen } from './estado/almacen'
import GuiaInicial from './GuiaInicial'
import { CLAVE_GUIA, guiaVista, marcarGuiaVista } from './marcaDeGuia'

const t = textos.guia

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('GuiaInicial', () => {
  it('empieza en «1 de 3» con el primer paso y el anillo sobre el plano; «Siguiente» avanza y cambia el objetivo', async () => {
    render(<GuiaInicial alCerrar={() => {}} />)
    const guia = screen.getByRole('region', { name: t.titulo })
    expect(within(guia).getByText(t.pasoDe(1, 3))).toBeInTheDocument()
    expect(within(guia).getByRole('heading', { name: t.pasos[0]!.titulo })).toBeInTheDocument()
    expect(document.querySelector('.guia__objetivo')).toHaveAttribute('data-paso', '1')
    await userEvent.click(within(guia).getByRole('button', { name: t.siguiente }))
    expect(within(guia).getByText(t.pasoDe(2, 3))).toBeInTheDocument()
    expect(within(guia).getByRole('heading', { name: t.pasos[1]!.titulo })).toBeInTheDocument()
    expect(document.querySelector('.guia__objetivo')).toHaveAttribute('data-paso', '2')
    await userEvent.click(within(guia).getByRole('button', { name: t.siguiente }))
    expect(within(guia).getByText(t.pasoDe(3, 3))).toBeInTheDocument()
    // En el último paso no hay «Siguiente», y mientras no se cierra no hay marca.
    expect(within(guia).queryByRole('button', { name: t.siguiente })).toBeNull()
    expect(guiaVista()).toBe(false)
  })

  it('«Entendido» en el último paso avisa y deja la marca', async () => {
    const alCerrar = vi.fn()
    render(<GuiaInicial alCerrar={alCerrar} />)
    await userEvent.click(screen.getByRole('button', { name: t.siguiente }))
    await userEvent.click(screen.getByRole('button', { name: t.siguiente }))
    await userEvent.click(screen.getByRole('button', { name: t.terminar }))
    expect(alCerrar).toHaveBeenCalledOnce()
    expect(localStorage.getItem(CLAVE_GUIA)).toBe('vista')
    expect(guiaVista()).toBe(true)
  })

  it('«Saltar» cierra y deja la marca', async () => {
    const alCerrar = vi.fn()
    render(<GuiaInicial alCerrar={alCerrar} />)
    await userEvent.click(screen.getByRole('button', { name: t.saltar }))
    expect(alCerrar).toHaveBeenCalledOnce()
    expect(guiaVista()).toBe(true)
  })

  it('Escape también la salta', async () => {
    const alCerrar = vi.fn()
    render(<GuiaInicial alCerrar={alCerrar} />)
    await userEvent.keyboard('{Escape}')
    expect(alCerrar).toHaveBeenCalledOnce()
    expect(guiaVista()).toBe(true)
  })

  it('Escape con el foco fuera de la guía (un campo, el plano) no la cierra: es de quien lo tenga', async () => {
    const alCerrar = vi.fn()
    render(<><input aria-label="campo" /><GuiaInicial alCerrar={alCerrar} /></>)
    screen.getByRole('textbox', { name: 'campo' }).focus()
    await userEvent.keyboard('{Escape}')
    expect(alCerrar).not.toHaveBeenCalled()
    expect(guiaVista()).toBe(false)
  })

  it('el anillo se vuelve a colocar cuando cambia el estado del editor (el panel abre y el plano se mueve)', () => {
    let desplazamiento = 0
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const x = this.classList.contains('lienzo__svg') ? 100 + desplazamiento : 0
      return { x, y: 50, left: x, top: 50, right: x + 300, bottom: 250, width: 300, height: 200, toJSON: () => ({}) } as DOMRect
    })
    reiniciarAlmacen()
    almacen.getState().crear('salon', 400, 330, 250)
    render(<><svg className="lienzo__svg" /><GuiaInicial alCerrar={() => {}} /></>)
    const anillo = document.querySelector<HTMLElement>('.guia__objetivo')!
    expect(anillo.style.left).toBe('94px')
    desplazamiento = 200
    act(() => almacen.getState().seleccionar({ tipo: 'vertice', indice: 0 }))
    expect(anillo.style.left).toBe('294px')
  })

  it('«Amueblar» se señala donde se ve: en la barra en escritorio y en las pestañas de abajo en móvil', async () => {
    let movil = false
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const abajo = this.closest('.editor__pestanas') !== null
      const lado = this.tagName !== 'BUTTON' || abajo === movil ? 40 : 0
      const y = abajo ? 800 : 10
      return { x: 100, y, left: 100, top: y, right: 100 + lado, bottom: y + lado, width: lado, height: lado, toJSON: () => ({}) } as DOMRect
    })
    render(<>
      <nav className="pasos"><button className="pasos__paso" /><button className="pasos__paso" /></nav>
      <nav className="editor__pestanas"><button /><button /><button /></nav>
      <GuiaInicial alCerrar={() => {}} />
    </>)
    await userEvent.click(screen.getByRole('button', { name: t.siguiente }))
    const anillo = document.querySelector<HTMLElement>('.guia__objetivo')!
    expect(anillo.style.top).toBe('4px')
    movil = true
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(anillo.style.top).toBe('794px')
  })

  it('el último paso señala la barra de abajo entera', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const y = this.classList.contains('editor__controles') ? 700 : 10
      return { x: 100, y, left: 100, top: y, right: 140, bottom: y + 40, width: 40, height: 40, toJSON: () => ({}) } as DOMRect
    })
    render(<><div className="editor__controles"><div className="lienzo__controles" /></div><GuiaInicial alCerrar={() => {}} /></>)
    await userEvent.click(screen.getByRole('button', { name: t.siguiente }))
    await userEvent.click(screen.getByRole('button', { name: t.siguiente }))
    expect(document.querySelector<HTMLElement>('.guia__objetivo')!.style.top).toBe('694px')
  })

  it('con un localStorage que lanza, no rompe: la guía se enseña y se puede saltar', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado') })
    expect(guiaVista()).toBe(false)
    const alCerrar = vi.fn()
    render(<GuiaInicial alCerrar={alCerrar} />)
    await userEvent.click(screen.getByRole('button', { name: t.saltar }))
    expect(alCerrar).toHaveBeenCalledOnce()
    expect(() => marcarGuiaVista()).not.toThrow()
  })
})
