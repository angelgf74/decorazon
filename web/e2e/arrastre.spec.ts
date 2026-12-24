import { expect, test, type Page } from '@playwright/test'
import { ponerEncima } from './ponerEncima'

/** Posiciones de los elementos tal como están guardados en localStorage. */
const posicionesGuardadas = (page: Page) => page.evaluate(() => {
  const crudo = localStorage.getItem('decorazon.disenoAnonimo')
  if (crudo === null) return null
  const { documento } = JSON.parse(crudo) as { documento: { elementos: { id: string; posicion: { x: number; y: number } }[] } }
  return documento.elementos.map((e) => ({ id: e.id, x: e.posicion.x, y: e.posicion.y }))
})

// Arrastrar un mueble por encima de otro y más allá: el arrastre no se corta a mitad. (Ordenar los <g> del plano por
// posición reordenaba el DOM durante el arrastre y el navegador soltaba la captura del puntero al recolocar el nodo.)
test('arrastrar una mesita hacia abajo pasando por encima de otra llega hasta donde se suelta', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Empezar a diseñar' }).click()
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await page.getByRole('button', { name: '2 Amueblar' }).click()
  // Dos mesitas en el centro: la segunda se suelta encima de la primera y se lleva arriba con el teclado (10 cm por pulsación).
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Mesita/ }).click()
  await ponerEncima(page, /^Mesita/)
  for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(() => posicionesGuardadas(page)).toHaveLength(2)
  const antes = (await posicionesGuardadas(page))!
  const arriba = antes.reduce((a, b) => (a.y < b.y ? a : b))
  const abajo = antes.find((e) => e.id !== arriba.id)!
  expect(arriba.y).toBeLessThan(abajo.y - 60)
  expect(Math.abs(arriba.x - abajo.x)).toBeLessThan(20)

  // Se arrastra la de arriba hacia abajo, cruzando a la otra, hasta 100 cm por debajo de ella.
  const pieza = page.locator(`[data-elemento="${arriba.id}"]`)
  const suelo = (await page.locator('.capa-planta polygon').first().boundingBox())!
  const origen = (await pieza.boundingBox())!
  const escala = suelo.width / 400
  const desde = { x: origen.x + origen.width / 2, y: origen.y + origen.height / 2 }
  const hasta = { x: desde.x, y: suelo.y + (abajo.y + 100) * escala }
  await page.mouse.move(desde.x, desde.y)
  await page.mouse.down()
  await page.mouse.move(desde.x + 5, desde.y + 10, { steps: 5 })
  await page.mouse.move(hasta.x, hasta.y, { steps: 40 })
  await page.mouse.up()

  await expect.poll(async () => (await posicionesGuardadas(page))!.find((e) => e.id === arriba.id)!.y).toBeGreaterThan(abajo.y + 80)
})

// Plan 40: amueblar a clics no apila los muebles en el centro.
test('amueblar un dormitorio a clics no deja avisos', async ({ page }) => {
  await dormitorioConCama(page)
  for (const nombre of [/^Cama/, /^Armario(?! esquinero)/, /^Mesita/, /^Mesita/, /^Cómoda/]) {
    await page.locator('.panel-catalogo').getByRole('button', { name: nombre }).first().click()
  }
  await expect(page.locator('[data-elemento]')).toHaveCount(5)
  await expect(page.locator('.avisos__chip')).toHaveText('Todo cabe y se abre')
})

