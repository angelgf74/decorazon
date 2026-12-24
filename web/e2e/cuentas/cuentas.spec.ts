import { expect, test, type Page } from '@playwright/test'
import { enlaceDelUltimoCorreo } from './correo'
import { conectarMcp, URL_DEL_MCP } from './mcp'

// Una cuenta por ejecución, que las pruebas recorren en orden hasta borrarla.
const correo = `e2e-${Date.now()}@ejemplo.test`
const contrasena = 'contraseña-de-prueba-1'
const contrasenaNueva = 'contraseña-de-prueba-2'
let idDiseno = ''
// El token de Mi cuenta: se genera, lo usan la API y el MCP, y se revoca.
let token = ''

test.describe.configure({ mode: 'serial' })

const indicador = (page: Page) => page.locator('.barra__guardado')
const armario = (page: Page) => page.locator('[data-elemento]').first()
const tokensDeAcceso = (page: Page) => page.getByRole('region', { name: 'Tokens de acceso' })

async function entrar(page: Page, clave: string) {
  await page.goto('/entrar')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña', { exact: true }).fill(clave)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
}

async function abrirDiseno(page: Page) {
  await page.goto(`/disenos/${idDiseno}`)
  await expect(indicador(page)).toHaveText('Guardado')
  await expect(page.locator('[data-elemento]')).toHaveCount(1)
}

/** Arrastra el armario hasta esa fracción de la caja del suelo. */
async function moverArmario(page: Page, fx: number, fy: number) {
  const suelo = (await page.locator('.capa-planta polygon').first().boundingBox())!
  const origen = (await armario(page).boundingBox())!
  const desde = { x: origen.x + origen.width / 2, y: origen.y + origen.height / 2 }
  await page.mouse.move(desde.x, desde.y)
  await page.mouse.down()
  await page.mouse.move(desde.x + 10, desde.y + 10, { steps: 5 })
  await page.mouse.move(suelo.x + suelo.width * fx, suelo.y + suelo.height * fy, { steps: 30 })
  await page.mouse.up()
}

type Punto = { x: number; y: number }

/**
 * Centro del armario en píxeles, siempre sin selección: arrastrarlo lo selecciona y abre el panel derecho, que estrecha el
 * plano y lo reencuadra; recargar lo deja sin selección. Medir en los dos estados daría distintos píxeles para el mismo sitio.
 */
async function centroDelArmario(page: Page): Promise<Punto> {
  await page.keyboard.press('Escape')
  await expect(page.locator('.editor__derecha--oculta')).toHaveCount(1)
  const caja = (await armario(page).boundingBox())!
  return { x: caja.x + caja.width / 2, y: caja.y + caja.height / 2 }
}

/** Píxeles entre el armario y ese punto: el halo de la selección y el redondeo a 2 decimales mueven alguno. */
async function distanciaDelArmarioA(page: Page, p: Punto) {
  const c = await centroDelArmario(page)
  return Math.hypot(c.x - p.x, c.y - p.y)
}

async function esperarGuardadoEnServidor(page: Page) {
  await expect(indicador(page)).toHaveText('Guardando…')
  await expect(indicador(page)).toHaveText('Guardado')
}

// El build de los e2e es de producción y leería el sitio de .env.production: sin vaciarlo, cada ejecución contaría
// visitas en la analítica real.
test('la analítica no se carga en los e2e', async ({ page }) => {
  const peticiones: string[] = []
  page.on('request', (r) => { if (r.url().includes('webanalytics')) peticiones.push(r.url()) })
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Empezar a diseñar' })).toBeVisible()
  await expect(page.locator('script[data-site-id]')).toHaveCount(0)
  expect(peticiones).toEqual([])
})

