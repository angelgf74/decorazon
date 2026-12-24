import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const dist = new URL('../dist/', import.meta.url)
const hay = (f: string) => existsSync(new URL(f, dist))
// kB de 1000, como las cifras del índice de mejoras.
const kB = (f: string) => statSync(new URL(f, dist)).size / 1000

// Medido el 7 nov 2026 (fase 8, plan 20): arranque 535 kB (index 425 + jsx-runtime 110 + runtime 1), CSS 42 kB,
// fragmento 3D 1015 kB. Tope: lo medido + 15 %. Si se pasa, no es «subir el tope»: es mirar qué entró en el arranque.
const PRESUPUESTO_ARRANQUE_KB = 620
const PRESUPUESTO_CSS_KB = 48
const PRESUPUESTO_3D_KB = 1170

/** Los .js y .css que index.html carga al arrancar: script, modulepreload y stylesheet. */
function arranque() {
  const html = readFileSync(new URL('index.html', dist), 'utf8')
  const js = [...html.matchAll(/<(?:script[^>]*src|link rel="modulepreload"[^>]*href)="\/([^"]+\.js)"/g)].map((m) => m[1]!)
  const css = [...html.matchAll(/<link rel="stylesheet"[^>]*href="\/([^"]+\.css)"/g)].map((m) => m[1]!)
  return { html, js, css }
}

// Solo tiene sentido tras `npm run build`: sin dist se salta (npm test corre antes del build, también en el CI).
// El paso del CI que lo lanza tras compilar pone EXIGIR_DIST=1: entonces, sin dist, falla en vez de saltarse.
describe.skipIf(!hay('index.html') && !process.env.EXIGIR_DIST)('presupuesto de arranque en dist', () => {
  it('index.html no carga ni precarga el fragmento 3D: three solo entra al pulsar 3D', () => {
    const { html, js } = arranque()
    expect(js.length).toBeGreaterThan(0)
    expect(html).not.toMatch(/Escena3D-/)
    expect(js.some((f) => /Escena3D-/.test(f))).toBe(false)
  })

  it('ningún fichero del arranque se llama como algo que filtre un bloqueador de anuncios: la web se quedaría en blanco', () => {
    const { js, css } = arranque()
    expect([...js, ...css].filter((f) => /anal[iy]t|track|metric|advert|\bads?\b/i.test(f))).toEqual([])
  })

  it('el diálogo de compartir va en su propio fragmento, no en el arranque', () => {
    const { js, css } = arranque()
    const texto = [...js, ...css].map((f) => readFileSync(new URL(f, dist), 'utf8')).join('')
    expect(texto).not.toContain('dialogo-compartir__')
    expect(readdirSync(new URL('assets/', dist)).some((f) => /^DialogoCompartir-.*\.js$/.test(f))).toBe(true)
  })

  it('el generador de miniaturas (miniaturas.html, solo para desarrollo) no llega a dist', () => {
    expect(hay('miniaturas.html')).toBe(false)
    const assets = readdirSync(new URL('assets/', dist)).filter((f) => f.endsWith('.js'))
    expect(assets.filter((f) => readFileSync(new URL(`assets/${f}`, dist), 'utf8').includes('window.miniaturas'))).toEqual([])
  })

  it('el service worker guarda las miniaturas del catálogo al verlas (sin conexión siguen saliendo) y no las precarga', () => {
    const sw = readFileSync(new URL('sw.js', dist), 'utf8')
    expect(sw).toMatch(/cacheName:\s*"miniaturas"/)
    expect(sw).toContain('CacheFirst')
    expect(sw).not.toMatch(/url:\s*"miniaturas\//)
  })

  it(`el JavaScript del arranque pesa como mucho ${PRESUPUESTO_ARRANQUE_KB} kB sin comprimir`, () => {
    const { js } = arranque()
    const total = js.filter((f) => f.startsWith('assets/')).reduce((s, f) => s + kB(f), 0)
    expect(total).toBeGreaterThan(100)
    expect(total).toBeLessThanOrEqual(PRESUPUESTO_ARRANQUE_KB)
  })

  it(`el CSS del arranque pesa como mucho ${PRESUPUESTO_CSS_KB} kB`, () => {
    const { css } = arranque()
    expect(css).toHaveLength(1)
    expect(kB(css[0]!)).toBeLessThanOrEqual(PRESUPUESTO_CSS_KB)
  })

  it('las páginas que no son el inicio, el editor ni la vista compartida se cargan aparte: el arranque no lleva su CSS', () => {
    const { css } = arranque()
    const estilos = readFileSync(new URL(css[0]!, dist), 'utf8')
    expect(estilos).not.toContain('.administracion')
    expect(estilos).not.toContain('.como-funciona')
    expect(estilos).not.toContain('.cuenta')
    expect(estilos).not.toContain('.tokens__')
    expect(estilos).not.toContain('.disenos__lista')
    // Los avisos de un diseño que no se abre los pinta EditorDeDiseno, que sí va en el arranque.
    expect(estilos).toContain('.disenos__aviso')
  })

  it(`el fragmento 3D pesa como mucho ${PRESUPUESTO_3D_KB} kB`, () => {
    // Por los ficheros de dist, no por sw.js: si un día no se precarga la 3D, el test no debe fallar por eso.
    const fragmento = readdirSync(new URL('assets/', dist)).map((f) => `assets/${f}`).find((f) => /^assets\/Escena3D-.*\.js$/.test(f))
    expect(fragmento).toBeDefined()
    expect(kB(fragmento!)).toBeLessThanOrEqual(PRESUPUESTO_3D_KB)
  })

  it('index.html lleva la descripción para los buscadores y hay un robots.txt de verdad (sin él, nginx devuelve index.html)', () => {
    const { html } = arranque()
    expect(html).toMatch(/<meta name="description" content="[^"]{40,}"/)
    expect(hay('robots.txt')).toBe(true)
    const robots = readFileSync(new URL('robots.txt', dist), 'utf8')
    expect(robots).toMatch(/^User-agent: \*/m)
    expect(robots).toMatch(/^Disallow: \/compartido\//m)
  })
})
