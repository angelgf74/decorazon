import { memo } from 'react'
import { huellasEnPlanta, rectangulo, type DefinicionTipo, type Elemento } from '../../../nucleo'
import { llenaSuHuella, simboloDe } from '../simbolo'
import { puntos } from './comun'

const COLOR_SIN_ZONA = '#d8d2ca'
const TINTA = '#2b2622'

/** El dibujo del mueble visto desde arriba. No se pulsa: los toques son de la huella, que ocupa la caja entera. */
function Simbolo({ def, e }: { def: DefinicionTipo; e: Elemento }) {
  return (
    <g className="capa-elementos__simbolo" transform={`translate(${e.posicion.x} ${e.posicion.y}) rotate(${e.rotacion})`} pointerEvents="none">
      {simboloDe(def, e).map((t, i) => t.grosor === undefined
        ? <path key={i} d={t.d} fill={t.color} fillOpacity={t.opacidad} fillRule="evenodd" stroke={TINTA} strokeOpacity={0.55} strokeWidth={0.8} />
        // El grueso de un tubo son cm del plano. En línea gana al `non-scaling-stroke` de lienzo.css y del plano exportado.
        : <path key={i} d={t.d} fill="none" stroke={t.color} strokeOpacity={t.opacidad} strokeWidth={t.grosor} strokeLinecap="round" strokeLinejoin="round"
            style={{ vectorEffect: 'none' }} />)}
    </g>
  )
}

/**
 * Una pieza en planta: su huella con el color de su primera zona, el símbolo encima, el contorno (la caja con la que choca,
 * que un conflicto pinta de rojo) y las aperturas. La usan el plano (`CapaElementos`) y la miniatura del catálogo
 * (`MiniaturaDeTipo`): lo que se ve en la tarjeta es lo que se verá en el plano. Sin `def` (un tipo que ya no existe), un
 * rectángulo con sus medidas.
 */
function Pieza({ def, e, elegido = false }: { def: DefinicionTipo | undefined; e: Elemento; elegido?: boolean }) {
  const huellas = def ? huellasEnPlanta(def, e) : [rectangulo(e.posicion, e.medidas.ancho, e.medidas.fondo, e.rotacion)]
  const llena = !def || llenaSuHuella(def)
  const zona = def?.zonasColor[0]
  const relleno = zona ? (e.colores[zona.clave] ?? zona.defecto) : COLOR_SIN_ZONA
  return (
    <>
      {/* La selección es un halo por debajo: el contorno rojo de un conflicto sigue a la vista. */}
      {elegido && huellas.map((h, i) => <polygon key={`h${i}`} className="capa-elementos__halo" points={puntos(h)} />)}
      {/* `transparent` y no `none`: lo que no llena su caja también se pulsa en toda ella. */}
      {huellas.map((h, i) => <polygon key={i} className="capa-elementos__huella" points={puntos(h)} fill={llena ? relleno : 'transparent'} />)}
      {def && <Simbolo def={def} e={e} />}
      {huellas.map((h, i) => <polygon key={`c${i}`} className="capa-elementos__contorno" points={puntos(h)} strokeOpacity={llena ? undefined : 0.25} />)}
      {def?.zonasApertura(e).map((z, i) => (
        <polygon key={`a${i}`} className="capa-elementos__apertura" points={puntos(z.huella)} strokeDasharray="6 4" />
      ))}
    </>
  )
}

// El núcleo conserva la referencia de los muebles que no cambian: arrastrar uno o hacer zoom no vuelve a dibujar los demás.
export default memo(Pieza)
