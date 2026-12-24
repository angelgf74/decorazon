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

export interface OpcionesDeSitio {
  /** Como en `imantar`: conserva el giro en vez de llevarlo a múltiplos de 90°. */
  libre: boolean
  /** Se consulta antes de cada sitio, menos el primero: con `false`, la búsqueda acaba y se devuelve el mejor visto. */
  seguir?: () => boolean
}

const radio = (e: Elemento) => Math.hypot(e.medidas.ancho, e.medidas.fondo) / 2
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

/**
 * Descarte barato de un sitio: ¿se mete `e` más de `margen` cm en otro mueble, en el paso de una puerta o en una pared?
 * Casi todos los sitios cercanos al preferido caen aquí, y comprobarlos con `detectarConflictos` tardaba, en la CPU de un
 * móvil, más de lo que se puede esperar tras un clic.
 */
function descartador(doc: DocumentoDiseno, catalogo: Catalogo, e: Elemento): (puesto: Elemento, margen: number) => boolean {
  const def = catalogo.get(e.tipo)
  if (!def || def.pisable) return () => false
  const { fisicos, aperturas } = obstaculosDeEstancia(doc)
  const ajenos: { volumenes: Prisma[]; centro?: Punto; alcance: number }[] = doc.elementos.flatMap((o) => {
    const d = catalogo.get(o.tipo)
    return d && !d.pisable ? [{ volumenes: d.volumenes(o), centro: o.posicion, alcance: radio(o) }] : []
  })
  ajenos.push({ volumenes: [...fisicos.map((o) => o.prisma), ...aperturas], alcance: 0 })
  return (puesto, margen) => {
    const propios = def.volumenes(puesto)
    if (propios.some((v) => penetracionEnParedes(doc.estancia.planta, v.huella) > margen)) return true
    return ajenos.some((o) => (!o.centro || distancia(o.centro, puesto.posicion) < o.alcance + radio(puesto))
      && o.volumenes.some((w) => propios.some((v) => solapeZ(v, w) > TOLERANCIA_CM && penetracion(v.huella, w.huella) > margen)))
  }
}

/**
 * Dónde poner `e` (que no está en `doc`) sin que choque: su posición o, si allí da avisos, el sitio más cercano que no los
 * dé, también girado de 90 en 90. Si no hay ninguno, el que dé menos errores y, a igualdad, menos avisos, de los que no
 * pisan nada (o el suyo).
 * Para elegir solo mira los muebles que tiene cerca; los avisos que se enseñan salen de `detectarConflictos` con todo.
 */
export function sitioLibre(doc: DocumentoDiseno, catalogo: Catalogo, e: Elemento, { libre, seguir }: OpcionesDeSitio): { posicion: Punto; rotacion: number } {
  const lista = sitios(doc, e.posicion)
  const choca = descartador(doc, catalogo, e)
  let mejor: { posicion: Punto; rotacion: number; errores: number; avisos: number } | undefined
  busqueda: for (const giro of [0, 90, 180, 270]) {
    for (const sitio of lista) {
      const pedido: Elemento = { ...e, posicion: sitio, rotacion: normalizarGiro(e.rotacion + giro) }
      // El primero, el preferido, se puntúa siempre: es lo que hay si no aparece otro mejor.
      if (mejor && seguir?.() === false) break busqueda
      // El imán lo mueve hasta IMAN_CM por eje: lo que se mete el doble no lo salva.
      if (mejor && choca(pedido, 2 * IMAN_CM)) continue
      const { posicion, rotacion } = imantar(doc, catalogo, pedido, { libre })
      const puesto: Elemento = { ...pedido, posicion, rotacion }
      if (mejor && choca(puesto, TOLERANCIA_CM)) continue
      const cerca = doc.elementos.filter((o) => distancia(o.posicion, posicion) < radio(o) + radio(puesto) + ALCANCE_CM)
      const suyos = detectarConflictos({ ...doc, elementos: [...cerca, puesto] }, catalogo).filter((c) => c.ids.includes(e.id))
      const errores = suyos.filter((c) => c.gravedad === 'error').length
      const avisos = suyos.length - errores
      if (!mejor || errores < mejor.errores || (errores === mejor.errores && avisos < mejor.avisos)) mejor = { posicion, rotacion, errores, avisos }
      if (suyos.length === 0) break busqueda
    }
  }
  return { posicion: mejor!.posicion, rotacion: mejor!.rotacion }
}