test('diseñar sin cuenta, registrarse y seguir en el editor con el diseño ya en la cuenta', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Empezar a diseñar' }).click()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  await page.getByRole('button', { name: '2 Amueblar' }).click()
  await page.getByRole('button', { name: /^Armario(?! de espejo| esquinero)/ }).click()
  await expect(page.locator('[data-elemento]')).toHaveCount(1)

  await page.getByRole('link', { name: 'Guardar', exact: true }).click()
  await expect(page.getByText('Tu diseño actual se guardará en tu cuenta')).toBeVisible()
  await page.getByLabel('Correo').fill(correo)
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('status')).toBeVisible()

  await page.goto(await enlaceDelUltimoCorreo(correo, '/registro/confirmar'))
  await page.getByLabel('Nombre').fill('Prueba E2E')
  await page.getByLabel('Contraseña', { exact: true }).fill(contrasena)
  await page.getByLabel('Repite la contraseña').fill(contrasena)
  await page.getByRole('button', { name: 'Crear la cuenta' }).click()
  // Sin pasar por «Entrar», y sin preguntar si guardar el diseño anónimo: viajó con el registro.
  await expect(page).toHaveURL(/\/disenos\/[0-9a-f-]+$/)
  await expect(page.getByText(`Cuenta creada. Has entrado como ${correo}.`)).toBeVisible()
  await expect(indicador(page)).toHaveText('Guardado')
  await expect(page.locator('[data-elemento]')).toHaveCount(1)
  await expect(page.getByText('¿Guardar este diseño en tu cuenta?')).toHaveCount(0)

  await page.goto('/disenos')
  const fila = page.locator('.disenos__fila').filter({ hasText: 'Mi primer diseño' })
  await expect(fila).toHaveCount(1)
  await fila.getByRole('button', { name: 'Abrir' }).click()
  await expect(page).toHaveURL(/\/disenos\/[0-9a-f-]+$/)
  await expect(page.locator('[data-elemento]')).toHaveCount(1)
  idDiseno = new URL(page.url()).pathname.split('/').at(-1)!
})

test('abrir el enlace del alta en otro dispositivo también lleva al diseño', async ({ page, browser }) => {
  const otroCorreo = `e2e-movil-${Date.now()}@ejemplo.test`
  await page.goto('/')
  await page.getByRole('link', { name: 'Empezar a diseñar' }).click()
  await page.getByRole('button', { name: 'Crear estancia' }).click()
  // Una estancia sin muebles no viaja con el registro.
  await page.getByRole('button', { name: '2 Amueblar' }).click()
  await page.getByRole('button', { name: /^Armario(?! de espejo| esquinero)/ }).click()
  await page.getByRole('link', { name: 'Guardar', exact: true }).click()
  await page.getByLabel('Correo').fill(otroCorreo)
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('status')).toBeVisible()

  const movil = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: 'e2e/estado-sin-guia.json' })
  const p = await movil.newPage()
  await p.goto(await enlaceDelUltimoCorreo(otroCorreo, '/registro/confirmar'))
  await p.getByLabel('Nombre').fill('Otro dispositivo')
  await p.getByLabel('Contraseña', { exact: true }).fill(contrasena)
  await p.getByLabel('Repite la contraseña').fill(contrasena)
  await p.getByRole('button', { name: 'Crear la cuenta' }).click()
  await expect(p).toHaveURL(/\/disenos\/[0-9a-f-]+$/)
  await expect(p.getByText(`Has entrado como ${otroCorreo}`)).toBeVisible()
  await expect(p.locator('.lienzo__svg')).toBeVisible()
  await movil.close()
})

test('lo movido se guarda solo en el servidor y sigue ahí al recargar', async ({ page }) => {
  await entrar(page, contrasena)
  await expect(page).toHaveURL(/\/disenos$/)
  await abrirDiseno(page)
  const antes = await centroDelArmario(page)

  // El guardado rehace la vista previa en segundo plano (la 3D con SwiftShader) y la sube: es la miniatura de Mis diseños.
  const subida = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/vista-previa'), { timeout: 30_000 })
  await moverArmario(page, 0.8, 0.8)
  await esperarGuardadoEnServidor(page)
  const movido = await centroDelArmario(page)
  expect(Math.hypot(movido.x - antes.x, movido.y - antes.y)).toBeGreaterThan(100)
  expect((await subida).status()).toBe(204)
  await page.goto('/disenos')
  const fila = page.locator('.disenos__fila').filter({ hasText: 'Mi primer diseño' })
  await expect(fila.locator('.disenos__miniatura img')).toBeVisible({ timeout: 15_000 })
  await fila.getByRole('button', { name: 'Abrir' }).click()
  await expect(page).toHaveURL(/\/disenos\/[0-9a-f-]+$/)

  await page.reload()
  await expect(indicador(page)).toHaveText('Guardado')
  await expect.poll(() => distanciaDelArmarioA(page, movido)).toBeLessThan(3)
})

