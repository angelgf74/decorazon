// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { anadirElemento, catalogoBase, detectarConflictos } from '../../nucleo'
import { almacen, reiniciarAlmacen, useEditor } from '../estado/almacen'
import AccionesDeMueble from './AccionesDeMueble'

function Montaje({ en3d = false, compacta = false }) {
  const e = useEditor((x) => x.documento?.elementos[0])
  return e ? <AccionesDeMueble e={e} en3d={en3d} compacta={compacta} /> : null
}
const poner = (tipo: string) =>
  almacen.getState().cambiar((d) => anadirElemento(d, catalogoBase, tipo, { x: 200, y: 165 }).documento)
const elemento = () => almacen.getState().documento!.elementos[0]!
const boton = (name: string) => screen.getByRole('button', { name })
const nombres = () => screen.getAllByRole('button').map((b) => b.textContent)

beforeEach(() => {
  reiniciarAlmacen()
  almacen.getState().crear('dormitorio', 400, 330, 250)
  almacen.getState().irAPaso(2)
})

describe('AccionesDeMueble', () => {
  it('«Girar 90°» gira en un solo paso de deshacer', async () => {
    poner('armario')
    const antes = elemento().rotacion
    render(<Montaje />)
    await userEvent.click(boton('Girar 90°'))
    expect(elemento().rotacion).toBe((antes + 90) % 360)
    almacen.getState().deshacer()
    expect(elemento().rotacion).toBe(antes)
  })

  it('bloqueado no gira, y «Desbloquear» lo libera', async () => {
    poner('armario')
    render(<Montaje />)
    await userEvent.click(boton('Bloquear'))
    expect(boton('Girar 90°')).toBeDisabled()
    expect(boton('Desbloquear')).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(boton('Desbloquear'))
    expect(elemento().bloqueado).toBeUndefined()
    expect(boton('Girar 90°')).toBeEnabled()
  })

  it('«Voltear» solo donde hay izquierda y derecha', () => {
    poner('sofa')
    const { unmount } = render(<Montaje />)
    expect(nombres()).toEqual(['Girar 90°', 'Voltear', 'Duplicar', 'Bloquear', 'Borrar'])
    unmount()
    almacen.getState().cambiar((d) => ({ ...d, elementos: [] }))
    poner('armario')
    render(<Montaje />)
    expect(nombres()).toEqual(['Girar 90°', 'Duplicar', 'Bloquear', 'Borrar'])
  })

  it('duplicar deja la copia seleccionada, libre y sin chocar con el original', async () => {
    poner('armario')
    const original = almacen.getState().documento!.elementos[0]!
    almacen.getState().cambiar((d) => ({ ...d, elementos: [{ ...original, bloqueado: true, nombre: 'De Ana' }] }))
    render(<Montaje />)
    await userEvent.click(boton('Duplicar'))
    const { documento, seleccion } = almacen.getState()
    const copia = documento!.elementos[1]!
    expect(seleccion).toEqual({ tipo: 'elemento', id: copia.id })
    expect(copia).toMatchObject({ nombre: 'De Ana', rotacion: original.rotacion })
    expect(copia.bloqueado).toBeUndefined()
    expect(detectarConflictos(documento!, catalogoBase).filter((c) => c.tipo === 'solape' || c.tipo === 'apertura')).toEqual([])
  })

  it('en 3D solo se bloquea y se borra', () => {
    poner('sofa')
    render(<Montaje en3d />)
    expect(nombres()).toEqual(['Bloquear', 'Borrar'])
  })

  it('compacta: mismos nombres accesibles y el atajo en el title', () => {
    poner('armario')
    render(<Montaje compacta />)
    expect(screen.getByRole('group', { name: 'Acciones del mueble' })).toBeInTheDocument()
    expect(boton('Girar 90°')).toHaveAttribute('title', 'Girar 90° (R)')
    expect(boton('Duplicar')).toHaveAttribute('title', 'Duplicar (Ctrl+D)')
    expect(boton('Borrar')).toHaveAttribute('title', 'Borrar (Supr)')
  })
})
