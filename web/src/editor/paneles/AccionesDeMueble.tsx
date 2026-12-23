import { bloquearElemento, catalogoBase, sePuedeVoltear, voltearElemento, type Elemento } from '../../nucleo'
import { textos } from '../../textos'
import Icono from '../comunes/Icono'
import type { NombreIcono } from '../comunes/iconos'
import { almacen } from '../estado/almacen'
import { borrar, duplicar, girar90 } from '../estado/elementos'

const t = textos.propiedades

interface Accion { icono: NombreIcono; nombre: string; atajo?: string; hacer(): void; pulsado?: boolean; desactivado?: boolean; peligro?: boolean }

/**
 * Lo que más se hace con un mueble. En el plano 2D va en la barra que flota a su lado (`compacta`: solo iconos) y en el panel
 * de propiedades, bajo su nombre, cuando esa barra no está: en 3D y en la hoja del móvil. En 3D no se gira, voltea ni duplica.
 */
export default function AccionesDeMueble({ e, en3d, compacta = false }: { e: Elemento; en3d: boolean; compacta?: boolean }) {
  const def = catalogoBase.get(e.tipo)
  if (!def) return null
  const { cambiar } = almacen.getState()
  const bloqueado = e.bloqueado === true
  const acciones: Accion[] = [
    // Un bloqueado no gira (tampoco con el tirador ni con R), pero se edita (M-05).
    ...(en3d ? [] : [{ icono: 'girar', nombre: t.girar90, atajo: 'R', hacer: () => girar90(e.id, 1), desactivado: bloqueado } satisfies Accion]),
    // Voltear: izquierda ↔ derecha (M-08).
    ...(!en3d && sePuedeVoltear(def)
      ? [{ icono: 'voltear', nombre: t.voltear, hacer: () => cambiar((d) => voltearElemento(d, catalogoBase, e.id)) } satisfies Accion] : []),
    ...(en3d ? [] : [{ icono: 'duplicar', nombre: t.duplicar, atajo: 'Ctrl+D', hacer: () => duplicar(e.id) } satisfies Accion]),
    {
      icono: bloqueado ? 'candado' : 'candadoAbierto', nombre: bloqueado ? t.desbloquear : t.bloquear, pulsado: bloqueado,
      hacer: () => cambiar((d) => bloquearElemento(d, e.id, !bloqueado)),
    },
    { icono: 'borrar', nombre: t.borrar, atajo: 'Supr', hacer: () => borrar(e.id), peligro: true },
  ]
  return (
    <div role="group" aria-label={t.acciones} className="acciones-mueble">
      {acciones.map((a) => (
        // La clave no puede ser el nombre: «Bloquear» pasa a «Desbloquear» y el botón perdería el foco.
        <button key={a.pulsado === undefined ? a.nombre : 'bloqueo'} type="button" aria-pressed={a.pulsado} disabled={a.desactivado}
          className={`${compacta ? 'boton-icono' : ''}${a.peligro ? ' peligro' : ''}`} title={a.atajo ? `${a.nombre} (${a.atajo})` : a.nombre} onClick={a.hacer}>
          <Icono nombre={a.icono} /><span className={compacta ? 'solo-lectores' : undefined}>{a.nombre}</span>
        </button>
      ))}
    </div>
  )
}
