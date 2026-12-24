import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import Confirmar from '../../editor/comunes/Confirmar'
import type { DocumentoDiseno } from '../../nucleo'
import { textos } from '../../textos'
import { descartarDisenoAnonimo, disenoAnonimo, subirDisenoAnonimo, yaEstaEnLaCuenta } from '../disenosLocales'

const t = textos.cuenta.entrar

/** Tras entrar con un diseño anónimo: se pregunta si guardarlo o se avisa de que no se pudo. */
type DisenoPendiente =
  | { tipo: 'pregunta'; doc: DocumentoDiseno; destino: string }
  | { tipo: 'subiendo'; destino: string }
  | { tipo: 'aviso'; mensaje: string; destino: string }

/**
 * Lo que queda por hacer con la sesión recién abierta: `seguir` lleva al destino, pero antes, si en el navegador hay un
 * diseño que no está en la cuenta, pregunta si guardarlo. `pregunta` se pinta junto al formulario y `fallo`, en su lugar.
 */
export function useGuardarAnonimo(): { seguir(destino: string): Promise<void>; pregunta: ReactNode; fallo: ReactNode } {
  const navegar = useNavigate()
  const [pendiente, setPendiente] = useState<DisenoPendiente | null>(null)

  const seguir = async (destino: string) => {
    const doc = disenoAnonimo()
    if (doc === null) {
      navegar(destino, { replace: true })
    } else if (await yaEstaEnLaCuenta(doc)) {
      // Ya está en la cuenta desde el registro.
      descartarDisenoAnonimo()
      navegar(destino, { replace: true })
    } else {
      setPendiente({ tipo: 'pregunta', doc, destino })
    }
  }

  const guardar = async () => {
    if (pendiente?.tipo !== 'pregunta') return
    const { doc, destino } = pendiente
    setPendiente({ tipo: 'subiendo', destino })
    const r = await subirDisenoAnonimo(doc)
    if ('id' in r) navegar(`/disenos/${r.id}`, { replace: true })
    else setPendiente({ tipo: 'aviso', mensaje: r.error, destino })
  }

  const descartar = () => {
    if (pendiente === null) return
    descartarDisenoAnonimo()
    navegar(pendiente.destino, { replace: true })
  }

  return {
    seguir,
    pregunta: (
      <Confirmar
        abierto={pendiente?.tipo === 'pregunta'}
        mensaje={t.guardarAnonimo}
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
          <h1>{t.titulo}</h1>
          <p className="cuenta__error" role="alert">{pendiente.mensaje}</p>
          <Link to={pendiente.destino} replace className="boton primario">{t.continuar}</Link>
        </div>
      </main>
    ) : null,
  }
}
