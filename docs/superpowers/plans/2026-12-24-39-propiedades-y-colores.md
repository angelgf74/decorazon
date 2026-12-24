# Plan 39: propiedades y colores

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que cambiar la forma o el color de un mueble sea un clic, con las opciones y unas muestras de color a la vista, en un panel más corto.

**Architecture:** el selector de muestras que ya usan las paredes y el suelo sale de `PanelEstancia` a un componente común y lo usan también las zonas de color de los muebles, con una paleta por material. `Opciones` pinta botones cuando los textos caben y sigue siendo un desplegable cuando no. El resto son cambios de orden y de CSS. El documento y el núcleo no cambian.

**Tech Stack:** React 19, CSS, Vitest + Testing Library (jsdom), Playwright. Sin dependencias nuevas.

**Spec:** diseño «Decorazon: rediseño del editor», <https://claude.ai/artifact/JymSGQKd8CiSUtpRVCQkFr> (privado de Angel), láminas «Editor: mueble seleccionado» y «Móvil». Este plan recoge de él lo necesario.

## Diagnóstico

Medido el 24 dic 2026 sobre la web compilada (`40261a5`), en un dormitorio, con la ficha abierta entera. «Prototipo» es la misma web con el panel nuevo inyectado.

| Ventana | Mueble | Primer color, hoy → prototipo | Fin de los colores | Alto del contenido | Alto visible |
|---|---|---|---|---|---|
| 1280 × 800 | Cama | 494 → 402 px | 625 → 491 px | 812 → 751 px | 741 px |
| 1280 × 800 | Escritorio | 494 → 402 px | 669 → 514 px | 856 → 774 px | 741 px |
| 768 × 1024 | Cama | 495 → 403 px | 626 → 508 px | 812 → 767 px | 410 px |
| 390 × 844 | Cama | 509 → 438 px | 640 → 543 px | 793 → 769 px | 404 px |
| 320 × 568 | Cama | 607 → 515 px | 738 → 620 px | 891 → 846 px | 252 px |

- **Color:** cada zona es un botón del navegador de 50 × 27 px que abre el selector del sistema. No propone ninguno, y volver al de serie exige haberlo apuntado. Las paredes y el suelo sí tienen muestras.
- **Forma:** toda opción es un desplegable, aunque sea Sí/No: dos clics y no se ve qué más hay. De los 59 tipos, 33 tienen alguna.
- **Rangos:** «80–220 cm» bajo cada medida gasta una línea por fila y solo sirve al escribir.
- **Nombre:** va antes que la forma y el color, y se usa menos.
- **Fallo suelto:** a 768 px el «cm» sale en mitad del campo (se coloca a 9rem, y allí el campo es más ancho).

Ancho que piden las opciones como botones (13 px, seminegrita). El hueco más estrecho es de 223 px, a 1024 px:

| Opciones | Segoe UI | Arial | Verdana |
|---|---|---|---|
| Izquierda · Derecha · Ambos | 193 | 201 | 229 |
| No · Izquierda · Derecha | 169 | 174 | 199 |
| Cuadradas · Redondas | 155 | 165 | 183 |
| No · Izquierda · Derecha · Ambas | **224** | **232** | **262** |
| Patas · Canapé · Cajones · Cama nido | **247** | **261** | **291** |
| Ninguna · Fija · Corredera · Abatible | **241** | **250** | **284** |
| Horno · Frigorifico · Horno y microondas | **267** | **277** | **314** |

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Botones o desplegable | Botones si los textos suman 22 letras o menos; si no, desplegable | Separa justo las dos mitades de la tabla sin medir en el navegador |
| Qué textos se cuentan | Los de todos los valores de la variante, no los que admite ahora | «Cajonera» pierde «Ambas» por debajo de 100 cm: cambiaría de control al ensanchar el escritorio |
| La pared de una puerta | Siempre desplegable | Con tres paredes saldrían botones y con cuatro no |
| Semántica | `role="group"` con `aria-pressed`, como las pestañas del catálogo | Con radios, las flechas cambiarían la opción; así siguen moviendo el mueble |
| Muestras | El color de serie, cinco de la paleta del material y «otro color» | Caben en una fila a 223 px. La primera siempre devuelve el de serie |
| Paleta | Por material (tela, madera, lacado, metal, cerámica); el vidrio, solo el de serie y «otro» | Seis telas no sirven para una pata de metal |
| Cambiar de material | Cambia las muestras, no el color | Cambiarlo solo pisaría lo elegido. **Coste:** unas patas de madera pasadas a metal siguen marrones hasta elegir otro |
| Color que no está en las muestras | Se marca «otro color» | Siempre se ve cuál está puesto |
| Material | Desplegable, a la derecha del nombre de la zona | Ahorra una fila por zona |
| Rangos | Solo con el foco en el campo, flotando debajo | Hacen falta al escribir. Los lectores de pantalla los siguen anunciando. **Coste:** no se ven sin entrar en el campo |
| Nombre | Detrás de los colores, abierto | La lámina lo pliega; plegado son dos clics y ahorra unos 25 px |
| Nombres de color | «Arena», no «#cdbfa9», también en paredes y suelo | Hoy un lector de pantalla deletrea el código |

