// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter, Route, Routes, useLocation, useParams } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { almacen, reiniciarAlmacen } from '../../editor/estado/almacen'
import { CLAVE_DISENO, CLAVE_REGISTRO_ENVIADO, guardarCopiaLocal, guardarDisenoLocal } from '../../editor/persistencia/local'
import { catalogoBase, documentoNuevo, elementoNuevo, serializarDocumento, type DocumentoDiseno } from '../../nucleo'
import { respuesta } from '../../pruebas/respuesta'
import { CLAVE_SESION, conectarSesionConApi, recogerBienvenida, reiniciarSesion, sesion } from '../sesion'
import ConfirmarRegistro from './ConfirmarRegistro'

const fetchSimulado = vi.fn<(peticion: Request) => Promise<Response>>()
const CONTRASENA = 'una contraseña larga'
const MENSAJE_CREADA = 'entrar: Cuenta creada. Ya puedes iniciar sesión. Si diseñaste algo antes de registrarte, lo encontrarás en Mis diseños.'

function PaginaEntrar() {
  const l = useLocation()
  return <p>entrar: {(l.state as { mensaje?: string } | null)?.mensaje}</p>
}

function PaginaDiseno() {
  return <p>diseño {useParams().id}</p>
}

function montar() {
  render(
    <BrowserRouter>
      <Routes>
        <Route path="/registro/confirmar" element={<ConfirmarRegistro />} />
        <Route path="/entrar" element={<PaginaEntrar />} />
        <Route path="/disenos" element={<p>mis diseños</p>} />
        <Route path="/disenos/:id" element={<PaginaDiseno />} />
      </Routes>
    </BrowserRouter>,
  )
}

async function escribir(nombre: string, contrasena: string, repetida: string) {
  if (nombre) await userEvent.type(screen.getByLabelText('Nombre'), nombre)
  await userEvent.type(screen.getByLabelText('Contraseña'), contrasena)
  await userEvent.type(screen.getByLabelText('Repite la contraseña'), repetida)
  await userEvent.click(screen.getByRole('button', { name: 'Crear la cuenta' }))
}

beforeEach(() => {
  fetchSimulado.mockReset()
  vi.stubGlobal('fetch', fetchSimulado)
  localStorage.clear()
  reiniciarSesion()
  reiniciarAlmacen()
  conectarSesionConApi()
  window.history.replaceState(null, '', '/registro/confirmar?token=secreto123')
})
afterEach(() => vi.unstubAllGlobals())

describe('ConfirmarRegistro', () => {
  it('el token desaparece de la URL tras montar', () => {
    montar()
    expect(window.location.search).toBe('')
    expect(window.location.href).not.toContain('secreto123')
  })

  it('un nombre vacío no envía', async () => {
    montar()
    await escribir('   ', CONTRASENA, CONTRASENA)
    expect(screen.getByText('El nombre debe tener entre 1 y 100 caracteres')).toBeInTheDocument()
    expect(fetchSimulado).not.toHaveBeenCalled()
  })

  it('contraseñas distintas no envían', async () => {
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA + 'x')
    expect(screen.getByText('Las contraseñas no coinciden')).toBeInTheDocument()
    expect(fetchSimulado).not.toHaveBeenCalled()
  })

  it('una contraseña corta no envía', async () => {
    montar()
    await escribir('Ana', 'corta', 'corta')
    expect(screen.getByText('La contraseña debe tener entre 12 y 128 caracteres')).toBeInTheDocument()
    expect(fetchSimulado).not.toHaveBeenCalled()
  })

  it('un 400 muestra el mensaje y "Volver a registrarte"', async () => {
    fetchSimulado.mockResolvedValueOnce(respuesta(400, { mensaje: 'El enlace ha caducado o ya se ha usado' }))
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    expect(await screen.findByText('El enlace ha caducado o ya se ha usado')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a registrarte' })).toHaveAttribute('href', '/registro')
    // Si lo que se perdió fue la respuesta, la cuenta existe y el enlace ya no vale.
    expect(screen.getByRole('link', { name: 'Ya la creé: entrar' })).toHaveAttribute('href', '/entrar')
    expect(sesion.getState().token).toBeNull()
  })

  it('una respuesta sin sesión (la API de antes) envía token, nombre y contraseña en el cuerpo y va a /entrar', async () => {
    fetchSimulado.mockResolvedValueOnce(respuesta(200, { mensaje: 'ok' }))
    montar()
    await escribir('  Ana  ', CONTRASENA, CONTRASENA)
    // sin ninguna clave local, como al abrir el enlace en otro dispositivo
    expect(await screen.findByText(MENSAJE_CREADA)).toBeInTheDocument()
    const p = fetchSimulado.mock.calls[0][0]
    expect(p.url).not.toContain('secreto123')
    expect(await p.json()).toEqual({ token: 'secreto123', nombre: 'Ana', contrasena: CONTRASENA })
  })
})

