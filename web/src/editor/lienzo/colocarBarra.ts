import type { Caja, Punto } from '../../nucleo'

export interface Tamano { ancho: number; alto: number }

export const SEPARACION_BARRA_PX = 12
/** Franja de arriba (chip de avisos y 2D/3D) y de abajo (zoom y pistas) que la barra no pisa. */
export const RESERVA_PX = 60
export const MARGEN_LATERAL_PX = 8
/** Aire alrededor del centro del tirador de giro: su radio y algo más, para poder agarrarlo. */
const HOLGURA_TIRADOR_PX = 12

const recortar = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

/**
 * Esquina superior izquierda de la barra de un mueble, en px del svg: centrada sobre él, por el lado contrario al tirador de
 * giro (`null` si no lo hay) y, si ahí no cabe, por el otro. Sin sitio en ninguno (un mueble mayor que el plano), dentro.
 */
export function colocarBarra(caja: Caja, barra: Tamano, lienzo: Tamano, tirador: Punto | null): Punto {
  const x = recortar((caja.minX + caja.maxX - barra.ancho) / 2, MARGEN_LATERAL_PX, Math.max(MARGEN_LATERAL_PX, lienzo.ancho - barra.ancho - MARGEN_LATERAL_PX))
  const encima = caja.minY - SEPARACION_BARRA_PX - barra.alto
  const debajo = caja.maxY + SEPARACION_BARRA_PX
  const ultima = lienzo.alto - RESERVA_PX - barra.alto
  const vale = (y: number) => {
    if (y < RESERVA_PX || y > ultima) return false
    if (tirador === null) return true
    const h = HOLGURA_TIRADOR_PX
    return tirador.x < x - h || tirador.x > x + barra.ancho + h || tirador.y < y - h || tirador.y > y + barra.alto + h
  }
  const tiradorEncima = tirador !== null && tirador.y < (caja.minY + caja.maxY) / 2
  const y = (tiradorEncima ? [debajo, encima] : [encima, debajo]).find(vale)
  return { x, y: y ?? recortar(encima, RESERVA_PX, Math.max(RESERVA_PX, ultima)) }
}
