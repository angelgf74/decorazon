# Plan 37: barra inferior única en el escritorio

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** todo lo que cambia cómo se mira la estancia (2D/3D, Medir, zoom, Encuadrar y las pistas) en una sola barra, centrada bajo el plano y en el mismo sitio en 2D y en 3D.

**Architecture:** `Editor` pinta la barra y, dentro, el selector 2D/3D, que no se desmonta al cambiar de vista. El `Lienzo` y `Vista3D` siguen siendo dueños de sus controles (su estado vive ahí) y los pintan dentro de la barra con `createPortal`; el hueco les llega por contexto. El móvil usa el mismo DOM y conserva su sitio por CSS.

**Tech Stack:** React 19, zustand, CSS, Vitest + Testing Library (jsdom), Playwright. Sin dependencias nuevas.

**Spec:** diseño «Decorazon: rediseño del editor», <https://claude.ai/artifact/JymSGQKd8CiSUtpRVCQkFr> (privado de Angel), lámina «Editor: mueble seleccionado». Este plan recoge de él lo necesario. Fuera de alcance: catálogo en pestañas, propiedades, colores y bordes, porcentaje de zoom.

## Diagnóstico

Hoy los controles del plano están en tres sitios: 2D/3D arriba a la derecha, zoom y Medir abajo a la derecha, y las pistas abajo a la izquierda. Al pasar a 3D, los de abajo cambian de aspecto y tamaño.

Prototipo inyectado en el navegador sobre la web compilada (23 dic 2026), con el salón de ejemplo y un sofá elegido:

| Ventana | Ancho del plano | Barra en 2D | Barra en 3D | Hueco entre la barra del mueble y la nueva |
|---|---|---|---|---|
| 768 × 1024 | 512 px | 442 px | 530 px, **no cabe** | 6 px |
| 1023 × 768 | 767 px | 442 px | 530 px | 139 px |
| 1024 × 768 | 512 px | 442 px | 530 px, **no cabe** | 83 px |
| 1280 × 800 | 688 px | 442 px | 530 px | 28 px |
| 1440 × 900 | 848 px | 442 px | 530 px | 13 px |

