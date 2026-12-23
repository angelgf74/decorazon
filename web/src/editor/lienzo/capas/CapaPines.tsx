import { useMemo } from 'react'
import type { Conflicto, DocumentoDiseno } from '../../../nucleo'
import { ordenarConflictos } from '../../estado/conflictos'
import { DIAMETRO_PIN_PX, MAXIMO_DE_PINES, puntoDeConflicto, separarPines } from '../pines'

/** El número de cada aviso, el mismo que en la lista de la columna derecha, a tamaño fijo en pantalla. No se pulsa: el toque pasa al mueble. */
export default function CapaPines({ documento, conflictos, escala }: { documento: DocumentoDiseno; conflictos: Conflicto[]; escala: number }) {
  // Desplazar el plano no cambia nada de esto: solo se recalcula al editar o al hacer zoom.
  const pines = useMemo(() => separarPines(ordenarConflictos(conflictos).slice(0, MAXIMO_DE_PINES).flatMap((c, i) => {
    const punto = puntoDeConflicto(documento, c)
    return punto === null ? [] : [{ n: i + 1, gravedad: c.gravedad, punto }]
  }), escala), [documento, conflictos, escala])
  return (
    <g className="capa-pines" pointerEvents="none" aria-hidden="true">
      {pines.map(({ n, gravedad, punto }) => (
        <g key={n} data-pin={gravedad} transform={`translate(${punto.x} ${punto.y}) scale(${1 / escala})`}>
          <circle r={DIAMETRO_PIN_PX / 2} />
          <text>{n}</text>
        </g>
      ))}
    </g>
  )
}
