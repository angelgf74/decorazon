import { describe, expect, it } from 'vitest'
import { anadirElemento, catalogoBase, documentoNuevo, serializarDocumento, type DocumentoDiseno } from '../../../web/src/nucleo/index'
import { apiSimulada, disenoSimulado, type ApiSimulada } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'

// Qué pasa cuando la API no contesta o se corta la conexión en una operación que crea, envía o intercambia algo:
// puede haberla hecho, así que no se repite a ciegas, salvo el alta, que lleva un id propio y es idempotente.

// Solo lo usan los casos en que la API no contesta, que son los que prueban el tope; el resto va con el de siempre (10 s),
// porque cualquier otra llamada de esos tests (la comprobación del token, el reintento, un documento grande) que tardara
// más que el tope corto en un runner lento daría «no se sabe» sin que la API se hubiera colgado.
const TOPE_CORTO_MS = 30
const sala = () => documentoNuevo('salon', 400, 300, 250)
const NUEVO = { nombre: 'X', tipoEstancia: 'salon', ancho: 400, largo: 300, alto: 250 }

const corteDeRed = () => { throw new TypeError('fetch failed') }
const sinRespuesta = () => new Promise<Response>(() => {})
// Un 5xx como el de nginx o Cloudflare cuando la API tarda o se cae a medias: sin `mensaje`, y la API pudo hacerlo.
const errorDeServidor = (estado: number) => new Response('<html><body>Bad Gateway</body></html>', { status: estado, headers: { 'Content-Type': 'text/html' } })
// Cada caída, con el tope que necesita: el corte de red no espera a nada.
const CAIDAS = [['se corta la conexión', corteDeRed, undefined], ['la API no responde a tiempo', sinRespuesta, TOPE_CORTO_MS]] as const

async function preparar(topeDeApiMs?: number) {
  const diseno = disenoSimulado({ version: 3 })
  const sim = apiSimulada([diseno])
  return { sim, id: diseno.id, mcp: await clienteMcp(sim, { topeDeApiMs }) }
}

const delaHerramienta = (sim: ApiSimulada) => sim.llamadas().slice(1)
const altas = (sim: ApiSimulada) => sim.peticiones.filter((p) => p.method === 'POST' && new URL(p.url).pathname === '/disenos')
const idDe = async (peticion: Request) => ((await peticion.clone().json()) as { id: string }).id

const ALTAS: [string, () => [string, Record<string, unknown>]][] = [
  ['crear_diseno', () => ['crear_diseno', NUEVO]],
  ['importar_diseno', () => ['importar_diseno', { nombre: 'X', documento: JSON.parse(serializarDocumento(sala())) }]],
]

