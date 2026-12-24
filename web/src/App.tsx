import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import NavegacionDeSesion from './cuenta/NavegacionDeSesion'
import EditorDeDiseno from './disenos/paginas/EditorDeDiseno'
import VistaCompartida from './disenos/paginas/VistaCompartida'
import AnfitrionDeVistasPrevias from './disenos/vistaPrevia/AnfitrionDeVistasPrevias'
import Editor from './editor/Editor'
import Inicio from './paginas/Inicio'
import Metadatos from './Metadatos'
import { enSegundoPlano } from './enSegundoPlano'
import { paginaAparte } from './paginaAparte'

// El arranque lleva el inicio, el editor y la vista compartida, que es la primera página de quien recibe un enlace.
// Lo demás, con su CSS, se carga aparte (pruebas-build/presupuesto.test.ts).
const deCuenta = (nombre: keyof typeof import('./cuenta/paginas/cuenta')) =>
  paginaAparte(() => import('./cuenta/paginas/cuenta').then((modulo) => ({ default: modulo[nombre] })))
const entrar = deCuenta('Entrar')
const registro = deCuenta('Registro')
const confirmarRegistro = deCuenta('ConfirmarRegistro')
const olvidoContrasena = deCuenta('OlvidoContrasena')
const restablecerContrasena = deCuenta('RestablecerContrasena')
const miCuenta = deCuenta('MiCuenta')
const privacidad = deCuenta('Privacidad')
const misDisenos = paginaAparte(() => import('./disenos/paginas/MisDisenos'))
const precargables = [entrar, registro, confirmarRegistro, olvidoContrasena, restablecerContrasena, miCuenta, privacidad, misDisenos]
// Estas dos no se precargan: una es solo de quien administra y la otra, de lectura.
const administracion = paginaAparte(() => import('./administracion/Administracion'))
const comoFunciona = paginaAparte(() => import('./paginas/ComoFunciona'))

export default function App() {
  useEffect(() => enSegundoPlano(() => precargables.forEach((p) => void p.precargar())), [])
  return (
    <BrowserRouter>
      <NavegacionDeSesion />
      {/* Fuera de las rutas: termina las vistas previas que quedaron pendientes al salir de un editor. */}
      <AnfitrionDeVistasPrevias />
      <Routes>
        <Route path="/" element={<><Metadatos pagina="inicio" /><Inicio /></>} />
        <Route path="/disenar" element={<><Metadatos pagina="disenar" /><Editor /></>} />
        <Route path="/disenos" element={<misDisenos.Pagina />} />
        <Route path="/disenos/:id" element={<EditorDeDiseno />} />
        <Route path="/compartido/:enlace" element={<VistaCompartida />} />
        <Route path="/entrar" element={<><Metadatos pagina="entrar" /><entrar.Pagina /></>} />
        <Route path="/registro" element={<><Metadatos pagina="registro" /><registro.Pagina /></>} />
        <Route path="/registro/confirmar" element={<><Metadatos pagina="confirmar" /><confirmarRegistro.Pagina /></>} />
        <Route path="/contrasena/olvido" element={<><Metadatos pagina="olvido" /><olvidoContrasena.Pagina /></>} />
        <Route path="/contrasena/restablecer" element={<><Metadatos pagina="restablecer" /><restablecerContrasena.Pagina /></>} />
        <Route path="/cuenta" element={<><Metadatos pagina="cuenta" /><miCuenta.Pagina /></>} />
        <Route path="/como-funciona" element={<><Metadatos pagina="comoFunciona" /><comoFunciona.Pagina /></>} />
        <Route path="/privacidad" element={<><Metadatos pagina="privacidad" /><privacidad.Pagina /></>} />
        <Route path="/administracion" element={<administracion.Pagina />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </BrowserRouter>
  )
}
