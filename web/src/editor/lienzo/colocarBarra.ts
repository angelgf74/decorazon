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
 * giro (`null` si no lo hay) y, si ahí no cabe, por el otro. Si el tirador estorba (un mueble contra la pared de abajo), a un
 * lado de él. Sin sitio encima ni debajo (un mueble mayor que el plano), dentro, también sin tapar el tirador: a un lado o, si
 * el plano es estrecho, justo encima o debajo de él.
 */
export function colocarBarra(caja: Caja, barra: Tamano, lienzo: Tamano, tirador: Punto | null): Punto {
  const derecha = Math.max(MARGEN_LATERAL_PX, lienzo.ancho - barra.ancho - MARGEN_LATERAL_PX)
  const centrada = recortar((caja.minX + caja.maxX - barra.ancho) / 2, MARGEN_LATERAL_PX, derecha)
  const encima = caja.minY - SEPARACION_BARRA_PX - barra.alto
  const debajo = caja.maxY + SEPARACION_BARRA_PX
  const ultima = lienzo.alto - RESERVA_PX - barra.alto
  const h = HOLGURA_TIRADOR_PX
  const libre = ({ x, y }: Punto) => tirador === null
    || tirador.x <= x - h || tirador.x >= x + barra.ancho + h || tirador.y <= y - h || tirador.y >= y + barra.alto + h
  const tiradorEncima = tirador !== null && tirador.y < (caja.minY + caja.maxY) / 2
  const alturas = (tiradorEncima ? [debajo, encima] : [encima, debajo]).filter((y) => y >= RESERVA_PX && y <= ultima)
  const dentro = recortar(encima, RESERVA_PX, Math.max(RESERVA_PX, ultima))
  // A cada lado del tirador, si cabe en el plano; antes, el que menos la aparta del mueble.
  const aUnLado = tirador === null ? [] : [tirador.x - h - barra.ancho, tirador.x + h]
    .filter((x) => x >= MARGEN_LATERAL_PX && x <= derecha)
    .sort((a, b) => Math.abs(a - centrada) - Math.abs(b - centrada))
  const juntoAlTirador = tirador === null ? [] : [tirador.y - h - barra.alto, tirador.y + h].filter((y) => y >= RESERVA_PX && y <= ultima)
  if (!tiradorEncima) juntoAlTirador.reverse()
  const en = (xs: number[], ys: number[]) => ys.flatMap((y) => xs.map((x) => ({ x, y })))
  return [...en([centrada], alturas), ...en(aUnLado, alturas), ...en([centrada, ...aUnLado], [dentro]), ...en([centrada], juntoAlTirador)]
    .find(libre) ?? { x: centrada, y: dentro }
}
