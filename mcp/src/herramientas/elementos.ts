import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import {
  anadirElemento, bloquearElemento, cambiarTipo, catalogoBase, desplazarElemento, desvincularTienda, duplicarElemento, editarElemento,
  esFechaPrecio, esPrecio, IMAN_CM, LIMITE_NOMBRE_ELEMENTO, LIMITES_TIENDA, limpiarUrl, MATERIALES_DE_ZONA, moverElemento, quitarElemento,
  renombrarElemento, sePuedeVoltear, vincularTienda, voltearElemento,
  type DocumentoDiseno, type Elemento, type Medidas, type OrigenTienda,
} from '../../../web/src/nucleo/index'
import { ErrorDeHerramienta } from '../api'
import type { Contexto } from '../contexto'
import { editar, type DisenoEditado } from '../diseno'
import { CONFLICTOS_CON_TOPE, resumenDeConflictos, resumenDeElemento, type ResumenDeElemento } from '../resumen'
import { comprobarCambios, comprobarDependientes, tieneLadoQueVoltear, tipoDelCatalogo, type CambiosDeTipo } from '../tipos'
import { respuestaJson } from './respuesta'

/*
 * Muebles y decoración de un diseño. Cada herramienta compone su cambio con las operaciones del editor (`web/src/nucleo`)
 * y lo guarda con `editar`: un solo PUT por llamada. Lo que el núcleo ya ajusta (imán, medidas y giro redondeados,
 * nombre recortado, altura que no cabe bajo el techo) se deja hacer; lo que aceptaría en silencio y dejaría un mueble
 * raro lo rechaza antes `tipos.ts`, sin guardar.
 */

const UNIDADES = 'Unidades: cm; x crece hacia la derecha e y hacia abajo, como en leer_diseno. '
  + '`x` e `y` son el centro del mueble (su `posicion` en leer_diseno). '
// El giro lo redondean y normalizan `imantar` y `editarElemento` (normalizarGiro(Math.round(…))).
const GIRO = '`rotacion` va en grados enteros (se redondea), en el sentido de las agujas del reloj en el plano, y se guarda entre 0 y 359: '
  + 'con 0 el frente del mueble mira hacia abajo (y creciente) y su trasera hacia arriba, así que va contra la pared de arriba; con 90 el frente '
  + 'mira a la izquierda (trasera contra la pared de la derecha), con 180 hacia arriba y con 270 a la derecha. '
  + '`ancho` se mide a lo largo del frente y `fondo` de delante atrás. '
// Lo que hace `imantar` (web/src/nucleo/edicion/iman.ts): con un giro de 90 en 90 cualquier pared vale y el mueble se
// alinea con ella; con otro giro, solo las que quedan a 5° o menos (DESVIO_LIBRE). Luego muebles y columnas o vigas.
const IMAN = `Con el imán (como al soltar un mueble en el editor): si queda a ${IMAN_CM} cm o menos de una pared (o metido en ella hasta ${IMAN_CM} cm), `
  + 'se pega a ella y su giro se ajusta para quedar paralelo a esa pared, siempre que el giro sea de 90 en 90 (en una pared oblicua, el mueble gira '
  + 'con ella) o que le falten 5° o menos para ser paralelo; si el giro no es de 90 en 90 y se aleja más de 5° de las paredes, ni se pega ni se endereza. '
  + `En una esquina se pega también a la otra pared si la tiene a ${IMAN_CM} cm o menos. Por los lados que no quedan contra una pared, se arrima `
  + `a un mueble alineado con él (sus giros difieren en un múltiplo de 90°) que tenga a ${IMAN_CM} cm o menos, o a una columna o viga igual de cerca, `
  + `y si choca con una columna o viga se aparta lo justo (hasta ${IMAN_CM} cm) si así deja de chocar. Por eso la posición y el giro guardados `
  + 'pueden diferir de los pedidos: la respuesta trae los de verdad. '
