import { describe, expect, it } from 'vitest'
import { anadirElemento, catalogoBase, documentoNuevo, elementoNuevo, serializarDocumento, type DocumentoDiseno } from '../../../web/src/nucleo/index'
import { apiSimulada, disenoSimulado, mensaje, type ApiSimulada } from '../pruebas/apiSimulada'
import { clienteMcp, URL_DE_WEB } from '../pruebas/clienteMcp'
import { resumenDeDiseno } from '../resumen'

const NO_EXISTE = 'No existe ese diseño.'
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const LIMITE = 'Ya tienes 100 diseños, el máximo. Borra alguno para guardar otro.'
const sala = () => documentoNuevo('salon', 400, 300, 250)
const conSofa = (doc: DocumentoDiseno) => anadirElemento(doc, catalogoBase, 'sofa', { x: 200, y: 245 }).documento
// El id de un mueble nuevo es aleatorio: el documento con sofá de cada test se hace una sola vez.
const salaConSofa = () => conSofa(sala())
const comoSeGuarda = (doc: DocumentoDiseno) => JSON.parse(serializarDocumento(doc)) as unknown

async function preparar(datos: Parameters<typeof disenoSimulado>[0] = {}) {
  const diseno = disenoSimulado({ nombre: 'Salón de casa', version: 3, ...datos })
  const sim = apiSimulada([diseno])
  return { sim, id: diseno.id, mcp: await clienteMcp(sim) }
}

/** Las llamadas a la API que hizo la herramienta, sin la comprobación del token que hace cada petición. */
const delaHerramienta = (sim: ApiSimulada) => sim.llamadas().slice(1)

const cuerpoDe = (peticion: Request) => peticion.clone().json() as Promise<Record<string, unknown>>

function llenarHastaElLimite(sim: ApiSimulada) {
  for (let i = 0; i < 99; i++) {
    const d = disenoSimulado()
    sim.disenos.set(d.id, d)
  }
}

describe('listar_disenos', () => {
  it('lista los diseños con su id, nombre, tipo, versión, fechas y enlace para compartir', async () => {
    const { sim, mcp } = await preparar()
    const compartido = disenoSimulado({ nombre: 'Cocina', tipoEstancia: 'cocina', enlace: 'abc123' })
    sim.disenos.set(compartido.id, compartido)

    const r = await mcp.llamar('listar_disenos')

    expect(r.isError).toBe(false)
    const { total, disenos } = r.json<{ total: number; disenos: Record<string, unknown>[] }>()
    expect(total).toBe(2)
    expect(disenos.find((d) => d.nombre === 'Cocina')).toEqual({
      id: compartido.id, nombre: 'Cocina', tipoEstancia: 'cocina', version: 1,
      fechaDeCreacion: compartido.fechaDeCreacion, fechaDeModificacion: compartido.fechaDeModificacion,
      enlaceCompartido: `${URL_DE_WEB}/compartido/abc123`,
    })
    expect(disenos.find((d) => d.nombre === 'Salón de casa')).toMatchObject({ enlaceCompartido: null })
    expect(delaHerramienta(sim)).toEqual(['GET /disenos'])
  })
})

