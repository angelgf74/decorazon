# Plan 41: enseñarlo y entenderlo (fase 2 de la segunda ronda)

Detalle de la fase 2 de la [hoja de ruta](2026-12-24-40-segunda-ronda-hoja-de-ruta.md): M-51, M-52, M-53, M-59 y M-60 de [`docs/mejoras.md`](../../mejoras.md). Se ejecuta tarea a tarea, con el test que falla primero.

**Objetivo:** compartir sin salir del editor, y que los avisos y las paredes se entiendan de un vistazo.

**Enfoque:** solo cambia `web/src`, fuera de `web/src/nucleo`. La API ya devuelve lo que hace falta (`RespuestaDeDiseno.Enlace`) y el MCP no se toca: se publica solo la web.

## Límites

- Arranque: 48 000 B de CSS (hoy 43 141) y 620 kB de JS (hoy unos 578). El diálogo de compartir y su CSS se cargan aparte.
- El único `role="status"` del editor en reposo sigue siendo el guardado; lo demás se anuncia con `aria-live`.
- El plano exportado, la hoja para imprimir y la vista compartida no cambian.
- Nada personal en la analítica: ni ids de diseño ni nombres.

## Diagnóstico

| Mejora | Lo que pasa hoy |
|---|---|
| M-51 | `DialogoCompartir` solo se monta en `MisDisenos.tsx`. Pide un `ResumenDiseno`, pero solo usa `id`, `nombre` y `enlace` |
| M-52 | Cada choque es una entrada. 3 muebles apilados: 6 avisos de 3 parejas. 5 muebles: 17 avisos de 10 parejas. «La puerta del armario choca con la cama» y «El armario y la cama se solapan» se arreglan con el mismo movimiento |
| M-53 | El panel dice «Pared 1» y el plano no dice cuál es |
| M-59 | Error y aviso se distinguen solo por el color, en la lista y en el plano. El buscador solo anuncia que no hay resultados |
| M-60 | A 390 px, el chip «Todo cabe y se abre» tapa la cota de arriba; «Ordenar por» puede quedar en otra línea que su lista; la instrucción de la cinta está en un `title`, que con el dedo no se ve |

## Tarea 1: compartir desde el editor (M-51)

**Ficheros:** crear `web/src/editor/paneles/CompartirDesdeEditor.tsx` y `web/src/disenos/compartir.css`; modificar `DialogoCompartir.tsx`, `disenos.css`, `BarraSuperior.tsx`, `iconos.ts`, `textos.ts`; tests en `BarraSuperior.test.tsx`, `DialogoCompartir.test.tsx` y `e2e/cuentas/cuentas.spec.ts`.

**Interfaz:** `DialogoCompartir` recibe `diseno: Pick<ResumenDiseno, 'id' | 'nombre' | 'enlace'>` y `origen: 'lista' | 'editor'`, que viaja en `evento('enlace-creado', { origen })`: es lo que dirá si esto sirvió. Las reglas `.dialogo-compartir*` pasan de `disenos.css` a `compartir.css`, que importa el diálogo.

La opción «Compartir» va la primera de «Más acciones», y lo que hace depende del diseño:

| Situación | Qué pasa |
|---|---|
| De la cuenta y guardado | Pide el diseño (`obtenerDiseno`) para saber su enlace actual y abre el diálogo |
| De la cuenta, con cambios sin subir | La opción sale desactivada y dice «Compartir (falta guardar)». El enlace enseña lo guardado, no lo que se ve |
| Anónimo, sin sesión | «Para compartirlo, guarda el diseño en una cuenta. Es gratis.» → «Crear cuenta» lleva a `/registro`, que ya se lleva el diseño |
| Anónimo, con sesión | El mismo aviso con «Guardar en mi cuenta», que hace lo que ya hace ese botón. Después se comparte desde el menú |

- El diálogo se carga con `lazy` al elegir la opción, dentro de `SinFallos`. Si falla la carga o `obtenerDiseno`, el error sale en el aviso del editor.
- Tests: las cuatro filas; que un diseño ya compartido abre con su enlace y no ofrece crear otro; que al cerrar, el foco vuelve a «Más acciones»; que el error de red se dice.
- En `e2e:cuentas`: crear el enlace desde el editor, abrirlo sin sesión y verlo marcado como «Compartido» en Mis diseños.
- `pruebas-build`: `index.html` no enlaza el fragmento del diálogo.

