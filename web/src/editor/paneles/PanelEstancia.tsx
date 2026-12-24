import { useId, type ReactNode } from 'react'
import {
  anadirAbertura, anadirEstructura, cajaPlanta, editarEstancia, esRectangular, perimetro, redimensionarRectangulo, superficie, TIPOS_ESTANCIA,
  type DocumentoDiseno, type Estancia, type ResultadoEdicion, type TipoEstancia,
} from '../../nucleo'
import { textos } from '../../textos'
import CampoNumero from '../comunes/CampoNumero'
import { formatoMetros } from '../comunes/formatos'
import Icono from '../comunes/Icono'
import { MUESTRAS_PAREDES, MUESTRAS_SUELO } from '../comunes/muestras'
import SelectorColor from '../comunes/SelectorColor'
import { almacen, useEditor } from '../estado/almacen'

const t = textos.estancia

type Anadible = 'puerta' | 'ventana' | 'columna' | 'viga' | 'radiador'

const cambiarEstancia = (cambios: Partial<Estancia>, grupo?: string) =>
  almacen.getState().cambiar((d) => ({ ...d, estancia: { ...d.estancia, ...cambios } }), grupo)

const ids = (d: DocumentoDiseno | null) => new Set([...(d?.aberturas ?? []), ...(d?.estructura ?? [])].map((x) => x.id))

/** Añade y deja seleccionado lo nuevo; puertas, ventanas y radiadores van a la pared seleccionada o a la 0. */
function anadir(tipo: Anadible) {
  const { seleccion, documento, intentar, seleccionar } = almacen.getState()
  const pared = seleccion?.tipo === 'pared' ? seleccion.indice : 0
  const f = (d: DocumentoDiseno): ResultadoEdicion =>
    tipo === 'puerta' || tipo === 'ventana' ? anadirAbertura(d, tipo, pared) : anadirEstructura(d, tipo, pared)
  const antes = ids(documento)
  if (!intentar(f)) return
  const nuevo = [...ids(almacen.getState().documento)].find((id) => !antes.has(id))
  if (nuevo) seleccionar({ tipo: tipo === 'puerta' || tipo === 'ventana' ? 'abertura' : 'estructura', id: nuevo })
}

const ANADIBLES: { tipo: Anadible; etiqueta: string }[] = [
  { tipo: 'puerta', etiqueta: t.anadirPuerta },
  { tipo: 'ventana', etiqueta: t.anadirVentana },
  { tipo: 'columna', etiqueta: t.anadirColumna },
  { tipo: 'viga', etiqueta: t.anadirViga },
  { tipo: 'radiador', etiqueta: t.anadirRadiador },
]

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="panel__seccion" aria-labelledby={id}>
      <h2 id={id} className="panel__titulo">{titulo}</h2>
      {children}
    </section>
  )
}

export default function PanelEstancia() {
  const estancia = useEditor((e) => e.documento?.estancia)
  const paredElegida = useEditor((e) => (e.seleccion?.tipo === 'pared' ? e.seleccion.indice : null))
  const idTipo = useId()
  if (!estancia) return null
  const { planta } = estancia
  const caja = cajaPlanta(planta)
  const ancho = Math.round(caja.maxX - caja.minX)
  const largo = Math.round(caja.maxY - caja.minY)
  const intentar = almacen.getState().intentar

  return (
    <div className="panel-estancia">
      <Seccion titulo={t.secciones.estancia}>
        <div className="panel__campo">
          <label className="panel__etiqueta" htmlFor={idTipo}>{t.tipo}</label>
          <select id={idTipo} value={estancia.tipo} onChange={(e) => cambiarEstancia({ tipo: e.target.value as TipoEstancia })}>
            {TIPOS_ESTANCIA.map((x) => <option key={x} value={x}>{textos.nuevaEstancia.tipos[x]}</option>)}
          </select>
        </div>
        <p className="panel__dato">
          <span>{t.superficie(formatoMetros(superficie(planta) / 10000))}</span>
          <span>{t.paredes(formatoMetros(perimetro(planta) / 100))}</span>
        </p>
        {!esRectangular(planta) && <p className="panel__nota">{textos.edicion.noRectangular}</p>}
        <div className="panel__rejilla">
          {esRectangular(planta) && (
            <>
              <CampoNumero etiqueta={t.ancho} valor={ancho} min={100} max={2000} unidad="cm"
                alCambiar={(n) => intentar((d) => redimensionarRectangulo(d, n, largo))} />
              <CampoNumero etiqueta={t.largo} valor={largo} min={100} max={2000} unidad="cm"
                alCambiar={(n) => intentar((d) => redimensionarRectangulo(d, ancho, n))} />
            </>
          )}
          <CampoNumero etiqueta={t.alto} valor={estancia.alto} min={200} max={400} unidad="cm" alCambiar={(n) => intentar((d) => editarEstancia(d, { alto: n }))} />
          <CampoNumero etiqueta={t.grosor} valor={estancia.grosorPared} min={5} max={50} unidad="cm" alCambiar={(n) => intentar((d) => editarEstancia(d, { grosorPared: n }))} />
        </div>
      </Seccion>
      <Seccion titulo={t.secciones.acabados}>
        <SelectorColor etiqueta={t.colorParedes} valor={estancia.colorParedes} muestras={MUESTRAS_PAREDES}
          alCambiar={(c, deSelector) => cambiarEstancia({ colorParedes: c }, deSelector ? 'color:paredes' : undefined)} />
        <SelectorColor etiqueta={t.colorSuelo} valor={estancia.colorSuelo} muestras={MUESTRAS_SUELO}
          alCambiar={(c, deSelector) => cambiarEstancia({ colorSuelo: c }, deSelector ? 'color:suelo' : undefined)} />
      </Seccion>
      <Seccion titulo={t.secciones.anadir}>
        <div className="baldosas">
          {ANADIBLES.map(({ tipo, etiqueta }) => (
            <button key={tipo} type="button" className="baldosa" aria-label={etiqueta} onClick={() => anadir(tipo)}>
              <Icono nombre={tipo} />
              <span>{t.nombres[tipo]}</span>
            </button>
          ))}
        </div>
        <p className="panel__nota">{paredElegida === null ? t.dondeSeAnade : t.dondeSeAnadePared(paredElegida + 1)}</p>
      </Seccion>
      {/* El paso 1 acaba aquí: el siguiente, al pie, sin subir a la barra. */}
      <div className="panel-estancia__pie">
        <button type="button" className="primario panel-estancia__siguiente" onClick={() => almacen.getState().irAPaso(2)}>
          {textos.barra.amueblar}<Icono nombre="flecha" />
        </button>
      </div>
    </div>
  )
}
