import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { cajaPlanta, rectangulo, tiradorDeGiro, type Elemento, type Punto } from '../../nucleo'
import AccionesDeMueble from '../paneles/AccionesDeMueble'
import { SEPARACION_GIRO_CM } from './capas/CapaTiradores'
import { colocarBarra, type Tamano } from './colocarBarra'
import { aPantalla, type Vista2D } from './vista'

/** Con el dedo no hay puntero que se aparte: la barra se queda quieta este tiempo tras el último toque. */
const QUIETA_CON_EL_DEDO_MS = 1500

/** Las acciones del mueble seleccionado, flotando a su lado. Va fuera del svg: dentro, sus toques llegarían al plano. */
export default function BarraDeMueble({ e, planta, vista, lienzo }: { e: Elemento; planta: Punto[]; vista: Vista2D; lienzo: Tamano }) {
  const barra = useRef<HTMLDivElement>(null)
  const [tamano, setTamano] = useState<Tamano>({ ancho: 0, alto: 0 })
  // Su tamaño cambia con el tipo («Voltear» no está en todos), con el de letra y al ocultarla la hoja del móvil: se mide.
  useLayoutEffect(() => {
    const el = barra.current!
    const medir = () => setTamano({ ancho: el.offsetWidth, alto: el.offsetHeight })
    medir()
    const observador = new ResizeObserver(medir)
    observador.observe(el)
    return () => observador.disconnect()
  }, [])
  const caja = cajaPlanta(rectangulo(e.posicion, e.medidas.ancho, e.medidas.fondo, e.rotacion).map((p) => aPantalla(vista, p)))
  const tirador = e.bloqueado ? null : aPantalla(vista, tiradorDeGiro(planta, e, SEPARACION_GIRO_CM).centro)
  const sitio = colocarBarra(caja, tamano, lienzo, tirador)
  // Tras pulsar en ella no se mueve hasta que el puntero se aparta: girar cambia su sitio, y la segunda pulsación caería en
  // el plano y soltaría la selección. Mover el plano o hacer zoom también la recoloca. Con el teclado no hace falta.
  const [quieta, setQuieta] = useState<{ sitio: Punto; vista: Vista2D } | null>(null)
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(espera.current), [])
  const { x, y } = quieta !== null && quieta.vista === vista ? quieta.sitio : sitio
  const alPulsar = (ev: MouseEvent) => {
    if (ev.detail === 0) return
    clearTimeout(espera.current)
    setQuieta({ sitio: { x, y }, vista })
    if ((ev.nativeEvent as PointerEvent).pointerType !== 'mouse') espera.current = setTimeout(() => setQuieta(null), QUIETA_CON_EL_DEDO_MS)
  }
  return (
    <div ref={barra} className="lienzo__barra" onClickCapture={alPulsar} onPointerLeave={(ev) => { if (ev.pointerType === 'mouse') setQuieta(null) }}
      style={{ transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` }}>
      <AccionesDeMueble e={e} en3d={false} compacta />
    </div>
  )
}
