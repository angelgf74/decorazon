import type { PointerEvent } from 'react'
import type { Punto } from '../../../nucleo'

/** Atributo `points` de un polígono. */
export const puntos = (ps: Punto[]): string => ps.map((p) => `${p.x},${p.y}`).join(' ')

const BLANCO_DEL_SUELO = 0.6

/**
 * El color del suelo en los planos 2D: el elegido, aclarado, para que un mueble de madera destaque sobre un suelo de madera.
 * El 3D usa el exacto. Lo que no es hexadecimal se queda como está.
 */
export function sueloEnPlano(color: string): string {
  const hex = /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color) ? color.slice(1) : null
  if (hex === null) return color
  const canales = hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!
  return `#${canales.map((c) => Math.round(parseInt(c, 16) * (1 - BLANCO_DEL_SUELO) + 255 * BLANCO_DEL_SUELO).toString(16).padStart(2, '0')).join('')}`
}

/** Subtrazado cerrado de un polígono para el atributo `d` de un `path`. */
export const trazado = (ps: Punto[]): string => `M${ps.map((p) => `${p.x},${p.y}`).join(' ')}Z`

/**
 * true con el botón principal: el izquierdo del ratón o el contacto de un dedo o de la punta del lápiz (todos dan
 * `button` 0). Solo él toma piezas y tiradores; con el central o el derecho el toque sigue hasta el lienzo, que con el central hace pan.
 */
export const esBotonPrincipal = (ev: PointerEvent): boolean => ev.button === 0

/** Manejador de `pointerdown` sobre una pieza; sin él, la pieza no se selecciona y el toque pasa al fondo. */
export type AlPulsar = (id: string, ev: PointerEvent<SVGGElement>) => void

export function manejador(id: string, alPulsar: AlPulsar | undefined) {
  if (!alPulsar) return undefined
  return (ev: PointerEvent<SVGGElement>) => {
    if (!esBotonPrincipal(ev)) return
    ev.stopPropagation()
    alPulsar(id, ev)
  }
}
