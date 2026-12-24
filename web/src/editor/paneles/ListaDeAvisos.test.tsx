// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { anadirElemento, catalogoBase, type Abertura, type DocumentoDiseno } from '../../nucleo'
import { textos } from '../../textos'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import { agruparConflictos, conflictosDe } from '../estado/conflictos'
import AvisosDelPlano from './AvisosDelPlano'
import ListaDeAvisos from './ListaDeAvisos'

const puerta: Abertura = { id: 'p', tipo: 'puerta', pared: 0, posicion: 20, ancho: 80, alto: 210, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' }
const poner = (doc: DocumentoDiseno, tipo: string, x: number, y: number) => anadirElemento(doc, catalogoBase, tipo, { x, y }).documento

/** Dos camas en el mismo sitio, solapadas (error), y a un paso estrecho de una pared (aviso). */
function dosCamas(): DocumentoDiseno {
  const doc = poner(poner(almacen.getState().documento!, 'cama', 100, 200), 'cama', 100, 200)
  almacen.getState().cambiar(() => doc)
  return doc
}
const lista = () => screen.getByRole('region', { name: textos.avisos.titulo })
const avisos = () => within(within(lista()).getByRole('list')).getAllByRole('button')

beforeEach(() => {
  reiniciarAlmacen()
  almacen.getState().crear('dormitorio', 400, 330, 250)
  almacen.getState().abrirAvisos(true)
})

describe('ListaDeAvisos', () => {
  it('es una lista ordenada, con el solape antes que el paso estrecho, y el nombre de cada botón es la gravedad y el mensaje, sin el número', () => {
    const doc = dosCamas()
    render(<ListaDeAvisos />)
    expect(within(lista()).getByRole('list').tagName).toBe('OL')
    expect(avisos()).toHaveLength(agruparConflictos(conflictosDe(doc)).length)
    expect(avisos()[0]!).toHaveAccessibleName(`Error: ${conflictosDe(doc).find((c) => c.gravedad === 'error')!.mensaje}`)
    expect(avisos().at(-1)!).toHaveAccessibleName(/^Aviso: Paso estrecho/)
    expect(avisos()[0]!).toHaveTextContent(/^1/)
    expect(avisos().at(-1)!.textContent).toContain('Paso estrecho')
  })

  it('un armario encima de una cómoda es una sola entrada con todos sus mensajes, y el chip cuenta lo mismo', () => {
    const doc = poner(poner(almacen.getState().documento!, 'armario', 200, 165), 'comoda', 200, 165)
    almacen.getState().cambiar(() => doc)
    render(<><AvisosDelPlano /><ListaDeAvisos /></>)
    const deLaPareja = conflictosDe(doc).filter((c) => c.ids.length === 2 && doc.elementos.every((e) => c.ids.includes(e.id)))
    expect(deLaPareja.length).toBeGreaterThan(1)
    const entrada = avisos().filter((b) => b.textContent!.includes('se solapan'))
    expect(entrada).toHaveLength(1)
    for (const c of deLaPareja) expect(entrada[0]!).toHaveTextContent(c.mensaje)
    expect(screen.getByRole('button', { name: /^\d+ avisos?$/ })).toHaveTextContent(textos.barra.avisos(avisos().length))
  })

  it('elegir el aviso de una puerta va al paso 1 y la selecciona; la lista sigue abierta', async () => {
    const doc = poner({ ...almacen.getState().documento!, aberturas: [puerta] }, 'armario', 60, 40)
    const c = conflictosDe(doc).find((x) => x.ids[0] === 'p')!
    almacen.getState().cambiar(() => doc)
    almacen.getState().irAPaso(2)
    render(<ListaDeAvisos />)
    await userEvent.click(within(lista()).getByRole('button', { name: new RegExp(c.mensaje) }))
    expect(almacen.getState().paso).toBe(1)
    expect(almacen.getState().seleccion).toEqual({ tipo: 'abertura', id: 'p' })
    expect(almacen.getState().avisosAbiertos).toBe(true)
  })

  it('una columna que tapa una puerta: elegir su aviso va al paso 1 y selecciona la columna', async () => {
    const columna = { id: 'c', tipo: 'columna', centro: { x: 60, y: 15 }, ancho: 30, fondo: 30, rotacion: 0 } as const
    almacen.getState().cambiar((d) => ({ ...d, aberturas: [puerta], estructura: [columna] }))
    almacen.getState().irAPaso(2)
    render(<ListaDeAvisos />)
    await userEvent.click(within(lista()).getByRole('button', { name: 'Error: La columna tapa la puerta' }))
    expect(almacen.getState().paso).toBe(1)
    expect(almacen.getState().seleccion).toEqual({ tipo: 'estructura', id: 'c' })
  })

  it('elegir el aviso de un mueble va al paso 2 y lo selecciona', async () => {
    const doc = dosCamas()
    render(<ListaDeAvisos />)
    await userEvent.click(avisos()[0]!)
    expect(almacen.getState().paso).toBe(2)
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: doc.elementos[0]!.id })
  })

  it('«Cerrar avisos» y Escape la cierran y devuelven el foco al chip sin soltar la selección', async () => {
    const doc = dosCamas()
    almacen.getState().irAPaso(2)
    almacen.getState().seleccionar({ tipo: 'elemento', id: doc.elementos[0]!.id })
    const enVentana = vi.fn()
    window.addEventListener('keydown', enVentana)
    render(<><AvisosDelPlano /><ListaDeAvisos /></>)
    const chip = screen.getByRole('button', { name: /^\d+ avisos?$/ })
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar avisos' }))
    expect(almacen.getState().avisosAbiertos).toBe(false)
    expect(chip).toHaveFocus()
    act(() => almacen.getState().abrirAvisos(true))
    act(() => avisos()[0]!.focus())
    await userEvent.keyboard('{Escape}')
    expect(almacen.getState().avisosAbiertos).toBe(false)
    expect(chip).toHaveFocus()
    expect(enVentana).not.toHaveBeenCalled()
    window.removeEventListener('keydown', enVentana)
  })

  it('sin conflictos sigue abierta, dice que todo cabe y se puede cerrar', () => {
    dosCamas()
    render(<ListaDeAvisos />)
    act(() => almacen.getState().deshacer())
    expect(within(lista()).getByText('Todo cabe y se abre')).toBeInTheDocument()
    expect(within(lista()).queryByRole('list')).toBeNull()
    expect(screen.getByRole('button', { name: 'Cerrar avisos' })).toBeInTheDocument()
  })
})
