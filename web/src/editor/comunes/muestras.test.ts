import { describe, expect, it } from 'vitest'
import { catalogoBase } from '../../nucleo'
import { MUESTRAS_PAREDES, MUESTRAS_SUELO, muestrasDeZona, PALETAS } from './muestras'

describe('muestras de color', () => {
  it('cada paleta tiene seis colores distintos, en minúsculas y con nombre; el vidrio, ninguno', () => {
    for (const [paleta, muestras] of Object.entries({ ...PALETAS, paredes: MUESTRAS_PAREDES, suelo: MUESTRAS_SUELO })) {
      expect(muestras, paleta).toHaveLength(paleta === 'vidrio' ? 0 : 6)
      for (const clave of ['color', 'nombre'] as const) expect(new Set(muestras.map((m) => m[clave])).size, paleta).toBe(muestras.length)
      for (const m of muestras) expect(m.color).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('toda zona del catálogo empieza por su color de serie, sin repetirlo y con seis como mucho', () => {
    for (const def of catalogoBase.values()) {
      for (const z of def.zonasColor) {
        for (const material of z.materiales ?? [z.material]) {
          const colores = muestrasDeZona(z, material).map((m) => m.color)
          expect(colores[0], def.id).toBe(z.defecto)
          expect(new Set(colores).size, def.id).toBe(colores.length)
          expect(colores).toHaveLength(material === 'vidrio' ? 1 : 6)
        }
      }
    }
  })
})
