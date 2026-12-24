import { useEffect, useId, useRef, useState } from 'react'
import { textos } from '../../textos'
import Icono from '../comunes/Icono'
import { useEditor } from '../estado/almacen'
import { hayArrastre } from './arrastres'
import { esTactil } from './tactil'

const t = textos.lienzo.pistas

/** Lo que se puede hacer en el plano en cada paso: un botón de la barra que abre una tarjeta encima. Empieza cerrada: abierta tapa la estancia. Midiendo se cierra: ahí va lo que hay que tocar, y el botón se queda, que si no la barra cambiaría de ancho. */
export default function PistasDelPlano({ midiendo = false }: { midiendo?: boolean }) {
  const paso = useEditor((e) => e.paso)
  const [abiertas, setAbiertas] = useState(false)
  if (midiendo && abiertas) setAbiertas(false)
  const id = useId()
  const raiz = useRef<HTMLDivElement>(null)
  const tactil = esTactil()

  // En la ventana, porque pulsar en la tarjeta deja el foco en el documento. Con el foco en otro sitio, Escape es de ese sitio.
  useEffect(() => {
    if (!abiertas) return
    const tecla = (ev: KeyboardEvent) => {
      const foco = document.activeElement
      if (ev.key !== 'Escape' || hayArrastre() || (foco !== document.body && !raiz.current?.contains(foco))) return
      // Sin pararlo, el editor soltaría además el mueble elegido.
      ev.stopPropagation()
      setAbiertas(false)
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [abiertas])

  return (
    <div ref={raiz}>
      <button type="button" className="boton-icono" aria-label={t.titulo} title={t.titulo} disabled={midiendo} aria-expanded={abiertas} aria-controls={abiertas ? id : undefined}
        onClick={() => setAbiertas(!abiertas)}>
        <Icono nombre="ayuda" />
      </button>
      {abiertas && (
        <aside id={id} className="lienzo__pistas" aria-label={t.titulo}>
          <ul>
            {[...(paso === 1 ? t.paso1 : tactil ? t.paso2Tactil : t.paso2), tactil ? t.pellizco : t.rueda].map((p) => <li key={p}>{p}</li>)}
          </ul>
        </aside>
      )}
    </div>
  )
}
