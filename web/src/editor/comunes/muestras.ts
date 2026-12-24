import type { MaterialDeZona, ZonaColor } from '../../nucleo'
import { textos } from '../../textos'

export interface Muestra { color: string; nombre: string }

const paleta = (...pares: [nombre: string, color: string][]): Muestra[] => pares.map(([nombre, color]) => ({ color, nombre }))

export const MUESTRAS_PAREDES = paleta(
  ['Blanco roto', '#f4f1ea'], ['Crema', '#e9e1d3'], ['Arena', '#d9cbb0'], ['Verde agua', '#cfd8d3'], ['Rosa palo', '#e6d3cf'], ['Blanco', '#ffffff'],
)
export const MUESTRAS_SUELO = paleta(
  ['Roble', '#c8a77e'], ['Haya', '#a98462'], ['Nogal', '#8b6b4a'], ['Piedra', '#d9d4c7'], ['Cemento', '#9a9a96'], ['Marfil', '#e8e4dc'],
)

/** Lo que se propone para una zona según su material. Solo son sugerencias: con «Otro color» vale cualquiera. */
export const PALETAS: Record<MaterialDeZona, Muestra[]> = {
  tela: paleta(['Verde salvia', '#7d8a7a'], ['Arena', '#cdbfa9'], ['Gris', '#8d9196'], ['Teja', '#b9705a'], ['Azul', '#6c8296'], ['Grafito', '#3b3835']),
  madera: paleta(['Roble', '#c9a77c'], ['Haya', '#d8c3a0'], ['Nogal', '#8b6b4a'], ['Cerezo', '#8a4b32'], ['Wengué', '#3b2a20'], ['Blanqueada', '#efe8dc']),
  lacado: paleta(['Blanco', '#f2efe8'], ['Crema', '#e8dcc4'], ['Gris', '#9a9a96'], ['Verde salvia', '#7d8a7a'], ['Azul noche', '#3d4a5c'], ['Negro', '#2b2b2b']),
  metal: paleta(['Negro', '#2b2b2b'], ['Grafito', '#3a3a3a'], ['Acero', '#c0c2c4'], ['Latón', '#b08d57'], ['Cobre', '#b87333'], ['Blanco', '#f4f4f2']),
  ceramica: paleta(['Blanco', '#f4f4f2'], ['Arena', '#d9d4c7'], ['Piedra', '#cfc9bd'], ['Terracota', '#b9714f'], ['Gris', '#8a8f99'], ['Negro', '#2b2b2b']),
  vidrio: [],
}

/** El color de serie de la zona, siempre el primero para poder volver a él, y cinco más de la paleta del material. */
export const muestrasDeZona = (zona: ZonaColor, material: MaterialDeZona): Muestra[] =>
  [{ color: zona.defecto, nombre: textos.propiedades.deSerie }, ...PALETAS[material].filter((m) => m.color !== zona.defecto).slice(0, 5)]
