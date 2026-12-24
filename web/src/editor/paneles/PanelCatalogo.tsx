import { useEffect, useId, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent as PointerEventReact } from 'react'
import { createPortal } from 'react-dom'
import { capitalizar, catalogoBase, catalogoDeEstancia, puntoInterior, type DefinicionTipo, type Punto } from '../../nucleo'
import { textos } from '../../textos'
import Icono from '../comunes/Icono'
import { useAnuncio } from '../comunes/usarAnuncio'
import { anadirTipoDondeQuepa } from '../estado/elementos'
import { useEditor } from '../estado/almacen'
import { EVENTO_SOLTAR_TIPO, MIME_TIPO, UMBRAL_ARRASTRE_PX, type DetalleSoltarTipo } from '../lienzo/arrastres'
import { alternarFavorito, useCatalogoLocal } from './catalogoLocal'
import MiniaturaDeTipo from './MiniaturaDeTipo'
import { normalizarBusqueda, useBusquedaSinResultados } from './usarBusquedaSinResultados'

const t = textos.catalogo

type AlPulsarAsa = (def: DefinicionTipo) => (ev: PointerEventReact<HTMLSpanElement>) => void

interface Fantasma { nombre: string; x: number; y: number }

/**
 * Arrastre con el dedo desde el asa de un tipo (el de HTML5 no funciona con el dedo): un fantasma con el nombre sigue al
 * puntero y, si se suelta sobre el plano, se le despacha `EVENTO_SOLTAR_TIPO`. Si se suelta fuera, se cancela, el catálogo
 * se desmonta o empieza otra pulsación con el mismo puntero sin haber soltado (un arrastre abandonado), nada.
 */
function useArrastreConDedo(alEmpezar?: () => void) {
  const [fantasma, setFantasma] = useState<Fantasma | null>(null)
  const nodo = useRef<HTMLDivElement>(null)
  const enCurso = useRef(false)
  // Cómo dejar cada arrastre en curso (uno por dedo) sin soltar nada: al desmontarse el catálogo.
  const abandonos = useRef(new Set<() => void>())
  useEffect(() => {
    const pendientes = abandonos.current
    return () => pendientes.forEach((abandonar) => abandonar())
  }, [])

  const alPulsarAsa: AlPulsarAsa = (def) => (ev) => {
    if (ev.button !== 0) return
    // Que no lo atienda la tarjeta: el arrastre empieza aquí.
    ev.stopPropagation()
    const el = ev.currentTarget
    const { pointerId, clientX, clientY } = ev
    if (typeof el.setPointerCapture === 'function') el.setPointerCapture(pointerId)
    enCurso.current = true
    // Un toque sin moverse no hace nada: el arrastre (cerrar la hoja, el fantasma) empieza pasado el umbral.
    let movido = false
    const mover = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      if (!movido) {
        if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < UMBRAL_ARRASTRE_PX) return
        movido = true
        setFantasma({ nombre: capitalizar(def.nombre), x: e.clientX, y: e.clientY })
        alEmpezar?.()
        return
      }
      // El fantasma se mueve sin pasar por React, para no repintar el catálogo en cada movimiento.
      nodo.current?.style.setProperty('translate', `${e.clientX}px ${e.clientY}px`)
    }
    const quitarOyentes = () => {
      window.removeEventListener('pointermove', mover)
      window.removeEventListener('pointerup', acabar)
      window.removeEventListener('pointercancel', acabar)
      window.removeEventListener('pointerdown', otraPulsacion, true)
      enCurso.current = false
      abandonos.current.delete(quitarOyentes)
    }
    const acabar = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      quitarOyentes()
      if (!movido) return
      setFantasma(null)
      if (e.type !== 'pointerup') return
      const lienzo = document.elementFromPoint(e.clientX, e.clientY)?.closest('.editor__lienzo, .lienzo')?.querySelector('.lienzo__svg')
      const detail: DetalleSoltarTipo = { tipo: def.id, clientX: e.clientX, clientY: e.clientY }
      lienzo?.dispatchEvent(new CustomEvent(EVENTO_SOLTAR_TIPO, { detail }))
    }
    // Si el pointerup nunca llegó (soltado fuera de la ventana sin captura), la siguiente pulsación con el mismo id (el ratón
    // siempre lleva el 1) no debe acabar soltando un mueble que nadie arrastra. Se escucha en la fase de captura: en la de
    // burbuja no llegarían las pulsaciones en un asa o un mueble, que paran la propagación. La que empieza este arrastre
    // ya pasó por esa fase cuando se añade el oyente.
    const otraPulsacion = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      quitarOyentes()
      setFantasma(null)
    }
    // Con el puntero capturado, sus eventos suben desde el asa hasta la ventana.
    window.addEventListener('pointermove', mover)
    window.addEventListener('pointerup', acabar)
    window.addEventListener('pointercancel', acabar)
    window.addEventListener('pointerdown', otraPulsacion, true)
    abandonos.current.add(quitarOyentes)
  }

  // position: fixed dentro de la hoja (que lleva transform) no iría respecto a la pantalla: va en el body.
  const elemento = fantasma && createPortal(
    <div ref={nodo} className="panel-catalogo__fantasma" aria-hidden="true" style={{ translate: `${fantasma.x}px ${fantasma.y}px` }}>
      {fantasma.nombre}
    </div>,
    document.body,
  )
  return { alPulsarAsa, enCurso, fantasma: elemento }
}

