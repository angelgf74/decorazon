import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { api, ErrorDeApi, exigir } from '../../api/cliente'
import type { components } from '../../api/esquema'
import Confirmar from '../../editor/comunes/Confirmar'
import { textos } from '../../textos'
import { mensajeDeError } from '../errores'

const t = textos.cuenta.tokens
const c = t.conectar

type Token = components['schemas']['RespuestaDeToken']

/** La dirección del servidor MCP, sin barra al final; null sin `VITE_MCP_URL` (entonces no se enseña cómo conectar). */
function direccionDelMcp(): string | null {
  const url = (import.meta.env.VITE_MCP_URL as string | undefined)?.trim().replace(/\/+$/, '')
  return url ? url : null
}

const VIGENCIAS = [
  { valor: '30', dias: 30, texto: t.dias30 },
  { valor: '90', dias: 90, texto: t.dias90 },
  { valor: '365', dias: 365, texto: t.dias365 },
  { valor: 'sin', dias: null, texto: t.sinCaducidad },
] as const

const fecha = (iso: string) => new Intl.DateTimeFormat('es-ES').format(new Date(iso))

/** Como la API: vale hasta el instante anterior a caducar. La limpieza conserva los caducados unos días. */
const yaCaduco = (iso: string) => Date.now() >= Date.parse(iso)