describe.each(ALTAS)('%s: el alta es idempotente por id', (_nombre, llamada) => {
  it.each(CAIDAS)('si %s en el primer intento, repite una vez el mismo alta con el mismo id y sale bien', async (_caida, caida, tope) => {
    const { sim, mcp } = await preparar(tope)
    sim.forzar('POST', '/disenos', caida)

    const r = await mcp.llamar(...llamada())

    expect(r.isError).toBe(false)
    const intentos = altas(sim)
    expect(intentos).toHaveLength(2)
    expect(await idDe(intentos[0])).toBe(await idDe(intentos[1]))
    expect(sim.disenos.has(await idDe(intentos[0]))).toBe(true)
    expect(sim.disenos.size).toBe(2)
  })

  it('si el primer intento llegó a guardarse pero se perdió la respuesta, el segundo devuelve el diseño ya creado, sin duplicarlo', async () => {
    const { sim, mcp } = await preparar()
    const real = sim.fetch
    let perdidas = 0
    // El alta se guarda, pero la respuesta no llega: la primera vez.
    sim.forzar('POST', '/disenos', async (peticion) => {
      await real(new Request(peticion.url, { method: 'POST', headers: peticion.headers, body: await peticion.clone().text() }))
      perdidas++
      throw new TypeError('fetch failed')
    })

    const r = await mcp.llamar(...llamada())

    expect(perdidas).toBe(1)
    expect(r.isError).toBe(false)
    expect(sim.disenos.size).toBe(2)
  })

  it.each(CAIDAS)('si %s las dos veces, dice que no se sabe y da el id con el que se pidió', async (_caida, caida, tope) => {
    const { sim, mcp } = await preparar(tope)
    sim.forzar('POST', '/disenos', caida)
    sim.forzar('POST', '/disenos', caida)

    const r = await mcp.llamar(...llamada())

    expect(r.isError).toBe(true)
    const intentos = altas(sim)
    expect(intentos).toHaveLength(2)
    expect(r.texto).toMatch(/^No se sabe si se ha creado el diseño/)
    expect(r.texto).toContain(await idDe(intentos[0]))
    expect(r.texto).toMatch(/leer_diseno/)
    expect(sim.disenos.size).toBe(1)
  })

  it('un error de la API (400, 409, 429) no se reintenta', async () => {
    const { sim, mcp } = await preparar()
    sim.forzar('POST', '/disenos', Response.json({ mensaje: 'Demasiadas peticiones: espera un minuto.' }, { status: 429 }))

    const r = await mcp.llamar(...llamada())

    expect(r).toMatchObject({ isError: true, texto: 'Demasiadas peticiones: espera un minuto.' })
    expect(altas(sim)).toHaveLength(1)
  })

  // El primer intento no tuvo respuesta y pudo crearlo: que el segundo falle no dice que no exista.
  it.each([
    ['un 429', () => Response.json({ mensaje: 'Demasiadas peticiones: espera un minuto.' }, { status: 429 })],
    ['un 503', () => errorDeServidor(503)],
  ])('si el primer intento se cae y el reintento recibe %s, dice que no se sabe y da el id con el que se pidió', async (_caso, respuesta) => {
    const { sim, mcp } = await preparar()
    sim.forzar('POST', '/disenos', corteDeRed)
    sim.forzar('POST', '/disenos', respuesta())

    const r = await mcp.llamar(...llamada())

    expect(r.isError).toBe(true)
    const intentos = altas(sim)
    expect(intentos).toHaveLength(2)
    expect(await idDe(intentos[1])).toBe(await idDe(intentos[0]))
    expect(r.texto).toMatch(/^No se sabe si se ha creado el diseño/)
    expect(r.texto).toContain(await idDe(intentos[0]))
  })

  it.each([500, 502, 504])('un %i en el primer intento (de la API, o de nginx, que no sabe si llegó a crearse) dice que no se sabe y da el id', async (estado) => {
    const { sim, mcp } = await preparar()
    sim.forzar('POST', '/disenos', errorDeServidor(estado))

    const r = await mcp.llamar(...llamada())

    expect(r.isError).toBe(true)
    const intentos = altas(sim)
    expect(intentos).toHaveLength(1)
    expect(r.texto).toMatch(/^No se sabe si se ha creado el diseño/)
    expect(r.texto).toContain(await idDe(intentos[0]))
  })
})

describe('las demás escrituras: un 5xx no dice si se ha hecho', () => {
  it.each([
    ['duplicar_diseno', 504, '/disenos/{id}/duplicar', /^No se sabe si se ha creado el diseño/],
    ['recuperar_version_anterior', 502, '/disenos/{id}/version-anterior/recuperar', /^No se sabe si se ha recuperado la versión anterior/],
    ['enviar_sugerencia', 500, '/sugerencias', /^No se sabe si la sugerencia se ha enviado/],
  ])('%s: con un %i avisa de que no se sabe y no repite', async (herramienta, estado, ruta, aviso) => {
    const { sim, mcp, id } = await preparar()
    sim.anteriores.set(id, { nombre: 'Antes', tipoEstancia: 'salon', contenido: sala(), version: 2, fecha: '2026-01-01T10:00:00.000Z' })
    sim.forzar('POST', ruta, errorDeServidor(estado))
    const argumentos = herramienta === 'enviar_sugerencia' ? { tipo: 'mejora', texto: 'Hola' } : { id }

    const r = await mcp.llamar(herramienta, argumentos)

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(aviso)
    expect(delaHerramienta(sim).filter((l) => l.startsWith('POST'))).toHaveLength(1)
  })

  it('anadir_elemento: si el PUT recibe un 502, avisa de que no se sabe si se ha guardado y no lo repite', async () => {
    const { sim, mcp, id } = await preparar()
    sim.forzar('PUT', '/disenos/{id}', errorDeServidor(502))

    const r = await mcp.llamar('anadir_elemento', { disenoId: id, tipo: 'sofa', x: 200, y: 150 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/^No se sabe si el cambio se ha guardado/)
    expect(r.texto).toMatch(/Lee el diseño antes de repetirlo/)
    expect(delaHerramienta(sim).filter((l) => l.startsWith('PUT'))).toHaveLength(1)
  })
})

describe('duplicar_diseno y recuperar_version_anterior: no se repiten a ciegas', () => {
  it.each(CAIDAS)('duplicar_diseno: si %s, avisa de que no se sabe y no repite', async (_caida, caida, tope) => {
    const { sim, mcp, id } = await preparar(tope)
    sim.forzar('POST', '/disenos/{id}/duplicar', caida)

    const r = await mcp.llamar('duplicar_diseno', { id })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/^No se sabe si se ha creado el diseño/)
    expect(delaHerramienta(sim)).toEqual([`POST /disenos/${id}/duplicar`])
  })

  it.each(CAIDAS)('recuperar_version_anterior: si %s, avisa de que no se sabe y no repite', async (_caida, caida, tope) => {
    const { sim, mcp, id } = await preparar(tope)
    sim.anteriores.set(id, { nombre: 'Antes', tipoEstancia: 'salon', contenido: sala(), version: 2, fecha: '2026-01-01T10:00:00.000Z' })
    sim.forzar('POST', '/disenos/{id}/version-anterior/recuperar', caida)

    const r = await mcp.llamar('recuperar_version_anterior', { id })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/^No se sabe si se ha recuperado la versión anterior/)
    expect(delaHerramienta(sim).filter((l) => l.startsWith('POST'))).toHaveLength(1)
  })
})

