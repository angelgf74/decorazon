import { describe, expect, it, vi } from 'vitest'
import { anadirAbertura, anadirElemento, catalogoBase, documentoNuevo, elementoNuevo, moverElemento, type DocumentoDiseno } from '../../web/src/nucleo/index'
import { crearCliente, ErrorDeHerramienta } from './api'
import { abrirDiseno, demasiadoGrande, editar, type Cambio } from './diseno'
import { conCuentaDeProceso } from './proceso'
import { apiSimulada, disenoSimulado, mensaje } from './pruebas/apiSimulada'

const TOKEN = `dcz_${'A'.repeat(43)}`

function preparar(datos: Parameters<typeof disenoSimulado>[0] = {}) {
  const diseno = disenoSimulado({ nombre: 'Salón de casa', version: 7, ...datos })
  const sim = apiSimulada([diseno])
  return { sim, id: diseno.id, api: crearCliente('https://api.prueba', TOKEN, sim.fetch) }
}

async function errorDe(promesa: Promise<unknown>): Promise<ErrorDeHerramienta> {
  const error = await promesa.then(() => undefined, (e: unknown) => e)
  expect(error).toBeInstanceOf(ErrorDeHerramienta)
  return error as ErrorDeHerramienta
}

/** El cuerpo de un PUT o un POST de diseño. */
const cuerpoDe = (peticion: Request) => peticion.json() as Promise<{ nombre: string; tipoEstancia: string; contenido: DocumentoDiseno }>

const subirTecho = (doc: DocumentoDiseno): DocumentoDiseno => ({ ...doc, estancia: { ...doc.estancia, alto: 260 } })
const conSofa = (doc: DocumentoDiseno) => anadirElemento(doc, catalogoBase, 'sofa', { x: 200, y: 245 }).documento
const conPuerta = (doc: DocumentoDiseno): DocumentoDiseno => {
  const r = anadirAbertura(doc, 'puerta', 0)
  if (!r.ok) throw new Error(r.motivo)
  return r.documento
}

describe('abrirDiseno', () => {
  it('lee nombre, tipo de estancia, documento y versión', async () => {
    const { api, id } = preparar({ contenido: conSofa(documentoNuevo('salon', 400, 300, 250)) })

    const abierto = await abrirDiseno(api, id)

    expect(abierto).toMatchObject({ id, nombre: 'Salón de casa', tipoEstancia: 'salon', version: '7' })
    expect(abierto.documento.elementos).toHaveLength(1)
    expect(abierto.documento.estancia.planta).toEqual([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }])
  })

  it('un id que no es un GUID no existe, y no llama a la API', async () => {
    const { api, sim } = preparar()

    const error = await errorDe(abrirDiseno(api, '../cuentas/yo'))

    expect(error.message).toBe('No existe ese diseño.')
    expect(sim.peticiones).toHaveLength(0)
  })

  it('un diseño que no está (o es de otra cuenta) dice lo mismo que un id que no es un GUID', async () => {
    const { api } = preparar()

    const error = await errorDe(abrirDiseno(api, crypto.randomUUID()))

    expect(error.message).toBe('No existe ese diseño.')
  })

  // Detectar conflictos tarda segundos con cientos de muebles, con CPU síncrona en un proceso que atiende a todos.
  it('un diseño con más de 100 muebles no se abre, y lo dice antes de validarlo', async () => {
    const base = documentoNuevo('salon', 400, 300, 250)
    // Ni siquiera son elementos válidos: si se validara antes, diría que el formato no vale.
    const { api, id } = preparar({ contenido: { ...base, elementos: Array.from({ length: 101 }, () => ({})) } })

    const error = await errorDe(abrirDiseno(api, id))

    expect(error.message).toBe('Este diseño es demasiado grande para manejarlo desde un agente (101 muebles; el máximo es 100). Ábrelo en la web.')
  })

  it('con 100 muebles sí se abre', async () => {
    const base = documentoNuevo('salon', 400, 300, 250)
    const sofas = Array.from({ length: 100 }, (_, i) => elementoNuevo(catalogoBase.get('sofa')!, { x: 200, y: 150 }, `e${i}`))
    const { api, id } = preparar({ contenido: { ...base, elementos: sofas } })

    const abierto = await abrirDiseno(api, id)

    expect(abierto.documento.elementos).toHaveLength(100)
  })

  it('si lo guardado no valida, lo dice sin volcar el documento', async () => {
    const base = documentoNuevo('salon', 400, 300, 250)
    const { api, id } = preparar({ contenido: { ...base, estancia: { ...base.estancia, alto: -1 } } })

    const error = await errorDe(abrirDiseno(api, id))

    expect(error.message).toBe('El diseño guardado no tiene un formato válido y no se puede leer ni editar desde aquí.')
  })
})

