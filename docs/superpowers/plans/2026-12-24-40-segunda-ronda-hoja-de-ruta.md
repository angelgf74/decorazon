# Plan 40: hoja de ruta de la segunda ronda de mejoras

Orden de las mejoras M-49 a M-60 de [`docs/mejoras.md`](../../mejoras.md). Sigue a la [primera hoja de ruta](2026-11-06-12-mejoras-hoja-de-ruta.md), de la que solo queda pendiente M-33 (inglés). Una fase = una rama, un PR y una publicación. La fase 1 está detallada aquí; las demás llevan un esbozo y su plan se escribe al arrancarlas.

**De dónde sale:** un recorrido de la app en local como usuario nuevo (24 dic 2026, Chromium, 1280 × 800 y 390 × 844 con táctil simulado) contrastado con el código. **No hay datos de uso**: el orden puede cambiar con los de WebAnalytics (ver «Datos que cambiarían el orden»).

## Orden

| Fase | Mejoras | Publica | Por qué en este sitio |
|---|---|---|---|
| 1. Que el primer diseño salga bien | M-49, M-50, M-58 | web y después MCP | Lo primero que ve cualquier usuario nuevo, y un «Todo cabe y se abre» que no es verdad |
| 2. Enseñarlo y entenderlo | M-51, M-52, M-53, M-59, M-60 | web | Baratas y sin tocar el núcleo; M-52 se mide mejor cuando M-49 haya quitado avisos |
| 3. Entrar y comprar | M-55 y M-54, en dos PR | API y web | M-55 toca la autenticación: se publica sola |
| 4. Según el uso | M-56, M-57 | web; API y web | Las que más dependen de los datos |

Regla de cada fase: la de la primera hoja de ruta (tests primero, revisión, CI en verde, y publicar solo con el sí de Angel). Límites que siguen valiendo: 48 000 B de CSS y 620 kB de JS en el arranque (hoy 43 141 y 578 325), nada personal en la analítica, y la web publicada antes que el MCP.

## Fase 1: que el primer diseño salga bien

**Objetivo:** amueblar a clics no llena el plano de avisos, y dos piezas de la estancia que se pisan se avisan.

**Punto de partida medido** (24 dic 2026, llamando al núcleo):

| Caso | Hoy |
|---|---|
| Dormitorio 400 × 330, cama, armario, dos mesitas y cómoda, todo a clics | 19 avisos |
| Salón 450 × 400, sofá, mesa de centro, mueble TV, sillón y estantería | 13 avisos |
| Duplicar un mueble solo en una sala de 12 × 12 m | avisos nuevos en 49 de 59 tipos |
| Puerta y ventana en la misma pared, dos puertas, puerta y radiador, dos columnas | 0 avisos, superpuestos |

### Tarea 1: sitio libre para un mueble (M-49)

**Ficheros:** crear `web/src/nucleo/edicion/sitioLibre.ts` y su test; exportar en `web/src/nucleo/index.ts`; usar en `web/src/editor/estado/elementos.ts` y `web/src/editor/paneles/PanelCatalogo.tsx`.

**Interfaz:** `sitioLibre(doc, catalogo, elemento, seguir?: () => boolean): { posicion: Punto; rotacion: number }`. `elemento` llega con sus medidas, variantes y la posición preferida; no hace falta que esté en `doc`.

- Candidatos: primero la posición preferida; después una rejilla sobre la caja de la planta, del más cercano al más lejano. El paso es de 20 cm y crece para no pasar de 400 puntos. Se prueba entera con el giro del elemento y, si nada queda limpio, con 90, 180 y 270 grados más. Cada candidato pasa por `imantar`.
- Puntuación: errores del mueble, luego avisos, luego orden. El primero sin ninguno gana; si no lo hay, el mejor visto.
- Coste: `detectarConflictos` solo con los muebles cercanos al candidato (el radio de los dos más 170 cm, el del prototipo) y contando solo los conflictos que nombran al mueble. Es una aproximación para elegir sitio; los avisos que se enseñan siguen saliendo de la detección completa.
- `seguir` corta la búsqueda y devuelve lo mejor visto. La web lo corta a los 120 ms. El primer candidato es el sitio de hoy, así que nunca queda peor que ahora.

