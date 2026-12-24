// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import { SitioDeControles } from '../comunes/sitioDeControles'
import { evento } from '../../analitica'
import { reiniciarPista } from './pistaDelSuelo'
import Vista3D from './Vista3D'

vi.mock('../../analitica', () => ({ evento: vi.fn() }))

const fallo = vi.hoisted(() => ({ lanzar: false }))

vi.mock('@react-three/fiber', async (original) => {
  const real = await original<typeof import('@react-three/fiber')>()
  return {
    ...real,
    Canvas: ({ onPointerMissed }: { onPointerMissed?: () => void }) => {
      if (fallo.lanzar) throw new Error('Error creating WebGL context')
      return <canvas onClick={() => onPointerMissed?.()} />
    },
  }
})

vi.mock('@react-three/drei', () => ({ Edges: () => null, Environment: () => null, Lightformer: () => null, OrbitControls: () => null }))

const SIN_WEBGL = 'Tu navegador no puede mostrar la vista 3D. El plano 2D sigue funcionando.'

beforeEach(() => {
  reiniciarAlmacen()
  almacen.getState().crear('salon', 400, 330, 250)
  almacen.getState().cambiarVista('3d')
  fallo.lanzar = false
  reiniciarPista()
  vi.mocked(evento).mockClear()
})

afterEach(() => vi.restoreAllMocks())

/** El lienzo se monta dos fotogramas después del aviso de «Preparando» (ver Lienzo3D). */
async function lienzo(container: HTMLElement): Promise<HTMLCanvasElement> {
  await waitFor(() => expect(container.querySelector('canvas')).not.toBeNull())
  return container.querySelector('canvas')!
}

/** Contexto WebGL de prueba: solo lo que usa la comprobación previa. */
function conWebgl() {
  const loseContext = vi.fn()
  const contexto = { getExtension: (n: string) => (n === 'WEBGL_lose_context' ? { loseContext } : null) }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(contexto as unknown as RenderingContext)
  return loseContext
}