describe('leer_diseno', () => {
  it('devuelve el resumen del diseño, el mismo que resumenDeDiseno', async () => {
    const documento = salaConSofa()
    const { mcp, id } = await preparar({ contenido: documento })

    const r = await mcp.llamar('leer_diseno', { id })

    expect(r.isError).toBe(false)
    const esperado = resumenDeDiseno({ id, nombre: 'Salón de casa', tipoEstancia: 'salon', documento, version: '3' }, URL_DE_WEB)
    expect(r.json()).toEqual(JSON.parse(JSON.stringify(esperado)))
  })

  it('un id que no es un GUID responde «No existe ese diseño.» sin llamar a la API', async () => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('leer_diseno', { id: 'mi-salon' })

    expect(r).toMatchObject({ isError: true, texto: NO_EXISTE })
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('un diseño que no existe responde «No existe ese diseño.»', async () => {
    const { mcp } = await preparar()

    expect(await mcp.llamar('leer_diseno', { id: crypto.randomUUID() })).toMatchObject({ isError: true, texto: NO_EXISTE })
  })
})

describe('un diseño demasiado grande', () => {
  const DEMASIADOS = 'Este diseño es demasiado grande para manejarlo desde un agente (101 muebles; el máximo es 100). Ábrelo en la web.'
  const enorme = () => ({ ...sala(), elementos: Array.from({ length: 101 }, (_, i) => ({ ...salaConSofa().elementos[0], id: `e${i}` })) })

  it.each([
    ['leer_diseno', (id: string) => ({ id })],
    ['anadir_elemento', (id: string) => ({ disenoId: id, tipo: 'silla', x: 100, y: 100 })],
    ['detectar_conflictos', (id: string) => ({ disenoId: id })],
  ])('%s responde que lo abra en la web, y no guarda nada', async (herramienta, argumentos) => {
    const { sim, mcp, id } = await preparar({ contenido: enorme() })

    const r = await mcp.llamar(herramienta, argumentos(id))

    expect(r).toMatchObject({ isError: true, texto: DEMASIADOS })
    expect(delaHerramienta(sim)).toEqual([`GET /disenos/${id}`])
  })

  // Cada conflicto copia los ids de lo que choca: con un id así repetido en los 50 conflictos, la respuesta pasaba de 45 MB.
  it('leer_diseno de un diseño con un mueble de id de 900 000 caracteres da el error de tamaño, no una respuesta enorme', async () => {
    const doc = salaConSofa()
    const { mcp, id } = await preparar({ contenido: { ...doc, elementos: [{ ...doc.elementos[0], id: 'x'.repeat(900_000) }] } })

    const r = await mcp.llamar('leer_diseno', { id })

    expect(r).toMatchObject({
      isError: true,
      texto: 'Este diseño es demasiado grande para manejarlo desde un agente (un identificador de 900000 caracteres; el máximo es 100). Ábrelo en la web.',
    })
  })

  // Sin el tope, 100 esquineros de 20 000 × 20 000 (35 kB de JSON) tardaban 12 s en detectar conflictos.
  it('leer_diseno de un diseño con armarios esquineros de 20 000 × 20 000 da el error de tamaño sin tardar', async () => {
    const esquinero = { ...elementoNuevo(catalogoBase.get('armario-esquinero')!, { x: 200, y: 150 }), medidas: { ancho: 20_000, fondo: 20_000, alto: 260 } }
    const { mcp, id } = await preparar({ contenido: { ...sala(), elementos: Array.from({ length: 100 }, (_, i) => ({ ...esquinero, id: `e${i}` })) } })
    const inicio = performance.now()

    const r = await mcp.llamar('leer_diseno', { id })

    expect(r).toMatchObject({
      isError: true,
      texto: 'Este diseño es demasiado grande para manejarlo desde un agente (un armario esquinero de 20000 cm de ancho; el máximo es 200). Ábrelo en la web.',
    })
    expect(performance.now() - inicio).toBeLessThan(3_000)
  }, 60_000)

  it('importar_diseno lo rechaza antes de crearlo: no se podría abrir desde aquí', async () => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('importar_diseno', { nombre: 'Enorme', documento: comoSeGuarda(enorme()) })

    expect(r).toMatchObject({ isError: true, texto: 'El documento es demasiado grande para manejarlo desde un agente (101 muebles; el máximo es 100): impórtalo en la web.' })
    expect(delaHerramienta(sim)).toEqual([])
    expect(sim.disenos.size).toBe(1)
  })
})

