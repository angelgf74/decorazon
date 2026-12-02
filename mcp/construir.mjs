// Deja el servidor en un solo fichero, dist/servidor.mjs, con todo dentro: el SDK, sus dependencias y lo que se
// importe de web/ (el núcleo del editor y los tipos de la API). Así la publicación solo lleva ese fichero.
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const aqui = (ruta) => fileURLToPath(new URL(ruta, import.meta.url))

const paquete = await rolldown({ input: aqui('src/arranque.ts'), platform: 'node' })
try {
  await paquete.write({ file: aqui('dist/servidor.mjs'), format: 'esm' })
} finally {
  await paquete.close()
}
