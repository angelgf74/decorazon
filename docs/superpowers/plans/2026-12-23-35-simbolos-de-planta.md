# Plan 35: símbolos de planta

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que en el plano cada mueble se reconozca por su dibujo (cojines, almohadas, senos, fuegos) y no solo por su nombre.

**Architecture:** el símbolo no se dibuja a mano: es el modelo 3D del tipo (`def.modelo3d`) visto desde arriba. Una función pura proyecta sus piezas a trazados SVG, de la más baja a la más alta. `Pieza` los pinta entre la huella y su contorno, y de ahí llegan al editor, el PNG, la hoja, la vista compartida y la miniatura de reserva del catálogo. El suelo se pinta más claro para que la madera destaque sobre la madera.

**Tech Stack:** React 19, SVG, Vitest + Testing Library (jsdom), Playwright. Sin dependencias nuevas.

**Spec:** diseño «Decorazon: rediseño del editor», <https://claude.ai/artifact/JymSGQKd8CiSUtpRVCQkFr> (privado de Angel), lámina Plano. Este plan recoge de él lo necesario. Fuera de alcance: barra inferior única, cabecera móvil, catálogo, propiedades, colores de los bordes, sombras y vetas de la lámina.

## Diagnóstico

- `Pieza` (`web/src/editor/lienzo/capas/Pieza.tsx`) rellena la huella con el color de la **primera** zona. Una cama es un rectángulo marrón (sus patas) y una planta, un cuadrado teja (su maceta).
- El suelo de serie es `#C8A77D`, el mismo tono que la madera clara: una estantería o un escritorio se confunden con él.
- Los 59 tipos tienen `modelo3d`, y ya viaja en el JavaScript de arranque con el catálogo: proyectarlo no descarga nada nuevo.
- Prototipo hecho fuera del repo (23 dic 2026) con los 59 tipos y los tres ejemplos: 2,9 trazados por mueble de media, 19 el que más (sofá rinconera), 0,02 ms por mueble.
- Arranque: JS 596.684 bytes de 620.000; CSS 47.522 de 48.000.

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Origen del dibujo | Proyección del modelo 3D | Cubre los 59 tipos, sus variantes y medidas; un tipo nuevo sale solo |
| Huella | Sigue debajo, con el color de la primera zona, y es lo único que se pulsa | Tapa los huecos de las piezas que se omiten; seleccionar y arrastrar no cambian |
| Contorno | Encima del símbolo, en la caja que usan los conflictos | El rojo de un choque no puede quedar tapado |
| Dibujo que no llena su caja | `cortina`, `perchero`, `lampara-pie`, `planta`, `bide`, `inodoro`, `silla-oficina`: huella transparente y contorno al 25 % | Una planta no es un cuadrado. Lista fija: medir la cobertura fallaba en columna, lavavajillas y cuna |
| Piezas finas | Se omiten las de menos de 3 cm vistas desde arriba (tiradores, grifos), salvo que no quede otra | A escala de plano son ruido |
| Piezas tapadas | Se omiten las que quedan enteras bajo una pieza rectangular opaca más alta | Menos nodos: la cuna pasa de 32 a 5 |
| Color | El de cada zona. Una cama enseña la ropa y un módulo bajo, la encimera | Es lo que se ve desde arriba y en 3D |
| Suelo | Mezclado con un 60 % de blanco en todos los planos 2D. El 3D y el selector siguen con el color exacto | `#C8A77D` queda en `#E9DCCB`. A cambio, el plano ya no enseña el tono exacto |

## Global Constraints

- CSS de arranque ≤ 48 kB y JS ≤ 620 kB: **no se sube el tope**.
- No se toca `web/src/nucleo` (viaja dentro de `decorazon-mcp`): lo que hace falta ya se exporta (`cajaDePieza`, `PiezaLocal`).
- No cambian conflictos, imán, cotas, aperturas, nombres ni el orden de pintado de `CapaElementos`.
- Al tocar `lienzo.css` se revisa `ESTILOS_DEL_PLANO`: el PNG no ve las hojas de estilo.
- Rama `feature/simbolos-de-planta` y un PR. Fusionar y publicar lo decide Angel.

## Review Focus

1. Mueble girado un ángulo cualquiera y volteado: el símbolo cae dentro de su contorno (tarea 1).
2. Mueble en conflicto o seleccionado: el rojo y el halo se ven enteros, también en una planta (tarea 2).
3. Diseño importado con un tipo que ya no existe o un color que no es hexadecimal: se pinta y no falla (tareas 2 y 3).
4. Plano descargado en PNG: igual que en pantalla, sin tubos convertidos en líneas finas (tarea 2).
5. Diseño de 100 muebles: arrastrar uno no vuelve a proyectar los otros 99 (tarea 2).