**Por qué con tope:** el prototipo tardó como mucho 124 ms por clic en estancias normales, pero en una de 10 × 10 m con 60 escritorios en L llevaba 801 candidatos a los 15 s, sin encontrar sitio. En un móvil será más lento (no medido).

**Resultado del prototipo**, con una puerta en la pared 1: dormitorio, salón y cocina 350 × 300 (dos módulos bajos, frigorífico, mesa y dos sillas), sin errores ni avisos; baño 250 × 200 (inodoro, lavabo, ducha y bidé), 0 errores y 3 avisos.

**En el editor:**
- Pulsar en el catálogo y `duplicar` usan `sitioLibre`; al duplicar, la posición preferida es la de la copia de hoy (+20, +20).
- **Soltar arrastrando no cambia:** el mueble se queda donde se suelta. `anadirTipo` necesita distinguir los dos casos.
- `anadirElemento` y `duplicarElemento` del núcleo **no cambian**: el MCP recibe coordenadas y no paga esta CPU.
- Todo es un solo paso de deshacer.

**Tests:** los cuatro casos de la tabla y el prototipo; el primer mueble sigue en el centro; estancia en L (nunca fuera de la planta); sala llena (devuelve la posición preferida o una mejor); `seguir` que corta al primer candidato; duplicar un bloqueado; soltar arrastrando encima de otro. `e2e/arrastre.spec.ts` cuenta con que la segunda mesita nace encima de la primera: hay que recolocarla en el test sin quitar lo que comprueba (cruzar por encima al arrastrar).

### Tarea 2: avisar de lo que se pisa en la estancia (M-50)

**Ficheros:** `web/src/nucleo/conflictos/{tipos,mensajes,detectar,estancia}.ts` y sus tests; `mcp/src/herramientas/conflictos.ts:14` y `mcp/src/resumen.ts:37`, que enumeran los tipos.

Tipo nuevo `solapeEnEstancia`, con los dos ids y `zona`, por encima de `TOLERANCIA_CM`:

| Pareja | Cuándo | Gravedad |
|---|---|---|
| Puerta, ventana o radiador en la misma pared | Se cruzan a lo largo **y en altura** | error |
| Columna y puerta, ventana o radiador | La columna entra en el hueco o en el radiador | error |
| Dos columnas | Se cruzan | aviso: puede ser un pilar en L a propósito |

- Mirar la altura es obligatorio: un radiador bajo una ventana y un montante sobre una puerta son normales y no deben avisar.
- **Se avisa, no se rechaza** (`comprobarEstancia` no cambia): los diseños guardados que ya lo tengan deben seguir abriéndose y editándose.
- Mensaje con la forma de los demás: «La puerta y la ventana se solapan 82 cm».
- Fuera: el barrido de una puerta contra un radiador o una columna y las vigas. Se apunta como pendiente.

**Tests:** cada fila con su caso que sí y su caso que no; radiador bajo ventana y ventana sobre puerta, sin aviso; paredes distintas, sin aviso; pulsar el aviso lleva al paso 1 y selecciona la pieza (`destino` de `ListaDeAvisos.tsx` ya admite aberturas y estructura); su número sale en el plano (`pines.ts` solo sabe dibujar el contorno de una abertura si el conflicto trae `zona`); los tres ejemplos del inicio siguen sin conflictos.

### Tarea 3: tramo libre al añadir a una pared (M-50)

**Ficheros:** `web/src/nucleo/edicion/estancia.ts` y su test.