**Por qué no abrir el diálogo solo tras guardar en la cuenta:** hay que esperar a que se abra el diseño nuevo y pasarle la intención por la ruta. Se añade si se ve que la gente se queda ahí.

## Tarea 2: una entrada por pareja (M-52)

**Ficheros:** `web/src/editor/estado/conflictos.ts` (+ test nuevo), `ListaDeAvisos.tsx`, `AvisosDelPlano.tsx`, `CapaPines.tsx`, `editor.css` y sus tests.

**Interfaz**, en `conflictos.ts`; sustituye a `ordenarConflictos`:

```ts
export interface GrupoDeAvisos { principal: Conflicto; otros: Conflicto[] }
export function agruparConflictos(cs: Conflicto[]): GrupoDeAvisos[]
export function useGruposDeAvisos(): GrupoDeAvisos[]
```

- Clave: los `ids` ordenados. Lo que solo nombra un mueble (sale de la estancia, no cabe bajo el techo) forma el grupo de ese mueble.
- `principal`: el más grave y, a igualdad, el que no es de tipo `apertura` (el solape antes que el cajón); si aún empatan, el primero que salió.
- Orden: grupos con error delante; dentro, por el orden de salida.
- **Un solo número para todo:** la lista, los números del plano (en el punto del principal), el chip y el anuncio cuentan grupos. `useGruposDeAvisos` guarda el resultado por referencia de los conflictos, como `conflictosDe`: lo leen tres componentes en cada paso de un arrastre.
- En la lista, los `otros` van debajo del principal, dentro del mismo botón y en letra más pequeña. No se pliega nada.
- `CapaConflictos` (las zonas en rojo) y la 3D siguen usando todos los conflictos.
- Tests: 5 muebles apilados dan 10 entradas y el chip dice «10 avisos»; ids en otro orden son la misma pareja; un error y un aviso de la misma pareja cuentan como error; todos los mensajes siguen en la lista.

## Tarea 3: qué pared es cada una (M-53)

**Ficheros:** `CapaCotas.tsx`, `Lienzo.tsx`, `lienzo.css` y sus tests.

- `CapaCotas` recibe `conNumeros?: boolean`. Con él, cada cota lleva «Pared n» en otra línea, a 15 px hacia fuera de la medida (arriba, salvo en las paredes de abajo). Caben: la cota va a 34 px del muro y el margen del encuadre es de 64.
- El `Lienzo` lo pasa en el paso 1 cuando lo elegido es una pared, una puerta, una ventana o un radiador. Sin nada elegido, las cotas quedan como hoy.
- La pared de la pieza elegida va resaltada, como la pared elegida.
- Tests: con una puerta elegida salen tantos números como paredes y el resaltado cambia al cambiar «Pared» en el panel; con una columna, con nada o midiendo, ninguno. En el e2e, a 390 y 1280 px, ningún número se sale del plano ni pisa su medida.
- `ESTILOS_DEL_PLANO` no cambia, porque la hoja nunca pasa `conNumeros`; un test lo comprueba.

## Tarea 4: gravedad y búsqueda sin depender del color (M-59)

**Ficheros:** `ListaDeAvisos.tsx`, `CapaPines.tsx`, `editor.css`, `lienzo.css`, `PanelCatalogo.tsx`, `textos.ts`; crear `web/src/editor/comunes/usarAnuncio.ts`.

- **Forma:** error, círculo; aviso, cuadrado de esquinas redondeadas. Igual en la lista y en el plano.
- **Texto:** cada entrada empieza por «Error:» o «Aviso:» en `solo-lectores`.
- **Búsqueda:** `useAnuncio` sale de `AvisosDelPlano` a `usarAnuncio.ts` y recibe el texto ya hecho. Conserva los 600 ms de retardo y no anunciar lo que ya había. El catálogo lo usa en una región `aria-live` que está siempre: «Ningún mueble coincide», «1 mueble» o «n muebles». El texto visible de «sin resultados» pierde su `role="status"` para no leerse dos veces.
- Tests: forma y texto por gravedad; teclear seguido anuncia una vez, con el final; borrar la búsqueda vacía el anuncio.

## Tarea 5: retoques de móvil (M-60)

**Ficheros:** `AvisosDelPlano.tsx`, `editor.css`, `PistasDelPlano.tsx`, `Lienzo.tsx`, `MisDisenos.tsx`, `disenos.css`, `textos.ts`.

