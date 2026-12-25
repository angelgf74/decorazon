import { expect, test, type Locator, type Page } from '@playwright/test'

// Con toques de verdad: el ratón no reproduce el clic que el navegador manda después de levantar el dedo.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

type Dedo = { x: number; y: number }

async function dedos(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const mandar = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Dedo[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints.map((d, id) => ({ ...d, id })) })
  return { bajar: (...d: Dedo[]) => mandar('touchStart', d), mover: (...d: Dedo[]) => mandar('touchMove', d), levantar: () => mandar('touchEnd', []) }
}

const muebles = (page: Page) => page.locator('[data-elemento]')
const ficha = (page: Page) => page.locator('.editor__derecha')
const pestana = (page: Page) => page.locator('.editor__pestanas').getByRole('button', { name: 'Amueblar' })
const altoDelPlano = async (page: Page) => (await page.locator('.lienzo__svg').boundingBox())!.height
const centroDe = async (page: Page, n: number) => {
  const c = (await muebles(page).nth(n).locator('.capa-elementos__huella').first().boundingBox())!
  return { x: c.x + c.width / 2, y: c.y + c.height / 2 }
}

async function estancia(page: Page) {
  await page.goto('/disenar')
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByLabel('Ancho').fill('300')
  await page.getByLabel('Largo').fill('600')
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await expect(page.locator('.lienzo__svg')).toBeVisible()
}

/** Arrastra una mesita desde su asa del catálogo hasta `destino`; `antesDeSoltar`, con el dedo aún apoyado. */
async function soltarMesita(page: Page, destino: Dedo, antesDeSoltar?: () => Promise<void>) {
  await pestana(page).tap()
  const asa = page.locator('.panel-catalogo li', { hasText: /^Mesita/ }).first().locator('.panel-catalogo__asa')
  await asa.scrollIntoViewIfNeeded()
  await arrastrarAsa(page, asa, destino, antesDeSoltar)
}

async function arrastrarAsa(page: Page, asa: Locator, destino: Dedo, antesDeSoltar?: () => Promise<void>) {
  const d = await dedos(page)
  const c = (await asa.boundingBox())!
  const origen = { x: c.x + c.width / 2, y: c.y + c.height / 2 }
  await d.bajar(origen)
  for (let i = 1; i <= 10; i++) await d.mover({ x: origen.x + ((destino.x - origen.x) * i) / 10, y: origen.y + ((destino.y - origen.y) * i) / 10 })
  await antesDeSoltar?.()
  // Quieto antes de levantar: si no, cuenta como un lanzamiento y Chromium descarta el toque siguiente.
  await page.waitForTimeout(300)
  await d.levantar()
}

for (const [boton, x] of [['Borrar', 299], ['Duplicar', 150]] as const) {
  test(`tocar un mueble que está donde sale «${boton}» solo lo elige`, async ({ page }) => {
    await estancia(page)
    await soltarMesita(page, { x, y: 594 })
    await expect(muebles(page)).toHaveCount(1)
    await ficha(page).getByRole('button', { name: 'Soltar la selección' }).tap()
    await expect(ficha(page)).toBeHidden()
    const c = await centroDe(page, 0)
    await page.touchscreen.tap(c.x, c.y)
    await expect(ficha(page).getByRole('heading', { name: 'Mesita' })).toBeVisible()
    // El dedo cae donde ahora está el botón: es lo que hace que este test compruebe algo.
    const b = (await ficha(page).getByRole('button', { name: boton, exact: true }).boundingBox())!
    expect(c.x > b.x && c.x < b.x + b.width && c.y > b.y && c.y < b.y + b.height).toBe(true)
    await page.waitForTimeout(400)
    await expect(muebles(page)).toHaveCount(1)
  })
}

test('añadir otro desde su asa con uno elegido: el plano está entero hasta soltar, y se añade donde se suelta', async ({ page }) => {
  await estancia(page)
  const entero = await altoDelPlano(page)
  await soltarMesita(page, { x: 195, y: 250 })
  await expect(ficha(page)).toBeVisible()
  await soltarMesita(page, { x: 195, y: 594 }, async () => {
    await expect(page.locator('.panel-catalogo')).toBeHidden()
    await expect(ficha(page)).toBeHidden()
    expect(await altoDelPlano(page)).toBe(entero)
  })
  await expect(muebles(page)).toHaveCount(2)
  await expect(ficha(page)).toBeVisible()
})