describe('demasiadoGrande', () => {
  const lista = (n: number) => Array.from({ length: n }, () => ({}))
  const contenido = (elementos: number, estructura: number, aberturas: number, vertices: number) =>
    ({ elementos: lista(elementos), estructura: lista(estructura), aberturas: lista(aberturas), estancia: { planta: lista(vertices) } })

  it('con todo en el tope cabe', () => {
    expect(demasiadoGrande(contenido(100, 50, 50, 100))).toBeUndefined()
  })

  it('dice qué tope se pasa, uno por caso', () => {
    expect(demasiadoGrande(contenido(101, 50, 50, 100))).toBe('101 muebles; el máximo es 100')
    expect(demasiadoGrande(contenido(100, 51, 50, 100))).toBe('51 piezas de estructura; el máximo es 50')
    expect(demasiadoGrande(contenido(100, 50, 51, 100))).toBe('51 aberturas; el máximo es 50')
    expect(demasiadoGrande(contenido(100, 50, 50, 101))).toBe('101 vértices en la planta; el máximo es 100')
  })

  it('con varios pasados, dice el de muebles', () => {
    expect(demasiadoGrande(contenido(300, 80, 80, 200))).toBe('300 muebles; el máximo es 100')
  })

  // Cada conflicto copia los ids de lo que choca: con 50 conflictos, un id de 900 000 caracteres daba una respuesta de 45 MB.
  it.each(['elementos', 'estructura', 'aberturas'] as const)('un id de más de 100 caracteres en %s no cabe; de 100, sí', (lista) => {
    const con = (largo: number) => ({ ...contenido(1, 1, 1, 4), [lista]: [{}, { id: 'x'.repeat(largo) }] })

    expect(demasiadoGrande(con(100))).toBeUndefined()
    expect(demasiadoGrande(con(101))).toBe('un identificador de 101 caracteres; el máximo es 100')
    expect(demasiadoGrande(con(900_000))).toBe('un identificador de 900000 caracteres; el máximo es 100')
  })

  // Un tipo que no está en el catálogo sale también como nombre del mueble, y editarlo lo compara con todo el catálogo para buscar parecidos.
  it('un tipo de mueble de más de 100 caracteres no cabe; de 100, sí', () => {
    const con = (largo: number) => ({ ...contenido(0, 0, 0, 4), elementos: [{ id: 'e1', tipo: 'x'.repeat(largo) }] })

    expect(demasiadoGrande(con(100))).toBeUndefined()
    expect(demasiadoGrande(con(101))).toBe('un tipo de mueble de 101 caracteres; el máximo es 100')
  })

  // El armario esquinero pone una hoja cada 60 cm de frente: por encima de su máximo, sus zonas de apertura no tienen techo
  // (100 de 20 000 × 20 000 tardaban 12 s en detectar conflictos). `validarDocumento` solo pide enteros positivos.
  describe('medidas por encima del máximo del tipo', () => {
    const conMueble = (mueble: Record<string, unknown>) => ({ ...contenido(0, 0, 0, 4), elementos: [{ id: 'e1', ...mueble }] })
    const esquinero = (medidas: Record<string, unknown> = {}, medidasExtra: Record<string, unknown> = {}) =>
      conMueble({ tipo: 'armario-esquinero', medidas: { ancho: 110, fondo: 110, alto: 201, ...medidas }, medidasExtra })

    it('una medida en el máximo del tipo cabe; por encima, no', () => {
      expect(demasiadoGrande(esquinero({ ancho: 200, fondo: 200, alto: 260 }))).toBeUndefined()
      expect(demasiadoGrande(esquinero({ ancho: 201 }))).toBe('un armario esquinero de 201 cm de ancho; el máximo es 200')
      expect(demasiadoGrande(esquinero({ fondo: 20_000 }))).toBe('un armario esquinero de 20000 cm de fondo; el máximo es 200')
      expect(demasiadoGrande(conMueble({ tipo: 'cama', medidas: { ancho: 150, fondo: 200, alto: 71 } }))).toBe('una cama de 71 cm de alto; el máximo es 70')
    })

    it('una medida extra en el máximo del tipo cabe; por encima, no', () => {
      expect(demasiadoGrande(esquinero({}, { anchoAla: 70 }))).toBeUndefined()
      expect(demasiadoGrande(esquinero({}, { anchoAla: 71 }))).toBe('un armario esquinero con la medida «anchoAla» (Ancho del ala) de 71 cm; el máximo es 70')
    })

    it('no mira lo que no cuesta: por debajo del mínimo, un tipo que no está en el catálogo, una medida extra que el tipo no tiene ni lo que no es un número', () => {
      expect(demasiadoGrande(esquinero({ ancho: 1 }))).toBeUndefined()
      expect(demasiadoGrande(conMueble({ tipo: 'no-existe', medidas: { ancho: 99_999 } }))).toBeUndefined()
      expect(demasiadoGrande(esquinero({}, { otra: 99_999 }))).toBeUndefined()
      expect(demasiadoGrande(esquinero({ ancho: '99999' }))).toBeUndefined()
      expect(demasiadoGrande(conMueble({ tipo: 'armario-esquinero', medidas: 'x', medidasExtra: null }))).toBeUndefined()
    })

    // El sector que barre una puerta tiene más vértices cuanto más ancha es, y el ancho de un hueco solo lo limita su pared.
    it('una puerta o una ventana de más de 2000 cm de ancho (el máximo de la web) no cabe; de 2000, sí', () => {
      const conAbertura = (tipo: string, ancho: number) => ({ ...contenido(0, 0, 0, 4), aberturas: [{ id: 'a1', tipo, ancho }] })

      expect(demasiadoGrande(conAbertura('puerta', 2000))).toBeUndefined()
      expect(demasiadoGrande(conAbertura('puerta', 2001))).toBe('una puerta de 2001 cm de ancho; el máximo es 2000')
      expect(demasiadoGrande(conAbertura('ventana', 1_000_000))).toBe('una ventana de 1000000 cm de ancho; el máximo es 2000')
    })
  })

  it('los topes de cantidad se dicen antes que el largo de un id', () => {
    const muchos = { ...contenido(101, 0, 0, 4), aberturas: [{ id: 'x'.repeat(200) }] }

    expect(demasiadoGrande(muchos)).toBe('101 muebles; el máximo es 100')
  })

  it('un contenido que no es un objeto, o sin listas, cabe', () => {
    expect(demasiadoGrande(null)).toBeUndefined()
    expect(demasiadoGrande('texto')).toBeUndefined()
    expect(demasiadoGrande([1, 2])).toBeUndefined()
    expect(demasiadoGrande({ elementos: 'x', estancia: 5 })).toBeUndefined()
    expect(demasiadoGrande({ estancia: { planta: 'x' } })).toBeUndefined()
  })
})

