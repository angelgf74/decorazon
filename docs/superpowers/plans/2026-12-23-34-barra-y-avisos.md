# Plan 34: barra de acciones junto al mueble y avisos en la columna derecha

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que las acciones frecuentes de un mueble estén a su lado en el plano y que la lista de avisos se pueda leer mientras se arregla el plano, sin taparlo.

**Architecture:** la barra es HTML dentro de `.lienzo`, encima del `<svg>`, colocada en px por una función pura a partir de la vista y de la caja del mueble. Los avisos pasan del desplegable del chip a una sección en lo alto de la columna derecha, con las propiedades debajo; que estén abiertos es estado del almacén, porque lo leen el chip, el `Editor` y el `Lienzo` (que pinta un número por aviso).

**Tech Stack:** React 19, zustand, SVG, Vitest + Testing Library (jsdom), Playwright. Sin dependencias nuevas.

**Spec:** diseño «Decorazon: rediseño del editor», <https://claude.ai/artifact/JymSGQKd8CiSUtpRVCQkFr> (privado de Angel), láminas Main, Avisos y Movil. Este plan recoge de él lo necesario. Fuera de alcance: símbolos de planta, catálogo, barra inferior única, cabecera móvil, abrir la hoja al tocar un mueble.

## Diagnóstico

- Duplicar, Voltear, Bloquear y Borrar están al final de `PropiedadesElemento` (`paneles/PanelPropiedades.tsx`), tras medidas, variantes, colores y tienda. Girar 90° solo está en el tirador, en la tecla R y en el campo «Giro».
- `.lista-avisos` cuelga del chip con `position: absolute`, tapa el plano y se cierra al pulsar fuera (`useDesplegable`): no se puede leer un aviso mientras se mueve el mueble. Nada une un aviso con su sitio en el plano.
- **El CSS de arranque pesa 47.979 bytes y el tope es 48.000** (`pruebas-build/presupuesto.test.ts`, medido el 23 dic 2026). Cualquier regla nueva lo rompe: la tarea 1 hace sitio.

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Dónde sale la barra | Con **un** mueble seleccionado, paso 2, 2D, sin medir y sin arrastrar ni girar | En 3D no hay `Lienzo`; en un arrastre taparía el plano |
| Contenido | Girar, Voltear (si `sePuedeVoltear`), Duplicar, Bloquear, Borrar | Las de la lámina Main |
| Bloqueado | Girar desactivado; las demás, activas | Es lo que ya hace el panel |
| Panel | Las mismas acciones, bajo el nombre del mueble; en escritorio y 2D se ocultan por CSS | En 3D y en la hoja del móvil no hay barra flotante |
| Móvil | Barra flotante con la hoja cerrada; con la hoja abierta se oculta y manda la del panel | Con la hoja, el plano es demasiado pequeño |
| «Seleccionar varios» | Se queda al pie del panel | Es un modo, no una acción del mueble |
| Columna derecha | Avisos arriba (como mucho 40vh, con desplazamiento) y propiedades debajo | La lámina enseña solo los avisos, pero así se puede corregir una medida sin cerrarlos |
| Cierre | Chip, botón ×, o Escape con el foco en el chip o la lista. Pulsar fuera ya no cierra | Hay que poder tocar el plano |
| Sin avisos y con la lista abierta | La columna sigue y dice «Todo cabe y se abre» | Si se cerrara sola a mitad de un arrastre, el plano se reencuadraría bajo el puntero |
| Números | Errores primero, luego avisos; el mismo en la lista y en el plano. Solo con la lista abierta y en 2D | Una única función de orden |

## Global Constraints

- CSS de arranque ≤ 48 kB y JS ≤ 620 kB: **no se sube el tope**. Se mide al cerrar cada tarea con `npm run build && npx vitest run pruebas-build/presupuesto.test.ts`. Si no cabe, parar y consultar.
- No se toca `web/src/nucleo` (viaja dentro de `decorazon-mcp`) ni `ESTILOS_DEL_PLANO`: ni barra ni números salen en el plano exportado, la hoja o la vista compartida.
- El orden de pintado de `CapaElementos` no cambia.
- Textos en `textos.ts`, en español y con tildes. Colores por tokens de `base.css`; lo que va sobre el plano usa los claros.
- El único `role="status"` en reposo sigue siendo el de guardado. La región `aria-live` del chip no cambia.
- Rama `feature/barra-y-avisos` y un PR. Publicar con `srv` lo decide Angel, aparte.

## Review Focus