test('ampliar con dos dedos empezando sobre un mueble no lo elige ni saca su ficha', async ({ page }) => {
  await estancia(page)
  await soltarMesita(page, { x: 195, y: 300 })
  await ficha(page).getByRole('button', { name: 'Soltar la selección' }).tap()
  await expect(ficha(page)).toBeHidden()
  const antes = await altoDelPlano(page)
  const ancho = async () => (await page.locator('.capa-planta polygon').first().boundingBox())!.width
  const ancho0 = await ancho()
  const c = await centroDe(page, 0)
  const d = await dedos(page)
  await d.bajar(c)
  await d.bajar(c, { x: c.x, y: c.y + 80 })
  for (let i = 1; i <= 8; i++) await d.mover(c, { x: c.x, y: c.y + 80 + i * 10 })
  await d.levantar()
  await page.waitForTimeout(300)
  expect(await ancho()).toBeGreaterThan(ancho0 * 1.3)
  await expect(ficha(page)).toBeHidden()
  expect(await altoDelPlano(page)).toBe(antes)
})

test('dos dedos junto a una mesita elegida la giran; lejos de ella, amplían', async ({ page }) => {
  await estancia(page)
  await soltarMesita(page, { x: 195, y: 250 })
  await expect(ficha(page)).toBeVisible()
  await page.waitForTimeout(300)
  const giro = () => page.evaluate(() => /"rotacion":(\d+)/.exec(localStorage.getItem('decorazon.disenoAnonimo') ?? '')?.[1])
  const ancho = async () => (await page.locator('.capa-planta polygon').first().boundingBox())!.width
  await expect.poll(giro).toBeDefined()
  const [giro0, ancho0] = [Number(await giro()), await ancho()]
  const caja = (await muebles(page).first().locator('.capa-elementos__huella').first().boundingBox())!
  const c = await centroDe(page, 0)
  // Un cuarto de vuelta con los dedos a los lados, sin pisar la mesita.
  const r = caja.width / 2 + 14
  const a = (grados: number, lado: 1 | -1) => ({ x: c.x + lado * r * Math.cos((grados * Math.PI) / 180), y: c.y + lado * r * Math.sin((grados * Math.PI) / 180) })
  const d = await dedos(page)
  await d.bajar(a(0, -1))
  await d.bajar(a(0, -1), a(0, 1))
  for (let g = 10; g <= 90; g += 10) await d.mover(a(g, -1), a(g, 1))
  await d.levantar()
  await expect.poll(giro).toBe(String((giro0 + 90) % 360))
  expect(await ancho()).toBeCloseTo(ancho0, 0)
  // Lejos: por encima de la mesita, el mismo gesto de separar amplía y no gira.
  const y = caja.y - 60
  await page.waitForTimeout(300)
  await d.bajar({ x: c.x - 30, y })
  await d.bajar({ x: c.x - 30, y }, { x: c.x + 30, y })
  for (let i = 1; i <= 8; i++) await d.mover({ x: c.x - 30 - i * 5, y }, { x: c.x + 30 + i * 5, y })
  await d.levantar()
  await page.waitForTimeout(300)
  expect(await ancho()).toBeGreaterThan(ancho0 * 1.3)
  expect(await giro()).toBe(String((giro0 + 90) % 360))
})

test('en el paso 1, tocar una pared o una esquina no encoge el plano y la deja a la vista', async ({ page }) => {
  await estancia(page)
  const suelo = page.locator('.capa-planta polygon').first()
  const caja = async () => (await suelo.boundingBox())!
  const antes = await caja()
  const entero = await altoDelPlano(page)
  const soltar = ficha(page).getByRole('button', { name: 'Soltar la selección' })
  // El muro de abajo y la esquina de abajo a la derecha: lo que quedaría bajo la ficha.
  for (const [titulo, x] of [['Pared 3', antes.x + antes.width * 0.25], ['Esquina 3', antes.x + antes.width]] as const) {
    await page.touchscreen.tap(x, antes.y + antes.height + (titulo.startsWith('Pared') ? 3 : 0))
    await expect(ficha(page).getByRole('heading', { name: titulo })).toBeVisible()
    await expect.poll(() => altoDelPlano(page)).toBeLessThan(entero)
    await page.waitForTimeout(300)
    const c = await caja(), plano = (await page.locator('.lienzo__svg').boundingBox())!
    expect(c.width).toBeCloseTo(antes.width, 0)
    expect(c.y + c.height).toBeLessThan(plano.y + plano.height)
    await soltar.tap()
    await expect.poll(async () => Math.round((await caja()).y)).toBe(Math.round(antes.y))
  }
})

