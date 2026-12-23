// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ControlesDeVista from './ControlesDeVista'
import { SitioDeControles } from './sitioDeControles'

describe('ControlesDeVista', () => {
  it('sin barra alrededor, los controles salen en su sitio', () => {
    render(<main><ControlesDeVista><button>Medir</button></ControlesDeVista></main>)
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('button', { name: 'Medir' }))
  })

  it('con la barra, van dentro de ella; hasta que existe, no salen', () => {
    const hueco = document.createElement('div')
    document.body.append(hueco)
    const vista = (sitio: HTMLElement | null) => (
      <SitioDeControles value={sitio}><main><ControlesDeVista><button>Medir</button></ControlesDeVista></main></SitioDeControles>
    )
    const { rerender } = render(vista(null))
    expect(screen.queryByRole('button', { name: 'Medir' })).toBeNull()
    rerender(vista(hueco))
    expect(hueco).toContainElement(screen.getByRole('button', { name: 'Medir' }))
    expect(screen.getByRole('main')).toBeEmptyDOMElement()
    hueco.remove()
  })
})