describe('crear_diseno', () => {
  it('guarda lo que da documentoNuevo y devuelve el resumen del diseño creado', async () => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('crear_diseno', { nombre: 'Mi cocina', tipoEstancia: 'cocina', ancho: 350, largo: 280, alto: 240 })

    expect(r.isError).toBe(false)
    const peticion = sim.peticiones.find((p) => p.method === 'POST' && p.url.endsWith('/disenos'))!
    expect(await cuerpoDe(peticion)).toEqual({ id: expect.stringMatching(GUID), nombre: 'Mi cocina', tipoEstancia: 'cocina', contenido: comoSeGuarda(documentoNuevo('cocina', 350, 280, 240)) })
    const creado = r.json<{ id: string; nombre: string; tipoEstancia: string; abrirEnLaWeb: string; paredes: unknown[] }>()
    expect(creado).toMatchObject({ nombre: 'Mi cocina', tipoEstancia: 'cocina', abrirEnLaWeb: `${URL_DE_WEB}/disenos/${creado.id}` })
    expect(creado.paredes).toHaveLength(4)
    expect(sim.disenos.get(creado.id)).toMatchObject({ nombre: 'Mi cocina', version: 1 })
  })

  it('con entranteAncho y entranteLargo, una L (en la esquina de abajo a la derecha por defecto)', async () => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('crear_diseno', { nombre: 'En L', tipoEstancia: 'salon', ancho: 500, largo: 400, alto: 250, entranteAncho: 150, entranteLargo: 100 })

    expect(r.isError).toBe(false)
    const { id, paredes } = r.json<{ id: string; paredes: unknown[] }>()
    expect(paredes).toHaveLength(6)
    expect(sim.disenos.get(id)!.contenido).toEqual(
      comoSeGuarda(documentoNuevo('salon', 500, 400, 250, { forma: 'ele', entranteAncho: 150, entranteLargo: 100, esquina: 'abajo-derecha' })))
  })

  it('la esquina del entrante se puede elegir', async () => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('crear_diseno', { nombre: 'En L', tipoEstancia: 'salon', ancho: 500, largo: 400, alto: 250, entranteAncho: 150, entranteLargo: 100, esquina: 'arriba-izquierda' })

    expect(sim.disenos.get(r.json<{ id: string }>().id)!.contenido).toEqual(
      comoSeGuarda(documentoNuevo('salon', 500, 400, 250, { forma: 'ele', entranteAncho: 150, entranteLargo: 100, esquina: 'arriba-izquierda' })))
  })

  it.each([
    ['solo entranteAncho', { entranteAncho: 150 }],
    ['solo entranteLargo', { entranteLargo: 100 }],
    ['una esquina sin entrante', { esquina: 'abajo-derecha' }],
    ['un entrante de menos de 50', { entranteAncho: 20, entranteLargo: 100 }],
    ['un entrante que deja menos de 50 de estancia', { entranteAncho: 460, entranteLargo: 100 }],
    ['un ancho de menos de 100', { ancho: 90 }],
    ['un largo de más de 2000', { largo: 2001 }],
    ['un alto de menos de 200', { alto: 150 }],
    ['una medida con decimales', { ancho: 400.5 }],
    ['un tipo de estancia que no existe', { tipoEstancia: 'garaje' }],
    ['un nombre vacío', { nombre: '   ' }],
  ])('rechaza %s sin llamar a la API', async (_caso, cambios) => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('crear_diseno', { nombre: 'X', tipoEstancia: 'salon', ancho: 500, largo: 400, alto: 250, ...cambios })

    expect(r.isError).toBe(true)
    expect(r.texto).not.toBe('')
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('con cien diseños devuelve el mensaje de la API (409)', async () => {
    const { sim, mcp } = await preparar()
    llenarHastaElLimite(sim)

    const r = await mcp.llamar('crear_diseno', { nombre: 'X', tipoEstancia: 'salon', ancho: 400, largo: 300, alto: 250 })

    expect(r).toMatchObject({ isError: true, texto: LIMITE })
  })

  it('un 429 devuelve el mensaje de la API', async () => {
    const { sim, mcp } = await preparar()
    sim.forzar('POST', '/disenos', mensaje('Demasiadas peticiones: espera un minuto.', 429))

    const r = await mcp.llamar('crear_diseno', { nombre: 'X', tipoEstancia: 'salon', ancho: 400, largo: 300, alto: 250 })

    expect(r).toMatchObject({ isError: true, texto: 'Demasiadas peticiones: espera un minuto.' })
  })
})

