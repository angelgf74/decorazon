import { useId, type ReactNode } from 'react'
import { textos } from '../../textos'
import EntradaColor from './EntradaColor'
import type { Muestra } from './muestras'

/** Luminancia relativa (WCAG) de un color #rrggbb, para pintar encima la marca en claro u oscuro. */
function luminancia(hex: string): number {
  const canal = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * canal(1) + 0.7152 * canal(3) + 0.0722 * canal(5)
}

/**
 * Unas muestras y «Otro color» (el selector del navegador, que lleva el nombre del campo). Una muestra es un paso de
 * deshacer; arrastrar por el selector, uno por elección (`terminarGrupo` en EntradaColor).
 */
export default function SelectorColor({ etiqueta, valor, muestras, alCambiar, children }: {
  etiqueta: string; valor: string; muestras: Muestra[]; alCambiar(color: string, deSelector: boolean): void
  /** A la derecha de la etiqueta: el material de la zona. */
  children?: ReactNode
}) {
  const id = useId()
  const actual = valor.toLowerCase()
  return (
    <div className="selector-color">
      <div className="selector-color__cabecera">
        <label className="panel__etiqueta" htmlFor={id}>{etiqueta}</label>
        {children}
      </div>
      <div className="selector-color__fila">
        {muestras.map(({ color, nombre }) => (
          <button
            key={color}
            type="button"
            className={`selector-color__muestra selector-color__muestra--${luminancia(color) < 0.35 ? 'oscura' : 'clara'}`}
            style={{ background: color }}
            title={nombre}
            aria-label={`${etiqueta}: ${nombre}`}
            aria-pressed={actual === color}
            // La elegida no vuelve a aplicarse: apuntaría un paso de deshacer que no cambia nada.
            onClick={() => { if (actual !== color) alCambiar(color, false) }}
          />
        ))}
        <span className="selector-color__otro" title={textos.estancia.otroColor} data-elegido={muestras.some((m) => m.color === actual) ? undefined : ''}>
          <EntradaColor id={id} valor={valor} alCambiar={(c) => alCambiar(c, true)} />
        </span>
      </div>
    </div>
  )
}