1. Mueble pegado al borde, plano ampliado o mueble mayor que el plano: la barra queda entera dentro y no tapa el tirador de giro (tarea 2).
2. Arrastrar con la lista abierta hasta resolver el último aviso: la columna no desaparece ni se corta el arrastre (tareas 3 y 5).
3. Dos avisos en el mismo sitio: los dos números se leen (tarea 4).
4. Aviso de paso estrecho contra una pared o un radiador, sin `zona`: tiene número (tarea 4).
5. Cerrar la hoja del móvil desde las pestañas: el chip vuelve a abrir la lista con un solo toque (tarea 3).

---

### Task 1: hacer sitio en el CSS de arranque

**Files:**
- Modify: `web/src/App.tsx`, `web/src/textos.ts`
- Test: los que montan `/administracion`

**Interfaces:**
- Produces: unos 1,1 kB de CSS libres. Solo afecta a la página de administración.

- [x] **Step 1:** en `App.tsx`, cargar `Administracion` con `lazy` + `Suspense` (`fallback={null}`), llamando a `versionCargada()` al llegar, como `vista3dPerezosa` en `Editor.tsx`. Envolverla en `SinFallos` con `<p>{textos.administracion.sinCarga}</p>`: «No se pudo cargar la página. Vuelve a intentarlo.».
- [x] **Step 2:** ejecutar `npm test`. Donde un test monte la ruta, esperar con `findBy…`; no cambiar lo que comprueba.
- [x] **Step 3:** `npm run build && npx vitest run pruebas-build/presupuesto.test.ts`: PASS. CSS de arranque: 46.932 bytes (antes 47.979).
- [x] **Step 4:** commit `perf(web): la página de administración se carga aparte`.

### Task 2: barra de acciones junto al mueble

**Files:**
- Create: `web/src/editor/lienzo/colocarBarra.ts`, `web/src/editor/lienzo/BarraDeMueble.tsx`, `web/src/editor/paneles/AccionesDeMueble.tsx`
- Modify: `lienzo/Lienzo.tsx`, `lienzo/lienzo.css`, `paneles/PanelPropiedades.tsx`, `editor.css`, `comunes/iconos.ts`, `textos.ts` (todo en `web/src`)
- Test: `lienzo/colocarBarra.test.ts`, `paneles/AccionesDeMueble.test.tsx`, `lienzo/Lienzo.test.tsx`, `web/e2e/arrastre.spec.ts`

**Interfaces:**
- Consumes: `girar90`, `duplicar`, `borrar` (`estado/elementos.ts`); `bloquearElemento`, `voltearElemento`, `sePuedeVoltear`, `rectangulo`, `cajaPlanta`, `tiradorDeGiro` (núcleo); `aPantalla` (`vista.ts`).
- Produces:

```ts
// colocarBarra.ts; todo en px del svg
export interface Tamano { ancho: number; alto: number }
export const SEPARACION_BARRA_PX = 12
/** Franja de arriba (chip y 2D/3D) y de abajo (zoom y pistas) que la barra no pisa. */
export const RESERVA_PX = 60
export const MARGEN_LATERAL_PX = 8
/** Esquina superior izquierda de la barra. `tirador`: centro del tirador de giro; null si no lo hay. */
export function colocarBarra(caja: Caja, barra: Tamano, lienzo: Tamano, tirador: Punto | null): Punto

// AccionesDeMueble.tsx; `compacta`: solo iconos, con el nombre en .solo-lectores
export default function AccionesDeMueble(p: { e: Elemento; en3d: boolean; compacta?: boolean }): ReactNode

// BarraDeMueble.tsx
export default function BarraDeMueble(p: { e: Elemento; planta: Punto[]; vista: Vista2D; lienzo: Tamano }): ReactNode
```

Regla de `colocarBarra`: centrada en la caja y recortada a los márgenes laterales. Candidatos: encima y debajo, a `SEPARACION_BARRA_PX`. Vale el primero que cabe entre las reservas y no contiene el tirador (con 12 px de holgura); se prueba antes el lado contrario al tirador y, sin él, encima. Si no vale ninguno, la vertical de encima recortada a las reservas.

- [x] **Step 1: tests de `colocarBarra`** con lienzo de 800 × 600 y barra de 200 × 44:

