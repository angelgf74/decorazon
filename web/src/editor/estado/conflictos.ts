import { catalogoBase, detectarConflictos, type Conflicto, type DocumentoDiseno } from '../../nucleo'
import { useEditor } from './almacen'

const SIN_CONFLICTOS: Conflicto[] = []
let ultimoDocumento: DocumentoDiseno | null = null
let ultimoResultado: Conflicto[] = SIN_CONFLICTOS

export function conflictosDe(doc: DocumentoDiseno | null): Conflicto[] {
  if (doc === null) return SIN_CONFLICTOS
  if (doc !== ultimoDocumento) {
    ultimoResultado = detectarConflictos(doc, catalogoBase)
    ultimoDocumento = doc
  }
  return ultimoResultado
}

/** Lo que pasa entre los mismos dos (o a uno solo): una entrada en la lista. `principal` es lo más grave. */
export interface GrupoDeAvisos { principal: Conflicto; otros: Conflicto[] }

/** Un error antes que un aviso; a igualdad, lo que no se abre va detrás: suele arreglarse al separar los muebles. */
const peso = (c: Conflicto): number => (c.gravedad === 'error' ? 0 : 2) + (c.tipo === 'apertura' ? 1 : 0)

/** Los conflictos por pareja, con los errores delante. Su orden es el número de cada aviso, en la lista y en el plano. */
export function agruparConflictos(cs: Conflicto[]): GrupoDeAvisos[] {
  const parejas = new Map<string, Conflicto[]>()
  for (const c of cs) {
    const clave = [...c.ids].sort().join('|')
    const pareja = parejas.get(clave)
    if (pareja) pareja.push(c)
    else parejas.set(clave, [c])
  }
  const grupos = [...parejas.values()].map((g) => {
    const [principal, ...otros] = [...g].sort((a, b) => peso(a) - peso(b))
    return { principal: principal!, otros }
  })
  const graves = (gravedad: Conflicto['gravedad']) => grupos.filter((g) => g.principal.gravedad === gravedad)
  return [...graves('error'), ...graves('aviso')]
}

let ultimosConflictos: Conflicto[] = SIN_CONFLICTOS
let ultimosGrupos: GrupoDeAvisos[] = []

/** Se guardan los últimos: el chip, la lista y el plano los leen en cada paso de un arrastre. */
function gruposDe(conflictos: Conflicto[]): GrupoDeAvisos[] {
  if (conflictos !== ultimosConflictos) {
    ultimosGrupos = agruparConflictos(conflictos)
    ultimosConflictos = conflictos
  }
  return ultimosGrupos
}

/** Lo que cuentan el chip, la lista y los números del plano: los tres salen de aquí para que digan lo mismo. */
export function useGruposDeAvisos(): GrupoDeAvisos[] {
  return gruposDe(useConflictos())
}

export function useConflictos(): Conflicto[] {
  return conflictosDe(useEditor((e) => e.documento))
}
