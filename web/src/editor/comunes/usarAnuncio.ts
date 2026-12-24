import { useEffect, useRef, useState } from 'react'

/** Cuánto espera un anuncio al lector de pantalla: un arrastre o una búsqueda lo cambian muchas veces seguidas y solo cuenta el final. */
const RETARDO_ANUNCIO_MS = 600

/**
 * Texto para una región `aria-live` que está siempre en la página: `texto` cuando lleva `RETARDO_ANUNCIO_MS` sin cambiar. Un
 * texto que no cambia no se vuelve a anunciar y el que ya había al montar tampoco: se compara con el último visto, lo que
 * también resiste el doble efecto de StrictMode.
 */
export function useAnuncio(texto: string): string {
  const [anuncio, setAnuncio] = useState('')
  const anterior = useRef(texto)
  useEffect(() => {
    if (texto === anterior.current) return
    anterior.current = texto
    const id = setTimeout(() => setAnuncio(texto), RETARDO_ANUNCIO_MS)
    return () => clearTimeout(id)
  }, [texto])
  return anuncio
}
