import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { cajaPlanta, catalogoBase, contienePunto, desplazarPoligono, distanciaAlBorde, moverElemento, rectangulo, type Elemento, type Punto } from '../../nucleo'
import { textos } from '../../textos'
import { useConflictos, useGruposDeAvisos } from '../estado/conflictos'
import { almacen, useEditor, type Seleccion } from '../estado/almacen'
import { alternarSeleccion, anadirTipo } from '../estado/elementos'
import { cortarArrastre, EVENTO_SOLTAR_TIPO, MIME_TIPO, pulsarAbertura, pulsarElemento, pulsarEstructura, UMBRAL_ARRASTRE_PX, type APlano, type DetalleSoltarTipo } from './arrastres'
import CapaAberturas from './capas/CapaAberturas'
import CapaCotas, { CotaLibre, CotasElemento, CotasEnPared } from './capas/CapaCotas'
import CapaConflictos from './capas/CapaConflictos'
import CapaElementos from './capas/CapaElementos'
import CapaEstructura, { PatronRayado } from './capas/CapaEstructura'
import CapaPines from './capas/CapaPines'
import CapaPlanta from './capas/CapaPlanta'
import CapaTiradores, { TiradorGiro } from './capas/CapaTiradores'
import type { AlPulsar } from './capas/comun'
import { ContextoLienzo, puntoDelPlano } from './usarPuntoDelPlano'
import BarraDeMueble from './BarraDeMueble'
import type { Tamano } from './colocarBarra'
import PistasDelPlano from './PistasDelPlano'
import { esTactil } from './tactil'
import { puntosDeSeleccion } from './puntosDeSeleccion'
import { aPantalla, aPlano as dePantallaAPlano, asomar, encuadrar, ESCALA_MAX, ESCALA_MIN, MARGEN_ENCUADRE_PX, pellizcar, RESERVA_BARRA_PX, zoomEn, type Vista2D } from './vista'
import ControlesDeVista from '../comunes/ControlesDeVista'
import Icono from '../comunes/Icono'
import './lienzo.css'

const ZOOM_POR_PX_RUEDA = 0.0015
/** Cada pulsación de Acercar o Alejar, alrededor del centro del plano. */
const FACTOR_ZOOM_BOTON = 1.25
const PX_POR_LINEA = 16
const VISTA_INICIAL: Vista2D = { x: 0, y: 0, escala: 1 }

/** `sobreBloqueado`: el toque empezó en un mueble bloqueado, que ya se seleccionó y deja pasar el toque para que el fondo haga pan. */
interface Arrastre { id: number; x: number; y: number; vista: Vista2D; movido: boolean; sobreBloqueado: boolean }
interface Pellizco { inicio: Vista2D; antes: [Punto, Punto] }
/** Giro con dos dedos (M-27): el mueble, su giro y posición al empezar, y el ángulo entre los dedos entonces. */
interface GiroConDedos { id: string; giro0: number; posicion: Punto; angulo0: number }

/** Lo que puede fallar un dedo al girar: una mesita mide en el móvil menos que la yema. */
const MARGEN_GIRO_PX = 24

/** Si el punto (px del svg) cae en la caja del mueble o a menos de `MARGEN_GIRO_PX` de ella. */
function juntoA(e: Elemento, vista: Vista2D, px: Punto): boolean {
  const caja = rectangulo(e.posicion, e.medidas.ancho, e.medidas.fondo, e.rotacion), p = dePantallaAPlano(vista, px)
  return contienePunto(caja, p) || distanciaAlBorde(caja, p) * vista.escala <= MARGEN_GIRO_PX
}

/** Ángulo, en grados, de la recta que une los dos dedos (y hacia abajo, como el plano). */
const anguloEntre = ([a, b]: [Punto, Punto]) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
/** La cinta métrica: el primer punto y el segundo, que sigue al puntero hasta que `fija` (segundo toque). */
interface Medida { a: Punto; b: Punto | null; fija: boolean }

const redondear = (p: Punto): Punto => ({ x: Math.round(p.x), y: Math.round(p.y) })

/** Los dos primeros dedos: los del pellizco. */
function dosToques(toques: Map<number, Punto>): [Punto, Punto] {
  const [a, b] = toques.values()
  return [a!, b!]
}