```ts
const L = { ancho: 800, alto: 600 }, B = { ancho: 200, alto: 44 }
const caja = (minX: number, minY: number, maxX: number, maxY: number) => ({ minX, minY, maxX, maxY })
it('con el tirador debajo, va encima y centrada', () =>
  expect(colocarBarra(caja(300, 250, 500, 350), B, L, { x: 400, y: 380 })).toEqual({ x: 300, y: 194 }))
it('con el tirador encima, va debajo', () =>
  expect(colocarBarra(caja(300, 250, 500, 350), B, L, { x: 400, y: 220 })).toEqual({ x: 300, y: 362 }))
it('sin sitio encima, va debajo si no tapa el tirador', () =>
  expect(colocarBarra(caja(300, 80, 500, 180), B, L, { x: 540, y: 130 })).toEqual({ x: 300, y: 192 }))
it('pegado a la izquierda, no se sale', () =>
  expect(colocarBarra(caja(0, 250, 40, 350), B, L, null)).toEqual({ x: 8, y: 194 }))
it('un mueble mayor que el plano: dentro, bajo la franja de arriba', () =>
  expect(colocarBarra(caja(-200, -200, 1000, 900), B, L, null)).toEqual({ x: 300, y: 60 }))
```

- [x] **Step 2:** ejecutarlos (FAIL), implementar la función, ejecutarlos (PASS).
- [x] **Step 3: tests de `AccionesDeMueble`** con el almacén real, como `PanelPropiedades.test.tsx`:
  - «Girar 90°» en un armario con `rotacion: 0` lo deja en 90; un «Deshacer» lo devuelve a 0.
  - Bloqueado: «Girar 90°» está `disabled`, y «Desbloquear» lleva `aria-pressed="true"` y lo libera.
  - «Voltear» existe en un sofá y no en un armario.
  - Con `en3d` solo hay «Bloquear» y «Borrar».
  - Con `compacta`, los nombres accesibles son los mismos y `title` lleva el atajo: «Girar 90° (R)», «Duplicar (Ctrl+D)», «Borrar (Supr)».
- [x] **Step 4:** implementarlo como `<div role="group" aria-label={textos.propiedades.acciones} className="acciones-mueble">`. Textos nuevos: `acciones: 'Acciones del mueble'`, `girar90: 'Girar 90°'`. Iconos nuevos:

```ts
girar: ['M20 12a8 8 0 1 1-2.5-5.8', 'M20 3v4.5h-4.5'],
duplicar: ['M8 8h12v12H8z', 'M16 4H4v12'],
borrar: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
```

- [x] **Step 5:** en `PropiedadesElemento`, quitar esos cuatro botones del pie y poner `<AccionesDeMueble>` tras el subtítulo, con la clase `panel__acciones-2d` en el contenedor cuando `!en3d`. «Seleccionar varios» y su nota se quedan. Los tests actuales de `PanelPropiedades` pasan sin cambios.
- [x] **Step 6: tests en `Lienzo.test.tsx`:**
  - Con un mueble en el paso 2 hay un grupo «Acciones del mueble»; sin selección, con dos muebles, en el paso 1 o midiendo, no.
  - Durante un arrastre no está y al soltar vuelve.
  - «Duplicar» en la barra deja seleccionada la copia, la barra sigue y el foco se queda en «Duplicar».
- [x] **Step 7:** implementar `BarraDeMueble`. Mide su `offsetWidth`/`offsetHeight` en `useLayoutEffect` y se coloca con `transform: translate(x, y)`. La caja sale de `rectangulo(…)` llevado a px con `aPantalla`; el tirador, de `tiradorDeGiro(planta, e, SEPARACION_GIRO_CM)` (exportar esa constante de `CapaTiradores.tsx`), o null si está bloqueado. En `Lienzo`, el tamaño del svg pasa también a estado, junto a cada escritura de `tamano.current`. Va después del `<svg>` y no antes: dentro, sus toques llegarían a los manejadores del plano.
- [x] **Step 8: CSS.** `.lienzo__barra` (posición absoluta arriba a la izquierda, `z-index: 1`, por debajo de chip y controles) comparte la píldora de `.lienzo__controles` añadiéndose a sus selectores, sin repetir reglas. Con `pointer: coarse`, botones de 2,75rem. En `editor.css`: `.panel__acciones-2d { display: none }` desde 768 px, y `.lienzo__barra` se suma a la regla `:has(.hoja--abierta)` del móvil.
- [x] **Step 9: e2e en `arrastre.spec.ts`:** añadir una cama; la caja de la barra queda dentro de `.lienzo` y no corta la de `[data-giro]`. «Girar 90°» cambia la `rotacion` guardada. Con viewport de 390 × 844, la barra se ve; al abrir «Propiedades», desaparece y «Duplicar» está en la hoja.
- [x] **Step 10:** `npm test`, `npm run lint`, `npm run e2e` y presupuesto: PASS. Si un e2e pulsa un mueble que ahora queda bajo la barra, soltar antes la selección con Escape; no moverla para contentar al test.
- [x] **Step 11:** commit `feat(web): acciones del mueble junto a él en el plano`.

