import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claveDeCuenta, crearLimitador, LIMITES_POR_CUENTA, type LimitesPorCuenta, type Turno } from './limites'

const LIMITES: LimitesPorCuenta = { aLaVez: 2, enCola: 8, esperaMaximaMs: 30_000, porMinuto: 60, procesoPorMinutoMs: 15_000 }

// El reloj de la ventana de un minuto va aparte de los temporizadores de la espera en cola: cada test mueve el que necesita.
let ahora = 0
const limitador = (cambios: Partial<LimitesPorCuenta> = {}) => crearLimitador({ ...LIMITES, ...cambios }, () => ahora)

beforeEach(() => {
  ahora = 1_000_000
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Sigue una petición de turno sin esperarla: `turno` vale lo que ha recibido o, mientras espera, nada. */
function seguir(promesa: Promise<Turno>): { turno?: Turno } {
  const seguida: { turno?: Turno } = {}
  void promesa.then((turno) => {
    seguida.turno = turno
  })
  return seguida
}

/** Deja correr las promesas pendientes. */
const vaciar = () => vi.advanceTimersByTimeAsync(0)

/** Suelta el turno que ha recibido una petición seguida. */
function soltar(seguida: { turno?: Turno }): void {
  if (!seguida.turno?.ok) throw new Error('No tiene turno que soltar')
  seguida.turno.soltar()
}

async function conTurno(promesa: Promise<Turno>): Promise<Extract<Turno, { ok: true }>> {
  const turno = await promesa
  if (!turno.ok) throw new Error(`Se esperaba turno y llegó ${turno.motivo}`)
  return turno
}

describe('LIMITES_POR_CUENTA', () => {
  it('son 2 a la vez, 8 en cola, 30 s de espera, 60 por minuto y 15 s de proceso por minuto', () => {
    expect(LIMITES_POR_CUENTA).toEqual({ aLaVez: 2, enCola: 8, esperaMaximaMs: 30_000, porMinuto: 60, procesoPorMinutoMs: 15_000 })
  })
})

// Con 100 muebles una llamada puede costar 1,1 s de CPU: 60 por minuto no bastan para que una cuenta no ocupe el proceso entero.
describe('tiempo de proceso', () => {
  it('gastar hasta el tope da limite-de-proceso con los segundos que faltan; al vencer la ventana vuelve a haber turno', async () => {
    const { pedirTurno } = limitador({ procesoPorMinutoMs: 1_000 })
    const turno = await conTurno(pedirTurno('a'))
    turno.gastar(600)
    turno.gastar(399)
    turno.soltar()
    // Con 999 ms gastados aún hay turno.
    const otro = await conTurno(pedirTurno('a'))
    otro.gastar(1)
    otro.soltar()

    ahora += 20_400
    expect(await pedirTurno('a')).toEqual({ ok: false, motivo: 'limite-de-proceso', reintentarEnS: 40 })

    ahora += 39_600
    await conTurno(pedirTurno('a'))
  })

  it('lo gastado cuenta en cuanto se apunta, sin esperar a soltar el turno, y una petición en curso puede pasarse del tope', async () => {
    const { pedirTurno } = limitador({ procesoPorMinutoMs: 1_000 })
    const enCurso = await conTurno(pedirTurno('a'))

    enCurso.gastar(5_000)

    expect(await pedirTurno('a')).toMatchObject({ ok: false, motivo: 'limite-de-proceso' })
    enCurso.soltar()
  })

  it('las peticiones en cola reciben el rechazo al llegarles el turno si el tope se gastó mientras esperaban', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1, procesoPorMinutoMs: 1_000 })
    const primera = await conTurno(pedirTurno('a'))
    const enCola = [seguir(pedirTurno('a')), seguir(pedirTurno('a'))]
    await vaciar()

    primera.gastar(1_000)
    ahora += 10_000
    primera.soltar()
    await vaciar()

    expect(enCola.map((seguida) => seguida.turno)).toEqual([
      { ok: false, motivo: 'limite-de-proceso', reintentarEnS: 50 },
      { ok: false, motivo: 'limite-de-proceso', reintentarEnS: 50 },
    ])
    expect(vi.getTimerCount()).toBe(0)
    // Nadie se ha quedado con el turno: al vencer la ventana, hay.
    ahora += 50_000
    await conTurno(pedirTurno('a'))
  })

  it('si al pasar el turno la ventana ya ha vencido, lo gastado no cuenta y la de la cola lo recibe', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1, procesoPorMinutoMs: 1_000 })
    const primera = await conTurno(pedirTurno('a'))
    const enCola = seguir(pedirTurno('a'))
    await vaciar()

    primera.gastar(1_000)
    ahora += 60_000
    primera.soltar()
    await vaciar()

    expect(enCola.turno).toMatchObject({ ok: true })
  })

  it('el tope es por cuenta', async () => {
    const { pedirTurno } = limitador({ procesoPorMinutoMs: 1_000 })
    const deA = await conTurno(pedirTurno('a'))
    deA.gastar(1_000)
    deA.soltar()

    expect(await pedirTurno('a')).toMatchObject({ ok: false, motivo: 'limite-de-proceso' })
    await conTurno(pedirTurno('b'))
  })
})