---

### Task 1: proyectar el modelo desde arriba

**Files:**
- Create: `web/src/editor/lienzo/simbolo.ts`
- Test: `web/src/editor/lienzo/simbolo.test.ts`

**Interfaces:**
- Consumes: `DefinicionTipo.modelo3d`, `cajaDePieza`, `PiezaLocal`, `Elemento` (núcleo).
- Produces:

```ts
/** Un trazado del símbolo, en cm y en el sistema local del mueble (centro en 0,0, sin girar). */
export interface Trazo { d: string; color: string; opacidad: number; /** Solo en tubos: ancho del trazo en cm; sin relleno. */ grosor?: number }
export function simboloDe(def: DefinicionTipo, e: Elemento): Trazo[]
/** false en los tipos cuyo dibujo no llena su caja. */
export function llenaSuHuella(def: DefinicionTipo): boolean
```

Cómo se proyecta cada forma, con coordenadas redondeadas a 0,1 cm:

| Forma | Trazado |
|---|---|
| `caja`; `extrusion` de alzado o perfil; `revolucion` de 4 lados | Rectángulo de `cajaDePieza`, con esquinas de `radio` si la caja lo lleva |
| `cilindro`; `revolucion` | Elipse del radio mayor (`escalaY` en y). Si es hueca, también su borde interior: el radio menor a menos de 0,5 cm de lo más alto, si pasa de 3 cm y deja 1 cm de pared |
| `extrusion` de planta | Contorno y huecos en un mismo `d` (`evenodd`) |
| `tubo` | Línea por sus puntos, con `grosor` = 2 · `r` |

Color: `p.color`, si no `e.colores[p.zona]`, si no el de serie de la zona, si no `#cccccc`. Opacidad 0,35 con `material: 'mampara'` y 1 en lo demás. Orden: por `z1` de su caja, de menor a mayor.

- [x] **Step 1:** tests que fallan:
  - cama por defecto: el último trazo es de la ropa y hay dos almohadas (dos trazos de igual tamaño, uno a cada lado de x = 0);
  - sofá de 3 plazas y de 2: cambia el número de trazos;
  - sofá rinconera a izquierda y a derecha: `d` distintos;
  - lámpara de pie: el trazo de la pantalla tiene dos subtrazados (dos `M`);
  - cómoda: ningún trazo de menos de 3 cm; cuadro (fondo 3) y espejo: al menos uno;
  - cuna: menos de 10 trazos;
  - `colores: {}`: usa los de serie; tipo sin `modelo3d`: `[]`;
  - `llenaSuHuella`: false justo en los 7 ids de la tabla, y los 7 existen en `catalogoBase`;
  - para los 59 tipos: algún trazo, ningún `NaN` en `d` y como mucho 25 trazos.
- [x] **Step 2:** `npx vitest run src/editor/lienzo/simbolo.test.ts`: FAIL, el módulo no existe.
- [x] **Step 3:** implementar `simbolo.ts`.
- [x] **Step 4:** el mismo comando: PASS.
- [x] **Step 5:** commit `feat(web): símbolo de planta a partir del modelo 3D`.

### Task 2: pintarlo en el plano

**Files:**
- Modify: `web/src/editor/lienzo/capas/Pieza.tsx`, `web/src/editor/lienzo/lienzo.css`, `web/src/editor/hoja/exportarPlano.tsx`
- Test: `lienzo/capas/CapaElementos.test.tsx`, `hoja/exportarPlano.test.ts`, `paneles/MiniaturaDeTipo.test.tsx`

**Interfaces:**
- Consumes: `simboloDe`, `llenaSuHuella` (tarea 1).
- Produces: dentro de cada `[data-elemento]`, en este orden: `.capa-elementos__halo`, `.capa-elementos__huella`, `g.capa-elementos__simbolo`, `.capa-elementos__contorno`, `.capa-elementos__apertura`.

Detalles que no se deducen de los tests:
- El grupo lleva `transform="translate(x y) rotate(giro)"` y `pointerEvents="none"`. Los trazos con relleno llevan borde `#2b2622` al 55 % y 0,8 px.
- `.lienzo__svg path` y `ESTILOS_DEL_PLANO` ponen `vector-effect: non-scaling-stroke`, que dejaría un tubo de 4 cm en una línea de 4 px. Los tubos llevan `style={{ vectorEffect: 'none' }}`: gana a las dos hojas y no gasta CSS de arranque.
- El trazo pasa de `.capa-elementos__huella` a `.capa-elementos__contorno` (`fill: none; pointer-events: none`) en `lienzo.css` y en `ESTILOS_DEL_PLANO`. En `[data-conflicto]`, además, `stroke-opacity: 1`.
- `Pieza` va con `memo`: el núcleo conserva la referencia de los muebles que no cambian.