const RESPUESTA = 'Devuelve el elemento como queda (con su `id`), `cambiado` (false si ya estaba así: entonces no se guarda) y los `conflictos` '
  + 'de todo el diseño tras el cambio, cada uno con su `tipo` (como `fueraDeEstancia` o `solape`), su `gravedad`, su `mensaje` y los `ids` implicados: '
  + `un mueble que se sale de la estancia o pisa a otro se guarda igual, como en el editor, y aparece ahí. ${CONFLICTOS_CON_TOPE} `
const ANTES_VER_TIPO = 'Antes conviene llamar a ver_tipo para saber qué medidas, variantes, colores y materiales admite el tipo.'

const SIN_CAMBIOS = 'No ha cambiado nada: el elemento ya estaba así, y no se ha guardado.'
const YA_ESTABA_AHI = 'No ha cambiado nada: el elemento ya estaba ahí y con ese giro, y no se ha guardado.'
const SIN_LADO = 'No ha cambiado nada: el mueble no tiene ahora ningún lado elegido (izquierda o derecha) que cambiar, y no se ha guardado.'
const MEDIDAS_DE_TIENDA = 'No se ha guardado: las medidas de un mueble de tienda (también las extra) son las de su producto. '
  + 'Para cambiarlas, pasa `producto` junto con las `medidas` o `medidasExtra`; para volver a un mueble genérico, `sinProducto: true`.'

/** Un margen generoso: ninguna estancia llega ahí, y así ningún número sale con exponente en el JSON (la API lo rechaza). */
const TOPE_CM = 100_000
const coordenada = z.number().min(-TOPE_CM).max(TOPE_CM)
const longitud = z.number().min(0).max(TOPE_CM)
const giro = z.number().min(-360).max(360)
/** Un id de tipo: corto, para que buscar parecidos no tenga que comparar un texto enorme con todo el catálogo. */
const idDeTipo = z.string().min(1).max(100)

const disenoId = z.string().describe('El id del diseño (el que da listar_disenos).')
const elementoId = z.string().describe('El id del elemento (el que da leer_diseno).')
const medidas = z.strictObject({
  ancho: longitud.optional(),
  fondo: longitud.optional(),
  alto: longitud.optional(),
}).describe('Medidas en cm, cada una dentro del rango del tipo (ver_tipo); las que no se den no cambian.')
const medidasExtra = z.record(z.string(), longitud)
  .describe('Medidas propias del tipo por su clave, en cm, dentro de su rango (solo los tipos que las tienen, como el armario esquinero; ver_tipo): '
    + '{ "anchoAla": 40, "huecoAncho": 20 }. Las que no se den no cambian.')
const variantes = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
  .describe('Variantes por su clave, con un valor de los que da ver_tipo y con su tipo (texto, número o sí/no): { "chaise": "izquierda", "plazas": 2 }.')
const colores = z.record(z.string(), z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Un color se escribe #rrggbb, como #7d8a7a.'))
  .describe('Color de cada zona por su clave (ver_tipo), en #rrggbb: { "tapizado": "#7d8a7a" }.')
const materiales = z.record(z.string(), z.enum(MATERIALES_DE_ZONA))
  .describe('Material de cada zona que deje elegirlo (las que traen `materiales` en ver_tipo): { "patas": "metal" }.')
const nombre = z.string().describe(`Nombre propio del elemento, como «Sofá de Ana», hasta ${LIMITE_NOMBRE_ELEMENTO} caracteres (lo que pase se corta).`)
const producto = z.strictObject({
  proveedor: z.string().trim().min(1).max(LIMITES_TIENDA.proveedor).describe('La tienda, como IKEA o Leroy Merlin.'),
  nombre: z.string().trim().min(1).max(LIMITES_TIENDA.nombre).describe('El nombre del producto.'),
  referencia: z.string().trim().max(LIMITES_TIENDA.referencia).optional().describe('La referencia del producto en la tienda.'),
  url: z.string().optional().describe('La página del producto (http o https; sin esquema se toma https).'),
  precio: z.number().min(0).max(LIMITES_TIENDA.precio).optional().describe('En euros, con dos decimales como mucho.'),
  fechaPrecio: z.string().optional().describe('AAAA-MM-DD en que se vio el precio; sin ella, hoy (en España). Solo junto a un precio.'),
})

const colorEnMinusculas = (c?: Record<string, string>) => c && Object.fromEntries(Object.entries(c).map(([zona, color]) => [zona, color.toLowerCase()]))

/** AAAA-MM-DD de hoy en Madrid: el formulario de la web pone la fecha local de quien lo usa, y quien lo usa está en España. */
function hoyEnEspana(): string {
  const partes = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)!.value
  return `${parte('year')}-${parte('month')}-${parte('day')}`
}

