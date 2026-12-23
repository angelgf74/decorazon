import { expect, test, type Page } from '@playwright/test'

// Sin API: la petición se intercepta aquí y no sale del navegador. El envío de verdad, contra la API
// (que en Development nunca llega al buzón real), está en e2e/cuentas.

async function crearEstancia(page: Page) {
  await page.goto('/disenar')
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await expect(page.locator('.barra__guardado')).toBeVisible()
}

test('desde el editor sin cuenta: se escribe, se manda con el correo y da las gracias', async ({ page }) => {
  const enviadas: unknown[] = []
  await page.route((url) => url.pathname === '/sugerencias', async (ruta) => {
    enviadas.push(ruta.request().postDataJSON())
    await ruta.fulfill({ status: 204 })
  })
  await crearEstancia(page)

  await page.getByRole('button', { name: 'Más acciones' }).click()
  await page.getByRole('button', { name: 'Sugerencias' }).click()
  const dialogo = page.getByRole('dialog', { name: 'Envíanos una sugerencia' })
  await dialogo.getByLabel('De qué va').selectOption({ label: 'Algo que echo en falta' })
  await dialogo.getByLabel('Tu sugerencia').fill('Poder medir distancias entre muebles')
  await dialogo.getByLabel('Tu correo').fill('ana@ejemplo.test')
  await dialogo.getByRole('button', { name: 'Enviar' }).click()

  await expect(dialogo.getByText('Gracias. Hemos recibido tu sugerencia.')).toBeVisible()
  expect(enviadas).toEqual([{ texto: 'Poder medir distancias entre muebles', tipo: 'funcionalidad', correo: 'ana@ejemplo.test' }])
  await dialogo.getByRole('button', { name: 'Cerrar' }).click()
  await expect(dialogo).toBeHidden()
})

/** En un móvil la barra de arriba es una sola fila: las sugerencias y la cuenta van en «Más acciones». */
for (const ancho of [320, 360, 390]) {
  test(`en un móvil de ${ancho} px la barra es una fila y las sugerencias están en «Más acciones»`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 740 })
    await crearEstancia(page)

    const barra = page.locator('.barra')
    expect(await barra.evaluate((b) => b.clientHeight)).toBeLessThanOrEqual(60)
    for (const zona of ['.barra', '.editor__pestanas']) expect(await page.locator(zona).evaluate((z) => z.scrollWidth <= z.clientWidth), zona).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.locator('.barra__guardado')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Sugerencias' })).toHaveCount(0)

    await barra.getByRole('button', { name: 'Más acciones' }).click()
    await expect(barra.getByRole('button', { name: 'Entrar' })).toBeInViewport({ ratio: 1 })
    await barra.getByRole('button', { name: 'Sugerencias' }).click()
    await expect(page.getByRole('dialog', { name: 'Envíanos una sugerencia' })).toBeInViewport()
  })
}

test('en escritorio está en el menú "Más acciones" de la barra de arriba, y solo ahí', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await crearEstancia(page)

  await expect(page.getByRole('button', { name: 'Sugerencias' })).toHaveCount(0)
  await page.locator('.barra').getByRole('button', { name: 'Más acciones' }).click()
  await expect(page.locator('.barra').getByRole('button', { name: 'Sugerencias' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sugerencias' })).toHaveCount(1)
  // La cuenta ya está en la barra: en el menú sobraría.
  await expect(page.locator('.menu__cuenta')).toBeHidden()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('button', { name: 'Sugerencias' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.menu__opcion').first()).toBeFocused()
})
