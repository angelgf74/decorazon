import { useMemo, useRef, useState } from 'react'
import { evento } from '../../analitica'
import { textos } from '../../textos'
import AvisoVista3D from '../comunes/AvisoVista3D'
import ControlesDeVista from '../comunes/ControlesDeVista'
import Icono from '../comunes/Icono'
import SinFallos from '../comunes/SinFallos'
import { hayWebgl } from '../comunes/webgl'
import { useEditor } from '../estado/almacen'
import { soltarMueble } from './arrastre3d'
import Escena from './Escena3D'
import Lienzo3D from './Lienzo3D'
import { miradasDe } from './miradas'
import { tocaPista } from './pistaDelSuelo'
import './vista3d.css'

const t = textos.vista3d

export default function Vista3D() {
  const doc = useEditor((e) => e.documento)
  const [conWebgl] = useState(hayWebgl)
  const [ocultar, setOcultar] = useState(true)
  const [encuadres, setEncuadres] = useState(0)
  // Desde dentro (como al entrar por la puerta) las paredes no se ocultan: no tendría sentido.
  const [dentro, setDentro] = useState(false)
  const [cambiosDeSitio, setCambiosDeSitio] = useState(0)
  const [pista, setPista] = useState(false)
  const contado = useRef(false)
  const sitios = useMemo(() => (dentro && doc ? miradasDe(doc).length : 1), [dentro, doc])
  if (doc === null) return null

  const alternarDentro = () => {
    if (!dentro) evento('vista-por-dentro', { sitio: 'entrada' })
    contado.current = false
    setPista(!dentro && tocaPista())
    setDentro(!dentro)
  }
  const alMoverse = (como: 'suelo' | 'boton') => {
    if (!contado.current) evento('vista-por-dentro', { sitio: como })
    contado.current = true
    setPista(false)
  }

  const aviso = <AvisoVista3D texto={t.sinWebgl} />

  return (
    <div className="vista3d">
      {conWebgl ? (
        <SinFallos alternativa={aviso}>
          <ControlesDeVista>
            <div className="vista3d__controles" role="group" aria-label={t.controles}>
              <span className="lienzo__separador" aria-hidden="true" />
              <button type="button" aria-pressed={dentro} onClick={alternarDentro}>{t.desdeDentro}</button>
              {/* Dentro, las paredes se ven siempre: en su lugar, cambiar de sitio (también lo da el teclado; tocar el suelo, no). */}
              {dentro
                ? <button key="sitio" type="button" disabled={sitios < 2} onClick={() => { setCambiosDeSitio(cambiosDeSitio + 1); alMoverse('boton') }}>{t.otroSitio}</button>
                : <button key="paredes" type="button" aria-pressed={ocultar} title={t.ocultarParedesPista} onClick={() => setOcultar(!ocultar)}>{t.ocultarParedes}</button>}
              <button type="button" className="boton-icono" aria-label={t.encuadrar} title={t.encuadrar} onClick={() => setEncuadres(encuadres + 1)}>
                <Icono nombre="encuadrar" /><span className="controles__texto">{t.encuadrar}</span>
              </button>
            </div>
            {pista && <p className="lienzo__pistas lienzo__pistas--medir">{t.tocaElSuelo}</p>}
          </ControlesDeVista>
          {/* Pulsar el vacío (o el suelo, mirando desde fuera) solo suelta un mueble: lo seleccionado en el paso 1 sigue. */}
          <Lienzo3D shadows frameloop="demand" dpr={[1, 2]} camera={{ fov: 45 }} onPointerMissed={() => soltarMueble()}>
            <Escena doc={doc} ocultar={ocultar} encuadres={encuadres} desdeDentro={dentro} cambiosDeSitio={cambiosDeSitio} alPisar={() => alMoverse('suelo')} />
          </Lienzo3D>
        </SinFallos>
      ) : aviso}
    </div>
  )
}
