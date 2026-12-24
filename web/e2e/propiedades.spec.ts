import { expect, test, type Page } from '@playwright/test'

/** Un dormitorio de 400 × 330 vacío, en el paso 2. */
async function dormitorio(page: Page, width: number, height: number) {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/disenar')
  await page.getByRole('radio', { name: 'Dormitorio' }).check()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await page.getByRole('button', { name: '2 Amueblar' }).click()
  // Cada sistema trae su letra: aquí, la misma en todos.
  await page.addStyleTag({ content: 'body, button, select, input { font-family: Arial, "Liberation Sans" }' })
  await page.setViewportSize({ width, height })
}

/** Añade un mueble, que queda seleccionado; en el móvil abre además lo plegado de su ficha. */
async function poner(page: Page, tipo: string) {
  const movil = page.viewportSize()!.width < 768
  if (movil) await page.locator('.editor__pestanas').getByRole('button', { name: 'Amueblar' }).click()
  await page.getByRole('searchbox').fill(tipo === 'sofa' ? 'sofá' : tipo)
  await page.locator(`.panel-catalogo__tarjeta[data-tipo="${tipo}"] .panel-catalogo__tipo`).click()
  await expect(page.locator('.panel-propiedades .campo-numero').first()).toBeVisible()
  if (movil && !(await page.locator('.panel__resto').isVisible())) await page.locator('.panel__mas').click()
}

const TAMANOS = [[320, 568], [390, 844], [768, 1024], [1024, 768], [1280, 800]] as const
const MUEBLES = ['cama', 'sofa', 'escritorio']

function caben(conDedo: boolean) {
  for (const [ancho, alto] of TAMANOS) {
    test(`a ${ancho} px las opciones caben enteras${conDedo && ancho >= 1024 ? '' : ' y las muestras, en una fila'}`, async ({ page }) => {
      await dormitorio(page, ancho, alto)
      for (const tipo of MUEBLES) {
        await poner(page, tipo)
        const m = await page.evaluate(() => {
          const caja = (e: Element) => e.getBoundingClientRect()
          const panel = caja(document.querySelector('.panel-propiedades')!)
          const filas = [...document.querySelectorAll('.panel__resto .selector-color__fila')].map((f) => [...f.querySelectorAll('button, input')].map(caja))
          const botones = [...document.querySelectorAll<HTMLElement>('.opciones button')]
          return {
            opciones: botones.length,
            cortadas: botones.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent),
            altoOpcion: Math.min(...botones.map((b) => caja(b).height)),
            lineas: filas.map((f) => new Set(f.map((c) => Math.round(c.y))).size),
            muestra: Math.min(...filas.flat().flatMap((c) => [c.width, c.height])),
            fuera: filas.flat().filter((c) => c.right > panel.right + 1).length,
          }
        })
        expect(m.opciones, tipo).toBeGreaterThan(1)
        expect(m.cortadas, tipo).toEqual([])
        expect(m.fuera, tipo).toBe(0)
        // Con el dedo, siete muestras de 36 px piden 288, y en la columna de una pantalla táctil ancha hay 271 o menos: van en dos filas.
        if (!(conDedo && ancho >= 1024)) expect(m.lineas, tipo).toEqual([1, 1])
        expect(m.muestra, tipo).toBeGreaterThanOrEqual(conDedo ? 36 : 28)
        if (conDedo) expect(m.altoOpcion, tipo).toBeGreaterThanOrEqual(44)
      }
    })
  }
}

