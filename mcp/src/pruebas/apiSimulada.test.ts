import { describe, expect, it } from 'vitest'
import { documentoNuevo } from '../../../web/src/nucleo/index'
import { apiSimulada, CUENTA_SIMULADA, disenoSimulado } from './apiSimulada'

// La simulada tiene que rechazar lo mismo que la API real, con el mismo código y en el mismo orden: si fuera más
// permisiva, un test de las herramientas pasaría aquí y fallaría en producción. Las reglas salen de DisenosEndpoints,
// GestionDeDisenos, PeticionDeDiseno, NombreDeDiseno, TipoDeEstancia, ContenidoDeDiseno y PeticionesNoValidas.

const API = 'https://api.prueba'
const doc = () => documentoNuevo('salon', 400, 300, 250)

const PETICION_NO_VALIDA = 'La petición no es válida.'
const NOMBRE_NO_VALIDO = 'Ponle un nombre al diseño, de 100 caracteres como mucho.'
const TIPO_NO_VALIDO = 'El tipo de estancia debe ser dormitorio, salon, cocina, despacho o bano.'
const SIN_CONTENIDO = 'Falta el contenido del diseño.'
const DEMASIADO = 'El diseño ocupa demasiado: el máximo es 1 MB.'
const NO_ES_JSON = 'El contenido del diseño no es un JSON válido.'
const NO_ES_OBJETO = 'El contenido del diseño debe ser un objeto JSON.'
const FORMATO = 'Este formato de diseño no se admite. Recarga la página e inténtalo de nuevo.'
const FALTAN_PARTES = 'Al contenido del diseño le faltan partes: estancia, aberturas, estructura o elementos.'
const NUMERO = 'El diseño tiene un número que no se admite: sin exponente y de 32 caracteres como mucho.'

/** El cuerpo de un diseño como texto: así se pueden mandar números y escapes que JSON.stringify no escribiría. */
const cuerpo = (cambios: Record<string, unknown> = {}) => JSON.stringify({ nombre: 'Salón', tipoEstancia: 'salon', contenido: doc(), ...cambios })

const JSON_UTF8 = { 'Content-Type': 'application/json; charset=utf-8' }

function preparar() {
  const diseno = disenoSimulado({ version: 3 })
  const sim = apiSimulada([diseno])
  const put = (texto: string, ifMatch: string | null = '"3"', id = diseno.id, cabeceras: Record<string, string> = JSON_UTF8) =>
    sim.fetch(`${API}/disenos/${id}`, { method: 'PUT', body: texto, headers: { ...cabeceras, ...(ifMatch !== null && { 'If-Match': ifMatch }) } })
  const post = (texto: string) => sim.fetch(`${API}/disenos`, { method: 'POST', body: texto, headers: JSON_UTF8 })
  return { sim, id: diseno.id, put, post }
}

async function rechazo(respuesta: Promise<Response>): Promise<[number, string | null]> {
  const r = await respuesta
  const texto = await r.text()
  return [r.status, texto === '' ? null : (JSON.parse(texto) as { mensaje: string }).mensaje]
}

