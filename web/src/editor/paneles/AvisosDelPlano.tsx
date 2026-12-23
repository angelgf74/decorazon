import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { textos } from '../../textos'
import Icono from '../comunes/Icono'
import { almacen, useEditor } from '../estado/almacen'
import { useConflictos } from '../estado/conflictos'

const t = textos.avisos

/** Cuánto espera el anuncio al lector de pantalla: un arrastre cambia los avisos muchas veces seguidas y solo cuenta el final. */
const RETARDO_ANUNCIO_MS = 600

/**
 * Texto para el lector de pantalla: el número de avisos cuando lleva `RETARDO_ANUNCIO_MS` sin cambiar. Un número que no cambia
 * no se vuelve a anunciar (mover un mueble que sigue en conflicto no dice nada nuevo) y lo que ya había al abrir tampoco: se
 * compara con el último valor visto, lo que también resiste el doble efecto de StrictMode.
 */
function useAnuncio(n: number): string {
  const [anuncio, setAnuncio] = useState('')
  const anterior = useRef(n)
  useEffect(() => {
    if (n === anterior.current) return
    anterior.current = n
    const id = setTimeout(() => setAnuncio(n === 0 ? t.todoBien : textos.barra.avisos(n)), RETARDO_ANUNCIO_MS)
    return () => clearTimeout(id)
  }, [n])
  return anuncio
}

/**
 * Chip sobre el plano, arriba a la izquierda, en las dos vistas: verde si todo cabe; si no, cuántos avisos hay y, al
 * pulsarlo, abre o cierra la lista de la columna derecha (`ListaDeAvisos`). `alAbrir`: en móvil, sube esa hoja.
 */
export default function AvisosDelPlano({ alAbrir }: { alAbrir?(): void }) {
  const n = useConflictos().length
  const hayDocumento = useEditor((e) => e.documento !== null)
  const abiertos = useEditor((e) => e.avisosAbiertos)
  const anuncio = useAnuncio(n)
  if (!hayDocumento) return null
  const { abrirAvisos } = almacen.getState()
  const alternar = (e: MouseEvent<HTMLButtonElement>) => {
    const chip = e.currentTarget
    flushSync(() => {
      abrirAvisos(!abiertos)
      if (!abiertos) alAbrir?.()
    })
    // En móvil la hoja oculta el chip y el foco se perdería: pasa a la lista. En escritorio el chip sigue a la vista y lo conserva.
    if (!abiertos && chip.checkVisibility?.() === false) document.querySelector<HTMLElement>('.lista-avisos button')?.focus()
  }
  const alTeclear = (e: KeyboardEvent) => {
    if (!abiertos || e.key !== 'Escape') return
    // Que Escape no suelte además la selección del plano (usarAtajos escucha en la ventana).
    e.stopPropagation()
    abrirAvisos(false)
  }

  // Sin role="status" en el chip: cambia a cada arrastre y anunciarlo cada vez sería ruido (y el estado de guardado ya es el
  // status de la barra). El lector de pantalla recibe el número con retardo por la región aria-live oculta, que va siempre
  // en el mismo sitio del árbol para que React no la recree al cambiar de chip (una región nueva puede leerse o perderse).
  return (
    <>
      <p className="solo-lectores" aria-live="polite">{anuncio}</p>
      {n === 0
        ? <p className="avisos__chip avisos__chip--bien"><Icono nombre="hecho" />{t.todoBien}</p>
        : (
          <button type="button" className="avisos__chip avisos__chip--mal" aria-expanded={abiertos} onClick={alternar} onKeyDown={alTeclear}>
            <Icono nombre="aviso" />{textos.barra.avisos(n)}
          </button>
        )}
    </>
  )
}
