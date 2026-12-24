# Plan 38: catálogo en pestañas

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que el catálogo enseñe un grupo cada vez, con cuatro pestañas fijas (la estancia, Decoración, Otros y Favoritos), y que el buscador encuentre cualquier mueble esté en la pestaña que esté.

**Architecture:** `PanelCatalogo` sustituye los chips opcionales por una pestaña siempre elegida, guardada por clave y no por título. Buscar es un modo aparte: con texto, se ven los resultados de todo el catálogo y ninguna pestaña está pulsada. Buscador y pestañas comparten la cabecera fija del panel. Escritorio y móvil usan el mismo DOM.

**Tech Stack:** React 19, CSS, Vitest + Testing Library (jsdom), Playwright. Sin dependencias nuevas.

**Spec:** diseño «Decorazon: rediseño del editor», <https://claude.ai/artifact/JymSGQKd8CiSUtpRVCQkFr> (privado de Angel), láminas «Editor: mueble seleccionado» y «Móvil: catálogo». Este plan recoge de él lo necesario. Fuera de alcance: tarjetas sin borde y con miniatura más alta, fondo blanco del panel, propiedades y colores.

## Diagnóstico

Hoy el catálogo es una lista de 59 muebles seguidos (más los repetidos en Favoritos y Usados hace poco), con chips que filtran si se pulsan. Medido el 23 dic 2026 en un dormitorio, con la web compilada; «prototipo» es la misma web con las pestañas inyectadas:

| Ventana | Alto del contenido | Primera tarjeta, hoy → prototipo | Tarjetas enteras a la vista, hoy → prototipo |
|---|---|---|---|
| 1440 × 900 | 4.249 px | 239 → 105 px | 8 → 10 |
| 1280 × 800 | 4.249 px | 239 → 105 px | 6 → 10 |
| 768 × 1024 | 4.609 px | 239 → 105 px | 10 → 12 |
| 390 × 844 | 4.113 px | 212 → 114 px | 2 → 4 |
| 320 × 568 | 4.293 px | 248 → 114 px | **0** → 2 |

- Con favoritos y recientes es peor: los chips pasan a otra línea y la primera tarjeta baja otros 36 px.
- El buscador solo mira dentro del chip pulsado: con «Otros muebles» elegido, buscar «lámpara» dice que no hay ninguna. Con una pestaña siempre elegida ese fallo saldría a diario; por eso buscar tiene que mirar en todo.
- Una pestaña tiene de 6 (Decoración) a 43 muebles (Otros, en un baño). La de la estancia, de 10 a 21.

Ancho que piden las cuatro pestañas, frente al hueco del panel (255 px en escritorio, 223 a 768 px, 358 a 390 px y 288 a 320 px):

| Cuarta pestaña | Salón / Dormitorio / Despacho | Con letra ancha (`0.08em`) |
|---|---|---|
| «Favoritos» en texto (la lámina) | 201 / 233 / 226 px: **no cabe a 768** | 231 / 269 / 259 px: **no cabe en escritorio** |
| Solo la estrella | 183 / 216 / 208 px | 204 / 242 / 232 px: solo falla a 768 |

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Pestañas | `Dormitorio` (la estancia) · `Decoración` · `Otros` · estrella | Las de la lámina, siempre las cuatro: no aparecen ni se mueven al marcar un favorito |
| Favoritos | Solo la estrella, con nombre accesible y `title` «Favoritos y usados hace poco» | En texto no cabe (tabla de arriba) |
| Usados hace poco | Segunda sección de la pestaña de la estrella | La lámina no dice dónde van. **Coste:** hoy salen arriba del todo y pasan a estar a un clic |
| Estrella vacía | Una frase: «Marca un mueble con la estrella y saldrá aquí» | La pestaña no desaparece, así que tiene que decir para qué es |
| Al entrar | La pestaña de la estancia | Es lo que se busca primero |
| Cambiar el tipo de estancia | La pestaña se guarda por clave (`estancia`), no por título | Con el título, pasar de dormitorio a despacho dejaría una pestaña que ya no existe |
| Buscar | En todo el catálogo, un mueble una sola vez, con el título de su grupo a la vista. Ninguna pestaña pulsada | Se encuentra sin saber en qué grupo está |
| Pulsar una pestaña buscando | Borra la búsqueda y va a esa pestaña | Es la única forma de que la pestaña enseñe lo que dice |
| Semántica | `role="group"` con `aria-pressed`, como en la lámina; no `tablist` | Un `tablist` obliga a moverse con las flechas, que en el editor mueven muebles |
| Títulos de grupo | Ocultos a la vista con una sola sección, pero siguen en el DOM; visibles en la estrella y al buscar | La pestaña ya lo dice; el lector de pantalla conserva «Para tu dormitorio» |
| Cabecera fija | Buscador y pestañas | Con 43 muebles hay que poder cambiar sin volver arriba |
| Desplazamiento | Al cambiar de pestaña, arriba del todo | Si no, se cae a mitad de otra lista |
| Nota «Pulsa un mueble…» | Se quita del panel; pasa al `title` de cada tarjeta. Sigue en las pistas | Ocupa dos líneas antes de la primera tarjeta. **Coste:** quien no abra las pistas ni pase por la guía no la ve |