test.describe('con ratón', () => {
  caben(false)

  for (const [ancho, alto] of [[1024, 768], [1280, 800]] as const) {
    test(`a ${ancho} × ${alto}, los colores se ven sin bajar`, async ({ page }) => {
      await dormitorio(page, ancho, alto)
      for (const tipo of MUEBLES) {
        await poner(page, tipo)
        const { fin, panel, bajado } = await page.evaluate(() => {
          const d = document.querySelector('.editor__derecha')!
          return { fin: [...d.querySelectorAll('.selector-color__fila')].at(-1)!.getBoundingClientRect().bottom, panel: d.getBoundingClientRect().bottom, bajado: d.scrollTop }
        })
        expect(bajado).toBe(0)
        expect(fin, tipo).toBeLessThanOrEqual(panel)
      }
    })
  }

  for (const [ancho, alto] of [[1280, 800], [320, 568]] as const) {
    test(`a ${ancho} px, el rango de una medida sale al entrar en su campo, entero`, async ({ page }) => {
      await dormitorio(page, ancho, alto)
      await poner(page, 'cama')
      for (const [etiqueta, rango] of [['Ancho', '80–220 cm'], ['Giro', '0–359 °']] as const) {
        const campo = page.getByLabel(etiqueta, { exact: true }), ayuda = page.locator('.panel-propiedades').getByText(rango, { exact: true })
        await expect(ayuda).toBeHidden()
        await expect(campo).toHaveAccessibleDescription(rango)
        // Con un clic: `focus()` desplaza el panel y un toque no.
        await campo.click()
        await expect(ayuda).toBeInViewport({ ratio: 1 })
        expect(await ayuda.evaluate((e: HTMLElement) => {
          // No recibe toques, para no tragarse los de lo que tapa: aquí sí, solo para saber que nada la cubre.
          e.style.pointerEvents = 'auto'
          const c = e.getBoundingClientRect()
          return [c.left + 2, c.right - 2].every((x) => document.elementFromPoint(x, c.y + c.height / 2) === e)
        })).toBe(true)
        await campo.blur()
        await expect(ayuda).toBeHidden()
      }
    })
  }

  test('la ayuda para pegar las medidas de una tienda está siempre a la vista', async ({ page }) => {
    await dormitorio(page, 1280, 800)
    await poner(page, 'cama')
    await page.getByRole('button', { name: 'Es de una tienda' }).click()
    await expect(page.getByText(/^Por ejemplo/)).toBeVisible()
  })

  for (const [ancho, alto] of [[390, 844], [1024, 768]] as const) {
    test(`a ${ancho} px, un producto de tienda se guarda desde su enlace sin abrir lo plegado`, async ({ page }) => {
      await dormitorio(page, 1280, 800)
      await poner(page, 'cama')
      await page.setViewportSize({ width: ancho, height: alto })
      const mas = page.locator('.panel__mas')
      if (await mas.isVisible()) await mas.click()
      await page.getByRole('button', { name: 'Es de una tienda' }).click()
      const formulario = page.locator('form.producto-tienda')
      const desborde = () => page.locator('.editor__derecha').evaluate((d) => d.scrollWidth - d.clientWidth)
      await formulario.getByLabel('Enlace').fill('https://www.mueblesgarcia.es/123')
      await formulario.getByLabel('Nombre del producto').fill('Cama Roma')
      await expect(formulario.getByLabel('Tienda')).toHaveValue('mueblesgarcia.es')
      await expect(formulario.getByLabel('Precio (€)')).toBeHidden()
      expect(await desborde()).toBe(0)
      const plegado = formulario.getByRole('button', { name: 'Referencia, precio y fecha' })
      await plegado.click()
      await expect(formulario.getByLabel('Precio (€)')).toBeVisible()
      expect(await desborde()).toBe(0)
      await plegado.click()
      await formulario.getByRole('button', { name: 'Guardar' }).click()
      await expect(page.getByRole('heading', { name: 'Cama Roma' })).toBeVisible()
      await expect(page.locator('.producto-tienda__ficha')).toContainText('mueblesgarcia.es')
    })
  }

  test('a 390 px, el rango de una viga no desborda la ficha', async ({ page }) => {
    await dormitorio(page, 1280, 800)
    await page.getByRole('button', { name: '1 Estancia' }).click()
    await page.getByRole('button', { name: 'Añadir viga' }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    for (const campo of await page.locator('.panel-propiedades .campo-numero input').all()) {
      await campo.click()
      expect(await page.locator('.editor__derecha').evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0)
    }
  })

  test('a 768 px la unidad va al final del campo', async ({ page }) => {
    await dormitorio(page, 768, 1024)
    await poner(page, 'cama')
    const hueco = await page.locator('.panel-propiedades .campo-numero').first().evaluate((c) =>
      c.querySelector('input')!.getBoundingClientRect().right - c.querySelector('.campo-numero__unidad')!.getBoundingClientRect().right)
    expect(hueco).toBeGreaterThan(0)
    expect(hueco).toBeLessThan(16)
  })

  test('en la puerta más ancha de textos, las opciones caben a 1024 px', async ({ page }) => {
    await dormitorio(page, 1024, 768)
    await page.getByRole('button', { name: '1 Estancia' }).click()
    await page.getByRole('button', { name: 'Añadir puerta' }).click()
    await expect(page.getByRole('group', { name: 'Sentido' })).toBeVisible()
    expect(await page.locator('.opciones button').evaluateAll((l) => l.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent))).toEqual([])
  })

  test('una flecha tras elegir una opción mueve el mueble y no cambia la opción', async ({ page }) => {
    await dormitorio(page, 1280, 800)
    await poner(page, 'sofa')
    const dos = page.getByRole('group', { name: 'Plazas' }).getByRole('button', { name: '2' })
    await dos.click()
    const huella = page.locator('[data-elemento] .capa-elementos__huella').first(), antes = (await huella.boundingBox())!.x
    await page.keyboard.press('Shift+ArrowRight')
    await expect.poll(async () => (await huella.boundingBox())!.x).toBeGreaterThan(antes + 5)
    await expect(dos).toHaveAttribute('aria-pressed', 'true')
  })
})

test.describe('con el dedo', () => {
  test.use({ hasTouch: true })
  caben(true)

  test('a 320 px, tocar la última medida de la ficha recién abierta deja su rango a la vista', async ({ page }) => {
    await dormitorio(page, 320, 568)
    await poner(page, 'cama')
    await page.locator('.panel__mas').click()
    await page.locator('.editor__derecha').evaluate((d) => { d.scrollTop = 0 })
    const c = (await page.getByLabel('Giro', { exact: true }).boundingBox())!
    await page.touchscreen.tap(c.x + 20, c.y + 10)
    await expect(page.getByLabel('Giro', { exact: true })).toBeFocused()
    const { fin, hoja } = await page.locator('.panel-propiedades').getByText('0–359 °', { exact: true }).evaluate((e) =>
      ({ fin: e.getBoundingClientRect().bottom, hoja: e.closest('.editor__derecha')!.getBoundingClientRect().bottom }))
    expect(fin).toBeLessThanOrEqual(hoja)
  })

  test('con el rango a la vista, un toque en lo que tapa llega a su botón', async ({ page }) => {
    await dormitorio(page, 390, 844)
    await poner(page, 'cama')
    const mas = page.locator('.panel__mas')
    await expect(mas).toHaveAttribute('aria-expanded', 'true')
    await page.getByLabel('Ancho', { exact: true }).tap()
    const c = (await mas.boundingBox())!
    await page.touchscreen.tap(c.x + 20, c.y + 4)
    await expect(mas).toHaveAttribute('aria-expanded', 'false')
  })
})
