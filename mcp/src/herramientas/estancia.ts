import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import {
  anadirAbertura, anadirEstructura, cajaPlanta, cambiarLongitudPared, editarAbertura, editarEstancia, editarEstructura, esRectangular,
  moverVertice, partirPared, posicionLibreEnPared, quitarDeEstancia, quitarVertice, redimensionarRectangulo,
  type Abertura, type DocumentoDiseno, type Estructura, type Radiador, type ResultadoEdicion,
} from '../../../web/src/nucleo/index'
import { ErrorDeHerramienta } from '../api'
import type { Contexto } from '../contexto'
import { ANCHO_MAXIMO_DE_ABERTURA, editar, type DisenoEditado } from '../diseno'
import { CONFLICTOS_CON_TOPE, resumenDeConflictos, resumenDeParedes } from '../resumen'
import { respuestaJson } from './respuesta'

/*
 * La estancia de un diseño: medidas y colores, forma de la planta, puertas, ventanas y estructura. Cada herramienta
 * compone su cambio con las operaciones del editor (`web/src/nucleo`) y lo guarda con `editar`: un solo PUT por llamada.
 * Lo que el núcleo rechaza (una puerta que no cabe, una planta que se cruza) llega como error con su motivo, sin
 * guardar; aquí solo se comprueba lo que el núcleo no dice (qué parámetros trae cada operación, un número de pared que
 * no existe) y se pasa a los nombres y límites del editor.
 */

const UNIDADES = 'Unidades: cm; x crece hacia la derecha e y hacia abajo, como en leer_diseno. '
const PAREDES = 'Las paredes se numeran desde 0 en el orden de `paredes` de leer_diseno: la pared n va del vértice n de la planta al siguiente. '
const POSICION = '`posicion` se mide a lo largo de la pared, en cm, desde su extremo `desde` hasta el borde más cercano del hueco '
  + '(el hueco ocupa de `posicion` a `posicion` + `ancho` y tiene que caber en la pared). '
const RESPUESTA = 'Devuelve lo afectado como queda, `cambiado` (false si ya estaba así: entonces no se guarda) y los `conflictos` de todo el diseño tras el cambio. '
  + `${CONFLICTOS_CON_TOPE} `

const SIN_CAMBIOS = 'No ha cambiado nada: ya estaba así, y no se ha guardado.'

const disenoId = z.string().describe('El id del diseño (el que da listar_disenos).')
const entero = (min: number, max: number) => z.number().int().min(min).max(max)
const COORDENADA = 5000
const punto = z.strictObject({ x: entero(-COORDENADA, COORDENADA), y: entero(-COORDENADA, COORDENADA) })
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Un color se escribe #rrggbb, como #f4f1ea.')

const pared = entero(0, 1000).describe('Número de pared, desde 0 (leer_diseno).')
const camposDeAbertura = {
  posicion: entero(0, 2000).optional().describe('Cm desde el extremo `desde` de la pared hasta el borde más cercano del hueco. Al añadir, sin ella el hueco va al tramo libre más cercano al centro.'),
  ancho: entero(10, ANCHO_MAXIMO_DE_ABERTURA).optional().describe('Cm. De serie 82 en una puerta y 120 en una ventana.'),
  alto: entero(10, 400).optional().describe('Cm. De serie 203 en una puerta (o el alto de la estancia, si es menor) y 120 en una ventana. No puede pasar del techo.'),
  hoja: z.enum(['abatible', 'corredera']).optional().describe('Solo puertas.'),
  bisagra: z.enum(['izquierda', 'derecha']).optional().describe('Solo puertas: el lado de las bisagras visto desde el lado hacia el que abre.'),
  abreHacia: z.enum(['dentro', 'fuera']).optional().describe('Solo puertas: hacia dónde abre la hoja respecto de la estancia.'),
  alturaSuelo: entero(0, 400).optional().describe('Solo ventanas: cm del suelo al borde de abajo. De serie 90.'),
  abreHaciaDentro: z.boolean().optional().describe('Solo ventanas: si la hoja abre hacia dentro de la estancia.'),
}
const camposDeEstructura = {
  centro: punto.optional().describe('Solo columnas: el centro, en cm.'),
  rotacion: entero(0, 359).optional().describe('Solo columnas: giro en grados, en el sentido de las agujas del reloj.'),
  desde: punto.optional().describe('Solo vigas: un extremo de la viga, en cm.'),
  hasta: punto.optional().describe('Solo vigas: el otro extremo, en cm.'),
  posicion: entero(0, 2000).optional().describe('Solo radiadores: cm desde el extremo `desde` de su pared hasta el borde más cercano del radiador. Al añadir, sin ella va al tramo libre más cercano al centro.'),
  ancho: entero(5, 2000).optional().describe('Cm: de la columna y de la viga (de 5 a 500) o del radiador (de 10 a 2000). De serie 30, 20 y 80.'),
  fondo: entero(1, 500).optional().describe('Cm: de la columna (de 5 a 500) o del radiador (de 1 a 100, lo que sale de la pared). De serie 30 y 10.'),
  canto: entero(1, 400).optional().describe('Solo vigas: cm de alto de la viga. De serie 30.'),
  alto: entero(10, 400).optional().describe('Solo radiadores: cm. De serie 60.'),
  alturaSuelo: entero(0, 400).optional().describe('Solo radiadores: cm del suelo a su base. De serie 15.'),
}

