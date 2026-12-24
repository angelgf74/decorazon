// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { paginaAparte } from './paginaAparte'
import { textos } from './textos'

const modulo = (texto: string) => ({ default: () => <p>{texto}</p> })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('paginaAparte', () => {
  it('pide el código al montarse y enseña la página cuando llega', async () => {
    const cargar = vi.fn(async () => modulo('Entrar'))
    const { Pagina } = paginaAparte(cargar)
    expect(cargar).not.toHaveBeenCalled()
    render(<Pagina />)
    expect(await screen.findByText('Entrar')).toBeTruthy()
    expect(cargar).toHaveBeenCalledTimes(1)
  })

  it('si ya se había precargado, sale en el primer pintado, sin un instante en blanco', async () => {
    const cargar = vi.fn(async () => modulo('Entrar'))
    const { Pagina, precargar } = paginaAparte(cargar)
    await precargar()
    render(<Pagina />)
    expect(screen.getByText('Entrar')).toBeTruthy()
    expect(cargar).toHaveBeenCalledTimes(1)
  })

  it('si no se puede cargar lo dice, y al volver a entrar lo intenta de nuevo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const cargar = vi.fn(async () => modulo('Entrar')).mockRejectedValueOnce(new Error('sin red'))
    const { Pagina } = paginaAparte(cargar)
    const { unmount } = render(<Pagina />)
    expect(await screen.findByText(textos.administracion.sinCarga)).toBeTruthy()
    unmount()
    render(<Pagina />)
    expect(await screen.findByText('Entrar')).toBeTruthy()
  })

  it('el fallo de una página no se queda puesto al ir a otra', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Rota = paginaAparte(async () => Promise.reject(new Error('sin red'))).Pagina
    const Buena = paginaAparte(async () => modulo('Registro')).Pagina
    const { rerender } = render(<Rota />)
    await screen.findByText(textos.administracion.sinCarga)
    rerender(<Buena />)
    expect(await screen.findByText('Registro')).toBeTruthy()
  })

  it('un fallo al precargar se calla: se vuelve a pedir al entrar', async () => {
    const cargar = vi.fn(async () => modulo('Entrar')).mockRejectedValueOnce(new Error('sin red'))
    const { Pagina, precargar } = paginaAparte(cargar)
    await expect(precargar()).resolves.toBeUndefined()
    render(<Pagina />)
    expect(await screen.findByText('Entrar')).toBeTruthy()
  })
})
