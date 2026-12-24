import { useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router'
import { mensajeDeError } from '../../cuenta/errores'
import { useSesion } from '../../cuenta/sesion'
import type Dialogo from '../../disenos/paginas/DialogoCompartir'
import { obtenerDiseno } from '../../disenos/servidor'
import { textos } from '../../textos'
import Confirmar from '../comunes/Confirmar'
import { almacen } from '../estado/almacen'

const t = textos.barra

interface Abierto { Dialogo: typeof Dialogo; diseno: ComponentProps<typeof Dialogo>['diseno'] }

const idAbierto = (): string | null => {
  const o = almacen.getState().origen
  return o.tipo === 'servidor' ? o.id : null
}

/**
 * Compartir desde el editor (M-51), con el diálogo de Mis diseños, que no va en el arranque: se pide al elegir la opción. Un
 * diseño que no está en una cuenta no tiene enlace: se explica y se ofrece el paso que falta.
 */
export function useCompartir(guardarEnCuenta: () => void): { compartir: () => void; dialogo: ReactNode } {
  const navegar = useNavigate()
  const haySesion = useSesion((s) => s.haySesion())
  const [abierto, setAbierto] = useState<Abierto | null>(null)
  const [sinCuenta, setSinCuenta] = useState(false)

  // El botón del menú, que tiene el foco al elegir la opción: vuelve a él al cerrar.
  const vuelta = useRef<Element | null>(null)
  const cerrar = () => {
    // Ya quitado: con el diálogo modal en la página, lo de fuera no recibe el foco.
    flushSync(() => setAbierto(null))
    if (vuelta.current instanceof HTMLElement) vuelta.current.focus()
  }

  // Con la red lenta nada dice que está en camino y se puede elegir otra vez: la segunda respuesta reabriría el diálogo.
  const pidiendo = useRef(false)

  const compartir = async () => {
    if (pidiendo.current) return
    vuelta.current = document.activeElement
    const id = idAbierto()
    if (id === null) {
      setSinCuenta(true)
      return
    }
    pidiendo.current = true
    try {
      // El almacén no guarda el enlace: se pregunta, que además puede haber cambiado en otra pestaña.
      const [modulo, { diseno }] = await Promise.all([import('../../disenos/paginas/DialogoCompartir'), obtenerDiseno(id)])
      if (idAbierto() !== id) return
      // Editado mientras llegaba: el enlace enseñaría lo de antes.
      if (almacen.getState().guardado === 'guardado') setAbierto({ Dialogo: modulo.default, diseno })
      else almacen.setState({ aviso: t.compartirEspera })
    } catch (e) {
      if (idAbierto() === id) almacen.setState({ aviso: mensajeDeError(e) })
    } finally {
      pidiendo.current = false
    }
  }

  const dialogo = (
    <>
      {abierto && (
        <abierto.Dialogo diseno={abierto.diseno} origen="editor" alCerrar={cerrar}
          alCambiar={(enlace) => setAbierto((a) => a && { ...a, diseno: { ...a.diseno, enlace } })} />
      )}
      <Confirmar abierto={sinCuenta} mensaje={haySesion ? t.compartirSinSubir : t.compartirSinCuenta}
        textoAceptar={haySesion ? t.guardarEnCuenta : t.crearCuenta} alCancelar={() => setSinCuenta(false)}
        alAceptar={() => {
          setSinCuenta(false)
          if (haySesion) guardarEnCuenta()
          else navegar('/registro')
        }} />
    </>
  )
  return { compartir: () => void compartir(), dialogo }
}
