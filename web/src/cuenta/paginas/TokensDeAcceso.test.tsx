// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { respuesta } from '../../pruebas/respuesta'
import { CLAVE_SESION, conectarSesionConApi, reiniciarSesion } from '../sesion'
import { TokensDeAcceso } from './TokensDeAcceso'

const fetchSimulado = vi.fn<(peticion: Request) => Promise<Response>>()
const MANANA = new Date(Date.now() + 86_400_000).toISOString()
const CONTRASENA = 'la contraseña de ahora'
const VALOR = `dcz_${'a'.repeat(43)}`
const ID = '11111111-1111-1111-1111-111111111111'
const OTRO = '22222222-2222-2222-2222-222222222222'

// Una caducidad lejana: con una cercana, el test cambiaría de resultado el día que pasara («Caducó el …»).
const conCaducidad = { id: ID, nombre: 'Mi agente', fechaDeCreacion: '2026-11-01T10:00:00Z', fechaDeCaducidad: '2099-01-15T10:00:00Z', fechaDeUltimoUso: '2026-11-20T10:00:00Z' }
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
    expect(within(primero).getByText('Caduca el 15/1/2099')).toBeInTheDocument()
    expect(within(primero).getByText('Último uso el 20/11/2026')).toBeInTheDocument()
    expect(within(segundo).getByText('Script')).toBeInTheDocument()
    expect(within(segundo).getByText('No caduca')).toBeInTheDocument()
    expect(within(segundo).getByText('Sin usar')).toBeInTheDocument()
    expect(fetchSimulado.mock.calls[0][0].method).toBe('GET')
    expect(new URL(fetchSimulado.mock.calls[0][0].url).pathname).toBe('/cuentas/tokens')
  })

  it('un token caducado dice «Caducó el …»', async () => {
    listado({ ...conCaducidad, fechaDeCaducidad: '2026-11-01T10:00:00Z' })
    render(<TokensDeAcceso />)
    expect(await screen.findByText('Caducó el 1/11/2026')).toBeInTheDocument()
    expect(screen.queryByText(/Caduca el/)).toBeNull()
  })

  it('si falla la carga lo dice con «Reintentar», y al reintentar enseña la lista y lleva el foco al título', async () => {
    fetchSimulado.mockResolvedValueOnce(respuesta(500))
    listado(conCaducidad)
    render(<TokensDeAcceso />)
    expect(await screen.findByRole('alert')).toHaveTextContent('El servicio no está disponible; inténtalo más tarde')
    // No es «no tienes tokens»: no se sabe.
    expect(screen.queryByText('Aún no has generado ningún token.')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    const lista = await screen.findByRole('list', { name: 'Tus tokens' })
    expect(within(lista).getByText('Mi agente')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
    // El botón que tenía el foco ya no está: el foco va al título, no se pierde en la página.
    expect(screen.getByRole('heading', { name: 'Tokens de acceso' })).toHaveFocus()
    expect(fetchSimulado).toHaveBeenCalledTimes(2)
  })

  it('si la lista no se cargó, al crear un token la vuelve a pedir en vez de enseñar solo el nuevo', async () => {
    fetchSimulado.mockResolvedValueOnce(respuesta(500))
    fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
    listado({ ...sinCaducidad, nombre: 'Portátil', id: ID }, { ...sinCaducidad, nombre: 'El de antes' })
    render(<TokensDeAcceso />)
    await screen.findByRole('button', { name: 'Reintentar' })
    await generar()
    await screen.findByDisplayValue(VALOR)
    const lista = await screen.findByRole('list', { name: 'Tus tokens' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2)
    expect(within(lista).getByText('El de antes')).toBeInTheDocument()
    expect(fetchSimulado.mock.calls[2][0].method).toBe('GET')
    expect(new URL(fetchSimulado.mock.calls[2][0].url).pathname).toBe('/cuentas/tokens')
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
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

  it('un nombre de solo espacios no envía', async () => {
    listado()
    render(<TokensDeAcceso />)
    await screen.findByText('Aún no has generado ningún token.')
    await generar('   ')
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe un nombre para el token')
    expect(fetchSimulado).toHaveBeenCalledTimes(1)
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
    // La fila con el botón que abrió el diálogo ya no existe: el foco va al título de la sección.
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Tokens de acceso' })).toHaveFocus()
  })

  it('un 404 al revocar es que el token ya no existe: quita la fila sin error', async () => {
    listado(conCaducidad, sinCaducidad)
    fetchSimulado.mockResolvedValueOnce(respuesta(404, { mensaje: 'Ese token no existe.' }))
    render(<TokensDeAcceso />)
    await screen.findByRole('list', { name: 'Tus tokens' })
    await userEvent.click(screen.getByRole('button', { name: 'Revocar el token Mi agente' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revocar' }))
    await vi.waitFor(() => expect(screen.queryByText('Mi agente')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Script')).toBeInTheDocument()
  })

  it('otro error al revocar lo enseña y conserva la fila', async () => {
    listado(conCaducidad)
    fetchSimulado.mockResolvedValueOnce(respuesta(429, { mensaje: 'Demasiados intentos; espera un poco' }))
    render(<TokensDeAcceso />)
    await screen.findByRole('list', { name: 'Tus tokens' })
    await userEvent.click(screen.getByRole('button', { name: 'Revocar el token Mi agente' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revocar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Demasiados intentos; espera un poco')
    expect(screen.getByText('Mi agente')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('revocar mientras se genera otro token no se queda colgado', async () => {
    listado(conCaducidad)
    let responderAlPost: (r: Response) => void = () => {}
    fetchSimulado.mockImplementationOnce(() => new Promise<Response>((resolver) => { responderAlPost = resolver }))
    fetchSimulado.mockResolvedValueOnce(respuesta(204))
    render(<TokensDeAcceso />)
    await screen.findByRole('list', { name: 'Tus tokens' })
    await generar()
    expect(screen.getByRole('button', { name: 'Enviando…' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Revocar el token Mi agente' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revocar' }))
    await vi.waitFor(() => expect(screen.queryByText('Mi agente')).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fetchSimulado.mock.calls[2][0].method).toBe('DELETE')

    // Y la generación termina como siempre.
    responderAlPost(respuesta(201, { id: OTRO, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
    await screen.findByDisplayValue(VALOR)
    expect(within(screen.getByRole('list', { name: 'Tus tokens' })).getByText('Portátil')).toBeInTheDocument()
  })

  describe('«Cómo conectar un agente»', () => {
    const MCP = 'https://mcp.ejemplo.test'
    const comandoCon = (token: string) => `claude mcp add --transport http decorazon ${MCP}/mcp --header "Authorization: Bearer ${token}"`

    afterEach(() => vi.unstubAllEnvs())

    it('con la dirección del MCP enseña el comando de Claude Code con el hueco <token>, sin botón de copiar', async () => {
      vi.stubEnv('VITE_MCP_URL', MCP)
      listado()
      render(<TokensDeAcceso />)
      await screen.findByText('Aún no has generado ningún token.')
      expect(screen.getByRole('heading', { name: 'Cómo conectar un agente' })).toBeInTheDocument()
      expect(screen.getByText(comandoCon('<token>'))).toBeInTheDocument()
      // Copiado tal cual, el hueco daría de alta un servidor que no autentica: no se ofrece copiarlo.
      expect(screen.queryByRole('button', { name: 'Copiar el comando' })).toBeNull()
      expect(screen.getByText(/^Nombre: decorazon/)).toHaveTextContent(`URL: ${MCP}/mcp.`)
      expect(screen.getByText(/trátalo como una contraseña/)).toBeInTheDocument()
      expect(screen.getByText(/genera uno nuevo y vuelve a configurar el agente/)).toBeInTheDocument()
    })

    // Los pasos con los nombres de la interfaz de Claude, probados el 2 dic 2026: el diálogo marca «Detectado» en «Iniciar
    // sesión ahora» (el servidor da 401 sin token) y hay que elegir «Sin inicio de sesión»; el encabezado se elige de una
    // lista y su valor lleva «Bearer». En Team y Enterprise, la cabecera la comparten todos los miembros.
    it('para Claude Desktop y claude.ai da los pasos del conector, qué hacer si no conecta y que en un plan de equipo no se use', async () => {
      vi.stubEnv('VITE_MCP_URL', MCP)
      listado()
      render(<TokensDeAcceso />)
      await screen.findByText('Aún no has generado ningún token.')
      expect(screen.getByText(/Claude Desktop o claude\.ai/)).toHaveTextContent('«Plugins» y elige «Añadir» → «Añadir conector personalizado»')
      const pasos = screen.getByText(/^Nombre: decorazon/).closest('ol')
      expect(pasos).not.toBeNull()
      expect(within(pasos!).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
        `Nombre: decorazon. URL: ${MCP}/mcp.`,
        'Autenticación: «Sin inicio de sesión». Aunque «Iniciar sesión ahora» diga «Detectado», Decorazon no lo usa.',
        'Encabezados de solicitud: elige «authorization» y escribe «Bearer», un espacio y tu token.',
        'Pulsa «Añadir» y después «Conectar».',
      ])
      expect(screen.getByText(/No se pudo conectar/)).toHaveTextContent('quita el conector y vuelve a añadirlo')
      // La alternativa x-api-key solo está en mcp/README.md: el desplegable de Claude ofrece authorization.
      expect(screen.queryByText(/x-api-key/)).toBeNull()
      expect(screen.getByText(/Team y Enterprise/)).toHaveTextContent('todos los miembros que lo usan entran con ella')
      expect(screen.getByText(/trátalo como una contraseña/)).toHaveTextContent('queda en el historial de la terminal y en la configuración de Claude Code')
    })

    it('una dirección acabada en / no duplica la barra', async () => {
      vi.stubEnv('VITE_MCP_URL', `${MCP}/`)
      listado()
      render(<TokensDeAcceso />)
      await screen.findByText('Aún no has generado ningún token.')
      expect(screen.getByText(comandoCon('<token>'))).toBeInTheDocument()
    })

    it('recién creado un token, el comando lo lleva puesto y «Copiar el comando» lo copia entero', async () => {
      vi.stubEnv('VITE_MCP_URL', MCP)
      listado()
      fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
      render(<TokensDeAcceso />)
      await screen.findByText('Aún no has generado ningún token.')
      await generar()
      expect(await screen.findByText(comandoCon(VALOR))).toBeInTheDocument()
      const escribir = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: escribir } })
      await userEvent.click(screen.getByRole('button', { name: 'Copiar el comando' }))
      expect(escribir).toHaveBeenCalledWith(comandoCon(VALOR))
      expect(await screen.findByText('Comando copiado')).toBeInTheDocument()
      expect(screen.queryByText('Token copiado')).toBeNull()

      // Al ocultar el valor, el comando tampoco lo enseña.
      await userEvent.click(screen.getByRole('button', { name: 'Ya lo he copiado' }))
      expect(screen.getByText(comandoCon('<token>'))).toBeInTheDocument()
      expect(screen.queryByText(comandoCon(VALOR))).toBeNull()
      expect(screen.queryByRole('button', { name: 'Copiar el comando' })).toBeNull()
      expect(screen.queryByText('Comando copiado')).toBeNull()
    })

    it('si el portapapeles falla, el comando queda seleccionado para copiarlo a mano', async () => {
      vi.stubEnv('VITE_MCP_URL', MCP)
      listado()
      fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
      render(<TokensDeAcceso />)
      await screen.findByText('Aún no has generado ningún token.')
      await generar()
      await screen.findByText(comandoCon(VALOR))
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denegado')) } })
      await userEvent.click(screen.getByRole('button', { name: 'Copiar el comando' }))
      expect(window.getSelection()?.toString()).toBe(comandoCon(VALOR))
      expect(screen.queryByText('Comando copiado')).toBeNull()
    })

    it('sin la dirección del MCP no se enseña', async () => {
      vi.stubEnv('VITE_MCP_URL', '')
      listado()
      fetchSimulado.mockResolvedValueOnce(respuesta(201, { id: ID, nombre: 'Portátil', token: VALOR, fechaDeCaducidad: null }))
      render(<TokensDeAcceso />)
      await screen.findByText('Aún no has generado ningún token.')
      expect(screen.queryByRole('heading', { name: 'Cómo conectar un agente' })).toBeNull()
      await generar()
      await screen.findByDisplayValue(VALOR)
      expect(screen.queryByText(/claude mcp add/)).toBeNull()
      expect(screen.queryByRole('button', { name: 'Copiar el comando' })).toBeNull()
    })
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
