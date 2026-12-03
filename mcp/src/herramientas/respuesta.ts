import { ErrorDeHerramienta } from '../api'
import { medirProceso } from '../proceso'

/**
 * Lo más que ocupa la respuesta de una herramienta (en bytes de UTF-8): la última red, por si queda alguna vía de
 * amplificación. Lo normal son unos kB; una respuesta enorme acabaría entera en el contexto del agente.
 */
export const RESPUESTA_MAXIMA_EN_BYTES = 2 * 1_048_576

// Se dice después de hacer la operación: si cambiaba el diseño, ya puede estar guardado, y repetirla a ciegas lo haría dos veces.
const DEMASIADO_GRANDE = 'La respuesta pasa de 2 MB y es demasiado grande para manejarla desde un agente: hazlo desde la web. '
  + 'Si la herramienta cambiaba el diseño, puede que el cambio ya se haya guardado: compruébalo en la web antes de repetirlo.'

/**
 * La respuesta de una herramienta: el dato como texto JSON, que es lo que lee el modelo. Si pasa de 2 MB, un error.
 * Escribirla lleva unos ms con 1 o 2 MB: se cobra a la cuenta de la petición (`proceso.ts`).
 */
export function respuestaJson(dato: unknown): { content: { type: 'text'; text: string }[] } {
  const texto = medirProceso(() => {
    const json = JSON.stringify(dato)
    if (Buffer.byteLength(json) > RESPUESTA_MAXIMA_EN_BYTES) throw new ErrorDeHerramienta(DEMASIADO_GRANDE)
    return json
  })
  return { content: [{ type: 'text', text: texto }] }
}

/** Una respuesta que ya es texto, sin envolver en JSON. */
export function respuestaDeTexto(texto: string): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text', text: texto }] }
}
