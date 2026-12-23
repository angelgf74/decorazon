// @vitest-environment jsdom
import { act, fireEvent, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAlSoltar } from './usarAlSoltar'

const montar = () => renderHook(({ v }) => useAlSoltar(v), { initialProps: { v: 'a' } })
const dedo = (tipo: 'pointerDown' | 'pointerUp' | 'pointerCancel', pointerId: number, isPrimary = false) => act(() => { fireEvent[tipo](document.body, { pointerId, isPrimary }) })
const despues = () => act(() => { vi.runAllTimers() })

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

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
    // Quien atienda el mismo evento después, como el catálogo al soltar un mueble, aún ve la pantalla de antes.
    expect(result.current).toBe('a')
    despues()
    expect(result.current).toBe('c')
  })

  it('con dos dedos espera a que se levante el último', () => {
    const { result, rerender } = montar()
    dedo('pointerDown', 1)
    dedo('pointerDown', 2)
    rerender({ v: 'b' })
    dedo('pointerUp', 1)
    despues()
    expect(result.current).toBe('a')
    dedo('pointerUp', 2)
    despues()
    expect(result.current).toBe('b')
  })

  it('un dedo cuyo final no llegó se olvida al apoyar otro primero', () => {
    const { result, rerender } = montar()
    dedo('pointerDown', 1, true)
    dedo('pointerDown', 2, true)
    rerender({ v: 'b' })
    dedo('pointerUp', 2, true)
    despues()
    expect(result.current).toBe('b')
  })
})