- **Chip:** hasta 767 px se lee «Todo cabe»; « y se abre» va en un `<span>` que oculta el CSS. El anuncio para el lector de pantalla sigue entero. Se descarta reservar sitio arriba porque quitaría zoom al plano.
- **«Ordenar por»:** la etiqueta y su lista, en un contenedor que no se parte.
- **Cinta:** al pulsar «Medir» sale sobre la barra «Toca el primer punto» y, tras fijarlo, «Toca el segundo punto»; con ratón, «Pulsa…». Se quita al fijar el segundo. Usa la tarjeta de las pistas, sin capturar el puntero, para poder medir debajo. Midiendo, el botón de pistas se cierra y queda desactivado, no oculto: si se fuera, la barra cambiaría de ancho bajo el puntero.
- Tests: en el e2e a 360 y 390 px, el chip no pisa la cota de arriba en una estancia rectangular, ni con «Todo cabe» ni con avisos; `medir.spec.ts` sigue los dos textos y mide pulsando sobre la tarjeta.

## Tarea 6: cierre

1. Vitest, tsc, lint, build con `pruebas-build`, Playwright y después `e2e:cuentas` (comparten el puerto 5322).
2. Recorrido con capturas a 360, 390, 768 y 1280 px, claro y oscuro.
3. Revisar si las capturas `avisos` y `compartir` de «Cómo funciona» quedan viejas. La de avisos cambia seguro: se rehace.
4. `CLAUDE.md`, `docs/mejoras.md` y el resultado en este plan.
5. Revisión independiente de la rama. Subir, fusionar y publicar, solo con el sí de Angel.

Un commit por tarea. La 4 va después de la 2, porque tocan la misma lista; las demás son independientes.

## Resultado (24 dic 2026, PR #111; publicada la web `20261224-165208-f63c50d`)

Hechas las tareas 1 a 5. Tres muebles apilados con la puerta delante dan 5 entradas; el ejemplo de «Cómo funciona» baja de 5 a 3. Arranque: 43,4 kB de CSS y unos 2 kB más de JS; el diálogo de compartir va aparte (3,6 kB).

Cambios respecto a lo escrito arriba:

- El código de la tarea 1 está en `paneles/usarCompartir.tsx` (un hook), no en un componente `CompartirDesdeEditor`: carga el diálogo y el diseño a la vez, y así un fallo se puede reintentar.
- El nombre de la pared va a 17 px de la medida, no a 15: las cajas de texto miden 16.
- En el entrante de una L, los textos de sus dos paredes van a tres cuartos de cada una, lejos de la esquina que comparten; en el centro se pisaban en un móvil.
- El anuncio de la búsqueda lleva lo buscado («2 muebles para «silla»»): dos búsquedas con el mismo número no se distinguían.
- «Más acciones» se salta las opciones desactivadas al recorrerlo con las flechas; con «Compartir» desactivada, que va la primera, no se podía avanzar.
- Si se edita mientras se abre el diálogo de compartir, no se abre y lo dice.
- En la pared vertical de ese entrante, el nombre va al lado contrario de la esquina: con la letra de Linux, más ancha, los dos nombres se pisaban (lo vio el CI).

**Pendiente menor:** el build saca ahora un fragmento de arranque llamado `analitica-….js`. Hoy no lo filtran EasyList, EasyPrivacy ni la lista española, pero un bloqueador que lo hiciera dejaría la web en blanco: conviene darle otro nombre.

**Aceptado:** en un móvil con la ficha abierta, el nombre de la pared de abajo puede quedar debajo de la ficha.

## Lo que más puede fallar

- **Contar distinto en dos sitios.** El chip, la lista, los números del plano y el anuncio tienen que salir de `useGruposDeAvisos`; el test de la tarea 2 los compara entre sí.
- **Compartir una versión vieja.** Por eso no se abre con cambios sin subir. Si se edita en otra pestaña, vale lo de siempre: el enlace enseña lo último guardado.
- **Una planta en L** puede tener una cota corta arriba a la izquierda, y ahí el chip aún puede taparla. Se acepta: moviendo el plano se ve.
- **Paredes muy cortas** (menos de unos 50 px en pantalla): los textos de dos paredes seguidas pueden tocarse, como ya pasa con las medidas.

## Fuera de esta fase

- Muebles nuevos en el catálogo: dependen de `catalogo-sin-resultados` de WebAnalytics, pendiente de Angel. Si llegan antes de empezar, se valoran como tarea aparte.
- Que «Añadir puerta» use otra pared que no sea la 1 cuando no hay ninguna elegida: con el número a la vista, primero ver si sigue molestando.
