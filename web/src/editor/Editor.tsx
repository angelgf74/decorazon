import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { versionCargada } from '../recargaPorVersion'
import { textos } from '../textos'
import { almacen, seleccionDelPaso, useEditor, type Paso } from './estado/almacen'
import { descargar, nombreDeFichero } from './comunes/descargar'
import CapturaFueraDePantalla from './hoja/CapturaFueraDePantalla'
import GuiaInicial from './GuiaInicial'
import { guiaVista } from './marcaDeGuia'
import HojaImpresion from './hoja/HojaImpresion'
import type { DocumentoDiseno } from '../nucleo'
import { exportarDiseno } from './persistencia/fichero'
import BarraSuperior from './paneles/BarraSuperior'
import NuevaEstancia from './paneles/NuevaEstancia'
import AvisosDelPlano from './paneles/AvisosDelPlano'
import ListaDeAvisos from './paneles/ListaDeAvisos'
import PanelCatalogo from './paneles/PanelCatalogo'
import PanelEstancia from './paneles/PanelEstancia'
import PanelPropiedades from './paneles/PanelPropiedades'
import Lienzo from './lienzo/Lienzo'
import AvisoVista3D from './comunes/AvisoVista3D'
import Icono from './comunes/Icono'
import SinFallos from './comunes/SinFallos'
import { SitioDeControles } from './comunes/sitioDeControles'
import { useAlSoltar } from './comunes/usarAlSoltar'
import { useAtajos } from './usarAtajos'
import { precargarVista3D } from './vista3d/precargar'
import './editor.css'

/** Lo que dura un aviso en pantalla: 4 s o, si es largo, lo que se tarda en leerlo. */
const msDeAviso = (texto: string) => Math.max(4000, texto.length * 100)

const vista3dPerezosa = () =>
  lazy(() =>
    import('./vista3d/Vista3D').then((modulo) => {
      versionCargada()
      return modulo
    }),
  )

export default function Editor() {
  useAtajos()
  const hayDocumento = useEditor((e) => e.documento !== null)
  const paso = useEditor((e) => e.paso)
  const aviso = useEditor((e) => e.aviso)
  const vista = useEditor((e) => e.vista)
  // El panel derecho solo sale cuando tiene algo que enseñar: una columna en escritorio y una hoja en el móvil.
  const haySeleccion = useEditor((e) => seleccionDelPaso(e.seleccion, e.paso))
  const avisosAbiertos = useEditor((e) => e.avisosAbiertos)
  const hayPanel = useAlSoltar(haySeleccion || avisosAbiertos)
  // En el móvil, si está abierta la hoja del paso (Estancia o el catálogo). Tapa a la otra, que no tiene estado propio.
  const [hojaDelPaso, setHojaDelPaso] = useState(false)
  // También espera a soltar: arrastrar un tipo desde su asa cierra el catálogo, y hace falta el plano entero.
  const fichaLista = useAlSoltar((haySeleccion || avisosAbiertos) && !hojaDelPaso)
  const fichaAbierta = fichaLista && !hojaDelPaso
  // Lienzo y Vista3D pintan aquí sus controles, junto a 2D/3D.
  const [huecoDeControles, setHuecoDeControles] = useState<HTMLElement | null>(null)
  const [imprimiendo, setImprimiendo] = useState(false)
  // «Descargar imagen 3D»: el diseño que se está capturando fuera de la pantalla, tal como estaba al pedirlo.
  const [docCaptura, setDocCaptura] = useState<DocumentoDiseno | null>(null)
  // Al cerrar la hoja para imprimir, el foco vuelve a donde estaba (el botón Imprimir).
  const focoAntes = useRef<HTMLElement | null>(null)
  // lazy guarda el import rechazado: tras un fallo se crea otro para que volver a pulsar 3D reintente la carga.
  const [Vista3D, setVista3D] = useState<ComponentType>(vista3dPerezosa)

  useEffect(() => {
    if (aviso === null) return
    const id = setTimeout(() => almacen.setState({ aviso: null }), msDeAviso(aviso))
    return () => clearTimeout(id)
  }, [aviso])

  // Con el editor ya en pantalla, el 3D se carga en segundo plano y se usa tal cual: pulsar 3D no pasa por Suspense.
  // Si el 3D ya está abierto (se pulsó antes de que llegara), se deja el lazy: cambiar de componente lo remontaría entero.
  useEffect(() => precargarVista3D({
    alCargar: (modulo) => {
      versionCargada()
      if (almacen.getState().vista !== '3d') setVista3D(() => modulo.default)
    },
  }), [])

  // Elegir algo, también añadiéndolo, o abrir los avisos cierra la hoja del paso: su sitio es para lo elegido.
  useEffect(() => almacen.subscribe((e, antes) => {
    if ((e.seleccion !== null && e.seleccion !== antes.seleccion) || (e.avisosAbiertos && !antes.avisosAbiertos)) setHojaDelPaso(false)
  }), [])

  // La guía del primer uso: solo con una estancia anónima recién creada aquí (no con una copia, un fichero o un diseño de la cuenta).
  const [guia, setGuia] = useState(false)
  useEffect(() => almacen.subscribe((e, antes) => {
    // «Nuevo diseño» a mitad de una captura la anula: la estancia siguiente no descarga una imagen que nadie pidió.
    if (e.documento === null && antes.documento !== null) setDocCaptura(null)
    if (antes.documento === null && e.documento !== null && e.origen.tipo === 'anonimo' && !guiaVista()) {
      // La guía habla de esquinas y del plano: en 2D (crear no cambia la vista).
      if (e.vista === '3d') e.cambiarVista('2d')
      setGuia(true)
    }
  }), [])

  if (!hayDocumento) return <NuevaEstancia />

  const pulsarPestana = (p: Paso) => {
    const { irAPaso, abrirAvisos } = almacen.getState()
    irAPaso(p)
    abrirAvisos(false)
    setHojaDelPaso(p !== paso || !hojaDelPaso)
  }
  const abrirImpresion = () => {
    focoAntes.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setImprimiendo(true)
  }
  const cerrarImpresion = () => {
    setImprimiendo(false)
    focoAntes.current?.focus()
  }
  // Las descargas llevan el nombre del diseño (o «Mi diseño»), limpio para un fichero.
  const nombreDeDescarga = () => {
    const e = almacen.getState()
    return nombreDeFichero(e.origen.tipo === 'servidor' ? e.origen.nombre : textos.hoja.sinNombre)
  }
  const documento = () => almacen.getState().documento
  const descargarDiseno = () => {
    const doc = documento()
    if (doc) exportarDiseno(doc, nombreDeDescarga())
  }
  const descargarPlano = () => {
    const doc = documento()
    if (!doc) return
    // react-dom/server pesa: solo se carga al pedir el plano.
    void import('./hoja/exportarPlano')
      .then(({ exportarPlano }) => exportarPlano(doc))
      .then(({ blob, extension }) => descargar(`${nombreDeDescarga()} - plano.${extension}`, blob))
      .catch(() => almacen.setState({ aviso: textos.barra.noDescargado }))
  }

  return (
    <div className="editor">
      <BarraSuperior alImprimir={abrirImpresion} alDescargarImagen={() => setDocCaptura(documento())} preparandoImagen={docCaptura !== null}
        alDescargarPlano={descargarPlano} alDescargarDiseno={descargarDiseno} />
      <div className={`editor__cuerpo${hayPanel ? '' : ' editor__cuerpo--sin-panel'}`}>
        <aside className={`editor__izquierda hoja${hojaDelPaso ? ' hoja--abierta' : ''}`}>
          {paso === 1 ? <PanelEstancia /> : <PanelCatalogo alEmpezarArrastre={() => setHojaDelPaso(false)} />}
        </aside>
        <div className="editor__lienzo">
          <SitioDeControles value={huecoDeControles}>
            {vista === '3d' ? (
              <SinFallos alternativa={<AvisoVista3D texto={textos.vista3d.sinCarga} />} alFallar={() => setVista3D(vista3dPerezosa)}>
                <Suspense fallback={textos.vista3d.cargando}><Vista3D /></Suspense>
              </SinFallos>
            ) : <Lienzo conFicha={fichaAbierta} />}
          </SitioDeControles>
          <div className="editor__avisos"><AvisosDelPlano /></div>
          <div className="editor__controles">
            <SelectorDeVista />
            <div ref={setHuecoDeControles} className="editor__hueco" />
          </div>
        </div>
        <aside className={`editor__derecha hoja${fichaAbierta ? ' hoja--abierta' : ''}${hayPanel ? '' : ' editor__derecha--oculta'}`}>
          {avisosAbiertos && <ListaDeAvisos />}
          {(haySeleccion || !avisosAbiertos) && <PanelPropiedades />}
        </aside>
      </div>
      <Pestanas paso={paso} abierta={hojaDelPaso} alPulsar={pulsarPestana} />
      {aviso !== null && <p className="editor__aviso" role="status">{aviso}</p>}
      {imprimiendo && <HojaImpresion alCerrar={cerrarImpresion} />}
      {guia && <GuiaInicial alCerrar={() => setGuia(false)} />}
      {docCaptura && (
        <CapturaFueraDePantalla
          doc={docCaptura}
          alCapturar={(url) => { setDocCaptura(null); descargar(`${nombreDeDescarga()}.png`, url) }}
          alFallar={() => { setDocCaptura(null); almacen.setState({ aviso: textos.hoja.sin3d }) }}
        />
      )}
    </div>
  )
}

