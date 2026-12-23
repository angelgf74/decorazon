import { describe, expect, it } from 'vitest'
import { sueloEnPlano } from './comun'

describe('sueloEnPlano', () => {
  it('mezcla el color con un 60 % de blanco', () => {
    expect(sueloEnPlano('#c8a77d')).toBe('#e9dccb')
    expect(sueloEnPlano('#C8A77D')).toBe('#e9dccb')
    expect(sueloEnPlano('#000')).toBe('#999999')
    expect(sueloEnPlano('#fff')).toBe('#ffffff')
  })
  it('lo que no es hexadecimal se queda como está: el documento admite cualquier texto', () => {
    for (const c of ['red', '', '#12', 'rgb(1 2 3)']) expect(sueloEnPlano(c)).toBe(c)
  })
})
