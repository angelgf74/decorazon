# Límites de carga del servidor MCP (diseño corto)

Fecha: 2026-12-02. Cierra lo que quedó abierto en M-48 tras la revisión del plan 32. Aprobado por Angel en la conversación: enfoque A con tope de 100 muebles, límite por cuenta con 60 peticiones y 15 s de tiempo de proceso por minuto (**cambiado tras la revisión final, 3 dic (decisiones de Angel)**: era un tope de 200 muebles y un límite por token con 120 peticiones por minuto; decisiones 1 y 3).

## Por qué

El servidor MCP (`mcp/`) es un proceso Node único y público: cualquiera puede registrarse, crear un token y llamarlo. Cada lectura o edición detecta conflictos con CPU síncrona, y mientras dura el proceso no atiende a nadie. Hoy nada lo limita: ni el tamaño del diseño (tope de 1 500 muebles), ni lo que devuelve, ni cuántas peticiones manda un token.

Medido el 2 dic 2026 en el PC de desarrollo (Node 24; el servidor puede ser más lento), `detectarConflictos` con muebles superpuestos (todos los pares chocan) y en una rejilla apretada de 70 cm:

| Muebles | Superpuestos | Conflictos | Rejilla | Conflictos |
|---|---|---|---|---|
| 200 | 0,39 s | 24 900 | 0,14 s | 846 |
| 300 | 0,85 s | 56 100 | 0,28 s | 1 299 |
| 500 | 2,4 s | 156 000 | 0,73 s | 2 205 |
| 1 500 | 21 s | 1 405 500 | 6 s | 7 778 |

Lo que encontró el reconocimiento del código:

- El coste es por llamada: un límite de peticiones a la vez no basta, porque una sola llamada con 1 500 muebles bloquea 21 s y un token que las encadene lo deja bloqueado siempre.
- La respuesta lleva todos los conflictos (`resumenDeConflictos` en `mcp/src/resumen.ts`): con 200 superpuestos, unos 25 000 (varios MB que acaban en el contexto del agente); con 1 500, 1,4 millones.
- `recuperar_version_anterior` aplica el tope al diseño actual (`abrirDiseno`) pero no a la copia que recupera (`abiertoDe` no cuenta), y luego detecta sus conflictos.
- La API limita las escrituras a 120 por minuto por usuario, pero las lecturas (`GET /disenos/{id}`, `/cuentas/yo`) no tienen límite: `leer_diseno` y `detectar_conflictos` no tienen ninguno.
- ~~El MCP no conoce ninguna identidad estable salvo el propio token (`/cuentas/yo` no devuelve id).~~ **Corregido tras la revisión final:** era falso. `/cuentas/yo` no devuelve un id, pero sí el `correo` de la cuenta, que no cambia; el MCP ya lo pide para comprobar cada token, y sirve de identidad estable para limitar por cuenta (decisión 3).

## Objetivos

- Que una llamada cueste como mucho unas décimas de segundo de CPU.
- Que la respuesta tenga un tamaño acotado.
- Que un token no pueda acaparar el proceso con muchas peticiones.
- Sin romper el uso normal: Claude Code manda varias llamadas en paralelo (6 a la vez en la prueba del 2 dic).

## Fuera de alcance

- Detectar conflictos en un hilo aparte (`worker_threads`).
- Cambiar el algoritmo de `web/src/nucleo` (compartido con la web).
- Un límite global entre todos los tokens, o límites en la API.
- Que el MCP llame a la API por localhost en vez de por la dirección pública (otro asunto: puede explicar llamadas de 2 a 4 s).

## Enfoques

- **A (elegido): bajar el coste por llamada y limitar por cuenta.** Tope de muebles, tope de conflictos en la respuesta y un limitador por cuenta en memoria, de peticiones y de tiempo de proceso. Poco código, no toca el núcleo y se prueba con los tests del MCP. Cuesta que un diseño de más de 100 muebles no se maneje desde un agente (se abre en la web). (**Cambiado tras la revisión final (decisión de Angel)**: era «limitar por token», con un limitador por token, solo de peticiones, y un tope de 200 muebles; decisiones 1 y 3.)
- **B: detección en un hilo aparte con tope de tiempo.** El proceso sigue respondiendo, pero exige un segundo punto de entrada en el paquete de un solo fichero, copiar el documento al hilo y un grupo de hilos; la CPU se gasta igual y seguiría haciendo falta el límite por token.
- **C: optimizar el algoritmo del núcleo.** Ayudaría a la web, pero con muebles superpuestos todos los pares chocan de verdad (sigue siendo cuadrático) y toca código compartido.

## Decisiones