test('en un móvil de 320 px, con un nombre largo y un guardado que falla, la barra sigue en una fila', async ({ page }) => {
  await entrar(page, contrasena)
  await expect(page).toHaveURL(/\/disenos$/)
  await page.setViewportSize({ width: 320, height: 640 })
  await abrirDiseno(page)
  const nombre = page.getByLabel('Nombre del diseño')
  const guardar = async (texto: string) => { await nombre.fill(texto); await nombre.press('Enter') }
  await page.route('**/disenos/*', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500 }) : r.continue()))
  await guardar('Salón de casa de los abuelos con el sofá nuevo y dos butacas')
  await expect(indicador(page)).toHaveText('No se pudo guardar')
  await expect(indicador(page)).toBeInViewport({ ratio: 1 })
  await expect(nombre).toBeInViewport({ ratio: 1 })
  expect((await nombre.boundingBox())!.width).toBeGreaterThan(80)
  expect(await page.locator('.barra').evaluate((b) => b.clientHeight)).toBeLessThanOrEqual(60)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // Los demás tests lo buscan por su nombre.
  await page.unroute('**/disenos/*')
  await guardar('Mi primer diseño')
  await expect(indicador(page)).toHaveText('Guardado')
})

// La API corre en Development, que nunca entrega al buzón real: la sugerencia va a su log.
test('sugerencias: con sesión no pide correo; sin ella, desde el inicio, sí', async ({ page, browser }) => {
  await entrar(page, contrasena)
  await expect(page).toHaveURL(/\/disenos$/)
  await abrirDiseno(page)
  await page.getByRole('button', { name: 'Más acciones' }).click()
  await page.getByRole('button', { name: 'Sugerencias' }).click()
  const conCuenta = page.getByRole('dialog', { name: 'Envíanos una sugerencia' })
  await expect(conCuenta.getByText(`Te responderemos a ${correo}.`)).toBeVisible()
  await expect(conCuenta.getByLabel('Tu correo')).toHaveCount(0)
  await conCuenta.getByLabel('Tu sugerencia').fill('Con sesión: más tipos de cocina')
  await conCuenta.getByRole('button', { name: 'Enviar' }).click()
  await expect(conCuenta.getByText('Gracias. Hemos recibido tu sugerencia.')).toBeVisible()

  // Otra persona, sin sesión ni nada en su navegador.
  const invitado = await browser.newContext()
  const anonimo = await invitado.newPage()
  await anonimo.goto('/')
  await anonimo.locator('.inicio__pie').getByRole('button', { name: 'Sugerencias' }).click()
  const sinCuenta = anonimo.getByRole('dialog', { name: 'Envíanos una sugerencia' })
  await sinCuenta.getByLabel('De qué va').selectOption({ label: 'Una pregunta' })
  await sinCuenta.getByLabel('Tu sugerencia').fill('Sin sesión: ¿se puede exportar a PDF?')
  await sinCuenta.getByLabel('Tu correo').fill('anonimo@ejemplo.test')
  await sinCuenta.getByRole('button', { name: 'Enviar' }).click()
  await expect(sinCuenta.getByText('Gracias. Hemos recibido tu sugerencia.')).toBeVisible()
  await invitado.close()
})

test('dos pestañas: la segunda ve el aviso y recarga la versión de la primera', async ({ page, context }) => {
  await entrar(page, contrasena)
  await expect(page).toHaveURL(/\/disenos$/)
  await abrirDiseno(page)
  const otra = await context.newPage()
  await abrirDiseno(otra)

  await moverArmario(page, 0.25, 0.25)
  await esperarGuardadoEnServidor(page)
  const deLaPrimera = await centroDelArmario(page)

  await moverArmario(otra, 0.75, 0.25)
  await expect(otra.getByText(/^Este diseño se ha guardado desde otro sitio/)).toBeVisible()
  await otra.getByRole('button', { name: 'Recargar la versión guardada' }).click()
  await expect(indicador(otra)).toHaveText('Guardado')
  await expect.poll(() => distanciaDelArmarioA(otra, deLaPrimera)).toBeLessThan(3)
})

