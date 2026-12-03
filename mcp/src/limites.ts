import { createHash } from 'node:crypto'

/**
 * Lo que puede pedir una cuenta: cuántas peticiones atiende a la vez, cuántas más esperan en cola y cuánto como mucho, y
 * cuántas admite en una ventana fija de un minuto. El proceso es uno solo y detectar conflictos es CPU síncrona: sin
 * esto, una cuenta podría dejar sin atender a las demás. Es por cuenta y no por token: una cuenta puede tener 10 tokens.
 */
export interface LimitesPorCuenta {
  aLaVez: number
  enCola: number
  esperaMaximaMs: number
  porMinuto: number
}

// La cola, y no un rechazo directo, porque Claude Code manda varias llamadas a la vez (6 en la prueba del 2 dic): con
// estos valores esperan su turno y ninguna falla. 60 por minuto, decidido tras la revisión del plan 33 (antes, 120: las
// escrituras que la API admite por usuario).
export const LIMITES_POR_CUENTA: LimitesPorCuenta = { aLaVez: 2, enCola: 8, esperaMaximaMs: 30_000, porMinuto: 60 }

export type Turno =
  | { ok: true; soltar(): void }
  | { ok: false; motivo: 'limite-a-la-vez' | 'limite-por-minuto'; reintentarEnS: number }

const VENTANA_MS = 60_000

/**
 * La clave de una cuenta en el limitador: el SHA-256 en hexadecimal de su correo (que no cambia), sin espacios a los lados
 * y en minúsculas. Solo vive en memoria; ni ella ni el correo van al log.
 */
export function claveDeCuenta(correo: string): string {
  return createHash('sha256').update(correo.trim().toLowerCase()).digest('hex')
}

interface EnCola {
  // Le da el turno que suelta otra petición: quita su temporizador y resuelve su espera.
  recibir(turno: Turno): void
}

interface Entrada {
  inicioDeVentana: number
  enVentana: number
  enCurso: number
  // Por orden de llegada.
  cola: EnCola[]
}

// Con la cola llena o la espera agotada.
const demasiadasALaVez = (): Turno => ({ ok: false, motivo: 'limite-a-la-vez', reintentarEnS: 1 })

/**
 * El reloj, por defecto monótono: con el del sistema, si retrocede (un ajuste de hora), la ventana no vencería a su
 * minuto y `Retry-After` podría pasar de 60.
 */
export function crearLimitador(
  limites: LimitesPorCuenta,
  ahora: () => number = () => performance.now(),
): { pedirTurno(clave: string): Promise<Turno>; claves(): number } {
  const entradas = new Map<string, Entrada>()

  // Una clave sin nada en curso ni en cola y con su ventana vencida ya no limita nada: se borra, para que muchas cuentas
  // distintas a lo largo del día no hagan crecer el mapa. Una con algo en curso se queda aunque su ventana haya vencido.
  function barrer(momento: number): void {
    for (const [clave, entrada] of entradas) {
      if (entrada.enCurso === 0 && entrada.cola.length === 0 && momento - entrada.inicioDeVentana >= VENTANA_MS) entradas.delete(clave)
    }
  }

  // El turno pasa directamente al primero de la cola, sin bajar `enCurso`: así una petición que llega justo después
  // no se cuela. Solo cuenta la primera vez que se llama.
  function turnoDe(entrada: Entrada): Turno {
    let soltado = false
    return {
      ok: true,
      soltar() {
        if (soltado) return
        soltado = true
        const siguiente = entrada.cola.shift()
        if (siguiente) siguiente.recibir(turnoDe(entrada))
        else entrada.enCurso--
      },
    }
  }

  function esperarEnCola(entrada: Entrada): Promise<Turno> {
    return new Promise((resolver) => {
      const espera: EnCola = {
        recibir(turno) {
          clearTimeout(temporizador)
          resolver(turno)
        },
      }
      // Si no le llega el turno a tiempo, sale de la cola: así no ocupa sitio ni recibe luego un turno que nadie soltaría.
      const temporizador = setTimeout(() => {
        const posicion = entrada.cola.indexOf(espera)
        if (posicion !== -1) entrada.cola.splice(posicion, 1)
        resolver(demasiadasALaVez())
      }, limites.esperaMaximaMs)
      // La espera no debe impedir que el proceso termine.
      temporizador.unref()
      entrada.cola.push(espera)
    })
  }

  function pedirTurno(clave: string): Promise<Turno> {
    const momento = ahora()
    barrer(momento)
    let entrada = entradas.get(clave)
    if (entrada === undefined) {
      entrada = { inicioDeVentana: momento, enVentana: 0, enCurso: 0, cola: [] }
      entradas.set(clave, entrada)
    } else if (momento - entrada.inicioDeVentana >= VENTANA_MS) {
      entrada.inicioDeVentana = momento
      entrada.enVentana = 0
    }

    if (entrada.enVentana >= limites.porMinuto) {
      const reintentarEnS = Math.max(1, Math.ceil((entrada.inicioDeVentana + VENTANA_MS - momento) / 1000))
      return Promise.resolve({ ok: false, motivo: 'limite-por-minuto', reintentarEnS })
    }
    entrada.enVentana++

    if (entrada.enCurso < limites.aLaVez) {
      entrada.enCurso++
      return Promise.resolve(turnoDe(entrada))
    }
    if (entrada.cola.length >= limites.enCola) return Promise.resolve(demasiadasALaVez())
    return esperarEnCola(entrada)
  }

  /** Cuántas claves guarda, tras barrer las que ya no limitan nada (para los tests). */
  function claves(): number {
    barrer(ahora())
    return entradas.size
  }

  return { pedirTurno, claves }
}
