import { obstaculosDeEstancia, rectangulo, type DocumentoDiseno, type Punto } from '../../nucleo'
import type { Seleccion } from '../estado/almacen'
import { idsSeleccionados } from '../estado/elementos'

/** Los puntos del plano (cm) que ocupa lo elegido, para dejarlo a la vista; vacío si no hay nada o ya no está. */
export function puntosDeSeleccion(doc: DocumentoDiseno, s: Seleccion): Punto[] {
  if (s === null) return []
  const { planta } = doc.estancia
  switch (s.tipo) {
    case 'elemento':
    case 'elementos': {
      const ids = idsSeleccionados(s)
      return doc.elementos.filter((e) => ids.includes(e.id)).flatMap((e) => rectangulo(e.posicion, e.medidas.ancho, e.medidas.fondo, e.rotacion))
    }
    case 'vertice':
      return planta.slice(s.indice, s.indice + 1)
    case 'pared':
      return s.indice < planta.length ? [planta[s.indice]!, planta[(s.indice + 1) % planta.length]!] : []
    case 'estructura':
      return obstaculosDeEstancia(doc).fisicos.find((o) => o.id === s.id)?.prisma.huella ?? []
    case 'abertura': {
      const h = doc.aberturas.find((x) => x.id === s.id)
      const a = h && planta[h.pared]
      if (!a) return []
      const b = planta[(h.pared + 1) % planta.length]!
      const largo = Math.hypot(b.x - a.x, b.y - a.y) || 1
      return [h.posicion, h.posicion + h.ancho].map((t) => ({ x: a.x + ((b.x - a.x) * t) / largo, y: a.y + ((b.y - a.y) * t) / largo }))
    }
  }
}
