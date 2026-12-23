# Plan 36: cabecera de una fila y ficha del mueble en el móvil

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** en el móvil, más sitio para el plano y las medidas y acciones de un mueble con un solo toque.

**Architecture:** los pasos bajan de la cabecera a la barra de abajo (Estancia, Amueblar, Ver en 3D) y la cabecera queda en una fila. La hoja derecha deja de abrirse a mano: sale sola cuando hay algo elegido, con lo que más se usa a la vista y el resto plegado. Nada de eso cambia de tamaño mientras hay un dedo apoyado.

**Tech Stack:** React 19, zustand, CSS, Vitest + Testing Library (jsdom), Playwright. Sin dependencias nuevas.

**Spec:** diseño «Decorazon: rediseño del editor», <https://claude.ai/artifact/JymSGQKd8CiSUtpRVCQkFr> (privado de Angel), lámina «Editor en el móvil». Este plan recoge de él lo necesario. Fuera de alcance: catálogo en pestañas y a tres columnas, barra inferior única del escritorio, colores y bordes.

## Diagnóstico

Medido en un prototipo fuera del repo (23 dic 2026), móvil de 390 × 844 con el salón de ejemplo:

| | Hoy | Prototipo |
|---|---|---|
| Alto de la cabecera | 102 px | 48 px |
| Alto del plano sin nada elegido | 681 px | 735 px |
| Toques para cambiar una medida tras elegir un mueble | 2 (abrir Propiedades, tocar el campo) | 1 |
| CSS de arranque (tope 48.000 bytes) | 47.573 | 47.666 |

- Hoy la hoja de Propiedades enseña primero los cinco botones en dos filas y el nombre; el alto y el giro quedan fuera de la vista.
- **Riesgo principal:** `pulsarElemento` selecciona al apoyar el dedo. Una ficha que sale sola encogería el plano a mitad del arrastre y el mueble se iría de debajo del dedo. En el prototipo, con la ficha y el reencuadre esperando a que se levante el dedo, la distancia dedo-mueble es la misma que hoy (8 px como mucho).

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Barra de abajo | Estancia, Amueblar, Ver en 3D («Ver plano» en 3D) | El diseño dice «Muebles»; «Amueblar» es como se llama el paso en el escritorio y en la guía |
| Pulsar una pestaña | Va a ese paso y abre su hoja; si ya estaba abierta, la cierra | Une el botón del paso y el de la hoja, que hoy son dos |
| Propiedades | Sin pestaña: la ficha sale al elegir algo y se quita con ×, tocando el fondo o con Escape | Sin nada elegido, esa hoja solo decía «Nada seleccionado» |
| Añadir desde el catálogo | El catálogo se cierra y sale la ficha del mueble nuevo | Lo siguiente es colocarlo. Coste: para añadir varios seguidos hay que reabrir el catálogo |
| Ficha de un mueble | A la vista: nombre, acciones y medidas. Plegado en «Forma, color y tienda»: lo demás | Cabe en unos 330 px |
| Ficha en el paso 1 | El panel de hoy, sin plegar | Son pocos campos |
| Nombre propio | Pasa detrás de las medidas, también en el escritorio | Un solo orden en el DOM para los dos |
| Barra flotante del mueble | En el móvil no sale | Sus acciones están en la ficha |
| Chip de avisos | Sigue a la vista con la ficha; se oculta con el catálogo, la estancia o la lista abiertos | Es al mover un mueble cuando hace falta |
| Entrar, Mis diseños, Mi cuenta | En el móvil, en «Más acciones» | Deja sitio al nombre del diseño |
| Sugerencias | En el móvil, también en «Más acciones» | Su sitio lo ocupa el 3D, que se usa más |
| Guardar | Solo icono, como hoy (el diseño lleva texto) | A 320 px el texto deja 65 px al estado de guardado |

## Global Constraints

- CSS de arranque ≤ 48 kB y JS ≤ 620 kB: **no se sube el tope**.
- No se toca `web/src/nucleo`.
- Lo del móvil va por CSS en el corte de siempre (767 px), con el mismo DOM que el escritorio. Objetivos táctiles de 44 px como mínimo.
- El único `role="status"` en reposo sigue siendo el guardado de la barra.
- Rama `feature/cabecera-y-ficha-movil` y un PR. Fusionar y publicar lo decide Angel.

## Review Focus

1. Arrastrar con el dedo un mueble que no estaba elegido: no se escapa del dedo y la ficha sale al soltar (tarea 1).
2. Móvil de 320 px con un diseño de la cuenta de nombre largo y «No se pudo guardar»: la cabecera sigue en una fila y nada se sale de la pantalla (tarea 3).
3. Lista de avisos abierta con un mueble elegido: al cerrarla queda la ficha y el foco vuelve al chip (tarea 2).
4. Girar el móvil o ensanchar la ventana con el catálogo o la ficha abiertos: se ve el escritorio de siempre (tarea 2).
5. Primer uso en el móvil: la guía señala «Amueblar» donde está ahora, abajo (tarea 3).