describe('reloj', () => {
  // Con el reloj del sistema, si retrocede (un ajuste de hora), la ventana no vence a tiempo y Retry-After pasa de 60.
  it('por defecto es monótono: si el reloj del sistema retrocede, la ventana vence a su minuto y Retry-After no pasa de 60', async () => {
    vi.useRealTimers()
    let monotono = 5_000
    let sistema = Date.UTC(2026, 11, 3, 12)
    vi.spyOn(performance, 'now').mockImplementation(() => monotono)
    vi.spyOn(Date, 'now').mockImplementation(() => sistema)
    const { pedirTurno } = crearLimitador({ ...LIMITES, porMinuto: 1 })
    ;(await conTurno(pedirTurno('a'))).soltar()

    sistema -= 3_600_000
    monotono += 30_000
    expect(await pedirTurno('a')).toEqual({ ok: false, motivo: 'limite-por-minuto', reintentarEnS: 30 })

    monotono += 30_000
    await conTurno(pedirTurno('a'))
  })
})

describe('a la vez', () => {
  it('con aLaVez 2, las dos primeras tienen turno al momento y la tercera espera hasta que una suelta', async () => {
    const { pedirTurno } = limitador()

    const primera = seguir(pedirTurno('a'))
    const segunda = seguir(pedirTurno('a'))
    const tercera = seguir(pedirTurno('a'))
    await vaciar()

    expect(primera.turno).toMatchObject({ ok: true })
    expect(segunda.turno).toMatchObject({ ok: true })
    expect(tercera.turno).toBeUndefined()

    soltar(primera)
    await vaciar()

    expect(tercera.turno).toMatchObject({ ok: true })
  })

  it('la cola atiende por orden de llegada', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1 })
    const primera = await conTurno(pedirTurno('a'))
    const enCola = [seguir(pedirTurno('a')), seguir(pedirTurno('a')), seguir(pedirTurno('a'))]
    await vaciar()
    expect(enCola.map((seguida) => seguida.turno)).toEqual([undefined, undefined, undefined])

    primera.soltar()
    await vaciar()
    expect(enCola.map((seguida) => seguida.turno?.ok)).toEqual([true, undefined, undefined])

    soltar(enCola[0])
    await vaciar()
    expect(enCola.map((seguida) => seguida.turno?.ok)).toEqual([true, true, undefined])

    soltar(enCola[1])
    await vaciar()
    expect(enCola.map((seguida) => seguida.turno?.ok)).toEqual([true, true, true])
  })

  it('el turno que se suelta pasa al primero de la cola: una petición que llega después no se cuela', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1 })
    const primera = await conTurno(pedirTurno('a'))
    const enCola = seguir(pedirTurno('a'))

    primera.soltar()
    const nueva = seguir(pedirTurno('a'))
    await vaciar()

    expect(enCola.turno).toMatchObject({ ok: true })
    expect(nueva.turno).toBeUndefined()
  })

  it('con la cola llena, limite-a-la-vez y reintentarEnS 1', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1, enCola: 2 })
    await conTurno(pedirTurno('a'))
    seguir(pedirTurno('a'))
    seguir(pedirTurno('a'))

    expect(await pedirTurno('a')).toEqual({ ok: false, motivo: 'limite-a-la-vez', reintentarEnS: 1 })
  })

  it('una que espera más de esperaMaximaMs sale con limite-a-la-vez y deja de ocupar sitio en la cola', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1, enCola: 1 })
    const primera = await conTurno(pedirTurno('a'))
    const esperando = seguir(pedirTurno('a'))

    await vi.advanceTimersByTimeAsync(29_999)
    expect(esperando.turno).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(esperando.turno).toEqual({ ok: false, motivo: 'limite-a-la-vez', reintentarEnS: 1 })

    // Su sitio en la cola queda libre, y al soltar, el turno va a la que espera ahora y no a la que ya se fue.
    const otra = seguir(pedirTurno('a'))
    await vaciar()
    expect(otra.turno).toBeUndefined()
    primera.soltar()
    await vaciar()
    expect(otra.turno).toMatchObject({ ok: true })
  })

  it('la que recibe turno desde la cola deja de tener su temporizador de espera', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1 })
    const primera = await conTurno(pedirTurno('a'))
    const esperando = seguir(pedirTurno('a'))
    expect(vi.getTimerCount()).toBe(1)

    primera.soltar()
    await vaciar()

    expect(esperando.turno).toMatchObject({ ok: true })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('soltar() dos veces no libera dos turnos', async () => {
    const { pedirTurno } = limitador({ aLaVez: 2, enCola: 0 })
    const primera = await conTurno(pedirTurno('a'))
    await conTurno(pedirTurno('a'))

    primera.soltar()
    primera.soltar()

    await conTurno(pedirTurno('a'))
    expect(await pedirTurno('a')).toEqual({ ok: false, motivo: 'limite-a-la-vez', reintentarEnS: 1 })
  })
})

