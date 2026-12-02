import { describe, expect, it, vi } from 'vitest'
import { crearCliente, ErrorDeHerramienta, exigir } from './api'

const TOKEN = `dcz_${'A'.repeat(43)}`

function clienteQueResponde(responder: () => Response | Promise<Response>) {
  const peticiones: Request[] = []
  const fetchPropio = vi.fn<typeof fetch>(async (entrada, init) => {
    peticiones.push(new Request(entrada, init))
    return responder()
  })
  return { api: crearCliente('https://api.prueba', TOKEN, fetchPropio), peticiones }
}

// Una API que no contesta nunca y, como `fetch`, se rinde cuando se aborta la señal de la petición.
function apiColgada() {
  return vi.fn<typeof fetch>((entrada, init) => {
    const { signal } = new Request(entrada, init)
    return new Promise((_resolver, rechazar) => signal.addEventListener('abort', () => rechazar(signal.reason), { once: true }))
  })
}

async function errorDe(promesa: Promise<unknown>): Promise<ErrorDeHerramienta> {
  const error = await promesa.then(() => undefined, (e: unknown) => e)
  expect(error).toBeInstanceOf(ErrorDeHerramienta)
  return error as ErrorDeHerramienta
}

describe('crearCliente', () => {
  it('llama a la API con su dirección y el token como Bearer', async () => {
    const { api, peticiones } = clienteQueResponde(() => Response.json({ nombre: 'Ana', correo: 'ana@ejemplo.com', esAdministrador: false }))

    await api.GET('/cuentas/yo')

    expect(peticiones[0].url).toBe('https://api.prueba/cuentas/yo')
    expect(peticiones[0].headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })

  it('sin red lanza un ErrorDeHerramienta que lo dice', async () => {
    const fetchPropio = vi.fn<typeof fetch>(async () => { throw new TypeError('fetch failed') })
    const api = crearCliente('https://api.prueba', TOKEN, fetchPropio)

    const error = await errorDe(api.GET('/cuentas/yo'))

    expect(error.message).toBe('No se ha podido conectar con la API de Decorazon.')
  })

  it('si la API no responde dentro del tope, lanza un ErrorDeHerramienta que lo dice', async () => {
    const api = crearCliente('https://api.prueba', TOKEN, apiColgada(), 20)

    const error = await errorDe(api.GET('/cuentas/yo'))

    expect(error.message).toBe('Decorazon no ha respondido a tiempo; inténtalo de nuevo en un momento.')
  })

  it('respeta la señal que ya traiga la petición', async () => {
    // Con el tope por defecto (10 s): si la señal propia no contara, el test se pasaría de tiempo.
    const api = crearCliente('https://api.prueba', TOKEN, apiColgada())
    const controlador = new AbortController()

    const promesa = api.GET('/cuentas/yo', { signal: controlador.signal })
    controlador.abort()

    await expect(promesa).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('exigir', () => {
  it('devuelve los datos de una respuesta correcta', async () => {
    const { api } = clienteQueResponde(() => Response.json({ nombre: 'Ana', correo: 'ana@ejemplo.com', esAdministrador: false }))

    expect(exigir(await api.GET('/cuentas/yo'))).toEqual({ nombre: 'Ana', correo: 'ana@ejemplo.com', esAdministrador: false })
  })

  it('usa el mensaje de la API cuando lo trae', async () => {
    const { api } = clienteQueResponde(() => Response.json({ mensaje: 'Este token no sirve para cambiar la contraseña.' }, { status: 403 }))
    const respuesta = await api.GET('/cuentas/yo')

    expect(() => exigir(respuesta)).toThrow(new ErrorDeHerramienta('Este token no sirve para cambiar la contraseña.'))
  })

  it.each([
    [401, 'El token no es válido o ha caducado: genera otro en Mi cuenta.'],
    [404, 'No existe ese diseño.'],
    [429, 'Demasiadas peticiones a Decorazon: espera un poco y vuelve a intentarlo.'],
    [500, 'La API de Decorazon no está disponible; inténtalo más tarde.'],
    [503, 'La API de Decorazon no está disponible; inténtalo más tarde.'],
    [418, 'La API de Decorazon ha respondido con un error inesperado (418).'],
  ])('sin mensaje, un %i lanza «%s»', async (estado, texto) => {
    const { api } = clienteQueResponde(() => new Response(null, { status: estado }))
    const respuesta = await api.GET('/cuentas/yo')

    expect(() => exigir(respuesta)).toThrow(new ErrorDeHerramienta(texto))
  })
})
