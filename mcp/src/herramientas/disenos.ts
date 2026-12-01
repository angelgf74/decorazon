import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import {
  catalogoBase, documentoNuevo, ESQUINAS, MARGEN_ENTRANTE_CM, serializarDocumento, validarDocumento,
  type DocumentoDiseno, type FormaDePlanta,
} from '../../../web/src/nucleo/index'
import type { components } from '../../../web/src/api/esquema'
import { ErrorDeHerramienta, exigir } from '../api'
import type { Contexto } from '../contexto'
import { abrirDiseno, editar, exigirIdDeDiseno, sinNoEncontrado, type DisenoAbierto } from '../diseno'
import { resumenDeDiseno } from '../resumen'
import { respuestaDeTexto, respuestaJson } from './respuesta'

type DisenoDeLaApi = components['schemas']['RespuestaDeDiseno']

const LONGITUD_MAXIMA_DEL_NOMBRE = 100
const ERRORES_A_LA_VISTA = 5
// Los límites del formulario «Nueva estancia» de la web.
const MEDIDA_MINIMA_CM = 100
const MEDIDA_MAXIMA_CM = 2000
const ALTO_MINIMO_CM = 200
const ALTO_MAXIMO_CM = 400

const NO_SE_SABE_SI_SE_CREO = 'No se sabe si se ha creado el diseño: Decorazon no ha respondido a tiempo o se ha cortado la conexión. '
  + 'Mira con listar_disenos si existe antes de repetirlo, para no crearlo dos veces.'
const NO_SE_SABE_SI_SE_RECUPERO = 'No se sabe si se ha recuperado la versión anterior: Decorazon no ha respondido a tiempo o se ha cortado la conexión. '
  + 'Lee el diseño antes de repetirlo: recuperar dos veces vuelve a la versión de antes.'
const SIN_VERSION_ANTERIOR = 'Este diseño no tiene una versión anterior que recuperar.'
const HA_CAMBIADO = 'El diseño ha cambiado mientras tanto y no se ha recuperado nada: puede que se esté editando en la web. '
  + 'Léelo de nuevo y repite la operación.'

const id = z.string().describe('El id del diseño (el que da listar_disenos).')
const nombre = z.string().trim().min(1).max(LONGITUD_MAXIMA_DEL_NOMBRE).describe(`El nombre del diseño, de 1 a ${LONGITUD_MAXIMA_DEL_NOMBRE} caracteres.`)
const tipoEstancia = z.enum(['dormitorio', 'salon', 'cocina', 'despacho', 'bano'])

/** Lo que cuesta no saber si una operación que crea o intercambia algo llegó a hacerse: no se puede repetir a ciegas. */
async function sinCerteza<T>(operacion: Promise<T>, aviso: string): Promise<T> {
  try {
    return await operacion
  } catch {
    throw new ErrorDeHerramienta(aviso)
  }
}

/** Un diseño de la API, con su contenido validado. */
function abiertoDe(r: DisenoDeLaApi): DisenoAbierto {
  const v = validarDocumento(r.contenido)
  if (!v.valido) throw new ErrorDeHerramienta('El diseño guardado no tiene un formato válido y no se puede leer desde aquí.')
  return { id: r.id, nombre: r.nombre, tipoEstancia: v.documento.estancia.tipo, documento: v.documento, version: String(r.version) }
}

/** El contenido tal como viaja: el JSON de `serializarDocumento`, con los números redondeados, igual que manda la web. */
const contenidoParaEnviar = (doc: DocumentoDiseno) => JSON.parse(serializarDocumento(doc)) as Record<string, never>

async function crearEnLaApi(contexto: Contexto, nombreDelDiseno: string, doc: DocumentoDiseno) {
  const body = { nombre: nombreDelDiseno, tipoEstancia: doc.estancia.tipo, contenido: contenidoParaEnviar(doc) }
  const creado = exigir(await sinCerteza(contexto.api.POST('/disenos', { body }), NO_SE_SABE_SI_SE_CREO))
  return respuestaJson(resumenDeDiseno(abiertoDe(creado), contexto.urlDeWeb))
}

