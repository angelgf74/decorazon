import { ErrorDeHerramienta } from '../api'

/**
 * Una operación que crea, envía o intercambia algo: si la llamada se cae (red cortada, tiempo agotado) la API puede haberla
 * hecho igualmente, y repetirla a ciegas la haría dos veces. Tras `reintentos` intentos más, lanza el `aviso` (con el fallo
 * original como causa). Solo se reintenta lo que es idempotente (un alta con id propio).
 *
 * De los errores HTTP, un 5xx tampoco dice si se ha hecho (nginx o Cloudflare lo dan cuando la API tarda o se cae a medias,
 * y la API pudo terminar): lanza el `aviso`, sin reintentar. Tras un reintento, un 429 tampoco: el primer intento, el que
 * se quedó sin respuesta, pudo hacerlo. El resto (un 4xx) vuelve en el resultado: es un fallo limpio, con su mensaje.
 */
export async function sinCerteza<T extends { response: Response }>(operacion: () => Promise<T>, aviso: string, reintentos = 0): Promise<T> {
  for (let intento = 0; ; intento++) {
    let resultado: T
    try {
      resultado = await operacion()
    } catch (cause) {
      if (intento >= reintentos) throw new ErrorDeHerramienta(aviso, { cause })
      continue
    }
    const { status } = resultado.response
    if (status >= 500 || (intento > 0 && status === 429)) throw new ErrorDeHerramienta(aviso)
    return resultado
  }
}
