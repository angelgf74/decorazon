// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { respuesta } from '../../pruebas/respuesta'
import { CLAVE_SESION, conectarSesionConApi, reiniciarSesion } from '../sesion'
import TokensDeAcceso from './TokensDeAcceso'

const fetchSimulado = vi.fn<(peticion: Request) => Promise<Response>>()
const MANANA = new Date(Date.now() + 86_400_000).toISOString()
const CONTRASENA = 'la contraseña de ahora'
const VALOR = `dcz_${'a'.repeat(43)}`
const ID = '11111111-1111-1111-1111-111111111111'
const OTRO = '22222222-2222-2222-2222-222222222222'

const conCaducidad = { id: ID, nombre: 'Mi agente', fechaDeCreacion: '2026-11-01T10:00:00Z', fechaDeCaducidad: '2027-01-15T10:00:00Z', fechaDeUltimoUso: '2026-11-20T10:00:00Z' }
const sinCaducidad = { id: OTRO, nombre: 'Script', fechaDeCreacion: '2026-11-02T10:00:00Z', fechaDeCaducidad: null, fechaDeUltimoUso: null }

function listado(...tokens: unknown[]) {
  fetchSimulado.mockResolvedValueOnce(respuesta(200, tokens))
}

async function generar(nombre = 'Portátil') {
  await userEvent.type(screen.getByLabelText('Nombre del token'), nombre)
  await userEvent.type(screen.getByLabelText('Tu contraseña actual'), CONTRASENA)
  await userEvent.click(screen.getByRole('button', { name: 'Generar token' }))
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  localStorage.setItem(CLAVE_SESION, JSON.stringify({ token: 'jwt', caducidad: MANANA }))
  fetchSimulado.mockReset()
  vi.stubGlobal('fetch', fetchSimulado)
  reiniciarSesion()
  conectarSesionConApi()
})
afterEach(() => vi.unstubAllGlobals())

