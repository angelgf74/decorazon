# Límites de carga del servidor MCP: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que ninguna llamada al MCP cueste más de unas décimas de segundo de CPU, que sus respuestas tengan un tamaño acotado y que un token no pueda acaparar el proceso.

**Architecture:** Tres piezas en `mcp/`, sin tocar `web/src/nucleo` ni la API: topes de tamaño del diseño comprobados sobre el contenido en bruto (al abrir, importar, recuperar y antes de guardar una edición); un tope de 50 conflictos por respuesta; y un limitador por token en memoria (2 a la vez con cola, 120 por minuto) en `atenderMcp`, después de aceptar el token.

**Tech Stack:** Node ≥ 22, TypeScript, `@modelcontextprotocol/server` 2.4.0, vitest. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-02-limites-del-mcp-design.md`

## Global Constraints

- Topes: `MAXIMO_DE_ELEMENTOS = 200`, `MAXIMO_DE_ESTRUCTURA = 50`, `MAXIMO_DE_ABERTURAS = 50`, `MAXIMO_DE_VERTICES = 100` (vértices de `estancia.planta`).
- `MAXIMO_DE_CONFLICTOS = 50` por respuesta, errores antes que avisos y, dentro de cada gravedad, en el orden del núcleo; si quedan fuera, `conflictosSinMostrar: <número>`; si no, el campo no aparece.
- Limitador por token: `aLaVez: 2`, `enCola: 8`, `esperaMaximaMs: 30_000`, `porMinuto: 120` (ventana fija de 60 s). Por encima: HTTP **429** con `{ mensaje }` (como los demás rechazos de `atenderMcp`) y `Retry-After` en segundos; motivos del log `limite-a-la-vez` y `limite-por-minuto`.
- La clave del limitador es el SHA-256 en hexadecimal del token (`node:crypto`). Nunca el token, ni la clave, en un log.
- No se toca `web/src/nucleo` ni la API. Sin dependencias nuevas.
- Los mensajes que lee el agente van en español, con el estilo de los que ya hay.
- Cada tarea termina con `cd mcp && npm test && npm run tipos` en verde.

## Review Focus

- **Llamadas en paralelo de un cliente normal:** Claude Code manda varias a la vez (6 en la prueba del 2 dic). Con los límites por defecto, 6 `tools/call` simultáneas con el mismo token responden todas 200 (esperan en cola, no se rechazan). Test en la tarea 3.
- **Turnos que no se devuelven:** una petición que acaba en error (la herramienta lanza, el SDK da 500, la API falla) devuelve su turno; si no, el token se quedaría bloqueado para siempre. Test en la tarea 3 con `aLaVez: 1`.
- **Memoria del limitador:** muchos tokens distintos a lo largo del día no hacen crecer el mapa sin límite: una entrada sin nada en curso ni en cola y con su ventana vencida se borra. Test en la tarea 3.
- **Una edición que cruza un tope:** con 200 muebles, `anadir_elemento` no guarda (ningún `PUT`) y dice el máximo. Test en la tarea 1.
- **Recuperar una copia grande:** con una copia de más de 200 muebles, `recuperar_version_anterior` no llama a `POST …/recuperar`. Test en la tarea 1.

---

### Task 1: Topes de tamaño del diseño

**Files:**
- Modify: `mcp/src/diseno.ts` (constantes, `cuantosElementos` → `demasiadoGrande`, `abrirDiseno`, `leerCambiarYGuardar`)
- Modify: `mcp/src/herramientas/disenos.ts` (`documentoImportado`, `recuperar_version_anterior`)
- Test: `mcp/src/diseno.test.ts`, `mcp/src/herramientas/disenos.test.ts`, `mcp/src/herramientas/elementos.test.ts`, `mcp/src/herramientas/incertidumbre.test.ts`
- Docs: `CLAUDE.md` (el párrafo del servidor MCP: los topes y por qué, con las cifras de la spec), `mcp/README.md` (línea 7)

**Interfaces:**
- Produces: en `mcp/src/diseno.ts`, `export const MAXIMO_DE_ELEMENTOS = 200`, `MAXIMO_DE_ESTRUCTURA = 50`, `MAXIMO_DE_ABERTURAS = 50`, `MAXIMO_DE_VERTICES = 100`, y `export function demasiadoGrande(contenido: unknown): string | undefined`: sin validar el contenido (puede no serlo), cuenta las listas `elementos`, `estructura`, `aberturas` y `estancia.planta` (solo si son listas) y devuelve el detalle del primer tope pasado, en ese orden, o `undefined` si cabe. Detalles exactos: `` `${n} muebles; el máximo es ${MAXIMO_DE_ELEMENTOS}` ``, `` `${n} piezas de estructura; el máximo es ${MAXIMO_DE_ESTRUCTURA}` ``, `` `${n} aberturas; el máximo es ${MAXIMO_DE_ABERTURAS}` ``, `` `${n} vértices en la planta; el máximo es ${MAXIMO_DE_VERTICES}` ``. Sustituye a `cuantosElementos`.

- [ ] **Step 1: Tests en rojo**

En `diseno.test.ts`, en lugar de los de 1500/1501:
- `demasiadoGrande` devuelve `undefined` con 200 muebles, 50 de estructura, 50 aberturas y 100 vértices, y el detalle exacto de cada tope con 201, 51, 51 y 101 (un caso por tope); con varios pasados, el de muebles; con un contenido que no es un objeto, `undefined`.
- `abrirDiseno` con 201 muebles lanza `ErrorDeHerramienta` con `'Este diseño es demasiado grande para manejarlo desde un agente (201 muebles; el máximo es 200). Ábrelo en la web.'` antes de validarlo (el contenido puede no ser válido en lo demás); con 200 se abre.

En `elementos.test.ts`: con un diseño de 200 muebles, `anadir_elemento` responde `isError` con `'No se ha guardado: el cambio dejaría el diseño demasiado grande para manejarlo desde un agente (201 muebles; el máximo es 200).'` y la API simulada no ha recibido ningún `PUT`.

En `disenos.test.ts`:
- `DEMASIADOS` pasa a `'Este diseño es demasiado grande para manejarlo desde un agente (201 muebles; el máximo es 200). Ábrelo en la web.'` y el de importar a `'El documento es demasiado grande para manejarlo desde un agente (201 muebles; el máximo es 200): impórtalo en la web.'`.
- `recuperar_version_anterior` con una copia (`CopiaSimulada.contenido`) de 201 muebles responde `isError` con `'La versión anterior es demasiado grande para manejarla desde un agente (201 muebles; el máximo es 200): recupérala en la web.'` y `sim.llamadas()` no contiene `POST /disenos/<id>/version-anterior/recuperar`.

- [ ] **Step 2: Comprobar que fallan**

Run: `cd mcp && npx vitest run src/diseno.test.ts src/herramientas/disenos.test.ts src/herramientas/elementos.test.ts`
Expected: FAIL (no existe `demasiadoGrande`; textos y topes viejos).

- [ ] **Step 3: Implementar**

- `diseno.ts`: las constantes con un comentario que diga por qué (CPU síncrona por llamada, las cifras de la spec) y `demasiadoGrande`. `abrirDiseno` la usa en lugar de `cuantosElementos`. En `leerCambiarYGuardar`, después de `aplicar` y antes de comparar o guardar, si `demasiadoGrande(documento)` devuelve algo, `ErrorDeHerramienta` con el texto del step 1.
- `disenos.ts`: `documentoImportado` usa `demasiadoGrande` con su texto. En `recuperar_version_anterior`, tras leer la copia (`exigir(copia)` trae `contenido` y `fecha`) y **antes** del `POST`, si la copia se pasa, `ErrorDeHerramienta` con su texto.
- `incertidumbre.test.ts` (`importar_diseno: tamaño`) construye hoy un documento de más de 1 MB con 1500 muebles y 7000 columnas, que con los topes nuevos se rechaza antes de llegar a la API. Si con los topes no se puede pasar de 1 MB (algún campo de texto largo que `validarDocumento` admita), cambia el test para que compruebe que ese documento se rechaza por el tope **sin llamar a la API** (`altas(sim)` sin nuevas), y dilo en el informe.
- Actualiza el comentario de `abrirDiseno` (nombra los cuatro topes).

- [ ] **Step 4: Comprobar que pasan**

Run: `cd mcp && npm test && npm run tipos`
Expected: PASS.

- [ ] **Step 5: Medir y apuntar**

Con un script desechable fuera del repo (no se commitea), mide `detectarConflictos` con todo al tope a la vez: 200 muebles superpuestos, 50 columnas encima, 50 aberturas y una planta de 100 vértices. Apunta el tiempo en el informe; si pasa de 1 s en este PC, dilo antes de seguir.

- [ ] **Step 6: Documentación y commit**

`CLAUDE.md` (párrafo «Servidor MCP», donde habla de `MAXIMO_DE_ELEMENTOS` y los 3 s con 3 300): los cuatro topes, dónde se comprueban (abrir, importar, la copia antes de recuperar, el resultado de cada edición) y las cifras medidas de la spec. `mcp/README.md:7`: el tope nuevo.

```bash
git add mcp/src/diseno.ts mcp/src/diseno.test.ts mcp/src/herramientas/disenos.ts mcp/src/herramientas/disenos.test.ts mcp/src/herramientas/elementos.test.ts mcp/src/herramientas/incertidumbre.test.ts CLAUDE.md mcp/README.md
git commit -m "feat(mcp): topes de tamaño del diseño (200 muebles, 50 de estructura, 50 aberturas, 100 vértices)"
```

---

### Task 2: Tope de conflictos en las respuestas

**Files:**
- Modify: `mcp/src/resumen.ts` (`resumenDeConflictos`, `ResumenDeDiseno`, `resumenDeDiseno`)
- Modify: `mcp/src/herramientas/conflictos.ts:21`, `mcp/src/herramientas/elementos.ts:106` y `:371`, `mcp/src/herramientas/estancia.ts:118`; descripciones de `detectar_conflictos` y `leer_diseno`
- Test: `mcp/src/resumen.test.ts`, `mcp/src/herramientas/conflictos.test.ts`, y los que fijen descripciones (`indice.test.ts`)

**Interfaces:**
- Consumes: nada de la tarea 1.
- Produces: en `resumen.ts`, `export const MAXIMO_DE_CONFLICTOS = 50`, `export interface ConflictosResumidos { conflictos: ResumenDeConflicto[]; conflictosSinMostrar?: number }` y `export function resumenDeConflictos(doc: DocumentoDiseno): ConflictosResumidos`. `ResumenDeDiseno` gana `conflictosSinMostrar?: number`. Los sitios que hoy ponen `conflictos: resumenDeConflictos(doc)` pasan a `...resumenDeConflictos(doc)`; `detectar_conflictos` responde `resumenDeConflictos(doc)` tal cual.

- [ ] **Step 1: Tests en rojo**

En `resumen.test.ts`:
- sin conflictos, `{ conflictos: [] }` (sin `conflictosSinMostrar`);
- con 12 sofás superpuestos (66 solapes, todos error) y un aviso (un paso estrecho entre otros dos muebles), devuelve 50 conflictos, todos `gravedad: 'error'`, en el orden de `detectarConflictos`, y `conflictosSinMostrar` igual al total menos 50;
- con menos de 50 errores y algún aviso, los errores van primero y los avisos después, cada grupo en el orden del núcleo.

En `conflictos.test.ts`: `detectar_conflictos` con 12 sofás superpuestos responde 50 conflictos y `conflictosSinMostrar`.

- [ ] **Step 2: Comprobar que fallan**

Run: `cd mcp && npx vitest run src/resumen.test.ts src/herramientas/conflictos.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`resumenDeConflictos` ordena de forma estable (errores primero), recorta a `MAXIMO_DE_CONFLICTOS` y pone `conflictosSinMostrar` solo si quedan fuera. Cambia los cuatro sitios que lo llaman. En las descripciones de `detectar_conflictos` y `leer_diseno`, una frase: como mucho 50 conflictos, los errores primero; `conflictosSinMostrar` dice cuántos más hay. Ajusta los tests que fijen esas descripciones y los que comparan `conflictos: []` en respuestas (siguen valiendo: sin conflictos no hay campo nuevo).

