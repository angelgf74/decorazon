import { interseccionConvexos } from '../geometria/convexo'
import { penetracion3D, solapeZ, type Prisma } from '../geometria/prisma'
import { cantidadMostrada, TOLERANCIA_CM } from '../geometria/tolerancia'
import { punto, restar } from '../geometria/vector'
import type { Abertura, DocumentoDiseno, Radiador } from '../modelo/documento'
import { FRANJA_CM, franja, hueco, obstaculosDeEstructura } from './estancia'
import { mensajeSolape, mensajeTapa, type Ref } from './mensajes'
import type { Conflicto } from './tipos'

/** Lo que ocupa una pieza en su pared: a lo largo, de `desde` a `hasta` (cm desde el extremo de la pared), en altura y hacia dentro. */
export interface EnLaPared { id: string; ref: Ref; pared: number; desde: number; hasta: number; zMin: number; zMax: number; fondo: number }

const REF: Record<'puerta' | 'ventana' | 'radiador', Ref> = {
  puerta: { nombre: 'puerta', genero: 'f' },
  ventana: { nombre: 'ventana', genero: 'f' },
  radiador: { nombre: 'radiador', genero: 'm' },
}
const COLUMNA: Ref = { nombre: 'columna', genero: 'f' }

export function enLaPared(h: Abertura | Radiador): EnLaPared {
  const zMin = h.tipo === 'puerta' ? 0 : h.alturaSuelo
  return { id: h.id, ref: REF[h.tipo], pared: h.pared, desde: h.posicion, hasta: h.posicion + h.ancho, zMin, zMax: zMin + h.alto, fondo: h.tipo === 'radiador' ? h.fondo : FRANJA_CM }
}

/** Puertas, ventanas y radiadores, en el orden del documento. */
export const piezasDePared = (doc: DocumentoDiseno): (Abertura | Radiador)[] =>
  [...doc.aberturas, ...doc.estructura.filter((e): e is Radiador => e.tipo === 'radiador')]

/** El sitio de una pieza de pared hacia dentro de la estancia. */
function prismaDe(doc: DocumentoDiseno, p: EnLaPared): Prisma {
  return { huella: franja(hueco(doc.estancia.planta, p.pared, p.desde), p.hasta - p.desde, 0, p.fondo), zMin: p.zMin, zMax: p.zMax }
}

/** Tramos de una pared que ya ocupan otras piezas a la altura de `zMin` a `zMax`: las suyas y las columnas que tiene a menos de `fondo`. */
export function tramosOcupados(doc: DocumentoDiseno, pared: number, zMin: number, zMax: number, fondo: number): [number, number][] {
  const { planta } = doc.estancia
  const h = hueco(planta, pared, 0)
  const tramos: [number, number][] = piezasDePared(doc).map(enLaPared)
    .filter((p) => p.pared === pared && Math.min(p.zMax, zMax) - Math.max(p.zMin, zMin) > TOLERANCIA_CM)
    .map((p) => [p.desde, p.hasta])
  const fin = planta[(pared + 1) % planta.length]!
  const largo = punto(restar(fin, h.cercano), h.d)
  for (const c of obstaculosDeEstructura(doc)) {
    if (c.nombre !== 'columna') continue
    const pegado = interseccionConvexos(c.prisma.huella, franja(h, largo, 0, fondo))
    if (pegado.length === 0) continue
    const xs = pegado.map((v) => punto(restar(v, h.cercano), h.d))
    tramos.push([Math.min(...xs), Math.max(...xs)])
  }
  return tramos
}

/**
 * Piezas de la estancia que se pisan entre sí: dos en la misma pared y a la misma altura (un radiador bajo una ventana, no),
 * una columna delante de una puerta, de una ventana o en un radiador, y dos columnas (aviso: puede ser un pilar en L).
 */
export function solapesDeEstancia(doc: DocumentoDiseno): Conflicto[] {
  const conflictos: Conflicto[] = []
  const anadir = (gravedad: Conflicto['gravedad'], ids: string[], cantidadCm: number, mensaje: string, a: Prisma, b: Prisma) => {
    conflictos.push({ tipo: 'solapeEnEstancia', gravedad, ids, cantidadCm, mensaje, zona: interseccionConvexos(a.huella, b.huella) })
  }
  const piezas = piezasDePared(doc).map((h) => {
    const p = enLaPared(h)
    return { ...p, radiador: h.tipo === 'radiador', prisma: prismaDe(doc, p) }
  })
  piezas.forEach((a, i) => {
    for (const b of piezas.slice(i + 1)) {
      if (a.pared !== b.pared || solapeZ(a.prisma, b.prisma) <= TOLERANCIA_CM) continue
      const p = Math.min(a.hasta, b.hasta) - Math.max(a.desde, b.desde)
      if (p <= TOLERANCIA_CM) continue
      const n = cantidadMostrada(p)
      anadir('error', [a.id, b.id], n, mensajeSolape(a.ref, b.ref, n), a.prisma, b.prisma)
    }
  })
  const columnas = obstaculosDeEstructura(doc).filter((o) => o.nombre === 'columna')
  columnas.forEach((c, i) => {
    for (const a of piezas) {
      const p = penetracion3D(c.prisma, a.prisma)
      if (p <= TOLERANCIA_CM) continue
      const n = cantidadMostrada(p)
      anadir('error', [c.id, a.id], n, a.radiador ? mensajeSolape(COLUMNA, a.ref, n) : mensajeTapa(COLUMNA, a.ref), c.prisma, a.prisma)
    }
    for (const b of columnas.slice(i + 1)) {
      const p = penetracion3D(c.prisma, b.prisma)
      if (p <= TOLERANCIA_CM) continue
      const n = cantidadMostrada(p)
      anadir('aviso', [c.id, b.id], n, mensajeSolape(COLUMNA, COLUMNA, n), c.prisma, b.prisma)
    }
  })
  return conflictos
}