### Task 3: avisos en la columna derecha

**Files:**
- Create: `web/src/editor/paneles/ListaDeAvisos.tsx`
- Modify: `estado/almacen.ts`, `estado/conflictos.ts`, `paneles/AvisosDelPlano.tsx`, `Editor.tsx`, `editor.css`, `textos.ts`
- Test: `paneles/AvisosDelPlano.test.tsx`, `paneles/ListaDeAvisos.test.tsx`, `Editor.test.tsx`, `estado/almacen.test.ts`

**Interfaces:**
- Produces:

```ts
// almacen.ts, en EstadoEditor; vacio() lo pone a false (diseño nuevo, abrir otro, volver al anónimo)
avisosAbiertos: boolean
abrirAvisos(abiertos: boolean): void

// conflictos.ts: errores primero; dentro de cada gravedad, el orden de detectarConflictos
export function ordenarConflictos(cs: Conflicto[]): Conflicto[]

// AvisosDelPlano.tsx (chip y región aria-live)
export default function AvisosDelPlano(p: { alAbrir?(): void }): ReactNode
// ListaDeAvisos.tsx (sección de la columna)
export default function ListaDeAvisos(p: { alCerrar?(): void }): ReactNode
```

- [x] **Step 1: tests.**
  - Almacén: `abrirAvisos(true)` y después `descartar()` deja `avisosAbiertos` en false; `irAPaso`, `cambiarVista` y `seleccionar` no lo tocan.
  - Chip: alterna `aria-expanded` y `avisosAbiertos`; llama a `alAbrir` solo al abrir; Escape con el foco en él cierra sin soltar la selección.
  - Lista: `region` «Avisos» con un `<ol>`, el solape antes que el paso estrecho, y el nombre accesible de cada botón igual a `c.mensaje` (el número va con `aria-hidden`).
  - Lista: elegir un aviso lleva al paso y a la pieza (casos actuales de puerta y mueble) y la lista **sigue abierta**.
  - Lista: «Cerrar avisos» y Escape la cierran y el foco vuelve a `.avisos__chip--mal` si existe.
  - Lista: sin conflictos dice «Todo cabe y se abre» y conserva el botón de cerrar.
  - Editor: con la lista abierta y nada seleccionado no hay `editor__cuerpo--sin-panel` ni «Nada seleccionado»; al seleccionar un mueble, la lista va antes que sus propiedades.
  - Editor: deshacer los conflictos con la lista abierta no oculta la columna.
  - Editor: el chip abre la hoja derecha (`hoja--abierta`); cerrarla desde las pestañas, o pasar a la izquierda, pone `avisosAbiertos` en false.
  - Se sustituyen los dos casos del desplegable que ya no valen: «pulsar fuera la cierra» y «si los conflictos desaparecen… se cierra».
- [x] **Step 2:** ejecutarlos: FAIL.
- [x] **Step 3:** implementar. `destino` e `ir` pasan a `ListaDeAvisos.tsx`; `useAnuncio` se queda en el chip. En `Editor`, `hayPanel` es `seleccionDelPaso(…) || avisosAbiertos`, y `PanelPropiedades` no se monta con la lista abierta y sin selección del paso. Cerrar desde la lista hace también `setHoja(null)`. `useDesplegable` no se toca: lo usa el menú. Texto nuevo: `avisos.cerrar: 'Cerrar avisos'`.
- [x] **Step 4: CSS.** `.lista-avisos` pierde posición absoluta, ancho, borde y sombra, y queda con `max-height: 40vh; overflow: auto; flex: none`. El punto de color pasa a `.lista-avisos__numero`: círculo de 1,5rem, `--conflicto` con texto `--sobre-peligro`, y en los avisos `--aviso` con texto `#2b2622`. Añadir `['sobre-peligro', 'conflicto', 4.5]` a `PARES` en `contraste.test.ts`. Se conserva la regla del chip abierto que vigila `estilos.test.ts`.
- [x] **Step 5:** `npm test`, `npm run lint`, `npm run e2e` y presupuesto: PASS. `anonimo.spec.ts` arrastra después de abrir la lista: las cajas se miden tras esperar a que la región «Avisos» sea visible.
- [x] **Step 6:** commit `feat(web): los avisos van en la columna derecha y no tapan el plano`.

