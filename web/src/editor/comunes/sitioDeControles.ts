import { createContext } from 'react'

/** El hueco de la barra del editor para los controles de la vista abierta: `null` hasta que se monta; sin barra, `undefined`. */
export const SitioDeControles = createContext<HTMLElement | null | undefined>(undefined)
