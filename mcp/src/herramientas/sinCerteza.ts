import { ErrorDeHerramienta } from '../api'

/**
 * Una operación que crea, envía o intercambia algo: si la llamada se cae (red cortada, tiempo agotado) la API puede haberla
 * hecho igualmente, y repetirla a ciegas la haría dos veces. Tras `reintentos` intentos más, lanza el `aviso` (con el fallo
 * original como causa). Solo se reintenta lo que es idempotente (un alta con id propio); los errores HTTP no llegan aquí:
 * vuelven en el resultado.
 */
export async function sinCerteza<T>(operacion: () => Promise<T>, aviso: string, reintentos = 0): Promise<T> {
  for (let intento = 0; ; intento++) {
    try {
      return await operacion()
    } catch (cause) {
      if (intento >= reintentos) throw new ErrorDeHerramienta(aviso, { cause })
    }
  }
}