describe('TokensDeAcceso', () => {
  it('lista los tokens con su caducidad y su último uso', async () => {
    listado(conCaducidad, sinCaducidad)
    render(<TokensDeAcceso />)
    const lista = await screen.findByRole('list', { name: 'Tus tokens' })
    const [primero, segundo] = within(lista).getAllByRole('listitem')
    expect(within(primero).getByText('Mi agente')).toBeInTheDocument()
    expect(within(primero).getByText('Caduca el 15/1/2027')).toBeInTheDocument()
    expect(within(primero).getByText('Último uso el 20/11/2026')).toBeInTheDocument()
    expect(within(segundo).getByText('Script')).toBeInTheDocument()
    expect(within(segundo).getByText('No caduca')).toBeInTheDocument()
    expect(within(segundo).getByText('Sin usar')).toBeInTheDocument()
    expect(fetchSimulado.mock.calls[0][0].method).toBe('GET')
    expect(new URL(fetchSimulado.mock.calls[0][0].url).pathname).toBe('/cuentas/tokens')
  })

  it('sin tokens lo dice', async () => {
    listado()
    render(<TokensDeAcceso />)
    expect(await screen.findByText('Aún no has generado ningún token.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Tus tokens' })).toBeNull()
  })

  it('generar manda nombre, 90 días por defecto y la contraseña', async () => {
    listado()
    fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: '2027-03-01T00:00:00Z' }))
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await generar()
    await screen.findByDisplayValue(VALOR)
    const p = fetchSimulado.mock.calls[1][0]
    expect(p.method).toBe('POST')
    expect(new URL(p.url).pathname).toBe('/cuentas/tokens')
    expect(await p.json()).toEqual({ nombre: 'Portátil', diasDeVigencia: 90, contrasena: CONTRASENA })
  })

  it('«Sin caducidad» manda null', async () => {
    listado()
    fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await userEvent.selectOptions(screen.getByLabelText('Caducidad'), 'Sin caducidad')
    await generar()
    await screen.findByDisplayValue(VALOR)
    expect(await fetchSimulado.mock.calls[1][0].json()).toEqual({ nombre: 'Portátil', diasDeVigencia: null, contrasena: CONTRASENA })
  })

  it('tras crear enseña el valor una vez, vacía la contraseña y no lo guarda en el navegador', async () => {
    listado()
    fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
    const consola = vi.spyOn(console, 'log').mockImplementation(() => {})
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await generar()
    const campo = await screen.findByDisplayValue(VALOR)
    expect(campo).toHaveAttribute('readonly')
    expect(screen.getByRole('status')).toHaveTextContent('Copia el token ahora: no se volverá a mostrar.')
    expect(screen.getByLabelText('Tu contraseña actual')).toHaveValue('')
    expect(screen.getByLabelText('Nombre del token')).toHaveValue('')
    expect(JSON.stringify({ ...localStorage })).not.toContain(VALOR)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(VALOR)
    expect(consola).not.toHaveBeenCalled()
    // El token creado ya está en la lista.
    expect(within(screen.getByRole('list', { name: 'Tus tokens' })).getByText('Portátil')).toBeInTheDocument()
    consola.mockRestore()
  })

  it('«Ya lo he copiado» oculta el valor', async () => {
    listado()
    fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await generar()
    await screen.findByDisplayValue(VALOR)
    await userEvent.click(screen.getByRole('button', { name: 'Ya lo he copiado' }))
    expect(screen.queryByDisplayValue(VALOR)).toBeNull()
  })

  it('«Copiar» escribe el valor exacto en el portapapeles', async () => {
    listado()
    fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await generar()
    await screen.findByDisplayValue(VALOR)
    const escribir = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: escribir } })
    await userEvent.click(screen.getByRole('button', { name: 'Copiar' }))
    expect(escribir).toHaveBeenCalledWith(VALOR)
    expect(await screen.findByText('Token copiado')).toBeInTheDocument()
  })

  it('si el portapapeles falla, el campo queda seleccionado', async () => {
    listado()
    fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await generar()
    const campo = (await screen.findByDisplayValue(VALOR)) as HTMLInputElement
    const seleccionar = vi.spyOn(campo, 'select')
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denegado')) } })
    await userEvent.click(screen.getByRole('button', { name: 'Copiar' }))
    expect(seleccionar).toHaveBeenCalled()
    expect(screen.queryByText('Token copiado')).toBeNull()
  })

  it('un 400 muestra el mensaje del servidor y no crea nada', async () => {
    listado()
    fetchSimulado.mockResolvedValueOnce(respuesta(400, { mensaje: 'La contraseña no es correcta' }))
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await generar()
    expect(await screen.findByRole('alert')).toHaveTextContent('La contraseña no es correcta')
    expect(screen.queryByRole('button', { name: 'Ya lo he copiado' })).toBeNull()
    expect(JSON.parse(localStorage.getItem(CLAVE_SESION)!).token).toBe('jwt')
  })

  it('un 409 muestra el mensaje del tope', async () => {
    listado()
    fetchSimulado.mockResolvedValueOnce(respuesta(409, { mensaje: 'Has llegado al límite de 10 tokens' }))
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await generar()
    expect(await screen.findByRole('alert')).toHaveTextContent('Has llegado al límite de 10 tokens')
  })

  it('sin nombre o sin contraseña no envía', async () => {
    listado()
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await userEvent.click(screen.getByRole('button', { name: 'Generar token' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe un nombre para el token')
    await userEvent.type(screen.getByLabelText('Nombre del token'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Generar token' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe tu contraseña para generar el token')
    expect(fetchSimulado).toHaveBeenCalledTimes(1)
  })

  it('«Revocar» pide confirmación con el nombre, llama a DELETE y lo quita', async () => {
    listado(conCaducidad, sinCaducidad)
    fetchSimulado.mockResolvedValueOnce(respuesta(204))
    render(<TokensDeAcceso />)
    await screen.findByRole('list', { name: 'Tus tokens' })
    await userEvent.click(screen.getByRole('button', { name: 'Revocar el token Mi agente' }))
    expect(screen.getByText(/El token «Mi agente» dejará de funcionar/)).toBeInTheDocument()
    expect(fetchSimulado).toHaveBeenCalledTimes(1)
    const dialogo = screen.getByRole('dialog')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Revocar' }))
    await vi.waitFor(() => expect(screen.queryByText('Mi agente')).toBeNull())
    const p = fetchSimulado.mock.calls[1][0]
    expect(p.method).toBe('DELETE')
    expect(new URL(p.url).pathname).toBe(`/cuentas/tokens/${ID}`)
    expect(screen.getByText('Script')).toBeInTheDocument()
  })

  it('cancelar la revocación no llama a la API', async () => {
    listado(conCaducidad)
    render(<TokensDeAcceso />)
    await screen.findByRole('list', { name: 'Tus tokens' })
    await userEvent.click(screen.getByRole('button', { name: 'Revocar el token Mi agente' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(fetchSimulado).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Mi agente')).toBeInTheDocument()
  })
})
