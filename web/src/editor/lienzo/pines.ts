import { escalar, obstaculosDeEstancia, rectangulo, restar, sumar, type Conflicto, type DocumentoDiseno, type Punto } from '../../nucleo'

export const DIAMETRO_PIN_PX = 24
/** Más números no se leen, y separarlos cuesta cada vez más: los que se pintan son los primeros (los errores van delante). */
export const MAXIMO_DE_PINES = 50
const SEPARACION_PX = DIAMETRO_PIN_PX + 2

/** El contorno en planta de lo que nombra un conflicto: un mueble, un tramo de pared (`pared:<índice>`) o una pieza de la estancia. */
function contorno(doc: DocumentoDiseno, id: string): Punto[] | null {
  const { planta } = doc.estancia
  if (id.startsWith('pared:')) {
    const i = Number(id.slice('pared:'.length))
    return planta[i] ? [planta[i], planta[(i + 1) % planta.length]!] : null
  }
  const e = doc.elementos.find((x) => x.id === id)
  if (e) return rectangulo(e.posicion, e.medidas.ancho, e.medidas.fondo, e.rotacion)
  return obstaculosDeEstancia(doc).fisicos.find((o) => o.id === id)?.prisma.huella ?? null
}

/** El punto del segmento a-b más cercano a q. */
function enSegmento(q: Punto, a: Punto, b: Punto): Punto {
  const ab = restar(b, a), aq = restar(q, a)
  const l2 = ab.x * ab.x + ab.y * ab.y
  const k = l2 === 0 ? 0 : Math.max(0, Math.min(1, (aq.x * ab.x + aq.y * ab.y) / l2))
  return sumar(a, escalar(ab, k))
}

/** El punto medio entre lo más cercano de dos contornos: cada vértice de uno contra cada lado del otro. */
function enMedio(a: Punto[], b: Punto[]): Punto {
  let mejor = { d: Infinity, punto: a[0]! }
  for (const [vertices, lados] of [[a, b], [b, a]] as const) {
    for (const q of vertices) {
      lados.forEach((p, i) => {
        const c = enSegmento(q, p, lados[(i + 1) % lados.length]!)
        const d = Math.hypot(q.x - c.x, q.y - c.y)
        if (d < mejor.d) mejor = { d, punto: escalar(sumar(q, c), 0.5) }
      })
    }
  }
  return mejor.punto
}

const media = (ps: Punto[]): Punto => escalar(ps.reduce(sumar), 1 / ps.length)

/** Dónde va el número de un conflicto, en cm: en lo que choca o, en un paso estrecho, en medio del hueco. null si sus piezas ya no están. */
export function puntoDeConflicto(doc: DocumentoDiseno, c: Conflicto): Punto | null {
  if (c.zona && c.zona.length > 0) return media(c.zona)
  const contornos = c.ids.slice(0, 2).map((id) => contorno(doc, id)).filter((x) => x !== null)
  if (contornos.length === 0) return null
  return contornos.length === 1 ? media(contornos[0]!) : enMedio(contornos[0]!, contornos[1]!)
}

/** Separa los que caerían uno encima de otro, hacia la derecha: el primero no se mueve. `escala` en px por cm. */
export function separarPines<T extends { punto: Punto }>(pines: T[], escala: number): T[] {
  const paso = SEPARACION_PX / escala
  const puestos: T[] = []
  for (const pin of pines) {
    let punto = pin.punto
    // La holgura evita que un redondeo deje sin sitio al que ya está a la distancia justa. Cada vuelta avanza: acaba.
    while (puestos.some((q) => Math.hypot(q.punto.x - punto.x, q.punto.y - punto.y) < paso - 0.001)) punto = { x: punto.x + paso, y: punto.y }
    puestos.push({ ...pin, punto })
  }
  return puestos
}
