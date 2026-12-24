import { lazy, Suspense, useState, type ComponentType } from 'react'
import SinFallos from './editor/comunes/SinFallos'
import { sinRecargar, versionCargada } from './recargaPorVersion'
import { textos } from './textos'

type Modulo = { default: ComponentType }

/**
 * Una página cuyo código y CSS no van en el arranque (pruebas-build/presupuesto.test.ts): se piden al entrar en ella o,
 * antes, con `precargar`. Ya cargada se monta tal cual, sin pasar por Suspense, que dejaría un instante en blanco.
 */
export function paginaAparte(cargar: () => Promise<Modulo>): { Pagina: ComponentType; precargar: () => Promise<void> } {
  let cargada: ComponentType | null = null
  const pedir = async () => {
    const modulo = await cargar()
    versionCargada()
    cargada = modulo.default
    return modulo
  }

  function Pagina() {
    // Un lazy por montaje: guarda el import rechazado, y así volver a entrar tras un fallo lo intenta de nuevo.
    const [Contenido] = useState<ComponentType>(() => cargada ?? lazy(pedir))
    return (
      <SinFallos alternativa={<p role="alert">{textos.administracion.sinCarga}</p>}>
        <Suspense fallback={null}><Contenido /></Suspense>
      </SinFallos>
    )
  }

  return {
    Pagina,
    // Nadie la ha pedido todavía: si falla no se dice nada ni se recarga; al entrar se vuelve a intentar.
    precargar: () => sinRecargar(pedir).then(() => {}, () => {}),
  }
}