test('contraseña olvidada: el enlace del correo permite elegir otra y entrar con ella', async ({ page }) => {
  await page.goto('/entrar')
  await page.getByRole('link', { name: '¿Has olvidado la contraseña?' }).click()
  await expect(page.getByRole('heading', { name: 'Contraseña olvidada' })).toBeVisible()
  await page.getByLabel('Correo').fill(correo)
  await page.getByRole('button', { name: 'Enviar enlace' }).click()
  await expect(page.getByRole('status')).toBeVisible()

  await page.goto(await enlaceDelUltimoCorreo(correo, '/contrasena/restablecer'))
  await page.getByLabel('Contraseña nueva').fill(contrasenaNueva)
  await page.getByLabel('Repite la contraseña').fill(contrasenaNueva)
  await page.getByRole('button', { name: 'Cambiar la contraseña' }).click()
  await expect(page).toHaveURL(/\/entrar$/)

  await entrar(page, contrasenaNueva)
  await expect(page).toHaveURL(/\/disenos$/)
  await expect(page.locator('.disenos__fila').filter({ hasText: 'Mi primer diseño' })).toHaveCount(1)
})

test('compartir: el enlace se abre sin sesión, enseña el diseño y deja copiarlo; al retirarlo deja de funcionar', async ({ page, browser }) => {
  await entrar(page, contrasenaNueva)
  await expect(page).toHaveURL(/\/disenos$/)
  const fila = page.locator('.disenos__fila').filter({ hasText: 'Mi primer diseño' })
  await fila.getByRole('button', { name: 'Compartir' }).click()
  const dialogo = page.getByRole('dialog', { name: 'Compartir «Mi primer diseño»' })
  await dialogo.getByRole('button', { name: 'Crear enlace' }).click()
  const enlace = await dialogo.getByLabel('Enlace').inputValue()
  expect(enlace).toMatch(/^http:\/\/localhost:5322\/compartido\/[A-Za-z0-9_-]+$/)
  await expect(fila.getByText('Compartido')).toBeVisible()

  // Otra persona, sin sesión ni nada en su navegador.
  const invitado = await browser.newContext()
  const suya = await invitado.newPage()
  await suya.goto(enlace)
  await expect(suya.getByRole('heading', { level: 1, name: 'Mi primer diseño' })).toBeVisible()
  await expect(suya.getByRole('img', { name: 'Plano' }).locator('[data-elemento]')).toHaveCount(1)
  await expect(suya.getByRole('table')).toContainText('Armario')
  await suya.getByRole('button', { name: 'Hacer una copia' }).click()
  await expect(suya).toHaveURL(/\/disenar$/)
  await expect(suya.locator('[data-elemento]')).toHaveCount(1)

  await dialogo.getByRole('button', { name: 'Dejar de compartir' }).click()
  await dialogo.getByRole('button', { name: 'Sí, dejar de compartir' }).click()
  await expect(fila.getByText('Compartido')).toHaveCount(0)
  await suya.goto(enlace)
  await expect(suya.getByRole('heading', { name: 'Este enlace ya no funciona' })).toBeVisible()
  await invitado.close()
})

