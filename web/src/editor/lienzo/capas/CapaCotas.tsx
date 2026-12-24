import type { PointerEvent } from 'react'
import {
  catalogoBase, cotasAParedes, cotasEnPared, escalar, hueco, huellasEnPlanta, imantar, longitudPared, rectangulo, sumar,
  type DocumentoDiseno, type Elemento, type Punto,
} from '../../../nucleo'
import { textos } from '../../../textos'
import { almacen, type Seleccion } from '../../estado/almacen'
import { esBotonPrincipal } from './comun'

/** `soloVer`: las cotas no se pulsan (la hoja para imprimir, un diseño compartido). */
interface Props { documento: DocumentoDiseno; seleccion: Seleccion; escala: number; soloVer?: boolean }

/** Distancia en px de pantalla de la línea de cota a la cara exterior del muro. */
const SEPARACION_COTA_PX = 34

/** Del centro de la medida al del nombre de su pared, que va por fuera: con la cota a 34 px cabe en el margen del encuadre. */
const SEPARACION_NOMBRE_PX = 17

/** La pared elegida o la de la puerta, ventana o radiador elegidos; null con cualquier otra cosa. */
function paredDeLaSeleccion({ aberturas, estructura }: DocumentoDiseno, s: Seleccion): number | null {
  if (s?.tipo === 'pared') return s.indice
  if (s?.tipo === 'abertura') return aberturas.find((a) => a.id === s.id)?.pared ?? null
  const e = s?.tipo === 'estructura' ? estructura.find((x) => x.id === s.id) : undefined
  return e?.tipo === 'radiador' ? e.pared : null
}

/**
 * Cota de longitud de cada pared, por fuera del muro; pulsarla selecciona la pared. Con algo de una pared elegido, cada una
 * lleva además su nombre: el panel dice «Pared 2» y hay que saber cuál es (M-53).
 */
export default function CapaCotas({ documento, seleccion, escala, soloVer = false }: Props) {
  const { planta, grosorPared } = documento.estancia
  const fuera = grosorPared + SEPARACION_COTA_PX / escala

  const pared = soloVer ? null : paredDeLaSeleccion(documento, seleccion)

  const pulsar = (i: number) => (ev: PointerEvent<SVGGElement>) => {
    if (!esBotonPrincipal(ev)) return
    ev.stopPropagation()
    almacen.getState().seleccionar({ tipo: 'pared', indice: i })
  }

  /** Si la planta entra hacia dentro en el vértice `i` (el entrante de una L): el lado que sale se aleja del interior del que llega. */
  const haciaDentro = (i: number): boolean => {
    const v = (i + planta.length) % planta.length
    const { n } = hueco(planta, (v + planta.length - 1) % planta.length, 0), { d } = hueco(planta, v, 0)
    return d.x * n.x + d.y * n.y < -0.01
  }
  /** En qué parte de la pared van sus textos. Con nombre ocupan el doble: en un entrante se apartan de la esquina, donde se pisarían. */
  const sitio = (i: number): number => {
    if (pared === null || haciaDentro(i) === haciaDentro(i + 1)) return 1 / 2
    return haciaDentro(i) ? 3 / 4 : 1 / 4
  }

  return (
    <g className={`capa-cotas${soloVer ? ' capa-cotas--solo-ver' : ''}`}>
      {planta.map((_, i) => {
        const l = longitudPared(planta, i)
        const h = hueco(planta, i, 0)
        const a = sumar(h.cercano, escalar(h.n, -fuera))
        const b = sumar(a, escalar(h.d, l))
        const m = sumar(a, escalar(h.d, l * sitio(i)))
        // Hacia fuera: debajo de la medida en las paredes de abajo y encima en las demás. En la pared vertical de un entrante,
        // del lado contrario a la esquina: al otro quedaría a la altura del nombre de la pared vecina.
        const s = sitio(i)
        const debajo = s !== 1 / 2 && Math.abs(h.d.y) > 0.5 ? (s > 1 / 2) === h.d.y > 0 : h.n.y < -0.5
        const nombre = (debajo ? 1 : -1) * SEPARACION_NOMBRE_PX / escala
        return (
          <g key={i} data-cota={i} className={`capa-cotas__cota${pared === i ? ' lienzo--seleccionado' : ''}`} onPointerDown={soloVer ? undefined : pulsar(i)}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <text className="lienzo__texto" x={m.x} y={m.y}>{`${Math.round(l)} cm`}</text>
            {pared !== null && <text className="lienzo__texto capa-cotas__pared" x={m.x} y={m.y + nombre}>{`${textos.propiedades.pared} ${i + 1}`}</text>}
          </g>
        )
      })}
    </g>
  )
}

