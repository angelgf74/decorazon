import { expect, test } from '@playwright/test'

test.use({ hasTouch: true })

for (const [ancho, alto] of [[768, 1024], [1023, 768]] as const) {
  test(`en una tableta de ${ancho} × ${alto}, elegir un mueble no encoge la estancia: la ficha va bajo el plano`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto })
    await page.goto('/')
    await page.getByRole('button', { name: /Abrir una copia/ }).nth(1).click()
    const suelo = page.locator('.capa-planta polygon').first()
    const sofa = page.locator('[data-elemento] .capa-elementos__huella').first()
    const caja = async (l = suelo) => (await l.boundingBox())!
    await expect(suelo).toBeVisible()
    const antes = await caja()

    const s = await caja(sofa)
    await page.touchscreen.tap(s.x + s.width / 2, s.y + s.height / 2)
    const ficha = page.locator('.editor__derecha')
    await expect(ficha.getByRole('heading', { name: 'Sofá' })).toBeVisible()
    await page.waitForTimeout(300)
    expect((await caja()).width).toBeCloseTo(antes.width, 0)
    const plano = await caja(page.locator('.editor__lienzo')), f = await caja(ficha), elegido = await caja(sofa)
    expect(f.y).toBeGreaterThanOrEqual(plano.y + plano.height - 1)
    expect(f.width).toBeCloseTo(plano.width, 0)
    expect(elegido.y).toBeGreaterThan(plano.y)
    expect(elegido.y + elegido.height).toBeLessThan(plano.y + plano.height)
    // El catálogo sigue ahí, a toda la altura, y las medidas se ven sin desplazar la ficha.
    const catalogo = await caja(page.locator('.editor__izquierda'))
    expect(catalogo.y + catalogo.height).toBeCloseTo(f.y + f.height, 0)
    for (const medida of ['Ancho', 'Fondo', 'Alto', 'Giro']) await expect(ficha.getByLabel(medida)).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.lienzo__barra')).toBeInViewport({ ratio: 1 })
  })
}

test('desde 1024 px la ficha sigue en su columna, a la derecha', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/')
  await page.getByRole('button', { name: /Abrir una copia/ }).nth(1).click()
  await page.locator('[data-elemento] .capa-elementos__huella').first().click()
  // Sale un instante después de soltar y estrecha el plano: sin esperarla se mediría el plano de antes.
  await expect(page.locator('.editor__derecha')).toBeVisible()
  const plano = (await page.locator('.editor__lienzo').boundingBox())!, f = (await page.locator('.editor__derecha').boundingBox())!
  expect(f.x).toBeGreaterThanOrEqual(plano.x + plano.width - 1)
  expect(f.y).toBeCloseTo(plano.y, 0)
})

test('con una letra más ancha, la cabecera se recorta y no ensancha la página', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/')
  await page.getByRole('button', { name: /Abrir una copia/ }).nth(1).click()
  // La letra del sistema cambia de ancho con cada equipo: en Linux el texto del guardado ya no cabía.
  await page.addStyleTag({ content: '.barra { letter-spacing: 0.15em; }' })
  await expect(page.locator('.barra__guardado')).toHaveText('Guardado en este navegador')
  for (const zona of ['.barra', '.editor__cuerpo']) expect((await page.locator(zona).boundingBox())!.width, zona).toBe(768)
  await page.screenshot({ path: 'test-results/cabecera-768.png', clip: { x: 0, y: 0, width: 768, height: 120 } })
  const pasos = (await page.locator('.barra__centro').boundingBox())!, deshacer = (await page.getByRole('button', { name: 'Deshacer' }).boundingBox())!
  expect(deshacer.x).toBeGreaterThanOrEqual(pasos.x + pasos.width)
  await expect(page.getByRole('link', { name: 'Entrar' })).toBeInViewport({ ratio: 1 })
})
