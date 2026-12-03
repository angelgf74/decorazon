import { AsyncLocalStorage } from 'node:async_hooks'

/*
 * El tiempo de proceso de cada petición, para el límite por cuenta (`limites.ts`). El proceso es uno solo y detectar
 * conflictos es CPU síncrona: mientras dura, no atiende a nadie más. Se mide solo el trabajo síncrono, que nadie puede
 * interrumpir y que por eso es de quien lo pide; la espera a la API y a que otra petición suelte el hilo no cuentan.
 */

/** A quién se le cobra el trabajo de la petición en curso, y con qué reloj (monótono, en ms) se mide. */
export interface CuentaDeProceso {
  reloj: () => number
  cobrar: (ms: number) => void
}

// La cuenta llega a las herramientas por el contexto asíncrono de la petición: no hay que pasarla a mano por cada una.
const cuentaEnCurso = new AsyncLocalStorage<CuentaDeProceso>()

/** Hace `trabajo` (y todo lo asíncrono que cuelgue de él) cobrando a `cuenta` lo que se mida dentro. */
export function conCuentaDeProceso<T>(cuenta: CuentaDeProceso, trabajo: () => T): T {
  return cuentaEnCurso.run(cuenta, trabajo)
}

// Un trabajo medido dentro de otro ya lo cuenta el de fuera. Basta con una marca: lo síncrono no se intercala.
let midiendo = false

/** Lo que puede devolver un trabajo medido: cualquier cosa menos una promesa, de la que solo se mediría la parte síncrona. */
type Sincrono<T> = T extends PromiseLike<unknown> ? never : T

/**
 * Hace un trabajo síncrono y cobra lo que ha tardado a la cuenta de la petición en curso, en cuanto acaba (también si
 * lanza). Fuera de una petición (los tests que llaman directamente) solo lo hace.
 */
export function medirProceso<T>(trabajo: () => Sincrono<T>): T {
  const cuenta = cuentaEnCurso.getStore()
  if (cuenta === undefined || midiendo) return trabajo()
  // El reloj se lee antes de poner la marca: si lanzara, la marca no se quedaría puesta y la medida seguiría viva.
  const inicio = cuenta.reloj()
  midiendo = true
  try {
    return trabajo()
  } finally {
    midiendo = false
    cuenta.cobrar(cuenta.reloj() - inicio)
  }
}
