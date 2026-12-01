import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { api, exigir } from '../../api/cliente'
import type { components } from '../../api/esquema'
import Confirmar from '../../editor/comunes/Confirmar'
import { textos } from '../../textos'
import { mensajeDeError } from '../errores'

const t = textos.cuenta.tokens

type Token = components['schemas']['RespuestaDeToken']

const VIGENCIAS = [
  { valor: '30', dias: 30, texto: t.dias30 },
  { valor: '90', dias: 90, texto: t.dias90 },
  { valor: '365', dias: 365, texto: t.dias365 },
  { valor: 'sin', dias: null, texto: t.sinCaducidad },
] as const

const fecha = (iso: string) => new Intl.DateTimeFormat('es-ES').format(new Date(iso))

/** Los tokens con los que un programa llama a la API en nombre del usuario: generar, ver el valor una vez, listar y revocar. */
export function TokensDeAcceso() {
  const idCampo = useId()
  const campo = useRef<HTMLInputElement>(null)
  // Guard síncrono: dos envíos antes del re-render no crean dos tokens.
  const enCurso = useRef(false)
  const [tokens, setTokens] = useState<Token[] | null>(null)
  const [errorLista, setErrorLista] = useState<string | null>(null)
  const [nombre, setNombre] = useState('')
  const [vigencia, setVigencia] = useState('90')
  const [contrasena, setContrasena] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [generando, setGenerando] = useState(false)
  // El valor recién creado: solo en memoria, nunca en el almacenamiento ni en la consola.
  const [creado, setCreado] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [aRevocar, setARevocar] = useState<Token | null>(null)
  const [revocando, setRevocando] = useState(false)

  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const lista = exigir(await api.GET('/cuentas/tokens'))
        if (vivo) setTokens(lista)
      } catch (e) {
        if (vivo) {
          setTokens([])
          setErrorLista(mensajeDeError(e))
        }
      }
    })()
    return () => { vivo = false }
  }, [])

  const generar = async (e: FormEvent) => {
    e.preventDefault()
    if (enCurso.current) return
    if (nombre.trim() === '') {
      setError(t.sinNombre)
      return
    }
    if (contrasena === '') {
      setError(t.sinContrasena)
      return
    }
    enCurso.current = true
    setGenerando(true)
    setError(null)
    try {
      const dias = VIGENCIAS.find((v) => v.valor === vigencia)!.dias
      const nuevo = exigir(await api.POST('/cuentas/tokens', { body: { nombre, diasDeVigencia: dias, contrasena } }))
      setTokens((actuales) => [
        { id: nuevo.id, nombre: nuevo.nombre, fechaDeCreacion: new Date().toISOString(), fechaDeCaducidad: nuevo.fechaDeCaducidad, fechaDeUltimoUso: null },
        ...(actuales ?? []),
      ])
      setCreado(nuevo.token)
      setCopiado(false)
      setNombre('')
      setContrasena('')
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      enCurso.current = false
      setGenerando(false)
    }
  }

  const copiar = async () => {
    if (creado === null) return
    try {
      await navigator.clipboard.writeText(creado)
      setCopiado(true)
    } catch {
      // Sin portapapeles (o sin permiso): queda seleccionado para copiarlo a mano.
      campo.current?.select()
    }
  }

  const revocar = async () => {
    if (aRevocar === null || enCurso.current) return
    enCurso.current = true
    setRevocando(true)
    setErrorLista(null)
    try {
      exigir(await api.DELETE('/cuentas/tokens/{id}', { params: { path: { id: aRevocar.id } } }))
      const id = aRevocar.id
      setTokens((actuales) => (actuales ?? []).filter((x) => x.id !== id))
    } catch (err) {
      setErrorLista(mensajeDeError(err))
    } finally {
      enCurso.current = false
      setRevocando(false)
      setARevocar(null)
    }
  }

  return (
    <section className="cuenta__seccion tokens" aria-labelledby={`${idCampo}-titulo`}>
      <h2 id={`${idCampo}-titulo`}>{t.titulo}</h2>
      <p className="cuenta__ayuda">{t.explicacion}</p>
      {errorLista && <p className="cuenta__error" role="alert">{errorLista}</p>}
      {tokens !== null && tokens.length === 0 && !errorLista && <p className="cuenta__ayuda">{t.sinTokens}</p>}
      {tokens !== null && tokens.length > 0 && (
        <ul className="tokens__lista" aria-label={t.lista}>
          {tokens.map((token) => (
            <li key={token.id} className="tokens__fila">
              <div className="tokens__datos">
                <strong className="tokens__nombre">{token.nombre}</strong>
                <span>{t.creado(fecha(token.fechaDeCreacion))}</span>
                <span>{token.fechaDeCaducidad ? t.caduca(fecha(token.fechaDeCaducidad)) : t.noCaduca}</span>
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
        {copiado && <p>{t.copiado}</p>}
      </div>
      {creado !== null && (
        <div className="tokens__valor">
          <label className="cuenta__campo">
            {t.valor}
            <input ref={campo} readOnly value={creado} spellCheck={false} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="tokens__acciones">
            <button type="button" className="primario" onClick={() => void copiar()}>{t.copiar}</button>
            <button type="button" onClick={() => { setCreado(null); setCopiado(false) }}>{t.cerrarValor}</button>
          </div>
        </div>
      )}
      <form className="tokens__formulario" method="post" noValidate onSubmit={(e) => void generar(e)}>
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

export default TokensDeAcceso
