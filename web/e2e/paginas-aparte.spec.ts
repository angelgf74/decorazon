import { expect, test } from '@playwright/test'

// Cuenta, Privacidad y Mis diseños no van en el arranque: se cargan al entrar o, antes, en segundo plano.
test.use({ serviceWorkers: 'block' })

const DE_CUENTA = /\/assets\/cuenta-[^/]*\.(js|css)$/

test('al entrar directamente, la página nunca se ve sin sus estilos', async ({ page }) => {
  await page.route(/\/assets\/cuenta-[^/]*\.css$/, async (ruta) => {
    await new Promise((r) => setTimeout(r, 800))
    await ruta.continue()
  })
  await page.goto('/entrar')
  const tarjeta = page.locator('.cuenta__tarjeta')
  await tarjeta.waitFor()
  expect(await tarjeta.evaluate((e) => getComputedStyle(e).maxWidth)).toBe('384px')
})

test('con la web ya abierta se cargan solas, y después se abren sin red', async ({ page, context }) => {
  const cuenta = page.waitForResponse(DE_CUENTA)
  const disenos = page.waitForResponse(/\/assets\/MisDisenos-[^/]*\.js$/)
  await page.goto('/')
  await Promise.all([cuenta, disenos])
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  // Ya cargada, sale en el mismo pintado que quita la anterior: entre las dos no hay ninguno en blanco.
  await page.evaluate(() => {
    const w = window as unknown as { blancos: number }
    w.blancos = 0
    new MutationObserver(() => { if (!document.querySelector('main')) w.blancos++ }).observe(document.getElementById('root')!, { childList: true, subtree: true })
  })
  await page.locator('.inicio__pie').getByRole('link', { name: 'Privacidad' }).click()
  await expect(page.locator('.cuenta__tarjeta')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { blancos: number }).blancos)).toBe(0)
})

test('si no se puede cargar, lo dice y el resto de la web sigue funcionando', async ({ page }) => {
  await page.route(DE_CUENTA, (ruta) => ruta.abort())
  await page.goto('/')
  await page.locator('.inicio__pie').getByRole('link', { name: 'Privacidad' }).click()
  await expect(page.getByText('No se pudo cargar la página. Vuelve a intentarlo.')).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Empezar a diseñar' })).toBeVisible()
})
