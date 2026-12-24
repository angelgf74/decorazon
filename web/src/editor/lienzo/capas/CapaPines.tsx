import { useMemo } from 'react'
import type { DocumentoDiseno } from '../../../nucleo'
import type { GrupoDeAvisos } from '../../estado/conflictos'
import { DIAMETRO_PIN_PX, MAXIMO_DE_PINES, puntoDeConflicto, separarPines } from '../pines'

/** Algo menos que el círculo: así se ven del mismo tamaño. */
const LADO_PX = DIAMETRO_PIN_PX - 2

/** El número de cada aviso, el mismo que en la lista de la columna derecha, a tamaño fijo en pantalla: un error en un círculo y un aviso en un cuadrado. No se pulsa: el toque pasa al mueble. */
export default function CapaPines({ documento, grupos, escala }: { documento: DocumentoDiseno; grupos: GrupoDeAvisos[]; escala: number }) {
  // Desplazar el plano no cambia nada de esto: solo se recalcula al editar o al hacer zoom.
  const pines = useMemo(() => separarPines(grupos.slice(0, MAXIMO_DE_PINES).flatMap(({ principal: c }, i) => {
    const punto = puntoDeConflicto(documento, c)
    return punto === null ? [] : [{ n: i + 1, gravedad: c.gravedad, punto }]
  }), escala), [documento, grupos, escala])
  return (
    <g className="capa-pines" pointerEvents="none" aria-hidden="true">
      {pines.map(({ n, gravedad, punto }) => (
        <g key={n} data-pin={gravedad} transform={`translate(${punto.x} ${punto.y}) scale(${1 / escala})`}>
          {gravedad === 'error'
            ? <circle r={DIAMETRO_PIN_PX / 2} />
            : <rect x={-LADO_PX / 2} y={-LADO_PX / 2} width={LADO_PX} height={LADO_PX} rx={4} />}
          <text>{n}</text>
        </g>
      ))}
    </g>
  )
}