describe('API simulada: PUT /disenos/{id}', () => {
  it('guarda, sube la versión, recorta el nombre y responde con el ETag nuevo', async () => {
    const { sim, id, put } = preparar()

    const r = await put(cuerpo({ nombre: '  Salón grande  ' }))

    expect(r.status).toBe(200)
    expect(r.headers.get('ETag')).toBe('"4"')
    expect(sim.disenos.get(id)).toMatchObject({ nombre: 'Salón grande', version: 4 })
  })

  it('If-Match sin comillas también vale', async () => {
    const { put } = preparar()

    expect((await put(cuerpo(), '3')).status).toBe(200)
  })

  it('un id que no es un GUID no llega al endpoint: 404 sin cuerpo, antes que el 428 y que el cuerpo', async () => {
    const { put } = preparar()

    expect(await rechazo(put('no es json', null, 'abc'))).toEqual([404, null])
  })

  it('un cuerpo que no dice ser JSON es 415 sin cuerpo, antes que el 428', async () => {
    const { put, id } = preparar()

    expect(await rechazo(put(cuerpo(), null, id, { 'Content-Type': 'text/plain' }))).toEqual([415, null])
    expect(await rechazo(put(cuerpo(), null, id, {}))).toEqual([415, null])
  })

  it('un cuerpo que no se puede leer es 400 antes que el 428', async () => {
    const { put } = preparar()

    expect(await rechazo(put('{"nombre":', null))).toEqual([400, PETICION_NO_VALIDA])
  })

  it.each([
    ['un cuerpo que no es un objeto', JSON.stringify([1, 2])],
    ['un nombre que no es texto', cuerpo({ nombre: 5 })],
    ['un tipo de estancia que no es texto', cuerpo({ tipoEstancia: true })],
    ['un id que no es un GUID', cuerpo({ id: 'abc' })],
    ['un texto con un sustituto suelto fuera del contenido', cuerpo({ nombre: '\ud800' })],
  ])('%s no se puede leer: 400 «La petición no es válida.»', async (_caso, texto) => {
    const { put } = preparar()

    expect(await rechazo(put(texto))).toEqual([400, PETICION_NO_VALIDA])
  })

  it.each([['sin If-Match', null], ['con If-Match: *', '*']])('%s, 428', async (_caso, ifMatch) => {
    const { put } = preparar()

    expect((await put(cuerpo(), ifMatch)).status).toBe(428)
  })

  it('un diseño que no existe es 404 antes que un nombre que no vale', async () => {
    const { put } = preparar()

    expect(await rechazo(put(cuerpo({ nombre: '' }), '"3"', crypto.randomUUID()))).toEqual([404, 'Ese diseño no existe.'])
  })

  it('un contenido que no vale es 400 antes que una versión vieja (412)', async () => {
    const { put } = preparar()

    expect(await rechazo(put(cuerpo({ contenido: { ...doc(), formato: 2 } }), '"1"'))).toEqual([400, FORMATO])
  })

  it('una versión vieja es 412 con la versión actual en el cuerpo y en el ETag', async () => {
    const { put } = preparar()

    const r = await put(cuerpo(), '"2"')

    expect(r.status).toBe(412)
    expect(r.headers.get('ETag')).toBe('"3"')
    expect(await r.json()).toEqual({ mensaje: 'El diseño ha cambiado en otro sitio.', version: 3 })
  })

  it('un If-Match que no es una versión nunca coincide: 412, no 400', async () => {
    const { put } = preparar()

    expect((await put(cuerpo(), 'W/"3"')).status).toBe(412)
  })
})

describe('API simulada: lo que rechaza del nombre y del tipo de estancia', () => {
  it.each([
    ['sin nombre', { nombre: undefined }],
    ['vacío', { nombre: '' }],
    ['solo espacios', { nombre: '   ' }],
    ['de 101 caracteres', { nombre: 'a'.repeat(101) }],
    ['con un carácter de control', { nombre: 'Salón\u0007' }],
    ['con un salto de línea en medio', { nombre: 'Salón\ngrande' }],
    ['con el carácter nulo', { nombre: 'Salón\u0000' }],
  ])('un nombre %s es 400', async (_caso, cambios) => {
    const { put } = preparar()

    expect(await rechazo(put(cuerpo(cambios)))).toEqual([400, NOMBRE_NO_VALIDO])
  })

  it('un nombre de 100 caracteres sí vale', async () => {
    const { put } = preparar()

    expect((await put(cuerpo({ nombre: 'a'.repeat(100) }))).status).toBe(200)
  })

  it('el nombre se comprueba antes que el tipo, y el tipo antes que el contenido', async () => {
    const { put } = preparar()

    expect(await rechazo(put(cuerpo({ nombre: '', tipoEstancia: 'garaje', contenido: null })))).toEqual([400, NOMBRE_NO_VALIDO])
    expect(await rechazo(put(cuerpo({ tipoEstancia: 'garaje', contenido: null })))).toEqual([400, TIPO_NO_VALIDO])
  })

  it.each([['sin tipo', undefined], ['con mayúscula', 'Salon'], ['con tilde', 'salón'], ['desconocido', 'garaje']])(
    'un tipo de estancia %s es 400', async (_caso, tipoEstancia) => {
      const { put } = preparar()

      expect(await rechazo(put(cuerpo({ tipoEstancia })))).toEqual([400, TIPO_NO_VALIDO])
    },
  )
})