// Medido con un diseño de 0,8 MB: validar el leído, 5 ms; copiarlo, 13; aplicar y validar un cambio, 20. También se cobra a la
// cuenta de la petición.
describe('tiempo de proceso', () => {
  function cuenta() {
    let ahora = 0
    const cobrado: number[] = []
    return { cobrado, reloj: () => (ahora += 10), cobrar: (ms: number) => cobrado.push(ms) }
  }

  it('abrirDiseno cobra la validación del diseño leído', async () => {
    const { api, id } = preparar()
    const c = cuenta()

    await conCuentaDeProceso(c, () => abrirDiseno(api, id))

    expect(c.cobrado).toEqual([10])
  })

  it('editar cobra la validación del leído y el trabajo de aplicar el cambio, comprobarlo y compararlo', async () => {
    const { api, id } = preparar()
    const c = cuenta()

    await conCuentaDeProceso(c, () => editar(api, id, subirTecho))

    expect(c.cobrado).toEqual([10, 10])
  })
})

describe('editar', () => {
  it('lee, aplica el cambio y guarda con el If-Match leído y con nombre, tipo de estancia y contenido', async () => {
    const { api, id, sim } = preparar()

    const guardado = await editar(api, id, subirTecho)

    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`, `PUT /disenos/${id}`])
    const put = sim.peticiones[1]
    expect(put.headers.get('If-Match')).toBe('"7"')
    expect(await cuerpoDe(put)).toEqual({ nombre: 'Salón de casa', tipoEstancia: 'salon', contenido: subirTecho(documentoNuevo('salon', 400, 300, 250)) })
    expect(guardado).toMatchObject({ id, nombre: 'Salón de casa', tipoEstancia: 'salon', version: '8', cambiado: true })
    expect(guardado.documento.estancia.alto).toBe(260)
    expect(sim.disenos.get(id)).toMatchObject({ version: 8, contenido: { estancia: { alto: 260 } } })
  })

  it('el contenido viaja como objeto y redondeado, como lo manda la web', async () => {
    const { api, id, sim } = preparar({ contenido: conSofa(documentoNuevo('salon', 400, 300, 250)) })
    const moverPoquito: Cambio = (doc) => ({ ...doc, elementos: doc.elementos.map((e) => ({ ...e, posicion: { x: 123.456789, y: 1 / 3 } })) })

    const guardado = await editar(api, id, moverPoquito)

    const { contenido } = await cuerpoDe(sim.peticiones[1])
    expect(contenido.elementos[0].posicion).toEqual({ x: 123.46, y: 0.33 })
    expect(guardado.documento.elementos[0].posicion).toEqual({ x: 123.46, y: 0.33 })
  })

  it('acepta un cambio que devuelve un ResultadoEdicion correcto', async () => {
    const { api, id, sim } = preparar()

    await editar(api, id, (doc) => anadirAbertura(doc, 'puerta', 0))

    expect(sim.disenos.get(id)).toMatchObject({ contenido: { aberturas: [{ tipo: 'puerta', pared: 0 }] } })
  })

  it('con nombre, guarda el nombre nuevo aunque el documento no cambie', async () => {
    const { api, id, sim } = preparar()

    const guardado = await editar(api, id, (doc) => doc, { nombre: 'Salón grande' })

    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`, `PUT /disenos/${id}`])
    expect((await cuerpoDe(sim.peticiones[1])).nombre).toBe('Salón grande')
    expect(guardado).toMatchObject({ nombre: 'Salón grande', version: '8', cambiado: true })
  })

  it('un cambio que devuelve el mismo documento no guarda y lo dice con cambiado: false', async () => {
    const { api, id, sim } = preparar()

    const leido = await editar(api, id, (doc) => doc)

    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`])
    expect(leido).toMatchObject({ id, nombre: 'Salón de casa', version: '7', cambiado: false })
    expect(sim.disenos.get(id)!.version).toBe(7)
  })

  it('un cambio que muta su entrada y la devuelve se guarda igualmente (no se pierde la edición)', async () => {
    const { api, id, sim } = preparar()

    const guardado = await editar(api, id, (doc) => { doc.estancia.alto = 260; return doc })

    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`, `PUT /disenos/${id}`])
    expect(await cuerpoDe(sim.peticiones[1])).toMatchObject({ contenido: { estancia: { alto: 260 } } })
    expect(guardado).toMatchObject({ version: '8', cambiado: true })
    expect(guardado.documento.estancia.alto).toBe(260)
    expect(sim.disenos.get(id)).toMatchObject({ version: 8, contenido: { estancia: { alto: 260 } } })
  })

  it('el mismo nombre que ya tiene y el mismo documento tampoco guardan', async () => {
    const { api, id, sim } = preparar()

    const leido = await editar(api, id, (doc) => doc, { nombre: 'Salón de casa' })

    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`])
    expect(leido.cambiado).toBe(false)
  })

  it('un documento distinto que guarda lo mismo (otra copia, otro orden de claves, decimales que se redondean) no guarda', async () => {
    const { api, id, sim } = preparar({ contenido: conSofa(documentoNuevo('salon', 400, 300, 250)) })
    const mismoConOtraForma: Cambio = (doc) => {
      const copia = structuredClone(doc)
      // jsonb no conserva el orden de las claves: lo que se lee y lo que rehace el núcleo pueden ir en otro orden.
      copia.elementos = copia.elementos.map(({ medidas: { ancho, fondo, alto }, ...e }) => ({ ...e, medidas: { alto, fondo, ancho: ancho + 0.001 } }))
      return copia
    }

    const leido = await editar(api, id, mismoConOtraForma)

    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`])
    expect(leido.cambiado).toBe(false)
  })

  it('mover un mueble bloqueado (el núcleo devuelve el mismo documento) no guarda', async () => {
    const base = conSofa(documentoNuevo('salon', 400, 300, 250))
    const sofa = { ...base.elementos[0], bloqueado: true as const }
    const { api, id, sim } = preparar({ contenido: { ...base, elementos: [sofa] } })

    const leido = await editar(api, id, (doc) => moverElemento(doc, catalogoBase, sofa.id, { x: 100, y: 100 }, 90, false))

    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`])
    expect(leido.cambiado).toBe(false)
    expect(leido.documento.elementos[0].posicion).toEqual(sofa.posicion)
  })

  it('si el cambio devuelve { ok: false, motivo }, lanza ese motivo y no guarda', async () => {
    const { api, id, sim } = preparar()

    const error = await errorDe(editar(api, id, () => ({ ok: false, motivo: 'La puerta no cabe en esa pared.' })))

    expect(error.message).toBe('La puerta no cabe en esa pared.')
    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`])
  })

  it('si lo que se va a guardar no valida, lo dice y no guarda', async () => {
    const { api, id, sim } = preparar()

    const error = await errorDe(editar(api, id, (doc) => ({ ...doc, estancia: { ...doc.estancia, alto: 0 } })))

    expect(error.message).toBe('No se ha guardado: el cambio deja el diseño no válido (estancia.alto: debe ser un entero mayor que 0).')
    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`])
  })

  it('un ErrorDeHerramienta del cambio llega tal cual y no se guarda', async () => {
    const { api, id, sim } = preparar()
    const rechazo = new ErrorDeHerramienta('No existe el tipo «sofaa». Parecidos: sofa.')

    await expect(editar(api, id, () => { throw rechazo })).rejects.toBe(rechazo)
    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`])
  })

  it('ante un 412 vuelve a leer, aplica el cambio sobre lo nuevo y guarda sin pisar nada', async () => {
    const { api, id, sim } = preparar()
    const vistos: DocumentoDiseno[] = []
    const cambio = vi.fn((doc: DocumentoDiseno) => {
      vistos.push(doc)
      // Entre la lectura y el guardado, la web guarda una puerta.
      if (vistos.length === 1) sim.guardarDesdeOtroSitio(id, conPuerta)
      return conSofa(doc)
    })

    const guardado = await editar(api, id, cambio)

    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`, `PUT /disenos/${id}`, `GET /disenos/${id}`, `PUT /disenos/${id}`])
    expect(sim.peticiones[1].headers.get('If-Match')).toBe('"7"')
    expect(sim.peticiones[3].headers.get('If-Match')).toBe('"8"')
    expect(vistos[1].aberturas).toHaveLength(1)
    const final = sim.disenos.get(id)!
    expect(final.version).toBe(9)
    expect(final.contenido).toMatchObject({ aberturas: [{ tipo: 'puerta' }], elementos: [{ tipo: 'sofa' }] })
    expect(guardado).toMatchObject({ version: '9' })
  })

  it('ante dos 412 seguidos se rinde con un error claro', async () => {
    const { api, id, sim } = preparar()
    const cambio = (doc: DocumentoDiseno) => {
      sim.guardarDesdeOtroSitio(id, subirTecho)
      return conSofa(doc)
    }

    const error = await errorDe(editar(api, id, cambio))

    expect(error.message).toBe(
      'El diseño ha cambiado mientras tanto y no se ha guardado tu cambio: puede que se esté editando en la web '
      + 'o que haya otras operaciones a la vez sobre el mismo diseño. Vuelve a leerlo y repite la operación; '
      + 'si lanzas varias sobre el mismo diseño, hazlas de una en una.',
    )
    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`, `PUT /disenos/${id}`, `GET /disenos/${id}`, `PUT /disenos/${id}`])
    expect(sim.disenos.get(id)!.contenido).toMatchObject({ elementos: [] })
  })

  it('un diseño que no existe lanza «No existe ese diseño.» sin guardar', async () => {
    const { api, sim } = preparar()
    const otro = crypto.randomUUID()

    const error = await errorDe(editar(api, otro, subirTecho))

    expect(error.message).toBe('No existe ese diseño.')
    expect(sim.llamadas()).toEqual([`GET /disenos/${otro}`])
  })

  it('si lo borran entre la lectura y el guardado, «No existe ese diseño.»', async () => {
    const { api, id, sim } = preparar()

    const error = await errorDe(editar(api, id, (doc) => {
      sim.disenos.delete(id)
      return subirTecho(doc)
    }))

    expect(error.message).toBe('No existe ese diseño.')
  })

  it('el mensaje de un rechazo de la API llega tal cual', async () => {
    const { api, id, sim } = preparar()
    sim.forzar('PUT', '/disenos/{id}', mensaje('Demasiadas escrituras seguidas: espera un minuto.', 429))

    const error = await errorDe(editar(api, id, subirTecho))

    expect(error.message).toBe('Demasiadas escrituras seguidas: espera un minuto.')
    expect(sim.disenos.get(id)!.version).toBe(7)
  })

  const NO_SE_SABE = 'No se sabe si el cambio se ha guardado: Decorazon no ha respondido a tiempo, se ha cortado la conexión '
    + 'o ha respondido con un error del servidor. Lee el diseño antes de repetirlo, para no hacerlo dos veces.'

  it('si el PUT no responde a tiempo, dice que no se sabe si se ha guardado y no lo repite', async () => {
    const { id, sim } = preparar()
    const api = crearCliente('https://api.prueba', TOKEN, sim.fetch, 20)
    // La API recibe el PUT y no contesta: puede haberlo guardado o no.
    sim.forzar('PUT', '/disenos/{id}', () => new Promise<Response>(() => {}))

    const error = await errorDe(editar(api, id, subirTecho))

    expect(error.message).toBe(NO_SE_SABE)
    expect(error.cause).toBeInstanceOf(Error)
    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`, `PUT /disenos/${id}`])
  })

  // nginx o Cloudflare responden 502, 503 o 504 si la API tarda o se cae a medias, y la API pudo guardarlo; un 500 de la
  // API también puede llegar después de guardar. Repetir a ciegas, en anadir_elemento, pondría dos muebles.
  it.each([500, 502, 503, 504])('si el PUT recibe un %i, dice que no se sabe si se ha guardado y no lo repite', async (estado) => {
    const { api, id, sim } = preparar()
    sim.forzar('PUT', '/disenos/{id}', new Response('<html><body>Bad Gateway</body></html>', { status: estado, headers: { 'Content-Type': 'text/html' } }))

    const error = await errorDe(editar(api, id, subirTecho))

    expect(error.message).toBe(NO_SE_SABE)
    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`, `PUT /disenos/${id}`])
  })

  it('un 4xx del PUT es un fallo limpio, con el mensaje de la API', async () => {
    const { api, id, sim } = preparar()
    sim.forzar('PUT', '/disenos/{id}', mensaje('El diseño ocupa demasiado: el máximo es 1 MB.', 400))

    const error = await errorDe(editar(api, id, subirTecho))

    expect(error.message).toBe('El diseño ocupa demasiado: el máximo es 1 MB.')
  })

  it('si se corta la conexión en el PUT, dice lo mismo', async () => {
    const { api, id, sim } = preparar()
    sim.forzar('PUT', '/disenos/{id}', () => { throw new TypeError('fetch failed') })

    const error = await errorDe(editar(api, id, subirTecho))

    expect(error.message).toBe(NO_SE_SABE)
    expect(sim.llamadas()).toEqual([`GET /disenos/${id}`, `PUT /disenos/${id}`])
  })

  it('si falla la lectura, no hay duda: el error de siempre', async () => {
    const { api, id, sim } = preparar()
    sim.forzar('GET', '/disenos/{id}', () => { throw new TypeError('fetch failed') })

    const error = await errorDe(editar(api, id, subirTecho))

    expect(error.message).toBe('No se ha podido conectar con la API de Decorazon.')
  })
})
