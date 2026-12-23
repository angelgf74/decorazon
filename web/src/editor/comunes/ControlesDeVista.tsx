import { use, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SitioDeControles } from './sitioDeControles'

/** Los controles los pinta cada vista, que guarda su estado, pero salen en la barra del editor, que no se desmonta con ella. */
export default function ControlesDeVista({ children }: { children: ReactNode }) {
  const sitio = use(SitioDeControles)
  if (sitio === undefined) return children
  return sitio && createPortal(children, sitio)
}
