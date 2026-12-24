import type { Page } from '@playwright/test'

/**
 * Suelta un tipo del catálogo sobre el último mueble del plano, para empezar con un conflicto: pulsarlo ya no sirve, porque
 * busca un sitio libre (plan 40).
 */
export async function ponerEncima(page: Page, nombre: RegExp): Promise<void> {
  const svg = page.locator('.lienzo__svg')
  const plano = (await svg.boundingBox())!, debajo = (await page.locator('[data-elemento] .capa-elementos__huella').last().boundingBox())!
  await page.locator('.panel-catalogo').getByRole('button', { name: nombre }).first().dragTo(svg, {
    targetPosition: { x: debajo.x + debajo.width / 2 - plano.x, y: debajo.y + debajo.height / 2 - plano.y },
  })
}