- La barra mide 48 px de alto y ocupa 60 px con su margen: justo la franja `RESERVA_PX` que la barra del mueble ya respeta. El plano no pierde sitio.
- El prototipo no llevaba el botón de pistas (unos 42 px más) ni una letra más ancha. A 512 px, las dos cosas juntas no caben: por eso los textos se quitan por debajo de 1280 px.
- La lámina no dice qué pasa con las pistas, los avisos flotantes ni la guía del primer uso. Los tres están hoy abajo, donde va la barra.

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Contenido en 2D | 2D · 3D, Medir, Alejar, Acercar, Encuadrar, Pistas | El orden de la lámina, con las pistas al final |
| Contenido en 3D | 2D · 3D, Desde dentro, Ocultar paredes, Encuadrar | Lo mismo que hoy, en la misma barra |
| Textos | «Medir» y «Encuadrar» con icono y texto desde 1280 px; por debajo, solo icono | Con 512 px de plano y una letra más ancha no cabrían. El CI ya encontró ese fallo en la cabecera (#104) |
| «Ocultar paredes delante» | «Ocultar paredes», con el texto largo en `title`. También en la vista compartida | 58 px menos, aproximadamente |
| Pistas | Un botón «?» en la barra abre una tarjeta justo encima. **Empiezan cerradas** y no se recuerdan | Abiertas taparían la estancia. Coste: quien abre un ejemplo sin pasar por la guía ya no las ve de entrada |
| Avisos flotantes y guía | Suben por encima de la barra | Si no, la taparían |
| Alto de los botones | 40 px; con pantalla táctil, 44 px y la barra 4 px más abajo | Sigue dentro de los 60 px de `RESERVA_PX` |
| Móvil | Medir y Encuadrar siguen abajo a la derecha, con el «?» al lado; 2D/3D, en las pestañas | La píldora de pistas desaparece también ahí: un solo comportamiento |
| Semántica | `role="group"` con nombre, no `toolbar` | Un `toolbar` obliga a moverse con las flechas, que aquí mueven muebles |

## Global Constraints

- CSS de arranque ≤ 48.000 bytes (hoy, 46.530) y JS ≤ 620 kB: **no se sube el tope**. Objetivo: que el CSS no pase de 47.000.
- No se toca `web/src/nucleo`.
- El `<svg>` del plano y el `Lienzo` no cambian de tamaño: la barra flota.
- Los nombres accesibles «2D», «3D», «Medir», «Alejar», «Acercar», «Encuadrar» y «Desde dentro» no cambian, con texto a la vista o sin él.
- El único `role="status"` en reposo sigue siendo el guardado.
- Rama `feature/barra-inferior-unica` y un PR. Fusionar y publicar lo decide Angel.

## Review Focus

1. Pasar de 2D a 3D con el teclado: el foco sigue en «3D», también mientras carga el fragmento (tarea 1).
2. Letra más ancha que la de Windows a 768 y 1024 px: la barra no se sale del plano en ninguna vista (tarea 2).
3. Sin WebGL, o si el fragmento 3D no carga: la barra queda con 2D/3D y sin separador suelto, y se puede volver (tarea 1).
4. Un aviso flotante («Demasiados guardados…») o la guía abiertos: la barra se puede pulsar (tarea 2).
5. Un mueble contra la pared de abajo a 768 px con el dedo: su barra de acciones y la nueva no se pisan (tarea 2).

---

### Task 1: una barra para las dos vistas

**Files:**
- Create: `web/src/editor/comunes/ControlesDeVista.tsx`
- Modify: `web/src/editor/Editor.tsx`, `lienzo/Lienzo.tsx`, `vista3d/Vista3D.tsx`, `vista3d/Vista3DSoloVer.tsx`, `GuiaInicial.tsx`, `web/src/textos.ts`
- Test: `Editor.test.tsx`, `lienzo/Lienzo.test.tsx`, `vista3d/Vista3D.test.tsx`, `GuiaInicial.test.tsx`, `web/e2e/anonimo.spec.ts`, `web/e2e/vista3d.spec.ts`

**Interfaces:**
- Produces, en `ControlesDeVista.tsx`:
  - `export const SitioDeControles: Context<HTMLElement | null | undefined>`, con `undefined` por defecto;
  - `export function ControlesDeVista({ children }: { children: ReactNode }): ReactNode`: sin proveedor pinta `children` en su sitio (los tests que montan `Lienzo` solo); con el hueco a `null`, nada; con él, un portal.
- DOM en `Editor`, dentro de `.editor__lienzo`: `div.editor__controles` con `SelectorDeVista` y un `div.editor__hueco` (`ref` de estado). El proveedor envuelve a `Lienzo` y a `Vista3D`.
- `Lienzo` aporta `div.lienzo__controles` (`role="group"`, «Controles del plano») y `Vista3D`, `div.vista3d__controles` (`role="group"`, `vista3d.controles` «Controles de la vista 3D»). Los dos empiezan por un `span.lienzo__separador`: así no queda suelto si no hay controles.
- `Vista3DSoloVer` conserva `.vista3d__barra`: no tiene editor alrededor.
- Textos: `vista3d.ocultarParedes` pasa a «Ocultar paredes»; `vista3d.ocultarParedesPista`, «Ocultar paredes delante».
- El tercer objetivo de la guía pasa de `.lienzo__controles` a `.editor__controles`, y su texto, de «Abajo a la derecha tienes el zoom y Encuadrar» a «Abajo tienes el zoom y Encuadrar» (en el móvil también es verdad).

- [x] **Step 1:** tests que fallan:
  - `Editor`: «Medir» y el grupo «Vista» están dentro de `.editor__controles`; al pulsar «3D», el botón «3D» es **el mismo nodo** y conserva el foco; en 3D no hay «Medir»;
  - `Editor`, sin WebGL: `.editor__controles` tiene «2D» y «3D» y ningún `.lienzo__separador`;
  - `ControlesDeVista`: los tres casos del hueco;
  - `Vista3D`: el botón se llama «Ocultar paredes» y su `title` es «Ocultar paredes delante»;
  - `GuiaInicial`: el tercer paso señala `.editor__controles`.
- [x] **Step 2:** ejecutarlos: FAIL.
- [x] **Step 3:** implementar. Adaptar los tests y e2e que buscan «Ocultar paredes delante» por nombre.
- [x] **Step 4:** `npx tsc -b`, `npm run lint` y `npx vitest run src/editor`: PASS.
- [x] **Step 5:** commit `refactor(web): 2D/3D y los controles de cada vista comparten barra`.

### Task 2: su sitio y su aspecto

**Files:**
- Create: `web/e2e/controles.spec.ts`
- Modify: `web/src/editor/editor.css`, `lienzo/lienzo.css`, `vista3d/vista3d.css`, `lienzo/Lienzo.tsx`, `vista3d/Vista3D.tsx`

**Interfaces:**
- Consumes: el DOM de la tarea 1.
- Produces: `span.controles__texto` en «Medir» y «Encuadrar» (en las dos vistas; el de 3D gana el icono `encuadrar`). Los botones conservan su `aria-label`.

Detalles que no se deducen de los tests:
- `.editor__controles` toma el recuadro que hoy comparten `.lienzo__controles` y `.lienzo__barra`; `.lienzo__controles` se queda sin posición ni fondo. `.editor__vista` pierde su sitio y su sombra.
- `.editor__aviso` y `.guia` suben en todos los anchos: la regla del móvil pasa a ser la general y se borra la repetida.
- El móvil: `.editor__controles` a la derecha, sin selector ni separadores.

- [x] **Step 1:** e2e que fallan, en `controles.spec.ts`:
  - a 768, 1024, 1280 y 1440 px, en 2D y en 3D, con un mueble elegido y `letter-spacing: 0.08em` en la barra: está entera dentro de `.editor__lienzo`, con 8 px a cada lado como mínimo, y centrada (± 1 px);
  - a 1280 px se ve el texto «Medir»; a 1024 px no, y el botón se sigue encontrando por su nombre;
  - con `hasTouch`, a 768 px, los botones miden 44 px como mínimo y la barra del mueble elegido no pisa la nueva;
  - con un aviso flotante (un `p.editor__aviso` añadido a `.editor` con `page.evaluate`: solo se prueba su sitio) y con la guía abierta, `elementFromPoint` en el centro de «Encuadrar» da ese botón;
  - a 390 px, «Medir» y «Encuadrar» a la derecha y sin selector 2D/3D; en 3D, los tres botones dentro de la pantalla, también a 320 px.
- [x] **Step 2:** ejecutarlos: FAIL.
- [x] **Step 3:** implementar.
- [x] **Step 4:** `npx playwright test controles arrastre tableta tactil`: PASS. `npm run build && npx vitest run pruebas-build`: PASS, y apuntar JS y CSS.
- [x] **Step 5:** commit `feat(web): barra única bajo el plano`.

### Task 3: las pistas, en la barra

**Files:**
- Modify: `web/src/editor/lienzo/PistasDelPlano.tsx`, `lienzo/Lienzo.tsx`, `Editor.tsx`, `lienzo/lienzo.css`, `editor.css`, `web/src/textos.ts`, `web/e2e/tableta.spec.ts`
- Test: `lienzo/PistasDelPlano.test.tsx`, `web/e2e/controles.spec.ts`

**Interfaces:**
- Consumes: `.lienzo__controles` (tareas 1 y 2).
- Produces: `PistasDelPlano` pinta el botón «Pistas» (icono `ayuda`, `aria-expanded`, `aria-controls`) y, abierto, `aside.lienzo__pistas` encima de la barra. Va el último dentro de `.lienzo__controles`. Desaparecen `CLAVE_PISTAS_OCULTAS`, la prop `sinPistas` del `Lienzo` y los textos `pistas.ocultar` y `pistas.mostrar`.

- [x] **Step 1:** tests que fallan:
  - empiezan cerradas; el botón las abre y las cierra y lo dice con `aria-expanded`; Escape con el foco en el botón o en la tarjeta las cierra, y no suelta el mueble elegido;
  - siguen cambiando con el paso y con el dedo, también con la tarjeta abierta;
  - e2e a 390, 768 y 1280 px: la tarjeta abierta está entera dentro del plano y no pisa la barra.
- [x] **Step 2:** ejecutarlos: FAIL.
- [x] **Step 3:** implementar. La tarjeta enseña todas las pistas también en el móvil, una por línea. Se borran los estilos de la píldora, los del modo oscuro que ya no hagan falta y la regla `:has(.hoja--abierta)` que las ocultaba. La clave `decorazon.pistasOcultas` que quede en un navegador no molesta: no se limpia.
- [x] **Step 4:** `npm run lint`, `npx tsc -b`, `npm test` y `npm run e2e`: PASS.
- [x] **Step 5:** commit `feat(web): las pistas se abren desde la barra`.

### Task 4: comprobarlo a la vista y documentar

**Files:**
- Modify: `CLAUDE.md`, `web/public/capturas/*.webp` (las del editor)

- [x] **Step 1:** capturas a 390, 768, 1024, 1280 y 1440 px, claro y oscuro: sin nada elegido, mueble elegido, midiendo, pistas abiertas, avisos, 3D, 3D desde dentro y guía en sus tres pasos.
- [x] **Step 2:** repetir la tabla del diagnóstico con el resultado real. La barra del mueble y la nueva no se pisan en ninguna fila.
- [x] **Step 3:** rehacer las capturas de «Cómo funciona» que enseñan el editor (1000 px de ancho, con los ejemplos) y mirarlas en la página.
- [x] **Step 4:** actualizar en `CLAUDE.md` la lección de la barra del editor (dónde están 2D/3D, zoom y pistas, y por qué el selector lo pinta `Editor` y el resto llega por portal) y la de «Desde dentro» si cita el sitio de sus botones.
- [x] **Step 5:** `npm run e2e:cuentas`: PASS. Commit `docs: barra inferior única (plan 37)`.

## Resultado (23 dic 2026)

- Hecho en la rama `feature/barra-inferior-unica`. CSS de arranque: de 46.530 a 45.994 bytes.
- No previsto en el plan: la barra centrada tapaba en el paso 1 la cota de la pared de abajo y su «+». Desde 768 px, `encuadrar` reserva 44 px más por abajo: la estancia sale un 7 % más pequeña a 1280 × 800 y hasta un 29 % en un móvil apaisado de 340 px de alto.
- La revisión final encontró que, al salir la barra de `.lienzo`, la rueda sobre ella ya no hacía zoom y soltar un mueble encima se perdía. Los oyentes van ahora en `.editor__lienzo`. También se corrigieron Escape tras pulsar en la tarjeta de pistas, el mueble tapado en un móvil apaisado y el aviso flotante sobre «Medir» en el móvil.
- Pendiente, menor: con la ficha abierta en un móvil pequeño o apaisado, la tarjeta de pistas tapa casi todo el plano; con Ctrl y la rueda sobre la barra en 3D se amplía la página (ya pasaba).
