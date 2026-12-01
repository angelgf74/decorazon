import {
  capitalizar, catalogoBase, sePuedeVoltear, valoresVariante,
  type DefinicionTipo, type DefinicionVariante, type Elemento, type MaterialDeZona, type Medidas, type Rango, type TipoEstancia,
} from '../../web/src/nucleo/index'
import { ErrorDeHerramienta } from './api'

/*
 * El catálogo del editor tal como lo ve el agente, y lo que el núcleo aceptaría en silencio aunque deje un mueble raro:
 * un tipo que no existe, una variante, un valor, una zona de color o un material que el tipo no ofrece, o una medida
 * fuera de su rango. Se comprueba antes de editar y se rechaza diciendo qué sí vale.
 */

export type ValorVariante = string | number | boolean

export interface FichaDeVariante {
  clave: string
  etiqueta: string
  defecto: ValorVariante
  valores: { valor: ValorVariante; etiqueta: string }[]
  /** Los valores que admite cada mueble dependen de sus medidas y de sus otras variantes (la base de una cama baja). */
  dependeDelMueble?: true
}

export interface FichaDeZona {
  clave: string
  etiqueta: string
  colorPorDefecto: string
  /** El material de serie. */
  material: MaterialDeZona
  /** Los que se pueden elegir; sin él, la zona no deja elegir material. */
  materiales?: MaterialDeZona[]
}

export interface FichaDeTipo {
  id: string
  nombre: string
  categoria: DefinicionTipo['categoria']
  estancias: TipoEstancia[]
  medidas: Record<keyof Medidas, Rango>
  alturaSuelo: { defecto: number; editable: boolean }
  sePuedeVoltear: boolean
  variantes: FichaDeVariante[]
  zonasColor: FichaDeZona[]
}

/** Lo que se pide cambiar de un mueble, para comprobarlo contra su tipo. */
export interface CambiosDeTipo {
  medidas?: Partial<Medidas>
  alturaSuelo?: number
  variantes?: Record<string, ValorVariante>
  colores?: Record<string, string>
  materiales?: Record<string, MaterialDeZona>
}

const PARECIDOS = 5

/** Sin tildes ni mayúsculas, para buscar. */
export const normalizar = (texto: string): string => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Solo letras y cifras: «sofá cama», «Sofa-Cama» y «sofacama» dan lo mismo. */
const clave = (texto: string) => normalizar(texto).replace(/[^a-z0-9]/g, '')

function distancia(a: string, b: string): number {
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const fila = [i]
    for (let j = 1; j <= b.length; j++) fila[j] = Math.min(anterior[j] + 1, fila[j - 1] + 1, anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    anterior = fila
  }
  return anterior[b.length]
}

/** Hasta cinco tipos cuyo id o nombre se parece a lo pedido: los que lo contienen (o están en él) y las erratas cortas. */
function parecidos(pedido: string): DefinicionTipo[] {
  const q = clave(pedido)
  if (q === '') return []
  const tope = Math.max(2, Math.floor(q.length / 3))
  const puntuar = (k: string) => (k === q ? 0 : k.includes(q) || q.includes(k) ? 1 : 1 + distancia(q, k))
  return [...catalogoBase.values()]
    .map((def) => ({ def, puntos: Math.min(puntuar(clave(def.id)), puntuar(clave(def.nombre))) }))
    .filter(({ puntos }) => puntos <= 1 + tope)
    .sort((a, b) => a.puntos - b.puntos || a.def.id.length - b.def.id.length || a.def.id.localeCompare(b.def.id))
    .slice(0, PARECIDOS)
    .map(({ def }) => def)
}

/** La definición del tipo con ese id; si no existe, un error con los parecidos. */
export function tipoDelCatalogo(id: string): DefinicionTipo {
  const def = catalogoBase.get(id)
  if (def) return def
  const lista = parecidos(id).map((d) => `${d.id} (${d.nombre})`)
  const sugerencia = lista.length > 0 ? ` Parecidos: ${lista.join(', ')}.` : ''
  throw new ErrorDeHerramienta(`No existe el tipo «${id}» en el catálogo.${sugerencia} Los ids salen en buscar_en_catalogo.`)
}

/** Cómo se lee un valor de variante: su etiqueta propia; si no, Sí/No, el número o el texto con mayúscula (como el panel del editor). */
function etiquetaDeValor(v: ValorVariante, variante: DefinicionVariante): string {
  return variante.etiquetas?.[String(v)] ?? (typeof v === 'boolean' ? (v ? 'Sí' : 'No') : typeof v === 'number' ? String(v) : capitalizar(v))
}