- [ ] **Step 4: Comprobar que pasan**

Run: `cd mcp && npm test && npm run tipos`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add mcp/src/resumen.ts mcp/src/resumen.test.ts mcp/src/herramientas
git commit -m "feat(mcp): como mucho 50 conflictos por respuesta, los errores primero"
```

---

### Task 3: Limitador por token

**Files:**
- Create: `mcp/src/limites.ts`, `mcp/src/limites.test.ts`
- Modify: `mcp/src/servidor.ts` (`Opciones`, `Motivo`, `atenderMcp`)
- Test: `mcp/src/servidor.test.ts`
- Docs: `CLAUDE.md` (motivos del log y el orden de comprobaciones del párrafo «Servidor MCP»), `mcp/README.md` (límites), `docs/mejoras.md` (M-48: lo abierto queda cerrado por el plan 33), y el apartado «Resultado» al final de este plan

**Interfaces:**
- Produces, en `mcp/src/limites.ts`:
  - `export interface LimitesPorToken { aLaVez: number; enCola: number; esperaMaximaMs: number; porMinuto: number }` y `export const LIMITES_POR_TOKEN: LimitesPorToken = { aLaVez: 2, enCola: 8, esperaMaximaMs: 30_000, porMinuto: 120 }`.
  - `export type Turno = { ok: true; soltar(): void } | { ok: false; motivo: 'limite-a-la-vez' | 'limite-por-minuto'; reintentarEnS: number }`.
  - `export function claveDeToken(token: string): string`: SHA-256 en hexadecimal.
  - `export function crearLimitador(limites: LimitesPorToken, ahora: () => number = Date.now): { pedirTurno(clave: string): Promise<Turno>; claves(): number }`.
- Produces, en `servidor.ts`: `Opciones.limites?: LimitesPorToken` (por defecto `LIMITES_POR_TOKEN`); `Motivo` suma `'limite-a-la-vez' | 'limite-por-minuto'`.

Comportamiento de `pedirTurno(clave)`:
1. Ventana fija de 60 s por clave: si la de la clave ha vencido, empieza otra. Si ya lleva `porMinuto` peticiones en la ventana: `{ ok: false, motivo: 'limite-por-minuto', reintentarEnS }` con los segundos que faltan para que venza (redondeados hacia arriba, al menos 1). Si no, cuenta esta.
2. Con menos de `aLaVez` en curso: turno al momento.
3. Si no, con la cola llena (`enCola`): `{ ok: false, motivo: 'limite-a-la-vez', reintentarEnS: 1 }`. Si no, espera en cola (por orden de llegada) hasta que alguien suelte su turno, que pasa directamente al primero de la cola; si en `esperaMaximaMs` no le llega, sale de la cola con `limite-a-la-vez`.
4. `soltar()` solo cuenta la primera vez que se llama.
5. Una clave sin nada en curso ni en cola y con su ventana vencida se borra (`claves()` las cuenta, para los tests); basta con barrer al pedir turno.

- [ ] **Step 1: Tests en rojo del limitador**

En `limites.test.ts`, con un reloj de prueba (`ahora` inyectado) y `vi.useFakeTimers()` para la espera:
- con `aLaVez: 2`, las dos primeras tienen turno al momento y la tercera espera hasta que una suelta;
- la cola atiende por orden de llegada;
- con la cola llena, `limite-a-la-vez` y `reintentarEnS: 1`;
- una que espera más de `esperaMaximaMs` sale con `limite-a-la-vez` y deja de ocupar sitio en la cola;
- con `porMinuto: 3`, la cuarta del minuto da `limite-por-minuto` con los segundos que faltan; al vencer la ventana vuelve a haber turno;
- `soltar()` dos veces no libera dos turnos;
- claves distintas no se estorban;
- tras soltar todo y vencer la ventana, `claves()` vuelve a 0;
- `claveDeToken` da 64 caracteres hexadecimales y no contiene el token.

- [ ] **Step 2: Comprobar que fallan**

Run: `cd mcp && npx vitest run src/limites.test.ts`
Expected: FAIL (no existe el módulo).

- [ ] **Step 3: Implementar `limites.ts`**

Según «Comportamiento». Los temporizadores de espera llevan `unref()`: no deben impedir que el proceso termine.

- [ ] **Step 4: Tests en rojo del servidor**

En `servidor.test.ts` (con `arrancar({ ..., limites })` y las peticiones crudas que ya usa):
- con `porMinuto: 2`, la tercera petición con el mismo token responde 429, `Retry-After` con un número de segundos, `{ mensaje }` y, en el log, el motivo `limite-por-minuto` sin el token;
- con `aLaVez: 1, enCola: 0`, mientras una llamada a `mi_cuenta` está dentro de la herramienta (la API simulada retiene esa llamada a `/cuentas/yo`, no la de la comprobación del token), una segunda petición responde 429 con `limite-a-la-vez`; al terminar la primera, una tercera responde 200;
- con `aLaVez: 1`, una petición cuya herramienta falla (la API da 500 dentro de `mi_cuenta`) devuelve su turno: la siguiente responde 200;
- con los límites por defecto, 6 `tools/call` a la vez con el mismo token responden todas 200;
- un token rechazado por la API sigue dando 401 (`token-rechazado`) y no cuenta para el límite.

- [ ] **Step 5: Implementar en `servidor.ts`**

Un limitador por servidor (`crearLimitador(opciones.limites ?? LIMITES_POR_TOKEN)`). En `atenderMcp`, tras `comprobarToken` válido: `pedirTurno(claveDeToken(token))`; sin turno, `rechazar(motivo, 429, mensaje, { 'Retry-After': String(reintentarEnS) })`; con turno, el `manejador` va dentro de `try { … } finally { turno.soltar() }`. Mensajes: `'Hay demasiadas peticiones a la vez con este token: espera a que terminen y vuelve a intentarlo.'` y `` `Has hecho demasiadas peticiones con este token en el último minuto: espera ${s} s y vuelve a intentarlo.` ``. Comprueba en el test del step 4 que el turno se suelta después de responder (que `await manejador(...)` termina cuando la respuesta está escrita).

- [ ] **Step 6: Comprobar que pasan**

Run: `cd mcp && npm test && npm run tipos && npm run build`
Expected: PASS.

- [ ] **Step 7: Documentación**

- `CLAUDE.md`, párrafo «Servidor MCP»: el limitador (valores, dónde va en el orden de comprobaciones: después de `/cuentas/yo`; 429 con `Retry-After`; clave SHA-256 solo en memoria) y los motivos nuevos.
- `mcp/README.md`: los límites, en una frase para quien conecte un agente.
- `docs/mejoras.md`, M-48: lo abierto («9 s de CPU… sin límite por token») pasa a cerrado por el plan 33, con los topes y los límites.
- Este plan: apartado «Resultado» con lo que cambió frente a lo planeado y lo medido en el step 5 de la tarea 1.

- [ ] **Step 8: Verificación final y commit**

Run: `cd mcp && npm test && npm run tipos && npm run build`, y `cd web && npm run e2e:cuentas` (`docker compose up -d` antes; puertos 5320, 5322 y 5323 libres): el recorrido por MCP con el cliente oficial no debe notar los límites.
Expected: todo en verde.

```bash
git add mcp/src/limites.ts mcp/src/limites.test.ts mcp/src/servidor.ts mcp/src/servidor.test.ts CLAUDE.md mcp/README.md docs/mejoras.md docs/superpowers/plans/2026-12-02-33-limites-del-mcp.md
git commit -m "feat(mcp): límite por token (2 a la vez con cola, 120 por minuto)"
```

## Resultado (2026-12-02)

Hecho con subagentes en la rama `feat/limites-mcp`, una tarea tras otra, cada una con su revisión. Cambios sobre lo planeado:

- **Tarea 1, topes de tamaño** (14206c5 y bb6bc43): los cuatro topes (200 muebles, 50 piezas de estructura, 50 aberturas y 100 vértices) se miran donde estaba previsto: al abrir (lecturas y ediciones), al importar, en la copia de `recuperar_version_anterior` antes del `POST …/recuperar` y en el resultado de cada edición antes de guardarlo. Medido en el step 5, en el PC de desarrollo y con todo al tope a la vez (200 sofás superpuestos, 50 columnas encima, 50 aberturas y una planta de 100 vértices): `detectarConflictos` tarda unos 165 ms y da 29 900 conflictos. **Corregido tras la revisión final:** esa cifra no era el peor caso, porque los sofás no tienen puertas; con armarios, dentro de los topes de entonces, pasaba de 1 s (ver «Tanda de arreglos» abajo). El plan dejaba abierto que, con los topes, el test del 1 MB de `incertidumbre.test.ts` ya no se pudiera escribir: sí se puede, porque `validarDocumento` no limita la longitud de un `id` (un sofá con un `id` de 1,1 millones de caracteres cabe en los topes), así que el test sigue comprobando el 400 de la API (tras la tanda de arreglos, con el color de las paredes: un id así ya no cabe). Los topes de estructura, aberturas y vértices solo se prueban en `demasiadoGrande`, no herramienta por herramienta.
- **Tarea 2, tope de conflictos** (ff699c9): como estaba previsto, 50 por respuesta, los errores primero y `conflictosSinMostrar` con los que quedan fuera. Protege el contexto del agente, no la CPU: `detectarConflictos` los calcula todos antes de recortar, y eso lo acota la tarea 1. Las descripciones de las herramientas de edición no dicen que su lista también se recorta.
- **Tarea 3, límite por token**: como estaba previsto (`mcp/src/limites.ts`, en `atenderMcp` después de `/cuentas/yo`). Añadido: una petición cuyo cliente se ha ido mientras esperaba en la cola no se ejecuta al llegarle el turno y lo pasa a la siguiente; sin esto, el `toNodeHandler` del SDK fallaba al leer el cuerpo de la petición cortada y dejaba un «Error inesperado» en el log. Que el turno se suelta con la respuesta ya escrita sale del código de `toNodeHandler` (`@modelcontextprotocol/node` 2.1.2: espera a la herramienta, escribe la respuesta, llama a `res.end()` y solo entonces termina); los tests lo comprueban en cada camino (respuesta normal, herramienta que falla, lote, 500 del SDK en las dos revisiones) mirando `res.writableEnded` en el momento de soltar, con un `vi.mock` del limitador que avisa al pedir y al soltar un turno, y aparte que se suelta una sola vez si el manejador lanza. Si el cliente se va mientras la herramienta trabaja, el turno sigue ocupado hasta que acaba: la CPU se gasta igual.
- `cd web && npm run e2e:cuentas`: 11 pasan; el recorrido por MCP con el cliente oficial no nota los límites (ningún 429 en el log del servidor).

### Tanda de arreglos tras la revisión final (2026-12-03)

La revisión de toda la rama encontró lo de abajo; Angel decidió el tope de muebles, el límite por cuenta y los 60 por minuto, y lo demás lo decidió el controlador.

- **Tope de 100 muebles** en vez de 200 (f0fe810). Los otros tres no cambian.
- **Peor caso medido de verdad** (sin commit: un script desechable fuera del repo). Se recorrió el catálogo con todas las combinaciones de variantes y las medidas mínimas, de serie y máximas de cada tipo, contando volúmenes y zonas de apertura: los que más tienen son el armario (1 volumen y 8 zonas con 4 módulos de puertas abatibles), el armario esquinero (2 y 6, de 200 × 200 con el fondo y el ala de 30) y el escritorio en L (7 volúmenes). `detectarConflictos` con 100 de cada uno, tres ejecuciones (mediana / máxima, en ms; 3 dic 2026, PC de desarrollo con Node 24; el servidor puede ser más lento):

  | Mueble | (a) un montón de 100 | (b) dos montones de 50 a 45 cm | (c1) peor de a/b + 50 columnas encima, 50 aberturas en una planta circular de 100 vértices | (c2) peor de a/b a 45 cm de una pared partida en 97 tramos con 50 puertas en ellos, 50 columnas encima |
  |---|---|---|---|---|
  | Armario (400 × 70 × 260, 4 módulos, abatibles) | 101 / 112 (4 950 conflictos) | 275 / 276 (7 450) | (b): 561 / 562 (9 950) | (b): 670 / 699 (17 200) |
  | Armario esquinero (200 × 200 × 260) | 335 / 344 (4 950) | 251 / 269 (4 950) | (a): 859 / 863 (14 950) | (a): 1 055 / 1 095 (29 450) |
  | Escritorio en L (220 × 200 × 80) | 545 / 574 (4 950) | 646 / 648 (4 950) | (b): 972 / 1 032 (4 950) | (b): 1 029 / 1 033 (12 200) |

  Una segunda pasada dio cifras parecidas (las medianas, como mucho un 8 % más). Los documentos de (c1) y (c2) validan con `validarDocumento`. **El peor caso pasa de los 500 ms** con que se decidió el tope de 100 (unos 0,3 s): 1,1 s. No se ha cambiado ningún tope: queda para Angel.
- **Límite por cuenta y 60 por minuto** (2b9ed38): la clave es el SHA-256 del correo que da `GET /cuentas/yo` (`claveDeCuenta`, sin espacios a los lados y en minúsculas); `LIMITES_POR_CUENTA` sustituye a `LIMITES_POR_TOKEN`. Un 200 de `/cuentas/yo` sin correo de texto (o que no es JSON) da 502 `api-caida`. Los 429 dicen «con esta cuenta». La API simulada asocia una cuenta a cada token (`cuentasPorToken`).
- **Reloj monótono** (2b9ed38): el limitador mide la ventana con `performance.now()`.
- **Ids y tipos de 100 caracteres** (f0fe810): `demasiadoGrande` rechaza un id de mueble, abertura o pieza de estructura o un tipo de mueble de más de 100 caracteres. El mensaje de un conflicto sale del catálogo y de nombres fijos, así que lo único del documento que se copia en cada conflicto son los ids.
- **El test del 1 MB** (f0fe810) llega ahora con el color de las paredes, que `validarDocumento` no limita y no se copia en ningún conflicto.
- **Tope de 2 MB en cada respuesta** (f4b5385): `respuestaJson` da un error de herramienta en vez de enviarla.
- **Descripciones** (ecf6ac9): las herramientas de edición dicen, como `leer_diseno` y `detectar_conflictos`, que los conflictos son como mucho 50, los errores primero, y qué es `conflictosSinMostrar` (`CONFLICTOS_CON_TOPE`).
- Verificación: `cd mcp && npm test` (492), `npm run tipos` y `npm run build` limpios; `cd web && npm run e2e:cuentas`: 11 pasan, sin ningún 429 en el log del servidor MCP.

### Tarea 4: tope de proceso por cuenta y medidas por encima del máximo (2026-12-03)

- **15 s de proceso por minuto y cuenta** (2a632be, decisión de Angel): `procesoPorMinutoMs: 15_000` en `LIMITES_POR_CUENTA`, en la misma ventana que `porMinuto`. Se mide solo el trabajo síncrono, que nadie puede interrumpir y es de quien lo pide: `detectarConflictos` (la única llamada está en `resumenDeConflictos`) y, porque con un diseño grande pasan de 10 ms (medido con 0,8 MB: aplicar y validar un cambio, 20,2 ms; copiarlo, 13,4; validar, 5,2; comparar, 4,7; `JSON.parse`, 6,7; con 1,9 MB, leer el cuerpo de la petición, 13, y escribir la respuesta, 9,9), validar el diseño leído, copiar, aplicar, validar y comparar un cambio, preparar un alta o una importación y escribir la respuesta (y, desde la ronda 1, leer el cuerpo de la petición). No se mide la duración de la petición (incluye la espera a la API, 2-4 s por Cloudflare, y a que otra petición suelte el hilo), ni el `JSON.parse` que hace `openapi-fetch` de la respuesta de la API. `medirProceso` (`mcp/src/proceso.ts`) lo cobra a la cuenta de la petición, que le llega por un `AsyncLocalStorage` que abre `atenderMcp` alrededor del manejador del SDK; se apunta en cuanto se mide (`Turno.gastar`). Se mira al pedir turno y al pasarle el turno a una petición de la cola (si está gastado, las de la cola reciben el 429 una tras otra); lo que ya trabaja no se corta. 429 con `Retry-After` y el motivo `limite-de-proceso`. `relojDeProceso` en `Opciones` es la costura de los tests; los del servidor, sobre el código fuente, prueban el cobro en las dos revisiones del protocolo; del paquete de un solo fichero solo se ha comprobado que arranca y responde en `/salud`.
- **Medidas hasta el máximo del tipo y huecos de hasta 2000 cm** (cd2b0af): `demasiadoGrande` rechaza un mueble de un tipo del catálogo con una medida o una medida extra por encima del máximo de su tipo, y una puerta o ventana de más de 2000 cm de ancho. Buscado en lo que alcanza `detectarConflictos` (`conflictos/detectar.ts` y `estancia.ts`, `geometria/formas.ts`, `convexo.ts` y `poligono.ts`, `catalogo/aperturas.ts` y los `volumenes` y `zonasApertura` de las 59 definiciones, estas con las medidas a diez veces su máximo): los únicos bucles cuyo número de vueltas depende de una medida son las hojas del armario esquinero (una cada 60 cm) y los segmentos del sector que barre una puerta (`segmentosSector`, que crecen con la raíz del radio; en los muebles el radio sale de sus medidas, y en una puerta de la estancia es su ancho, que solo limita su pared). Medido: 100 esquineros de 20 000 × 20 000, 11 s; 50 puertas de 200 000 cm con 100 sofás, 1,3 s; de 20 000 000, 108 s. Las columnas, las vigas, los radiadores y las ventanas son rectángulos, y la planta ya tiene tope de vértices. Las medidas extra el núcleo ya las recorta a su rango (`valorMedidaExtra`): su tope no acota ningún bucle y se mira por coherencia con las herramientas.
- **Ronda 1 de la tarea 4** (los Minors de la revisión): se mide también el `JSON.parse` del cuerpo de la petición (`leerJson`, ya dentro de la cuenta); `medirProceso` lee el reloj antes de poner su marca y no admite un trabajo que devuelva una promesa; una petición de la cola que recibe el turno con su ventana vencida se cuenta en la nueva; `editar_abertura` y `anadir_abertura` usan `ANCHO_MAXIMO_DE_ABERTURA`; un test del servidor cobra a dos cuentas que detectan conflictos a la vez solo lo suyo.
- **Lo que dejó la re-revisión** (3ff5980): `importar_diseno` y `recuperar_version_anterior` dicen que los conflictos van con tope, e `importar_diseno` dice los topes de tamaño; ninguna descripción acaba en espacio.
- Verificación: `cd mcp && npm test` (516; 520 tras la ronda 1), `npm run tipos` y `npm run build` limpios, y `node dist/servidor.mjs` responde en `/salud`; `cd web && npm run e2e:cuentas`: 11 pasan, sin ningún 429 ni `limite-*` en el log del MCP.

Queda: el limitador vive en la memoria del proceso (un reinicio lo vacía) y es por cuenta, no global (fuera de alcance en la spec); una petición en cola cuyo cliente se va sigue ocupando su sitio hasta que le llega el turno o pasan 30 s, y su línea del log sale con el estado por defecto (200). Dentro de los topes, una llamada puede costar algo más de 1 s de CPU (tabla de arriba), pero una cuenta no pasa de unos 15 s de proceso por minuto más lo que tenga en curso; varias cuentas a la vez sí pueden ocupar el proceso (no hay límite global).