describe('API simulada: lo que rechaza del contenido, en el orden de ContenidoDeDiseno.Validar', () => {
  /** Un documento válido con un valor añadido en su texto, tal cual. */
  const conValor = (valor: string) => cuerpo().replace('"elementos":[]', `"elementos":[],"extra":${valor}`)

  it.each([['ausente', undefined], ['null', null]])('un contenido %s falta', async (_caso, contenido) => {
    const { put } = preparar()

    expect(await rechazo(put(cuerpo({ contenido })))).toEqual([400, SIN_CONTENIDO])
  })

  it('más de 1 MB es «demasiado», antes que un número que no se admite', async () => {
    const { put } = preparar()
    const enorme = { ...doc(), relleno: 'x'.repeat(1_048_576), numero: 1e21 }

    expect(await rechazo(put(cuerpo({ contenido: enorme })))).toEqual([400, DEMASIADO])
  })

  it.each([
    ['con exponente, como escribe JSON.stringify un número grande', String(1e21)],
    ['con exponente en mayúscula', '1E5'],
    ['con exponente negativo', '1.5e-7'],
    ['de 33 caracteres', `0.${'1'.repeat(31)}`],
  ])('un número %s no se admite', async (_caso, numero) => {
    const { put } = preparar()

    expect(await rechazo(put(conValor(numero)))).toEqual([400, NUMERO])
  })

  it('un número de 32 caracteres sí', async () => {
    const { put } = preparar()

    expect((await put(conValor(`0.${'1'.repeat(30)}`))).status).toBe(200)
  })

  it.each([
    ['un texto con el carácter nulo', '"a\\u0000b"'],
    ['un texto con un sustituto suelto', '"\\ud800"'],
    ['una clave con el carácter nulo', '{"a\\u0000":1}'],
  ])('%s no es JSON válido para jsonb', async (_caso, valor) => {
    const { put } = preparar()

    expect(await rechazo(put(conValor(valor)))).toEqual([400, NO_ES_JSON])
  })

  it('los valores se recorren en orden: gana el primer problema que aparece', async () => {
    const { put } = preparar()

    expect(await rechazo(put(conValor('["\\u0000", 1e5]')))).toEqual([400, NO_ES_JSON])
    expect(await rechazo(put(conValor('[1e5, "\\u0000"]')))).toEqual([400, NUMERO])
  })

  it.each([['una lista', '[]'], ['un texto', '"documento"'], ['un número', '5']])('un contenido que es %s no es un objeto', async (_caso, valor) => {
    const { put } = preparar()

    expect(await rechazo(put(cuerpo().replace(/"contenido":.*\}$/, `"contenido":${valor}}`)))).toEqual([400, NO_ES_OBJETO])
  })

  it('un número con exponente se detecta antes de ver que no es un objeto', async () => {
    const { put } = preparar()

    expect(await rechazo(put(cuerpo().replace(/"contenido":.*\}$/, '"contenido":[1e5]}')))).toEqual([400, NUMERO])
  })

  it.each([
    ['sin formato', (t: string) => t.replace('"formato":1,', '')],
    ['con formato 2', (t: string) => t.replace('"formato":1', '"formato":2')],
    ['con formato en texto', (t: string) => t.replace('"formato":1', '"formato":"1"')],
    ['con formato 1.0', (t: string) => t.replace('"formato":1', '"formato":1.0')],
  ])('un contenido %s no se admite', async (_caso, cambiar) => {
    const { put } = preparar()

    expect(await rechazo(put(cambiar(cuerpo())))).toEqual([400, FORMATO])
  })

  it.each([
    ['sin estancia', { estancia: undefined }],
    ['con la estancia en una lista', { estancia: [] }],
    ['con las aberturas en un objeto', { aberturas: {} }],
    ['sin estructura', { estructura: undefined }],
    ['con los elementos a null', { elementos: null }],
  ])('un contenido %s tiene las partes mal', async (_caso, cambios) => {
    const { put } = preparar()

    expect(await rechazo(put(cuerpo({ contenido: { ...doc(), ...cambios } })))).toEqual([400, FALTAN_PARTES])
  })
})