const pulsarPared = (indice: number) => almacen.getState().seleccionar({ tipo: 'pared', indice })
/** Intro o Espacio sobre un mueble con el foco (M-28): se selecciona sin arrastre. */
const seleccionarElemento = (id: string) => almacen.getState().seleccionar({ tipo: 'elemento', id })
/** Mayús+Intro: vuelve a la selección de antes del foco y alterna la pieza en ella (M-02). */
const alternarDesde = (id: string, previa: Seleccion) => {
  almacen.getState().seleccionar(previa)
  alternarSeleccion(id)
}

/** El plano con todo lo que flota sobre él, también la barra del editor, que está fuera de `.lienzo`. */
const zonaDelPlano = (el: Element): HTMLElement => el.closest<HTMLElement>('.editor__lienzo') ?? el.parentElement!

/** En el móvil la barra va en una esquina y no tapa la pared de abajo (editor.css). Sin matchMedia (jsdom), como en el móvil. */
const barraCentrada = (): boolean => globalThis.matchMedia?.('(min-width: 768px)').matches ?? false

/** El alto que tiene el plano sin ninguna hoja abierta (móvil). En escritorio, el suyo. */
function altoSinHoja(el: Element): number {
  const cuerpo = el.closest('.editor__cuerpo')
  return cuerpo === null ? 0 : cuerpo.clientHeight - (parseFloat(getComputedStyle(cuerpo).paddingBottom) || 0)
}

/**
 * Plano 2D en SVG. Todo se dibuja en cm dentro del `<g>` transformado. En el paso 1 lleva las cotas y los tiradores de la estancia;
 * en el paso 2, los muebles se mueven y giran, y recibe los tipos que se sueltan desde el catálogo.
 * `children` va encima de las capas, en las mismas coordenadas (el punto del puntero sale de `usePuntoDelPlano`).
 */
/**
 * `conFicha`: está abierta la ficha de lo elegido; en el móvil le quita alto al plano.
 */
