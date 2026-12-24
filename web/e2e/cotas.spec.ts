import { expect, test, type Locator, type Page } from '@playwright/test'
import { ponerEncima } from './ponerEncima'

type Caja = { x: number; y: number; width: number; height: number }
// La caja del texto sin su borde blanco, que `boundingBox` cuenta y no tapa nada.
const caja = (l: Locator): Promise<Caja> => l.evaluate((e) => e.getBoundingClientRect().toJSON() as Caja)
const sePisan = (a: Caja, b: Caja) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

async function dormitorio(page: Page) {
  await page.goto('/')
  await page.getByRole('link', { name: 'Empezar a diseñar' }).click()
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await expect(page.locator('[data-cota]')).toHaveCount(4)
}

for (const [ancho, alto] of [[1280, 800], [390, 844]] as const) {
  test(`a ${ancho} px, con una puerta elegida el nombre de cada pared se ve entero y no pisa su medida`, async ({ page }) => {
    await dormitorio(page)
    await page.locator('.editor__izquierda').getByRole('button', { name: 'Añadir puerta' }).click()
    await page.setViewportSize({ width: ancho, height: alto })
    const nombres = page.locator('.capa-cotas__pared')
    await expect(nombres).toHaveText(['Pared 1', 'Pared 2', 'Pared 3', 'Pared 4'])
    await page.getByRole('button', { name: 'Encuadrar' }).click()
    const plano = await caja(page.locator('.lienzo__svg'))
    for (let i = 0; i < 4; i++) {
      const cota = page.locator(`[data-cota="${i}"] text`)
      const [medida, nombre] = [await caja(cota.nth(0)), await caja(cota.nth(1))]
      expect(sePisan(medida, nombre), `pared ${i + 1}`).toBe(false)
      expect(nombre.x).toBeGreaterThanOrEqual(plano.x)
      expect(nombre.x + nombre.width).toBeLessThanOrEqual(plano.x + plano.width)
      expect(nombre.y).toBeGreaterThanOrEqual(plano.y)
      expect(nombre.y + nombre.height).toBeLessThanOrEqual(plano.y + plano.height)
    }
  })
}

for (const ancho of [360, 390]) {
  test(`a ${ancho} px, en una L con un entrante hondo, ningún nombre de pared pisa el texto de otra`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Empezar a diseñar' }).click()
    await page.getByRole('radio', { name: 'En L' }).check()
    for (const [campo, cm] of [['Entrante ancho', '200'], ['Entrante largo', '180']] as const) {
      await page.getByLabel(campo).fill(cm)
      await page.getByLabel(campo).blur()
    }
    await page.getByRole('button', { name: 'Crear estancia' }).click()
    await page.locator('[data-cota="0"] text').click()
    await page.setViewportSize({ width: ancho, height: 844 })
    await page.getByRole('button', { name: 'Encuadrar' }).click()
    await expect(page.locator('.capa-cotas__pared')).toHaveCount(6)
    // La letra del sistema cambia de ancho con cada equipo: en Linux dos nombres se pisaban y en Windows no.
    await page.addStyleTag({ content: '.lienzo__texto { font-family: Verdana, "DejaVu Sans", sans-serif !important; }' })
    const textos = await page.locator('[data-cota] text').evaluateAll((ts) => ts.map((x) => ({ texto: x.textContent, caja: x.getBoundingClientRect().toJSON() as Caja })))
    for (const [i, a] of textos.entries()) for (const b of textos.slice(i + 1)) expect(sePisan(a.caja, b.caja), `${a.texto} y ${b.texto}`).toBe(false)
  })
}

test('con más avisos de los que caben se desplaza la lista, no la página', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await dormitorio(page)
  await page.getByRole('button', { name: '2 Amueblar' }).click()
  await page.locator('.panel-catalogo').getByRole('button', { name: /^Mesita/ }).first().click()
  for (let i = 0; i < 6; i++) await ponerEncima(page, /^Mesita/)
  // Sin nada elegido, la columna es solo la lista.
  await page.keyboard.press('Escape')
  await page.locator('.avisos__chip--mal').click()
  expect(await page.locator('.lista-avisos li').count()).toBeGreaterThan(15)
  const alto = (selector: string) => page.locator(selector).evaluate((e) => [e.scrollHeight, e.clientHeight] as const)
  for (const [width, height] of [[1280, 720], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    const [todo, visible] = await alto('html')
    expect(todo, `${width} px`).toBeLessThanOrEqual(visible)
    const [lista, listaVisible] = await alto('.lista-avisos')
    expect(lista).toBeGreaterThan(listaVisible)
    // Ni la columna (en móvil, la hoja) gana un hueco vacío debajo de la lista.
    const [columna, columnaVisible] = await alto('.editor__derecha')
    expect(columna - Math.max(listaVisible, columnaVisible), `columna a ${width} px`).toBeLessThan(100)
  }
})

for (const ancho of [360, 390]) {
  test(`a ${ancho} px, el chip de avisos no tapa la cota de arriba, ni con todo bien ni con avisos`, async ({ page }) => {
    await dormitorio(page)
    const chip = page.locator('.avisos__chip')
    const cota = page.locator('[data-cota="0"] text').first()
    const comprobar = async () => {
      await page.setViewportSize({ width: ancho, height: 780 })
      await expect(chip).toBeVisible()
      await page.getByRole('button', { name: 'Encuadrar' }).click()
      expect(sePisan(await caja(chip), await caja(cota))).toBe(false)
      await page.setViewportSize({ width: 1280, height: 800 })
    }
    await comprobar()

    await page.getByRole('button', { name: '2 Amueblar' }).click()
    await page.locator('.panel-catalogo').getByRole('button', { name: /^Mesita/ }).first().click()
    await ponerEncima(page, /^Mesita/)
    await page.getByRole('button', { name: '1 Estancia' }).click()
    await expect(chip).toHaveText(/^\d+ avisos?$/)
    await comprobar()
  })
}
