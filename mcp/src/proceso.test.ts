import { describe, expect, it } from 'vitest'
import { conCuentaDeProceso, medirProceso, type CuentaDeProceso } from './proceso'

/** Una cuenta con un reloj que avanza `paso` en cada lectura, y lo que se le ha cobrado. */
function cuenta(paso = 10): CuentaDeProceso & { cobrado: number[] } {
  let ahora = 0
  const cobrado: number[] = []
  return {
    cobrado,
    reloj: () => (ahora += paso),
    cobrar: (ms) => cobrado.push(ms),
  }
}

describe('medirProceso', () => {
  it('fuera de una petición (sin cuenta) hace el trabajo y no cobra nada', () => {
    expect(medirProceso(() => 7)).toBe(7)
  })

  it('dentro de una petición cobra a su cuenta lo que tarda el trabajo, en cuanto acaba', () => {
    const c = cuenta()

    const resultado = conCuentaDeProceso(c, () => medirProceso(() => 'hecho'))

    expect(resultado).toBe('hecho')
    expect(c.cobrado).toEqual([10])
  })

  it('llega a través de lo asíncrono que cuelga de la petición', async () => {
    const c = cuenta()

    await conCuentaDeProceso(c, async () => {
      await new Promise((resolver) => setTimeout(resolver, 1))
      await Promise.resolve()
      medirProceso(() => undefined)
    })

    expect(c.cobrado).toEqual([10])
  })

  it('cada petición cobra a la suya, aunque vayan a la vez', async () => {
    const a = cuenta()
    const b = cuenta(100)

    await Promise.all([
      conCuentaDeProceso(a, async () => {
        await new Promise((resolver) => setTimeout(resolver, 5))
        medirProceso(() => undefined)
      }),
      conCuentaDeProceso(b, async () => {
        await new Promise((resolver) => setTimeout(resolver, 1))
        medirProceso(() => undefined)
      }),
    ])

    expect(a.cobrado).toEqual([10])
    expect(b.cobrado).toEqual([100])
  })

  it('un trabajo medido dentro de otro no se cobra dos veces', () => {
    const c = cuenta()

    conCuentaDeProceso(c, () => medirProceso(() => medirProceso(() => undefined)))

    expect(c.cobrado).toHaveLength(1)
  })

  it('si el reloj lanza al empezar, la medida no se queda desactivada para lo que venga después', () => {
    let fallar = true
    let ahora = 0
    const cobrado: number[] = []
    const c: CuentaDeProceso = {
      reloj: () => {
        if (fallar) {
          fallar = false
          throw new Error('reloj')
        }
        return (ahora += 10)
      },
      cobrar: (ms) => cobrado.push(ms),
    }

    expect(() => conCuentaDeProceso(c, () => medirProceso(() => 1))).toThrow('reloj')
    conCuentaDeProceso(c, () => medirProceso(() => undefined))

    expect(cobrado).toEqual([10])
  })

  it('no admite un trabajo que devuelva una promesa: solo mediría su parte síncrona', () => {
    // Solo se comprueba el tipo (`npm run tipos`): las funciones no se llaman.
    // @ts-expect-error Un trabajo asíncrono no se mide.
    const asincrono = () => medirProceso(async () => 1)
    // @ts-expect-error Tampoco uno que devuelva una promesa.
    const promesa = () => medirProceso(() => Promise.resolve(1))
    expect([asincrono, promesa]).toHaveLength(2)
  })

  it('si el trabajo lanza, también se cobra', () => {
    const c = cuenta()

    expect(() => conCuentaDeProceso(c, () => medirProceso(() => { throw new Error('falla') }))).toThrow('falla')
    expect(c.cobrado).toEqual([10])
    // Y lo siguiente se vuelve a medir.
    conCuentaDeProceso(c, () => medirProceso(() => undefined))
    expect(c.cobrado).toEqual([10, 10])
  })
})
