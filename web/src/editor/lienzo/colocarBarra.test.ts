import { describe, expect, it } from 'vitest'
import { colocarBarra } from './colocarBarra'

const L = { ancho: 800, alto: 600 }, B = { ancho: 200, alto: 44 }
const caja = (minX: number, minY: number, maxX: number, maxY: number) => ({ minX, minY, maxX, maxY })

describe('colocarBarra', () => {
  it('con el tirador debajo, va encima y centrada', () => {
    expect(colocarBarra(caja(300, 250, 500, 350), B, L, { x: 400, y: 380 })).toEqual({ x: 300, y: 194 })
  })
  it('con el tirador encima, va debajo', () => {
    expect(colocarBarra(caja(300, 250, 500, 350), B, L, { x: 400, y: 220 })).toEqual({ x: 300, y: 362 })
  })
  it('sin sitio encima, va debajo si no tapa el tirador', () => {
    expect(colocarBarra(caja(300, 80, 500, 180), B, L, { x: 540, y: 130 })).toEqual({ x: 300, y: 192 })
  })
  it('pegado a la izquierda, no se sale', () => {
    expect(colocarBarra(caja(0, 250, 40, 350), B, L, null)).toEqual({ x: 8, y: 194 })
  })
  it('un mueble mayor que el plano: dentro, bajo la franja de arriba', () => {
    expect(colocarBarra(caja(-200, -200, 1000, 900), B, L, null)).toEqual({ x: 300, y: 60 })
  })
})

describe('colocarBarra: sin sitio debajo y con el tirador encima (un mueble contra la pared de abajo)', () => {
  it('va encima, a un lado del tirador', () => {
    expect(colocarBarra(caja(300, 440, 500, 540), B, L, { x: 400, y: 400 })).toEqual({ x: 188, y: 384 })
  })
  it('y al otro lado si por el primero se sale', () => {
    expect(colocarBarra(caja(50, 440, 250, 540), B, L, { x: 150, y: 400 })).toEqual({ x: 162, y: 384 })
  })
})

describe('colocarBarra: un mueble muy grande en un plano estrecho', () => {
  const movil = { ancho: 390, alto: 500 }
  const grande = caja(-100, -100, 500, 600)
  it('sin sitio a los lados del tirador, va justo debajo de él', () => {
    expect(colocarBarra(grande, B, movil, { x: 195, y: 90 })).toEqual({ x: 100, y: 102 })
  })
  it('o justo encima, si el tirador sale por arriba: así no tapa el mueble', () => {
    expect(colocarBarra(caja(-100, 380, 500, 900), B, movil, { x: 195, y: 340 })).toEqual({ x: 100, y: 284 })
  })
})
