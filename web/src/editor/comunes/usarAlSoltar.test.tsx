// @vitest-environment jsdom
import { act, fireEvent, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useAlSoltar } from './usarAlSoltar'

const montar = () => renderHook(({ v }) => useAlSoltar(v), { initialProps: { v: 'a' } })
const dedo = (tipo: 'pointerDown' | 'pointerUp' | 'pointerCancel', pointerId: number) => act(() => { fireEvent[tipo](document.body, { pointerId }) })

describe('useAlSoltar', () => {
  it('sin nada apoyado sigue al valor', () => {
    const { result, rerender } = montar()
    rerender({ v: 'b' })
    expect(result.current).toBe('b')
  })

  it.each(['pointerUp', 'pointerCancel'] as const)('con un dedo apoyado conserva el de antes, y con %s pasa al último', (final) => {
    const { result, rerender } = montar()
    dedo('pointerDown', 1)
    rerender({ v: 'b' })
    rerender({ v: 'c' })
    expect(result.current).toBe('a')
    dedo(final, 1)
    expect(result.current).toBe('c')
  })

  it('con dos dedos espera a que se levante el último', () => {
    const { result, rerender } = montar()
    dedo('pointerDown', 1)
    dedo('pointerDown', 2)
    rerender({ v: 'b' })
    dedo('pointerUp', 1)
    expect(result.current).toBe('a')
    dedo('pointerUp', 2)
    expect(result.current).toBe('b')
  })
})
