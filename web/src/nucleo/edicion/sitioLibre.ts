import type { Catalogo } from '../catalogo/tipos'
import { detectarConflictos } from '../conflictos/detectar'
import { obstaculosDeEstancia, penetracionEnParedes } from '../conflictos/estancia'
import { penetracion } from '../geometria/convexo'
import { cajaPlanta, contienePunto } from '../geometria/poligono'
import { solapeZ, type Prisma } from '../geometria/prisma'
import { TOLERANCIA_CM } from '../geometria/tolerancia'
import type { Punto } from '../geometria/vector'
import type { DocumentoDiseno, Elemento } from '../modelo/documento'
import { IMAN_CM, imantar, normalizarGiro } from './iman'

/** Separación de la rejilla de sitios que se prueban; crece en una estancia grande para no pasar de MAXIMO_DE_SITIOS. */
const PASO_CM = 20
const MAXIMO_DE_SITIOS = 400
/** Dos muebles más separados que esto no chocan ni marcan un paso: el paso mínimo (60) más lo que más se abre un mueble (un sofá cama, 110). */
const ALCANCE_CM = 170
/** Lo que separa a dos alfombras puestas a clics, para que se vea que hay dos. */
const SEPARACION_VISIBLE_CM = 40

export interface OpcionesDeSitio {
  /** Como en `imantar`: conserva el giro en vez de llevarlo a múltiplos de 90°. */
  libre: boolean
  /** Se consulta antes de cada sitio, menos el primero: con `false`, la búsqueda acaba y se devuelve el mejor visto. */
  seguir?: () => boolean
}

const radio = (e: Elemento) => Math.hypot(e.medidas.ancho, e.medidas.fondo) / 2
const soloSitio = ({ posicion, rotacion }: { posicion: Punto; rotacion: number }) => ({ posicion, rotacion })
const distancia = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y)

function sitios(doc: DocumentoDiseno, preferido: Punto): Punto[] {
  const { planta } = doc.estancia
  const c = cajaPlanta(planta)
  const paso = Math.max(PASO_CM, Math.ceil(Math.sqrt(((c.maxX - c.minX) * (c.maxY - c.minY)) / MAXIMO_DE_SITIOS)))
  const puntos: Punto[] = []
  for (let x = c.minX + paso / 2; x < c.maxX; x += paso) {
    for (let y = c.minY + paso / 2; y < c.maxY; y += paso) {
      const p = { x: Math.round(x), y: Math.round(y) }
      if (contienePunto(planta, p)) puntos.push(p)
    }
  }
  return [preferido, ...puntos.sort((a, b) => distancia(a, preferido) - distancia(b, preferido))]
}

type Descarte = (puesto: Elemento, margen: number) => boolean

/**
 * Comprobaciones baratas de un sitio, antes de `detectarConflictos`: `pisa`, si `e` se mete más de `margen` cm en otro mueble,
 * en la estructura o en una pared; `estorba`, si es en el paso de una puerta o ventana. Casi todos los sitios cercanos al
 * preferido caen aquí, y puntuarlos todos tardaba, en la CPU de un móvil, más de lo que se puede esperar tras un clic.
 * Lo pisable (una alfombra) solo pisa a otro de su tipo, y si queda casi en el mismo punto: la segunda no se vería.
 */
function comprobaciones(doc: DocumentoDiseno, catalogo: Catalogo, e: Elemento): { pisa: Descarte; estorba: Descarte } {
  const def = catalogo.get(e.tipo)
  if (!def) return { pisa: () => false, estorba: () => false }
  const { fisicos, aperturas } = obstaculosDeEstancia(doc)
  const muebles = doc.elementos.flatMap((o) => {
    const d = catalogo.get(o.tipo)
    return d && !d.pisable && !def.pisable ? [{ volumenes: d.volumenes(o), centro: o.posicion, alcance: radio(o) }] : []
  })
  const iguales = def.pisable ? doc.elementos.filter((o) => o.tipo === e.tipo) : []
  const seMete = (propios: Prisma[], ajenos: Prisma[], margen: number) =>
    ajenos.some((w) => propios.some((v) => solapeZ(v, w) > TOLERANCIA_CM && penetracion(v.huella, w.huella) > margen))
  const estructura = fisicos.map((o) => o.prisma)
  return {
    pisa: (puesto, margen) => {
      const propios = def.volumenes(puesto)
      return propios.some((v) => penetracionEnParedes(doc.estancia.planta, v.huella) > margen)
        || seMete(propios, estructura, margen)
        || iguales.some((o) => distancia(o.posicion, puesto.posicion) < SEPARACION_VISIBLE_CM)
        || muebles.some((o) => distancia(o.centro, puesto.posicion) < o.alcance + radio(puesto) && seMete(propios, o.volumenes, margen))
    },
    estorba: (puesto, margen) => !def.pisable && seMete(def.volumenes(puesto), aperturas, margen),
  }
}