---

### Task 1: nada cambia de tamaño con el dedo apoyado

**Files:**
- Create: `web/src/editor/comunes/usarAlSoltar.ts`, `web/src/editor/comunes/usarAlSoltar.test.tsx`
- Modify: `web/src/editor/lienzo/Lienzo.tsx`, `web/src/editor/Editor.tsx`
- Test: `web/src/editor/lienzo/Lienzo.test.tsx`, `web/e2e/arrastre.spec.ts`

**Interfaces:**
- Produces: `export function useAlSoltar<T>(valor: T): T`, que devuelve `valor` y, mientras haya algún puntero apoyado en la ventana, el que había al apoyarlo. En `Editor`, `const hayPanel = useAlSoltar(haySeleccion || avisosAbiertos)`.

- [x] **Step 1:** tests que fallan:
  - `useAlSoltar`: sin punteros sigue al valor; con un `pointerdown` conserva el anterior; con dos dedos espera al último; `pointercancel` también suelta;
  - `Lienzo`: un cambio de tamaño con un dedo en el plano no cambia el `transform`; al levantarlo, sí, y también con `pointercancel`;
  - e2e a 1280 px: arrastrar con el ratón una cama **sin seleccionar**; en cada movimiento, el centro de su huella queda a menos de 12 px de donde se cogió. Por el código, hoy la columna derecha aparece al pulsar y el plano se reencuadra bajo el puntero: si este test pasa antes del cambio, apuntarlo y seguir.
- [x] **Step 2:** ejecutarlos: FAIL.
- [x] **Step 3:** implementar. En `Lienzo`, el `ResizeObserver` con `toques.current.size > 0` deja una marca, y el oyente `quitar` que ya existe ajusta cuando no queda ningún dedo (antes de sus `return` tempranos).
- [x] **Step 4:** `npm test` y `npx playwright test arrastre`: PASS.
- [x] **Step 5:** commit `fix(web): el plano no se reencuadra a mitad de un arrastre`.

### Task 2: pestañas de los pasos y ficha que sale sola

**Files:**
- Modify: `web/src/editor/Editor.tsx`, `paneles/PanelPropiedades.tsx`, `paneles/AvisosDelPlano.tsx`, `paneles/ListaDeAvisos.tsx`, `comunes/iconos.ts`, `editor.css`, `web/src/textos.ts`
- Test: `Editor.test.tsx`, `paneles/PanelPropiedades.test.tsx`, `paneles/AvisosDelPlano.test.tsx`, `paneles/ListaDeAvisos.test.tsx`, `web/e2e/arrastre.spec.ts`

**Interfaces:**
- Consumes: `hayPanel` (tarea 1).
- Produces: `Pestanas` en `Editor.tsx` (`nav.editor__pestanas`, `aria-label` «Secciones»); estado `hojaDelPaso: boolean`; la hoja derecha lleva `hoja--abierta` si `hayPanel && !hojaDelPaso`. `AvisosDelPlano` y `ListaDeAvisos` pierden `alAbrir` y `alCerrar`. Textos: `barra.secciones`, `barra.ver3d` «Ver en 3D», `barra.verPlano` «Ver plano», `propiedades.soltar` «Soltar la selección», `propiedades.masDelMueble` «Forma, color y tienda». Icono `cubo`.

Detalles que no se deducen de los tests:
- `hojaDelPaso` se apaga desde una suscripción al almacén cuando cambia la selección a algo o se abren los avisos: así cuenta también añadir desde el catálogo.
- «Forma, color y tienda» es un botón con `aria-expanded` y un `div.panel__resto` que en el móvil se oculta plegado. En el escritorio se ve siempre y el botón y la × llevan `solo-movil`. El plegado empieza cerrado en cada mueble (`key={e.id}`).
- Se ocultan en el móvil la barra flotante, el selector 2D/3D y «Atajos de teclado».

- [x] **Step 1:** tests que fallan:
  - pulsar «Amueblar» desde el paso 1 cambia de paso y abre su hoja; otra vez la cierra; `aria-current="step"` y `aria-expanded` lo dicen;
  - «Ver en 3D» cambia la vista y pasa a decir «Ver plano»;
  - elegir un mueble con el catálogo abierto lo cierra y abre la hoja derecha; añadir desde el catálogo, también; la × suelta la selección y la cierra;
  - ficha: medidas fuera de `.panel__resto`; nombre, variantes, colores y tienda dentro; el botón alterna `aria-expanded`; al elegir otro mueble vuelve plegado;
  - abrir los avisos con un mueble elegido y cerrarlos deja la ficha;
  - e2e a 390 px: tocar un mueble enseña la ficha con «Ancho» y «Duplicar» enteros en pantalla y sin barra flotante; el chip se ve con la ficha y no con el catálogo; cerrar la lista devuelve el foco al chip con y sin mueble elegido; pasar a 1280 px con la ficha abierta deja las tres columnas de siempre, con «Forma» a la vista.