/** Las huellas de los demás muebles, para acotar hasta ellos; lo pisable (alfombras) no corta una cota. */
function huellasVecinas(documento: DocumentoDiseno, id: string): Punto[][] {
  return documento.elementos.flatMap((x) => {
    if (x.id === id) return []
    const def = catalogoBase.get(x.tipo)
    if (!def) return [rectangulo(x.posicion, x.medidas.ancho, x.medidas.fondo, x.rotacion)]
    return def.pisable ? [] : huellasEnPlanta(def, x)
  })
}

/** Paso 2, mientras se arrastra un elemento: su distancia a las paredes o al vecino que esté antes, y, resaltadas, las paredes a las que se pega. */
export function CotasElemento({ documento, elemento: e }: { documento: DocumentoDiseno; elemento: Elemento }) {
  const { planta } = documento.estancia
  const cotas = cotasAParedes(planta, rectangulo(e.posicion, e.medidas.ancho, e.medidas.fondo, e.rotacion), huellasVecinas(documento, e.id))
  const { pegadoA } = imantar(documento, catalogoBase, e, { libre: e.rotacion % 90 !== 0 })
  const paredes = pegadoA.filter((p) => p.startsWith('pared:')).map((p) => Number(p.slice('pared:'.length)))
  return (
    <g className="capa-cotas capa-cotas--elemento">
      {paredes.map((i) => {
        const a = planta[i], b = planta[(i + 1) % planta.length]
        return a && b ? <line key={`p${i}`} data-pared-pegada={i} className="capa-cotas__pegada" x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null
      })}
      {cotas.map((c, i) => {
        const m = escalar(sumar(c.desde, c.hasta), 0.5)
        return (
          <g key={i} data-cota-elemento={i} className="capa-cotas__cota">
            <line x1={c.desde.x} y1={c.desde.y} x2={c.hasta.x} y2={c.hasta.y} />
            <text className="lienzo__texto" x={m.x} y={m.y}>{`${c.valor} cm`}</text>
          </g>
        )
      })}
    </g>
  )
}

/** Radio en px de pantalla de los extremos de la cinta métrica. */
const RADIO_PUNTO_PX = 4

/** La cinta métrica (M-06): un punto fijado y, si lo hay, el segundo (o el puntero) con la distancia en cm. No se guarda. */
export function CotaLibre({ a, b, escala }: { a: Punto; b: Punto | null; escala: number }) {
  const r = RADIO_PUNTO_PX / escala
  const m = b && escalar(sumar(a, b), 0.5)
  return (
    <g data-cota-libre className="capa-cotas capa-cotas--elemento capa-cotas--libre">
      <circle className="capa-cotas__punto" cx={a.x} cy={a.y} r={r} />
      {b && m && (
        <g className="capa-cotas__cota">
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
          <circle className="capa-cotas__punto" cx={b.x} cy={b.y} r={r} />
          <text className="lienzo__texto" x={m.x} y={m.y}>{`${Math.round(Math.hypot(b.x - a.x, b.y - a.y))} cm`}</text>
        </g>
      )}
    </g>
  )
}

/** Distancia en px de pantalla de la cota a la cara interior del muro. */
const SEPARACION_EN_PARED_PX = 20

/** Paso 1: lo que separa del resto de la pared a la puerta, ventana o radiador seleccionado; también durante su arrastre. */
export function CotasEnPared({ documento, seleccion, escala }: Props) {
  if (seleccion?.tipo !== 'abertura' && seleccion?.tipo !== 'estructura') return null
  const id = seleccion.id
  const e = seleccion.tipo === 'abertura' ? documento.aberturas.find((a) => a.id === id) : documento.estructura.find((s) => s.id === id)
  if (!e || e.tipo === 'columna' || e.tipo === 'viga') return null
  const { planta } = documento.estancia
  const dentro = escalar(hueco(planta, e.pared, 0).n, SEPARACION_EN_PARED_PX / escala)
  return (
    <g className="capa-cotas capa-cotas--elemento">
      {cotasEnPared(planta, e.pared, e.posicion, e.ancho).map((c, i) => {
        const a = sumar(c.desde, dentro), b = sumar(c.hasta, dentro)
        const m = escalar(sumar(a, b), 0.5)
        return (
          <g key={i} data-cota-en-pared={i} className="capa-cotas__cota capa-cotas--elemento">
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <text className="lienzo__texto" x={m.x} y={m.y}>{`${c.valor} cm`}</text>
          </g>
        )
      })}
    </g>
  )
}