## Global Constraints

- CSS de arranque ≤ 48.000 bytes (hoy, 45.994) y JS ≤ 620 kB: **no se sube el tope**. Objetivo: que el CSS no pase de 46.200 (los chips se van; `.chip` solo se borra si nadie más lo usa).
- No se toca `web/src/nucleo`: `catalogoDeEstancia` ya da los tres grupos.
- Los nombres accesibles de las secciones («Para tu dormitorio», «Decoración», «Otros muebles», «Favoritos», «Usados hace poco»), del buscador y de las tarjetas no cambian.
- Pestañas de 40 px de alto como mínimo; con pantalla táctil, 44.
- Las claves de `localStorage` no cambian, y la pestaña elegida no se guarda.
- El evento `catalogo-sin-resultados` no cambia.
- Las miniaturas siguen con `loading="lazy"`.
- Rama `feature/catalogo-en-pestanas` y un PR. Fusionar y publicar lo decide Angel.

## Review Focus

1. Quitar el último favorito con el teclado: el foco no cae en `body` y, en el móvil, no abre el teclado de la pantalla (tarea 1).
2. Cambiar la estancia de dormitorio a despacho y volver a Amueblar: hay una pestaña pulsada y su lista no está vacía (tarea 1).
3. Buscar algo que está en Favoritos, en Usados hace poco y en su grupo: sale una vez (tarea 1).
4. Letra más ancha a 768 px con «Dormitorio»: las pestañas no se salen del panel ni saltan de línea (tarea 2).
5. Arrastrar con el dedo desde la pestaña Otros, a media lista: el mueble cae donde se suelta y, al reabrir la hoja, sigue en Otros (tarea 2).

---

### Task 1: una pestaña siempre elegida y un buscador que mira en todo

**Files:**
- Modify: `web/src/editor/paneles/PanelCatalogo.tsx`, `web/src/textos.ts` (`catalogo`)
- Test: `web/src/editor/paneles/PanelCatalogo.test.tsx`, `web/src/editor/paneles/PanelEstancia.test.tsx`

**Interfaces:**
- Consumes: `catalogoDeEstancia(catalogo, tipo)`, `useCatalogoLocal()`, `useRecientesQuietos(recientes)`, `anadirTipo(id, centro)`.
- Produces: `type Pestana = 'estancia' | 'decoracion' | 'otros' | 'favoritos'`; en el DOM, `div.panel-catalogo__cabecera` (contiene `div.panel-catalogo__buscar` y `div.panel-catalogo__pestanas[role=group]`); `section.panel-catalogo__grupo` con `h2.solo-lectores` cuando el título no se ve. Textos nuevos en `textos.catalogo`: `pestanas: { decoracion: 'Decoración', otros: 'Otros', favoritos: 'Favoritos y usados hace poco' }` y `sinFavoritos: 'Marca un mueble con la estrella y saldrá aquí'`. La pestaña de la estancia usa `capitalizar(estancias[tipo])`.

- [x] **Step 1:** tests que fallan en `PanelCatalogo.test.tsx`. Sustituyen a los dos de los chips y al de «quitar el último favorito vuelve a enseñar todos los grupos»:

```tsx
const pestanas = () => within(screen.getByRole('group', { name: textos.catalogo.grupos })).getAllByRole('button')
const pulsada = () => pestanas().filter((p) => p.getAttribute('aria-pressed') === 'true').map((p) => p.getAttribute('aria-label') ?? p.textContent)
const tp = textos.catalogo.pestanas

it('siempre hay cuatro pestañas y una elegida: al entrar, la de la estancia', async () => {
  almacen.getState().crear('dormitorio', 400, 330, 250)
  render(<PanelCatalogo />)
  expect(pestanas()).toHaveLength(4)
  expect(pulsada()).toEqual(['Dormitorio'])
  expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby') && within(r).getByRole('heading').textContent)).toEqual(['Para tu dormitorio'])
  await userEvent.click(screen.getByRole('button', { name: tp.decoracion }))
  await userEvent.click(screen.getByRole('button', { name: tp.decoracion }))
  expect(pulsada()).toEqual([tp.decoracion])
  expect(screen.getAllByRole('region')).toHaveLength(1)
})

it('busca en todo el catálogo desde cualquier pestaña y cada mueble sale una vez', async () => {
  almacen.getState().crear('dormitorio', 400, 330, 250)
  alternarFavorito('lampara-pie')
  render(<PanelCatalogo />)
  act(() => anadirTipo('lampara-pie', { x: 100, y: 100 }))
  await userEvent.click(screen.getByRole('button', { name: tp.otros }))
  await userEvent.type(screen.getByRole('searchbox'), 'lampara')
  expect(screen.getAllByRole('button', { name: /^Lámpara de pie/ })).toHaveLength(1)
  expect(screen.getByRole('heading', { name: 'Decoración' })).not.toHaveClass('solo-lectores')
  expect(pulsada()).toEqual([])
  await userEvent.clear(screen.getByRole('searchbox'))
  expect(pulsada()).toEqual([tp.otros])
})

it('pulsar una pestaña con una búsqueda la borra y enseña la pestaña', async () => {
  almacen.getState().crear('dormitorio', 400, 330, 250)
  render(<PanelCatalogo />)
  await userEvent.type(screen.getByRole('searchbox'), 'zzz')
  await userEvent.click(screen.getByRole('button', { name: tp.decoracion }))
  expect(screen.getByRole('searchbox')).toHaveValue('')
  expect(screen.getByRole('region', { name: 'Decoración' })).toBeInTheDocument()
})

it('quitar el último favorito deja la pestaña con su explicación y el foco en ella', async () => {
  almacen.getState().crear('dormitorio', 400, 330, 250)
  alternarFavorito('cama')
  render(<PanelCatalogo />)
  await userEvent.click(screen.getByRole('button', { name: tp.favoritos }))
  screen.getByRole('button', { name: 'Favorito: Cama' }).focus()
  await userEvent.keyboard('{Enter}')
  expect(screen.getByText(textos.catalogo.sinFavoritos)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: tp.favoritos })).toHaveFocus()
})
```

  En `PanelEstancia.test.tsx`, el test de dormitorio a despacho comprueba que la única sección es «Para tu despacho», pulsa «Otros» y busca ahí la cama. Los demás tests de `PanelCatalogo.test.tsx` que miran «Otros muebles», «Favoritos» o «Usados hace poco» pulsan antes su pestaña; los de recientes conservan lo que comprueban (nada salta bajo el puntero; máximo seis; el último, primero).
- [x] **Step 2:** `cd web && npx vitest run src/editor/paneles/PanelCatalogo.test.tsx src/editor/paneles/PanelEstancia.test.tsx`. Expected: FAIL (no existe `textos.catalogo.pestanas`).
- [x] **Step 3:** implementar.
  - Estado `pestana: Pestana` (inicial `'estancia'`) en lugar de `grupoElegido`.
  - Sin búsqueda: las secciones de la pestaña. En `favoritos`, «Favoritos» y «Usados hace poco», las que tengan algo; sin ninguna, `sinFavoritos`; solo con recientes, la frase y debajo la sección.
  - Con búsqueda (`normalizar(busqueda) !== ''`): estancia, Decoración y Otros filtrados, sin Favoritos ni recientes, que son repeticiones.
  - Al pulsar una pestaña: `setBusqueda('')`, `setPestana(clave)` y `scrollTop = 0` en `.editor__izquierda` (`closest`).
  - `enfocarAntesDeQuitar`: la siguiente estrella del grupo y, si era la última, el botón de la pestaña `favoritos`. Ya no busca la tarjeta «de siempre», que no está a la vista, ni enfoca el buscador, que en el móvil abre el teclado.
  - La nota `ayuda` pasa a `title` de `.panel-catalogo__tipo`. Con pantalla táctil no se pone.
- [x] **Step 4:** los dos ficheros en verde; después `npx vitest run src/editor`, `npx tsc -b` y `npm run lint`. Expected: PASS.
- [x] **Step 5:** commit `feat(web): el catálogo va en pestañas y busca en todo`.

### Task 2: aspecto, cabecera fija y recorridos

**Files:**
- Modify: `web/src/editor/editor.css` (`.panel-catalogo__*`, `.chip`)
- Modify: `web/e2e/catalogo.spec.ts`, `web/e2e/arrastre.spec.ts` (la planta está en Decoración), y los que fallen por lo mismo
- Test: `web/e2e/catalogo.spec.ts`, `web/e2e/tactil.spec.ts`

**Interfaces:**
- Consumes: las clases y los textos de la tarea 1.
- Produces: nada para otras tareas.