const CAMPOS_DE_ABERTURA = {
  puerta: ['posicion', 'ancho', 'alto', 'hoja', 'bisagra', 'abreHacia'],
  ventana: ['posicion', 'ancho', 'alto', 'alturaSuelo', 'abreHaciaDentro'],
} as const
const CAMPOS_DE_ESTRUCTURA = {
  columna: ['centro', 'ancho', 'fondo', 'rotacion'],
  viga: ['desde', 'hasta', 'ancho', 'canto'],
  radiador: ['posicion', 'ancho', 'alto', 'fondo', 'alturaSuelo'],
} as const
const NOMBRE = { puerta: 'Una puerta', ventana: 'Una ventana', columna: 'Una columna', viga: 'Una viga', radiador: 'Un radiador' } as const

const hayAlgo = (o: object) => Object.values(o).some((v) => v !== undefined)
const sinIndefinidos = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

/** Encadena operaciones del núcleo: la primera que falla corta y su motivo llega al agente. */
function encadenar(doc: DocumentoDiseno, ...pasos: ((d: DocumentoDiseno) => DocumentoDiseno | ResultadoEdicion)[]): DocumentoDiseno | ResultadoEdicion {
  let d = doc
  for (const paso of pasos) {
    const r = paso(d)
    if ('ok' in r) {
      if (!r.ok) return r
      d = r.documento
    } else d = r
  }
  return d
}

function comprobarPared(doc: DocumentoDiseno, n: number): void {
  const total = doc.estancia.planta.length
  if (n >= total) throw new ErrorDeHerramienta(`No existe la pared ${n}: este diseño tiene ${total} paredes, numeradas desde 0 hasta ${total - 1}, en el orden de leer_diseno.`)
}

function comprobarVertice(doc: DocumentoDiseno, n: number): void {
  const total = doc.estancia.planta.length
  if (n >= total) {
    throw new ErrorDeHerramienta(`No existe el vértice ${n}: la planta tiene ${total} vértices, numerados desde 0 hasta ${total - 1} (el vértice n es donde empieza la pared n).`)
  }
}

/** Rechaza los campos que el tipo no tiene, diciendo los que sí. */
function exigirCampos(tipo: keyof typeof NOMBRE, dados: object, permitidos: readonly string[]): void {
  const sobran = Object.entries(dados).filter(([k, v]) => v !== undefined && !permitidos.includes(k)).map(([k]) => k)
  if (sobran.length > 0) {
    throw new ErrorDeHerramienta(`${NOMBRE[tipo]} no tiene ${sobran.length === 1 ? 'el campo' : 'los campos'} ${sobran.map((k) => `«${k}»`).join(', ')}. Campos que admite: ${permitidos.join(', ')}.`)
  }
}