describe('API simulada: una API que no contesta', () => {
  it('como el fetch de verdad, rechaza con el motivo de la señal de quien llama aunque la respuesta no llegue nunca', async () => {
    const { sim, id } = preparar()
    sim.forzar('GET', '/disenos/{id}', () => new Promise<Response>(() => {}))
    const tope = AbortSignal.timeout(20)

    // La señal compuesta, como la arma crearCliente con el tope.
    const peticion = sim.fetch(`${API}/disenos/${id}`, { signal: AbortSignal.any([new AbortController().signal, tope]) })

    await expect(peticion).rejects.toMatchObject({ name: 'TimeoutError' })
  })
})

describe('API simulada: GET /cuentas/yo', () => {
  // El límite del MCP es por cuenta: los tests necesitan tokens de una misma cuenta y de cuentas distintas.
  it('da la cuenta asociada al token y, con un token sin cuenta asociada, la de siempre', async () => {
    const { sim } = preparar()
    const berta = { nombre: 'Berta', correo: 'berta@ejemplo.com', esAdministrador: false }
    sim.cuentasPorToken.set('dcz_berta', berta)
    const yo = async (token: string) => (await sim.fetch(`${API}/cuentas/yo`, { headers: { Authorization: `Bearer ${token}` } })).json()

    expect(await yo('dcz_berta')).toEqual(berta)
    expect(await yo('dcz_otro')).toEqual(CUENTA_SIMULADA)
  })
})

describe('API simulada: POST /disenos', () => {
  it('crea con su ETag y su Location, en la versión 1', async () => {
    const { sim, post } = preparar()

    const r = await post(cuerpo({ nombre: 'Cocina', tipoEstancia: 'cocina', contenido: documentoNuevo('cocina', 300, 250, 250) }))

    expect(r.status).toBe(201)
    const creado = await r.json() as { id: string; version: number }
    expect(r.headers.get('ETag')).toBe('"1"')
    expect(r.headers.get('Location')).toBe(`/disenos/${creado.id}`)
    expect(sim.disenos.get(creado.id)).toMatchObject({ nombre: 'Cocina', tipoEstancia: 'cocina', version: 1 })
  })

  it('un id que no es un GUID no se puede leer: 400 «La petición no es válida.»', async () => {
    const { post } = preparar()

    expect(await rechazo(post(cuerpo({ id: 'mi-diseno' })))).toEqual([400, PETICION_NO_VALIDA])
  })

  it('el id vacío (todo ceros) es 400, antes que el nombre', async () => {
    const { post } = preparar()

    expect(await rechazo(post(cuerpo({ id: '00000000-0000-0000-0000-000000000000', nombre: '' }))))
      .toEqual([400, 'El identificador del diseño no es válido.'])
  })

  it('repetir el alta con el mismo id devuelve el que ya hay (200), aunque ya tenga cien', async () => {
    const { sim, id, post } = preparar()
    for (let i = 0; i < 99; i++) {
      const d = disenoSimulado()
      sim.disenos.set(d.id, d)
    }

    const r = await post(cuerpo({ id, nombre: 'Otro nombre' }))

    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ id, nombre: 'Salón', version: 3 })
  })

  it('con cien diseños, 409', async () => {
    const { sim, post } = preparar()
    for (let i = 0; i < 99; i++) {
      const d = disenoSimulado()
      sim.disenos.set(d.id, d)
    }

    expect(await rechazo(post(cuerpo()))).toEqual([409, 'Ya tienes 100 diseños, el máximo. Borra alguno para guardar otro.'])
  })

  it('valida nombre, tipo y contenido como el PUT', async () => {
    const { post } = preparar()

    expect(await rechazo(post(cuerpo({ nombre: 'a\tb' })))).toEqual([400, NOMBRE_NO_VALIDO])
    expect(await rechazo(post(cuerpo({ contenido: { ...doc(), formato: 2 } })))).toEqual([400, FORMATO])
  })
})