test('compartir desde el editor: crea el enlace del diseño abierto y Mis diseños lo marca', async ({ page, browser }) => {
  await entrar(page, contrasenaNueva)
  const fila = page.locator('.disenos__fila').filter({ hasText: 'Mi primer diseño' })
  await fila.getByRole('button', { name: 'Abrir' }).click()
  const mas = page.getByRole('button', { name: 'Más acciones' })
  await mas.click()
  await page.getByRole('button', { name: 'Compartir', exact: true }).click()
  const dialogo = page.getByRole('dialog', { name: 'Compartir «Mi primer diseño»' })
  await dialogo.getByRole('button', { name: 'Crear enlace' }).click()
  const enlace = await dialogo.getByLabel('Enlace').inputValue()
  await dialogo.getByRole('button', { name: 'Cerrar' }).click()
  await expect(dialogo).toHaveCount(0)
  await expect(mas).toBeFocused()

  const invitado = await browser.newContext()
  const suya = await invitado.newPage()
  await suya.goto(enlace)
  await expect(suya.getByRole('heading', { level: 1, name: 'Mi primer diseño' })).toBeVisible()
  await invitado.close()

  await page.goto('/disenos')
  await expect(fila.getByText('Compartido')).toBeVisible()
  // Queda como estaba para las pruebas que siguen.
  await fila.getByRole('button', { name: 'Compartir' }).click()
  await dialogo.getByRole('button', { name: 'Dejar de compartir' }).click()
  await dialogo.getByRole('button', { name: 'Sí, dejar de compartir' }).click()
  await expect(fila.getByText('Compartido')).toHaveCount(0)
})

// Un programa que llama a la API con un token de Mi cuenta, no con la sesión de la web. Estas tres pruebas van después
// de la contraseña olvidada (cambiarla o restablecerla borra los tokens) y antes de borrar la cuenta: la primera genera
// el token, la segunda lo usa por MCP y la tercera lo revoca.
test('tokens de acceso: el generado en Mi cuenta llama a la API y no sale de su alcance', async ({ page, request }) => {
  await entrar(page, contrasenaNueva)
  await expect(page).toHaveURL(/\/disenos$/)
  await page.goto('/cuenta')
  const seccion = tokensDeAcceso(page)
  await expect(seccion.getByText('Aún no has generado ningún token.')).toBeVisible()
  await seccion.getByLabel('Nombre del token').fill('Recorrido E2E')
  await seccion.getByLabel('Caducidad').selectOption({ label: '30 días' })
  await seccion.getByLabel('Tu contraseña actual').fill(contrasenaNueva)
  await seccion.getByRole('button', { name: 'Generar token' }).click()
  token = await seccion.getByLabel('Tu token', { exact: true }).inputValue()
  expect(token).toMatch(/^dcz_[A-Za-z0-9_-]{43}$/)
  // «Cómo conectar un agente» da el comando de Claude Code con el token recién creado y el MCP de esta prueba.
  await expect(seccion.getByRole('heading', { name: 'Cómo conectar un agente' })).toBeVisible()
  await expect(seccion.getByText(/^claude mcp add /)).toHaveText(
    `claude mcp add --transport http decorazon ${URL_DEL_MCP} --header "Authorization: Bearer ${token}"`,
  )
  await expect(seccion.getByRole('button', { name: 'Copiar el comando' })).toBeVisible()
  const headers = { Authorization: `Bearer ${token}` }

  const disenos = await request.get('http://localhost:5320/disenos', { headers })
  expect(disenos.status()).toBe(200)
  expect(((await disenos.json()) as { nombre: string }[]).map((d) => d.nombre)).toContain('Mi primer diseño')
  // Con la contraseña buena, con sesión sería un 204: el 403 es el alcance del token, no un error del cuerpo.
  const cambio = await request.post('http://localhost:5320/cuentas/contrasena', {
    headers,
    data: { actual: contrasenaNueva, nueva: 'contraseña-de-prueba-3' },
  })
  expect(cambio.status()).toBe(403)
})

/** Lo que haría un agente con el token: buscar el sofá en el catálogo, crear el salón, amueblarlo, ponerle puerta y compartirlo. */
async function salonPorMcp(nombre: string) {
  const mcp = await conectarMcp(token)
  try {
    const { tipos } = await mcp.llamar<{ tipos: { id: string; nombre: string }[] }>('buscar_en_catalogo', { texto: 'sofa', tipoEstancia: 'salon' })
    const tipoSofa = tipos.find((t) => t.nombre === 'Sofá')
    expect(tipoSofa, 'buscar_en_catalogo no trae «Sofá»').toBeDefined()
    const diseno = await mcp.llamar<{ id: string; abrirEnLaWeb: string }>('crear_diseno', { nombre, tipoEstancia: 'salon', ancho: 400, largo: 300, alto: 250 })
    const { elemento } = await mcp.llamar<{ elemento: { id: string } }>('anadir_elemento', { disenoId: diseno.id, tipo: tipoSofa!.id, x: 200, y: 150 })
    const { abertura } = await mcp.llamar<{ abertura: { id: string } }>('anadir_abertura', { disenoId: diseno.id, tipo: 'puerta', pared: 0 })
    const { url } = await mcp.llamar<{ url: string }>('compartir_diseno', { id: diseno.id })
    return { diseno, sofa: elemento, puerta: abertura, enlace: url }
  } finally {
    await mcp.cerrar()
  }
}