interface Candidato { posicion: Punto; rotacion: number; errores: number; pisa: boolean; avisos: number }

const mejora = (a: Candidato, b: Candidato): boolean =>
  a.errores !== b.errores ? a.errores < b.errores : a.pisa !== b.pisa ? !a.pisa : a.avisos < b.avisos

/**
 * Dónde poner `e` (que no está en `doc`) sin que choque: su posición o, si allí da avisos, el sitio más cercano que no los
 * dé, también girado de 90 en 90. Si no hay ninguno, de los que no pisan nada (y el suyo), el que dé menos errores y, a
 * igualdad, menos avisos. Para elegir solo mira los muebles que tiene cerca; los avisos que se enseñan salen de
 * `detectarConflictos` con todo.
 */
export function sitioLibre(doc: DocumentoDiseno, catalogo: Catalogo, e: Elemento, { libre, seguir }: OpcionesDeSitio): { posicion: Punto; rotacion: number } {
  const lista = sitios(doc, e.posicion)
  const { pisa, estorba } = comprobaciones(doc, catalogo, e)
  const poner = (pedido: Elemento): Elemento => ({ ...pedido, ...soloSitio(imantar(doc, catalogo, pedido, { libre })) })
  const puntuar = (puesto: Elemento, encima: boolean): Candidato => {
    const cerca = doc.elementos.filter((o) => distancia(o.posicion, puesto.posicion) < radio(o) + radio(puesto) + ALCANCE_CM)
    const suyos = detectarConflictos({ ...doc, elementos: [...cerca, puesto] }, catalogo).filter((c) => c.ids.includes(e.id))
    const errores = suyos.filter((c) => c.gravedad === 'error').length
    return { ...soloSitio(puesto), errores, pisa: encima, avisos: suyos.length - errores }
  }
  const limpio = (c: Candidato) => c.errores === 0 && !c.pisa && c.avisos === 0

  // El preferido se puntúa siempre: es lo que hay si no aparece otro mejor.
  const preferido = poner(e)
  let mejor = puntuar(preferido, pisa(preferido, TOLERANCIA_CM))
  if (limpio(mejor)) return soloSitio(mejor)
  const queEstorban: Elemento[] = []
  for (const giro of [0, 90, 180, 270]) {
    for (const sitio of lista) {
      if (seguir?.() === false) return soloSitio(mejor)
      const pedido: Elemento = { ...e, posicion: sitio, rotacion: normalizarGiro(e.rotacion + giro) }
      // El imán lo mueve hasta IMAN_CM por eje: lo que se mete el doble no lo salva.
      if (pisa(pedido, 2 * IMAN_CM)) continue
      const puesto = poner(pedido)
      if (pisa(puesto, TOLERANCIA_CM)) continue
      if (estorba(puesto, TOLERANCIA_CM)) { queEstorban.push(puesto); continue }
      const c = puntuar(puesto, false)
      if (mejora(c, mejor)) mejor = c
      if (limpio(mejor)) return soloSitio(mejor)
    }
  }
  // Ninguno limpio: los que estorban a una puerta tienen al menos un error, y solo cuentan si lo que hay no es mejor.
  for (const puesto of queEstorban) {
    if ((mejor.errores === 0 && !mejor.pisa) || seguir?.() === false) break
    const c = puntuar(puesto, false)
    if (mejora(c, mejor)) mejor = c
  }
  return soloSitio(mejor)
}