/** Posición que centra un hueco de ese ancho en la pared, sin salirse por el principio. */
/**
 * Sin `posicion` pero con otras medidas, dónde queda la pieza que el núcleo acaba de poner en `doc` con las de serie: con las
 * suyas, en el tramo libre más cercano al centro. undefined si no hay que recolocarla.
 */
function recolocada(doc: DocumentoDiseno, puesta: Abertura | Radiador | undefined, campos: { posicion?: number; ancho?: number; alto?: number; alturaSuelo?: number }): number | undefined {
  const medidas = sinIndefinidos({ ancho: campos.ancho, alto: campos.alto, alturaSuelo: campos.alturaSuelo })
  if (campos.posicion !== undefined || !puesta || !hayAlgo(medidas)) return campos.posicion
  return Math.max(0, posicionLibreEnPared(doc, { ...puesta, ...medidas } as Abertura | Radiador))
}

const idsDe = (doc: DocumentoDiseno) => new Set([...doc.aberturas, ...doc.estructura].map((x) => x.id))
const idNuevo = (antes: Set<string>, despues: DocumentoDiseno) => [...idsDe(despues)].find((id) => !antes.has(id)) ?? ''

function respuesta(editado: DisenoEditado, resto: Record<string, unknown>) {
  return respuestaJson({
    cambiado: editado.cambiado,
    ...(!editado.cambiado && { nota: SIN_CAMBIOS }),
    ...resto,
    ...resumenDeConflictos(editado.documento),
  })
}

const aberturaDe = (doc: DocumentoDiseno, id: string): Abertura => doc.aberturas.find((a) => a.id === id)!
const estructuraDe = (doc: DocumentoDiseno, id: string): Estructura => doc.estructura.find((e) => e.id === id)!

const OPERACIONES = {
  cambiar_longitud: ['pared', 'longitud'],
  mover_vertice: ['vertice', 'x', 'y'],
  partir_pared: ['pared'],
  quitar_vertice: ['vertice'],
} as const