describe('API simulada: POST /disenos/{id}/duplicar', () => {
  const duplicar = (sim: ReturnType<typeof apiSimulada>, id: string) => sim.fetch(`${API}/disenos/${id}/duplicar`, { method: 'POST' })

  it('crea otro diseño con el mismo contenido, " (copia)" en el nombre y la versión 1, sin enlace', async () => {
    const { sim, id } = preparar()
    sim.disenos.get(id)!.enlace = 'abc'

    const r = await duplicar(sim, id)

    expect(r.status).toBe(201)
    const copia = (await r.json()) as { id: string; nombre: string; version: number; enlace: string | null; contenido: unknown }
    expect(copia).toMatchObject({ nombre: 'Salón (copia)', version: 1, enlace: null })
    expect(copia.id).not.toBe(id)
    expect(copia.contenido).toEqual(sim.disenos.get(id)!.contenido)
    expect(r.headers.get('ETag')).toBe('"1"')
    expect(sim.disenos.size).toBe(2)
  })

  it('un id que no es un GUID es 404 sin cuerpo, y uno que no existe, 404 con mensaje', async () => {
    const { sim } = preparar()

    expect(await rechazo(duplicar(sim, 'abc'))).toEqual([404, null])
    expect(await rechazo(duplicar(sim, crypto.randomUUID()))).toEqual([404, 'Ese diseño no existe.'])
  })

  it('con cien diseños, 409', async () => {
    const { sim, id } = preparar()
    for (let i = 0; i < 99; i++) {
      const d = disenoSimulado()
      sim.disenos.set(d.id, d)
    }

    expect(await rechazo(duplicar(sim, id))).toEqual([409, 'Ya tienes 100 diseños, el máximo. Borra alguno para guardar otro.'])
  })
})

describe('API simulada: versión anterior', () => {
  const copia = () => ({ nombre: 'Antes', tipoEstancia: 'salon', contenido: documentoNuevo('salon', 300, 300, 250), version: 2, fecha: '2026-01-01T10:00:00.000Z' })
  const ruta = (id: string, resto = '') => `${API}/disenos/${id}/version-anterior${resto}`
  const recuperar = (sim: ReturnType<typeof apiSimulada>, id: string, ifMatch: string | null = '"3"') =>
    sim.fetch(ruta(id, '/recuperar'), { method: 'POST', headers: ifMatch === null ? {} : { 'If-Match': ifMatch } })

  it('GET da la copia: nombre, tipo, fecha, versión y contenido', async () => {
    const { sim, id } = preparar()
    sim.anteriores.set(id, copia())

    const r = await sim.fetch(ruta(id))

    expect(r.status).toBe(200)
    expect(await r.json()).toEqual(copia())
  })

  it('GET sin copia es 404 «Ese diseño no existe.», como la API', async () => {
    const { sim, id } = preparar()

    expect(await rechazo(sim.fetch(ruta(id)))).toEqual([404, 'Ese diseño no existe.'])
    expect(await rechazo(sim.fetch(ruta('abc')))).toEqual([404, null])
  })

  it('recuperar intercambia la copia y lo actual, sube la versión y responde con el ETag nuevo', async () => {
    const { sim, id } = preparar()
    const anterior = copia()
    sim.anteriores.set(id, anterior)
    const actual = structuredClone(sim.disenos.get(id)!.contenido)

    const r = await recuperar(sim, id)

    expect(r.status).toBe(200)
    expect(r.headers.get('ETag')).toBe('"4"')
    expect(await r.json()).toMatchObject({ id, nombre: 'Antes', version: 4, contenido: anterior.contenido })
    expect(sim.anteriores.get(id)).toMatchObject({ nombre: 'Salón', contenido: actual })
  })

  it('sin If-Match, 428; con otra versión, 412 con la actual; sin copia o sin diseño, 404', async () => {
    const { sim, id } = preparar()
    sim.anteriores.set(id, copia())

    expect(await rechazo(recuperar(sim, id, null))).toEqual([428, 'Falta la cabecera If-Match con la versión del diseño que tienes abierto.'])
    const r = await recuperar(sim, id, '"2"')
    expect(r.status).toBe(412)
    expect(await r.json()).toEqual({ mensaje: 'El diseño ha cambiado en otro sitio.', version: 3 })
    sim.anteriores.delete(id)
    expect(await rechazo(recuperar(sim, id))).toEqual([404, 'Ese diseño no existe.'])
    expect(await rechazo(recuperar(sim, crypto.randomUUID()))).toEqual([404, 'Ese diseño no existe.'])
    expect(await rechazo(recuperar(sim, 'abc'))).toEqual([404, null])
  })
})

