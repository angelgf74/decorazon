import { useState } from 'react'
import { textos } from '../../textos'
import AvisoVista3D from '../comunes/AvisoVista3D'
import ControlesDeVista from '../comunes/ControlesDeVista'
import Icono from '../comunes/Icono'
import SinFallos from '../comunes/SinFallos'
import { hayWebgl } from '../comunes/webgl'
import { almacen, useEditor } from '../estado/almacen'
import Escena from './Escena3D'
import Lienzo3D from './Lienzo3D'
import './vista3d.css'

const t = textos.vista3d

export default function Vista3D() {
  const doc = useEditor((e) => e.documento)
  const anularMueble = () => {
    const e = almacen.getState()
    if (e.seleccion?.tipo === 'elemento' || e.seleccion?.tipo === 'elementos') e.seleccionar(null)
  }
  const [conWebgl] = useState(hayWebgl)
  const [ocultar, setOcultar] = useState(true)
  const [encuadres, setEncuadres] = useState(0)
  // Desde dentro (como al entrar por la puerta) las paredes no se ocultan: no tendría sentido.
  const [dentro, setDentro] = useState(false)
  if (doc === null) return null

  const aviso = <AvisoVista3D texto={t.sinWebgl} />

  return (
    <div className="vista3d">
      {conWebgl ? (
        <SinFallos alternativa={aviso}>
          <ControlesDeVista>
            <div className="vista3d__controles" role="group" aria-label={t.controles}>
              <span className="lienzo__separador" aria-hidden="true" />
              <button type="button" aria-pressed={dentro} onClick={() => setDentro(!dentro)}>{t.desdeDentro}</button>
              {/* Dentro las paredes se ven: no dice «pulsado», aunque el ajuste se conserva para la vuelta. */}
              <button type="button" aria-pressed={ocultar && !dentro} disabled={dentro} title={t.ocultarParedesPista} onClick={() => setOcultar(!ocultar)}>{t.ocultarParedes}</button>
              <button type="button" className="boton-icono" aria-label={t.encuadrar} title={t.encuadrar} onClick={() => setEncuadres(encuadres + 1)}>
                <Icono nombre="encuadrar" /><span className="controles__texto">{t.encuadrar}</span>
              </button>
            </div>
          </ControlesDeVista>
          {/* Pulsar el vacío (o el suelo, para mirar) solo suelta un mueble: lo seleccionado en el paso 1 sigue. */}
          <Lienzo3D shadows frameloop="demand" dpr={[1, 2]} camera={{ fov: 45 }} onPointerMissed={anularMueble}>
            <Escena doc={doc} ocultar={ocultar} encuadres={encuadres} desdeDentro={dentro} />
          </Lienzo3D>
        </SinFallos>
      ) : aviso}
    </div>
  )
}
