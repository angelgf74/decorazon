// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { anadirElemento, catalogoBase, type DocumentoDiseno } from '../../nucleo'
import { textos } from '../../textos'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import { conflictosDe } from '../estado/conflictos'
import AvisosDelPlano from './AvisosDelPlano'

function poner(doc: DocumentoDiseno, tipo: string, x: number, y: number): DocumentoDiseno {
  return anadirElemento(doc, catalogoBase, tipo, { x, y }).documento
}

/** Dos camas en el mismo sitio: un solape (error) y un paso estrecho (aviso). */
function dosCamas(): DocumentoDiseno {
  let doc = almacen.getState().documento!
  doc = poner(doc, 'cama', 100, 200)
  doc = poner(doc, 'cama', 100, 200)
  almacen.getState().cambiar(() => doc)
  return doc
}

const chip = () => screen.getByRole('button', { name: /avisos?$/ })

beforeEach(() => {
  reiniciarAlmacen()
  almacen.getState().crear('dormitorio', 400, 330, 250)
})

describe('AvisosDelPlano', () => {
  it('sin conflictos es un estado verde, no un botón', () => {
    render(<AvisosDelPlano />)
    expect(screen.getByText('Todo cabe y se abre')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('con conflictos el chip dice cuántos y abre y cierra la lista; avisa solo al abrir', async () => {
    const doc = dosCamas()
    const alAbrir = vi.fn()
    render(<AvisosDelPlano alAbrir={alAbrir} />)
    expect(chip()).toHaveTextContent(textos.barra.avisos(conflictosDe(doc).length))
    expect(chip()).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(chip())
    expect(chip()).toHaveAttribute('aria-expanded', 'true')
    expect(almacen.getState().avisosAbiertos).toBe(true)
    await userEvent.click(chip())
    expect(almacen.getState().avisosAbiertos).toBe(false)
    expect(alAbrir).toHaveBeenCalledTimes(1)
  })

  it('Escape con el foco en el chip cierra la lista y no llega a la ventana (soltaría la selección)', async () => {
    dosCamas()
    const enVentana = vi.fn()
    window.addEventListener('keydown', enVentana)
    render(<AvisosDelPlano />)
    await userEvent.click(chip())
    await userEvent.keyboard('{Escape}')
    expect(almacen.getState().avisosAbiertos).toBe(false)
    expect(enVentana).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    expect(enVentana).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', enVentana)
  })
})

describe('AvisosDelPlano: anuncio al lector de pantalla', () => {
  const anuncio = () => document.querySelector('.solo-lectores[aria-live="polite"]')

  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('hay una región aria-live oculta, sin role="status", que empieza vacía y no anuncia lo que ya había al abrir', () => {
    dosCamas()
    render(<AvisosDelPlano />)
    expect(anuncio()).not.toBeNull()
    expect(anuncio()).not.toHaveAttribute('role')
    expect(screen.queryByRole('status')).toBeNull()
    act(() => { vi.advanceTimersByTime(1000) })
    expect(anuncio()).toHaveTextContent('')
  })

  it('la región es el mismo nodo con el chip verde y con el chip de avisos (no se recrea al cambiar de estado)', () => {
    render(<AvisosDelPlano />)
    const nodo = anuncio()
    act(() => { dosCamas() })
    expect(anuncio()).toBe(nodo)
    act(() => almacen.getState().deshacer())
    expect(anuncio()).toBe(nodo)
  })

  it('anuncia cuántos avisos hay pasados 600 ms, y no antes; al volver a cero, que todo cabe', () => {
    render(<AvisosDelPlano />)
    act(() => { dosCamas() })
    const n = conflictosDe(almacen.getState().documento!).length
    act(() => { vi.advanceTimersByTime(500) })
    expect(anuncio()).toHaveTextContent('')
    act(() => { vi.advanceTimersByTime(100) })
    expect(anuncio()).toHaveTextContent(textos.barra.avisos(n))
    act(() => almacen.getState().deshacer())
    act(() => { vi.advanceTimersByTime(600) })
    expect(anuncio()).toHaveTextContent(textos.avisos.todoBien)
  })

  it('el mismo número de avisos no se vuelve a anunciar; un arrastre con cambios seguidos solo anuncia el final', () => {
    render(<AvisosDelPlano />)
    act(() => { dosCamas() })
    act(() => { vi.advanceTimersByTime(600) })
    const texto = anuncio()!.textContent
    // Mover una cama 1 cm deja los mismos conflictos: el anuncio no cambia (ni se vacía y repinta).
    act(() => almacen.getState().cambiar((d) => ({ ...d, elementos: d.elementos.map((e, i) => (i === 0 ? { ...e, posicion: { x: e.posicion.x + 1, y: e.posicion.y } } : e)) })))
    act(() => { vi.advanceTimersByTime(600) })
    expect(anuncio()!.textContent).toBe(texto)
    // Varios cambios dentro de los 600 ms: un solo anuncio, el último (el temporizador del primero se cancela).
    act(() => almacen.getState().deshacer())
    act(() => { vi.advanceTimersByTime(300) })
    act(() => almacen.getState().rehacer())
    act(() => { vi.advanceTimersByTime(300) })
    expect(anuncio()!.textContent).toBe(texto)
    act(() => { vi.advanceTimersByTime(300) })
    expect(anuncio()!.textContent).toBe(texto)
  })
})