/** `forma` de `crear_diseno`: o rectángulo, o L con los dos entrantes. Lo que la web recorta en silencio aquí se rechaza. */
function formaDe(e: { ancho: number; largo: number; entranteAncho?: number; entranteLargo?: number; esquina?: (typeof ESQUINAS)[number] }): FormaDePlanta {
  const { ancho, largo, entranteAncho, entranteLargo, esquina } = e
  if (entranteAncho === undefined && entranteLargo === undefined) {
    if (esquina !== undefined) throw new ErrorDeHerramienta('`esquina` solo vale para una estancia en L: indica también entranteAncho y entranteLargo.')
    return { forma: 'rectangulo' }
  }
  if (entranteAncho === undefined || entranteLargo === undefined) {
    throw new ErrorDeHerramienta('Para una estancia en L hacen falta los dos: entranteAncho y entranteLargo.')
  }
  for (const [campo, valor, medida] of [['entranteAncho', entranteAncho, ancho], ['entranteLargo', entranteLargo, largo]] as const) {
    if (valor < MARGEN_ENTRANTE_CM || valor > medida - MARGEN_ENTRANTE_CM) {
      throw new ErrorDeHerramienta(`${campo} debe estar entre ${MARGEN_ENTRANTE_CM} y ${medida - MARGEN_ENTRANTE_CM} cm (a cada lado del entrante tiene que quedar al menos ${MARGEN_ENTRANTE_CM} cm).`)
    }
  }
  return { forma: 'ele', entranteAncho, entranteLargo, esquina: esquina ?? 'abajo-derecha' }
}

/** El documento de `importar_diseno`: un objeto o su texto JSON, validado y con tipos de mueble que existen en el catálogo. */
function documentoImportado(entrada: string | Record<string, unknown>): DocumentoDiseno {
  let crudo: unknown = entrada
  if (typeof entrada === 'string') {
    try {
      crudo = JSON.parse(entrada)
    } catch {
      throw new ErrorDeHerramienta('El documento no es un JSON válido.')
    }
  }
  const v = validarDocumento(crudo)
  if (!v.valido) {
    const resto = v.errores.length - ERRORES_A_LA_VISTA
    const errores = v.errores.slice(0, ERRORES_A_LA_VISTA).join('; ') + (resto > 0 ? `; y ${resto} más` : '')
    throw new ErrorDeHerramienta(`El documento no es válido y no se ha guardado nada: ${errores}.`)
  }
  // `validarDocumento` no mira el catálogo: un tipo que no existe se guardaría y el editor no sabría pintarlo.
  const desconocidos = [...new Set(v.documento.elementos.map((e) => e.tipo).filter((tipo) => !catalogoBase.has(tipo)))]
  if (desconocidos.length > 0) {
    throw new ErrorDeHerramienta(`El documento tiene muebles de un tipo que no existe en el catálogo (${desconocidos.join(', ')}) y no se ha guardado nada.`)
  }
  return v.documento
}