function elementoDe(doc: DocumentoDiseno, id: string): Elemento {
  const e = doc.elementos.find((x) => x.id === id)
  if (!e) throw new ErrorDeHerramienta(`No hay ningún elemento «${id}» en este diseño. Los ids de los elementos salen en leer_diseno.`)
  return e
}

/** Lo que devuelve una herramienta que edita un elemento: cómo queda (y, si se da, cómo estaba), si se ha guardado y los conflictos. */
function respuestaDeElemento(editado: DisenoEditado, id: string, nota: string = SIN_CAMBIOS, antes?: ResumenDeElemento) {
  return respuestaJson({
    cambiado: editado.cambiado,
    ...(!editado.cambiado && { nota }),
    elemento: resumenDeElemento(elementoDe(editado.documento, id)),
    ...(antes && { antes }),
    ...resumenDeConflictos(editado.documento),
  })
}

/** Lo de bloquear que el núcleo no dice: devuelve el mismo documento y la herramienta tiene que contar por qué. */
function siEstaBloqueado(editado: DisenoEditado, id: string): void {
  const e = elementoDe(editado.documento, id)
  if (!editado.cambiado && e.bloqueado) {
    throw new ErrorDeHerramienta(`El elemento «${resumenDeElemento(e).nombre}» está bloqueado; desbloquéalo con editar_elemento (bloqueado: false) antes de moverlo.`)
  }
}

/** El giro libre (no de 90 en 90) se conserva al imantar, como al arrastrar en el editor un mueble girado. */
const giroLibre = (grados: number) => Math.round(grados) % 90 !== 0

/** El producto tal como lo guarda el editor: la dirección limpia y el precio con su fecha. */
function origenDe(p: z.infer<typeof producto>): OrigenTienda {
  let url: string | undefined
  if (p.url !== undefined && p.url.trim() !== '') {
    url = limpiarUrl(p.url) ?? undefined
    if (url === undefined) throw new ErrorDeHerramienta('La dirección del producto no vale: tiene que ser una página web (http o https).')
  }
  if (p.precio !== undefined && !esPrecio(p.precio)) throw new ErrorDeHerramienta('El precio va en euros, de 0 a 1.000.000, con dos decimales como mucho.')
  if (p.fechaPrecio !== undefined && p.precio === undefined) throw new ErrorDeHerramienta('fechaPrecio solo va junto a un precio.')
  if (p.fechaPrecio !== undefined && !esFechaPrecio(p.fechaPrecio)) throw new ErrorDeHerramienta('fechaPrecio es una fecha AAAA-MM-DD, como 2026-12-01.')
  return {
    tipo: 'tienda', proveedor: p.proveedor, nombre: p.nombre,
    ...(p.referencia && { referencia: p.referencia }),
    ...(url && { url }),
    ...(p.precio !== undefined && { precio: p.precio, fechaPrecio: p.fechaPrecio ?? hoyEnEspana() }),
  }
}

const hayAlgo = (o: object) => Object.values(o).some((v) => v !== undefined)