- [x] **Step 1:** e2e que fallan, en `catalogo.spec.ts`:
  - `las pestañas caben en una línea, también con letra ancha`: a 320, 390, 768, 1024 y 1280 px, con «Dormitorio» y `letter-spacing: 0.08em` en `body` y `button`: las cuatro con la misma `y`, y la última acaba dentro de `.panel-catalogo`.
  - `al abrir se ven muebles enteros`: tarjetas con el borde inferior dentro del panel, al menos 10 a 1280 × 800, 4 a 390 × 844 y 2 a 320 × 568.
  - `las pestañas siguen a la vista al bajar, y cambiar vuelve arriba`: en Otros, bajar 2.000 px; `Decoración` recibe el clic (`elementFromPoint`) y, tras pulsarla, `scrollTop` es 0.
  - En `tactil.spec.ts`, `arrastrar desde Otros con la lista bajada`: abrir Otros, bajar 600 px, arrastrar por su asa un mueble a la vista hasta el plano; hay uno en el plano y, al reabrir la hoja, Otros sigue pulsada.
- [x] **Step 2:** `npx playwright test catalogo tactil`. Expected: FAIL en los nuevos.
- [x] **Step 3:** CSS.
  - `.panel-catalogo__cabecera` hereda lo que hoy hace fijo a `.panel-catalogo__buscar` (`position: sticky`, márgenes negativos, fondo `--crema`).
  - `.panel-catalogo__pestanas`: `display: flex; justify-content: space-between; border-bottom: 1px solid var(--borde-suave)`.
  - Sus botones: sin borde ni fondo, `min-width: 0`, `padding: 0 2px`, texto con `text-overflow: ellipsis` (es lo que salva los 768 px con letra ancha), raya inferior de 2 px `--terracota` en la pulsada, texto `--tinta` si está pulsada y `--gris` si no. La estrella, `flex: none` y 40 px de ancho.
  - Quitar `.panel-catalogo__chips` y `.chip` si `grep -rn '"chip' src` no encuentra otro uso.
- [x] **Step 4:** `npx playwright test catalogo tactil arrastre controles oscuro` y `npx vitest run src/estilos/contraste.test.ts`. Expected: PASS. Después `npm run e2e` entero y `npx vitest run pruebas-build`, y apuntar el CSS de arranque.
- [x] **Step 5:** commit `feat(web): pestañas del catálogo siempre a la vista`.

### Task 3: comprobarlo a la vista y documentar

**Files:**
- Modify: `CLAUDE.md` (la lección de la barra del editor, donde habla de los chips, Favoritos y «Usados hace poco»)
- Modify: `web/public/capturas/{amueblar,avisos,vista-3d}.webp`

- [x] **Step 1:** capturas a 1440, 1280, 768, 390 y 320 px, en claro y en oscuro: las cuatro pestañas, la estrella vacía y con contenido, una búsqueda con resultados en dos grupos y otra sin ninguno. Mirarlas.
- [x] **Step 2:** repetir la primera tabla del diagnóstico con el resultado real.
- [x] **Step 3:** rehacer las capturas de «Cómo funciona» que enseñan el catálogo y mirarlas en la página.
- [x] **Step 4:** actualizar `CLAUDE.md`.
- [x] **Step 5:** `npm run e2e:cuentas`. Expected: PASS. Commit `docs: catálogo en pestañas (plan 38)`.

## Resultado (23 dic 2026)

- Hecho en la rama `feature/catalogo-en-pestanas`. CSS de arranque: de 45.994 a 46.712 bytes (objetivo, 46.200; tope, 48.000).
- Medido en un dormitorio, con pantalla táctil por debajo de 1000 px:

| Ventana | Alto del contenido | Primera tarjeta | Tarjetas enteras a la vista |
|---|---|---|---|
| 1440 × 900 | 1.131 px | 105 px | 10 |
| 1280 × 800 | 1.131 px | 105 px | 10 |
| 768 × 1024 | 1.243 px | 109 px | 12 |
| 390 × 844 | 1.139 px | 114 px | 4 |
| 320 × 568 | 1.139 px | 114 px | 2 |

- Cambios sobre el plan: un favorito desmarcado se queda en su sitio con la estrella vacía hasta cambiar de pestaña o sacar el ratón (al irse, las demás saltaban y un doble clic quitaba dos), así que el foco ya no se mueve; «Usados hace poco» se pone al día al cambiar de pestaña; buscar vuelve arriba; la ayuda va en el `title` también con pantalla táctil.
- De la revisión final: la hoja del móvil tiene alto fijo con el catálogo (las pestañas y el plano se movían al cambiar de una a otra), 44 px de alto con el dedo y `scroll-padding-top` para que el foco no quede detrás de la cabecera.
- Pendiente, menor: la ayuda se repite como descripción de cada tarjeta para el lector de pantalla; buscar con resultados no se anuncia; en una tableta, «Usados hace poco» se reordena al tocar (ya pasaba). A 768 px con el dedo, los nombres largos de las tarjetas se parten a media palabra (ya pasaba).