`anadirAbertura` y `anadirEstructura` (radiador) eligen, en la pared pedida, el hueco más cercano al centro que no pise otra pieza, con la misma regla de altura. Si no cabe en ningún tramo, se centra como hoy y sale el aviso. No cambia de pared por su cuenta. Las columnas y vigas siguen igual.

En el MCP, `anadir_abertura` sin `posicion` pero con `ancho` recentra por su cuenta (`centrado`, `mcp/src/herramientas/estancia.ts`): hay que usar la misma regla o desharía el tramo libre. Con `posicion`, manda la que se pide.

### Tarea 4: franja delante de las ventanas (M-58)

**Ficheros:** `web/src/nucleo/conflictos/{estancia,detectar,mensajes}.ts` y sus tests.

Hoy la franja es de 10 cm (`FRANJA_CM`): un armario a 15 cm delante de una ventana que no abre hacia dentro no avisa. Propuesta: el error de 10 cm se queda y se añade un **aviso** entre 10 y 30 cm, con mensaje propio («El armario queda a menos de 30 cm de la ventana»), sin repetirlo si ya hay error de esa pareja.

- 30 cm es el `HUECO_IGNORADO_CM` que ya existe: menos de eso no se usa como paso. Es una decisión de este plan, no una norma.
- El **radiador se queda en 10 cm**: no se ha comprobado qué distancia es razonable y un sofá cerca de un radiador es corriente.
- Solo cuenta lo que llega a la altura de la ventana y no es `sobreVentana`, como hoy.

### Tarea 5: cierre

- Vitest, lint, build, `e2e`, `e2e:cuentas` y los tests, tipos y build de `mcp/` (cambia el núcleo).
- Repetir el recorrido a 1280 y 390 px y comparar con la tabla de partida.
- Volver a medir el peor caso del MCP (100 muebles, 50 aberturas y 50 columnas): la detección hace un trabajo nuevo.
- `CLAUDE.md`, `mejoras.md` y las capturas de «Cómo funciona» que enseñen algo distinto.
- Publicar la web y **después** el MCP.

### Riesgos

- Un diseño ya guardado puede enseñar avisos que ayer no tenía. Es lo que se busca, pero conviene decirlo en el PR.
- El sitio elegido es «libre», no «bonito»: el prototipo deja la cama en mitad del cuarto. Pegar a la pared lo que va contra ella (cama, armario) queda fuera hasta ver cómo se usa.

### Resultado (24 dic 2026, PR #110, web y MCP publicados)

| Caso | Antes | Ahora |
|---|---|---|
| Dormitorio, 5 muebles a clics, con puerta, ventana y radiador | 19 avisos (sin ventana ni radiador) | 0 |
| Salón, 5 muebles a clics | 13 avisos | 0 |
| Puerta, ventana y radiador añadidos a la misma pared | superpuestos y «Todo cabe» | uno al lado del otro |
| Baño de 250 × 200 con puerta, ventana, radiador y 4 sanitarios | sin medir | 1 error y 3 avisos: no caben todos |

Lo que cambió respecto a lo escrito arriba:

- **La primera versión fallaba en el móvil.** Con la CPU frenada ×6 el tope de 120 ms cortaba la búsqueda y quedaban 9 avisos en el dormitorio. Se arregló con un descarte barato antes de `detectarConflictos` (lo que se mete en otro mueble, en el paso de una puerta o en una pared; de 3 a 5 veces más rápido) y con un tope de 300 ms. Medido con el freno: de 29 a 233 ms por clic, 0 avisos.
- Si no hay ningún sitio limpio, se elige entre los que no pisan ningún mueble y el preferido: antes estorbar a la puerta que quedar encima de otro. Dos alfombras o dos cortinas, que se pueden pisar, quedan separadas al menos 40 cm para que se vean las dos.
- El aviso de ventana solo sale con muebles que marcan un paso (`bloqueaPaso`; no una planta, una lámpara o una silla) y que asoman más de 10 cm delante de ella.
- Una columna delante de una puerta o ventana dice «La columna tapa la puerta», sin cm: la penetración no diría cuánto hay que moverla.
- Dos radiadores que se cruzan en una esquina, cada uno en su pared, no se avisan.
- El aviso de ventana (M-58) no sale si el mueble ya choca con la hoja al abrirse, ni con lo pisable (una alfombra ante un balcón).
- Peor caso del MCP, con 100 muebles, 50 puertas y 50 columnas: 0,83 s, de los que lo nuevo son 15 ms.