test('con el teclado, la × de la ficha deja el foco en la pestaña del paso', async ({ page }) => {
  await estancia(page)
  await soltarMesita(page, { x: 195, y: 300 })
  await ficha(page).getByRole('button', { name: 'Soltar la selección' }).press('Enter')
  await expect(ficha(page)).toBeHidden()
  await expect(pestana(page)).toBeFocused()
})

test('un mueble soltado sobre la barra del plano también se añade', async ({ page }) => {
  await estancia(page)
  const b = (await page.locator('.editor__controles').boundingBox())!
  await soltarMesita(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  await expect(muebles(page)).toHaveCount(1)
})

test('arrastrar desde la pestaña Otros con la lista bajada; al reabrir la hoja sigue en Otros', async ({ page }) => {
  await estancia(page)
  await pestana(page).tap()
  const otros = page.locator('.panel-catalogo').getByRole('button', { name: 'Otros', exact: true })
  await otros.tap()
  await page.locator('.editor__izquierda').evaluate((e) => { e.scrollTop = 600 })
  // La lista no asoma por encima de la cabecera fija (1 px es el borde de la hoja).
  const arriba = async (sel: string) => (await page.locator(sel).boundingBox())!.y
  expect(await arriba('.panel-catalogo__cabecera')).toBeLessThanOrEqual((await arriba('.editor__izquierda')) + 1)
  // Una tarjeta a la vista, debajo de la cabecera fija.
  const indice = await page.locator('.panel-catalogo__asa').evaluateAll((asas) => asas.findIndex((a) => {
    const c = a.getBoundingClientRect()
    return document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2)?.closest('.panel-catalogo__asa') === a
  }))
  expect(indice).toBeGreaterThan(1)
  await arrastrarAsa(page, page.locator('.panel-catalogo__asa').nth(indice), { x: 195, y: 250 })
  await expect(muebles(page)).toHaveCount(1)
  await pestana(page).tap()
  await expect(otros).toHaveAttribute('aria-pressed', 'true')
})

test('en la hoja del catálogo, cambiar de pestaña o buscar no mueve las pestañas ni el plano, y miden 44 px', async ({ page }) => {
  await estancia(page)
  await pestana(page).tap()
  const grupo = page.locator('.panel-catalogo__pestanas'), y = async () => (await grupo.boundingBox())!.y
  await page.waitForTimeout(400)
  const antes = { y: await y(), alto: await altoDelPlano(page) }
  for (const b of await grupo.getByRole('button').all()) {
    const c = (await b.boundingBox())!
    expect(Math.min(c.width, c.height)).toBeGreaterThanOrEqual(44)
  }
  await grupo.getByRole('button').last().tap()
  await page.waitForTimeout(300)
  expect({ y: await y(), alto: await altoDelPlano(page) }).toEqual(antes)
  await page.getByRole('searchbox').fill('zzz')
  await page.waitForTimeout(300)
  expect({ y: await y(), alto: await altoDelPlano(page) }).toEqual(antes)
})

test('con el dedo, los nombres de las pestañas salen enteros en tableta y en un móvil estrecho se ven dos muebles enteros', async ({ page }) => {
  await estancia(page)
  await pestana(page).tap()
  // Arial es más ancha que la letra de Windows y se parece a la de Android; así sale igual en todos los equipos.
  await page.addStyleTag({ content: 'body, button { font-family: Arial, "Liberation Sans" }' })
  const cortadas = () => page.locator('.panel-catalogo__pestanas button').evaluateAll((l) => l.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent))
  await page.setViewportSize({ width: 320, height: 568 })
  expect(await cortadas()).toEqual([])
  const enteras = await page.evaluate(() => {
    const fin = document.querySelector('.editor__izquierda')!.getBoundingClientRect().bottom
    return [...document.querySelectorAll('.panel-catalogo__tarjeta')].filter((t) => t.getBoundingClientRect().bottom <= fin).length
  })
  expect(enteras).toBeGreaterThanOrEqual(2)
  await page.setViewportSize({ width: 768, height: 1024 })
  expect(await cortadas()).toEqual([])
})