- [x] **Step 1:** tests que fallan:
  - cama girada 90°: hay símbolo, su `transform` lleva posición y giro, y el orden es el de Produces;
  - planta: huella `transparent` y contorno con `stroke-opacity` 0.25; armario: huella con su color y contorno sin esa opacidad;
  - tipo desconocido: huella y contorno, sin símbolo;
  - silla de oficina: sus tubos llevan `vector-effect: none`;
  - `svgDelPlano`: contiene `capa-elementos__simbolo` y la regla de `.capa-elementos__contorno`;
  - con 3 muebles, cambiar la posición de uno llama a `simboloDe` una vez (espía con `vi.mock`).
- [x] **Step 2:** `npx vitest run src/editor/lienzo src/editor/hoja src/editor/paneles`: FAIL en los nuevos.
- [x] **Step 3:** implementar. En `exportarPlano.test.ts`, la lista de reglas exigidas pasa de `__huella` a `__contorno`; los demás tests que buscan `__huella` no se tocan.
- [x] **Step 4:** `npm test`: PASS. `npm run build && npx vitest run pruebas-build`: PASS, y apuntar JS y CSS de arranque.
- [x] **Step 5:** commit `feat(web): los muebles se dibujan con su símbolo en el plano`.

### Task 3: suelo más claro

**Files:**
- Modify: `web/src/editor/lienzo/capas/comun.ts`, `CapaPlanta.tsx`, `CapaAberturas.tsx`
- Test: `web/src/editor/lienzo/capas/comun.test.ts` (nuevo), `hoja/exportarPlano.test.ts`

**Interfaces:**
- Produces: `export function sueloEnPlano(color: string): string` en `comun.ts`.

- [x] **Step 1:** tests que fallan: `sueloEnPlano('#c8a77d')` es `'#e9dccb'`; `'#fff'` y `'#ffffff'` dan `'#ffffff'`; `'red'` y `''` vuelven igual (`validarDocumento` admite cualquier texto). En `svgDelPlano`, el suelo y el vano de la puerta llevan el color aclarado y ninguno el original.
- [x] **Step 2:** ejecutarlos: FAIL.
- [x] **Step 3:** implementar: cada canal, `Math.round(c * 0.4 + 255 * 0.6)`, para `#rgb` y `#rrggbb`. Usarla en el polígono del suelo y en los dos `.capa-aberturas__vano`.
- [x] **Step 4:** `npm test`: PASS.
- [x] **Step 5:** commit `feat(web): suelo más claro en el plano`.

### Task 4: comprobarlo a la vista, capturas y documentación

**Files:**
- Modify: `web/e2e/arrastre.spec.ts`, `web/public/capturas/{estancia,amueblar,avisos,compartir}.webp`, `CLAUDE.md`

- [x] **Step 1:** e2e nuevo: arrastrar una planta cogiéndola por una esquina de su caja, donde no hay dibujo, la mueve.
- [x] **Step 2:** `npm run e2e` y `npm run e2e:cuentas`, uno detrás de otro porque comparten el puerto 5322: PASS.
- [x] **Step 3:** mirar capturas de los tres ejemplos a 1440 y 390 px, en claro y oscuro; el PNG de «Descargar plano»; la hoja para imprimir; y un plano con conflicto y selección sobre una planta. Los nombres se tienen que leer encima de los símbolos.
- [x] **Step 4:** medir un arrastre con 100 sofás rinconera (1.900 trazados) antes y después, con la CPU de Chromium a 4×. Si el fotograma medio empeora más de un 25 %, parar y consultar.
- [x] **Step 5:** rehacer las cuatro capturas de «Cómo funciona» (1000 px de ancho, coherentes con su `alt`). `vista-3d.webp`, las miniaturas y los ejemplos son 3D: no cambian.
- [x] **Step 6:** en `CLAUDE.md`, una lección: el símbolo sale de `modelo3d`, qué se omite, la lista de los 7, por qué los tubos llevan `vectorEffect`, que el suelo se aclara solo en 2D y que cambiar un modelo cambia también el plano.
- [x] **Step 7:** commit `docs: símbolos de planta (plan 35)`.
