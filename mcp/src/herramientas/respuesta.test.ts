import { describe, expect, it } from 'vitest'
import { ErrorDeHerramienta } from '../api'
import { conCuentaDeProceso } from '../proceso'
import { RESPUESTA_MAXIMA_EN_BYTES, respuestaJson } from './respuesta'

const DEMASIADO_GRANDE = 'La respuesta pasa de 2 MB y es demasiado grande para manejarla desde un agente: hazlo desde la web. '
  + 'Si la herramienta cambiaba el diseño, puede que el cambio ya se haya guardado: compruébalo en la web antes de repetirlo.'

/** Un texto cuyo JSON (con sus comillas) ocupa `bytes` bytes. */
const textoDe = (bytes: number) => 'x'.repeat(bytes - 2)

function errorDe(accion: () => unknown): ErrorDeHerramienta {
  try {
    accion()
  } catch (error) {
    expect(error).toBeInstanceOf(ErrorDeHerramienta)
    return error as ErrorDeHerramienta
  }
  throw new Error('No ha lanzado')
}

// La última red, por si queda alguna vía de amplificación: una respuesta enorme acabaría entera en el contexto del agente.
describe('respuestaJson', () => {
  it('el tope son 2 MB', () => {
    expect(RESPUESTA_MAXIMA_EN_BYTES).toBe(2 * 1_048_576)
  })

  it('con 2 MB justos, la envía', () => {
    const r = respuestaJson(textoDe(RESPUESTA_MAXIMA_EN_BYTES))

    expect(Buffer.byteLength(r.content[0].text)).toBe(RESPUESTA_MAXIMA_EN_BYTES)
  })

  it('con un byte más, un error de herramienta que dice que se haga desde la web', () => {
    expect(errorDe(() => respuestaJson(textoDe(RESPUESTA_MAXIMA_EN_BYTES + 1))).message).toBe(DEMASIADO_GRANDE)
  })

  // Escribir el JSON de una respuesta de 1 o 2 MB lleva varios ms: se cobra a la cuenta de la petición.
  it('cobra a la cuenta de la petición lo que tarda en escribirla', () => {
    let ahora = 0
    const cobrado: number[] = []

    conCuentaDeProceso({ reloj: () => (ahora += 3), cobrar: (ms) => cobrado.push(ms) }, () => respuestaJson({ a: 1 }))

    expect(cobrado).toEqual([3])
  })

  it('cuenta bytes en UTF-8, no caracteres', () => {
    // 1 048 578 caracteres, pero 2 097 154 bytes: cada «ñ» son dos.
    const enes = 'ñ'.repeat(1_048_576)

    expect(errorDe(() => respuestaJson(enes)).message).toBe(DEMASIADO_GRANDE)
  })
})