// M-02: Mayúsculas+clic añade a la selección y arrastrar uno del grupo mueve los dos lo mismo.
test('dos mesitas seleccionadas con Mayúsculas se arrastran juntas', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Empezar a diseñar' }).click()
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await page.getByRole('button', { name: '2 Amueblar' }).click()
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Mesita/ }).click()
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Mesita/ }).click()
  for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(() => posicionesGuardadas(page)).toHaveLength(2)
  const antes = (await posicionesGuardadas(page))!
  const [a, b] = antes.map((e) => page.locator(`[data-elemento="${e.id}"] polygon.capa-elementos__huella`).first())
  await a!.click()
  await b!.click({ modifiers: ['Shift'] })
  await expect(page.getByRole('heading', { name: '2 muebles seleccionados' })).toBeVisible()

  const caja = (await b!.boundingBox())!
  const desde = { x: caja.x + caja.width / 2, y: caja.y + caja.height / 2 }
  await page.mouse.move(desde.x, desde.y)
  await page.mouse.down()
  await page.mouse.move(desde.x + 5, desde.y + 5, { steps: 3 })
  await page.mouse.move(desde.x + 80, desde.y + 40, { steps: 20 })
  await page.mouse.up()

  await expect.poll(async () => {
    const despues = (await posicionesGuardadas(page))!
    const d = despues.map((e, i) => ({ dx: e.x - antes[i]!.x, dy: e.y - antes[i]!.y }))
    return d[0]!.dx > 10 && d[0]!.dx === d[1]!.dx && d[0]!.dy === d[1]!.dy
  }).toBe(true)
})

/** Rotaciones de los elementos guardados en localStorage. */
const rotaciones = (page: Page) => page.evaluate(() => {
  const crudo = localStorage.getItem('decorazon.disenoAnonimo')
  if (crudo === null) return null
  return (JSON.parse(crudo) as { documento: { elementos: { rotacion: number }[] } }).documento.elementos.map((e) => e.rotacion)
})

async function dormitorioConCama(page: Page) {
  await page.goto('/')
  await page.getByRole('link', { name: 'Empezar a diseñar' }).click()
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await page.getByRole('button', { name: '2 Amueblar' }).click()
}

test('la barra del mueble queda dentro del plano, sin tapar el círculo de giro, y gira la cama', async ({ page }) => {
  await dormitorioConCama(page)
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Cama/ }).first().click()
  const barra = page.locator('.lienzo__barra')
  await expect(barra).toBeVisible()
  const comprobar = () => expect.poll(async () => {
    const [b, l, g] = [(await barra.boundingBox())!, (await page.locator('.lienzo').boundingBox())!, (await page.locator('[data-giro]').boundingBox())!]
    const dentro = b.x >= l.x && b.y >= l.y && b.x + b.width <= l.x + l.width && b.y + b.height <= l.y + l.height
    const tapa = b.x < g.x + g.width && g.x < b.x + b.width && b.y < g.y + g.height && g.y < b.y + b.height
    return dentro && !tapa
  }).toBe(true)
  await comprobar()
  await expect.poll(() => rotaciones(page)).toHaveLength(1)
  const antes = (await rotaciones(page))![0]!
  await barra.getByRole('button', { name: 'Girar 90°' }).click()
  await expect.poll(async () => (await rotaciones(page))![0]).toBe((antes + 90) % 360)
  await comprobar()
})

/** Añade un mueble desde el catálogo en el móvil: queda elegido y con su ficha abierta. */
async function anadirEnMovil(page: Page, tipo: RegExp) {
  await page.locator('.editor__pestanas').getByRole('button', { name: 'Amueblar' }).click()
  await page.locator('.panel-catalogo').getByRole('button', { name: tipo }).first().click()
}

test('en móvil, tocar un mueble saca su ficha con las acciones y las medidas; en escritorio, la columna de siempre', async ({ page }) => {
  await dormitorioConCama(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await anadirEnMovil(page, /^Mesita/)
  const ficha = page.locator('.editor__derecha')
  const chip = page.locator('.avisos__chip')
  await expect(page.locator('.panel-catalogo')).toBeHidden()
  await ficha.getByRole('button', { name: 'Soltar la selección' }).click()
  await expect(ficha).toBeHidden()

  await page.locator('[data-elemento] .capa-elementos__huella').click()
  for (const control of [ficha.getByLabel('Ancho'), ficha.getByRole('button', { name: 'Duplicar', exact: true })]) await expect(control).toBeInViewport({ ratio: 1 })
  await expect(ficha.getByLabel('Nombre')).toBeHidden()
  await expect(page.locator('.lienzo__barra')).toBeHidden()
  await expect(chip).toBeVisible()
  await page.locator('.editor__pestanas').getByRole('button', { name: 'Amueblar' }).click()
  await expect(ficha).toBeHidden()
  await expect(chip).toBeHidden()
  await page.locator('.editor__pestanas').getByRole('button', { name: 'Amueblar' }).click()
  await ficha.getByRole('button', { name: 'Forma, color y tienda' }).click()
  await expect(ficha.getByLabel('Nombre')).toBeVisible()

  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('.panel-catalogo')).toBeVisible()
  await expect(ficha.getByLabel('Nombre')).toBeVisible()
  await expect(page.locator('.lienzo__barra')).toBeVisible()
  for (const sobra of ['Soltar la selección', 'Forma, color y tienda']) await expect(ficha.getByRole('button', { name: sobra })).toBeHidden()
})