**De la lámina, fuera:** la miniatura en la cabecera (enseña el mueble de serie, no el tuyo), la × en escritorio (están Escape y el fondo), los títulos «Medidas» y «Forma» (unos 30 px cada uno, y las etiquetas ya lo dicen), el panel blanco y plegar la tienda. **También fuera:** «Frigorifico» sin tilde; sale del núcleo y corregirlo obliga a publicar el MCP.

## Global Constraints

- CSS de arranque ≤ 48.000 bytes (hoy, 46.805) y JS ≤ 620 kB: **no se sube el tope**. Objetivo: que el CSS no pase de 47.500.
- No se tocan `web/src/nucleo`, `src` ni `mcp`: no hace falta publicar el MCP.
- El documento guardado no cambia de forma. Los colores se guardan en `#rrggbb` en minúsculas.
- Cada clic en una opción o muestra es un paso de deshacer; pulsar la que ya está puesta, ninguno.
- El `input type="color"` conserva como nombre accesible el de su zona («Tapizado») y su grupo de deshacer.
- Con el dedo, muestras de 36 px y opciones de 44 px de alto como mínimo; con ratón, muestras de 28 px.
- En el móvil, las acciones y las medidas siguen a la vista, y lo demás, plegado.
- Los e2e que midan textos fijan la letra (`Arial, "Liberation Sans"`): el CI no tiene la de Windows (PR #107).
- Rama `feature/propiedades-y-colores` y un PR. Subir, fusionar y publicar lo decide Angel.

## Review Focus

1. Pulsar la muestra o la opción ya elegida y después Deshacer: se deshace el cambio anterior, no un paso vacío (tareas 1 y 2).
2. Un diseño antiguo con un color que no está en las muestras: se marca «otro color» y no se pierde al tocar otra cosa (tarea 1).
3. Elegir una opción con el ratón y pulsar una flecha: se mueve el mueble y la opción no cambia (tarea 2).
4. El rango flotante del último campo del panel, a 320 px: se lee entero y no lo corta el borde de la hoja (tarea 3).
5. Modo oscuro: la opción y la muestra elegidas se distinguen (tarea 3).

---

### Task 1: muestras de color en los muebles

**Files:**
- Create: `web/src/editor/comunes/SelectorColor.tsx`, `web/src/editor/comunes/muestras.ts`
- Modify: `web/src/editor/paneles/PanelEstancia.tsx`, `web/src/editor/paneles/PanelPropiedades.tsx` (`CampoColor`), `web/src/textos.ts`
- Test: `web/src/editor/comunes/muestras.test.ts`, `PanelPropiedades.test.tsx`, `PanelEstancia.test.tsx`

**Interfaces:**
- Consumes: `EntradaColor`, `materialDeZona(e, zona)`, `ZonaColor`, `MaterialDeZona`.
- Produces:
  - `interface Muestra { color: string; nombre: string }`
  - `MUESTRAS_PAREDES`, `MUESTRAS_SUELO: Muestra[]` y `PALETAS: Record<MaterialDeZona, Muestra[]>`
  - `muestrasDeZona(zona: ZonaColor, material: MaterialDeZona): Muestra[]`: `{ color: zona.defecto, nombre: 'De serie' }` y las cinco primeras de la paleta que no sean ese color.
  - `SelectorColor({ etiqueta, valor, muestras, alCambiar(color, grupo?), children? })`; `children` va a la derecha de la etiqueta (el material). Mismo DOM y clases `selector-color*` que hoy. Cada muestra lleva `aria-label` `«etiqueta»: «nombre»` y `title` con el nombre. Si `valor` no está entre las muestras, `span.selector-color__otro` lleva `data-elegido`.

Paletas:

| Material | Muestras |
|---|---|
| tela | Verde salvia `#7d8a7a`, Arena `#cdbfa9`, Gris `#8d9196`, Teja `#b9705a`, Azul `#6c8296`, Grafito `#3b3835` |
| madera | Roble `#c9a77c`, Haya `#d8c3a0`, Nogal `#8b6b4a`, Cerezo `#8a4b32`, Wengué `#3b2a20`, Blanqueada `#efe8dc` |
| lacado | Blanco `#f2efe8`, Crema `#e8dcc4`, Gris `#9a9a96`, Verde salvia `#7d8a7a`, Azul noche `#3d4a5c`, Negro `#2b2b2b` |
| metal | Negro `#2b2b2b`, Grafito `#3a3a3a`, Acero `#c0c2c4`, Latón `#b08d57`, Cobre `#b87333`, Blanco `#f4f4f2` |
| ceramica | Blanco `#f4f4f2`, Arena `#d9d4c7`, Piedra `#cfc9bd`, Terracota `#b9714f`, Gris `#8a8f99`, Negro `#2b2b2b` |
| vidrio | ninguna |

Paredes, con los colores de hoy y en su orden: Blanco roto, Crema, Arena, Verde agua, Rosa palo, Blanco. Suelo: Roble, Haya, Nogal, Piedra, Cemento, Marfil.

- [x] **Step 1:** tests que fallan. En `muestras.test.ts`:

```ts
it('cada paleta tiene seis colores distintos en minúsculas; el vidrio, ninguno', () => {
  for (const [material, muestras] of Object.entries(PALETAS)) {
    expect(muestras, material).toHaveLength(material === 'vidrio' ? 0 : 6)
    expect(new Set(muestras.map((m) => m.color)).size).toBe(muestras.length)
    for (const m of muestras) expect(m.color).toMatch(/^#[0-9a-f]{6}$/)
  }
})
it('toda zona del catálogo empieza por su color de serie, sin repetirlo y con seis como mucho', () => {
  for (const def of catalogoBase.values()) for (const z of def.zonasColor) for (const m of z.materiales ?? [z.material]) {
    const colores = muestrasDeZona(z, m).map((x) => x.color)
    expect(colores[0]).toBe(z.defecto)
    expect(new Set(colores).size).toBe(colores.length)
    expect(colores.length).toBeLessThanOrEqual(6)
  }
})
```

  En `PanelPropiedades.test.tsx`, con un sofá:

```tsx
it('una muestra cambia el color en un paso; la elegida no apunta otro y «De serie» lo devuelve', async () => {
  const serie = elemento().colores.tapizado
  await userEvent.click(screen.getByRole('button', { name: 'Tapizado: Teja' }))
  expect(elemento().colores.tapizado).toBe('#b9705a')
  expect(screen.getByRole('button', { name: 'Tapizado: Teja' })).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(screen.getByRole('button', { name: 'Tapizado: Teja' }))
  act(() => almacen.getState().deshacer())
  expect(elemento().colores.tapizado).toBe(serie)
})
it('un color que no está en las muestras marca «otro color»', () => {
  fireEvent.input(screen.getByLabelText('Tapizado'), { target: { value: '#123456' } })
  expect(document.querySelector('.selector-color__otro[data-elegido]')).not.toBeNull()
  expect(screen.queryByRole('button', { name: /^Tapizado: /, pressed: true })).toBeNull()
})
it('cambiar el material de las patas cambia las muestras y no el color', async () => {
  const antes = elemento().colores.patas
  await userEvent.selectOptions(screen.getByLabelText('Material de Patas'), 'metal')
  expect(screen.getByRole('button', { name: 'Patas: Latón' })).toBeInTheDocument()
  expect(elemento().colores.patas).toBe(antes)
})
```

  En `PanelEstancia.test.tsx`, los nombres con el código pasan a los nuevos («Color de las paredes: Arena», con la etiqueta que haya en `textos.estancia`), y pulsar la muestra elegida no añade un paso de deshacer.
- [x] **Step 2:** `cd web && npx vitest run src/editor/comunes src/editor/paneles/PanelPropiedades.test.tsx src/editor/paneles/PanelEstancia.test.tsx`. Expected: FAIL (no existe `muestras.ts`).
- [x] **Step 3:** implementar. `SelectorColor` y `luminancia` se mueven de `PanelEstancia`, sin copiarlos. La guarda `if (m.color !== valor.toLowerCase())` va en `SelectorColor`: `editarElemento` devuelve un documento nuevo aunque nada cambie. Una zona sin color guardado usa `zona.defecto`, como hoy.
- [x] **Step 4:** los mismos ficheros en verde; después `npx vitest run src/editor`, `npx tsc -b` y `npm run lint`. Expected: PASS.
- [x] **Step 5:** commit `feat(web): muestras de color por material en los muebles`.

### Task 2: opciones a la vista y el nombre al final

**Files:**
- Modify: `web/src/editor/paneles/PanelPropiedades.tsx` (`Opciones`, `EnPared`, `PropiedadesElemento`)
- Test: `web/src/editor/paneles/PanelPropiedades.test.tsx`

**Interfaces:**
- Consumes: `SelectorColor` de la tarea 1; `valoresVariante`, `etiquetaValor`.
- Produces: `Opciones` con dos props nuevas y opcionales: `todas?: string[]` (los textos de todos los valores, para decidir; por defecto, los de `opciones`) y `lista?: boolean` (siempre desplegable). `const LETRAS_EN_BOTONES = 22`. En el DOM, `div.opciones[role=group][aria-labelledby]` con un `button[aria-pressed]` por opción.

- [x] **Step 1:** tests que fallan:

```tsx
it('las opciones cortas son botones y las largas, un desplegable', async () => {
  // sofá
  const plazas = screen.getByRole('group', { name: 'Plazas' })
  expect(within(plazas).getAllByRole('button').map((b) => b.textContent)).toEqual(['2', '3'])
  await userEvent.click(within(plazas).getByRole('button', { name: '2' }))
  expect(elemento().variantes.plazas).toBe(2)
  // cama
  expect(screen.getByRole('combobox', { name: 'Base' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Cabecero' })).toBeInTheDocument()
})
it('«Cajonera» es un desplegable también en un escritorio de menos de 100, que no admite «Ambas»')
it('la pared de una puerta es un desplegable aunque la planta tenga tres paredes')
it('pulsar la opción elegida no apunta un paso de deshacer')
it('el nombre va detrás de los colores')
```

  Los que hoy usan `selectOptions` con Puertas, Cisterna vista, Chaise longue y Lado pasan a pulsar el botón y conservan lo que comprueban; «Senos» comprueba que con menos de 1 m solo sale el botón «1». «Base» y los materiales siguen con `selectOptions`.
- [x] **Step 2:** `npx vitest run src/editor/paneles/PanelPropiedades.test.tsx`. Expected: FAIL en los nuevos.
- [x] **Step 3:** implementar. La guarda de «ya elegida» va en `Opciones`. El orden de `.panel__resto` queda: variantes, colores, nombre, tienda, «Seleccionar varios». Hoja, bisagra y sentido de una puerta salen como botones por la misma regla.
- [x] **Step 4:** `npx vitest run src/editor`, `npx tsc -b`, `npm run lint`. Expected: PASS.
- [x] **Step 5:** commit `feat(web): opciones de los muebles a la vista`.

### Task 3: aspecto y recorridos

**Files:**
- Modify: `web/src/editor/editor.css`, `web/src/editor/estilos.test.ts` si cambia alguna regla que vigila
- Create: `web/e2e/propiedades.spec.ts`
- Modify: los e2e que usen lo cambiado

**Interfaces:**
- Consumes: `.opciones`, `.selector-color*` y `data-elegido` de las tareas 1 y 2.
- Produces: nada para otras tareas.

- [x] **Step 1:** e2e que fallan, en `propiedades.spec.ts`, con letra Arial fijada:
  - `las opciones caben enteras y las muestras en una fila`: a 320, 390, 768, 1024 y 1280 px, con cama, sofá y escritorio: ningún botón de `.opciones` con `scrollWidth > clientWidth`, y todas las muestras de una zona con la misma `y`.
  - `los colores se ven sin bajar`: a 1280 × 800 y 1024 × 768, con cama, sofá y escritorio, la última fila de muestras acaba dentro de `.editor__derecha` con `scrollTop` 0 (guarda: hoy ya se cumple a 1280).
  - `el rango sale al entrar en el campo`: a 1280 y a 320 px, `.campo-numero__ayuda` de «Giro» y de «Ancho» oculta; con el foco, visible y entera dentro del panel.
  - `la unidad va al final del campo`: a 768 px, el borde derecho de «cm» a menos de 16 px del borde derecho del campo.
  - `una flecha tras elegir una opción mueve el mueble`: pulsar «2» en Plazas, pulsar `ArrowRight`: el sofá cambia de `x` y «2» sigue pulsada.
  - Con el dedo: muestras de 36 px y opciones de 44 px de alto como mínimo.
- [x] **Step 2:** `npm run build && npx playwright test propiedades`. Expected: FAIL en los nuevos, salvo la guarda.
- [x] **Step 3:** CSS.
  - `.opciones`: `display: flex; padding: 3px`, fondo `--crema-oscura`, radio `--radio`. Sus botones: `flex: 1 1 auto; min-width: 0; min-height: 2.125rem; padding: 0 7px`, sin borde ni fondo, `--texto-s` y 600, `text-overflow: ellipsis`. La elegida: fondo `--superficie` y `box-shadow: inset 0 0 0 1px var(--gris)`; solo con el fondo no llegaría a 3:1.
  - `.selector-color`: la etiqueta y `children` en una fila (`justify-content: space-between`; el `select` a `width: auto`). Muestras y «otro color» de 28 px, con 4 px de separación; con `pointer: coarse`, 36 px y 6 px. `[data-elegido]` lleva el mismo anillo que la muestra elegida.
  - `.panel-propiedades .campo-numero__ayuda`: oculta; con `:focus-within`, `position: absolute` bajo el campo, fondo `--tinta` y texto `--sobre-tinta`. En `EnPared` y en la estancia (paso 1) el panel izquierdo no cambia.
  - `.panel__rejilla .campo-numero__unidad { left: 100%; }`.
- [x] **Step 4:** `npx playwright test propiedades` en verde; después, a la vez, `npm run e2e` por un lado y `npx vitest run pruebas-build src/estilos src/editor` por otro **cuando el primero haya compilado**. `rendimiento.test.ts` mide tiempo: si falla con carga, se repite solo. Apuntar el CSS de arranque.
- [x] **Step 5:** commit `feat(web): panel de propiedades más corto, con colores y opciones a la vista`.

### Task 4: comprobarlo a la vista y documentar

**Files:**
- Modify: `CLAUDE.md` (variantes, material por zona y la ficha del móvil), `web/public/capturas/*.webp` que enseñen el panel

- [x] **Step 1:** capturas a 1440, 1280, 1024, 768, 390 y 320 px, en claro y en oscuro: cama, sofá, escritorio, televisión (vidrio), una planta, una puerta y un mueble de tienda. Mirarlas.
- [x] **Step 2:** repetir la primera tabla del diagnóstico con el resultado real.
- [x] **Step 3:** rehacer las capturas de «Cómo funciona» en las que cambie el panel y mirarlas en la página.
- [x] **Step 4:** actualizar `CLAUDE.md`: la regla de las 22 letras, las paletas en `comunes/muestras.ts` y que el rango solo sale con el foco.
- [x] **Step 5:** `npm run e2e:cuentas`. Expected: PASS. Commit `docs: propiedades y colores (plan 39)`.

## Resultado (24 dic 2026)

- Hecho en la rama `feature/propiedades-y-colores`. CSS de arranque: de 46.805 a 47.780 bytes (objetivo, 47.500; tope, 48.000). Se juntaron reglas repetidas de los diálogos y de los paneles.

| Ventana | Mueble | Primer color | Fin de los colores | Alto del contenido |
|---|---|---|---|---|
| 1280 × 800 | Cama | 406 px | 499 px | 759 px |
| 1280 × 800 | Escritorio | 406 px | 522 px | 782 px |
| 768 × 1024 | Cama | 417 px | 526 px | 785 px |
| 390 × 844 | Cama | 452 px | 561 px | 787 px |
| 320 × 568 | Cama | 529 px | 638 px | 864 px |

- Cambios sobre el plan: la regla de los botones cuenta también cuántos son (letras + 2 por opción, 28 como mucho), porque «Hacia dentro · Hacia fuera» cabe y quedaba suelto entre dos filas de botones; «Otro color» es un arcoíris si el color puesto es una muestra, porque parecía otra igual (también en paredes y suelo); con el dedo y 1024 px o más, las muestras van en dos filas.
- De la revisión final: la ayuda del formulario de tienda se había quedado oculta, el rango flotante se tragaba el toque en lo que tapaba, desbordaba la ficha con las coordenadas de una viga y, a 320 px, quedaba bajo el borde de la hoja al tocar «Giro».
- Pendiente, menor: «Frigorifico» sin tilde (núcleo).