**Pendiente:** el barrido de una puerta contra un radiador o una columna, y las vigas, no se avisan; pegar a la pared lo que va contra ella; medir en un teléfono real.

## Esbozo de las demás fases

### Fase 2: enseñarlo y entenderlo

Detallada en el [plan 41](2026-12-24-41-ensenarlo-y-entenderlo.md).

- **M-51:** `DialogoCompartir` solo se monta en `MisDisenos.tsx`. Opción «Compartir» en `MenuMas`; con cambios sin subir, espera como «Recuperar la versión anterior»; sin cuenta, lleva al registro. Mirar cuánto añade al arranque, porque el diálogo hoy se carga aparte.
- **M-52:** en `ListaDeAvisos`, una entrada por pareja de ids, con el mensaje más grave y el resto debajo. El chip y los números del plano tienen que contar lo mismo que la lista.
- **M-53:** número de cada pared en el plano al elegir una pared o tocar el desplegable «Pared»; no en el plano exportado.
- **M-59:** «Error» o «Aviso» en texto para el lector de pantalla y una forma distinta además del color; número de resultados anunciado al buscar.
- **M-60:** el chip de avisos no tapa la cota de arriba, «Ordenar por» junto a su lista y una frase que explique la cinta con el dedo.

### Fase 3: entrar y comprar

Detallada en el [plan 42](2026-12-24-42-entrar-y-comprar.md).

- **M-55:** confirmar el registro devuelve la sesión y la web abre el diseño que viajó con él. Revisar `decorazon.registroEnviado` y el límite de peticiones. Cambio de autenticación: revisión de seguridad propia.
- **M-54:** enlace, nombre y medidas a la vista; tienda, referencia, precio y fecha plegados. Antes de empezar, decidir si la tienda deja de ser obligatoria: lo valida también el documento, así que puede obligar a tocar la API y el MCP (no comprobado).

### Fase 4: según el uso
- **M-56:** tocar el suelo en «Desde dentro» lleva la cámara allí. Antes, confirmar qué tapaba la vista en el recorrido (se supone que el armario).
- **M-57:** favoritos y productos de tienda en la cuenta. Tabla y endpoints nuevos, y qué pasa al entrar con datos locales.

## Datos que cambiarían el orden

Pedidos a Angel, de los últimos 30 a 90 días de WebAnalytics:

| Evento | Qué decide |
|---|---|
| `catalogo-sin-resultados` | Si se repiten textos, añadir esos muebles entra en la fase 2 |
| `estancia-creada` frente a `mueble-anadido` | Si muchos crean y no amueblan, refuerza la fase 1 |
| `vista-3d` | Si M-56 sube o se descarta |
| `enlace-creado` | Cuánto se comparte hoy (M-51) |

## Lo que no se hace

- M-35 a M-42 siguen descartadas: ningún hecho nuevo.
- M-33 (inglés) sigue pendiente y sin fecha: no hay visitas conocidas que lo pidan.
- Operaciones en lote en el MCP y superficie de pared para pintar: sin pruebas de que hagan falta.
- Contrastes finos del modo oscuro, manifiesto siempre claro y una sola parada de Tab para todos los muebles: se quedan como pendientes menores.

## Sin comprobar

Teléfono real, Safari y Firefox; el tiempo de la búsqueda de sitio en un móvil; y el uso real, por falta de datos.
