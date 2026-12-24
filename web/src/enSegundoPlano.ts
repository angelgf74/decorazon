/** Lo que se espera desde que se abre la pantalla: que lo primero que se pinte y se toque no compita con la carga. */
export const ESPERA_PRECARGA_MS = 3000
const PLAZO_DEL_NAVEGADOR_LIBRE_MS = 2000

/** Llama a `empezar` pasada la espera, cuando el navegador esté libre. Devuelve cómo cancelarlo. */
export function enSegundoPlano(empezar: () => void): () => void {
  let libre: number | undefined
  const espera = setTimeout(() => {
    if (typeof requestIdleCallback === 'function') libre = requestIdleCallback(empezar, { timeout: PLAZO_DEL_NAVEGADOR_LIBRE_MS })
    else empezar()
  }, ESPERA_PRECARGA_MS)
  return () => {
    clearTimeout(espera)
    if (libre !== undefined) cancelIdleCallback(libre)
  }
}
