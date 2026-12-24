import { expect, test, type Page } from '@playwright/test'

/** Los tipos de los elementos tal como están guardados en localStorage. */
const tiposGuardados = (page: Page) => page.evaluate(() => {
  const crudo = localStorage.getItem('decorazon.disenoAnonimo')
  if (crudo === null) return []
  const { documento } = JSON.parse(crudo) as { documento: { elementos: { tipo: string }[] } }
  return documento.elementos.map((e) => e.tipo)
})

async function amueblarDormitorio(page: Page) {
  await page.goto('/')
  await page.getByRole('link', { name: 'Empezar a diseñar' }).click()
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await page.getByRole('button', { name: '2 Amueblar' }).click()
}

// Plan 30: cada tarjeta enseña el mueble en 3D (public/miniaturas/<id>.webp), no su huella.
test('las miniaturas 3D del catálogo cargan', async ({ page }) => {
  await amueblarDormitorio(page)
  const imagenes = page.locator('.panel-catalogo img.panel-catalogo__miniatura')
  await expect(imagenes.first()).toBeVisible()
  for (let i = 0; i < 4; i++) {
    await expect.poll(() => imagenes.nth(i).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  }
  // Ninguna ha caído a la huella de reserva: todas las de la vista han cargado.
  await expect(page.locator('.panel-catalogo svg.panel-catalogo__miniatura')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/catalogo-claro.png' })
})

test('arrastrar una tarjeta empezando sobre su imagen coloca el mueble en el plano', async ({ page }) => {
  await amueblarDormitorio(page)
  const imagen = page.locator('.panel-catalogo__tarjeta[data-tipo="mesita"] img.panel-catalogo__miniatura')
  await expect.poll(() => imagen.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  // La imagen no recibe el puntero (pointer-events: none): se arrastra la tarjeta desde el punto donde está la imagen.
  const tarjeta = page.locator('.panel-catalogo__tarjeta[data-tipo="mesita"] .panel-catalogo__tipo')
  const caja = (await tarjeta.boundingBox())!
  const img = (await imagen.boundingBox())!
  const sobreLaImagen = { x: img.x + img.width / 2 - caja.x, y: img.y + img.height / 2 - caja.y }
  await tarjeta.dragTo(page.locator('.lienzo__svg'), { sourcePosition: sobreLaImagen })
  await expect.poll(() => tiposGuardados(page)).toEqual(['mesita'])
})

/** Abre el catálogo de un dormitorio con el tamaño dado; en el móvil, su hoja. */
async function catalogo(page: Page, width: number, height: number) {
  await page.setViewportSize({ width: 1280, height: 800 })
  await amueblarDormitorio(page)
  await page.setViewportSize({ width, height })
  if (width < 768) await page.locator('.editor__pestanas').getByRole('button', { name: 'Amueblar' }).click()
  await expect(page.locator('.panel-catalogo__tipo').first()).toBeInViewport()
  await page.waitForTimeout(400)
}

for (const ancho of [320, 390, 768, 1024, 1280]) {
  test(`a ${ancho} px, las cuatro pestañas caben en una línea, también con letra ancha`, async ({ page }) => {
    await catalogo(page, ancho, 800)
    await page.addStyleTag({ content: 'body, button { letter-spacing: 0.08em }' })
    const { panel, cajas } = await page.evaluate(() => {
      const caja = (e: Element) => { const c = e.getBoundingClientRect(); return { x: c.x, y: c.y, fin: c.right, ancho: c.width } }
      return { panel: caja(document.querySelector('.panel-catalogo')!), cajas: [...document.querySelectorAll('.panel-catalogo__pestanas button')].map(caja) }
    })
    expect(cajas).toHaveLength(4)
    expect(new Set(cajas.map((c) => Math.round(c.y))).size).toBe(1)
    expect(cajas[0]!.x).toBeGreaterThanOrEqual(panel.x - 1)
    expect(cajas[3]!.fin).toBeLessThanOrEqual(panel.fin + 1)
    for (let i = 1; i < 4; i++) expect(cajas[i]!.x).toBeGreaterThanOrEqual(cajas[i - 1]!.fin - 1)
    expect(cajas[3]!.ancho).toBeGreaterThanOrEqual(40)
  })
}

for (const [ancho, alto, minimo] of [[1280, 800, 10], [390, 844, 4], [320, 568, 2]] as const) {
  test(`a ${ancho} × ${alto}, al abrir se ven al menos ${minimo} muebles enteros`, async ({ page }) => {
    await catalogo(page, ancho, alto)
    // Cada sistema trae su letra y con una más ancha hay nombres de más líneas: aquí, la misma en todos.
    await page.addStyleTag({ content: 'body, button { font-family: Arial, "Liberation Sans" }' })
    const enteras = await page.evaluate(() => {
      const fin = document.querySelector('.editor__izquierda')!.getBoundingClientRect().bottom
      return [...document.querySelectorAll('.panel-catalogo__tarjeta')].filter((t) => t.getBoundingClientRect().bottom <= fin).length
    })
    expect(enteras).toBeGreaterThanOrEqual(minimo)
  })
}

test('las pestañas siguen a la vista al bajar, y cambiar vuelve arriba', async ({ page }) => {
  await catalogo(page, 1280, 800)
  const panel = page.locator('.editor__izquierda'), boton = (nombre: string) => page.locator('.panel-catalogo').getByRole('button', { name: nombre, exact: true })
  await boton('Otros').click()
  await panel.evaluate((e) => { e.scrollTop = 1500 })
  const recibe = await boton('Decoración').evaluate((b) => {
    const c = b.getBoundingClientRect()
    return b.contains(document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2))
  })
  expect(recibe).toBe(true)
  await boton('Decoración').click()
  expect(await panel.evaluate((e) => e.scrollTop)).toBe(0)
  await expect(page.getByRole('region', { name: 'Decoración' })).toBeVisible()
})

test('al retroceder con Mayús+Tab, el foco no queda detrás de la cabecera fija', async ({ page }) => {
  await catalogo(page, 1280, 800)
  await page.locator('.panel-catalogo').getByRole('button', { name: 'Otros', exact: true }).click()
  await page.locator('.panel-catalogo__favorito').last().focus()
  const tapadas = []
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Shift+Tab')
    tapadas.push(await page.evaluate(() => document.activeElement!.getBoundingClientRect().top < document.querySelector('.panel-catalogo__cabecera')!.getBoundingClientRect().bottom))
  }
  expect(tapadas.filter(Boolean)).toHaveLength(0)
})
