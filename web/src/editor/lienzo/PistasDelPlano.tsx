import { useId, useState } from 'react'
import { textos } from '../../textos'
import Icono from '../comunes/Icono'
import { useEditor } from '../estado/almacen'

const t = textos.lienzo.pistas

/** Con el dedo, el catálogo se arrastra por el asa de cada mueble. Sin matchMedia (jsdom), como con ratón. */
const esTactil = (): boolean => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false

/** Lo que se puede hacer en el plano en cada paso: un botón de la barra que abre una tarjeta encima. Empieza cerrada: abierta tapa la estancia. */
export default function PistasDelPlano() {
  const paso = useEditor((e) => e.paso)
  const [abiertas, setAbiertas] = useState(false)
  const id = useId()
  const tactil = esTactil()

  return (
    <div onKeyDown={(ev) => {
      if (ev.key !== 'Escape' || !abiertas) return
      // Sin pararlo, el editor soltaría además el mueble elegido.
      ev.stopPropagation()
      setAbiertas(false)
    }}>
      <button type="button" className="boton-icono" aria-label={t.titulo} title={t.titulo} aria-expanded={abiertas} aria-controls={abiertas ? id : undefined}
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
