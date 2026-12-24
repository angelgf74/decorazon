import { textos } from '../../textos'
import { enLaPared, tramosOcupados } from '../conflictos/solapesDeEstancia'
import { puntoInterior, tramoVertical } from '../geometria/poligono'
import type { Abertura, Columna, DocumentoDiseno, Estructura, Puerta, Radiador, Ventana, Viga } from '../modelo/documento'
import { comprobarEstancia, longitudPared } from './planta'
import type { ResultadoEdicion } from './resultado'

const falla = (motivo: string): ResultadoEdicion => ({ ok: false, motivo })

const existePared = (doc: DocumentoDiseno, pared: number) => Number.isInteger(pared) && pared >= 0 && pared < doc.estancia.planta.length

/**
 * Dónde va una pieza nueva en su pared: en el centro o, si allí pisa a otra que está a su altura, en el tramo libre más
 * cercano. Si no cabe en ninguno, en el centro (y sale el aviso). `h.posicion` no se mira.
 */
export function posicionLibreEnPared(doc: DocumentoDiseno, h: Abertura | Radiador): number {
  const largo = longitudPared(doc.estancia.planta, h.pared)
  const centro = Math.round((largo - h.ancho) / 2)
  const { zMin, zMax, fondo } = enLaPared(h)
  const ocupados = tramosOcupados(doc, h.pared, zMin, zMax, fondo).sort((a, b) => a[0] - b[0])
  let mejor: number | undefined
  let desde = 0
  for (const [a, b] of [...ocupados, [largo, largo] as [number, number]]) {
    const min = Math.ceil(desde - 1e-6), max = Math.floor(a - h.ancho + 1e-6)
    if (min <= max) {
      const p = Math.min(Math.max(centro, min), max)
      if (mejor === undefined || Math.abs(p - centro) < Math.abs(mejor - centro)) mejor = p
    }
    desde = Math.max(desde, b)
  }
  return mejor ?? centro
}

export function anadirAbertura(doc: DocumentoDiseno, tipo: 'puerta' | 'ventana', pared: number): ResultadoEdicion {
  if (!existePared(doc, pared)) return falla(textos.edicion.cambioNoValido)
  const id = crypto.randomUUID()
  // Las medidas por defecto se recortan para que quepan bajo un techo bajo.
  const techo = doc.estancia.alto
  const abertura: Abertura = tipo === 'puerta'
    ? { id, tipo, pared, posicion: 0, ancho: 82, alto: Math.min(203, techo), hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' }
    : { id, tipo, pared, posicion: 0, ancho: 120, alto: Math.min(120, techo - 90), alturaSuelo: 90, abreHaciaDentro: true }
  abertura.posicion = posicionLibreEnPared(doc, abertura)
  return comprobarEstancia({ ...doc, aberturas: [...doc.aberturas, abertura] })
}

export function anadirEstructura(doc: DocumentoDiseno, tipo: 'columna' | 'viga' | 'radiador', pared = 0): ResultadoEdicion {
  const id = crypto.randomUUID()
  let nueva: Estructura
  if (tipo === 'radiador') {
    if (!existePared(doc, pared)) return falla(textos.edicion.cambioNoValido)
    nueva = { id, tipo, pared, posicion: 0, ancho: 80, alto: 60, fondo: 10, alturaSuelo: 15 }
    nueva.posicion = posicionLibreEnPared(doc, nueva)
  } else {
    // Dentro de la planta aunque sea una L; la viga cruza de pared a pared por la vertical de ese punto.
    const p = puntoInterior(doc.estancia.planta)
    const { desde, hasta } = tramoVertical(doc.estancia.planta, p)
    nueva = tipo === 'columna'
      ? { id, tipo, centro: p, ancho: 30, fondo: 30, rotacion: 0 }
      : { id, tipo, desde: { x: p.x, y: desde }, hasta: { x: p.x, y: hasta }, ancho: 20, canto: 30 }
  }
  return comprobarEstancia({ ...doc, estructura: [...doc.estructura, nueva] })
}

export function editarAbertura(doc: DocumentoDiseno, id: string, cambios: Partial<Puerta> | Partial<Ventana>): ResultadoEdicion {
  const a = doc.aberturas.find(x => x.id === id)
  if (!a) return falla(textos.edicion.cambioNoValido)
  const nueva = { ...a, ...cambios, id: a.id, tipo: a.tipo } as Abertura
  return comprobarEstancia({ ...doc, aberturas: doc.aberturas.map(x => (x.id === id ? nueva : x)) })
}

export function editarEstructura(doc: DocumentoDiseno, id: string, cambios: Partial<Columna> | Partial<Viga> | Partial<Radiador>): ResultadoEdicion {
  const e = doc.estructura.find(x => x.id === id)
  if (!e) return falla(textos.edicion.cambioNoValido)
  const nueva = { ...e, ...cambios, id: e.id, tipo: e.tipo } as Estructura
  return comprobarEstancia({ ...doc, estructura: doc.estructura.map(x => (x.id === id ? nueva : x)) })
}

/** Cambia el alto o el grosor de pared comprobando, como toda edición de la estancia, que todo sigue cabiendo. */
export function editarEstancia(doc: DocumentoDiseno, cambios: { alto?: number; grosorPared?: number }): ResultadoEdicion {
  return comprobarEstancia({ ...doc, estancia: { ...doc.estancia, ...cambios } })
}

export function quitarDeEstancia(doc: DocumentoDiseno, id: string): DocumentoDiseno {
  if (!doc.aberturas.some(a => a.id === id) && !doc.estructura.some(e => e.id === id)) return doc
  return { ...doc, aberturas: doc.aberturas.filter(a => a.id !== id), estructura: doc.estructura.filter(e => e.id !== id) }
}
