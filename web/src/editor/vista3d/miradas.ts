import {
  cajaPlanta, camaraDesdeDentro, catalogoBase, contienePunto, DISTANCIA_MIRADA_M, distanciaAlBorde, escalar, rectangulo, restar, rotar, sumar,
  type DocumentoDiseno, type Punto, type Vec3,
} from '../../nucleo'

/**
 * Dónde ponerse y hacia dónde mirar «Desde dentro» (M-56). `camaraDesdeDentro` solo conoce la planta y la puerta: con un
 * armario a menos de un metro en ese rumbo, la pantalla entera era el armario. Aquí se cuenta con los muebles.
 */
export interface Mirada {
  /** Dónde están los pies, en cm del plano. */
  pie: Punto
  /** Hacia dónde se mira, en el plano (unitario). */
  rumbo: Punto
}

/** Tapa la vista lo que pasa de esta altura y empieza por debajo de los ojos: un armario sí; una cama o un mueble colgado, no. */
const TAPA_DESDE_CM = 120
const OJOS_CM = 160
/** La misma inclinación que `camaraDesdeDentro` (lo comprueba miradas.test.ts). */
const CABECEO_RAD = (-10 * Math.PI) / 180
const DESPEJADO_CM = 150
/** Lo que va pegado a la pared de enfrente (un espejo, una cortina) no quita más vista que ella. */
const FONDO_PEGADO_CM = 40
const PASO_GRADOS = 15
/** Lo mínimo entre la cámara y una pared o un mueble alto: más cerca, el plano de corte de la cámara enseña lo de detrás. */
const MARGEN_CM = 25
const ALCANCE_CM = 50
const RINCON_CM = 60
const ENTRE_SITIOS_CM = 100
const MAXIMO_RINCONES = 4

const cruz = (a: Punto, b: Punto) => a.x * b.y - a.y * b.x
const distancia = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y)
const unitario = (v: Punto): Punto => {
  const l = Math.hypot(v.x, v.y)
  return { x: v.x / l, y: v.y / l }
}
/** Huellas de lo que tapa la vista a la altura de los ojos: los volúmenes altos de los muebles y las columnas. */
function loQueTapa(doc: DocumentoDiseno): Punto[][] {
  const muebles = doc.elementos.flatMap((e) => (catalogoBase.get(e.tipo)?.volumenes(e) ?? [])
    .filter((v) => v.zMax > TAPA_DESDE_CM && v.zMin < OJOS_CM).map((v) => v.huella))
  const columnas = doc.estructura.flatMap((c) => (c.tipo === 'columna' ? [rectangulo(c.centro, c.ancho, c.fondo, c.rotacion)] : []))
  return [...muebles, ...columnas]
}

/** Cm desde `pie` hasta el primer lado del polígono en ese rumbo; Infinity si no lo corta. */
function hasta(poligono: Punto[], pie: Punto, rumbo: Punto): number {
  let cerca = Infinity
  poligono.forEach((a, i) => {
    const lado = restar(poligono[(i + 1) % poligono.length]!, a), alli = restar(a, pie)
    const det = cruz(rumbo, lado)
    if (Math.abs(det) < 1e-9) return
    const t = cruz(alli, lado) / det, u = cruz(alli, rumbo) / det
    if (t >= 0 && u >= 0 && u <= 1) cerca = Math.min(cerca, t)
  })
  return cerca
}

/** Lo más cerca que queda algo de `poligonos` en el rumbo y a 15° a cada lado. */
function despejado(poligonos: Punto[][], pie: Punto, rumbo: Punto): number {
  return Math.min(...[-PASO_GRADOS, 0, PASO_GRADOS].flatMap((g) => poligonos.map((p) => hasta(p, pie, rotar(rumbo, g)))))
}

/**
 * El rumbo más parecido a `preferido` (hacia `centro`) con sitio por delante. En la entrada, una pared cerca solo se esquiva
 * si tapa el centro (el entrante de una L): en un baño pequeño no hay nada que esquivar. En los rincones, `paredes` siempre.
 */
function rumboDespejado(planta: Punto[], tapan: Punto[][], pie: Punto, preferido: Punto, paredes: boolean): { rumbo: Punto; cm: number } {
  // Dentro de un mueble se ve a través de él (las caras se pintan solo por fuera): no estorba.
  const estorbos = tapan.filter((h) => !contienePunto(h, pie))
  const todo = [planta, ...estorbos]
  let mejor = { rumbo: preferido, cm: despejado(todo, pie, preferido) }
  const hastaPared = despejado([planta], pie, preferido)
  if (despejado(estorbos, pie, preferido) >= Math.min(DESPEJADO_CM, hastaPared - FONDO_PEGADO_CM) && (!paredes || hastaPared >= DESPEJADO_CM)) return mejor
  for (let g = PASO_GRADOS; g <= 180; g += PASO_GRADOS) {
    for (const grados of [g, -g]) {
      const rumbo = rotar(preferido, grados), cm = despejado(todo, pie, rumbo)
      if (cm >= DESPEJADO_CM) return { rumbo, cm }
      if (cm > mejor.cm) mejor = { rumbo, cm }
    }
  }
  return mejor
}

