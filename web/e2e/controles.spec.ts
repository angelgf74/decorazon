import { expect, test, type Page } from '@playwright/test'

async function salon(page: Page, ancho: number, alto: number) {
  await page.setViewportSize({ width: ancho, height: alto })
  await page.goto('/')
  await page.getByRole('button', { name: /Abrir una copia/ }).nth(1).click()
  await expect(page.locator('.lienzo__svg')).toBeVisible()
}
const barra = (page: Page) => page.locator('.editor__controles')
const caja = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!
const a3D = async (page: Page, boton = barra(page).getByRole('button', { name: '3D', exact: true })) => {
  await boton.click()
  await expect(page.getByRole('button', { name: 'Desde dentro' })).toBeVisible({ timeout: 20_000 })
}
/** Lo que recibiría un clic en el centro del botón. */
const recibeElClic = (page: Page, nombre: string) => barra(page).getByRole('button', { name: nombre }).evaluate((b) => {
  const r = b.getBoundingClientRect()
  return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
})

for (const [ancho, alto] of [[768, 1024], [1024, 768], [1280, 800], [1440, 900]] as const) {
  test(`a ${ancho} px, la barra cabe centrada bajo el plano en 2D y en 3D, también con una letra más ancha`, async ({ page }) => {
    await salon(page, ancho, alto)
    await page.locator('[data-elemento] .capa-elementos__huella').first().click()
    await expect(page.locator('.editor__derecha')).toBeVisible()
    const comprobar = async () => {
      const p = await caja(page, '.editor__lienzo'), b = await caja(page, '.editor__controles')
      expect(b.x - p.x).toBeGreaterThanOrEqual(8)
      expect(Math.abs(b.x + b.width / 2 - (p.x + p.width / 2))).toBeLessThanOrEqual(1)
      expect(p.y + p.height - b.y).toBeLessThanOrEqual(60)
      expect(b.height).toBeLessThan(56)
    }
    await comprobar()
    // El texto solo cabe siempre en escritorio; sin él, los botones conservan su nombre.
    for (const nombre of ['Medir', 'Encuadrar']) {
      const texto = barra(page).getByRole('button', { name: nombre }).locator('.controles__texto')
      await (ancho >= 1280 ? expect(texto).toBeVisible() : expect(texto).toBeHidden())
    }
    await page.addStyleTag({ content: '.editor__controles { letter-spacing: 0.08em; }' })
    await comprobar()
    await a3D(page)
    await comprobar()
    await page.getByRole('button', { name: 'Desde dentro' }).click()
    await expect(barra(page).getByRole('button', { name: 'Otro sitio' })).toBeVisible()
    await comprobar()
  })
}

for (const [ancho, alto] of [[768, 1024], [1023, 768], [1280, 800], [1440, 900]] as const) {
  test(`a ${ancho} px, en el paso 1 la barra no tapa la medida de la pared de abajo ni su «+»`, async ({ page }) => {
    await salon(page, ancho, alto)
    await page.getByRole('button', { name: '1 Estancia' }).click()
    const mas = page.locator('.capa-tiradores__boton'), cotas = page.locator('.capa-cotas .lienzo__texto')
    await expect(mas.first()).toBeVisible()
    const y = (await caja(page, '.editor__controles')).y
    for (const l of [mas, cotas]) for (const x of await l.all()) {
      const r = (await x.boundingBox())!
      expect(r.y + r.height).toBeLessThanOrEqual(y)
    }
    expect((await caja(page, '.capa-planta polygon')).y).toBeGreaterThanOrEqual((await caja(page, '.lienzo__svg')).y + 42)
  })
}

test('la rueda sobre la barra hace zoom en el plano, y con Ctrl no amplía la página', async ({ page }) => {
  await salon(page, 1280, 800)
  const ancho = async () => (await caja(page, '.capa-planta polygon')).width
  await page.evaluate(() => window.addEventListener('wheel', (e) => { document.body.dataset.rueda = String(e.defaultPrevented) }, { passive: true }))
  for (const nombre of ['3D', 'Medir']) {
    const antes = await ancho()
    await barra(page).getByRole('button', { name: nombre, exact: true }).hover()
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -200)
    await page.keyboard.up('Control')
    await expect(page.locator('body')).toHaveAttribute('data-rueda', 'true')
    expect(await ancho(), nombre).toBeGreaterThan(antes + 5)
    await page.evaluate(() => delete document.body.dataset.rueda)
  }
})

test('un mueble arrastrado con el ratón se puede soltar sobre la barra', async ({ page }) => {
  await salon(page, 1280, 800)
  const muebles = page.locator('[data-elemento]'), antes = await muebles.count()
  for (const [i, nombre] of ['3D', 'Medir'].entries()) {
    await page.locator('.panel-catalogo__tipo').first().dragTo(barra(page).getByRole('button', { name: nombre, exact: true }))
    await expect(muebles, nombre).toHaveCount(antes + i + 1)
  }
})