// Un agente con ese token, por el servidor MCP (el cliente oficial del SDK): lo que hace se ve en la web.
test('MCP: con el token, un agente crea, amuebla y comparte un diseño, y la web lo enseña', async ({ page, browser }) => {
  const nombre = 'Salón del agente'
  const { diseno, sofa, puerta, enlace } = await salonPorMcp(nombre)
  expect(enlace).toMatch(/^http:\/\/localhost:5322\/compartido\/[A-Za-z0-9_-]+$/)

  await entrar(page, contrasenaNueva)
  await expect(page).toHaveURL(/\/disenos$/)
  const fila = page.locator('.disenos__fila').filter({ hasText: nombre })
  await expect(fila).toHaveCount(1)
  await expect(fila.getByText('Compartido')).toBeVisible()
  await fila.getByRole('button', { name: 'Abrir' }).click()
  await expect(page).toHaveURL(diseno.abrirEnLaWeb)
  await expect(indicador(page)).toHaveText('Guardado')
  await expect(page.locator('[data-elemento]')).toHaveCount(1)
  await expect(page.locator(`[data-elemento="${sofa.id}"]`)).toHaveCount(1)
  await expect(page.locator(`[data-abertura="${puerta.id}"]`)).toHaveCount(1)

  // Otra persona, sin sesión ni nada en su navegador, con la dirección que dio el MCP.
  const invitado = await browser.newContext()
  const suya = await invitado.newPage()
  await suya.goto(enlace)
  await expect(suya.getByRole('heading', { level: 1, name: nombre })).toBeVisible()
  const plano = suya.getByRole('img', { name: 'Plano' })
  await expect(plano.locator(`[data-elemento="${sofa.id}"]`)).toHaveCount(1)
  await expect(plano.locator(`[data-abertura="${puerta.id}"]`)).toHaveCount(1)
  await expect(suya.getByRole('table')).toContainText('Sofá')
  await invitado.close()
})

test('tokens de acceso: al revocarlo deja de valer, en la API y en el MCP', async ({ page, request }) => {
  await entrar(page, contrasenaNueva)
  await expect(page).toHaveURL(/\/disenos$/)
  await page.goto('/cuenta')
  const seccion = tokensDeAcceso(page)
  await seccion.getByRole('button', { name: 'Revocar el token Recorrido E2E' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revocar', exact: true }).click()
  await expect(seccion.getByRole('list', { name: 'Tus tokens' })).toHaveCount(0)
  await expect(seccion.getByText('Aún no has generado ningún token.')).toBeVisible()
  expect((await request.get('http://localhost:5320/disenos', { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(401)
  // El MCP comprueba el token con la API en cada petición: ya en el saludo, 401.
  await expect(conectarMcp(token)).rejects.toMatchObject({ status: 401 })
})

test('borrar la cuenta vuelve al inicio y ya no se puede entrar con ella', async ({ page }) => {
  await entrar(page, contrasenaNueva)
  await expect(page).toHaveURL(/\/disenos$/)
  await page.goto('/cuenta')
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click()
  // En el diálogo: la sección de tokens tiene otro campo, «Tu contraseña actual».
  await page.getByRole('dialog').getByLabel('Tu contraseña').fill(contrasenaNueva)
  await page.getByRole('button', { name: 'Borrar la cuenta' }).click()
  await expect(page).toHaveURL(/:5322\/$/)
  await expect(page.getByText('Tu cuenta se ha borrado.')).toBeVisible()

  await entrar(page, contrasenaNueva)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/entrar$/)
})
