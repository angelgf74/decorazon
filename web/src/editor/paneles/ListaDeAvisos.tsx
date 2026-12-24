import type { KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Conflicto, DocumentoDiseno } from '../../nucleo'
import { textos } from '../../textos'
import Icono from '../comunes/Icono'
import { almacen, type Paso, type Seleccion } from '../estado/almacen'
import { useGruposDeAvisos } from '../estado/conflictos'

const t = textos.avisos

function destino(id: string | undefined, doc: DocumentoDiseno): { paso: Paso; seleccion: Seleccion } | null {
  if (id === undefined) return null
  if (id.startsWith('pared:')) return { paso: 1, seleccion: { tipo: 'pared', indice: Number(id.slice('pared:'.length)) } }
  if (doc.elementos.some((e) => e.id === id)) return { paso: 2, seleccion: { tipo: 'elemento', id } }
  if (doc.aberturas.some((a) => a.id === id)) return { paso: 1, seleccion: { tipo: 'abertura', id } }
  if (doc.estructura.some((x) => x.id === id)) return { paso: 1, seleccion: { tipo: 'estructura', id } }
  return null
}

function ir(c: Conflicto): void {
  const { documento, irAPaso, seleccionar } = almacen.getState()
  if (documento === null) return
  const d = destino(c.ids[0], documento)
  if (d === null) return
  irAPaso(d.paso)
  seleccionar(d.seleccion)
}

/** La gravedad se ve por el color y la forma del número; para quien no los ve, va escrita. */
const Mensaje = ({ c }: { c: Conflicto }) => <><span className="solo-lectores">{t.gravedad[c.gravedad]}:</span> {c.mensaje}</>

/**
 * Los avisos, en lo alto de la columna derecha (en móvil, en su hoja): se leen mientras se arregla el plano. Los de la misma pareja
 * van juntos, con el más grave delante. Cada entrada lleva el
 * mismo número que en el plano (`CapaPines`) y lleva a su pieza. Sin avisos sigue abierta: si se cerrara sola a mitad de un
 * arrastre, la columna desaparecería y el plano cambiaría de tamaño bajo el puntero.
 */
export default function ListaDeAvisos() {
  const grupos = useGruposDeAvisos()
  const cerrar = () => {
    // Ya pintado: en móvil el chip está oculto mientras la lista está abierta, y algo oculto no recibe el foco.
    flushSync(() => almacen.getState().abrirAvisos(false))
    document.querySelector<HTMLElement>('.avisos__chip--mal')?.focus()
  }
  const alTeclear = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    // Que Escape no suelte además la selección del plano (usarAtajos escucha en la ventana).
    e.stopPropagation()
    cerrar()
  }
  return (
    <section className="lista-avisos" aria-label={t.titulo} onKeyDown={alTeclear}>
      <div className="lista-avisos__cabecera">
        <h2>{t.titulo}</h2>
        <button type="button" className="boton-icono" aria-label={t.cerrar} title={t.cerrar} onClick={cerrar}><Icono nombre="cerrar" /></button>
      </div>
      {grupos.length === 0 ? <p className="avisos__chip--bien">{t.todoBien}</p> : (
        <ol>
          {grupos.map(({ principal: c, otros }, i) => (
            <li key={`${c.tipo}-${c.ids.join('|')}-${i}`}>
              <button type="button" className="lista-avisos__aviso" onClick={() => ir(c)}>
                <span className={`lista-avisos__numero${c.gravedad === 'aviso' ? ' lista-avisos__numero--aviso' : ''}`} aria-hidden="true">{i + 1}</span>
                <span><Mensaje c={c} />{otros.map((o, j) => <small key={j}> <Mensaje c={o} /></small>)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