/** Lo primero de la barra de abajo, en las dos vistas. Lo pinta Editor: el Lienzo se desmonta al pasar a 3D y se llevaría el foco. */
function SelectorDeVista() {
  const vista = useEditor((e) => e.vista)
  const cambiarVista = useEditor((e) => e.cambiarVista)
  const t = textos.barra
  return (
    <div className="segmentado editor__vista" role="group" aria-label={t.vista}>
      <button type="button" aria-pressed={vista === '2d'} onClick={() => cambiarVista('2d')}>{t.vista2d}</button>
      <button type="button" aria-pressed={vista === '3d'} onClick={() => cambiarVista('3d')}>{t.vista3d}</button>
    </div>
  )
}

/** En móvil, abajo y al alcance del pulgar: los dos pasos, cada uno con su hoja, y el cambio entre el plano y el 3D. */
function Pestanas({ paso, abierta, alPulsar }: { paso: Paso; abierta: boolean; alPulsar(p: Paso): void }) {
  const en3d = useEditor((e) => e.vista === '3d')
  const cambiarVista = useEditor((e) => e.cambiarVista)
  const t = textos.barra
  const delPaso = (p: Paso, icono: 'estancia' | 'catalogo', nombre: string) => (
    <button type="button" aria-current={paso === p ? 'step' : undefined} aria-expanded={paso === p && abierta} onClick={() => alPulsar(p)}>
      <Icono nombre={icono} /><span>{nombre}</span>
    </button>
  )
  return (
    <nav className="editor__pestanas" aria-label={t.secciones}>
      {delPaso(1, 'estancia', t.estancia)}
      {delPaso(2, 'catalogo', t.amueblar)}
      <button type="button" onClick={() => cambiarVista(en3d ? '2d' : '3d')}>
        <Icono nombre={en3d ? 'estancia' : 'cubo'} /><span>{en3d ? t.verPlano : t.ver3d}</span>
      </button>
    </nav>
  )
}