// Si la lista se cerrara sola al resolver el último aviso, la columna desaparecería y el plano se reencuadraría bajo el puntero.
test('resolver el último aviso a mitad de un arrastre no corta el arrastre ni cierra la columna', async ({ page }) => {
  await dormitorioConCama(page)
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Mesita/ }).click()
  await ponerEncima(page, /^Mesita/)
  await page.locator('.avisos__chip--mal').click()
  const lista = page.getByRole('region', { name: 'Avisos' })
  await expect(lista).toBeVisible()
  await expect(page.locator('[data-pin]').first()).toBeAttached()

  // La segunda está sobre la primera: se lleva hasta la pared de la derecha (ahí ya no hay aviso) y, sin soltar, hacia abajo.
  const suelo = (await page.locator('.capa-planta polygon').first().boundingBox())!
  const pieza = page.locator('[data-elemento]').last()
  const caja = (await pieza.boundingBox())!
  const desde = { x: caja.x + caja.width / 2, y: caja.y + caja.height / 2 }
  const enPared = suelo.x + suelo.width - caja.width / 2
  await page.mouse.move(desde.x, desde.y)
  await page.mouse.down()
  await page.mouse.move(enPared, desde.y, { steps: 30 })
  await expect(lista.getByText('Todo cabe y se abre')).toBeVisible()
  await expect(page.locator('.editor__derecha--oculta')).toHaveCount(0)
  expect(await page.locator('.capa-planta polygon').first().boundingBox()).toEqual(suelo)
  const aMitad = (await pieza.boundingBox())!
  await page.mouse.move(enPared, desde.y + 50, { steps: 10 })
  await page.mouse.up()
  expect((await pieza.boundingBox())!.y - aMitad.y).toBeGreaterThan(40)
  await expect(lista).toBeVisible()
})

test('contra la pared de abajo, la barra no tapa el círculo de giro', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await dormitorioConCama(page)
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Mesita/ }).click()
  for (let i = 0; i < 2; i++) await page.keyboard.press('r')
  for (let i = 0; i < 14; i++) await page.keyboard.press('Shift+ArrowDown')
  const [barra, giro] = [page.locator('.lienzo__barra'), page.locator('[data-giro]')]
  const g = (await giro.boundingBox())!, m = (await page.locator('[data-elemento] .capa-elementos__huella').first().boundingBox())!
  expect(g.y).toBeLessThan(m.y)
  await expect(barra).toBeVisible()
  await expect.poll(() => page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.hasAttribute('data-giro'), [g.x + g.width / 2, g.y + g.height / 2])).toBe(true)
})

test('pulsar varias veces seguidas en la barra, sin mover el ratón, repite la acción', async ({ page }) => {
  await dormitorioConCama(page)
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Cama/ }).first().click()
  const antes = (await expect.poll(() => rotaciones(page)).toHaveLength(1), (await rotaciones(page))![0]!)
  const punto = async (nombre: string) => {
    const b = (await page.locator('.lienzo__barra').getByRole('button', { name: nombre }).boundingBox())!
    return [b.x + b.width / 2, b.y + b.height / 2] as const
  }
  const girar = await punto('Girar 90°')
  for (let i = 0; i < 3; i++) await page.mouse.click(...girar)
  await expect.poll(async () => (await rotaciones(page))![0]).toBe((antes + 270) % 360)
  // Al apartar el ratón, la barra vuelve a su sitio junto al mueble.
  await page.mouse.move(5, 5)
  const duplicar = await punto('Duplicar')
  for (let i = 0; i < 2; i++) await page.mouse.click(...duplicar)
  await expect(page.locator('[data-elemento]')).toHaveCount(3)
})