describe('por minuto', () => {
  it('con porMinuto 3, la cuarta del minuto da limite-por-minuto con los segundos que faltan; al vencer la ventana vuelve a haber turno', async () => {
    const { pedirTurno } = limitador({ porMinuto: 3 })
    for (let i = 0; i < 3; i++) (await conTurno(pedirTurno('a'))).soltar()

    ahora += 20_400
    expect(await pedirTurno('a')).toEqual({ ok: false, motivo: 'limite-por-minuto', reintentarEnS: 40 })
    // Redondeado hacia arriba: con un milisegundo por delante, 1 s.
    ahora += 39_599
    expect(await pedirTurno('a')).toEqual({ ok: false, motivo: 'limite-por-minuto', reintentarEnS: 1 })

    ahora += 1
    await conTurno(pedirTurno('a'))
  })

  it('cuenta también las que esperan en cola y las que la encuentran llena', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1, enCola: 1, porMinuto: 3 })
    await conTurno(pedirTurno('a'))
    seguir(pedirTurno('a'))
    expect(await pedirTurno('a')).toMatchObject({ ok: false, motivo: 'limite-a-la-vez' })

    expect(await pedirTurno('a')).toMatchObject({ ok: false, motivo: 'limite-por-minuto' })
  })

  // Si no, en el cambio de ventana las de la cola trabajarían sin contar en ninguna: `porMinuto` se aflojaría en hasta `enCola`.
  it('la petición de la cola que recibe el turno en otra ventana se cuenta en esa ventana', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1, porMinuto: 2 })
    const primera = await conTurno(pedirTurno('a'))
    const enCola = seguir(pedirTurno('a'))
    await vaciar()

    ahora += 60_000
    primera.soltar()
    await vaciar()

    expect(enCola.turno).toMatchObject({ ok: true })
    // En la ventana nueva ya cuenta una: cabe otra más (a la cola) y la tercera da limite-por-minuto.
    const segunda = seguir(pedirTurno('a'))
    const tercera = seguir(pedirTurno('a'))
    await vaciar()
    expect(segunda.turno).toBeUndefined()
    expect(tercera.turno).toEqual({ ok: false, motivo: 'limite-por-minuto', reintentarEnS: 60 })
  })
})

describe('claves', () => {
  it('claves distintas no se estorban', async () => {
    const { pedirTurno } = limitador({ aLaVez: 1, enCola: 0, porMinuto: 2 })
    const deA = await conTurno(pedirTurno('a'))
    expect(await pedirTurno('a')).toMatchObject({ ok: false, motivo: 'limite-a-la-vez' })

    await conTurno(pedirTurno('b'))

    deA.soltar()
    expect(await pedirTurno('a')).toMatchObject({ ok: false, motivo: 'limite-por-minuto' })
    expect(await pedirTurno('c')).toMatchObject({ ok: true })
  })

  it('tras soltar todo y vencer la ventana, claves() vuelve a 0', async () => {
    const { pedirTurno, claves } = limitador()
    const deA = await conTurno(pedirTurno('a'))
    const deB = await conTurno(pedirTurno('b'))
    expect(claves()).toBe(2)

    deA.soltar()
    deB.soltar()
    expect(claves()).toBe(2)

    ahora += 60_000
    expect(claves()).toBe(0)
  })

  it('una clave con un turno en curso no se borra aunque venza su ventana: sigue contando lo que tiene en curso', async () => {
    const { pedirTurno, claves } = limitador({ aLaVez: 1, enCola: 0 })
    const enCurso = await conTurno(pedirTurno('a'))

    ahora += 60_000
    expect(claves()).toBe(1)
    expect(await pedirTurno('a')).toMatchObject({ ok: false, motivo: 'limite-a-la-vez' })

    enCurso.soltar()
    await conTurno(pedirTurno('a'))
  })

  it('claveDeCuenta da el SHA-256 en hexadecimal del correo sin espacios a los lados ni mayúsculas, y no contiene el correo', () => {
    const correo = 'ana@ejemplo.com'

    const clave = claveDeCuenta(correo)

    expect(clave).toMatch(/^[0-9a-f]{64}$/)
    expect(clave).not.toContain(correo)
    expect(clave).not.toContain('ana')
    expect(claveDeCuenta('  Ana@Ejemplo.COM ')).toBe(clave)
    expect(claveDeCuenta('berta@ejemplo.com')).not.toBe(clave)
    expect(claveDeCuenta(' ABC ')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
