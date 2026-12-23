// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { textos } from '../../textos'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import PistasDelPlano from './PistasDelPlano'

const t = textos.lienzo.pistas
const boton = () => screen.getByRole('button', { name: t.titulo })

beforeEach(() => {
  reiniciarAlmacen()
  almacen.getState().crear('dormitorio', 400, 330, 250)
})

describe('PistasDelPlano', () => {
  it('empiezan cerradas; el botón las abre y las cierra, y lo dice', async () => {
    render(<PistasDelPlano />)
    expect(boton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('complementary', { name: t.titulo })).toBeNull()
    await userEvent.click(boton())
    expect(boton()).toHaveAttribute('aria-expanded', 'true')
    expect(boton()).toHaveAttribute('aria-controls', screen.getByRole('complementary', { name: t.titulo }).id)
    await userEvent.click(boton())
    expect(screen.queryByText(t.paso1[0]!)).toBeNull()
  })

  it('en el paso 1 explica las esquinas y el +; en el 2, los muebles, también si cambia con ellas abiertas', async () => {
    render(<PistasDelPlano />)
    await userEvent.click(boton())
    expect(screen.getByText(t.paso1[0]!)).toBeInTheDocument()
    expect(screen.getByText(t.paso1[1]!)).toBeInTheDocument()
    act(() => almacen.getState().irAPaso(2))
    expect(screen.queryByText(t.paso1[0]!)).toBeNull()
    expect(screen.getByText(t.paso2[0]!)).toBeInTheDocument()
  })

  it('con el dedo explica el pellizco en vez de la rueda', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' }))
    try {
      render(<PistasDelPlano />)
      await userEvent.click(boton())
      expect(screen.getByText(t.pellizco)).toBeInTheDocument()
      expect(screen.queryByText(t.rueda)).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('Escape con el foco en un diálogo o un campo es suyo: no las cierra', async () => {
    render(<><PistasDelPlano /><input aria-label="campo" /></>)
    await userEvent.click(boton())
    await userEvent.type(screen.getByRole('textbox', { name: 'campo' }), '{Escape}')
    expect(screen.getByRole('complementary')).toBeInTheDocument()
  })

  it('Escape las cierra sin llegar al editor, que soltaría el mueble elegido; cerradas, sí llega', async () => {
    const alEditor = vi.fn()
    window.addEventListener('keydown', alEditor)
    try {
      render(<PistasDelPlano />)
      await userEvent.click(boton())
      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('complementary')).toBeNull()
      expect(boton()).toHaveFocus()
      // Pulsar en la tarjeta deja el foco en el documento.
      await userEvent.click(boton())
      await userEvent.click(screen.getByText(t.paso1[0]!))
      expect(document.body).toHaveFocus()
      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('complementary')).toBeNull()
      expect(alEditor).not.toHaveBeenCalled()
      await userEvent.keyboard('{Escape}')
      expect(alEditor).toHaveBeenCalledOnce()
    } finally {
      window.removeEventListener('keydown', alEditor)
    }
  })
})