describe('Vista3D', () => {
  it('sin contexto WebGL avisa y "Volver al 2D" vuelve al plano', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    render(<Vista3D />)
    expect(screen.getByText(SIN_WEBGL)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Volver al 2D' }))
    expect(almacen.getState().vista).toBe('2d')
  })

  it('si el lienzo falla al montarse, el mismo aviso', async () => {
    conWebgl()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fallo.lanzar = true
    render(<Vista3D />)
    expect(await screen.findByText(SIN_WEBGL)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver al 2D' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ocultar paredes' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Encuadrar' })).toBeNull()
  })

  it('sus controles van en la barra del editor; sin WebGL no deja nada en ella, ni el separador', async () => {
    const hueco = document.createElement('div')
    document.body.append(hueco)
    conWebgl()
    const vista = <SitioDeControles value={hueco}><Vista3D /></SitioDeControles>
    const { unmount } = render(vista)
    expect(within(hueco).getByRole('group', { name: 'Controles de la vista 3D' })).toContainElement(screen.getByRole('button', { name: 'Desde dentro' }))
    unmount()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    render(vista)
    expect(screen.getByText(SIN_WEBGL)).toBeInTheDocument()
    expect(hueco).toBeEmptyDOMElement()
    hueco.remove()
  })

  it('el clic en el vacío del lienzo anula la selección de un mueble', async () => {
    conWebgl()
    almacen.getState().seleccionar({ tipo: 'elemento', id: 'x' })
    const { container } = render(<Vista3D />)
    fireEvent.click(await lienzo(container))
    expect(almacen.getState().seleccion).toBeNull()
  })

  it('el clic en el vacío no anula la selección del paso 1 (vértice, pared, abertura, estructura)', async () => {
    conWebgl()
    almacen.getState().cambiar((d) => ({
      ...d,
      aberturas: [{ id: 'a', tipo: 'ventana', pared: 0, posicion: 50, ancho: 100, alto: 120, alturaSuelo: 90, abreHaciaDentro: false }],
      estructura: [{ id: 'c', tipo: 'columna', centro: { x: 200, y: 165 }, ancho: 30, fondo: 30, rotacion: 0 }],
    }))
    const { container } = render(<Vista3D />)
    const canvas = await lienzo(container)
    for (const seleccion of [
      { tipo: 'vertice', indice: 1 }, { tipo: 'pared', indice: 2 }, { tipo: 'abertura', id: 'a' }, { tipo: 'estructura', id: 'c' },
    ] as const) {
      act(() => almacen.getState().seleccionar(seleccion))
      fireEvent.click(canvas)
      expect(almacen.getState().seleccion).toEqual(seleccion)
    }
  })

  it('"Ocultar paredes" está activado por defecto y se alterna; "Encuadrar" existe', async () => {
    conWebgl()
    render(<Vista3D />)
    const ocultar = screen.getByRole('button', { name: 'Ocultar paredes' })
    expect(ocultar).toHaveAttribute('aria-pressed', 'true')
    expect(ocultar).toHaveAttribute('title', 'Ocultar paredes delante')
    await userEvent.click(ocultar)
    expect(ocultar).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Encuadrar' })).toBeInTheDocument()
  })

  it('"Desde dentro" alterna sin perder el foco y, mientras está dentro, "Otro sitio" ocupa el lugar de "Ocultar paredes"', async () => {
    conWebgl()
    render(<Vista3D />)
    const dentro = screen.getByRole('button', { name: 'Desde dentro' })
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar paredes' }))
    expect(screen.queryByRole('button', { name: 'Otro sitio' })).toBeNull()
    expect(dentro).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(dentro)
    expect(dentro).toHaveAttribute('aria-pressed', 'true')
    expect(dentro).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Ocultar paredes' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Otro sitio' })).toBeEnabled()
    await userEvent.click(dentro)
    expect(dentro).toHaveAttribute('aria-pressed', 'false')
    // El ajuste de las paredes se conserva para la vuelta.
    expect(screen.getByRole('button', { name: 'Ocultar paredes' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('la pista sale la primera vez, se va al cambiar de sitio y no vuelve; se cuenta entrar y solo el primer cambio', async () => {
    conWebgl()
    render(<Vista3D />)
    const dentro = screen.getByRole('button', { name: 'Desde dentro' })
    await userEvent.click(dentro)
    expect(screen.getByText('Toca el suelo o pulsa «Otro sitio» para moverte')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Otro sitio' }))
    expect(screen.queryByText('Toca el suelo o pulsa «Otro sitio» para moverte')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Otro sitio' }))
    expect(vi.mocked(evento).mock.calls.filter(([n]) => n === 'vista-por-dentro')).toEqual([['vista-por-dentro', { sitio: 'entrada' }], ['vista-por-dentro', { sitio: 'boton' }]])
    await userEvent.click(dentro)
    await userEvent.click(dentro)
    expect(screen.queryByText('Toca el suelo o pulsa «Otro sitio» para moverte')).toBeNull()
  })

  it('en un cuarto con un solo sitio, "Otro sitio" va desactivado', async () => {
    conWebgl()
    almacen.getState().crear('bano', 120, 120, 250)
    almacen.getState().cambiarVista('3d')
    render(<Vista3D />)
    await userEvent.click(screen.getByRole('button', { name: 'Desde dentro' }))
    expect(screen.getByRole('button', { name: 'Otro sitio' })).toBeDisabled()
  })

  it('con WebGL monta el lienzo y libera el contexto de la comprobación', async () => {
    const loseContext = conWebgl()
    const { container } = render(<Vista3D />)
    await lienzo(container)
    expect(screen.queryByText(SIN_WEBGL)).toBeNull()
    expect(loseContext).toHaveBeenCalledTimes(1)
  })
})