export function registrarElementos(servidor: McpServer, { api }: Contexto): void {
  servidor.registerTool(
    'anadir_elemento',
    {
      title: 'Añadir un mueble',
      description: 'Añade un mueble o un elemento de decoración del catálogo al diseño, en (x, y), y lo guarda. '
        + 'Con `rotacion`, `medidas`, `medidasExtra`, `variantes`, `colores` o `nombre` lo deja así de una vez; lo que no se dé, como en el catálogo. '
        + UNIDADES + GIRO + IMAN + RESPUESTA + ANTES_VER_TIPO,
      inputSchema: z.object({
        disenoId,
        tipo: idDeTipo.describe('El id del tipo, como «sofa» (los da buscar_en_catalogo).'),
        x: coordenada.describe('Centro del mueble, en cm desde el origen hacia la derecha.'),
        y: coordenada.describe('Centro del mueble, en cm desde el origen hacia abajo.'),
        rotacion: giro.optional().describe('Giro en grados, en el sentido de las agujas del reloj, de -360 a 360; 0 por defecto (el frente mira hacia abajo).'),
        medidas: medidas.optional(),
        medidasExtra: medidasExtra.optional(),
        variantes: variantes.optional(),
        colores: colores.optional(),
        nombre: nombre.optional(),
      }),
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async ({ disenoId, tipo, x, y, rotacion = 0, medidas, medidasExtra, variantes, colores, nombre }) => {
      const def = tipoDelCatalogo(tipo)
      comprobarCambios(def, { medidas, medidasExtra, variantes, colores })
      let id = ''
      // Se coloca, se le dan forma y colores y se vuelve a colocar donde se pidió, ya con su forma y su giro: lo que
      // decide el imán es el mueble acabado, no el de serie. Tras un 412 se repite entero, con un id nuevo.
      const editado = await editar(api, disenoId, (doc) => {
        const anadido = anadirElemento(doc, catalogoBase, def.id, { x, y })
        id = anadido.id
        let d = anadido.documento
        if (hayAlgo({ medidas, medidasExtra, variantes, colores })) {
          d = editarElemento(d, catalogoBase, id, { medidas, medidasExtra, variantes, colores: colorEnMinusculas(colores) })
        }
        comprobarDependientes(def, elementoDe(d, id), { variantes, medidasExtra })
        d = moverElemento(d, catalogoBase, id, { x, y }, rotacion, giroLibre(rotacion))
        return nombre === undefined ? d : renombrarElemento(d, id, nombre)
      })
      return respuestaDeElemento(editado, id)
    },
  )

  servidor.registerTool(
    'mover_elemento',
    {
      title: 'Mover o girar un mueble',
      description: 'Mueve un elemento a (x, y), lo gira, o las dos cosas; lo que no se dé se queda como está (con solo `rotacion`, gira sobre su centro). '
        + UNIDADES + GIRO + IMAN
        + 'Con `conIman: false`, el centro queda exactamente en (x, y) (con dos decimales) y el mueble no se arrima a paredes, muebles ni columnas; '
        + 'el giro se aplica como en el campo «Giro» del editor: si el mueble tocaba una pared, el giro aún puede ajustarse como con el imán '
        + `(paralelo a una pared que tenga a ${IMAN_CM} cm o menos); si no tocaba ninguna, queda el pedido. `
        + 'Un elemento bloqueado no se mueve ni se gira: desbloquéalo antes con editar_elemento (bloqueado: false). '
        + RESPUESTA + 'Lo que ocupa el mueble sale en leer_diseno (`medidas`); lo que admite cada tipo, en ver_tipo.',
      inputSchema: z.object({
        disenoId,
        elementoId,
        x: coordenada.optional().describe('Nuevo centro, en cm hacia la derecha.'),
        y: coordenada.optional().describe('Nuevo centro, en cm hacia abajo.'),
        rotacion: giro.optional().describe('Nuevo giro en grados, en el sentido de las agujas del reloj, de -360 a 360.'),
        conIman: z.boolean().default(true).describe('Con imán, como al arrastrar en el editor (por defecto); sin él, el centro exacto.'),
      }),
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ disenoId, elementoId, x, y, rotacion, conIman }) => {
      if (x === undefined && y === undefined && rotacion === undefined) throw new ErrorDeHerramienta('Indica a dónde moverlo (x, y), el giro (rotacion) o las dos cosas.')
      const editado = await editar(api, disenoId, (doc) => {
        const e = elementoDe(doc, elementoId)
        const destino = { x: x ?? e.posicion.x, y: y ?? e.posicion.y }
        const grados = rotacion ?? e.rotacion
        if (conIman) return moverElemento(doc, catalogoBase, e.id, destino, grados, giroLibre(grados))
        // Sin imán: el giro como el campo «Giro» del panel y la posición por diferencias, como las flechas del teclado.
        // La diferencia se calcula aquí, sobre lo leído: tras un 412 vale para la posición nueva.
        const girado = grados === e.rotacion ? doc : editarElemento(doc, catalogoBase, e.id, { rotacion: grados })
        const ahora = elementoDe(girado, e.id).posicion
        return desplazarElemento(girado, e.id, destino.x - ahora.x, destino.y - ahora.y)
      })
      siEstaBloqueado(editado, elementoId)
      return respuestaDeElemento(editado, elementoId, YA_ESTABA_AHI)
    },
  )

  servidor.registerTool(
    'editar_elemento',
    {
      title: 'Editar un mueble',
      description: 'Cambia lo que se diga de un elemento, todo de una vez: medidas, medidas extra, altura desde el suelo, variantes, colores, materiales, '
        + 'nombre, bloqueo, tipo o producto de tienda. Lo que no se dé no cambia. Medidas en cm. '
        + '`medidas` y `medidasExtra`: cada una dentro del rango del tipo (y, en las medidas extra que dependen del mueble, del que dejan sus otras medidas); '
        + 'si el mueble tocaba una pared, sigue pegado a ella. '
        + '`alturaSuelo`: cm del suelo a la base del mueble, solo en los tipos que lo dejan (ver_tipo); se recorta para que quepa bajo el techo. '
        + '`variantes`, `colores` y `materiales`: solo las claves y los valores que el tipo ofrece. '
        + '`nombre`: un nombre propio; "" lo quita. `bloqueado`: true para que no se mueva ni se gire, false para liberarlo. '
        + '`tipo`: lo convierte en otro tipo del catálogo con el mismo id, sitio, giro y producto; las medidas se recortan al rango del tipo nuevo, '
        + 'las variantes vuelven a las de serie y los colores se conservan en las zonas que se llamen igual; las variantes, colores y materiales '
        + 'que se pasen a la vez son los del tipo nuevo. '
        + '`producto`: lo hace un producto concreto de una tienda (sustituye entero el que tuviera); sus medidas son las del producto, así que se pasan '
        + 'en `medidas` y `medidasExtra` junto a él y no se pueden cambiar sin él. `sinProducto: true` lo vuelve un mueble genérico. '
        + 'Para moverlo o girarlo, mover_elemento. ' + RESPUESTA
        + 'Trae además `antes`: el elemento tal como estaba, en el mismo formato. Para deshacer, pasa solo lo que cambiaste, con su valor de `antes` '
        + '(no `antes` entero: lo que el tipo no deja editar se rechaza); un cambio de tipo se deshace pasando `tipo`, y uno de producto, '
        + 'el `producto` de antes o `sinProducto`. Para el nombre, `nombre: antes.nombrePropio ?? ""`: `antes.nombre` es el que se enseña, '
        + 'que sin nombre propio es el del producto o el del tipo, y `nombrePropio` solo viene si lo tenía. Si cambiaste medidas o tipo y el imán '
        + 'ha movido el mueble, devuélvelo a su sitio con mover_elemento con `antes.posicion` (x, y), `antes.rotacion` y `conIman: false`. '
        + ANTES_VER_TIPO,
      inputSchema: z.object({
        disenoId,
        elementoId,
        medidas: medidas.optional(),
        medidasExtra: medidasExtra.optional(),
        alturaSuelo: longitud.optional().describe('Cm desde el suelo hasta la base del mueble (cuadros, espejos, módulos altos…).'),
        variantes: variantes.optional(),
        colores: colores.optional(),
        materiales: materiales.optional(),
        nombre: nombre.optional(),
        bloqueado: z.boolean().optional().describe('true lo bloquea (no se mueve ni se gira); false lo libera.'),
        tipo: idDeTipo.optional().describe('El id de otro tipo del catálogo al que convertirlo.'),
        producto: producto.optional().describe('El producto de tienda que es este mueble.'),
        sinProducto: z.boolean().optional().describe('true para quitarle el producto de tienda.'),
      }),
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ disenoId, elementoId, tipo, producto, sinProducto, nombre, bloqueado, ...cambios }) => {
      if (producto && sinProducto) throw new ErrorDeHerramienta('Pasa `producto` o `sinProducto`, no los dos.')
      if (!hayAlgo({ ...cambios, tipo, producto, nombre, bloqueado }) && !sinProducto) {
        throw new ErrorDeHerramienta('Indica qué cambiar: medidas, medidasExtra, alturaSuelo, variantes, colores, materiales, nombre, bloqueado, tipo, producto o sinProducto.')
      }
      const nuevoTipo = tipo === undefined ? undefined : tipoDelCatalogo(tipo)
      const origen = producto && origenDe(producto)
      const { medidas, medidasExtra, variantes } = cambios
      const resto: CambiosDeTipo = { ...cambios, colores: colorEnMinusculas(cambios.colores) }
      let antes: ResumenDeElemento | undefined

      const editado = await editar(api, disenoId, (doc) => {
        const original = elementoDe(doc, elementoId)
        const { id } = original
        antes = resumenDeElemento(original)
        // Primero se libera, para que lo que sigue lo trate como libre; bloquear, al final.
        let d = bloqueado === false ? bloquearElemento(doc, id, false) : doc
        if (nuevoTipo) d = cambiarTipo(d, catalogoBase, id, nuevoTipo.id)
        const def = tipoDelCatalogo(elementoDe(d, id).tipo)
        comprobarCambios(def, resto)
        if (origen) d = vincularTienda(d, catalogoBase, id, origen, { ...elementoDe(d, id).medidas, ...medidas } as Medidas, medidasExtra)
        else if (sinProducto) d = desvincularTienda(d, id)
        else if ((medidas || medidasExtra) && elementoDe(d, id).origen.tipo === 'tienda') throw new ErrorDeHerramienta(MEDIDAS_DE_TIENDA)
        const sinMedidasDelProducto = origen ? { ...resto, medidas: undefined, medidasExtra: undefined } : resto
        if (hayAlgo(sinMedidasDelProducto)) d = editarElemento(d, catalogoBase, id, sinMedidasDelProducto)
        comprobarDependientes(def, elementoDe(d, id), { variantes, medidasExtra })
        if (nombre !== undefined) d = renombrarElemento(d, id, nombre)
        return bloqueado === true ? bloquearElemento(d, id, true) : d
      })
      return respuestaDeElemento(editado, elementoId, SIN_CAMBIOS, antes)
    },
  )

  servidor.registerTool(
    'duplicar_elemento',
    {
      title: 'Duplicar un mueble',
      description: 'Añade una copia del elemento 20 cm a la derecha y 20 cm hacia abajo (luego actúa el imán, como en el editor), con sus medidas, '
        + 'variantes, colores, nombre y producto, pero sin bloquear. Devuelve la copia, con su id nuevo, y los conflictos del diseño. ' + CONFLICTOS_CON_TOPE,
      inputSchema: z.object({ disenoId, elementoId }),
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async ({ disenoId, elementoId }) => {
      let id = ''
      const editado = await editar(api, disenoId, (doc) => {
        elementoDe(doc, elementoId)
        const r = duplicarElemento(doc, catalogoBase, elementoId)
        id = r.id
        return r.documento
      })
      return respuestaDeElemento(editado, id)
    },
  )

  servidor.registerTool(
    'voltear_elemento',
    {
      title: 'Voltear un mueble',
      description: 'Cambia de lado lo que el mueble tenga a la izquierda o a la derecha: la chaise longue de un sofá, el ala de un escritorio en L, '
        + 'el lado de los cajones de una cama… Solo en los tipos que lo admiten (`sePuedeVoltear` en ver_tipo) y si, con sus medidas y variantes de ahora, '
        + 'tiene algo que pueda ir a los dos lados (una cama con base de patas, por ejemplo, no). Devuelve el elemento y los conflictos. ' + CONFLICTOS_CON_TOPE,
      inputSchema: z.object({ disenoId, elementoId }),
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async ({ disenoId, elementoId }) => {
      const editado = await editar(api, disenoId, (doc) => {
        const e = elementoDe(doc, elementoId)
        const def = tipoDelCatalogo(e.tipo)
        if (!sePuedeVoltear(def)) {
          throw new ErrorDeHerramienta(`«${def.nombre}» no se puede voltear: solo se voltean los muebles con algo a la izquierda o a la derecha, como un sofá con chaise longue o un escritorio en L.`)
        }
        // El núcleo cambiaría igual un lado que el mueble no admite ahora (el de una cama con patas): se guardaría sin verse.
        if (!tieneLadoQueVoltear(def, e)) {
          throw new ErrorDeHerramienta(`«${def.nombre}» no se puede voltear tal como está: con sus medidas y sus variantes de ahora no tiene nada que pueda ir `
            + 'a la izquierda o a la derecha (una cama con base de patas, por ejemplo). ver_tipo dice qué variantes tienen lado.')
        }
        return voltearElemento(doc, catalogoBase, e.id)
      })
      return respuestaDeElemento(editado, elementoId, SIN_LADO)
    },
  )

  servidor.registerTool(
    'quitar_elementos',
    {
      title: 'Quitar muebles',
      description: 'Quita del diseño los elementos de la lista, todos de una vez. No se puede deshacer: con cada mueble se pierde todo lo que tenía, '
        + 'también su producto de tienda y su nombre propio; para recuperarlo habría que volver a añadirlo y editarlo (leer_diseno antes da sus datos). '
        + 'Si alguno no existe, no quita ninguno y dice cuál falta; un id repetido cuenta una vez. '
        + 'Devuelve los quitados (id, tipo y nombre) y los conflictos que quedan. ' + CONFLICTOS_CON_TOPE,
      inputSchema: z.object({ disenoId, elementoIds: z.array(z.string()).min(1).describe('Los ids de los elementos (los da leer_diseno).') }),
      annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ disenoId, elementoIds }) => {
      const ids = [...new Set(elementoIds)]
      let quitados: { id: string; tipo: string; nombre: string }[] = []
      const editado = await editar(api, disenoId, (doc) => {
        const faltan = ids.filter((id) => !doc.elementos.some((e) => e.id === id))
        if (faltan.length > 0) {
          const cuales = faltan.map((id) => `«${id}»`).join(', ')
          throw new ErrorDeHerramienta(`No se ha quitado nada: ${faltan.length === 1 ? `no hay ningún elemento ${cuales}` : `no hay elementos ${cuales}`} en este diseño. Los ids salen en leer_diseno.`)
        }
        quitados = ids.map((id) => {
          const { tipo, nombre } = resumenDeElemento(elementoDe(doc, id))
          return { id, tipo, nombre }
        })
        return ids.reduce((d, id) => quitarElemento(d, id), doc)
      })
      return respuestaJson({ cambiado: editado.cambiado, quitados, ...resumenDeConflictos(editado.documento) })
    },
  )
}
