// Paso de srv para la app decorazon-mcp (mcp/srv.json). srv copia a $SRV_PAQUETE/api los ficheros versionados de mcp/
// (fuentes, tests, el package.json de desarrollo); este paso compila el servidor a partir del commit actual, en una
// copia temporal (no toca mcp/node_modules ni mcp/dist de la copia de trabajo), y deja en su lugar solo lo que se
// publica: servidor.mjs, el fichero único con todo dentro, y un package.json sin dependencias con su package-lock.json
// (en el servidor, srv hace npm ci --omit=dev y arranca node servidor.mjs). Antes de sustituir nada comprueba que ese
// npm ci funciona y que el servidor arranca y responde en /salud.
import { execSync, spawn } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const paquete = process.env.SRV_PAQUETE
if (!paquete) {
  console.error('Falta SRV_PAQUETE: este script lo ejecuta srv al montar el paquete.')
  process.exit(1)
}

// Lo que el build necesita del repositorio: el servidor y, de web/, el núcleo del editor y sus textos, que importa.
// Los tipos de la API (web/src/api/esquema.d.ts) no hacen falta: rolldown quita los `import type` sin leerlos.
const RUTAS = ['mcp', 'web/src/nucleo', 'web/src/textos.ts']
const PUBLICADOS = ['package-lock.json', 'package.json', 'servidor.mjs']
const ESPERA_DEL_ARRANQUE_MS = 15_000

// Sin barra al final: entre comillas, en cmd, `"C:\…\"` se come la comilla de cierre.
const repo = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..')

function puertoLibre() {
  return new Promise((resolver, rechazar) => {
    const servidor = createServer()
    servidor.once('error', rechazar)
    servidor.listen(0, '127.0.0.1', () => {
      const { port } = servidor.address()
      servidor.close(() => resolver(port))
    })
  })
}

/** Arranca `servidor.mjs` como lo hará el servidor (PORT, HOST y NODE_ENV) y espera un 200 en /salud. Lo para siempre. */
async function comprobarArranque(carpeta) {
  const puerto = await puertoLibre()
  const hijo = spawn(process.execPath, ['servidor.mjs'], {
    cwd: carpeta,
    stdio: ['ignore', 'inherit', 'inherit'],
    // Una API local que no existe: /salud no la llama, y así esta prueba nunca habla con la de verdad.
    env: { ...process.env, PORT: String(puerto), HOST: '127.0.0.1', NODE_ENV: 'production', DECORAZON_API_URL: 'http://127.0.0.1:9' },
  })
  let codigo
  const terminado = new Promise((resolver) => hijo.once('exit', (c) => { codigo = c; resolver() }))
  try {
    const limite = Date.now() + ESPERA_DEL_ARRANQUE_MS
    while (Date.now() < limite) {
      if (codigo !== undefined) throw new Error(`servidor.mjs se ha parado al arrancar (código ${codigo}).`)
      try {
        const r = await fetch(`http://127.0.0.1:${puerto}/salud`, { signal: AbortSignal.timeout(1000) })
        if (r.status === 200) {
          console.log(`servidor.mjs arranca con Node ${process.version} y /salud responde 200.`)
          return
        }
      } catch {
        // Aún no escucha.
      }
      await new Promise((resolver) => setTimeout(resolver, 200))
    }
    throw new Error(`servidor.mjs no responde 200 en /salud tras ${ESPERA_DEL_ARRANQUE_MS / 1000} s.`)
  } finally {
    // Hasta que no termina, Windows no deja borrar la carpeta temporal, que es su carpeta de trabajo.
    if (codigo === undefined) hijo.kill()
    await terminado
  }
}

const temporal = mkdtempSync(join(tmpdir(), 'decorazon-mcp-'))
try {
  // tar se ejecuta dentro de la carpeta temporal y sin rutas: con `tar -C C:\...`, el tar de
  // GNU (el de Git para Windows, si va primero en el PATH) toma `C:` por un servidor remoto.
  execSync(`git -C "${repo}" archive --format=tar HEAD ${RUTAS.join(' ')} | tar -x`, { cwd: temporal, stdio: 'inherit', shell: true })
  const mcp = join(temporal, 'mcp')
  execSync('npm ci --no-audit --no-fund', { cwd: mcp, stdio: 'inherit' })
  execSync('npm run build', { cwd: mcp, stdio: 'inherit' })

  const compilado = join(mcp, 'dist', 'servidor.mjs')
  if (!existsSync(compilado)) throw new Error('El build no ha dejado mcp/dist/servidor.mjs.')

  // La carpeta que se publica, montada y comprobada aparte antes de tocar el paquete.
  const api = join(temporal, 'api')
  mkdirSync(api)
  copyFileSync(compilado, join(api, 'servidor.mjs'))
  const { name, version } = JSON.parse(readFileSync(join(mcp, 'package.json'), 'utf8'))
  writeFileSync(join(api, 'package.json'), `${JSON.stringify({ name, version, private: true, type: 'module' }, null, 2)}\n`)
  execSync('npm install --package-lock-only --no-audit --no-fund', { cwd: api, stdio: 'inherit' })
  // Lo mismo que hará srv en el servidor: falla si el package-lock.json no es el de ese package.json.
  execSync('npm ci --omit=dev --no-audit --no-fund', { cwd: api, stdio: 'inherit' })
  await comprobarArranque(api)
  rmSync(join(api, 'node_modules'), { recursive: true, force: true })

  const ficheros = readdirSync(api).sort()
  if (ficheros.join() !== PUBLICADOS.join()) throw new Error(`La carpeta que se publica lleva ${ficheros.join(', ')}; se esperaba ${PUBLICADOS.join(', ')}.`)

  const destino = join(paquete, 'api')
  rmSync(destino, { recursive: true, force: true })
  cpSync(api, destino, { recursive: true })
  console.log(`Servidor MCP compilado en ${destino}: ${ficheros.join(', ')}`)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  rmSync(temporal, { recursive: true, force: true })
}