describe('renombrar_diseno', () => {
  it('guarda el nombre nuevo (recortado) con If-Match y deja el contenido igual', async () => {
    const documento = salaConSofa()
    const { sim, mcp, id } = await preparar({ contenido: documento })

    const r = await mcp.llamar('renombrar_diseno', { id, nombre: '  Salón nuevo  ' })

    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({ id, nombre: 'Salón nuevo', version: 4 })
    const put = sim.peticiones.find((p) => p.method === 'PUT')!
    expect(put.headers.get('If-Match')).toBe('"3"')
    expect(sim.disenos.get(id)).toMatchObject({ nombre: 'Salón nuevo', version: 4, contenido: comoSeGuarda(documento) })
  })

  it('si ya se llama así, no guarda nada y lo dice', async () => {
    const { sim, mcp, id } = await preparar()

    const r = await mcp.llamar('renombrar_diseno', { id, nombre: 'Salón de casa' })

    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({ id, nombre: 'Salón de casa', version: 3, cambiado: false })
    expect(delaHerramienta(sim)).toEqual([`GET /disenos/${id}`])
  })

  it('un id que no es un GUID responde «No existe ese diseño.»', async () => {
    const { mcp } = await preparar()

    expect(await mcp.llamar('renombrar_diseno', { id: 'x', nombre: 'Otro' })).toMatchObject({ isError: true, texto: NO_EXISTE })
  })

  it('un nombre de más de 100 caracteres se rechaza sin llamar a la API', async () => {
    const { sim, mcp, id } = await preparar()

    const r = await mcp.llamar('renombrar_diseno', { id, nombre: 'a'.repeat(101) })

    expect(r.isError).toBe(true)
    expect(delaHerramienta(sim)).toEqual([])
  })
})

