import { describe, expect, it } from 'vitest'
import { catalogoBase } from '../../web/src/nucleo/index'

// Las herramientas de edición importan el núcleo del editor sin copiarlo: tsconfig, vitest y el build lo tienen que admitir.
describe('núcleo del editor', () => {
  it('se importa desde mcp/ con su catálogo', () => {
    expect(catalogoBase.size).toBeGreaterThan(0)
  })
})