/** La clave, y no el título: el de la estancia cambia con su tipo. */
type Pestana = 'estancia' | 'decoracion' | 'otros' | 'favoritos'

interface PropsGrupo {
  titulo: string
  /** Con el título a la vista; si no, solo para el lector de pantalla (la pestaña ya lo dice). */
  conTitulo: boolean
  tipos: DefinicionTipo[]
  centro: Punto
  favoritos: string[]
  alPulsarAsa: AlPulsarAsa
  /** true mientras se arrastra con el dedo: entonces no empieza el arrastre de HTML5. */
  conDedo: () => boolean
}

function Grupo({ titulo, conTitulo, tipos, centro, favoritos, alPulsarAsa, conDedo }: PropsGrupo) {
  const id = useId()
  const empezarArrastre = (def: DefinicionTipo) => (ev: DragEvent<HTMLButtonElement>) => {
    if (conDedo()) {
      ev.preventDefault()
      return
    }
    ev.dataTransfer.setData(MIME_TIPO, def.id)
    ev.dataTransfer.effectAllowed = 'copy'
  }
  return (
    <section className="panel-catalogo__grupo" aria-labelledby={id}>
      <h2 id={id} className={conTitulo ? 'panel__titulo' : 'solo-lectores'}>{titulo}</h2>
      <ul className="panel-catalogo__rejilla">
        {tipos.map((def) => {
          const nombre = capitalizar(def.nombre)
          const favorito = favoritos.includes(def.id)
          return (
            <li key={def.id} className="panel-catalogo__tarjeta" data-tipo={def.id}>
              {/* El clic que sigue a soltar el asa no cuenta como pulsar la tarjeta. */}
              <button type="button" draggable className="panel-catalogo__tipo" title={t.ayuda} onDragStart={empezarArrastre(def)}
                onClick={(ev) => { if (!(ev.target as Element).closest('.panel-catalogo__asa')) anadirTipoDondeQuepa(def.id, centro) }}>
                <MiniaturaDeTipo def={def} />
                <span className="panel-catalogo__nombre">{nombre}</span>{' '}
                <small>{`${def.medidas.ancho.defecto} × ${def.medidas.fondo.defecto} cm`}</small>
                <span className="panel-catalogo__asa" aria-hidden="true" onPointerDown={alPulsarAsa(def)}>
                  <Icono nombre="mover" />
                </span>
              </button>
              {/* Hermana de la tarjeta, no dentro (un botón dentro de otro no es válido). */}
              <button type="button" className={`panel-catalogo__favorito${favorito ? ' panel-catalogo__favorito--si' : ''}`}
                aria-pressed={favorito} aria-label={t.marcarFavorito(nombre)}
                onClick={() => alternarFavorito(def.id)}>
                <Icono nombre="estrella" />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Lo que se enseña ha cambiado: con la lista bajada se caería a mitad de la nueva. */
function volverArriba(desde: Element): void {
  const panel = desde.closest('.editor__izquierda')
  if (panel) panel.scrollTop = 0
}

/** Sin mayúsculas ni tildes: "lampara" encuentra "Lámpara de pie". */
const normalizar = normalizarBusqueda

/** Las definiciones de unos ids, en ese orden, saltando los que ya no existan en el catálogo. */
const definiciones = (ids: string[]): DefinicionTipo[] => ids.map((id) => catalogoBase.get(id)).filter((d) => d !== undefined)

const porNombre = (a: DefinicionTipo, b: DefinicionTipo) => a.nombre.localeCompare(b.nombre, 'es')

/**
 * Los recientes que se enseñan: los de verdad, salvo mientras el puntero está sobre el panel. Pulsar una tarjeta cambia
 * los recientes, y si el grupo creciera o se reordenara en ese momento la lista saltaría bajo el puntero y el siguiente
 * clic caería en otro mueble. Se ponen al día al salir el puntero o cambiar de pestaña (con el teclado no hace falta: el foco va con la tarjeta).
 */
function useRecientesQuietos(recientes: string[]): { recientes: string[]; ponerAlDia: () => void; onPointerEnter: () => void; onPointerLeave: () => void } {
  const [vistos, setVistos] = useState(recientes)
  const puntero = useRef(false)
  const actuales = useRef(recientes)
  useEffect(() => {
    actuales.current = recientes
    if (!puntero.current) setVistos(recientes)
  }, [recientes])
  const ponerAlDia = () => setVistos(actuales.current)
  return {
    recientes: vistos,
    ponerAlDia,
    onPointerEnter: () => { puntero.current = true },
    onPointerLeave: () => {
      puntero.current = false
      ponerAlDia()
    },
  }
}

/** Cuántos muebles da la búsqueda, para el lector de pantalla; nada sin búsqueda. */
function Encontrados({ n, buscado }: { n: number; buscado: string }) {
  const anuncio = useAnuncio(buscado === '' ? '' : t.encontrados(n, buscado))
  return <p className="solo-lectores" aria-live="polite">{anuncio}</p>
}

/**
 * Paso 2: los tipos del catálogo; pulsar uno lo pone en el centro de la estancia (o en el sitio libre más cercano) y arrastrarlo (con el dedo, por su asa),
 * donde se suelte en el plano. Una pestaña siempre elegida: los de la estancia, la decoración, el resto, o los favoritos (por
 * nombre) con los usados hace poco (el último, primero). Buscar mira en todos. `alEmpezarArrastre` avisa al empezar a arrastrar con el dedo, para cerrar la hoja.
 */
export default function PanelCatalogo({ alEmpezarArrastre }: { alEmpezarArrastre?: () => void }) {
  const estancia = useEditor((e) => e.documento?.estancia)
  const [busqueda, setBusqueda] = useState('')
  const [pestana, setPestana] = useState<Pestana>('estancia')
  const idBuscar = useId()
  const { alPulsarAsa, enCurso, fantasma } = useArrastreConDedo(alEmpezarArrastre)
  const local = useCatalogoLocal()
  const { recientes, ponerAlDia, onPointerEnter, onPointerLeave } = useRecientesQuietos(local.recientes)
  const favoritos = local.favoritos
  // Las tarjetas de «Favoritos» no cambian al tocar una estrella, solo la estrella: si se fueran, las demás saltarían, un
  // doble clic quitaría dos y el foco se perdería. Se ponen al día al cambiar de pestaña o sacar el ratón (con el dedo,
  // `pointerleave` llega antes que el clic).
  const [favoritosVistos, setFavoritosVistos] = useState(favoritos)
  const alSalir = (ev: PointerEventReact) => {
    onPointerLeave()
    if (ev.pointerType !== 'touch') setFavoritosVistos(favoritos)
  }
  useBusquedaSinResultados(busqueda)
  if (!estancia) return null
  const { deLaEstancia, otros, decoracion } = catalogoDeEstancia(catalogoBase, estancia.tipo)
  const centro = puntoInterior(estancia.planta)
  const buscado = normalizar(busqueda)
  const buscando = buscado !== ''
  const grupo = {
    estancia: { titulo: `${t.paraTu} ${t.estancias[estancia.tipo]}`, tipos: deLaEstancia },
    decoracion: { titulo: t.decoracion, tipos: decoracion },
    otros: { titulo: t.otros, tipos: otros },
  }
  const grupos = (buscando
    // Sin favoritos ni recientes, que son repeticiones: cada mueble sale una vez.
    ? Object.values(grupo).map((g) => ({ ...g, tipos: g.tipos.filter((d) => normalizar(d.nombre).includes(buscado)) }))
    : pestana === 'favoritos'
      ? [{ titulo: t.favoritos, tipos: definiciones(favoritosVistos).sort(porNombre) }, { titulo: t.recientes, tipos: definiciones(recientes) }]
      : [grupo[pestana]]
  ).filter((g) => g.tipos.length > 0)
  const pestanas: { clave: Pestana; nombre: string }[] = [
    { clave: 'estancia', nombre: capitalizar(t.estancias[estancia.tipo]) },
    { clave: 'decoracion', nombre: t.pestanas.decoracion },
    { clave: 'otros', nombre: t.pestanas.otros },
    { clave: 'favoritos', nombre: t.pestanas.favoritos },
  ]
  const elegir = (clave: Pestana) => (ev: MouseEvent<HTMLButtonElement>) => {
    setBusqueda('')
    setPestana(clave)
    ponerAlDia()
    setFavoritosVistos(favoritos)
    volverArriba(ev.currentTarget)
  }
  const conTitulo = buscando || pestana === 'favoritos'
  const conDedo = () => enCurso.current
  return (
    <div className="panel-catalogo" onPointerEnter={onPointerEnter} onPointerLeave={alSalir}>
      <div className="panel-catalogo__cabecera">
        <div className="panel-catalogo__buscar">
          <label htmlFor={idBuscar} className="solo-lectores">{t.buscar}</label>
          <Icono nombre="buscar" />
          <input id={idBuscar} type="search" placeholder={t.buscar} value={busqueda} onChange={(e) => {
              setBusqueda(e.target.value)
              volverArriba(e.currentTarget)
            }} />
        </div>
        {/* Un grupo de botones, no un `tablist`: ese se recorre con las flechas, que aquí mueven muebles. */}
        <div className="panel-catalogo__pestanas" role="group" aria-label={t.grupos}>
          {pestanas.map(({ clave, nombre }) => (
            <button key={clave} type="button" aria-pressed={!buscando && pestana === clave} onClick={elegir(clave)}
              {...(clave === 'favoritos' && { 'aria-label': nombre, title: nombre })}>
              {clave === 'favoritos' ? <Icono nombre="estrella" /> : nombre}
            </button>
          ))}
        </div>
      </div>
      {buscando && grupos.length === 0 && <p className="panel__nota">{t.sinResultados}</p>}
      <Encontrados n={grupos.reduce((s, g) => s + g.tipos.length, 0)} buscado={busqueda.trim()} />
      {!buscando && pestana === 'favoritos' && grupos[0]?.titulo !== t.favoritos && <p className="panel__nota">{t.sinFavoritos}</p>}
      {grupos.map((g) => (
        <Grupo key={g.titulo} titulo={g.titulo} conTitulo={conTitulo} tipos={g.tipos} centro={centro} favoritos={favoritos}
          alPulsarAsa={alPulsarAsa} conDedo={conDedo} />
      ))}
      {fantasma}
    </div>
  )
}
