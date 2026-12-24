import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { api, ErrorDeApi, exigir } from '../../api/cliente'
import Confirmar from '../../editor/comunes/Confirmar'
import { textos } from '../../textos'
import { hayCambiosSinSubir } from '../disenosLocales'
import { mensajeDeError } from '../errores'
import { longitudDeContrasenaValida, nombreValido } from '../reglas'
import { anunciarBienvenida, useSesion } from '../sesion'
import { useGuardarAnonimo } from './GuardarAnonimo'
import '../cuenta.css'

const t = textos.cuenta

export default function ConfirmarRegistro() {
  const ubicacion = useLocation()
  const navegar = useNavigate()
  const adoptarAcceso = useSesion((s) => s.adoptarAcceso)
  const { seguir, pregunta, fallo } = useGuardarAnonimo()
  const [token] = useState(() => new URLSearchParams(ubicacion.search).get('token'))
  const [nombre, setNombre] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [repetida, setRepetida] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [confirmacionRechazada, setConfirmacionRechazada] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [avisoDeCambios, setAvisoDeCambios] = useState(false)

  // El token del correo sale de la barra de direcciones y del historial nada más leerlo.
  useEffect(() => {
    if (new URLSearchParams(ubicacion.search).has('token')) navegar(ubicacion.pathname, { replace: true })
  }, [ubicacion.pathname, ubicacion.search, navegar])

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (token === null) return
    if (!nombreValido(nombre)) {
      setError(t.confirmar.nombreInvalido)
      return
    }
    if (!longitudDeContrasenaValida(contrasena)) {
      setError(t.restablecer.longitud)
      return
    }
    if (contrasena !== repetida) {
      setError(t.restablecer.noCoinciden)
      return
    }
    // La cuenta nueva sustituye a la que hubiera en este navegador, y aquí nadie espera cambiar de cuenta.
    if (hayCambiosSinSubir()) setAvisoDeCambios(true)
    else void crear()
  }

  const crear = async () => {
    if (token === null) return
    setAvisoDeCambios(false)
    setEnviando(true)
    setError(null)
    try {
      const r = exigir(await api.POST('/cuentas/registro/confirmar', { body: { token, nombre: nombre.trim(), contrasena } }))
      try {
        // Una API anterior a este cambio no devuelve la sesión.
        if (!r.token) throw new Error('sin sesión')
        await adoptarAcceso(r)
      } catch {
        // La cuenta ya está creada y el enlace gastado: queda entrar como siempre.
        navegar('/entrar', { replace: true, state: { mensaje: t.confirmar.creada } })
        return
      }
      anunciarBienvenida(r.correo)
      await seguir(r.disenoId ? `/disenos/${r.disenoId}` : '/disenos', r.correo)
    } catch (err) {
      setError(mensajeDeError(err))
      setConfirmacionRechazada(err instanceof ErrorDeApi && err.estado === 400)
      setEnviando(false)
    }
  }

  const volver = <Link to="/registro">{t.confirmar.volver}</Link>

  if (fallo) return fallo

  if (token === null) {
    return (
      <main className="cuenta">
        <div className="cuenta__tarjeta">
          <h1>{t.confirmar.titulo}</h1>
          <p className="cuenta__error" role="alert">{t.confirmar.sinToken}</p>
          <p className="cuenta__enlaces">{volver}</p>
        </div>
      </main>
    )
  }

  return (
    <main className="cuenta">
      <form className="cuenta__tarjeta" method="post" noValidate onSubmit={enviar}>
        <h1>{t.confirmar.titulo}</h1>
        <label className="cuenta__campo">
          {t.confirmar.nombre}
          <input type="text" autoComplete="name" required value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label className="cuenta__campo">
          {t.contrasena}
          <input type="password" autoComplete="new-password" required value={contrasena} onChange={(e) => setContrasena(e.target.value)} />
        </label>
        <label className="cuenta__campo">
          {t.confirmar.repetir}
          <input type="password" autoComplete="new-password" required value={repetida} onChange={(e) => setRepetida(e.target.value)} />
        </label>
        <p className="cuenta__ayuda">{t.confirmar.ayuda}</p>
        {error && <p className="cuenta__error" role="alert">{error}</p>}
        {/* «Entrar», por si la cuenta se creó y lo que se perdió fue la respuesta: el enlace ya no vale. */}
        {confirmacionRechazada && <p className="cuenta__enlaces">{volver}<Link to="/entrar">{t.confirmar.yaCreada}</Link></p>}
        <button type="submit" className="primario" disabled={enviando}>{enviando ? t.enviando : t.confirmar.boton}</button>
      </form>
      {pregunta}
      <Confirmar
        abierto={avisoDeCambios}
        mensaje={t.confirmar.cambiosSinSubir}
        textoAceptar={t.confirmar.seguir}
        alAceptar={() => void crear()}
        alCancelar={() => setAvisoDeCambios(false)}
      />
    </main>
  )
}