const seCabe = (planta: Punto[], tapan: Punto[][], p: Punto, margen = MARGEN_CM) =>
  contienePunto(planta, p) && distanciaAlBorde(planta, p) >= margen && tapan.every((h) => !contienePunto(h, p) && distanciaAlBorde(h, p) >= margen)

const centroDe = (planta: Punto[]): Punto => {
  const c = cajaPlanta(planta)
  return { x: (c.minX + c.maxX) / 2, y: (c.minY + c.maxY) / 2 }
}

/** Como al entrar por la puerta, pero mirando a donde se ve algo. */
export function miradaDeEntrada(doc: DocumentoDiseno, tapan = loQueTapa(doc)): Mirada {
  const { posicion: p, objetivo: o } = camaraDesdeDentro(doc)
  const pie = { x: p[0] * 100, y: p[2] * 100 }
  const { planta } = doc.estancia, rumbo = unitario({ x: o[0] - p[0], y: o[2] - p[2] })
  const sinCentro = hasta(planta, pie, rumbo) < distancia(pie, centroDe(planta))
  return { pie, rumbo: rumboDespejado(planta, tapan, pie, rumbo, sinCentro).rumbo }
}

/** El que toca después de `actual`, saltando aquel en el que ya se está: la lista cambia al editar, y pulsar siempre tiene que mover. */
export function siguienteSitio(miradas: Mirada[], actual: number, desde: Punto): number {
  for (let i = 1; i <= miradas.length; i++) {
    const k = (actual + i) % miradas.length
    if (distancia(miradas[k]!.pie, desde) >= ENTRE_SITIOS_CM / 2) return k
  }
  return 0
}

/** Los sitios por los que pasa «Otro sitio»: la entrada y hasta cuatro rincones con vista, primero el más alejado de los ya elegidos. */
export function miradasDe(doc: DocumentoDiseno): Mirada[] {
  const { planta } = doc.estancia
  const tapan = loQueTapa(doc)
  const miradas = [miradaDeEntrada(doc, tapan)]
  const centro = centroDe(planta)
  const rincones = planta.flatMap((v, i): Mirada[] => {
    const antes = unitario(restar(v, planta.at(i - 1)!)), despues = unitario(restar(planta[(i + 1) % planta.length]!, v))
    // La planta va en sentido horario con la y hacia abajo: gira a la derecha en un rincón, y el interior queda a ese lado.
    if (cruz(antes, despues) < 0.1) return []
    const n1 = { x: -antes.y, y: antes.x }, n2 = { x: -despues.y, y: despues.x }
    const pie = sumar(v, escalar(sumar(n1, n2), RINCON_CM / (1 + n1.x * n2.x + n1.y * n2.y)))
    if (!seCabe(planta, tapan, pie) || distancia(pie, centro) < 1) return []
    const { rumbo, cm } = rumboDespejado(planta, tapan, pie, unitario(restar(centro, pie)), true)
    return cm >= ENTRE_SITIOS_CM ? [{ pie, rumbo }] : []
  })
  const lejos = (m: Mirada) => Math.min(...miradas.map((x) => distancia(x.pie, m.pie)))
  while (miradas.length <= MAXIMO_RINCONES && rincones.length > 0) {
    rincones.sort((a, b) => lejos(b) - lejos(a))
    const siguiente = rincones.shift()!
    if (lejos(siguiente) < ENTRE_SITIOS_CM) break
    miradas.push(siguiente)
  }
  return miradas
}

/** Donde quedarse al tocar el suelo en `p`: ahí o, pegado a una pared o a un mueble alto, lo más cerca que se quepa; null si no se cabe. */
export function sitioPisable(doc: DocumentoDiseno, p: Punto): Punto | null {
  const { planta } = doc.estancia
  const tapan = loQueTapa(doc)
  if (seCabe(planta, tapan, p)) return p
  for (let r = 5; r <= ALCANCE_CM; r += 5) {
    for (let g = 0; g < 360; g += PASO_GRADOS) {
      const q = sumar(p, rotar({ x: r, y: 0 }, g))
      if (seCabe(planta, tapan, q)) return q
    }
  }
  return null
}

/** El objetivo, a un centímetro de los ojos: orbitar alrededor de él es girar la cabeza (ver `camaraDesdeDentro`). */
export function camaraDeMirada({ pie, rumbo }: Mirada): { posicion: Vec3; objetivo: Vec3 } {
  const posicion: Vec3 = [pie.x / 100, OJOS_CM / 100, pie.y / 100]
  const plano = Math.cos(CABECEO_RAD) * DISTANCIA_MIRADA_M
  return { posicion, objetivo: [posicion[0] + rumbo.x * plano, posicion[1] + Math.sin(CABECEO_RAD) * DISTANCIA_MIRADA_M, posicion[2] + rumbo.y * plano] }
}