### Task 4: números de los avisos en el plano

**Files:**
- Create: `web/src/editor/lienzo/pines.ts`, `web/src/editor/lienzo/capas/CapaPines.tsx`
- Modify: `lienzo/Lienzo.tsx`, `lienzo/lienzo.css`
- Test: `lienzo/pines.test.ts`, `lienzo/Lienzo.test.tsx`

**Interfaces:**
- Consumes: `avisosAbiertos`, `ordenarConflictos` (tarea 3); `obstaculosDeEstancia` (núcleo).
- Produces:

```ts
export const DIAMETRO_PIN_PX = 24
/** Dónde va el número de un conflicto, en cm; null si sus piezas ya no están. */
export function puntoDeConflicto(doc: DocumentoDiseno, c: Conflicto): Punto | null
/** Separa los que caerían uno encima de otro: el primero no se mueve. `escala` en px por cm. */
export function separarPines<T extends { punto: Punto }>(pines: T[], escala: number): T[]
```

`puntoDeConflicto`: con `zona`, la media de sus vértices. Sin ella, el punto medio del par más cercano entre la huella de `ids[0]` y la de `ids[1]` (la caja del elemento, la huella del obstáculo o, con `pared:<i>`, el segmento de esa pared), probando cada vértice de una contra cada lado de la otra. Con un solo id, el centro del mueble. `separarPines`: en orden, cada pin que quede a menos de `DIAMETRO_PIN_PX + 2` de uno ya colocado se desplaza a la derecha esa distancia hasta quedar libre.

- [x] **Step 1: tests de `pines.ts`:**
  - Zona (0,0) (40,0) (40,20) (0,20): `{ x: 20, y: 10 }`.
  - Paso estrecho entre dos muebles de 100 × 50 con centros en (100, 100) y (100, 200): `y` es 150.
  - Paso estrecho con `pared:3` en una estancia de 400 × 330 y un mueble con el borde izquierdo en x = 40: `x` es 20.
  - `ids` de un mueble borrado: null.
  - Tres pines en el mismo punto a escala 2: x, x + 13 y x + 26 cm.
- [x] **Step 2:** FAIL, implementar, PASS.
- [x] **Step 3: tests en `Lienzo.test.tsx`:** con dos camas superpuestas y `avisosAbiertos`, hay un `[data-pin]` por conflicto y el «1» es de un error; con la lista cerrada, ninguno; un `pointerdown` donde está el pin sigue arrastrando el mueble.
- [x] **Step 4:** implementar `CapaPines` (`aria-hidden`, `pointer-events: none`, tamaño constante con `scale(1/escala)` como `Candado`), después de `CapaConflictos` y antes de los tiradores. Mismos colores que `.lista-avisos__numero`.
- [x] **Step 5:** `npm test`, `npm run lint` y presupuesto: PASS.
- [x] **Step 6:** commit `feat(web): cada aviso lleva su número en el plano`.

### Task 5: recorrido completo, capturas y documentación

**Files:**
- Modify: `web/e2e/arrastre.spec.ts`, `web/public/capturas/amueblar.webp`, `web/public/capturas/avisos.webp`, `CLAUDE.md`

- [x] **Step 1: e2e:** dos muebles superpuestos y la lista abierta; en un solo gesto se arrastra uno hasta que no queda ningún aviso y se sigue moviendo 50 px. La posición guardada es la del final del gesto, `.editor__derecha` no lleva `editor__derecha--oculta` en ningún momento y la columna dice «Todo cabe y se abre».
- [x] **Step 2:** `npm run e2e` y `npm run e2e:cuentas` (pide `docker compose up -d` y los puertos 5320, 5322 y 5323 libres): PASS.
- [x] **Step 3:** mirar en el navegador, en local, a 1440, 1024 y 390 px, de día y de noche: barra en las cuatro esquinas, mueble girado 45°, zoom máximo, lista larga, móvil con y sin hoja.
- [x] **Step 4:** rehacer las dos capturas de «Cómo funciona» (1000 px de ancho, con los ejemplos) y revisar `vista-3d.webp`, que también enseña el editor.
- [x] **Step 5:** en `CLAUDE.md`, corregir la lección de la barra del editor (el chip ya no despliega: abre la columna; el panel derecho existe también con la lista abierta) y añadir por qué la lista no se cierra sola, dónde salen las acciones según vista y ancho, y que `Administracion` se carga aparte por el tope de CSS.
- [x] **Step 6:** commit `docs: barra del mueble y avisos en columna (plan 34)`. El PR se abre con el visto bueno de Angel.