export function registrarDisenos(servidor: McpServer, contexto: Contexto): void {
  const { api, urlDeWeb } = contexto

  servidor.registerTool(
    'listar_disenos',
    {
      title: 'Listar mis diseños',
      description: 'Lista los diseños de la cuenta (hasta 100), con su id, nombre, tipo de estancia, versión, fechas y, si se comparte, la dirección '
        + 'del enlace público (`enlaceCompartido`). No trae su contenido: para verlo, usa leer_diseno con el id.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const resumenes = exigir(await api.GET('/disenos'))
      const disenos = resumenes.map((d) => ({
        id: d.id, nombre: d.nombre, tipoEstancia: d.tipoEstancia, version: d.version,
        fechaDeCreacion: d.fechaDeCreacion, fechaDeModificacion: d.fechaDeModificacion,
        enlaceCompartido: d.enlace === null ? null : `${urlDeWeb}/compartido/${encodeURIComponent(d.enlace)}`,
      }))
      return respuestaJson({ total: disenos.length, disenos })
    },
  )

  servidor.registerTool(
    'leer_diseno',
    {
      title: 'Leer un diseño',
      description: 'Lee un diseño y devuelve su contenido: la estancia, las paredes, las aberturas (puertas y ventanas), la estructura (columnas, vigas, radiadores), '
        + 'los muebles y los avisos de conflicto que enseña el editor. '
        + 'Unidades: todas las medidas están en cm; x crece hacia la derecha e y hacia abajo; los giros (`rotacion`) son en grados. '
        + 'La `posicion` de un mueble es su centro. '
        + 'Las paredes van numeradas desde 0: la pared n va del vértice n de la planta al siguiente, y ese número es el `pared` de aberturas y radiadores. '
        + 'La `posicion` de una abertura o de un radiador se mide a lo largo de su pared, desde el extremo `desde` de esa pared hasta el borde más cercano del hueco. '
        + 'Los `ids` de un conflicto son los de los elementos implicados (el primero es al que se atribuye) y pueden llevar `pared:<n>`, que es la pared n. '
        + '`abrirEnLaWeb` es la dirección del diseño en el editor.',
      inputSchema: z.object({ id }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => respuestaJson(resumenDeDiseno(await abrirDiseno(api, id), urlDeWeb)),
  )

  servidor.registerTool(
    'crear_diseno',
    {
      title: 'Crear un diseño',
      description: 'Crea un diseño nuevo con una estancia vacía (sin muebles, puertas ni ventanas) y devuelve su resumen, con el id. '
        + 'Tipos de estancia: dormitorio, salon, cocina, despacho o bano. Medidas en cm: `ancho` y `largo` de 100 a 2000, `alto` de 200 a 400. '
        + 'Por defecto la estancia es un rectángulo con la esquina superior izquierda en (0, 0), x a la derecha e y hacia abajo. '
        + 'Para una estancia en L indica `entranteAncho` y `entranteLargo` (de 50 cm a la medida menos 50): el tamaño del rectángulo que se le quita a una esquina; '
        + '`esquina` dice cuál (arriba-izquierda, arriba-derecha, abajo-izquierda o abajo-derecha; por defecto abajo-derecha). '
        + 'Se admiten 100 diseños por cuenta.',
      inputSchema: z.object({
        nombre,
        tipoEstancia,
        ancho: z.int().min(MEDIDA_MINIMA_CM).max(MEDIDA_MAXIMA_CM).describe('Ancho de la estancia, en cm (el lado a lo largo de x).'),
        largo: z.int().min(MEDIDA_MINIMA_CM).max(MEDIDA_MAXIMA_CM).describe('Largo de la estancia, en cm (el lado a lo largo de y).'),
        alto: z.int().min(ALTO_MINIMO_CM).max(ALTO_MAXIMO_CM).describe('Alto del techo, en cm.'),
        entranteAncho: z.int().optional().describe('Solo para una L: lo que mide a lo ancho (x) el rectángulo que se quita de la esquina, en cm.'),
        entranteLargo: z.int().optional().describe('Solo para una L: lo que mide a lo largo (y) el rectángulo que se quita de la esquina, en cm.'),
        esquina: z.enum(ESQUINAS).optional().describe('Solo para una L: la esquina de la que se quita el rectángulo.'),
      }),
      annotations: { openWorldHint: false },
    },
    async (e) => crearEnLaApi(contexto, e.nombre, documentoNuevo(e.tipoEstancia, e.ancho, e.largo, e.alto, formaDe(e))),
  )

  servidor.registerTool(
    'renombrar_diseno',
    {
      title: 'Renombrar un diseño',
      description: 'Cambia el nombre de un diseño sin tocar su contenido. Devuelve el diseño con su versión nueva; `cambiado: false` si ya se llamaba así.',
      inputSchema: z.object({ id, nombre }),
      annotations: { idempotentHint: true, openWorldHint: false },
    },
    async ({ id, nombre }) => {
      const { documento: _documento, tipoEstancia, ...diseno } = await editar(api, id, (doc) => doc, { nombre })
      return respuestaJson({ ...diseno, tipoEstancia, version: Number(diseno.version) })
    },
  )

  servidor.registerTool(
    'duplicar_diseno',
    {
      title: 'Duplicar un diseño',
      description: 'Crea una copia del diseño con el nombre «<nombre> (copia)», sin enlace para compartir. Devuelve el id de la copia. Se admiten 100 diseños por cuenta.',
      inputSchema: z.object({ id }),
      annotations: { openWorldHint: false },
    },
    async ({ id }) => {
      exigirIdDeDiseno(id)
      const copia = exigir(sinNoEncontrado(await sinCerteza(api.POST('/disenos/{id}/duplicar', { params: { path: { id } } }), NO_SE_SABE_SI_SE_CREO)))
      return respuestaJson({ id: copia.id, nombre: copia.nombre, tipoEstancia: copia.tipoEstancia, version: copia.version, abrirEnLaWeb: `${urlDeWeb}/disenos/${copia.id}` })
    },
  )

  servidor.registerTool(
    'borrar_diseno',
    {
      title: 'Borrar un diseño',
      description: 'Borra un diseño para siempre, con su enlace para compartir y su versión anterior. No se puede deshacer: hazlo solo si la persona lo ha pedido '
        + 'para ese diseño. Si hay duda, antes de borrar exportar_diseno da una copia que se puede conservar.',
      inputSchema: z.object({ id }),
      annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      exigirIdDeDiseno(id)
      exigir(sinNoEncontrado(await api.DELETE('/disenos/{id}', { params: { path: { id } } })))
      return respuestaJson({ id, borrado: true })
    },
  )

  servidor.registerTool(
    'exportar_diseno',
    {
      title: 'Exportar un diseño',
      description: 'Devuelve el contenido del diseño como JSON: el mismo fichero que «Descargar diseño» en el editor (medidas en cm, giros en grados). '
        + 'Sirve de copia de seguridad y se puede volver a crear con importar_diseno. Para entender un diseño, mejor leer_diseno, que lo resume.',
      inputSchema: z.object({ id }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => respuestaDeTexto(serializarDocumento((await abrirDiseno(api, id)).documento)),
  )

  servidor.registerTool(
    'importar_diseno',
    {
      title: 'Importar un diseño',
      description: 'Crea un diseño nuevo a partir de un documento en el formato de exportar_diseno (el de los ficheros `.decorazon.json`). '
        + '`documento` es el objeto JSON, o su texto. Se comprueba entero (formato, medidas y tipos de mueble del catálogo) y, si algo no vale, '
        + 'no se guarda nada y el error dice qué corregir. Devuelve el resumen del diseño creado, con su id. Se admiten 100 diseños por cuenta.',
      inputSchema: z.object({
        nombre,
        documento: z.union([z.record(z.string(), z.unknown()), z.string()]).describe('El documento del diseño, como objeto JSON o como texto JSON.'),
      }),
      annotations: { openWorldHint: false },
    },
    async (e) => crearEnLaApi(contexto, e.nombre, documentoImportado(e.documento)),
  )

  servidor.registerTool(
    'recuperar_version_anterior',
    {
      title: 'Recuperar la versión anterior',
      description: 'Vuelve a la copia que Decorazon guarda de antes de la última sobrescritura del diseño. Lo que hay ahora pasa a ser la copia, '
        + 'así que repetirla deshace el cambio. Devuelve el resumen del diseño recuperado. Si el diseño no tiene versión anterior, no hace nada.',
      inputSchema: z.object({ id }),
      annotations: { openWorldHint: false },
    },
    async ({ id }) => {
      // La versión que se tiene abierta viaja en If-Match: si el diseño cambia entretanto, no se pisa.
      const abierto = await abrirDiseno(api, id)
      const r = await sinCerteza(
        api.POST('/disenos/{id}/version-anterior/recuperar', { params: { path: { id }, header: { 'If-Match': `"${abierto.version}"` } } }),
        NO_SE_SABE_SI_SE_RECUPERO,
      )
      // El diseño existe (acaba de leerse): un 404 es que no hay copia.
      if (r.response.status === 404) throw new ErrorDeHerramienta(SIN_VERSION_ANTERIOR)
      if (r.response.status === 412) throw new ErrorDeHerramienta(HA_CAMBIADO)
      return respuestaJson(resumenDeDiseno(abiertoDe(exigir(r)), urlDeWeb))
    },
  )
}