/** Los tokens con los que un programa llama a la API en nombre del usuario: generar, ver el valor una vez, listar y revocar. */
export function TokensDeAcceso() {
  const idTitulo = useId()
  const titulo = useRef<HTMLHeadingElement>(null)
  const campo = useRef<HTMLInputElement>(null)
  const comando = useRef<HTMLElement>(null)
  // Un guard síncrono por operación: dos envíos antes del re-render no crean dos tokens, y generar
  // y revocar no se bloquean entre sí.
  const generandoAhora = useRef(false)
  const revocandoAhora = useRef(false)
  const montado = useRef(false)
  // Solo vale la respuesta de la última carga: un reintento no lo pisa una respuesta anterior.
  const ultimaCarga = useRef(0)
  // Cuando desaparece el botón que tenía el foco (la fila revocada, «Reintentar»), el foco va al título.
  const enfocarTitulo = useRef(false)
  // null mientras no se ha cargado la lista (o si falló): no es lo mismo que no tener tokens.
  const [tokens, setTokens] = useState<Token[] | null>(null)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [errorRevocar, setErrorRevocar] = useState<string | null>(null)
  const [nombre, setNombre] = useState('')
  const [vigencia, setVigencia] = useState('90')
  const [contrasena, setContrasena] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [generando, setGenerando] = useState(false)
  // El valor recién creado: solo en memoria, nunca en el almacenamiento ni en la consola.
  const [creado, setCreado] = useState<string | null>(null)
  // Lo último que se copió, para decirlo en la región de estado.
  const [copiado, setCopiado] = useState<'token' | 'comando' | null>(null)
  const [aRevocar, setARevocar] = useState<Token | null>(null)
  const [revocando, setRevocando] = useState(false)

  const cargar = useCallback(async (enfocarAlCargar = false) => {
    const esta = ++ultimaCarga.current
    try {
      const lista = exigir(await api.GET('/cuentas/tokens'))
      if (!montado.current || esta !== ultimaCarga.current) return
      if (enfocarAlCargar) enfocarTitulo.current = true
      setTokens(lista)
      setErrorCarga(null)
    } catch (e) {
      if (montado.current && esta === ultimaCarga.current) setErrorCarga(mensajeDeError(e))
    }
  }, [])

  useEffect(() => {
    montado.current = true
    // La lista viene del servidor: se pide al montar (el estado cambia después de la respuesta).
    // oxlint-disable-next-line react/set-state-in-effect
    void cargar()
    return () => { montado.current = false }
  }, [cargar])

  // Después de pintar: con el diálogo ya cerrado (mientras está abierto, el título es inerte y no admite el foco).
  useEffect(() => {
    if (enfocarTitulo.current && aRevocar === null) {
      enfocarTitulo.current = false
      titulo.current?.focus()
    }
  })

  const generar = async (e: FormEvent) => {
    e.preventDefault()
    if (generandoAhora.current) return
    if (nombre.trim() === '') {
      setError(t.sinNombre)
      return
    }
    if (contrasena === '') {
      setError(t.sinContrasena)
      return
    }
    generandoAhora.current = true
    setGenerando(true)
    setError(null)
    try {
      const dias = VIGENCIAS.find((v) => v.valor === vigencia)!.dias
      const nuevo = exigir(await api.POST('/cuentas/tokens', { body: { nombre, diasDeVigencia: dias, contrasena } }))
      if (tokens === null) {
        // Sin la lista no se fabrica una de uno: se pide entera, ya con el nuevo.
        void cargar()
      } else {
        const fila: Token = { id: nuevo.id, nombre: nuevo.nombre, fechaDeCreacion: new Date().toISOString(), fechaDeCaducidad: nuevo.fechaDeCaducidad, fechaDeUltimoUso: null }
        setTokens((actuales) => actuales && [fila, ...actuales])
      }
      setCreado(nuevo.token)
      setCopiado(null)
      setNombre('')
      setContrasena('')
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      generandoAhora.current = false
      setGenerando(false)
    }
  }

  const copiar = async () => {
    if (creado === null) return
    try {
      await navigator.clipboard.writeText(creado)
      setCopiado('token')
    } catch {
      // Sin portapapeles (o sin permiso): queda seleccionado para copiarlo a mano.
      campo.current?.select()
    }
  }

  const copiarComando = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado('comando')
    } catch {
      // Como con el token: seleccionado, para copiarlo a mano.
      if (comando.current) window.getSelection()?.selectAllChildren(comando.current)
    }
  }

  const revocar = async () => {
    if (aRevocar === null || revocandoAhora.current) return
    const id = aRevocar.id
    revocandoAhora.current = true
    setRevocando(true)
    setErrorRevocar(null)
    try {
      try {
        exigir(await api.DELETE('/cuentas/tokens/{id}', { params: { path: { id } } }))
      } catch (err) {
        // 404: ya no existe (revocado en otra pestaña, o la cuenta cambió de contraseña). Es lo que se quería.
        if (!(err instanceof ErrorDeApi && err.estado === 404)) throw err
      }
      enfocarTitulo.current = true
      setTokens((actuales) => actuales && actuales.filter((x) => x.id !== id))
    } catch (err) {
      setErrorRevocar(mensajeDeError(err))
    } finally {
      revocandoAhora.current = false
      setRevocando(false)
      setARevocar(null)
    }
  }

  const direccion = direccionDelMcp()

  return (
    <section className="cuenta__seccion tokens" aria-labelledby={idTitulo}>
      <h2 id={idTitulo} ref={titulo} tabIndex={-1}>{t.titulo}</h2>
      <p className="cuenta__ayuda">{t.explicacion}</p>
      {errorCarga && (
        <>
          <p className="cuenta__error" role="alert">{errorCarga}</p>
          <div className="tokens__acciones">
            <button type="button" onClick={() => void cargar(true)}>{t.reintentar}</button>
          </div>
        </>
      )}
      {errorRevocar && <p className="cuenta__error" role="alert">{errorRevocar}</p>}
      {tokens !== null && tokens.length === 0 && <p className="cuenta__ayuda">{t.sinTokens}</p>}
      {tokens !== null && tokens.length > 0 && (
        <ul className="tokens__lista" aria-label={t.lista}>
          {tokens.map((token) => (
            <li key={token.id} className="tokens__fila">
              <div className="tokens__datos">
                <strong className="tokens__nombre">{token.nombre}</strong>
                <span>{t.creado(fecha(token.fechaDeCreacion))}</span>
                <span>{token.fechaDeCaducidad
                  ? (yaCaduco(token.fechaDeCaducidad) ? t.caduco : t.caduca)(fecha(token.fechaDeCaducidad))
                  : t.noCaduca}</span>
                <span>{token.fechaDeUltimoUso ? t.ultimoUso(fecha(token.fechaDeUltimoUso)) : t.sinUsar}</span>
              </div>
              <button type="button" aria-label={t.revocarNombre(token.nombre)} onClick={() => setARevocar(token)}>{t.revocar}</button>
            </li>
          ))}
        </ul>
      )}
      {/* Siempre en la página (vacía, fuera del flujo por CSS pero en el árbol): una región viva que aparece de golpe no siempre se anuncia. */}
      <div role="status" className="tokens__estado">
        {creado !== null && <p className="cuenta__aviso">{t.valorAviso}</p>}
        {copiado && <p>{copiado === 'token' ? t.copiado : c.copiado}</p>}
      </div>
      {creado !== null && (
        <div className="tokens__valor">
          <label className="cuenta__campo">
            {t.valor}
            <input ref={campo} readOnly value={creado} spellCheck={false} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="tokens__acciones">
            <button type="button" className="primario" onClick={() => void copiar()}>{t.copiar}</button>
            <button type="button" onClick={() => { setCreado(null); setCopiado(null) }}>{t.cerrarValor}</button>
          </div>
        </div>
      )}
      <form className="tokens__bloque" method="post" noValidate onSubmit={(e) => void generar(e)}>
        <h3>{t.generarTitulo}</h3>
        <label className="cuenta__campo">
          {t.nombre}
          <input type="text" name="nombre-del-token" autoComplete="off" maxLength={60} value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label className="cuenta__campo">
          {t.caducidad}
          <select value={vigencia} onChange={(e) => setVigencia(e.target.value)}>
            {VIGENCIAS.map((v) => <option key={v.valor} value={v.valor}>{v.texto}</option>)}
          </select>
        </label>
        <label className="cuenta__campo">
          {t.contrasena}
          <input type="password" autoComplete="current-password" value={contrasena} onChange={(e) => setContrasena(e.target.value)} />
        </label>
        {error && <p className="cuenta__error" role="alert">{error}</p>}
        <button type="submit" className="primario" disabled={generando} aria-busy={generando}>{generando ? textos.cuenta.enviando : t.generar}</button>
      </form>
      {direccion !== null && (
        <div className="tokens__bloque">
          <h3>{c.titulo}</h3>
          <p className="cuenta__ayuda">{c.explicacion}</p>
          <div className="tokens__valor">
            <p>{c.claudeCode}</p>
            {/* Entero a la vista (con el hueco, también <token>): en un campo de una línea quedaría cortado. */}
            <p style={{ overflowWrap: 'anywhere' }}><code ref={comando}>{c.comando(direccion, creado ?? c.hueco)}</code></p>
            {creado !== null ? (
              <div className="tokens__acciones">
                <button type="button" onClick={() => void copiarComando(c.comando(direccion, creado))}>{c.copiar}</button>
              </div>
            ) : (
              // Copiado con el hueco, daría de alta un servidor que no autentica: no se ofrece copiarlo.
              <p className="cuenta__ayuda">{c.sustituirHueco}</p>
            )}
          </div>
          <p>{c.claudeDesktop}</p>
          {/* Estilo en línea: el CSS de arranque está en su tope. */}
          <ol style={{ margin: 0, paddingLeft: '1.25rem', overflowWrap: 'anywhere' }}>
            {c.pasosDesktop(direccion).map((paso) => <li key={paso}>{paso}</li>)}
          </ol>
          <p className="cuenta__ayuda">{c.noConecta}</p>
          <p className="cuenta__ayuda">{c.conectorDeEquipo}</p>
          <p className="cuenta__ayuda">{c.avisoToken}</p>
          <p className="cuenta__ayuda">{c.avisoContrasena}</p>
        </div>
      )}
      <Confirmar
        abierto={aRevocar !== null}
        mensaje={aRevocar ? t.confirmarRevocar(aRevocar.nombre) : ''}
        textoAceptar={t.revocar}
        alAceptar={() => void revocar()}
        alCancelar={() => setARevocar(null)}
        ocupado={revocando}
      />
    </section>
  )
}