export function registrarEstancia(servidor: McpServer, { api }: Contexto): void {
  servidor.registerTool(
    'editar_estancia',
    {
      title: 'Editar la estancia',
      description: 'Cambia lo que se diga de la estancia, todo de una vez: alto del techo, grosor de las paredes, colores y, si la planta es '
        + 'rectangular, `ancho` (en x) y `largo` (en y). Lo que no se dé no cambia. '
        + 'Para una planta que no es rectangular, editar_planta. Como en el editor, no deja un alto que deje una puerta, ventana o radiador por encima del techo, '
        + 'ni unas medidas con las que no quepan en su pared. '
        + UNIDADES + '`ancho` y `largo` conservan el vértice 0 (donde empieza la pared 0; en una estancia recién creada, la esquina de arriba a la izquierda); '
        + 'las paredes mantienen su número. '
        + 'Colores en #rrggbb. ' + RESPUESTA + 'Trae la `estancia` y las `paredes` numeradas.',
      inputSchema: z.object({
        disenoId,
        alto: entero(200, 400).optional().describe('Alto del techo, en cm (de 200 a 400).'),
        grosorPared: entero(5, 50).optional().describe('Grosor de las paredes, en cm (de 5 a 50).'),
        ancho: entero(100, 2000).optional().describe('Ancho de una estancia rectangular, en cm (de 100 a 2000).'),
        largo: entero(100, 2000).optional().describe('Largo de una estancia rectangular, en cm (de 100 a 2000).'),
        colorParedes: color.optional(),
        colorSuelo: color.optional(),
      }),
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ disenoId, alto, grosorPared, ancho, largo, colorParedes, colorSuelo }) => {
      if (!hayAlgo({ alto, grosorPared, ancho, largo, colorParedes, colorSuelo })) {
        throw new ErrorDeHerramienta('Indica qué cambiar: alto, grosorPared, ancho, largo, colorParedes o colorSuelo.')
      }
      const medidas = sinIndefinidos({ alto, grosorPared })
      const colores = sinIndefinidos({ colorParedes: colorParedes?.toLowerCase(), colorSuelo: colorSuelo?.toLowerCase() })
      const editado = await editar(api, disenoId, (doc) => {
        const { planta } = doc.estancia
        if ((ancho !== undefined || largo !== undefined) && !esRectangular(planta)) {
          throw new ErrorDeHerramienta('La planta de esta estancia no es rectangular, así que no tiene un ancho y un largo que cambiar: usa editar_planta para cambiar sus paredes y esquinas.')
        }
        const caja = cajaPlanta(planta)
        return encadenar(
          doc,
          (d) => (ancho === undefined && largo === undefined ? d
            : redimensionarRectangulo(d, ancho ?? Math.round(caja.maxX - caja.minX), largo ?? Math.round(caja.maxY - caja.minY))),
          (d) => (hayAlgo(medidas) ? editarEstancia(d, medidas) : d),
          (d) => (hayAlgo(colores) ? { ...d, estancia: { ...d.estancia, ...colores } } : d),
        )
      })
      const { tipo: _tipo, planta, ...estancia } = editado.documento.estancia
      return respuesta(editado, { estancia, paredes: resumenDeParedes(planta) })
    },
  )

  servidor.registerTool(
    'editar_planta',
    {
      title: 'Editar la forma de la planta',
      description: 'Cambia la forma de la planta con una de cuatro operaciones, elegida en `operacion`: '
        + '`cambiar_longitud` (necesita `pared` y `longitud`: mueve el final de la pared hasta que mida eso; si la siguiente es perpendicular, la traslada entera), '
        + '`mover_vertice` (necesita `vertice`, `x` e `y`: la esquina pasa a ese punto), '
        + '`partir_pared` (necesita `pared`: añade una esquina en su punto medio, para poder hacer una L), '
        + '`quitar_vertice` (necesita `vertice`: quita esa esquina y une sus dos paredes; no se puede si alguna de ellas tiene puerta, ventana o radiador, ni dejar menos de 3 esquinas). '
        + 'Los parámetros que no son de la operación elegida se rechazan. '
        + UNIDADES + PAREDES + 'El vértice n es donde empieza la pared n (la pared n-1 acaba en él). '
        + 'La planta no puede cruzarse ni dejar paredes de menos de 10 cm, y puertas, ventanas y radiadores tienen que seguir cabiendo en su pared. '
        + '`partir_pared` y `quitar_vertice` RENUMERAN las paredes que vienen detrás (y las puertas, ventanas y radiadores se mueven con su pared): '
        + 'la respuesta trae las `paredes` nuevas y las `aberturas` y la `estructura` con su `pared` ya actualizada. '
        + '`partir_pared` falla si una puerta, ventana o radiador ocupa el punto medio de la pared: muévelo antes con editar_abertura o editar_estructura. '
        + 'Con `mover_vertice` y `cambiar_longitud`, un hueco (puerta, ventana o radiador) cuya pared cambia de inicio pero no de final '
        + 'cambia su `posicion` para seguir donde estaba respecto del extremo que no se mueve. '
        + RESPUESTA
        + 'Las columnas, las vigas y los muebles no se mueven con la planta: revisa los `conflictos` de la respuesta.',
      inputSchema: z.object({
        disenoId,
        operacion: z.enum(['cambiar_longitud', 'mover_vertice', 'partir_pared', 'quitar_vertice']).describe('Qué hacer con la planta.'),
        pared: pared.optional().describe('Número de pared, desde 0. Para cambiar_longitud y partir_pared.'),
        longitud: entero(10, 2000).optional().describe('Nueva longitud de la pared, en cm. Solo para cambiar_longitud.'),
        vertice: entero(0, 1000).optional().describe('Número de esquina, desde 0 (el vértice n es el inicio de la pared n). Para mover_vertice y quitar_vertice.'),
        x: entero(-COORDENADA, COORDENADA).optional().describe('Nueva x de la esquina, en cm. Solo para mover_vertice.'),
        y: entero(-COORDENADA, COORDENADA).optional().describe('Nueva y de la esquina, en cm. Solo para mover_vertice.'),
      }),
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async ({ disenoId, operacion, ...parametros }) => {
      const dados = sinIndefinidos(parametros)
      const toca: readonly string[] = OPERACIONES[operacion]
      const faltan = toca.filter((k) => !(k in dados))
      const sobran = Object.keys(dados).filter((k) => !toca.includes(k))
      if (faltan.length > 0) throw new ErrorDeHerramienta(`Con ${operacion} falta indicar: ${faltan.join(', ')}. Esa operación necesita: ${toca.join(', ')}.`)
      if (sobran.length > 0) throw new ErrorDeHerramienta(`${operacion} no usa: ${sobran.join(', ')}. Esa operación necesita: ${toca.join(', ')}.`)

      const editado = await editar(api, disenoId, (doc) => {
        const { pared, longitud, vertice, x, y } = parametros
        switch (operacion) {
          case 'cambiar_longitud': comprobarPared(doc, pared!); return cambiarLongitudPared(doc, pared!, longitud!)
          case 'partir_pared': comprobarPared(doc, pared!); return partirPared(doc, pared!)
          case 'mover_vertice': comprobarVertice(doc, vertice!); return moverVertice(doc, vertice!, { x: x!, y: y! })
          case 'quitar_vertice': comprobarVertice(doc, vertice!); return quitarVertice(doc, vertice!)
        }
      })
      const { documento } = editado
      return respuesta(editado, { paredes: resumenDeParedes(documento.estancia.planta), aberturas: documento.aberturas, estructura: documento.estructura })
    },
  )

  servidor.registerTool(
    'anadir_abertura',
    {
      title: 'Añadir una puerta o una ventana',
      description: 'Añade una puerta o una ventana a una pared y la guarda. Sin más datos queda centrada en la pared (o en el tramo libre más cercano, si el centro está ocupado) con las medidas de serie; '
        + 'con cualquiera de los campos opcionales queda así de una vez (con otras medidas y sin `posicion`, se coloca igual pero con ellas). '
        + 'Campos de una puerta: posicion, ancho, alto, hoja, bisagra, abreHacia. De una ventana: posicion, ancho, alto, alturaSuelo, abreHaciaDentro. '
        + UNIDADES + PAREDES + POSICION
        + 'Para esto el hueco de serie (82 cm una puerta, 120 una ventana) tiene que caber en la pared, aunque luego se le dé otro ancho: '
        + 'si no cabe («ya no cabría en su pared»), añádela en otra pared más larga y pásala con editar_abertura (`pared`, `posicion`, `ancho`). '
        + 'Una puerta o ventana no puede pasar del techo ni salirse de su pared. ' + RESPUESTA + 'Trae la `abertura` con su `id`.',
      inputSchema: z.object({
        disenoId,
        tipo: z.enum(['puerta', 'ventana']),
        pared: pared.describe('La pared donde va, desde 0 (leer_diseno).'),
        ...camposDeAbertura,
      }),
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async ({ disenoId, tipo, pared, ...campos }) => {
      exigirCampos(tipo, campos, CAMPOS_DE_ABERTURA[tipo])
      let id = ''
      const editado = await editar(api, disenoId, (doc) => {
        comprobarPared(doc, pared)
        const antes = idsDe(doc)
        const r = anadirAbertura(doc, tipo, pared)
        if (!r.ok) return r
        id = idNuevo(antes, r.documento)
        const dados = sinIndefinidos({ ...campos, posicion: recolocada(doc, r.documento.aberturas.find((a) => a.id === id), campos) })
        return hayAlgo(dados) ? editarAbertura(r.documento, id, dados) : r
      })
      return respuesta(editado, { abertura: aberturaDe(editado.documento, id) })
    },
  )

  servidor.registerTool(
    'editar_abertura',
    {
      title: 'Editar una puerta o una ventana',
      description: 'Cambia lo que se diga de una puerta o una ventana (su `id` sale en leer_diseno); lo que no se dé no cambia. '
        + 'Campos de una puerta: pared, posicion, ancho, alto, hoja, bisagra, abreHacia. De una ventana: pared, posicion, ancho, alto, alturaSuelo, abreHaciaDentro. '
        + 'Con `pared` la pasa a otra pared: da también la `posicion`, o se queda la que tenía. '
        + UNIDADES + PAREDES + POSICION + 'Una puerta o ventana no puede pasar del techo ni salirse de su pared. ' + RESPUESTA + 'Trae la `abertura`.',
      inputSchema: z.object({
        disenoId,
        aberturaId: z.string().describe('El id de la puerta o ventana (el que da leer_diseno).'),
        pared: pared.optional().describe('Pasarla a esta pared, desde 0.'),
        ...camposDeAbertura,
      }),
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ disenoId, aberturaId, ...cambios }) => {
      if (!hayAlgo(cambios)) throw new ErrorDeHerramienta('Indica qué cambiar: pared, posicion, ancho, alto, hoja, bisagra, abreHacia, alturaSuelo o abreHaciaDentro.')
      const editado = await editar(api, disenoId, (doc) => {
        const a = doc.aberturas.find((x) => x.id === aberturaId)
        if (!a) {
          throw new ErrorDeHerramienta(doc.estructura.some((e) => e.id === aberturaId)
            ? `«${aberturaId}» es una pieza de estructura, no una puerta ni una ventana: usa editar_estructura.`
            : `No hay ninguna abertura «${aberturaId}» en este diseño. Los ids de las puertas y ventanas salen en leer_diseno.`)
        }
        exigirCampos(a.tipo, cambios, ['pared', ...CAMPOS_DE_ABERTURA[a.tipo]])
        if (cambios.pared !== undefined) comprobarPared(doc, cambios.pared)
        return editarAbertura(doc, a.id, sinIndefinidos(cambios))
      })
      return respuesta(editado, { abertura: aberturaDe(editado.documento, aberturaId) })
    },
  )

  servidor.registerTool(
    'anadir_estructura',
    {
      title: 'Añadir una columna, una viga o un radiador',
      description: 'Añade una columna, una viga o un radiador y lo guarda. Sin más datos, una columna y una viga quedan dentro de la planta (la viga cruza de pared a pared) '
        + 'y un radiador centrado en su pared (o en el tramo libre más cercano), con las medidas de serie; con cualquiera de los campos opcionales queda así de una vez. '
        + 'Campos de una columna: centro, ancho, fondo, rotacion. De una viga: desde, hasta, ancho, canto. De un radiador: posicion, ancho, alto, fondo, alturaSuelo. '
        + '`pared` es obligatoria en un radiador y no vale para una columna ni una viga. '
        + UNIDADES + PAREDES + POSICION
        + 'El radiador de serie (80 cm) tiene que caber en su pared, aunque luego se le dé otro ancho: si no cabe («ya no cabría en su pared»), '
        + 'añádelo en otra pared más larga y pásalo con editar_estructura (`pared`, `posicion`, `ancho`). '
        + RESPUESTA + 'Trae la `estructura` con su `id`.',
      inputSchema: z.object({
        disenoId,
        tipo: z.enum(['columna', 'viga', 'radiador']),
        pared: pared.optional().describe('Solo radiadores: la pared donde va, desde 0.'),
        ...camposDeEstructura,
      }),
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async ({ disenoId, tipo, pared, ...campos }) => {
      if (tipo === 'radiador' && pared === undefined) throw new ErrorDeHerramienta('Un radiador va en una pared: indica `pared` (las paredes se numeran desde 0, como en leer_diseno).')
      if (tipo !== 'radiador' && pared !== undefined) throw new ErrorDeHerramienta(`${NOMBRE[tipo]} no se pone en una pared: `+ '`pared` solo vale para el radiador.')
      exigirCampos(tipo, campos, CAMPOS_DE_ESTRUCTURA[tipo])
      let id = ''
      const editado = await editar(api, disenoId, (doc) => {
        if (pared !== undefined) comprobarPared(doc, pared)
        const antes = idsDe(doc)
        const r = anadirEstructura(doc, tipo, pared)
        if (!r.ok) return r
        id = idNuevo(antes, r.documento)
        const radiador = r.documento.estructura.find((x): x is Radiador => x.id === id && x.tipo === 'radiador')
        const dados = sinIndefinidos({ ...campos, posicion: recolocada(doc, radiador, campos) })
        return hayAlgo(dados) ? editarEstructura(r.documento, id, dados) : r
      })
      return respuesta(editado, { estructura: estructuraDe(editado.documento, id) })
    },
  )

  servidor.registerTool(
    'editar_estructura',
    {
      title: 'Editar una columna, una viga o un radiador',
      description: 'Cambia lo que se diga de una columna, una viga o un radiador (su `id` sale en leer_diseno); lo que no se dé no cambia. '
        + 'Campos de una columna: centro, ancho, fondo, rotacion. De una viga: desde, hasta, ancho, canto. De un radiador: pared, posicion, ancho, alto, fondo, alturaSuelo. '
        + UNIDADES + PAREDES + POSICION + 'Un radiador no puede pasar del techo ni salirse de su pared. ' + RESPUESTA + 'Trae la `estructura`.',
      inputSchema: z.object({
        disenoId,
        estructuraId: z.string().describe('El id de la columna, viga o radiador (el que da leer_diseno).'),
        pared: pared.optional().describe('Solo radiadores: pasarlo a esta pared, desde 0.'),
        ...camposDeEstructura,
      }),
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ disenoId, estructuraId, ...cambios }) => {
      if (!hayAlgo(cambios)) throw new ErrorDeHerramienta('Indica qué cambiar: centro, rotacion, desde, hasta, pared, posicion, ancho, fondo, canto, alto o alturaSuelo.')
      const editado = await editar(api, disenoId, (doc) => {
        const e = doc.estructura.find((x) => x.id === estructuraId)
        if (!e) {
          throw new ErrorDeHerramienta(doc.aberturas.some((a) => a.id === estructuraId)
            ? `«${estructuraId}» es una puerta o una ventana, no una pieza de estructura: usa editar_abertura.`
            : `No hay ninguna pieza de estructura «${estructuraId}» en este diseño. Los ids de las columnas, vigas y radiadores salen en leer_diseno.`)
        }
        exigirCampos(e.tipo, cambios, e.tipo === 'radiador' ? ['pared', ...CAMPOS_DE_ESTRUCTURA.radiador] : CAMPOS_DE_ESTRUCTURA[e.tipo])
        if (cambios.pared !== undefined) comprobarPared(doc, cambios.pared)
        return editarEstructura(doc, e.id, sinIndefinidos(cambios))
      })
      return respuesta(editado, { estructura: estructuraDe(editado.documento, estructuraId) })
    },
  )

  servidor.registerTool(
    'quitar_de_estancia',
    {
      title: 'Quitar una puerta, ventana o pieza de estructura',
      description: 'Quita del diseño una puerta, una ventana, una columna, una viga o un radiador por su `id` (el que da leer_diseno). '
        + 'Si no existe, no guarda nada y lo dice. No quita muebles: para eso, quitar_elementos. '
        + 'Devuelve lo quitado (id y tipo), `cambiado` y los `conflictos` que quedan. ' + CONFLICTOS_CON_TOPE,
      inputSchema: z.object({ disenoId, id: z.string().describe('El id de la abertura o de la pieza de estructura (leer_diseno).') }),
      annotations: { destructiveHint: true, openWorldHint: false },
    },
    async ({ disenoId, id }) => {
      let quitado = { id, tipo: '' }
      const editado = await editar(api, disenoId, (doc) => {
        const pieza = doc.aberturas.find((a) => a.id === id) ?? doc.estructura.find((e) => e.id === id)
        if (!pieza) {
          throw new ErrorDeHerramienta(doc.elementos.some((e) => e.id === id)
            ? `«${id}» es un mueble, no una puerta, ventana o pieza de estructura: usa quitar_elementos.`
            : `No hay ninguna abertura ni pieza de estructura «${id}» en este diseño. Los ids salen en leer_diseno.`)
        }
        quitado = { id, tipo: pieza.tipo }
        return quitarDeEstancia(doc, id)
      })
      return respuesta(editado, { quitado })
    },
  )
}
