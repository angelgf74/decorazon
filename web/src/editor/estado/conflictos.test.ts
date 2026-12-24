import { describe, expect, it } from 'vitest'
import { anadirElemento, catalogoBase, detectarConflictos, documentoNuevo, type Conflicto } from '../../nucleo'
import { agruparConflictos } from './conflictos'

const c = (tipo: Conflicto['tipo'], ids: string[], gravedad: Conflicto['gravedad'] = 'error', mensaje = `${tipo} ${ids.join('-')}`): Conflicto =>
  ({ tipo, gravedad, ids, cantidadCm: 5, mensaje })

describe('agruparConflictos', () => {
  it('cinco muebles apilados son una entrada por pareja y no se pierde ningún mensaje', () => {
    let doc = documentoNuevo('dormitorio', 400, 330, 250)
    for (const tipo of ['sofa', 'armario', 'comoda', 'cama', 'mesa']) doc = anadirElemento(doc, catalogoBase, tipo, { x: 200, y: 165 }).documento
    const todos = detectarConflictos(doc, catalogoBase)
    const grupos = agruparConflictos(todos)
    expect(todos.length).toBeGreaterThan(10)
    expect(grupos).toHaveLength(10)
    expect(grupos.flatMap((g) => [g.principal, ...g.otros])).toHaveLength(todos.length)
    expect(new Set(grupos.flatMap((g) => [g.principal, ...g.otros]))).toEqual(new Set(todos))
  })

  it('los mismos dos en otro orden son la misma pareja, y el solape va antes que lo que no se abre', () => {
    const [g, ...resto] = agruparConflictos([c('apertura', ['b', 'a']), c('solape', ['a', 'b'])])
    expect(resto).toEqual([])
    expect(g!.principal.tipo).toBe('solape')
    expect(g!.otros.map((o) => o.tipo)).toEqual(['apertura'])
  })

  it('con un aviso y un error manda el error, aunque sea de apertura, y el grupo va con los errores', () => {
    const grupos = agruparConflictos([c('pasoEstrecho', ['x', 'y'], 'aviso'), c('pasoEstrecho', ['a', 'b'], 'aviso'), c('apertura', ['a', 'b'])])
    expect(grupos.map((g) => g.principal.tipo)).toEqual(['apertura', 'pasoEstrecho'])
    expect(grupos[0]!.otros).toHaveLength(1)
  })

  it('lo que solo nombra un mueble es su propio grupo, aparte de sus parejas', () => {
    const grupos = agruparConflictos([c('fueraDeEstancia', ['a']), c('techo', ['a']), c('solape', ['a', 'b'])])
    expect(grupos.map((g) => [g.principal.tipo, g.otros.length])).toEqual([['fueraDeEstancia', 1], ['solape', 0]])
  })
})