export default function Lienzo({ children, conFicha = false }: { children?: ReactNode; conFicha?: boolean }) {
  const documento = useEditor((e) => e.documento)
  const seleccion = useEditor((e) => e.seleccion)
  const paso = useEditor((e) => e.paso)
  const conflictos = useConflictos()
  const grupos = useGruposDeAvisos()
  const avisosAbiertos = useEditor((e) => e.avisosAbiertos)
  const svg = useRef<SVGSVGElement>(null)
  const plano = useRef<SVGGElement>(null)
  const vistaActual = useRef<Vista2D>(VISTA_INICIAL)
  const [vista, setVista] = useState<Vista2D>(VISTA_INICIAL)
  const [arrastrando, setArrastrando] = useState(false)
  const arrastre = useRef<Arrastre | null>(null)
  const [arrastrado, setArrastrado] = useState<string | null>(null)
  // Cinta métrica (M-06): midiendo, los muebles no se pulsan y un toque en el fondo fija un punto; no se guarda nada.
  const [midiendo, setMidiendo] = useState(false)
  const [medida, setMedida] = useState<Medida | null>(null)
  const [pasoVisto, setPasoVisto] = useState(paso)
  if (paso !== pasoVisto) {
    setPasoVisto(paso)
    setMidiendo(false)
    setMedida(null)
  }
  const alternarMedir = () => {
    setMidiendo(!midiendo)
    setMedida(null)
  }
  const fijarPunto = (p: Punto) =>
    setMedida((m) => (m === null || m.fija ? { a: p, b: null, fija: false } : { ...m, b: p, fija: true }))
  // Dedos sobre el plano, en px del svg, caigan donde caigan; con dos, pellizco.
  const toques = useRef(new Map<number, Punto>())
  const pellizco = useRef<Pellizco | null>(null)
  const giroConDedos = useRef<GiroConDedos | null>(null)
  // El mueble elegido antes del primer dedo: si uno de los dos cae en él o al lado, giran en lugar de hacer zoom (M-27).
  const elegidoAntes = useRef<string | null>(null)
  // Lo elegido antes del primer dedo: si acaba en pellizco, ese dedo no quería elegir nada.
  const seleccionPrevia = useRef<Seleccion>(null)
  // Mientras no se mueva a mano, al cambiar el tamaño (abrir una hoja en el móvil) se vuelve a encuadrar.
  const movidaAMano = useRef(false)
  const tamano = useRef<Tamano>({ ancho: 0, alto: 0 })
  // Cambió de tamaño con un dedo en el plano: el ajuste espera a que se levante, o el mueble se iría de debajo.
  const ajustePendiente = useRef<(() => void) | null>(null)
  // Con la ficha de algo elegido abierta se conserva el zoom de sin ella: encuadrar en lo que queda lo dejaría diminuto.
  const claveElegido = conFicha ? JSON.stringify(seleccion) : ''
  const fichaAbierta = useRef(conFicha)
  const enFicha = useRef(false)
  const pedirAjuste = useRef<(() => void) | null>(null)
  // El mismo tamaño, para pintar: la barra del mueble no se sale de él.
  const [tamanoSvg, setTamanoSvg] = useState<Tamano>({ ancho: 0, alto: 0 })
  const contexto = useMemo(() => ({ plano, vista: vistaActual }), [])
  // Paso 1: pulsar una abertura o una pieza de estructura la selecciona y empieza a arrastrarla.
  const aPlano: APlano = (ev) => puntoDelPlano(contexto, ev)
  const pulsar: Record<'abertura' | 'estructura' | 'elemento', AlPulsar> = {
    abertura: (id, ev) => pulsarAbertura(aPlano, id, ev),
    estructura: (id, ev) => pulsarEstructura(aPlano, id, ev),
    elemento: (id, ev) => pulsarElemento(aPlano, id, ev, setArrastrado),
  }

  // Escape termina de medir (y usarAtajos suelta la selección, que da igual).
  useEffect(() => {
    if (!midiendo) return
    const alPulsarTecla = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      setMidiendo(false)
      setMedida(null)
    }
    window.addEventListener('keydown', alPulsarTecla)
    return () => window.removeEventListener('keydown', alPulsarTecla)
  }, [midiendo])

  const aplicar = useCallback((f: (v: Vista2D) => Vista2D) => {
    vistaActual.current = f(vistaActual.current)
    setVista(vistaActual.current)
  }, [])

  /** Encuadra la estancia con sus muros, con el zoom de un plano de `altoDelZoom` px si se da; false si el svg aún no tiene tamaño. */
  const encuadrarVista = useCallback((altoDelZoom?: number): boolean => {
    const doc = almacen.getState().documento
    const caja = svg.current?.getBoundingClientRect()
    if (!doc || !caja || caja.width === 0 || caja.height === 0) return false
    const { planta, grosorPared } = doc.estancia
    const alto = Math.max(altoDelZoom ?? 0, caja.height)
    aplicar(() => {
      const v = encuadrar(desplazarPoligono(planta, grosorPared), caja.width, alto - (barraCentrada() ? RESERVA_BARRA_PX : 0))
      return { ...v, y: v.y - (alto - caja.height) / 2 }
    })
    movidaAMano.current = false
    tamano.current = { ancho: caja.width, alto: caja.height }
    setTamanoSvg(tamano.current)
    return true
  }, [aplicar])

  const zoomPorBoton = (factor: number) => {
    const caja = svg.current?.getBoundingClientRect()
    const centro = caja ? { x: caja.width / 2, y: caja.height / 2 } : { x: 0, y: 0 }
    movidaAMano.current = true
    aplicar((v) => zoomEn(v, factor, centro))
  }

  useEffect(() => {
    const el = svg.current
    if (!el) return
    let encuadrado = encuadrarVista()
    const ajustar = () => {
      ajustePendiente.current = null
      const { documento: doc, seleccion: s } = almacen.getState()
      const puntos = doc && fichaAbierta.current ? puntosDeSeleccion(doc, s) : []
      const caja = el.getBoundingClientRect()
      const antes = tamano.current
      const cambia = caja.width !== antes.ancho || caja.height !== antes.alto || puntos.length > 0 !== enFicha.current
      enFicha.current = puntos.length > 0
      if (!encuadrado || (cambia && !movidaAMano.current)) {
        encuadrado = encuadrarVista(enFicha.current ? altoSinHoja(el) : undefined)
      } else if (cambia) {
        // Movido a mano: se conserva lo que había en el centro.
        tamano.current = { ancho: caja.width, alto: caja.height }
        setTamanoSvg(tamano.current)
        aplicar((v) => ({ ...v, x: v.x + (caja.width - antes.ancho) / 2, y: v.y + (caja.height - antes.alto) / 2 }))
      }
      // Solo si una hoja le quita alto al plano: en escritorio no se mueve al elegir.
      if (!encuadrado || puntos.length === 0 || altoSinHoja(el) <= caja.height + 1) return
      aplicar((v) => {
        const { minY, maxY } = cajaPlanta(puntos.map((p) => aPantalla(v, p)))
        return asomar(v, minY, maxY, caja.height, barraCentrada() ? MARGEN_ENCUADRE_PX : 0)
      })
    }
    const pedir = () => {
      if (toques.current.size > 0) ajustePendiente.current = ajustar
      else ajustar()
    }
    pedirAjuste.current = pedir
    const observador = new ResizeObserver(pedir)
    observador.observe(el)
    // React registra la rueda como pasiva: hace falta un oyente propio para poder cancelar el desplazamiento de la página.
    const rueda = (ev: WheelEvent) => {
      ev.preventDefault()
      const caja = el.getBoundingClientRect()
      const delta = ev.deltaMode === 1 ? ev.deltaY * PX_POR_LINEA : ev.deltaY
      movidaAMano.current = true
      aplicar((v) => zoomEn(v, Math.exp(-delta * ZOOM_POR_PX_RUEDA), { x: ev.clientX - caja.left, y: ev.clientY - caja.top }))
    }
    // También sobre la barra del mueble y la del editor, que flotan fuera del svg.
    const zona = zonaDelPlano(el)
    zona.addEventListener('wheel', rueda, { passive: false })
    return () => {
      observador.disconnect()
      zona.removeEventListener('wheel', rueda)
    }
  }, [aplicar, encuadrarVista])

  // La ficha puede abrirse, o cambiar de mueble, sin que cambie el tamaño del plano.
  useLayoutEffect(() => {
    fichaAbierta.current = conFicha
    pedirAjuste.current?.()
  }, [conFicha, claveElegido])

  // Paso 2: un tipo arrastrado desde el catálogo, con el ratón o con el dedo desde su asa, se añade donde se suelta.
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const soltar = (ev: Event) => {
      const detalle = (ev as CustomEvent<DetalleSoltarTipo>).detail
      if (almacen.getState().paso === 2) anadirTipo(detalle.tipo, puntoDelPlano(contexto, detalle))
    }
    // Con el ratón, el arrastre es el de HTML5. Oyentes propios, no de React: la barra del editor no la pinta este componente.
    const pasarPorEncima = (ev: DragEvent) => {
      if (almacen.getState().paso !== 2 || !ev.dataTransfer?.types.includes(MIME_TIPO)) return
      ev.preventDefault()
      ev.dataTransfer.dropEffect = 'copy'
    }
    const soltarConRaton = (ev: DragEvent) => {
      const tipo = ev.dataTransfer?.getData(MIME_TIPO)
      if (almacen.getState().paso !== 2 || !tipo) return
      ev.preventDefault()
      anadirTipo(tipo, puntoDelPlano(contexto, ev))
    }
    const zona = zonaDelPlano(el)
    el.addEventListener(EVENTO_SOLTAR_TIPO, soltar)
    zona.addEventListener('dragover', pasarPorEncima)
    zona.addEventListener('drop', soltarConRaton)
    return () => {
      el.removeEventListener(EVENTO_SOLTAR_TIPO, soltar)
      zona.removeEventListener('dragover', pasarPorEncima)
      zona.removeEventListener('drop', soltarConRaton)
    }
  }, [contexto])

  // Tras levantar el dedo, el navegador manda un clic a lo que haya entonces ahí: la ficha recién salida, con «Borrar».
  // En el plano nada usa el clic (todo va por `pointerdown`), así que se anula. Con él se iría el foco del campo: se quita a mano.
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const alLevantar = (ev: TouchEvent) => {
      if (!ev.cancelable) return
      ev.preventDefault()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    }
    el.addEventListener('touchend', alLevantar, { passive: false })
    return () => el.removeEventListener('touchend', alLevantar)
  }, [])

  // Un dedo que se levanta deja de contar aunque se suelte fuera del plano; con uno solo, el pellizco acaba.
  useEffect(() => {
    const quitar = (ev: globalThis.PointerEvent) => {
      if (!toques.current.delete(ev.pointerId)) return
      if (toques.current.size === 0) {
        elegidoAntes.current = null
        ajustePendiente.current?.()
      }
      if (giroConDedos.current && toques.current.size < 2) {
        // Levantar un dedo termina el giro: un solo paso de deshacer.
        giroConDedos.current = null
        setArrastrado(null)
        almacen.getState().terminarGrupo()
        return
      }
      if (!pellizco.current) return
      pellizco.current = toques.current.size >= 2 ? { inicio: vistaActual.current, antes: dosToques(toques.current) } : null
    }
    window.addEventListener('pointerup', quitar, true)
    window.addEventListener('pointercancel', quitar, true)
    return () => {
      window.removeEventListener('pointerup', quitar, true)
      window.removeEventListener('pointercancel', quitar, true)
    }
  }, [])

  const enSvg = (ev: PointerEvent<SVGSVGElement>): Punto => {
    const caja = ev.currentTarget.getBoundingClientRect()
    return { x: ev.clientX - caja.left, y: ev.clientY - caja.top }
  }

  // En captura: ven todos los dedos, también los que caen en una pieza.
  const alBajarCualquiera = (ev: PointerEvent<SVGSVGElement>) => {
    toques.current.set(ev.pointerId, enSvg(ev))
    if (toques.current.size === 1) {
      // Solo cuenta si ya estaba seleccionado ANTES de este toque (la captura corre antes de que la pieza lo seleccione):
      // así dos dedos sobre cualquier otro mueble siguen siendo zoom.
      // Con «Seleccionar varios» un toque quita o añade, no gira.
      const { seleccion: s, variosActivo } = almacen.getState()
      seleccionPrevia.current = s
      elegidoAntes.current = s?.tipo === 'elemento' && !variosActivo ? s.id : null
      return
    }
    if (toques.current.size < 2) return
    // Desde el segundo dedo no se pulsa nada: los dos primeros amplían y desplazan el plano.
    ev.stopPropagation()
    if (pellizco.current || giroConDedos.current) return
    for (const id of toques.current.keys()) if (id !== ev.pointerId) cortarArrastre(id)
    arrastre.current = null
    setArrastrando(false)
    if (typeof ev.currentTarget.setPointerCapture === 'function') ev.currentTarget.setPointerCapture(ev.pointerId)
    // El primer dedo pudo elegir el mueble de al lado: vuelve lo que había.
    if (almacen.getState().seleccion !== seleccionPrevia.current) almacen.getState().seleccionar(seleccionPrevia.current)
    // Con un dedo en el mueble elegido o junto a él (libre, paso 2, sin medir), los dos lo giran; si no, pellizco.
    const e = paso === 2 && !midiendo ? documento?.elementos.find((x) => x.id === elegidoAntes.current) : undefined
    if (e && !e.bloqueado && dosToques(toques.current).some((p) => juntoA(e, vistaActual.current, p))) {
      giroConDedos.current = { id: e.id, giro0: e.rotacion, posicion: e.posicion, angulo0: anguloEntre(dosToques(toques.current)) }
      setArrastrado(e.id)
      return
    }
    pellizco.current = { inicio: vistaActual.current, antes: dosToques(toques.current) }
  }

  const alMoverCualquiera = (ev: PointerEvent<SVGSVGElement>) => {
    if (!toques.current.has(ev.pointerId)) return
    toques.current.set(ev.pointerId, enSvg(ev))
    const g = giroConDedos.current
    if (g) {
      ev.stopPropagation()
      // Como el círculo de giro: de 90° en 90° (el giro de partida cuenta, para no enderezar uno libre de golpe).
      const giro = Math.round((g.giro0 + anguloEntre(dosToques(toques.current)) - g.angulo0) / 90) * 90
      const normal = ((giro % 360) + 360) % 360
      almacen.getState().cambiar((d) => moverElemento(d, catalogoBase, g.id, g.posicion, normal, false), `girar:${g.id}`)
      return
    }
    const p = pellizco.current
    if (!p) return
    ev.stopPropagation()
    movidaAMano.current = true
    aplicar(() => pellizcar(p.inicio, p.antes, dosToques(toques.current)))
  }

  // Solo llegan aquí los toques que ninguna capa ha atendido: el fondo.
  const alBajar = (ev: PointerEvent<SVGSVGElement>) => {
    if (ev.button !== 0 && ev.button !== 1) return
    const sobreBloqueado = ev.target instanceof Element && ev.target.closest('[data-bloqueado]') !== null
    arrastre.current = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, vista: vistaActual.current, movido: false, sobreBloqueado }
    if (typeof ev.currentTarget.setPointerCapture === 'function') ev.currentTarget.setPointerCapture(ev.pointerId)
  }

  const alMover = (ev: PointerEvent<SVGSVGElement>) => {
    // Con el primer punto fijado, el segundo sigue al puntero mientras no haya un botón pulsado (eso es un pan, o un toque
    // que fijará el punto al soltar; con el dedo no hay movimiento sin toque: se queda el punto solo).
    const a = arrastre.current
    if (midiendo && medida !== null && !medida.fija && a === null) setMedida({ ...medida, b: redondear(aPlano(ev)) })
    if (!a || a.id !== ev.pointerId) return
    const dx = ev.clientX - a.x, dy = ev.clientY - a.y
    if (!a.movido && Math.hypot(dx, dy) < UMBRAL_ARRASTRE_PX) return
    if (!a.movido) setArrastrando(true)
    a.movido = true
    movidaAMano.current = true
    aplicar(() => ({ ...a.vista, x: a.vista.x + dx, y: a.vista.y + dy }))
  }

  const alSoltar = (ev: PointerEvent<SVGSVGElement>, cancelado: boolean) => {
    const a = arrastre.current
    if (!a || a.id !== ev.pointerId) return
    arrastre.current = null
    setArrastrando(false)
    if (a.movido || cancelado) return
    // Un toque sin arrastre: midiendo fija un punto (en cm enteros); si no, suelta la selección (salvo que el toque
    // fuera sobre un bloqueado, que ya quedó seleccionado).
    if (midiendo) fijarPunto(redondear(aPlano(ev)))
    else if (!a.sobreBloqueado) almacen.getState().seleccionar(null)
  }

  if (!documento) return null
  const elegido = seleccion?.tipo === 'elemento' ? documento.elementos.find((e) => e.id === seleccion.id) : undefined
  const enArrastre = arrastrado === null ? undefined : documento.elementos.find((e) => e.id === arrastrado)

  return (
    <div className="lienzo">
      <svg
        ref={svg}
        className={`lienzo__svg${arrastrando ? ' lienzo__svg--arrastrando' : ''}${midiendo ? ' lienzo__svg--midiendo' : ''}`}
        role="group"
        aria-label={textos.lienzo.plano}
        onPointerDownCapture={alBajarCualquiera}
        onPointerMoveCapture={alMoverCualquiera}
        onPointerDown={alBajar}
        onPointerMove={alMover}
        onPointerUp={(ev) => alSoltar(ev, false)}
        onPointerCancel={(ev) => alSoltar(ev, true)}
      >
        <defs><PatronRayado id="lienzo-rayado" /></defs>
        {/* --escala deja el texto del plano a tamaño constante en pantalla (lienzo.css). */}
        <g ref={plano} transform={`translate(${vista.x} ${vista.y}) scale(${vista.escala})`} style={{ '--escala': vista.escala } as CSSProperties}>
          <ContextoLienzo.Provider value={contexto}>
            {/* Midiendo, nada se pulsa (ni muebles, ni paredes, ni esquinas): el toque cae al fondo y fija un punto. */}
            <CapaPlanta documento={documento} seleccion={seleccion} alPulsarPared={paso === 1 && !midiendo ? pulsarPared : undefined} />
            <CapaEstructura documento={documento} seleccion={seleccion} vigas={false} alPulsar={paso === 1 && !midiendo ? pulsar.estructura : undefined} />
            <CapaAberturas documento={documento} seleccion={seleccion} alPulsar={paso === 1 && !midiendo ? pulsar.abertura : undefined} />
            <CapaElementos documento={documento} conflictos={conflictos} seleccion={seleccion} alPulsar={paso === 2 && !midiendo ? pulsar.elemento : undefined}
              alSeleccionar={paso === 2 && !midiendo ? seleccionarElemento : undefined} alAlternar={paso === 2 && !midiendo ? alternarDesde : undefined}
              escala={vista.escala} />
            {/* Las vigas van por el techo: encima de los muebles. */}
            <CapaEstructura documento={documento} seleccion={seleccion} vigas alPulsar={paso === 1 && !midiendo ? pulsar.estructura : undefined} />
            <CapaConflictos conflictos={conflictos} />
            {avisosAbiertos && <CapaPines documento={documento} grupos={grupos} escala={vista.escala} />}
            {paso === 1 && (
              <>
                <CapaCotas documento={documento} seleccion={seleccion} escala={vista.escala} soloVer={midiendo} />
                <CotasEnPared documento={documento} seleccion={seleccion} escala={vista.escala} />
                {!midiendo && <CapaTiradores documento={documento} seleccion={seleccion} escala={vista.escala} />}
              </>
            )}
            {paso === 2 && enArrastre && <CotasElemento documento={documento} elemento={enArrastre} />}
            {paso === 2 && elegido && !elegido.bloqueado && !midiendo && <TiradorGiro elemento={elegido} planta={documento.estancia.planta} escala={vista.escala} avisar={setArrastrado} />}
            {midiendo && medida && <CotaLibre a={medida.a} b={medida.b} escala={vista.escala} />}
            {children}
          </ContextoLienzo.Provider>
        </g>
      </svg>
      {/* Arrastrando o girando se quita: taparía el sitio al que va el mueble. */}
      {paso === 2 && elegido && arrastrado === null && !midiendo && (
        <BarraDeMueble e={elegido} planta={documento.estancia.planta} vista={vista} lienzo={tamanoSvg} />
      )}
      <ControlesDeVista>
        <div className="lienzo__controles" role="group" aria-label={textos.lienzo.controles}>
          <span className="lienzo__separador" aria-hidden="true" />
          <button type="button" className="boton-icono lienzo__medir" aria-label={textos.lienzo.medir} title={textos.lienzo.medirPista}
            aria-pressed={midiendo} onClick={alternarMedir}>
            <Icono nombre="regla" /><span className="controles__texto">{textos.lienzo.medir}</span>
          </button>
          <span className="lienzo__separador" aria-hidden="true" />
          <button type="button" className="boton-icono lienzo__zoom" aria-label={textos.lienzo.alejar} title={textos.lienzo.alejar}
            disabled={vista.escala <= ESCALA_MIN} onClick={() => zoomPorBoton(1 / FACTOR_ZOOM_BOTON)}>
            <Icono nombre="menos" />
          </button>
          <button type="button" className="boton-icono lienzo__zoom" aria-label={textos.lienzo.acercar} title={textos.lienzo.acercar}
            disabled={vista.escala >= ESCALA_MAX} onClick={() => zoomPorBoton(FACTOR_ZOOM_BOTON)}>
            <Icono nombre="mas" />
          </button>
          <span className="lienzo__separador" aria-hidden="true" />
          <button type="button" className="boton-icono lienzo__encuadrar" aria-label={textos.lienzo.encuadrar} title={textos.lienzo.encuadrar} onClick={() => encuadrarVista()}>
            <Icono nombre="encuadrar" /><span className="controles__texto">{textos.lienzo.encuadrar}</span>
          </button>
          <PistasDelPlano midiendo={midiendo} />
          {midiendo && medida?.fija !== true && <p className="lienzo__pistas lienzo__pistas--medir">{textos.lienzo.medirPaso(medida !== null, esTactil())}</p>}
        </div>
      </ControlesDeVista>
    </div>
  )
}
