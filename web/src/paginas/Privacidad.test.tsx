// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import Privacidad from './Privacidad'

describe('Privacidad', () => {
  it('explica a dónde va una sugerencia, que Decorazon no la guarda y cuánto la guarda el buzón', () => {
    render(<Privacidad />, { wrapper: MemoryRouter })

    expect(screen.getByRole('heading', { level: 2, name: 'Sugerencias' })).toBeInTheDocument()
    expect(screen.getByText(/buzón de sugerencias/)).toHaveTextContent('Decorazon no la guarda')
    expect(screen.getByText(/buzón de sugerencias/)).toHaveTextContent('12 meses, o antes si nos pides que la borremos')
  })
})

describe('Privacidad: el servidor MCP', () => {
  // Lo negativo, que es lo que se puede afirmar: el registro de acceso de nginx sí guarda IP, ruta y estado de cada petición.
  it('dice que recibe el token y los diseños, y que no guarda ni apunta en su registro ni uno ni otros', () => {
    render(<Privacidad />, { wrapper: MemoryRouter })

    const texto = screen.getByText(/servidor MCP/)
    expect(texto).toHaveTextContent('no guarda ni el token ni tus diseños, y en su registro no apunta ni uno ni otros')
    expect(texto).not.toHaveTextContent('apunta solo')
  })
})

describe('Privacidad: lo que se mide', () => {
  it('dice que la medida de uso es anónima, sin cuenta ni diseño', () => {
    render(<Privacidad />, { wrapper: MemoryRouter })

    expect(screen.getByRole('heading', { level: 2, name: 'Qué medimos' })).toBeInTheDocument()
    expect(screen.getByText(/Medimos de forma anónima/)).toHaveTextContent('sin tu cuenta, sin tu diseño y sin nada que te identifique')
    // No va bajo «Sin cuenta»: se mide igual con cuenta.
    expect(screen.getByText(/vive solo en tu navegador/)).not.toHaveTextContent('Medimos')
  })
})
