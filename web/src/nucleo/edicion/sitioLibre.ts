import type { Catalogo } from '../catalogo/tipos'
import { detectarConflictos } from '../conflictos/detectar'
import { cajaPlanta, contienePunto } from '../geometria/poligono'
import type { Punto } from '../geometria/vector'
import type { DocumentoDiseno, Elemento } from '../modelo/documento'
import { imantar, normalizarGiro } from './iman'

/** Separación de la rejilla de sitios que se prueban; crece en una estancia grande para no pasar de MAXIMO_DE_SITIOS. */
const PASO_CM = 20
const MAXIMO_DE_SITIOS = 400
/** Dos muebles más separados que esto no chocan ni marcan un paso: el paso mínimo (60) más lo que más se abre un mueble (un sofá cama, 110). */
const ALCANCE_CM = 170

export interface OpcionesDeSitio {
  /** Como en `imantar`: conserva el giro en vez de llevarlo a múltiplos de 90°. */
  libre: boolean
  /** Se consulta tras cada sitio probado: con `false`, la búsqueda acaba y se devuelve el mejor visto. */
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
 * Dónde poner `e` (que no está en `doc`) sin que choque: su posición o, si allí da avisos, el sitio más cercano que no los
 * dé, también girado de 90 en 90. Si no hay ninguno, el que dé menos errores y, a igualdad, menos avisos.
 * Para elegir solo mira los muebles que tiene cerca; los avisos que se enseñan salen de `detectarConflictos` con todo.
 */
export function sitioLibre(doc: DocumentoDiseno, catalogo: Catalogo, e: Elemento, { libre, seguir }: OpcionesDeSitio): { posicion: Punto; rotacion: number } {
  const lista = sitios(doc, e.posicion)
  let mejor: { posicion: Punto; rotacion: number; errores: number; avisos: number } | undefined
  busqueda: for (const giro of [0, 90, 180, 270]) {
    for (const sitio of lista) {
      const pedido: Elemento = { ...e, posicion: sitio, rotacion: normalizarGiro(e.rotacion + giro) }
      const { posicion, rotacion } = imantar(doc, catalogo, pedido, { libre })
      const puesto: Elemento = { ...pedido, posicion, rotacion }
      const cerca = doc.elementos.filter((o) => distancia(o.posicion, posicion) < radio(o) + radio(puesto) + ALCANCE_CM)
      const suyos = detectarConflictos({ ...doc, elementos: [...cerca, puesto] }, catalogo).filter((c) => c.ids.includes(e.id))
      const errores = suyos.filter((c) => c.gravedad === 'error').length
      const avisos = suyos.length - errores
      if (!mejor || errores < mejor.errores || (errores === mejor.errores && avisos < mejor.avisos)) mejor = { posicion, rotacion, errores, avisos }
      if (suyos.length === 0 || seguir?.() === false) break busqueda
    }
  }
  return { posicion: mejor!.posicion, rotacion: mejor!.rotacion }
}