describe('duplicar_diseno', () => {
  it('pide la copia y devuelve su id, nombre y dirección en la web', async () => {
    const { sim, mcp, id } = await preparar()

    const r = await mcp.llamar('duplicar_diseno', { id })

    expect(r.isError).toBe(false)
    const copia = r.json<{ id: string; nombre: string; version: number; abrirEnLaWeb: string }>()
    expect(copia).toMatchObject({ nombre: 'Salón de casa (copia)', version: 1, abrirEnLaWeb: `${URL_DE_WEB}/disenos/${copia.id}` })
    expect(copia.id).not.toBe(id)
    expect(sim.disenos.has(copia.id)).toBe(true)
    expect(delaHerramienta(sim)).toEqual([`POST /disenos/${id}/duplicar`])
  })

  it('un id que no es un GUID responde «No existe ese diseño.» sin llamar a la API', async () => {
    const { sim, mcp } = await preparar()

    expect(await mcp.llamar('duplicar_diseno', { id: 'x' })).toMatchObject({ isError: true, texto: NO_EXISTE })
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('un diseño que no existe responde «No existe ese diseño.»; con cien, el mensaje de la API (409)', async () => {
    const { sim, mcp, id } = await preparar()

    expect(await mcp.llamar('duplicar_diseno', { id: crypto.randomUUID() })).toMatchObject({ isError: true, texto: NO_EXISTE })
    llenarHastaElLimite(sim)
    expect(await mcp.llamar('duplicar_diseno', { id })).toMatchObject({ isError: true, texto: LIMITE })
  })
})

describe('borrar_diseno', () => {
  it('borra el diseño', async () => {
    const { sim, mcp, id } = await preparar()

    const r = await mcp.llamar('borrar_diseno', { id })

    expect(r.isError).toBe(false)
    expect(r.json()).toEqual({ id, borrado: true })
    expect(sim.disenos.has(id)).toBe(false)
    expect(delaHerramienta(sim)).toEqual([`DELETE /disenos/${id}`])
  })

  it('un id que no es un GUID responde «No existe ese diseño.» sin llamar a la API', async () => {
    const { sim, mcp } = await preparar()

    expect(await mcp.llamar('borrar_diseno', { id: 'x' })).toMatchObject({ isError: true, texto: NO_EXISTE })
    expect(delaHerramienta(sim)).toEqual([])
  })

  it('un diseño que no existe responde «No existe ese diseño.»', async () => {
    const { mcp } = await preparar()

    expect(await mcp.llamar('borrar_diseno', { id: crypto.randomUUID() })).toMatchObject({ isError: true, texto: NO_EXISTE })
  })
})

describe('exportar_diseno', () => {
  it('devuelve el JSON de «Descargar diseño»: serializarDocumento, tal cual', async () => {
    const documento = salaConSofa()
    const { mcp, id } = await preparar({ contenido: documento })

    const r = await mcp.llamar('exportar_diseno', { id })

    expect(r.isError).toBe(false)
    expect(r.texto).toBe(serializarDocumento(documento))
  })

  it('un id que no es un GUID responde «No existe ese diseño.»', async () => {
    const { mcp } = await preparar()

    expect(await mcp.llamar('exportar_diseno', { id: 'x' })).toMatchObject({ isError: true, texto: NO_EXISTE })
  })
})

describe('importar_diseno', () => {
  it('crea un diseño con el documento y devuelve su resumen', async () => {
    const documento = comoSeGuarda(salaConSofa())
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('importar_diseno', { nombre: 'Importado', documento })

    expect(r.isError).toBe(false)
    const { id, elementos } = r.json<{ id: string; elementos: unknown[] }>()
    expect(elementos).toHaveLength(1)
    expect(sim.disenos.get(id)).toMatchObject({ nombre: 'Importado', tipoEstancia: 'salon', contenido: documento })
  })

  it('también acepta el documento como texto JSON, tal como lo da exportar_diseno', async () => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('importar_diseno', { nombre: 'Importado', documento: serializarDocumento(sala()) })

    expect(r.isError).toBe(false)
    expect(sim.disenos.size).toBe(2)
  })

  const conTipoDesconocido = () => {
    const doc = comoSeGuarda(salaConSofa()) as { elementos: { tipo: string }[] }
    doc.elementos[0].tipo = 'trono'
    return doc
  }

  it.each([
    ['un documento que no valida', { formato: 1, estancia: {}, aberturas: [], estructura: [], elementos: [] }, /estancia/],
    ['un texto que no es JSON', '{"formato":', /JSON/],
    ['un elemento de un tipo que no está en el catálogo', conTipoDesconocido(), /trono/],
  ])('rechaza %s sin guardar nada', async (_caso, documento, motivo) => {
    const { sim, mcp } = await preparar()

    const r = await mcp.llamar('importar_diseno', { nombre: 'Importado', documento })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(motivo)
    expect(delaHerramienta(sim)).toEqual([])
    expect(sim.disenos.size).toBe(1)
  })

  it('con cien diseños devuelve el mensaje de la API (409)', async () => {
    const { sim, mcp } = await preparar()
    llenarHastaElLimite(sim)

    const r = await mcp.llamar('importar_diseno', { nombre: 'X', documento: comoSeGuarda(sala()) })

    expect(r).toMatchObject({ isError: true, texto: LIMITE })
  })
})

describe('recuperar_version_anterior', () => {
  const copia = () => ({ nombre: 'Antes', tipoEstancia: 'salon', contenido: documentoNuevo('salon', 300, 300, 250), version: 2, fecha: '2026-01-01T10:00:00.000Z' })

  it('manda If-Match con la versión que lee y devuelve el resumen del diseño recuperado', async () => {
    const { sim, mcp, id } = await preparar()
    sim.anteriores.set(id, copia())

    const r = await mcp.llamar('recuperar_version_anterior', { id })

    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({
      id, nombre: 'Antes',
      recuperada: { fechaDeLaCopia: '2026-01-01T10:00:00.000Z', aviso: expect.stringMatching(/llamar otra vez a recuperar_version_anterior lo deshace/) },
    })
    expect(delaHerramienta(sim)).toEqual([`GET /disenos/${id}`, `GET /disenos/${id}/version-anterior`, `POST /disenos/${id}/version-anterior/recuperar`])
    const post = sim.peticiones.find((p) => p.method === 'POST')!
    expect(post.url).toBe(`https://api.prueba/disenos/${id}/version-anterior/recuperar`)
    expect(post.headers.get('If-Match')).toBe('"3"')
    expect(sim.disenos.get(id)).toMatchObject({ nombre: 'Antes', version: 4 })
  })

  it('una copia demasiado grande no se recupera: se dice antes del POST', async () => {
    const { sim, mcp, id } = await preparar()
    const enorme = { ...documentoNuevo('salon', 300, 300, 250), elementos: Array.from({ length: 101 }, (_, i) => ({ ...salaConSofa().elementos[0], id: `e${i}` })) }
    sim.anteriores.set(id, { ...copia(), contenido: comoSeGuarda(enorme) })

    const r = await mcp.llamar('recuperar_version_anterior', { id })

    expect(r).toMatchObject({ isError: true, texto: 'La versión anterior es demasiado grande para manejarla desde un agente (101 muebles; el máximo es 100): recupérala en la web.' })
    expect(sim.llamadas()).not.toContain(`POST /disenos/${id}/version-anterior/recuperar`)
    expect(sim.disenos.get(id)).toMatchObject({ nombre: 'Salón de casa', version: 3 })
  })

  it('sin versión anterior no cambia nada y explica por qué', async () => {
    const { sim, mcp, id } = await preparar()

    const r = await mcp.llamar('recuperar_version_anterior', { id })

    expect(r.isError).toBe(true)
    expect(r.texto).toBe('Este diseño aún no tiene una versión anterior. Se guarda una cuando se vuelve a editar tras media hora sin cambios (la del principio de esa sesión) y al sobrescribirlo tras un conflicto (esa se conserva una semana).')
    expect(delaHerramienta(sim)).toEqual([`GET /disenos/${id}`, `GET /disenos/${id}/version-anterior`])
    expect(sim.disenos.get(id)).toMatchObject({ nombre: 'Salón de casa', version: 3 })
  })

  it('si el diseño cambia entre la lectura y la recuperación (412), no recupera y dice que lo lea de nuevo', async () => {
    const { sim, mcp, id } = await preparar()
    sim.anteriores.set(id, copia())
    sim.forzar('POST', '/disenos/{id}/version-anterior/recuperar', () => Response.json({ mensaje: 'El diseño ha cambiado en otro sitio.', version: 4 }, { status: 412 }))

    const r = await mcp.llamar('recuperar_version_anterior', { id })

    expect(r.isError).toBe(true)
    expect(r.texto).toBe('El diseño ha cambiado mientras tanto y no se ha recuperado nada: puede que se esté editando en la web. Léelo de nuevo y repite la operación.')
  })

  it('un id que no es un GUID responde «No existe ese diseño.» sin llamar a la API', async () => {
    const { sim, mcp } = await preparar()

    expect(await mcp.llamar('recuperar_version_anterior', { id: 'x' })).toMatchObject({ isError: true, texto: NO_EXISTE })
    expect(delaHerramienta(sim)).toEqual([])
  })
})