test('en móvil el foco entra en la lista de avisos al abrirla y vuelve al chip al cerrarla', async ({ page }) => {
  await dormitorioConCama(page)
  for (let i = 0; i < 2; i++) await page.locator('.panel-catalogo').getByRole('button', { name: /^Cama/ }).first().click()
  await page.setViewportSize({ width: 390, height: 844 })
  const chip = page.getByRole('button', { name: /^\d+ avisos?$/ })
  const cerrar = page.getByRole('button', { name: 'Cerrar avisos' })
  const soltar = page.getByRole('button', { name: 'Soltar la selección' })
  // Con el mueble elegido (su ficha se queda al cerrar la lista) y sin él.
  for (const accion of [() => cerrar.click(), () => page.keyboard.press('Escape'), async () => { await soltar.click(); await cerrar.click() }]) {
    await chip.click()
    await expect(cerrar).toBeFocused()
    await accion()
    await expect(chip).toBeFocused()
  }
})

test('una planta se arrastra también desde una esquina de su caja, donde no hay dibujo', async ({ page }) => {
  await dormitorioConCama(page)
  await page.locator('.panel-catalogo').getByRole('button', { name: 'Decoración' }).click()
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Planta/ }).click()
  await page.keyboard.press('Escape')
  const antes = (await expect.poll(() => posicionesGuardadas(page)).toHaveLength(1), (await posicionesGuardadas(page))![0]!)
  const caja = (await page.locator('[data-elemento] .capa-elementos__huella').boundingBox())!
  const [x, y] = [caja.x + 3, caja.y + 3]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 40, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await posicionesGuardadas(page))![0]!.x).toBeGreaterThan(antes.x + 5)
})

// La columna derecha sale al elegir un mueble: si saliera al pulsar, el plano se reencuadraría y el mueble se iría del puntero.
test('arrastrar un mueble sin seleccionar: sigue al puntero y la columna derecha sale al soltar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await dormitorioConCama(page)
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Mesita/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.editor__derecha')).toBeHidden()
  const huella = page.locator('[data-elemento] .capa-elementos__huella')
  const centro = async () => { const c = (await huella.boundingBox())!; return { x: c.x + c.width / 2, y: c.y + c.height / 2 } }
  // El plano se reencuadra al ocultarse la columna: se espera a que la mesita deje de moverse.
  await expect.poll(async () => { const a = await centro(); await page.waitForTimeout(100); return (await centro()).x - a.x }).toBe(0)
  const { x, y } = await centro()
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 15; i++) {
    await page.mouse.move(x - 3 * i, y + 2 * i)
    if (i < 3) continue
    await expect.poll(async () => { const c = await centro(); return Math.hypot(c.x - (x - 3 * i), c.y - (y + 2 * i)) }, { timeout: 1000 }).toBeLessThan(12)
  }
  await expect(page.locator('.editor__derecha')).toBeHidden()
  await page.mouse.up()
  await expect(page.locator('.editor__derecha')).toBeVisible()
})

test('en móvil, en una estancia alargada, elegir un mueble no lo encoge y lo deja a la vista', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/disenar')
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByLabel('Ancho').fill('250')
  await page.getByLabel('Largo').fill('600')
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await anadirEnMovil(page, /^Mesita/)
  const huella = page.locator('[data-elemento] .capa-elementos__huella')
  const ladoCorto = async () => { const c = (await huella.boundingBox())!; return Math.min(c.width, c.height) }
  await expect(page.locator('.editor__derecha')).toBeVisible()
  await expect.poll(ladoCorto).toBeGreaterThanOrEqual(24)
  const plano = (await page.locator('.lienzo__svg').boundingBox())!
  const caja = (await huella.boundingBox())!
  expect(caja.y).toBeGreaterThan(plano.y)
  expect(caja.y + caja.height).toBeLessThan(plano.y + plano.height)
  // Al soltarla, la estancia vuelve a caber entera.
  await page.getByRole('button', { name: 'Soltar la selección' }).click()
  await expect.poll(async () => { const s = (await page.locator('.capa-planta polygon').first().boundingBox())!, p = (await page.locator('.lienzo__svg').boundingBox())!; return s.y > p.y && s.y + s.height < p.y + p.height }).toBe(true)
})