for (const [ancho, alto] of [[390, 844], [1280, 800]] as const) test(`a ${ancho} px, un aviso flotante no tapa la barra`, async ({ page }) => {
  await salon(page, ancho, alto)
  await page.evaluate(() => {
    const p = document.createElement('p')
    p.className = 'editor__aviso'
    p.textContent = 'Demasiados guardados seguidos: se volverá a intentar en unos segundos'
    document.querySelector('.editor')!.append(p)
  })
  for (const nombre of ancho < 768 ? ['Medir', 'Encuadrar'] : ['3D', 'Medir', 'Encuadrar']) expect(await recibeElClic(page, nombre), nombre).toBe(true)
})

test.describe('con la guía del primer uso', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('la tarjeta no tapa la barra, y el último paso la señala entera', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/disenar')
    await page.getByRole('radio', { name: 'Salón' }).check()
    await page.getByRole('button', { name: 'Crear estancia' }).click()
    const guia = page.getByRole('region', { name: 'Primeros pasos' })
    await expect(guia).toBeVisible()
    for (const nombre of ['3D', 'Medir', 'Encuadrar']) expect(await recibeElClic(page, nombre), nombre).toBe(true)
    for (let i = 0; i < 2; i++) await guia.getByRole('button', { name: 'Siguiente' }).click()
    await expect(async () => {
      const a = await caja(page, '.guia__objetivo'), b = await caja(page, '.editor__controles')
      expect(Math.abs(a.x + a.width / 2 - (b.x + b.width / 2))).toBeLessThanOrEqual(1)
      expect(a.width).toBeGreaterThan(b.width)
    }).toPass()
  })
})

test.describe('con el dedo', () => {
  test.use({ hasTouch: true })

  test('en una tableta, botones de 44 px y la barra del mueble no la pisa', async ({ page }) => {
    await salon(page, 768, 1024)
    const s = await caja(page, '[data-elemento] .capa-elementos__huella')
    await page.touchscreen.tap(s.x + s.width / 2, s.y + s.height / 2)
    await expect(page.locator('.lienzo__barra')).toBeVisible()
    const b = await caja(page, '.editor__controles'), m = await caja(page, '.lienzo__barra')
    expect(m.y + m.height).toBeLessThanOrEqual(b.y)
    for (const boton of await barra(page).getByRole('button').all()) {
      const r = (await boton.boundingBox())!
      expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44)
    }
  })

  test('en un móvil apaisado, el mueble elegido queda por encima de la barra', async ({ page }) => {
    await salon(page, 844, 390)
    const sofa = '[data-elemento] .capa-elementos__huella', s = await caja(page, sofa)
    await page.touchscreen.tap(s.x + s.width / 2, s.y + 5)
    await expect(page.locator('.editor__derecha')).toBeVisible()
    await expect(async () => {
      const e = await caja(page, sofa)
      expect(e.y + e.height).toBeLessThanOrEqual((await caja(page, '.editor__controles')).y)
      expect(e.y).toBeGreaterThanOrEqual((await caja(page, '.lienzo__svg')).y)
    }).toPass({ timeout: 3000 })
  })

  for (const ancho of [320, 390]) {
    test(`en un móvil de ${ancho} px sigue a la derecha, sin 2D/3D, y en 3D cabe entera`, async ({ page }) => {
      await salon(page, ancho, 700)
      const comprobar = async () => {
        const b = await caja(page, '.editor__controles')
        expect(b.x).toBeGreaterThanOrEqual(0)
        expect(Math.abs(b.x + b.width - (ancho - 12))).toBeLessThanOrEqual(1)
        await expect(barra(page).getByRole('button', { name: '3D', exact: true })).toBeHidden()
        await expect(barra(page).getByRole('button', { name: 'Encuadrar' })).toBeInViewport({ ratio: 1 })
      }
      await comprobar()
      await expect(barra(page).getByRole('button', { name: 'Medir' })).toBeInViewport({ ratio: 1 })
      await a3D(page, page.locator('.editor__pestanas').getByRole('button', { name: 'Ver en 3D' }))
      await comprobar()
      await page.getByRole('button', { name: 'Desde dentro' }).click()
      await comprobar()
      await expect(barra(page).getByRole('button', { name: 'Desde dentro' })).toBeInViewport({ ratio: 1 })
      await expect(page.getByText('Toca el suelo o pulsa «Otro sitio» para moverte')).toBeInViewport({ ratio: 1 })
    })
  }
})

for (const [ancho, alto] of [[320, 640], [390, 844], [768, 1024], [1280, 800]] as const) {
  test(`a ${ancho} px, las pistas se abren enteras sobre la barra, sin pisarla`, async ({ page }) => {
    await salon(page, ancho, alto)
    await expect(page.locator('.lienzo__pistas')).toHaveCount(0)
    await barra(page).getByRole('button', { name: 'Pistas' }).click()
    const p = await caja(page, '.editor__lienzo'), b = await caja(page, '.editor__controles'), t = await caja(page, '.lienzo__pistas')
    expect(t.x).toBeGreaterThanOrEqual(p.x)
    expect(t.x + t.width).toBeLessThanOrEqual(p.x + p.width)
    expect(t.y).toBeGreaterThanOrEqual(p.y)
    expect(t.y + t.height).toBeLessThanOrEqual(b.y)
    await expect(page.locator('.lienzo__pistas li')).toHaveCount(4)
    for (const li of await page.locator('.lienzo__pistas li').all()) await expect(li).toBeInViewport({ ratio: 1 })
  })
}