describe('API simulada: enlace para compartir', () => {
  const enlace = (sim: ReturnType<typeof apiSimulada>, id: string, metodo: 'PUT' | 'DELETE') => sim.fetch(`${API}/disenos/${id}/enlace`, { method: metodo })

  it('PUT da un enlace y repetirlo da el mismo', async () => {
    const { sim, id } = preparar()

    const primero = (await (await enlace(sim, id, 'PUT')).json()) as { enlace: string }
    const segundo = (await (await enlace(sim, id, 'PUT')).json()) as { enlace: string }

    expect(primero.enlace).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(segundo).toEqual(primero)
    expect(sim.disenos.get(id)!.enlace).toBe(primero.enlace)
  })

  it('DELETE lo retira (204), también si no se compartía', async () => {
    const { sim, id } = preparar()
    await enlace(sim, id, 'PUT')

    expect((await enlace(sim, id, 'DELETE')).status).toBe(204)
    expect(sim.disenos.get(id)!.enlace).toBeNull()
    expect((await enlace(sim, id, 'DELETE')).status).toBe(204)
  })

  it('un diseño que no existe es 404 con mensaje, y un id que no es GUID, 404 sin cuerpo', async () => {
    const { sim } = preparar()

    for (const metodo of ['PUT', 'DELETE'] as const) {
      expect(await rechazo(enlace(sim, crypto.randomUUID(), metodo))).toEqual([404, 'Ese diseño no existe.'])
      expect(await rechazo(enlace(sim, 'abc', metodo))).toEqual([404, null])
    }
  })
})

describe('API simulada: POST /sugerencias', () => {
  const enviar = (sim: ReturnType<typeof apiSimulada>, cuerpo: unknown) =>
    sim.fetch(`${API}/sugerencias`, { method: 'POST', body: JSON.stringify(cuerpo), headers: JSON_UTF8 })

  it('204 y la guarda, con el texto recortado', async () => {
    const { sim } = preparar()

    const r = await enviar(sim, { texto: '  Más muebles  ', tipo: 'funcionalidad' })

    expect(r.status).toBe(204)
    expect(sim.sugerencias).toEqual([{ texto: 'Más muebles', tipo: 'funcionalidad' }])
  })

  it('el texto vacío o de más de 2000 es 400, antes que el tipo', async () => {
    const { sim } = preparar()
    const texto = 'Escribe tu sugerencia con texto normal, de 2000 caracteres como mucho.'

    expect(await rechazo(enviar(sim, { texto: '   ', tipo: 'nada' }))).toEqual([400, texto])
    expect(await rechazo(enviar(sim, { texto: 'a'.repeat(2001), tipo: 'mejora' }))).toEqual([400, texto])
    expect((await enviar(sim, { texto: 'a'.repeat(2000), tipo: 'mejora' })).status).toBe(204)
  })

  it('un tipo que no es un nombre del contrato es 400', async () => {
    const { sim } = preparar()

    for (const tipo of ['Mejora', '0', 'otro', undefined]) {
      expect(await rechazo(enviar(sim, { texto: 'Hola', tipo }))).toEqual([400, 'Elige de qué va tu sugerencia.'])
    }
    expect(sim.sugerencias).toEqual([])
  })
})
