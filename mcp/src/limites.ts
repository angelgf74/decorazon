import { createHash } from 'node:crypto'

/**
 * Lo que puede pedir una cuenta: cuántas peticiones atiende a la vez, cuántas más esperan en cola y cuánto como mucho, y
 * cuántas peticiones y cuánto tiempo de proceso admite en una ventana fija de un minuto. El proceso es uno solo y
 * detectar conflictos es CPU síncrona: sin esto, una cuenta podría dejar sin atender a las demás. Es por cuenta y no por
 * token: una cuenta puede tener 10 tokens.
 */
export interface LimitesPorCuenta {
  aLaVez: number
  enCola: number
  esperaMaximaMs: number
  porMinuto: number
  /** El tiempo síncrono que se mide en la ventana (`medirProceso`, en `proceso.ts`). */
  procesoPorMinutoMs: number
}

// La cola, y no un rechazo directo, porque Claude Code manda varias llamadas a la vez (6 en la prueba del 2 dic): con
// estos valores esperan su turno y ninguna falla. 60 por minuto, decidido tras la revisión del plan 33 (antes, 120: las
// escrituras que la API admite por usuario). 15 s de proceso por minuto, también decisión de Angel: con 100 muebles una
// llamada puede costar 1,1 s, y 60 así ocuparían el proceso entero.
export const LIMITES_POR_CUENTA: LimitesPorCuenta = { aLaVez: 2, enCola: 8, esperaMaximaMs: 30_000, porMinuto: 60, procesoPorMinutoMs: 15_000 }

export type Turno =
  | {
      ok: true
      soltar(): void
      /** Apunta a la cuenta tiempo de proceso gastado, en ms; cuenta desde ya, no al soltar. */
      gastar(ms: number): void
    }
  | { ok: false; motivo: 'limite-a-la-vez' | 'limite-por-minuto' | 'limite-de-proceso'; reintentarEnS: number }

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
  // El `inicioDeVentana` de la ventana en que se contó al llegar.
  contadaEn: number
}

interface Entrada {
  inicioDeVentana: number
  enVentana: number
  // El tiempo de proceso gastado en la ventana, en ms.
  procesoEnVentana: number
  enCurso: number
  // Por orden de llegada.
  cola: EnCola[]
}

// Con la cola llena o la espera agotada.
const demasiadasALaVez = (): Turno => ({ ok: false, motivo: 'limite-a-la-vez', reintentarEnS: 1 })

/** Si la ventana de la entrada ha vencido, empieza otra: las peticiones y el proceso vuelven a cero. */
function renovar(entrada: Entrada, momento: number): void {
  if (momento - entrada.inicioDeVentana < VENTANA_MS) return
  entrada.inicioDeVentana = momento
  entrada.enVentana = 0
  entrada.procesoEnVentana = 0
}

/** Los segundos que faltan para que venza la ventana, redondeados hacia arriba y al menos 1. */
const hastaElFinDeLaVentana = (entrada: Entrada, momento: number) => Math.max(1, Math.ceil((entrada.inicioDeVentana + VENTANA_MS - momento) / 1000))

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

  const procesoAgotado = (entrada: Entrada) => entrada.procesoEnVentana >= limites.procesoPorMinutoMs
  const sinProceso = (entrada: Entrada, momento: number): Turno =>
    ({ ok: false, motivo: 'limite-de-proceso', reintentarEnS: hastaElFinDeLaVentana(entrada, momento) })

  // El turno pasa directamente al primero de la cola, sin bajar `enCurso`: así una petición que llega justo después
  // no se cuela. Pero si la cuenta ha gastado su tiempo de proceso mientras esperaba, la de la cola recibe el rechazo y
  // el turno pasa a la siguiente: si no, las 8 de la cola trabajarían con el tope ya gastado. La que recibe el turno en
  // una ventana que no es la suya (se contó en la que venció mientras esperaba) se cuenta en esta, en la que trabaja: si
  // no, en cada cambio de ventana hasta `enCola` peticiones trabajarían sin contar en ninguna.
  function pasarTurno(entrada: Entrada): void {
    for (let siguiente = entrada.cola.shift(); siguiente; siguiente = entrada.cola.shift()) {
      const momento = ahora()
      renovar(entrada, momento)
      if (!procesoAgotado(entrada)) {
        if (siguiente.contadaEn !== entrada.inicioDeVentana) entrada.enVentana++
        siguiente.recibir(turnoDe(entrada))
        return
      }
      siguiente.recibir(sinProceso(entrada, momento))
    }
    entrada.enCurso--
  }

  // `soltar` solo cuenta la primera vez que se llama. Lo que se gasta se apunta en el momento: una petición que ya
  // trabaja no se corta aunque pase del tope, pero las que vengan detrás lo encuentran gastado. Si al gastar ha vencido
  // la ventana, lo gastado abre la nueva; la petición en curso no se vuelve a contar en ella (ya contó al llegar).
  function turnoDe(entrada: Entrada): Turno {
    let soltado = false
    return {
      ok: true,
      soltar() {
        if (soltado) return
        soltado = true
        pasarTurno(entrada)
      },
      gastar(ms) {
        if (!(ms > 0)) return
        renovar(entrada, ahora())
        entrada.procesoEnVentana += ms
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
        contadaEn: entrada.inicioDeVentana,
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
      entrada = { inicioDeVentana: momento, enVentana: 0, procesoEnVentana: 0, enCurso: 0, cola: [] }
      entradas.set(clave, entrada)
    } else renovar(entrada, momento)

    if (entrada.enVentana >= limites.porMinuto) {
      return Promise.resolve({ ok: false, motivo: 'limite-por-minuto', reintentarEnS: hastaElFinDeLaVentana(entrada, momento) })
    }
    if (procesoAgotado(entrada)) return Promise.resolve(sinProceso(entrada, momento))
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
