# Límites de carga del servidor MCP (diseño corto)

Fecha: 2026-12-02. Cierra lo que quedó abierto en M-48 tras la revisión del plan 32. Aprobado por Angel en la conversación: enfoque A con tope de 200 muebles.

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
- El MCP no conoce ninguna identidad estable salvo el propio token (`/cuentas/yo` no devuelve id).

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

- **A (elegido): bajar el coste por llamada y limitar por token.** Tope de muebles, tope de conflictos en la respuesta y un limitador por token en memoria. Poco código, no toca el núcleo y se prueba con los tests del MCP. Cuesta que un diseño de más de 200 muebles no se maneje desde un agente (se abre en la web).
- **B: detección en un hilo aparte con tope de tiempo.** El proceso sigue respondiendo, pero exige un segundo punto de entrada en el paquete de un solo fichero, copiar el documento al hilo y un grupo de hilos; la CPU se gasta igual y seguiría haciendo falta el límite por token.
- **C: optimizar el algoritmo del núcleo.** Ayudaría a la web, pero con muebles superpuestos todos los pares chocan de verdad (sigue siendo cuadrático) y toca código compartido.

## Decisiones

1. **Tope de 200 muebles** (`MAXIMO_DE_ELEMENTOS`, decisión de Angel) y, además (decisión de Claude, ver abajo), **50 piezas de estructura, 50 aberturas y 100 vértices de planta**, en todas las vías: abrir (lecturas y ediciones), importar, la copia de `recuperar_version_anterior` y el resultado de cada edición antes de guardarlo. La copia se comprueba **antes** de recuperarla: si se pasa, no se recupera nada y se dice que se haga desde la web. Una edición que dejaría el diseño por encima de un tope no se guarda.
2. **Tope de 50 conflictos en cada respuesta**, los errores antes que los avisos y, dentro de cada gravedad, en el orden del núcleo. Si hay más, la respuesta lleva `conflictosSinMostrar` (cuántos quedan fuera); si no, el campo no aparece. Vale para `leer_diseno`, `detectar_conflictos`, las altas y todas las ediciones.
3. **Límite por token**, en memoria:
   - como mucho **2 peticiones a la vez**; las siguientes esperan en una cola de hasta **8**, cada una **30 s** como mucho;
   - como mucho **120 peticiones por minuto** (ventana fija, como las escrituras de la API);
   - con la cola llena, la espera agotada o el minuto gastado: **429** con `{ mensaje }`, como los demás rechazos, y `Retry-After` con los segundos que faltan. Motivos nuevos en el log: `limite-a-la-vez` y `limite-por-minuto`.
   - Se aplica a todo `POST /mcp` con un token ya aceptado por la API (después de `/cuentas/yo`).
   - La clave es un resumen SHA-256 del token, solo en memoria y nunca en el log. Una entrada sin peticiones en curso ni en cola y con su ventana vencida se borra: el mapa no crece sin límite.

## Decisiones mías (Claude), para revisar

- Topes también para estructura, aberturas y planta: el detector compara cada mueble con cada columna, viga, radiador, abertura y pared, y con 200 muebles solo, el tope no basta. Medido: 200 muebles superpuestos + 1 000 columnas encima, 1,0 s; + 7 000 columnas, 6,8 s y 1,4 millones de conflictos; con una planta de 1 000 vértices, 0,4 s; de 5 000, 1,7 s. Una habitación real tiene menos de 10 columnas o radiadores, 10 aberturas y 20 vértices: 50, 50 y 100 dejan mucho margen.
- La cola en vez de rechazar: con un rechazo directo, las llamadas en paralelo de Claude Code fallarían en un uso normal. Los valores de la cola (8 y 30 s) son míos.
- El límite va después de comprobar el token: así un token inventado no crea entradas que duren, y un token rechazado sigue dando 401.
- 50 conflictos: de sobra para que el agente arregle lo que hay; con más, lo útil es saber cuántos quedan.

## Lo que queda al constructor

Dónde vive el limitador (un módulo propio), cómo se inyectan el reloj y los límites en los tests (`Opciones`), los textos exactos de los mensajes y el ajuste de los tests que hoy usan 1 500 muebles.
