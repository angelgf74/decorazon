import { useLayoutEffect, useRef, useState } from 'react'
import { cajaPlanta, rectangulo, tiradorDeGiro, type Elemento, type Punto } from '../../nucleo'
import AccionesDeMueble from '../paneles/AccionesDeMueble'
import { SEPARACION_GIRO_CM } from './capas/CapaTiradores'
import { colocarBarra, type Tamano } from './colocarBarra'
import { aPantalla, type Vista2D } from './vista'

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
  const { x, y } = colocarBarra(caja, tamano, lienzo, tirador)
  return (
    <div ref={barra} className="lienzo__barra" style={{ transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` }}>
      <AccionesDeMueble e={e} en3d={false} compacta />
    </div>
  )
}
