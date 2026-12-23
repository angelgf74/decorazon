import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * `valor`, pero mientras haya un dedo o un botón apoyado se queda en el que había. Es para lo que aparece o cambia de tamaño
 * al elegir algo: pulsar un mueble ya lo elige, y a mitad del arrastre taparía el sitio al que va.
 */
export function useAlSoltar<T>(valor: T): T {
  const [visto, setVisto] = useState(() => valor)
  const ultimo = useRef(valor)
  const apoyados = useRef(new Set<number>())
  // Antes de pintar: sin nada apoyado, el cambio sale en el mismo fotograma.
  useLayoutEffect(() => {
    ultimo.current = valor
    if (apoyados.current.size === 0) setVisto(() => valor)
  }, [valor])
  useEffect(() => {
    const dedos = apoyados.current
    let espera: ReturnType<typeof setTimeout> | undefined
    const apoyar = (e: PointerEvent) => {
      // El primer dedo: si quedaba otro apuntado, su final no llegó, y como el dedo cambia de id no saldría nunca.
      if (e.isPrimary) dedos.clear()
      dedos.add(e.pointerId)
    }
    const levantar = (e: PointerEvent) => {
      dedos.delete(e.pointerId)
      // Después de los demás: quien mira qué hay bajo el dedo al soltarlo (el catálogo) tiene que ver la pantalla de antes.
      clearTimeout(espera)
      espera = setTimeout(() => { if (dedos.size === 0) setVisto(() => ultimo.current) })
    }
    window.addEventListener('pointerdown', apoyar, true)
    window.addEventListener('pointerup', levantar, true)
    window.addEventListener('pointercancel', levantar, true)
    return () => {
      clearTimeout(espera)
      window.removeEventListener('pointerdown', apoyar, true)
      window.removeEventListener('pointerup', levantar, true)
      window.removeEventListener('pointercancel', levantar, true)
    }
  }, [])
  return visto
}