- [x] **Step 2:** ejecutarlos: FAIL.
- [x] **Step 3:** implementar. Se reescriben los tests de lo que cambia a propósito: «Editor: pestañas de las hojas (móvil)», «en móvil el chip abre la hoja…» y el e2e «en móvil la barra se quita con la hoja abierta…».
- [x] **Step 4:** `npm test` y `npx playwright test arrastre`: PASS.
- [x] **Step 5:** commit `feat(web): la ficha del mueble sale sola en el móvil`.

### Task 3: cabecera de una fila

**Files:**
- Modify: `web/src/editor/paneles/BarraSuperior.tsx`, `web/src/editor/editor.css`, `web/src/editor/GuiaInicial.tsx`
- Test: `paneles/BarraSuperior.test.tsx`, `GuiaInicial.test.tsx`, `web/e2e/sugerencias.spec.ts`, `web/e2e/ejemplos.spec.ts`

**Interfaces:**
- Produces: opciones de «Más acciones» con la clase `menu__cuenta` (oculta desde 768 px): «Entrar» sin sesión; «Mis diseños» y «Mi cuenta» con ella. Navegan con `useNavigate`. Desaparecen `menu__sugerencia` y `pestanas__sugerencia`.

- [x] **Step 1:** tests que fallan:
  - el menú tiene «Entrar» sin sesión y va a `/entrar`; con sesión, «Mis diseños» y «Mi cuenta», y no «Entrar»;
  - guía: el segundo paso señala el primero de `.pasos .pasos__paso:last-child` y `.editor__pestanas button:nth-child(2)` que tenga tamaño;
  - e2e a 320, 360 y 390 px: la cabecera mide 60 px como mucho; `document.documentElement` no desborda; «Sugerencias» está en «Más acciones» y abre su diálogo;
  - e2e a 320 px: el anillo de la guía rodea «Amueblar».
  - `e2e/cuentas`, a 320 px, con un diseño de nombre de 60 caracteres y la API cortada: cabecera de 60 px como mucho, sin desbordar, con el nombre y el estado visibles.
- [x] **Step 2:** ejecutarlos: FAIL.
- [x] **Step 3:** implementar. La rejilla de dos filas del móvil se borra entera: `.barra` sigue siendo flex, con el nombre encima del estado. `.guia--arriba` usa el mismo `top` que en el escritorio.
- [x] **Step 4:** `npm test`, `npm run e2e` y `npm run e2e:cuentas`, los dos últimos uno detrás de otro (comparten el puerto 5322): PASS. `npm run build && npx vitest run pruebas-build`: PASS, y apuntar JS y CSS.
- [x] **Step 5:** commit `feat(web): cabecera de una fila en el móvil`.

### Task 4: comprobarlo a la vista y documentar

**Files:**
- Modify: `CLAUDE.md`

- [x] **Step 1:** capturas a 320, 390 y 767 px, claro y oscuro: sin nada elegido, mueble elegido, plegado abierto, grupo, puerta en el paso 1, avisos, catálogo, menú, 3D con un mueble elegido y guía. Y a 768 y 1440 px, para ver que el escritorio solo cambia en el sitio del nombre.
- [x] **Step 2:** repetir la medida del arrastre táctil del prototipo (390 px, mueble sin seleccionar, 20 movimientos): 12 px como mucho entre dedo y mueble, y el alto del plano no cambia hasta soltar.
- [x] **Step 3:** una estancia de 250 × 600 cm: al elegir un mueble el plano se reduce para caber sobre la ficha. Si los muebles quedan demasiado pequeños para cogerlos (menos de 24 px el lado corto de una mesita de 40), parar y consultar. Resultado: 21,5 px a 390 y 7,2 px a 320; Angel decidió que con la ficha abierta el plano conserve el zoom y se desplace lo justo para enseñar el mueble (38,8 y 26 px).
- [x] **Step 4:** actualizar en `CLAUDE.md` la lección de la barra del editor y la del plan 34: qué va en las pestañas, dónde están Sugerencias y la cuenta en el móvil, que la ficha se deriva de la selección y que nada cambia de tamaño con un puntero apoyado. Las capturas de «Cómo funciona» son de escritorio y no enseñan el campo del nombre: no cambian.
- [x] **Step 5:** commit `docs: cabecera y ficha en el móvil (plan 36)`.