describe('ConfirmarRegistro: entrar al confirmar', () => {
  const MANANA = new Date(Date.now() + 86_400_000).toISOString()
  const base = documentoNuevo('salon', 400, 330, 250)
  const conArmario: DocumentoDiseno = { ...base, elementos: [elementoNuevo(catalogoBase.get('armario')!, { x: 50, y: 50 }, 'e1')] }
  // Con el correo: el enlace pudo pedirlo otra persona, y hay que saberlo antes de guardar nada.
  const PREGUNTA = 'Has entrado como ana@x.es. ¿Guardar en esa cuenta el diseño de este navegador?'

  const confirmado = (disenoId: string | null) =>
    respuesta(200, { mensaje: 'Cuenta creada.', token: 'jwt', caducidad: MANANA, correo: 'ana@x.es', disenoId })
  const yo = () => respuesta(200, { nombre: 'Ana', correo: 'ana@x.es', esAdministrador: false })
  const resumen = { id: 'd1', nombre: 'Mi primer diseño', tipoEstancia: 'salon', fechaDeCreacion: '2026-01-01T00:00:00Z', fechaDeModificacion: '2026-01-01T00:00:00Z', version: 1 }

  function responder(...rs: (Response | Error)[]) {
    for (const r of rs) {
      if (r instanceof Error) fetchSimulado.mockRejectedValueOnce(r)
      else fetchSimulado.mockResolvedValueOnce(r)
    }
  }
  function conAnonimo(doc: DocumentoDiseno) {
    guardarDisenoLocal(localStorage, doc)
    almacen.getState().cargar(doc)
  }

  it('en otro dispositivo, sin nada guardado, abre el diseño que viajó, con la sesión puesta', async () => {
    responder(confirmado('d1'), yo())
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    expect(await screen.findByText('diseño d1')).toBeInTheDocument()
    expect(sesion.getState().haySesion()).toBe(true)
    expect(JSON.parse(localStorage.getItem(CLAVE_SESION)!)).toMatchObject({ token: 'jwt', correo: 'ana@x.es' })
    expect(fetchSimulado.mock.calls[1]![0].headers.get('Authorization')).toBe('Bearer jwt')
    expect(window.location.href).not.toMatch(/secreto123|jwt/)
    // La página que se abre lo anuncia, una vez.
    expect(recogerBienvenida()).toBe('ana@x.es')
    expect(recogerBienvenida()).toBeNull()
  })

  it('en el mismo navegador, el diseño que viajó no se pregunta: se descarta el anónimo y se abre el de la cuenta', async () => {
    conAnonimo(conArmario)
    localStorage.setItem(CLAVE_REGISTRO_ENVIADO, serializarDocumento(conArmario))
    responder(confirmado('d1'), yo(), respuesta(200, [resumen]), respuesta(200, { ...resumen, contenido: conArmario }))
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    expect(await screen.findByText('diseño d1')).toBeInTheDocument()
    expect(localStorage.getItem(CLAVE_DISENO)).toBeNull()
    expect(localStorage.getItem(CLAVE_REGISTRO_ENVIADO)).toBeNull()
  })

  it('si el del navegador cambió después de pedir el alta, pregunta; con «No» abre el que viajó', async () => {
    conAnonimo(conArmario)
    localStorage.setItem(CLAVE_REGISTRO_ENVIADO, serializarDocumento(base))
    responder(confirmado('d1'), yo())
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    expect(await screen.findByText(PREGUNTA)).toBeInTheDocument()
    expect(localStorage.getItem(CLAVE_DISENO)).not.toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'No, descartarlo' }))
    expect(await screen.findByText('diseño d1')).toBeInTheDocument()
    expect(localStorage.getItem(CLAVE_DISENO)).toBeNull()
  })

  it('con «Sí» lo guarda y lo abre; si falla, dice con qué cuenta se ha entrado y no lo pierde', async () => {
    conAnonimo(conArmario)
    responder(confirmado(null), yo())
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    await screen.findByText(PREGUNTA)
    responder(new TypeError('Failed to fetch'))
    await userEvent.click(screen.getByRole('button', { name: 'Sí, guardarlo' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Cuenta creada. Has entrado como ana@x.es.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Entrar' })).toBeNull()
    expect(localStorage.getItem(CLAVE_DISENO)).not.toBeNull()
  })

  it('editado en otra pestaña con esta ya abierta: no lo da por guardado, pregunta y sube el de ahora', async () => {
    conAnonimo(conArmario)
    localStorage.setItem(CLAVE_REGISTRO_ENVIADO, serializarDocumento(conArmario))
    const editado = { ...conArmario, elementos: [...conArmario.elementos, elementoNuevo(catalogoBase.get('cama')!, { x: 200, y: 200 }, 'e2')] }
    guardarDisenoLocal(localStorage, editado)
    responder(confirmado('d1'), yo())
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    await screen.findByText(PREGUNTA)
    responder(respuesta(201, { ...resumen, id: 'd2', contenido: editado }))
    await userEvent.click(screen.getByRole('button', { name: 'Sí, guardarlo' }))
    expect(await screen.findByText('diseño d2')).toBeInTheDocument()
    expect((await fetchSimulado.mock.calls[2]![0].json()).contenido.elementos).toHaveLength(2)
  })

  it('editado en otra pestaña con la pregunta a la vista: «No» no borra lo que no se ha visto', async () => {
    conAnonimo(conArmario)
    responder(confirmado('d1'), yo())
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    await screen.findByText(PREGUNTA)
    guardarDisenoLocal(localStorage, { ...conArmario, elementos: [...conArmario.elementos, elementoNuevo(catalogoBase.get('cama')!, { x: 200, y: 200 }, 'e2')] })
    await userEvent.click(screen.getByRole('button', { name: 'No, descartarlo' }))
    expect(await screen.findByText('diseño d1')).toBeInTheDocument()
    expect(localStorage.getItem(CLAVE_DISENO)).toContain('e2')
  })

  it('sin diseño que abrir, va a Mis diseños', async () => {
    responder(confirmado(null), yo())
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    expect(await screen.findByText('mis diseños')).toBeInTheDocument()
  })

  it('si la cuenta se crea pero no se puede cargar el usuario, no queda sesión a medias y va a /entrar', async () => {
    responder(confirmado('d1'), new TypeError('Failed to fetch'))
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    expect(await screen.findByText(MENSAJE_CREADA)).toBeInTheDocument()
    expect(sesion.getState().token).toBeNull()
    expect(localStorage.getItem(CLAVE_SESION)).toBeNull()
  })

  it('con cambios de otra cuenta sin subir, avisa antes de enviar; cancelar no gasta el enlace', async () => {
    guardarCopiaLocal(localStorage, 'de-otra', { version: 1, nombre: 'Salón', documento: conArmario, pendiente: true })
    montar()
    await escribir('Ana', CONTRASENA, CONTRASENA)
    expect(await screen.findByText(/hay cambios de otra cuenta/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(fetchSimulado).not.toHaveBeenCalled()

    responder(confirmado('d1'), yo())
    await userEvent.click(screen.getByRole('button', { name: 'Crear la cuenta' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Seguir' }))
    expect(await screen.findByText('diseño d1')).toBeInTheDocument()
  })
})
