import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import Confirmar from '../../editor/comunes/Confirmar'
import type { DocumentoDiseno } from '../../nucleo'
import { textos } from '../../textos'
import { descartarSiSigueIgual, disenoAnonimo, subirDisenoAnonimo, yaEstaEnLaCuenta } from '../disenosLocales'

const t = textos.cuenta.entrar

/** Tras entrar con un diseño anónimo: se pregunta si guardarlo o se avisa de que no se pudo. */
type DisenoPendiente = { destino: string; correo: string | null } & (
  | { tipo: 'pregunta'; doc: DocumentoDiseno }
  | { tipo: 'subiendo' }
  | { tipo: 'aviso'; mensaje: string }
)

/**
 * Lo que queda por hacer con la sesión recién abierta: `seguir` lleva al destino, pero antes, si en el navegador hay un
 * diseño que no está en la cuenta, pregunta si guardarlo. `pregunta` se pinta junto al formulario y `fallo`, en su lugar.
 * `cuentaNueva` es el correo de quien llega desde el alta: no lo ha escrito, y el enlace pudo pedirlo otra persona, así
 * que hay que decírselo antes de guardar nada.
 */
export function useGuardarAnonimo(): { seguir(destino: string, cuentaNueva?: string): Promise<void>; pregunta: ReactNode; fallo: ReactNode } {
  const navegar = useNavigate()
  const [pendiente, setPendiente] = useState<DisenoPendiente | null>(null)

  const seguir = async (destino: string, cuentaNueva?: string) => {
    const doc = disenoAnonimo()
    // Si ya está en la cuenta desde el registro, no se pregunta, salvo que otra pestaña lo haya cambiado mientras se miraba.
    if (doc === null || ((await yaEstaEnLaCuenta(doc)) && descartarSiSigueIgual(doc))) navegar(destino, { replace: true })
    else setPendiente({ tipo: 'pregunta', doc: disenoAnonimo() ?? doc, destino, correo: cuentaNueva ?? null })
  }

  const guardar = async () => {
    if (pendiente?.tipo !== 'pregunta') return
    const { doc, destino, correo } = pendiente
    setPendiente({ tipo: 'subiendo', destino, correo })
    const r = await subirDisenoAnonimo(doc)
    if ('id' in r) navegar(`/disenos/${r.id}`, { replace: true })
    else setPendiente({ tipo: 'aviso', mensaje: r.error, destino, correo })
  }

  const descartar = () => {
    if (pendiente?.tipo !== 'pregunta') return
    descartarSiSigueIgual(pendiente.doc)
    navegar(pendiente.destino, { replace: true })
  }

  return {
    seguir,
    pregunta: (
      <Confirmar
        abierto={pendiente?.tipo === 'pregunta'}
        mensaje={pendiente?.correo ? textos.cuenta.confirmar.guardarAnonimo(pendiente.correo) : t.guardarAnonimo}
        textoAceptar={t.siGuardar}
        textoCancelar={t.noGuardar}
        alAceptar={() => void guardar()}
        alCancelar={descartar}
        // Escape no descarta: hay que elegir.
        alEscapar={() => {}}
      />
    ),
    fallo: pendiente?.tipo === 'aviso' ? (
      <main className="cuenta">
        <div className="cuenta__tarjeta">
          <h1>{pendiente.correo ? textos.cuenta.confirmar.tituloFallo : t.titulo}</h1>
          {pendiente.correo && <p>{textos.cuenta.confirmar.bienvenida(pendiente.correo)}</p>}
          <p className="cuenta__error" role="alert">{pendiente.mensaje}</p>
          <Link to={pendiente.destino} replace className="boton primario">{t.continuar}</Link>
        </div>
      </main>
    ) : null,
  }
}