export function fichaDeTipo(def: DefinicionTipo): FichaDeTipo {
  return {
    id: def.id,
    nombre: capitalizar(def.nombre),
    categoria: def.categoria,
    estancias: def.estancias,
    medidas: def.medidas,
    alturaSuelo: { defecto: def.alturaSuelo, editable: def.alturaSueloEditable },
    sePuedeVoltear: sePuedeVoltear(def),
    variantes: def.variantes.map((v) => ({
      clave: v.clave, etiqueta: v.etiqueta, defecto: v.defecto,
      valores: v.valores.map((valor) => ({ valor, etiqueta: etiquetaDeValor(valor, v) })),
      ...(v.valoresPara && { dependeDelMueble: true as const }),
    })),
    zonasColor: def.zonasColor.map((z) => ({
      clave: z.clave, etiqueta: z.etiqueta, colorPorDefecto: z.defecto, material: z.material, ...(z.materiales && { materiales: z.materiales }),
    })),
  }
}

/** «"no", "izquierda" o "derecha"», «2 o 3»: los textos entre comillas, para que se vea qué es texto y qué número. */
function enumerar(valores: readonly unknown[], comillas = true): string {
  const textos = valores.map((v) => (comillas ? JSON.stringify(v) : String(v)))
  return textos.length < 2 ? (textos[0] ?? '') : `${textos.slice(0, -1).join(', ')} o ${textos.at(-1)}`
}

const nombreDe = (def: DefinicionTipo) => `«${def.nombre}»`

function zonaDe(def: DefinicionTipo, zona: string) {
  const z = def.zonasColor.find((x) => x.clave === zona)
  if (!z) {
    const zonas = def.zonasColor.map((x) => x.clave).join(', ')
    throw new ErrorDeHerramienta(`${nombreDe(def)} no tiene la zona de color «${zona}». ${zonas ? `Sus zonas son: ${zonas}.` : 'No tiene zonas de color.'}`)
  }
  return z
}

/** Lanza si algo de lo pedido no lo ofrece el tipo o se sale de su rango, diciendo qué sí vale. */
export function comprobarCambios(def: DefinicionTipo, cambios: CambiosDeTipo): void {
  for (const [medida, valor] of Object.entries(cambios.medidas ?? {}) as [keyof Medidas, number][]) {
    const { min, max } = def.medidas[medida]
    const redondeado = Math.round(valor)
    if (redondeado < min || redondeado > max) {
      throw new ErrorDeHerramienta(`El ${medida} de ${nombreDe(def)} va de ${min} a ${max} cm; has pedido ${valor}.`)
    }
  }

  if (cambios.alturaSuelo !== undefined && !def.alturaSueloEditable) {
    throw new ErrorDeHerramienta(`${nombreDe(def)} no deja cambiar su altura desde el suelo: va siempre a ${def.alturaSuelo} cm.`)
  }

  for (const [claveVariante, valor] of Object.entries(cambios.variantes ?? {})) {
    const v = def.variantes.find((x) => x.clave === claveVariante)
    if (!v) {
      const variantes = def.variantes.map((x) => x.clave).join(', ')
      throw new ErrorDeHerramienta(`${nombreDe(def)} no tiene la variante «${claveVariante}». ${variantes ? `Sus variantes son: ${variantes}.` : 'No tiene variantes.'}`)
    }
    if (!v.valores.includes(valor)) {
      throw new ErrorDeHerramienta(`La variante «${v.clave}» de ${nombreDe(def)} admite ${enumerar(v.valores)}; has pedido ${JSON.stringify(valor)}.`)
    }
  }

  for (const zona of Object.keys(cambios.colores ?? {})) zonaDe(def, zona)

  for (const [zona, material] of Object.entries(cambios.materiales ?? {})) {
    const z = zonaDe(def, zona)
    if (!z.materiales) {
      throw new ErrorDeHerramienta(`La zona «${z.clave}» de ${nombreDe(def)} es siempre de ${z.material}: no deja elegir material.`)
    }
    if (!(z.materiales as readonly string[]).includes(material)) {
      throw new ErrorDeHerramienta(`La zona «${z.clave}» de ${nombreDe(def)} admite ${enumerar(z.materiales, false)}; has pedido ${material}.`)
    }
  }
}

/**
 * Lanza si el mueble, tal como queda, no admite alguno de los valores pedidos: los que dependen de sus medidas o de
 * otras variantes (la base de una cama de menos de 40 cm de alto solo puede ser de patas). El núcleo los guardaría y
 * pintaría otro, sin decir nada.
 */
export function comprobarVariantesDelElemento(def: DefinicionTipo, e: Elemento, variantes: Record<string, ValorVariante>): void {
  for (const [claveVariante, valor] of Object.entries(variantes)) {
    const admitidos = valoresVariante(def, e, claveVariante)
    if (!admitidos.includes(valor)) {
      throw new ErrorDeHerramienta(`Con sus medidas y sus otras variantes, ${nombreDe(def)} solo admite en «${claveVariante}» ${enumerar(admitidos)}; has pedido ${JSON.stringify(valor)}.`)
    }
  }
}
