// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { evento } from '../../analitica'
import { textos } from '../../textos'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import { reiniciarCatalogoLocal } from './catalogoLocal'
import PanelCatalogo from './PanelCatalogo'
import { ESPERA_BUSQUEDA_MS } from './usarBusquedaSinResultados'

vi.mock('../../analitica', () => ({ evento: vi.fn() }))

const escribir = (texto: string) => fireEvent.change(screen.getByRole('searchbox', { name: textos.catalogo.buscar }), { target: { value: texto } })
const esperar = (ms = ESPERA_BUSQUEDA_MS) => act(() => { vi.advanceTimersByTime(ms) })
const sinResultados = () => vi.mocked(evento).mock.calls.filter(([nombre]) => nombre === 'catalogo-sin-resultados')

beforeEach(() => {
  vi.useFakeTimers()
  reiniciarAlmacen()
  localStorage.clear()
  reiniciarCatalogoLocal()
  almacen.getState().crear('dormitorio', 400, 330, 250)
  vi.mocked(evento).mockClear()
  render(<PanelCatalogo />)
})
afterEach(() => vi.useRealTimers())

describe('PanelCatalogo: favoritos (para decidir si van a la cuenta)', () => {
  it('se cuenta al marcar, con sesión o sin ella y sin decir cuál; al desmarcar, no', () => {
    const estrella = screen.getAllByRole('button', { name: /favorito/i }).find((b) => b.closest('li') !== null)!
    fireEvent.click(estrella)
    fireEvent.click(estrella)
    expect(vi.mocked(evento).mock.calls.filter(([nombre]) => nombre === 'favorito-marcado')).toEqual([['favorito-marcado', { sesion: false }]])
  })
})

describe('PanelCatalogo: búsquedas sin resultado (lo que falta en el catálogo)', () => {
  it('una búsqueda que no encuentra nada se cuenta al dejar de escribir, sin tildes ni mayúsculas', () => {
    escribir('Tumbón')
    escribir('Tumbóna')
    esperar(ESPERA_BUSQUEDA_MS - 1)
    expect(sinResultados()).toEqual([])
    esperar(1)
    expect(sinResultados()).toEqual([['catalogo-sin-resultados', { texto: 'tumbona' }]])
  })

  it('lo que sí encuentra algo no se cuenta', () => {
    escribir('cama')
    esperar()
    expect(sinResultados()).toEqual([])
  })

  it('se mira en todo el catálogo, no solo en el grupo del chip pulsado', () => {
    // «fregadero» no es del dormitorio, pero existe: no falta nada.
    escribir('fregadero')
    esperar()
    expect(sinResultados()).toEqual([])
  })

  it('menos de 3 letras no se cuenta, y la misma búsqueda solo una vez', () => {
    escribir('zq')
    esperar()
    escribir('piano')
    esperar()
    escribir('')
    escribir('piano')
    esperar()
    expect(sinResultados()).toEqual([['catalogo-sin-resultados', { texto: 'piano' }]])
  })

  it('el texto va recortado a 30 caracteres', () => {
    escribir('un mueble con un nombre larguisimo que no existe')
    esperar()
    expect(sinResultados()[0]![1]).toEqual({ texto: 'un mueble con un nombre largui' })
  })

  it('nada que parezca un dato personal: ni con @ ni con 4 cifras seguidas', () => {
    escribir('ana@correo.es')
    esperar()
    escribir('llamar 612345678')
    esperar()
    expect(sinResultados()).toEqual([])
  })
})

describe('PanelCatalogo: cuántos muebles encuentra la búsqueda (lector de pantalla)', () => {
  const region = () => document.querySelector('.panel-catalogo [aria-live="polite"]')!
  const tarjetas = () => document.querySelectorAll('.panel-catalogo li').length

  it('la región está siempre, vacía, y al dejar de escribir dice el número final una sola vez', () => {
    const nodo = region()
    expect(nodo).toHaveTextContent('')
    escribir('ca')
    esperar(300)
    escribir('cama')
    esperar(300)
    expect(nodo).toHaveTextContent('')
    esperar(300)
    expect(tarjetas()).toBeGreaterThan(1)
    expect(nodo).toHaveTextContent(textos.catalogo.encontrados(tarjetas(), 'cama'))
    expect(region()).toBe(nodo)
  })

  it('dos búsquedas seguidas con el mismo número se anuncian las dos', () => {
    escribir('cama')
    esperar(600)
    const [n, primero] = [tarjetas(), region().textContent]
    escribir('silla')
    esperar(600)
    expect(tarjetas()).toBe(n)
    expect(region().textContent).not.toBe(primero)
  })

  it('uno en singular; ninguno también se dice, y sin otro status que lo repita', () => {
    expect(textos.catalogo.encontrados(1, 'cuna')).toBe('1 mueble para «cuna»')
    escribir('piano')
    esperar(600)
    expect(region()).toHaveTextContent('Ningún mueble para «piano»')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('borrar la búsqueda vacía el anuncio', () => {
    escribir('cama')
    esperar(600)
    escribir('')
    esperar(600)
    expect(region()).toHaveTextContent('')
  })
})