1. **Tope de 100 muebles** (`MAXIMO_DE_ELEMENTOS`; **cambiado tras la revisión final (decisión de Angel)**: era 200) y, además (decisión de Claude, ver abajo), **50 piezas de estructura, 50 aberturas y 100 vértices de planta**, en todas las vías: abrir (lecturas y ediciones), importar, la copia de `recuperar_version_anterior` y el resultado de cada edición antes de guardarlo. La copia se comprueba **antes** de recuperarla: si se pasa, no se recupera nada y se dice que se haga desde la web. Una edición que dejaría el diseño por encima de un tope no se guarda. Con 100 muebles, lo peor medido tras la revisión final (armarios esquineros amontonados con 50 columnas y 50 puertas encima) es 1,1 s en el PC de desarrollo, por encima de las décimas de segundo del objetivo: las cifras, en el «Resultado» del plan 33.
2. **Tope de 50 conflictos en cada respuesta**, los errores antes que los avisos y, dentro de cada gravedad, en el orden del núcleo. Si hay más, la respuesta lleva `conflictosSinMostrar` (cuántos quedan fuera); si no, el campo no aparece. Vale para `leer_diseno`, `detectar_conflictos`, las altas y todas las ediciones.
3. **Límite por cuenta**, en memoria (**cambiado tras la revisión final (decisión de Angel)**: era por token, y una cuenta puede tener 10 tokens, que eran 20 a la vez y 1 200 por minuto; y 60 por minuto en vez de 120):
   - como mucho **2 peticiones a la vez** por cuenta, sumando todos sus tokens; las siguientes esperan en una cola de hasta **8**, cada una **30 s** como mucho;
   - como mucho **60 peticiones por minuto** (ventana fija, medida con un reloj monótono);
   - como mucho **15 s de tiempo de proceso por minuto** (`procesoPorMinutoMs`; **añadido tras la revisión final (decisión de Angel)**: con 100 muebles una llamada puede costar 1,1 s, y 60 así ocuparían el proceso entero), en la misma ventana. Se mide solo el trabajo síncrono (detectar conflictos y, como con un diseño grande pasan de 10 ms, leer el cuerpo de la petición, validar, aplicar y comparar un cambio y escribir la respuesta: aplicar y validar un cambio de 0,8 MB son 20 ms), que nadie puede interrumpir y por eso es de quien lo pide; no la duración de la petición, que incluye la espera a la API y a otras peticiones. Se apunta en cuanto se mide, y se mira al pedir turno y también al pasarle el turno a una petición de la cola; lo que ya trabaja no se corta. El peor caso por llamada sigue siendo 1,1 s, pero una cuenta ya no pasa de unos 15 s por minuto más lo que tenga en curso;
   - con la cola llena, la espera agotada, el minuto gastado o el tiempo de proceso gastado: **429** con `{ mensaje }`, como los demás rechazos, y `Retry-After` con los segundos que faltan. Motivos nuevos en el log: `limite-a-la-vez`, `limite-por-minuto` y `limite-de-proceso`.
   - Se aplica a todo `POST /mcp` con un token ya aceptado por la API (después de `/cuentas/yo`).
   - La clave es el SHA-256 del correo de la cuenta que da `/cuentas/yo` (sin espacios a los lados y en minúsculas), solo en memoria; ni ella ni el correo van al log. Si `/cuentas/yo` responde 200 sin correo, 502 (`api-caida`). Una entrada sin peticiones en curso ni en cola y con su ventana vencida se borra: el mapa no crece sin límite.

## Decisiones mías (Claude), para revisar

- Topes también para estructura, aberturas y planta: el detector compara cada mueble con cada columna, viga, radiador, abertura y pared, y con 200 muebles solo, el tope no basta. Medido: 200 muebles superpuestos + 1 000 columnas encima, 1,0 s; + 7 000 columnas, 6,8 s y 1,4 millones de conflictos; con una planta de 1 000 vértices, 0,4 s; de 5 000, 1,7 s. Una habitación real tiene menos de 10 columnas o radiadores, 10 aberturas y 20 vértices: 50, 50 y 100 dejan mucho margen.
- La cola en vez de rechazar: con un rechazo directo, las llamadas en paralelo de Claude Code fallarían en un uso normal. Los valores de la cola (8 y 30 s) son míos.
- El límite va después de comprobar el token: así un token inventado no crea entradas que duren, y un token rechazado sigue dando 401.
- 50 conflictos: de sobra para que el agente arregle lo que hay; con más, lo útil es saber cuántos quedan.
- Tras la revisión final, **un tope de 100 caracteres para los ids** de muebles, aberturas y piezas de estructura, en `demasiadoGrande` (vale en todas las vías del tope de muebles): `validarDocumento` no limita su largo y cada conflicto copia los ids de lo que choca; con un id de 900 000 caracteres repetido en los 50 conflictos, `leer_diseno` devolvía 45,9 MB. Por lo mismo, **100 caracteres para el tipo de un mueble**: uno que no está en el catálogo sale también como nombre y, al editarlo, se compara con todo el catálogo para buscar parecidos. Los demás textos que llegan a un conflicto (su mensaje) salen del catálogo, no del documento.
- Tras la re-revisión, **medidas hasta el máximo del tipo y huecos de hasta 2000 cm**, en `demasiadoGrande`: un mueble de un tipo del catálogo con una medida o una medida extra por encima del máximo de su tipo, o una puerta o ventana de más de 2000 cm de ancho (el máximo de la web y de las herramientas), no se maneja desde un agente. `validarDocumento` solo pide enteros positivos, y las medidas de los muebles y el ancho de las puertas son lo único de lo que depende el número de vueltas de un bucle de la detección (las medidas extra el núcleo ya las recorta a su rango, `valorMedidaExtra`: su tope no acota ningún bucle y se mira por coherencia con las herramientas): el armario esquinero pone una hoja cada 60 cm de frente (100 de 20 000 × 20 000 tardaban 11 s) y el sector que barre una puerta tiene más vértices cuanto más ancha es (50 puertas de 20 000 000 cm, 108 s). Por debajo del mínimo no cuesta y no se mira.
- Tras la revisión final, **un tope de 2 MB para la respuesta de una herramienta** (`respuestaJson`): por encima no se envía y la herramienta da un error que pide hacerlo desde la web (y avisa de que, si cambiaba el diseño, el cambio puede estar ya guardado). Es la última red, por si queda alguna vía de amplificación.

## Lo que queda al constructor

Dónde vive el limitador (un módulo propio), cómo se inyectan el reloj y los límites en los tests (`Opciones`), los textos exactos de los mensajes y el ajuste de los tests que hoy usan 1 500 muebles.
