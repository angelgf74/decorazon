import {
  catalogoBase, detectarConflictos, longitudPared, nombreDeElemento,
  type Abertura, type DocumentoDiseno, type Elemento, type Estancia, type Estructura, type MaterialDeZona, type Medidas, type OrigenTienda,
  type Punto, type TipoConflicto, type TipoEstancia,
} from '../../web/src/nucleo/index'
import type { DisenoAbierto } from './diseno'
import { medirProceso } from './proceso'

/*
 * Lo que ve el agente de un diseño. Lo lee un modelo de lenguaje: campos en español y estables, los números tal cual
 * (cm, x a la derecha e y hacia abajo, giros en grados) y nada de geometría derivada salvo la longitud de las paredes.
 */

/** La pared `n` va del vértice `n` de la planta al siguiente: es el número que llevan `pared` en aberturas y estructura. */
export interface ResumenDePared { pared: number; desde: Punto; hasta: Punto; longitud: number }

export interface ResumenDeElemento {
  id: string
  tipo: string
  /** El que enseña el editor: el propio, el del producto o el del tipo. */
  nombre: string
  /** Solo si tiene nombre propio. Para devolverle el nombre que tenía: `nombre: nombrePropio ?? ""` ("" lo quita). */
  nombrePropio?: string
  /** Centro del mueble. */
  posicion: Punto
  rotacion: number
  medidas: Medidas
  alturaSuelo: number
  variantes: Record<string, string | number | boolean>
  colores: Record<string, string>
  bloqueado: boolean
  materiales?: Record<string, MaterialDeZona>
  medidasExtra?: Record<string, number>
  producto?: Omit<OrigenTienda, 'tipo'>
}

/** `tipo`: `fueraDeEstancia`, `solape`, `techo`, `viga`, `apertura`, `tapaVentana`, `tapaRadiador`, `pasoEstrecho`, `solapeEnEstancia` o `cercaDeVentana`. */
export interface ResumenDeConflicto { tipo: TipoConflicto; gravedad: 'error' | 'aviso'; mensaje: string; ids: string[] }

export interface ResumenDeDiseno {
  id: string
  nombre: string
  tipoEstancia: TipoEstancia
  abrirEnLaWeb: string
  estancia: Pick<Estancia, 'alto' | 'grosorPared' | 'colorParedes' | 'colorSuelo'>
  paredes: ResumenDePared[]
  aberturas: Abertura[]
  estructura: Estructura[]
  elementos: ResumenDeElemento[]
  conflictos: ResumenDeConflicto[]
  /** Cuántos conflictos más hay y no se enseñan (solo si se superó `MAXIMO_DE_CONFLICTOS`). */
  conflictosSinMostrar?: number
}

const dosDecimales = (n: number) => Math.round(n * 100) / 100

export function resumenDeParedes(planta: Punto[]): ResumenDePared[] {
  return planta.map((desde, i) => ({ pared: i, desde, hasta: planta[(i + 1) % planta.length], longitud: dosDecimales(longitudPared(planta, i)) }))
}

function producto(origen: OrigenTienda): Omit<OrigenTienda, 'tipo'> {
  const { tipo: _tipo, ...datos } = origen
  return datos
}

export function resumenDeElemento(e: Elemento): ResumenDeElemento {
  const { origen } = e
  return {
    id: e.id, tipo: e.tipo, nombre: nombreDeElemento(catalogoBase.get(e.tipo), e),
    ...(e.nombre !== undefined && { nombrePropio: e.nombre }),
    posicion: e.posicion, rotacion: e.rotacion, medidas: e.medidas, alturaSuelo: e.alturaSuelo,
    variantes: e.variantes, colores: e.colores, bloqueado: e.bloqueado === true,
    ...(e.materiales && { materiales: e.materiales }),
    ...(e.medidasExtra && { medidasExtra: e.medidasExtra }),
    ...(origen.tipo === 'tienda' && { producto: producto(origen) }),
  }
}

/**
 * Lo más que lleva una respuesta: con 100 muebles superpuestos el núcleo da casi 5 000 conflictos, y con columnas y puertas
 * encima, decenas de miles (varios MB en el contexto del agente); pasados los primeros no aportan nada.
 */
export const MAXIMO_DE_CONFLICTOS = 50

/** Lo que dicen de la lista de conflictos las descripciones de las herramientas que la devuelven (sin espacio al final). */
export const CONFLICTOS_CON_TOPE = `Los conflictos son como mucho ${MAXIMO_DE_CONFLICTOS}, los errores primero; \`conflictosSinMostrar\` dice cuántos más hay.`

export interface ConflictosResumidos { conflictos: ResumenDeConflicto[]; conflictosSinMostrar?: number }

/**
 * Los conflictos que enseña el editor, con su mensaje ya redactado; `ids[0]` es el elemento al que se atribuyen.
 * Como mucho `MAXIMO_DE_CONFLICTOS`: primero los errores y luego los avisos, cada grupo en el orden del núcleo.
 */
export function resumenDeConflictos(doc: DocumentoDiseno): ConflictosResumidos {
  // Es lo que más CPU cuesta: se cobra a la cuenta de la petición (`proceso.ts`).
  const todos = medirProceso(() => detectarConflictos(doc, catalogoBase)).map(({ tipo, gravedad, mensaje, ids }): ResumenDeConflicto => ({ tipo, gravedad, mensaje, ids }))
  const ordenados = [...todos.filter((c) => c.gravedad === 'error'), ...todos.filter((c) => c.gravedad !== 'error')]
  const sinMostrar = ordenados.length - MAXIMO_DE_CONFLICTOS
  return { conflictos: ordenados.slice(0, MAXIMO_DE_CONFLICTOS), ...(sinMostrar > 0 && { conflictosSinMostrar: sinMostrar }) }
}

export function resumenDeDiseno(abierto: DisenoAbierto, urlDeWeb: string): ResumenDeDiseno {
  const { estancia, aberturas, estructura, elementos } = abierto.documento
  return {
    id: abierto.id,
    nombre: abierto.nombre,
    tipoEstancia: abierto.tipoEstancia,
    abrirEnLaWeb: `${urlDeWeb}/disenos/${abierto.id}`,
    estancia: { alto: estancia.alto, grosorPared: estancia.grosorPared, colorParedes: estancia.colorParedes, colorSuelo: estancia.colorSuelo },
    paredes: resumenDeParedes(estancia.planta),
    aberturas,
    estructura,
    elementos: elementos.map(resumenDeElemento),
    ...resumenDeConflictos(abierto.documento),
  }
}