describe('enviar_sugerencia: no se repite a ciegas', () => {
  it.each(CAIDAS)('si %s, avisa de que no se sabe y no la manda otra vez', async (_caida, caida, tope) => {
    const sim = apiSimulada()
    const mcp = await clienteMcp(sim, { topeDeApiMs: tope })
    sim.forzar('POST', '/sugerencias', caida)

    const r = await mcp.llamar('enviar_sugerencia', { tipo: 'mejora', texto: 'Hola' })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/^No se sabe si la sugerencia se ha enviado/)
    expect(r.texto).toMatch(/dos veces/)
    expect(delaHerramienta(sim)).toEqual(['POST /sugerencias'])
    expect(sim.sugerencias).toEqual([])
  })
})

describe('importar_diseno: tamaño', () => {
  // Con los topes de un diseño (200 muebles, 50 de estructura…) no cabe un documento de más de 1 MB: el de 1 MB de la API
  // solo se alcanzaba con miles de piezas. Lo que antes llegaba a la API y volvía con su 400 ahora se rechaza antes.
  it('un documento de más de 1 MB se rechaza por los topes, sin llamar a la API', async () => {
    const { sim, mcp } = await preparar()
    let doc: DocumentoDiseno = sala()
    const sofa = anadirElemento(doc, catalogoBase, 'sofa', { x: 200, y: 245 }).documento.elementos[0]
    const columna = { id: '', tipo: 'columna' as const, centro: { x: 100, y: 100 }, ancho: 30, fondo: 30, rotacion: 0 }
    doc = {
      ...doc,
      elementos: Array.from({ length: 1500 }, () => ({ ...sofa, id: crypto.randomUUID() })),
      estructura: Array.from({ length: 7000 }, () => ({ ...columna, id: crypto.randomUUID() })),
    }
    expect(serializarDocumento(doc).length).toBeGreaterThan(1_048_576)

    const r = await mcp.llamar('importar_diseno', { nombre: 'Enorme', documento: JSON.parse(serializarDocumento(doc)) })

    expect(r).toMatchObject({ isError: true, texto: 'El documento es demasiado grande para manejarlo desde un agente (1500 muebles; el máximo es 200): impórtalo en la web.' })
    expect(sim.disenos.size).toBe(1)
    expect(altas(sim)).toHaveLength(0)
  })
})

describe('errores de entrada', () => {
  // El prefijo «Input validation error: Invalid arguments for tool …» lo escribe el SDK y no se puede cambiar; lo que sigue, que es lo que
  // dice qué corregir, sale en español por `z.config(z.locales.es())` de `servidor.ts`.
  it('un argumento inválido se explica en español', async () => {
    const { mcp } = await preparar()

    const r = await mcp.llamar('crear_diseno', { ...NUEVO, ancho: 50 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/ancho: Demasiado pequeño/)
    expect(r.texto).not.toMatch(/Too small|expected number/)
  })

  it('un tipo de dato equivocado también se explica en español', async () => {
    const { mcp } = await preparar()

    const r = await mcp.llamar('leer_diseno', { id: 5 })

    expect(r.isError).toBe(true)
    expect(r.texto).toMatch(/id: Entrada inválida: se esperaba texto, recibido número/)
    expect(r.texto).not.toMatch(/Invalid input|expected string/)
  })
})
